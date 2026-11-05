import type { SceneCompositeData } from '../types';
import { useBoard } from '../stores/boardStore';
import { resolveModelCard } from '../stores/settingsStore';
import { useAssets } from '../stores/assetStore';
import { useUsage } from '../stores/usageStore';
import { generateImage } from '../imageGeneration';
import { assetUrl } from '../services/assetFiles';
import { budgetGate } from '../capability/budget';
import { estimateCost } from '../pricing';
import { acquireSlot, beginTask, endTask, taskSignal, isAbortError } from '../runControl';
import { imageDims } from '../imageInfo';
import { isTauri, errMsg } from '../utils';
import { compactError } from '../errorText';
import { normalizeScene } from './state';
import { resolveSceneInputs, sceneSources } from './bindings';
import { backgroundSourceKey, hasCurrentFusion, sceneBackgrounds } from './background';
import { SceneJobGate } from './jobs';
import { sceneModelImage, assertSceneImageCapacity } from './modelImages';

const gate = new SceneJobGate();
const pending = new Map<string, { key: string; promise: Promise<void>; current: () => boolean; cancel: () => void }>();
let watching = false;
function read(id: string, boardId = useBoard.getState().activeId) {
  const state=useBoard.getState(),board=state.activeId===boardId?state:state.boards[boardId],node=board?.nodes.find(n=>n.id===id&&n.type==='sceneComposite');
  if (!node) throw new Error('背景融合节点已删除或画布已切换');
  const data = resolveSceneInputs(normalizeScene(node.data as Partial<SceneCompositeData>), sceneSources(board!.nodes,board!.edges,id));
  if (data.error?.includes('来源') || data.error?.startsWith('数据无效：')) throw new Error(data.error);
  return data;
}
const patch = (id: string, data: Partial<SceneCompositeData>) => useBoard.getState().updateData(id, data, { result: true });

/** 只对来源版本变化执行一次背景融合；预览和拖动不提交绘图请求。 */
export function fuseSceneBackground(id: string, force = false): Promise<void> {
  if (!watching) {
    watching = true;
    useBoard.subscribe(() => { for (const job of pending.values()) if (!job.current()) job.cancel(); });
  }
  const boardId = useBoard.getState().activeId, scope = `${boardId}:${id}`;
  let initial: SceneCompositeData;
  try { initial = read(id, boardId); } catch { return Promise.resolve(); }
  if (initial.backgroundMode === 'layout' || sceneBackgrounds(initial).length < 2) return Promise.resolve();
  const key = backgroundSourceKey(initial), existing = pending.get(scope);
  if (existing?.key === key && !force) return existing.promise;
  existing?.cancel();
  if (!force && hasCurrentFusion(initial) && initial.fusionStatus !== 'error') return Promise.resolve();
  if (!force && initial.fusionAttempt === key && initial.fusionStatus === 'error') return Promise.resolve();
  const fingerprint = () => { try { return backgroundSourceKey(read(id, boardId)); } catch { return undefined; } };
  const ownedSignal = beginTask(`${id}:scene-fusion`, '背景智能融合',{nodeId:id,boardId,editor:'scene'});
  const job = gate.begin(scope, key, fingerprint, ownedSignal);
  const parentSignal = taskSignal(id), cancelFromParent = () => gate.cancel(scope);
  parentSignal?.addEventListener('abort', cancelFromParent, { once: true });
  if (parentSignal?.aborted) cancelFromParent();
  // 异步起步确保订阅能看到任务归属，避免同步写状态触发重复提交。
  const promise = Promise.resolve().then(async () => {
    let release: (() => void) | undefined;
    try {
      if (!job.current()) return;
      patch(id, { fusionStatus: 'running', fusionError: undefined, fusionAttempt: key });
      const card = resolveModelCard('image', initial.fusionModelId);
      const backgrounds = sceneBackgrounds(initial);
      let template: string | undefined;
      if (card.protocol.startsWith('custom:')) {
        const proto = await (await import('../services/customProto')).resolveCustomProto(card.protocol, 'image');
        template = `${proto.submit.url} ${proto.submit.body ?? ''}`;
      }
      assertSceneImageCapacity(card.protocol, backgrounds.length, template);
      job.signal.throwIfAborted();
      const budget = budgetGate(estimateCost(card.model, { images: 1 }), '背景智能融合', { billing: card.protocol === 'codex' ? 'subscription' : undefined });
      if (budget.block) throw new Error(budget.block);
      if (budget.confirm && !window.confirm(budget.confirm)) throw new DOMException('已取消背景融合', 'AbortError');
      if (!taskSignal(id)) release = await acquireSlot(job.signal);
      job.signal.throwIfAborted();
      const references = await Promise.all(backgrounds.map(b => sceneModelImage(b.src, job.signal)));
      if (!job.current()) return;
      const prompt = `将提供的 ${backgrounds.length} 张背景照片融合为一个自然、连续且尽量无可见接缝的实景。第一张确定主场景、镜头与主体建筑；后续照片补充环境内容。识别重叠区域并对齐透视、尺度、地平线、光照和色温，避免复制同一物体。没有重叠区域时建立合理空间过渡，禁止做分屏、拼贴画、边框或硬切接缝。保留各照片关键环境特征，不加入产品、人物或文字标注。输出一张可继续放置产品的完整背景。背景顺序：${backgrounds.map((b, i) => `图${i + 1}：${b.label}`).join('；')}。`;
      const start = Date.now();
      let images: string[];
      try {
        images = await generateImage(card, { operation: 'edit', prompt, refImages: references, n: 1, signal: job.signal, newConversation: true });
        useUsage.getState().record(card, { ok: true, images: images.length, durMs: Date.now() - start });
      } catch (e) { if (!isAbortError(e)) useUsage.getState().record(card, { ok: false, durMs: Date.now() - start }); throw e; }
      if (!job.current()) return;
      const src = images[0];
      if (!src) throw new Error('背景融合模型没有返回图片');
      const size = await imageDims(src);
      if (!size || size.w * size.h > 32_000_000 || Math.max(size.w, size.h) > 16384) throw new Error('融合背景尺寸无效或超出合成安全上限');
      if (!job.current()) return;
      const saved = await useAssets.getState().collect({ src, kind: 'image', name: '智能合成·融合背景', model: card.model, prompt, nodeId: id, boardId });
      if (!job.current()) return;
      if (isTauri && !saved) throw new Error('融合背景保存失败，请重试');
      const latest = read(id, boardId);
      patch(id, { fusedBackground: { src: saved && isTauri ? assetUrl(saved.path) : src, key, width: size.w, height: size.h },
        fusionStatus: 'done', fusionError: undefined, regions: [], analysis: undefined, analysisKey: undefined,
        analysisAttempt: undefined, analysisStatus: 'idle', status: 'idle', backgroundStrokes: [], needsCalibration: !!latest.autoPlace && latest.layers.some(l => l.manual),
        layers: latest.layers.map(l => ({ ...l, regionId: undefined, surfacePatches:undefined, placementKey: undefined, suggestion: undefined })) });
    } catch (e) {
      if (job.current()) patch(id, { fusionStatus: isAbortError(e) ? 'idle' : 'error', fusionError: isAbortError(e) ? undefined : compactError(errMsg(e)) });
    } finally {
      parentSignal?.removeEventListener('abort', cancelFromParent);
      release?.();
      if (job.owner() && fingerprint() === key) {
        try { if (read(id, boardId).fusionStatus === 'running') patch(id, { fusionStatus: 'idle' }); } catch { /* 已离开 */ }
      }
      if (taskSignal(`${id}:scene-fusion`) === ownedSignal) endTask(`${id}:scene-fusion`);
      job.finish();
    }
  }).finally(() => { if (pending.get(scope)?.promise === promise) pending.delete(scope); });
  pending.set(scope, { key, promise, current: job.current, cancel: () => gate.cancel(scope) });
  return promise;
}

export function stopSceneFusion(id: string) {
  const scope = `${useBoard.getState().activeId}:${id}`;
  pending.get(scope)?.cancel(); pending.delete(scope);
  patch(id, { fusionStatus: 'idle' });
}
