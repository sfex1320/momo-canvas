import type { AgentGoalQuestion, AgentRuntimeRun, AgentRuntimeTask, AppNode, SceneCompositeData } from '../types';
import { useBoard } from '../stores/boardStore';
import { useUi } from '../stores/uiStore';
import { nodeMainImage } from '../nodeImages';
import { nodePreviewMedia } from '../nodePreview';
import { imageDims } from '../imageInfo';
import { fetchBytes } from '../services/assetFiles';
import { createSceneLayer, normalizeScene, sceneSignature } from '../sceneComposite/state';
import { isSceneOutputFresh } from '../sceneComposite/bindings';
import { agentFingerprint as fp } from './fingerprint';

type ManualKind = 'videoDub' | 'sceneComposite' | 'mark';
type ManualSource = { nodeId: string; kind: 'image' | 'video' | 'audio'; pathFingerprint: string; sha256: string };
export type AgentManualMediaStep = {
  schemaVersion: 1; kind: ManualKind; status: 'waiting' | 'completed' | 'canceled';
  runId: string; boardId: string; revision: number; taskId: string; nodeId: string; questionId: string;
  sources: ManualSource[]; bindingsFingerprint: string; createdAt: number; answer?: string; completedAt?: number;
  mode?: 'replace' | 'mix'; backgroundNodeId?: string; sceneKey?: string;
  outputFingerprint?: string; outputSha256?: string; width?: number; height?: number;
};
type ManualPrepared = { task: AgentRuntimeTask; question: AgentGoalQuestion; assertCurrent: () => void };
type MarkApplied = { schemaVersion: 1; questionId: string; sourceFingerprint: string; outputFingerprint: string; markFingerprint: string; appliedAt: number };
const kindFor = (task: Pick<AgentRuntimeTask, 'kind' | 'data'>): ManualKind | undefined => task.kind === 'videoDub' ? 'videoDub' : task.kind === 'sceneComposite' ? 'sceneComposite' : task.kind === 'imageEdit' && task.data.operation === 'mark' ? 'mark' : undefined;
const pending = (kind: ManualKind) => kind === 'videoDub' ? '请先选择替换原音轨或与原音轨混音' : kind === 'mark' ? '请先在标记编辑器绘制并合并标记，再点击已画好' : '请先在智能合成编辑器完成放置并输出，再点击已放好';
const sourceIds = (run: AgentRuntimeRun, task: AgentRuntimeTask) => [...task.dependsOn.map(id => { const t = run.tasks.find(t => t.id === id); if (!t) throw Error('人工步骤的前置任务不存在'); return t.nodeId; }), ...task.inputs];
const MAX_MEDIA_BYTES = 512 * 1024 * 1024;
const hash = async (src: string, signal?: AbortSignal) => { signal?.throwIfAborted(); if (src.startsWith('data:') && src.length > MAX_MEDIA_BYTES * 4 / 3 + 4096) throw Error('素材超过本次检查的文件大小上限'); const { bytes } = await fetchBytes(src, { maxBytes: MAX_MEDIA_BYTES, assertCurrent: () => signal?.throwIfAborted() }); signal?.throwIfAborted(); if (!bytes.length || bytes.length > MAX_MEDIA_BYTES) throw Error('素材为空或超过本次检查的文件大小上限'); const digest = await crypto.subtle.digest('SHA-256', new Uint8Array(bytes).buffer); signal?.throwIfAborted(); return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join(''); };
function board(run: Pick<AgentRuntimeRun, 'boardId'>) {
  const b = useBoard.getState(); if (b.activeId !== run.boardId || !b.loaded) throw Error('人工步骤不属于当前画布，请回到原画布'); return b;
}
function currentNode(run: Pick<AgentRuntimeRun, 'boardId'>, id: string, type?: string): AppNode {
  const node = board(run).nodes.find(n => n.id === id && (!type || n.type === type));
  if (!node || node.data.ignored) throw Error('人工步骤的原节点已删除、忽略或类型变化');
  return node;
}
function currentSources(run: AgentRuntimeRun, task: AgentRuntimeTask): Array<ManualSource & { src: string }> {
  const b = board(run), ids = sourceIds(run, task), incoming = b.edges.filter(e => e.target === task.nodeId).map(e => e.source);
  if (ids.length !== incoming.length || new Set(incoming).size !== incoming.length || ids.some(id => !incoming.includes(id))) throw Error('人工步骤的素材连接已变化，请重新规划');
  return ids.map(id => {
    const n = b.nodes.find(n => n.id === id), d = n?.data as Record<string, unknown> | undefined;
    if (!n || d?.ignored || d?.status === 'running') throw Error('人工步骤的来源素材已删除、忽略或仍在生成');
    const image = nodeMainImage(n, b.nodes, b.edges), media = nodePreviewMedia(n), audio = n.type === 'audio' ? d?.src : n.type === 'audioGen' ? d?.resultUrl : undefined;
    const videos = n.type === 'comfy' && Array.isArray(d?.videoResults) ? d.videoResults.filter((src): src is string => typeof src === 'string' && !!src) : media?.kind === 'video' ? [media.src] : [];
    const video = videos.length === 1 ? videos[0] : undefined;
    const kind = task.kind === 'videoDub' ? typeof audio === 'string' && audio ? 'audio' : video ? 'video' : undefined : image ? 'image' : undefined;
    const src = kind === 'audio' ? typeof audio === 'string' ? audio : undefined : kind === 'video' ? video : image;
    if (!kind || !src) throw Error('人工步骤的来源没有可用图片、视频或音频');
    return { nodeId: id, kind, src, pathFingerprint: fp(src), sha256: '' };
  });
}
const sourceBinding = (sources: Array<Pick<ManualSource, 'nodeId' | 'kind' | 'pathFingerprint'>>) => fp(sources.map(({ nodeId, kind, pathFingerprint }) => ({ nodeId, kind, pathFingerprint })));
function assertSources(step: AgentManualMediaStep, sources: ReturnType<typeof currentSources>) {
  if (sourceBinding(sources) !== step.bindingsFingerprint || sources.length !== step.sources.length || sources.some((s, i) => s.nodeId !== step.sources[i].nodeId || s.pathFingerprint !== step.sources[i].pathFingerprint || s.kind !== step.sources[i].kind)) throw Error('原图或来源素材已变化，未采用人工结果');
}
function assertRecordedBindings(step: AgentManualMediaStep): void {
  const b = board({ boardId: step.boardId }), incoming = b.edges.filter(e => e.target === step.nodeId).map(e => e.source);
  if (incoming.length !== step.sources.length || new Set(incoming).size !== incoming.length || step.sources.some(s => !incoming.includes(s.nodeId))) throw Error('人工步骤的素材连接已变化，未交付旧结果');
}
function assertIdentity(run: AgentRuntimeRun, task: AgentRuntimeTask, step: AgentManualMediaStep) {
  if (step.schemaVersion !== 1 || step.kind !== kindFor(task) || step.runId !== run.id || step.boardId !== run.boardId || step.revision !== run.revision || step.taskId !== task.id || step.nodeId !== task.nodeId) throw Error('人工步骤不属于当前任务，未采用旧操作');
}
function outputOf(kind: ManualKind, data: Record<string, unknown>): string | undefined {
  const value = kind === 'mark' ? Array.isArray(data.results) ? data.results[Number(data.picked ?? 0)] ?? data.results[0] : data.result : kind === 'sceneComposite' ? data.result : data.resultUrl;
  return typeof value === 'string' && value ? value : undefined;
}
function assertSceneBindings(step: AgentManualMediaStep, node: AppNode) {
  const data = normalizeScene(node.data as Partial<SceneCompositeData>), background = step.sources.find(s => s.nodeId === step.backgroundNodeId), layers = step.sources.filter(s => s.nodeId !== step.backgroundNodeId);
  if (!background || data.background?.nodeId !== background.nodeId || fp(data.background.src) !== background.pathFingerprint || data.extraBackgrounds?.length || data.layers.length !== layers.length || layers.some(s => !data.layers.some(l => l.source.nodeId === s.nodeId && fp(l.source.src) === s.pathFingerprint)) || data.layers.some(l => l.hidden) || data.autoAnalyze !== false || data.autoPlace !== false) throw Error('智能合成背景或素材绑定已变化，请恢复原素材后继续');
}
/** 准备节点后使用既有总控问题；不会创建提交记录或推断画迹。 */
export async function prepareAgentManualMediaQuestion(run: AgentRuntimeRun, signal?: AbortSignal): Promise<ManualPrepared | undefined> {
  if (!run.applied || !run.goalSupervisor?.enabled || run.goalSupervisor.phase === 'waiting_user') return;
  const task = run.tasks.find(t => kindFor(t) && !t.manualMedia && ['pending', 'blocked', 'waiting_approval'].includes(t.status) && !t.attempts.some(a => ['submitted', 'unknown', 'done'].includes(a.status)) && t.dependsOn.every(id => run.tasks.find(d => d.id === id)?.status === 'succeeded'));
  if (!task) return;
  const kind = kindFor(task)!, b = board(run), node = b.nodes.find(n => n.id === task.nodeId && n.type === task.kind);
  if (!node || node.data.status === 'running') throw Error('人工步骤节点不存在或正在执行，未接管已有操作');
  const originalData = fp(node.data), assertTarget = () => { signal?.throwIfAborted(); const live = currentNode(run, task.nodeId, task.kind); if (fp(live.data) !== originalData || live.data.status === 'running') throw Error('准备期间人工步骤节点已变化，未覆盖你的编辑'); };
  const sources = currentSources(run, task);
  if (kind === 'videoDub' ? sources.filter(s => s.kind === 'video').length !== 1 || sources.filter(s => s.kind === 'audio').length !== 1 || sources.length !== 2 : kind === 'mark' ? sources.length !== 1 || sources[0].kind !== 'image' : sources.length < 2 || sources.some(s => s.kind !== 'image')) throw Error('人工步骤连接的素材类型或数量不正确');
  const stamp = sourceBinding(sources), questionId = 'manual-' + fp([run.id, run.revision, task.id, kind]);
  const records = await Promise.all(sources.map(async ({ src, ...source }) => ({ ...source, sha256: await hash(src, signal) })));
  assertTarget(); if (sourceBinding(currentSources(run, task)) !== stamp) throw Error('读取期间来源素材已变化，未准备旧操作');
  const step: AgentManualMediaStep = { schemaVersion: 1, kind, status: 'waiting', runId: run.id, boardId: run.boardId, revision: run.revision, taskId: task.id, nodeId: task.nodeId, questionId, sources: records, bindingsFingerprint: stamp, createdAt: Date.now() };
  let text: string, options: string[];
  if (kind === 'sceneComposite') {
    const backgroundId = task.dependsOn.includes(String(task.data.backgroundInput)) ? run.tasks.find(t => t.id === task.data.backgroundInput)?.nodeId : task.inputs.includes(String(task.data.backgroundInput)) ? String(task.data.backgroundInput) : undefined;
    const background = sources.find(s => s.nodeId === backgroundId); if (!background) throw Error('智能合成的背景ID必须引用本步骤已连接的图片');
    step.backgroundNodeId = background.nodeId;
    const bgSize = await imageDims(background.src); if (!bgSize) throw Error('无法读取合成背景的真实尺寸');
    const layers = await Promise.all(sources.filter(s => s.nodeId !== background.nodeId).map(async s => { const size = await imageDims(s.src); if (!size) throw Error('无法读取合成素材的真实尺寸'); return createSceneLayer({ src: s.src, nodeId: s.nodeId, slot: 'main', label: String(b.nodes.find(n => n.id === s.nodeId)?.data.name || '素材') }, size.w / size.h, bgSize.w / bgSize.h); }));
    assertTarget(); assertSources(step, currentSources(run, task));
    b.updateData(node.id, { ...normalizeScene(node.data as Partial<SceneCompositeData>), background: { src: background.src, nodeId: background.nodeId, slot: 'main', label: '背景' }, layers, extraBackgrounds: [], regions: [], inputsBound: true, autoAnalyze: false, autoPlace: false, status: 'idle', error: undefined, result: undefined, outputKey: undefined, agentManualMedia: step, agentSummary: 'Agent 已接好背景和素材 · 等待你放置' }, { result: true });
    useUi.setState({ sceneEditorNodeId: node.id });
    text = `背景和素材已接好。请打开「智能合成」节点的「编辑合成」，选择承载面并摆放素材；完成后点击节点的「输出」，再点「已放好」。`; options = ['已放好', '取消'];
  } else if (kind === 'mark') {
    b.updateData(node.id, { results: [sources[0].src], result: sources[0].src, picked: 0, status: 'idle', error: undefined, productionReady: false, agentManualMedia: step, agentMarkApplied: undefined, agentSummary: 'Agent 已准备标记入口 · 等待你绘制' }, { result: true });
    useUi.getState().openMediaEdit(node.id, 'mark');
    text = '请在新建的「标记」节点上绘制画笔、点位或框，然后点击「合并标记」；完成后点「已画好」。'; options = ['已画好', '取消'];
  } else {
    b.updateData(node.id, { agentManualMedia: step, agentSummary: 'Agent 已连接视频和音频 · 等待选择音轨方式' }, { result: true });
    text = '这段视频的配音要怎样处理原音轨？请选择「替换原音轨」或「与原音轨混音」；原视频会保留。'; options = ['替换原音轨', '与原音轨混音', '取消'];
  }
  return { task: { ...task, manualMedia: step, status: 'waiting_approval', error: pending(kind) }, question: { id: questionId, text, options, requirementChange: false }, assertCurrent: () => { signal?.throwIfAborted(); const live = currentNode(run, task.nodeId, task.kind); if (live.data.status === 'running' || fp(live.data.agentManualMedia) !== fp(step)) throw Error('人工操作入口已变化，未接管你的编辑'); assertSources(step, currentSources(run, task)); } };
}

/** 标记按钮成功合并之后才写证明；单独回答“已画好”不能伪造本记录。 */
export function recordAgentManualMark(id: string, source: string, output: string, mark: string): void {
  const b = useBoard.getState(), node = b.nodes.find(n => n.id === id), d = node?.data as Record<string, unknown> | undefined, step = d?.agentManualMedia as AgentManualMediaStep | undefined;
  if (node?.type !== 'imageEdit' || d?.operation !== 'mark' || !step || step.kind !== 'mark' || step.boardId !== b.activeId || step.nodeId !== id || step.sources.length !== 1 || !mark || output === source) throw Error('标记入口或原图已变化，未记录旧画迹');
  // 已采用之后的直接编辑保留为用户新稿；旧问题和已完成记录不能认领这次画迹。
  if (step.status !== 'waiting') {
    b.updateData(id, { agentMarkApplied: undefined, result: output, productionReady: false, agentSummary: '标记已更新 · 需要重新核对' }, { result: true }); return;
  }
  const originalSource = step.sources[0].pathFingerprint, previous = d.agentMarkApplied as MarkApplied | undefined, input = fp(source);
  const sameQuestion = previous?.schemaVersion === 1 && previous.questionId === step.questionId && previous.sourceFingerprint === originalSource;
  if (input !== originalSource && !(sameQuestion && input === previous.outputFingerprint)) throw Error('标记来源不属于原图或本问题的上次画迹，未采用其他图片');
  const proof: MarkApplied = { schemaVersion: 1, questionId: step.questionId, sourceFingerprint: originalSource, outputFingerprint: fp(output), markFingerprint: fp(mark), appliedAt: Date.now() };
  b.updateData(id, { agentMarkApplied: proof, result: output, agentSummary: '你的标记已合并 · 等待确认继续' }, { result: true });
}

/** 同一问题只采纳原来源、真实输出和真人音轨选择，取消不自动重问。 */
export async function acceptAgentManualMediaAnswer(run: AgentRuntimeRun, questionId: string, answer: string, signal?: AbortSignal): Promise<AgentRuntimeRun | undefined> {
  const task = run.tasks.find(t => t.manualMedia?.questionId === questionId); if (!task) return;
  const step = task.manualMedia!; assertIdentity(run, task, step);
  if (step.status !== 'waiting' || run.goalSupervisor?.phase !== 'waiting_user' || run.goalSupervisor.question?.id !== questionId || run.goalSupervisor.question.answer) throw Error('该人工步骤没有待答问题，不能重复采用');
  const allowed = step.kind === 'videoDub' ? ['替换原音轨', '与原音轨混音', '取消'] : step.kind === 'mark' ? ['已画好', '取消'] : ['已放好', '取消'];
  if (!allowed.includes(answer)) throw Error('请使用本问题提供的选项完成或取消操作');
  const b = board(run), node = b.nodes.find(n => n.id === task.nodeId && n.type === task.kind); if (!node) throw Error('人工步骤的原节点已不存在');
  if (answer === '取消') {
    const canceled: AgentManualMediaStep = { ...step, status: 'canceled', answer, completedAt: Date.now() };
    b.updateData(node.id, { agentManualMedia: canceled, agentSummary: '已取消本次人工步骤' }, { result: true });
    return { ...run, tasks: run.tasks.map(t => t.id === task.id ? { ...t, manualMedia: canceled, status: 'canceled', error: '已取消本次操作，未交付' } : t) };
  }
  const sources = currentSources(run, task); assertSources(step, sources);
  const beforeData = fp(node.data), sameNode = () => { const live = currentNode(run, task.nodeId, task.kind); if (fp(live.data) !== beforeData) throw Error('人工结果在检查期间已变化，请重新确认'); return live; };
  const hashes = await Promise.all(sources.map(s => hash(s.src, signal))); if (hashes.some((value, i) => value !== step.sources[i].sha256)) throw Error('来源文件内容已变化，未采用人工结果');
  sameNode(); assertSources(step, currentSources(run, task));
  let completed: AgentManualMediaStep = { ...step, status: 'completed', answer, completedAt: Date.now() }, data = task.data;
  if (step.kind === 'videoDub') {
    const mode = answer === '替换原音轨' ? 'replace' : 'mix'; completed = { ...completed, mode }; data = { ...data, mode };
    b.updateData(node.id, { mode, agentManualMedia: completed, agentSummary: mode === 'replace' ? 'Agent 将替换原音轨 · 保留原视频' : 'Agent 将与原音轨混音 · 保留原视频' }, { result: true });
  } else {
    const live = sameNode(), liveBoard = board(run), output = outputOf(step.kind, live.data); if (live.data.status !== 'done' || !output) throw Error(pending(step.kind));
    if (step.kind === 'sceneComposite') { assertSceneBindings(step, live); if (!isSceneOutputFresh(live, liveBoard.nodes, liveBoard.edges)) throw Error('智能合成尚未输出当前摆放，请点击输出后再确认'); }
    else { const proof = live.data.agentMarkApplied as MarkApplied | undefined; if (!proof || proof.schemaVersion !== 1 || proof.questionId !== questionId || proof.sourceFingerprint !== step.sources[0].pathFingerprint || proof.outputFingerprint !== fp(output)) throw Error('请先绘制并点击合并标记；当前图片不能作为已完成标记'); }
    const source = step.kind === 'sceneComposite' ? sources.find(s => s.nodeId === step.backgroundNodeId)! : sources[0];
    const [actual, original, outputSha256] = await Promise.all([imageDims(output), imageDims(source.src), hash(output, signal)]);
    signal?.throwIfAborted(); sameNode(); assertSources(step, currentSources(run, task));
    if (!actual || !original || actual.w !== original.w || actual.h !== original.h) throw Error('人工结果尺寸与原图或背景不一致，未交付');
    if (hashes.some((value, i) => value !== step.sources[i].sha256) || (await Promise.all(sources.map(s => hash(s.src, signal)))).some((value, i) => value !== step.sources[i].sha256)) throw Error('检查期间来源文件已变化，未采用人工结果');
    const checked = sameNode(), checkedBoard = board(run);
    if (output !== outputOf(step.kind, checked.data) || outputSha256 !== await hash(output, signal)) throw Error('人工结果在检查期间已变化，请重新确认');
    sameNode();
    if (step.kind === 'sceneComposite' && !isSceneOutputFresh(checked, checkedBoard.nodes, checkedBoard.edges)) throw Error('合成输出在检查期间已过期，请重新输出');
    completed = { ...completed, outputFingerprint: fp(output), outputSha256, width: actual.w, height: actual.h, ...(step.kind === 'sceneComposite' ? { sceneKey: sceneSignature(normalizeScene(checked.data as Partial<SceneCompositeData>)) } : {}) };
    b.updateData(node.id, { agentManualMedia: completed, productionReady: true, resultW: actual.w, resultH: actual.h, agentSummary: step.kind === 'mark' ? 'Agent 已核对你的标记 · 原图保留' : 'Agent 已核对合成图 · 与背景同尺寸' }, { result: true });
  }
  return { ...run, tasks: run.tasks.map(t => t.id === task.id ? { ...t, data, manualMedia: completed, status: 'pending', error: undefined, inputSignature: undefined } : t) };
}

/** 运行检查只接受原问题已核实的完成记录；schema中的mode不能替代真人答案。 */
export function assertAgentManualMediaReady(run: AgentRuntimeRun, task: AgentRuntimeTask, node: AppNode): void {
  const kind = kindFor(task); if (!kind) return;
  const step = task.manualMedia; if (!step || step.status !== 'completed') throw Error(pending(kind));
  assertIdentity(run, task, step); assertSources(step, currentSources(run, task));
  const saved = node.data.agentManualMedia as AgentManualMediaStep | undefined;
  if (fp(saved) !== fp(step)) throw Error('人工完成记录已变化，请重新核对');
  if (kind === 'videoDub') { if (!step.mode || node.data.mode !== step.mode || task.data.mode !== step.mode) throw Error('音轨方式与用户选择不一致，未执行'); return; }
  if (step.outputFingerprint !== fp(outputOf(kind, node.data))) throw Error('人工结果已变化，未交付旧结果');
  if (kind === 'sceneComposite') { assertSceneBindings(step, node); if (!isSceneOutputFresh(node, board(run).nodes, board(run).edges) || step.sceneKey !== sceneSignature(normalizeScene(node.data as Partial<SceneCompositeData>))) throw Error('合成结果尚未完成或当前摆放已变化，请重新输出'); }
  else { const proof = node.data.agentMarkApplied as MarkApplied | undefined; if (proof?.questionId !== step.questionId || proof.outputFingerprint !== step.outputFingerprint) throw Error('标记尚未合并或已被改写，未交付'); }
}

/** 严格运行只采用人工已完成文件，不重新渲染、更不调用模型。 */
export async function adoptAgentManualImage(id: string, sources: string[], assertCurrent: () => void): Promise<void> {
  assertCurrent(); const b = useBoard.getState(), node = b.nodes.find(n => n.id === id), step = node?.data.agentManualMedia as AgentManualMediaStep | undefined;
  if (!node || !step || !['mark', 'sceneComposite'].includes(step.kind) || step.status !== 'completed' || sources.length !== step.sources.length || step.sources.some(s => !sources.some(src => fp(src) === s.pathFingerprint))) throw Error('人工步骤尚未完成，未执行或交付');
  const output = outputOf(step.kind, node.data); if (!output || step.outputFingerprint !== fp(output) || !step.outputSha256) throw Error('人工结果已变化，未交付旧文件');
  const [outputHash, sourceHashes] = await Promise.all([hash(output), Promise.all(step.sources.map(s => hash(sources.find(src => fp(src) === s.pathFingerprint)!)))]); assertCurrent();
  const live = currentNode({ boardId: step.boardId }, id);
  assertRecordedBindings(step);
  if (fp(live.data.agentManualMedia) !== fp(step) || outputOf(step.kind, live.data) !== output || outputHash !== step.outputSha256 || sourceHashes.some((value, i) => value !== step.sources[i].sha256)) throw Error('人工结果或来源文件内容已变化，请重新确认');
  if (step.kind === 'sceneComposite') { const liveBoard = board({ boardId: step.boardId }); assertSceneBindings(step, live); if (!isSceneOutputFresh(live, liveBoard.nodes, liveBoard.edges) || sceneSignature(normalizeScene(live.data as Partial<SceneCompositeData>)) !== step.sceneKey) throw Error('合成布局已变化，请重新输出'); }
  b.updateData(id, { status: 'done', productionReady: true, agentSummary: step.kind === 'mark' ? 'Agent 已采用你的标记 · 原图保留' : 'Agent 已采用你的合成图 · 背景与素材保留' }, { result: true });
}

/** 交付时重新读源与结果文件；仅持久化“已完成”不能代替当前检查。 */
export async function readAgentManualMediaFacts(kind: string, source: string, outputs: Array<{ src: string; w: number; h: number }>, data: Record<string, unknown>, signal?: AbortSignal): Promise<Record<string, unknown>> {
  const step = data.agentManualMedia as AgentManualMediaStep | undefined;
  if (!step || step.schemaVersion !== 1 || step.status !== 'completed' || kind === 'imageEdit' && step.kind !== 'mark' || kind === 'sceneComposite' && step.kind !== 'sceneComposite') throw Error('人工步骤尚未完成，不能交付');
  const b = board({ boardId: step.boardId }), node = currentNode({ boardId: step.boardId }, step.nodeId), getSource = (s: ManualSource) => {
    const current = board({ boardId: step.boardId }), n = current.nodes.find(n => n.id === s.nodeId), src = n && nodeMainImage(n, current.nodes, current.edges); if (!src || fp(src) !== s.pathFingerprint) throw Error('人工步骤的来源图片已变化，未交付'); return src;
  };
  if (b.activeId !== step.boardId || !node || fp(node.data.agentManualMedia) !== fp(step) || outputs.length !== 1) throw Error('人工完成记录不属于当前节点或输出');
  assertRecordedBindings(step);
  if (step.kind === 'sceneComposite') { assertSceneBindings(step, node); if (!isSceneOutputFresh(node, b.nodes, b.edges) || sceneSignature(normalizeScene(node.data as Partial<SceneCompositeData>)) !== step.sceneKey) throw Error('合成输出已过期，未交付'); }
  const nodeVersion = fp(node.data), verifyNode = () => { signal?.throwIfAborted(); assertRecordedBindings(step); if (fp(currentNode({ boardId: step.boardId }, step.nodeId).data) !== nodeVersion) throw Error('检查期间人工结果节点已变化，未交付旧文件'); };
  const srcs = step.sources.map(getSource), hashes = await Promise.all(srcs.map(src => hash(src, signal)));
  if (hashes.some((value, i) => value !== step.sources[i].sha256)) throw Error('原图或背景文件内容已变化，未交付');
  const backgroundIndex = step.kind === 'sceneComposite' ? step.sources.findIndex(s => s.nodeId === step.backgroundNodeId) : 0, background = srcs[backgroundIndex];
  if (!background || step.kind === 'mark' && fp(source) !== step.sources[0].pathFingerprint) throw Error('人工结果的原图来源不一致');
  const [actual, original, outputHash] = await Promise.all([imageDims(outputs[0].src), imageDims(background), hash(outputs[0].src, signal)]); verifyNode();
  if (!actual || !original || actual.w !== original.w || actual.h !== original.h || actual.w !== step.width || actual.h !== step.height) throw Error('人工结果尺寸与原图或背景不一致，未交付');
  if (outputHash !== step.outputSha256) throw Error('人工结果文件内容已变化，未交付');
  const [after, outputAfter] = await Promise.all([Promise.all(step.sources.map(s => hash(getSource(s), signal))), hash(outputs[0].src, signal)]); verifyNode(); if (after.some((value, i) => value !== step.sources[i].sha256) || outputAfter !== outputHash) throw Error('检查期间原图、素材或结果文件已变化，未交付');
  if (step.kind === 'sceneComposite') { const live = currentNode({ boardId: step.boardId }, step.nodeId), current = board({ boardId: step.boardId }); assertSceneBindings(step, live); if (!isSceneOutputFresh(live, current.nodes, current.edges) || sceneSignature(normalizeScene(live.data as Partial<SceneCompositeData>)) !== step.sceneKey) throw Error('检查期间合成布局已变化，未交付'); }
  return { manualFacts: { completed: true, kind: step.kind, dimensionsMatch: true, sourceUnchanged: true, outputUnchanged: true, sceneFresh: step.kind === 'sceneComposite', width: actual.w, height: actual.h, sourceWidth: original.w, sourceHeight: original.h, sourceSha256: step.sources[backgroundIndex].sha256, outputSha256: outputHash } };
}
