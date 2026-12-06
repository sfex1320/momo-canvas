import { isMockCard } from '../mockProviderPolicy';
import type { AppNode, CanvasAttempt, CanvasExecution, CanvasPlanRecord } from "../types";
import { useBoard } from "../stores/boardStore";
import { useAssets } from "../stores/assetStore";
import { useAgent } from "../stores/agentStore";
import { resolveModelCard, useSettings } from "../stores/settingsStore";
import { modelKey } from "../modelKeys";
import { collectUpstream, imagePromptInput, runCanvasTaskNode } from "../runner";
import { assetToDataUrl, assetUrl } from "../services/assetFiles";
import { videoDuration } from "../videoEdit";
import { imageDims } from "../imageInfo";
import { nodeMainImage } from "../nodeImages";
import { estimateCost, unitPriceFor } from "../pricing";
import { budgetGate } from "../capability/budget";
import { videoFamily, videoMeta } from "../videoMeta";
import { videoEngineCapability } from "../services/videoGen";
import { applyWirePlan } from "../aiWire";
import { planPlacement } from "./context";
import { semanticSignature, assertPlanContext, validatePhotoshopImagePlan, validatePhotoshopPlanOrigin } from "./plan";
import { changeCanvasPlans, getCanvasPlan, loadCanvasPlans, useCanvasPlans } from "./store";
import { compactError } from "../errorText";
import { uid, errMsg } from "../utils";
import { useJobCenter } from "../studio/jobCenter";
import { create } from "zustand";

export type CanvasRunPreview = { taskId: string; revision: number; steps: { nodeId: string; signature: string; label: string; model: string; cost?: number; subscription: boolean }[]; skipped: number; newCandidateNodeId?: string };
export const useCanvasReviews = create<{ previews: Record<string, CanvasRunPreview | undefined>; videos: Record<string, { candidateId: string; prompt: string; duration: number } | undefined> }>(() => ({ previews: {}, videos: {} }));
export function showCanvasRunPreview(taskId: string, preview?: CanvasRunPreview) { useCanvasReviews.setState(s => ({ previews: { ...s.previews, [taskId]: preview } })); }
const empty = (): CanvasExecution => ({ status: "paused", attempts: [], candidates: [] });
const running = new Map<string, Promise<void>>(), stopped = new Set<string>();
const reviews = new WeakSet<CanvasRunPreview>();
const patchExecution = (id: string, change: (e: CanvasExecution) => CanvasExecution) => changeCanvasPlans(rs => rs.map(r => r.taskId === id ? { ...r, updatedAt: Date.now(), execution: change(r.execution ?? empty()) } : r));

/** 签名消费与 runner 相同的真实有序输入，生成节点自身输出不属于输入。 */
function inspect(record: CanvasPlanRecord, nodeId: string) {
  const board = useBoard.getState();
  if (board.activeId !== record.boardId) throw new Error("请返回任务所属画布再执行");
  if (record.origin) {
    validatePhotoshopPlanOrigin(record.origin); validatePhotoshopImagePlan(record.plan, record.origin.taskType==='reference-style');
    assertPlanContext(record.snapshot, board.activeId, board.nodes, board.edges);
    if (nodeId !== record.nodeIds[record.plan.branches[0].outputRef]) throw new Error('Photoshop 单项编辑只允许冻结的输出节点');
  }
  const node = board.nodes.find(n => n.id === nodeId);
  if (!node || !["imageGen", "videoGen"].includes(node.type!)) throw new Error("任务生成节点已移除或类型改变");
  const d = node.data as Record<string, unknown>;
  if (d.ignored) throw new Error("任务节点已被忽略，请先恢复节点");
  if (Number(d.count ?? 1) !== 1 || Number(d.parallel ?? 1) !== 1) throw new Error("方案任务每个分支只生成一份，请把数量和并行数恢复为 1");
  // 本阶段执行明确的三个分支，不猜测用户改接的新生成依赖或运行任务外节点。
  const targets = new Set(record.plan.branches.map(b => record.nodeIds[b.outputRef]));
  const seen = new Set<string>();
  const visit = (id: string) => {
    if (seen.has(id)) return; seen.add(id);
    for (const edge of board.edges.filter(e => e.target === id)) {
      const upstream = board.nodes.find(n => n.id === edge.source);
      if (!upstream) throw new Error("上游节点已丢失");
      if (upstream.data.status === "running") throw new Error("上游仍在生成，请等待完成后预览执行");
      if (targets.has(upstream.id)) throw new Error("分支已改接为串行生成，请使用画布运行；批量任务只执行原有独立分支");
      visit(upstream.id);
    }
  }; visit(nodeId);
  const input = collectUpstream(nodeId);
  const prompt = String(d.prompt || input.texts.join("\n"));
  if (!prompt.trim()) throw new Error("生成提示词为空");
  if (!input.images.length) throw new Error("产品参考图或已选版图片缺失");
  const role = node.type === "imageGen" ? "image" : "video";
  const card = resolveModelCard(role, d.modelId as string | undefined);
  if (d.modelId && modelKey(card.id, card.model) !== d.modelId) throw new Error("节点指定模型已不可用，请重新选模");
  const protocol = card.protocol.startsWith("custom:") ? useSettings.getState().settings.customProtocols.find(p => p.id === card.protocol.slice(7)) : undefined;
  if (card.protocol.startsWith("custom:") && !protocol) throw new Error("节点的生成协议已不存在，请重新选择模型");
  if (role === "video" && (card.protocol === "siliconflow" || (protocol && ![protocol.submit.url, protocol.submit.body].some(t => t?.includes("{{duration}}"))))) throw new Error("当前视频协议不能传递指定时长，请选择支持时长的视频模型");
  if (role === "video") checkDuration(card, Number(d.duration));
  const { resultTestModel: _testModel, results: _results, picked: _picked, resultUrl: _resultUrl, resultUrls: _resultUrls, resultDiagnostics: _diagnostics, fallbackModel: _fallback, ...params } = d;
  const signature = semanticSignature({ ...node, data: { ...params, actualInput: input, actualPrompt: role === "image" && d.imageOperation !== "edit" ? imagePromptInput(nodeId) : prompt,
    resolvedModel: { key: modelKey(card.id, card.model), protocol: card.protocol, baseUrl: card.baseUrl, size: card.size, template: protocol } } } as AppNode, board.edges);
  const price = unitPriceFor(card.model), subscription = card.protocol === "codex" || card.model === "codex-image";
  const known = role === "image" ? price.perImage !== undefined : price.perVideoSec !== undefined;
  const cost = isMockCard(card) ? 0 : known ? estimateCost(card.model, role === "image" ? { images: 1 } : { videoSec: Number(d.duration) }, card) : undefined;
  const gate = budgetGate(cost ?? 0, "画布方案生成", isMockCard(card) ? { billing: "test" } : subscription ? { billing: "subscription" } : undefined);
  if (gate.block) throw new Error(gate.block);
  return { nodeId, signature, label: String(d.name || (role === "image" ? "广告图" : "视频")), model: `${card.name} · ${card.model}`, cost, subscription };
}

function checkDuration(card: ReturnType<typeof resolveModelCard>, seconds: number) {
  const meta = videoMeta(videoFamily(card)), range = videoEngineCapability(card).duration;
  if (videoFamily(card) === "sora" && ![4, 8, 12, 16, 20].includes(seconds)) throw new Error("Sora 不支持该时长，请选 4、8、12、16 或 20 秒，并核对服务商模型版本");
  if (!Number.isFinite(seconds) || seconds <= 0 || (meta.durationRange ? seconds < meta.durationRange.min || seconds > meta.durationRange.max : !meta.durations.includes(String(seconds))) ||
    (range && (seconds < range.min || seconds > range.max || (range.step && Math.abs((seconds - range.min) / range.step % 1) > 0.001)))) {
    throw new Error(`当前视频模型不支持 ${seconds} 秒，请在节点中选择支持的时长（${meta.durationRange ? `${meta.durationRange.min}–${meta.durationRange.max}` : meta.durations.join(" / ")} 秒）`);
  }
}

export async function previewCanvasRun(taskId: string, video = false, newCandidateNodeId?: string): Promise<CanvasRunPreview> {
  await loadCanvasPlans();
  const r = getCanvasPlan(taskId);
  if (r.status !== "applied") throw new Error("请先应用方案到画布");
  if (running.has(taskId)) throw new Error("本任务正在执行");
  const ids = video ? [r.videoStage?.nodeId] : r.plan.branches.map(b => r.nodeIds[b.outputRef]);
  if (ids.some(id => !id)) throw new Error("请先选版并建立视频节点");
  if (newCandidateNodeId && !ids.includes(newCandidateNodeId)) throw new Error("重新生成只能选择本任务的分支");
  const steps: CanvasRunPreview["steps"] = []; let skipped = 0;
  for (const nodeId of ids as string[]) {
    if (newCandidateNodeId && nodeId !== newCandidateNodeId) continue;
    const step = inspect(r, nodeId), attempts = r.execution?.attempts.filter(a => a.nodeId === nodeId) ?? [];
    for (const src of collectUpstream(nodeId).images) { const dims = await imageDims(src); if (!dims?.w || !dims.h) throw new Error("参考图片无法读取，请恢复图片后再预览执行"); }
    if (attempts.some(a => a.status === "unknown" || a.status === "submitted")) throw new Error("该节点有结果待核对的提交，已阻止重复扣费。请先核对远端记录，并在画布处理结果");
    const previous = [...attempts].reverse().find(a => a.status === "done" && a.signature === step.signature);
    if (previous && !newCandidateNodeId) {
      if (previous.assetIds.some(id => !useAssets.getState().items.some(a => a.id === id && !a.deletedAt))) throw new Error("已生成资产已移除，请先恢复资产；不会自动付费重生成");
      for (const id of previous.assetIds) {
        const asset = useAssets.getState().items.find(a => a.id === id)!;
        if (asset.kind === "image") { const dims = await imageDims(await assetToDataUrl(asset.path, asset.mime)); if (!dims?.w || !dims.h) throw new Error("已完成图片文件无法读取，请恢复资产文件；不会自动重生成"); }
        else if (!(await videoDuration(assetUrl(asset.path)) > 0)) throw new Error("已完成视频文件无法读取，请恢复资产文件");
      }
      skipped++; continue;
    }
    steps.push(step);
  }
  const gate = budgetGate(steps.reduce((n, s) => n + (s.subscription ? 0 : s.cost ?? 0), 0), "本批画布方案", { skipPerRunCap: true });
  if (gate.block) throw new Error(gate.block);
  const preview = { taskId, revision: r.planRevision, steps, skipped, newCandidateNodeId };
  reviews.add(preview); return preview;
}

export function pauseCanvasRun(taskId: string) { stopped.add(taskId); }
/** 入口只接受用户当前审阅的精确快照，模型工具不能直接提交付费生成。 */
export function confirmCanvasRun(preview: CanvasRunPreview, bridge?: { beforeSubmit: () => Promise<void> }): Promise<void> {
  const existing = running.get(preview.taskId); if (existing) return existing;
  if (!reviews.has(preview)) return Promise.reject(new Error("执行预览已使用或过期，请重新预览"));
  if (getCanvasPlan(preview.taskId).origin && !bridge) return Promise.reject(new Error('Photoshop 任务请在桥费用预览中明确确认'));
  if (bridge && !getCanvasPlan(preview.taskId).origin) return Promise.reject(new Error('桥提交回调只允许明确的 Photoshop 单项任务'));
  reviews.delete(preview);
  const task = execute(preview, bridge).finally(() => { running.delete(preview.taskId); stopped.delete(preview.taskId); });
  running.set(preview.taskId, task); return task;
}
async function execute(preview: CanvasRunPreview, bridge?: { beforeSubmit: () => Promise<void> }) {
  const { taskId } = preview;
  stopped.delete(taskId);
  const check = (step: CanvasRunPreview["steps"][number]) => {
    if (stopped.has(taskId)) throw new Error("已暂停，尚未提交的分支不会继续");
    const r = getCanvasPlan(taskId);
    const current = inspect(r, step.nodeId);
    if (r.planRevision !== preview.revision || current.signature !== step.signature || current.cost !== step.cost || current.subscription !== step.subscription) throw new Error("素材、模型、参数或费用已改变，请重新预览后确认执行");
  };
  preview.steps.forEach(check);
  await patchExecution(taskId, e => ({ ...e, status: "running", authorizations: [...(e.authorizations ?? []), { id: `auth_${uid(14)}`, revision: preview.revision, confirmedAt: Date.now(), steps: preview.steps }] }));
  try {
    for (const step of preview.steps) {
      check(step);
      const record = getCanvasPlan(taskId), attemptId = `attempt_${uid(14)}`;
      let submitted = false;
      const result = await runCanvasTaskNode(step.nodeId, { boardId: record.boardId, beforeSubmit: async () => {
        check(step);
        await patchExecution(taskId, e => {
          check(step);
          if (e.attempts.some(a => a.nodeId === step.nodeId && ["submitted", "unknown"].includes(a.status))) throw new Error("该节点已有待核对提交");
          if (!preview.newCandidateNodeId && e.attempts.some(a => a.nodeId === step.nodeId && a.signature === step.signature && a.status === "done")) throw new Error("该输入已生成，已阻止重复提交");
          return { ...e, attempts: [...e.attempts, { id: attemptId, nodeId: step.nodeId, signature: step.signature, startedAt: Date.now(), status: "submitted", assetIds: [] }] };
        });
        // 磁盘写入等待期间也可能切画布/改参数；此时记为未提交阻断。
        try { check(step); await bridge?.beforeSubmit(); check(step); } catch (e) { await finishAttempt(taskId, attemptId, "blocked", [], compactError(errMsg(e))); throw e; }
        submitted = true;
      } });
      if (!submitted) {
        if (result.status === "unknown" || result.observed) await patchExecution(taskId, e => ({ ...e, attempts: [...e.attempts, { id: attemptId, nodeId: step.nodeId, signature: step.signature, startedAt: Date.now(), status: "unknown", assetIds: [], error: result.error || "已有手动任务，请核对并采用画布结果" }] }));
        // 旁观手动任务不冒领其结果，不自动再次提交；下一次由用户审阅节点现状。
        throw new Error(result.error || "该节点已有手动任务或未能提交，请检查画布后重新预览");
      }
      let status = result.status, error = result.error;
      const assets: string[] = [], kind: "image" | "video" = step.nodeId === record.videoStage?.nodeId ? "video" : "image";
      if (status === "done") {
        try {
          if (result.outputs.length !== 1) throw new Error("返回数量与计划不一致，结果待核对");
          for (const src of result.outputs) {
            if (kind === "image") { const dims = await imageDims(src); if (!dims?.w || !dims.h) throw new Error("返回图片无法解码"); }
            else if (!(await videoDuration(src) > 0)) throw new Error("返回视频无法读取");
          }
          if (!result.assetIds?.length || result.assetIds.length !== result.outputs.length) throw new Error("结果已返回，但资产保存失败；请在画布保存结果，不要重复生成");
          assets.push(...result.assetIds);
        } catch (e) { status = "unknown"; error = compactError(errMsg(e)); }
      }
      await patchExecution(taskId, e => ({ ...e, attempts: e.attempts.map(a => a.id === attemptId ? { ...a, status, assetIds: assets, error } : a), candidates: status === "done" ? [...e.candidates, ...assets.map((assetId, i) => ({ id: `${attemptId}_${i}`, nodeId: step.nodeId, assetId, kind, attemptId }))] : e.candidates }));
      if (stopped.has(taskId)) break;
    }
    await patchExecution(taskId, e => {
      const latest = [...new Map(e.attempts.map(a => [a.nodeId, a])).values()];
      return { ...e, status: stopped.has(taskId) ? "paused" : latest.some(a => a.status === "unknown") ? "unknown" : latest.some(a => a.status === "failed" || a.status === "blocked") ? "failed" : "review" };
    });
  } catch (e) {
    await patchExecution(taskId, state => ({ ...state, status: "paused", attempts: state.attempts.map(a => a.status === "submitted" ? { ...a, status: "unknown", error: "执行记录未能确认完成，请核对画布或远端结果" } : a) })); throw e;
  }
}
const finishAttempt = (taskId: string, id: string, status: CanvasAttempt["status"], assetIds: string[], error?: string) => patchExecution(taskId, e => ({ ...e, attempts: e.attempts.map(a => a.id === id ? { ...a, status, assetIds, error } : a) }));

export async function selectCanvasCandidate(taskId: string, candidateId: string) {
  if (running.has(taskId)) throw new Error("请等待当前批次结束再选版");
  await patchExecution(taskId, e => {
    if (!e.candidates.some(c => c.id === candidateId && c.kind === "image")) throw new Error("候选版本不存在");
    return { ...e, selectedId: candidateId };
  });
}

/** 用户核对画布已有结果后收回未知记录；不重新调用生成接口。 */
export async function adoptCanvasNodeResult(taskId: string, nodeId: string) {
  if (running.has(taskId)) throw new Error("请等待当前任务收回结果");
  const r = getCanvasPlan(taskId), step = inspect(r, nodeId);
  const attempt = [...(r.execution?.attempts ?? [])].reverse().find(a => a.nodeId === nodeId && a.status === "unknown");
  if (!attempt || attempt.signature !== step.signature) throw new Error("没有输入一致的待核对记录，请先恢复提交时的输入");
  const node = useBoard.getState().nodes.find(n => n.id === nodeId)!;
  if (node.data.status !== "done") throw new Error("画布节点尚无已完成结果，请先核对服务商任务，不会自动重提");
  const kind = node.type === "imageGen" ? "image" as const : "video" as const;
  const d = node.data as Record<string, unknown>;
  const src = kind === "image" ? nodeMainImage(node) : (Array.isArray(d.resultUrls) ? d.resultUrls[Number(d.picked ?? 0)] : d.resultUrl) as string | undefined;
  if (!src) throw new Error("节点没有可采用的结果");
  if (kind === "image") { const dims = await imageDims(src); if (!dims?.w || !dims.h) throw new Error("图片无法读取"); }
  else if (!(await videoDuration(src) > 0)) throw new Error("视频无法读取");
  const asset = useAssets.getState().items.find(a => a.path === src || assetUrl(a.path) === src) ?? await useAssets.getState().collect({ src, kind, nodeId, boardId: r.boardId, name: step.label });
  if (!asset) throw new Error("资产保存失败，请先保存画布结果");
  if (getCanvasPlan(taskId) !== r || inspect(r, nodeId).signature !== step.signature) throw new Error("核对期间任务输入已变化，请重试");
  await patchExecution(taskId, e => ({ ...e, status: "paused", attempts: e.attempts.map(a => a.id === attempt.id ? { ...a, status: "done", assetIds: [asset.id], error: undefined } : a),
    candidates: [...e.candidates, { id: `${attempt.id}_adopted`, nodeId, assetId: asset.id, kind, attemptId: attempt.id }] }));
}

/** 选版后引用资产快照，原生成节点改选或重跑不会偷换视频首帧。 */
export async function prepareCanvasVideo(taskId: string, prompt: string, duration: number) {
  const r = getCanvasPlan(taskId);
  if (running.has(taskId)) throw new Error("请等待当前任务结束");
  if (useBoard.getState().activeId !== r.boardId) throw new Error("请返回原画布");
  if (r.videoStage) {
    const nodes = useBoard.getState().nodes;
    if (![r.videoStage.nodeId, r.videoStage.referenceId].every(id => nodes.some(n => n.id === id))) throw new Error("视频节点已撤销或创建未完成，请在原画布核对并恢复；不会自动重复落图");
    return r.videoStage;
  }
  if (!prompt.trim()) throw new Error("请填写视频运动或镜头要求");
  const candidate = r.execution?.candidates.find(c => c.id === r.execution?.selectedId && c.kind === "image");
  const asset = useAssets.getState().items.find(a => a.id === candidate?.assetId);
  if (!candidate || !asset) throw new Error("请先选中一个已生成的图片版本");
  const card = resolveModelCard("video", useAgent.getState().videoModelId); checkDuration(card, duration);
  const src = await assetToDataUrl(asset.path, asset.mime);
  const dims = await imageDims(src); if (!dims?.w || !dims.h) throw new Error("已选图片无法读取");
  if (getCanvasPlan(taskId) !== r || useBoard.getState().activeId !== r.boardId) throw new Error("任务或画布已变化，请重新准备视频");
  const stage = { nodeId: `${taskId}_video`, referenceId: `${taskId}_selected`, candidateId: candidate.id, duration };
  // 先写意图，崩溃后保留待核对，绝不重复插入。
  await changeCanvasPlans(rs => rs.map(x => x.taskId === taskId ? { ...x, videoStage: stage } : x));
  try { applyWirePlan({ summary: "已选版本制作视频", nodes: [
    { ref: "ref", kind: "image", note: "已选版本（固定参考）", data: { src, status: "done" } },
    { ref: "video", kind: "videoGen", note: `${duration} 秒视频`, data: { prompt: prompt.trim(), duration: String(duration), modelId: modelKey(card.id, card.model), resolution: videoMeta(videoFamily(card)).defaultResolution, aspect: r.aspect, refMode: "frame", useTail: false } },
  ], edges: [{ from: "ref", to: "video", port: "image" }] }, planPlacement(useBoard.getState().nodes, candidate.nodeId), {
    boardId: r.boardId, existingRefs: {}, nodeIds: { ref: stage.referenceId, video: stage.nodeId },
  }); } catch (error) {
    const board = useBoard.getState(), nodes = board.activeId === r.boardId ? board.nodes : board.boards[r.boardId]?.nodes ?? [];
    if (![stage.nodeId, stage.referenceId].some(id => nodes.some(n => n.id === id))) {
      await changeCanvasPlans(rs => rs.map(x => x.taskId === taskId && x.videoStage?.nodeId === stage.nodeId ? { ...x, videoStage: undefined } : x));
    }
    throw error;
  }
  return stage;
}

/** 任务中心只是持久账本的投影，不维护第二套执行状态。 */
function syncCanvasPlanJobs(records:CanvasPlanRecord[]) {
  const tasks = records.filter(r => r.execution).map(r => ({ id: r.taskId, kind: "image" as const, label: `画布方案：${r.plan.summary}`, createdAt: r.createdAt,
    nodeId:r.sourceNodeId,boardId:r.boardId,
    status: r.execution!.status === "running" ? "running" as const : r.execution!.status === "review" ? "reviewing" as const : r.execution!.status==='paused'?(r.execution!.attempts.some(a=>a.status==='unknown'||a.status==='submitted')?'blocked' as const:'cancelled' as const):r.execution!.status==='failed'||r.execution!.status==='unknown'?'failed' as const:'blocked' as const,
    error:r.execution!.attempts.filter(a=>a.error).map(a=>a.error).join('；')||undefined,
    stage: r.execution!.status === "running" ? "正在依次生成；暂停将在当前结果收回后生效" : r.execution!.status==='paused'&&r.execution!.attempts.some(a=>a.status==='unknown'||a.status==='submitted') ? "任务已暂停，提交结果待核对；请在创作助手核对后继续" : "请在创作助手查看结果与继续操作",
    cancellable: r.execution!.status === "running", cancelRun: () => pauseCanvasRun(r.taskId),
  }));
  const ids = new Set(tasks.map(t => t.id));
  useJobCenter.setState(s => ({ jobs: [...tasks, ...s.jobs.filter(j => !ids.has(j.id))] }));
}
useCanvasPlans.subscribe(({records})=>syncCanvasPlanJobs(records));
/** 启动时只读恢复原账本投影，不依赖侧栏挂载，不重新提交或批准任何任务。 */
export async function restoreCanvasPlanJobs(){await loadCanvasPlans();syncCanvasPlanJobs(useCanvasPlans.getState().records);}

export function canvasCandidateUrl(assetId: string) { const a = useAssets.getState().items.find(a => a.id === assetId); return a ? assetUrl(a.path) : undefined; }
