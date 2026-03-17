import dagre from "@dagrejs/dagre";
import type { Node, Edge } from "@xyflow/react";

export const NODE_WIDTH = 280;
export const NODE_HEIGHT = 120;

export const GROUP_PADDING_TOP = 60;
export const GROUP_PADDING_SIDE = 40;
export const GROUP_PADDING_BOTTOM = 40;

export function applyDagreLayout(
  nodes: Node[],
  edges: Edge[],
  direction: "TB" | "LR" = "TB",
): { nodes: Node[]; edges: Edge[] } {
  const g = new dagre.graphlib.Graph();
  g.setDefaultEdgeLabel(() => ({}));
  g.setGraph({
    rankdir: direction,
    nodesep: 60,
    ranksep: 80,
    marginx: 20,
    marginy: 20,
  });

  nodes.forEach((node) => {
    g.setNode(node.id, { width: NODE_WIDTH, height: NODE_HEIGHT });
  });

  edges.forEach((edge) => {
    if (g.hasNode(edge.source) && g.hasNode(edge.target)) {
      g.setEdge(edge.source, edge.target);
    }
  });

  dagre.layout(g);

  const layoutedNodes = nodes.map((node) => {
    const pos = g.node(node.id);
    if (!pos) return { ...node, position: { x: 0, y: 0 } };
    return {
      ...node,
      position: {
        x: pos.x - NODE_WIDTH / 2,
        y: pos.y - NODE_HEIGHT / 2,
      },
    };
  });

  return { nodes: layoutedNodes, edges };
}

/**
 * Compute group node dimensions from its children's positions.
 * Returns { x, y, width, height } for the group node.
 */
export function computeGroupBounds(
  children: Node[],
): { x: number; y: number; width: number; height: number } {
  if (children.length === 0) {
    return {
      x: 0,
      y: 0,
      width: NODE_WIDTH + GROUP_PADDING_SIDE * 2,
      height: NODE_HEIGHT + GROUP_PADDING_TOP + GROUP_PADDING_BOTTOM,
    };
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const child of children) {
    const x = child.position.x;
    const y = child.position.y;
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x + NODE_WIDTH);
    maxY = Math.max(maxY, y + NODE_HEIGHT);
  }

  return {
    x: minX - GROUP_PADDING_SIDE,
    y: minY - GROUP_PADDING_TOP,
    width: maxX - minX + GROUP_PADDING_SIDE * 2,
    height: maxY - minY + GROUP_PADDING_TOP + GROUP_PADDING_BOTTOM,
  };
}
