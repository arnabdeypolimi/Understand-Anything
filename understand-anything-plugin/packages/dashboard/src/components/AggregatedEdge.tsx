import { BaseEdge, getStraightPath, EdgeLabelRenderer } from "@xyflow/react";
import type { EdgeProps } from "@xyflow/react";

export default function AggregatedEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  data,
}: EdgeProps) {
  const [edgePath, labelX, labelY] = getStraightPath({
    sourceX,
    sourceY,
    targetX,
    targetY,
  });

  const count = (data?.count as number) ?? 0;

  return (
    <>
      <BaseEdge
        id={id}
        path={edgePath}
        style={{
          stroke: "rgba(212,165,116,0.5)",
          strokeWidth: Math.min(2 + count / 5, 6),
        }}
      />
      <EdgeLabelRenderer>
        <div
          style={{
            position: "absolute",
            transform: `translate(-50%, -50%) translate(${labelX}px,${labelY}px)`,
            pointerEvents: "all",
          }}
          className="text-[10px] font-mono text-gold bg-surface px-1.5 py-0.5 rounded border border-border-subtle cursor-pointer hover:bg-elevated transition-colors"
          title={(data?.tooltip as string) ?? ""}
          onClick={() => {
            const onExpandBoth = data?.onExpandBoth as ((src: string, tgt: string) => void) | undefined;
            const source = data?.sourcePackageId as string | undefined;
            const target = data?.targetPackageId as string | undefined;
            if (onExpandBoth && source && target) {
              onExpandBoth(source, target);
            }
          }}
        >
          {count} connections
        </div>
      </EdgeLabelRenderer>
    </>
  );
}
