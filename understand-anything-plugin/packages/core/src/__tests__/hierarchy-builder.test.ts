import { describe, it, expect } from "vitest";
import { buildHierarchy } from "../analyzer/hierarchy-builder.js";
import { GraphBuilder } from "../analyzer/graph-builder.js";
import type { GraphNode, GraphEdge } from "../types.js";

function makeFileNode(filePath: string): GraphNode {
  return {
    id: `file:${filePath}`,
    type: "file",
    name: filePath.split("/").pop()!,
    filePath,
    summary: `File ${filePath}`,
    tags: [],
    complexity: "simple",
  };
}

function makeEdge(source: string, target: string, type: string = "imports"): GraphEdge {
  return { source, target, type: type as any, direction: "forward", weight: 0.7 };
}

describe("buildHierarchy", () => {
  describe("package node creation", () => {
    it("creates package nodes from top-level directories", () => {
      const nodes = [
        makeFileNode("packages/core/src/index.ts"),
        makeFileNode("packages/core/src/types.ts"),
        makeFileNode("packages/dashboard/src/App.tsx"),
      ];

      const { nodes: result } = buildHierarchy(nodes, []);
      const pkgNodes = result.filter((n) => n.type === "package");
      const pkgNames = pkgNodes.map((n) => n.name).sort();

      expect(pkgNames).toEqual(["core", "dashboard"]);
    });

    it("handles monorepo patterns (packages/X, apps/X, libs/X)", () => {
      const nodes = [
        makeFileNode("packages/api/src/server.ts"),
        makeFileNode("apps/web/src/App.tsx"),
        makeFileNode("libs/shared/utils.ts"),
      ];

      const { nodes: result } = buildHierarchy(nodes, []);
      const pkgNodes = result.filter((n) => n.type === "package");
      const pkgNames = pkgNodes.map((n) => n.name).sort();

      expect(pkgNames).toEqual(["api", "shared", "web"]);
    });

    it("handles single-package repos (files at root level)", () => {
      const nodes = [
        makeFileNode("src/index.ts"),
        makeFileNode("src/utils.ts"),
        makeFileNode("src/types.ts"),
      ];

      const { nodes: result } = buildHierarchy(nodes, []);
      const pkgNodes = result.filter((n) => n.type === "package");

      expect(pkgNodes).toHaveLength(1);
      expect(pkgNodes[0].name).toBe("root");
    });
  });

  describe("folder node creation", () => {
    it("creates folder nodes for subdirectories within packages (3+ files)", () => {
      const nodes = [
        makeFileNode("packages/core/src/analyzer/a.ts"),
        makeFileNode("packages/core/src/analyzer/b.ts"),
        makeFileNode("packages/core/src/analyzer/c.ts"),
        makeFileNode("packages/core/src/index.ts"),
      ];

      const { nodes: result } = buildHierarchy(nodes, []);
      const folderNodes = result.filter((n) => n.type === "folder");
      const folderNames = folderNodes.map((n) => n.name);

      expect(folderNames).toContain("analyzer");
    });

    it("flattens folders with fewer than 3 files into parent package", () => {
      const nodes = [
        makeFileNode("packages/core/src/utils/a.ts"),
        makeFileNode("packages/core/src/utils/b.ts"),
        makeFileNode("packages/core/src/index.ts"),
        makeFileNode("packages/core/src/types.ts"),
        makeFileNode("packages/core/src/schema.ts"),
      ];

      const { nodes: result } = buildHierarchy(nodes, []);
      const folderNodes = result.filter((n) => n.type === "folder");
      const folderNames = folderNodes.map((n) => n.name);

      // "utils" has only 2 files → should NOT create a folder node
      expect(folderNames).not.toContain("utils");
    });

    it("skips src as a folder (it is just a convention)", () => {
      const nodes = [
        makeFileNode("packages/core/src/a.ts"),
        makeFileNode("packages/core/src/b.ts"),
        makeFileNode("packages/core/src/c.ts"),
      ];

      const { nodes: result } = buildHierarchy(nodes, []);
      const folderNodes = result.filter((n) => n.type === "folder");
      const folderNames = folderNodes.map((n) => n.name);

      expect(folderNames).not.toContain("src");
    });
  });

  describe("parentId assignment", () => {
    it("assigns parentId to file nodes pointing to folder node", () => {
      const nodes = [
        makeFileNode("packages/core/src/analyzer/a.ts"),
        makeFileNode("packages/core/src/analyzer/b.ts"),
        makeFileNode("packages/core/src/analyzer/c.ts"),
      ];

      const { nodes: result } = buildHierarchy(nodes, []);
      const folderNode = result.find((n) => n.type === "folder" && n.name === "analyzer");
      expect(folderNode).toBeDefined();

      const fileNodes = result.filter((n) => n.type === "file");
      for (const fn of fileNodes) {
        expect(fn.parentId).toBe(folderNode!.id);
      }
    });

    it("assigns parentId to file nodes directly to package when no folder", () => {
      const nodes = [
        makeFileNode("packages/core/src/utils/a.ts"),
        makeFileNode("packages/core/src/utils/b.ts"),
        makeFileNode("packages/core/src/index.ts"),
      ];

      const { nodes: result } = buildHierarchy(nodes, []);
      const pkgNode = result.find((n) => n.type === "package" && n.name === "core");
      expect(pkgNode).toBeDefined();

      // utils has 2 files → flattened, so all files point to package
      const fileInUtils = result.find((n) => n.id === "file:packages/core/src/utils/a.ts");
      expect(fileInUtils?.parentId).toBe(pkgNode!.id);
    });

    it("assigns parentId to function/class nodes from their file node", () => {
      const fileNode = makeFileNode("packages/core/src/analyzer/a.ts");
      const fnNode: GraphNode = {
        id: "fn:packages/core/src/analyzer/a.ts:myFunc",
        type: "function",
        name: "myFunc",
        filePath: "packages/core/src/analyzer/a.ts",
        summary: "A function",
        tags: [],
      };
      const nodes = [
        fileNode,
        fnNode,
        makeFileNode("packages/core/src/analyzer/b.ts"),
        makeFileNode("packages/core/src/analyzer/c.ts"),
      ];

      const { nodes: result } = buildHierarchy(nodes, []);
      const fileResult = result.find((n) => n.id === fileNode.id);
      const fnResult = result.find((n) => n.id === fnNode.id);

      expect(fnResult?.parentId).toBe(fileResult?.parentId);
    });

    it("leaves module/concept nodes without filePath as top-level (no parentId)", () => {
      const nodes = [
        makeFileNode("packages/core/src/index.ts"),
        {
          id: "concept:auth",
          type: "concept" as const,
          name: "Authentication",
          summary: "Auth concept",
          tags: [],
        },
        {
          id: "module:api",
          type: "module" as const,
          name: "API Module",
          summary: "API module",
          tags: [],
        },
      ];

      const { nodes: result } = buildHierarchy(nodes, []);
      const conceptNode = result.find((n) => n.id === "concept:auth");
      const moduleNode = result.find((n) => n.id === "module:api");

      expect(conceptNode?.parentId).toBeUndefined();
      expect(moduleNode?.parentId).toBeUndefined();
    });
  });

  describe("childCount computation", () => {
    it("computes childCount on package nodes", () => {
      const nodes = [
        makeFileNode("packages/core/src/a.ts"),
        makeFileNode("packages/core/src/b.ts"),
        makeFileNode("packages/core/src/c.ts"),
        makeFileNode("packages/core/src/d.ts"),
      ];

      const { nodes: result } = buildHierarchy(nodes, []);
      const pkgNode = result.find((n) => n.type === "package" && n.name === "core");
      expect(pkgNode).toBeDefined();
      // 4 file nodes directly under package (no subfolder since no subdir)
      expect(pkgNode!.childCount).toBe(4);
    });

    it("computes childCount on folder nodes", () => {
      const nodes = [
        makeFileNode("packages/core/src/analyzer/a.ts"),
        makeFileNode("packages/core/src/analyzer/b.ts"),
        makeFileNode("packages/core/src/analyzer/c.ts"),
      ];

      const { nodes: result } = buildHierarchy(nodes, []);
      const folderNode = result.find((n) => n.type === "folder" && n.name === "analyzer");
      expect(folderNode).toBeDefined();
      expect(folderNode!.childCount).toBe(3);
    });

    it("counts folder nodes as children of package when folder exists", () => {
      const nodes = [
        makeFileNode("packages/core/src/analyzer/a.ts"),
        makeFileNode("packages/core/src/analyzer/b.ts"),
        makeFileNode("packages/core/src/analyzer/c.ts"),
        makeFileNode("packages/core/src/index.ts"),
      ];

      const { nodes: result } = buildHierarchy(nodes, []);
      const pkgNode = result.find((n) => n.type === "package" && n.name === "core");
      expect(pkgNode).toBeDefined();
      // 1 folder node (analyzer) + 1 direct file (index.ts) = 2
      expect(pkgNode!.childCount).toBe(2);
    });
  });

  describe("complexity derivation", () => {
    it("derives complexity for package nodes from children (mode)", () => {
      const nodes = [
        { ...makeFileNode("packages/core/src/a.ts"), complexity: "simple" as const },
        { ...makeFileNode("packages/core/src/b.ts"), complexity: "simple" as const },
        { ...makeFileNode("packages/core/src/c.ts"), complexity: "complex" as const },
      ];

      const { nodes: result } = buildHierarchy(nodes, []);
      const pkgNode = result.find((n) => n.type === "package" && n.name === "core");
      expect(pkgNode).toBeDefined();
      expect(pkgNode!.complexity).toBe("simple");
    });

    it("derives complexity for folder nodes from children (mode)", () => {
      const nodes = [
        { ...makeFileNode("packages/core/src/analyzer/a.ts"), complexity: "moderate" as const },
        { ...makeFileNode("packages/core/src/analyzer/b.ts"), complexity: "moderate" as const },
        { ...makeFileNode("packages/core/src/analyzer/c.ts"), complexity: "complex" as const },
      ];

      const { nodes: result } = buildHierarchy(nodes, []);
      const folderNode = result.find((n) => n.type === "folder" && n.name === "analyzer");
      expect(folderNode).toBeDefined();
      expect(folderNode!.complexity).toBe("moderate");
    });
  });

  describe("edge ID assignment", () => {
    it("assigns IDs to edges without IDs", () => {
      const nodes = [
        makeFileNode("packages/core/src/a.ts"),
        makeFileNode("packages/core/src/b.ts"),
      ];
      const edges = [makeEdge("file:packages/core/src/a.ts", "file:packages/core/src/b.ts")];

      const { edges: result } = buildHierarchy(nodes, edges);
      expect(result[0].id).toBeDefined();
      expect(result[0].id).toBe(
        "file:packages/core/src/a.ts:file:packages/core/src/b.ts:imports"
      );
    });

    it("handles duplicate edge IDs by appending :N suffix", () => {
      const nodes = [
        makeFileNode("packages/core/src/a.ts"),
        makeFileNode("packages/core/src/b.ts"),
      ];
      const edges = [
        makeEdge("file:packages/core/src/a.ts", "file:packages/core/src/b.ts"),
        makeEdge("file:packages/core/src/a.ts", "file:packages/core/src/b.ts"),
      ];

      const { edges: result } = buildHierarchy(nodes, edges);
      const ids = result.map((e) => e.id);
      // First gets base id, second gets :1 suffix
      expect(ids[0]).toBe("file:packages/core/src/a.ts:file:packages/core/src/b.ts:imports");
      expect(ids[1]).toBe("file:packages/core/src/a.ts:file:packages/core/src/b.ts:imports:1");
    });

    it("preserves existing edge IDs", () => {
      const nodes = [
        makeFileNode("packages/core/src/a.ts"),
        makeFileNode("packages/core/src/b.ts"),
      ];
      const edges: GraphEdge[] = [
        {
          id: "my-custom-id",
          source: "file:packages/core/src/a.ts",
          target: "file:packages/core/src/b.ts",
          type: "imports",
          direction: "forward",
          weight: 0.7,
        },
      ];

      const { edges: result } = buildHierarchy(nodes, edges);
      expect(result[0].id).toBe("my-custom-id");
    });
  });

  describe("aggregated edges", () => {
    it("creates aggregated edges between packages", () => {
      const nodes = [
        makeFileNode("packages/core/src/a.ts"),
        makeFileNode("packages/dashboard/src/App.tsx"),
        makeFileNode("packages/dashboard/src/index.tsx"),
      ];
      const edges = [
        makeEdge("file:packages/dashboard/src/App.tsx", "file:packages/core/src/a.ts"),
        makeEdge("file:packages/dashboard/src/index.tsx", "file:packages/core/src/a.ts"),
      ];

      const { edges: result } = buildHierarchy(nodes, edges);
      const aggEdges = result.filter((e) => e.type === "aggregated");
      expect(aggEdges).toHaveLength(1);

      const aggEdge = aggEdges[0];
      expect(aggEdge.aggregatedEdgeIds).toHaveLength(2);
    });

    it("preserves directionality for aggregated edges (A→B separate from B→A)", () => {
      const nodes = [
        makeFileNode("packages/core/src/a.ts"),
        makeFileNode("packages/core/src/b.ts"),
        makeFileNode("packages/dashboard/src/App.tsx"),
        makeFileNode("packages/dashboard/src/index.tsx"),
        makeFileNode("packages/dashboard/src/utils.tsx"),
      ];
      const edges = [
        // dashboard → core
        makeEdge("file:packages/dashboard/src/App.tsx", "file:packages/core/src/a.ts"),
        makeEdge("file:packages/dashboard/src/index.tsx", "file:packages/core/src/a.ts"),
        // core → dashboard (reverse direction)
        makeEdge("file:packages/core/src/b.ts", "file:packages/dashboard/src/utils.tsx"),
      ];

      const { edges: result, nodes: resultNodes } = buildHierarchy(nodes, edges);
      const aggEdges = result.filter((e) => e.type === "aggregated");

      // Should have 2 separate aggregated edges (not merged)
      expect(aggEdges).toHaveLength(2);

      const pkgCore = resultNodes.find((n) => n.type === "package" && n.name === "core");
      const pkgDash = resultNodes.find((n) => n.type === "package" && n.name === "dashboard");
      expect(pkgCore).toBeDefined();
      expect(pkgDash).toBeDefined();

      const dashToCore = aggEdges.find(
        (e) => e.source === pkgDash!.id && e.target === pkgCore!.id
      );
      const coreToDash = aggEdges.find(
        (e) => e.source === pkgCore!.id && e.target === pkgDash!.id
      );

      expect(dashToCore).toBeDefined();
      expect(coreToDash).toBeDefined();
      expect(dashToCore!.aggregatedEdgeIds).toHaveLength(2);
      expect(coreToDash!.aggregatedEdgeIds).toHaveLength(1);
    });

    it("does not create aggregated edges within the same package", () => {
      const nodes = [
        makeFileNode("packages/core/src/a.ts"),
        makeFileNode("packages/core/src/b.ts"),
      ];
      const edges = [makeEdge("file:packages/core/src/a.ts", "file:packages/core/src/b.ts")];

      const { edges: result } = buildHierarchy(nodes, edges);
      const aggEdges = result.filter((e) => e.type === "aggregated");
      expect(aggEdges).toHaveLength(0);
    });
  });

  describe("GraphBuilder v1.1 integration", () => {
    it("produces version 1.1.0 graphs with edge IDs", () => {
      const builder = new GraphBuilder("test-project", "abc123");
      builder.addFile("packages/core/src/types.ts", {
        summary: "Types",
        tags: ["types"],
        complexity: "simple",
      });
      builder.addFile("packages/core/src/schema.ts", {
        summary: "Schema",
        tags: ["schema"],
        complexity: "simple",
      });
      builder.addImportEdge("packages/core/src/schema.ts", "packages/core/src/types.ts");

      const graph = builder.build();
      expect(graph.version).toBe("1.1.0");
      for (const edge of graph.edges) {
        expect(edge.id).toBeDefined();
      }
    });
  });

  describe("pure function / immutability", () => {
    it("does not mutate the input nodes", () => {
      const nodes = [makeFileNode("packages/core/src/a.ts")];
      const originalNode = { ...nodes[0] };

      buildHierarchy(nodes, []);

      expect(nodes[0]).toEqual(originalNode);
      expect(nodes[0].parentId).toBeUndefined();
    });

    it("does not mutate the input edges", () => {
      const nodes = [
        makeFileNode("packages/core/src/a.ts"),
        makeFileNode("packages/core/src/b.ts"),
      ];
      const edges = [makeEdge("file:packages/core/src/a.ts", "file:packages/core/src/b.ts")];
      const originalEdge = { ...edges[0] };

      buildHierarchy(nodes, edges);

      expect(edges[0]).toEqual(originalEdge);
      expect(edges[0].id).toBeUndefined();
    });
  });
});
