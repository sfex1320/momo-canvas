import { PROJECTIVE_WORK_MAXIMUM } from "./projectiveWork";
/** 复用runControl：冻结字节、逐边界源/CAS/取消守卫，真实结果才落库。 */
import { Channel, invoke } from "@tauri-apps/api/core";
import type { ModelCard, VectorRebuildCandidate, VectorRebuildDraft, VectorRebuildQuality, VectorTextPlan } from "../types";
import { useBoard } from "../stores/boardStore";
import { pushError } from "../stores/uiStore";
import { storeAssetFile, assetUrl, assetsDir, deleteAssetFile, type StoredFile } from "../services/assetFiles";
import { isTauri, errMsg, uid } from "../utils";
import { acquireSlot, beginTask, endTask, isAbortError } from "../runControl";
import { recognizePoster, posterFonts } from "../services/posterLocal";
import { textsFromOcr } from "../poster/ocr";
import { assertVectorTextReady } from "./textPlan";
import { fetchBytes } from "../services/assetFiles";
import { auditSvg } from "./svgAudit";
import { constraintRefusal, getVectorRebuildExecutionPlan, sourceMatches, normalizeVectorCandidate } from "./draft";
import { sha256Hex, assertHostProbe, assertHostSnapshot, currentMainImage, nodeRevision, probeVectorAsset, probeVectorSource, readVectorDraft, requireActiveDraft, saveVectorDraft } from "./store";
import { assertPreparedReferenceReceipt, installedVectorReferenceModels, normalizeReferenceRebuild, normalizeVectorReference, vectorReferenceConfig, VECTOR_REFERENCE_MODELS, VECTOR_REFERENCE_DEJPG_SUCCESS } from "./reference";
import { configuredVectorStructureModel, assertVectorStructureModel, observeVectorStructure, vectorStructureFailureMessage, VECTOR_STRUCTURE_ANALYSIS_TIMEOUT_MS } from "./structureAnalysis";
import { assertReferenceRedrawAllowed, buildReferenceRedraw } from "./referenceRedraw";
import { buildProjectiveRedraw, snapshotProjectiveRedrawPlan } from "./projectiveRedraw";
import type { WorkBudget } from "./projectiveProjection";
import { ProjectiveCalibrationFailure, bindProjectiveFailure } from "./projectiveDiagnostic";
import { startStructuredRedraw } from './structured/client';
import { createOffscreenRasterBackend } from './structured/backend';
import { detectParts, partDetectionPng } from './structured/partDetection';
import type { PartMask } from './structured/types';
import { compactStructuredResult, structuredSvg } from './structuredCandidate';
import { structuredPng } from './structuredRender';

type VectorRebuildEvent = { kind: "stage" | "progress" | "log"; data: { stage?: string; pct?: number; msg?: string } };
export type VectorRebuildNativeResult = {
  engine: VectorRebuildCandidate["engine"]; engineVersion: string; svg: string; outlineSvg?:string; previewPngBase64: string;
  width: number; height: number; elapsedMs: number; objects: VectorRebuildCandidate["objects"];
  textFonts?: Array<{textId:string;postScriptName:string;family:string;sha256:string}>;
  document?: Record<string, unknown>; objectsTruncated?: boolean; quality: VectorRebuildQuality; log: string[];
  preparedReference?: unknown;
};
type Inflight = { ctrl: AbortController; epoch: number };
const inflight = new Map<string, Inflight>();
let epoch = 0;
export function isVectorRebuildRunning(id: string): boolean { return inflight.has(id); }
export function cancelVectorRebuild(draft: VectorRebuildDraft): void { inflight.get(draft.id)?.ctrl.abort(); }
export function runVectorRebuild(draft: VectorRebuildDraft, progress: (message: string) => void, signal?: AbortSignal, partMasks?: PartMask[]): Promise<VectorRebuildDraft> {
  return run(draft, progress, signal, false, false, false, undefined, undefined, partMasks);
}
export function runVectorRebuildLocal(draft: VectorRebuildDraft, progress: (message: string) => void, signal?: AbortSignal): Promise<VectorRebuildDraft> {
  return run(draft, progress, signal, true);
}
export function analyzeVectorText(draft: VectorRebuildDraft, progress: (message:string)=>void, signal?:AbortSignal):Promise<VectorRebuildDraft> {
  if (draft.textRecovery?.items.length) return Promise.reject(Error("已有文字草稿，请先保留或明确删除条目，再重新识别"));
  return run(draft,progress,signal,false,true);
}
export function analyzeVectorStructure(draft: VectorRebuildDraft, modelKey: string, progress: (message: string) => void, signal?: AbortSignal): Promise<VectorRebuildDraft> {
  try { return run(draft, progress, signal, false, false, false, { key: modelKey, card: configuredVectorStructureModel(modelKey) }); }
  catch (error) { return Promise.reject(error); }
}
export const vectorTextFonts = (signal?:AbortSignal) => posterFonts(true,signal);
export function prepareVectorReference(draft: VectorRebuildDraft, progress: (message: string) => void, signal?: AbortSignal): Promise<VectorRebuildDraft> {
  return run(draft, progress, signal, false, false, true);
}
/** 显式候选入口；不改默认引擎与自动三阶段路线。 */
export function runVectorReferenceRedraw(draft: VectorRebuildDraft, calibration: unknown, progress: (message: string) => void, signal?: AbortSignal): Promise<VectorRebuildDraft> {
  if (!calibration || typeof calibration !== "object" || Array.isArray(calibration)) throw Error("参考校准必须是明确JSON对象，不能回落默认描摹");
  assertReferenceRedrawAllowed(draft);
  if (!draft.reference) throw Error("请先准备独立参考，再输入与其对应的校准数据");
  const schema = Object.getOwnPropertyDescriptor(calibration, "schemaVersion")?.value;
  if (schema === 2) {
    const budget = { remaining: PROJECTIVE_WORK_MAXIMUM };
    const plan = snapshotProjectiveRedrawPlan(calibration, budget, signal);
    const reference=normalizeVectorReference(draft.reference,draft.source);
    if(!reference||plan.referenceToSource.some((n,i)=>n!==reference.referenceToSource[i]))throw Error('投影校准到原图的映射与绑定参考的权威坐标不一致；原图参考须恒等，高清参考须使用已记录的2x逆映射');
    return run(draft, progress, signal, false, false, false, undefined, { plan, budget });
  }
  if (schema !== 1) throw Error("不支持的参考校准schema/route，不会回落默认引擎");
  return run(draft, progress, signal, false, false, false, undefined, { plan: structuredClone(calibration) });
}
async function redrawPreview(svg: string, width: number, height: number, signal: AbortSignal): Promise<Uint8Array> {
  if (width * height > 16_777_216) throw Error("候选预览超过16MP预算");
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  try {
    const image = new Image();
    await new Promise<void>((resolve, reject) => {
      const done = (error?: unknown) => { image.onload = image.onerror = null; signal.removeEventListener("abort", abort); error ? reject(error) : resolve(); };
      const abort = () => { image.src = ""; done(signal.reason ?? Error("已取消")); };
      image.onload = () => done(); image.onerror = () => done(Error("实际SVG预览无法解码")); signal.addEventListener("abort", abort, { once: true });
      image.src = url; if (signal.aborted) abort();
    });
    signal.throwIfAborted();
    const canvas = document.createElement("canvas"); canvas.width = width; canvas.height = height;
    const context = canvas.getContext("2d"); if (!context) throw Error("无法建立候选预览"); context.drawImage(image, 0, 0, width, height);
    const png = await new Promise<Blob>((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(Error("无法保存候选PNG")), "image/png"));
    signal.throwIfAborted(); return new Uint8Array(await png.arrayBuffer());
  } finally { URL.revokeObjectURL(url); }
}
async function run(draft: VectorRebuildDraft, progress: (message: string) => void, signal: AbortSignal | undefined, local: boolean, ocr=false, reference=false, structure?: { key: string; card: ModelCard }, redraw?: { plan: unknown; budget?: WorkBudget }, partMasks?: PartMask[]): Promise<VectorRebuildDraft> {
  const structuredMode = draft.config.engine === 'structured-redraw' && !local && !ocr && !reference && !structure && !redraw;
  if (!isTauri && !structuredMode) throw new Error("此矢量引擎仅桌面版支持");
  // I2 的调用方掩码同原图一起冻结，运行期间不得被外部修改。
  const masks = partMasks?.map(m => ({...m, bbox:[...m.bbox], mask:m.mask.slice()}));
  const preference = draft.referenceRebuild === undefined ? undefined : normalizeReferenceRebuild(draft.referenceRebuild);
  if (draft.referenceRebuild !== undefined && !preference) throw Error("高清参考拟合偏好无效，色数须为2～16整数");
  const guided = redraw === undefined && !structure && !reference && !ocr && !local && draft.config.engine === "inkvec-quality" && preference?.enabled === true;
  if (guided && draft.reference?.schemaVersion === 2) throw Error("当前是原图参考（未经增强），不能作为高清拟合输入；请先明确准备高清参考");
  const referenceConfig = reference || guided ? vectorReferenceConfig(draft.source) : undefined;
  const plan = getVectorRebuildExecutionPlan(draft);
  const config = { ...plan.config, lockedPalette: local ? [] : plan.config.lockedPalette };
  const base = draft.candidates.find((c) => c.id === draft.selectedCandidateId);
  if (local && (draft.config.engine !== "inkvec-constrained" || base?.engine !== "inkvec-constrained" || !base.document || !draft.selectedObjectIds.length)) throw new Error("请选择受约束候选中的路径后局部重算");
  if (local && draft.selectedObjectIds.some((id) => !/^face-[0-9]+$/.test(id) || !base?.objects.some((o) => o.id === id))) throw new Error("局部路径选择已失效");
  if (local) {
    // 局部分区沿用权威文档；草稿中的主体色偏好仅用于下一次整图。
    delete config.flatColors;
    const document = base!.document!;
    if (Object.prototype.hasOwnProperty.call(document, "flatProfile")) {
      const profile = document.flatProfile;
      const colors = profile && typeof profile === "object" && !Array.isArray(profile) ? (profile as Record<string, unknown>).colors : undefined;
      if (typeof colors !== "number" || !Number.isInteger(colors) || colors < 2 || colors > 16) throw new Error("原文档主体色数必须为2～16的整数，请重新整图重建");
      config.flatColors = colors;
    }
  }
  const refusal = ocr || reference || structure || redraw !== undefined ? null : constraintRefusal({ ...draft, config, protectedRegions: plan.protectedRegions, textRecovery: plan.textRecovery });
  if (refusal) throw new Error(refusal);
  const initial = requireActiveDraft(draft);
  const slot = currentMainImage(draft.nodeId);
  if (!slot) throw new Error("节点没有可编辑主图");
  const frozen = { src: slot.src, revision: nodeRevision(initial) };
  // 在第一次异步hash之前注册，排队和输入准备期间也可取消。
  const key = `vectorRebuild:${draft.nodeId}`;
  const taskSignal = beginTask(key, "vectorRebuild");
  const ctrl = new AbortController();
  const mine = ++epoch;
  const nativeTaskId = `${reference ? "vr_ref" : "vr"}_${uid(14)}_${mine.toString(36)}`;
  const referenceTaskId = reference ? nativeTaskId : guided ? `vr_ref_${uid(14)}_${mine.toString(36)}` : "";
  const abort = () => ctrl.abort();
  signal?.addEventListener("abort", abort);
  taskSignal.addEventListener("abort", abort);
  if (signal?.aborted || taskSignal.aborted) ctrl.abort();
  let nativeCancel: { command: "enhance_cancel" | "vector_rebuild_cancel"; taskId: string } | undefined;
  const abortNative = () => { if (nativeCancel) void invoke(nativeCancel.command, { taskId: nativeCancel.taskId }).catch((e) => pushError("矢量重建取消失败", errMsg(e))); };
  ctrl.signal.addEventListener("abort", abortNative);
  inflight.set(draft.id, { ctrl, epoch: mine });
  let structureTimedOut = false;
  const structureTimer = structure ? setTimeout(() => { structureTimedOut = true; ctrl.abort(); }, VECTOR_STRUCTURE_ANALYSIS_TIMEOUT_MS) : undefined;
  let running = draft;
  let release: (() => void) | undefined;
  let unsubscribe: (() => void) | undefined;
  let saving = false;
  let staged: StoredFile | undefined;
  let stagedReference: string | undefined;
  let attached = false;
  let referenceAttached = false;
  let referenceInput: VectorRebuildCandidate["referenceInput"];
  const persist = (next: VectorRebuildDraft) => {
    saving = true;
    try { running = saveVectorDraft(next); return running; } finally { saving = false; }
  };
  const guard = () => { ctrl.signal.throwIfAborted(); assertHostSnapshot(running, frozen.src, frozen.revision); };
  const assertReferenceProbe = (ref: NonNullable<VectorRebuildDraft["reference"]>, probe: Awaited<ReturnType<typeof probeVectorAsset>>) => {
    const png=[137,80,78,71,13,10,26,10].every((v,i)=>probe.bytes[i]===v);
    const jpeg=probe.bytes[0]===255&&probe.bytes[1]===216&&probe.bytes[2]===255;
    const webp=[82,73,70,70].every((v,i)=>probe.bytes[i]===v)&&[87,69,66,80].every((v,i)=>probe.bytes[i+8]===v);
    if (probe.hash !== ref.hash || probe.width !== ref.width || probe.height !== ref.height || (ref.schemaVersion===1 ? !png : !normalizeVectorReference(ref,running.source)||!sourceMatches(running.source,probe)||!png&&!jpeg&&!webp)) throw Error(ref.schemaVersion===1 ? "高清参考实际内容、PNG或尺寸已变化，已拒绝本轮拟合" : "原图参考实际PNG/JPEG/WebP字节、尺寸或源绑定已变化，已拒绝本轮重绘");
  };
  const verifyGuidedInputs = async () => {
    if (!referenceInput) return;
    const sourceProbe = await probeVectorAsset(running.source.src, running.source.revision, ctrl.signal); guard();
    if (!sourceMatches(running.source, sourceProbe)) throw Error("参考拟合期间原图实际内容变化，已拒绝迟到候选");
    const probe = await probeVectorAsset(referenceInput.reference.src, running.source.revision, ctrl.signal); guard();
    assertReferenceProbe(referenceInput.reference, probe);
    return probe.bytes;
  };
  try {
    guard();
    persist({ ...running, execution: "running", error: undefined, projectiveFailure: undefined });
    unsubscribe = useBoard.subscribe(() => {
      try {
        const s = useBoard.getState(), current = currentMainImage(draft.nodeId);
        if (s.activeId !== draft.boardId || !current || current.src !== frozen.src || nodeRevision(current.node) !== frozen.revision) { ctrl.abort(); return; }
        const persisted = readVectorDraft(current.node);
        if (!saving && (persisted?.id !== running.id || persisted.operationRevision !== running.operationRevision)) ctrl.abort();
      } catch { ctrl.abort(); }
    });
    progress(!ocr && !structure && plan.inactiveReasons.length
      ? `准备输入…本轮不参与：${plan.inactiveReasons.join("、")}；设置已保留，切回受约束重建可继续使用`
      : "准备输入…");
    const host = await probeVectorSource(initial, ctrl.signal);
    guard(); assertHostProbe(running, host);
    const original = sourceMatches(running.source, { ...host, revision: running.source.revision })
      ? host : await probeVectorAsset(running.source.src, running.source.revision, ctrl.signal);
    guard();
    if (!sourceMatches(running.source, { ...original, revision: running.source.revision })) throw new Error("保存的原图内容已变化，请重新导入原图");
    if (structuredMode) {
      const pixels = await createOffscreenRasterBackend().decode(original.bytes); guard();
      if (pixels.width !== running.source.width || pixels.height !== running.source.height) throw Error('结构化原图像素尺寸不一致');
      const detection = masks ? {masks,semantic:masks.length>0,modelVersion:undefined} : await detectParts(isTauri?await partDetectionPng(pixels):new Uint8Array(),pixels,ctrl.signal,undefined,message=>progress(message)); guard();
      const result = await startStructuredRedraw({...pixels, masks:detection.masks, structureCorrections:structuredClone(running.structureCorrections??[]), options:{tolerance:config.tolerance}}, {signal:ctrl.signal, onProgress:p=>progress(`结构化重绘 · ${p.stage}（${p.completed}/${p.total}）`)}).promise; guard();
      const structured = compactStructuredResult(result, config.tolerance), svg = structuredSvg(structured, pixels.width, pixels.height);
      structured.semantic=detection.semantic;
      if(detection.modelVersion)structured.modelVersion=detection.modelVersion;
      const audit = auditSvg(svg); if (!audit.ok) throw Error(`结构化SVG校验失败：${audit.reason}`);
      const bytes = await structuredPng(structured, pixels.width, pixels.height, ctrl.signal); guard();
      const previewHash = await sha256Hex(bytes); guard();
      const verify = async () => {
        const source = await probeVectorAsset(running.source.src, running.source.revision, ctrl.signal); guard();
        if (!sourceMatches(running.source,source)) throw Error('结构化重绘期间原图内容已变化，结果已拒绝');
        assertHostProbe(running, await probeVectorSource(requireActiveDraft(running),ctrl.signal)); guard();
      };
      await verify();
      const stored = staged = await storeAssetFile(bytes,'png','image'); guard(); await verify();
      const candidate = normalizeVectorCandidate({id:`cand_${uid(10)}`, engine:'structured-redraw',engineVersion:'momo-structured-i3-v1',svg,structured,preview:assetUrl(stored.path),previewHash,width:pixels.width,height:pixels.height,elapsedMs:result.timings.total,objects:[],objectsTruncated:false,quality:{status:'NEEDS_REVIEW',profile:'structured-redraw',issues:[]},operation:'trace',createdAt:Date.now()},running.source);
      if (!candidate) throw Error('结构化候选持久化校验失败');
      const completed = persist({...running,execution:'done',candidates:[...running.candidates,candidate],selectedCandidateId:candidate.id,selectedObjectIds:[],error:undefined}); attached=true; return completed;
    }
    release = await acquireSlot(ctrl.signal);
    guard();
    if (redraw !== undefined) {
      assertReferenceRedrawAllowed(running);
      const frozenReference = running.reference;
      if (!frozenReference) throw Error("独立参考已变化");
      const verify = async () => {
        const ref = await probeVectorAsset(frozenReference.src, running.source.revision, ctrl.signal); guard(); assertReferenceProbe(frozenReference, ref);
        const source = await probeVectorAsset(running.source.src, running.source.revision, ctrl.signal); guard();
        if (!sourceMatches(running.source, source)) throw Error("参考重绘期间原图内容已变化");
        assertHostProbe(running, await probeVectorSource(requireActiveDraft(running), ctrl.signal)); guard();
      };
      await verify(); progress("按独立正背面对应点计算可见Bezier边…");
      const started = performance.now();
      const result = redraw.budget
        ? await buildProjectiveRedraw(redraw.plan, running.source, frozenReference, ctrl.signal, redraw.budget)
        : await buildReferenceRedraw(redraw.plan, running.source, frozenReference, ctrl.signal); guard();
      const audit = auditSvg(result.svg); if (!audit.ok) throw Error(`参考重绘SVG校验失败：${audit.reason}`);
      const bytes = await redrawPreview(audit.svg, running.source.width, running.source.height, ctrl.signal); guard();
      const previewHash = await sha256Hex(bytes); guard(); await verify();
      const stored = staged = await storeAssetFile(bytes, "png", "image"); guard(); await verify();
      const candidate = normalizeVectorCandidate({ id: `cand_${uid(10)}`, engine: "reference-calibrated", engineVersion: "engineVersion" in result ? result.engineVersion : "momo-affine-bezier-v1", svg: audit.svg, preview: assetUrl(stored.path), previewHash, width: running.source.width, height: running.source.height, elapsedMs: performance.now() - started, objects: result.objects, objectsTruncated: false, quality: result.quality, operation: "trace", createdAt: Date.now(), referenceRedraw: { calibration: result.calibration, reference: structuredClone(frozenReference), reports: result.reports } }, running.source);
      if (!candidate) throw Error("参考重绘候选持久化合同无效");
      const completed = persist({ ...running, execution: "done", candidates: [...running.candidates, candidate], selectedCandidateId: candidate.id, selectedObjectIds: [], error: undefined }); attached = true; return completed;
    }
    if (structure) {
      progress("本机视觉结构观察中…最多60秒；仅部分观察，完成后仍需人工校对");
      const review = await observeVectorStructure(structure.key, structure.card, original.bytes, running.source, ctrl.signal, running.structureReview);
      guard();
      const checked = await probeVectorAsset(running.source.src, running.source.revision, ctrl.signal);
      guard();
      if (!sourceMatches(running.source, checked)) throw Error("结构观察期间原图实际内容变化，已拒绝迟到结果");
      assertHostProbe(running, await probeVectorSource(requireActiveDraft(running), ctrl.signal)); guard();
      assertVectorStructureModel(structure.key, structure.card);
      return persist({ ...running, structureReview: review, execution: "done", error: undefined });
    }
    if (guided && running.reference?.schemaVersion === 1) {
      let cached: Awaited<ReturnType<typeof probeVectorAsset>> | undefined;
      try { cached = await probeVectorAsset(running.reference.src, running.source.revision, ctrl.signal); }
      catch { guard(); progress("高清参考不可读，按冻结原图重新准备…"); }
      guard();
      if (cached) { assertReferenceProbe(running.reference, cached); referenceInput = { reference: structuredClone(running.reference), paletteColors: preference!.paletteColors }; }
    }
    if ((reference || guided && !referenceInput) && referenceConfig) {
      progress("准备在位模型与独立高清参考…");
      const models = await installedVectorReferenceModels(ctrl.signal); guard();
      const { join } = await import("@tauri-apps/api/path");
      const { exists } = await import("@tauri-apps/plugin-fs");
      const outPath = await join(await assetsDir(), `vector-reference-${referenceTaskId}.png`); guard();
      if (await exists(outPath)) throw Error("参考输出路径已存在，已保留原文件，请重试");
      guard(); stagedReference = outPath;
      let observedSuccess = false;
      let registrationCancelSent = false;
      let firstReferenceEvent = true;
      const onEvent = new Channel<VectorRebuildEvent>();
      onEvent.onmessage = event => {
        const first = firstReferenceEvent; firstReferenceEvent = false;
        if (ctrl.signal.aborted) {
          // 首事件意味着run_core已注册；弥补提交后过早cancel未命中，至多补一次本task。
          if (first && !registrationCancelSent) {
            registrationCancelSent = true;
            void invoke("enhance_cancel", { taskId: referenceTaskId }).catch(e => pushError("高清参考取消失败", errMsg(e)));
          }
          return;
        }
        if (inflight.get(draft.id)?.epoch !== mine) return;
        if (event.kind === "log" && event.data.msg === VECTOR_REFERENCE_DEJPG_SUCCESS) observedSuccess = true;
        progress(event.data.stage ?? event.data.msg ?? "准备高清参考…");
      };
      nativeCancel = { command: "enhance_cancel", taskId: referenceTaskId };
      const result = await invoke<{ outPath: string; width: number; height: number }>("enhance_upscale", { taskId: referenceTaskId, inputBytes: original.bytes, outPath, modelPath: models.upscale, config: { ...referenceConfig, dejpegModelPath: models.dejpeg }, onEvent });
      guard();
      nativeCancel = undefined;
      if (result.outPath !== outPath) throw Error("参考输出路径与本attempt不符，已拒绝挂接");
      const probe = await probeVectorAsset(assetUrl(outPath), running.source.revision, ctrl.signal); guard();
      if (![137, 80, 78, 71, 13, 10, 26, 10].every((v, i) => probe.bytes[i] === v) || probe.width !== result.width || probe.height !== result.height) throw Error("参考PNG容器或实际尺寸与结果不符");
      const checked = await probeVectorAsset(running.source.src, running.source.revision, ctrl.signal); guard();
      if (!sourceMatches(running.source, checked)) throw Error("参考生成期间原图内容变化，已拒绝迟到结果");
      assertHostProbe(running, await probeVectorSource(requireActiveDraft(running), ctrl.signal)); guard();
      const sx = probe.width / running.source.width, sy = probe.height / running.source.height;
      const prepared = normalizeVectorReference({ schemaVersion: 1, id: `ref_${referenceTaskId}`, src: probe.src, hash: probe.hash, width: probe.width, height: probe.height, createdAt: Date.now(), source: { hash: running.source.hash, width: running.source.width, height: running.source.height, revision: running.source.revision }, requestedScale: 2, coordinateConvention: "pixel-corner", sourceToReference: [sx, 0, 0, 0, sy, 0, 0, 0, 1], referenceToSource: [1 / sx, 0, 0, 0, 1 / sy, 0, 0, 0, 1], alpha: "resampled", models: { ...VECTOR_REFERENCE_MODELS, verification: "path-present-only" }, config: referenceConfig, dejpeg: { requested: true, observedSuccess, ...(observedSuccess ? { successEvent: VECTOR_REFERENCE_DEJPG_SUCCESS } : {}) } }, running.source);
      if (!prepared || prepared.schemaVersion!==1) throw Error("参考来源、2x尺寸或配置无效，原参考已保留");
      const completed = persist({ ...running, execution: reference ? "done" : "running", reference: prepared, error: undefined });
      referenceAttached = true;
      if (reference) return completed;
      referenceInput = { reference: structuredClone(prepared), paletteColors: preference!.paletteColors };
    }
    if (ocr) {
      progress("本机OCR识别中…文字框只供校对，不自动擦除原字");
      const texts = await recognizePoster(running.source.src,ctrl.signal);
      guard();
      const checked = await probeVectorAsset(running.source.src,running.source.revision,ctrl.signal);
      guard();
      if (!sourceMatches(running.source,checked)) throw Error("OCR期间原图内容发生变化，已丢弃识别结果");
      const size={width:running.source.width,height:running.source.height};
      const items=textsFromOcr(texts,size,size);
      if(items.length>24) throw Error("OCR超过24条预算，请手动缩小处理范围；原记录已保留");
      return persist({...running,execution:"done",error:undefined,textRecovery:{schemaVersion:1,sourceHash:running.source.hash,enabled:false,items:items.map(text=>({text,maskConfirmed:false,background:"#ffffff",backgroundConfirmed:false,fontLicenseConfirmed:false}))}});
    }
    // 局部重算重放候选的冻结文字方案；新编辑的正文不能混入旧共享边文档。
    const textPlan:VectorTextPlan|undefined=local ? base?.textRecovery : plan.textRecovery;
    let textRecovery:Record<string,unknown>|undefined;
    if(textPlan?.enabled){
      assertVectorTextReady(textPlan,running.source);
      let total=0;
      const items=[];
      for(const item of textPlan.items.filter(i=>i.text.mode==="editable")){
        const {bytes}=await fetchBytes(item.glyphMask!.src);guard();
        total+=bytes.byteLength;
        if(!bytes.byteLength||bytes.byteLength>4*1024*1024||total>16*1024*1024||await sha256Hex(bytes)!==item.glyphMask!.hash) throw Error("文字蒙版内容已变化或超过预算，请重新检查");
        guard();
        items.push({...item,maskPng:Array.from(bytes),glyphMask:undefined});
      }
      textRecovery={schemaVersion:1,sourceHash:textPlan.sourceHash,items};
    }
    const onEvent = new Channel<VectorRebuildEvent>();
    let firstFitEvent = true;
    onEvent.onmessage = (event) => {
      const first = firstFitEvent; firstFitEvent = false;
      if (guided && ctrl.signal.aborted && first) void invoke("vector_rebuild_cancel", { taskId: nativeTaskId }).catch(e => pushError("参考拟合取消失败", errMsg(e)));
      if (!ctrl.signal.aborted && inflight.get(draft.id)?.epoch === mine) progress(event.data.stage ?? event.data.msg ?? "处理中…");
    };
    const referenceBytes = await verifyGuidedInputs(); guard();
    const preparedReference = referenceInput && referenceBytes ? { schemaVersion: 1, sourceHash: running.source.hash, sourceWidth: running.source.width, sourceHeight: running.source.height, pngBytes: Array.from(referenceBytes), referenceHash: referenceInput.reference.hash, referenceWidth: referenceInput.reference.width, referenceHeight: referenceInput.reference.height, paletteColors: referenceInput.paletteColors } : undefined;
    if (guided && !preparedReference) throw Error("缺少实际校验的高清参考输入");
    if (guided) progress("高清参考已准备，正在拟合可编辑几何…主体与画质仍待复核");
    nativeCancel = { command: "vector_rebuild_cancel", taskId: nativeTaskId };
    const res = await invoke<VectorRebuildNativeResult>("vector_rebuild_image", {
      taskId: nativeTaskId, inputBytes: original.bytes,
      config: { ...config, operation: local ? "refit" : "trace", document: local ? base?.document : undefined,
        selectedFaces: local ? running.selectedObjectIds : [], protectedRegions: plan.protectedRegions, ...(textRecovery ? {textRecovery}: {}) }, ...(preparedReference ? { preparedReference } : {}), onEvent,
    });
    guard();
    nativeCancel = undefined;
    if (referenceInput) { assertPreparedReferenceReceipt(res.preparedReference, referenceInput, running.source); await verifyGuidedInputs(); guard(); }
    if(textRecovery){
      const checked=await probeVectorAsset(running.source.src,running.source.revision,ctrl.signal);guard();
      if(!sourceMatches(running.source,checked))throw Error("文字重建期间原图内容变化，已拒绝迟到候选");
    }
    if (res.engine !== running.config.engine || res.width !== running.source.width || res.height !== running.source.height) throw new Error("引擎、原图尺寸或坐标不一致，拒绝候选");
    const audit = auditSvg(res.svg);
    if (!audit.ok) throw new Error(`引擎输出未通过SVG校验：${audit.reason}`);
    let outlineSvg:string|undefined;
    if(textRecovery){
      const outlined=auditSvg(res.outlineSvg??"");
      if(!outlined.ok||new DOMParser().parseFromString(outlined.svg,"image/svg+xml").querySelector("text,tspan,image"))throw Error("文字转曲副本缺失或不安全，拒绝不完整图文候选");
      outlineSvg=outlined.svg;
    }
    // 同一文件URL也可能被外部编辑器改写；只比较src/rev不足以证明仍是同图。
    assertHostProbe(running, await probeVectorSource(requireActiveDraft(running), ctrl.signal));
    guard();
    if (!res.previewPngBase64 || res.previewPngBase64.length > 350_000_000) throw new Error("预览为空或超过预算");
    const decoded = atob(res.previewPngBase64), bytes = Uint8Array.from(decoded, (c) => c.charCodeAt(0));
    guard();
    const previewHash = await sha256Hex(bytes);
    guard();
    const stored = staged = await storeAssetFile(bytes, "png", "image");
    guard();
    assertHostProbe(running, await probeVectorSource(requireActiveDraft(running), ctrl.signal));
    guard();
    if (referenceInput) { await verifyGuidedInputs(); guard(); }
    const candidate = normalizeVectorCandidate({
      id: `cand_${uid(10)}`, engine: res.engine, engineVersion: res.engineVersion,
      svg: audit.svg, ...(outlineSvg?{outlineSvg}:{}), preview: assetUrl(stored.path), previewHash, width: res.width, height: res.height,
      elapsedMs: res.elapsedMs, objects: res.objects, objectsTruncated: res.objectsTruncated === true,
      ...(referenceInput ? { referenceInput: structuredClone(referenceInput) } : {}),
      parameters: structuredClone(config), protectedRegions: structuredClone(plan.protectedRegions), operation: local ? "refit" : "trace", parentCandidateId: local ? base?.id : undefined, createdAt: Date.now(),
      document: res.document, quality: res.quality,
      ...(textRecovery && textPlan ? {textRecovery:{...structuredClone(textPlan),items:textPlan.items.map(item=>{
        const proof=res.textFonts?.find(font=>font.textId===item.text.id);
        if(item.text.mode==="editable"&&(!proof||proof.postScriptName!==item.text.fontPostScriptName||!/^[a-f0-9]{64}$/.test(proof.sha256))) throw Error("原生字体证明缺失或不符");
        return proof?{...structuredClone(item),fontHash:proof.sha256,text:{...structuredClone(item.text),fontFamily:proof.family}}:structuredClone(item);
      })}}:{}),
    },running.source);
    if (!candidate) throw new Error("引擎候选结构不合法");
    const completed = persist({ ...running, execution: "done", candidates: [...running.candidates, candidate], selectedCandidateId: candidate.id, selectedObjectIds: [], error: undefined });
    attached = true;
    return completed;
  } catch (error) {
    const qualityFailure = error instanceof ProjectiveCalibrationFailure && error.qualityFailure;
    const aborted = !qualityFailure && !structureTimedOut && (ctrl.signal.aborted || isAbortError(error));
    const message = structureTimedOut ? "本机结构观察超过60秒上限，旧校对已保留；可人工继续" : structure ? vectorStructureFailureMessage(error) : errMsg(error);
    // CAS/归属失效时禁止伪造保存成功；只在仍属于本attempt时持久终态。
    try {
      requireActiveDraft(running);
      const current = currentMainImage(running.nodeId);
      const changed = !current || current.src !== frozen.src || nodeRevision(current.node) !== frozen.revision;
      const diagnostic = !changed && redraw?.budget && running.reference && error instanceof ProjectiveCalibrationFailure
        ? bindProjectiveFailure(error,running,nativeTaskId)
        : undefined;
      const result = persist({ ...running, execution: changed ? "interrupted" : aborted ? "canceled" : "failed", error: changed ? "图片已变化，迟到结果已丢弃" : aborted ? undefined : message, projectiveFailure:diagnostic });
      if (!aborted && !changed) pushError("矢量重建", message);
      return result;
    } catch { throw structure ? Error(message) : error; }
  } finally {
    if (structureTimer !== undefined) clearTimeout(structureTimer);
    unsubscribe?.();
    if (inflight.get(draft.id)?.epoch === mine) inflight.delete(draft.id);
    ctrl.signal.removeEventListener("abort", abortNative);
    signal?.removeEventListener("abort", abort);
    taskSignal.removeEventListener("abort", abort);
    release?.();
    endTask(key, taskSignal);
    // 只回收本attempt新建且尚未挂接的文件；正常候选/撤销历史仍拥有其媒体。
    if (staged && !attached) await deleteAssetFile(staged.path, staged.thumb);
    if (stagedReference && !referenceAttached) await deleteAssetFile(stagedReference);
  }
}
