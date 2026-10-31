import type { AgentRuntimeRun, AgentStoryboardCompilation, AgentStoryboardAdoptionRecord, DirectorProject, DirectorScene } from "../types";
import type { AgentBiblePorts } from "./bibleVersions";
import { compileAgentStoryboardContract } from "./storyboardContract";
import { parseJsonLoose } from "../utils";

type Compiled = Extract<AgentStoryboardCompilation, { status: "compiled" }>;
export type AgentStoryboardAdoptionPreview = {
  schemaVersion: 1; projectId: string; taskId: string; source: AgentStoryboardAdoptionRecord["source"];
  compilation: Compiled; originalRequirements: string; scenes: DirectorScene[]; baselineProjectFingerprint: string; expectedProjectFingerprint: string;
  fingerprint: string;
};
/** 界面选中/更新时间不改变导演业务稿；其余手改都进入预览比较。 */
export function agentStoryboardProjectFingerprint(project: DirectorProject, fingerprint: AgentBiblePorts["fingerprint"]): string {
  return fingerprint({ ...project, updatedAt: undefined, uiState: undefined, studioUi: undefined, agentStoryboard: undefined });
}
function need(value: unknown, message: string): asserts value { if (!value) throw Error(message); }
/** 仅提升可确认的直接禁止句；引用/示例/双重否定/同类允许或反转仍只留完整来源，不猜成禁令。 */
function directVoiceConstraints(source: string): string[] {
  const mask = (text: string) => text.replace(/[^\r\n]/g, " ");
  const clean = source.replace(/```[\s\S]*?(?:```|$)|~~~[\s\S]*?(?:~~~|$)|`[^`\r\n]*`|“[^”]*(?:”|$)|‘[^’]*(?:’|$)|「[^」]*(?:」|$)|『[^』]*(?:』|$)|"(?:\\.|[^"\\])*(?:"|$)|'(?:\\.|[^'\\])*(?:'|$)/g, mask).replace(/^[ \t]*>[^\r\n]*/gm, mask);
  const clauses = clean.split(/\n\s*\n/).filter(block => !/^\s*(?:示例|范例|样例|例句|例如|譬如|参考示例|引用|旧稿|原稿)/.test(block)).flatMap(block => block.split(/[，,。；;\n]/)).map(text => text.trim()).filter(Boolean);
  const noun = "(?:台词|对白|旁白|配音|配乐|背景音乐|BGM)", negative = "(?:无|没有|禁止|不得|不要|不允许)", modifier = "(?:(?:任何|新增|额外|出现|加入|使用|添加|产生|有)\\s*)*";
  const direct = new RegExp(`^(?:(?:本片|全片|影片|电影|本次|当前|现在|必须|明确要求|要求|声音要求|音频要求)[：:\\s]*)*${negative}${modifier}${noun}(?:\\s*(?:、|/|或|和|及|与)\\s*(?:${negative})?${modifier}${noun})*\\s*[!！]?$`, "i");
  const permission = /^(?:(?:但|不过|而|本片|全片|当前|现在|本次|影片|电影)\s*)*(?:允许|可以|可|保留|需要|包含|加入|使用|有)/;
  const reversal = /不再|取消|无需|不必|不是|并非|不要写|不禁止|不能没有|不(?:要求|需要|限制)|未(?:要求|规定)/;
  const families = [/台词|对白/, /旁白|配音/, /配乐|背景音乐|BGM/i];
  const uncertain = clauses.filter(text => permission.test(text) || reversal.test(text));
  return clauses.filter(text => direct.test(text) && !families.some(family => family.test(text) && uncertain.some(other => family.test(other))));
}
/** 纯映射，只有完整已接受稿可以进入此处；不猜实体/逐镜引用/音轨/景别/模型。 */
export function prepareAgentStoryboardAdoption(run: AgentRuntimeRun, taskId: string, nodes: Parameters<typeof compileAgentStoryboardContract>[2], assets: Parameters<typeof compileAgentStoryboardContract>[3], project: DirectorProject, ports: AgentBiblePorts): AgentStoryboardAdoptionPreview {
  need(run.directorBinding?.projectId === project.id && run.directorBinding.nodeId === project.nodeId && run.boardId === project.boardId && !run.directorBinding.shots.length, "只支持原run已绑定、尚无视频任务镜头的空导演项目");
  const compilation = compileAgentStoryboardContract(run, taskId, nodes, assets, ports);
  need(compilation.status === "compiled", compilation.status === "unsupported" ? compilation.reasons.map(r => r.message).join("；") : "分镜来源尚待核对");
  const task = run.tasks.find(t => t.id === taskId)!, attempt = task.attempts[task.attempts.length - 1], review = attempt.contentReviews?.[attempt.contentReviews.length - 1];
  need(review?.id && review.status === "done" && review.request && typeof review.responseText === "string" && Array.isArray(review.checks) && Number.isFinite(review.finishedAt), "缺少当前末审核id、原请求/回包/检查与完成凭证");
  // 新采用必须有实际审核作用域；旧无scope凭证仅保历史，不回填或借同正文认领新采用。
  const generationScope = parseJsonLoose<{ scope?: Record<string, unknown> }>(attempt.request!.user)?.scope;
  const reviewScope = parseJsonLoose<{ scope?: Record<string, unknown> }>(review.request.user)?.scope;
  need(generationScope && reviewScope && !Array.isArray(reviewScope)
    && [generationScope, reviewScope].every(scope => scope.runId === run.id && scope.boardId === run.boardId && scope.taskId === task.id && scope.nodeId === task.nodeId && Number.isInteger(scope.revision) && Number(scope.revision) >= 1 && Number(scope.revision) <= run.revision)
    && Number(reviewScope.revision) >= Number(generationScope.revision), "审核请求缺少对应本次生成归属与合法版本的明确作用域；旧审核不能用于新采用");
  const source = { runId: run.id, boardId: run.boardId, taskId, nodeId: task.nodeId, runRevision: run.revision,
    attemptId: attempt.id, reviewId: review.id, reviewFingerprint: ports.fingerprint(review), runFingerprint: ports.fingerprint(run), compilationFingerprint: compilation.fingerprint };
  const sceneId = `${run.id}_storyboard_${taskId}_${attempt.id}`;
  const voiceConstraints = directVoiceConstraints(run.contentPolicy!.source);
  // 环境音硬约束继承到每镜请求；仅限制环境音，不扩成对白/配音/BGM禁令，不创建音轨或复制global音源。
  const environmentSound = run.contentPolicy!.environmentSound;
  const environmentConstraint = environmentSound ? `原环境音硬约束（仅适用环境音）：${environmentSound.source}` : undefined;
  const segments = compilation.shots.map((shot, index) => {
    const fact = compilation.facts[index], fields = fact.fields;
    const durationSec = (Math.round(shot.endSec * 1000) - Math.round(shot.startSec * 1000)) / 1000;
    return { id: `${sceneId}_segment_${index + 1}`, sceneId, durationSec, summary: fields.动作, dialogue: [],
      shots: [{ ...shot, startSec: 0, endSec: durationSec }], continuityIn: fields.连续性,
      promptOverride: [`片内时段：0–${durationSec}秒`, `机位：${fields.机位}`, `空间：${fields.空间}`, `动作：${fields.动作}`, `连续性：${fields.连续性}`, ...voiceConstraints.map(s => `原声禁约束：${s}`), ...(environmentConstraint ? [environmentConstraint] : [])].join("\n"),
      scriptText: Object.entries(fields).map(([k, v]) => `${k}：${v}`).join("\n"), takes: [], approvedTakeId: null,
      agentStoryboard: { schemaVersion: 1 as const, source: structuredClone(source), contentPath: fact.contentPath, absoluteRangeSec: [shot.startSec, shot.endSec] as [number, number], fields: structuredClone(fields), explicitAssetIds: [...fact.explicitAssetIds], unresolved: [...compilation.unresolved] },
    };
  });
  const scenes: DirectorScene[] = [{ id: sceneId, location: "", segments }];
  const existing = project.agentStoryboard;
  need(!project.timeline.length && !(project.audioTracks?.length) && !project.exportAssetId && !(project.deliveries?.length)
    && !(project.postTimeline?.titleCards.length) && !(project.postTimeline?.subtitles.length) && !Object.keys(project.postTimeline?.clipOverrides ?? {}).length, "导演台已有时间线、音轨、字幕或交付；首版仅支持空项目，不覆盖人工稿");
  let baselineProjectFingerprint: string, expectedProjectFingerprint: string;
  if (existing) {
    need(existing.schemaVersion === 1 && ["pending", "adopted"].includes(existing.phase) && ports.fingerprint(existing.source) === ports.fingerprint(source), "原采用来源或版本已变化，不覆盖旧镜头");
    need(ports.fingerprint(project.scenes) === ports.fingerprint(scenes) && project.targetDurationSec === compilation.totalDurationSec && agentStoryboardProjectFingerprint(project, ports.fingerprint) === existing.expectedProjectFingerprint, "原采用镜头或导演项目已手改，不能重复覆盖");
    need(existing.originalRequirements === run.contentPolicy!.source && ports.fingerprint(existing.artifactSource) === ports.fingerprint(compilation.source) && ports.fingerprint(existing.globalAssetReferences) === ports.fingerprint(compilation.globalAssetReferences) && ports.fingerprint(existing.globalEnvironmentSoundSources) === ports.fingerprint(compilation.globalEnvironmentSoundSources), "原采用全局约束或引用来源已变化");
    baselineProjectFingerprint = existing.baselineProjectFingerprint; expectedProjectFingerprint = existing.expectedProjectFingerprint;
  } else {
    need(!project.scenes.length, "导演台已有场景/片段，首版仅支持空项目，不覆盖人工稿");
    baselineProjectFingerprint = agentStoryboardProjectFingerprint(project, ports.fingerprint);
    expectedProjectFingerprint = agentStoryboardProjectFingerprint({ ...project, scenes, targetDurationSec: compilation.totalDurationSec }, ports.fingerprint);
  }
  const result = { schemaVersion: 1 as const, projectId: project.id, taskId, source, compilation, originalRequirements: run.contentPolicy!.source, scenes, baselineProjectFingerprint, expectedProjectFingerprint };
  return { ...result, fingerprint: ports.fingerprint(result) };
}

export function agentStoryboardAdoptionRecord(preview: AgentStoryboardAdoptionPreview, phase: "pending" | "adopted"): AgentStoryboardAdoptionRecord {
  return { schemaVersion: 1, phase, source: structuredClone(preview.source), baselineProjectFingerprint: preview.baselineProjectFingerprint,
    expectedProjectFingerprint: preview.expectedProjectFingerprint, originalRequirements: preview.originalRequirements, artifactSource: structuredClone(preview.compilation.source),
    globalAssetReferences: structuredClone(preview.compilation.globalAssetReferences), globalEnvironmentSoundSources: [...preview.compilation.globalEnvironmentSoundSources] };
}
