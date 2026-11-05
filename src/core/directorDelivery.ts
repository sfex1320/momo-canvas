import {trackRunCommand} from './runControl';
/** 共用成片命令：完整输入、项目任务锁、迟到写回守卫与不可覆盖的交付版本。 */
import { useAssets } from "./stores/assetStore";
import { useDirector, flushDirectorProjects } from "./stores/directorStore";
import { useBoard } from "./stores/boardStore";
import { buildRenderPlan, renderToMp4, cancelRender, type RenderPlan, type RenderProgress } from "./directorRender";
import { probeAsset } from "./directorQuality";
import { directorAssetSignature, directorDeliverySources, directorProjectSignature } from "./directorDeliveryInputs";
import { errMsg, isTauri, uid } from "./utils";
import type { AgentQualityCheck, AssetItem, DirectorDelivery, DirectorProject } from "./types";

export { directorProjectSignature } from "./directorDeliveryInputs";
const rendering = new Set<string>();

function validOutputAsset(project: DirectorProject, asset: AssetItem | undefined): asset is AssetItem {
  return !!asset && asset.kind === "video" && !asset.deletedAt && !!asset.path?.trim()
    && !/^(blob:|data:|https?:)/i.test(asset.path)
    && asset.boardId === project.boardId && asset.nodeId === project.nodeId
    && asset.director?.projectId === project.id && asset.director.role === "export";
}

function deliveryAssetsCurrent(project: DirectorProject, delivery: DirectorDelivery): boolean {
  // 旧记录没有实际资产快照，不能从项目字段未变推断文件仍然相同。
  if (!delivery.sourceAssetSignature || !delivery.outputAssetSignature) return false;
  const assets = useAssets.getState().items;
  return validOutputAsset(project, assets.find((a) => a.id === delivery.assetId))
    && delivery.sourceAssetSignature === directorAssetSignature(directorDeliverySources(project).sourceAssetIds, assets)
    && delivery.outputAssetSignature === directorAssetSignature([delivery.assetId], assets);
}

export function isDirectorDeliveryCurrent(project: DirectorProject): boolean {
  const signature = directorProjectSignature(project);
  return !!project.exportAssetId && !!project.deliveries?.some((d) => d.status === "current"
    && d.assetId === project.exportAssetId && d.projectSignature === signature && deliveryAssetsCurrent(project, d));
}

function originalProject(projectId: string, origin: DirectorProject): DirectorProject {
  const current = useDirector.getState().getById(projectId);
  if (!current || current.boardId !== origin.boardId || current.nodeId !== origin.nodeId) {
    throw new Error("原导演项目已删除、归档或重新挂载，本次交付不能写回");
  }
  return current;
}

function notCanceled(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException("已取消成片交付", "AbortError");
}

async function validateInputs(project: DirectorProject, plan: RenderPlan): Promise<void> {
  if (!project.scenes.some((s) => s.segments.length)) throw new Error("还没有可交付的视频片段");
  const items = useAssets.getState().items;
  for (const seg of project.scenes.flatMap((sc) => sc.segments)) {
    if (seg.agentSource?.pending) throw new Error(`片段「${seg.summary || seg.id}」正在等待返工，不能用旧片交付`);
    const take = seg.takes?.find((t) => t.id === seg.approvedTakeId);
    if (!take || take.status !== "done" || take.kind !== "video" || take.target !== "clip" || !take.assetId) {
      throw new Error(`片段「${seg.summary || seg.id}」缺少已完成并采用的视频片段`);
    }
    const asset = items.find((a) => a.id === take.assetId);
    if (!asset || asset.kind !== "video" || asset.deletedAt) throw new Error(`片段「${seg.summary || seg.id}」的采用资产无效`);
    if (project.qualityReports?.some((r) => r.segmentId === seg.id && r.takeId === take.id && r.assetId === take.assetId && r.corrupt)) {
      throw new Error(`片段「${seg.summary || seg.id}」的采用资产已有损坏报告，请重新探测或替换`);
    }
  }
  const { exists } = await import("@tauri-apps/plugin-fs");
  const paths = new Set([...plan.clips.map((c) => c.path), ...plan.audio.map((a) => a.path)]);
  for (const card of plan.titles) {
    if (card.kind === "image" && !card.imagePath) throw new Error("图片标题卡缺少可用资产");
    if (card.imagePath) paths.add(card.imagePath);
    if (!Number.isFinite(card.atSec) || card.atSec < 0 || !Number.isFinite(card.durSec) || card.durSec <= 0) throw new Error("标题卡时间无效");
  }
  for (const path of paths) {
    if (!path || /^(blob:|data:|https?:)/i.test(path) || !(await exists(path))) throw new Error("交付输入资产文件缺失或不可读取，请先恢复本机素材");
  }
  for (const sub of project.postTimeline?.subtitles ?? []) {
    if (!Number.isFinite(sub.startSec) || !Number.isFinite(sub.endSec) || sub.startSec < 0 || sub.endSec <= sub.startSec) throw new Error("字幕时间码无效");
  }
}

async function outputQuality(assetId: string, plan: RenderPlan): Promise<AgentQualityCheck[]> {
  try {
    const probe = await probeAsset(assetId);
    const durationTolerance = Math.max(0.5, plan.totalSec * 0.03);
    const checks: AgentQualityCheck[] = [
      { rule: "decode", passed: !!probe && probe.corrupt !== true && Number.isFinite(probe.durationSec) && probe.durationSec! > 0,
        evidence: probe ? `实际探测时长 ${probe.durationSec ?? "未知"} 秒；损坏标记 ${String(probe.corrupt)}` : "未取得可解码媒体证据", severity: "error" },
      { rule: "duration", passed: !!probe && Number.isFinite(probe.durationSec) && Math.abs(probe.durationSec! - plan.totalSec) <= durationTolerance,
        evidence: `计划 ${plan.totalSec} 秒；实测 ${probe?.durationSec ?? "未知"} 秒；容差 ${durationTolerance} 秒`, severity: "error" },
      { rule: "dimensions", passed: probe?.width === plan.width && probe?.height === plan.height,
        evidence: `计划 ${plan.width}×${plan.height}；实测 ${probe?.width ?? "未知"}×${probe?.height ?? "未知"}`, severity: "error" },
      { rule: "fps", passed: !!probe && Number.isFinite(probe.fps) && Math.abs(probe.fps! - plan.fps) < 0.15,
        evidence: `计划 ${plan.fps}fps；实测 ${probe?.fps ?? "未知"}fps`, severity: "error" },
    ];
    if (plan.audio.length) checks.push({ rule: "audio", passed: probe?.hasAudio === true, evidence: `存在 ${plan.audio.length} 条外置音轨；实测音轨 ${String(probe?.hasAudio)}`, severity: "error" });
    return checks;
  } catch (e) {
    return [{ rule: "decode", passed: false, evidence: errMsg(e), severity: "error" }];
  }
}

/** 同项目一次只允许一个交付任务；失败与取消保留旧资产和旧成片指针。 */
export async function renderDirectorDelivery(
  projectId: string,
  outPath: string,
  presetId?: string,
  onProgress?: (p: RenderProgress) => void,
  taskId = `director_render_${uid()}`,
  signal?: AbortSignal,
  assertCurrent?: () => void,
  agentPost?: DirectorDelivery["agentPost"],
): Promise<DirectorDelivery> {
  return trackRunCommand('导演台成片交付',{projectId,editor:'director'},async()=>{
  const phaseOrigin = agentPost ? structuredClone(agentPost) : undefined;
  if (phaseOrigin && (phaseOrigin.schemaVersion !== 1 || phaseOrigin.taskId !== taskId || phaseOrigin.outPath !== outPath
    || ![phaseOrigin.runId, phaseOrigin.phaseId, phaseOrigin.taskId].every(v => typeof v === "string" && /^[A-Za-z0-9_-]{1,160}$/.test(v) && !["__proto__", "prototype", "constructor"].includes(v))
    || Object.keys(phaseOrigin).some(k => !["schemaVersion", "runId", "phaseId", "taskId", "outPath"].includes(k)))) throw Error("Agent后期回执来源与原渲染任务不符");
  if (rendering.has(projectId)) throw new Error("该项目已有成片渲染任务正在执行");
  if (!isTauri) throw new Error("正式成片交付需要桌面端 FFmpeg；浏览器降级预演不能作为有效交付");
  notCanceled(signal); assertCurrent?.();
  const origin = useDirector.getState().getById(projectId);
  if (!origin) throw new Error("导演项目不存在");
  const snapshot = structuredClone(origin);
  const signature = directorProjectSignature(snapshot);
  const sources = directorDeliverySources(snapshot);
  const sourceAssetSignature = directorAssetSignature(sources.sourceAssetIds, useAssets.getState().items);
  let outputIdentity: { id: string; signature: string } | undefined;
  const inputsCurrent = (project: DirectorProject): boolean => {
    const assets = useAssets.getState().items;
    return directorProjectSignature(project) === signature
      && directorAssetSignature(sources.sourceAssetIds, assets) === sourceAssetSignature
      && (!outputIdentity || validOutputAsset(project, assets.find((a) => a.id === outputIdentity!.id))
        && directorAssetSignature([outputIdentity.id], assets) === outputIdentity.signature);
  };
  rendering.add(projectId);
  const onAbort = () => { void cancelRender(taskId).catch(() => undefined); };
  signal?.addEventListener("abort", onAbort, { once: true });
  let publishedDelivery: DirectorDelivery | undefined;
  let previousExportId: string | undefined;
  let previousDeliveries: DirectorDelivery[] = [];
  const withdrawPublication = async () => {
    if (!publishedDelivery) return;
    const cur = useDirector.getState().getById(projectId);
    if (!cur || cur.boardId !== snapshot.boardId || cur.nodeId !== snapshot.nodeId) return;
    publishedDelivery.status = "stale";
    useDirector.getState().updateProject(projectId, {
      deliveries: cur.deliveries?.map((d) => d.id === publishedDelivery!.id ? { ...d, status: "stale" }
        : cur.exportAssetId === publishedDelivery!.assetId
          ? previousDeliveries.find((old) => old.id === d.id && old.status === "current" && old.projectSignature === directorProjectSignature(cur) && deliveryAssetsCurrent(cur, old)) ?? d : d),
      ...(cur.exportAssetId === publishedDelivery.assetId ? { exportAssetId: previousExportId } : {}),
    });
    await flushDirectorProjects();
  };
  try {
    if (!outPath.trim()) throw new Error("未指定成片输出路径");
    const { exists } = await import("@tauri-apps/plugin-fs");
    if (await exists(outPath)) throw new Error("输出文件已存在，请选择新的文件名；历史成片不会被覆盖");
    const built = buildRenderPlan(snapshot, presetId);
    if (built.missing.length || built.skipped) throw new Error(`交付输入不完整：${built.missing.join("；") || "存在缺失片段"}`);
    if (!built.plan.clips.length) throw new Error("还没有可交付的视频片段");
    await validateInputs(snapshot, built.plan);
    notCanceled(signal); assertCurrent?.();
    if (!inputsCurrent(originalProject(projectId, snapshot))) throw new Error("渲染提交前项目或资产输入已变更，请重新导出");
    // 验证输入期间用户可能选中另一个已存在的输出文件；提交前再检查一次。
    if (await exists(outPath)) throw new Error("输出文件已存在，请选择新的文件名");
    notCanceled(signal); assertCurrent?.();
    if (!inputsCurrent(originalProject(projectId, snapshot))) throw new Error("渲染提交前项目或资产输入已变更，请重新导出");
    const result = await renderToMp4(built.plan, outPath, onProgress, taskId);
    notCanceled(signal); assertCurrent?.();
    let current = originalProject(projectId, snapshot);
    let stale = !inputsCurrent(current);
    if (result.engine !== "ffmpeg" || !result.path) throw new Error("未取得本机 FFmpeg 成片文件，不能标记交付成功");
    // 收录绑定原画布和原节点，切换画布不会让资产归入新画布。
    notCanceled(signal); assertCurrent?.();
    current = originalProject(projectId, snapshot);
    stale ||= !inputsCurrent(current);
    const asset = await useAssets.getState().collect({
      src: result.path, kind: "video", name: `${snapshot.name} 成片`, prompt: `${snapshot.name} 成片`,
      boardId: snapshot.boardId, nodeId: snapshot.nodeId, director: { projectId, role: "export" },
    });
    notCanceled(signal); assertCurrent?.();
    if (!asset) throw new Error("成片文件未能收录资产库，未更新当前交付");
    const collectedOutput = useAssets.getState().items.find((a) => a.id === asset.id);
    if (!validOutputAsset(snapshot, collectedOutput)) throw new Error("收录的成片资产身份、路径、存活状态或归属无效，未更新当前交付");
    outputIdentity = { id: asset.id, signature: directorAssetSignature([asset.id], useAssets.getState().items) };
    current = originalProject(projectId, snapshot);
    stale ||= !inputsCurrent(current);
    const quality = await outputQuality(asset.id, built.plan);
    notCanceled(signal); assertCurrent?.();
    current = originalProject(projectId, snapshot);
    stale ||= !inputsCurrent(current);
    const delivery: DirectorDelivery = {
      ...(phaseOrigin ? { agentPost: phaseOrigin } : {}),
      id: uid(), createdAt: Date.now(), presetId, projectSignature: signature,
      renderSignature: JSON.stringify(built.plan), status: quality.some((q) => !q.passed && q.severity !== "warning") ? "failed" : stale ? "stale" : "current",
      assetId: asset.id, ...sources, sourceAssetSignature, outputAssetSignature: outputIdentity.signature,
      parentDeliveryId: snapshot.deliveries?.find((d) => d.assetId === snapshot.exportAssetId)?.id ?? snapshot.deliveries?.[0]?.id,
      quality,
    };
    // 先保存为历史候选；磁盘失败或此处取消都不会使当前指针提前发布。
    useDirector.getState().updateProject(projectId, {
      deliveries: [{ ...delivery, status: delivery.status === "current" ? "stale" : delivery.status }, ...(current.deliveries ?? [])],
    });
    await flushDirectorProjects();
    notCanceled(signal); assertCurrent?.();
    current = originalProject(projectId, snapshot);
    if (!inputsCurrent(current) && delivery.status === "current") delivery.status = "stale";
    if (delivery.status === "current") {
      previousExportId = current.exportAssetId;
      previousDeliveries = current.deliveries ?? [];
      publishedDelivery = delivery;
      useDirector.getState().updateProject(projectId, {
        deliveries: current.deliveries?.map((d) => d.id === delivery.id ? { ...delivery }
          : d.status === "current" ? { ...d, status: "stale" } : d),
        exportAssetId: asset.id,
      });
      await flushDirectorProjects();
      notCanceled(signal); assertCurrent?.();
      current = originalProject(projectId, snapshot);
      // 发布保存期间仍可能编辑；已经有其他指针时也不能让本次结果覆盖它。
      if (!inputsCurrent(current) || current.exportAssetId !== asset.id) await withdrawPublication();
    }
    if (delivery.status === "current") {
      notCanceled(signal); assertCurrent?.();
      const board = useBoard.getState();
      const nodes = board.activeId === snapshot.boardId ? board.nodes : board.boards[snapshot.boardId]?.nodes;
      const node = nodes?.find((n) => n.id === snapshot.nodeId && n.type === "director" && n.data.projectId === projectId);
      if (node) board.updateData(snapshot.nodeId, { outputUrl: asset.path }, { result: true });
    }
    void import("./studio/projectAssetRouter").then(({ mirrorProjectAsset }) => mirrorProjectAsset({ projectId, category: "export", assetId: asset.id })).catch(() => undefined);
    return delivery;
  } catch (e) {
    // 只撤回本任务自己的发布；不会覆盖用户或其他任务随后设置的指针。
    if (publishedDelivery) await withdrawPublication().catch(() => undefined);
    throw e;
  } finally {
    signal?.removeEventListener("abort", onAbort);
    rendering.delete(projectId);
  }

  });
}

/** Agent 与手动导出共享的托管路径；使用唯一文件名，旧成片一直保留。 */
export async function renderManagedDirectorDelivery(
  projectId: string, presetId?: string, onProgress?: (p: RenderProgress) => void, taskId?: string, signal?: AbortSignal, assertCurrent?: () => void,
): Promise<DirectorDelivery> {
  if (!isTauri) throw new Error("托管成片交付需要桌面端");
  notCanceled(signal); assertCurrent?.();
  const { appDataDir, join } = await import("@tauri-apps/api/path");
  const { mkdir } = await import("@tauri-apps/plugin-fs");
  const dir = await join(await appDataDir(), "deliveries");
  await mkdir(dir, { recursive: true });
  notCanceled(signal); assertCurrent?.();
  return renderDirectorDelivery(projectId, await join(dir, `${uid()}_${Date.now()}.mp4`), presetId, onProgress, taskId, signal, assertCurrent);
}
