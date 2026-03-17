import type { GraphNode, GraphEdge } from "@understand-anything/core/types";

/**
 * Check if graph version is at least major.minor.
 * Uses numeric comparison, not string comparison.
 */
export function isVersionAtLeast(version: string, major: number, minor: number): boolean {
  const parts = version.split(".").map(Number);
  if (parts[0] > major) return true;
  if (parts[0] === major && parts[1] >= minor) return true;
  return false;
}

/**
 * Get all direct children of a node by parentId.
 */
export function getChildrenOf(
  nodeId: string,
  allNodes: GraphNode[],
): GraphNode[] {
  return allNodes.filter((n) => n.parentId === nodeId);
}

/**
 * Get the set of all node IDs that should be visible given the current expansion state.
 * - Top-level nodes (no parentId) are always visible
 * - Children of expanded nodes are visible
 * - module/concept nodes without parentId are always visible
 * - If filteredNodeIds is provided, package/folder nodes with no visible children are hidden
 */
export function getVisibleNodeIds(
  allNodes: GraphNode[],
  expandedNodeIds: string[],
  filteredNodeIds?: Set<string>,
): Set<string> {
  const expandedSet = new Set(expandedNodeIds);
  const visible = new Set<string>();

  for (const node of allNodes) {
    // If persona filtering is active, skip non-package/folder nodes not in the filtered set
    if (filteredNodeIds && !filteredNodeIds.has(node.id)) {
      if (node.type !== "package" && node.type !== "folder") continue;
    }

    if (!node.parentId) {
      visible.add(node.id);
    } else if (expandedSet.has(node.parentId)) {
      visible.add(node.id);
    }
  }

  // Remove package/folder nodes that have zero visible children
  if (filteredNodeIds) {
    for (const node of allNodes) {
      if (node.type !== "package" && node.type !== "folder") continue;
      if (!visible.has(node.id)) continue;

      const isExpanded = expandedSet.has(node.id);
      if (isExpanded) {
        // Expanded: hide if no visible children
        const hasVisibleChild = allNodes.some(
          (n) => n.parentId === node.id && visible.has(n.id) && n.id !== node.id,
        );
        if (!hasVisibleChild) visible.delete(node.id);
      } else {
        // Collapsed: hide if no children pass the persona filter
        const hasAnyChild = allNodes.some(
          (n) => n.parentId === node.id && filteredNodeIds.has(n.id),
        );
        if (!hasAnyChild) visible.delete(node.id);
      }
    }
  }

  return visible;
}

/**
 * Compute visible edges based on which nodes are visible.
 * - If both source and target are visible, show the original edge
 * - Aggregated edges only show when at least one endpoint is collapsed
 * - Hide aggregated edges when both packages are expanded (individual edges shown instead)
 */
export function getVisibleEdges(
  allEdges: GraphEdge[],
  visibleNodeIds: Set<string>,
  expandedNodeIds: string[],
): GraphEdge[] {
  const expandedSet = new Set(expandedNodeIds);

  return allEdges.filter((edge) => {
    const srcVisible = visibleNodeIds.has(edge.source);
    const tgtVisible = visibleNodeIds.has(edge.target);

    if (!srcVisible || !tgtVisible) return false;

    if (edge.type === "aggregated") {
      const srcExpanded = expandedSet.has(edge.source);
      const tgtExpanded = expandedSet.has(edge.target);
      return !srcExpanded || !tgtExpanded;
    }

    return true;
  });
}

/**
 * Find all ancestor package/folder IDs for a given node.
 * Used for auto-expanding when searching.
 */
export function getAncestorIds(
  nodeId: string,
  allNodes: GraphNode[],
): string[] {
  const nodeMap = new Map(allNodes.map((n) => [n.id, n]));
  const ancestors: string[] = [];
  let current = nodeMap.get(nodeId);

  while (current?.parentId) {
    ancestors.push(current.parentId);
    current = nodeMap.get(current.parentId);
  }

  return ancestors;
}

/**
 * Count leaf (non-group) nodes that would be visible.
 * Used for the 200-node cap check.
 */
export function countVisibleLeafNodes(
  allNodes: GraphNode[],
  visibleNodeIds: Set<string>,
): number {
  return allNodes.filter(
    (n) =>
      visibleNodeIds.has(n.id) &&
      n.type !== "package" &&
      n.type !== "folder",
  ).length;
}
