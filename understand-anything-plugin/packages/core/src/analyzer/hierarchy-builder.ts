import type { GraphNode, GraphEdge } from "../types.js";

interface HierarchyResult {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

/** Monorepo top-level prefixes that contain package directories */
const MONOREPO_PREFIXES = ["packages", "apps", "libs"];

/**
 * Given a filePath, return the package name and the remaining path after the package root.
 *
 * Examples:
 *   "packages/core/src/index.ts"   → { pkg: "core",  rest: "src/index.ts" }
 *   "apps/web/src/App.tsx"          → { pkg: "web",   rest: "src/App.tsx" }
 *   "src/index.ts"                  → { pkg: "root",  rest: "src/index.ts" }
 */
function extractPackageInfo(filePath: string): { pkg: string; rest: string } {
  const parts = filePath.split("/");
  if (parts.length >= 2 && MONOREPO_PREFIXES.includes(parts[0])) {
    return { pkg: parts[1], rest: parts.slice(2).join("/") };
  }
  // Single-package repo — everything lives under "root"
  return { pkg: "root", rest: filePath };
}

/**
 * Given the path-after-package (rest), return the immediate subdirectory that is
 * meaningful as a folder grouping — skipping "src" as it is just a convention.
 *
 * Examples:
 *   "src/analyzer/a.ts"  → "analyzer"
 *   "src/index.ts"       → null  (no subdirectory under src)
 *   "analyzer/a.ts"      → "analyzer"
 *   "index.ts"           → null  (file at package root)
 */
function extractFolderDir(rest: string): string | null {
  const parts = rest.split("/");
  if (parts.length < 2) return null; // File directly in package root

  const first = parts[0];
  if (first === "src") {
    if (parts.length < 3) return null; // File directly under src
    return parts[1]; // First real subdirectory under src
  }
  return first;
}

/** Compute mode (most frequent value) of an array; returns undefined if array is empty */
function mode(values: Array<"simple" | "moderate" | "complex" | undefined>): "simple" | "moderate" | "complex" | undefined {
  const defined = values.filter((v): v is "simple" | "moderate" | "complex" => v !== undefined);
  if (defined.length === 0) return undefined;
  const counts = new Map<string, number>();
  for (const v of defined) {
    counts.set(v, (counts.get(v) ?? 0) + 1);
  }
  let best: "simple" | "moderate" | "complex" = "simple";
  let bestCount = 0;
  for (const [v, c] of counts) {
    if (c > bestCount) {
      bestCount = c;
      best = v as "simple" | "moderate" | "complex";
    }
  }
  return best;
}

/**
 * Build a hierarchy of package and folder nodes from the flat list of graph nodes.
 * Returns a new set of nodes and edges — the input arrays are never mutated.
 */
export function buildHierarchy(inputNodes: GraphNode[], inputEdges: GraphEdge[]): HierarchyResult {
  // ── Step 1: Assign IDs to edges (pure copy) ──────────────────────────────────
  const usedIds = new Set<string>();
  const idEdges: GraphEdge[] = inputEdges.map((edge) => {
    if (edge.id) {
      usedIds.add(edge.id);
      return { ...edge };
    }
    const baseId = `${edge.source}:${edge.target}:${edge.type}`;
    if (!usedIds.has(baseId)) {
      usedIds.add(baseId);
      return { ...edge, id: baseId };
    }
    let n = 1;
    while (usedIds.has(`${baseId}:${n}`)) n++;
    const uniqueId = `${baseId}:${n}`;
    usedIds.add(uniqueId);
    return { ...edge, id: uniqueId };
  });

  // ── Step 2: Identify file nodes and compute package / folder membership ───────
  //
  // We collect all file nodes with filePath to figure out packages and folders.
  const fileNodes = inputNodes.filter((n): n is GraphNode & { filePath: string } =>
    n.type === "file" && typeof n.filePath === "string"
  );

  // pkg → Set of filePaths in that package
  const pkgFiles = new Map<string, Set<string>>();
  // pkg → folder → Set of filePaths
  const pkgFolderFiles = new Map<string, Map<string, Set<string>>>();

  for (const fn of fileNodes) {
    const { pkg, rest } = extractPackageInfo(fn.filePath);
    if (!pkgFiles.has(pkg)) {
      pkgFiles.set(pkg, new Set());
      pkgFolderFiles.set(pkg, new Map());
    }
    pkgFiles.get(pkg)!.add(fn.filePath);

    const folderDir = extractFolderDir(rest);
    if (folderDir) {
      const folderMap = pkgFolderFiles.get(pkg)!;
      if (!folderMap.has(folderDir)) folderMap.set(folderDir, new Set());
      folderMap.get(folderDir)!.add(fn.filePath);
    }
  }

  // ── Step 3: Create package nodes ─────────────────────────────────────────────
  const pkgNodeMap = new Map<string, GraphNode>(); // pkg name → node
  for (const pkg of pkgFiles.keys()) {
    const pkgNode: GraphNode = {
      id: `pkg:${pkg}`,
      type: "package",
      name: pkg,
      summary: `Package ${pkg}`,
      tags: [],
    };
    pkgNodeMap.set(pkg, pkgNode);
  }

  // ── Step 4: Create folder nodes (only for folders with ≥3 files) ─────────────
  // folder node id: `folder:{pkg}:{folderDir}`
  const folderNodeMap = new Map<string, GraphNode>(); // `{pkg}/{folderDir}` → node
  const activeFolders = new Map<string, Set<string>>(); // pkg → Set of active folderDir names

  for (const [pkg, folderMap] of pkgFolderFiles) {
    for (const [folderDir, files] of folderMap) {
      if (files.size >= 3) {
        const key = `${pkg}/${folderDir}`;
        const pkgNode = pkgNodeMap.get(pkg)!;
        const folderNode: GraphNode = {
          id: `folder:${pkg}:${folderDir}`,
          type: "folder",
          name: folderDir,
          summary: `Folder ${folderDir} in package ${pkg}`,
          tags: [],
          parentId: pkgNode.id,
        };
        folderNodeMap.set(key, folderNode);
        if (!activeFolders.has(pkg)) activeFolders.set(pkg, new Set());
        activeFolders.get(pkg)!.add(folderDir);
      }
    }
  }

  // ── Step 5: Build parentId map for all input nodes ───────────────────────────
  //
  // We use a Map<string, string> so we never touch the original node objects.
  const parentIdMap = new Map<string, string>(); // nodeId → parentId

  // Map filePath → file node id (for function/class inheritance)
  const filePathToNodeId = new Map<string, string>();
  for (const fn of fileNodes) {
    filePathToNodeId.set(fn.filePath, fn.id);
  }

  for (const node of inputNodes) {
    if (node.type === "file" && node.filePath) {
      const { pkg, rest } = extractPackageInfo(node.filePath);
      const folderDir = extractFolderDir(rest);
      const pkgNode = pkgNodeMap.get(pkg);
      if (!pkgNode) continue;

      if (folderDir && activeFolders.get(pkg)?.has(folderDir)) {
        const folderNode = folderNodeMap.get(`${pkg}/${folderDir}`);
        if (folderNode) {
          parentIdMap.set(node.id, folderNode.id);
        } else {
          parentIdMap.set(node.id, pkgNode.id);
        }
      } else {
        parentIdMap.set(node.id, pkgNode.id);
      }
    } else if ((node.type === "function" || node.type === "class") && node.filePath) {
      // Inherit parentId from the file node that contains them
      const fileNodeId = filePathToNodeId.get(node.filePath);
      if (fileNodeId) {
        const fileParentId = parentIdMap.get(fileNodeId);
        if (fileParentId) {
          parentIdMap.set(node.id, fileParentId);
        }
      }
    }
    // module/concept without filePath → no parentId (top-level)
  }

  // ── Step 6: Produce final input-node copies with parentId applied ─────────────
  const processedInputNodes: GraphNode[] = inputNodes.map((node) => {
    const pid = parentIdMap.get(node.id);
    if (pid !== undefined) {
      return { ...node, parentId: pid };
    }
    return { ...node };
  });

  // ── Step 7: Compute childCount and complexity for package / folder nodes ──────
  //
  // "direct children" = nodes whose parentId equals this node's id.
  // For packages: folders + files that point directly to the package.
  // For folders: the files inside them.
  const childrenOf = new Map<string, GraphNode[]>();

  // Seed from processedInputNodes
  for (const node of processedInputNodes) {
    if (node.parentId) {
      if (!childrenOf.has(node.parentId)) childrenOf.set(node.parentId, []);
      childrenOf.get(node.parentId)!.push(node);
    }
  }

  // Folder nodes are children of package nodes
  for (const folderNode of folderNodeMap.values()) {
    const pid = folderNode.parentId!;
    if (!childrenOf.has(pid)) childrenOf.set(pid, []);
    childrenOf.get(pid)!.push(folderNode);
  }

  // Finalize package nodes with childCount and complexity
  const finalPkgNodes: GraphNode[] = [];
  for (const pkgNode of pkgNodeMap.values()) {
    const children = childrenOf.get(pkgNode.id) ?? [];
    const childComplexities = children.map((c) => c.complexity);
    finalPkgNodes.push({
      ...pkgNode,
      childCount: children.length,
      complexity: mode(childComplexities),
    });
  }

  // Finalize folder nodes with childCount and complexity
  const finalFolderNodes: GraphNode[] = [];
  for (const folderNode of folderNodeMap.values()) {
    const children = childrenOf.get(folderNode.id) ?? [];
    const childComplexities = children.map((c) => c.complexity);
    finalFolderNodes.push({
      ...folderNode,
      childCount: children.length,
      complexity: mode(childComplexities),
    });
  }

  // ── Step 8: Pre-compute aggregated edges ─────────────────────────────────────
  //
  // For each original edge (non-aggregated), determine which packages src/tgt belong to.
  // Directional: A→B is a different bucket from B→A.

  // Build filePath → pkg map for quick lookup
  const filePathToPkg = new Map<string, string>();
  for (const fn of fileNodes) {
    const { pkg } = extractPackageInfo(fn.filePath);
    filePathToPkg.set(fn.filePath, pkg);
  }

  // Build nodeId → pkg for file-typed nodes
  const nodeIdToPkg = new Map<string, string>();
  for (const node of inputNodes) {
    if (node.filePath) {
      const { pkg } = extractPackageInfo(node.filePath);
      nodeIdToPkg.set(node.id, pkg);
    }
  }

  // Group edges by directional package pair
  const aggBuckets = new Map<string, { srcPkg: string; tgtPkg: string; edgeIds: string[] }>();

  for (const edge of idEdges) {
    if (edge.type === "aggregated") continue;
    const srcPkg = nodeIdToPkg.get(edge.source);
    const tgtPkg = nodeIdToPkg.get(edge.target);
    if (!srcPkg || !tgtPkg || srcPkg === tgtPkg) continue;

    const key = `${srcPkg}|${tgtPkg}`;
    if (!aggBuckets.has(key)) {
      aggBuckets.set(key, { srcPkg, tgtPkg, edgeIds: [] });
    }
    aggBuckets.get(key)!.edgeIds.push(edge.id!);
  }

  const aggregatedEdges: GraphEdge[] = [];
  for (const [, bucket] of aggBuckets) {
    const srcPkgNode = pkgNodeMap.get(bucket.srcPkg);
    const tgtPkgNode = pkgNodeMap.get(bucket.tgtPkg);
    if (!srcPkgNode || !tgtPkgNode) continue;

    const aggEdge: GraphEdge = {
      id: `agg:${srcPkgNode.id}:${tgtPkgNode.id}`,
      source: srcPkgNode.id,
      target: tgtPkgNode.id,
      type: "aggregated",
      direction: "forward",
      weight: Math.min(1, bucket.edgeIds.length * 0.1),
      aggregatedEdgeIds: bucket.edgeIds,
    };
    aggregatedEdges.push(aggEdge);
  }

  // ── Assemble final result ─────────────────────────────────────────────────────
  const allNodes = [...processedInputNodes, ...finalPkgNodes, ...finalFolderNodes];
  const allEdges = [...idEdges, ...aggregatedEdges];

  return { nodes: allNodes, edges: allEdges };
}
