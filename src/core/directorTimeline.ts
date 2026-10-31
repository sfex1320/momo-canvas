/**
 * 成片时间线纯数据操作（方案 §11 / §20.2）
 *
 * 时间线本体始终由 deriveTimeline 从「采用版本 + 片段顺序」派生（不持久化整条时间线，
 * 防止采用变化后漂移）；这里管理的是叠在它上面的后期数据：
 *  - 片段级覆盖（入出点 / 转场 / 原声音量）：postTimeline.clipOverrides[segmentId]
 *  - 标题卡 / 字幕
 *  - 片段排序（场景树与 Sequence Dock 共用的 reorder）
 *  - 成片时间轴视图（buildPostTimeline：把派生时间线 + 覆盖 + 标题卡 + 音频轨排成一条轴）
 */
import { useDirector } from "./stores/directorStore";
import { useAssets } from "./stores/assetStore";
import { deriveTimeline } from "./directorEngine";
import { storySegments } from "./directorContinuity";
import { uid } from "./utils";
import type {
  DirectorAudioTrack,
  DirectorProject,
  DirectorSegment,
  DirectorTimelineEntry,
  PostClipOverride,
  PostClipTimePoint,
  PostSubtitle,
  PostTitleCard,
  PostTimelineData,
} from "./types";

/** 严格校验不可信持久化/能力输入；只返回新 plain data，不保留原型、访问器或额外字段。 */
export function normalizeClipTimeMap(value: unknown, durationSec: number): PostClipTimePoint[] {
  if (!Number.isFinite(durationSec) || durationSec <= 0) throw new Error("片段有效时长无效，不能设置时间映射");
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype || value.length < 2 || value.length > 16) {
    throw new Error("timeMap 必须是包含 2–16 个时间点的普通数组");
  }
  const arrayKeys = Reflect.ownKeys(value);
  if (arrayKeys.length !== value.length + 1 || arrayKeys.some((key, index) => key !== "length" && key !== String(index))) {
    throw new Error("timeMap 数组不接受稀疏、隐藏、符号或危险字段");
  }
  const points: PostClipTimePoint[] = [];
  for (let i = 0; i < value.length; i++) {
    const itemDescriptor = Object.getOwnPropertyDescriptor(value, String(i));
    if (!itemDescriptor || !("value" in itemDescriptor)) throw new Error("timeMap 数组只接受数据属性");
    const point: unknown = itemDescriptor.value;
    if (!point || typeof point !== "object" || ![Object.prototype, null].includes(Object.getPrototypeOf(point))) {
      throw new Error("timeMap 时间点必须是无继承字段的普通对象");
    }
    const keys = Reflect.ownKeys(point);
    if (keys.length !== 2 || keys.some(k => k !== "sourceSec" && k !== "targetSec")) throw new Error("timeMap 时间点含未知、隐藏、符号或危险字段");
    const coordinates: number[] = [];
    for (const key of ["sourceSec", "targetSec"]) {
      const descriptor = Object.getOwnPropertyDescriptor(point, key);
      if (!descriptor || !("value" in descriptor) || typeof descriptor.value !== "number" || !Number.isFinite(descriptor.value)) {
        throw new Error("timeMap 坐标必须是有限数值数据属性");
      }
      coordinates.push(descriptor.value);
    }
    const [sourceSec, targetSec] = coordinates;
    if (sourceSec < 0 || targetSec < 0 || sourceSec > durationSec + 1e-6 || targetSec > durationSec + 1e-6) {
      throw new Error("timeMap 坐标越界");
    }
    points.push({ sourceSec, targetSec });
  }
  if (Math.abs(points[0].sourceSec) > 1e-6 || Math.abs(points[0].targetSec) > 1e-6
    || Math.abs(points[points.length - 1].sourceSec - durationSec) > 1e-6
    || Math.abs(points[points.length - 1].targetSec - durationSec) > 1e-6) {
    throw new Error("timeMap 首点必须为 (0,0)，末点必须等于片段有效总长");
  }
  points[0] = { sourceSec: 0, targetSec: 0 };
  points[points.length - 1] = { sourceSec: durationSec, targetSec: durationSec };
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i], sourceDelta = b.sourceSec - a.sourceSec, targetDelta = b.targetSec - a.targetSec;
    const speed = sourceDelta / targetDelta;
    if (sourceDelta <= 0 || targetDelta <= 0 || !Number.isFinite(speed) || speed < 0.25 || speed > 4) {
      throw new Error("timeMap 两轴必须严格递增，且每段速度 sourceDelta/targetDelta 必须在 0.25–4");
    }
  }
  return points;
}

/** target clock 反求 source clock；端点采用闭区间，供标题切分和原生piece窗口共用。 */
export function sourceSecAtTimeMapTarget(points: readonly PostClipTimePoint[], targetSec: number): number {
  if (!Number.isFinite(targetSec) || targetSec < points[0].targetSec - 1e-9 || targetSec > points[points.length - 1].targetSec + 1e-9) throw new Error("目标时钟越界");
  const target = Math.max(0, Math.min(points[points.length - 1].targetSec, targetSec));
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    if (target <= b.targetSec) return a.sourceSec + (target - a.targetSec) * (b.sourceSec - a.sourceSec) / (b.targetSec - a.targetSec);
  }
  return points[points.length - 1].sourceSec;
}

/** postTimeline 安全缺省（迁移兜底；老项目/新字段缺失时统一走这里） */
export function ensurePostTimeline(project: DirectorProject): PostTimelineData {
  return project.postTimeline ?? { clipOverrides: {}, titleCards: [], subtitles: [], fit: "contain" };
}

/** 读取片段的后期覆盖（无则空对象，不写库） */
export function clipOverrideOf(project: DirectorProject, segmentId: string): PostClipOverride {
  return ensurePostTimeline(project).clipOverrides[segmentId] ?? { segmentId };
}

/** 写片段覆盖（合并写回 postTimeline） */
export function patchClipOverride(projectId: string, segmentId: string, patch: Partial<PostClipOverride>): void {
  const proj = useDirector.getState().getById(projectId);
  if (!proj) return;
  const pt = ensurePostTimeline(proj);
  const cur = pt.clipOverrides[segmentId] ?? { segmentId };
  useDirector.getState().updateProject(projectId, {
    postTimeline: { ...pt, clipOverrides: { ...pt.clipOverrides, [segmentId]: { ...cur, ...patch, segmentId } } },
  });
}

/* ---------------- 片段排序（场景树 / Sequence Dock 共用） ---------------- */

/**
 * 把片段移动到目标场景的目标位置（拖动排序）。
 * 返回受连续性影响的下游片段描述（UI 提示「接力将过期」用，方案 §6.2）。
 */
export function reorderSegment(
  projectId: string,
  segId: string,
  targetSceneId: string,
  targetIndex: number,
): { affected: string[] } {
  const proj = useDirector.getState().getById(projectId);
  if (!proj) return { affected: [] };
  const before = storySegments(proj).map((s) => s.id);
  // 摘出片段
  let moved: DirectorSegment | undefined;
  const scenes = proj.scenes.map((sc) => ({
    ...sc,
    segments: sc.segments.filter((seg) => {
      if (seg.id === segId) {
        moved = seg;
        return false;
      }
      return true;
    }),
  }));
  if (!moved) return { affected: [] };
  const target = scenes.find((sc) => sc.id === targetSceneId) ?? scenes[0];
  if (!target) return { affected: [] };
  const idx = Math.max(0, Math.min(targetIndex, target.segments.length));
  target.segments.splice(idx, 0, { ...moved, sceneId: target.id });
  // 涉及场景重建（splice 直接改了新数组，安全：filter 已产出新数组）
  const nextScenes = scenes.map((sc) => (sc.id === target.id ? { ...sc, segments: [...target.segments] } : sc));
  useDirector.getState().updateProject(projectId, { scenes: nextScenes });
  // 影响范围：移动前后顺序变化的片段，其下游接力可能失配（不自动作废，只提示）
  const after = nextScenes.flatMap((sc) => sc.segments).map((s) => s.id);
  const changed = after.filter((id, i) => before[i] !== id);
  return { affected: changed.filter((id) => id !== segId) };
}

/** 上移/下移片段（无障碍替代入口，方案 §19） */
export function nudgeSegment(projectId: string, segId: string, dir: -1 | 1): void {
  const proj = useDirector.getState().getById(projectId);
  if (!proj) return;
  for (const sc of proj.scenes) {
    const i = sc.segments.findIndex((s) => s.id === segId);
    if (i < 0) continue;
    const j = i + dir;
    if (j < 0 || j >= sc.segments.length) return; // 不跨场景移动（跨场景用拖动）
    const segs = [...sc.segments];
    [segs[i], segs[j]] = [segs[j], segs[i]];
    useDirector.getState().updateProject(projectId, {
      scenes: proj.scenes.map((x) => (x.id === sc.id ? { ...x, segments: segs } : x)),
    });
    return;
  }
}

/* ---------------- 成片时间轴视图（预演 / 导出共用） ---------------- */

export type PostClipView = {
  entry: DirectorTimelineEntry;
  segment: DirectorSegment;
  /** 应用入出点后的时长 */
  durSec: number;
  /** 成片时间轴上的起点 */
  startSec: number;
  override: PostClipOverride;
};

export type PostAudioView = {
  track: DirectorAudioTrack;
  /** 成片时间轴起点（绑定片段 = 片段起点；场景/全局 = 0） */
  startSec: number;
  /** 估算时长（无音频资产时按绑定片段时长） */
  durSec: number;
};

export type PostTimelineView = {
  clips: PostClipView[];
  titleCards: PostTitleCard[];
  subtitles: PostSubtitle[];
  audio: PostAudioView[];
  totalSec: number;
  fit: PostTimelineData["fit"];
};

/**
 * 构建成片时间轴视图：派生时间线 + 入出点/转场覆盖 + 标题卡 + 音频轨。
 * 缺片片段跳过（与 SRT/XML 的 deriveTimeline 游标语义一致，缺片不错位）。
 */
export function buildPostTimeline(project: DirectorProject): PostTimelineView {
  const pt = ensurePostTimeline(project);
  const entries = deriveTimeline(project);
  const segById = new Map(storySegments(project).map((s) => [s.id, s]));
  const clips: PostClipView[] = [];
  let cursor = 0;
  for (const e of entries) {
    const seg = segById.get(e.segmentId);
    if (!seg) continue;
    const ov = pt.clipOverrides[e.segmentId] ?? { segmentId: e.segmentId };
    const inS = ov.inSec ?? e.inSec ?? 0;
    const outS = ov.outSec ?? e.outSec ?? e.durationSec;
    if (!Number.isFinite(e.durationSec) || e.durationSec <= 0 || !Number.isFinite(inS) || !Number.isFinite(outS)
      || inS < 0 || outS > e.durationSec || outS <= inS) {
      throw new Error(`片段「${seg.summary || seg.id}」的裁切入出点无效，请按实际时长重新设置`);
    }
    const dur = outS - inS;
    let override = ov;
    if (ov.timeMap !== undefined) {
      const take = seg.takes?.find(t => t.id === e.takeId);
      if (ov.timeMapTakeId !== e.takeId || !take?.assetId || ov.timeMapAssetId !== take.assetId) {
        throw new Error(`片段「${seg.summary || seg.id}」的采用版本或资产已变化，旧时间映射不会自动复用`);
      }
      override = { ...ov, timeMap: normalizeClipTimeMap(ov.timeMap, dur) };
    }
    clips.push({ entry: { ...e, inSec: inS, outSec: outS }, segment: seg, durSec: dur, startSec: cursor, override });
    cursor += dur;
  }
  // 音频轨：片段级绑定对齐片段起点；场景/全局从 0 起
  const clipStart = new Map(clips.map((c) => [c.segment.id, c.startSec]));
  const audio: PostAudioView[] = [];
  for (const tr of project.audioTracks ?? []) {
    if (!tr.text?.trim() && !tr.assetId) continue;
    if (tr.segmentId && !clipStart.has(tr.segmentId)) {
      const automaticSubtitle = !pt.subtitles.length && (tr.kind === "dialogue" || tr.kind === "narration") && !!tr.text?.trim();
      if (!tr.muted || automaticSubtitle) throw new Error(`音轨「${tr.text?.slice(0, 24) || tr.id}」绑定的片段不存在或没有已采用的视频，不能自动移至片头`);
      // 不参与声音或自动字幕的静音历史轨不进入成片视图，原项目数据保持不变。
      continue;
    }
    const startSec = tr.segmentId ? clipStart.get(tr.segmentId)! : 0;
    const seg = tr.segmentId ? segById.get(tr.segmentId) : undefined;
    audio.push({ track: tr, startSec, durSec: seg?.durationSec ?? project.targetDurationSec });
  }
  return {
    clips,
    titleCards: [...pt.titleCards].sort((a, b) => a.atSec - b.atSec),
    subtitles: [...pt.subtitles].sort((a, b) => a.startSec - b.startSec),
    audio,
    totalSec: Math.max(cursor, 0.1),
    fit: pt.fit,
  };
}

/* ---------------- 标题卡 / 字幕 / 画幅适配 ---------------- */

export function addTitleCard(projectId: string, card: Omit<PostTitleCard, "id">): void {
  const proj = useDirector.getState().getById(projectId);
  if (!proj) return;
  const pt = ensurePostTimeline(proj);
  useDirector.getState().updateProject(projectId, {
    postTimeline: { ...pt, titleCards: [...pt.titleCards, { ...card, id: uid(8) }] },
  });
}

export function removeTitleCard(projectId: string, cardId: string): void {
  const proj = useDirector.getState().getById(projectId);
  if (!proj) return;
  const pt = ensurePostTimeline(proj);
  useDirector.getState().updateProject(projectId, {
    postTimeline: { ...pt, titleCards: pt.titleCards.filter((c) => c.id !== cardId) },
  });
}

export function addSubtitle(projectId: string, startSec: number, endSec: number, text: string): void {
  const proj = useDirector.getState().getById(projectId);
  if (!proj) return;
  const pt = ensurePostTimeline(proj);
  useDirector.getState().updateProject(projectId, {
    postTimeline: { ...pt, subtitles: [...pt.subtitles, { id: uid(8), startSec, endSec, text }] },
  });
}

export function patchSubtitle(projectId: string, id: string, patch: Partial<PostSubtitle>): void {
  const proj = useDirector.getState().getById(projectId);
  if (!proj) return;
  const pt = ensurePostTimeline(proj);
  useDirector.getState().updateProject(projectId, {
    postTimeline: { ...pt, subtitles: pt.subtitles.map((s) => (s.id === id ? { ...s, ...patch } : s)) },
  });
}

export function removeSubtitle(projectId: string, id: string): void {
  const proj = useDirector.getState().getById(projectId);
  if (!proj) return;
  const pt = ensurePostTimeline(proj);
  useDirector.getState().updateProject(projectId, {
    postTimeline: { ...pt, subtitles: pt.subtitles.filter((s) => s.id !== id) },
  });
}

export function setTimelineFit(projectId: string, fit: PostTimelineData["fit"]): void {
  const proj = useDirector.getState().getById(projectId);
  if (!proj) return;
  useDirector.getState().updateProject(projectId, { postTimeline: { ...ensurePostTimeline(proj), fit } });
}

/* ---------------- 音轨混音参数（挂在 audioTracks 条目上） ---------------- */

export function patchAudioTrack(projectId: string, trackId: string, patch: Partial<DirectorAudioTrack> & object): void {
  const proj = useDirector.getState().getById(projectId);
  if (!proj) return;
  useDirector.getState().updateProject(projectId, {
    audioTracks: (proj.audioTracks ?? []).map((t) => (t.id === trackId ? { ...t, ...patch } : t)),
  });
}

/** 计划文本（方案 §15.1）：范围 / 引擎 / 接力 / 后处理一览，任务条与确认卡共用 */
export function audioAssetUrls(project: DirectorProject): string[] {
  const urls: string[] = [];
  for (const tr of project.audioTracks ?? []) {
    if (tr.muted) continue;
    if (!tr.assetId) continue;
    const a = useAssets.getState().items.find((x) => x.id === tr.assetId);
    if (a) urls.push(a.path);
  }
  return urls;
}
