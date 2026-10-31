import type { AgentFilmAudioSource, AgentFilmFile, AgentFilmPostOptions, AgentFilmPostPlan, AgentRuntimeRun, AssetItem, DirectorDelivery, DirectorProject } from "../types";
import { loadJSONChecked, saveJSON } from "../persist";
import { waitAgentTurn } from "../agentTurn";
import { directorAssetSignature } from "../directorDeliveryInputs";

export type AgentFilmPostSource = { run: AgentRuntimeRun; project: DirectorProject; assets: AssetItem[]; activeBoardId: string; taskSignatures: unknown; mediaTool?: unknown };
export type AgentFilmPostAudioSlot = { trackId: string; kind: AgentFilmAudioSource["kind"]; segmentId?: string; sceneId?: string; asset: AssetItem };
export type AgentFilmPostAudioContext = { runId: string; boardId: string; projectId: string; revision: number; environmentSound?: NonNullable<AgentRuntimeRun["contentPolicy"]>["environmentSound"] };
export type AgentFilmPostPorts = {
  confirmAudioSources?: (slots: AgentFilmPostAudioSlot[], context: AgentFilmPostAudioContext, signal: AbortSignal) => Promise<AgentFilmAudioSource[]>;
  read: () => AgentFilmPostSource; assertReady: () => void; fingerprint: (v: unknown) => string;
  sync: () => Promise<void>;
  files: (ids: string[], assertCurrent: () => void, signal: AbortSignal) => Promise<AgentFilmFile[]>;
  preflight: () => { signature: string; projectSignature: string; sourceTakeIds: string[]; sourceAssetIds: string[]; missing: string[]; skipped: number; clipCount: number };
  output: (id: string) => Promise<{ outPath: string; taskId: string }>;
  render: (plan: AgentFilmPostPlan, signal: AbortSignal, assertCurrent: () => void) => Promise<DirectorDelivery>;
  renderedFile: (plan: AgentFilmPostPlan, assetId: string, assertCurrent: () => void, signal: AbortSignal) => Promise<AgentFilmFile>;
  quarantine: (plan: AgentFilmPostPlan) => Promise<void>;
  uid: () => string; now: () => number; startedAt: number;
};
const FILE = "agent-workflow-phases.json", BACKUP = "agent-workflow-phases.backup.json";
let records: AgentFilmPostPlan[] = [], loaded: Promise<void> | undefined, chain: Promise<unknown> = Promise.resolve();
const failedSaves = new Set<string>();
const executing = new Set<string>();
const stages = ["prepared", "synced", "checked", "rendering", "delivered"], statuses = ["ready", "running", "paused", "unknown", "conflict", "delivered"];
const id = (s: unknown): s is string => typeof s === "string" && /^[A-Za-z0-9_-]{1,160}$/.test(s) && !["__proto__", "prototype", "constructor"].includes(s);
const hex = (s: unknown) => typeof s === "string" && /^[a-f0-9]{64}$/.test(s);
function need(ok: unknown, why: string): asserts ok { if (!ok) throw Error("后期连续执行：" + why); }
const clone = <T>(v: T): T => structuredClone(v);
function validateOptions(options: AgentFilmPostOptions) {
  need(options && Object.keys(options).every(k => ["presetId", "audioSources"].includes(k)) && (options.presetId === undefined || typeof options.presetId === "string" && options.presetId.length <= 64), "首版不支持TTS或其他阶段选项");
  need(options.audioSources === undefined || Array.isArray(options.audioSources) && options.audioSources.length <= 128 && options.audioSources.every(s => s && id(s.trackId) && id(s.assetId) && ["dialogue", "narration", "sfx", "ambient", "music"].includes(s.kind) && (s.provenance === "project-generated" || s.provenance === "shared-imported") && typeof s.statement === "string" && s.statement.trim().length >= 4 && s.statement.length <= 1200 && Array.isArray(s.environmentSoundSources) && s.environmentSoundSources.length <= 32 && new Set(s.environmentSoundSources).size === s.environmentSoundSources.length && s.environmentSoundSources.every(v => typeof v === "string" && v.trim().length > 0 && v.length <= 200) && Object.keys(s).every(k => ["trackId", "assetId", "kind", "provenance", "statement", "environmentSoundSources"].includes(k))), "逐轨来源格式异常，不能猜音轨或来源");
}
function validate(rows: unknown): asserts rows is AgentFilmPostPlan[] {
  need(Array.isArray(rows) && rows.length <= 128, "阶段账本格式或数量异常，不覆盖原文件");
  const seen = new Set<string>();
  for (const p of rows) {
    need(p && p.schemaVersion === 1 && id(p.id) && !seen.has(p.id) && [p.runId, p.boardId, p.projectId, p.nodeId].every(id) && Number.isInteger(p.revision) && p.revision > 0, "阶段归属或ID异常"); seen.add(p.id);
    need(p.scope === "existing-media-post" && p.newModelCalls === 0 && p.contentAcceptance === "unverified" && stages.includes(p.stage) && statuses.includes(p.status) && typeof p.sourceFingerprint === "string" && p.sourceFingerprint.length > 0, "阶段协议或来源异常");
    need(Array.isArray(p.sourceAssetIds) && p.sourceAssetIds.length > 0 && p.sourceAssetIds.length <= 128 && new Set(p.sourceAssetIds).size === p.sourceAssetIds.length && p.sourceAssetIds.every(id), "资产来源异常");
    need(Array.isArray(p.files) && p.files.length === p.sourceAssetIds.length && p.files.every((f: AgentFilmFile, i: number) => f.assetId === p.sourceAssetIds[i] && !!f.path && hex(f.sha256) && Number.isInteger(f.byteLength) && f.byteLength > 0), "真实文件凭证异常");
    need(Array.isArray(p.originalDeliveries) && p.originalDeliveries.length <= 128 && Number.isFinite(p.elapsedMs) && p.elapsedMs >= 0 && Number.isFinite(p.createdAt) && Number.isFinite(p.updatedAt), "历史或时间账本异常");
    validateOptions(p.options);
    if (p.stage === "rendering" || p.stage === "delivered") need(!!p.outPath && id(p.taskId) && typeof p.renderSignature === "string" && typeof p.projectSignature === "string" && Array.isArray(p.sourceTakeIds), "渲染意图缺少原输出位置／请求签名");
    if (p.status === "delivered") need(p.stage === "delivered" && id(p.deliveryId) && id(p.assetId) && p.outputFile?.assetId === p.assetId && hex(p.outputFile.sha256) && p.renderedFile?.assetId === p.assetId && p.renderedFile.path === p.outPath && p.renderedFile.sha256 === p.outputFile.sha256 && p.renderedFile.byteLength === p.outputFile.byteLength, "交付缺少原输出／图库复制双文件真实回执");
  }
}
export function loadAgentFilmPostPlans(): Promise<void> {
  return loaded ??= (async () => {
    const result = await loadJSONChecked<unknown>(FILE, "v1"); need(result.ok, "阶段账本读取失败，不用空记录覆盖");
    const value = result.value ?? []; validate(value); records = clone(value);
    // 冷恢复不续发：已提交但未核定的原渲染只可查询回执。
    const recoveredAt = Date.now();
    records = records.map(p => p.status === "running" ? { ...p, status: p.stage === "rendering" ? "unknown" : "paused", elapsedMs: p.elapsedMs + Math.max(0, recoveredAt - p.updatedAt), updatedAt: recoveredAt, error: "进程中断；未落盘执行时段计入原时限，显式核对原阶段，不自动重渲染" } : p);
  })();
}
export const getAgentFilmPostPlan = (runId: string) => clone([...records].reverse().find(p => p.runId === runId));
async function persist(change: (current: AgentFilmPostPlan[]) => AgentFilmPostPlan[], assertCurrent?: () => void): Promise<void> {
  const work = chain.catch(() => {}).then(async () => {
    assertCurrent?.(); const next = change(records); validate(next); assertCurrent?.();
    await saveJSON(BACKUP, "v1", records, { throwOnError: true });
    assertCurrent?.(); await saveJSON(FILE, "v1", next, { throwOnError: true }); assertCurrent?.(); records = clone(next);
  }); chain = work; await work;
}
async function update(plan: AgentFilmPostPlan, patch: Partial<AgentFilmPostPlan>, now: number, assertCurrent?: () => void) {
  let next: AgentFilmPostPlan | undefined;
  await persist(rows => { assertCurrent?.(); const current = rows.find(p => p.id === plan.id); need(current && JSON.stringify(current) === JSON.stringify(plan), "原阶段计划已被另一操作更新，拒绝旧CAS写入"); next = { ...current, ...patch, updatedAt: now }; return rows.map(p => p.id === plan.id ? next! : p); }, assertCurrent);
  return clone(next!);
}
const assetIdentity = (a: AssetItem) => ({ id: a.id, kind: a.kind, path: a.path, boardId: a.boardId, nodeId: a.nodeId, deletedAt: a.deletedAt, director: a.director, agentRun: a.agentRun });
function inputs(source: AgentFilmPostSource, options: AgentFilmPostOptions): string[] {
  const { run, project, assets } = source, ids: string[] = [];
  const byId = new Map(assets.map(a => [a.id, a]));
  for (const seg of project.scenes.flatMap(s => s.segments)) {
    const take = seg.takes?.find(t => t.id === seg.approvedTakeId), asset = take?.assetId ? byId.get(take.assetId) : undefined;
    need(take?.status === "done" && take.kind === "video" && take.target === "clip" && asset?.kind === "video" && !asset.deletedAt, "采用镜头或视频资产缺失"); ids.push(asset.id);
  }
  const tracks = (project.audioTracks ?? []).filter(t => !t.muted), sources = options.audioSources ?? [];
  need(project.postTimeline?.subtitles.length || !(project.audioTracks ?? []).some(t => (t.kind === "dialogue" || t.kind === "narration") && t.text?.trim()), "缺少已核定字幕时间；首版不从对白自动推造字幕");
  need(sources.length === tracks.length && new Set(sources.map(s => s.trackId)).size === sources.length, "每条已有音轨必须明确槽来源；首版不自动配音／补音轨");
  for (const track of tracks) {
    const asset = track.assetId ? byId.get(track.assetId) : undefined, declared = sources.find(s => s.trackId === track.id);
    need(asset?.kind === "audio" && !asset.deletedAt && declared?.assetId === asset.id && declared.kind === track.kind && typeof declared.statement === "string" && declared.statement.trim().length >= 4 && declared.statement.length <= 1200 && Array.isArray(declared.environmentSoundSources), "已有音轨来源待核；不按文件名认证，不调用TTS");
    need(declared.provenance === "project-generated" || declared.provenance === "shared-imported", "音轨须明确本项目生成或共享导入来源，不猜来源");
    need(declared.statement.trim() !== asset.name && declared.statement.trim() !== asset.path.split(/[\\/]/).pop(), "音轨来源不能只有文件名");
    if (declared.provenance === "project-generated") need(asset.director?.projectId === project.id && (!track.segmentId || asset.director.segmentId === track.segmentId), "音轨素材不属于声明的本项目生成槽；共享导入须另明确来源");
    const sounds = run.contentPolicy?.environmentSound;
    if (sounds) {
      need(declared.environmentSoundSources.every(s => sounds.allowed.includes(s)), "音轨声明超出原环境音白名单");
      if (track.kind === "ambient" || track.kind === "sfx") need(declared.environmentSoundSources.length > 0 && declared.environmentSoundSources.every(s => sounds.allowed.includes(s)), "原环境音禁止或缺少逐轨允许来源");
    }
    // 只消费已验证分镜采用的原声禁行，不重写一个引用/否定句regex。
    const voiceLines = project.agentStoryboard?.originalRequirements === run.contentPolicy?.source ? project.scenes.flatMap(s => s.segments.flatMap(seg => seg.promptOverride?.split("\n").filter(line => line.startsWith("原声禁约束：")) ?? [])) : [];
    if (track.kind === "dialogue" && voiceLines.some(line => /无台词|无对白|禁止对白|禁止台词|不要对白|不要台词/.test(line)) || track.kind === "narration" && voiceLines.some(line => /无旁白|无配音|禁止旁白|禁止配音|不要旁白|不要配音/.test(line))) need(false, "已采用分镜保留对应原声禁约束，不能自行加入配音");
    ids.push(asset.id);
  }
  for (const card of project.postTimeline?.titleCards ?? []) if (card.kind === "image") { need(card.assetId && byId.has(card.assetId) && !byId.get(card.assetId)?.deletedAt, "标题图片资产缺失"); ids.push(card.assetId); }
  need(ids.length > 0, "没有可连续交付的已采用视频"); return [...new Set(ids)];
}
function sourceProjection(source: AgentFilmPostSource, ids: string[]) {
  const { run, project } = source;
  need(source.activeBoardId === run.boardId && run.applied && !["running", "planning", "canceled"].includes(run.status) && run.directorBinding?.projectId === project.id && run.directorBinding.nodeId === project.nodeId && project.boardId === run.boardId, "画布／任务／导演归属变化");
  const { updatedAt: _u, studioUi: _s, uiState: _i, deliveries: _d, exportAssetId: _e, ...business } = project as DirectorProject & { uiState?: unknown };
  const assets = new Map(source.assets.map(a => [a.id, a]));
  need(ids.every(id => assets.has(id)), "确认所引用的媒体资产缺失");
  // 已完成DAG的执行授权在合法冷恢复中清除；它不能重新授权后期，也不代表创作来源变化。
  // 其余状态、预算/时限、revision、raw、review、模型及输入仍逐值冻结。
  return { run: { ...run, updatedAt: undefined, elapsedMs: run.elapsedMs ?? 0, ...(run.status === "succeeded" ? { authorization: undefined } : {}) }, project: business, taskSignatures: source.taskSignatures, mediaTool: source.mediaTool, assets: ids.map(id => assetIdentity(assets.get(id)!)) };
}
function fingerprint(source: AgentFilmPostSource, options: AgentFilmPostOptions, ports: AgentFilmPostPorts): string {
  return ports.fingerprint({ ...sourceProjection(source, inputs(source, options)), options });
}
// 只冻结当前项目引用的媒体；无关图库增改不使用户事实确认失效。
function audioConfirmationSource(source: AgentFilmPostSource, ports: AgentFilmPostPorts) {
  const tracks = (source.project.audioTracks ?? []).filter(t => !t.muted);
  need(tracks.length <= 128 && new Set(tracks.map(t => t.id)).size === tracks.length, "音轨槽身份或数量异常");
  const byId = new Map(source.assets.map(a => [a.id, a]));
  const slots = tracks.map(t => {
    const asset = byId.get(t.assetId ?? "");
    need(id(t.id) && asset?.kind === "audio" && !asset.deletedAt, "已有音轨来源待核；原资产不存在或已删除");
    return { trackId: t.id, kind: t.kind, segmentId: t.segmentId, sceneId: t.sceneId, asset };
  });
  const videoIds = source.project.scenes.flatMap(s => s.segments.map(seg => seg.takes?.find(t => t.id === seg.approvedTakeId)?.assetId));
  const titleIds = (source.project.postTimeline?.titleCards ?? []).filter(t => t.kind === "image").map(t => t.assetId);
  need(videoIds.every(Boolean) && titleIds.every(Boolean), "采用镜头或标题资产缺失");
  const ids = [...new Set([...videoIds, ...slots.map(s => s.asset.id), ...titleIds] as string[])];
  const frozen = ports.fingerprint({ source: sourceProjection(source, ids), media: directorAssetSignature(ids, source.assets), names: ids.map(id => byId.get(id)?.name) });
  const context: AgentFilmPostAudioContext = { runId: source.run.id, boardId: source.run.boardId, projectId: source.project.id, revision: source.run.revision, environmentSound: source.run.contentPolicy?.environmentSound };
  return { frozen, slots, context, ids };
}
function ownDeliveries(plan: AgentFilmPostPlan, source: AgentFilmPostSource) {
  return (source.project.deliveries ?? []).filter(d => { const a = source.assets.find(a => a.id === d.assetId), origin = d.agentPost; return !!plan.outPath && origin?.schemaVersion === 1 && origin.runId === plan.runId && origin.phaseId === plan.id && origin.taskId === plan.taskId && origin.outPath === plan.outPath && a?.director?.projectId === plan.projectId && a.director.role === "export" && a.boardId === plan.boardId && a.nodeId === plan.nodeId; });
}
function assertHistory(plan: AgentFilmPostPlan, source: AgentFilmPostSource, ports: AgentFilmPostPorts) {
  const own = ownDeliveries(plan, source); need(own.length <= 1, "原输出路径对应多个交付，保留待核");
  const old = (source.project.deliveries ?? []).filter(d => !own.some(v => v.id === d.id));
  need(old.length === plan.originalDeliveries.length && old.every((d, i) => ports.fingerprint(d) === ports.fingerprint(plan.originalDeliveries[i]) || plan.originalDeliveries[i].status === "current" && d.status === "stale" && own[0]?.status === "current" && ports.fingerprint({ ...d, status: "current" }) === ports.fingerprint(plan.originalDeliveries[i])), "历史成片或人工采用发生变化");
  need(source.project.exportAssetId === plan.originalExportAssetId || own[0]?.assetId === source.project.exportAssetId, "当前成片被其他操作改选");
}
function guard(plan: AgentFilmPostPlan, ports: AgentFilmPostPorts, signal: AbortSignal) {
  signal.throwIfAborted(); ports.assertReady(); const source = ports.read();
  const exact=fingerprint(source,plan.options,ports)===plan.sourceFingerprint,run=source.run;
  // 兼容旧计划的原ready→冷恢复paused；仍须逐值匹配原指纹，不改写旧凭证或补回执行授权。
  const coldReady=!exact&&run.status==='paused'&&run.activeSince===undefined&&run.authorization===undefined&&!run.tasks.some(t=>t.status==='running'||t.attempts.some(a=>a.status==='submitted'))
    &&fingerprint({...source,run:{...run,status:'ready'}},plan.options,ports)===plan.sourceFingerprint;
  need(source.run.revision === plan.revision && source.run.id === plan.runId && source.project.id === plan.projectId && source.project.nodeId === plan.nodeId && (exact||coldReady), "输入／原回包／审核／项目／素材版本变化，旧计划失效");
  assertHistory(plan, source, ports);
}
async function filesCurrent(plan: AgentFilmPostPlan, ports: AgentFilmPostPorts, signal: AbortSignal) {
  const check = () => guard(plan, ports, signal); check(); const files = await ports.files(plan.sourceAssetIds, check, signal); check();
  need(ports.fingerprint(files) === ports.fingerprint(plan.files), "原媒体实际字节或SHA变化");
}
export async function prepareAgentFilmPostPlan(ports: AgentFilmPostPorts, options: AgentFilmPostOptions, signal: AbortSignal): Promise<AgentFilmPostPlan> {
  await loadAgentFilmPostPlans(); signal.throwIfAborted();
  options = clone(options); validateOptions(options);
  ports.assertReady(); let source = ports.read(); const old = getAgentFilmPostPlan(source.run.id);
  if (old) { need(ports.fingerprint(old.options) === ports.fingerprint(options), "已有阶段选项冻结，不能静默另开或改写"); guard(old, ports, signal); await filesCurrent(old, ports, signal); return old; }
  let confirmationFiles: AgentFilmFile[] | undefined;
  if (options.audioSources === undefined && source.project.audioTracks?.some(t => !t.muted) && ports.confirmAudioSources) {
    const before = audioConfirmationSource(source, ports);
    const confirmationCurrent = () => { signal.throwIfAborted(); ports.assertReady(); need(audioConfirmationSource(ports.read(), ports).frozen === before.frozen, "音轨来源确认等待期间任务／项目／素材发生变化，未创建后期计划"); };
    confirmationFiles = await ports.files(before.ids, confirmationCurrent, signal); confirmationCurrent();
    const audioSources = await waitAgentTurn(ports.confirmAudioSources(clone(before.slots), clone(before.context), signal), signal);
    signal.throwIfAborted(); ports.assertReady(); source = ports.read();
    need(audioConfirmationSource(source, ports).frozen === before.frozen, "音轨来源确认等待期间任务／项目／素材发生变化，未创建后期计划");
    options = { ...options, audioSources: clone(audioSources) }; validateOptions(options);
  }
  const frozen = fingerprint(source, options, ports);
  const check = () => { signal.throwIfAborted(); ports.assertReady(); need(fingerprint(ports.read(), options, ports) === frozen, "准备await期间来源变化"); };
  const sourceAssetIds = inputs(source, options), files = await ports.files(sourceAssetIds, check, signal); check();
  if (confirmationFiles) need(ports.fingerprint(files) === ports.fingerprint(confirmationFiles), "确认期间实际媒体字节或SHA变化，未创建后期计划");
  const now = ports.now(), plan: AgentFilmPostPlan = { schemaVersion: 1, id: `film_${ports.uid()}`, runId: source.run.id, boardId: source.run.boardId, projectId: source.project.id, nodeId: source.project.nodeId, revision: source.run.revision, scope: "existing-media-post", newModelCalls: 0, contentAcceptance: "unverified", options: clone(options), sourceFingerprint: frozen, sourceAssetIds, files, originalDeliveries: clone(source.project.deliveries ?? []), originalExportAssetId: source.project.exportAssetId, stage: "prepared", status: "ready", createdAt: now, updatedAt: now, elapsedMs: Math.max(0, now - ports.startedAt) };
  await persist(rows => { need(!rows.some(p => p.runId === plan.runId), "同一run已有并发阶段计划，不能重复建立"); return [...rows, plan]; });
  try { check(); await filesCurrent(plan, ports, signal); return clone(plan); }
  catch (e) { try { await update(plan, { status: "conflict", error: String(e) }, ports.now()); } catch { failedSaves.add(plan.id); } throw e; }
}
export async function executeAgentFilmPostPlan(planId: string, ports: AgentFilmPostPorts, signal: AbortSignal): Promise<AgentFilmPostPlan> {
  await loadAgentFilmPostPlans(); let plan = clone(records.find(p => p.id === planId)); need(plan && !failedSaves.has(plan.id), "阶段保存失败待核或计划不存在；不重新提交");
  need(plan.status !== "conflict", "原计划已有来源冲突，不伪装fresh或自动另建");
  need(!executing.has(planId), "原后期计划正在执行"); executing.add(planId);
  const began = Math.max(ports.startedAt, plan.updatedAt), elapsed = plan.elapsedMs, check = () => guard(plan!, ports, signal);
  const save = async (patch: Partial<AgentFilmPostPlan>, receiptGuard?: () => void) => { plan = await update(plan!, { ...patch, elapsedMs: elapsed + Math.max(0, ports.now() - began) }, ports.now(), receiptGuard); check(); receiptGuard?.(); await filesCurrent(plan, ports, signal); receiptGuard?.(); };
  const received = async (): Promise<AgentFilmPostPlan | undefined> => {
    const source = ports.read(), matches = ownDeliveries(plan!, source); if (!matches.length) return;
    const delivery = matches[0], asset = source.assets.find(a => a.id === delivery.assetId);
    need(delivery.status === "current" && source.project.exportAssetId === delivery.assetId && delivery.renderSignature === plan!.renderSignature && delivery.projectSignature === plan!.projectSignature && ports.fingerprint(delivery.sourceTakeIds) === ports.fingerprint(plan!.sourceTakeIds) && ports.fingerprint(delivery.sourceAssetIds) === ports.fingerprint(plan!.sourceAssetIds) && !!asset && asset.kind === "video" && !asset.deletedAt && delivery.quality.length > 0 && delivery.quality.every(q => q.passed || q.severity === "warning"), "原渲染回执未形成有效当前工程交付");
    need(delivery.sourceAssetSignature === directorAssetSignature(plan!.sourceAssetIds, source.assets) && delivery.outputAssetSignature === directorAssetSignature([asset!.id], source.assets), "原交付资产快照回执不符，不能凭current标记采用");
    const receiptFingerprint = ports.fingerprint(delivery), outputSignature = directorAssetSignature([asset!.id], source.assets);
    const receiptGuard = () => {
      check(); const live = ports.read(), matches = ownDeliveries(plan!, live), currentAsset = live.assets.find(a => a.id === asset!.id);
      need(matches.length === 1 && matches[0].id === delivery.id && ports.fingerprint(matches[0]) === receiptFingerprint && live.project.exportAssetId === asset!.id
        && currentAsset?.kind === "video" && !currentAsset.deletedAt && directorAssetSignature([asset!.id], live.assets) === outputSignature
        && directorAssetSignature(plan!.sourceAssetIds, live.assets) === delivery.sourceAssetSignature, "原交付回执／输出资产身份在核对或保存期间变化，不采用晚到结果");
    };
    receiptGuard(); const output = await ports.files([asset!.id], receiptGuard, signal); receiptGuard(); await filesCurrent(plan!, ports, signal); receiptGuard();
    const rendered = await ports.renderedFile(plan!, asset!.id, receiptGuard, signal); receiptGuard(); await filesCurrent(plan!, ports, signal); receiptGuard();
    need(rendered.path === plan!.outPath && rendered.sha256 === output[0]?.sha256 && rendered.byteLength === output[0]?.byteLength, "原渲染文件与图库复制文件实际SHA不同，不采用不修写原文件");
    if (plan!.stage === "delivered") need(ports.fingerprint(output[0]) === ports.fingerprint(plan!.outputFile), "已交付文件字节变化，不能重记SHA冒充同一原交付");
    if (plan!.stage === "delivered") need(ports.fingerprint(rendered) === ports.fingerprint(plan!.renderedFile), "原渲染文件字节变化，不覆盖原SHA凭证");
    await save({ stage: "delivered", status: "delivered", deliveryId: delivery.id, assetId: asset!.id, outputFile: output[0], renderedFile: rendered, error: undefined }, receiptGuard); receiptGuard(); return plan;
  };
  try {
    check(); await filesCurrent(plan, ports, signal);
    if (plan.stage === "delivered" || plan.stage === "rendering" || plan.status === "unknown") {
      const found = await received(); if (found) return found;
      need(plan.stage !== "delivered", "已交付回执丢失；保留历史，不自动再渲染");
      await save({ status: "unknown", error: "原渲染未取得可验证回执；不会自动重渲染或覆盖原文件" }); return plan;
    }
    await save({ status: "running", error: undefined });
    if (plan.stage === "prepared") { await ports.sync(); check(); await filesCurrent(plan, ports, signal); await save({ stage: "synced" }); }
    const built = ports.preflight(); check(); need(!built.missing.length && !built.skipped && built.clipCount > 0, "后期输入不完整：" + built.missing.join("；"));
    need(ports.fingerprint(built.sourceAssetIds) === ports.fingerprint(plan.sourceAssetIds), "实际交付端口的来源列表不同");
    if (plan.stage === "synced") await save({ stage: "checked", renderSignature: built.signature, projectSignature: built.projectSignature, sourceTakeIds: built.sourceTakeIds });
    need(plan.renderSignature === built.signature, "原后期计划变化");
    const target = await ports.output(plan.id); check(); await filesCurrent(plan, ports, signal);
    await save({ stage: "rendering", outPath: target.outPath, taskId: target.taskId, renderSignature: built.signature });
    const receipt = await ports.render(plan, signal, check); check(); await filesCurrent(plan, ports, signal);
    need(receipt.status !== "failed", "原交付技术检查明确失败，保留失败文件和回执");
    const done = await received(); need(done, "渲染返回但没有原交付／图库回执，不报告完成"); return done;
  } catch (e) {
    const error = String(e instanceof Error ? e.message : e);
    if (plan.stage === "rendering" || plan.stage === "delivered") await ports.quarantine(plan).catch(() => undefined);
    try { plan = await update(plan, { status: plan.stage === "rendering" || plan.stage === "delivered" ? "unknown" : signal.aborted ? "paused" : "conflict", error, elapsedMs: elapsed + Math.max(0, ports.now() - began) }, ports.now()); }
    catch { failedSaves.add(plan.id); }
    throw e;
  } finally { executing.delete(planId); }
}
