import { editableWorkflowCopy } from "../../core/comfySync/catalog";
/**
 * ComfyUI 模板导入/导出工具 — 模板管理器与设置页共用
 *  - 识别三种 JSON：原始 API 工作流 / 单个模板 / 模板包（数组或 {momoComfyTemplates, templates}）
 *  - 原始工作流可自动暴露常用参数直接成模板（批量导入用）
 *  - 导出走 Tauri 保存对话框，浏览器预览退回 a[download]
 */
import type { ComfyExposedParam, ComfyTemplate, ComfyVariant, ComfyWfNode } from "../../core/types";
import { guessOutputNode, isApiWorkflow, listWorkflowInputs, fetchObjectInfo, normalizeHost, type WfInputInfo } from "../../core/services/comfy";
import { comfyWidgetMeta, type ComfyWidgetMeta } from "../../core/comfyWidgetMeta";
import { xfetch } from "../../core/services/http";
import { isFrontendWorkflow, convertFrontendWorkflow, convertApiToFrontend } from "./frontendConvert";
import { layoutForComfy } from "./wfGraph";
import { useComfy } from "../../core/stores/comfyStore";
import { useSettings } from "../../core/stores/settingsStore";
import { toast } from "../../core/stores/uiStore";
import { openExternal } from "../../core/external";
import { errMsg, isTauri, uid } from "../../core/utils";

export type ExposeMap = Record<string, { label: string; kind: ComfyExposedParam["kind"] }>;

/** 自动暴露最常用的参数：提示词文本 / 种子 / LoadImage */
export function autoExposeMap(inputs: WfInputInfo[]): ExposeMap {
  const map: ExposeMap = {};
  for (const i of inputs) {
    const key = `${i.nodeId}.${i.input}`;
    const label = `${i.nodeTitle} · ${i.input}`;
    if (i.classType === "CLIPTextEncode" && i.input === "text") map[key] = { label, kind: "text" };
    // Primitive 多行文本（MiniMax H3 REF2VA 的提示词入口）
    else if (i.classType === "PrimitiveStringMultiline" && i.input === "value") map[key] = { label, kind: "text" };
    // 自定义节点的提示词输入（MiniMax H3 FL2VA 子图展开后的 MiniMaxH3ImageToVideo.prompt 等）
    else if (i.input === "prompt" && typeof i.value === "string") map[key] = { label, kind: "text" };
    // LoRA 模型和倍率成对暴露，避免只看见文件名却无法降低强度作兼容性对照。
    else if (/lora.*loader/i.test(i.classType) && i.input === "lora_name") map[key] = { label, kind: "text" };
    else if (/lora.*loader/i.test(i.classType) && /^(?:strength_model|strength_clip)$/.test(i.input)) map[key] = { label, kind: "number" };
    else if (i.kind === "seed") map[key] = { label, kind: "seed" };
    else if (i.kind === "image") map[key] = { label, kind: "image" };
  }
  return map;
}

/** 暴露表 → 参数列表；控件元数据随模板保存，离线仅复用同一类型输入的缓存。 */
export function paramsFromExpose(
  workflow: Record<string, ComfyWfNode>,
  expose: ExposeMap,
  objectInfo?: Record<string, any> | null,
  existingParams: ComfyExposedParam[] = [],
): ComfyExposedParam[] {
  const params: ComfyExposedParam[] = [];
  for (const i of listWorkflowInputs(workflow)) {
    const key = `${i.nodeId}.${i.input}`;
    const ex = expose[key];
    if (!ex) continue;
    const previous = existingParams.find((p) => p.key === key && p.input === i.input && p.classType === i.classType);
    const savedMeta: ComfyWidgetMeta | undefined = previous ? {
      options: previous.options, displayName: previous.displayName, tooltip: previous.tooltip,
      min: previous.min, max: previous.max, step: previous.step, widget: previous.widget, multiline: previous.multiline,
    } : undefined;
    const meta = comfyWidgetMeta(objectInfo, i.classType, i.input) ?? savedMeta;
    const generatedLabel = `${i.nodeTitle} · ${i.input}`;
    const label = !ex.label || ex.label === generatedLabel ? `${i.nodeTitle} · ${meta?.displayName || i.input}` : ex.label;
    params.push({
      key,
      nodeId: i.nodeId,
      input: i.input,
      label,
      classType: i.classType,
      kind: meta?.options?.length && (ex.kind === "text" || ex.kind === "number") ? "text" : ex.kind,
      value: i.value as string | number | boolean,
      ...meta,
    });
  }
  return params;
}

/** 给没有坐标的节点补 ComfyUI 尺寸的自动布局 pos/size（已有坐标的保留——位置始终跟随最后一次编辑） */
export function applyComfyLayout(
  wf: Record<string, ComfyWfNode>,
  objectInfo?: Record<string, any> | null,
): Record<string, ComfyWfNode> {
  const layout = layoutForComfy(wf, objectInfo);
  const out: Record<string, ComfyWfNode> = {};
  for (const [id, n] of Object.entries(wf)) {
    out[id] = { ...n, pos: n.pos ?? [layout.pos[id]?.x ?? 0, layout.pos[id]?.y ?? 0], size: n.size ?? layout.size[id] };
  }
  return out;
}

/** 原始 API 工作流 → 自动暴露参数的完整模板（批量导入时免手工勾选）；API 格式本身无坐标，用真实尺寸布局估一份存上 */
export function autoTemplate(workflow: Record<string, ComfyWfNode>, name: string, objectInfo?: Record<string, any> | null): ComfyTemplate {
  return {
    id: uid(8),
    name,
    workflow,
    params: paramsFromExpose(workflow, autoExposeMap(listWorkflowInputs(workflow)), objectInfo),
    outputNodeId: guessOutputNode(workflow),
    createdAt: Date.now(),
  };
}

/* eslint-disable @typescript-eslint/no-explicit-any */
const looksTemplate = (t: any): boolean =>
  !!t && typeof t === "object" && typeof t.name === "string" && isApiWorkflow(t.workflow);

/**
 * 从任意 JSON 里解析出模板列表：
 * 模板包 {momoComfyTemplates, templates:[…]} / 模板数组 / 单个模板对象；都不是则返回 null
 */
export function templatesFromJson(json: unknown): ComfyTemplate[] | null {
  const j = json as any;
  const arr: unknown[] | null = Array.isArray(j)
    ? j
    : Array.isArray(j?.templates)
      ? j.templates
      : looksTemplate(j)
        ? [j]
        : null;
  if (!arr) return null;
  const out: ComfyTemplate[] = [];
  for (const raw of arr) {
    const t = raw as any;
    if (!looksTemplate(t)) continue;
    out.push({
      id: typeof t.id === "string" && t.id ? t.id : uid(8),
      name: t.name,
      workflow: t.workflow,
      params: Array.isArray(t.params) ? (t.params as ComfyExposedParam[]) : [],
      outputNodeId: typeof t.outputNodeId === "string" ? t.outputNodeId : undefined,
      createdAt: typeof t.createdAt === "number" ? t.createdAt : Date.now(),
      // v2 新增：保留 variants（导入后由 comfyStore.init 的 normalizeTemplate 兜底补 default 分支）
      variants: Array.isArray(t.variants) ? (t.variants as ComfyVariant[]) : undefined,
    });
  }
  return out.length ? out : null;
}

/** 模板列表 → 可再导入的模板包 JSON 文本（v2：含子工作流分支） */
export function packTemplates(tpls: ComfyTemplate[]): string {
  return JSON.stringify({ momoComfyTemplates: 2, exportedAt: new Date().toISOString(), templates: tpls }, null, 2);
}

/**
 * 批量导入模板文件：每个文件可以是原始 API 工作流（自动暴露常用参数直接成模板）、
 * 前端格式工作流（nodes/links/definitions，需 ComfyUI 在线辅助转换）、单个模板或模板包；
 * 返回成功数与失败明细
 */
export async function importTemplateFilesAuto(files: Iterable<File>): Promise<{ saved: number; errs: string[] }> {
  let saved = 0;
  const errs: string[] = [];
  const upsert = useComfy.getState().upsert;
  for (const f of Array.from(files)) {
    try {
      const json: unknown = JSON.parse(await f.text());
      if (isApiWorkflow(json)) {
        // API 格式本身无坐标：用真实尺寸布局估一份 pos/size 存上，推回 ComfyUI 时不再全部挤左
        upsert(autoTemplate(applyComfyLayout(json), f.name.replace(/\.json$/i, "")));
        saved++;
        continue;
      }
      // 前端格式（graph JSON）：需 ComfyUI 在线（/object_info 提供 widget 名序），支持一层子图展开
      if (isFrontendWorkflow(json)) {
        const host = useSettings.getState().settings.comfy.host;
        const info = host ? await fetchObjectInfo(host) : null;
        if (!info) throw new Error("导入前端格式工作流需要 ComfyUI 在线（用于读取节点定义），请先启动 ComfyUI 并在设置里配置地址");
        const { workflow, warnings } = convertFrontendWorkflow(json, info);
        // 转换已保留节点坐标（含子图展开的内部节点），applyComfyLayout 只兜底缺坐标的
        upsert(autoTemplate(applyComfyLayout(workflow, info), f.name.replace(/\.json$/i, ""), info));
        saved++;
        for (const w of warnings) errs.push(`${f.name}：⚠️ ${w}`);
        continue;
      }
      const tpls = templatesFromJson(json);
      if (!tpls) throw new Error("不是 API 格式工作流，也不是 momo 模板/模板包");
      for (const t of tpls) upsert(t.workflowId ? editableWorkflowCopy(t, uid(8), t.name) : t);
      saved += tpls.length;
    } catch (e) {
      errs.push(`${f.name}：${errMsg(e)}`);
    }
  }
  return { saved, errs };
}

/** 按文件扩展名推断保存对话框过滤器名 + MIME */
function fileFilter(filename: string): { filterName: string; ext: string; mime: string } {
  const ext = filename.match(/\.(\w+)$/)?.[1]?.toLowerCase() ?? "json";
  const map: Record<string, { filterName: string; mime: string }> = {
    json: { filterName: "JSON", mime: "application/json" },
    xml: { filterName: "XML", mime: "application/xml" },
    srt: { filterName: "SRT 字幕", mime: "application/x-subrip" },
    csv: { filterName: "CSV 表格", mime: "text/csv" },
    md: { filterName: "Markdown", mime: "text/markdown" },
    txt: { filterName: "文本", mime: "text/plain" },
  };
  const m = map[ext] ?? { filterName: "文本", mime: "text/plain" };
  return { filterName: m.filterName, ext, mime: m.mime };
}

/** 保存文本到本地文件（Tauri 保存对话框 / 浏览器下载） */
export async function saveTextFile(filename: string, text: string): Promise<boolean> {
  const { filterName, ext, mime } = fileFilter(filename);
  if (isTauri) {
    const { save } = await import("@tauri-apps/plugin-dialog");
    const path = await save({ defaultPath: filename, filters: [{ name: filterName, extensions: [ext] }] });
    if (!path) return false;
    const { writeTextFile } = await import("@tauri-apps/plugin-fs");
    await writeTextFile(path, text);
    return true;
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: mime }));
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
  return true;
}

/* ---------------- ComfyUI 往返编辑：模板 ⇄ ComfyUI 画布（一键 + 自动同步） ---------------- */

/** 模板名 → ComfyUI 工作流目录里的文件名（去掉路径非法字符） */
export function comfyEditFilename(name: string): string {
  return `MOMO_${name.replace(/[\\/:*?"<>|]/g, "_")}.json`;
}

/** 工作流目录（设置 comfy.workflowDir）里该模板的完整路径；没配目录返回 null */
function comfyEditPath(tplName: string): string | null {
  const dir = useSettings.getState().settings.comfy.workflowDir?.trim();
  if (!dir) return null;
  return `${dir.replace(/[\\/]+$/, "")}\\${comfyEditFilename(tplName)}`;
}

/** ComfyUI userdata 接口 URL：相对路径整体 encodeURIComponent（斜杠必须编码成 %2F 才能命中路由） */
function comfyUserdataUrl(host: string, relPath: string): string {
  return `${normalizeHost(host)}/userdata/${encodeURIComponent(relPath)}`;
}

/** 经 ComfyUI userdata 接口把前端格式工作流写进工作流库。 */
async function pushWorkflowToComfy(host: string, relPath: string, text: string): Promise<boolean> {
  const r = await xfetch(`${comfyUserdataUrl(host, relPath)}?overwrite=false&full_info=false`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: text,
  });
  if (r.status === 409) return false;
  if (!r.ok) throw new Error(`ComfyUI 拒绝了写入（HTTP ${r.status}）`);
  return true;
}

/** 编辑入口只把 404 当成新文件，其他读取失败不能冒险覆盖 ComfyUI 里的修改。 */
async function readWorkflowForEdit(host: string, relPath: string): Promise<string | null> {
  const r = await xfetch(`${comfyUserdataUrl(host, relPath)}?t=${Date.now()}`, { cache: "no-store" });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`读取 ComfyUI 工作流失败（HTTP ${r.status}）`);
  return await r.text();
}

/** 已安装的桥可能还是旧版；只有支持按 URL 打开并绑定保存路径时才宣称一键打开。 */
async function canOpenSavedWorkflow(host: string): Promise<boolean> {
  try {
    const r = await xfetch(`${normalizeHost(host)}/extensions/momo_sync_bridge/momo_bridge.js?t=${Date.now()}`, { cache: "no-store" }, { timeoutMs: 5000 });
    return r.ok && (await r.text()).includes("MOMO_BOUND_OPEN_V2");
  } catch {
    return false;
  }
}

/** 经 userdata 接口读回工作流文本；接口不可用/文件不存在返回 null */
async function pullWorkflowText(host: string, relPath: string): Promise<string | null> {
  try {
    const r = await xfetch(`${comfyUserdataUrl(host, relPath)}?t=${Date.now()}`, { cache: "no-store" });
    if (!r.ok) return null;
    return await r.text();
  } catch {
    return null;
  }
}

/**
 * 读回 ComfyUI 里保存过的工作流文件（前端格式或 API 格式都认），转换并合并回模板：
 * 保留 id/名称/创建时间/分支；暴露参数只留仍存在的节点输入；输出节点丢失时重新猜。
 * 优先走 ComfyUI userdata 接口；没配地址再走本地目录 / 文件选择框。
 */
export async function syncFromComfyEditor(tpl: ComfyTemplate): Promise<{ merged: ComfyTemplate; droppedParams: number; warnings: string[] }> {
  const host = useSettings.getState().settings.comfy.host;
  if (host) {
    const text = await pullWorkflowText(host, `workflows/${comfyEditFilename(tpl.name)}`);
    if (text !== null) return mergeWorkflowText(tpl, text);
  }
  if (!isTauri) throw new Error("浏览器预览模式：请到桌面应用中使用 ComfyUI 往返编辑");
  const dirPath = comfyEditPath(tpl.name);
  let text: string | null = null;
  if (!host && dirPath) {
    const { exists, readTextFile } = await import("@tauri-apps/plugin-fs");
    if (await exists(dirPath)) text = await readTextFile(dirPath);
  }
  if (text === null) {
    const { open } = await import("@tauri-apps/plugin-dialog");
    const picked = await open({
      multiple: false,
      title: `选择「${tpl.name}」在 ComfyUI 保存或导出的工作流 JSON（可用其他文件名）`,
      filters: [{ name: "JSON 工作流", extensions: ["json"] }],
      defaultPath: dirPath?.replace(/[\\/][^\\/]+$/, "") || undefined,
    });
    if (!picked || typeof picked !== "string") throw new Error("已取消");
    const { readTextFile } = await import("@tauri-apps/plugin-fs");
    text = await readTextFile(picked);
  }
  return mergeWorkflowText(tpl, text);
}

/** 工作流 JSON 文本（前端格式或 API 格式）→ 转换并合并回模板 */
async function mergeWorkflowText(tpl: ComfyTemplate, text: string): Promise<{ merged: ComfyTemplate; droppedParams: number; warnings: string[] }> {
  const json: unknown = JSON.parse(text);
  let workflow: Record<string, ComfyWfNode>;
  let warnings: string[] = [];
  const host = useSettings.getState().settings.comfy.host;
  const info = host ? await fetchObjectInfo(host) : null;
  if (isApiWorkflow(json)) {
    workflow = json;
  } else if (isFrontendWorkflow(json)) {
    // ComfyUI 界面 Ctrl+S 保存的是前端格式：转换需要 ComfyUI 在线（/object_info 提供 widget 名序）
    if (!info) throw new Error("ComfyUI 界面保存的是前端格式，转换需要 ComfyUI 在线，请先启动 ComfyUI");
    const r = convertFrontendWorkflow(json, info);
    workflow = r.workflow;
    warnings = r.warnings;
  } else {
    throw new Error("文件既不是 API 格式工作流，也不是 ComfyUI 前端格式（nodes/links）");
  }
  // 位置回写/跟随：前端格式转换已把 ComfyUI 里编辑后的 pos/size 写进节点（含子图展开前缀 id）；
  // 缺坐标的节点（API 格式合并 / 新增节点）沿用模板旧坐标，都没有就留给下次推送时布局兜底
  for (const [id, n] of Object.entries(workflow)) {
    const old = tpl.workflow[id];
    if (!n.pos && old?.pos) n.pos = old.pos;
    if (!n.size && old?.size) n.size = old.size;
  }
  const keptParams = tpl.params.filter((p) => {
    const n = workflow[p.nodeId];
    return !!n && p.input in (n.inputs ?? {});
  });
  const expose = Object.fromEntries(keptParams.map((p) => [p.key, { label: p.label, kind: p.kind }]));
  const params = paramsFromExpose(workflow, expose, info, keptParams);
  const outputNodeId = tpl.outputNodeId && workflow[tpl.outputNodeId] ? tpl.outputNodeId : guessOutputNode(workflow);
  return { merged: { ...tpl, workflow, params, outputNodeId }, droppedParams: tpl.params.length - params.length, warnings };
}

/* —— 自动往返会话：推送到 ComfyUI 工作流库 → 打开 ComfyUI → 轮询，Ctrl+S 后自动同步回模板 —— */

type TripSession = { timer: number; last: string; errShown: boolean; http?: { host: string; relPath: string }; file?: string };
/** 模板 id → 监听会话（组件外存活：用户切走模板管理弹窗也继续监听） */
const tripSessions = new Map<string, TripSession>();

export function isTripWatching(tplId: string): boolean {
  return tripSessions.has(tplId);
}

/** 停止监听（ComfyUI 工作流库里的文件保留，不影响） */
export function stopTripWatch(tplId: string): void {
  const s = tripSessions.get(tplId);
  if (!s) return;
  clearInterval(s.timer);
  tripSessions.delete(tplId);
}

/**
 * 一键往返编辑：已有 ComfyUI 文件先收回，避免重复点击把尚未同步的修改覆盖；
 * 首次才推送。新版同步桥已加载时用定向 URL 打开新标签，避免旧标签抢走请求。
 */
export async function startComfyRoundTrip(tpl: ComfyTemplate): Promise<{ filename: string; autoOpen: boolean; resumed: boolean }> {
  if (!isTauri) throw new Error("往返编辑需要在桌面应用里使用");
  const host = useSettings.getState().settings.comfy.host;
  if (!host) throw new Error("请先在设置 → ComfyUI 配置服务地址并启动 ComfyUI，才能一键打开并收回工作流");
  const filename = comfyEditFilename(tpl.name);
  const relPath = `workflows/${filename}`;
  let text = await readWorkflowForEdit(host, relPath);
  let resumed = text !== null;
  if (text !== null) {
    // 同一模板再次编辑时以 ComfyUI 已保存的文件为准，保留新加的节点。
    const merged = await mergeWorkflowText(tpl, text);
    useComfy.getState().upsert(merged.merged);
  } else {
    // ComfyUI 工作流库只认前端格式（nodes/links）：API 格式点开是空白画布。
    const info = await fetchObjectInfo(host);
    if (!info) throw new Error("需要 ComfyUI 在线（读取节点定义做格式转换）——请确认 ComfyUI 已启动、设置里的服务地址正确");
    text = JSON.stringify(convertApiToFrontend(tpl.workflow, info, { spacing: "comfy", savedPos: true }));
    try {
      const created = await pushWorkflowToComfy(host, relPath, text);
      if (!created) resumed = true; // 读取和写入之间出现了同名文件，也必须保留它。
    } catch (e) {
      throw new Error(
        `无法写入 ComfyUI 工作流库（${errMsg(e)}）——请确认 ComfyUI 已启动、设置里的服务地址正确（当前 ${host}）`,
      );
    }
    const saved = await readWorkflowForEdit(host, relPath);
    if (saved === null) throw new Error("ComfyUI 已接收上传请求，但回读不到工作流；请检查服务地址和工作流库状态");
    text = saved;
    if (resumed) {
      const merged = await mergeWorkflowText(tpl, saved);
      useComfy.getState().upsert(merged.merged);
    }
  }
  const session: TripSession = { timer: 0, last: text, errShown: false, http: { host, relPath } };
  stopTripWatch(tpl.id);
  session.timer = window.setInterval(() => void pollTrip(tpl.id), 2000);
  tripSessions.set(tpl.id, session);
  const autoOpen = await canOpenSavedWorkflow(host);
  const url = autoOpen ? new URL(normalizeHost(host)) : null;
  url?.searchParams.set("momoWorkflow", relPath);
  await openExternal(url?.href ?? normalizeHost(host));
  return { filename, autoOpen, resumed };
}

/** 轮询一次：文件内容变了就转换合并回模板（解析失败只提示一次、下轮重试） */
async function pollTrip(tplId: string): Promise<void> {
  const session = tripSessions.get(tplId);
  if (!session) return;
  const cur = useComfy.getState().templates.find((t) => t.id === tplId);
  if (!cur) return stopTripWatch(tplId);
  let text: string | null = null;
  if (session.http) text = await pullWorkflowText(session.http.host, session.http.relPath);
  else if (session.file) {
    try {
      const { exists, readTextFile } = await import("@tauri-apps/plugin-fs");
      if (await exists(session.file)) text = await readTextFile(session.file);
    } catch {
      /* ComfyUI 保存瞬间可能读到半截，下一轮再看 */
    }
  }
  if (text === null || text === session.last) return;
  try {
    const r = await mergeWorkflowText(cur, text);
    session.last = text;
    session.errShown = false;
    useComfy.getState().upsert(r.merged);
    toast(
      `「${cur.name}」已从 ComfyUI 自动同步（${Object.keys(r.merged.workflow).length} 节点${r.droppedParams ? `，剔除 ${r.droppedParams} 个失效参数` : ""}）${r.warnings.length ? `；⚠️ ${r.warnings[0]}` : ""}`,
      "ok",
    );
  } catch (e) {
    if (!session.errShown) {
      session.errShown = true;
      toast(`自动同步失败（继续监听，保存完整后会重试）：${errMsg(e)}`, "err");
    }
  }
}
