import { useDashboardStore } from "../store";

export default function ModuleSelector() {
  const graph = useDashboardStore((s) => s.graph);
  const expandedNodeIds = useDashboardStore((s) => s.expandedNodeIds);
  const toggleNodeExpansion = useDashboardStore((s) => s.toggleNodeExpansion);
  const expandAll = useDashboardStore((s) => s.expandAll);
  const collapseAll = useDashboardStore((s) => s.collapseAll);

  if (!graph) return null;

  const packages = graph.nodes.filter((n) => n.type === "package");
  if (packages.length === 0) return null;

  const expandedSet = new Set(expandedNodeIds);

  const tree = packages.map((pkg) => {
    const folders = graph.nodes.filter(
      (n) => n.type === "folder" && n.parentId === pkg.id,
    );
    return { pkg, folders };
  });

  return (
    <div className="mb-5">
      <div className="flex items-center justify-between mb-2">
        <h3 className="text-[11px] font-semibold text-gold uppercase tracking-wider">
          Modules
        </h3>
        <div className="flex gap-1">
          <button
            onClick={expandAll}
            className="text-[9px] text-text-muted hover:text-gold transition-colors px-1.5 py-0.5 rounded bg-elevated"
          >
            Expand All
          </button>
          <button
            onClick={collapseAll}
            className="text-[9px] text-text-muted hover:text-gold transition-colors px-1.5 py-0.5 rounded bg-elevated"
          >
            Collapse All
          </button>
        </div>
      </div>

      <div className="space-y-1">
        {tree.map(({ pkg, folders }) => (
          <div key={pkg.id}>
            <button
              onClick={() => toggleNodeExpansion(pkg.id)}
              className={`w-full flex items-center gap-2 px-2 py-1.5 rounded text-left text-xs transition-colors ${
                expandedSet.has(pkg.id)
                  ? "bg-gold/10 text-gold"
                  : "text-text-secondary hover:bg-elevated"
              }`}
            >
              <input
                type="checkbox"
                checked={expandedSet.has(pkg.id)}
                onChange={() => toggleNodeExpansion(pkg.id)}
                className="accent-gold w-3 h-3"
                onClick={(e) => e.stopPropagation()}
              />
              <span className="font-medium truncate flex-1">{pkg.name}</span>
              <span className="text-[9px] text-text-muted font-mono">
                {pkg.childCount ?? 0}
              </span>
            </button>

            {expandedSet.has(pkg.id) && folders.length > 0 && (
              <div className="ml-5 mt-0.5 space-y-0.5">
                {folders.map((folder) => (
                  <button
                    key={folder.id}
                    onClick={() => toggleNodeExpansion(folder.id)}
                    className={`w-full flex items-center gap-2 px-2 py-1 rounded text-left text-[11px] transition-colors ${
                      expandedSet.has(folder.id)
                        ? "bg-gold/10 text-gold"
                        : "text-text-muted hover:bg-elevated"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={expandedSet.has(folder.id)}
                      onChange={() => toggleNodeExpansion(folder.id)}
                      className="accent-gold w-3 h-3"
                      onClick={(e) => e.stopPropagation()}
                    />
                    <span className="truncate flex-1">{folder.name}</span>
                    <span className="text-[9px] text-text-muted font-mono">
                      {folder.childCount ?? 0}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
