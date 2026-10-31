import type { AgentRuntimeRun, AppNode, AssetItem, AgentStoryboardCompilation, AgentStoryboardShotFacts } from "../types";
import { compileAgentBibleSources, type AgentBiblePorts } from "./bibleVersions";
import { agentCallCount, agentContentPolicy, agentEffectiveGoal, agentRequiredTextReferences, agentTextReviewRequest, parseAgentTextReview } from "./content";
import { renderAgentTextCandidate } from "../canvasTask/textContract";
import { parseJsonLoose } from "../utils";

class Unsupported extends Error {
  constructor(readonly code: string, message: string, readonly contentPath?: string) { super(message); }
}
function need(value: unknown, code: string, message: string, path?: string): asserts value { if (!value) throw new Unsupported(code, message, path); }
function stable(value: unknown): string {
  const sort = (v: unknown): unknown => Array.isArray(v) ? v.map(sort) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined).sort(([a], [b]) => a.localeCompare(b)).map(([k, x]) => [k, sort(x)])) : v;
  return JSON.stringify(sort(value));
}
const same = (a: unknown, b: unknown) => stable(a) === stable(b);
function numericMs(value: string, unit: string): number | undefined {
  if (!/^\d+(?:\.\d{1,3})?$/.test(value) || /^(?:ms|毫秒)$/.test(unit) && value.includes(".")) return;
  const n = Number(value) * (/^(?:ms|毫秒)$/.test(unit) ? 1 : 1000);
  return Number.isSafeInteger(Math.round(n)) && n >= 0 ? Math.round(n) : undefined;
}
function clockMs(value: string): number | undefined {
  const parts = value.split(":"), seconds = parts.pop()!;
  if (parts.length < 1 || parts.length > 2 || !/^\d{2}(?:\.\d{1,3})?$/.test(seconds) || Number(seconds) >= 60 || parts.some(p => !/^\d{2}$/.test(p)) || Number(parts[parts.length - 1]) >= 60) return;
  return numericMs(seconds, "s")! + Number(parts.pop()) * 60000 + (parts.length ? Number(parts[0]) * 3600000 : 0);
}
function interval(text: string, path: string): [number, number] {
  const simple = text.trim().match(/^(\d+(?:\.\d{1,3})?)\s*(秒|s|毫秒|ms)?\s*(?:到|至|[–—~～-])\s*(\d+(?:\.\d{1,3})?)\s*(秒|s|毫秒|ms)$/);
  let start: number | undefined, end: number | undefined;
  if (simple && (!simple[2] || simple[2] === simple[4])) { start = numericMs(simple[1], simple[4]); end = numericMs(simple[3], simple[4]); }
  else {
    const clock = text.trim().match(/^(\d{2}:\d{2}(?::\d{2})?(?:\.\d{1,3})?)\s*[–—~-]\s*(\d{2}:\d{2}(?::\d{2})?(?:\.\d{1,3})?)$/);
    if (clock) { start = clockMs(clock[1]); end = clockMs(clock[2]); }
  }
  need(start !== undefined && end !== undefined && end > start, "ambiguous-time", "时段须是明确正向区间，不接受约数、单镜时长或补均分", path);
  return [start, end];
}
function durationSources(text: string, path: "run.contentPolicy.source" | "attempt.request.user.currentContract", attemptId?: string) {
  // 仅认明确总长，或原目标的“10秒小样/短片”句式；引用/否定/约数不提升为执行时限。
  const clean = text.replace(/```[\s\S]*?(?:```|$)|~~~[\s\S]*?(?:~~~|$)|`[^`\r\n]*`|“[^”]*”|‘[^’]*’|「[^」]*」|『[^』]*』|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|^[ \t]*>[^\r\n]*/gm, s => " ".repeat(s.length));
  const result: Array<{ path: typeof path; attemptId?: string; text: string; seconds: number }> = [];
  const patterns = [/(?:总时长|全片时长|总长)\s*[:：]?\s*(\d+(?:\.\d{1,3})?)\s*(毫秒|ms|秒|s)(?![\dA-Za-z])/g, /(\d+(?:\.\d{1,3})?)\s*(秒)(?:小样|短片|影片)/g];
  for (const [index, pattern] of patterns.entries()) for (const m of clean.matchAll(pattern)) {
    const prefix = clean.slice(0, m.index).split(/[。；;，,\n]/).pop() ?? "", sentencePrefix = clean.slice(0, m.index).split(/[。；;\n]/).pop() ?? "", suffix = clean.slice(m.index! + m[0].length).trimStart();
    // 范围、上下界和条件句不提供唯一执行总长；只忽略该不明确来源，不截取首数字冒充精确事实。
    if (index === 1 && !!prefix.trim() || /不要|不是|不声称|不制作|示例|例如|参考|引用|约|大概|预计|最多|最少|至多|至少|上限|下限|不超过|不低于|不少于|不长于|不短于/.test(prefix)
      || /如果|假如|假设|倘若|若(?!干)|如需|如为|当(?!前|下)|可能|可选|暂定|待定|未定|尚未|未确定|未明确|不确定|不明确/.test(sentencePrefix)
      || /^(?:左右|大概|约|上下|前后|以内|以下|以上|以外|之内|之外|之上|内|起|(?:至|到|或|或者|与|和|及|[–—~～/／-])\s*(?:\d|[一二三四五六七八九十百千万]))/.test(suffix)) continue;
    const ms = numericMs(m[1], m[2]);
    need(ms !== undefined && ms > 0, "ambiguous-total", "原总时长不支持当前精度或非正数");
    result.push({ path, ...(attemptId ? { attemptId } : {}), text: m[0], seconds: ms / 1000 });
  }
  return result;
}

/** 纯数据建议：只读所选已接受分镜及同task原包，不落导演项目、不生成/采用/补剧情。 */
export function compileAgentStoryboardContract(run: AgentRuntimeRun, taskId: string, nodes: AppNode[], assets: AssetItem[], ports: AgentBiblePorts): AgentStoryboardCompilation {
  try {
    const matches = run.tasks.filter(t => t.id === taskId);
    need(matches.length === 1, "source-scope", "所选任务缺失或ID不唯一");
    const task = matches[0], policy = run.contentPolicy, contract = task.textContract, attempt = task.attempts[task.attempts.length - 1];
    need(task.kind === "llmText" && contract?.kind === "storyboard", "unsupported-contract", "仅支持明确storyboard合同；旧undefined或通用text不猜目标种类");
    need(policy && same(policy, agentContentPolicy(agentEffectiveGoal(run))), "source-policy", "原始目标/补答与冻结policy不一致");
    need(!["planning", "running", "canceled"].includes(run.status), "source-busy", "原run仍在运行或已取消，不编译当前执行建议");
    const described = ports.describeTask(run, task);
    need(same(described.requiredAssetIds, agentRequiredTextReferences(policy, contract)), "source-references", "来源端口引用与原policy当前工位不一致");
    // 只把目标task交给既有来源闸；不读取其他稿的原包/正文，真实签名端口仍接收完整run。
    const compiled = compileAgentBibleSources({ ...run, tasks: [task] }, nodes, assets, { fingerprint: ports.fingerprint, describeTask: () => described });
    need(compiled.sources.length === 1 && compiled.sources[0].kind === "storyboard", "source-not-accepted", compiled.unverified[0]?.reason ?? "分镜末候选尚未接受");
    const artifact = compiled.sources[0], request = attempt.request!, input = parseJsonLoose<Record<string, unknown>>(request.user)!;
    need(same(request.environmentSoundAllowed, policy.environmentSound?.allowed), "source-sounds", "请求环境声白名单偏离原policy，不编造或放宽音轨要求");
    const patch = parseJsonLoose<Record<string, unknown>>(attempt.modelResponseText!)!;
    const value = request.repairBase ? parseJsonLoose<Record<string, unknown>>(request.repairBase.modelResponseText)! : patch;
    let artifactInstruction: string = contract.instruction, artifactAttemptId = attempt.id;
    let repairSource: { attemptId: string; signature: string; requestFingerprint: string; responseFingerprint: string; textFingerprint: string } | undefined;
    if (request.repairBase) {
      const source = task.attempts.find(a => a.id === request.repairBase!.sourceAttemptId)!;
      const originalInstruction = parseJsonLoose<Record<string, unknown>>(source.request!.user)?.currentContract;
      need(typeof originalInstruction === "string" && !!originalInstruction.trim(), "repair-source", "字段返工源缺少明确完整原合同");
      artifactInstruction = originalInstruction; artifactAttemptId = source.id;
      repairSource = { attemptId: source.id, signature: source.signature, requestFingerprint: ports.fingerprint(source.request), responseFingerprint: ports.fingerprint(source.modelResponseText), textFingerprint: ports.fingerprint(source.textOutput) };
      // 同源renderer已严格核验白名单和原raw；复制JSON只合入其已验证的叶值。
      for (const [path, text] of Object.entries(patch.replacements as Record<string, string>)) { const parts = path.split("."); let target = value; for (const p of parts.slice(0, -1)) target = target[p] as Record<string, unknown>; target[parts[parts.length - 1]] = text; }
    }
    need(renderAgentTextCandidate({ ...request, repairBase: undefined }, value) === artifact.body, "source-render", "合并原包无法逐字重建已接受分镜");
    const review = attempt.contentReviews?.[attempt.contentReviews.length - 1], reviewInput = review?.request && parseJsonLoose<Record<string, unknown>>(review.request.user);
    need(review?.status === "done" && typeof review.responseText === "string" && reviewInput, "source-review", "末候选缺少已完成且可核原请求的接受审核");
    need(!(review.checks ?? []).some(c => !c.passed && c.severity !== "warning"), "source-review", "末次审核仍有明确未通过检查");
    if (review.request!.contractSnapshot) need(same(review.request!.contractSnapshot, contract), "source-review", "审核冻结合同偏离原当前合同");
    if (reviewInput.scope !== undefined) {
      const scope = reviewInput.scope as Record<string, unknown>;
      need(scope && scope.runId === run.id && scope.boardId === run.boardId && scope.taskId === task.id && scope.nodeId === task.nodeId && Number.isInteger(scope.revision) && Number(scope.revision) >= 1 && Number(scope.revision) <= run.revision, "source-review", "审核请求作用域归属错误");
    }
    need(parseAgentTextReview(parseJsonLoose(review.responseText), artifact.body).every(c => c.passed) && (attempt.contentChecks ?? []).some(c => c.rule === "semantic-content" && c.passed), "source-review", "原末候选没有明确接受审核");
    const fieldRepair = request.repairBase?.structureVersion === 2 ? { sourceAttemptId: request.repairBase.sourceAttemptId, sourceSignature: task.attempts.find(a => a.id === request.repairBase!.sourceAttemptId)!.signature, artifactInstruction, fieldInstruction: request.repairBase.instruction!, fields: structuredClone(patch.replacements as Record<string, string>) } : undefined;
    const expectedReview = parseJsonLoose<Record<string, unknown>>(agentTextReviewRequest(policy, contract, artifact.body, false, fieldRepair).user)!;
    for (const key of ["originalRequirements", "candidateText", "currentContract", "fieldRepair", "reviewScopeVersion", "professionalSkillReferences"]) need(same(reviewInput[key], expectedReview[key]), "source-review", `审核${key}与本次同源完整候选不一致`);
    const hard = reviewInput.structuredHardConstraints as Record<string, unknown> | undefined, { source: _source, ...expectedHard } = policy;
    need(hard && (hard.source === undefined || hard.source === policy.source), "source-review", "审核硬约束source偏离原policy");
    const { source: _redundant, ...leanHard } = hard; need(same(leanHard, expectedHard), "source-review", "审核硬约束与原policy不一致");
    // input已由既有来源闸核验；原full合同用于整稿时间，不把本次单字段instruction当新总长。
    need(input.originalRequirements === policy.source, "source-policy", "实际请求原目标不符");
    const totalDurationSources = [...durationSources(policy.source, "run.contentPolicy.source"), ...durationSources(artifactInstruction, "attempt.request.user.currentContract", artifactAttemptId)];
    need(totalDurationSources.length > 0, "missing-total", "原目标/完整原合同缺明确总时长，不能按镜数补均分");
    const totals = [...new Set(totalDurationSources.map(s => Math.round(s.seconds * 1000)))];
    need(totals.length === 1, "ambiguous-total", "原目标与完整原合同有冲突总长，不能自行挑选");
    const total = totals[0], content = value.content as AgentStoryboardShotFacts["fields"][];
    const facts: AgentStoryboardShotFacts[] = [], shots = content.map((fields, index) => {
      const contentPath = `content.${index}`, [start, end] = interval(fields.时段, `${contentPath}.时段`), previous = index ? interval(content[index - 1].时段, `content.${index - 1}.时段`)[1] : 0;
      need(start === previous, start < previous ? "overlapping-time" : "missing-time", start < previous ? "逐镜区间重叠/倒序" : "原时段覆盖有缺口，不补空镜或重排", `${contentPath}.时段`);
      need(end <= total, "out-of-bounds", "分镜时段超过原明确总时长，不能裁尾或改目标", `${contentPath}.时段`);
      const id = `${run.id}_${task.id}_${attempt.id}_shot_${index + 1}`, fieldText = Object.values(fields).join("\n");
      const explicitAssetIds = artifact.source.referenceAssets.map(a => a.id).filter(id => new RegExp(`(^|[^A-Za-z0-9_-])${id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?=$|[^A-Za-z0-9_-])`).test(fieldText));
      facts.push({ shotId: id, contentPath, fields: structuredClone(fields), explicitAssetIds, characterBinding: "unresolved" });
      return { id, startSec: start / 1000, endSec: end / 1000, shotSize: "", camera: fields.机位, action: fields.动作, audio: "" };
    });
    need(Math.round(shots[shots.length - 1].endSec * 1000) === total, "missing-time", "最后一镜未覆盖原总长，不补尾段");
    const result = { status: "compiled" as const, schemaVersion: 1 as const, timeBasis: "artifact-relative" as const, source: artifact.source, runRevision: run.revision, ...(repairSource ? { repairSource } : {}), policyFingerprint: ports.fingerprint(policy), totalDurationSec: total / 1000, totalDurationSources, shots, facts, globalAssetReferences: structuredClone(artifact.source.referenceAssets), globalEnvironmentSoundSources: [...value.environmentSoundSources as string[]], unresolved: ["shotSize", "per-shot-audio", "character-entity-ids", "model-parameters"] as Array<"shotSize" | "per-shot-audio" | "character-entity-ids" | "model-parameters">, budget: { maxCalls: run.limits.maxCalls, usedCalls: agentCallCount(run), limitsFingerprint: ports.fingerprint(run.limits) } };
    return { ...result, fingerprint: ports.fingerprint(result) };
  } catch (error) {
    return { status: "unsupported", reasons: [{ code: error instanceof Unsupported ? error.code : "source-invalid", message: error instanceof Error ? error.message : "来源无法核验", ...(error instanceof Unsupported && error.contentPath ? { contentPath: error.contentPath } : {}) }] };
  }
}
