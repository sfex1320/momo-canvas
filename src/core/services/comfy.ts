import { normalizeAgentComfyTextInputs } from '../agentRuntime/mediaPromptExecution';
import { isComfyDisplayOnlyNode } from "../comfyFrontendKinds";
import { prepareQwenImageInputs, syncQwenImageMode } from "../comfyQwenInputs";
import { randomComfySeed, comfySubmitError } from "./comfyValidation";
/**
 * ComfyUI 服务 — HTTP REST 直连
 *  探活 /system_stats · 提交 /prompt · 轮询 /history/{id} · 取图 /view · 传图 /upload/image
 *  进度：/ws WebSocket 实时节点级进度（连不上时静默退回轮询文案）
 */
import type { ComfyExposedParam, ComfyParamKind, ComfyTemplate, ComfyVariant, ComfyWfNode, ComfyImageOutput, ComfyTextSource, AgentProviderJob } from "../types";
import { xfetch, trimBase, readErrorBody } from "./http";
import { toDataUrl, uid } from "../utils";
import { zhNode } from "../../modules/comfy/wfGraph";
import { comfyWidgetMeta } from "../comfyWidgetMeta";
import { downloadComfyImage, downloadComfyVideo, readLocalComfyImage, readLocalComfyVideo, comfyOutputSegments, localComfyHost, comfyFileFromView, type ComfyOutputFile } from "../comfyOutput";
import { analyzeTextInputs, COMFY_SLOT_NONE, type UpstreamTextPart } from "../comfyInputMap";
import { fetchBytes } from "./assetFiles";
import {rasterizeImageBytes} from '../imagePixels';
import { imageDims } from "../imageInfo";
import { assertVosr2LocalHost, assertVosr2OutputSize, VOSR2_DEFAULT_UPSCALE, VOSR2_IMAGE_PARAM, VOSR2_TEMPLATE_ID, VOSR2_UPSCALE_PARAM } from "../comfyVosr2";

export function normalizeHost(host: string): string {
  let h = host.trim();
  if (!h) return "";
  if (!/^https?:\/\//i.test(h)) h = `http://${h}`;
  return trimBase(h);
}

/** 重读原结果引用；本机服务不可用时由原生端口安全读取已有文件，不提交。 */
export async function recoverComfyImageUrl(host:string,src:string,roots:string[]=[],signal?:AbortSignal,preferLocal=false,onLocalRecovery?:()=>void):Promise<string> {
  const base=normalizeHost(host),file=comfyFileFromView(src,base);
  if(!file)throw Error("此图片不是当前 ComfyUI 的已生成结果");
  return downloadComfyImage(downloadSignal=>toDataUrl(src,(input,init)=>xfetch(input as string,{...init,signal:downloadSignal,cache:'no-store'},{timeoutMs:300000,byteSafeResponseHeaders:true}),"image"),localComfyHost(base)?localSignal=>readLocalComfyImage(base,file,roots,localSignal):undefined,signal,300000,onLocalRecovery,preferLocal);
}

export async function pingComfy(host: string): Promise<{ ok: boolean; info?: string; err?: string }> {
  try {
    const resp = await xfetch(`${normalizeHost(host)}/system_stats`, {}, { timeoutMs: 5000 });
    if (!resp.ok) return { ok: false, err: `HTTP ${resp.status}` };
    const j = await resp.json();
    if (!j.system || !Array.isArray(j.devices)) return {ok:false,err:"该地址未返回 ComfyUI 服务信息"};
    const dev = j.devices?.[0];
    return { ok: true, info: dev ? `${dev.name ?? ""}`.trim() : "已连接" };
  } catch (e) {
    // 把底层真实原因带出去（权限拦截 / 拒绝连接 / 超时……），别只说"连不上"
    return { ok: false, err: e instanceof Error ? e.message : String(e) };
  }
}

/** 采样 ComfyUI 空闲显存/内存（/system_stats，多卡显存求和）；读不到返回 null，不阻塞清理流程 */
async function sampleFree(host: string): Promise<{ vram: number; ram: number } | null> {
  try {
    const r = await xfetch(`${normalizeHost(host)}/system_stats`, { method: "GET" });
    if (!r.ok) return null;
    const j = (await r.json()) as { system?: { ram_free?: number }; devices?: { vram_free?: number }[] };
    if (!j?.system || !Array.isArray(j.devices)) return null;
    return { vram: j.devices.reduce((n, d) => n + (d.vram_free ?? 0), 0), ram: j.system.ram_free ?? 0 };
  } catch {
    return null;
  }
}

/** 清理结果文案：有采样数据带释放量，没有就一句话 */
export function freeResultText(r: Awaited<ReturnType<typeof freeComfyMemory>>): string {
  if (!r.ok) return `清理失败${r.err ? `：${r.err}` : ""}`;
  const parts: string[] = [];
  if (r.vramFreedMB !== undefined) parts.push(`显存 ${(r.vramFreedMB / 1024).toFixed(1)} GB`);
  if (r.ramFreedMB !== undefined) parts.push(`内存 ${(r.ramFreedMB / 1024).toFixed(1)} GB`);
  return parts.length ? `已释放 ${parts.join(" · ")} ✓` : "已清理 ComfyUI 显存与内存 ✓";
}

/** 清理 ComfyUI 显存与内存：卸载模型 + 释放缓存（/free 的 unload_models + free_memory 双参数），
 *  前后各采样一次 /system_stats 报告释放量（采样失败不影响清理结果）；大工作流连跑多段时防显存堆积，代价是下次运行重新加载模型 */
export async function freeComfyMemory(
  host: string,
): Promise<{ ok: boolean; err?: string; vramFreedMB?: number; ramFreedMB?: number }> {
  if (!normalizeHost(host)) return { ok: false, err: "未配置 ComfyUI 地址" };
  const before = await sampleFree(host);
  try {
    const resp = await xfetch(`${normalizeHost(host)}/free`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ unload_models: true, free_memory: true }),
    });
    if (!resp.ok) return { ok: false, err: `HTTP ${resp.status}: ${await readErrorBody(resp)}` };
    // 内存归还给系统有延迟，稍等再采样
    await new Promise((res) => setTimeout(res, 400));
    const after = await sampleFree(host);
    if (!before || !after) return { ok: true };
    return {
      ok: true,
      vramFreedMB: Math.max(0, Math.round((after.vram - before.vram) / 1048576)),
      ramFreedMB: Math.max(0, Math.round((after.ram - before.ram) / 1048576)),
    };
  } catch (e) {
    return { ok: false, err: e instanceof Error ? e.message : String(e) };
  }
}

/** 强制停止 ComfyUI：中断当前执行（/interrupt）+ 清空排队任务（/queue clear，防止中断后下一个立刻顶上）。
 *  导演台「停止」按钮用；尽力而为，失败只返回 err 不抛异常 */
export async function interruptComfy(host: string): Promise<{ ok: boolean; err?: string }> {
  if (!normalizeHost(host)) return { ok: false, err: "未配置 ComfyUI 地址" };
  try {
    const resp = await xfetch(`${normalizeHost(host)}/interrupt`, { method: "POST" });
    if (!resp.ok) return { ok: false, err: `HTTP ${resp.status}: ${await readErrorBody(resp)}` };
    await xfetch(`${normalizeHost(host)}/queue`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ clear: true }),
    }).catch(() => {});
    return { ok: true };
  } catch (e) {
    return { ok: false, err: e instanceof Error ? e.message : String(e) };
  }
}

/* ---------------- 工作流解析 ---------------- */

export function isApiWorkflow(json: unknown): json is Record<string, ComfyWfNode> {
  if (!json || typeof json !== "object" || Array.isArray(json)) return false;
  const entries = Object.entries(json as Record<string, unknown>);
  if (!entries.length) return false;
  return entries.every(
    ([, v]) => !!v && typeof v === "object" && typeof (v as any).class_type === "string" && typeof (v as any).inputs === "object",
  );
}

const isConnection = (v: unknown): v is [string, number] =>
  Array.isArray(v) && v.length === 2 && typeof v[0] === "string";

export const isImageLoaderClass = (ct: string) => /loadimage/i.test(ct);

/** imageSlotMap 的哨兵值：明确「这个入口不喂图」（区别于 undefined = 走默认顺序分配）；定义在纯模块 comfyInputMap */
export { COMFY_SLOT_NONE };
export const isOutputClass = (ct: string) => /saveimage|previewimage|save|preview/i.test(ct);

function guessKind(node: ComfyWfNode, input: string, value: unknown): ComfyParamKind {
  const name = input.toLowerCase();
  if (isImageLoaderClass(node.class_type) && name === "image") return "image";
  if (name.includes("seed")) return "seed";
  if (typeof value === "boolean") return "toggle";
  if (typeof value === "number") return "number";
  return "text";
}

/* ---------------- 能力识别 / 忽略节点 ---------------- */

export type WfTextEntry = { nodeId: string; input: string; negative: boolean };

export type WfCaps = {
  /** 图片入口：LoadImage 类节点 id（数字序） */
  imageEntries: string[];
  /** 提示词入口：带文本控件的节点（negative = 被接到负面条件上） */
  textEntries: WfTextEntry[];
  /** 输出候选：保存/预览类节点 */
  outputs: string[];
};

/** 识别工作流的图片/提示词入口与输出候选 */
export function analyzeCaps(wf: Record<string, ComfyWfNode>): WfCaps {
  const ids = Object.keys(wf).sort((a, b) => Number(a) - Number(b) || a.localeCompare(b));
  const imageEntries = ids.filter((id) => isImageLoaderClass(wf[id].class_type));
  const outputs = ids.filter((id) => isOutputClass(wf[id].class_type));

  const negativeSet = new Set<string>();
  for (const n of Object.values(wf)) {
    for (const [input, v] of Object.entries(n.inputs ?? {})) {
      if (isConnection(v) && /negative/i.test(input)) negativeSet.add(v[0]);
    }
  }

  const textEntries: WfTextEntry[] = [];
  for (const id of ids) {
    const n = wf[id];
    for (const [input, v] of Object.entries(n.inputs ?? {})) {
      if (isConnection(v) || typeof v !== "string") continue;
      const looksText =
        (n.class_type === "CLIPTextEncode" && input === "text") ||
        (n.class_type === "PrimitiveStringMultiline" && input === "value") ||
        ["text", "prompt", "caption", "positive_prompt", "negative_prompt"].includes(input.toLowerCase());
      if (!looksText) continue;
      const negative =
        negativeSet.has(id) || /negative|负面/i.test(n._meta?.title ?? "") || /negative/i.test(input);
      textEntries.push({ nodeId: id, input, negative });
    }
  }
  textEntries.sort((a, b) => Number(a.negative) - Number(b.negative) || Number(a.nodeId) - Number(b.nodeId));
  return { imageEntries, textEntries, outputs };
}

/* ---------------- 能力识别 v3（结合 object_info + 拓扑，自动识别全部语义入口） ---------------- */

export type WfCapsV3 = WfCaps & {
  /** 视频入口：LoadVideo / VHS 类节点 id */
  videoEntries: string[];
  /** 音频入口：LoadAudio 类节点 id */
  audioEntries: string[];
  /** APP Mode / 子图声明（部分新版 ComfyUI 工作流自带） */
  appMode?: string;
  /** 子图声明：节点 id → 所属子图名 */
  subgraphMap?: Record<string, string>;
  /** 自动推断的语义槽（直接可用于 ComfyVariant.slots） */
  autoSlots?: Array<{ semantic: string; media: string; nodeId: string; input: string; label: string; required: boolean }>;
};

/** 音频加载器类名匹配（LoadAudio / AudioLoad 等） */
export const isAudioLoaderClass = (ct: string) => /loadaudio|audioload/i.test(ct);

/**
 * 能力识别 v3（方案 §阶段0）：优先读取 APP Mode / 子图声明，
 * 再结合节点类型与拓扑自动识别图片、视频、音频、正/负提示词、首尾帧、多参考和主/辅助输出，
 * 并把识别结果映射成可直接使用的语义槽。
 *
 * @param wf 工作流
 * @param objectInfo 可选：ComfyUI /object_info 返回（有则用输入类型精确判定 media）
 */
export function analyzeCapsV3(
  wf: Record<string, ComfyWfNode>,
  objectInfo?: Record<string, any> | null,
): WfCapsV3 {
  const ids = Object.keys(wf).sort((a, b) => Number(a) - Number(b) || a.localeCompare(b));
  const base = analyzeCaps(wf);

  // 1. 读取 APP Mode / 子图声明（部分工作流的根节点或 extra 字段里有）
  let appMode: string | undefined;
  const subgraphMap: Record<string, string> = {};
  for (const [id, node] of Object.entries(wf)) {
    // APP Mode 声明（部分工作流的 _meta 或 inputs 里带 app_mode）
    const am = (node as any)?._meta?.app_mode ?? (node as any)?.inputs?.app_mode;
    if (typeof am === "string" && !appMode) appMode = am;
    // 子图声明（_meta.subgraph 或 inputs.subgraph_name）
    const sg = (node as any)?._meta?.subgraph ?? (node as any)?.inputs?.subgraph_name;
    if (typeof sg === "string") subgraphMap[id] = sg;
  }

  // 2. 视频 / 音频入口
  const videoEntries = ids.filter((id) => isVideoLoaderClass(wf[id].class_type));
  const audioEntries = ids.filter((id) => isAudioLoaderClass(wf[id].class_type));

  // 3. 自动推断语义槽：把识别出的入口映射成首帧/尾帧/参考图/参考视频/参考音频/提示词
  const autoSlots: WfCapsV3["autoSlots"] = [];
  // 提示词（正面）
  const posText = base.textEntries.find((t) => !t.negative);
  if (posText) autoSlots.push({ semantic: "prompt", media: "text", nodeId: posText.nodeId, input: posText.input, label: "正面提示词", required: true });
  // 提示词（负面）
  const negText = base.textEntries.find((t) => t.negative);
  if (negText) autoSlots.push({ semantic: "negativePrompt", media: "text", nodeId: negText.nodeId, input: negText.input, label: "负面提示词", required: false });
  // 图片入口 → 首帧 / 尾帧 / 参考图（按节点 id 排序，前两个映射为首尾帧，其余为参考图）
  base.imageEntries.forEach((nid, i) => {
    if (i === 0) {
      autoSlots.push({ semantic: "firstFrame", media: "image", nodeId: nid, input: "image", label: "首帧", required: false });
    } else if (i === 1) {
      // 第二个图片入口：检查节点标题/输入名是否含 last/end → 尾帧，否则参考图
      const title = (wf[nid]._meta?.title ?? "").toLowerCase();
      const hasLast = /last|end|尾帧|末帧/.test(title) || /last_?frame|end_?frame/i.test(nid);
      autoSlots.push({
        semantic: hasLast ? "lastFrame" : "referenceImage",
        media: "image",
        nodeId: nid,
        input: "image",
        label: hasLast ? "尾帧" : `参考图 ${i}`,
        required: false,
      });
    } else {
      autoSlots.push({ semantic: "referenceImage", media: "image", nodeId: nid, input: "image", label: `参考图 ${i}`, required: false });
    }
  });
  // 视频入口 → 参考视频
  videoEntries.forEach((nid, i) => {
    autoSlots.push({ semantic: "referenceVideo", media: "video", nodeId: nid, input: "video", label: i === 0 ? "参考视频" : `参考视频 ${i + 1}`, required: false });
  });
  // 音频入口 → 参考音频
  audioEntries.forEach((nid, i) => {
    autoSlots.push({ semantic: "referenceAudio", media: "audio", nodeId: nid, input: "audio", label: i === 0 ? "参考音频" : `参考音频 ${i + 1}`, required: false });
  });

  // 4. 如果有 objectInfo，用输入类型精确修正 media（覆盖默认猜测）
  //    ComfyUI object_info 结构：{ [class_type]: { input: { required: {...}, optional: {...} } } }
  if (objectInfo) {
    for (const slot of autoSlots) {
      const oi = objectInfo[wf[slot.nodeId]?.class_type];
      if (!oi?.input) continue;
      // 输入定义在 required 或 optional 里，值为 [type, ...] 或 { type, ... }
      const inputDef = oi.input.required?.[slot.input] ?? oi.input.optional?.[slot.input];
      if (!inputDef) continue;
      const t = Array.isArray(inputDef) ? inputDef[0] : inputDef?.type;
      if (typeof t === "string") {
        if (/IMAGE/i.test(t)) slot.media = "image";
        else if (/VIDEO|VHS/i.test(t)) slot.media = "video";
        else if (/AUDIO/i.test(t)) slot.media = "audio";
        else if (/INT|FLOAT/i.test(t)) slot.media = "number";
        else if (/STRING/i.test(t)) slot.media = "text";
      }
    }
  }

  return {
    ...base,
    videoEntries,
    audioEntries,
    appMode,
    subgraphMap: Object.keys(subgraphMap).length ? subgraphMap : undefined,
    autoSlots,
  };
}

/** 有没有别的节点引用它（作为连线来源） */
export function hasDownstream(wf: Record<string, ComfyWfNode>, nodeId: string): boolean {
  return Object.values(wf).some((n) => Object.values(n.inputs ?? {}).some((v) => isConnection(v) && v[0] === nodeId));
}

/** 该节点第一个「连线输入」——跨接时下游改用这个来源 */
export function firstConnInput(node: ComfyWfNode): [string, number] | null {
  for (const v of Object.values(node.inputs ?? {})) if (isConnection(v)) return v;
  return null;
}

/** 能否安全忽略：末端节点随时可以；中间节点要有连线输入可跨接 */
export function canDisable(wf: Record<string, ComfyWfNode>, nodeId: string): { ok: boolean; why?: string } {
  if (!hasDownstream(wf, nodeId)) return { ok: true };
  if (firstConnInput(wf[nodeId])) return { ok: true, why: "中间节点：忽略后下游自动改接它的上游" };
  return { ok: false, why: "该节点被下游引用、又没有可跨接的上游输入，忽略会使工作流断链" };
}

/**
 * 「有则生效、无则连坐旁路」的通用剔除（素材入口级）：
 * marked 节点 + 只服务于它们的下游节点（所有输入都来自被剔除节点，如视频拆分器）整条移出工作流，
 * 消费端指向它们的链接一并摘除——REF2VA 的 ref_images/ref_videos/ref_audios 等都是可选输入，摘除即不启用。
 * 用途：模板内置的占位图/默认视音参考在没有真实素材时不参与计算（32GB 级显存顶爆的元凶）。
 */
export function pruneNodesWithServants(
  wf: Record<string, ComfyWfNode>,
  marked: Set<string>,
): Record<string, ComfyWfNode> {
  if (!marked.size) return wf;
  const all = new Set(marked);
  let changed = true;
  while (changed) {
    changed = false;
    for (const [id, n] of Object.entries(wf)) {
      if (all.has(id)) continue;
      const vals = Object.values(n.inputs ?? {});
      if (!vals.length) continue;
      if (vals.every((v) => Array.isArray(v) && all.has(String(v[0])))) {
        all.add(id);
        changed = true;
      }
    }
  }
  const out: Record<string, ComfyWfNode> = {};
  for (const [id, n] of Object.entries(wf)) {
    if (all.has(id)) continue;
    const inputs: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(n.inputs ?? {})) {
      if (Array.isArray(v) && all.has(String(v[0]))) continue;
      inputs[k] = v;
    }
    out[id] = { ...n, inputs };
  }
  return out;
}

/** 剔除被忽略的节点：引用它的输入改接其第一个上游（链式解析），无法跨接则删除该输入 */export function pruneDisabled(
  wf: Record<string, ComfyWfNode>,
  disabled: string[] | undefined,
): Record<string, ComfyWfNode> {
  const off = new Set((disabled ?? []).filter((id) => wf[id]));
  if (!off.size) return wf;
  // 每个被忽略节点的跨接来源（顺着链条找到第一个未被忽略的上游）
  const resolve = (id: string): [string, number] | null => {
    let cur: [string, number] | null = [id, 0];
    for (let i = 0; i < 20 && cur; i++) {
      if (!off.has(cur[0])) return cur;
      cur = firstConnInput(wf[cur[0]]);
    }
    return null;
  };
  const out: Record<string, ComfyWfNode> = {};
  for (const [id, node] of Object.entries(wf)) {
    if (off.has(id)) continue;
    const inputs: Record<string, unknown> = {};
    for (const [input, v] of Object.entries(node.inputs ?? {})) {
      if (isConnection(v) && off.has(v[0])) {
        const src = resolve(v[0]);
        if (src) inputs[input] = [src[0], src[1]];
        // 无法跨接 → 丢弃该输入，交给提交前校验给出中文提示
      } else inputs[input] = v;
    }
    out[id] = { ...node, inputs };
  }
  return out;
}

/* ---------------- object_info（节点类型说明书，用于提交前校验） ---------------- */

const objectInfoCache = new Map<string, {promise:Promise<Record<string, any> | null>;expiresAt:number}>();

/** 拉取并缓存 /object_info；失败返回 null（不阻断运行） */
export function fetchObjectInfo(host: string, refresh = false): Promise<Record<string, any> | null> {
  const base = normalizeHost(host);
  if (refresh) objectInfoCache.delete(base);
  const cached=objectInfoCache.get(base);
  let p = cached && (!cached.expiresAt || cached.expiresAt>Date.now()) ? cached.promise : undefined;
  if (!p) {
    p = xfetch(`${base}/object_info`)
      .then((r) => (r.ok ? (r.json() as Promise<Record<string, any>>) : null))
      .catch(() => null);
    const entry={promise:p,expiresAt:0};objectInfoCache.set(base, entry);
    // 失败的不缓存，下次重试
    void p.then((v) => {
      if(objectInfoCache.get(base)!==entry)return;
      if (!v) objectInfoCache.delete(base);
      else entry.expiresAt=Date.now()+60000;
    });
  }
  return p;
}

/**
 * 从 object_info 提取某节点某输入的 combo 可选项。
 * ComfyUI object_info 结构：{ [class_type]: { input: { required/optional: { [input]: 定义 } } } }
 * combo 类型的定义形如 [ ["选项1","选项2",...], {配置} ] → 取数组首元素为选项列表。
 * 非 combo（纯字符串/数字/布尔）→ undefined（调用方保持文本框）。
 */
export function comboOptionsFor(
  objectInfo: Record<string, any> | null,
  classType: string,
  input: string,
): string[] | undefined {
  return comfyWidgetMeta(objectInfo, classType, input)?.options?.map(String);
}

/**
 * 给参数列表补上 combo 可选项（运行时从 ComfyUI 服务端拉 object_info，有缓存）。
 * 供编辑器/节点参数面板用：options 填进 ComfyExposedParam，UI 据此渲染下拉。
 * 服务端不可用或非 combo → options 留空，退化为文本框，不影响运行。
 */
export async function enrichParamsWithCombo(
  host: string,
  wf: Record<string, ComfyWfNode>,
  params: ComfyExposedParam[],
): Promise<ComfyExposedParam[]> {
  if (!params.length || !host) return params;
  const info = await fetchObjectInfo(host);
  if (!info) return params;
  return params.map((p) => {
    const meta = comfyWidgetMeta(info, wf[p.nodeId]?.class_type ?? "", p.input);
    // 在线声明是当前约束；只有离线时才能复用旧选项与范围。
    const clean={...p};
    for(const key of ['options','displayName','tooltip','min','max','step','widget','multiline'] as const)delete clean[key];
    // 类型矫正：combo（object_info 定义是选项数组）一律按文本下拉渲染——数字枚举的 combo
    // 会被值类型误判成 number 丢掉下拉；seed/image/toggle 的语义判定不动
    return { ...clean, ...meta, classType:wf[p.nodeId]?.class_type, kind: meta?.options?.length && (p.kind === "text" || p.kind === "number") ? "text" : p.kind };
  });
}

export type WfInputInfo = {
  nodeId: string;
  nodeTitle: string;
  classType: string;
  input: string;
  value: unknown;
  kind: ComfyParamKind;
};

/** 列出工作流中所有「可暴露」的静态输入（排除节点间连线） */
export function listWorkflowInputs(wf: Record<string, ComfyWfNode>): WfInputInfo[] {
  const out: WfInputInfo[] = [];
  for (const [nodeId, node] of Object.entries(wf)) {
    for (const [input, value] of Object.entries(node.inputs ?? {})) {
      if (isConnection(value)) continue;
      out.push({
        nodeId,
        nodeTitle: node._meta?.title ?? node.class_type,
        classType: node.class_type,
        input,
        value,
        kind: guessKind(node, input, value),
      });
    }
  }
  return out;
}

/** 猜测输出节点（SaveImage / PreviewImage 优先） */
export function guessOutputNode(wf: Record<string, ComfyWfNode>): string | undefined {
  const entries = Object.entries(wf);
  const hit =
    entries.find(([, n]) => n.class_type.includes("SaveImage")) ??
    entries.find(([, n]) => n.class_type.includes("PreviewImage")) ??
    entries.find(([, n]) => n.class_type.toLowerCase().includes("save"));
  return hit?.[0];
}

/* ---------------- 子工作流分支提取（v2） ---------------- */
//
// 方案 §18.5：分支切换用 include-list，不复用 pruneDisabled 的自动跨接。
// pruneDisabled 适合「关掉某个可选中间节点」，但跨分支时会错误地把图像分支
// 旁路到视频分支的相邻输入，导致执行错误路径。子工作流必须严格按白名单过滤。
//
// 执行顺序（方案 §18.5）：
//   选择主模板/子分支 → 提取白名单子工作流 → 应用分支内部忽略节点
//   → 写入参数和语义素材槽 → object_info 预检 → 提交 ComfyUI

/** 从一个节点的输入里收集所有「连线来源」节点 id（去重） */
function upstreamNodeIds(node: ComfyWfNode): string[] {
  const ids: string[] = [];
  for (const v of Object.values(node.inputs ?? {})) {
    if (isConnection(v)) ids.push(v[0]);
  }
  return ids;
}

export type ExtractVariantResult = {
  /** 提取后的子工作流（只含白名单节点；连线指向白名单外的会保留，交给 object_info 报错） */
  wf: Record<string, ComfyWfNode>;
  /** 实际提交的节点 id（输出依赖闭包，含必要共享节点） */
  allowed: string[];
  /** 连线指向缺失依赖节点的输入列表 */
  dangling: Array<{ from: string; input: string; missing: string }>;
};

/** 指定输出及其必要上游；共享模型/编码器沿连接纳入，不含兄弟输出链。 */
export function workflowOutputDependencies(wf: Record<string, ComfyWfNode>, outputNodeIds: readonly string[]): string[] {
  const queue=outputNodeIds.filter(id=>!!wf[id]),seen=new Set<string>(queue);
  for (let i=0;i<queue.length;i++) for (const up of upstreamNodeIds(wf[queue[i]])) {
    if (wf[up]&&!seen.has(up)) {seen.add(up);queue.push(up);}
  }
  return [...seen];
}

function activeVariant(tpl: ComfyTemplate, variantId?: string): ComfyVariant | undefined {
  if (variantId) return tpl.variants?.find(v=>v.id===variantId);
  return tpl.variants?.find(v=>v.id==='default') ?? (tpl.variants?.length===1 ? tpl.variants[0] : undefined);
}

/** 执行入口必须明确选中一套分支；失效 id 不允许回退成整图。 */
export function resolveComfyVariantId(tpl: ComfyTemplate, variantId?: string): string | undefined {
  if (variantId&&!tpl.variants?.some(v=>v.id===variantId)) throw new Error(`子工作流分支「${variantId}」已不存在，请重新选择分支`);
  const selected=activeVariant(tpl,variantId);
  if (!selected&&(tpl.variants?.length??0)>1) throw new Error('请先选择要运行的子工作流分支');
  return selected?.id;
}

/** 按输出反向提取执行图；nodeIds/sharedNodeIds 是编辑归属，不额外启动其它输出。 */
export function extractVariantWorkflow(
  tpl: ComfyTemplate,
  variantId: string | undefined,
): ExtractVariantResult {
  const wf = tpl.workflow;
  const allIds = Object.keys(wf);
  const variant=activeVariant(tpl,variantId);
  // 未定义分支的旧模板，以及未指定输出的旧单 default，继续使用原整图行为。
  const legacy=!variant||(variant.id==='default'&&tpl.variants?.length===1&&!variant.outputNodeIds.length);
  const outputSeedsRaw = variant?.outputNodeIds?.length ? variant.outputNodeIds : [];
  if (!outputSeedsRaw.length&&!legacy) throw new Error(`子工作流分支「${variant?.name}」没有指定输出节点`);
  const missingOutputs=outputSeedsRaw.filter(id=>!wf[id]);
  if (missingOutputs.length) throw new Error(`子工作流分支「${variant?.name}」的输出节点（${missingOutputs.join(', ')}）在工作流中不存在`);
  const allowed=new Set(outputSeedsRaw.length?workflowOutputDependencies(wf,outputSeedsRaw):allIds);

  // 只保留输出依赖；缺失连线记入 dangling，不删连线或跨接到另一条链。
  //    ⚠️ 必须深拷贝节点：后续 runComfyTemplate 会修改 node.inputs（写提示词/图片名/参数），
  //    不拷贝会污染 store 里的模板本体（P0-1 修复）。
  const out: Record<string, ComfyWfNode> = {};
  const dangling: ExtractVariantResult["dangling"] = [];
  for (const id of allowed) {
    const node = wf[id];
    if (!node) continue;
    out[id] = structuredClone(node);
    for (const [input, v] of Object.entries(node.inputs ?? {})) {
      if (isConnection(v) && !allowed.has(v[0])) {
        dangling.push({ from: id, input, missing: v[0] });
      }
    }
  }

  return { wf: out, allowed: [...allowed], dangling };
}

/** 在提取分支后，对分支内部的 disabledNodes 走 pruneDisabled（安全忽略，不跨分支） */
export function extractAndPruneVariant(
  tpl: ComfyTemplate,
  variantId: string | undefined,
): { wf: Record<string, ComfyWfNode>; dangling: ExtractVariantResult["dangling"] } {
  const { wf, dangling } = extractVariantWorkflow(tpl, variantId);
  const variant = activeVariant(tpl,variantId);
  const pruned = pruneDisabled(wf, variant?.disabledNodes ?? tpl.disabledNodes);
  return { wf: pruned, dangling };
}

/** 获取模板的有效参数列表：指定分支优先用分支 params，否则回落顶层 params（老模板兼容） */
export function effectiveParams(tpl: ComfyTemplate, variantId?: string): ComfyExposedParam[] {
  const v=activeVariant(tpl,variantId);
  if (!v) return tpl.params;
  const allowed=v.outputNodeIds.length?new Set(workflowOutputDependencies(tpl.workflow,v.outputNodeIds)):undefined;
  const seen=new Set<string>();
  return v.params.filter(p=>{
    if ((allowed&&!allowed.has(p.nodeId))||seen.has(p.key)) return false;
    seen.add(p.key);return true;
  });
}

/** 获取模板的有效输出节点：指定分支优先用分支 outputNodeIds[0]，否则回落顶层 outputNodeId */
export function effectiveOutputNodeId(tpl: ComfyTemplate, variantId?: string): string | undefined {
  const v=activeVariant(tpl,variantId);
  if (v?.outputNodeIds.length) return v.outputNodeIds[0];
  return tpl.outputNodeId;
}

/** 在 tpl 中按 id 查 variant（便利方法，供 UI / runner 使用） */
export function findVariant(tpl: ComfyTemplate, variantId?: string): ComfyVariant | undefined {
  return activeVariant(tpl,variantId);
}

/**
 * 构建图片入口列表（与下方 runComfyTemplate 的默认分配顺序完全一致）：
 * 暴露的图片参数（顺序=effectiveParams）→ 未被参数占用的 LoadImage 节点（按编号排序）。
 * 入口 key 与 imageSlotMap 的 key 同构（"nodeId.input"）。输入映射弹卡与节点徽章共用。
 */
export function buildImageEntries(tpl: ComfyTemplate, variantId?: string): { key: string; label: string }[] {
  const eff = effectiveParams(tpl, variantId);
  const imgParams = eff.filter((p) => p.kind === "image");
  const occupied = new Set(imgParams.map((p) => p.nodeId));
  const { wf: original } = extractVariantWorkflow(tpl, variantId);
  const wf = structuredClone(original);
  const qwen = prepareQwenImageInputs(wf);
  const loaders = Object.keys(wf)
    .filter((id) => isImageLoaderClass(wf[id].class_type) && !occupied.has(id))
    .sort((a, b) => {
      const ai=qwen.findIndex(e=>e.id===a), bi=qwen.findIndex(e=>e.id===b);
      return ai>=0&&bi>=0 ? ai-bi : ai>=0 ? -1 : bi>=0 ? 1 : Number(a)-Number(b)||a.localeCompare(b);
    });
  return [
    ...imgParams.map((p) => ({ key: p.key, label: p.label })),
    ...loaders.map((id) => ({ key: `${id}.image`, label: qwen.find(e=>e.id===id)?.label ?? zhNode(wf[id]) })),
  ];
}

/* ---------------- 运行 ---------------- */

/** 保留底层原因，但让节点明确指出失败发生在素材上传阶段。 */
async function uploadComfyFile(host: string, body: FormData) {
  const url = `${normalizeHost(host)}/upload/image`;
  try { return await xfetch(url, { method: "POST", body }); }
  catch (error) {
    if (error instanceof Error && error.name === "AbortError") throw error;
    throw new Error(`向 ComfyUI 上传素材时连接失败（${normalizeHost(host)}）。请确认 ComfyUI 已启动、端口一致且服务未中断。详情：${error instanceof Error ? error.message : String(error)}`);
  }
}

async function comfyUploadBlob(src: string): Promise<Blob> {
  // 上游既可能是dataURL，也可能是原图库asset协议/绝对路径；统一复用原字节读取层。
  const { bytes, mime } = await fetchBytes(src);
  if (!bytes.byteLength) throw new Error("素材读取为空（0字节），已停止上传ComfyUI，请核对原图库文件");
  return new Blob([new Uint8Array(bytes)], { type: mime });
}

export async function uploadImageToComfy(host: string, dataUrl: string, onProgress?:(stage:string)=>void): Promise<string> {
  const fd = new FormData();
  const original=await comfyUploadBlob(dataUrl),input=await rasterizeImageBytes(new Uint8Array(await original.arrayBuffer()),original.type);
  if(input.converted)onProgress?.(input.converted);
  fd.append("image",input.converted?new Blob([new Uint8Array(input.bytes)],{type:input.mime}):original, `momo_${uid(6)}.png`);
  fd.append("overwrite", "true");
  const resp = await uploadComfyFile(host, fd);
  if (!resp.ok) throw new Error(`上传图片到 ComfyUI 失败 ${resp.status}: ${await readErrorBody(resp)}`);
  const j = await resp.json();
  return j.subfolder ? `${j.subfolder}/${j.name}` : j.name;
}

export const isVideoLoaderClass = (ct: string) => /loadvideo/i.test(ct);

/** 上传视频到 ComfyUI 的 input 目录（/upload/image 接口对任意文件通用） */
export async function uploadVideoToComfy(host: string, src: string): Promise<string> {
  const blob = await comfyUploadBlob(src);
  const ext = /webm/.test(blob.type) ? "webm" : /quicktime|mov/.test(blob.type) ? "mov" : "mp4";
  const fd = new FormData();
  fd.append("image", blob, `momo_${uid(6)}.${ext}`);
  fd.append("overwrite", "true");
  const resp = await uploadComfyFile(host, fd);
  if (!resp.ok) throw new Error(`上传视频到 ComfyUI 失败 ${resp.status}: ${await readErrorBody(resp)}`);
  const j = await resp.json();
  return j.subfolder ? `${j.subfolder}/${j.name}` : j.name;
}

/** 上传音频到 ComfyUI 的 input 目录（与视频同一通用上传接口） */
export async function uploadAudioToComfy(host: string, src: string): Promise<string> {
  const blob = await comfyUploadBlob(src);
  const ext = /wav/.test(blob.type) ? "wav" : /mpeg|mp3/.test(blob.type) ? "mp3" : /ogg/.test(blob.type) ? "ogg" : /m4a|mp4|aac/.test(blob.type) ? "m4a" : "wav";
  const fd = new FormData();
  fd.append("image", blob, `momo_${uid(6)}.${ext}`);
  fd.append("overwrite", "true");
  const resp = await uploadComfyFile(host, fd);
  if (!resp.ok) throw new Error(`上传音频到 ComfyUI 失败 ${resp.status}: ${await readErrorBody(resp)}`);
  const j = await resp.json();
  return j.subfolder ? `${j.subfolder}/${j.name}` : j.name;
}

/** images 已回传为 dataURL（显示/下游/资产收录全链路统一）；texts 为 ShowText 等文本输出；videos 为 VHS 合成等视频输出（blob URL） */
export type ComfyRunResult = { images: string[]; imageOutputs?: ComfyImageOutput[]; texts: string[]; videos: string[]; localRecovered?: boolean; videoSpecApplyReport?: VideoSpecApplyReport };

/**
 * 视频规格写入报告（3.5 §6.8）：runComfyTemplate 把 分辨率/帧率/时长 写进工作流后，
 * 如实报告每一项命中了哪些节点与输入。Take.appliedVideoSpec 只认这里——模板没有对应入口时
 * 该项不标记已应用，并给出 warning（预检/版本卡可见），绝不假装三项全部生效。
 */
export type VideoSpecApplyReport = {
  resolutionApplied: boolean;
  fpsApplied: boolean;
  durationApplied: boolean;
  /** 真实写入的节点与输入（nodeId.input → 值），可在进度与诊断里追溯 */
  writtenNodes: Array<{ nodeId: string; input: string; value: number | string; label: string }>;
  /** 没有匹配入口/匹配失败等异常——调用方转成 adjustment 或预检提示 */
  warnings: string[];
  /** 最终生效值（帧数按最终 fps × duration 计算） */
  actualValues: { width?: number; height?: number; mp?: number; aspect?: string; fps?: number; frames?: number; durationSec?: number };
};

/**
 * 把统一视频规格写进 ComfyUI 工作流（纯函数，测试直测）：
 *  ① 时长（秒）：暴露参数（时长/duration/秒）优先，回退标题含时长的节点字面量数字输入；
 *  ② 帧率：暴露参数（帧率/fps/frame_rate）优先；模板只收总帧数（length/frames）时按最终 fps × duration 换算；
 *  ③ 分辨率：百万像素/宽/高/比例 暴露参数优先，回退按输入名直写；aspect_ratio 下拉按选项表前缀匹配。
 * aspectOptions 注入下拉选项表（运行时来自 object_info；测试给固定表），返回 undefined 视为查不到保持模板原值。
 */
export function applyVideoSpecToWorkflow(
  wf: Record<string, ComfyWfNode>,
  params: ComfyExposedParam[],
  spec: { durationSec?: number; fps?: number; resolution?: { aspect?: string; mp?: number; width?: number; height?: number } },
  opts: {
    onProgress?: (msg: string) => void;
    aspectOptions?: (classType: string) => string[] | undefined;
  } = {},
): VideoSpecApplyReport {
  const report: VideoSpecApplyReport = {
    resolutionApplied: false,
    fpsApplied: false,
    durationApplied: false,
    writtenNodes: [],
    warnings: [],
    actualValues: {},
  };
  const nodeTitle = (nid: string) => {
    const n = wf[nid];
    return n ? n._meta?.title ?? n.class_type : nid;
  };
  const write = (nodeId: string, input: string, value: number | string) => {
    if (!wf[nodeId]) return;
    wf[nodeId].inputs[input] = value;
    report.writtenNodes.push({ nodeId, input, value, label: nodeTitle(nodeId) });
  };

  // ① 时长（秒语义槽位；帧数类输入交给 ② 的换算）
  if (spec.durationSec && spec.durationSec > 0) {
    const dur = spec.durationSec;
    const durParam = params.find((x) => x.kind === "number" && /时长|duration|秒/i.test(x.label ?? ""));
    if (durParam && wf[durParam.nodeId]) {
      write(durParam.nodeId, durParam.input, dur);
      report.durationApplied = true;
      report.actualValues.durationSec = dur;
      opts.onProgress?.(`片段时长 ${dur} 秒 → #${durParam.nodeId} ${nodeTitle(durParam.nodeId)}`);
    } else {
      let hit = false;
      for (const [nid, node] of Object.entries(wf)) {
        const title = node._meta?.title ?? "";
        if (!/时长|duration/i.test(title)) continue;
        for (const [k, v] of Object.entries(node.inputs ?? {})) {
          if (typeof v === "number") {
            write(nid, k, dur);
            hit = true;
            report.durationApplied = true;
            report.actualValues.durationSec = dur;
            opts.onProgress?.(`片段时长 ${dur} 秒 → #${nid} ${title}`);
            break;
          }
        }
        if (hit) break;
      }
    }
  }

  // ② 帧率：fps 参数直写；未暴露时回退「标题含帧率/fps 的节点字面量数字输入」（与时长兜底对称）；
  //     再否则总帧数输入按 最终 fps × duration 换算（时长入口缺失时帧数写入同时承载时长语义）
  if (spec.fps && spec.fps > 0) {
    const fpsParam = params.find((x) => x.kind === "number" && /帧率|fps|frame_?rate/i.test(x.label ?? ""));
    if (fpsParam && wf[fpsParam.nodeId]) {
      write(fpsParam.nodeId, fpsParam.input, spec.fps);
      report.fpsApplied = true;
      report.actualValues.fps = spec.fps;
      opts.onProgress?.(`帧率 ${spec.fps} fps → #${fpsParam.nodeId} ${nodeTitle(fpsParam.nodeId)}`);
    } else {
      let hit = false;
      for (const [nid, node] of Object.entries(wf)) {
        const title = node._meta?.title ?? "";
        if (!/帧率|fps|frame_?rate/i.test(title)) continue;
        for (const [k, v] of Object.entries(node.inputs ?? {})) {
          if (typeof v === "number") {
            write(nid, k, spec.fps);
            hit = true;
            report.fpsApplied = true;
            report.actualValues.fps = spec.fps;
            opts.onProgress?.(`帧率 ${spec.fps} fps → #${nid} ${title}`);
            break;
          }
        }
        if (hit) break;
      }
      if (!hit && spec.durationSec) {
        const frames = Math.round(spec.fps * spec.durationSec);
        for (const [nid, node] of Object.entries(wf)) {
          let frameHit = false;
          for (const [k, v] of Object.entries(node.inputs ?? {})) {
            if (typeof v === "number" && /^(?:length|frames|num_frames|total_frames)$/i.test(k)) {
              write(nid, k, frames);
              frameHit = true;
              report.actualValues.frames = frames;
              // 帧数入口承载了时长语义（fps × duration）；fps 本体没有独立入口，换算用的值记录在案
              report.durationApplied = true;
              opts.onProgress?.(`帧数 ${frames}（${spec.fps}fps × ${spec.durationSec}s）→ #${nid} ${nodeTitle(nid)}`);
              break;
            }
          }
          if (frameHit) break;
        }
        if (!report.actualValues.frames) {
          report.warnings.push(`模板没有帧率/帧数入口（帧率 ${spec.fps}fps 不会生效）`);
        }
      } else if (!hit) {
        report.warnings.push(`有时长无帧率入口且未提供时长——帧率 ${spec.fps}fps 未写入`);
      }
    }
  }
  if (spec.durationSec && !report.durationApplied) {
    report.warnings.push(`模板没有时长/帧数入口（时长 ${spec.durationSec}s 不会生效）`);
  }

  // ③ 分辨率：百万像素 / 宽+高 / 比例
  if (spec.resolution) {
    const res = spec.resolution;
    let mpDone = false;
    let aspectDone = false;
    let wDone = false;
    let hDone = false;
    for (const p of params) {
      if (!wf[p.nodeId]) continue;
      const label = `${p.label ?? ""} ${p.key}`;
      if (res.mp !== undefined && p.kind === "number" && /百万像素|megapixels?/i.test(label)) {
        write(p.nodeId, p.input, res.mp);
        mpDone = true;
        report.actualValues.mp = res.mp;
        opts.onProgress?.(`像素 ${res.mp} MP → ${p.label}`);
      } else if (res.aspect && p.kind === "text" && /比例|aspect/i.test(label)) {
        write(p.nodeId, p.input, res.aspect);
        aspectDone = true;
        report.actualValues.aspect = res.aspect;
        opts.onProgress?.(`画幅 ${res.aspect} → ${p.label}`);
      } else if (res.width !== undefined && p.kind === "number" && /宽|width/i.test(label) && !/高|height/i.test(label)) {
        write(p.nodeId, p.input, res.width);
        wDone = true;
      } else if (res.height !== undefined && p.kind === "number" && /高|height/i.test(label) && !/宽|width/i.test(label)) {
        write(p.nodeId, p.input, res.height);
        hDone = true;
      }
    }
    // 兜底：按节点输入名直写（ResolutionSelector 的 megapixels、EmptyLatentImage/Video 的 width/height）
    if (!mpDone && res.mp !== undefined) {
      for (const [nid, node] of Object.entries(wf)) {
        if (typeof node.inputs?.megapixels === "number") {
          write(nid, "megapixels", res.mp);
          mpDone = true;
          report.actualValues.mp = res.mp;
          opts.onProgress?.(`像素 ${res.mp} MP → #${nid} ${nodeTitle(nid)}`);
        }
      }
    }
    if (!wDone && res.width !== undefined) {
      for (const [nid, node] of Object.entries(wf)) {
        if (typeof node.inputs?.width === "number") {
          write(nid, "width", res.width);
          wDone = true;
        }
      }
    }
    if (!hDone && res.height !== undefined) {
      for (const [nid, node] of Object.entries(wf)) {
        if (typeof node.inputs?.height === "number") {
          write(nid, "height", res.height);
          hDone = true;
        }
      }
    }
    if (wDone) report.actualValues.width = res.width;
    if (hDone) report.actualValues.height = res.height;
    // aspect_ratio 是下拉控件：按选项表前缀匹配（"16:9" → "16:9 (Widescreen)"）；
    // 匹配不到保持模板原值（给下拉写非法值会被 ComfyUI 校验整单拒绝），但必须报告
    if (!aspectDone && res.aspect && opts.aspectOptions) {
      for (const [nid, node] of Object.entries(wf)) {
        if (typeof node.inputs?.aspect_ratio !== "string") continue;
        const list = opts.aspectOptions(node.class_type);
        const hit = Array.isArray(list) ? list.find((o) => String(o).startsWith(res.aspect!)) : undefined;
        if (hit !== undefined) {
          write(nid, "aspect_ratio", hit);
          aspectDone = true;
          report.actualValues.aspect = hit;
          opts.onProgress?.(`画幅 ${hit} → #${nid} ${nodeTitle(nid)}`);
          break;
        }
      }
      if (!aspectDone) {
        report.warnings.push(`比例 ${res.aspect} 不在模板下拉选项表中——保持模板原值`);
      }
    }
    report.resolutionApplied = mpDone || wDone || hDone || aspectDone;
    if (!report.resolutionApplied) {
      report.warnings.push(`模板没有分辨率入口（百万像素/宽高/比例都没有）——分辨率 ${res.width ?? ""}${res.width && res.height ? "×" : ""}${res.height ?? ""}${res.mp ? `${res.mp}MP` : ""} 不会生效`);
    }
    if (res.width && res.height && (wDone || hDone)) opts.onProgress?.(`分辨率 ${res.width}×${res.height}`);
  }

  return report;
}

/** WebSocket 实时进度：按已完成节点数 + 当前节点采样步数换算百分比，报给 onProgress */
function openProgressSocket(
  base: string,
  clientId: string,
  wf: Record<string, ComfyWfNode>,
  getPromptId: () => string | undefined,
  onProgress?: (msg: string, pct?: number) => void,
): { close: () => void; live: () => boolean } {
  let ws: WebSocket | null = null;
  let live = false;
  const total = Math.max(1, Object.keys(wf).length);
  const done = new Set<string>();
  let current: string | undefined;
  let step: { value: number; max: number } | null = null;

  const title = (nid?: string) => {
    const n = nid ? wf[nid] : undefined;
    return n ? n._meta?.title ?? n.class_type : "";
  };
  const report = () => {
    const frac = Math.min(1, (done.size + (step && step.max > 0 ? step.value / step.max : 0)) / total);
    const stepTxt = step ? ` · ${step.value}/${step.max} 步` : "";
    onProgress?.(`节点 ${Math.min(done.size + 1, total)}/${total}：${title(current) || "…"}${stepTxt}`, Math.round(frac * 100));
  };

  try {
    ws = new WebSocket(`${base.replace(/^http/i, "ws")}/ws?clientId=${clientId}`);
    ws.onopen = () => {
      live = true;
    };
    ws.onclose = ws.onerror = () => {
      live = false;
    };
    ws.onmessage = (ev) => {
      if (typeof ev.data !== "string") return; // 二进制帧是预览图，忽略
      let m: { type?: string; data?: Record<string, unknown> };
      try {
        m = JSON.parse(ev.data);
      } catch {
        return;
      }
      const d = m.data ?? {};
      const pid = getPromptId();
      // 带 prompt_id 的消息只认自己这单（不带的旧版消息放行——executing/progress 本就只发给提交方）
      if (typeof d.prompt_id === "string" && pid && d.prompt_id !== pid) return;
      switch (m.type) {
        case "execution_cached":
          for (const n of (d.nodes as unknown[]) ?? []) done.add(String(n));
          report();
          break;
        case "executing":
          if (d.node === null) break; // 整单结束，交给 history 轮询收尾
          if (current && current !== String(d.node)) done.add(current);
          current = String(d.node);
          step = null;
          report();
          break;
        case "progress":
          step = { value: Number(d.value ?? 0), max: Number(d.max ?? 0) };
          if (d.node) current = String(d.node);
          report();
          break;
      }
    };
  } catch {
    ws = null;
  }
  return {
    close: () => {
      try {
        ws?.close();
      } catch {
        /* 忽略 */
      }
    },
    live: () => live,
  };
}

/** 共享元数据请求可以继续缓存；已停止的任务立即退出等待且不再提交工作流。 */
export function awaitComfyTask<T>(task:Promise<T>,signal?:AbortSignal):Promise<T> {
  if(!signal)return task;
  if(signal.aborted)return Promise.reject(signal.reason??new Error('已取消'));
  return new Promise<T>((resolve,reject)=>{
    const abort=()=>{signal.removeEventListener('abort',abort);reject(signal.reason??new Error('已取消'));};
    signal.addEventListener('abort',abort,{once:true});
    task.then(value=>{signal.removeEventListener('abort',abort);if(signal.aborted)reject(signal.reason??new Error('已取消'));else resolve(value);},error=>{signal.removeEventListener('abort',abort);reject(error);});
  });
}

type ComfyOutputReadOptions = {
  signal?: AbortSignal; localOutputRoots?: string[];
  /** 导演恢复只读同一任务；每次异步读取后重新核对原目标。 */
  assertCurrent?: () => void;
  onProgress?: (msg: string, pct?: number) => void;
  onGeneratedImages?: (urls: string[], texts: string[]) => void;
  onImageOutput?: (output: ComfyImageOutput) => Promise<void>;
};
export type ComfyJobEvidence = {
  id: string; host: string; state: "pending" | "running" | "succeeded" | "failed" | "missing";
  queriedAt: number; outputCount: number;
};
/** 回执不携带凭据、工作流正文或任意地址；只接受固定的Comfy任务标识。 */
export function validateComfyJob(job: AgentProviderJob): void {
  if (job.kind !== "comfy" || !/^[A-Za-z0-9_-]{1,128}$/.test(job.id) || !Number.isFinite(job.acceptedAt)) throw Error("ComfyUI 任务回执无效");
  const url = new URL(job.host);
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.search || url.hash || normalizeHost(job.host) !== job.host) throw Error("ComfyUI 任务地址无效或包含凭据");
  for (const ids of [job.outputNodeIds, job.workflowNodeIds]) if (ids && (!Array.isArray(ids) || ids.length > 10000 || ids.some(id => typeof id !== "string" || !/^[A-Za-z0-9_.:-]{1,128}$/.test(id)))) throw Error("ComfyUI 输出范围回执无效");
  if (job.outputNodeId !== undefined && !/^[A-Za-z0-9_.:-]{1,128}$/.test(job.outputNodeId)) throw Error("ComfyUI 输出节点回执无效");
  if (job.workflowSHA256 !== undefined && !/^[a-f0-9]{64}$/.test(job.workflowSHA256)) throw Error('ComfyUI 原提交工作流SHA无效');
}
async function comfyWorkflowSHA256(workflow: unknown): Promise<string> {
  const canonical=(v:unknown):unknown=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.entries(v).filter(([,v])=>v!==undefined).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>[k,canonical(v)])):v;
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(canonical(workflow))));
  return Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('');
}
async function prepareComfySubmission(workflow:Record<string,ComfyWfNode>,clientId:string) {
  const submitted=structuredClone(workflow),body=JSON.stringify({prompt:submitted,client_id:clientId});
  const workflowSHA256=await comfyWorkflowSHA256(submitted);
  return {body,workflowNodeIds:Object.keys(submitted),workflowSHA256};
}
async function readComfyJobHistory(job: AgentProviderJob, signal?: AbortSignal) {
  validateComfyJob(job); signal?.throwIfAborted();
  const response = await xfetch(`${job.host}/history/${encodeURIComponent(job.id)}`, { signal }, { timeoutMs: 10000 });
  if (!response.ok) throw Error(`查询原 ComfyUI 任务失败：HTTP ${response.status}`);
  const data = await response.json();
  return data?.[job.id];
}
/** 仅GET原任务历史/队列，不提交、不清队列，不暴露其他任务的工作流。 */
export async function queryComfyJob(job: AgentProviderJob, signal?: AbortSignal): Promise<ComfyJobEvidence> {
  const entry = await readComfyJobHistory(job, signal);
  const evidence = { id: job.id, host: job.host, queriedAt: Date.now(), outputCount: 0 };
  if (entry) {
    const outputs = entry.outputs ?? {}, ids = job.outputNodeIds ?? (job.outputNodeId && outputs[job.outputNodeId] ? [job.outputNodeId] : Object.keys(outputs));
    evidence.outputCount = ids.reduce((n: number, id: string) => n + ["images", "videos", "gifs", "text", "string", "strings"].reduce((sum, key) => sum + (Array.isArray(outputs[id]?.[key]) ? outputs[id][key].length : 0), 0), 0);
    return { ...evidence, state: entry.status?.status_str === "error" ? "failed" : "succeeded" };
  }
  const response = await xfetch(`${job.host}/queue`, { signal }, { timeoutMs: 10000 });
  if (!response.ok) throw Error(`查询 ComfyUI 队列失败：HTTP ${response.status}`);
  const queue = await response.json(), includes = (items: unknown) => Array.isArray(items) && items.some(item => Array.isArray(item) && item[1] === job.id);
  return { ...evidence, state: includes(queue.queue_running) ? "running" : includes(queue.queue_pending) ? "pending" : "missing" };
}
/** 本机0.37支持按job原子取消；旧服务仅删除同ID排队项，绝不降级全局interrupt。 */
export async function cancelComfyJob(job: AgentProviderJob): Promise<NonNullable<AgentProviderJob["cancellation"]>> {
  const at = Date.now();
  try {
    validateComfyJob(job);
    const response = await xfetch(`${job.host}/api/jobs/${encodeURIComponent(job.id)}/cancel`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }, { timeoutMs: 10000 });
    if (response.ok) {
      const result = await response.json();
      if (result.cancelled === true) return { at, state: "cancelled", message: "已按原任务ID定向请求取消；退出状态以队列/历史核对为准" };
      const evidence = await queryComfyJob(job);
      return { at, state: ["succeeded", "failed"].includes(evidence.state) ? "finished" : "unknown", message: `原任务取消未触发，当前状态：${evidence.state}；未操作其他任务` };
    }
    if (![404, 405].includes(response.status)) throw Error(`定向取消返回 HTTP ${response.status}`);
    const evidence = await queryComfyJob(job);
    if (evidence.state === "pending") {
      const removed = await xfetch(`${job.host}/queue`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ delete: [job.id] }) }, { timeoutMs: 10000 });
      if (!removed.ok) throw Error(`删除本任务排队项返回 HTTP ${removed.status}`);
      const after = await queryComfyJob(job);
      return { at, state: after.state === "missing" ? "cancelled" : ["succeeded", "failed"].includes(after.state) ? "finished" : "unknown", message: `仅删除原任务排队项，当前状态：${after.state}；未清空队列` };
    }
    return { at, state: ["succeeded", "failed"].includes(evidence.state) ? "finished" : "unsupported", message: `服务不支持原子定向取消，原任务状态：${evidence.state}；未使用全局中断` };
  } catch { return { at, state: "unknown", message: "原任务定向取消未能确认，请核对原任务；未中断或清理其他任务" }; }
}
/** 只读原history并回传已有文件，禁止重新POST/prompt。 */
export async function recoverComfyJobResult(job: AgentProviderJob, opts: ComfyOutputReadOptions = {}): Promise<ComfyRunResult> {
  const entry = await readComfyJobHistory(job, opts.signal);
  if (!entry) throw Error("原 ComfyUI 任务尚无完成历史，请先查询队列；不会重新提交");
  if (entry.status?.status_str === "error") throw Object.assign(Error("供应商任务失败（原 ComfyUI history.status=error）；不会重新提交"), { providerTaskFailed: true });
  return readComfyHistoryOutputs(job.host, job.id, entry, job, opts);
}
export type ComfyTakeRecoveredResult = {
  src: string; outputNodeId: string; file: ComfyOutputFile; sha256: string; byteLength: number;
};
/** 导演Take只恢复原回执明确记录的单份媒体；不猜输出、不提交、不采用其它分支。 */
export async function recoverComfyTakeResult(job: AgentProviderJob, kind: 'image'|'video', opts: ComfyOutputReadOptions = {}): Promise<ComfyTakeRecoveredResult> {
  const guard = () => { opts.signal?.throwIfAborted(); opts.assertCurrent?.(); };
  guard(); validateComfyJob(job);
  const ids = job.outputNodeIds ?? (job.outputNodeId ? [job.outputNodeId] : []), workflowIds = job.workflowNodeIds;
  if (!ids.length || new Set(ids).size !== ids.length || !workflowIds?.length || new Set(workflowIds).size !== workflowIds.length || ids.some(id => !workflowIds.includes(id)) || job.outputNodeId && !ids.includes(job.outputNodeId) || !job.workflowSHA256) throw Error('原Comfy回执缺明确输出/工作流范围或提交SHA，不能补造恢复来源');
  const entry = await readComfyJobHistory(job, opts.signal); guard();
  if (!entry || entry.status?.completed !== true || entry.status?.status_str !== 'success') throw Error('原Comfy任务尚未完整成功；只可查询，不重投');
  if (!Array.isArray(entry.prompt) || entry.prompt[1] !== job.id || !entry.prompt[2] || typeof entry.prompt[2] !== 'object' || Array.isArray(entry.prompt[2]) || JSON.stringify(Object.keys(entry.prompt[2]).sort()) !== JSON.stringify([...workflowIds].sort()) || !Array.isArray(entry.prompt[4]) || ids.some(id => !entry.prompt[4].includes(id))) throw Error('原Comfy历史任务/工作流/输出身份不符，拒绝恢复');
  const historyWorkflowSHA=await comfyWorkflowSHA256(entry.prompt[2]);guard();
  if(historyWorkflowSHA!==job.workflowSHA256)throw Error('原Comfy历史工作流不等实际提交SHA，拒绝恢复');
  const files: Array<{ nodeId: string; file: ComfyOutputFile }> = [];
  for (const nodeId of ids) {
    const output = entry.outputs?.[nodeId];
    if (!output || ['images','videos','gifs'].some(key => output[key] !== undefined && !Array.isArray(output[key]))) throw Error('原Comfy输出节点没有可核对的媒体');
    for (const file of [...(output.images ?? []), ...(output.videos ?? []), ...(output.gifs ?? [])]) {
      if (!file || typeof file.filename !== 'string' || (file.type ?? 'output') !== 'output') throw Error('原Comfy结果不是已完成的输出文件');
      comfyOutputSegments(file);
      files.push({ nodeId, file: { filename: file.filename, subfolder: file.subfolder ?? '', type: 'output' } });
    }
  }
  const isVideo = (file: ComfyOutputFile) => /\.(mp4|webm|mov|mkv|m4v|avi)$/i.test(file.filename);
  if (files.length !== 1 || (kind === 'video') !== isVideo(files[0].file)) throw Error('原Comfy输出不是本Take唯一同类媒体，不猜首项');
  const result = await readComfyHistoryOutputs(job.host, job.id, entry, { ...job, outputNodeIds: ids }, { ...opts, assertCurrent: guard }); guard();
  const values = kind === 'image' ? result.images : result.videos;
  if (values.length !== 1) { for (const src of result.videos) if (src.startsWith('blob:')) URL.revokeObjectURL(src); throw Error('原Comfy单份媒体回传不完整'); }
  const src = values[0];
  try {
    const { bytes } = await fetchBytes(src); guard();
    if (!bytes.byteLength) throw Error('原Comfy输出文件为空');
    const digest = await crypto.subtle.digest('SHA-256', bytes as BufferSource); guard();
    return { src, outputNodeId: files[0].nodeId, file: files[0].file, sha256: Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, '0')).join(''), byteLength: bytes.byteLength };
  } catch (error) { if (src.startsWith('blob:')) URL.revokeObjectURL(src); throw error; }
}
/** 原提交和恢复共用输出筛选/下载，不接受模型伪造的结果地址。 */
async function readComfyHistoryOutputs(base: string, promptId: string, entry: any, job: AgentProviderJob, opts: ComfyOutputReadOptions, specReport?: VideoSpecApplyReport): Promise<ComfyRunResult> {
  const branchOutputIds = job.outputNodeIds, outNodeId = job.outputNodeId;
  // 分支只取选定输出；同链诊断文字可保留，不混入兄弟分支结果。
  const urls: string[] = [];
  const origins: Array<{nodeId:string;batchIndex:number;file:{filename:string;subfolder?:string;type?:string}}> = [];
  const vurls: string[] = [];
  const vfiles: ComfyOutputFile[] = [];
  const texts: string[] = [];
  const outputs = entry.outputs ?? {};
  if (branchOutputIds) {
    const missing=branchOutputIds.filter(id=>{
      const out=outputs[id];
      return !out||![...(out.images??[]),...(out.gifs??[]),...(out.videos??[]),...(out.text??[]),...(out.string??[]),...(out.strings??[])].some(item=>typeof item==='string'?!!item.trim():!!item?.filename);
    });
    if (missing.length) throw new Error(`选定输出节点（${missing.map(id=>`#${id}`).join('、')}）未返回图片、视频或文字，请检查分支输出设置`);
  }
  const viewUrl = (f: { filename: string; subfolder?: string; type?: string }) => {
    const q = new URLSearchParams({ filename: f.filename, subfolder: f.subfolder ?? "", type: f.type ?? "output", momo_job_id: promptId });
    return `${base}/view?${q.toString()}`;
  };
  const nodeIds = branchOutputIds ?? (outNodeId && outputs[outNodeId] ? [outNodeId] : Object.keys(outputs));
  // 分类按扩展名而非所在键：H3 的自定义 SaveVideo 会把 .mp4 登记在 images 键下，
  // 只认 videos/gifs 键会漏收视频（应用端报「视频生成未返回结果」，服务端其实已出片）
  const isVideoFile = (f: { filename: string }) => /\.(mp4|webm|mov|mkv|m4v|avi)$/i.test(f.filename);
  for (const nid of nodeIds) {
    for (const [batchIndex,img] of (outputs[nid]?.images ?? []).entries()) {
      if(isVideoFile(img)){comfyOutputSegments(img);vurls.push(viewUrl(img));vfiles.push(img);}
      else {urls.push(viewUrl(img));origins.push({nodeId:nid,batchIndex,file:img});}
    }
  }
  for (const nid of Object.keys(outputs).filter(id=>!branchOutputIds||!!job.workflowNodeIds?.includes(id))) {
    const out = outputs[nid] ?? {};
    for (const t of [...(out.text ?? []), ...(out.string ?? []), ...(out.strings ?? [])]) {
      if (typeof t === "string" && t.trim()) texts.push(t.trim());
    }
    // VHS_VideoCombine 等视频合成节点的输出叫 gifs（历史命名，内容是视频文件）
    for (const g of branchOutputIds&&!branchOutputIds.includes(nid)?[]:[...(out.gifs ?? []), ...(out.videos ?? [])]) {
      if (g?.filename) {comfyOutputSegments(g);vurls.push(viewUrl(g));vfiles.push(g);}
    }
  }
  if (!urls.length && !texts.length && !vurls.length)
    throw new Error("工作流执行完成，但未在输出节点找到图片、视频或文本");
  opts.signal?.throwIfAborted();
  if(urls.length)opts.onGeneratedImages?.(urls,texts);

  // 图片回传 dataURL；视频从原生句柄或 HTTP 的已验证字节回传 Blob URL，
  // 进入统一管线（节点显示、下游使用、资产收录、自动保存）
  const images: string[] = [];
  let localRecovered=false;
  const recoveredLocal=()=>{localRecovered=true;opts.onProgress?.("从本机文件恢复");};
  const imageOutputs: ComfyImageOutput[]=[];
  for (const [i, u] of urls.entries()) {
    opts.signal?.throwIfAborted();
    opts.onProgress?.(urls.length > 1 ? `回传生成结果 ${i + 1}/${urls.length}…` : "回传生成结果…");
    images.push(await downloadComfyImage(
      downloadSignal => toDataUrl(u, (input, init) => xfetch(input as string, {...init,signal:downloadSignal,cache:"no-store"}, {timeoutMs:300000,byteSafeResponseHeaders:true}), "image"),
      localComfyHost(base)?signal=>readLocalComfyImage(base,origins[i].file,opts.localOutputRoots??[],signal):undefined, opts.signal,300000,recoveredLocal,
    ));
    opts.assertCurrent?.();
    const output={nodeId:origins[i].nodeId,batchIndex:origins[i].batchIndex,promptId,src:images[images.length-1]};
    imageOutputs.push(output);
    await opts.onImageOutput?.(output);
    opts.assertCurrent?.();
  }
  const videos: string[] = [];
  try {
    for (const [i,u] of vurls.entries()) {
      opts.signal?.throwIfAborted();
      opts.onProgress?.("回传视频结果…");
      const local = localComfyHost(base)
        ? (signal:AbortSignal) => readLocalComfyVideo(base,vfiles[i],opts.localOutputRoots??[],signal) : undefined;
      videos.push(await downloadComfyVideo(
        signal => xfetch(u,{signal,cache:"no-store"},{timeoutMs:300000,byteSafeResponseHeaders:true}),local,opts.signal,300000,recoveredLocal,
      ));
      opts.assertCurrent?.();
    }
    opts.signal?.throwIfAborted();
  } catch (error) {
    for (const src of videos) if(src.startsWith('blob:'))URL.revokeObjectURL(src);
    throw error;
  }
  return { images, imageOutputs, texts, videos, ...(localRecovered?{localRecovered:true}:{}), videoSpecApplyReport: specReport };
}

export async function runComfyTemplate(
  host: string,
  tpl: ComfyTemplate,
  paramValues: Record<string, string | number | boolean>,
  opts: {
    onProgress?: (msg: string, pct?: number) => void;
    onPromptId?: (promptId:string)=>void | Promise<void>;
    /** 受理回执先持久化，之后才开始轮询；取消后仍保留同一任务ID。 */
    onProviderJob?: (job: AgentProviderJob) => Promise<void>;
    cancelOnAbort?: boolean;
    /** 本次来源或参数变化时停止上传后的提交与结果采用。 */
    assertCurrent?: () => void;
    /** 所有准备/上传完成后、紧贴真正提交前持久化意图并复核授权。 */
    beforeSubmit?: () => Promise<void>;
    onImageOutput?: (output:ComfyImageOutput)=>Promise<void>;
    /** 记录服务已生成的文件，下载失败后仍可重读；不代表任务已成功回传。 */
    onGeneratedImages?: (urls:string[],texts:string[])=>void;
    strictImageDownload?: boolean;
    /** 本机启动配置给出的目录，仅用于已生成图片的回传恢复。 */
    localOutputRoots?: string[];
    signal?: AbortSignal;
    /** 上游图片（dataURL）：自动喂给图片参数 → LoadImage 节点 → 缺失的必填图片输入 */
    upstreamImages?: string[];
    /** 上游文本：模板没有文本参数时自动填入正面提示词入口 */
    upstreamTexts?: string[];
    /** 上游视频：自动上传并喂给 LoadVideo 类节点（SeedVR2 放大等视频工作流） */
    upstreamVideos?: string[];
    /** 上游音频：自动上传并喂给 LoadAudio 类节点（MiniMax H3 REF2VA 等音频参考工作流） */
    upstreamAudios?: string[];
    /** 子工作流分支 id；缺省只使用明确 default/唯一分支，失效 id 报错。 */
    variantId?: string;
    /**
     * 图片输入精确映射：入口 key（"nodeId.input"，与暴露参数 key 同构）→ 上游图 dataURL。
     * 指定了的入口精确用这张图；未映射的入口仍走默认顺序分配（旧行为零回归）。
     * 映射绑定的图必须仍在 upstreamImages 里——断线后不悄悄继续上传，提交前报错。
     */
    imageSlotMap?: Record<string, string>;
    /**
     * 文本输入映射：可编辑文本参数 key（"nodeId.input"）→ 上游文本来源（指定节点段 / 合并全部 / 不接入）。
     * 与 upstreamTextParts 配合每轮取实时输出；只覆盖本轮提交副本，手填值不动。
     */
    textInputMap?: Record<string, ComfyTextSource>;
    /** 上游文本段（带来源节点 id，与 upstreamTexts 同序）：文本映射按 nodeId 取段 */
    upstreamTextParts?: UpstreamTextPart[];
    /**
     * 片段时长（秒）：写入工作流的「时长槽位」——优先标签含 时长/duration/秒 的数字型暴露参数
     * （如 H3 模板的「时长（秒）」PrimitiveFloat），回退到标题含时长的节点上的字面量数字输入。
     * 只写「秒」语义槽位；帧数类输入（length/frames）交给工作流自己的秒→帧换算节点（如 H3 的自动对齐帧数）。
     */
    durationSec?: number;
  /**
   * 帧率（3.5 统一视频规格）：优先写标签含 帧率/fps/frame_rate 的数字型暴露参数；
   * 工作流只收总帧数（length/frames）时按 fps × durationSec 换算——必须用本段最终 FPS，
   * 不能沿用模板内部另一个 FPS 值（否则成片时长漂移）。
   */
  fps?: number;
    /**
     * 画幅与像素（导演台顶栏设置）：按模板暴露的参数形式写入——
     * 有「百万像素/megapixels」数字参数就写 mp；有「宽/高」数字参数对就写换算后的宽高；有「比例/aspect」文本参数就写比例串。
     */
    resolution?: { aspect?: string; mp?: number; width?: number; height?: number };
  } = {},
): Promise<ComfyRunResult> {
  const vosr2 = tpl.id === VOSR2_TEMPLATE_ID;
  let vosr2Upscale = VOSR2_DEFAULT_UPSCALE;
  if (vosr2) {
    // 必须在 object_info、上传、提交及任何图片读取之前拦截全局远程地址。
    assertVosr2LocalHost(host);
    if (paramValues[VOSR2_IMAGE_PARAM] !== undefined && paramValues[VOSR2_IMAGE_PARAM] !== "") {
      throw new Error("VOSR 2.0 请连接当前上游图片，不使用手工填写的 ComfyUI 文件名");
    }
    vosr2Upscale = Number(paramValues[VOSR2_UPSCALE_PARAM] ?? VOSR2_DEFAULT_UPSCALE);
    if (!Number.isInteger(vosr2Upscale) || vosr2Upscale < 2 || vosr2Upscale > 4) {
      throw new Error("VOSR 2.0 放大倍率须为 2–4 的整数");
    }
    paramValues = { ...paramValues, [VOSR2_UPSCALE_PARAM]: vosr2Upscale };
  }
  opts = normalizeAgentComfyTextInputs(opts);
  opts.signal?.throwIfAborted();
  const base = normalizeHost(host);
  if (!base) throw new Error("请先在「设置 → ComfyUI」中填写服务地址");

  // 1. 从选定输出提取依赖闭包，再写入本分支参数；旧无分支模板保留原行为。
  const variantId=resolveComfyVariantId(tpl,opts.variantId);
  const variant=activeVariant(tpl,variantId);
  const branchOutputIds=variant?.outputNodeIds.length?[...new Set(variant.outputNodeIds)]:undefined;
  const { wf: wfRaw, dangling } = extractAndPruneVariant(tpl, variantId);
  if (dangling.length) {
    const detail = dangling.slice(0, 3).map((d) => `#${d.from}.${d.input} → #${d.missing}`).join("；");
    throw new Error(
      `子工作流分支有 ${dangling.length} 处依赖节点不存在（如 ${detail}），请检查缺失节点或重新导入完整工作流`,
    );
  }
  // 兼容旧版本已导入的模板：前端分组开关不属于后端执行图。
  let wf: Record<string, ComfyWfNode> = Object.fromEntries(Object.entries(wfRaw).filter(([, n]) => !isComfyDisplayOnlyNode(n.class_type)));
  const assertBranchOutputs=()=>{
    const missing=branchOutputIds?.filter(id=>!wf[id]);
    if (missing?.length) throw new Error(`选定输出节点（${missing.map(id=>`#${id}`).join('、')}）已被忽略或因缺少素材不可用，请检查分支设置`);
  };
  assertBranchOutputs();
  const params = effectiveParams(tpl, variantId);
  const qwenInputs = prepareQwenImageInputs(wf);
  const seedInfo = await awaitComfyTask(fetchObjectInfo(host),opts.signal);
  const positiveTextEntries=new Set(analyzeCaps(wf).textEntries.filter(entry=>!entry.negative).map(entry=>`${entry.nodeId}.${entry.input}`));
  const outNodeId = effectiveOutputNodeId(tpl, variantId);
  const nodeTitle = (nid: string) => {
    const n = wf[nid];
    return n ? n._meta?.title ?? n.class_type : nid;
  };

  // 精确映射占用的图从队列扣除，避免同一张图被默认顺序再喂给别的入口
  // （同一张图映射给两个入口是允许的：ensureUploaded 有缓存，不会重复上传；NONE 哨兵不占图）
  const imageEntryKeys=new Set([
    ...params.filter(p=>p.kind==='image'&&wf[p.nodeId]).map(p=>p.key),
    ...Object.keys(wf).filter(id=>isImageLoaderClass(wf[id].class_type)).map(id=>`${id}.image`),
  ]);
  // 0. 输入映射对账（提交前）+ 文本覆盖/自动填充目标一次解析：
  //    参数列表与下方循环同源（当前分支有效 + object_info 在线矫正 combo），UI 覆盖状态与提交行为字面一致；
  //    图片映射断线 / 文本映射来源失效 → 明确报错，不把旧内容悄悄喂进工作流。
  //    只对账当前有效入口（imageEntryKeys / 当前分支有效参数），换分支或换模板后的旧键不参与、不误报。
  const textAnalysis = (() => {
    const preErrors: string[] = [];
    if (opts.imageSlotMap && opts.upstreamImages) {
      const ups = new Set(opts.upstreamImages);
      for (const [key, src] of Object.entries(opts.imageSlotMap)) {
        if (src === COMFY_SLOT_NONE || !imageEntryKeys.has(key) || ups.has(src)) continue;
        // 暴露图片参数有本地手填值时本地值严格优先（见下方参数循环），失效映射是惰性数据——
        // 不拦截、不上传；面板同步显示「本地值优先 · 来源已断开」中性提示，可在输入映射里清除。
        const ownMapped = paramValues?.[key];
        if (ownMapped !== undefined && ownMapped !== "") continue;
        const nid = key.split(".")[0];
        preErrors.push(`输入映射「${wf[nid] ? nodeTitle(nid) : key}」绑定的图片已不在当前上游（连线可能已断开），请更新输入映射`);
      }
    }
    // 在线矫正后的可编辑文本判定（与 enrichParamsWithCombo 相同的键清理规则），保证映射解析和循环不各说各话
    const liveTextParams = params.filter((p) => wf[p.nodeId]).map((p) => {
      const meta = comfyWidgetMeta(seedInfo, wf[p.nodeId].class_type, p.input);
      if (!meta) return p;
      const clean = { ...p };
      for (const key of ["options", "displayName", "tooltip", "min", "max", "step", "widget", "multiline"] as const) delete clean[key];
      return { ...clean, ...meta };
    });
    const analysis = analyzeTextInputs(
      liveTextParams,
      positiveTextEntries,
      paramValues,
      opts.upstreamTextParts ?? [],
      opts.textInputMap,
      // 导演台等旧调用只传 upstreamTexts：自动填充判定同时认两种形态，映射解析仍只认带来源的 parts
      { hasUpstreamText: !!(opts.upstreamTextParts?.length || opts.upstreamTexts?.length) },
    );
    preErrors.push(...analysis.errors);
    if (preErrors.length) throw new Error(preErrors.join("\n"));
    return analysis;
  })();
  // 精确映射占用的图先从默认队列扣除；但暴露图片参数有本地手填值时本地值严格优先，
  // 其映射本轮整体惰性（不报错、不占用绑定图）——绑定图留在队列里，仍可自动分配给其他空图片入口
  const mappedSrcs = new Set(Object.entries(opts.imageSlotMap ?? {}).filter(([key,src])=>{
    if (!imageEntryKeys.has(key) || src === COMFY_SLOT_NONE) return false;
    const own = paramValues?.[key];
    return own === undefined || own === "";
  }).map(([,src])=>src));
  const imgQueue = (opts.upstreamImages ?? []).filter((s) => !mappedSrcs.has(s));
  let imagesUsed = 0;
  let lastImageSrc: string | undefined;
  const uploadCache = new Map<string, string>();
  const ensureUploaded = async (dataUrl: string): Promise<string> => {
    opts.signal?.throwIfAborted();
    lastImageSrc = dataUrl;
    let name = uploadCache.get(dataUrl);
    if (!name) {
      if (vosr2) {
        const dims = await awaitComfyTask(imageDims(dataUrl), opts.signal);
        if (!dims) throw new Error("VOSR 2.0 无法读取原图尺寸，未上传或启动工作流");
        assertVosr2OutputSize(dims.w, dims.h, vosr2Upscale);
      }
      opts.onProgress?.(`上传图片到 ComfyUI…`);
      name = await awaitComfyTask(uploadImageToComfy(host, dataUrl,opts.onProgress),opts.signal);
      uploadCache.set(dataUrl, name);
    }
    imagesUsed++;
    return name;
  };

  const imageParamNodes = new Set<string>(); // 已由图片参数占用的节点
  const unfilledImgNodes = new Set<string>(); // 没喂到素材的图片入口节点：提交前连坐旁路（不跑模板占位图）
  let videosUsed = 0;
  let audiosUsed = 0;
  let hasTextParam = false;
  for (const p of params) {
    const node = wf[p.nodeId];
    if (!node) continue; // 节点被忽略/不存在
    const own = paramValues[p.key];
    if (p.kind === "image") {
      imageParamNodes.add(p.nodeId);
      let v = own !== undefined && own !== "" ? own : undefined;
      // 取值优先级：用户手填值（含非 data: 的已上传文件名）> 精确映射（imageSlotMap[p.key]）> 默认顺序（上游图队列）；NONE 哨兵 = 明确不给图
      const mapped = opts.imageSlotMap?.[p.key];
      if (typeof v === "string" && v.startsWith("data:")) v = await ensureUploaded(v);
      else if (v === undefined && mapped && mapped !== COMFY_SLOT_NONE) v = await ensureUploaded(mapped);
      else if (v === undefined && imgQueue.length) v = await ensureUploaded(imgQueue.shift()!);
      // 没素材的图片入口：不报错也不喂占位图——标记剔除，「有则生效、无则旁路」
      if (v === undefined) {
        unfilledImgNodes.add(p.nodeId);
        continue;
      }
      node.inputs[p.input] = v;
      continue;
    }
    const meta=comfyWidgetMeta(seedInfo,node.class_type,p.input)??p;
    if (p.kind === "text") {
      // 普通可编辑文本（下拉/组合枚举不参与文本映射，也不能吃自动上游文本）
      const editable = meta.widget!=="combo" && !meta.options?.length;
      const isPositive = positiveTextEntries.has(`${p.nodeId}.${p.input}`);
      if (editable && isPositive) hasTextParam = true;
      if (editable) {
        // 文本输入映射：指定来源 / 合并全部 → 覆盖本轮提交值（只写提交副本，手填值留在节点数据）
        const mapped = textAnalysis.values[p.key];
        if (mapped !== undefined) {
          node.inputs[p.input] = mapped;
          continue;
        }
        // 自动上游文本：与 UI 覆盖状态同一次解析（autoKey = 首个留空正向字段；不接入/已映射的不在此列）
        if (p.key === textAnalysis.autoKey && opts.upstreamTexts?.length) {
          node.inputs[p.input] = opts.upstreamTexts.join("\n");
          continue;
        }
      }
    }
    // 种子：留空 = 每次随机（与 ComfyUI 界面的「随机」同理）；填了数字 = 固定可复现
    if (p.kind === "seed") {
      const fixed = own !== undefined && own !== "" ? Number(own) : NaN;
      if (Number.isFinite(fixed)) node.inputs[p.input] = fixed;
      else {
        const seed = randomComfySeed(seedInfo, node.class_type, p.input);
        node.inputs[p.input] = seed;
        opts.onProgress?.(`随机种子 ${seed} → #${p.nodeId} ${nodeTitle(p.nodeId)}`);
      }
      continue;
    }
    const v = own !== undefined ? own : p.value;
    // 新版数字/布尔枚举按原始类型提交；仅兼容能唯一匹配的旧字符串快照。
    const exact=meta.options?.find(option=>Object.is(option,v));
    const legacy=typeof v==='string'?meta.options?.filter(option=>String(option)===v):undefined;
    const enumValue=exact!==undefined?exact:legacy?.length===1?legacy[0]:v;
    node.inputs[p.input] = meta.options?.length ? enumValue : p.kind === "number" || meta.widget==='number' || meta.widget==='slider' ? Number(v) : p.kind==='toggle'||meta.widget==='toggle' ? v===true||v===1||v==='true' : v;
  }

  // 1a-2. 未暴露成参数的种子输入（noise_seed/seed）也每次随机——模板 JSON 里存的是导出那刻的具体数字，
  //       不随机的话每轮都朝同一个方向出图；VOSR 实测模板例外，固定保留 seed=42。
  if (!vosr2) {
    const seedParams = new Set(params.filter((x) => x.kind === "seed").map((x) => `${x.nodeId}.${x.input}`));
    for (const [nid, node] of Object.entries(wf)) {
      for (const [k, v] of Object.entries(node.inputs ?? {})) {
        if (typeof v !== "number" || !/^(?:noise_)?seed$/i.test(k)) continue;
        if (seedParams.has(`${nid}.${k}`)) continue; // 已由暴露参数处理（固定或随机）
        const seed = randomComfySeed(seedInfo, node.class_type, k);
        node.inputs[k] = seed;
        opts.onProgress?.(`随机种子 ${seed} → #${nid} ${nodeTitle(nid)}`);
      }
    }
  }

  // 1b~1c. 统一视频规格（时长/帧率/分辨率）→ 工作流入口（纯函数 applyVideoSpecToWorkflow，
  //       在参数回填之后写，覆盖模板默认值与配方里的静态值——每段规格本来就各不相同）。
  //       报告每一项真实命中了哪些节点；没有入口的项进 warnings（调用方转 adjustment，绝不假装已应用）。
  let specReport: VideoSpecApplyReport | undefined;
  if (opts.durationSec || opts.fps || opts.resolution) {
    const info = opts.resolution?.aspect ? await awaitComfyTask(fetchObjectInfo(host),opts.signal) : null;
    specReport = applyVideoSpecToWorkflow(wf, params, { durationSec: opts.durationSec, fps: opts.fps, resolution: opts.resolution }, {
      onProgress: (m) => opts.onProgress?.(m),
      ...(info
        ? {
            aspectOptions: (classType: string) => comboOptionsFor(info,classType,'aspect_ratio'),
          }
        : {}),
    });
  }

  // 2a. 剩余上游图片 → 未被参数占用的 LoadImage 节点（精确映射优先，其余按编号顺序）
  {
    const fedLoaders = new Set<string>(); // 实际分到图的加载节点（其余旁路）
    const loaders = Object.keys(wf)
      .filter((id) => isImageLoaderClass(wf[id].class_type) && !imageParamNodes.has(id))
      .sort((a, b) => {
        const ai=qwenInputs.findIndex(e=>e.id===a), bi=qwenInputs.findIndex(e=>e.id===b);
        return ai>=0&&bi>=0 ? ai-bi : ai>=0 ? -1 : bi>=0 ? 1 : Number(a)-Number(b)||a.localeCompare(b);
      });
    for (const id of loaders) {
      const mapped = opts.imageSlotMap?.[`${id}.image`];
      if (mapped && mapped !== COMFY_SLOT_NONE) {
        wf[id].inputs.image = await ensureUploaded(mapped);
        fedLoaders.add(id);
        continue;
      }
      if (mapped === COMFY_SLOT_NONE) continue; // 明确不给图：入口留空（工作流端自行报错或走默认）
      if (!imgQueue.length) continue;
      wf[id].inputs.image = await ensureUploaded(imgQueue.shift()!);
      fedLoaders.add(id);
    }
    // 没分到图的非参数 LoadImage：模板默认占位图没有意义，一并标记旁路
    for (const id of loaders) if (!fedLoaders.has(id)) unfilledImgNodes.add(id);
  }

  // 2a-0. 「有则生效、无则连坐旁路」：没喂到素材的图片入口（含其专属下游）整条移出提交工作流，
  //        避免 REF2VA 把模板占位图当真实参考算进注意力（显存与时间都被无谓放大）
  if (unfilledImgNodes.size) {
    wf = pruneNodesWithServants(wf, unfilledImgNodes);
    opts.onProgress?.(`已旁路 ${unfilledImgNodes.size} 个无素材的图片入口`);
  }
  syncQwenImageMode(wf, paramValues);
  if (qwenInputs.length && imgQueue.length) throw new Error('Qwen 2.1 的图片入口不足：每个统一编码器最多接入 10 张参考图，请减少连接或调整输入映射');

  // 2a'. 上游视频 → LoadVideo 类节点（VHS_LoadVideo 等；输入名 video / file / video_path）。
  // 实际只保留前 N 个入口：模板里未被本次素材填充的默认 Video 2/3 必须连同拆分链旁路，
  // 否则它们会把模板自带完整视频重复送进 REF2VA，显著拖慢采样并污染动作参考。
  const vidQueue = [...(opts.upstreamVideos ?? [])];
  {
    const vLoaders = Object.keys(wf)
      .filter((id) => isVideoLoaderClass(wf[id].class_type))
      .sort((a, b) => Number(a) - Number(b) || a.localeCompare(b));
    const fedVideoLoaders = new Set<string>();
    for (const id of vLoaders) {
      if (!vidQueue.length) break;
      opts.onProgress?.("上传视频到 ComfyUI…");
      opts.signal?.throwIfAborted();
      const name = await awaitComfyTask(uploadVideoToComfy(host, vidQueue.shift()!),opts.signal);
      const inputs = wf[id].inputs;
      const key = ["video", "file", "video_path"].find((k) => k in inputs && !isConnection(inputs[k])) ?? "video";
      inputs[key] = name;
      fedVideoLoaders.add(id);
      opts.onProgress?.(`视频已接入 #${id} ${nodeTitle(id)}`);
    }
    if (vidQueue.length) {
      throw new Error(
        "已连接上游视频，但该工作流没有足够的视频加载节点（LoadVideo）。请在模板里加 VHS_LoadVideo 类节点，或断开视频连线。",
      );
    }
    videosUsed = fedVideoLoaders.size;
    const unfilledVideoNodes = new Set(vLoaders.filter((id) => !fedVideoLoaders.has(id)));
    if (unfilledVideoNodes.size) {
      wf = pruneNodesWithServants(wf, unfilledVideoNodes);
      opts.onProgress?.(`已旁路 ${unfilledVideoNodes.size} 个未使用的视频入口`);
    }
  }

  // 2a''. 上游音频 → LoadAudio 类节点；与视频相同，只保留真实填充的前 N 个入口。
  const audQueue = [...(opts.upstreamAudios ?? [])];
  {
    const aLoaders = Object.keys(wf)
      .filter((id) => isAudioLoaderClass(wf[id].class_type))
      .sort((a, b) => Number(a) - Number(b) || a.localeCompare(b));
    const fedAudioLoaders = new Set<string>();
    for (const id of aLoaders) {
      if (!audQueue.length) break;
      opts.onProgress?.("上传音频到 ComfyUI…");
      opts.signal?.throwIfAborted();
      const name = await awaitComfyTask(uploadAudioToComfy(host, audQueue.shift()!),opts.signal);
      const inputs = wf[id].inputs;
      const key = ["audio", "file", "audio_path"].find((k) => k in inputs && !isConnection(inputs[k])) ?? "audio";
      inputs[key] = name;
      fedAudioLoaders.add(id);
      opts.onProgress?.(`音频已接入 #${id} ${nodeTitle(id)}`);
    }
    if (audQueue.length) {
      throw new Error(
        "已连接上游音频，但该工作流没有足够的音频加载节点（LoadAudio）。请在模板里加 LoadAudio 节点，或断开音频连线。",
      );
    }
    audiosUsed = fedAudioLoaders.size;
    const unfilledAudioNodes = new Set(aLoaders.filter((id) => !fedAudioLoaders.has(id)));
    if (unfilledAudioNodes.size) {
      wf = pruneNodesWithServants(wf, unfilledAudioNodes);
      opts.onProgress?.(`已旁路 ${unfilledAudioNodes.size} 个未使用的音频入口`);
    }
  }
  opts.onProgress?.(`参考入口已对齐：图片 ${imagesUsed} 路、视频 ${videosUsed} 路、音频 ${audiosUsed} 路；其余入口已旁路`);
  assertBranchOutputs();

  // 2b. 模板没有文本参数时，把上游文本填入正面提示词入口
  if (!hasTextParam && opts.upstreamTexts?.length) {
    const entry = analyzeCaps(wf).textEntries.find((t) => !t.negative);
    if (entry) {
      wf[entry.nodeId].inputs[entry.input] = opts.upstreamTexts.join("\n");
      opts.onProgress?.(`上游文本已填入 #${entry.nodeId} ${nodeTitle(entry.nodeId)}`);
    }
  }

  // 2c. 提交前校验（object_info 说明书）：补默认值 / 自动注入图片入口 / 中文报缺
  const info = await awaitComfyTask(fetchObjectInfo(host),opts.signal);
  if (info) {
    const problems: string[] = [];
    let inj = 0;
    for (const [nid, node] of Object.entries(wf)) {
      const spec = info[node.class_type];
      if (!spec) {
        problems.push(`#${nid} ${nodeTitle(nid)}：本机 ComfyUI 未安装节点类型「${node.class_type}」，请先安装对应的自定义节点插件`);
        continue;
      }
      const required = (spec.input?.required ?? {}) as Record<string, unknown[]>;
      for (const [input, def] of Object.entries(required)) {
        const cur = node.inputs[input];
        // AUTOGROW 类自定义输入（如 ComfyMathExpression 的 values）：前端格式里子输入槽名是「values.a」
        // 带点形式，object_info 登记的却是「values」——带点子输入在即视为已提供，原样交给 ComfyUI 校验
        // （同一工作流在 ComfyUI 界面能跑，服务端自然认这种槽名）
        const dottedChild =
          cur === undefined && Object.keys(node.inputs).some((k) => k.startsWith(`${input}.`));
        const broken = (cur === undefined && !dottedChild) || (isConnection(cur) && !wf[cur[0]]);
        if (!broken) continue;
        const t = def?.[0];
        if (Array.isArray(t)) {
          if (t.length) node.inputs[input] = t[0]; // 下拉选项 → 取第一项
          continue;
        }
        const dflt = (def?.[1] as { default?: unknown } | undefined)?.default;
        if (dflt !== undefined) {
          node.inputs[input] = dflt; // 普通控件 → 用默认值
          continue;
        }
        if (t === "IMAGE") {
          // 缺图片输入：自动注入一个 LoadImage 节点接上游图片
          const src = imgQueue.shift() ?? lastImageSrc;
          if (src) {
            const name = await ensureUploaded(src);
            const iid = `momo_in_${++inj}`;
            wf[iid] = { class_type: "LoadImage", inputs: { image: name, upload: "image" }, _meta: { title: "MOMO 传入图片" } };
            node.inputs[input] = [iid, 0];
            opts.onProgress?.(`已自动补入图片 → #${nid} ${nodeTitle(nid)}`);
          } else {
            problems.push(`#${nid} ${nodeTitle(nid)}：必填图片输入「${input}」没有来源——请连接上游图片节点`);
          }
        } else if (typeof t === "string") {
          problems.push(`#${nid} ${nodeTitle(nid)}：必填输入「${input}」（${t}）缺失或指向被忽略的节点`);
        }
      }
    }
    if (problems.length) throw new Error(`工作流无法运行：\n${problems.join("\n")}`);
  }

  // 2d. 上游连了图片却全程没用上 → 明确报错（否则模型只会"看不见"图，产出无关结果）
  if ((opts.upstreamImages?.length ?? 0) > 0 && imagesUsed === 0) {
    throw new Error(
      "已连接上游图片，但该工作流没有任何图片入口（无 LoadImage 节点、也没有空缺的图片输入）。请在模板编辑器的示意图中检查，或断开图片连线。",
    );
  }

  // 3. 先开 WebSocket（提交前连上才能收到从头开始的执行消息），再提交
  opts.signal?.throwIfAborted();
  const clientId = `momo-${uid(8)}`;
  // 冻结本次真正发送的最终副本，审核回调或后续对象变化不能改写其SHA含义。
  const submission=await prepareComfySubmission(wf,clientId);
  opts.signal?.throwIfAborted();
  let promptId: string | undefined, providerJob: AgentProviderJob | undefined;
  let receiptRecorded = false;
  const sock = openProgressSocket(base, clientId, wf, () => promptId, opts.onProgress);
  try {
    await opts.beforeSubmit?.();
    opts.signal?.throwIfAborted();
    const resp = await xfetch(`${base}/prompt`, {
      signal:opts.signal,
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: submission.body,
    });
    if (!resp.ok) throw new Error(comfySubmitError(resp.status, await readErrorBody(resp)));
    const j = await resp.json();
    if (j.error) throw new Error(`ComfyUI 拒绝了工作流: ${JSON.stringify(j.error).slice(0, 300)}`);
    promptId = j.prompt_id;
    if (!promptId) throw new Error("ComfyUI 未返回 prompt_id");
    providerJob = { kind: "comfy", host: base, id: promptId, acceptedAt: Date.now(), outputNodeIds: branchOutputIds, outputNodeId: outNodeId, workflowNodeIds: submission.workflowNodeIds, workflowSHA256:submission.workflowSHA256 };
    validateComfyJob(providerJob);
    await opts.onProviderJob?.(providerJob);
    await opts.onPromptId?.(promptId);
    receiptRecorded = true;
    opts.signal?.throwIfAborted();
    opts.onProgress?.("已加入队列…");

    // 4. 轮询 history 收尾（完成判定始终以 history 为准，WS 只负责进度展示）
    const sleep = (ms: number) =>
      new Promise<void>((res, rej) => {
        if(opts.signal?.aborted){rej(new Error("已取消"));return;}
        const abort = () => {
          clearTimeout(t);
          rej(new Error("已取消"));
        };
        const t = setTimeout(()=>{opts.signal?.removeEventListener('abort',abort);res();}, ms);
        opts.signal?.addEventListener("abort", abort, {once:true});
      });

    // 30 分钟上限（2500 × 1.2s）：H3 一段 ~500s，叠加排队等待与「每段后清显存」的模型重载，
    // 旧的 12 分钟上限会在长任务上误判超时 → 报错重试 → 队列越堆越卡（恶性循环）
    for (let i = 0; i < 2500; i++) {
      await sleep(1200);
      const hr = await xfetch(`${base}/history/${promptId}`,{signal:opts.signal});
      if (!hr.ok) continue;
      const hj = await hr.json();
      opts.signal?.throwIfAborted();
      const entry = hj[promptId];
      if (!entry) {
        // 尚未完成；WS 不可用时才用队列位置凑合个文案
        if (!sock.live() && i % 4 === 0) {
          try {
            const q = await (await xfetch(`${base}/queue`,{signal:opts.signal})).json();
            const pending = (q.queue_pending ?? []).length;
            const running = (q.queue_running ?? []).length;
            opts.onProgress?.(pending > 0 ? `排队中（前面还有 ${pending} 个任务）` : running > 0 ? "正在生成…" : "等待中…");
          } catch {
            /* 忽略 */
          }
        }
        continue;
      }
      const status = entry.status?.status_str;
      if (status === "error") {
        const msg = JSON.stringify(entry.status?.messages ?? []).slice(0, 300);
        throw Object.assign(new Error(`供应商任务失败（ComfyUI history.status=error）: ${msg}`), { providerTaskFailed: true });
      }
      return await readComfyHistoryOutputs(base, promptId, entry, providerJob!, opts, specReport);
    }
    throw new Error("ComfyUI 执行超时");
  } finally {
    sock.close();
    if (opts.cancelOnAbort && providerJob && (opts.signal?.aborted || !receiptRecorded)) {
      const cancellation = await cancelComfyJob(providerJob);
      providerJob = { ...providerJob, cancellation };
      // 保存取消回执不使用已中止的signal；保存失败仍保留原unknown账本，不触发补跑。
      await opts.onProviderJob?.(providerJob).catch(() => {});
    }
  }
}

/** 把暴露参数转为默认值映射 */
export function defaultParamValues(params: ComfyExposedParam[]): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  for (const p of params) out[p.key] = p.value as string | number | boolean;
  return out;
}
