import type { AgentRuntimeTask, AgentContentPolicy } from "../types";

/** 原任务账本的短摘要，不引入模型判断，也不把通过的文件检查当作作品质量通过。 */
function summary(value: string, limit: number) {
  const prefix = value.slice(0, 8192);
  const safe = prefix
    .replace(/\b(https?:\/\/)[^\s/<>@]+@/giu, "$1[已隐藏凭据]@")
    .replace(/data:[^\s,]{1,100};base64,[A-Za-z0-9+/=_-]+/giu, "[已省略媒体编码]")
    .replace(/\b(?:Bearer|Basic)\s+[A-Za-z0-9+/_=.-]+/giu, "凭据[已隐藏]")
    .replace(/(["']?(?:api[_-]?key|access[_-]?token|authorization|token|key|secret|password|密钥|密码)["']?\s*[:=]\s*["']?)[^\s,;}&"'<>]+/giu, "$1[已隐藏]")
    .replace(/\bsk-[A-Za-z0-9_-]{8,}/giu, "[已隐藏密钥]")
    .replace(/[A-Za-z0-9+/_=-]{120,}/gu, "[已省略长编码]")
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/gu, " ");
  return { text: safe.slice(0, limit), truncated: value.length > prefix.length || safe.length > limit, redacted: safe !== prefix };
}

export function agentTaskConversationDiagnostics(task: AgentRuntimeTask) {
  const blockingFailures: Array<{ rule: string; evidence: ReturnType<typeof summary> }> = [];
  const warnings: typeof blockingFailures = [];
  let totalBlockingFailures = 0, totalWarnings = 0, totalPassedChecks = 0;
  for (const check of task.quality ?? []) {
    if (check.passed) { totalPassedChecks++; continue; }
    if (check.passed !== false) continue;
    const warning = check.severity === "warning";
    if (warning) totalWarnings++; else totalBlockingFailures++;
    const rows = warning ? warnings : blockingFailures;
    if (rows.length < (warning ? 2 : 4)) rows.push({ rule: summary(check.rule, 100).text, evidence: summary(check.evidence, 240) });
  }
  const unresolvedResult = (task.attempts ?? []).some(a => a.status === "unknown" || a.status === "submitted");
  const reviewPending = task.contentReviewPending === true || (task.attempts ?? []).some(a => a.contentReviews?.some(r => r.status === "unknown" || r.status === "submitted"));
  return {
    source: "task-ledger" as const,
    recordedQualityStatus: totalBlockingFailures ? "failed" : totalWarnings ? "warning" : totalPassedChecks ? "recorded_checks_passed" : "unverified",
    reviewPending, unresolvedResult,
    ...(task.error ? { executionError: summary(task.error, 320) } : {}),
    blockingFailures, totalBlockingFailures, omittedBlockingFailures: totalBlockingFailures - blockingFailures.length,
    warnings, totalWarnings, omittedWarnings: totalWarnings - warnings.length, totalPassedChecks,
  };
}

/** 只投影已存策略，不重提取、不补造缺省禁令；原执行层仍使用完整策略。 */
export function agentConversationContentPolicy(policy?: AgentContentPolicy) {
  if (!policy) return { status: "not-recorded" as const };
  const requirements = summary(policy.source, 800);
  const references = policy.referenceAssetIds.slice(0, 24);
  const bindings = policy.referenceBindings?.slice(0, 16).map(b => ({ assetId: b.assetId, artifact: b.artifact, ...(b.replaces !== undefined ? { replaces: b.replaces } : {}), source: summary(b.source, 180) }));
  const omittedReferenceAssetIds = policy.referenceAssetIds.length - references.length;
  const omittedReferenceBindings = (policy.referenceBindings?.length ?? 0) - (bindings?.length ?? 0);
  const sound = policy.environmentSound, allowed = sound?.allowed.slice(0, 24).map(value => summary(value, 160));
  const omittedAllowed = sound ? sound.allowed.length - allowed!.length : 0;
  const allowedIncomplete = omittedAllowed > 0 || !!allowed?.some(value => value.truncated || value.redacted);
  const soundSource = sound ? summary(sound.source, 240) : undefined;
  const length = policy.textLength, lengthSource = length ? summary(length.source, 240) : undefined;
  const incomplete = requirements.truncated || requirements.redacted || omittedReferenceAssetIds > 0 || omittedReferenceBindings > 0
    || !!bindings?.some(b => b.source.truncated || b.source.redacted) || allowedIncomplete
    || !!soundSource && (soundSource.truncated || soundSource.redacted) || !!lengthSource && (lengthSource.truncated || lengthSource.redacted);
  return {
    status: "recorded" as const, version: policy.version, sourceLength: policy.source.length, requirements, incomplete,
    referenceAssetIds: references, totalReferenceAssetIds: policy.referenceAssetIds.length, omittedReferenceAssetIds,
    ...(bindings ? { referenceBindings: bindings } : {}), totalReferenceBindings: policy.referenceBindings?.length ?? 0, omittedReferenceBindings,
    ...(sound ? { environmentSound: { scope: sound.scope, source: soundSource!, allowed: allowed!.map(value => value.text), totalAllowed: sound.allowed.length, omittedAllowed, allowedIncomplete } } : {}),
    ...(length ? { textLength: { min: length.min, max: length.max, unit: length.unit, approximate: length.approximate, source: lengthSource! } } : {}),
  };
}
