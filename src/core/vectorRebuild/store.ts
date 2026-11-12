/** 矢量草稿桥：画布保存不增图片rev；拆件保存以job版本做CAS，不替换位图。 */
import type { AppNode, ImageData, QuickElementItem, QuickElementJob, VectorRebuildDraft } from "../types";
import { useBoard } from "../stores/boardStore";
import { nodeMainImage } from "../nodeImages";
import { fetchBytes } from "../services/assetFiles";
import { rasterizeImageBytes } from "../imagePixels";
import { asVectorRebuildDraft, sourceMatches, vectorSourceTransparency, type VectorSourceProbe } from "./draft";
import { auditSvg } from "./svgAudit";
import { useRunTasks } from "../runControl";
import { quickElementReady } from "../quickElementRules";
import { imageFingerprint } from "../imageKey";
import { probeImageTransparency } from './structured/paletteClient';

/** 与partsText.partBitmapSrc相同的只读取源规则，桥接层不加载OCR/生成依赖。 */
function partBitmapSrc(item:QuickElementItem):string {
  const text=item.textConversion;
  const valid=text?.source==='sheet' ? item.textMode==='editable' && JSON.stringify(text.sheetBox)===JSON.stringify(item.box) : text?.baseSrc===item.result?.src;
  return valid && text?.mode==='editable' && text.candidate?.adopted ? text.candidate.src : item.result!.src;
}
const PART_TARGET_PREFIX = "vector-part@";
export function partVectorTargetId(sourceNodeId: string, itemId: string): string {
  return `${PART_TARGET_PREFIX}${encodeURIComponent(sourceNodeId)}@${encodeURIComponent(itemId)}`;
}
export type PartVectorTarget = {nodeId: string; boardId: string; sourceNodeId: string; itemId: string; sourceNode: AppNode; member?: AppNode; job: QuickElementJob; item: QuickElementItem; src: string};
function legacyPartDraft(member:AppNode|undefined,boardId:string,src:string):VectorRebuildDraft|undefined {
  const draft=asVectorRebuildDraft((member?.data as Record<string,unknown>|undefined)?.vectorRebuild);
  return member && draft?.nodeId===member.id && draft.boardId===boardId && draft.source.src===src ? draft : undefined;
}
function consistentPartMember(member:AppNode,job:QuickElementJob,item:QuickElementItem,src:string):boolean {
  const data=member.data as ImageData;
  if (!quickElementReady(job,item) || JSON.stringify(data.elemMeta?.box)!==JSON.stringify(item.placement?.box??item.box)) return false;
  if (data.src===src) return true;
  const legacy=legacyPartDraft(member,job.boardId,src),draft=asVectorRebuildDraft(item.vectorRebuild)??legacy;
  if (!draft || draft.source.src!==src && draft.host?.src!==src) return false;
  const candidate=draft.candidates.find(c=>c.id===draft.selectedCandidateId);
  if (!candidate) return false;
  if (data.src===candidate.preview) return true;
  if (!data.src?.startsWith('data:image/svg+xml;')) return false;
  const audit=auditSvg(candidate.svg);
  if(!audit.ok)return false;
  if(data.src===`data:image/svg+xml;charset=utf-8,${encodeURIComponent(audit.svg)}`)return true;
  try{return data.src.startsWith('data:image/svg+xml;base64,')&&new TextDecoder().decode(Uint8Array.from(atob(data.src.slice(data.src.indexOf(',')+1)),c=>c.charCodeAt(0)))===audit.svg;}catch{return false;}
}
/** 虚拟目标和有效组内成员共用拆件宿主；失去组归属的普通图片仍沿用原路线。 */
export function resolvePartVectorTarget(nodeId: string, boardId?: string): PartVectorTarget | undefined {
  const state = useBoard.getState();
  if (!nodeId.startsWith(PART_TARGET_PREFIX)) {
    const nodes=boardId&&boardId!==state.activeId?state.boards[boardId]?.nodes:state.nodes;
    const local=nodes?.find(n=>n.id===nodeId);
    if (local && !(local.data as ImageData).partsSource) return;
  }
  const boards = boardId ? [{id:boardId, board:state.activeId===boardId?state:state.boards[boardId]}]
    : [{id:state.activeId,board:state}, ...Object.entries(state.boards).filter(([id])=>id!==state.activeId).map(([id,board])=>({id,board}))];
  let ids: {sourceNodeId:string;itemId:string} | undefined;
  if (nodeId.startsWith(PART_TARGET_PREFIX)) {
    const parts = nodeId.slice(PART_TARGET_PREFIX.length).split("@");
    if (parts.length!==2) return;
    try { ids={sourceNodeId:decodeURIComponent(parts[0]),itemId:decodeURIComponent(parts[1])}; } catch { return; }
    if (!ids.sourceNodeId || !ids.itemId) return;
  }
  for (const {id,board} of boards) {
    if (!board) continue;
    const member = ids ? undefined : board.nodes.find(n=>n.id===nodeId);
    const ref = ids ?? (member?.data as ImageData | undefined)?.partsSource;
    if (!ref) continue;
    const sourceNode = board.nodes.find(n=>n.id===ref.sourceNodeId);
    const job = (sourceNode?.data as ImageData | undefined)?.quickElementJob;
    if (!sourceNode || !job || job.boardId!==id || job.sourceNodeId!==sourceNode.id || nodeMainImage(sourceNode,board.nodes,board.edges)!==job.sourceSrc) continue;
    const group = board.nodes.find(n=>n.id===job.assembly?.groupId && n.type==='group');
    const groupConsistent=!!group && !(group.data as Record<string,unknown>).posterJob
      && !board.nodes.some(n=>n.parentId===group.id && (n.data as ImageData).partsSource?.sourceNodeId!==sourceNode.id);
    if (member && (!groupConsistent || member.parentId!==group!.id)) continue;
    const item=job.items.find(i=>i.id===ref.itemId);
    if (!item?.result?.src || !quickElementReady(job,item)) continue;
    const src=partBitmapSrc(item);
    if (!src) continue;
    if (member && !consistentPartMember(member,job,item,src)) continue;
    const existing = member ?? (groupConsistent ? board.nodes.find(n=>n.parentId===group!.id && (n.data as ImageData).partsSource?.sourceNodeId===sourceNode.id && (n.data as ImageData).partsSource?.itemId===item.id && consistentPartMember(n,job,item,src)) : undefined);
    return {nodeId,boardId:id,sourceNodeId:sourceNode.id,itemId:item.id,sourceNode,member:existing,job,item,src};
  }
}
const partSnapshots = new WeakMap<AppNode, PartVectorTarget>();
function targetMetadata(target:PartVectorTarget, revision=target.job.revision):NonNullable<VectorRebuildDraft['partsTarget']> {
  return {sourceNodeId:target.sourceNodeId,itemId:target.itemId,jobId:target.job.id,jobRevision:revision,resultKey:imageFingerprint(target.item.result!.src)!};
}
function partDraft(target:PartVectorTarget):VectorRebuildDraft|undefined {
  const raw=target.item.vectorRebuild;
  const legacy=raw ? undefined : legacyPartDraft(target.member,target.boardId,target.src);
  const draft=asVectorRebuildDraft(raw) ?? legacy;
  if (!draft) return;
  // 旧应用稿的画布仍显示候选；单件宿主继续以保留位图作为输入，不改成员src。
  const legacySource=legacy && [legacy.source,legacy.host].find(p=>p?.src===target.src);
  const metadata=raw?.partsTarget;
  // 旧成员故意保留不同身份，让既有open入口走显式replace迁移；读取不写作业。
  const foreign=metadata && (metadata.sourceNodeId!==target.sourceNodeId || metadata.itemId!==target.itemId || metadata.jobId!==target.job.id);
  const rebind=metadata && !foreign && metadata.jobRevision!==target.job.revision && draft.execution!=='running'
    && metadata.resultKey===imageFingerprint(target.item.result?.src) && (draft.host??draft.source).src===target.src;
  const previousId=draft.nodeId===target.nodeId?(legacy?partVectorTargetId(target.sourceNodeId,target.itemId):`vector-part-previous:${draft.nodeId}`):draft.nodeId;
  const nodeId=legacy||foreign||rebind ? previousId : target.nodeId;
  return {...draft,nodeId,
    ...(metadata ? {partsTarget:{...metadata}} : {partsTarget:targetMetadata(target)}),
    ...(legacySource ? {host:{...legacySource,revision:target.job.revision}} : rebind ? {host:{...(draft.host??draft.source),revision:target.job.revision}} : {})};
}
function partImage(target:PartVectorTarget):AppNode {
  const draft=partDraft(target), metadata=draft?.partsTarget;
  const stable=metadata?.jobId===target.job.id && metadata.jobRevision===target.job.revision && metadata.resultKey===imageFingerprint(target.item.result?.src) && (draft!.host??draft!.source).src===target.src;
  const node:AppNode={id:target.nodeId,type:'image',position:target.member?.position??target.sourceNode.position,
    data:{src:target.src,name:target.item.name,status:'done',rev:stable?(draft!.host??draft!.source).revision:target.job.revision,
      vectorRebuild:draft??target.item.vectorRebuild}};
  partSnapshots.set(node,target);return node;
}

import { sha256Hex } from "./hash";
export { sha256Hex } from "./hash";
export async function probeVectorAsset(src: string, revision: number, signal?: AbortSignal): Promise<VectorSourceProbe & { bytes: Uint8Array; inputNote?: string }> {
  signal?.throwIfAborted();
  const original = await fetchBytes(src);
  if (!original.bytes.byteLength || original.bytes.byteLength > 96 * 1024 * 1024) throw new Error("图片为空或超过96MB预算");
  signal?.throwIfAborted();
  // 原图身份与工程包校验仍使用原字节；只有送入像素/原生处理的副本转为 PNG。
  const input = await rasterizeImageBytes(original.bytes, original.mime, { signal, maxEdge: 16384, maxMP: 64, rejectOversize: true });
  const { bytes, mime } = input;
  const url = URL.createObjectURL(new Blob([bytes.slice()], { type: mime }));
  try {
    const [hash, image] = await Promise.all([sha256Hex(original.bytes), new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      const done = (error?: Error) => { clearTimeout(timer); img.onload = img.onerror = null; signal?.removeEventListener("abort", abort); if (error) { img.src = ""; reject(error); } else resolve(img); };
      const abort = () => done(Error("已取消"));
      const timer = setTimeout(() => done(Error("图片探测超时")), 8000);
      img.onload = () => done(); img.onerror = () => done(Error("图片无法解码"));
      signal?.addEventListener("abort", abort, { once: true }); img.src = url;
      if (signal?.aborted) abort();
    })]);
    const dims = { w: image.naturalWidth, h: image.naturalHeight };
    signal?.throwIfAborted();
    if (!dims || dims.w < 1 || dims.h < 1 || Math.max(dims.w, dims.h) > 16384 || dims.w * dims.h > 64_000_000) throw new Error("图片无法解码或超过16384边长/64MP预算");
    let hasTransparency = vectorSourceTransparency(hash);
    if (hasTransparency === undefined) {
      if(typeof Worker!=='undefined'&&typeof OffscreenCanvas!=='undefined'&&typeof createImageBitmap!=='undefined'){
        try{hasTransparency=await probeImageTransparency(bytes,mime,signal);}
        catch{signal?.throwIfAborted();} // 源探针保留旧环境兼容；颜色分析本身不在主线程回退。
      }
      if(hasTransparency===undefined){
      // 复用已加载的源图，分条读取像素，避免大图额外分配整幅RGBA或再次解码。
      const canvas = document.createElement("canvas"); canvas.width = dims.w; canvas.height = Math.min(256, dims.h);
      const context = canvas.getContext("2d", { willReadFrequently: true });
      if (!context) throw Error("无法探测原图透明像素");
      hasTransparency = false;
      for (let y = 0; y < dims.h && !hasTransparency; y += canvas.height) {
        await new Promise<void>(resolve=>setTimeout(resolve,0));
        signal?.throwIfAborted();
        const h = Math.min(canvas.height, dims.h - y);
        context.clearRect(0, 0, dims.w, canvas.height);
        context.drawImage(image, 0, y, dims.w, h, 0, 0, dims.w, h);
        const pixels = context.getImageData(0, 0, dims.w, h).data;
        for (let i = 3; i < pixels.length; i += 4) if (pixels[i] < 255) { hasTransparency = true; break; }
      }
      canvas.width = canvas.height = 0;
      }
      vectorSourceTransparency(hash, hasTransparency);
    }
    return { src, hash, width: dims.w, height: dims.h, revision, bytes, hasTransparency, ...(input.converted ? { inputNote: input.converted } : {}) };
  } finally { URL.revokeObjectURL(url); }
}
export function currentMainImage(nodeId: string, boardId?: string): { node: AppNode; src: string } | undefined {
  const part=resolvePartVectorTarget(nodeId,boardId);
  if (part) return {node:partImage(part),src:part.src};
  if (nodeId.startsWith(PART_TARGET_PREFIX)) return;
  const s = useBoard.getState();
  const board=boardId ? (s.activeId===boardId?s:s.boards[boardId]) : s.nodes.some(n=>n.id===nodeId)?s:Object.values(s.boards).find(b=>b.nodes.some(n=>n.id===nodeId));
  const node = board?.nodes.find((n) => n.id === nodeId);
  const src = node && nodeMainImage(node, board?.nodes, board?.edges);
  return node && src ? { node, src } : undefined;
}
export function nodeRevision(node: AppNode): number {
  const v = (node.data as Record<string, unknown>).rev;
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}
export async function probeVectorSource(node: AppNode, signal?: AbortSignal): Promise<VectorSourceProbe & { bytes: Uint8Array; inputNote?: string }> {
  const part=partSnapshots.get(node) ?? resolvePartVectorTarget(node.id);
  if (part) return probeVectorAsset(part.src,nodeRevision(partSnapshots.has(node)?node:partImage(part)),signal);
  const s = useBoard.getState();
  const board=s.nodes.some(n=>n===node)?s:Object.values(s.boards).find(b=>b.nodes.some(n=>n===node));
  const src = nodeMainImage(node, board?.nodes, board?.edges);
  if (!src) throw new Error("当前节点没有可重建的主图");
  return probeVectorAsset(src, nodeRevision(node), signal);
}
export function readVectorDraft(node: AppNode | undefined): VectorRebuildDraft | undefined {
  if (node && !partSnapshots.has(node)) {
    const part=resolvePartVectorTarget(node.id);
    if (part) return partDraft(part);
  }
  if (node && partSnapshots.has(node)) return partDraft(partSnapshots.get(node)!);
  return node ? asVectorRebuildDraft((node.data as Record<string, unknown>).vectorRebuild) : undefined;
}
export function assertDraftCas(node: AppNode, draft: VectorRebuildDraft): void {
  if (node.id !== draft.nodeId) throw new Error("草稿节点归属不符，请重新打开");
  const part=partSnapshots.get(node) ?? resolvePartVectorTarget(node.id,draft.boardId);
  if (part) {
    if (useBoard.getState().activeId!==draft.boardId) throw new Error("请回到拆件所在画布再操作");
    const expected=draft.partsTarget;
    if (expected && (expected.sourceNodeId!==part.sourceNodeId || expected.itemId!==part.itemId || expected.jobId!==part.job.id
      || expected.jobRevision!==part.job.revision || expected.resultKey!==imageFingerprint(part.item.result?.src) || (draft.host??draft.source).src!==part.src))
      throw new Error("拆件作业或位图已变化，请重新打开");
  } else if (draft.partsTarget) throw new Error("拆件作业或部件已不存在");
  const p = readVectorDraft(node);
  if ((node.data as Record<string, unknown>).vectorRebuild && !p) throw new Error("矢量草稿格式损坏，已保留原记录，请恢复有效版本");
  if (!p) { if (draft.operationRevision !== 0) throw new Error("草稿已被移除，请重新打开"); return; }
  if (p.nodeId !== draft.nodeId || p.boardId !== draft.boardId || p.id !== draft.id) throw new Error("草稿归属不符（可能复制了节点），请重新打开");
  if (p.operationRevision !== draft.operationRevision) throw new Error("草稿已被更新，请重新打开后重试");
}
export function requireActiveDraft(draft: VectorRebuildDraft): AppNode {
  const s = useBoard.getState();
  if (!s.boards[draft.boardId]) throw new Error("原画布已不存在");
  const node = currentMainImage(draft.nodeId,draft.boardId)?.node ?? (s.activeId===draft.boardId?s.nodes:s.boards[draft.boardId].nodes).find((n) => n.id === draft.nodeId);
  if (!node) throw new Error("节点已删除");
  assertDraftCas(node, draft);
  const part=partSnapshots.get(node);
  if (part) {
    const state=useRunTasks.getState();let changed=false;
    const tasks={...state.tasks};
    for (const [id,task] of Object.entries(tasks)) if (task.boardId===draft.boardId
      && task.nodeId===draft.nodeId && /^(vectorRebuild|vector-editor|vector-save|vector-manual|vector-adjust):/.test(id)) {
      tasks[id]={...task,nodeId:part.sourceNodeId,editView:draft.nodeId};changed=true;
    }
    if (changed) useRunTasks.setState({tasks});
  }
  return node;
}
/** 草稿保存、节点移动不影响源槽与图片版本。 */
export function assertHostSnapshot(draft: VectorRebuildDraft, src: string, revision: number): void {
  const node = requireActiveDraft(draft);
  const current = currentMainImage(node.id,draft.boardId);
  if (!current || current.src !== src || nodeRevision(node) !== revision) throw new Error("节点图片已变化，结果已拒绝");
}
export function assertHostProbe(draft: VectorRebuildDraft, probe: VectorSourceProbe): void {
  assertHostSnapshot(draft, probe.src, probe.revision);
  if (!sourceMatches(draft.host ?? draft.source, probe)) throw new Error("源图内容或版本已变化，请重新打开");
}
export function saveVectorDraft(draft: VectorRebuildDraft): VectorRebuildDraft {
  const node=requireActiveDraft(draft);
  if (!Number.isSafeInteger(draft.operationRevision) || draft.operationRevision < 0 || draft.operationRevision >= Number.MAX_SAFE_INTEGER - 1) throw new Error("草稿操作版本超出安全范围");
  const checked=asVectorRebuildDraft(draft);
  if(!checked)throw Error('矢量草稿格式损坏，未写入');
  const saved = { ...draft, ...checked, operationRevision: draft.operationRevision + 1 };
  const part=partSnapshots.get(node);
  if (part) return savePartDraft(part,saved);
  useBoard.getState().updateData(draft.nodeId, { vectorRebuild: saved }, { result: true, boardId: draft.boardId });
  return saved;
}
/** 新源/复制时显式替换，expected来自最后同步读取；普通save不能绕过CAS。 */
export function replaceVectorDraft(node: AppNode, next: VectorRebuildDraft, expected: VectorRebuildDraft | undefined): VectorRebuildDraft {
  const s = useBoard.getState();
  const part=partSnapshots.get(node);
  if (part) {
    const fresh=resolvePartVectorTarget(node.id,next.boardId);
    if (s.activeId!==next.boardId || node.id!==next.nodeId || !fresh || fresh.job!==part.job || fresh.src!==part.src || fresh.item.result?.src!==part.item.result?.src)
      throw new Error("拆件在打开期间已变化，请重试");
    const actual=partDraft(fresh);
    if (actual?.id!==expected?.id || actual?.operationRevision!==expected?.operationRevision) throw new Error("草稿已被另一窗口更新");
    return savePartDraft(fresh,{...next,operationRevision:1},actual);
  }
  if (s.activeId !== next.boardId || node.id !== next.nodeId || s.nodes.find((n) => n.id === node.id) !== node) throw new Error("节点在打开期间已变化，请重试");
  const actual = readVectorDraft(node);
  if (actual?.id !== expected?.id || actual?.operationRevision !== expected?.operationRevision) throw new Error("草稿已被另一窗口更新");
  const history = (node.data as Record<string, unknown>).vectorRebuildHistory;
  const checked=asVectorRebuildDraft(next);
  if(!checked)throw Error('矢量草稿格式损坏，未写入');
  const saved = { ...next, ...checked, operationRevision: 1 };
  const patch: Record<string, unknown> = { vectorRebuild: saved };
  if (actual) patch.vectorRebuildHistory = [...(Array.isArray(history) ? history : []), actual];
  s.updateData(node.id, patch, { result: true, boardId: next.boardId });
  return saved;
}

/** 所有单件写回均经作业编辑口；同步提交前已完成元数据，订阅不会看见半更新版本。 */
function savePartDraft(target:PartVectorTarget, draft:VectorRebuildDraft, previous?:VectorRebuildDraft):VectorRebuildDraft {
  const checked=asVectorRebuildDraft(draft);
  if(!checked)throw Error('拆件矢量草稿格式损坏，未写入');
  const saved:VectorRebuildDraft={...draft,...checked,partsTarget:targetMetadata(target,target.job.revision+1)};
  const canonical={...saved,nodeId:partVectorTargetId(target.sourceNodeId,target.itemId)};
  const history=[...(target.item.vectorRebuildHistory??[])];
  if (previous && target.item.vectorRebuild) history.push(target.item.vectorRebuild);
  // 首次迁移原始记录连同历史归档；不修改旧节点的数据或已应用像素。
  if (!target.item.vectorRebuild && target.member) {
    const data=target.member.data as Record<string,unknown>;
    if (Array.isArray(data.vectorRebuildHistory)) history.push(...data.vectorRebuildHistory);
    if (data.vectorRebuild) history.push(data.vectorRebuild);
  }
  const current=resolvePartVectorTarget(target.nodeId,target.boardId);
  if (useBoard.getState().activeId!==target.boardId || !current || current.job!==target.job || current.src!==target.src
    || current.item.result?.src!==target.item.result?.src) throw new Error("拆件作业或位图已变化，请重新打开");
  if (useRunTasks.getState().tasks[`quick-elements:${target.job.id}`] || target.job.items.some(item=>item.status==='running'))
    throw new Error("请等待当前拆件任务结束");
  const job:QuickElementJob={...target.job,revision:target.job.revision+1,items:target.job.items.map(item=>item.id===target.itemId
    ? {...item,vectorRebuild:canonical,...(history.length?{vectorRebuildHistory:history}:{})}:item)};
  useBoard.getState().updateData(target.sourceNodeId,{quickElementJob:job},{result:true,boardId:target.boardId});
  return saved;
}
