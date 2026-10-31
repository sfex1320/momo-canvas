/** 导演片段时间映射的严格 prepare/commit 写入；不创建生成任务，不修改素材。 */
import { useAssets } from "../stores/assetStore";
import { useBoard } from "../stores/boardStore";
import { flushDirectorProjects, useDirector } from "../stores/directorStore";
import { deriveTimeline } from "../directorEngine";
import { normalizeClipTimeMap } from "../directorTimeline";
import type { CallerCtx } from "../capability/types";
import type { DirectorProject } from "../types";

export type DirectorTimeMapArgs = {
  segment_id: string;
  take_id: string;
  asset_id: string;
  asset_url: string;
  asset_duration_sec: number;
  in_sec: number;
  out_sec: number;
  project_revision: number;
  time_map: unknown;
};

const ARG_KEYS = ["segment_id", "take_id", "asset_id", "asset_url", "asset_duration_sec", "in_sec", "out_sec", "project_revision", "time_map"];

export function validateDirectorTimeMapArgs(value: unknown): DirectorTimeMapArgs {
  if (!value || typeof value !== "object" || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) throw Error("参数必须是普通对象");
  const keys = Reflect.ownKeys(value);
  if (keys.length !== ARG_KEYS.length || keys.some(k => typeof k !== "string" || !ARG_KEYS.includes(k))) throw Error("参数只能包含完整原片段身份、预期修订与 time_map");
  const data: Record<string, unknown> = {};
  for (const key of ARG_KEYS) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor || !("value" in descriptor)) throw Error("参数只接受数据属性");
    data[key] = descriptor.value;
  }
  for (const key of ["segment_id", "take_id", "asset_id", "asset_url"]) {
    if (typeof data[key] !== "string" || !(data[key] as string).trim() || (data[key] as string).length > 4096) throw Error(`${key} 无效`);
  }
  for (const key of ["asset_duration_sec", "in_sec", "out_sec"]) {
    if (typeof data[key] !== "number" || !Number.isFinite(data[key]) || (data[key] as number) < 0) throw Error(`${key} 必须是有限非负数`);
  }
  if (typeof data.project_revision !== "number" || !Number.isSafeInteger(data.project_revision) || data.project_revision < 0) throw Error("project_revision 无效");
  if (data.time_map !== null && data.time_map !== undefined && !Array.isArray(data.time_map)) throw Error("time_map 必须是数组或 null");
  return data as unknown as DirectorTimeMapArgs;
}

export type DirectorProjectResolver = (ctx: CallerCtx, forWrite: boolean) => { proj: DirectorProject } | null;

/** 单次调用内先冻结完整后像，再在异步保存边界后按完整项目与资产快照 CAS。 */
export async function setDirectorClipTimeMap(rawArgs: unknown, ctx: CallerCtx, resolve: DirectorProjectResolver) {
  const args = validateDirectorTimeMapArgs(rawArgs);
  ctx.signal?.throwIfAborted();
  if (!ctx.projectId || !ctx.boardId) throw Error("必须显式绑定原导演项目和画布");
  const initial = resolve(ctx, true);
  if (!initial || initial.proj.id !== ctx.projectId || initial.proj.boardId !== ctx.boardId) throw Error("原项目/画布作用域无效");
  const prepared = prepare(initial.proj, args);
  // 让出真实异步边界；期间切项目、换片、人工编辑或另一提交都会使 CAS 失败。
  await flushDirectorProjects();
  ctx.signal?.throwIfAborted();
  const freshHit = resolve(ctx, true);
  const freshAssets = useAssets.getState().items.filter(a => a.id === args.asset_id);
  if (!freshHit || useBoard.getState().activeId !== prepared.boardId || JSON.stringify(freshHit.proj) !== prepared.projectJson
    || freshAssets.length !== 1 || JSON.stringify(freshAssets[0]) !== prepared.assetJson) {
    throw Error("项目、画布、采用版本、资产或人工编辑已变化，时间映射未写入");
  }
  const fresh = freshHit.proj;
  // 再核稳定 ID 与入出点，不能只凭 segment 索引向当前片写入。
  prepare(fresh, args);
  const beforeImage = structuredClone(fresh);
  useDirector.getState().updateProject(fresh.id, { postTimeline: prepared.postTimeline });
  const afterImage = JSON.stringify(useDirector.getState().getById(fresh.id));
  try {
    await flushDirectorProjects();
    ctx.signal?.throwIfAborted();
    const saved = resolve(ctx, true)?.proj;
    const assets = useAssets.getState().items.filter(a => a.id === args.asset_id);
    if (!saved || useBoard.getState().activeId !== prepared.boardId || JSON.stringify(saved) !== afterImage
      || assets.length !== 1 || JSON.stringify(assets[0]) !== prepared.assetJson) throw Error("时间映射保存期间身份或人工编辑已变化");
  } catch (error) {
    // 只回收仍由本事务完整拥有的后像；异步保存期间的人工修改必须保留。
    let rolledBack = false;
    useDirector.setState(state => {
      const matches = state.projects.filter(p => p.id === fresh.id);
      if (matches.length !== 1 || JSON.stringify(matches[0]) !== afterImage) return state;
      rolledBack = true;
      return { projects: state.projects.map(p => p.id === fresh.id ? beforeImage : p) };
    });
    if (rolledBack) {
      try { await flushDirectorProjects(); }
      catch (rollbackError) { throw Error(`${String(error)}；内存已回滚，但回滚保存失败：${String(rollbackError)}`); }
    }
    throw error;
  }
  return {
    text: args.time_map === null ? `已清除片段 ${args.segment_id} 的时间映射并恢复原时钟，其他后期字段保持不变。` : `已保存片段 ${args.segment_id} 的时间映射（${prepared.timeMap?.length ?? 0} 点），绑定原 Take 与资产。`,
    data: { projectId: fresh.id, segmentId: args.segment_id, takeId: args.take_id, assetId: args.asset_id, cleared: args.time_map === null, saved: true },
  };
}

function prepare(project: DirectorProject, args: DirectorTimeMapArgs) {
  if (project.updatedAt !== args.project_revision) throw Error("project_revision 已过期，请重新读取原项目");
  const segments = project.scenes.flatMap(s => s.segments).filter(s => s.id === args.segment_id);
  if (segments.length !== 1) throw Error("原 segment 身份无效或不唯一");
  const segment = segments[0];
  if (segment.approvedTakeId !== args.take_id) throw Error("采用 Take 已变化或尚未明确采用，未写入");
  const takes = (segment.takes ?? []).filter(t => t.id === args.take_id);
  if (takes.length !== 1) throw Error("原 Take 身份无效");
  const take = takes[0];
  if (take.assetId !== args.asset_id || take.status !== "done" || take.kind !== "video" || take.target !== "clip") throw Error("采用 Take 与原资产不匹配或不可用");
  const assets = useAssets.getState().items.filter(a => a.id === args.asset_id);
  if (assets.length !== 1) throw Error("原资产身份无效");
  const asset = assets[0];
  if (asset.deletedAt || asset.kind !== "video" || asset.path !== args.asset_url || /^(blob:|data:)/i.test(asset.path)) throw Error("原资产当前 URL 或状态不匹配");
  const entry = deriveTimeline(project).find(e => e.segmentId === segment.id && e.takeId === take.id);
  const reports = (project.qualityReports ?? []).filter(r => r.segmentId === segment.id && r.takeId === take.id && r.assetId === asset.id && !r.corrupt && Number.isFinite(r.durationSec) && r.durationSec! > 0).sort((a, b) => b.probedAt - a.probedAt);
  const actualDuration = reports[0]?.durationSec;
  if (!entry || actualDuration === undefined || Math.abs(entry.durationSec - actualDuration) > 1e-9 || Math.abs(args.asset_duration_sec - actualDuration) > 1e-6) throw Error("缺少同 Take/资产的当前实测时长，或时长已变化");
  const timeline = project.postTimeline ?? { clipOverrides: {}, titleCards: [], subtitles: [], fit: "contain" as const };
  const current = timeline.clipOverrides[segment.id] ?? { segmentId: segment.id };
  const inSec = current.inSec ?? entry.inSec ?? 0, outSec = current.outSec ?? entry.outSec ?? entry.durationSec;
  if (Math.abs(args.in_sec - inSec) > 1e-9 || Math.abs(args.out_sec - outSec) > 1e-9 || outSec <= inSec || outSec > actualDuration + 1e-6) throw Error("片段入出点已变化或无效");
  const timeMap = args.time_map === null ? null : normalizeClipTimeMap(args.time_map, outSec - inSec);
  const next = { ...current, segmentId: segment.id };
  if (timeMap) Object.assign(next, { timeMap, timeMapTakeId: take.id, timeMapAssetId: asset.id });
  else { delete next.timeMap; delete next.timeMapTakeId; delete next.timeMapAssetId; }
  return {
    boardId: project.boardId,
    projectJson: JSON.stringify(project),
    assetJson: JSON.stringify(asset),
    postTimeline: { ...timeline, clipOverrides: { ...timeline.clipOverrides, [segment.id]: next } },
    timeMap,
  };
}
