import {structuredColorOptions} from './smartConfig';
import { normalizeSmartVectorConfig } from './smartConfig';
import { invokeSmartVector, prepareSmartVectorInput, smartVectorReport } from './smartNative';
import { PROJECTIVE_WORK_MAXIMUM } from "./projectiveWork";
/** 复用runControl：冻结字节、逐边界源/CAS/取消守卫，真实结果才落库。 */
import { Channel, invoke } from "@tauri-apps/api/core";
import type { ModelCard, VectorRebuildCandidate, VectorRebuildDraft, VectorRebuildQuality } from "../types";
import { useBoard } from "../stores/boardStore";
import { pushError } from "../stores/uiStore";
import { storeAssetFile, assetUrl, assetsDir, deleteAssetFile, type StoredFile } from "../services/assetFiles";
import { isTauri, errMsg, uid } from "../utils";
import { acquireSlot, beginTask, endTask, updateTask, isAbortError } from "../runControl";
import { recognizePoster, posterFonts } from "../services/posterLocal";
import { textsFromOcr } from "../poster/ocr";
import { auditSvg } from "./svgAudit";
import { constraintRefusal, getVectorRebuildExecutionPlan, sourceMatches, normalizeVectorCandidate } from "./draft";
import { sha256Hex, assertHostProbe, assertHostSnapshot, currentMainImage, nodeRevision, probeVectorAsset, probeVectorSource, readVectorDraft, requireActiveDraft, saveVectorDraft } from "./store";
import { installedVectorReferenceModels, normalizeVectorReference, vectorReferenceConfig, VECTOR_REFERENCE_MODELS, VECTOR_REFERENCE_DEJPG_SUCCESS } from "./reference";
import { configuredVectorStructureModel, assertVectorStructureModel, observeVectorStructure, vectorStructureFailureMessage, VECTOR_STRUCTURE_ANALYSIS_TIMEOUT_MS } from "./structureAnalysis";
import { assertReferenceRedrawAllowed, buildReferenceRedraw } from "./referenceRedraw";
import { buildProjectiveRedraw, snapshotProjectiveRedrawPlan } from "./projectiveRedraw";
import type { WorkBudget } from "./projectiveProjection";
import { ProjectiveCalibrationFailure, bindProjectiveFailure } from "./projectiveDiagnostic";
import { startStructuredRedraw, prepareStructuredOutput, releaseStructuredSession } from './structured/client';
import { createOffscreenRasterBackend } from './structured/backend';
import { cachedStructuredInput, cacheHash } from './structured/stageCache';
import { detectParts, partDetectionPng, partDetectionStatus } from './structured/partDetection';
import type { PartMask } from './structured/types';
import { fillVectorOutputBackground, vectorOutputBackground } from './outputBackground';

type VectorRebuildEvent = { kind: "stage" | "progress" | "log"; data: { stage?: string; pct?: number; msg?: string } };
export type VectorRebuildNativeResult = {
  engine: VectorRebuildCandidate["engine"]; engineVersion: string; svg: string;
  width: number; height: number; elapsedMs: number; objects: VectorRebuildCandidate["objects"];
  objectsTruncated?: boolean; quality: VectorRebuildQuality; log: string[];
};
type Inflight = { ctrl: AbortController; epoch: number };
const inflight = new Map<string, Inflight>();
let epoch = 0;
export function isVectorRebuildRunning(id: string): boolean { return inflight.has(id); }
export function cancelVectorRebuild(draft: VectorRebuildDraft): void { inflight.get(draft.id)?.ctrl.abort(); }
export function runVectorRebuild(draft: VectorRebuildDraft, progress: (message: string) => void, signal?: AbortSignal, partMasks?: PartMask[], options?:{refreshParts?:boolean}): Promise<VectorRebuildDraft> {
  return run(draft, progress, signal, false, false, false, undefined, undefined, partMasks, options?.refreshParts);
}
export function runVectorRebuildLocal(_draft: VectorRebuildDraft, _progress: (message: string) => void, _signal?: AbortSignal): Promise<VectorRebuildDraft> {
  return Promise.reject(Error("旧引擎已下线，不能局部重算或编辑共边；历史候选仍可导出和应用"));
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
async function redrawPreview(svg: string, width: number, height: number, signal: AbortSignal, maxPixels = 16_777_216): Promise<Uint8Array> {
  if (width * height > maxPixels) throw Error(`候选预览超过${Math.round(maxPixels / 1_000_000)}MP预算`);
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
async function run(draft: VectorRebuildDraft, report: (message: string) => void, signal: AbortSignal | undefined, local: boolean, ocr=false, reference=false, structure?: { key: string; card: ModelCard }, redraw?: { plan: unknown; budget?: WorkBudget }, partMasks?: PartMask[], refreshParts=false): Promise<VectorRebuildDraft> {
  const plan = getVectorRebuildExecutionPlan(draft);
  draft = { ...draft, config: { ...draft.config, engine: plan.config.engine, tolerance: plan.config.tolerance } };
  const structuredMode = draft.config.engine === 'structured-redraw' && !local && !ocr && !reference && !structure && !redraw;
  if (!isTauri && !structuredMode) throw new Error("此矢量引擎仅桌面版支持");
  // I2 的调用方掩码同原图一起冻结，运行期间不得被外部修改。
  const masks = partMasks?.map(m => ({...m, bbox:[...m.bbox], mask:m.mask.slice()}));
  const referenceConfig = reference ? vectorReferenceConfig(draft.source) : undefined;
  const config = { ...plan.config };
  const refusal = ocr || reference || structure || redraw !== undefined ? null : constraintRefusal({ ...draft, config, protectedRegions: plan.protectedRegions, textRecovery: plan.textRecovery });
  if (refusal) throw new Error(refusal);
  const initial = requireActiveDraft(draft);
  const slot = currentMainImage(draft.nodeId,draft.boardId);
  if (!slot) throw new Error("节点没有可编辑主图");
  const frozen = { src: slot.src, revision: nodeRevision(initial) };
  // 在第一次异步hash之前注册，排队和输入准备期间也可取消。
  const key = `vectorRebuild:${draft.nodeId}`;
  const taskSignal = beginTask(key, "vectorRebuild",{nodeId:draft.nodeId,boardId:draft.boardId,editor:"vector"});
  const progress=(message:string)=>{updateTask(key,{progress:message},taskSignal);report(message);};
  const ctrl = new AbortController();
  const mine = ++epoch;
  const nativeTaskId = `${reference ? "vr_ref" : "vr"}_${uid(14)}_${mine.toString(36)}`;
  const referenceTaskId = reference ? nativeTaskId : "";
  const abort = () => ctrl.abort();
  signal?.addEventListener("abort", abort);
  taskSignal.addEventListener("abort", abort);
  if (signal?.aborted || taskSignal.aborted) ctrl.abort();
  let nativeCancel: { command: "enhance_cancel" | "vectorize_cancel"; taskId: string } | undefined;
  const abortNative = () => { if (nativeCancel) void invoke(nativeCancel.command, { taskId: nativeCancel.taskId }).catch((e) => pushError("矢量重建取消失败", errMsg(e))); };
  ctrl.signal.addEventListener("abort", abortNative);
  inflight.set(draft.id, { ctrl, epoch: mine });
  let structureTimedOut = false;
  let outcome:{error?:string;cancelled?:boolean}|undefined;
  const structureTimer = structure ? setTimeout(() => { structureTimedOut = true; ctrl.abort(); }, VECTOR_STRUCTURE_ANALYSIS_TIMEOUT_MS) : undefined;
  let running = draft;
  let release: (() => void) | undefined;
  let unsubscribe: (() => void) | undefined;
  let saving = false;
  let staged: StoredFile | undefined;
  let stagedReference: string | undefined;
  let smartSvgPath: string | undefined;
  let attached = false;
  let structuredSessionId:string|undefined;
  let referenceAttached = false;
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
  try {
    guard();
    persist({ ...running, execution: "running", error: undefined, projectiveFailure: undefined });
    unsubscribe = useBoard.subscribe(() => {
      try {
        const s = useBoard.getState(), current = currentMainImage(draft.nodeId);
        if (!s.boards[draft.boardId] || !current || current.src !== frozen.src || nodeRevision(current.node) !== frozen.revision) { ctrl.abort(); return; }
        const persisted = readVectorDraft(current.node);
        if (!saving && (persisted?.id !== running.id || persisted.operationRevision !== running.operationRevision)) ctrl.abort();
      } catch { ctrl.abort(); }
    });
    progress(!ocr && !structure && plan.inactiveReasons.length
      ? `准备输入…本轮不参与：${plan.inactiveReasons.join("、")}；仅保留历史偏好，不参与当前重建`
      : "准备输入…");
    const host = await probeVectorSource(initial, ctrl.signal);
    guard(); assertHostProbe(running, host);
    const original = sourceMatches(running.source, { ...host, revision: running.source.revision })
      ? host : await probeVectorAsset(running.source.src, running.source.revision, ctrl.signal);
    guard();
    if (!sourceMatches(running.source, { ...original, revision: running.source.revision })) throw new Error("保存的原图内容已变化，请重新导入原图");
    if (original.inputNote) progress(original.inputNote);
    if (structuredMode) {
      const decoded=await cachedStructuredInput(original.hash,'decode',()=>createOffscreenRasterBackend().decode(original.bytes),ctrl.signal);guard();
      const pixels=decoded.value;if(decoded.reused)progress('复用：解码');
      if (pixels.width !== running.source.width || pixels.height !== running.source.height) throw Error('结构化原图像素尺寸不一致');
      let detection:Pick<import('./structured/partDetection').PartDetection,'masks'|'semantic'|'modelVersion'>;
      if(masks&&!refreshParts)detection={masks,semantic:masks.length>0};
      else {
        const engine=config.partEngine??'local',vision=engine==='vision'?(await import('./structured/partVision')).detectPartsByVision:undefined;let settings:unknown=engine;
        if(engine==='vision'){
          const {resolveModelCard,describeModelSelection}=await import('../stores/settingsStore');
          const selection=describeModelSelection('chat',config.partVisionModelId);
          if(selection.missing||selection.source==='fallback')throw Error('默认或所选部件识图模型已不可用，请重新选择；未改用其他模型');
          // 配置仅参与内存哈希，不写日志或草稿；默认模型/服务商/协议/认证变化均使识别失效。
          const {name:_displayName,size:_displaySize,...requestCard}=resolveModelCard('chat',config.partVisionModelId);
          settings=requestCard;
        }else if(engine==='local'){const {state,modelVersion}=await partDetectionStatus();settings={state,modelVersion};}
        const detectionKey='detection:'+await cacheHash(JSON.stringify([engine,settings]));guard();
        const detected=await cachedStructuredInput(original.hash,detectionKey,async()=>engine==='vision'?await vision!(pixels,config.partVisionModelId,ctrl.signal,progress):engine==='geometry'?{masks:[],semantic:false}:await detectParts(isTauri?await partDetectionPng(pixels):new Uint8Array(),pixels,ctrl.signal,undefined,message=>progress(message)),ctrl.signal,refreshParts);guard();
        detection=detected.value;if(detected.reused)progress('复用：部件识别 · 节省约 '+Math.round(detected.elapsedMs/1000)+' 秒');
      }
      const {prepareStructuredTextForRun}=await import('./structuredText');
      const textInput=await prepareStructuredTextForRun(pixels,running.source,config,ctrl.signal,progress);guard();
      const textOptions=structuredColorOptions(config);if(!textInput.text)delete textOptions.textMode;
      const candidateId=structuredSessionId=`cand_${uid(10)}`;
      const result = await startStructuredRedraw({...pixels,...(textInput.text?{text:textInput.text}:{}), masks:detection.masks, structureCorrections:structuredClone(running.structureCorrections??[]), options:{...textOptions,tolerance:config.tolerance,computeDevice:config.computeDevice??'auto'}}, {candidateId,sourceHash:original.hash,signal:ctrl.signal, onProgress:p=>{updateTask(key,{percent:p.total?Math.round(100*p.completed/p.total):undefined},taskSignal);progress(`结构化重绘 · ${p.stage}（${p.completed}/${p.total}）${p.detail?` · ${p.detail}`:''}`);}}).promise; guard();
      if(textInput.notice){result.plan.textNotice=textInput.notice;progress(textInput.notice);}
      progress('保存结果…');
      const breathe=async()=>{await new Promise<void>(resolve=>setTimeout(resolve,0));guard();};
      await breathe();
      const {structured,svg,bytes}=await prepareStructuredOutput({result,tolerance:config.tolerance,background:vectorOutputBackground(config.outputBackground)??null,masks:detection.masks,semantic:detection.semantic,modelVersion:detection.modelVersion},{signal:ctrl.signal,onProgress:progress});guard();
      await breathe();
      const audit=auditSvg(svg);if(!audit.ok)throw Error(`结构化SVG校验失败：${audit.reason}`);
      await breathe();
      const previewHash=await sha256Hex(bytes);guard();
      progress('保存结果…写入预览');
      const stored=staged=await storeAssetFile(bytes,'png','image');guard();
      // 写盘之后只核验一次；同一原图/宿主共用探针，仍检查期间字节和 CAS 是否改变。
      progress('保存结果…核验原图');
      const source=await probeVectorAsset(running.source.src,running.source.revision,ctrl.signal);guard();
      if(!sourceMatches(running.source,source))throw Error('结构化重绘期间原图内容已变化，结果已拒绝');
      const current=requireActiveDraft(running);
      const hostProbe=source.src===frozen.src?{...source,revision:nodeRevision(current)}:await probeVectorSource(current,ctrl.signal);
      guard();assertHostProbe(running,hostProbe);
      await breathe();progress('保存结果…校验候选');
      const candidate = normalizeVectorCandidate({id:candidateId, engine:'structured-redraw',engineVersion:'momo-structured-i3-v1',svg,structured,parameters:structuredClone(config),preview:assetUrl(stored.path),previewHash,width:pixels.width,height:pixels.height,elapsedMs:result.timings.total,objects:[],objectsTruncated:false,quality:{status:'NEEDS_REVIEW',profile:'structured-redraw',issues:[]},operation:'trace',createdAt:Date.now()},running.source);
      if (!candidate) throw Error('结构化候选持久化校验失败');
      const completed = persist({...running,execution:'done',candidates:[...running.candidates,candidate],selectedCandidateId:candidate.id,selectedObjectIds:[],error:undefined}); attached=completed.candidates.some(c=>c.id===candidateId); return completed;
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
    if (reference && referenceConfig) {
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
      const completed = persist({ ...running, execution: "done", reference: prepared, error: undefined });
      referenceAttached = true;
      return completed;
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
    const onEvent = new Channel<VectorRebuildEvent>();
    let firstFitEvent = true;
    onEvent.onmessage = (event) => {
      const first = firstFitEvent; firstFitEvent = false;
      if (ctrl.signal.aborted && first) void invoke("vectorize_cancel", { taskId: nativeTaskId }).catch(e => pushError("矢量拟合取消失败", errMsg(e)));
      if (!ctrl.signal.aborted && inflight.get(draft.id)?.epoch === mine) progress(event.data.stage ?? event.data.msg ?? "处理中…");
    };
    const { outputBackground } = config;
    let smartReport: VectorRebuildCandidate["smartReport"];
    let smartPreview: Uint8Array;
    let res: VectorRebuildNativeResult;
    if (config.engine === "smart-vector") {
      const smart = normalizeSmartVectorConfig(config.smart);
      const state = useBoard.getState();
      const sourceNode = state.nodes.find(n => n.type === "enhanceLocal" && n.data.result === running.source.src);
      const input = await prepareSmartVectorInput(running.source.src, smart, config.smartBaseline ? undefined : sourceNode); guard();
      // 已冻结原图；协议复用保结构引导及源图回评，候选仍绑定原图哈希。
      if (await sha256Hex(input.sourceBytes) !== running.source.hash) throw Error("智能矢量源图内容已变化");
      const { join } = await import("@tauri-apps/api/path");
      smartSvgPath = await join(await assetsDir(), `vector-smart-${nativeTaskId}.svg`); guard();
      nativeCancel = { command: "vectorize_cancel", taskId: nativeTaskId };
      const result = await invokeSmartVector(nativeTaskId, smartSvgPath, smart, input, onEvent); guard();
      smartReport = smartVectorReport(result, input.autoNote, input.usedGuide);
      const audited = auditSvg(result.svg); if (!audited.ok) throw Error(`智能矢量SVG校验失败：${audited.reason}`);
      smartPreview = await redrawPreview(audited.svg, result.width, result.height, ctrl.signal, 64_000_000); guard();
      res = { engine: "smart-vector", engineVersion: "vtracer 0.6.5 / vectorize_image", svg: audited.svg, width: result.width, height: result.height, elapsedMs: result.elapsedMs, objects: [], objectsTruncated: true, quality: { status: result.qualityPassed === false ? "FAIL" : result.qualityPassed === null ? "unchecked" : "NEEDS_REVIEW", profile: "旧VTracer多候选评分（生产就绪仅为旧门槛对照）", issues: [{ code: "smart-vector-report", message: smartReport.reportDetail }], ...(result.rmse != null ? { rmse: result.rmse } : {}), ...(result.edgeIou != null ? { edgeIou: result.edgeIou } : {}), ...(result.alphaIou != null ? { alphaIou: result.alphaIou } : {}) }, log: [] };
    } else throw Error("该引擎已下线，请使用结构化重绘或智能矢量建立新候选");
    guard();
    nativeCancel = undefined;
    if (res.engine !== config.engine || res.width !== running.source.width || res.height !== running.source.height) throw new Error("引擎、原图尺寸或坐标不一致，拒绝候选");
    const audit = auditSvg(fillVectorOutputBackground(res.svg, res.width, res.height, outputBackground));
    if (!audit.ok) throw new Error(`引擎输出未通过SVG校验：${audit.reason}`);
    // 同一文件URL也可能被外部编辑器改写；只比较src/rev不足以证明仍是同图。
    assertHostProbe(running, await probeVectorSource(requireActiveDraft(running), ctrl.signal));
    guard();
    const bytes = vectorOutputBackground(outputBackground)
      ? await redrawPreview(audit.svg, res.width, res.height, ctrl.signal, 64_000_000)
      : smartPreview;
    guard();
    if (![137,80,78,71,13,10,26,10].every((v,i) => bytes[i] === v)) throw Error("原生预览不是PNG文件");
    const preview = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: "image/png" }));
    try { if (preview.width !== res.width || preview.height !== res.height) throw Error("预览PNG尺寸与原图不一致"); }
    finally { preview.close(); }
    guard();
    const previewHash = await sha256Hex(bytes);
    guard();
    const stored = staged = await storeAssetFile(bytes, "png", "image");
    guard();
    assertHostProbe(running, await probeVectorSource(requireActiveDraft(running), ctrl.signal));
    guard();
    const effectiveParameters = { ...config };
    const candidate = normalizeVectorCandidate({
      id: `cand_${uid(10)}`, engine: res.engine, engineVersion: res.engineVersion,
      ...(smartReport ? { smartReport } : {}),
      svg: audit.svg, preview: assetUrl(stored.path), previewHash, width: res.width, height: res.height,
      elapsedMs: res.elapsedMs, objects: res.objects.filter(object => object.opacity !== 0), objectsTruncated: res.objectsTruncated === true,
      parameters: structuredClone(effectiveParameters), protectedRegions: structuredClone(plan.protectedRegions), operation: "trace", createdAt: Date.now(),
      quality: res.quality,
    },running.source);
    if (!candidate) throw new Error("引擎候选结构不合法");
    const completed = persist({ ...running, execution: "done", candidates: [...running.candidates, candidate], selectedCandidateId: candidate.id, selectedObjectIds: [], error: undefined });
    attached = true;
    return completed;
  } catch (error) {
    const qualityFailure = error instanceof ProjectiveCalibrationFailure && error.qualityFailure;
    const aborted = !qualityFailure && !structureTimedOut && (ctrl.signal.aborted || isAbortError(error));
    // 原生管道已有1MiB硬预算；面板详情保留完整诊断，报错中心仍走全局短消息规则。
    const message = structureTimedOut ? "本机结构观察超过60秒上限，旧校对已保留；可人工继续" : structure ? vectorStructureFailureMessage(error) : errMsg(error);
    outcome={error:aborted?undefined:message,cancelled:aborted};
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
    if(structuredSessionId&&!attached)releaseStructuredSession(structuredSessionId);
    endTask(key, taskSignal,outcome);
    // 只回收本attempt新建且尚未挂接的文件；正常候选/撤销历史仍拥有其媒体。
    if (staged && !attached) await deleteAssetFile(staged.path, staged.thumb);
    if (stagedReference && !referenceAttached) await deleteAssetFile(stagedReference);
    // SVG正文已进入候选，原生临时SVG不再承担资源引用。
    if (smartSvgPath) await deleteAssetFile(smartSvgPath).catch(e => pushError("智能矢量临时文件清理", errMsg(e)));
  }
}
