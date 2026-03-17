import { useState } from "react";
import { useDashboardStore } from "../store";

export default function ExpansionSummary() {
  const graph = useDashboardStore((s) => s.graph);
  const expandedNodeIds = useDashboardStore((s) => s.expandedNodeIds);
  const toggleNodeExpansion = useDashboardStore((s) => s.toggleNodeExpansion);
  const collapseAll = useDashboardStore((s) => s.collapseAll);
  const [dropdownOpen, setDropdownOpen] = useState(false);

  if (!graph || expandedNodeIds.length === 0) return null;

  const expandedNodes = graph.nodes.filter((n) =>
    expandedNodeIds.includes(n.id),
  );
  const pkgCount = expandedNodes.filter((n) => n.type === "package").length;
  const folderCount = expandedNodes.filter((n) => n.type === "folder").length;

  const parts: string[] = [];
  if (pkgCount > 0) parts.push(`${pkgCount} package${pkgCount !== 1 ? "s" : ""}`);
  if (folderCount > 0) parts.push(`${folderCount} folder${folderCount !== 1 ? "s" : ""}`);

  // Count visible leaf nodes for performance warning
  const visibleLeafCount = graph.nodes.filter((n) => {
    if (n.type === "package" || n.type === "folder") return false;
    if (!n.parentId) return true;
    return expandedNodeIds.includes(n.parentId);
  }).length;

  return (
    <div className="relative flex items-center gap-3 px-4 py-1.5 bg-surface border-b border-border-subtle text-xs">
      <button
        onClick={() => setDropdownOpen(!dropdownOpen)}
        className="text-text-secondary hover:text-gold transition-colors"
      >
        {parts.join(", ")} expanded
      </button>
      <button
        onClick={collapseAll}
        className="text-text-muted hover:text-gold transition-colors"
      >
        Collapse All
      </button>
      {visibleLeafCount > 200 && (
        <span className="text-[10px] text-gold-dim ml-auto">
          {visibleLeafCount} nodes visible — consider collapsing some packages
        </span>
      )}

      {dropdownOpen && (
        <div className="absolute top-full left-0 mt-0.5 glass rounded-lg shadow-xl p-2 min-w-[200px] z-20">
          {expandedNodes.map((node) => (
            <div
              key={node.id}
              className="flex items-center justify-between px-2 py-1 rounded hover:bg-elevated"
            >
              <span className="text-text-secondary truncate">{node.name}</span>
              <button
                onClick={() => {
                  toggleNodeExpansion(node.id);
                  if (expandedNodeIds.length <= 1) setDropdownOpen(false);
                }}
                className="text-text-muted hover:text-gold text-[10px] ml-2 shrink-0"
              >
                collapse
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
