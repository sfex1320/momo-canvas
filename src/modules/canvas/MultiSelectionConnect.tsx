/** 拖线起点冻结选区；直接连线、强吸附和快速添加使用同一批节点。 */
import { useCallback, useRef } from 'react';
import { getBezierPath, type Connection, type ConnectionLineComponentProps, type OnConnectStart } from '@xyflow/react';
import { useBoard, NODE_INPUTS, outPortType, wouldCycle } from '../../core/stores/boardStore';
import type { NodeKind } from '../../core/types';
import { hasSelectionOutput, planSelectionConnections } from '../../core/multiConnect';

export type SelectionConnectionDrag = { id: string; direction: 'source' | 'target'; ids: string[]; boardId: string };
export function useSelectionConnection() {
  const drag = useRef<SelectionConnectionDrag | null>(null);
  const onConnectStart: OnConnectStart = useCallback((_event, params) => {
    const board = useBoard.getState(), origin = board.nodes.find(n => n.id === params.nodeId);
    if (!origin || !params.handleType) { drag.current = null; return; }
    drag.current = { id: origin.id, direction: params.handleType, boardId: board.activeId,
      ids: origin.selected ? board.nodes.filter(n => n.selected).map(n => n.id) : [origin.id] };
  }, []);
  const onConnect = useCallback((conn: Connection) => {
    const board = useBoard.getState(), from = drag.current;
    if (from && from.boardId !== board.activeId) return;
    if (from && from.ids.length >= 2) board.connectSelection(conn, from.id, from.direction, from.ids);
    else board.onConnect(conn);
  }, []);
  const isValidConnection = useCallback((conn: Connection | { source: string; target: string }) => {
    const board = useBoard.getState(), from = drag.current;
    if (from && from.boardId !== board.activeId) return false;
    return planSelectionConnections({ nodes: board.nodes, edges: board.edges,
      conn: { ...conn, sourceHandle: 'out', targetHandle: 'in' }, originId: from?.id ?? conn.source,
      direction: from?.direction ?? 'source', selectedIds: from?.ids ?? [conn.source],
      output: node => hasSelectionOutput(node, board.nodes, n => !!outPortType(n.type, n.data)),
      input: node => Object.values(NODE_INPUTS[node.type] ?? {}).some(Boolean), wouldCycle }).connected > 0;
  }, []);
  return { drag, onConnectStart, onConnect, isValidConnection };
}

export function MultiSelectionConnectionLine({ fromX, fromY, toX, toY, fromPosition, toPosition, fromNode, fromHandle }: ConnectionLineComponentProps) {
  const count = useBoard(s => {
    const origin = s.nodes.find(n => n.id === fromNode.id);
    if (!origin?.selected) return 1;
    return s.nodes.filter(n => n.selected && (fromHandle?.type === 'target'
      ? n.type !== 'group' && Object.keys(NODE_INPUTS[n.type as NodeKind] ?? {}).length > 0
      : hasSelectionOutput(n, s.nodes, item => !!outPortType(item.type, item.data)))).length;
  });
  const [path, labelX, labelY] = getBezierPath({ sourceX: fromX, sourceY: fromY, sourcePosition: fromPosition, targetX: toX, targetY: toY, targetPosition: toPosition });
  return <g><path className="react-flow__connection-path" d={path} fill="none" stroke="var(--accent)" strokeWidth={2} />{count > 1 && <text x={labelX} y={labelY - 14} textAnchor="middle" className="multi-connect-label">连接 {count} 个节点</text>}</g>;
}
