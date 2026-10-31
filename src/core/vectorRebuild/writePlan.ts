/**
 * 矢量重建 · 原位写回分派（纯函数，供 apply 与 node 快测共用）
 *
 * 规则与 src/core/nodeEdit.ts 的 writeMainImage 严格一致（契约 CONTRACT.md：
 * 「生成/Comfy/角色卡当前槽须按既有 writeMainImage 规则，不能只支持 src
 * 却对所有节点暴露假成功」）：同样的类型白名单、同样的拒绝条件、同样的
 * 真实结果槽选择。任何不在白名单内的节点类型（矢量/合成/组/文字…）一律
 * 抛错，绝不假装成功。这里只产出 patch，真正落盘由 apply 经 boardStore
 * updateData(commit+historyStep) 完成。
 */
import type { AppNode } from "../types";
import { CHAR_DELIVERABLES } from "../charPresets";

/** 支持原位图片编辑的节点类型（与 nodeEdit.writeMainImage 白名单同步） */
export const VECTOR_REBUILD_EDITABLE_KINDS = [
  "image",
  "imageGen",
  "comfy",
  "relight",
  "multiAngle",
  "enhanceLocal",
  "ecomImage",
  "charCard",
] as const;

/**
 * 计算「把当前主图替换为 url」的 data patch。
 * @param node    目标节点（任意类型，不支持的一律抛错）
 * @param current nodeMainImage 当前值（apply 侧以同一份快照传入，保证守卫与写入同源）
 * @param url     新的结果图（持久资产 URL / dataURL）
 */
export function planVectorRebuildPatch(
  node: AppNode,
  current: string,
  url: string,
): Record<string, unknown> {
  const d = node.data as Record<string, unknown>;
  // 合成、矢量和导演台封面由各自数据决定，不能用通用位图编辑覆盖；
  // outMode=prompt 是纯提示词输出；角色卡未启用图片生成时也没有可写槽。
  if (
    !VECTOR_REBUILD_EDITABLE_KINDS.includes(String(node.type) as (typeof VECTOR_REBUILD_EDITABLE_KINDS)[number]) ||
    d.outMode === "prompt" ||
    (node.type === "charCard" && d.outMode === undefined && d.genImages === false)
  ) {
    throw new Error("当前节点不支持原位图片编辑");
  }
  if (!current) throw new Error("当前节点没有可编辑的图片");
  const patch: Record<string, unknown> = { status: "done", error: undefined };
  if (node.type === "image") {
    patch.src = url;
  } else if (node.type === "enhanceLocal") {
    patch.result = url;
  } else if (node.type === "ecomImage") {
    if (d.result === current) patch.result = url;
    else {
      const slides = Array.isArray(d.slides) ? d.slides : [];
      const index = slides.findIndex((slide) => slide && typeof slide === "object" && (slide as { img?: unknown }).img === current);
      if (index < 0) throw new Error("当前长图切片已变化，请重新打开图片编辑");
      patch.slides = slides.map((slide, i) => (i === index ? { ...(slide as object), img: url } : slide));
    }
  } else if (node.type === "charCard") {
    const selected = Array.isArray(d.deliverables) ? d.deliverables : [];
    const results = d.results && typeof d.results === "object" && !Array.isArray(d.results) ? (d.results as Record<string, unknown>) : {};
    const key = CHAR_DELIVERABLES.find(
      (item) =>
        selected.includes(item.value) &&
        Array.isArray(results[item.value]) &&
        (results[item.value] as unknown[]).includes(current),
    )?.value;
    if (!key) throw new Error("当前角色素材已变化，请重新打开图片编辑");
    const images = results[key] as unknown[];
    const index = images.indexOf(current);
    patch.results = { ...results, [key]: images.map((src, i) => (i === index ? url : src)) };
  } else {
    const results = Array.isArray(d.results) ? [...d.results] : [];
    const picked = Number.isInteger(d.picked) ? Number(d.picked) : 0;
    // 与预览相同：陈旧选择或损坏首项回退到真实保留的图片，不新增隐藏结果。
    const index = results[picked] === current ? picked : results.indexOf(current);
    if (index < 0) throw new Error("当前图片已变化，请重新打开图片编辑");
    results[index] = url;
    patch.results = results;
    patch.picked = index;
  }
  return patch;
}
