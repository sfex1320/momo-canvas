/** 旧矢量节点沿用画布结果和单步撤销，参数与selfSig保持原样。 */
import { useBoard } from '../../core/stores/boardStore';
import { collectUpstream } from '../../core/runner';
import type { VectorizeData } from '../../core/types';
import { VectorBackgroundControls } from './VectorBackgroundControls';

export function VectorBackgroundLegacy({ nodeId }: { nodeId: string }) {
  const nodes = useBoard(s => s.nodes), boardId = useBoard(s => s.activeId);
  const node = nodes.find(n => n.id === nodeId), data = node?.data as VectorizeData | undefined;
  const svg = data?.svg, sourceSrc = svg ? collectUpstream(nodeId).images[0] : undefined;
  if (!svg) return <p className="gp-hint">请先生成矢量结果。</p>;
  return <VectorBackgroundControls svg={svg} sourceSrc={sourceSrc} nodeId={nodeId} boardId={boardId} disabled={data?.status === 'running'} onApply={async (result, signal) => {
    signal.throwIfAborted();
    const state = useBoard.getState(), live = state.nodes.find(n => n.id === nodeId);
    if (state.activeId !== boardId || live?.type !== 'vectorize' || live.data.svg !== svg || live.data.status === 'running' || collectUpstream(nodeId).images[0] !== sourceSrc) throw Error('画布、源图或矢量结果已变化，请重新调整背景');
    state.updateData(nodeId, { svg: result.svg, result: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(result.svg)}`, resultW: result.width, resultH: result.height,
      pathCount: (new DOMParser().parseFromString(result.svg, 'image/svg+xml').querySelectorAll('path,rect,circle,ellipse,polygon,polyline,line,text')).length,
      report: result.summary, reportDetail: `${result.summary}\n前景复检：${result.comparison.pixels} 像素，超容差 ${result.comparison.changedPixels} 像素，最大通道差 ${result.comparison.maxDifference}。${result.warning ?? ''}\n可用画布撤销恢复调整前结果。`,
      productionReady: false, qualityScore: undefined,
    }, { commit: true, historyStep: true, result: true, boardId });
  }} />;
}
