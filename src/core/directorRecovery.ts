import type { DirectorProject, DirectorTake } from "./types";

/** 只有从未执行、无冻结提交和产物的排队占位可移除；原提交始终保留供核对。 */
export function isUnstartedDirectorTake(take: DirectorTake): boolean {
  return take.status === "queued" && !take.bibleInput && !take.bibleSubmission && !take.assetId && !take.startedAt;
}

/** 启动恢复与批次 finally 共用。传入批次白名单时只清理该批未开始的占位，不触碰运行或提交记录。 */
export function recoverDirectorScenes(project: DirectorProject, claimed: ReadonlySet<string>, batchIds?: ReadonlySet<string>) {
  const interruptedSegments = new Set<string>(), unstartedSegments = new Set<string>();
  let changed = false;
  const scenes = project.scenes.map(scene => ({ ...scene, segments: scene.segments.map(segment => ({
    ...segment,
    takes: (segment.takes ?? []).flatMap(take => {
      if (claimed.has(take.id) || batchIds && !batchIds.has(take.id)) return [take];
      if (isUnstartedDirectorTake(take)) {
        changed = true;
        unstartedSegments.add(segment.id);
        return [];
      }
      if (batchIds) return [take];
      const unresolved = take.bibleInput && ["queued", "running", "unknown"].includes(take.status)
        || ["intent", "accepted", "unknown"].includes(take.bibleSubmission?.state ?? "");
      if (unresolved) {
        if (take.status === "unknown" && take.bibleSubmission?.state === "unknown") return [take];
        changed = true;
        interruptedSegments.add(segment.id);
        return [{ ...take, status: "unknown" as const, error: "本镜上次提交/运行中断，保留原manifest与任务ID，结果未知待核对，不自动补跑", bibleSubmission: { ...take.bibleSubmission, schemaVersion: 1 as const, state: "unknown" as const, at: Date.now() } }];
      }
      if (take.status === "running") {
        changed = true;
        interruptedSegments.add(segment.id);
        return [{ ...take, status: "error" as const, error: "上次运行中断（应用退出/崩溃）", finishedAt: Date.now() }];
      }
      return [take];
    }),
  })) }));
  return { scenes: changed ? scenes : project.scenes, changed, interrupted: interruptedSegments.size, notStarted: unstartedSegments.size };
}
