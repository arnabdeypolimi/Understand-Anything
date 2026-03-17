# Hierarchical Module Graph — Design Spec

**Date:** 2026-03-17
**Status:** Approved

## Problem

For large repositories, the current flat graph view is overwhelming. Users need to explore codebases progressively — starting with a high-level view of packages, drilling into folders, then into individual files/functions/classes.

## Requirements

- 3-level hierarchy: Package → Folder → File/Function/Class
- In-place expansion: clicking a node expands children inside it as a React Flow group
- Aggregated cross-module edges at top level (e.g., "14 imports")
- Multi-select: expand multiple packages/folders simultaneously
- Filesystem-based grouping by default, with LLM override capability
- Backward compatible: existing flat graphs render as they do today

## Approach

React Flow Native Groups (Approach A). Extend the existing layer grouping pattern. Package and folder nodes become React Flow group nodes with `parentId` relationships. Expanding/collapsing toggles child visibility and resizes the parent. Chosen because the codebase already implements group nodes for architectural layers, and React Flow v12 natively supports nested `parentId` + `extent: "parent"`.

---

## 1. Schema Changes

### New node types

Add `package` and `folder` to the `NodeType` enum:

```
"file" | "function" | "class" | "module" | "concept" | "package" | "folder"
```

### New optional fields on `GraphNode`

| Field | Type | Description |
|-------|------|-------------|
| `parentId` | `string?` | ID of the containing package or folder node |
| `childCount` | `number?` | Number of direct children (for collapsed display) |

### New edge type

Add `aggregated` to `EdgeType`. Used for collapsed cross-module edges.

New optional field on `GraphEdge`:

| Field | Type | Description |
|-------|------|-------------|
| `aggregatedEdgeIds` | `string[]?` | IDs of the original edges this aggregation represents |

### New top-level field on `KnowledgeGraph`

| Field | Type | Description |
|-------|------|-------------|
| `hierarchy` | `{ defaultExpanded?: string[] }?` | Optional list of node IDs to expand by default on load |

All new fields are optional. Existing graphs render unchanged.

---

## 2. Graph Generation (Core Package)

### Automatic hierarchy creation (Phase 3 — Assemble)

After file-analyzer batches are merged, a new `hierarchy-builder` module runs:

1. **Extract packages** — scan all `filePath` values, identify top-level directories (or workspace packages from `pnpm-workspace.yaml` if available). Create a `package` node for each with a summary like "Core shared library — 24 files".

2. **Extract folders** — for each package, group files by their immediate subdirectory (e.g., `src/components/`, `src/utils/`). Create a `folder` node for each. Folders with only 1-2 files get flattened into the parent package (no unnecessary nesting).

3. **Assign parentId** — set `parentId` on folder nodes → package, and on file/function/class nodes → their folder (or package if no intermediate folder). Existing `contains` edges between files and their functions/classes remain unchanged.

4. **Compute childCount** — count direct children for each package and folder node.

5. **Pre-compute aggregated edges** — for each pair of packages, count edges between their children. Store as `aggregated` edge type with `aggregatedEdgeIds` pointing to originals.

### LLM override (Phase 4 — Architecture Analyzer)

The architecture-analyzer agent receives the auto-generated hierarchy as context and can:

- Rename packages/folders to more meaningful names
- Merge folders that are logically one unit
- Move nodes between groups if the semantic grouping makes more sense
- It does NOT create hierarchy from scratch — only adjusts the filesystem-based default

---

## 3. Dashboard — Expansion State & Store

### New Zustand state

```typescript
expandedNodeIds: Set<string>                  // which package/folder nodes are expanded
toggleNodeExpansion: (id: string) => void     // toggle expand/collapse
expandAll: () => void
collapseAll: () => void
```

### How expansion state drives rendering

1. **Collapsed package/folder** — renders as a single `CustomNode` with childCount badge and expand icon. Children excluded from React Flow nodes array.

2. **Expanded package/folder** — renders as a React Flow group node (dashed border). Direct children appear inside with `parentId` set and `extent: "parent"`.

3. **Nested expansion** — expanding a package shows folder children as collapsed nodes inside. Expanding a folder within that shows files/functions/classes. Three levels max.

4. **Edge visibility logic:**
   - Both sides collapsed → show `aggregated` edge between packages
   - One expanded, one collapsed → aggregate visible side's edges to collapsed node
   - Both expanded → show original individual edges

5. **Layout recalculation** — Dagre re-runs on expansion state change with only visible nodes. Group nodes sized from children's bounding box + padding.

---

## 4. Dashboard — UI Components

### CustomNode changes

- Package and folder nodes: slightly larger, with folder/package icon and childCount badge (e.g., "12 files")
- Expand/collapse chevron on bottom-right of package/folder nodes
- Double-click triggers expansion; single click selects for NodeInfo
- Collapsed state shows summary + top 3 aggregated tags from children

### Module Selector (new sidebar component)

- Appears in ProjectOverview panel below the stats grid
- Tree view: packages → folders, with checkboxes
- Checking a package/folder expands it on the graph
- "Expand All" / "Collapse All" buttons at top
- Node count next to each entry
- Stays in sync with graph interactions

### Breadcrumb bar (new component, top of graph area)

- Shows navigation context: `All Packages > core > src/components`
- Clicking a breadcrumb collapses everything below that level
- Only visible when at least one package is expanded
- Positioned below SearchBar, above graph canvas

### NodeInfo sidebar updates

- Package/folder selection shows: name, summary, child count, clickable child list, aggregated edge summary (e.g., "8 imports from dashboard, 3 exports to skill")
- "Expand" / "Collapse" button in NodeInfo for selected package/folder

### Aggregated edge rendering

- Thicker line than normal edges, labeled with count (e.g., "14 imports")
- Tooltip on hover listing individual connections
- Clicking an aggregated edge expands both connected packages

---

## 5. Layout & Performance

### Dagre layout updates

- Layout function becomes hierarchy-aware: receives expansion state, computes positions for visible nodes only
- Group node sizing: lay out children first, then bounding box + 60px top padding (header) + 40px sides/bottom
- Nested groups: inner groups laid out first, outer groups sized around them
- Transition: use React Flow `fitView` with duration for smooth viewport animation on expand/collapse

### Performance guardrails

| Guardrail | Threshold | Behavior |
|-----------|-----------|----------|
| Lazy child loading | — | Children of collapsed nodes not in React Flow array |
| Node count warning | >50 nodes | Confirmation tooltip before expanding |
| Default state | — | Graph starts fully collapsed at package level |
| Max visible cap | ~200 nodes | Prompt user to collapse something before expanding more |
| Debounced layout | 150ms | Avoid rapid recomputation on quick expand/collapse |

### Search integration

- Searching auto-expands parent package/folder to reveal the matched node
- Search results show package/folder path as subtitle (e.g., "core > src/utils")

---

## Key Files to Modify

### Core package
| File | Changes |
|------|---------|
| `packages/core/src/types.ts` | Add `package`, `folder` to NodeType; add `parentId`, `childCount` to GraphNode; add `aggregated` EdgeType; add `aggregatedEdgeIds` to GraphEdge; add `hierarchy` to KnowledgeGraph |
| `packages/core/src/schema.ts` | Update Zod schemas for all new fields |
| `packages/core/src/analyzer/hierarchy-builder.ts` | New module — filesystem-based hierarchy extraction |
| `packages/core/src/analyzer/graph-builder.ts` | Integrate hierarchy-builder into assemble phase |
| `packages/core/src/analyzer/layer-detector.ts` | May need adjustment to work with hierarchy (layers become orthogonal to packages) |

### Dashboard package
| File | Changes |
|------|---------|
| `packages/dashboard/src/store.ts` | Add `expandedNodeIds`, `toggleNodeExpansion`, `expandAll`, `collapseAll` |
| `packages/dashboard/src/components/GraphView.tsx` | Hierarchy-aware node/edge filtering, group node rendering, expansion handlers |
| `packages/dashboard/src/components/CustomNode.tsx` | Package/folder visual treatment, expand/collapse chevron, childCount badge |
| `packages/dashboard/src/utils/layout.ts` | Hierarchy-aware Dagre layout, group sizing |
| `packages/dashboard/src/components/ModuleSelector.tsx` | New — tree view with checkboxes |
| `packages/dashboard/src/components/Breadcrumb.tsx` | New — navigation breadcrumb bar |
| `packages/dashboard/src/components/NodeInfo.tsx` | Package/folder detail view, expand button |
| `packages/dashboard/src/components/ProjectOverview.tsx` | Integrate ModuleSelector |
| `packages/dashboard/src/components/SearchBar.tsx` | Path subtitle in results, auto-expand on select |
| `packages/dashboard/src/index.css` | Styles for new components, package/folder node variants |

### Agent definitions
| File | Changes |
|------|---------|
| `agents/architecture-analyzer.md` | Add hierarchy override instructions |
| `src/understand.ts` (or equivalent orchestrator) | Integrate hierarchy-builder into Phase 3 |
