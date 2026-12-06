import type { AgentRuntimeRun, AgentRuntimeTask, ChatMsg, ModelCard } from '../types';
import type { AgentReworkFixScope } from './rework';
import { reviewGoalMediaParameters, isGoalAestheticPreference, type GoalMediaParameters } from './goalMediaParameters.ts';

export type GoalQualityStatus = 'PASS' | 'FAIL' | 'UNVERIFIED';
export type GoalQualityRepair = 'none' | 'content-rework' | 'local-recovery' | 'wait';
/** sourceSignature 是原产物指纹；图片 SHA 来自读取到的实际文件，不由模型填写。 */
export type GoalQualityArtifact = {
  id: string; kind: 'text' | 'image' | 'video' | 'audio' | 'file'; description?: string; width?: number; height?: number;
  /** revision 是本次观察时的run版本；追加无关任务不改变原attempt的生产来源。 */
  runId: string; boardId: string; taskId: string; attemptId: string; revision: number;
  /** 仅原图片请求回执已有生产版本时填写，不从当前run推断。 */
  sourceRevision?: number;
  attemptSignature: string; sourceSignature: string; assetId?: string; path?: string; sha256?: string; text?: string;
};
export type GoalQualityCriterion = { id: string; instruction: string; source: string; taskIds?: readonly string[] };
export type GoalQualityFinding = {
  criterion: string; status: GoalQualityStatus; evidence: string; suggestion?: string;
  artifactIds: string[]; repair?: GoalQualityRepair; fixScope?: AgentReworkFixScope;
  /** 只用于无法客观判定的纯审美喜好，仍如实保留 UNVERIFIED。 */
  advisory?: true;
};
export type GoalQualityBinding = {
  runId: string; boardId: string; revision: number; taskId: string; nodeId: string;
  attemptId: string; attemptSignature: string; sourceSnapshot: string;
  artifacts: Array<Pick<GoalQualityArtifact, 'id' | 'assetId' | 'path' | 'sha256' | 'sourceSignature'>>;
};
export type GoalQualityReport = {
  schemaVersion: 1; checkedAt: number; originalGoal: string; binding: GoalQualityBinding;
  verdict: GoalQualityStatus | 'TECHNICAL_FAILURE'; findings: GoalQualityFinding[];
  repair: GoalQualityRepair;
};
/** 宿主按账本及当前资产核实的只读事实，不代表未提供的历史产出。 */
export type GoalQualityProgramFacts = {
  readonly currentAttempt: { readonly taskId: string; readonly attemptId: string; readonly imageCount: number; readonly videoCount: number };
  readonly runAdoptedOutputs: readonly { readonly taskId: string; readonly kind: 'image' | 'video'; readonly count: number; readonly parameters?: GoalMediaParameters }[];
};
export type GoalQualityReviewRequest = {
  originalGoal: string; taskGoal: string; criteria: GoalQualityCriterion[]; binding: GoalQualityBinding;
  artifacts: GoalQualityArtifact[]; images: string[];
  readonly programFacts: GoalQualityProgramFacts;
  upstream: GoalQualityUpstream[]; upstreamOmitted: Array<{ taskId: string; reason: string }>;
};
export type GoalQualityUpstream = { taskId: string; goal: string; kind: 'llmText' | 'prompt' | 'note'; text: string };
export type GoalQualityUpstreamReader = (run: AgentRuntimeRun, task: AgentRuntimeTask) => { text: unknown; outputFingerprint: string };
/** 只读直接依赖的当前正文；缺失/版本变化明确省略，超限整批省略，绝不截断。 */
export function collectGoalQualityUpstream(run: AgentRuntimeRun, task: AgentRuntimeTask, read: GoalQualityUpstreamReader) {
  const upstream: GoalQualityUpstream[] = [], upstreamOmitted: GoalQualityReviewRequest['upstreamOmitted'] = [];
  const fingerprints: unknown[] = [];
  for (const taskId of [...new Set(task.dependsOn)]) {
    const t = run.tasks.find(t => t.id === taskId);
    if (!t || !['llmText', 'prompt', 'note'].includes(t.kind)) continue;
    let actual: string | undefined, reason: string | undefined;
    if (t.status !== 'succeeded') reason = '上游文字任务尚未成功';
    else if (!t.outputFingerprint) reason = '上游未记录输出指纹';
    else {
      try {
        const value = read(run, t); actual = value.outputFingerprint;
        if (actual !== t.outputFingerprint) reason = '当前节点输出指纹与任务记录不一致';
        else if (typeof value.text !== 'string' || !value.text.trim()) reason = '当前节点缺少实际正文';
        else upstream.push({ taskId, goal: t.goal, kind: t.kind as GoalQualityUpstream['kind'], text: value.text });
      } catch { reason = '当前上游节点无法读取或来源已变化'; }
    }
    fingerprints.push({ taskId, goal: t.goal, kind: t.kind, status: t.status, recorded: t.outputFingerprint, actual });
    if (reason) upstreamOmitted.push({ taskId, reason });
  }
  if (upstream.reduce((n, item) => n + item.text.length, 0) > 16000) {
    upstreamOmitted.push(...upstream.map(({ taskId }) => ({ taskId, reason: '上游正文合计超过16000字，整批未纳入，未截断正文' })));
    upstream.length = 0;
  }
  return { upstream, upstreamOmitted, fingerprints };
}
export type GoalQualityReviewResponse = { status: GoalQualityStatus; findings: GoalQualityFinding[] };
export type GoalQualityPorts = {
  /** 必须读取当前画布/模型/输入与输出的来源指纹，不能返回传入快照。 */
  readCurrentSource: (runId: string, taskId: string) => Promise<string>;
  inspectTechnical: (run: AgentRuntimeRun, task: AgentRuntimeTask, artifacts: GoalQualityArtifact[], signal: AbortSignal) => Promise<GoalQualityFinding[]>;
  /** 纯过程/来源要求由程序账本核对；返回的判据不再交给内容模型。 */
  inspectCriteria?: (run: AgentRuntimeRun, task: AgentRuntimeTask, artifacts: GoalQualityArtifact[], criteria: GoalQualityCriterion[], signal: AbortSignal) => Promise<GoalQualityFinding[]>;
  /** 接原 reviewAgentText，保留它的规则及语义审核；缺端口保持未核验。 */
  textReview?: (request: GoalQualityReviewRequest, signal: AbortSignal) => Promise<GoalQualityReviewResponse>;
  loadImage?: (artifact: GoalQualityArtifact, signal: AbortSignal) => Promise<{ dataUrl: string; sha256?: string; sourceSignature?: string }>;
  visualReview?: (request: GoalQualityReviewRequest, signal: AbortSignal) => Promise<GoalQualityReviewResponse>;
};

function sameArtifact(a: GoalQualityArtifact, task: AgentRuntimeTask, run: AgentRuntimeRun): boolean {
  const attempt = task.attempts[task.attempts.length - 1];
  return !!attempt && attempt.status === 'done' && a.runId === run.id && a.boardId === run.boardId && a.taskId === task.id
    && a.attemptId === attempt.id && Number.isSafeInteger(a.revision) && a.revision >= 1 && a.revision <= run.revision && a.attemptSignature === attempt.signature
    && !!a.sourceSignature && a.sourceSignature === (attempt.outputFingerprint ?? task.outputFingerprint)
    && (a.sourceRevision === undefined || !!attempt.imageRequests?.some(r => r.attemptId === attempt.id && r.revision === a.sourceRevision && (!a.assetId || r.assetIds?.includes(a.assetId))))
    && (!a.assetId || task.outputAssetIds.includes(a.assetId) && !!attempt.assetIds?.includes(a.assetId));
}
/** 交付和审核共用同一归属判断，不从相似文件名或节点名称认领旧版本。 */
export function goalQualityArtifactCurrent(run: AgentRuntimeRun, artifact: GoalQualityArtifact): boolean {
  const task = run.tasks.find(t => t.id === artifact.taskId);
  return !!task && sameArtifact(artifact, task, run);
}
const validStatus = (v: unknown): v is GoalQualityStatus => v === 'PASS' || v === 'FAIL' || v === 'UNVERIFIED';
function parseReview(value: unknown, request: GoalQualityReviewRequest): GoalQualityReviewResponse {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('质量报告必须是结构化对象');
  const v = value as Record<string, unknown>;
  if (Object.keys(v).some(k => !['status', 'findings'].includes(k)) || !validStatus(v.status) || !Array.isArray(v.findings) || !v.findings.length) throw Error('质量报告缺少有效判定或实际证据');
  const ids = new Set(request.artifacts.map(a => a.id)), seen = new Set<string>();
  const findings = v.findings.map((raw): GoalQualityFinding => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw Error('质量问题格式无效');
    const f = raw as Record<string, unknown>;
    if (Object.keys(f).some(k => !['criterion', 'status', 'evidence', 'suggestion', 'artifactIds', 'fixScope'].includes(k))
      || typeof f.criterion !== 'string' || !request.criteria.some(c => c.id === f.criterion) || seen.has(f.criterion)
      || !validStatus(f.status) || typeof f.evidence !== 'string' || !f.evidence.trim() || f.evidence.length > 2400
      || !Array.isArray(f.artifactIds) || !f.artifactIds.length || f.artifactIds.some(id => typeof id !== 'string' || !ids.has(id))
      || f.suggestion !== undefined && (typeof f.suggestion !== 'string' || f.suggestion.length > 2400)
      || f.status === 'FAIL' && (typeof f.suggestion !== 'string' || !f.suggestion.trim())) throw Error('质量判定必须逐项引用本轮产物、证据和明确修复建议');
    const criterion = request.criteria.find(c => c.id === f.criterion)!;
    const requiredImages = request.artifacts.filter(a => a.kind === 'image' && (!criterion.taskIds || criterion.taskIds.includes(a.taskId)));
    if (requiredImages.some(a => !(f.artifactIds as string[]).includes(a.id))) throw Error('质量判定遗漏本项实际图片引用，不能以另一张图替代');
    seen.add(f.criterion);
    return { criterion: f.criterion, status: f.status, evidence: f.evidence, artifactIds: f.artifactIds as string[],
      ...(typeof f.suggestion === 'string' ? { suggestion: f.suggestion } : {}), ...(f.status === 'FAIL' ? { fixScope: f.fixScope === 'local' ? 'local' : 'recompose' } : {}), repair: f.status === 'FAIL' ? 'content-rework' : f.status === 'UNVERIFIED' ? 'wait' : 'none' };
  });
  if (request.criteria.some(c => !seen.has(c.id))) throw Error('质量报告遗漏检查项，不能采用局部通过');
  const computed = findings.some(f => f.status === 'FAIL') ? 'FAIL' : findings.some(f => f.status === 'UNVERIFIED') ? 'UNVERIFIED' : 'PASS';
  if (v.status !== computed) throw Error('质量总判定与逐项证据矛盾');
  return { status: computed, findings };
}
function unverified(evidence: string, ids: string[], criterion = 'observable-content'): GoalQualityFinding {
  return { criterion, status: 'UNVERIFIED', evidence, artifactIds: ids, repair: 'wait' };
}

/** 先做技术核对，再执行真实内容审核；没有可观察证据从不降格为通过。 */
export async function reviewGoalTaskQuality(input: {
  run: AgentRuntimeRun; taskId: string; artifacts: GoalQualityArtifact[]; criteria?: GoalQualityCriterion[]; signal: AbortSignal;
  programFacts?: GoalQualityProgramFacts; relatedArtifacts?: GoalQualityArtifact[];
  upstream?: GoalQualityUpstream[]; upstreamOmitted?: GoalQualityReviewRequest['upstreamOmitted'];
}, ports: GoalQualityPorts): Promise<GoalQualityReport> {
  const { run, signal } = input, task = run.tasks.find(t => t.id === input.taskId);
  signal.throwIfAborted();
  if (!task || !input.artifacts.length || input.artifacts.some(a => !sameArtifact(a, task, run)) || new Set(input.artifacts.map(a => a.id)).size !== input.artifacts.length) throw Error('质量审核产物归属或版本不一致');
  const artifacts = structuredClone(input.artifacts), related = structuredClone(input.relatedArtifacts ?? []), attempt = task.attempts[task.attempts.length - 1];
  if (related.some(a => a.kind !== 'image' || !goalQualityArtifactCurrent(run, a)) || new Set([...artifacts, ...related].map(a => a.id)).size !== artifacts.length + related.length) throw Error('相关质量审核产物归属或版本不一致');
  const source = await ports.readCurrentSource(run.id, task.id);
  if (!source) throw Error('质量审核缺少真实来源指纹');
  const relatedSources = new Map<string, string>();
  for (const artifact of related) if (!relatedSources.has(artifact.taskId)) relatedSources.set(artifact.taskId, await ports.readCurrentSource(run.id, artifact.taskId));
  const assertCurrent = async () => {
    signal.throwIfAborted(); if (await ports.readCurrentSource(run.id, task.id) !== source) throw Error('质量审核来源已变化，拒绝采用旧报告');
    for (const [taskId, snapshot] of relatedSources) if (await ports.readCurrentSource(run.id, taskId) !== snapshot) throw Error('相关图片来源已变化，拒绝采用旧报告');
    signal.throwIfAborted();
  };
  const binding: GoalQualityBinding = { runId: run.id, boardId: run.boardId, revision: run.revision, taskId: task.id, nodeId: task.nodeId,
    attemptId: attempt.id, attemptSignature: attempt.signature, sourceSnapshot: source,
    artifacts: artifacts.map(({ id, assetId, path, sha256, sourceSignature }) => ({ id, assetId, path, sha256, sourceSignature })) };
  const findings = await ports.inspectTechnical(run, task, artifacts, signal); await assertCurrent();
  const report = (verdict: GoalQualityReport['verdict'], repair: GoalQualityRepair): GoalQualityReport => ({ schemaVersion: 1, checkedAt: Date.now(), originalGoal: run.goal, binding, verdict, findings, repair });
  if (findings.some(f => f.status === 'FAIL')) return report('TECHNICAL_FAILURE', 'local-recovery');
  // 原检查缺少技术/内容分类时保留失败且等待；不能猜测为技术故障或自动覆盖旧失败。
  for (const q of task.quality ?? []) if (!q.passed && q.severity !== 'warning') findings.push({ criterion: q.rule, status: 'FAIL', evidence: q.evidence, artifactIds: artifacts.map(a => a.id), repair: 'wait' });
  let criteria = input.criteria ?? [{ id: 'goal', instruction: '依据原始需求和本任务目标检查实际内容是否完整、正确，报告具体错误与修复建议；不可观察部分明确未核验。', source: run.goal }];
  if (!criteria.length || criteria.some(c => !c.id || !c.instruction.trim() || !c.source.trim()) || new Set(criteria.map(c => c.id)).size !== criteria.length) throw Error('质量检查项必须绑定原始要求');
  if (ports.inspectCriteria) {
    const checked = await ports.inspectCriteria(run, task, artifacts, criteria, signal); await assertCurrent();
    if (checked.some(f => !criteria.some(c => c.id === f.criterion)) || new Set(checked.map(f => f.criterion)).size !== checked.length) throw Error('程序来源检查返回了不属于本次要求的判据');
    findings.push(...checked); criteria = criteria.filter(c => !checked.some(f => f.criterion === c.id));
    if (checked.some(f => f.status === 'FAIL')) return report('FAIL', 'wait');
  }
  const programFacts = structuredClone(input.programFacts ?? { currentAttempt: { taskId: task.id, attemptId: attempt.id,
    imageCount: artifacts.filter(a => a.kind === 'image').length, videoCount: artifacts.filter(a => a.kind === 'video').length }, runAdoptedOutputs: [] });
  const parameterReview = reviewGoalMediaParameters(criteria, [...artifacts, ...related], programFacts);
  findings.push(...parameterReview.findings); criteria = parameterReview.criteria;
  if (parameterReview.findings.some(f => f.status !== 'PASS')) return report(parameterReview.findings.some(f => f.status === 'FAIL') ? 'FAIL' : 'UNVERIFIED', 'wait');
  const request: GoalQualityReviewRequest = { originalGoal: run.goal, taskGoal: task.goal, criteria, binding, artifacts, images: [], programFacts, upstream: input.upstream ?? [], upstreamOmitted: input.upstreamOmitted ?? [] };
  const content = async (reviewer: NonNullable<GoalQualityPorts['visualReview']>, scoped: GoalQualityReviewRequest) => {
    let response: unknown;
    try { response = await reviewer(scoped, signal); }
    catch (e) { await assertCurrent(); findings.push(unverified(`内容审核未取得可靠回执：${String(e).slice(0, 600)}`, scoped.artifacts.map(a => a.id))); return; }
    await assertCurrent();
    try { findings.push(...parseReview(response, scoped).findings.map(f => f.status === 'UNVERIFIED' && scoped.criteria.some(c => c.id === f.criterion && isGoalAestheticPreference(c)) ? { ...f, advisory: true as const, repair: 'none' as const } : f)); }
    catch (e) { findings.push(unverified(`内容审核回执无效：${String(e).slice(0, 600)}`, scoped.artifacts.map(a => a.id))); }
  };
  const texts = artifacts.filter(a => a.kind === 'text');
  if (criteria.length && texts.length) {
    if (texts.some(a => !a.text?.trim())) findings.push(unverified('未读取实际文本产物', texts.map(a => a.id)));
    else if (ports.textReview) await content(ports.textReview, { ...request, artifacts: texts });
    else findings.push(unverified('未接入原正文审核，文本内容未核验', texts.map(a => a.id)));
  }
  const images = [...artifacts, ...related].filter(a => a.kind === 'image').sort((a, b) => run.tasks.findIndex(t => t.id === a.taskId) - run.tasks.findIndex(t => t.id === b.taskId));
  if (criteria.length && images.length) {
    if (!ports.visualReview || !ports.loadImage) findings.push(unverified('无已配置视觉模型或真实图片读取端口，图像内容未核验', images.map(a => a.id)));
    else {
      const loaded: string[] = [];
      for (const artifact of images) {
        try {
          const image = await ports.loadImage(artifact, signal); await assertCurrent();
          if (!/^data:image\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=\s]+$/i.test(image.dataUrl)
            || artifact.sha256 && image.sha256 !== artifact.sha256 || image.sourceSignature && image.sourceSignature !== artifact.sourceSignature) throw Error('图片实际字节或来源签名不一致');
          loaded.push(image.dataUrl);
        } catch (e) { await assertCurrent(); findings.push({ criterion: 'image-source', status: 'FAIL', evidence: String(e).slice(0, 600), artifactIds: [artifact.id], repair: 'local-recovery' }); }
      }
      if (loaded.length !== images.length) return report('TECHNICAL_FAILURE', 'local-recovery');
      await content(ports.visualReview, { ...request, artifacts: images, images: loaded });
    }
  }
  const unsupported = artifacts.filter(a => !['text', 'image'].includes(a.kind));
  if (criteria.length && unsupported.length) findings.push(unverified('该产物尚无完整内容观察端口；离散图片不代表完整视频动态或音轨审核', unsupported.map(a => a.id)));
  await assertCurrent();
  const failures = findings.filter(f => f.status === 'FAIL');
  return failures.length ? report('FAIL', failures.every(f => f.repair === 'content-rework') ? 'content-rework' : 'wait') : findings.some(f => f.status === 'UNVERIFIED' && !f.advisory) ? report('UNVERIFIED', 'wait') : report('PASS', 'none');
}

/** 生产端将现有 chatStream 与预算/提交前账本注入；图片作为真实 ChatMsg.images 输入。 */
export function createGoalQualityChatReviewer(config: {
  card: ModelCard; vision: boolean;
  chatStream: (card: ModelCard, messages: ChatMsg[], options: { system: string; signal: AbortSignal; disableThinking: boolean }) => Promise<{ text: string; completion?: { complete: boolean; doneReason?: string; invalidFields?: unknown[] } }>;
  beforeRequest: (request: GoalQualityReviewRequest, signal: AbortSignal) => Promise<void>;
}): NonNullable<GoalQualityPorts['visualReview']> {
  return async (request, signal) => {
    signal.throwIfAborted();
    if (!config.vision || !request.images.length) throw Error('当前模型没有已核实的视觉能力或缺实际图片');
    const user = JSON.stringify({ originalGoal: request.originalGoal, taskGoal: request.taskGoal, criteria: request.criteria, binding: request.binding,
      artifacts: request.artifacts.map((a, i) => ({ ...a, picture: i + 1 })), programFacts: request.programFacts, upstream: request.upstream ?? [], upstreamOmitted: request.upstreamOmitted ?? [] });
    if (user.length > 48000) throw Error('质量审核上下文超限，未截断原始要求');
    await config.beforeRequest(request, signal); signal.throwIfAborted();
    const response = await config.chatStream(config.card, [{ role: 'user', text: user, images: request.images }], {
      signal, disableThinking: true,
      system: '审核实际图片而非提示词。原始目标是约束真源。upstream 是本任务依赖的上游实际正文，仅用于核对与其相关的要求；图片内容仍以实际图片为准。只检查所给criteria中的画面内容；画质档位、发送尺寸、模型等参数已由程序根据实际请求记录核对，不得从外观推断，也不得因此判为未核实。artifacts与图片按交付顺序逐项对应；每项只判断其taskIds指定的成果，其余图片作为对照，跨图要求必须核对并引用该项全部相关图片。数量、是否仅生成N张等以宿主核实的 programFacts 为准：currentAttempt 是本次被审attempt的实际图片/视频数量，runAdoptedOutputs 是本run各任务当前已采用的产出数量；不推测未提供的生成历史。仅返回JSON：{"status":"PASS|FAIL|UNVERIFIED","findings":[{"criterion":"所给检查项id","status":"PASS|FAIL|UNVERIFIED","evidence":"实际可见的具体证据","suggestion":"失败时的定点修复建议","artifactIds":["实际产物id"],"fixScope":"local|recompose"}]}。逐项覆盖全部检查项，引用实际产物；FAIL必须给修复建议。FAIL的fixScope填local表示保留现有构图、人物与画幅只改局部（如去字、小物件或颜色），需要改变构图或主体则填recompose。静态图片中的动作或动态描述（驶来、奔跑、飘落等），按画面是否呈现该动作的可见姿态、朝向、动势判断，可PASS或FAIL。只有声音、时间先后、真实运动过程等静态画面本质无法呈现的要求，以及无法观察或证据不足时才UNVERIFIED。不要输出思考过程或complete字段。',
    });
    signal.throwIfAborted();
    if (response.completion && (!response.completion.complete || response.completion.doneReason === 'length' || response.completion.invalidFields?.length)) throw Error('质量审核结束凭证不完整');
    if (response.text.length > 24000) throw Error('质量审核回执过长');
    const parsed = parseReview(JSON.parse(response.text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')), request);
    return { status: parsed.status, findings: parsed.findings.map(({ repair: _repair, ...finding }) => finding) };
  };
}

/** 仅请求原Runtime返工此问题任务及其原有依赖闭包；本函数不提交模型、不创建另一任务链。 */
export async function repairGoalTaskQuality(input: { run: AgentRuntimeRun; report: GoalQualityReport; repairCount: number; signal: AbortSignal }, ports: {
  readCurrentSource: GoalQualityPorts['readCurrentSource'];
  reworkAgentTask: (runId: string, taskId: string, instruction: string, fixScope?: AgentReworkFixScope) => Promise<unknown>;
}): Promise<{ action: 'reworked' | 'blocked' | 'wait' | 'none'; reason: string; taskId: string }> {
  const { run, report, signal } = input, taskId = report.binding.taskId, result = (action: 'reworked' | 'blocked' | 'wait' | 'none', reason: string) => ({ action, reason, taskId });
  signal.throwIfAborted();
  const task = run.tasks.find(t => t.id === taskId), attempt = task?.attempts[task.attempts.length - 1];
  if (!task || run.id !== report.binding.runId || run.boardId !== report.binding.boardId || report.binding.revision > run.revision || task.nodeId !== report.binding.nodeId || attempt?.id !== report.binding.attemptId || attempt.signature !== report.binding.attemptSignature) return result('blocked', '质量报告不属于当前任务版本');
  const affected = new Set([taskId]); let changed = true;
  while (changed) { changed = false; for (const t of run.tasks) if (!affected.has(t.id) && t.dependsOn.some(id => affected.has(id))) { affected.add(t.id); changed = true; } }
  if (run.tasks.some(t => affected.has(t.id) && (t.contentReviewPending || t.attempts.some(a => a.status === 'unknown' || a.status === 'submitted' || a.imageRequests?.some(r => ['submitted', 'receiving', 'received', 'unknown'].includes(r.status)) || a.contentReviews?.some(r => r.status === 'submitted' || r.status === 'unknown'))))) return result('wait', '原任务或依赖闭包有未知结果，先核对原回执，禁止重投');
  if (report.verdict === 'PASS') return result('none', '质量已通过');
  if (report.verdict !== 'FAIL' || report.repair !== 'content-rework') return result('wait', '技术故障先本地恢复；未观察内容等待审核，不重投生成');
  if (['running', 'planning', 'canceled'].includes(run.status) || !Number.isInteger(input.repairCount) || input.repairCount < 0 || input.repairCount >= run.limits.maxRetries) return result('blocked', '任务在途、已取消或返工次数达到上限');
  if (await ports.readCurrentSource(run.id, taskId) !== report.binding.sourceSnapshot) return result('blocked', '审核后来源已变化');
  signal.throwIfAborted();
  const failed = report.findings.filter(f => f.status === 'FAIL' && f.repair === 'content-rework');
  if (!failed.length || failed.some(f => !f.suggestion?.trim())) return result('blocked', '缺少可执行的定点修复建议');
  const instruction = failed.map(f => `${f.criterion}：${f.evidence}\n修复：${f.suggestion}`).join('\n');
  if (instruction.length > 2400) return result('blocked', '修复建议超出原Runtime边界，不截断后提交');
  const fixScope = task.kind === 'imageGen' && report.findings.filter(f => f.status === 'FAIL').every(f => f.fixScope === 'local') ? 'local' : 'recompose';
  await ports.reworkAgentTask(run.id, taskId, instruction, fixScope);
  return result('reworked', '仅已建立原任务的局部返工，执行仍由原Runtime负责');
}
