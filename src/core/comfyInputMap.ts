/**
 * ComfyUI 输入映射的纯解析层（无 store / 网络依赖，node --experimental-strip-types 可直测）。
 *  - 文本：analyzeTextInputs 把 ComfyData.textInputMap + 实时上游文本解析成
 *    「本轮各字段应覆盖的文本 / UI 状态 / 自动填充目标 / 失效错误」；
 *    提交器（runComfyTemplate）与参数面板共用同一份结果——autoKey 即参数循环里自动吃上游文本的字段，
 *    两边不允许各写一份判定。
 *  - 图片：resolveImageAssignments 预演提交器的默认分配顺序（显式映射占用扣除后，剩余上游图按入口顺序分配；
 *    本地手填值非空的入口不参与分配且其映射不扣队列），输入映射弹卡与参数面板的「已从上游获取内容」状态同源。
 */
import type { ComfyExposedParam, ComfyTextSource } from "./types";

/** imageSlotMap 的哨兵值：明确「这个入口不喂图」（区别于 undefined = 走默认顺序分配） */
export const COMFY_SLOT_NONE = "__none__";

/** 上游文本段（nodeId 供映射定位，from 为来源节点显示名，text 为该段实时输出） */
export type UpstreamTextPart = { nodeId: string; from?: string; text: string };

/** 普通可编辑文本参数：下拉/组合枚举（有 options 或声明 combo）不能作为自由文本映射目标 */
export function isEditableTextParam(p: ComfyExposedParam): boolean {
  return p.kind === "text" && p.widget !== "combo" && !p.options?.length;
}

/** 单字段映射状态：auto = 留空正向提示词自动合并上游（旧规则）；mapped/merge = 本轮被上游替换 */
export type TextOverrideState =
  | { how: "auto" }
  | { how: "mapped"; sourceFrom?: string; segment: number; text: string }
  | { how: "merge" }
  | { how: "error"; message: string };

export type TextInputAnalysis = {
  /** 受上游影响的字段状态（未列入 = 用本地值/模板默认值，照旧提交） */
  states: Record<string, TextOverrideState>;
  /** 本轮提交应覆盖的文本（仅 mapped/merge 成功项；调用方只写提交副本，不落盘） */
  values: Record<string, string>;
  /** 将自动吃上游文本的字段（首个留空的正向可编辑文本；无则 undefined）——提交循环直接比对 key */
  autoKey?: string;
  /** 来源失效等错误（含字段名），提交器在提交前抛出 */
  errors: string[];
};

const paramLabel = (p: ComfyExposedParam) => {
  const t = p.label?.trim();
  // 模板编辑器存的 label 形如「#3 · 正向提示词」，尾段与输入名相同视为默认名，改用 key 更稳
  return t && t !== p.input ? t : `${p.nodeId}.${p.input}`;
};

/**
 * 解析文本输入映射（纯函数，提交器与 UI 同源）：
 *  - 指定来源：取该上游节点当前第 index 段文本（每轮实时输出，绝不持久化旧文本）；
 *    节点已无文本输出（断线/未运行）或段号越界记错误；
 *  - 合并全部：全部上游文本换行合并；上游无文本记错误；
 *  - 不接入：不吃自动上游文本，保持本地值（不得回退自动）；
 *  - 自动（未映射）：正向提示词字段中首个「本地留空」者自动吃上游全部文本——即 autoKey；
 *    已被映射/不接入的字段跳过且不占首次名额，本地有值的字段不会被覆盖。
 * positiveKeys 为 analyzeCaps 得出的正向文本入口 key（"nodeId.input"）；values 传本地参数值；
 * params 须传与提交循环同源的参数列表（当前分支有效 + 已按 object_info 矫正 combo 的成员）。
 * opts.hasUpstreamText 显式声明上游是否有文本（缺省按 parts 判断）——提交器同时收 upstreamTexts 与
 * parts 两种形态，导演台等旧调用只传 upstreamTexts，自动填充判定不能只看 parts。
 */
export function analyzeTextInputs(
  params: ComfyExposedParam[],
  positiveKeys: ReadonlySet<string>,
  values: Record<string, string | number | boolean> | undefined,
  parts: UpstreamTextPart[],
  map: Record<string, ComfyTextSource> | undefined,
  opts?: { hasUpstreamText?: boolean },
): TextInputAnalysis {
  const hasUpstreamText = opts?.hasUpstreamText ?? parts.length > 0;
  const states: Record<string, TextOverrideState> = {};
  const values2: Record<string, string> = {};
  const errors: string[] = [];
  let autoKey: string | undefined;
  for (const p of params) {
    if (!isEditableTextParam(p)) continue;
    const label = paramLabel(p);
    const spec = map?.[p.key];
    if (spec && spec.from !== "none") {
      if (spec.from === "merge") {
        if (!parts.length) {
          const message = `文本映射「${label}」设为合并全部上游文本，但当前上游没有文本输出`;
          errors.push(message);
          states[p.key] = { how: "error", message };
        } else {
          values2[p.key] = parts.map((x) => x.text).join("\n");
          states[p.key] = { how: "merge" };
        }
        continue;
      }
      const index = spec.index ?? 0;
      const hits = parts.filter((x) => x.nodeId === spec.nodeId);
      const hit = hits[index];
      if (hit) {
        values2[p.key] = hit.text;
        states[p.key] = { how: "mapped", sourceFrom: hit.from, segment: index + 1, text: hit.text };
      } else {
        const message = hits.length
          ? `文本映射「${label}」指定的来源只有 ${hits.length} 段文本，没有第 ${index + 1} 段`
          : `文本映射「${label}」指定的上游来源（节点 ${spec.nodeId}）当前没有文本输出，可能已断开或未运行`;
        errors.push(message);
        states[p.key] = { how: "error", message };
      }
      continue;
    }
    // 自动：仅正向入口、本地留空、且是首个符合者（映射过 / 不接入的字段不参与，也不占首次名额）
    if (!spec && positiveKeys.has(p.key) && autoKey === undefined) {
      const own = values?.[p.key];
      if ((own === undefined || own === "") && hasUpstreamText) autoKey = p.key;
    }
  }
  if (autoKey) states[autoKey] = { how: "auto" };
  return { states, values: values2, autoKey, errors };
}

export type ImageAssignments = {
  /** 入口 key → 本轮将拿到的上游图（undefined = 本轮无图：NONE、无剩余或映射断线） */
  assignments: Record<string, string | undefined>;
  /** 显式映射绑定但已不在当前上游的图（提交器会先报错；UI 标「来源已断开」） */
  stale: Array<{ key: string; src: string }>;
};

/**
 * 预演图片入口的最终分配（与 runComfyTemplate 的默认队列同序）：
 * 显式映射占用的图先从队列扣除，剩余上游图按入口顺序（暴露图片参数 → 未占用 LoadImage）依次分配；
 * 断线的映射不占队列（提交器在提交前会报错，这里只作状态展示）。
 * values 传本地参数值（branchParams）：暴露图片参数的「本地手填值」优先于映射与队列（提交器语义）——
 * 本地值非空的入口不参与预演分配、其映射（无论是否断线）不扣队列，绑定图仍可自动分配给其他空入口；
 * 断线映射仍记入 stale 供 UI 提示清除（本地值优先时提交器不拦截，否则提交前报错）。
 */
export function resolveImageAssignments(
  entries: readonly { key: string }[],
  upstreamImages: readonly string[],
  map: Record<string, string> | undefined,
  values?: Record<string, string | number | boolean> | undefined,
): ImageAssignments {
  const hasLocal = (key: string) => {
    const v = values?.[key];
    return v !== undefined && v !== "";
  };
  const assignments: Record<string, string | undefined> = {};
  const stale: ImageAssignments["stale"] = [];
  const mapped = new Set<string>();
  for (const e of entries) {
    const src = map?.[e.key];
    if (!src || src === COMFY_SLOT_NONE) continue;
    if (upstreamImages.includes(src)) {
      if (!hasLocal(e.key)) mapped.add(src); // 本地值优先：映射本轮惰性，不扣队列
    } else stale.push({ key: e.key, src });
  }
  const queue = upstreamImages.filter((s) => !mapped.has(s));
  let i = 0;
  for (const e of entries) {
    if (hasLocal(e.key)) continue; // 本地值优先：该入口本轮吃本地值，不参与映射/队列预演
    const src = map?.[e.key];
    if (src === COMFY_SLOT_NONE) continue;
    if (src && upstreamImages.includes(src)) assignments[e.key] = src;
    else if (src) continue; // 断线映射：不占队列、不预演分配
    else if (i < queue.length) assignments[e.key] = queue[i++];
  }
  return { assignments, stale };
}
