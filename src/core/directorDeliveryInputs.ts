/** 成片输入的纯数据签名；Store 和交付命令共用，不访问界面、Store 或磁盘。 */
import type { AssetItem, DirectorProject, DirectorSegment } from "./types";
import {projectFrame,projectFps} from "./studio/projectFrame";
import {shotBibleDependency,shotBibleCanonical} from './agentRuntime/shotBiblePins';
function bibleConstraintSignature(p:DirectorProject,s:DirectorSegment){if(!s.shots?.some(sh=>sh.biblePins))return;try{return shotBibleDependency(p,s);}catch{return shotBibleCanonical({unverified:true,shots:s.shots,override:s.promptOverride,final:s.promptFinalOverride,h3:s.h3Prompt});}}

/** 只冻结实际文件与归属身份；名称、缩略图、标签、项目镜像等展示元数据不使成片过期。 */
export function directorAssetSignature(assetIds: readonly string[], assets: readonly AssetItem[]): string {
  const byId = new Map(assets.map((asset) => [asset.id, asset]));
  return JSON.stringify(assetIds.map((id) => {
    const asset = byId.get(id);
    if (!asset) return { id, missing: true };
    return {
      id, kind: asset.kind, path: asset.path, hash: asset.contentHash ?? null, deletedAt: asset.deletedAt ?? null,
      board: asset.boardId ?? null, node: asset.nodeId ?? null,
      director: asset.director ? {
        project: asset.director.projectId, scene: asset.director.sceneId ?? null,
        segment: asset.director.segmentId ?? null, take: asset.director.takeId ?? null, role: asset.director.role ?? null,
      } : null,
    };
  }));
}

function durationOf(project: DirectorProject, seg: DirectorSegment): number {
  const take = seg.takes?.find((t) => t.id === seg.approvedTakeId);
  const report = (project.qualityReports ?? [])
    .filter((r) => r.segmentId === seg.id && r.takeId === take?.id && r.assetId === take?.assetId
      && !r.corrupt && Number.isFinite(r.durationSec) && r.durationSec! > 0 && Number.isFinite(r.probedAt))
    .sort((a, b) => b.probedAt - a.probedAt)[0];
  return report?.durationSec ?? seg.durationSec;
}

/** 只纳入会影响交付的采用版本、有效时长和后期数据；新增未采用候选不使旧成片过期。 */
export function directorProjectSignature(project: DirectorProject): string {
  const pt = project.postTimeline;
  const explicitSubs = pt?.subtitlesAuthored || !!pt?.subtitles.length;
  return JSON.stringify({
    aspect: project.aspect,
    mp: project.resolutionMP ?? 1,
    ...(project.videoSpecDefaults?.linkedOutput ? {frame:projectFrame(project),fps:projectFps(project)} : {fps:project.ruleSet?.generation?.fps ?? 30}),
    fit: pt?.fit ?? "contain",
    clips: project.scenes.flatMap((sc) => sc.segments).map((seg) => {
      const take = seg.takes?.find((t) => t.id === seg.approvedTakeId);
      const ov = pt?.clipOverrides[seg.id];
      const duration = durationOf(project, seg);
      return {
        segment: seg.id, take: seg.approvedTakeId ?? null, asset: take?.assetId ?? null,
        status: take?.status ?? null, kind: take?.kind ?? null, target: take?.target ?? null,
        pending: !!seg.agentSource?.pending,
        ...(seg.bibleConstraint || seg.shots?.some(sh=>sh.biblePins) ? {bibleConstraint:bibleConstraintSignature(project,seg),pinPending:seg.bibleConstraint?.state} : {}),
        duration, in: ov?.inSec ?? 0, out: ov?.outSec ?? duration,
        transition: ov?.transition ?? "cut", transitionDur: ov?.transitionDur,
        volume: ov?.muted ? 0 : (ov?.volume ?? 1), muted: !!ov?.muted,
        fadeIn: ov?.fadeIn, fadeOut: ov?.fadeOut,
        flipH: !!ov?.flipH, flipV: !!ov?.flipV, rotate: ov?.rotate ?? 0,
      };
    }),
    titles: [...(pt?.titleCards ?? [])].sort((a, b) => a.atSec - b.atSec).map((t) => ({
      kind: t.kind, text: t.text, asset: t.assetId, at: t.atSec, duration: t.durSec,
    })),
    ...(pt?.subtitleStyle ? {subtitleStyle:pt.subtitleStyle} : {}),
    ...(pt?.subtitlesAuthored && !pt.subtitles.length ? {subtitlesAuthored:true} : {}),
    subtitles: [...(pt?.subtitles ?? [])].sort((a, b) => a.startSec - b.startSec).map((s) => ({
      start: s.startSec, end: s.endSec, text: s.text,
    })),
    audio: (project.audioTracks ?? []).filter((tr) => !tr.muted || tr.text?.trim() || tr.assetId).map((tr) => ({
      segment: tr.segmentId, kind: tr.kind, ...(tr.dialogueOffsetSec ? {offset:tr.dialogueOffsetSec}:{}),
      // 自动字幕也读取静音轨的对白；显式字幕存在时轨道文案不进入渲染。
      text: !explicitSubs && (tr.kind === "dialogue" || tr.kind === "narration") ? tr.text : undefined,
      duration: !explicitSubs && (tr.kind === "dialogue" || tr.kind === "narration")
        ? (project.scenes.flatMap((sc) => sc.segments).find((s) => s.id === tr.segmentId)?.durationSec ?? project.targetDurationSec) : undefined,
      muted: !!tr.muted, asset: tr.muted ? undefined : tr.assetId,
      volume: tr.muted ? undefined : (tr.volume ?? 1),
      fadeIn: tr.muted ? undefined : tr.fadeIn, fadeOut: tr.muted ? undefined : tr.fadeOut,
    })),
  });
}

/** 仅收集实际选用的视频版本及参与渲染的音频/图片资产；历史源引用保留顺序去重。 */
export function directorDeliverySources(project: DirectorProject): { sourceTakeIds: string[]; sourceAssetIds: string[] } {
  const takeIds = new Set<string>();
  const assetIds = new Set<string>();
  for (const seg of project.scenes.flatMap((sc) => sc.segments)) {
    const take = seg.takes?.find((t) => t.id === seg.approvedTakeId);
    if (take) takeIds.add(take.id);
    if (take?.assetId) assetIds.add(take.assetId);
  }
  for (const tr of project.audioTracks ?? []) if (!tr.muted && tr.assetId) assetIds.add(tr.assetId);
  for (const card of project.postTimeline?.titleCards ?? []) if (card.kind === "image" && card.assetId) assetIds.add(card.assetId);
  return { sourceTakeIds: [...takeIds], sourceAssetIds: [...assetIds] };
}
