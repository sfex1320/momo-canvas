/**
 * 可移植项目包（.momoproject）导入导出（方案 §16.3 / §20.2）
 *
 * 导出：收集项目引用的全部资产（内容指纹去重）+ 项目数据 + 模板快照 → Rust pack_export 落目录。
 *   不含 API Key（settings 不入包）；ComfyUI 模板只记录快照与校验信息，不打包模型文件。
 * 导入：Rust pack_import 读取 → 资产按指纹去重复用（本地命中即不重复拷贝）→ 缺失模板报告/补回 →
 *   重链接资产 id（manifest 携带导出端资产 id → 包内 rel → 本机新 id）→ 项目落库（新 id，不覆盖原项目）。
 */
import { useAssets, flushAssets } from "./stores/assetStore";
import { useDirector, flushDirectorProjects } from "./stores/directorStore";
import { useComfy } from "./stores/comfyStore";
import { assetToDataUrl } from "./services/assetFiles";
import { isTauri } from "./utils";
import { uid } from "./utils";
import { migrateDirectorProject } from "./directorMigration";
import type { AgentBibleSource, AssetItem, DirectorPackageArchive, DirectorProject } from "./types";

/** 项目导入沿用原 Take ID，仅同步重映射 timeMap 的资产绑定；失配不得带入新工程。 */
export function remapTimeMapAssetBindings(project: DirectorProject, remapId: (id?: string) => string | undefined): void {
  for (const override of Object.values(project.postTimeline?.clipOverrides ?? {})) {
    if (override.timeMap === undefined) continue;
    const segments = project.scenes.flatMap(s => s.segments).filter(s => s.id === override.segmentId);
    const take = segments.length === 1 ? segments[0].takes?.find(t => t.id === override.timeMapTakeId) : undefined;
    const assetId = remapId(override.timeMapAssetId);
    if (!take || !assetId || take.assetId !== assetId) throw Error(`片段 ${override.segmentId} 的 timeMap 来源 Take/资产失配，已拒绝导入该绑定`);
    override.timeMapAssetId = assetId;
  }
}

export type PackReport = {
  dir: string;
  assetCopied: number;
  assetReused: number;
  missingTemplates: string[];
  missingAssetIds?: string[];
  importedProject?: DirectorProject;
};

type ManifestAsset = { rel: string; hash: string; kind: string; assetId?: string | null };

/** 每个物理文件只能有一个清单条目；逻辑别名由归档映射表达，不能覆写relToId。 */
function validateManifestAssets(value: unknown): asserts value is ManifestAsset[] {
  if (!Array.isArray(value) || value.length > 10000) throw Error("项目包资产清单格式无效");
  const rels = new Set<string>(), ids = new Set<string>();
  for (const item of value) {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw Error("项目包资产清单条目无效");
    const entry = item as Record<string, unknown>;
    if (Object.keys(entry).some(k => !["rel", "hash", "kind", "assetId"].includes(k))
      || typeof entry.rel !== "string" || !entry.rel || entry.rel.length > 4096 || /[\u0000-\u001f\u007f:]/.test(entry.rel)
      || typeof entry.hash !== "string" || entry.hash.length > 512 || /[\u0000-\u001f\u007f]/.test(entry.hash)
      || typeof entry.kind !== "string" || !["image", "video", "audio", "pdf", "vector", "other"].includes(entry.kind)) throw Error("项目包资产清单条目或路径无效");
    const rel = entry.rel.replace(/\\/g, "/"), parts = rel.split("/");
    if (parts.some(part => !part || part === "." || part === ".." || /[. ]$/.test(part)
      || /[<>"|?*]/.test(part) || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part))) throw Error("项目包资产清单路径越界或无效");
    const key = rel.toLowerCase();
    if (rels.has(key)) throw Error("项目包资产清单路径重复");
    rels.add(key);
    if (entry.assetId !== undefined && entry.assetId !== null && entry.assetId !== "") {
      if (typeof entry.assetId !== "string" || !/^[A-Za-z0-9_-]{1,256}$/.test(entry.assetId)
        || ["__proto__", "prototype", "constructor"].includes(entry.assetId) || ids.has(entry.assetId)) throw Error("项目包资产清单身份重复或无效");
      ids.add(entry.assetId);
    }
  }
}

/** 收集项目引用的全部资产 id（全局槽/片段槽/Take/音频轨/导出成片/角色含服装与视图/MV/制图历史；跳过接力占位 id） */
export function collectAssetIds(project: DirectorProject): string[] {
  const ids = new Set<string>();
  const push = (id?: string) => {
    if (id && !id.startsWith("__")) ids.add(id);
  };
  for (const s of project.globalSlots ?? []) for (const a of s.assetIds) push(a);
  for (const d of project.assetDefinitions ?? []) for (const a of d.assetIds) push(a);
  for (const sc of project.scenes) {
    for (const seg of sc.segments) {
      for (const s of seg.slots ?? []) for (const a of s.assetIds) push(a);
      for (const t of seg.takes ?? []) push(t.assetId);
    }
  }
  for (const tr of project.audioTracks ?? []) {
    push(tr.assetId);
    for (const t of tr.takes ?? []) push(t.assetId);
  }
  // 3.4：角色（含服装组/分类参考视图）、MV（音乐/区间图/区间 Take）、AI 制图历史此前漏收
  for (const c of project.characters) {
    for (const a of c.assetIds ?? []) push(a);
    for (const o of c.outfits ?? []) for (const a of o.assetIds ?? []) push(a);
    for (const list of Object.values(c.refViews ?? {})) for (const a of list) push(a);
  }
  for (const mv of project.mvProjects ?? []) {
    push(mv.musicAssetId);
    for (const r of mv.regions ?? []) {
      for (const a of r.imageAssetIds ?? []) push(a);
      for (const t of r.takes ?? []) push(t.assetId);
    }
  }
  for (const rec of project.imageStudio?.history ?? []) {
    for (const a of rec.assetIds ?? []) push(a);
    for (const a of rec.inputAssetIds ?? []) push(a);
  }
  push(project.exportAssetId);
  for (const delivery of project.deliveries ?? []) {
    push(delivery.assetId);
    for (const id of delivery.sourceAssetIds) push(id);
  }
  for (const card of project.postTimeline?.titleCards ?? []) push(card.assetId);
  return [...ids];
}

/** 原来源是不可变档案；只另存文件位置，不重写其签名/版本assetIds或授予新run权限。 */
export function archiveAssetIds(project: DirectorProject): string[] {
  const ids = new Set<string>(), add = (id?: string) => { if (!id || id.startsWith("__")) return; if (!/^[A-Za-z0-9_-]{1,256}$/.test(id) || ["prototype", "constructor"].includes(id)) throw Error("归档引用ID无效"); ids.add(id); };
  const source = (s?: AgentBibleSource) => { s?.inputAssetIds?.forEach(add); s?.inputAssets?.forEach(a => add(a.id)); s?.referenceAssets?.forEach(a => add(a.id)); };
  for (const link of [...project.characters.map(c => c.agentBible), ...(project.assetDefinitions ?? []).map(d => d.agentBible), project.agentStyleBible]) {
    for (const version of link?.versions ?? []) { version.assetIds.forEach(add); source(version.source); }
  }
  for (const document of project.scripts ?? []) for (const version of document.versions) source(version.agentSource);
  source(project.agentStoryboard?.artifactSource);
  project.agentStoryboard?.globalAssetReferences.forEach(a => add(a.id));
  for (const scene of project.scenes) for (const segment of scene.segments) segment.agentStoryboard?.explicitAssetIds.forEach(add);
  project.packageArchive?.assets.forEach(a => add(a.sourceAssetId));
  if (ids.size > 10000) throw Error("归档引用超过10000项，未截断或导出");
  return [...ids];
}
function archiveMap(project: DirectorProject): Map<string, DirectorPackageArchive["assets"][number]> | undefined {
  const archive = project.packageArchive;
  if (!archive) return;
  const id = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9_-]{1,256}$/.test(v) && !["__proto__", "prototype", "constructor"].includes(v);
  if (archive.schemaVersion !== 1 || archive.scope !== "archive-only" || !id(archive.originProjectId) || !Array.isArray(archive.assets) || archive.assets.length > 10000) throw Error("归档映射格式无效");
  const result = new Map<string, DirectorPackageArchive["assets"][number]>();
  for (const row of archive.assets) {
    if (!row || !id(row.sourceAssetId) || result.has(row.sourceAssetId) || !["available", "missing"].includes(row.status)
      || row.status === "available" && !id(row.localAssetId) || row.status === "missing" && row.localAssetId !== undefined
      || row.contentHash !== undefined && (typeof row.contentHash !== "string" || row.contentHash.length > 512)
      || Object.keys(row).some(k => !["sourceAssetId", "localAssetId", "contentHash", "status"].includes(k))) throw Error("归档映射重复或条目无效");
    result.set(row.sourceAssetId, row);
  }
  return result;
}
function availableAsset(asset: AssetItem | undefined): asset is AssetItem {
  return !!asset && !asset.deletedAt && !!asset.path?.trim() && !/^(blob:|data:|https?:)/i.test(asset.path);
}

/** 导出项目包（桌面端；返回包目录与统计） */
export async function exportProjectPackage(project: DirectorProject): Promise<PackReport> {
  if (!isTauri) throw new Error("项目包导出只在桌面端可用（浏览器预览没有本机文件系统）");
  const snapshot = structuredClone(project), items = structuredClone(useAssets.getState().items), mapping = archiveMap(snapshot);
  const historical = archiveAssetIds(snapshot), physical = new Map<string, AssetItem>(), missing = new Set<string>();
  const find = (id: string) => { const matches = items.filter(a => a.id === id); return matches.length === 1 && availableAsset(matches[0]) ? matches[0] : undefined; };
  for (const id of collectAssetIds(snapshot)) { const asset = find(id); if (asset) physical.set(asset.id, asset); else missing.add(id); }
  const archiveRows: DirectorPackageArchive["assets"] = historical.map(sourceAssetId => {
    const entry = mapping?.get(sourceAssetId), asset = mapping ? entry?.status === "available" ? find(entry.localAssetId!) : undefined : find(sourceAssetId);
    if (!asset || entry?.contentHash && entry.contentHash !== asset.contentHash) { missing.add(sourceAssetId); return { sourceAssetId, status: "missing" }; }
    physical.set(asset.id, asset);
    return { sourceAssetId, localAssetId: asset.id, ...(asset.contentHash ? { contentHash: asset.contentHash } : {}), status: "available" };
  });
  if (missing.size) throw Error(`项目包缺失引用资产或映射指纹变化（${missing.size}项）：${[...missing].slice(0, 12).join("、")}；未导出完整包`);
  if (historical.length || mapping) snapshot.packageArchive = { schemaVersion: 1, scope: "archive-only", originProjectId: snapshot.packageArchive?.originProjectId ?? snapshot.id, assets: archiveRows };
  const { invoke } = await import("@tauri-apps/api/core");
  const { open } = await import("@tauri-apps/plugin-dialog");
  const dir = await open({ directory: true, multiple: false, title: "选择项目包保存位置（将创建 项目名.momoproject 目录）" });
  if (!dir || typeof dir !== "string") throw new Error("已取消导出");

  const assets: ManifestAsset[] = [];
  const sources: Array<{ src: string; rel: string }> = [];
  let n = 0;
  for (const a of physical.values()) {
    const ext = (a.path.match(/\.([^.]+)$/)?.[1] ?? "bin").toLowerCase();
    const rel = `assets/${String(n).padStart(4, "0")}_${a.kind}.${ext}`;
    n++;
    assets.push({ rel, hash: a.contentHash ?? "", kind: a.kind, assetId: a.id });
    sources.push({ src: a.path, rel });
  }
  // 模板快照：项目配方引用到的 ComfyUI 模板
  const templates = useComfy.getState().templates.filter((t) =>
    snapshot.recipes.some((r) => r.templateId === t.id),
  );
  const r = await invoke<{ dir: string; fileCount: number }>("pack_export", {
    outDir: dir,
    projectName: snapshot.name,
    projectJson: JSON.stringify(snapshot, null, 2),
    templatesJson: templates.length ? JSON.stringify(templates, null, 2) : null,
    assets,
    assetSources: sources,
  });
  return { dir: r.dir, assetCopied: sources.length, assetReused: 0, missingTemplates: [] };
}

/** 导入项目包（桌面端）：指纹去重 → 拷回缺失资产 → 重链接 id → 落库（新项目，不覆盖原项目） */
export async function importProjectPackage(): Promise<PackReport> {
  if (!isTauri) throw new Error("项目包导入只在桌面端可用");
  const { invoke } = await import("@tauri-apps/api/core");
  const { open } = await import("@tauri-apps/plugin-dialog");
  const dir = await open({ directory: true, multiple: false, title: "选择 .momoproject 目录（内含 project.momo.json）" });
  if (!dir || typeof dir !== "string") throw new Error("已取消导入");

  const pack = await invoke<{
    projectJson: string;
    templatesJson: string | null;
    manifest: { assets: ManifestAsset[]; templateIds: string[] };
    dir: string;
  }>("pack_import", { dir });
  validateManifestAssets(pack.manifest?.assets);
  const raw = JSON.parse(pack.projectJson) as DirectorProject, proj = migrateDirectorProject(raw);
  const mapping = archiveMap(proj), historical = archiveAssetIds(proj);

  // ① 资产指纹去重：本地已有同指纹资产直接复用 id；缺失的拷回本机临时目录再收录
  const items = useAssets.getState().items;
  const byHash = new Map(items.filter((a) => a.contentHash && !a.deletedAt).map((a) => [a.contentHash!, a]));
  const relToId = new Map<string, string>(); // 包内 rel → 本机资产 id
  const needCopy: string[] = [];
  let reused = 0, copied = 0;
  const exists = historical.length || mapping ? (await import("@tauri-apps/plugin-fs")).exists : undefined;
  for (const entry of pack.manifest.assets) {
    const hit = entry.hash ? byHash.get(entry.hash) : undefined;
    if (hit && (!exists || availableAsset(hit) && await exists(hit.path).catch(() => false))) {
      relToId.set(entry.rel, hit.id);
      reused++;
      continue;
    }
    needCopy.push(entry.rel);
  }
  const kindMap: Record<string, "image" | "video" | "audio"> = { image: "image", video: "video", audio: "audio" };
  if (needCopy.length) {
    const { tempDir, join } = await import("@tauri-apps/api/path");
    const staging = await tempDir().then((t) => join(t, `momo_pack_${Date.now()}`));
    const copies = await invoke<Array<{ rel: string; path: string; ok: boolean }>>("pack_copy_assets", {
      packDir: pack.dir,
      targetDir: staging,
      rels: needCopy,
    }).catch(() => [] as Array<{ rel: string; path: string; ok: boolean }>);
    for (const copy of copies) {
      if (!copy.ok) continue;
      const kind = kindMap[pack.manifest.assets.find((a) => a.rel === copy.rel)?.kind ?? ""] ?? "other" as never;
      try {
        const mime = kind === "video" ? "video/mp4" : kind === "audio" ? "audio/mpeg" : "image/png";
        const dataUrl = await assetToDataUrl(copy.path, mime);
        const asset = await useAssets.getState().collect({
          src: dataUrl,
          kind,
          name: copy.rel.split(/[\\/]/).pop() ?? "导入资产",
          contentHash: pack.manifest.assets.find((a) => a.rel === copy.rel)?.hash || undefined,
        });
        if (asset) { relToId.set(copy.rel, asset.id); copied++; }
      } catch {
        // 单个资产收录失败不阻断导入（项目里该引用会显示缺失）
      }
    }
  }

  // ② 项目数据：重链接资产 id（manifest.assetId → rel → 本机 id）并换新身份落库
  const remapId = (id?: string): string | undefined => {
    if (!id) return id;
    const rel = pack.manifest.assets.find((a) => a.assetId === id)?.rel;
    if (!rel) return id;
    return relToId.get(rel) ?? id;
  };
  proj.id = uid(10);
  proj.name = `${proj.name}（导入）`;
  proj.uiState = { ...(proj.uiState ?? { workspace: "planning", inspectorTab: "content", cockpitView: "cockpit" }), segId: null };
  proj.globalSlots = (proj.globalSlots ?? []).map((s) => ({ ...s, assetIds: s.assetIds.map(remapId).filter(Boolean) as string[] }));
  proj.assetDefinitions = proj.assetDefinitions?.map(d => ({...d,assetIds:d.assetIds.map(remapId).filter(Boolean) as string[]}));
  proj.scenes = proj.scenes.map((sc) => ({
    ...sc,
    segments: sc.segments.map((seg) => ({
      ...seg,
      slots: (seg.slots ?? []).map((s) => ({ ...s, assetIds: s.assetIds.map(remapId).filter(Boolean) as string[] })),
      takes: (seg.takes ?? []).map((t) => ({ ...t, assetId: remapId(t.assetId) })),
    })),
  }));
  remapTimeMapAssetBindings(proj, remapId);
  proj.audioTracks = (proj.audioTracks ?? []).map((t) => ({
    ...t,
    assetId: remapId(t.assetId),
    takes: t.takes?.map((x) => ({ ...x, assetId: remapId(x.assetId) })),
  }));
  proj.exportAssetId = remapId(proj.exportAssetId);
  // 时长/裁切必须继续对应同一实际资产；只换Take资产会让有效探测失效。
  proj.qualityReports = proj.qualityReports?.map(r => ({ ...r, assetId: remapId(r.assetId) }));
  // 重链接改变了签名中的资产身份；保留旧版本与谱系，导入后须重新渲染才可成为当前交付。
  proj.deliveries = proj.deliveries?.map((d) => ({
    ...d,
    assetId: remapId(d.assetId)!,
    sourceAssetIds: d.sourceAssetIds.map(remapId).filter(Boolean) as string[],
    status: d.status === "current" ? "stale" : d.status,
  }));
  if (proj.postTimeline) proj.postTimeline = {
    ...proj.postTimeline,
    titleCards: proj.postTimeline.titleCards.map((card) => ({ ...card, assetId: remapId(card.assetId) })),
  };
  // 3.4：角色（含服装/视图）/ MV（音乐/区间/Take）/ 制图历史同样重链接（此前漏了，导入后引用指向导出端旧 id）
  proj.characters = (proj.characters ?? []).map((c) => ({
    ...c,
    assetIds: (c.assetIds ?? []).map(remapId).filter(Boolean) as string[],
    outfits: (c.outfits ?? []).map((o) => ({ ...o, assetIds: (o.assetIds ?? []).map(remapId).filter(Boolean) as string[] })),
    refViews: Object.fromEntries(Object.entries(c.refViews ?? {}).map(([k, v]) => [k, v.map(remapId).filter(Boolean) as string[]])),
  }));
  proj.mvProjects = (proj.mvProjects ?? []).map((mv) => ({
    ...mv,
    musicAssetId: remapId(mv.musicAssetId),
    regions: (mv.regions ?? []).map((r) => ({
      ...r,
      imageAssetIds: (r.imageAssetIds ?? []).map(remapId).filter(Boolean) as string[],
      takes: (r.takes ?? []).map((t) => ({ ...t, assetId: remapId(t.assetId) })),
    })),
  }));
  if (proj.imageStudio) {
    proj.imageStudio = {
      history: (proj.imageStudio.history ?? []).map((rec) => ({
        ...rec,
        assetIds: (rec.assetIds ?? []).map(remapId).filter(Boolean) as string[],
        inputAssetIds: (rec.inputAssetIds ?? []).map(remapId).filter(Boolean) as string[],
      })),
    };
  }
  const missingAssetIds: string[] = [];
  if (historical.length || mapping) {
    proj.packageArchive = { schemaVersion: 1, scope: "archive-only", originProjectId: mapping ? raw.packageArchive!.originProjectId : raw.id, assets: historical.map(sourceAssetId => {
      const previous = mapping?.get(sourceAssetId), physicalId = mapping ? previous?.status === "available" ? previous.localAssetId : undefined : sourceAssetId;
      const entries = physicalId ? pack.manifest.assets.filter(a => a.assetId === physicalId) : [], entry = entries.length === 1 ? entries[0] : undefined, localAssetId = entry && relToId.get(entry.rel);
      if (!localAssetId || previous?.contentHash && previous.contentHash !== entry?.hash) { missingAssetIds.push(sourceAssetId); return { sourceAssetId, status: "missing" }; }
      return { sourceAssetId, localAssetId, ...(entry?.hash ? { contentHash: entry.hash } : {}), status: "available" };
    }) };
    if (missingAssetIds.length) proj.name += `（归档缺失${missingAssetIds.length}项）`;
  }

  // ③ 模板缺失报告 + 包内快照补回（§16.3：缺失模板映射）
  const haveTpl = new Set(useComfy.getState().templates.map((t) => t.id));
  const missingTemplates = (pack.manifest.templateIds ?? []).filter((id) => !haveTpl.has(id));
  let restored = 0;
  if (pack.templatesJson && missingTemplates.length) {
    try {
      const tpls = JSON.parse(pack.templatesJson) as Array<{ id: string }>;
      for (const t of tpls) {
        if (!missingTemplates.includes(t.id)) continue;
        useComfy.getState().upsert(t as never);
        restored++;
      }
    } catch {
      // 模板快照损坏：只出报告
    }
  }

  // ④ 落库（新项目，不覆盖原项目；nodeId/boardId 留空 = 未挂到画布节点）
  const withNode: DirectorProject = { ...proj, nodeId: "", boardId: "" };
  await flushAssets();
  useDirector.getState().addImportedProject(withNode);
  await flushDirectorProjects();
  return {
    dir: pack.dir,
    assetCopied: copied,
    assetReused: reused,
    missingTemplates: restored ? [] : missingTemplates,
    importedProject: withNode,
    ...(missingAssetIds.length ? { missingAssetIds } : {}),
  };
}
