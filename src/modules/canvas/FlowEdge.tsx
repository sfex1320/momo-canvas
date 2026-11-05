/**
 * 画布连线（自定义边）— LibLib 式三件事：
 * 1. 贴框：端点沿端口方向向节点内侧多伸 10px（被卡片盖住一截），连线必然「碰到」节点外框，不再留缝；
 * 2. 剪刀：在未被节点遮挡的连线上悬停片刻，浮出圆形剪刀钮，点击剪断这条连线（可 Ctrl+Z 撤销）；
 * 3. 脉冲：节点被选中时，与它相连的连线出现流光脉冲，方向 = 上游 → 下游。
 */
import { memo, useMemo, useState } from "react";
import { BaseEdge, EdgeLabelRenderer, getBezierPath, Position, useStore, useStoreApi, type EdgeProps } from "@xyflow/react";
import { useBoard } from "../../core/stores/boardStore";
import { IcScissors } from "../../ui/icons";
import { findVisibleEdgeCutPositions, type EdgeCutObstacle } from "./edgeCutPlacement";

/** 端点向节点内侧多伸的距离（px），盖住缝隙 */
const REACH = 10;

// 同一帧所有连线共用节点占位矩形，避免大画布拖动时每条边都重新构建整份列表。
const obstacleCache = new WeakMap<object, { lookup: object; obstacles: EdgeCutObstacle[] }>();

/** 把端点沿「节点内侧」方向推进：口在左侧则内侧为 +x，右侧为 -x，上侧 +y，下侧 -y */
const into = (x: number, y: number, pos: Position): [number, number] => {
  switch (pos) {
    case Position.Left:
      return [x + REACH, y];
    case Position.Right:
      return [x - REACH, y];
    case Position.Top:
      return [x, y + REACH];
    case Position.Bottom:
      return [x, y - REACH];
  }
};

export const FlowEdge = memo(function FlowEdge({
  id,
  source,
  target,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
}: EdgeProps) {
  const [showCuts, setShowCuts] = useState(false);
  // 脉冲开关：任一相连节点被选中即亮（布尔选择器，不变不触发重渲染）
  const pulsing = useBoard((s) => s.nodes.some((n) => n.selected && (n.id === source || n.id === target)));
  // 拖动期间停订整组节点并隐藏剪刀；松手后按最新占位重算，路径仍随端点实时更新。
  const nodes = useStore((s) => s.nodes.some((node) => node.dragging) ? null : s.nodes);
  const store = useStoreApi();

  const [sx, sy] = into(sourceX, sourceY, sourcePosition);
  const [tx, ty] = into(targetX, targetY, targetPosition);
  const [path, labelX, labelY] = getBezierPath({
    sourceX: sx,
    sourceY: sy,
    sourcePosition,
    targetX: tx,
    targetY: ty,
    targetPosition,
  });
  const cutPositions = useMemo(() => {
    if (!nodes) return [];
    const lookup = store.getState().nodeLookup;
    let cached = obstacleCache.get(nodes);
    if (!cached || cached.lookup !== lookup) {
      const obstacles = nodes.flatMap((node) => {
        if (node.hidden || node.style?.display === "none") return [];
        const internal = lookup.get(node.id);
        if (!internal) return [];
        const width = internal.measured.width ?? internal.width;
        const height = internal.measured.height ?? internal.height;
        if (!width || !height) return [];
        return [{ ...internal.internals.positionAbsolute, width, height }];
      });
      cached = { lookup, obstacles };
      obstacleCache.set(nodes, cached);
    }
    return findVisibleEdgeCutPositions(path, { x: labelX, y: labelY }, cached.obstacles);
  }, [nodes, store, path, labelX, labelY]);

  const cut = () => {
    useBoard.getState().onEdgesChange([{ type: "remove", id }]);
  };

  return (
    <>
      <BaseEdge id={id} path={path} />
      {pulsing ? <path d={path} className="medge-flow" /> : null}
      {cutPositions.length > 0 && (
        <EdgeLabelRenderer>
          {cutPositions.map((position, index) => (
            <div
              key={`${id}-cut-${index}`}
              className={`edge-cut nodrag nowheel${showCuts ? " edge-hover" : ""}`}
              data-edge-id={id}
              onMouseEnter={() => setShowCuts(true)}
              onMouseLeave={() => setShowCuts(false)}
              style={{ transform: `translate(-50%, -50%) translate(${position.x}px, ${position.y}px)` }}
            >
              <button className="edge-cut-btn" title="剪断连线" aria-label={`剪断连线（可见线段 ${index + 1}）`} onClick={cut}>
                <IcScissors size={13} />
              </button>
            </div>
          ))}
        </EdgeLabelRenderer>
      )}
    </>
  );
});
