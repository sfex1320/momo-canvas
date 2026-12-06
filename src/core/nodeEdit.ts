import {beginTask,endTask,taskSignal,isAbortError,abortNode,updateTask} from "./runControl";
import { denoiseLocal } from "./denoiseLocal";
/**
 * 节点图片直接编辑引擎 — 悬浮工具条「编辑」的执行层：
 *  聚焦裁剪：节点图上框选 → 裁出局部，输出一个新图片节点（保持连线语境）；
 *  局部重绘：节点图上涂抹蒙版 → 只重绘选区，结果就地写回本节点；
 *  扩图 / 尺寸调整：弹卡参数 → 结果就地写回本节点；模型高清改由放大节点输出新结果。
 * 「就地写回」规则：图片节点换 src；生成/打光/多角度等节点替换当前选中的结果图（commit 入撤销历史，Ctrl+Z 可回退）。
 */
import { useBoard } from "./stores/boardStore";
import { resolveModelCard, useSettings } from "./stores/settingsStore";
import { pushError, toast, useUi } from "./stores/uiStore";
import { useAssets } from "./stores/assetStore";
import { generateImage } from "./imageGeneration";
import { autoSaveImage } from "./services/imageSaver";
import { imageDims } from "./imageInfo";
import { imageFamily, nearestAspect, normalizeImageSize } from "./modelMeta";
import { presetById, buildGridPrompt, gridSizePatch } from "./gridPresets";
import { tileLayout } from "./gridGeometry";
import { splitGridCells, type GridCell } from "./gridSplitPixels";
export { splitGridCells } from "./gridSplitPixels";
export type { GridCell } from "./gridSplitPixels";
import { stitchGrid } from "./stitchCanvas";
import type { AiPreset } from "./aiPresets";
import { composeInpaint, composeOutpaint, editComposePlan, chromaKey, cropByRect, flattenToSolid, maskCoverage } from "./maskCanvas";
import { buildInpaintEditRequest, buildOutpaintEditRequest } from "./paidImageEditCore";
import type { ResizeOrigin } from "./resizeOrigin";
import { elementRedrawSelfPrompt, elementTextPrompt, enhanceInstruct } from "./editPrompts";
import { errMsg,uid } from "./utils";
import { estimateNodeSize, findNodePlacement } from "./nodePlacement";
import { notifyDone } from "./sound";
import { composeMarkedImage } from "./markCanvas";
import { CHAR_DELIVERABLES } from "./charPresets";
import type { AppNode, EditChannel, EnhanceParams, ImageData, LastEditReport, ModelCard, OutpaintPads, ResizeParams } from "./types";
import type { ImageGenReq } from "./services/imageGen";

import { nodeMainImage } from "./nodeImages";
export { nodeMainImage } from "./nodeImages";

function imageSlot(node: AppNode, current: string): string {
  const d = node.data;
  if (node.type === 'image') return 'src';
  if (node.type === 'enhanceLocal') return 'result';
  if (node.type === 'ecomImage') return d.result === current ? 'result' : 'slides/' +
    (Array.isArray(d.slides) ? d.slides.findIndex(s => s?.img === current) : -1);
  if (node.type === 'charCard') {
    const results = d.results as Record<string, unknown[]> | undefined;
    const key = CHAR_DELIVERABLES.find(item => Array.isArray(d.deliverables) && d.deliverables.includes(item.value) &&
      Array.isArray(results?.[item.value]) && results[item.value].includes(current))?.value;
    return key ? 'results/' + key + '/' + results![key].indexOf(current) : '';
  }
  const results = Array.isArray(d.results) ? d.results : [];
  const picked = Number.isInteger(d.picked) ? Number(d.picked) : 0;
  const index = results[picked] === current ? picked : results.indexOf(current);
  return index < 0 && current === d.result ? 'result' : 'results/' + index;
}

/** 就地写回主图（commit：可 Ctrl+Z 撤销到编辑前） */
function writeMainImage(id: string, url: string, lastEditReport?: LastEditReport, resizeOrigin?: ResizeOrigin) {
  assertMediaCurrent(id);
  const s = mediaBoard(id);
  const node = s.nodes.find((n) => n.id === id);
  if (!node) return;
  const d = node.data as Record<string, unknown>;
  // 合成、矢量和导演台封面由各自数据决定，不能用通用位图编辑覆盖。
  if (!["image", "imageGen", "imageEdit", "comfy", "relight", "multiAngle", "enhanceLocal", "ecomImage", "charCard"].includes(String(node.type)) ||
      d.outMode === "prompt" || (node.type === "charCard" && d.outMode === undefined && d.genImages === false)) {
    throw new Error("当前节点不支持原位图片编辑");
  }
  const current = nodeMainImage(node, s.nodes, s.edges);
  if (!current) throw new Error("当前节点没有可编辑的图片");
  const patch: Record<string, unknown> = { status: "done", error: undefined, ...(lastEditReport ? { lastEditReport } : {}) };
  if (node.type === "imageEdit") Object.assign(patch, { productionReady: false, agentSummary: "结果已编辑 · 需要重新检查", imageEditFacts: undefined, derivedAssetIds: undefined });
  if (resizeOrigin || d.resizeOrigins) {
    const origins = { ...(d.resizeOrigins as Record<string, ResizeOrigin> | undefined) };
    const slot = imageSlot(node, current);
    if (resizeOrigin) origins[slot] = resizeOrigin;
    else delete origins[slot];
    patch.resizeOrigins = Object.keys(origins).length ? origins : undefined;
  }
  if (node.type === "image") patch.src = url;
  else if (node.type === "enhanceLocal") patch.result = url;
  else if (node.type === "ecomImage") {
    if (d.result === current) patch.result = url;
    else {
      const slides = Array.isArray(d.slides) ? d.slides : [];
      const index = slides.findIndex(slide => slide && typeof slide === "object" && slide.img === current);
      if (index < 0) throw new Error("当前长图切片已变化，请重新打开图片编辑");
      patch.slides = slides.map((slide, i) => i === index ? { ...slide, img: url } : slide);
    }
  } else if (node.type === "charCard") {
    const selected = Array.isArray(d.deliverables) ? d.deliverables : [];
    const results = d.results && typeof d.results === "object" && !Array.isArray(d.results) ? d.results as Record<string, unknown> : {};
    const key = CHAR_DELIVERABLES.find(item => selected.includes(item.value) && Array.isArray(results[item.value]) &&
      (results[item.value] as unknown[]).includes(current))?.value;
    if (!key) throw new Error("当前角色素材已变化，请重新打开图片编辑");
    const images = results[key] as unknown[];
    const index = images.indexOf(current);
    patch.results = { ...results, [key]: images.map((src, i) => i === index ? url : src) };
  } else if (d.result === current && !(Array.isArray(d.results) && d.results.includes(current))) {
    patch.result = url;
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
  const scope=mediaScopes.get(id);if(scope)scope.written=true;
  try{s.updateData(id, patch, { commit: true,boardId:scope?.boardId });}catch(error){if(scope)scope.written=false;throw error;}
}

async function maybeAutoSave(images: string[], meta: { prompt?: string; model?: string }) {
  const { save } = useSettings.getState().settings;
  if (!save.autoSave) return;
  try {
    let last = "";
    for (const img of images) last = await autoSaveImage(img, save, meta);
    if (last) toast(`已自动保存 ${images.length} 张 → ${last}`, "ok");
  } catch (e) {
    toast(`自动保存失败：${errMsg(e)}`, "err");
  }
}

function editSourceLabel(id: string): string {
  const data = mediaBoard(id).nodes.find(n => n.id === id)?.data as Record<string, unknown> | undefined;
  return String(data?.name || data?.title || data?.prompt || "图片");
}

/** 成品已经写入后才收录；图库失败进入报错中心，不回滚或中断编辑。 */
async function collectEditResults(id: string, operation: string, results: Array<{ src: string; nodeId?: string; group?: import('./stores/assetStore').CollectInput['group'] }>, boardId = mediaScopes.get(id)?.boardId ?? useBoard.getState().activeId, source = editSourceLabel(id)): Promise<boolean> {
  let complete = true;
  for (const result of results) {
    try {
      const assertCurrent = () => {
        mediaScopes.get(id)?.signal.throwIfAborted();
        const state = useBoard.getState(), board = state.activeId === boardId ? state : state.boards[boardId];
        const output = board?.nodes.find(n => n.id === result.nodeId);
        if (result.nodeId && (!output || nodeMainImage(output, board?.nodes, board?.edges) !== result.src))
          throw new DOMException('编辑成品已变化，停止旧结果收录', 'AbortError');
      };
      assertCurrent();
      const asset = await useAssets.getState().collect({ ...result, group: result.group ?? mediaScopes.get(id)?.assetGroup, kind: "image", model: operation, prompt: `${source} · ${operation}`, boardId, deduplicate: true }, { assertCurrent });
      if (!asset) { complete = false; pushError("资产收录", `${operation}已完成，但未能存入资产库，可稍后手动收录`); }
      else if (result.nodeId) {
        const state = useBoard.getState(), board = state.activeId === boardId ? state : state.boards[boardId];
        const node = board?.nodes.find(n => n.id === result.nodeId);
        if (node && nodeMainImage(node, board.nodes, board.edges) === result.src) {
          const detail = String(node.data.reportDetail || '');
          if (!detail.includes('已存入资产库')) state.updateData(result.nodeId, { reportDetail: [detail, '已存入资产库'].filter(Boolean).join('\n') }, { boardId, result: true });
        }
      }
    } catch (error) { complete = false; if (!isAbortError(error)) pushError("资产收录", `${operation}已完成：${errMsg(error)}`); }
  }
  return complete;
}

/** 手动保存当前可见图片；冻结画布和主图，旧菜单不能收录后来替换的内容。 */
export async function saveNodeImageToAssets(id: string): Promise<void> {
  const captured = useBoard.getState(), boardId = captured.activeId;
  const node = captured.nodes.find(n => n.id === id), src = nodeMainImage(node, captured.nodes, captured.edges);
  if (!src || !node) return;
  const source = editSourceLabel(id);
  const assertCurrent = () => {
    const state = useBoard.getState(), board = state.activeId === boardId ? state : state.boards[boardId];
    const current = board?.nodes.find(n => n.id === id);
    if (!current || current.data.status === 'running' || nodeMainImage(current, board?.nodes, board?.edges) !== src)
      throw new DOMException('图片已变化，未收录旧内容', 'AbortError');
  };
  try {
    assertCurrent();
    const asset = await useAssets.getState().collect({ src, kind: src.startsWith('data:image/svg+xml') ? 'vector' : 'image', nodeId: id, boardId, name: source,
      prompt: `${source} · 手动收录`, model: '手动收录', deduplicate: true }, { assertCurrent });
    assertCurrent();
    if (!asset) throw Error('未能保存当前图片');
    toast('已保存到资产库', 'ok');
  } catch (error) { if (!isAbortError(error)) pushError('资产收录', errMsg(error)); }
}

async function collectGridResults(srcId: string, cells: GridCell[], xs: number[], ys: number[], operation: string, ids: string[], boardId: string) {
  const groupId = `edit:${boardId}:${srcId}:${operation}:${xs.join(',')}:${ys.join(',')}`;
  return collectEditResults(srcId, operation, cells.map((cell, i) => ({ src: cell.dataUrl, nodeId: ids[i], group: {
    groupId, groupLabel: `${editSourceLabel(srcId)} · ${operation}`, groupKind: 'generation', groupSlot: `tile-r${cell.r + 1}c${cell.c + 1}`, groupCover: i === 0,
  } })), boardId);
}

/** 模型类编辑通用收尾：生成记录 + 资产库 + 自动保存 + 完成提示 */
async function finishNodeEdit(id: string, source: string, results: string[], prompt: string, cardName: string, cardModel: string, outputId = id) {
  const local = cardModel.startsWith('local/');
  const label = source === '图片标记' ? '标记合成' : source;
  const boardId = mediaScopes.get(id)?.boardId ?? useBoard.getState().activeId;
  const groupId = results.length > 1 ? `edit:${boardId}:${id}:${source}` : undefined;
  for (const src of results) {
    useUi.getState().addGallery({ kind: "image", src, prompt, model: cardModel, nodeId: id });
  }
  await collectEditResults(id, local ? label : cardName, results.map((src, i) => ({ src, nodeId: outputId,
    ...(groupId ? { group: { groupId, groupLabel: source, groupKind: 'generation' as const, groupSlot: `result-${i + 1}`, groupCover: i === 0 } } : {}),
  })), boardId, `${editSourceLabel(id)} · ${source}：${prompt}`);
  void maybeAutoSave(results, { prompt, model: cardModel });
  notifyDone(source);
}

const setStatus = (id: string, patch: Record<string, unknown>) => {
 const scope=mediaScopes.get(id);if(scope?.signal.aborted)return;
 useBoard.getState().updateData(id,patch,{boardId:scope?.boardId,result:true});
};
type LocalEditAssetGroup = import('./stores/assetStore').CollectInput['group'];
type MediaScope={boardId:string;src:string;slot?:string;signal:AbortSignal;written?:boolean;assetGroup?:LocalEditAssetGroup};
const mediaScopes=new Map<string,MediaScope>();
function mediaBoard(id:string){const s=useBoard.getState(),bid=mediaScopes.get(id)?.boardId;return bid&&bid!==s.activeId?{...s,...s.boards[bid]}:s;}
function assertMediaCurrent(id:string){const scope=mediaScopes.get(id);if(!scope)return;scope.signal.throwIfAborted();const board=mediaBoard(id),node=board.nodes?.find(n=>n.id===id);if(!node||nodeMainImage(node,board.nodes,board.edges)!==scope.src||(scope.slot!==undefined&&imageSlot(node,scope.src)!==scope.slot))throw new DOMException('原图或选中结果已变化，旧结果未写回','AbortError');}
function mediaRequest(id:string){assertMediaCurrent(id);return {signal:mediaScopes.get(id)?.signal};}
async function mediaCommand(id:string,label:string,view:string|undefined,fn:()=>Promise<void>,fallbackMode?:"crop"|"gridsplit",externalSignal?:AbortSignal,assetGroup?:LocalEditAssetGroup){
 externalSignal?.throwIfAborted();
 if(mediaScopes.has(id)||taskSignal(id))return;
 const s=useBoard.getState(),node=s.nodes.find(n=>n.id===id),src=nodeMainImage(node);if(!src)return;const previousStatus=node?.data.status??"idle";
 const mode=useUi.getState().mediaEdit?.nodeId===id?useUi.getState().mediaEdit?.mode:fallbackMode;
 const signal=beginTask('media:'+id,label,{nodeId:id,boardId:s.activeId,editor:mode?'media':view?'edit':undefined,mediaMode:mode,editView:view});
 const cancel=()=>abortNode('media:'+id);externalSignal?.addEventListener('abort',cancel,{once:true});
 mediaScopes.set(id,{boardId:s.activeId,src,slot:node ? imageSlot(node,src) : undefined,signal,assetGroup});
 const unsubscribe=useBoard.subscribe(()=>{if(mediaScopes.get(id)?.written)return;try{assertMediaCurrent(id);}catch{const c=taskSignal('media:'+id);if(c===signal)abortNode('media:'+id);}});
 let failure:string|undefined;
 try{await fn();}catch(error){failure=errMsg(error);throw error;}finally{externalSignal?.removeEventListener('abort',cancel);unsubscribe();const board=mediaBoard(id),current=board.nodes?.find(n=>n.id===id);if(signal.aborted){if(current&&nodeMainImage(current,board.nodes,board.edges)===src&&current.data.status==='running')useBoard.getState().updateData(id,{status:previousStatus,error:undefined},{boardId:s.activeId,result:true});}mediaScopes.delete(id);endTask('media:'+id,signal,{error:failure||(current?.data.status==='error'?String(current.data.error||'编辑失败'):undefined)});}
}

/* ---------- 标记：透明标记层与原图合成 → 就地写回，不产生新节点 ---------- */
async function applyMarkInner(id: string) {
  const me = useUi.getState().mediaEdit;
  const node = useBoard.getState().nodes.find((n) => n.id === id);
  const src = nodeMainImage(node);
  if (!node || !src) {
    toast("当前节点还没有可标记的图片", "err");
    return;
  }
  if (!me?.mark) {
    toast("请先在图片上添加标记", "err");
    return;
  }
  setStatus(id, { status: "running", error: undefined });
  try {
    const result = await composeMarkedImage(src, me.mark);
    writeMainImage(id, result);
    if (node.type === 'imageEdit' && node.data.operation === 'mark' && node.data.agentManualMedia) {
      const { recordAgentManualMark } = await import('./agentRuntime/manualMedia');
      recordAgentManualMark(id, src, result, me.mark);
    }
    await finishNodeEdit(id, "图片标记", [result], "原图与标记已本地合成", "标记合成", "local/markup");
    useUi.getState().closeMediaEdit();
    toast("标记已与原图合成；下游生成模型将直接接收这张标记图", "ok");
  } catch (e) {
    setStatus(id, { status: "error", error: errMsg(e) });
    if(!isAbortError(e))pushError("图片标记", errMsg(e));
  }
}

/* ---------- 本地去噪：自动分析颗粒和色度，原图不动 → 有连线的新图片节点 ---------- */
async function applyDenoiseLocalInner(id: string, strength: number) {
  const node = useBoard.getState().nodes.find((n) => n.id === id);
  const src = nodeMainImage(node);
  if (!node || !src) {
    toast("当前节点还没有可去噪的图片", "err");
    return;
  }
  let inserted = false;
  try {
    const signal = mediaRequest(id).signal;
    const result = await denoiseLocal(src, strength, {
      signal,
      onProgress: progress => updateTask("media:" + id, { progress: progress.stage, percent: progress.percent }, signal),
    });
    assertMediaCurrent(id);
    const scope = mediaScopes.get(id);
    if (!scope) throw new DOMException("原画布任务已结束，旧结果未插入", "AbortError");
    const board = mediaBoard(id);
    const srcNode = board.nodes.find((n) => n.id === id);
    if (!srcNode || nodeMainImage(srcNode, board.nodes, board.edges) !== src) throw new DOMException("原图已变化，旧结果未插入", "AbortError");
    const parent = srcNode.parentId ? board.nodes.find((n) => n.id === srcNode.parentId) : undefined;
    const absX = srcNode.position.x + (parent?.position.x ?? 0);
    const absY = srcNode.position.y + (parent?.position.y ?? 0);
    const position = findNodePlacement({
      nodes: board.nodes,
      anchor: { x: absX + (srcNode.measured?.width ?? 300) + 140, y: absY },
      size: estimateNodeSize({ type: "image", data: { dims: { w: result.width, h: result.height } } }),
    });
    const baseName = (srcNode.data as Record<string, unknown>).name;
    const base = typeof baseName === "string" && baseName ? baseName : "图片";
    const outputId = "n_" + uid(8);
    // 同一同步片段内再次定向到原画布；切板时后台插入，不选图、不改当前画布。
    useBoard.getState().insertFragment(
      [{ id: outputId, type: "image", position, data: { src: result.url, name: `${base} · 本地去噪 ${strength}%`, status: "done" } }],
      [{ id: "e_" + uid(8), source: id, target: outputId, sourceHandle: "out", targetHandle: "in" }],
      { expectedBoardId: scope.boardId, preserveSelection: true, background: true },
    );
    inserted = true;
    await finishNodeEdit(id, "本地去噪", [result.url], `本地去噪 ${strength}%`, "本地去噪", result.model, outputId);
    toast(`本地去噪完成：${result.width}×${result.height}，已生成连线新节点，原图未修改`, "ok");
  } catch (e) {
    // 节点已经原子插入后，图库/提示等收尾失败不把成功任务误标为可重试失败。
    if (inserted) return;
    if (!isAbortError(e)) {
      const message = errMsg(e);
      updateTask("media:" + id, { error: message }, mediaScopes.get(id)?.signal);
      pushError("本地去噪", message);
    }
  }
}

/* ---------- 聚焦裁剪：框选局部 → 输出新图片节点 ---------- */
async function applyCropToNewNodeInner(srcId: string, rect: { x: number; y: number; w: number; h: number }) {
  const s = useBoard.getState();
  const srcNode = s.nodes.find((n) => n.id === srcId);
  const src = nodeMainImage(srcNode);
  if (!srcNode || !src) {
    toast("当前节点还没有可编辑的图片", "err");
    return;
  }
  try {
    const out = await cropByRect(src, rect);assertMediaCurrent(srcId);

    const parent = srcNode.parentId ? s.nodes.find((n) => n.id === srcNode.parentId) : undefined;
    const absX = srcNode.position.x + (parent?.position.x ?? 0);
    const absY = srcNode.position.y + (parent?.position.y ?? 0);
    const w = srcNode.measured?.width ?? 300;
    const baseName = (srcNode.data as Record<string, unknown>).name;
    if(s.activeId!==useBoard.getState().activeId){
      const id='n_'+uid(8);s.insertFragment([{id,type:'image',position:{x:absX+w+140,y:absY},data:{src:out.dataUrl,name:'裁剪 '+out.w+'×'+out.h,status:'done'}}],[{id:'e_'+uid(8),source:srcId,target:id,sourceHandle:'out',targetHandle:'in'}],{expectedBoardId:s.activeId,preserveSelection:true,background:true});await collectEditResults(srcId, '裁剪', [{ src: out.dataUrl, nodeId: id }], s.activeId);return;
    }
    const nid = s.addNode(
      "image",
      { x: absX + w + 140, y: absY },
      { src: out.dataUrl, name: `${typeof baseName === "string" && baseName ? baseName : "图片"} · 裁剪 ${out.w}×${out.h}`, status: "done" },
    );
    s.connectNodes(srcId, nid, "in", "out");
    await collectEditResults(srcId, "裁剪", [{ src: out.dataUrl, nodeId: nid }], s.activeId);
    useUi.getState().closeMediaEdit();
    toast(`已裁出 ${out.w}×${out.h} 的局部，生成新图片节点`, "ok");
  } catch (e) {
    toast(errMsg(e), "err");
  }
}

/* ---------- 宫格切分：整张网格图 → N×M 独立图片节点（九宫格抽卡配套） ---------- */
export async function applyGridSplit(srcId: string, rows: number, cols: number) {
  if (!Number.isInteger(rows) || !Number.isInteger(cols) || rows < 1 || cols < 1 || rows * cols > 100) {
    toast("宫格行列数须为正整数，总数不超过 100", "err"); return;
  }
  return applyGridSplitFractional(srcId, Array.from({ length: cols - 1 }, (_, i) => (i + 1) / cols), Array.from({ length: rows - 1 }, (_, i) => (i + 1) / rows));
}

/* ---------- 宫格切分会话（图上拖线调格）：按归一化切割线切格 → 全部拆出 / 创建分镜组 ---------- */

/** 会话内「全部拆出」：按当前切割线把整图拆成独立图片节点，阅读序紧凑摆在原图下方 */
async function applyGridSplitFractionalInner(srcId: string, xs: number[], ys: number[]) {
  const s = useBoard.getState();
  const srcNode = s.nodes.find((n) => n.id === srcId);
  const src = nodeMainImage(srcNode);
  if (!srcNode || !src) {
    toast("当前节点还没有可切分的图片", "err");
    return;
  }
  try {
    // 先并行裁完全部格子再同步建节点：全部落在同一个撤销快照合并窗口里
    const cells = await splitGridCells(src, xs, ys);assertMediaCurrent(srcId);

    const parent = srcNode.parentId ? s.nodes.find((n) => n.id === srcNode.parentId) : undefined;
    const absX = srcNode.position.x + (parent?.position.x ?? 0);
    const absY = srcNode.position.y + (parent?.position.y ?? 0);
    const topY = absY + (srcNode.measured?.height ?? 320) + 120;
    const baseName = (srcNode.data as Record<string, unknown>).name;
    const base = typeof baseName === "string" && baseName ? baseName : "图片";
    const cols = xs.length + 1;
    const lay = tileLayout(cells, cols, 320 / Math.max(...cells.map(c => c.w)));
    if(s.activeId!==useBoard.getState().activeId){
      const ids = cells.map(() => 'n_' + uid(8));
      s.insertFragment(cells.map((cell,i)=>({id:ids[i],type:'image',position:{x:absX+lay.positions[i].x,y:topY+lay.positions[i].y},data:{src:cell.dataUrl,name:base+' · 宫格 '+(cell.r+1)+'-'+(cell.c+1),status:'done',storyTile:true,tileSize:{w:lay.positions[i].w,h:lay.positions[i].h}}})),[],{expectedBoardId:s.activeId,preserveSelection:true,background:true});await collectGridResults(srcId,cells,xs,ys,`宫格切分 ${ys.length + 1}×${cols}`,ids,s.activeId);return;
    }
    // 阅读序（行优先）摆放：与下游「首尾帧连拍」的 y→x 取序天然一致
    const ids = cells.map((cell, i) => {
      return s.addNode(
        "image",
        { x: absX + lay.positions[i].x, y: topY + lay.positions[i].y },
        { src: cell.dataUrl, name: `${base} · 宫格 ${cell.r + 1}-${cell.c + 1}`, status: "done", storyTile: true, tileSize: { w: lay.positions[i].w, h: lay.positions[i].h } },
      );
    });
    await collectGridResults(srcId, cells, xs, ys, `宫格切分 ${ys.length + 1}×${cols}`, ids, s.activeId);
    toast(`已切出 ${cells.length} 张图片节点（Ctrl+Z 可一步撤销）`, "ok");
  } catch (e) {
    toast(errMsg(e), "err");
  }
}

/** 会话内「创建分镜组」：勾选的格子按点击顺序包进一个无框组（整组可拖），每片与原图连一条溯源线。
 *  保留切片原比例；按阅读序全选时，可无损还原原图，手选顺序仍然保留。 */
async function createStoryboardGroupInner(srcId: string, picked: string[], xs: number[], ys: number[]) {
  const s = useBoard.getState();
  const srcNode = s.nodes.find((n) => n.id === srcId);
  const src = nodeMainImage(srcNode);
  if (!srcNode || !src) {
    toast("当前节点还没有可切分的图片", "err");
    return;
  }
  if (!picked.length) {
    toast("请先在图上点击勾选要进组的宫格", "err");
    return;
  }
  try {
    const allCells = await splitGridCells(src, xs, ys);assertMediaCurrent(srcId);

    const cols0 = Math.max(...allCells.map(c => c.c)) + 1;
    const byKey = new Map(allCells.map(cell => [`${cell.r}-${cell.c}`, cell]));
    const cells = [...new Set(picked)].map(k => byKey.get(k)).filter((c): c is GridCell => !!c);
    if (!cells.length) throw new Error("所选格子已失效，请重新选择");
    const parent = srcNode.parentId ? s.nodes.find((n) => n.id === srcNode.parentId) : undefined;
    const absX = srcNode.position.x + (parent?.position.x ?? 0);
    const absY = srcNode.position.y + (parent?.position.y ?? 0);
    const baseName = (srcNode.data as Record<string, unknown>).name;
    const base = typeof baseName === "string" && baseName ? baseName : "图片";
    const contentX = absX + (srcNode.measured?.width ?? 320) + 140;
    const contentY = absY;
    const cols = Math.min(cols0, cells.length);
    const lay = tileLayout(cells, cols, 300 / Math.max(...cells.map(c => c.w)));
    if(s.activeId!==useBoard.getState().activeId){
      const groupId='n_'+uid(8),ids=cells.map(()=> 'n_'+uid(8));
      const members:AppNode[]=cells.map((cell,i)=>({id:ids[i],type:'image',parentId:cells.length>1?groupId:undefined,position:{x:(cells.length>1?24:contentX)+lay.positions[i].x,y:(cells.length>1?56:contentY)+lay.positions[i].y},data:{src:cell.dataUrl,name:base+' · 分镜 '+(i+1),status:'done',storyTile:true,tileSize:{w:lay.positions[i].w,h:lay.positions[i].h}}}));
      const group:AppNode={id:groupId,type:'group',position:{x:contentX-24,y:contentY-56},style:{width:lay.w+48,height:lay.h+80},data:{status:'idle',title:'分镜组 · '+base,layerGroup:true,frameless:true,storyOrder:ids,storyCols:cols,showOrder:false}};
      s.insertFragment(cells.length>1?[group,...members]:members,ids.map(id=>({id:'e_'+uid(8),source:srcId,target:id,sourceHandle:'out',targetHandle:'in'})),{expectedBoardId:s.activeId,preserveSelection:true,background:true});await collectGridResults(srcId,cells,xs,ys,'创建分镜组',ids,s.activeId);return;
    }
    // 先同步建好全部切片（直接摆在严格网格位上）+ 溯源连线，再包组归位——同撤销快照窗口
    const ids = cells.map((cell, i) => {
      const pos = lay.positions[i];
      return s.addNode(
        "image",
        { x: contentX + pos.x, y: contentY + pos.y },
        { src: cell.dataUrl, name: `${base} · 分镜 ${i + 1}`, status: "done", storyTile: true, tileSize: { w: pos.w, h: pos.h } },
      );
    });
    for (const id of ids) s.connectNodes(srcId, id, "in", "out");
    if (ids.length >= 2) {
      // 复用元素拆解的建组路径：反选 → 只选新片 → groupSelected → placeGroupMembers 严格网格归位
      const bs = useBoard.getState();
      bs.onNodesChange([
        ...bs.nodes.map((n) => ({ type: "select" as const, id: n.id, selected: false })),
        ...ids.map((id) => ({ type: "select" as const, id, selected: true })),
      ]);
      useBoard.getState().groupSelected();
      const s3 = useBoard.getState();
      const gid = s3.nodes.find((n) => n.id === ids[0])?.parentId;
      if (gid) {
        // 组内内容区从 (24, 56) 起（避开组头）；整组挪到原图右侧
        const pos: Record<string, { x: number; y: number }> = {};
        cells.forEach((_, i) => {
          pos[ids[i]] = { x: 24 + lay.positions[i].x, y: 56 + lay.positions[i].y };
        });
        s3.placeGroupMembers(gid, pos, { w: lay.w + 48, h: lay.h + 80 });
        s3.onNodesChange([{ type: "position", id: gid, position: { x: contentX - 24, y: contentY - 56 }, dragging: false }]);
        s3.updateData(gid, {
          layerGroup: true,
          frameless: true,
          title: `分镜组 · ${base}`,
          storyOrder: ids,
          storyCols: cols,
          showOrder: false,
        });
      }
    }
    await collectGridResults(srcId, cells, xs, ys, "创建分镜组", ids, s.activeId);
    toast(`已创建分镜组（${cells.length} 格，保留完整像素、无缝排列），整组可拖动；Ctrl+Z 一步撤销`, "ok");
  } catch (e) {
    toast(errMsg(e), "err");
  }
}

/* ---------- 分镜组操作（无框组头工具条）：重排 / 拼接 / 序号 / 转普通组 ---------- */

/** 读取分镜组的有效数据；不是分镜组返回 null */
function storyboardInfo(gid: string): { g: AppNode; order: string[]; cols: number } | null {
  const n = useBoard.getState().nodes.find((x) => x.id === gid && x.type === "group");
  const d = n?.data as GroupDataLike | undefined;
  if (!n || !d?.frameless || !d.storyOrder?.length) return null;
  return { g: n, order: d.storyOrder.filter((id) => useBoard.getState().nodes.some((m) => m.id === id)), cols: d.storyCols ?? 3 };
}
type GroupDataLike = { frameless?: boolean; storyOrder?: string[]; storyCols?: number; showOrder?: boolean };

/** 严格网格重排：按分镜顺序把切片摆成每行 cols 格（切片统一尺寸，吸附整行整列） */
export function reflowStoryboardGroup(gid: string, cols: number) {
  const info = storyboardInfo(gid);
  if (!info) return;
  const useBoardNodes = useBoard.getState().nodes;
  const members = info.order.map((id) => useBoardNodes.find((m) => m.id === id)).filter((m): m is AppNode => !!m);
  if (!members.length) return;
  cols = Math.max(1, Math.min(members.length, Math.floor(cols) || 1));
  const lay = tileLayout(members.map(m => (m.data as ImageData).tileSize ?? { w: m.measured?.width ?? 320, h: m.measured?.height ?? 320 }), cols, 1);
  const pos: Record<string, { x: number; y: number }> = {};
  members.forEach((m, i) => { pos[m.id] = { x: 24 + lay.positions[i].x, y: 56 + lay.positions[i].y }; });
  useBoard.getState().placeGroupMembers(gid, pos, { w: lay.w + 48, h: lay.h + 80 });
  useBoard.getState().updateData(gid, { storyCols: cols });
}

/** 拼接：按分镜顺序把全部切片拼成一张 R×C 网格长边 2K 的整图，作为新图片节点放到组下方 */
export async function stitchStoryboardGroup(gid: string) {
  const info = storyboardInfo(gid);
  if (!info) return;
  const captured = useBoard.getState(), boardId = captured.activeId;
  const nodes = captured.nodes;
  const srcs = info.order
    .map((id) => (nodes.find((m) => m.id === id)?.data as { src?: string } | undefined)?.src)
    .filter((s): s is string => !!s);
  if (srcs.length < 1) {
    toast("组里至少要有一张切片才能拼接", "err");
    return;
  }
  try {
    const out = await stitchGrid(srcs, info.cols, { longEdge: 2048 });
    const current = useBoard.getState();
    const s = current.activeId === boardId ? current : { ...current, ...current.boards[boardId] };
    const group = s.nodes?.find(n => n.id === gid);
    const data = group?.data as GroupDataLike | undefined;
    const latest = data?.storyOrder?.map(id => (s.nodes.find(n => n.id === id)?.data as ImageData | undefined)?.src).filter(Boolean);
    if (!group || data?.storyCols !== (info.g.data as GroupDataLike).storyCols || JSON.stringify(latest) !== JSON.stringify(srcs)) return;
    const title = ((info.g.data as { title?: string }).title ?? "分镜组").replace(/^分镜组 · /, "");
    const position = { x: info.g.position.x + 24, y: info.g.position.y + (info.g.style?.height as number ?? 600) + 90 };
    const outputData = { src: out.dataUrl, name: `${title} · 拼接 ${out.w}×${out.h}`, status: "done" as const };
    const outputId = current.activeId === boardId ? s.addNode("image", position, outputData) : 'n_' + uid(8);
    if (current.activeId !== boardId) current.insertFragment([{ id: outputId, type: 'image', position, data: outputData }], [], { expectedBoardId: boardId, preserveSelection: true, background: true });
    await collectEditResults(gid, "分镜拼接", [{ src: out.dataUrl, nodeId: outputId }], boardId, title);
    toast(`已拼接 ${srcs.length} 张切片（长边 2K），生成新图片节点`, "ok");
  } catch (e) {
    toast(errMsg(e), "err");
  }
}

/** 分镜组 ↔ 普通组：转普通组后恢复虚线框、瀑布流重排等常规组行为 */
export function storyboardToNormalGroup(gid: string) {
  useBoard.getState().updateData(gid, { frameless: false, layerGroup: false, showOrder: false });
  toast("已转为普通组：恢复组框与自动排布", "ok");
}

/* ---------- AI 模板（LibTV「九宫格 ▾」式玩法菜单）：选中即在下游铺生成节点，不自动跑 ---------- */

/** 按模板铺一个下游生成节点：参考图经 spawnEdit 连线自动带入；场景描述与画幅画质都在节点上自己调 */
export function spawnAiPresetNode(srcId: string, preset: AiPreset, scene: string, modelId?: string): string | undefined {
  const s = useBoard.getState();
  const before = new Set(s.nodes.map((n) => n.id));
  s.spawnEdit(srcId, "imageGen");
  const s2 = useBoard.getState();
  const nid = s2.nodes.find((n) => n.type === "imageGen" && n.selected && !before.has(n.id))?.id;
  if (!nid) return;
  let family = "generic";
  try {
    family = imageFamily(resolveModelCard("image", modelId));
  } catch {
    /* 未配模型：按通用家族写尺寸，生成时自会给中文报错 */
  }
  const patch: Record<string, unknown> = { modelId, count: 1, parallel: 1, lang: "zh", outputFormat: undefined, gifFrameCount: undefined, gifFrameMs: undefined, background: undefined, status: "idle", error: undefined };
  if (preset.kind === "grid" && preset.gridPresetId) {
    const gp = presetById(preset.gridPresetId);
    if (gp) {
      patch.prompt = buildGridPrompt(gp, scene, preset.aspect);
      patch.gridPresetId = gp.id;
      patch.gridAspect = preset.aspect;
      Object.assign(patch, gridSizePatch(gp, family, preset.aspect));
    }
  } else if (preset.prompt) {
    patch.prompt = preset.prompt(scene);
  }
  s2.updateData(nid, patch);
  return nid;
}

/* ---------- 元素图层重绘：透明 PNG → 铺白底 → 图生图（纯白背景指令）→ 色键抠回 → 就地写回 ---------- */
async function redrawElementImageInner(id: string, userPrompt: string) {
  const node = useBoard.getState().nodes.find((n) => n.id === id);
  const src = nodeMainImage(node);
  if (!node || !src) {
    toast("当前节点没有可重绘的元素图", "err");
    return;
  }
  setStatus(id, { status: "running", error: undefined });
  try {
    const card = resolveModelCard("image", undefined);
    // 生图模型普遍不吃 alpha：先铺纯白底发过去，回来再色键抠掉，闭环自洽
    const flat = await flattenToSolid(src);
    const dm = await imageDims(flat);
    const results = await generateImage(card, { ...mediaRequest(id),
      prompt: elementRedrawSelfPrompt(userPrompt),
      refImages: [flat],
      n: 1,
      size: "auto",
      aspect: imageFamily(card) === "banana" && dm ? nearestAspect(dm.w / dm.h) : undefined,
    });
    const png = await chromaKey(results[0], { key: [255, 255, 255], tolerance: 36, soft: 24, edgeConnected: (node.data as ImageData).elemMeta?.role !== "text" });
    writeMainImage(id, png);
    await finishNodeEdit(id, "元素重绘", [png], userPrompt.trim() || "元素重绘（保持原样提升质量）", card.name, card.model);
    toast("元素已重绘并抠回透明图层（Ctrl+Z 可撤销）", "ok");
  } catch (e) {
    setStatus(id, { status: "error", error: errMsg(e) });
    if(!isAbortError(e))pushError("元素重绘", errMsg(e));
  }
}

/* ---------- 改字：文字图层换内容保字体风格（白底闭环），写回后同步更新 elemMeta 原文 ---------- */
async function retouchElementTextInner(id: string, newText: string) {
  const node = useBoard.getState().nodes.find((n) => n.id === id);
  if((node?.data as ImageData|undefined)?.posterText){
    const group=useBoard.getState().nodes.find(n=>n.id===node?.parentId);
    const job=(group?.data as import('./types').GroupData|undefined)?.posterJob;
    if(!job||!group){toast('请从原海报图层组打开文字编辑','err');return;}
    const {editPoster,latestPoster}=await import('./poster/pipeline');
    const current=latestPoster(job),textId=(node!.data as ImageData).posterText!.id;
    editPoster(current,{texts:current.texts.map(t=>t.id===textId?{...t,confirmedText:newText,confirmed:false}:t),stage:'repairing',previewSrc:undefined});
    useUi.getState().setLayerEditorNodeId(group.id);
    return;
  }
  const src = nodeMainImage(node);
  const meta = (node?.data as ImageData | undefined)?.elemMeta;
  const orig = meta?.text?.trim();
  if (!node || !src || !meta) {
    toast("当前节点不是文字元素图层", "err");
    return;
  }
  if (!orig) {
    toast("该文字元素没有识别出原文，请用「元素重绘」直接描述要改成的文字", "err");
    return;
  }
  const next = newText.trim();
  if (!next) {
    toast("请输入要替换成的新文字", "err");
    return;
  }
  setStatus(id, { status: "running", error: undefined });
  try {
    const card = resolveModelCard("image", undefined);
    const flat = await flattenToSolid(src);
    const dm = await imageDims(flat);
    const results = await generateImage(card, { ...mediaRequest(id),
      prompt: elementTextPrompt(orig, next),
      refImages: [flat],
      n: 1,
      size: "auto",
      aspect: imageFamily(card) === "banana" && dm ? nearestAspect(dm.w / dm.h) : undefined,
    });
    const png = await chromaKey(results[0], { key: [255, 255, 255], tolerance: 36, soft: 24 });
    writeMainImage(id, png);
    useBoard.getState().updateData(id, { elemMeta: { ...meta, text: next } });
    await finishNodeEdit(id, "元素改字", [png], `「${orig}」→「${next}」`, card.name, card.model);
    toast("文字已替换并抠回透明图层（Ctrl+Z 可撤销）", "ok");
  } catch (e) {
    setStatus(id, { status: "error", error: errMsg(e) });
    if(!isAbortError(e))pushError("元素改字", errMsg(e));
  }
}

/** 原始模型结果独立入库；报告和主图同一次 commit，撤销时一起恢复。 */
async function finishResolutionEdit(id: string, op: "inpaint" | "outpaint", src: string, outputs: string[], prompt: string,
  card: import("./types").ModelCard, source: { w: number; h: number }, preserve: boolean, mask?: string, pads?: OutpaintPads, markup = false) {
  if (!outputs[0]) throw new Error("模型未返回图片");
  assertMediaCurrent(id);
  // 先收录原始结果，解码或合成失败也不会丢失已经生成的内容。
  for (const raw of outputs) {
    useUi.getState().addGallery({ kind: "image", src: raw, prompt: `${prompt} · 模型原始输出`, model: card.model, nodeId: id });
    void useAssets.getState().collect({ src: raw, kind: "image", prompt: `${prompt} · 模型原始输出`, model: card.name, nodeId: id, boardId: mediaScopes.get(id)?.boardId ?? useBoard.getState().activeId });
  }
  const output = await imageDims(outputs[0]);
  if (!output) throw new Error("无法读取模型输出尺寸，原始输出已收录资产库");
  const plan = editComposePlan(op, preserve, source, output, pads);
  if (markup) plan.reason = '按标注修改，采用模型原始输出';
  if (op === "inpaint" && preserve && !plan.composited)
    throw new Error(`模型输出 ${output.w}×${output.h} 与原图比例不一致，未合成；原始输出已收录资产库，可手动采用`);
  let result = outputs[0];
  if (plan.composited) {
    try { result = op === "inpaint" ? await composeInpaint(src, result, mask!) : await composeOutpaint(src, result, pads!); }
    catch (e) {
      if (op === "inpaint") throw new Error(`本地合成失败：${errMsg(e)}；原图未替换，模型原始输出已收录资产库`);
      plan.composited = false;plan.result = output;plan.reason = `本地合成失败：${errMsg(e)}`;
    }
  }
  const report: LastEditReport = { op, model: `${card.name} · ${card.model}`, source, output, result: plan.result, composited: plan.composited, reason: plan.reason };
  writeMainImage(id, result, report);
  const label = op === "inpaint" ? "局部重绘" : "扩图";
  if (plan.composited) await finishNodeEdit(id, label, [result], prompt, card.name, card.model);
  else { void maybeAutoSave(outputs, { prompt: `${prompt} · 模型原始输出`, model: card.model });notifyDone(label); }
  const size = (v: { w: number; h: number }) => `${v.w}×${v.h}`;
  const scaled = output.w !== plan.result.w || output.h !== plan.result.h;
  const message = plan.composited
    ? op === "inpaint"
      ? `模型输出 ${size(output)}，${scaled ? `已按蒙版合回原图 ${size(source)}；重绘区域为缩放后的模型输出` : "与原图一致，已按蒙版合回原图"}`
      : `模型输出 ${size(output)}，已合成 ${size(plan.result)}；原图内部像素保留，接缝窄羽化`
    : `模型输出 ${size(output)}，保留原始输出；${plan.reason}`;
  toast(message, "info");
}

/* ---------- 局部重绘：蒙版选区 → 就地写回 ---------- */
async function applyInpaintInner(id: string) {
  const me = useUi.getState().mediaEdit;
  const node = useBoard.getState().nodes.find((n) => n.id === id);
  const src = nodeMainImage(node);
  if (!node || !src) {
    toast("当前节点还没有可编辑的图片", "err");
    return;
  }
  if (me?.nodeId !== id || me.mode !== "inpaint" || !me.mask) {
    toast("请先在图片上涂抹要重绘的区域", "err");
    return;
  }
  if (node.data.status === "running") return;
  setStatus(id, { status: "running", error: undefined });
  try {
    if ((await maskCoverage(me.mask)) < 0.001) throw new Error("蒙版是空的：请先涂抹或框选要重绘的区域");
    const card = resolveModelCard("image", me?.modelId);
    const source = await imageDims(src);
    if (!source) throw new Error("无法读取原图尺寸");
    const userPrompt = (me.prompt ?? "").trim();
    const request = await buildInpaintEditRequest(src, me.mask, userPrompt, card, source, me.channel ?? "auto");
    const results = await generateImage(card, { ...request, ...mediaRequest(id) });
    await finishResolutionEdit(id, "inpaint", src, results, userPrompt || "自然修复", card, source, me.channel !== "markup" && me.preserveInpaint !== false, me.mask, undefined, me.channel === "markup");
    const current = useUi.getState().mediaEdit;
    if (current?.nodeId === id && current.mode === "inpaint" && current.mask === me.mask) useUi.getState().closeMediaEdit();
  } catch (e) {
    // 失败不关闭涂抹会话：蒙版还在，可调整后重试
    setStatus(id, { status: "error", error: errMsg(e) });
    if(!isAbortError(e))pushError("局部重绘", errMsg(e));
  }
}

/* ---------- 扩图：四边外扩 → 就地写回 ---------- */
async function applyOutpaintInner(id: string, pads: OutpaintPads, prompt: string, channel: EditChannel) {
  const activeEdit = useUi.getState().mediaEdit;
  const me = activeEdit?.nodeId === id ? activeEdit : null;
  const node = useBoard.getState().nodes.find((n) => n.id === id);
  const src = nodeMainImage(node);
  if (!node || !src) {
    toast("当前节点还没有可编辑的图片", "err");
    return;
  }
  if (pads.left + pads.right + pads.up + pads.down <= 0) {
    toast("请先选择扩展方向与幅度（至少一边大于 0）", "err");
    return;
  }
  if (node.data.status === "running") return;
  setStatus(id, { status: "running", error: undefined });
  try {
    const card = resolveModelCard("image", me?.modelId);
    const source = await imageDims(src);
    if (!source) throw new Error("无法读取原图尺寸");
    const userPrompt = prompt.trim();
    const request = await buildOutpaintEditRequest(src, pads, userPrompt, card, source, channel);
    const results = await generateImage(card, { ...request, ...mediaRequest(id) });
    await finishResolutionEdit(id, "outpaint", src, results, userPrompt || "自然延伸画面", card, source, me?.preserveOutpaint !== false, undefined, pads);
  } catch (e) {
    setStatus(id, { status: "error", error: errMsg(e) });
    if(!isAbortError(e))pushError("扩图", errMsg(e));
  }
}

/* ---------- 模型高清：面板预告与放大 runner 共用请求构造，不写回原图 ---------- */
export function buildEnhanceModelRequest(src: string, dims: { w: number; h: number }, targetLong: number, card: ModelCard, focus: EnhanceParams['focus'] = 'detail') {
  if (![dims.w, dims.h, targetLong].every(v => Number.isFinite(v) && v > 0)) throw Error('模型重绘的原图或目标尺寸无效');
  const family = imageFamily(card), sourceLong = Math.max(dims.w, dims.h);
  // 沿用高清路线的 3840 上限；Banana 使用原生 4K 档。其他家族再由统一规则收紧。
  const cap = family === 'banana' ? 4096 : 3840;
  const sizeAt = (long: number) => normalizeImageSize(dims.w * long / sourceLong, dims.h * long / sourceLong, { family });
  const maximum = sizeAt(cap), requested = sizeAt(family === 'banana' ? (targetLong > 2048 ? 4096 : 2048) : Math.min(targetLong, cap));
  const request: ImageGenReq = {
    prompt: enhanceInstruct(focus), refImages: [src], n: 1, operation: 'edit', singleSubmit: true,
    size: family === 'banana' && card.protocol === 'gemini' ? 'auto' : `${requested.w}x${requested.h}`,
    aspect: family === 'banana' ? nearestAspect(dims.w / dims.h) : undefined,
    resolution: family === 'banana' ? (targetLong > 2048 ? '4K' : '2K') : undefined,
    quality: family === 'gpt' ? 'high' : undefined,
    newConversation: card.protocol === 'codex' ? true : undefined,
  };
  return { request, maxLongEdge: Math.max(maximum.w, maximum.h), width: requested.w, height: requested.h,
    focusLabel: focus === 'face' ? '人物面部' : focus === 'none' ? '纯放大' : focus === 'flat' ? '平面清理' : '细节纹理' };
}

/* ---------- 尺寸调整：本地真实重采样（不调模型） → 就地写回 ---------- */
async function applyResizeInner(id: string, params: ResizeParams) {
  const node = useBoard.getState().nodes.find((n) => n.id === id);
  const src = nodeMainImage(node);
  if (!node || !src) {
    toast("当前节点还没有可编辑的图片", "err");
    return;
  }
  setStatus(id, { status: "running", error: undefined });
  try {
    const { resizeWithOrigin } = await import('./resizeOrigin');
    const scope = mediaScopes.get(id)!;
    const slot = imageSlot(node, src);
    const origins = node.data.resizeOrigins as Record<string, ResizeOrigin> | undefined;
    const prior = origins?.[slot];
    const checkBinding = () => {
      assertMediaCurrent(id);
      const current = mediaBoard(id).nodes.find(item => item.id === id);
      const currentOrigins = current?.data.resizeOrigins as Record<string, ResizeOrigin> | undefined;
      if (currentOrigins?.[slot] !== prior) {
        throw new DOMException('图片已被替换，旧尺寸调整已取消', 'AbortError');
      }
    };
    const { dims, target: t, result, restored, origin, checkSource } = await resizeWithOrigin(
      src, params, { boardId: scope.boardId, nodeId: id, slot }, prior, checkBinding);
    checkBinding();
    checkSource?.();
    if (!result) {
      setStatus(id, { status: "done" });
      toast(`原图已是 ${t.w}×${t.h}，无需调整`, "info");
      return;
    }
    writeMainImage(id, result, undefined, origin);
    await collectEditResults(id, `调整尺寸 ${t.w}×${t.h}`, [{ src: result, nodeId: id }]);
    setStatus(id, { status: "done" });
    toast(restored ? `已从资产库恢复原图 ${t.w}×${t.h}` : `已重采样：${dims.w}×${dims.h} → ${t.w}×${t.h}`, "ok");
  } catch (e) {
    if (isAbortError(e)) {
      const current = mediaBoard(id).nodes.find(item => item.id === id);
      if (current?.data.status === 'running' && nodeMainImage(current) === src) {
        setStatus(id, { status: node.data.status || 'done', error: undefined });
      }
    } else {
      setStatus(id, { status: "error", error: errMsg(e) });
      pushError("尺寸调整", errMsg(e));
    }
  }
}

export async function applyMark(id:string){await mediaCommand(id,"标记合成",undefined,()=>applyMarkInner(id));}

export async function redrawElementImage(id:string,userPrompt:string){await mediaCommand(id,"元素重绘","elemRedraw",()=>redrawElementImageInner(id,userPrompt));}

export async function retouchElementText(id:string,newText:string){await mediaCommand(id,"元素改字","elemText",()=>retouchElementTextInner(id,newText));}

export async function applyInpaint(id:string){await mediaCommand(id,"局部重绘",undefined,()=>applyInpaintInner(id));}

export async function applyOutpaint(id:string,pads:OutpaintPads,prompt:string,channel:EditChannel){await mediaCommand(id,"扩图","outpaint",()=>applyOutpaintInner(id,pads,prompt,channel));}

export async function applyResize(id:string,params:ResizeParams,assetGroup?:LocalEditAssetGroup){await mediaCommand(id,"调整尺寸","resize",()=>applyResizeInner(id,params),undefined,undefined,assetGroup);}

export async function applyDenoiseLocal(id:string,strength:number,assetGroup?:LocalEditAssetGroup){await mediaCommand(id,"本地去噪","denoise",()=>applyDenoiseLocalInner(id,strength),undefined,undefined,assetGroup);}

export async function applyCropToNewNode(srcId:string,rect:{x:number;y:number;w:number;h:number}){await mediaCommand(srcId,"裁剪",undefined,()=>applyCropToNewNodeInner(srcId,rect),"crop");}

export async function applyGridSplitFractional(srcId:string,xs:number[],ys:number[]){await mediaCommand(srcId,"宫格切分",undefined,()=>applyGridSplitFractionalInner(srcId,xs,ys),"gridsplit");}

export async function createStoryboardGroup(srcId:string,picked:string[],xs:number[],ys:number[],signal?:AbortSignal){await mediaCommand(srcId,"宫格拆组",undefined,()=>createStoryboardGroupInner(srcId,picked,xs,ys),"gridsplit",signal);}
