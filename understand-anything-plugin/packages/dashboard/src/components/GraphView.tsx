import { useCallback, useEffect, useMemo, useDeferredValue } from "react";
import {
  ReactFlow,
  useNodesState,
  useEdgesState,
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
} from "@xyflow/react";
import type { Edge, Node } from "@xyflow/react";
import "@xyflow/react/dist/style.css";

import CustomNode from "./CustomNode";
import type { CustomFlowNode } from "./CustomNode";
import AggregatedEdge from "./AggregatedEdge";
import { useDashboardStore } from "../store";
import { applyDagreLayout, NODE_WIDTH, NODE_HEIGHT, computeGroupBounds } from "../utils/layout";
import { getVisibleNodeIds, getVisibleEdges, isVersionAtLeast } from "../utils/graph-helpers";

const LAYER_PADDING = 40;

const LAYER_COLORS = [
  "rgba(139,92,246,0.6)", "rgba(59,130,246,0.6)", "rgba(16,185,129,0.6)",
  "rgba(245,158,11,0.6)", "rgba(239,68,68,0.6)", "rgba(236,72,153,0.6)",
  "rgba(20,184,166,0.6)", "rgba(99,102,241,0.6)",
];

const nodeTypes = { custom: CustomNode };
const edgeTypes = { aggregated: AggregatedEdge };

export default function GraphView() {
  const graph = useDashboardStore((s) => s.graph);
  const selectedNodeId = useDashboardStore((s) => s.selectedNodeId);
  const searchResults = useDashboardStore((s) => s.searchResults);
  const selectNode = useDashboardStore((s) => s.selectNode);
  const openCodeViewer = useDashboardStore((s) => s.openCodeViewer);
  const showLayers = useDashboardStore((s) => s.showLayers);
  const tourHighlightedNodeIds = useDashboardStore((s) => s.tourHighlightedNodeIds);
  const persona = useDashboardStore((s) => s.persona);
  const expandedNodeIds = useDashboardStore((s) => s.expandedNodeIds);
  const deferredExpandedNodeIds = useDeferredValue(expandedNodeIds);
  const toggleNodeExpansion = useDashboardStore((s) => s.toggleNodeExpansion);

  const handleNodeSelect = useCallback(
    (nodeId: string) => {
      selectNode(nodeId);
      openCodeViewer(nodeId);
    },
    [selectNode, openCodeViewer],
  );

  const { initialNodes, initialEdges } = useMemo(() => {
    if (!graph)
      return {
        initialNodes: [] as (CustomFlowNode | Node)[],
        initialEdges: [] as Edge[],
      };

    // Filter nodes and edges based on persona
    const filteredGraphNodes =
      persona === "non-technical"
        ? graph.nodes.filter(
            (n) =>
              n.type === "concept" || n.type === "module" || n.type === "file",
          )
        : graph.nodes;

    const filteredNodeIds = new Set(filteredGraphNodes.map((n) => n.id));
    const filteredGraphEdges =
      persona === "non-technical"
        ? graph.edges.filter(
            (e) => filteredNodeIds.has(e.source) && filteredNodeIds.has(e.target),
          )
        : graph.edges;

    const isV11 = isVersionAtLeast(graph.version, 1, 1);

    if (isV11) {
      // --- v1.1+ hierarchy-aware rendering ---

      // 1. Get visible nodes based on expansion state
      const personaFilteredNodeIds = new Set(filteredGraphNodes.map((n) => n.id));
      const visibleNodeIds = getVisibleNodeIds(graph.nodes, deferredExpandedNodeIds, personaFilteredNodeIds);
      const visibleGraphNodes = filteredGraphNodes.filter((n) => visibleNodeIds.has(n.id));
      const visibleGraphEdges = getVisibleEdges(filteredGraphEdges, visibleNodeIds, deferredExpandedNodeIds);

      // Build layer color map if layers are shown
      const layers = graph.layers ?? [];
      let nodeToLayerColor: Map<string, string> | undefined;
      if (showLayers && layers.length > 0) {
        nodeToLayerColor = new Map();
        layers.forEach((layer, idx) => {
          const color = LAYER_COLORS[idx % LAYER_COLORS.length];
          for (const nid of layer.nodeIds) {
            nodeToLayerColor!.set(nid, color);
          }
        });
      }

      // 2. Create flow nodes for all visible nodes
      const expandedSet = new Set(deferredExpandedNodeIds);
      const immediateExpandedSet = new Set(expandedNodeIds);
      const flowNodes: CustomFlowNode[] = visibleGraphNodes.map((node) => {
        const matchResult = searchResults.find((r) => r.nodeId === node.id);
        const isExpandable = node.type === "package" || node.type === "folder";
        return {
          id: node.id,
          type: "custom" as const,
          position: { x: 0, y: 0 },
          data: {
            label: node.name ?? node.id,
            nodeType: node.type,
            summary: node.summary,
            complexity: node.complexity,
            isHighlighted: !!matchResult,
            searchScore: matchResult?.score,
            isSelected: selectedNodeId === node.id,
            isTourHighlighted: tourHighlightedNodeIds.includes(node.id),
            onNodeClick: handleNodeSelect,
            childCount: isExpandable ? node.childCount : undefined,
            isExpanded: isExpandable ? immediateExpandedSet.has(node.id) : undefined,
            onToggleExpand: isExpandable ? toggleNodeExpansion : undefined,
            layerColor: nodeToLayerColor?.get(node.id),
          },
        };
      });

      // 3. Create flow edges
      const flowEdges: Edge[] = visibleGraphEdges.map((edge, i) => {
        if (edge.type === "aggregated") {
          return {
            id: edge.id ?? `e-${i}`,
            source: edge.source,
            target: edge.target,
            type: "aggregated",
            data: {
              count: edge.aggregatedEdgeIds?.length ?? 0,
              tooltip: edge.description ?? "",
              sourcePackageId: edge.source,
              targetPackageId: edge.target,
              onExpandBoth: (src: string, tgt: string) => {
                toggleNodeExpansion(src);
                toggleNodeExpansion(tgt);
              },
            },
          };
        }
        return {
          id: edge.id ?? `e-${i}`,
          source: edge.source,
          target: edge.target,
          label: edge.type,
          animated: edge.type === "calls",
          style: {
            stroke: "rgba(212,165,116,0.3)",
            strokeWidth: 1.5,
          },
          labelStyle: { fill: "#a39787", fontSize: 10 },
        };
      });

      // 4. Separate expanded parents from regular nodes
      const expandedParentIds = new Set(
        visibleGraphNodes
          .filter((n) => (n.type === "package" || n.type === "folder") && expandedSet.has(n.id))
          .map((n) => n.id),
      );

      // Regular nodes = not expanded parents, not direct children of expanded parents
      const regularFlowNodes = flowNodes.filter(
        (n) =>
          !expandedParentIds.has(n.id) &&
          !visibleGraphNodes.find(
            (gn) => gn.id === n.id && gn.parentId && expandedParentIds.has(gn.parentId),
          ),
      );

      // 5. Layout regular nodes
      const regularEdges = flowEdges.filter(
        (e) =>
          regularFlowNodes.some((n) => n.id === e.source) &&
          regularFlowNodes.some((n) => n.id === e.target),
      );
      const laidRegular = applyDagreLayout(regularFlowNodes, regularEdges);

      // 6. For each expanded parent, layout children and create group
      const groupNodes: Node[] = [];
      const childNodes: CustomFlowNode[] = [];

      for (const parentId of expandedParentIds) {
        const children = flowNodes.filter((n) => {
          const gn = visibleGraphNodes.find((g) => g.id === n.id);
          return gn?.parentId === parentId;
        });

        if (children.length === 0) continue;

        const childEdges = flowEdges.filter(
          (e) =>
            children.some((c) => c.id === e.source) &&
            children.some((c) => c.id === e.target),
        );
        const laidChildren = applyDagreLayout(children, childEdges);
        const bounds = computeGroupBounds(laidChildren.nodes);

        // Find position for the group in the regular layout
        const parentRegularNode = laidRegular.nodes.find((n) => n.id === parentId);
        const groupX = parentRegularNode?.position.x ?? 0;
        const groupY = parentRegularNode?.position.y ?? 0;

        const graphNode = visibleGraphNodes.find((n) => n.id === parentId);

        groupNodes.push({
          id: parentId,
          type: "group",
          position: { x: groupX, y: groupY },
          data: { label: graphNode?.name ?? parentId },
          style: {
            width: bounds.width,
            height: bounds.height,
            backgroundColor: "rgba(212,165,116,0.05)",
            borderRadius: 12,
            border: "2px dashed rgba(212,165,116,0.25)",
            padding: 8,
            fontSize: 13,
            fontWeight: 600,
            color: "#d4a574",
          },
        });

        // Adjust children to be relative to group
        for (const child of laidChildren.nodes as CustomFlowNode[]) {
          childNodes.push({
            ...child,
            parentId: parentId,
            extent: "parent" as const,
            position: {
              x: child.position.x - bounds.x,
              y: child.position.y - bounds.y,
            },
          });
        }
      }

      // 7. Remove expanded parents from regular layout (they became groups)
      const ungroupedNodes = (laidRegular.nodes as CustomFlowNode[]).filter(
        (n) => !expandedParentIds.has(n.id),
      );

      // 8. Assemble: groups first, then their children, then ungrouped
      const allNodes: (CustomFlowNode | Node)[] = [
        ...groupNodes,
        ...childNodes,
        ...ungroupedNodes,
      ];

      return { initialNodes: allNodes, initialEdges: flowEdges };
    }

    // --- Pre-v1.1 backward-compatible rendering (layer-based groups) ---

    const flowNodes: CustomFlowNode[] = filteredGraphNodes.map((node) => {
      const matchResult = searchResults.find((r) => r.nodeId === node.id);
      return {
        id: node.id,
        type: "custom" as const,
        position: { x: 0, y: 0 },
        data: {
          label: node.name ?? node.filePath?.split("/").pop() ?? node.id,
          nodeType: node.type,
          summary: node.summary,
          complexity: node.complexity,
          isHighlighted: !!matchResult,
          searchScore: matchResult?.score,
          isSelected: selectedNodeId === node.id,
          isTourHighlighted: tourHighlightedNodeIds.includes(node.id),
          onNodeClick: handleNodeSelect,
        },
      };
    });

    const flowEdges: Edge[] = filteredGraphEdges.map((edge, i) => ({
      id: `e-${i}`,
      source: edge.source,
      target: edge.target,
      label: edge.type,
      animated: edge.type === "calls",
      style: { stroke: "rgba(212,165,116,0.3)", strokeWidth: 1.5 },
      labelStyle: { fill: "#a39787", fontSize: 10 },
    }));

    // Run dagre layout on all nodes (without groups)
    const laid = applyDagreLayout(flowNodes, flowEdges);
    const laidNodes = laid.nodes as CustomFlowNode[];

    const layers = graph.layers ?? [];
    if (!showLayers || layers.length === 0) {
      return { initialNodes: laidNodes, initialEdges: laid.edges };
    }

    // Build a map of nodeId -> layer for quick lookup
    const nodeToLayer = new Map<string, string>();
    for (const layer of layers) {
      for (const nodeId of layer.nodeIds) {
        nodeToLayer.set(nodeId, layer.id);
      }
    }

    // Create group nodes and adjust member positions
    const groupNodes: Node[] = [];
    const adjustedNodes: (CustomFlowNode | Node)[] = [];

    for (let layerIdx = 0; layerIdx < layers.length; layerIdx++) {
      const layer = layers[layerIdx];
      const memberNodes = laidNodes.filter((n) =>
        layer.nodeIds.includes(n.id),
      );

      if (memberNodes.length === 0) continue;

      // Compute bounding box around member nodes
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;

      for (const node of memberNodes) {
        const x = node.position.x;
        const y = node.position.y;
        minX = Math.min(minX, x);
        minY = Math.min(minY, y);
        maxX = Math.max(maxX, x + NODE_WIDTH);
        maxY = Math.max(maxY, y + NODE_HEIGHT);
      }

      // Group node position = top-left with padding
      const groupX = minX - LAYER_PADDING;
      const groupY = minY - LAYER_PADDING - 24; // extra space for label
      const groupWidth = maxX - minX + LAYER_PADDING * 2;
      const groupHeight = maxY - minY + LAYER_PADDING * 2 + 24;

      // Create the group node
      groupNodes.push({
        id: layer.id,
        type: "group",
        position: { x: groupX, y: groupY },
        data: { label: layer.name },
        style: {
          width: groupWidth,
          height: groupHeight,
          backgroundColor: "rgba(212,165,116,0.05)",
          borderRadius: 12,
          border: `2px dashed rgba(212,165,116,0.25)`,
          padding: 8,
          fontSize: 13,
          fontWeight: 600,
          color: "#d4a574",
        },
      });

      // Adjust member node positions to be relative to the group
      for (const node of memberNodes) {
        adjustedNodes.push({
          ...node,
          parentId: layer.id,
          extent: "parent" as const,
          position: {
            x: node.position.x - groupX,
            y: node.position.y - groupY,
          },
        });
      }
    }

    // Add nodes that are not in any layer (keep original positions)
    for (const node of laidNodes) {
      if (!nodeToLayer.has(node.id)) {
        adjustedNodes.push(node);
      }
    }

    // Group nodes must come before their children in the array
    const allNodes: (CustomFlowNode | Node)[] = [
      ...groupNodes,
      ...adjustedNodes,
    ];

    return { initialNodes: allNodes, initialEdges: laid.edges };
  }, [graph, searchResults, selectedNodeId, showLayers, tourHighlightedNodeIds, persona, handleNodeSelect, expandedNodeIds, deferredExpandedNodeIds, toggleNodeExpansion]);

  const [nodes, setNodes, onNodesChange] = useNodesState(initialNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(initialEdges);

  useEffect(() => {
    setNodes(initialNodes);
  }, [initialNodes, setNodes]);

  useEffect(() => {
    setEdges(initialEdges);
  }, [initialEdges, setEdges]);

  const onNodeClick = useCallback(
    (_: React.MouseEvent, node: { id: string }) => {
      const graphNode = graph?.nodes.find((n) => n.id === node.id);
      if (!graphNode) return;
      if (graphNode.type === "package" || graphNode.type === "folder") {
        selectNode(node.id);
        return;
      }
      const isGroupNode = graph?.layers?.some((l) => l.id === node.id);
      if (isGroupNode) return;
      selectNode(node.id);
      openCodeViewer(node.id);
    },
    [selectNode, openCodeViewer, graph],
  );

  const onPaneClick = useCallback(() => {
    selectNode(null);
  }, [selectNode]);

  if (!graph) {
    return (
      <div className="h-full w-full flex items-center justify-center bg-root rounded-lg">
        <p className="text-text-muted text-sm">No knowledge graph loaded</p>
      </div>
    );
  }

  return (
    <div className="h-full w-full">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onNodeClick={onNodeClick}
        onPaneClick={onPaneClick}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        fitView
        colorMode="dark"
      >
        <Background variant={BackgroundVariant.Dots} color="rgba(212,165,116,0.15)" gap={20} size={1} />
        <Controls />
        <MiniMap
          nodeColor="#1a1a1a"
          maskColor="rgba(10,10,10,0.7)"
          className="!bg-surface !border !border-border-subtle"
        />
      </ReactFlow>
    </div>
  );
}
