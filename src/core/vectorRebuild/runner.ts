import {structuredColorOptions} from './smartConfig';
import { normalizeSmartVectorConfig } from './smartConfig';
import { SIMPLE_COLOR_VERSION, smartSwatches, editCutoutColors, borderColor } from './smartColors';
import { invokeSmartVector, prepareSmartVectorInput, smartVectorReport } from './smartNative';
import { PROJECTIVE_WORK_MAXIMUM } from "./projectiveWork";
/** 复用runControl：冻结字节、逐边界源/CAS/取消守卫，真实结果才落库。 */
import { Channel, invoke } from "@tauri-apps/api/core";
import type { LlmSvgConfig, LlmSvgRoundReport, ModelCard, VectorRebuildCandidate, VectorRebuildDraft, VectorRebuildQuality } from "../types";
import { useBoard } from "../stores/boardStore";
import { pushError } from "../stores/uiStore";
import { storeAssetFile, assetUrl, assetsDir, deleteAssetFile, type StoredFile } from "../services/assetFiles";
import { isTauri, errMsg, uid } from "../utils";
import { acquireSlot, beginTask, endTask, updateTask, isAbortError } from "../runControl";
import { recognizePoster, posterFonts } from "../services/posterLocal";
import { textsFromOcr } from "../poster/ocr";
import { auditSvg } from "./svgAudit";
import { constraintRefusal, getVectorRebuildExecutionPlan, sourceMatches, normalizeVectorCandidate, normalizeLlmSvgConfig, estimateLlmSvgCost, ENGINE_LABELS } from "./draft";
import { isMockCard } from "../mockProviderPolicy";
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
import { normalizeFineVectorConfig } from "./fineConfig";
import { structuredTextSvg, validateStructuredTextDraft, validateStructuredTextLayer, type StructuredTextDraft } from "./structured/text";
import type { ProductionPartGroup } from "./svgGrouping";
import type { RasterPixels } from "./structured/types";
import type { SubjectCropBox } from "./unlimitedSvgPost";
import { svgSourceUrl } from "./svgSource";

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
  const advancedMode = isTraceEngine(plan.config.engine) && !local && !ocr && !reference && !structure && !redraw;
  const structuredMode = draft.config.engine === 'structured-redraw' && !local && !ocr && !reference && !structure && !redraw;
  if (!isTauri && !structuredMode && !(advancedMode && (plan.config.engine === "unlimited-svg" || plan.config.engine === "llm-svg"))) throw new Error("此矢量引擎仅桌面版支持");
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
  let nativeCancel: { command: NativeCancelCommand; taskId: string } | undefined;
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
  const guard = () => {
    ctrl.signal.throwIfAborted();
    if (advancedMode && useBoard.getState().activeId !== running.boardId) throw Error("操作期间已切换画布");
    assertHostSnapshot(running, frozen.src, frozen.revision);
  };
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
        if ((advancedMode && s.activeId !== draft.boardId) || !s.boards[draft.boardId] || !current || current.src !== frozen.src || nodeRevision(current.node) !== frozen.revision) { ctrl.abort(); return; }
        const persisted = readVectorDraft(current.node);
        if (!saving && (persisted?.id !== running.id || persisted.operationRevision !== running.operationRevision)) ctrl.abort();
      } catch { ctrl.abort(); }
    });
    progress(!ocr && !structure && plan.inactiveReasons.length
      ? `准备输入…本轮不参与：${plan.inactiveReasons.join("、")}；仅保留历史偏好，不参与当前重建`
      : "准备输入…");
    const host = await probeVectorSource(advancedMode ? requireActiveDraft(running) : initial, ctrl.signal);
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
    if (advancedMode && isTraceEngine(config.engine)) {
      const unlimited = config.engine === "unlimited-svg" ? await prepareUnlimitedHost(config, ctrl.signal) : undefined;
      guard();
      const prepared = config.engine === "llm-svg" && config.llmSvg?.preserveTextAsPaths
        ? { bytes: original.bytes, layer: undefined, notices: [] }
        : await prepareAdvancedInput(original.bytes, running.source, config, ctrl.signal, progress);
      guard();
      const trace = await traceAdvanced(config.engine, prepared.bytes, running.source, config, nativeTaskId, ctrl.signal,
        progress, (command, taskId) => { nativeCancel = command && taskId ? { command, taskId } : undefined; }, unlimited, { textRemoved: !!prepared.layer });
      guard();
      const { width, height } = running.source;
      const baseSvg = checkedSvg(fillVectorOutputBackground(trace.svg, width, height, config.outputBackground));
      const textLayer = prepared.layer;
      const svg = checkedSvg(withLiveText(baseSvg, textLayer));
      const bytes = await redrawPreview(svg, width, height, ctrl.signal, 64_000_000);
      const previewHash = await sha256Hex(bytes);
      guard();
      staged = await storeAssetFile(bytes, "png", "image");
      await verifyAdvancedSource(running, frozen, ctrl.signal);
      guard();
      const candidate = normalizeVectorCandidate({
        ...trace, id: `cand_${uid(10)}`, engine: config.engine, svg, baseSvg, textLayer,
        width, height, preview: assetUrl(staged.path), previewHash, parameters: config,
        objects: [], objectsTruncated: true, operation: "trace", createdAt: Date.now(),
        quality: { ...trace.quality, issues: [...trace.quality.issues, ...prepared.notices.map(message => ({ code: "live-text", message }))] },
      }, running.source);
      if (!candidate) throw Error("引擎候选结构不合法");
      const completed = persist({ ...running, execution: "done", candidates: [...running.candidates, candidate],
        selectedCandidateId: candidate.id, selectedObjectIds: [], error: undefined });
      attached = completed.candidates.some(c => c.preview === candidate.preview);
      return completed;
    }
    if (config.engine === "source-svg") throw Error("请通过原生 SVG 导入建立直通候选");
    const onEvent = new Channel<VectorRebuildEvent>();
    let firstFitEvent = true;
    onEvent.onmessage = (event) => {
      const first = firstFitEvent; firstFitEvent = false;
      if (ctrl.signal.aborted && first) void invoke("vectorize_cancel", { taskId: nativeTaskId }).catch(e => pushError("矢量拟合取消失败", errMsg(e)));
      if (!ctrl.signal.aborted && inflight.get(draft.id)?.epoch === mine) progress(event.data.stage ?? event.data.msg ?? "处理中…");
    };
    const outputBackground = config.smart?.simpleColors ? 'preserve' : config.outputBackground;
    let smartReport: VectorRebuildCandidate["smartReport"];
    let smartPreview: Uint8Array;
    let res: VectorRebuildNativeResult;
    if (config.engine === "smart-vector") {
      const smart = normalizeSmartVectorConfig(config.smart);
      const state = useBoard.getState();
      const sourceNode = state.nodes.find(n => n.type === "enhanceLocal" && n.data.result === running.source.src);
      const input = await prepareSmartVectorInput(running.source.src, smart, smart.simpleColors || config.smartBaseline ? undefined : sourceNode); guard();
      // 已冻结原图；协议复用保结构引导及源图回评，候选仍绑定原图哈希。
      if (await sha256Hex(input.sourceBytes) !== running.source.hash) throw Error("智能矢量源图内容已变化");
      const { join } = await import("@tauri-apps/api/path");
      smartSvgPath = await join(await assetsDir(), `vector-smart-${nativeTaskId}.svg`); guard();
      nativeCancel = { command: "vectorize_cancel", taskId: nativeTaskId };
      const result = await invokeSmartVector(nativeTaskId, smartSvgPath, smart, input, onEvent); guard();
      smartReport = smartVectorReport(result, input.autoNote, input.usedGuide);
      const audited = auditSvg(result.svg); if (!audited.ok) throw Error(`智能矢量SVG校验失败：${audited.reason}`);
      const renderSmart = (svg:string) => redrawPreview(svg, result.width, result.height, ctrl.signal, 64_000_000);
      res = { engine: "smart-vector", engineVersion: "vtracer 0.6.5 / vectorize_image", svg: audited.svg, width: result.width, height: result.height, elapsedMs: result.elapsedMs, objects: [], objectsTruncated: true, quality: { status: result.qualityPassed === false ? "FAIL" : result.qualityPassed === null ? "unchecked" : "NEEDS_REVIEW", profile: "旧VTracer多候选评分（生产就绪仅为旧门槛对照）", issues: [{ code: "smart-vector-report", message: smartReport.reportDetail }], ...(result.rmse != null ? { rmse: result.rmse } : {}), ...(result.edgeIou != null ? { edgeIou: result.edgeIou } : {}), ...(result.alphaIou != null ? { alphaIou: result.alphaIou } : {}) }, log: [] };
      if (smart.simpleColors) {
        const colors = smartSwatches(audited.svg);
        const removed = smart.removeBackground ? await borderColor(await renderSmart(audited.svg), colors, ctrl.signal) : undefined;
        res.svg = editCutoutColors(audited.svg, smart.groupColors !== false, removed);
        res.engineVersion = SIMPLE_COLOR_VERSION;
        const note = removed ? '已将底色 '+removed+' 转透明' : smart.removeBackground ? '未找到一致底色，可在结果中点色块去色' : '保留底色';
        smartReport.reportDetail += ' · '+note;
        if (removed) {
          res.quality = {status:res.quality.status === 'FAIL' ? 'FAIL' : 'NEEDS_REVIEW', profile:'分色去底', issues:[{code:'color-cutout',message:note}]};
          smartReport = {report:note,reportDetail:'去底前的描摹结果：'+smartReport.reportDetail};
        } else res.quality.issues.push({code:'color-cutout',message:note});
      }
      smartPreview = await renderSmart(res.svg); guard();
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

type TraceEngine = "fine-vector" | "unlimited-svg" | "llm-svg";
type NativeCancelCommand = "enhance_cancel" | "vectorize_cancel" | "vector_external_cancel";
type SetNativeCancel = (command?: NativeCancelCommand, taskId?: string) => void;
type TraceResult = Pick<VectorRebuildCandidate, "svg" | "engineVersion" | "elapsedMs" | "quality" | "unlimitedWarnings" | "llmSvgReport">;
const isTraceEngine = (engine: unknown): engine is TraceEngine => engine === "fine-vector" || engine === "unlimited-svg" || engine === "llm-svg";

async function prepareSemanticModel(config: LlmSvgConfig, signal: AbortSignal) {
  const [{ resolveModelCard, describeModelSelection }, { chatCaps }, { budgetGate }, { useUsage }] = await Promise.all([
    import("../stores/settingsStore"), import("../modelMeta"), import("../capability/budget"), import("../stores/usageStore"),
  ]);
  signal.throwIfAborted();
  const selection = describeModelSelection("chat", config.modelId);
  if (selection.missing || (config.modelId ? selection.source !== "node" || selection.key !== config.modelId : selection.source !== "default")) {
    throw Error(config.modelId ? "找不到精确匹配的对话模型，请重新选择；未切换模型" : "请先在设置中配置默认对话模型；未切换模型");
  }
  const card = resolveModelCard("chat", config.modelId);
  if (chatCaps(card).vision !== true) throw Error("所选对话模型不支持识图，请换用支持视觉的大模型（如 Claude、GPT Codex、Gemini 等）");
  const billing = card.protocol === "codex" ? "subscription" : isMockCard(card) ? "test" : undefined;
  const gate = budgetGate(estimateLlmSvgCost(card, config.maxRounds), ENGINE_LABELS["llm-svg"] + "（校验失败的轮次可能额外修复一次）", { billing });
  if (gate.block) throw Error(gate.block);
  if (gate.confirm && !window.confirm(gate.confirm)) throw new DOMException("已取消 AI 语义精绘计费", "AbortError");
  signal.throwIfAborted();
  return { card, onUsage: (usage: { ok: boolean; inTok: number; outTok: number; durMs: number }) => useUsage.getState().record(card, usage) };
}

function semanticTraceResult(card: ModelCard, config: LlmSvgConfig, result: {
  svg: string; rounds: LlmSvgRoundReport[]; rmse: number; edgeIou: number; alphaIou: number;
}): TraceResult {
  return {
    svg: result.svg, engineVersion: "llm-svg-1", elapsedMs: result.rounds.reduce((total, round) => total + round.elapsedMs, 0),
    quality: { status: "NEEDS_REVIEW", profile: "llm-svg", issues: [], rmse: result.rmse, edgeIou: result.edgeIou, alphaIou: result.alphaIou },
    llmSvgReport: { model: card.model, thinking: config.thinking, rounds: result.rounds, ...(config.brief ? { brief: config.brief } : {}) },
  };
}

function checkedSvg(svg: string): string {
  const result = auditSvg(svg);
  if (!result.ok) throw Error("候选 SVG 校验失败：" + result.reason);
  return result.svg;
}

function withLiveText(svg: string, layer?: VectorRebuildCandidate["textLayer"]): string {
  if (!layer?.rows.length) return svg;
  // SVG 审计要求 text 直接挂在根节点。文字层标题保留在相邻的命名组内。
  const marker = svg.includes('id="layer-editable-text"') ? "" :
    '<g id="layer-editable-text" data-part="editable-text"><title>可编辑文字</title></g>';
  return svg.replace(/<\/svg>\s*$/, () => marker + structuredTextSvg(layer) + "</svg>");
}

async function prepareAdvancedInput(bytes: Uint8Array, source: VectorRebuildDraft["source"], config: VectorRebuildDraft["config"],
  signal: AbortSignal, progress: (message: string) => void) {
  const notices: string[] = [];
  let layer: VectorRebuildCandidate["textLayer"];
  if (config.textMode === "font" && config.textDraft?.selectedIds.length) {
    const pixels = await createOffscreenRasterBackend().decode(bytes);
    const { prepareStructuredTextForRun } = await import("./structuredText");
    const result = await prepareStructuredTextForRun(pixels, source, config, signal, progress);
    signal.throwIfAborted();
    if (result.notice) { notices.push(result.notice); progress(result.notice); }
    if (result.text?.layer.rows.length) {
      layer = result.text.layer;
      if (layer.note) notices.push(layer.note);
      bytes = await partDetectionPng({ ...pixels, rgba: result.text.cleaned });
    }
  }
  return { bytes, layer, notices };
}

function cropPixels(pixels: RasterPixels, box: SubjectCropBox): RasterPixels {
  const rgba = new Uint8ClampedArray(box.width * box.height * 4);
  for (let y = 0; y < box.height; y++) {
    const start = ((box.y + y) * pixels.width + box.x) * 4;
    rgba.set(pixels.rgba.subarray(start, start + box.width * 4), y * box.width * 4);
  }
  return { width: box.width, height: box.height, rgba };
}

async function invokeTraceTask<T>(command: string, cancel: NativeCancelCommand, taskId: string, args: Record<string, unknown>,
  signal: AbortSignal, progress: (message: string) => void, setCancel: SetNativeCancel): Promise<T> {
  signal.throwIfAborted();
  const onEvent = new Channel<VectorRebuildEvent>();
  let first = true;
  let finished = false;
  onEvent.onmessage = event => {
    if (finished) return;
    const registration = first;
    first = false;
    if (signal.aborted) {
      if (registration) void invoke(cancel, { taskId }).catch(e => pushError("矢量重建取消失败", errMsg(e)));
      return;
    }
    progress(event.data.stage ?? event.data.msg ?? "描摹中…");
  };
  setCancel(cancel, taskId);
  try { return await invoke<T>(command, { ...args, taskId, onEvent }); }
  finally { finished = true; setCancel(); }
}

async function prepareUnlimitedHost(config: VectorRebuildDraft["config"], signal: AbortSignal) {
  const { useSettings } = await import("../stores/settingsStore");
  const { assertUnlimitedSvgLocalHost, normalizeUnlimitedSvgConfig, probeUnlimitedSvgEnvironment } =
    await import("../comfyUnlimitedSvg");
  const host = assertUnlimitedSvgLocalHost(useSettings.getState().settings.comfy.host);
  const unlimited = normalizeUnlimitedSvgConfig(config.unlimited);
  const probe = await probeUnlimitedSvgEnvironment(host, signal);
  signal.throwIfAborted();
  if (!probe.ready || !probe.defaultModel) throw Error(probe.message);
  const modelName = unlimited.modelName ?? probe.defaultModel;
  if (!probe.models.includes(modelName)) throw Error("缺少所选 Unlimited-SVG 权重：" + modelName);
  return { host, unlimited, modelName };
}

async function traceAdvanced(engine: TraceEngine, bytes: Uint8Array, size: { width: number; height: number },
  config: VectorRebuildDraft["config"], taskId: string, signal: AbortSignal, progress: (message: string) => void,
  setCancel: SetNativeCancel, environment?: Awaited<ReturnType<typeof prepareUnlimitedHost>>,
  semantic?: { textRemoved?: boolean; isLocalPatch?: boolean }): Promise<TraceResult> {
  const { width, height } = size;
  if (engine === "llm-svg") {
    const llmConfig = normalizeLlmSvgConfig(config.llmSvg);
    const model = await prepareSemanticModel(llmConfig, signal);
    const { runLlmSvgVectorize } = await import("./llmSvg");
    const pixels = await createOffscreenRasterBackend().decode(bytes);
    if (pixels.width !== width || pixels.height !== height) throw Error("AI 语义精绘输入像素尺寸不一致");
    signal.throwIfAborted();
    const result = await runLlmSvgVectorize({ ...model, sourcePixels: { width, height, data: pixels.rgba },
      targetSize: size, config: llmConfig, hasTransparency: pixels.rgba.some((alpha, index) => index % 4 === 3 && alpha < 255),
      signal, onProgress: progress, ...semantic });
    return semanticTraceResult(model.card, llmConfig, result);
  }
  if (engine === "unlimited-svg") {
    const { host, unlimited, modelName } = environment ?? await prepareUnlimitedHost(config, signal);
    const { runUnlimitedSvgViaComfy } = await import("../comfyUnlimitedSvg");
    const { computeOpaqueSubjectCrop, validateAndCleanUnlimitedSvg } = await import("./unlimitedSvgPost");
    const pixels = await createOffscreenRasterBackend().decode(bytes);
    if (pixels.width !== width || pixels.height !== height) throw Error("Unlimited-SVG 输入像素尺寸不一致");
    const crop = unlimited.scope === "subject-crop" ? computeOpaqueSubjectCrop(pixels.rgba, width, height, 6) : undefined;
    const png = await partDetectionPng(crop ? cropPixels(pixels, crop) : pixels);
    signal.throwIfAborted();
    const result = await runUnlimitedSvgViaComfy({ host, png, modelName, config: unlimited, signal, onProgress: p => progress(p.message) });
    signal.throwIfAborted();
    const clean = validateAndCleanUnlimitedSvg(result.svg, {
      targetWidth: width, targetHeight: height, crop, removeWhiteBg: unlimited.removeWhiteBg, idPrefix: taskId,
    });
    const unlimitedWarnings = [
      ...clean.degenerateWarnings,
      ...(clean.removedWhiteBg ? ["已移除覆盖画布的纯白底"] : []),
      ...(clean.repairedRefs.length ? ["已修补缺失的 SVG 引用：" + clean.repairedRefs.length + " 处"] : []),
    ];
    return {
      svg: clean.svg, engineVersion: "Unlimited-SVG / " + modelName, elapsedMs: result.elapsedMs, unlimitedWarnings,
      quality: { status: "NEEDS_REVIEW", profile: "Unlimited-SVG",
        issues: unlimitedWarnings.map(message => ({ code: "unlimited-svg", message })) },
    };
  }

  if (!isTauri) throw Error("精绘矢量需要桌面版的 Inkvec / Potrace");
  const fine = normalizeFineVectorConfig(config.fine);
  const issues: VectorRebuildQuality["issues"] = [];
  let traceSize = size;
  const longEdge = Math.max(width, height);
  if (fine.backend === "inkvec" && (fine.lowResPreprocess === "on" ||
    (fine.lowResPreprocess === "auto" && longEdge < 1024))) {
    let outPath: string | undefined;
    try {
      progress("低清预处理 · 2× 去压缩保结构放大");
      const referenceConfig = vectorReferenceConfig({ ...size, hash: await sha256Hex(bytes) });
      const models = await installedVectorReferenceModels(signal);
      const { join } = await import("@tauri-apps/api/path");
      outPath = await join(await assetsDir(), "vector-preprocess-" + taskId + ".png");
      const result = await invokeTraceTask<{ outPath: string; width: number; height: number }>(
        "enhance_upscale", "enhance_cancel", taskId + "-sr", {
          inputBytes: bytes, outPath, modelPath: models.upscale, config: { ...referenceConfig, dejpegModelPath: models.dejpeg },
        }, signal, progress, setCancel);
      signal.throwIfAborted();
      if (result.outPath !== outPath || result.width !== width * 2 || result.height !== height * 2) throw Error("高清预处理尺寸或输出路径不一致");
      const prepared = await probeVectorAsset(assetUrl(outPath), 0, signal);
      if (prepared.width !== result.width || prepared.height !== result.height ||
        ![137, 80, 78, 71, 13, 10, 26, 10].every((byte, i) => prepared.bytes[i] === byte)) throw Error("高清预处理 PNG 无效");
      signal.throwIfAborted();
      bytes = prepared.bytes;
      traceSize = prepared;
      issues.push({ code: "fine-preprocess", message: "已应用 2× 低清预处理，结果对齐原图像素坐标" });
    } catch (error) {
      signal.throwIfAborted();
      const message = "已跳过低清预处理，按原图描摹：" + errMsg(error);
      progress(message);
      issues.push({ code: "fine-preprocess-skipped", message });
    } finally {
      if (outPath) await deleteAssetFile(outPath).catch(e => pushError("低清预处理临时文件清理", errMsg(e)));
    }
  }
  progress("精绘矢量 · " + (fine.backend === "inkvec" ? "Inkvec" : "Potrace"));
  type ExternalTrace = {
    svg: string; previewPngBase64: string; width: number; height: number; originalWidth: number; originalHeight: number;
    elapsedMs: number; pathCount: number; rmse: number | null; edgeIou: number | null; alphaIou: number | null;
    binaryVersion: string; engine: "inkvec" | "potrace";
  };
  const result = await invokeTraceTask<ExternalTrace>("vector_external_trace", "vector_external_cancel", taskId, {
    inputBytes: Array.from(bytes),
    config: {
      engine: fine.backend, customBinaryPath: (fine.backend === "inkvec" ? fine.customInkvecPath : fine.customPotracePath) ?? null,
      mode: fine.backend === "inkvec" ? "color" : "binary", maxDim: fine.maxDim, minArea: fine.minArea,
      maxColors: fine.maxColors, colorMerge: fine.colorMerge, noBackground: fine.noBackground,
      threshold: fine.threshold, invert: fine.invert, turdsize: fine.turdsize, crop: null,
    },
  }, signal, progress, setCancel);
  signal.throwIfAborted();
  if (result.engine !== fine.backend || result.originalWidth !== traceSize.width || result.originalHeight !== traceSize.height ||
    ![result.width, result.height].every(v => Number.isSafeInteger(v) && v > 0)) throw Error("外置描摹引擎或输入尺寸不一致");
  const { refineSvgCorners } = await import("./cornerRefine");
  const refined = refineSvgCorners(checkedSvg(result.svg), fine.cornerStyle);
  const svg = normalizeTraceViewport(refined.svg, result, size);
  issues.push({ code: "fine-trace", message:
    "外置引擎描摹路径 " + result.pathCount + " 条，棱角优化拉直 " + refined.straightenedSegments +
    " 段、锐化 " + refined.sharpenedCorners + " 处、平滑 " + refined.smoothedRuns + " 段；评分为引擎原始输出" });
  return {
    svg, engineVersion: fine.backend + " / " + result.binaryVersion, elapsedMs: result.elapsedMs,
    quality: { status: "NEEDS_REVIEW", profile: "精绘矢量 · " + fine.backend, issues,
      rmse: result.rmse ?? undefined, edgeIou: result.edgeIou ?? undefined, alphaIou: result.alphaIou ?? undefined },
  };
}

/** 将描摹的视口变换写入图形坐标，使文字与后续框选使用同一套原图像素坐标。 */
function normalizeTraceViewport(svg: string, rendered: { width: number; height: number }, target: { width: number; height: number }): string {
  const doc = new DOMParser().parseFromString(svg, "image/svg+xml");
  const root = doc.documentElement;
  const box = root.getAttribute("viewBox")?.trim().split(/[\s,]+/).map(Number) ?? [0, 0, rendered.width, rendered.height];
  if (box.length !== 4 || !box.every(Number.isFinite) || box[2] <= 0 || box[3] <= 0) throw Error("描摹视口无效");
  const [x, y, w, h] = box;
  if (x || y || w !== target.width || h !== target.height) {
    if (root.querySelector("text")) throw Error("外置描摹的坐标映射无法处理文字图元");
    const group = doc.createElementNS(root.namespaceURI, "g");
    const [alignment = "xMidYMid", fit] = (root.getAttribute("preserveAspectRatio") ?? "").trim().replace(/^defer\s+/, "").split(/\s+/).filter(Boolean);
    const viewportX = rendered.width / w, viewportY = rendered.height / h;
    const uniform = fit === "slice" ? Math.max(viewportX, viewportY) : Math.min(viewportX, viewportY);
    const sx = (alignment === "none" ? viewportX : uniform) * target.width / rendered.width;
    const sy = (alignment === "none" ? viewportY : uniform) * target.height / rendered.height;
    const align = (value: string) => value === "Max" ? 1 : value === "Mid" ? 0.5 : 0;
    const tx = (target.width - w * sx) * align(alignment.slice(1, 4)) - x * sx;
    const ty = (target.height - h * sy) * align(alignment.slice(5, 8)) - y * sy;
    group.setAttribute("transform", "matrix(" + [sx, 0, 0, sy, tx, ty].join(" ") + ")");
    const clip = root.getAttribute("clip-path");
    if (clip) {
      root.removeAttribute("clip-path");
      group.setAttribute("clip-path", clip);
    }
    for (const child of Array.from(root.children)) {
      if (!["defs", "title", "desc"].includes(child.localName)) group.appendChild(child);
    }
    root.appendChild(group);
  }
  root.setAttribute("width", String(target.width));
  root.setAttribute("height", String(target.height));
  root.setAttribute("viewBox", "0 0 " + target.width + " " + target.height);
  return checkedSvg(new XMLSerializer().serializeToString(root));
}

async function verifyAdvancedSource(draft: VectorRebuildDraft, frozen: { src: string; revision: number }, signal: AbortSignal) {
  signal.throwIfAborted();
  if (useBoard.getState().activeId !== draft.boardId) throw Error("操作期间已切换画布");
  assertHostSnapshot(draft, frozen.src, frozen.revision);
  const host = await probeVectorSource(requireActiveDraft(draft), signal);
  signal.throwIfAborted();
  assertHostProbe(draft, host);
  const source = host.src === draft.source.src ? { ...host, revision: draft.source.revision }
    : await probeVectorAsset(draft.source.src, draft.source.revision, signal);
  signal.throwIfAborted();
  if (!sourceMatches(draft.source, source)) throw Error("原图内容已变化，请重新导入原图");
  if (useBoard.getState().activeId !== draft.boardId) throw Error("操作期间已切换画布");
  assertHostSnapshot(draft, frozen.src, frozen.revision);
  return source;
}


function startCandidateEdit(draft: VectorRebuildDraft, signal?: AbortSignal) {
  signal?.throwIfAborted();
  if (useBoard.getState().activeId !== draft.boardId) throw Error("请回到原画布再操作");
  const node = requireActiveDraft(draft);
  if (draft.execution === "running" || inflight.has(draft.id)) throw Error("请等待当前矢量任务结束");
  const slot = currentMainImage(draft.nodeId, draft.boardId);
  if (!slot) throw Error("节点没有可编辑主图");
  const frozen = { src: slot.src, revision: nodeRevision(node) };
  const activeSignal = signal ?? new AbortController().signal;
  return { signal: activeSignal, verify: () => verifyAdvancedSource(draft, frozen, activeSignal) };
}

function editableCandidate(draft: VectorRebuildDraft, id: string): VectorRebuildCandidate {
  const candidate = draft.candidates.find(c => c.id === id);
  if (!candidate) throw Error("候选已不存在");
  if (["inkvec-constrained", "inkvec-quality", "vtracer-baseline"].includes(candidate.engine)) throw Error("历史下线引擎的候选仅供查看、应用和导出");
  return candidate;
}

async function saveRenderedCandidate(draft: VectorRebuildDraft, next: VectorRebuildCandidate,
  edit: ReturnType<typeof startCandidateEdit>, replace: boolean): Promise<VectorRebuildDraft> {
  const svg = checkedSvg(next.svg);
  const bytes = await redrawPreview(svg, next.width, next.height, edit.signal, 64_000_000);
  const previewHash = await sha256Hex(bytes);
  edit.signal.throwIfAborted();
  const stored = await storeAssetFile(bytes, "png", "image");
  let attached = false;
  try {
    await edit.verify();
    edit.signal.throwIfAborted();
    const candidate = normalizeVectorCandidate({ ...next, svg, preview: assetUrl(stored.path), previewHash }, draft.source);
    if (!candidate) throw Error("候选结构不合法");
    const candidates = replace ? draft.candidates.map(c => c.id === candidate.id ? candidate : c) : [...draft.candidates, candidate];
    const result = saveVectorDraft({
      ...draft, execution: "done", candidates, selectedCandidateId: candidate.id, selectedObjectIds: [], error: undefined,
    });
    attached = result.candidates.some(c => c.preview === candidate.preview);
    return result;
  } finally {
    if (!attached) await deleteAssetFile(stored.path, stored.thumb);
  }
}

export async function reapplyCandidateLiveText(draft: VectorRebuildDraft, candidateId: string,
  textDraft: StructuredTextDraft, signal?: AbortSignal): Promise<VectorRebuildDraft> {
  const edit = startCandidateEdit(draft, signal);
  const candidate = editableCandidate(draft, candidateId);
  if (!candidate.baseSvg || !candidate.textLayer?.rows.length) throw Error("此候选没有可复用的去字底稿");
  const next = validateStructuredTextDraft(textDraft, draft.source);
  const selected = new Set(next.selectedIds);
  const previousRows = candidate.textLayer.rows;
  if (selected.size !== previousRows.length || previousRows.some(row => !selected.has(row.id))) {
    throw Error("换成活字的行已变化，请重新描摹以更新去字底稿");
  }
  const geometry = (row: typeof previousRows[number]) => JSON.stringify([row.sourceBox, row.sourcePolygon]);
  const byId = new Map(next.rows.map(row => [row.id, row]));
  const rows = previousRows.map(previous => {
    const row = byId.get(previous.id)!;
    if (geometry(row) !== geometry(previous)) throw Error("原字框已变化，请重新描摹以更新去字底稿");
    return row;
  });
  const textLayer = validateStructuredTextLayer({ ...candidate.textLayer, rows }, candidate.width, candidate.height);
  await edit.verify();
  return saveRenderedCandidate(draft, { ...candidate, svg: withLiveText(candidate.baseSvg, textLayer), textLayer }, edit, true);
}

/** 审计分组后的 SVG：保留合法的制作件/颜色分组属性，清空分组或兼容旧草稿时拆掉自动分组外壳。 */
function auditGroupedSvg(svg: string, regroup = false, clearParts = false): string {
  const audited = checkedSvg(svg);
  if (!regroup && !clearParts) return audited;
  const doc = new DOMParser().parseFromString(audited, "image/svg+xml");
  const groups = Array.from(doc.getElementsByTagNameNS("http://www.w3.org/2000/svg", "g"));
  let changed = false;
  for (const group of groups.reverse()) {
    const previous = group.getAttribute("data-layer");
    const isLegacyWrapper = previous === "production-part" || previous === "production-color";
    const isCurrentWrapper = (group.id.startsWith("part-") && group.hasAttribute("data-part")
      && group.hasAttribute("data-part-role") && group.hasAttribute("data-part-hidden"))
      || group.hasAttribute("data-color-group");
    if ((clearParts && (isCurrentWrapper || isLegacyWrapper)) || (regroup && isLegacyWrapper)) {
      for (const child of Array.from(group.children)) if (child.localName !== "title") group.before(child);
      group.remove();
      changed = true;
    }
  }
  return changed ? checkedSvg(new XMLSerializer().serializeToString(doc)) : audited;
}

export async function runVectorLocalRetrace(draft: VectorRebuildDraft, candidateId: string,
  crop: readonly [number, number, number, number] | SubjectCropBox, engine: TraceEngine,
  progress: (message: string) => void, signal?: AbortSignal): Promise<VectorRebuildDraft> {
  const parent = editableCandidate(draft, candidateId);
  if (!isTraceEngine(engine)) throw Error("局部重描仅支持精绘矢量、Unlimited-SVG 与 AI 语义精绘");
  if (engine === "fine-vector" && !isTauri) throw Error("精绘矢量需要桌面版的 Inkvec / Potrace");
  const { width, height } = draft.source;
  if (parent.width !== width || parent.height !== height) throw Error("候选画布尺寸与原图不一致，无法按像素回贴");
  const box: SubjectCropBox = "x" in crop ? { ...crop } : { x: crop[0], y: crop[1], width: crop[2], height: crop[3] };
  if (![box.x, box.y, box.width, box.height].every(Number.isFinite) || box.width < 16 || box.height < 16 ||
    box.x < 0 || box.y < 0 || box.x + box.width > width || box.y + box.height > height) {
    throw Error("重描选框须在原图内且至少为 16×16 像素");
  }
  const x = Math.floor(box.x), y = Math.floor(box.y);
  const selection = { x, y, width: Math.ceil(box.x + box.width) - x, height: Math.ceil(box.y + box.height) - y };
  const padded = { x: Math.max(0, x - 8), y: Math.max(0, y - 8), width: 0, height: 0 };
  padded.width = Math.min(width, x + selection.width + 8) - padded.x;
  padded.height = Math.min(height, y + selection.height + 8) - padded.y;

  const ctrl = new AbortController();
  const edit = startCandidateEdit(draft, ctrl.signal);
  const key = "vectorRebuild:" + draft.nodeId;
  const taskSignal = beginTask(key, "vectorRebuild", { nodeId: draft.nodeId, boardId: draft.boardId, editor: "vector" });
  const report = (message: string) => { updateTask(key, { progress: message }, taskSignal); progress(message); };
  const abort = () => ctrl.abort();
  const taskId = "vr_patch_" + uid(14);
  let cancel: { command: NativeCancelCommand; taskId: string } | undefined;
  const abortNative = () => {
    if (cancel) void invoke(cancel.command, { taskId: cancel.taskId }).catch(e => pushError("局部重描取消失败", errMsg(e)));
  };
  ctrl.signal.addEventListener("abort", abortNative);
  signal?.addEventListener("abort", abort);
  taskSignal.addEventListener("abort", abort);
  if (signal?.aborted || taskSignal.aborted) ctrl.abort();
  inflight.set(draft.id, { ctrl, epoch: ++epoch });
  let release: (() => void) | undefined;
  let outcome: { error?: string; cancelled?: boolean } | undefined;
  try {
    const config = getVectorRebuildExecutionPlan({ ...draft, config: { ...draft.config, engine } }).config;
    if (engine === "llm-svg") {
      const semantic = normalizeLlmSvgConfig(config.llmSvg);
      config.llmSvg = { ...semantic, maxRounds: semantic.maxRounds === 1 ? 1 : 2,
        ...(parent.textLayer?.rows.length ? { preserveTextAsPaths: false } : {}) };
    }
    const original = await edit.verify();
    release = await acquireSlot(ctrl.signal);
    const unlimited = engine === "unlimited-svg" ? await prepareUnlimitedHost(config, ctrl.signal) : undefined;
    ctrl.signal.throwIfAborted();
    requireActiveDraft(draft);
    const prepared = parent.textLayer?.rows.length && parent.parameters
      ? await prepareAdvancedInput(original.bytes, draft.source, parent.parameters, ctrl.signal, report)
      : { bytes: original.bytes, layer: undefined };
    if (parent.textLayer?.rows.length && !prepared.layer) throw Error("无法重建用于局部重描的去字底板");
    const pixels = await createOffscreenRasterBackend().decode(prepared.bytes);
    const png = await partDetectionPng(cropPixels(pixels, padded));
    ctrl.signal.throwIfAborted();
    const trace = await traceAdvanced(engine, png, padded, config, taskId, ctrl.signal, report, (command, id) => {
      cancel = command && id ? { command, taskId: id } : undefined;
    }, unlimited, { isLocalPatch: true, textRemoved: !!prepared.layer });
    ctrl.signal.throwIfAborted();
    const { compositeLocalRetraceSvg } = await import("./svgGrouping");
    const base = parent.baseSvg ?? parent.svg;
    const aligned = normalizeTraceViewport(checkedSvg(base), parent, { width, height });
    const baseSvg = auditGroupedSvg(compositeLocalRetraceSvg(aligned, trace.svg, {
      ...selection, padLeft: x - padded.x, padTop: y - padded.y,
    }, { width, height }, taskId));
    const { rmse: _rmse, edgeIou: _edgeIou, alphaIou: _alphaIou, ...quality } = trace.quality;
    const parameters = parent.textLayer?.rows.length
      ? { ...config, textMode: "font" as const, textDraft: parent.parameters?.textDraft }
      : { ...config, textMode: "trace" as const, textDraft: undefined };
    return await saveRenderedCandidate(draft, {
      ...trace, engine, parameters, id: "cand_" + uid(10), parentCandidateId: parent.id, operation: "refit",
      width, height, baseSvg, textLayer: parent.textLayer, svg: withLiveText(baseSvg, parent.textLayer),
      preview: "", objects: [], objectsTruncated: true, createdAt: Date.now(),
      quality: { ...quality, issues: [...quality.issues, { code: "local-retrace", message: "已回贴选框；描摹报告仅对应局部输入" }] },
    }, edit, false);
  } catch (error) {
    outcome = ctrl.signal.aborted || isAbortError(error) ? { cancelled: true } : { error: errMsg(error) };
    throw error;
  } finally {
    inflight.delete(draft.id);
    release?.();
    signal?.removeEventListener("abort", abort);
    taskSignal.removeEventListener("abort", abort);
    ctrl.signal.removeEventListener("abort", abortNative);
    endTask(key, taskSignal, outcome);
  }
}

export async function refineVectorCandidateByLlm(draft: VectorRebuildDraft, candidateId: string,
  options: { instruction?: string; modelId?: string; thinking?: boolean },
  progress: (message: string) => void, signal?: AbortSignal): Promise<VectorRebuildDraft> {
  signal?.throwIfAborted();
  const parent = editableCandidate(draft, candidateId);
  const { width, height } = draft.source;
  if (parent.width !== width || parent.height !== height) throw Error("候选画布尺寸与原图不一致，无法对照精修");
  const ctrl = new AbortController();
  const edit = startCandidateEdit(draft, ctrl.signal);
  const key = "vectorRebuild:" + draft.nodeId;
  const taskSignal = beginTask(key, "vectorRebuild", { nodeId: draft.nodeId, boardId: draft.boardId, editor: "vector" });
  const report = (message: string) => { updateTask(key, { progress: message }, taskSignal); progress(message); };
  const abort = () => ctrl.abort();
  signal?.addEventListener("abort", abort);
  taskSignal.addEventListener("abort", abort);
  if (signal?.aborted || taskSignal.aborted) ctrl.abort();
  inflight.set(draft.id, { ctrl, epoch: ++epoch });
  let release: (() => void) | undefined;
  let outcome: { error?: string; cancelled?: boolean } | undefined;
  try {
    const original = await edit.verify();
    release = await acquireSlot(ctrl.signal);
    const previous = normalizeLlmSvgConfig(draft.config.llmSvg ?? parent.parameters?.llmSvg);
    const config = normalizeLlmSvgConfig({ ...previous, maxRounds: 1, modelId: options.modelId ?? previous.modelId,
      thinking: options.thinking ?? previous.thinking, brief: options.instruction,
      preserveTextAsPaths: parent.textLayer?.rows.length ? false : previous.preserveTextAsPaths });
    const model = await prepareSemanticModel(config, ctrl.signal);
    const prepared = parent.textLayer?.rows.length && parent.parameters
      ? await prepareAdvancedInput(original.bytes, draft.source, parent.parameters, ctrl.signal, report)
      : { bytes: original.bytes, layer: undefined };
    if (parent.textLayer?.rows.length && !prepared.layer) throw Error("无法重建用于精修的去字底板");
    const decoded = await createOffscreenRasterBackend().decode(prepared.bytes);
    const sourcePixels = { width: decoded.width, height: decoded.height, data: decoded.rgba };
    const { evaluateSvgAgainstSource, refineLlmSvgWithInstruction } = await import("./llmSvg");
    const currentSvg = checkedSvg(parent.baseSvg ?? parent.svg);
    const { renderedPixels } = await evaluateSvgAgainstSource(sourcePixels, currentSvg, ctrl.signal);
    const result = await refineLlmSvgWithInstruction({ ...model, svg: currentSvg, sourcePixels,
      currentRenderedPixels: renderedPixels, instruction: config.brief, thinking: config.thinking,
      targetSize: { width, height }, hasTransparency: sourcePixels.data.some((value, index) => index % 4 === 3 && value < 255),
      signal: ctrl.signal, onProgress: report, textRemoved: !!prepared.layer, preserveTextAsPaths: config.preserveTextAsPaths });
    const trace = semanticTraceResult(model.card, config, result);
    const parameters = { ...(parent.parameters ?? draft.config), engine: "llm-svg" as const, llmSvg: config,
      textMode: prepared.layer ? "font" as const : "trace" as const, textDraft: prepared.layer ? parent.parameters?.textDraft : undefined };
    return await saveRenderedCandidate(draft, { ...trace, engine: "llm-svg", parameters, id: "cand_" + uid(10),
      parentCandidateId: parent.id, operation: "refit", width, height, baseSvg: trace.svg, textLayer: parent.textLayer,
      svg: withLiveText(trace.svg, parent.textLayer), preview: "", objects: [], objectsTruncated: true, createdAt: Date.now() }, edit, false);
  } catch (error) {
    outcome = ctrl.signal.aborted || isAbortError(error) ? { cancelled: true } : { error: errMsg(error) };
    throw error;
  } finally {
    inflight.delete(draft.id);
    release?.();
    signal?.removeEventListener("abort", abort);
    taskSignal.removeEventListener("abort", abort);
    endTask(key, taskSignal, outcome);
  }
}

export async function importSourceSvgCandidate(draft: VectorRebuildDraft, rawSvgText: string,
  signal?: AbortSignal): Promise<VectorRebuildDraft> {
  const edit = startCandidateEdit(draft, signal);
  const { inspectRawSvg } = await import("./sourceImport");
  const inspection = inspectRawSvg(rawSvgText);
  const { width, height, sanitizedSvg: svg } = inspection;
  if (inspection.kind !== "native-vector" || !svg || !width || !height) {
    throw Error(inspection.reason ?? "只支持含真实矢量图元与明确尺寸的原生 SVG");
  }
  const previewHash = await sha256Hex(new TextEncoder().encode(svg));
  await edit.verify();
  edit.signal.throwIfAborted();
  const candidate: VectorRebuildCandidate = {
    id: "cand_" + uid(10), engine: "source-svg", engineVersion: "source-svg-v1", svg, preview: svgSourceUrl(svg), previewHash,
    width, height, elapsedMs: 0, objects: [], objectsTruncated: true, operation: "trace", createdAt: Date.now(),
    quality: { status: "NEEDS_REVIEW", profile: "原生 SVG 直通", issues: [] },
  };
  return saveVectorDraft({ ...draft, config: { ...draft.config, engine: "source-svg" }, execution: "done",
    candidates: [...draft.candidates, candidate], selectedCandidateId: candidate.id, selectedObjectIds: [], error: undefined });
}

export async function updateCandidateSvgGrouping(draft: VectorRebuildDraft, candidateId: string, nextSvg: string,
  productionParts: ProductionPartGroup[], signal?: AbortSignal): Promise<VectorRebuildDraft> {
  const edit = startCandidateEdit(draft, signal);
  const candidate = editableCandidate(draft, candidateId);
  if (candidate.structured || candidate.referenceRedraw || candidate.document || candidate.textRecovery || candidate.outlineSvg) {
    throw Error("此候选带有专用编辑数据，请使用原引擎的编辑入口");
  }
  const svg = auditGroupedSvg(nextSvg, !!candidate.productionParts?.length, !!candidate.productionParts?.length && !productionParts.length);
  const beforeRoot = new DOMParser().parseFromString(candidate.svg, "image/svg+xml").documentElement;
  const nextRoot = new DOMParser().parseFromString(svg, "image/svg+xml").documentElement;
  if (["width", "height", "viewBox", "preserveAspectRatio"].some(a => beforeRoot.getAttribute(a) !== nextRoot.getAttribute(a))) {
    throw Error("改色或分组不能更改候选画布尺寸");
  }
  let baseSvg: string | undefined = candidate.baseSvg ? svg : undefined;
  if (candidate.baseSvg && candidate.textLayer?.rows.length) {
    const count = candidate.textLayer.rows.length;
    const rootTexts = (root: Element) => Array.from(root.children).filter(el => el.localName === "text");
    const original = rootTexts(beforeRoot).slice(-count);
    const edited = rootTexts(nextRoot).slice(-count);
    if (edited.length !== count || original.length !== count || edited.some((el, i) => !el.isEqualNode(original[i]))) {
      throw Error("可编辑文字已变化，请使用文字编辑入口");
    }
    for (const el of edited) el.remove();
    nextRoot.querySelector('g[id="layer-editable-text"]')?.remove();
    baseSvg = new XMLSerializer().serializeToString(nextRoot);
  }
  const next = normalizeVectorCandidate({
    ...candidate, svg, baseSvg, productionParts: structuredClone(productionParts),
    objects: [], objectsTruncated: true, smartReport: undefined,
    quality: { status: "NEEDS_REVIEW", profile: "SVG 编辑", issues: candidate.quality.issues.filter(
      issue => ["live-text", "unlimited-svg", "local-retrace"].includes(issue.code)) },
  }, draft.source);
  if (!next) throw Error("候选分组无效");
  await edit.verify();
  return saveRenderedCandidate(draft, next, edit, true);
}
