import { useCallback, useEffect, useRef } from 'react';
import { useReactFlow, useStoreApi } from '@xyflow/react';
import { getAgentRunUpdates, subscribeAgentRunUpdates } from '../../core/agentRuntime/agentRunUpdates';
import { useBoard } from '../../core/stores/boardStore';
import { createAgentArrangeAutoFit } from './agentArrangeAutoFit';

/** 放在画布而非任务卡：面板收起时仍能观察排版，重载不重放旧记录。 */
export function useAgentArrangeAutoFit() {
  const { fitView, getInternalNode } = useReactFlow();
  const flowStore = useStoreApi();
  const controller = useRef<ReturnType<typeof createAgentArrangeAutoFit> | null>(null);
  useEffect(() => {
    const current = createAgentArrangeAutoFit({
      activeBoardId: () => useBoard.getState().activeId,
      boardNode: id => useBoard.getState().nodes.find(node => node.id === id),
      flowNode: id => getInternalNode(id),
      fitView,
      requestFrame: callback => requestAnimationFrame(callback),
      cancelFrame: id => cancelAnimationFrame(id),
    }, getAgentRunUpdates());
    controller.current = current;
    const offRuns = subscribeAgentRunUpdates(runs => current.update(runs));
    const offBoard = useBoard.subscribe((state, previous) => {
      if (state.activeId !== previous.activeId) current.boardChanged();
      else if (state.nodes !== previous.nodes) current.measurementsChanged();
    });
    const offFlow = flowStore.subscribe(() => current.measurementsChanged());
    return () => { offRuns(); offBoard(); offFlow(); current.dispose(); if (controller.current === current) controller.current = null; };
  }, [fitView, getInternalNode, flowStore]);
  return useCallback(() => controller.current?.userMoved(), []);
}
