import type { DirectorScene, DirectorSegment, DirectorTake } from "./types";

export type StoryboardCutShot = {
  id: string;
  prompt: string;
  line?: string;
  durationSec: number;
  video?: { id: string; durationSec?: number };
};

export function shiftStoryboardCut(scenes: DirectorScene[], segmentId: string, step: -1 | 1) {
  const scene = scenes.find(item => item.segments.some(segment => segment.id === segmentId));
  if (!scene) return scenes;
  const index = scene.segments.findIndex(segment => segment.id === segmentId);
  const nextIndex = index + step;
  if (nextIndex < 0 || nextIndex >= scene.segments.length) return scenes;
  const segments = [...scene.segments];
  [segments[index], segments[nextIndex]] = [segments[nextIndex], segments[index]];
  return scenes.map(item => item === scene ? { ...scene, segments } : item);
}

export function handoffStoryboardCuts(
  scenes: DirectorScene[], sceneId: string, shots: readonly StoryboardCutShot[], newId: () => string, now: number,
) {
  const shotIds = new Set<string>();
  for (const shot of shots) {
    if (!shot.id || shotIds.has(shot.id)) throw Error("分镜中有重复或缺失的镜头身份");
    shotIds.add(shot.id);
  }

  const existing = new Map(scenes.flatMap(scene => scene.segments)
    .filter(segment => segment.storyboardShotId).map(segment => [segment.storyboardShotId, segment]));
  const updates = new Map<string, DirectorSegment>();
  const additions: DirectorSegment[] = [];
  let adopted = 0;
  let keptVersions = 0;

  for (const [index, shot] of shots.entries()) {
    const previous = existing.get(shot.id);
    const segment: DirectorSegment = previous ?? {
      id: newId(), sceneId, storyboardShotId: shot.id,
      durationSec: shot.durationSec,
      summary: shot.prompt.trim() || `镜头 ${index + 1}`,
      dialogue: shot.line?.trim() ? [shot.line.trim()] : [], shots: [],
    };
    const currentTake = segment.takes?.find(take => take.id === segment.approvedTakeId);
    let next = segment;
    if (shot.video) {
      if (segment.takes?.length || segment.approvedTakeId) {
        if (currentTake?.assetId !== shot.video.id) keptVersions++;
      } else {
        const duration = shot.video.durationSec;
        if (!duration || !Number.isFinite(duration) || duration < 0) throw Error("所选视频的实际片长无效");
        const take: DirectorTake = {
          id: newId(), segmentId: segment.id, kind: "video", target: "clip", status: "done",
          assetId: shot.video.id, promptSnapshot: shot.prompt, approved: true, createdAt: now, finishedAt: now,
        };
        next = { ...segment, durationSec: duration, approvedTakeId: take.id, takes: [take] };
        adopted++;
      }
    }
    if (!previous) additions.push(next);
    else if (next !== previous) updates.set(previous.id, next);
  }

  if (!additions.length && !updates.size) return { scenes, added: 0, adopted: 0, keptVersions };
  const nextScenes = scenes.map(scene => {
    const extra = scene.id === sceneId ? additions : [];
    if (!extra.length && !scene.segments.some(segment => updates.has(segment.id))) return scene;
    return { ...scene, segments: [...scene.segments.map(segment => updates.get(segment.id) ?? segment), ...extra] };
  });
  if (additions.length && !nextScenes.some(scene => scene.id === sceneId)) {
    nextScenes.push({ id: sceneId, location: "故事板镜头", segments: additions });
  }
  return { scenes: nextScenes, added: additions.length, adopted, keptVersions };
}
