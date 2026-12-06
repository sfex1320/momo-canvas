import { svgSourceUrl } from "../../core/vectorRebuild/svgSource";
import {VectorStructuredText,VectorStructuredTextStatus} from './VectorStructuredText';
import { VectorSimpleColors } from './VectorSimpleColors';
import { SIMPLE_COLOR_VERSION, removeCandidateColor } from '../../core/vectorRebuild/smartColors';
import { VectorSmartResult } from './VectorSmartResult';
import { VectorBackgroundControls } from './VectorBackgroundControls';
import { normalizeSmartVectorConfig } from '../../core/vectorRebuild/smartConfig';
import { exportSmartVector, type SmartVectorExportFormat } from '../../core/vectorRebuild/smartExport';
import "./vectorNewEngines.css";
import { VectorFineControls } from "./VectorFineControls";
import { VectorUnlimitedControls } from "./VectorUnlimitedControls";
import { VectorTextPanel } from "./VectorTextPanel";
import { VectorPartsGroupingPanel } from "./VectorPartsGroupingPanel";
import { ExternalDepBadge } from "../../ui/ExternalDepBadge";
import { exportVectorCandidate, getExportFormatAvailability, type UnifiedVectorExportFormat } from "../../core/vectorRebuild/unifiedExport";
import { normalizeFineVectorConfig, probeExternalVectorTools } from "../../core/vectorRebuild/fineConfig";
import { normalizeUnlimitedSvgConfig, probeUnlimitedSvgEnvironment } from "../../core/comfyUnlimitedSvg";
import { buildInitialProductionParts, mergeProductionParts, replaceSvgColor, serializeGroupedSvg, splitPartBySpace, svgShapeEntries, type ProductionPartGroup } from "../../core/vectorRebuild/svgGrouping";
/**
 * 图片矢量重建面板（VEC-04）：图片节点「编辑 → 矢量重建」进入，不创建计算节点。
 *
 * 核心合同（core/vectorRebuild，根端/Kimi 树维护，UI 只消费不发明）：
 * - 草稿修改串行 + CAS：saveVectorRebuild 返回保存成功后的新版本（失配 throw），
 *   UI 以 authRef（权威版）+ pending（未落库补丁）排队重放，返回值必须回写，不丢、不旧覆新；
 *   失败明确报错并回读权威版，不把未保存数据当已落库。
 * - runVectorRebuild 返回已持久化草稿：不再重复 save 同版。
 * - applyVectorRebuild 由核心在同一撤销事务里保存 attachment=applied：UI 不再 patch/save，
 *   成功后重新 openVectorRebuild 读取实际草稿（防关闭/换节点迟到回写）。
 * - 对象合同扩展（fillRule/transform/stroke/strokeWidth/opacity，usvg 规范化）：命中层逐属性
 *   受控渲染，孔洞按 fillRule 命中、描边对象按描边几何命中，无效对象不可选并给原因。
 * - 活动模式由引擎卡选择；下线引擎只保留候选读取、导出与应用。
 * - source 永远是原图；host 为当前节点承载图守卫；apply 为单次撤销事务，重开复用原图。
 * 执行完成不等于质量合格：FAIL 禁止应用；NEEDS_REVIEW 明确「待复核 / 待调整稿」。
 * 候选 SVG 只经 <img> 安全预览与原样导出，绝不把未知 SVG DOM 挂进应用页面。
 */
import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { LlmSvgConfig } from "../../core/types";
import { optimizationParallelLabel } from "../../core/vectorRebuild/structured/client";
import type { SVGAttributes } from "react";
import type {
  VectorRebuildCandidate,
  VectorRebuildDraft,
  VectorRebuildEngine,
  VectorRebuildIssue,
  VectorRebuildObject,
  VectorRebuildRegion,
} from "../../core/vectorRebuild";
import { useUi } from "../../core/stores/uiStore";
import * as vectorHost from '../../core/vectorRebuild/store';
import { VectorPartsStatus, VectorSourceStatus } from './VectorPartsStatus';
import { openVectorPartsSettings } from '../../core/stores/vectorPartsStore';
import { asVectorRebuildDraft, constraintRefusal, getVectorRebuildExecutionPlan, normalizeLlmSvgConfig, normalizeVectorCandidate } from "../../core/vectorRebuild/draft";
import { DEFAULT_HOTKEYS, type VectorStructureReview } from "../../core/types";
import { createVectorStructureReview, confirmVectorStructureReview, selectVectorReviewReference } from "../../core/vectorRebuild/structureReview";
import { configuredVectorStructureModel } from "../../core/vectorRebuild/structureAnalysis";
import { useSettings } from "../../core/stores/settingsStore";
import { auditSvg } from "../../core/vectorRebuild/svgAudit";
import { localAssetPath } from "../../core/services/assetFiles";
import { sha256Hex } from "../../core/vectorRebuild/hash";
import { snapshotProjectiveRedrawPlan } from "../../core/vectorRebuild/projectiveRedraw";
import { errMsg, isTauri, matchHotkey, uid } from "../../core/utils";
import { InfoTip } from "../../ui/InfoTip";
import { ErrorNotice } from "../../ui/ErrorNotice";
import { NumberInput } from "../../ui/NumberInput";
import { ModelPicker } from "../../ui/ModelPicker";
import { PopSelect, PopLayer } from "../../ui/PopSelect";
import { IcUndo, IcRedo, IcCheck, IcClose, IcCursor, IcDirectSelect, IcDownload, IcChevronD, IcHand, IcMove, IcVector } from "../../ui/icons";
import { sameReferenceRedrawInputs, VectorReferenceRedrawControls } from "./VectorReferenceRedrawControls";
import { candidateSupportsMove, candidateSupportsDirect, STAGE_MAX_ZOOM, STAGE_MIN_ZOOM, wheelZoom, zoomAtPoint } from "./vectorStageView";
import { VectorStructuredParts, VectorStructuredStage, VectorStructureCorrections, VectorCorrectionStage, VectorStructuredDevice, VectorStructureOptimizeSetting, VectorStructureOptimization } from './VectorStructuredControls';
import { commitPartRefit, commitPartMove, travelPartMove, renameStructuredPart, reorderStructuredPart, partBounds, structuredSvg, structuredMarkdown, switchStructureOptimization, type StructuredCandidate, type MoveHistory } from '../../core/vectorRebuild/structuredCandidate';
import type { CorrectionGesture } from "../../core/vectorRebuild/structuredEditing";
import type { StructureCorrection } from "../../core/vectorRebuild/structured/types";
import { VectorDirectSelection } from './VectorDirectSelection';
import { VectorStructuredAdjustment, type AdjustmentActivity } from './VectorStructuredAdjustment';
import { startRefitParts, releaseStructuredSession } from '../../core/vectorRebuild/structured/client';
import { createOffscreenRasterBackend } from '../../core/vectorRebuild/structured/backend';
import { structuredPng } from '../../core/vectorRebuild/structuredRender';
import "./vectorRebuild.css";
import { useBackgroundSession } from "../../core/backgroundSession";
import { beginTask, endTask, updateTask, taskSignal, isAbortError } from "../../core/runControl";

/** 组件按需加载核心，失败允许重试。 */
type VectorRebuildCore = typeof import("../../core/vectorRebuild");
type VectorRebuildCoreApi = Pick<VectorRebuildCore, "prepareVectorReference" | "analyzeVectorStructure" | "analyzeVectorText" | "vectorTextFonts" | "openVectorRebuild" | "saveVectorRebuild" | "runVectorRebuild" | "runVectorRebuildLocal" | "cancelVectorRebuild" | "applyVectorRebuild">;
let coreLoader: Promise<VectorRebuildCore> | null = null;
const loadVectorRebuildCore = (): Promise<VectorRebuildCore> => {
  if (coreLoader) return coreLoader;
  const p = import("../../core/vectorRebuild");
  coreLoader = p;
  p.catch(() => { if (coreLoader === p) coreLoader = null; });
  return p;
};
type UiRebuildObject = VectorRebuildObject;
const ENGINE_OPTIONS: Array<{ value: VectorRebuildEngine; label: string; desc: string }> = [
  { value: "structured-redraw", label: "结构化重绘", desc: "按部件分层、逐线描绘，适合卡通人物与插画" },
  { value: "smart-vector", label: "智能矢量", desc: "优先保留主要墨色，去底色会将图中匹配边缘底色的路径转为透明。" },
  { value: "fine-vector", label: "精绘矢量 · 高低清通用", desc: "字牌/美陈/海报/细线保真，高低清通吃，棱角可控，可选单色轮廓" },
  { value: "unlimited-svg", label: "生成式矢量 · Unlimited-SVG", desc: "独立插画与柔和渐变主体，原生矢量渐变路径" },
  { value: "llm-svg", label: "AI 语义精绘（大模型）", desc: "看懂语义 1:1 重绘、去水印、补残缺、干净分层" },
];
const MODE_DESCRIPTIONS = ["按部件分层、逐线描绘，适合卡通人物与插画", "书法、Logo 和少色图案，可按颜色分组、去色"];
const engineLabel = (v: VectorRebuildCandidate["engine"]) => v === "fine-vector" ? "精绘矢量" : v === "unlimited-svg" ? "生成式矢量 (Unlimited-SVG)" : v === "source-svg" ? "原生 SVG 直通" : v === 'svg-background' ? '背景调整' : v === "inkvec-constrained" || v === "inkvec-quality" ? "旧引擎候选（已下线）" : v === "vtracer-baseline" ? "智能矢量（旧固定预设）" : v === "reference-calibrated" ? "参考校准重绘（候选）" : ENGINE_OPTIONS.find((o) => o.value === v)?.label ?? v;
const isAdvancedTrace = (engine: string | undefined) => engine === "fine-vector" || engine === "unlimited-svg";
const VectorLlmSvgControls = lazy(() => import("./VectorLlmSvgControls"));
const isUnifiedCandidate = (engine: string | undefined) => isAdvancedTrace(engine) || engine === "source-svg" || engine === "llm-svg";
const UNIFIED_EXPORTS = [
  ["svg", "SVG"], ["ai", "AI"], ["pdf", "PDF（可编辑分层）"], ["pdf-outlined", "PDF（文字转曲）"],
  ["eps-ai", "EPS（经 Illustrator 转曲）"], ["eps", "EPS（纯色应急）"], ["png", "高清 PNG"],
] as const;
type RetraceBackend = "inkvec" | "potrace" | "unlimited-svg" | "llm-svg";
type GroupingSnapshot = { svg: string; parts: ProductionPartGroup[] };

/** 仅将报错改写为界面短句，原始内容始终保留在详情中。 */
export function vectorRebuildErrorSummary(raw: string) {
  if (raw.includes("未找到随程序提供的矢量引擎")) return "矢量引擎缺失：请从完整程序目录启动（不要单独复制 EXE）";
  if (raw.includes("高保真降级失败")) return "快速拟合与高保真降级均失败；请查看详情中的两次错误后重试。";
  if (/平面Logo模式当前需要不透明原图/.test(raw)) return "平面 Logo 透明图预检失败；重新整图重建将按保色模式运行（同一引擎），原始错误见详情。";
  if (/接点测量回退超过|细化候选未通过|孔洞包含检查超过预算|候选出现自交、非关联边交叉或重叠|原尺度分区过于复杂/.test(raw)) return "快速拟合门禁未通过；带保护区、锁色或局部重算时不会换引擎。旧引擎已下线，请使用结构化重绘建立新候选。";
  if (/取消|AbortError|aborted|cancelled|canceled/i.test(raw)) return "已取消本次操作，草稿已保留";
  if (/超时|timeout|timed out/i.test(raw)) return "操作超时，请稍后重试";
  if (raw.startsWith("快速转矢量失败（")) return raw.slice(0, raw.indexOf("）：") + 1) + "：请查看详情并按该环节重试";
  return raw.split(/[。！？\r\n]/)[0] || "操作失败，请查看详情";
}
const EXEC_LABELS: Record<VectorRebuildDraft["execution"], string> = {
  idle: "待处理",
  running: "重建中",
  done: "已产出",
  failed: "失败",
  canceled: "已取消",
  interrupted: "被中断",
};
/** 质量状态只按核心报告展示；执行完成不抬升质量，未检查不冒充合格 */
const QUALITY_LABELS = { unchecked: "未检查", PASS: "达标", NEEDS_REVIEW: "待复核", FAIL: "不达标" } as const;
const HIT_CONTRACT_NOTE = "按实际填充、孔洞和描边查看路径选择。旧引擎已下线，共边编辑与局部重算不可用。";
/** 局部重算（runVectorRebuildLocal）：只重拟合选中路径关联的共享边；需受约束候选 document 且选中 face 路径 */
const LOCAL_RERUN_NOTE = "旧引擎已下线，局部重算与共边编辑不可用。历史 SVG、预览与选择仍保留，可导出、替换原图或输出为新节点。";
type ViewMode = "source" | "reference" | "independent-reference" | "vector" | "overlay";
type Background = "checker" | "white" | "black";
type StageTool = "direct" | "object" | "hand" | "move" | "protect" | "retrace";

type StructureForm = { subject: string; parts: { name: string; bbox: string[]; preserve: string }[]; uncertain: string };
const structureForm = (review: VectorStructureReview | undefined, source: VectorRebuildDraft["source"]): StructureForm => ({
  subject: review?.plan.subject ?? "",
  parts: (review?.plan.parts ?? []).map(p => ({ name: p.name, bbox: p.bbox.map((v, i) => String(v * (i % 2 ? source.height : source.width))), preserve: p.preserve.join("\n") })),
  uncertain: review?.plan.uncertain.join("\n") ?? "",
});

/** 手工表单不调用模型；无效输入保留在本地供修正，不覆盖已保存观察。 */
export function VectorStructureControls({ source, review, frozen, readonlyPersist, onInvalidate, onSave, onLocate, onAnalyze }: {
  source: VectorRebuildDraft["source"]; review?: VectorStructureReview; frozen: boolean; readonlyPersist: boolean;
  onInvalidate: () => void; onSave: (review: VectorStructureReview) => Promise<void>;
  onLocate: (box: NonNullable<VectorRebuildIssue["bounds"]>) => void;
  onAnalyze?: (modelKey: string) => void;
}) {
  const [form, setForm] = useState(() => structureForm(review, source));
  const [dirty, setDirty] = useState(false), [saving, setSaving] = useState(false), [message, setMessage] = useState(""), [problem, setProblem] = useState("");
  const mounted = useRef(true);
  const [structureModel, setStructureModel] = useState<string | undefined>();
  useSettings(s => s.settings.models);
  let structureModelError = "";
  if (structureModel) { try { configuredVectorStructureModel(structureModel); } catch (e) { structureModelError = errMsg(e); } }
  const sourceKey = JSON.stringify([source.hash, source.width, source.height, source.revision]);
  const planKey = JSON.stringify(review?.plan);
  useEffect(() => {
    if (dirty || saving) return;
    setForm(structureForm(review, source)); setDirty(false); setMessage(""); setProblem("");
  // 人工确认清除不改变观察内容，不能在用户输入中途重置未保存表单。
  }, [sourceKey, planKey]);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const edit = (next: StructureForm) => {
    if (frozen || saving) return;
    setForm(next); setDirty(true); setMessage(""); setProblem("");
    onInvalidate();
  };
  const partEdit = (index: number, patch: Partial<StructureForm["parts"][number]>) => edit({ ...form, parts: form.parts.map((p, i) => i === index ? { ...p, ...patch } : p) });
  const lines = (value: string) => value.split(/\r?\n/).filter(v => v.trim());
  const raw = () => ({
    subject: form.subject, uncertain: lines(form.uncertain),
    parts: form.parts.map((p, partIndex) => ({ name: p.name, preserve: lines(p.preserve), bbox: p.bbox.map((v, i) => {
      if (!v.trim() || !Number.isFinite(Number(v))) throw Error(`部件${partIndex + 1}的${["左", "上", "右", "下"][i]}坐标必须是有限源像素数值`);
      return Number(v) / (i % 2 ? source.height : source.width);
    }) })),
  });
  const save = async (confirm = false) => {
    if (saving || frozen) return;
    setProblem(""); setMessage("");
    try {
      const next = confirm && review && !dirty ? confirmVectorStructureReview(review, source) : createVectorStructureReview(raw(), source, review);
      setSaving(true);
      await onSave(next);
      if (mounted.current) { setDirty(false); setMessage(readonlyPersist ? "只读演示：未写入节点" : confirm ? "人工复核记录已保存；仍为部分观察，不是身份或几何证书。" : "结构校对已保存；仍有未核细节时请保留未知项。"); }
    } catch (e) { if (mounted.current) setProblem(`结构校对未保存：${errMsg(e)}`); }
    finally { if (mounted.current) setSaving(false); }
  };
  const locate = (index: number) => {
    try {
      const plan = createVectorStructureReview(raw(), source).plan, [left, top, right, bottom] = plan.parts[index].bbox;
      onLocate({ x: left * source.width, y: top * source.height, width: (right - left) * source.width, height: (bottom - top) * source.height });
      setProblem("");
    } catch (e) { setProblem(`无法定位：${errMsg(e)}`); }
  };
  return <details className="vr-advanced" data-vr-structure="true">
    <summary>结构校对（人工观察） <InfoTip label="结构校对（人工观察）说明">绑定原图 {source.width}×{source.height} · 版本 {source.revision} · SHA256 {source.hash.slice(0, 12)}…</InfoTip></summary>
    <span className="vr-context-help"><InfoTip label="参数说明">手动记录可见主体、部件、数量、孔/线与有意不对称；不确定内容保留原证据。框只供定位，不是精确蒙版或保护区。</InfoTip></span>
    <fieldset disabled={frozen || saving}>
      <label>本机视觉辅助（按需）<ModelPicker role="chat" value={structureModel} onChange={key => { if (!frozen && !saving) setStructureModel(key); }} /></label>
      <span className="vr-context-help"><InfoTip label="参数说明">请显式选择已配置且已安装的本机Ollama视觉模型；默认、远程和非视觉模型不会参与。最多60秒，不自动下载；缺模型可直接人工校对。新观察会替换已保存的结构记录，不改图像或候选。</InfoTip></span>
      <button className="btn sm" disabled={!onAnalyze || readonlyPersist || !structureModel || !!structureModelError || dirty} onClick={() => { if (!frozen && !saving && !dirty && structureModel && !structureModelError) onAnalyze?.(structureModel); }}>本机辅助观察结构</button>
      {structureModelError ? <span className="vr-context-help" data-vr-structure-model-error="true"><InfoTip label="参数说明">{structureModelError}</InfoTip></span> : null}
      {dirty ? <span className="vr-context-help"><InfoTip label="参数说明">有未保存的结构修改：请先保存并处理错误，再进行本机观察，避免覆盖。</InfoTip></span> : null}
      {review?.origin ? <span className="vr-context-help"><InfoTip label="参数说明">本机部分观察：{review.origin.model} · {new Date(review.origin.observedAt).toLocaleString()}；待人工校对，无身份或几何证书。手工修改后清除模型来源标记。</InfoTip></span> : null}
      <label>主体观察<input className="input" aria-label="结构主体观察" maxLength={320} placeholder="仅填写原图可见内容；身份不明可注明待核" value={form.subject} onChange={e => edit({ ...form, subject: e.target.value })} /></label>
      <span className="vr-context-help"><InfoTip label="参数说明">部件 {form.parts.length}/8 · 同名不同位置请分别添加；不表示已识别全部部件。</InfoTip></span>
      {form.parts.map((p, index) => <section key={index} aria-label={`结构部件${index + 1}`}>
        <label>部件 {index + 1}<input className="input" aria-label={`部件${index + 1}名称`} maxLength={160} value={p.name} onChange={e => partEdit(index, { name: e.target.value })} /></label>
        <div className="vr-tool-row">{(["左", "上", "右", "下"] as const).map((label, coordinate) => <label key={coordinate} style={{ flex: "1 1 70px", minWidth: 0 }}>{label}（px）<NumberInput className="input sm" aria-label={`部件${index + 1}${label}坐标`} min={0} max={coordinate % 2 ? source.height : source.width} step={1} value={p.bbox[coordinate]} onChange={e => partEdit(index, { bbox: p.bbox.map((v, i) => i === coordinate ? e.target.value : v) })} /></label>)}</div>
        <label>保留细节（每行一项，最多6项）<textarea className="input" style={{ width: "100%", minHeight: 54, resize: "vertical" }} aria-label={`部件${index + 1}保留细节`} value={p.preserve} onChange={e => partEdit(index, { preserve: e.target.value })} /></label>
        <div className="vr-tool-row"><button className="btn sm" onClick={() => locate(index)}>定位部件 {index + 1}</button><button className="btn sm" aria-label={`删除结构部件${index + 1}`} onClick={() => edit({ ...form, parts: form.parts.filter((_, i) => i !== index) })}>移除</button></div>
      </section>)}
      <button className="btn sm" disabled={form.parts.length >= 8} onClick={() => edit({ ...form, parts: [...form.parts, { name: "", bbox: ["0", "0", String(source.width), String(source.height)], preserve: "" }] })}>添加可见部件</button>
      <label>未知或待确认细节（每行一项，最多8项）<textarea className="input" style={{ width: "100%", minHeight: 54, resize: "vertical" }} aria-label="结构未知项" value={form.uncertain} onChange={e => edit({ ...form, uncertain: e.target.value })} /></label>
      <div className="vr-tool-row"><button className="btn sm" disabled={!dirty && !!review} onClick={() => void save()}>保存结构校对</button><button className="btn sm" disabled={!review || dirty || review.reviewedRevision === review.contentRevision} onClick={() => void save(true)}>记录已人工复核</button></div>
    </fieldset>
    <p className="vr-hint" role="status">{saving ? "正在保存结构校对…" : message || (dirty ? "有未保存修改；本次不能沿用旧人工确认。" : review?.reviewedRevision === review?.contentRevision && review ? "本版已记录人工复核；仍为部分观察（partial），身份未证实，几何未批准。" : "部分观察（partial），身份未证实，几何未批准；待人工复核。")}</p>
    {problem ? <p className="vr-warn" role="alert">{problem}</p> : null}
  </details>;
}

/** 外层挂载件：从 uiStore 读当前节点，key 切换保证换节点时状态与副作用整体重建 */
export function VectorRebuildPanel() {
  const nodeId = useUi((s) => s.vectorRebuildNodeId);
  if (!nodeId) return null;
  return <VectorRebuildEditor key={nodeId} nodeId={nodeId} />;
}

/**
 * fixture 仅供开发验收页（scripts/qa/vector-rebuild.html）：
 * - 仅布局（无 core）：核心类动作禁用 + 草稿不持久化，做布局/交互验收；
 * - 注入 core（合同双）：草稿保存走真实 CAS 语义做负向行为测试；
 * 两者均仅在 DEV 生效，生产环境直接抛错；动作测试通过独立模块边界 bundle，不放宽此只读入口。
 */
export function VectorRebuildEditor({
  nodeId,
  fixture,
  onClose,
  partMasks,
}: {
  nodeId: string;
  fixture?: { draft: VectorRebuildDraft; core?: VectorRebuildCoreApi; error?: string };
  onClose?: () => void;
  partMasks?: import("../../core/vectorRebuild/structured/types").PartMask[];
}) {
  const {useState, useRef} = useBackgroundSession(`vector:${nodeId}`);
  if (fixture && !import.meta.env.DEV) throw Error("矢量重建 QA 布局装载仅限开发环境");
  const layoutOnly = !!fixture;
  /** 真实模式才按核心能力收敛输入；QA 装载保留交互供行为测试 */
  const closePanel = () => (onClose ? onClose() : useUi.getState().setVectorRebuildNodeId(null));
  const [draft, setDraft] = useState<VectorRebuildDraft | null>(fixture?.draft ?? null);
  const partTarget=nodeId.startsWith('vector-part@')||!!draft?.partsTarget;
  const gateConstraints = true;
  const [error, setError] = useState(fixture?.error ?? "");
  const [progress, setProgress] = useState("");
  const [activeStep, setActiveStep] = useState(1);
  const [professionalMode, setProfessionalMode] = useState(false);
  const [showProfessional, setShowProfessional] = useState(false);
  const [showErrorDetails, setShowErrorDetails] = useState(false);
  useEffect(() => {
    if (!draft) return;
    setActiveStep(draft.candidates.length ? 3 : 1);
    if (!draft.candidates.length) setView("source");
  }, [draft?.id]);
  const [selectedPart, setSelectedPart] = useState<string|null>(null);
  const [hiddenParts, setHiddenParts] = useState<Set<string>>(new Set());
  const [showAnchors, setShowAnchors] = useState(false);
  const [correctionTool,setCorrectionTool]=useState<CorrectionGesture["kind"]|null>(null);
  const [highlightColors,setHighlightColors]=useState<string[]>([]);
  const [correctionGesture,setCorrectionGesture]=useState<CorrectionGesture|null>(null);
  const [manualPreview,setManualPreview]=useState<StructuredCandidate|null>(null);
  const [manualBusy,setManualBusy]=useState(false);
  const [showHiddenCompletion,setShowHiddenCompletion]=useState(false);

  const [refitBusy,setRefitBusy]=useState(false);
  const [textBusy,setTextBusy]=useState(false);
  const [adjustmentActivity,setAdjustmentActivity]=useState<AdjustmentActivity|null>(null);
  const [adjustmentElapsed,setAdjustmentElapsed]=useState('00:00');
  const [exportOpen,setExportOpen]=useState(false),exportAnchor=useRef<HTMLDivElement>(null);
  const [smartApps,setSmartApps]=useState({illustrator:false,coreldraw:false});
  const [fineStatus, setFineStatus] = useState<Awaited<ReturnType<typeof probeExternalVectorTools>>>();
  const [unlimitedStatus, setUnlimitedStatus] = useState<Awaited<ReturnType<typeof probeUnlimitedSvgEnvironment>>>();
  const [probing, setProbing] = useState(false);
  const [probeRevision, setProbeRevision] = useState(0);
  const [textEnvironment, setTextEnvironment] = useState<Awaited<ReturnType<typeof import("../../core/vectorRebuild/structuredText").structuredTextAvailability>>>();
  const [textRowId, setTextRowId] = useState<string | null>(null);
  const [svgEditBusy, setSvgEditBusy] = useState(false);
  const [localBusy, setLocalBusy] = useState(false);
  const [productionSelection, setProductionSelection] = useState<string[]>([]);
  const [productionColor, setProductionColor] = useState<string | null>(null);
  const [exportWidthMm, setExportWidthMm] = useState<number>();
  const [groupUndo, setGroupUndo] = useState<GroupingSnapshot[]>([]);
  const [partRename, setPartRename] = useState<{ candidateId: string; parts: ProductionPartGroup[] }>();
  const [retraceBox, setRetraceBox] = useState<[number, number, number, number] | null>(null);
  const [retraceBackend, setRetraceBackend] = useState<RetraceBackend>("inkvec");
  const drawRectRef = useRef<typeof drawRect>(null);
  const comfyHost = useSettings(s => s.settings.comfy.host);
  useEffect(()=>{if(!adjustmentActivity?.busy)return;const tick=()=>{const seconds=Math.floor((Date.now()-adjustmentActivity.startedAt)/1000);setAdjustmentElapsed(`${String(Math.floor(seconds/60)).padStart(2,'0')}:${String(seconds%60).padStart(2,'0')}`);};tick();const timer=setInterval(tick,1000);return()=>clearInterval(timer);},[adjustmentActivity?.busy,adjustmentActivity?.startedAt]);
  const [refitRevision,setRefitRevision]=useState(0);
  const [moveBusy, setMoveBusy] = useState(false);
  const [optimizationBusy,setOptimizationBusy]=useState(false);
  const [backgroundOpen, setBackgroundOpen] = useState(false);
  const [backgroundBusy, setBackgroundBusy] = useState(false);
  const moveHistory = useRef<MoveHistory>({past:[],future:[]});
  const [view, setView] = useState<ViewMode>("overlay");
  const [background, setBackground] = useState<Background>("checker");
  const [overlayOpacity, setOverlayOpacity] = useState(0.6);
  const [zoom, setZoom] = useState(1);
  const [stageTool, setStageTool] = useState<StageTool>("object");
  const hotkeys = useSettings(s => s.settings.hotkeys) ?? DEFAULT_HOTKEYS;
  const [spaceHeld, setSpaceHeld] = useState(false);
  const [panning, setPanning] = useState(false);
  const panStart = useRef<{ pointerId: number; x: number; y: number; left: number; top: number } | null>(null);
  const zoomRef = useRef(zoom);
  const pendingView = useRef<ReturnType<typeof zoomAtPoint> | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [retryTick, setRetryTick] = useState(0);
  const [drawRect, setDrawRect] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  /** 锁定色板独立文本草稿：null = 与草稿值同步；失焦校验，非法保留输入不提交 */
  /** 质量问题定位框（源像素，已裁限）：只读显示，不改草稿参数 */
  const [locateBox, setLocateBox] = useState<VectorRebuildIssue["bounds"] | null>(null);
  const [fit, setFit] = useState<{ w: number; h: number } | null>(null);
  /** 临时展示按候选身份绑定；不更改草稿中的永久预览地址。 */
  const [previewState, setPreviewState] = useState<{ key: string; url?: string; loading: boolean; error?: string }>({ key: "", loading: false });
  /** SVG画面与PNG副本分开持有；位图缺失不阻断有效矢量预览。 */
  const [vectorPreviewState, setVectorPreviewState] = useState<{ key?: object; url?: string; error?: string }>({});
  const dialog = useRef<HTMLElement>(null);
  const stageScroll = useRef<HTMLDivElement>(null);
  const mounted = useRef(true);
  const working = useRef(false);
  const runAbort = useRef<AbortController | null>(null);
  const draftRef = useRef<VectorRebuildDraft | null>(null);
  const fixtureRef = useRef(fixture);
  const drawStart = useRef<{ x: number; y: number } | null>(null);
  /** 最近一次权威草稿（open/run/save 返回或注入双的 open）：CAS 保存必须基于它重放，不能用本地旧引用 */
  const authRef = useRef<VectorRebuildDraft | null>(fixture?.draft ?? null);
  /** 未落库的草稿补丁累积（串行 drain 期间继续累积） */
  const pendingPatch = useRef<Partial<VectorRebuildDraft> | null>(null);
  const savePromise = useRef<Promise<void> | null>(null);
  draftRef.current = draft;

  const getCore = (): Promise<VectorRebuildCoreApi> =>
    fixtureRef.current?.core ? Promise.resolve(fixtureRef.current.core) : loadVectorRebuildCore();
  /** 无注入核心的 QA 只读装载不持久化 */
  const readonlyPersist = layoutOnly && !fixtureRef.current?.core;

  useEffect(() => {
    if (gateConstraints || draft?.execution === "running") {
      drawStart.current = null;
      setDrawRect(null);
      setStageTool("object");
    }
  }, [gateConstraints, draft?.execution]);

  /* 打开：核心读取节点当前已确认的主图建立草稿（不经未确认的 mediaEdit 预览）；QA 装载直接用 fixture */
  useEffect(() => {
    if (fixtureRef.current) {
      setDraft(fixtureRef.current.draft);
      authRef.current = fixtureRef.current.draft;
      setError(fixtureRef.current.error ?? "");
      return;
    }
    const reconnecting = !!authRef.current && (working.current || refitBusy || moveBusy);
    let live = true;
    const controller = new AbortController();
    if (!reconnecting) {
      setDraft(null);
      authRef.current = null;
      setError("");
      setProgress("");
    }
    loadVectorRebuildCore()
      .then((core) => core.openVectorRebuild(nodeId, controller.signal))
      .then((value) => {
        if (live) {
          // 在途操作保留输入快照；终态由下方带身份、版本守卫的订阅统一接回。
          if (!reconnecting) { authRef.current = value; draftRef.current = value; setDraft(value); }
        }
      })
      .catch((e) => {
        if (live && !controller.signal.aborted) setError(`矢量重建服务加载或打开草稿失败：${errMsg(e)}`);
      });
    return () => {
      live = false;
      controller.abort();
    };
  }, [nodeId, retryTick]);

  const syncTerminal = (boardState: (typeof import("../../core/stores/boardStore"))["useBoard"]) => {
    if (fixtureRef.current || !mounted.current || pendingPatch.current || savePromise.current) return;
    const local = draftRef.current;
    if (!local || local.execution !== "running") return;
    const s = boardState.getState();
    if (s.activeId !== local.boardId) return;
    const node = local.partsTarget ? vectorHost.currentMainImage(local.nodeId,local.boardId)?.node : s.nodes.find(n=>n.id===local.nodeId);
    const persisted = local.partsTarget ? vectorHost.readVectorDraft(node) : asVectorRebuildDraft(node ? (node.data as Record<string,unknown>).vectorRebuild : undefined);
    if (!persisted || persisted.id !== local.id || persisted.boardId !== local.boardId || persisted.nodeId !== local.nodeId) return;
    if (persisted.operationRevision <= local.operationRevision || persisted.execution === "running") return;
    // 草稿终态高于组件外缓存；中止过期等待并释放登记，旧回调不得覆盖新任务。
    runAbort.current?.abort();
    runAbort.current = null;
    working.current = false;
    endTask(`vector-editor:${nodeId}`,taskSignal(`vector-editor:${nodeId}`),{error:persisted.execution==='failed'?persisted.error||'矢量重建失败':undefined,cancelled:persisted.execution==='canceled'||persisted.execution==='interrupted'});
    authRef.current = persisted;
    draftRef.current = persisted;
    setDraft(persisted);
    if (persisted.execution === "failed") setError(persisted.error || "矢量重建失败，请查看任务状态");
    setProgress(`任务结束：${EXEC_LABELS[persisted.execution]}`);
  };

  // 关闭仅卸载视图；运行会话、取消通道与 Worker 由模块持有。
  /* 关闭后立即重开：旧任务仍在运行时 open 返回 running，仅初始化一次会永久 busy。
     仅当草稿处于 running 时惰性订阅 board 权威草稿（常见非运行路径不引入 boardStore 模块请求）：
     同一 board/node/draft 身份且 operationRevision 更新的非 running 终态（旧任务迟到持久化的
     done/failed/canceled/interrupted）同步进面板，退出 busy 并显示原因；订阅建立时先立即核对一次，
     不错过订阅前已落库的终态。守卫：无未落库补丁，不覆盖 pendingPatch/异步保存，不串板/换草稿。 */
  useEffect(() => {
    if (fixtureRef.current || draft?.execution !== "running") return;
    let alive = true;
    let unsubscribe: (() => void) | undefined;
    void import("../../core/stores/boardStore")
      .then(({ useBoard }) => {
        if (!alive) return;
        unsubscribe = useBoard.subscribe(() => syncTerminal(useBoard));
        syncTerminal(useBoard);
      })
      .catch(() => {
        /* board 不可用保持原初始化行为，不阻塞面板打开 */
      });
    return () => {
      alive = false;
      unsubscribe?.();
    };
  }, [nodeId, draft?.execution === "running"]);

  /* 打开焦点进入弹层；卸载恢复触发控件 */
  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    el.querySelector<HTMLElement>("button:not(:disabled), input:not(:disabled)")?.focus();
    return () => previous?.focus({ preventScroll: true });
  }, []);

  /* 等比舞台基准尺寸：适配滚动容器（contain），缩放倍率在渲染时乘上去；源尺寸变化重算 */
  useEffect(() => {
    const el = stageScroll.current;
    if (!el || !draft?.source) return;
    const src = draft.source;
    const measure = () => {
      const cw = el.clientWidth - 16;
      const ch = el.clientHeight - 16;
      if (cw <= 0 || ch <= 0 || src.width <= 0 || src.height <= 0) return;
      const s = Math.min(cw / src.width, ch / src.height);
      const w = src.width * s;
      const h = src.height * s;
      setFit((prev) => (prev && Math.abs(prev.w - w) < 0.5 && Math.abs(prev.h - h) < 0.5 ? prev : { w, h }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [draft?.source?.width, draft?.source?.height, !!draft]);

  /* Esc 关闭（运行中收起，后台继续）+ Tab 焦点圈（弹层浮窗打开时不抢 Esc） */
  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    const key = (e: KeyboardEvent) => {
      if (e.defaultPrevented || document.querySelector(".pop-layer")) return;
      if (e.key === "Escape" && document.querySelector('[role="alertdialog"]')) return;
      if (e.key === "Escape" && e.target instanceof HTMLElement && e.target.matches('[aria-label="部件名称"]')) return;
      if (e.key === "Escape") {
        e.preventDefault();
        closePanel();
      }
      if (e.key === "Tab") {
        const list = Array.from(el.querySelectorAll<HTMLElement>("button:not(:disabled), input:not(:disabled), textarea:not(:disabled), summary")).filter((n) => n.getClientRects().length);
        const first = list[0];
        const last = list[list.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last?.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first?.focus();
        }
      }
    };
    el.addEventListener("keydown", key);
    return () => el.removeEventListener("keydown", key);
  });

  const src = draft?.source;
  const running = draft?.execution === "running";
  /** 运行中冻结一切影响本次重建输入的动作：旧结果不得覆盖运行期间的新修改 */
  const backgroundDisabled = textBusy || running || moveBusy || refitBusy || manualBusy || !!manualPreview || optimizationBusy;
  const frozen = backgroundDisabled || backgroundBusy || svgEditBusy;
  const frozenReason=textBusy?"文字识别与字体选择中":refitBusy?"部件调节计算中":manualBusy?"手动编辑保存中":manualPreview?"手动编辑预览尚未应用：请先完成或取消编辑":moveBusy?"部件调整保存中":running?"重建进行中":"";
  const candidate = useMemo(
    () => draft?.candidates.find((c: VectorRebuildCandidate) => c.id === draft.selectedCandidateId) ?? null,
    [draft?.candidates, draft?.selectedCandidateId],
  );
  const structuredShown=manualPreview??candidate?.structured;
  useEffect(()=>{let alive=true;setSmartApps({illustrator:false,coreldraw:false});if(candidate?.engine&&isTauri)void import('@tauri-apps/api/core').then(({invoke})=>invoke<{illustrator:boolean;coreldraw:boolean}>('vector_export_apps')).then(v=>{if(alive)setSmartApps({illustrator:v?.illustrator===true,coreldraw:v?.coreldraw===true});}).catch(()=>{});return()=>{alive=false;};},[candidate?.engine]);
  const engine = draft?.config.engine;
  const { customInkvecPath, customPotracePath } = draft?.config.fine ?? {};
  const advancedTrace = isAdvancedTrace(engine);
  const unifiedCandidate = isUnifiedCandidate(candidate?.engine) ? candidate : undefined;
  const semanticConfig = normalizeLlmSvgConfig(draft?.config.llmSvg ?? candidate?.parameters?.llmSvg);
  const refinableCandidate = candidate?.svg && candidate.width === draft?.source.width && candidate.height === draft.source.height
    && !["inkvec-constrained", "inkvec-quality", "vtracer-baseline"].includes(candidate.engine) ? candidate : undefined;
  const [semanticBusy, setSemanticBusy] = useState(false);
  const patchSemantic = (changes: Partial<LlmSvgConfig>) => {
    const current = draftRef.current;
    if (current) patch({ config: { ...current.config, llmSvg: normalizeLlmSvgConfig({ ...(current.config.llmSvg ?? semanticConfig), ...changes }) } });
  };
  const exportAvailability = unifiedCandidate && getExportFormatAvailability(unifiedCandidate, smartApps, isTauri);
  const wMm = exportWidthMm ?? (candidate ? candidate.width * 25.4 / 96 : 0);
  useEffect(() => {
    if (!advancedTrace || activeStep !== 2 || professionalMode) return;
    const ctrl = new AbortController();
    setProbing(true);
    const probe = engine === "fine-vector"
      ? probeExternalVectorTools({ inkvec: customInkvecPath, potrace: customPotracePath }).then(status => { if (!ctrl.signal.aborted) setFineStatus(status); })
      : probeUnlimitedSvgEnvironment(comfyHost, ctrl.signal).then(status => { if (!ctrl.signal.aborted) setUnlimitedStatus(status); });
    void probe.catch(e => { if (!ctrl.signal.aborted) setError(errMsg(e)); }).finally(() => { if (!ctrl.signal.aborted) setProbing(false); });
    return () => ctrl.abort();
  }, [engine, advancedTrace, activeStep, professionalMode, comfyHost, probeRevision, customInkvecPath, customPotracePath]);
  useEffect(() => {
    if (!(advancedTrace || engine === "llm-svg") || activeStep !== 2 || professionalMode) return;
    let alive = true;
    void import("../../core/vectorRebuild/structuredText").then(core => core.structuredTextAvailability())
      .then(value => { if (alive) setTextEnvironment(value); })
      .catch(e => { if (alive) setError(errMsg(e)); });
    return () => { alive = false; };
  }, [advancedTrace, engine, activeStep, professionalMode]);
  useEffect(() => {
    setProductionSelection([]);
    setProductionColor(null);
    setGroupUndo([]);
    setPartRename(undefined);
    setRetraceBox(null);
    setDrawRect(null);
    setStageTool(tool => tool === "retrace" ? "object" : tool);
    if (candidate?.engine === "source-svg") setActiveStep(3);
  }, [candidate?.id]);
  const production = useMemo(() => unifiedCandidate && activeStep === 3
    ? buildInitialProductionParts(unifiedCandidate.svg, unifiedCandidate.width, unifiedCandidate.height)
    : undefined, [unifiedCandidate, activeStep]);
  const productionParts = unifiedCandidate?.productionParts?.length ? unifiedCandidate.productionParts : production?.parts ?? [];
  const highlightUrl = useMemo(() => {
    if (!unifiedCandidate || !productionColor) return undefined;
    const doc = new DOMParser().parseFromString(unifiedCandidate.svg, "image/svg+xml");
    for (const { el, item } of svgShapeEntries(doc)) {
      if (item.fill !== productionColor) el.setAttribute("opacity", "0.16");
    }
    return svgSourceUrl(new XMLSerializer().serializeToString(doc.documentElement));
  }, [unifiedCandidate, productionColor]);
  useEffect(()=>{if(frozen)setExportOpen(false);},[frozen]);
  const lastRefitCandidate=useRef(candidate);
  useEffect(()=>{if(lastRefitCandidate.current!==candidate){lastRefitCandidate.current=candidate;setRefitRevision(n=>n+1);}},[candidate]);

  const lastPartCandidate=useRef(candidate?.id);
  useEffect(() => { if(lastPartCandidate.current===candidate?.id)return;lastPartCandidate.current=candidate?.id;setSelectedPart(null); setHiddenParts(new Set()); moveHistory.current={past:[],future:[]}; setCorrectionTool(null);setCorrectionGesture(null); }, [candidate?.id]);
  const isReferenceView = view === "reference" || view === "independent-reference";
  const referenceSelection = draft ? selectVectorReviewReference(draft, view === "independent-reference") : undefined;
  const visibleReference = referenceSelection?.reference;
  const summaryReference = isReferenceView ? visibleReference : draft?.reference;
  useEffect(() => {
    if (isReferenceView && !visibleReference) setView("source");
  }, [isReferenceView, visibleReference, draft?.id]);
  /** 原生transform已含根viewBox映射；命中层使用最终viewport，避免重复缩放/平移。 */
  const viewBox = candidate ? { x: 0, y: 0, w: candidate.width, h: candidate.height } : null;
  const showVector = view === "vector" || view === "overlay";
  const hasVectorCandidate = !!candidate;
  const vectorKey = useMemo(() => ({ draftId: draft?.id, source: draft?.source, candidate, svg: candidate?.svg }), [draft?.id, draft?.source, candidate, candidate?.svg]);
  useEffect(() => {
    let owned: string | undefined;
    // 结构化候选由已校验的 paints 逐属性绘制，不消费 SVG 图片副本。
    if(vectorKey.candidate?.structured){setVectorPreviewState({key:vectorKey});return;}
    if (!showVector || !vectorKey.svg) {
      setVectorPreviewState({ key: vectorKey, ...(showVector && hasVectorCandidate ? { error: "矢量预览校验失败：SVG为空，未用PNG代替矢量（原图与候选副本保留）" } : {}) });
      return;
    }
    try {
      const audit = auditSvg(vectorKey.svg);
      if (!audit.ok) throw Error(audit.reason);
      owned = URL.createObjectURL(new Blob([audit.svg], { type: "image/svg+xml" }));
      setVectorPreviewState({ key: vectorKey, url: owned });
    } catch (error) {
      setVectorPreviewState({ key: vectorKey, error: `矢量预览校验失败：${errMsg(error)}；未用PNG代替矢量（原图与候选副本保留）` });
    }
    return () => { if (owned) URL.revokeObjectURL(owned); };
  }, [vectorKey, showVector, hasVectorCandidate]);

  const previewRaw = isReferenceView ? visibleReference?.src : candidate?.preview;
  const previewId = isReferenceView ? visibleReference?.id : candidate?.id;
  const previewHash = isReferenceView ? visibleReference?.hash : candidate?.previewHash;
  const previewKey = useMemo(() => JSON.stringify([previewId, previewRaw, previewHash]), [previewId, previewRaw, previewHash]);
  const localPreview = useMemo(() => !!previewRaw && !/^(data:|blob:)/i.test(previewRaw) && localAssetPath(previewRaw) !== null, [previewRaw]);
  // 参考无论来自磁盘、data或blob，都须先读字节验hash；候选保持既有读取行为。
  const readPreview = !!previewRaw && (localPreview || isReferenceView);
  useEffect(() => {
    let alive = true;
    let owned: string | undefined;
    const cleanup = () => { alive = false; if (owned) URL.revokeObjectURL(owned); };
    if (!previewRaw || !readPreview) {
      setPreviewState(current => current.key === previewKey ? current : { key: previewKey, loading: false });
      return cleanup;
    }
    setPreviewState({ key: previewKey, loading: true });
    // 已有读取层将asset协议还原本地路径后走fs；这里仅持有本轮自建blob。
    void import("../../core/services/assetFiles")
      .then(module => module.fetchBytes(previewRaw))
      .then(async ({ bytes, mime }) => {
        if (!alive) return;
        if (isReferenceView && await sha256Hex(bytes) !== previewHash) throw Error("高清参考内容与生成时哈希不符，请重新准备参考");
        if (!alive) return;
        owned = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: mime || "image/png" }));
        setPreviewState({ key: previewKey, url: owned, loading: false });
      })
      .catch(error => {
        if (alive) setPreviewState({ key: previewKey, loading: false, error: `${isReferenceView ? "参考" : "候选"}预览读取失败：${errMsg(error)}（原图与草稿不受影响）` });
      });
    // 切换和卸载同样失效本轮读取，迟到返回不会再创建URL或写React状态。
    return cleanup;
  }, [previewKey, previewRaw, previewHash, view, readPreview, isReferenceView]);

  const objects = (candidate?.objects ?? []) as UiRebuildObject[];
  const projectiveCandidate = candidate?.engine === "reference-calibrated" && candidate.engineVersion === "projective-surface-v1" && candidate.referenceRedraw?.calibration.schemaVersion === 2;
  const selectedIds = projectiveCandidate ? [] : draft?.selectedObjectIds ?? [];
  const quality = candidate?.quality;
  const editableTextCount = candidate?.textRecovery?.enabled ? candidate.textRecovery.items.filter(i=>i.text.mode==="editable").length : 0;
  const failBlock = quality?.status === "FAIL";
  const executionPlan = useMemo(() => draft ? getVectorRebuildExecutionPlan(draft) : null, [draft]);
  const refusal = draft && executionPlan ? constraintRefusal({ ...draft, config: executionPlan.config, protectedRegions: executionPlan.protectedRegions, textRecovery: executionPlan.textRecovery }) : null;

  /**
   * 草稿修改统一入口：本地立即生效（UI 反馈），持久化串行排进 drainSaves；
   * 保存基于「权威版 + 待存补丁」重放，CAS 返回的新版本回写权威/本地，不丢返回值、不旧覆新。
   */
  const patch = (p: Partial<VectorRebuildDraft>) => {
    const cur = draftRef.current;
    if (!cur) return;
    const next = { ...cur, ...p };
    draftRef.current = next;
    setDraft(next);
    if (readonlyPersist) return;
    pendingPatch.current = { ...(pendingPatch.current ?? {}), ...p };
    void drainSaves().catch(() => {});
  };
  const drainSaves = (): Promise<void> => {
    if (savePromise.current) return savePromise.current;
    const job = (async () => {
      try {
        while (pendingPatch.current) {
          const p = pendingPatch.current;
          pendingPatch.current = null;
          const base = authRef.current;
          if (!base) throw Error("草稿尚未载入");
          const core = await getCore();
          if (!mounted.current) return;
          const persisted = core.saveVectorRebuild({ ...base, ...p });
          authRef.current = persisted;
          if (!pendingPatch.current) { draftRef.current = persisted; setDraft(persisted); }
        }
      } catch (e) {
        pendingPatch.current = null;
        if (mounted.current) { setError(`草稿保存失败（可能已在别处修改）：${errMsg(e)}`); reloadAuthoritative(); }
        throw e;
      }
    })();
    savePromise.current = job;
    const clear = () => {
      if(savePromise.current!==job)return;
      savePromise.current=null;
      // 终态通知可能在保存期间被挡住；排空后主动补核，不等待下一次画布事件。
      if(mounted.current&&draftRef.current?.execution==='running')void import('../../core/stores/boardStore').then(({useBoard})=>syncTerminal(useBoard)).catch(()=>{});
    };
    void job.then(clear, clear);
    return job;
  };
  /** CAS 失配/保存失败后回读权威草稿：不把本地未落库数据当已保存 */
  const reloadAuthoritative = () => {
    if (readonlyPersist) return;
    void getCore()
      .then((core) => core.openVectorRebuild(nodeId))
      .then((fresh) => {
        if (!mounted.current) return;
        authRef.current = fresh;
        draftRef.current = fresh;
        setDraft(fresh);
      })
      .catch(() => {
        /* 回读失败保留现有错误提示 */
      });
  };
  /** 动作统一闸：防重入 + 错误收口（QA 装载不执行引擎类核心动作） */
  const action = async (fn: (signal:AbortSignal) => Promise<void>) => {
    if (layoutOnly) return;
    if (working.current || textBusy) return;
    working.current = true;
    const id=`vector-editor:${nodeId}`, signal=beginTask(id,"矢量操作",{nodeId,boardId:authRef.current?.boardId,editor:"vector"});
    const cancel=()=>{runAbort.current?.abort();}; signal.addEventListener("abort",cancel);
    setError("");
    let failure:string|undefined;
    try {
      await fn(signal);
    } catch (e) {
      failure=errMsg(e);
      if (mounted.current && taskSignal(id) === signal) setError(errMsg(e));
    } finally {
      if (taskSignal(id) === signal) working.current = false;
      signal.removeEventListener("abort",cancel);endTask(id,signal,{error:failure,cancelled:!!failure&&isAbortError(failure)});
      if(mounted.current&&draftRef.current?.execution==='running'){
        try{const {useBoard}=await import('../../core/stores/boardStore');syncTerminal(useBoard);}catch{/* 权威源不可读时保留原错误。 */}
      }
    }
  };

  const editUnifiedCandidate = (edit: (current: VectorRebuildDraft, selected: VectorRebuildCandidate, signal: AbortSignal) => Promise<VectorRebuildDraft>, base = unifiedCandidate) =>
    void action(async signal => {
      setSvgEditBusy(true);
      try {
        await drainSaves();
        const current = authRef.current;
        const selected = current?.candidates.find(c => c.id === current.selectedCandidateId);
        if (!current || !selected || selected.id !== base?.id || selected.svg !== base.svg)
          throw Error("候选已变化，请在当前稿上重试");
        const next = await edit(current, selected, signal);
        if (!mounted.current) return;
        authRef.current = next;
        draftRef.current = next;
        setDraft(next);
      } catch (e) {
        if (mounted.current) reloadAuthoritative();
        throw e;
      } finally {
        if (mounted.current) setSvgEditBusy(false);
      }
    });

  const refineSemantic = (instruction?: string) => editUnifiedCandidate(async (current, selected, signal) => {
    const config = normalizeLlmSvgConfig(current.config.llmSvg ?? selected.parameters?.llmSvg);
    const { confirmLlmSvg } = await import("./VectorLlmSvgControls");
    signal.throwIfAborted();
    if (!confirmLlmSvg({ ...config, maxRounds: 1 })) return current;
    const { refineVectorCandidateByLlm } = await loadVectorRebuildCore();
    signal.throwIfAborted();
    const controller = new AbortController();
    runAbort.current = controller;
    setProgress("");
    setSemanticBusy(true);
    try {
      const next = await refineVectorCandidateByLlm(current, selected.id, { instruction, modelId: config.modelId, thinking: config.thinking }, message => {
        updateTask(`vector-editor:${nodeId}`, { progress: message }, signal);
        if (mounted.current) setProgress(message);
      }, controller.signal);
      if (mounted.current) setView("vector");
      return next;
    } finally {
      if (runAbort.current === controller) runAbort.current = null;
      if (mounted.current) setSemanticBusy(false);
    }
  }, refinableCandidate);

  const saveGrouping = (makeNext: (selected: VectorRebuildCandidate) => GroupingSnapshot, undo = false) =>
    editUnifiedCandidate(async (current, selected, signal) => {
      const { updateCandidateSvgGrouping } = await loadVectorRebuildCore();
      const next = makeNext(selected);
      const saved = await updateCandidateSvgGrouping(current, selected.id, next.svg, next.parts, signal);
      if (mounted.current) setGroupUndo(history => undo ? history.slice(0, -1)
        : [...history.slice(-9), { svg: selected.svg, parts: selected.productionParts ?? [] }]);
      return saved;
    });
  const saveParts = (parts: ProductionPartGroup[]) => {
    setPartRename(undefined);
    saveGrouping(selected => ({ svg: serializeGroupedSvg(selected.svg, parts), parts }));
  };
  const displayedProductionParts = partRename && partRename.candidateId === unifiedCandidate?.id
    ? partRename.parts : productionParts;
  const changeParts = (parts: ProductionPartGroup[]) => {
    const changed = parts.filter((part, i) => part !== displayedProductionParts[i]);
    const edited = changed[0];
    const original = displayedProductionParts.find(part => part.id === edited?.id);
    if (unifiedCandidate && changed.length === 1 && original && edited.name !== original.name
      && edited.role === original.role && edited.hidden === original.hidden) {
      setPartRename({ candidateId: unifiedCandidate.id, parts });
      return;
    }
    saveParts(parts);
  };
  useEffect(() => {
    if (!partRename || partRename.candidateId !== unifiedCandidate?.id || frozen) return;
    const timer = setTimeout(() => saveParts(partRename.parts), 500);
    return () => clearTimeout(timer);
  }, [partRename, unifiedCandidate, frozen, saveParts]);
  const changeProductionColor = (from: string, to: string) => saveGrouping(selected => {
    const recolored = replaceSvgColor(selected.svg, from, to);
    let parts = displayedProductionParts;
    setPartRename(undefined);
    if (to === "remove") {
      const doc = new DOMParser().parseFromString(selected.svg, "image/svg+xml");
      const indices = new Map<number, number>();
      for (const [index, entry] of svgShapeEntries(doc).entries()) {
        if (!entry.fillable || entry.item.fill !== from) indices.set(index, indices.size);
      }
      parts = parts.map(part => ({ ...part, itemIndices: part.itemIndices.flatMap(i => indices.has(i) ? [indices.get(i)!] : []) }))
        .filter(part => part.itemIndices.length);
    }
    return { svg: serializeGroupedSvg(recolored, parts), parts };
  });
  const recognizeLiveText = () => void action(async signal => {
    const current = draftRef.current;
    if (!current) return;
    setTextBusy(true);
    runAbort.current = new AbortController();
    const ctrl = runAbort.current;
    try {
      const { recognizeStructuredText } = await import("../../core/vectorRebuild/structuredText");
      const textDraft = await recognizeStructuredText(current.source, ctrl.signal);
      signal.throwIfAborted();
      ctrl.signal.throwIfAborted();
      const live = draftRef.current;
      if (mounted.current && live?.source.hash === current.source.hash && live.config.engine === current.config.engine) {
        patch({ config: { ...live.config, textMode: "font", textDraft } });
        await drainSaves();
      }
    } finally {
      if (runAbort.current === ctrl) runAbort.current = null;
      if (mounted.current) setTextBusy(false);
    }
  });
  const textDraft = draft?.config.textDraft;
  const liveRows = candidate?.textLayer?.rows;
  const canFastReapply = !!(unifiedCandidate?.baseSvg && candidate?.engine === engine && liveRows?.length && textDraft
    && draft?.config.textMode === "font" && textDraft.sourceHash === draft.source.hash
    && textDraft.selectedIds.length === liveRows.length
    && liveRows.every(row => textDraft.selectedIds.includes(row.id) && textDraft.rows.some(edited =>
      edited.id === row.id && JSON.stringify([edited.sourceBox, edited.sourcePolygon]) === JSON.stringify([row.sourceBox, row.sourcePolygon])))
    && liveRows.some(row => JSON.stringify(row) !== JSON.stringify(textDraft.rows.find(edited => edited.id === row.id))));
  const applyLiveText = () => editUnifiedCandidate(async (current, selected, signal) => {
    if (!current.config.textDraft) throw Error("请先识别文字");
    const { reapplyCandidateLiveText } = await loadVectorRebuildCore();
    const next = await reapplyCandidateLiveText(current, selected.id, current.config.textDraft, signal);
    if (mounted.current) {
      setGroupUndo([]);
      setView("vector");
      setProgress("已应用文字改动");
    }
    return next;
  });

  const confirmLocalRetrace = () => {
    if (!retraceBox) return;
    const crop = retraceBox;
    const backend = retraceBackend;
    editUnifiedCandidate(async (current, selected, signal) => {
      const { runVectorLocalRetrace } = await loadVectorRebuildCore();
      setLocalBusy(true);
      setProgress("正在准备局部重描…");
      try {
        if (backend === "llm-svg") {
          const { confirmLlmSvg } = await import("./VectorLlmSvgControls");
          const config = normalizeLlmSvgConfig(current.config.llmSvg);
          signal.throwIfAborted();
          if (!confirmLlmSvg({ ...config, maxRounds: config.maxRounds === 1 ? 1 : 2 })) return current;
        }
        const localDraft = backend === "unlimited-svg" || backend === "llm-svg" ? current : {
          ...current, config: { ...current.config, fine: normalizeFineVectorConfig({ ...current.config.fine, backend }) },
        };
        let next = await runVectorLocalRetrace(localDraft, selected.id, crop, backend === "unlimited-svg" || backend === "llm-svg" ? backend : "fine-vector", message => {
          updateTask(`vector-editor:${nodeId}`, { progress: message }, signal);
          if (mounted.current) setProgress(message);
        }, signal);
        if (localDraft !== current) {
          const core = await getCore();
          next = core.saveVectorRebuild({ ...next, config: current.config });
        }
        if (mounted.current) {
          setView("vector");
          setProgress("已生成局部重描候选");
        }
        return next;
      } finally {
        if (mounted.current) setLocalBusy(false);
      }
    });
  };

  const exportUnified = (format: UnifiedVectorExportFormat) => void action(async signal => {
    await drainSaves();
    const current = authRef.current;
    const selected = current?.candidates.find(c => c.id === current.selectedCandidateId);
    if (!current || !selected || selected.id !== unifiedCandidate?.id) throw Error("候选已变化，请重新导出");
    const { assertVectorExportDestination } = await import("../../core/vectorRebuild/exportGuard");
    const result = await exportVectorCandidate(selected, format, { apps: smartApps, wMm }, path => {
      signal.throwIfAborted();
      vectorHost.requireActiveDraft(current);
      if (path && isTauri) assertVectorExportDestination(path, current);
    });
    if (result && mounted.current) setProgress(`已导出 ${result.path}${result.warning ? " · " + result.warning : ""}`);
  });

  const runAll = (local = false, ocr=false, reference=false, structureModel?: string, redraw?: unknown, refreshParts=false) =>
    void action(async () => {
      const controller = new AbortController();
      runAbort.current = controller;
      try {
        // 点击时先冻结小型身份与有界编辑稿；等待核心/待存补丁时仍可能发生人工修改。
        const clickDraft=draftRef.current;
        const clickInputs=redraw!==undefined&&clickDraft?{id:clickDraft.id,source:{...clickDraft.source},reference:clickDraft.reference?{...clickDraft.reference}:undefined}:undefined;
        const projectiveRequest=redraw!==undefined&&typeof redraw==='object'&&redraw!==null&&Object.getOwnPropertyDescriptor(redraw,'schemaVersion')?.value===2?snapshotProjectiveRedrawPlan(redraw):undefined;
        const clickEditor=projectiveRequest&&clickDraft?.referenceRedrawEditor?JSON.stringify(snapshotProjectiveRedrawPlan(clickDraft.referenceRedrawEditor.plan)):undefined;
        if(projectiveRequest&&clickEditor!==JSON.stringify(projectiveRequest))throw Error('点击校准与当前编辑稿不一致，已取消本次重绘');
        const core = await getCore();
        await drainSaves();
        controller.signal.throwIfAborted();
        if (!mounted.current) return;
        const cur = authRef.current;
        if (!cur) return;
        if (!local && !ocr && !reference && !structureModel && redraw === undefined && cur.config.engine === "llm-svg") {
          const { confirmLlmSvg } = await import("./VectorLlmSvgControls");
          controller.signal.throwIfAborted();
          if (!confirmLlmSvg(normalizeLlmSvgConfig(cur.config.llmSvg))) return;
        }
        if(clickInputs&&(!sameReferenceRedrawInputs(clickInputs,cur)||projectiveRequest&&(!cur.referenceRedrawEditor||clickEditor!==JSON.stringify(snapshotProjectiveRedrawPlan(cur.referenceRedrawEditor.plan)))))throw Error('准备期间原图、参考或校准编辑稿已变化，已取消本次重绘，请按新稿重新开始');
        setDraft({ ...cur, execution: "running", error: undefined });
        draftRef.current = { ...cur, execution: "running" };
        setProgress(structureModel ? "正在核验本机视觉模型…" : reference ? "正在准备独立高清参考…" : ocr ? "正在识别原图文字…" : local ? "局部重算共享边界…" : "正在重建…");
        const execute = reference ? core.prepareVectorReference : ocr ? core.analyzeVectorText : local ? core.runVectorRebuildLocal : core.runVectorRebuild;
        let reuseSummary="";
        const report = (msg: string) => { if (runAbort.current !== controller || controller.signal.aborted) return; updateTask(`vector-editor:${nodeId}`,{progress:msg}); if(msg.includes("复用："))reuseSummary=msg.slice(msg.indexOf("复用："));if (mounted.current) setProgress(reuseSummary&&!msg.includes("复用：")?reuseSummary+" · "+msg:msg); };
        const next = redraw !== undefined ? await (await import("../../core/vectorRebuild/runner")).runVectorReferenceRedraw(cur, projectiveRequest??redraw, report, controller.signal) : structureModel ? await core.analyzeVectorStructure(cur, structureModel, report, controller.signal) : execute === core.runVectorRebuild ? await core.runVectorRebuild(cur, report, controller.signal, partMasks,{refreshParts}) : await execute(cur, report, controller.signal);
        controller.signal.throwIfAborted();
        if (!mounted.current) return;
        authRef.current = next; draftRef.current = next; setDraft(next);
        if (next.execution === "failed") setError(next.error || "矢量重建失败，请查看任务状态");
        if (reference && next.execution === "done") setView("independent-reference");
        if (structureModel && next.execution === "done") { setView("source"); setLocateBox(null); }
        if (!reference && !ocr && !structureModel && next.execution === "done") setView("vector");
        setProgress(next.execution === "done" ? ((reuseSummary?reuseSummary+" · ":"")+(structureModel ? "已保存本机部分结构观察，请人工校对；身份未证实，几何未批准" : reference ? "独立高清参考已准备，可在专业模式中校准重绘" : ocr ? "文字识别已完成，请校对正文、字形蒙版与字体" : "已产出候选，请对比原图与质量问题")) : `任务结束：${EXEC_LABELS[next.execution]}`);
      } catch (e) {
        if (mounted.current && runAbort.current === controller) { setError(controller.signal.aborted ? "已取消" : errMsg(e)); reloadAuthoritative(); }
      } finally { if (runAbort.current === controller) runAbort.current = null; }
    });

  // 取消必须绕过action的运行防重锁，点击即中止输入准备/排队/原生过程。
  const cancelRun = () => {
    runAbort.current?.abort();
    const cur = draftRef.current;
    if (cur) void getCore().then((core) => core.cancelVectorRebuild(cur)).catch((e) => mounted.current && setError(errMsg(e)));
    setProgress("正在取消…");
  };

  const apply = (target: "replace" | "new-node" = "replace") => void action(async () => {
    const controller = new AbortController();
    runAbort.current = controller;
    try {
      const core = await getCore();
      await drainSaves();
      controller.signal.throwIfAborted();
      const cur = authRef.current;
      if (!mounted.current || !cur) return;
      await core.applyVectorRebuild(cur, controller.signal, target);
      controller.signal.throwIfAborted();
      if (!mounted.current) return;
      const fresh = await core.openVectorRebuild(nodeId, controller.signal);
      if (!mounted.current) return;
      authRef.current = fresh; draftRef.current = fresh; setDraft(fresh);
      setProgress(partTarget ? "已应用到拆件草稿，④预览与⑤导出同步更新" : target === "new-node" ? "已输出 SVG 节点，原图保留" : "已替换当前图片，可撤销恢复原图");
    } finally { if (runAbort.current === controller) runAbort.current = null; }
  });
  const undoApply = () => void action(async (signal) => {
    const core = await getCore();
    await drainSaves();
    signal.throwIfAborted();
    if (!mounted.current) return;
    // boardStore 只在撤销动作时加载：避免把导演台/技能库的模块图拖进面板静态依赖
    const expectedBoard = authRef.current?.boardId;
    const { useBoard } = await import("../../core/stores/boardStore");
    signal.throwIfAborted();
    if (!mounted.current || !expectedBoard || authRef.current?.boardId !== expectedBoard) return;
    const board = useBoard.getState();
    if (board.activeId !== expectedBoard) throw Error("画布已切换，未执行撤销");
    if (!board.canUndo) { setProgress("当前画布没有可撤销的操作"); return; }
    board.undo();
    const fresh = await core.openVectorRebuild(nodeId, signal);
    signal.throwIfAborted();
    if (!mounted.current) return;
    authRef.current = fresh; draftRef.current = fresh; setDraft(fresh);
    setProgress("已撤销上一步画布操作");
  });

  const saveBackground = async (result: import('../../core/vectorBackground').VectorBackgroundResult, signal: AbortSignal) => {
    await drainSaves(); signal.throwIfAborted();
    const current = authRef.current, base = current?.candidates.find(c => c.id === current.selectedCandidateId);
    if (!current || !base || base.id !== candidate?.id || base.svg !== candidate.svg) throw Error('候选已变化，请重新调整背景');
    if (!readonlyPersist) vectorHost.requireActiveDraft(current);
    const { createVectorBackgroundCandidate } = await import('../../core/vectorBackgroundCandidate');
    const next = await createVectorBackgroundCandidate(base, result, signal);
    signal.throwIfAborted();
    if (!mounted.current || authRef.current !== current || draftRef.current?.selectedCandidateId !== base.id) throw Error('草稿已变化，未保存过期背景结果');
    if (!readonlyPersist) vectorHost.requireActiveDraft(current);
    if (!normalizeVectorCandidate(next, current.source)) throw Error('背景候选未通过回读校验');
    patch({ candidates: [...current.candidates, next], selectedCandidateId: next.id, selectedObjectIds: [], attachment: 'draft' });
    await drainSaves();
    if (mounted.current) { setView('vector'); setProgress(result.summary + '；原候选已保留'); }
  };
  const removeColor = (color:string) => action(async signal => {
    if (frozen) return;
    setBackgroundBusy(true);
    try {
      await drainSaves(); signal.throwIfAborted();
      const current = authRef.current;
      const base = current?.candidates.find(c => c.id === current.selectedCandidateId);
      if (!current || !base || base.id !== candidate?.id) throw Error('候选已变化，请重新选色');
      if (!readonlyPersist) vectorHost.requireActiveDraft(current);
      const next = await removeCandidateColor(base,color,signal);
      if (!mounted.current || authRef.current !== current || draftRef.current?.selectedCandidateId !== base.id) return;
      if (!readonlyPersist) vectorHost.requireActiveDraft(current);
      if (!normalizeVectorCandidate(next,current.source)) throw Error('去色候选未通过回读校验');
      patch({candidates:[...current.candidates,next],selectedCandidateId:next.id,selectedObjectIds:[],attachment:'draft'});
      await drainSaves();
      if (mounted.current) { setView('vector'); setProgress(next.smartReport!.report); }
    } finally {
      if (mounted.current) setBackgroundBusy(false);
    }
  });
  const restoreBackground = () => {
    const current = draftRef.current, base = current?.candidates.find(c => c.id === current.selectedCandidateId);
    if (frozen || !base?.parentCandidateId || !current?.candidates.some(c => c.id === base.parentCandidateId)) return;
    patch({ selectedCandidateId: base.parentCandidateId, selectedObjectIds: [] }); setProgress('已恢复调整前的候选');
  };

  const persistStructured = async (value: StructuredCandidate, outerSignal?:AbortSignal, onCommit?:()=>void) => {
    const current=draftRef.current, base=current?.candidates.find(c=>c.id===current.selectedCandidateId);
    if(!current || !base?.structured || running || moveBusy)return;
    setMoveBusy(true); working.current=true;
    const taskId=`vector-save:${nodeId}`,owned=beginTask(taskId,"矢量保存",{nodeId,boardId:current.boardId,editor:"vector"}),controller=new AbortController(),stop=()=>controller.abort(),signal=controller.signal;
    owned.addEventListener("abort",stop);outerSignal?.addEventListener("abort",stop);if(owned.aborted||outerSignal?.aborted)stop();
    try {
      await drainSaves();
      signal?.throwIfAborted();
      const bytes=await structuredPng(value,base.width,base.height), previewHash=await sha256Hex(bytes);
      const files=await import('../../core/services/assetFiles');
      const stored=await files.storeAssetFile(bytes,'png','image');
      if(signal?.aborted){await files.deleteAssetFile(stored.path,stored.thumb);signal.throwIfAborted();}
      const live=draftRef.current;
      if(!mounted.current || live?.id!==current.id || live.source.hash!==current.source.hash || live.selectedCandidateId!==base.id || live.candidates.find(c=>c.id===base.id)!==base){await files.deleteAssetFile(stored.path,stored.thumb);throw Error('候选已变化，移动结果未保存');}
      const next={...base,structured:value,svg:structuredSvg(value,base.width,base.height),preview:files.assetUrl(stored.path),previewHash};
      try { if(!normalizeVectorCandidate(next,live.source))throw Error('移动后的结构化候选无效'); }
      catch(error) { await files.deleteAssetFile(stored.path,stored.thumb); throw error; }
      signal?.throwIfAborted();onCommit?.();
      patch({candidates:live.candidates.map(c=>c.id===base.id?next:c)}); await drainSaves();
      setProgress('部件调整已保存，可撤销或重做');
    } catch(e) { setError(errMsg(e));endTask(taskId,owned,{error:errMsg(e),cancelled:signal.aborted});throw e; } finally { owned.removeEventListener("abort",stop);outerSignal?.removeEventListener("abort",stop);endTask(taskId,owned,{cancelled:signal.aborted});working.current=false; if(mounted.current)setMoveBusy(false); }
  };
  const switchOptimization=async(active:'before'|'after')=>{
    if(!candidate?.structured||frozen||optimizationBusy||candidate.structured.optimization?.active===active)return;
    const base=candidate,history={past:[...moveHistory.current.past],future:[...moveHistory.current.future]};setOptimizationBusy(true);
    try{
      const value=await switchStructureOptimization(base.structured!,active);
      if(draftRef.current?.candidates.find(c=>c.id===base.id)!==base)throw Error('候选已变化，请重新切换');
      await persistStructured(commitPartRefit(base.structured!,value,history),undefined,()=>{moveHistory.current=history;releaseStructuredSession(base.id);setRefitRevision(v=>v+1);});
      setSelectedPart(null);setHiddenParts(new Set());
    }catch(e){setError(errMsg(e));}finally{setOptimizationBusy(false);}
  };
  const commitManual=async(value:StructuredCandidate,partId:string)=>{
    if(!candidate?.structured||running||moveBusy||manualBusy||refitBusy)return;
    const base=candidate,source=draft!.source,before={past:[...moveHistory.current.past],future:[...moveHistory.current.future]};
    setManualBusy(true);setManualPreview(value);
    const taskId=`vector-manual:${nodeId}`,signal=beginTask(taskId,"矢量手动编辑",{nodeId,boardId:draft!.boardId,editor:"vector"});
    try{
      const measured=await startRefitParts(base.id,value,{}, {signal,onProgress:p=>updateTask(taskId,{progress:p.stage,percent:p.total?Math.round(p.completed/p.total*100):undefined},signal),qualityParts:[partId],recover:async()=>{const {fetchBytes}=await import('../../core/services/assetFiles');const {bytes}=await fetchBytes(source.src);if(await sha256Hex(bytes)!==source.hash)throw Error('原图内容已变化，不能重建缓存');const pixels=await createOffscreenRasterBackend().decode(bytes);if(base.structured?.textLayer){const {prepareStructuredTextInput}=await import('../../core/vectorRebuild/structuredText');return {...pixels,text:await prepareStructuredTextInput(pixels,source.src,base.structured.textLayer,signal,undefined,true)};}return pixels;}}).promise;
      const live=draftRef.current;if(!mounted.current||live?.source.hash!==source.hash||live.selectedCandidateId!==base.id||live.candidates.find(c=>c.id===base.id)!==base)throw Error('候选已变化，编辑未保存');
      signal.throwIfAborted();await persistStructured(commitPartRefit(base.structured!,measured.candidate,moveHistory.current),signal);
    }catch(e){moveHistory.current=before;endTask(taskId,signal,{error:errMsg(e),cancelled:isAbortError(e)});throw e;}finally{endTask(taskId,signal);if(mounted.current){setManualBusy(false);setManualPreview(null);}}
  };
  const movePart = (id:string, offset:[number,number]) => {
    if(!candidate?.structured || frozen)return;
    const before={past:[...moveHistory.current.past],future:[...moveHistory.current.future]};
    void persistStructured(commitPartMove(candidate.structured,id,offset,moveHistory.current)).catch(()=>{moveHistory.current=before;});
  };
  const editPart = (id:string,kind:'rename'|'up'|'down',name='') => {
    if(!candidate?.structured||frozen)return;
    const before={past:[...moveHistory.current.past],future:[...moveHistory.current.future]};
    try {const next=kind==='rename'?renameStructuredPart(candidate.structured,id,name,moveHistory.current):reorderStructuredPart(candidate.structured,id,kind,moveHistory.current);
      if(next!==candidate.structured)void persistStructured(next).catch(()=>{moveHistory.current=before;});
    }catch(e){moveHistory.current=before;setError(errMsg(e));}
  };
  const changeCorrections=(list:StructureCorrection[])=>{if(frozen)return;patch({structureCorrections:list});};
  const travelMove = (direction:'undo'|'redo') => {
    if(!candidate?.structured || frozen)return;
    const before={past:[...moveHistory.current.past],future:[...moveHistory.current.future]},next=travelPartMove(candidate.structured,moveHistory.current,direction);
    if(next!==candidate.structured)void persistStructured(next).catch(()=>{moveHistory.current=before;});
  };
  useEffect(()=>{
    const el=dialog.current;if(!el)return;
    const key=(event:KeyboardEvent)=>{
      if(!candidate?.structured || frozen || !(event.ctrlKey||event.metaKey) || event.altKey || event.target instanceof HTMLElement && (event.target.matches('input,textarea')||event.target.isContentEditable))return;
      if(document.querySelector('[role="alertdialog"]'))return;
      const k=event.key.toLowerCase();if(k!=='z'&&k!=='y')return;
      event.preventDefault();event.stopPropagation();travelMove(k==='y'||event.shiftKey?'redo':'undo');
    };
    el.addEventListener('keydown',key,true);return()=>el.removeEventListener('keydown',key,true);
  });
  const exportInstructions = () => void action(async()=>{
    if(!candidate?.structured)return;
    const content=structuredMarkdown(candidate.structured), name='MOMO结构化重绘-绘制说明.md';
    if(isTauri){const {save}=await import('@tauri-apps/plugin-dialog');const path=await save({defaultPath:name,filters:[{name:'Markdown 绘制说明',extensions:['md']}]});if(!path)return;const {writeFile}=await import('@tauri-apps/plugin-fs');await writeFile(path,new TextEncoder().encode(content));}
    else{const url=URL.createObjectURL(new Blob([content],{type:'text/markdown;charset=utf-8'})),link=document.createElement('a');link.href=url;link.download=name;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
    setProgress('已导出绘制说明');
  });
  const exportSvg = (outlined=false, png=false) =>
    void action(async signal => {
      if (!candidate) return;
      await drainSaves();
      const authority = authRef.current;
      if (!mounted.current || !authority || authority.selectedCandidateId !== candidate.id) return;
      const guard = async () => {
        const { requireActiveDraft } = await import('../../core/vectorRebuild/store');
        signal.throwIfAborted();
        requireActiveDraft(authority);
      };
      await guard();
      const audit = auditSvg(outlined ? candidate.outlineSvg??"" : candidate.svg);
      if (!audit.ok) throw Error(`SVG校验未通过：${audit.reason}`);
      let bytes = new TextEncoder().encode(audit.svg);
      if (png) {
        const { probeVectorAsset } = await import('../../core/vectorRebuild/store');
        const preview = await probeVectorAsset(candidate.preview, 0);
        await guard();
        if (!candidate.previewHash || preview.hash !== candidate.previewHash) throw Error('候选 PNG 校验失败，请重新重建后导出');
        bytes = new Uint8Array(preview.bytes);
      }
      const ext = png ? 'png' : 'svg';
      const name = `MOMO矢量重建-${candidate.engine}${outlined?"-文字转曲副本":""}.${ext}`;
      if (isTauri) {
        const { save: saveFile } = await import("@tauri-apps/plugin-dialog");
        const path = await saveFile({ defaultPath: name, filters: [{ name: png ? "PNG 图片" : "SVG 矢量", extensions: [ext] }] });
        if (!path) return;
        const { writeFile } = await import("@tauri-apps/plugin-fs");
        const { assertVectorExportDestination } = await import('../../core/vectorRebuild/exportGuard');
        await guard();
        assertVectorExportDestination(path, authority);
        await writeFile(path, bytes);
        if (mounted.current) setProgress(`已导出 ${ext.toUpperCase()}：${path}`);
      } else {
        await guard();
        const url = URL.createObjectURL(new Blob([bytes], { type: png ? "image/png" : "image/svg+xml" }));
        const link = document.createElement("a");
        link.href = url;
        link.download = name;
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        if (mounted.current) setProgress(`已下载 ${ext.toUpperCase()}（浏览器预览模式）`);
      }
    });

  const exportStructured = () => void action(async signal => {
    await drainSaves();const authority=authRef.current,selected=authority?.candidates.find(c=>c.id===authority.selectedCandidateId);
    if(!authority||!selected?.structured||selected.id!==candidate?.id)throw Error("候选已变化，请重新导出");
    const {exportStructuredPdf}=await import('../../core/vectorRebuild/structuredTextExport');
    const {requireActiveDraft}=await import('../../core/vectorRebuild/store');
    const result=await exportStructuredPdf(selected,async path=>{signal.throwIfAborted();requireActiveDraft(authority);if(path){const {assertVectorExportDestination}=await import('../../core/vectorRebuild/exportGuard');assertVectorExportDestination(path,authority);}});
    if(result&&mounted.current)setProgress(`已导出 PDF：${result.path}${result.warning?' · '+result.warning:''}`);
  });
  const exportSmart = (format: SmartVectorExportFormat) => void action(async signal => {
    await drainSaves(); const authority = authRef.current;
    const selected = authority?.candidates.find(c => c.id === authority.selectedCandidateId);
    if (!authority || !selected || selected.id !== candidate?.id) throw Error("候选已变化，请重新导出");
    const audit = auditSvg(selected.svg); if (!audit.ok) throw Error(audit.reason);
    const { requireActiveDraft } = await import('../../core/vectorRebuild/store');
    const path = await exportSmartVector(audit.svg, selected.width, selected.height, normalizeSmartVectorConfig(authority.config.smart), format, async path => {
      signal.throwIfAborted(); requireActiveDraft(authority);
      if (path) { const { assertVectorExportDestination } = await import('../../core/vectorRebuild/exportGuard'); assertVectorExportDestination(path, authority); }
    });
    if (path && mounted.current) setProgress(`已导出 ${format.toUpperCase()}：${path}`);
  });
  const collectSmart = () => void action(async () => {
    await drainSaves(); const authority = authRef.current;
    const selected = authority?.candidates.find(c => c.id === authority.selectedCandidateId);
    if (!authority || !selected) return;
    const { requireActiveDraft } = await import('../../core/vectorRebuild/store'); requireActiveDraft(authority);
    const audit = auditSvg(selected.svg); if (!audit.ok) throw Error(audit.reason);
    if (selected.smartReport?.productionReady === false && !window.confirm("该候选未通过旧质量门槛，仍要收入资产库吗？")) return;
    const { useAssets } = await import('../../core/stores/assetStore');
    const asset = await useAssets.getState().collect({src: svgSourceUrl(audit.svg),kind:'vector',name:'智能矢量',model:'VTracer 智能矢量',boardId:authority.boardId,nodeId:authority.nodeId,deduplicate:true});
    if (!asset) throw Error("收入资产库失败"); setProgress("已收入资产库（矢量分类）");
  });

  const discardDraft = () => {
    if (frozen) return;
    if (!confirmDiscard) {
      setConfirmDiscard(true);
      return;
    }
    setConfirmDiscard(false);
    patch({ candidates: [], selectedCandidateId: undefined, selectedObjectIds: [], execution: "idle", error: undefined });
    setProgress("已放弃当前草稿（保护框与参数保留，可重新重建）");
  };

  const toggleObject = (id: string) => {
    const cur = draftRef.current;
    if (!cur || frozen || projectiveCandidate) return;
    patch({ selectedObjectIds: cur.selectedObjectIds.includes(id) ? cur.selectedObjectIds.filter((x: string) => x !== id) : [...cur.selectedObjectIds, id] });
  };

  /* 保护框：源像素坐标；拖动以源图比例换算，松手提交（联合约束见 patchRegion） */
  const beginDraw = (e: React.PointerEvent<HTMLDivElement>) => {
    const retracing = stageTool === "retrace" && !!unifiedCandidate;
    if (e.button !== 0 || spaceHeld || frozen || (!retracing && (stageTool !== "protect" || gateConstraints))) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const r = e.currentTarget.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    const y = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
    drawStart.current = { x, y };
    setRetraceBox(null);
    setDrawRect(drawRectRef.current = { x, y, w: 0, h: 0 });
  };
  const moveDraw = (e: React.PointerEvent<HTMLDivElement>) => {
    const start = drawStart.current;
    if (!start) return;
    const r = e.currentTarget.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    const y = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
    setDrawRect(drawRectRef.current = { x: Math.min(start.x, x), y: Math.min(start.y, y), w: Math.abs(x - start.x), h: Math.abs(y - start.y) });
  };
  const endDraw = (event: React.PointerEvent<HTMLDivElement>) => {
    moveDraw(event);
    const start = drawStart.current;
    drawStart.current = null;
    const rect = drawRectRef.current;
    const retracing = stageTool === "retrace" && !!unifiedCandidate;
    if (!retracing) setDrawRect(null);
    const cur = draftRef.current;
    if (!start || !rect || !cur || !src || frozen || (!retracing && gateConstraints)) return;
    const W = src.width;
    const H = src.height;
    const x = Math.max(0, Math.min(W - 1, Math.round(rect.x * W)));
    const y = Math.max(0, Math.min(H - 1, Math.round(rect.y * H)));
    const region: VectorRebuildRegion = {
      id: uid(8),
      x,
      y,
      width: Math.max(1, Math.min(W - x, Math.round(rect.w * W))),
      height: Math.max(1, Math.min(H - y, Math.round(rect.h * H))),
    };
    if (retracing) {
      if (region.width < 16 || region.height < 16) {
        setDrawRect(null);
        setProgress("局部重描选框至少为 16×16 源像素");
      } else {
        setRetraceBox([region.x, region.y, region.width, region.height]);
      }
      return;
    }
    if (rect.w * W < 4 || rect.h * H < 4) {
      setProgress("保护框太小（至少 4×4 源像素），未保存");
      return;
    }
    patch({ protectedRegions: [...cur.protectedRegions, region] });
    setProgress(`已添加保护框 ${region.width}×${region.height}（源像素）`);
  };
  /** pointercancel / 意外中断：只丢弃拖画草稿，不提交 */
  const discardDraw = () => {
    drawStart.current = null;
    drawRectRef.current = null;
    setDrawRect(null);
    setRetraceBox(null);
  };
  const endPan = () => {
    const active = panStart.current;
    panStart.current = null;
    if (active && stageScroll.current?.hasPointerCapture(active.pointerId)) stageScroll.current.releasePointerCapture(active.pointerId);
    setPanning(false);
  };
  const chooseStageTool = (tool: StageTool) => {
    if (tool === "direct" && !candidateSupportsDirect(candidate)) return;
    if (tool === "move" && !candidateSupportsMove(candidate)) return;
    discardDraw(); endPan(); setStageTool(tool);if(tool==='direct'){setView("vector");setCorrectionTool(null);setShowAnchors(false);}
  };
  const handActive = spaceHeld || stageTool === "hand";
  /** 捕获阶段先于React Flow的document/window冒泡监听；输入和输入法保留原按键。 */
  useEffect(() => {
    const editable = (target: EventTarget | null) => target instanceof HTMLElement &&
      (!!target.closest("input, textarea, select") || target.isContentEditable);
    const down = (event: KeyboardEvent) => {
      if (document.querySelector('[role="alertdialog"]')) return;
      if (event.defaultPrevented || event.isComposing || editable(event.target) || editable(document.activeElement)) return;
      if (event.code === "Space" || event.key === " ") {
        event.preventDefault(); event.stopImmediatePropagation();
        if (!event.repeat) { discardDraw(); setSpaceHeld(true); }
        return;
      }
      if (document.querySelector(".pop-layer")) return;
      const tool = matchHotkey(event, hotkeys.vectorStageDirect??DEFAULT_HOTKEYS.vectorStageDirect) ? "direct" : matchHotkey(event, hotkeys.vectorStageSelect) ? "object" : matchHotkey(event, hotkeys.vectorStageHand) ? "hand" : matchHotkey(event, hotkeys.vectorStageMove) ? "move" : null;
      if (tool) {
        event.preventDefault(); event.stopImmediatePropagation();
        if (!event.repeat) chooseStageTool(tool);
      }
    };
    const up = (event: KeyboardEvent) => {
      if (event.code !== "Space" && event.key !== " ") return;
      if (spaceHeld) { event.preventDefault(); event.stopImmediatePropagation(); }
      setSpaceHeld(false); endPan();
    };
    const blur = () => { setSpaceHeld(false); endPan(); discardDraw(); };
    window.addEventListener("keydown", down, true);
    window.addEventListener("keyup", up, true);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keydown", down, true);
      window.removeEventListener("keyup", up, true);
      window.removeEventListener("blur", blur);
    };
  });
  /** 原生非passive监听才能可靠阻止外层滚动；倍率/滚动在同一布局提交中更新。 */
  useEffect(() => {
    const el = stageScroll.current;
    if (!el || !fit) return;
    const wheel = (event: WheelEvent) => {
      event.preventDefault(); event.stopPropagation();
      const rect = el.getBoundingClientRect();
      const next = zoomAtPoint(pendingView.current ?? { zoom: zoomRef.current, scrollLeft: el.scrollLeft, scrollTop: el.scrollTop },
        { x: event.clientX - rect.left - el.clientLeft, y: event.clientY - rect.top - el.clientTop },
        { width: fit.w, height: fit.h }, { width: el.clientWidth, height: el.clientHeight },
        wheelZoom(zoomRef.current, event.deltaY, event.deltaMode, el.clientHeight));
      // 上下限无倍率变化时没有布局提交，不能留下会覆盖后续抓手平移的旧滚动位置。
      if (next.zoom === zoomRef.current) return;
      zoomRef.current = next.zoom;
      pendingView.current = next;
      setZoom(next.zoom);
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, [!!draft, fit]);
  useLayoutEffect(() => {
    zoomRef.current = zoom;
    const next = pendingView.current, el = stageScroll.current;
    if (el && next) { el.scrollLeft = next.scrollLeft; el.scrollTop = next.scrollTop; }
    pendingView.current = null;
  }, [zoom]);
  const locatePart=(id:string)=>{
    const el=stageScroll.current,p=candidate?.structured?.parts.find(p=>p.id===id);
    if(!el||!p||!fit||!src)return;
    const [x0,y0,x1,y1]=partBounds(p),offset=candidate!.structured!.offsets[id]??[0,0];
    const nextZoom=Math.max(STAGE_MIN_ZOOM,Math.min(STAGE_MAX_ZOOM,el.clientWidth/(Math.max(1,x1-x0)*1.3)*src.width/fit.w,el.clientHeight/(Math.max(1,y1-y0)*1.3)*src.height/fit.h));
    const w=fit.w*nextZoom,h=fit.h*nextZoom;
    const scrollLeft=Math.max(0,Math.max(8,(el.clientWidth-w)/2)+((x0+x1)/2+offset[0])/src.width*w-el.clientWidth/2);
    const scrollTop=Math.max(0,Math.max(8,(el.clientHeight-h)/2)+((y0+y1)/2+offset[1])/src.height*h-el.clientHeight/2);
    if(Math.abs(nextZoom-zoomRef.current)<1e-9){el.scrollLeft=scrollLeft;el.scrollTop=scrollTop;return;}
    pendingView.current={zoom:nextZoom,scrollLeft,scrollTop};zoomRef.current=nextZoom;setZoom(nextZoom);
  };
  useEffect(()=>{if(selectedPart&&showAnchors&&!correctionTool)locatePart(selectedPart);},[selectedPart,showAnchors,candidate?.id,fit]);
  const buttonZoom = (factor?: number) => {
    pendingView.current = null;
    setZoom(z => Math.min(STAGE_MAX_ZOOM, Math.max(STAGE_MIN_ZOOM, factor ? z * factor : 1)));
    if (!factor && stageScroll.current) stageScroll.current.scrollTo(0, 0);
  };
  /** 对象命中可用性：无路径 / 无填充且无描边几何 → 不可选并给原因 */
  const objectUnavailableReason = (o: UiRebuildObject): string | null => {
    if (!o.path) return "缺路径数据：缺少几何/usvg 规范化";
    const hasFill = !!o.fill && o.fill !== "none";
    const hasStroke = !!o.stroke && o.stroke !== "none" && (o.strokeWidth ?? 0) > 0;
    if (!hasFill && !hasStroke) return "无填充与描边几何，不可命中";
    if (hasStroke && o.strokeLinejoin === "miter-clip"
      && (typeof CSS === "undefined" || typeof CSS.supports !== "function" || !CSS.supports("stroke-linejoin", "miter-clip"))) {
      return "当前渲染器不支持miter-clip，无法精确命中";
    }
    return null;
  };

  /** 共享锚点来自权威文档：交点去重 + 每条边内部的段端点；闭合边不重复首尾。
   * 无权威文档时仅报告路径指令数，不将SVG命令数伪装为锚点数。 */
  const docStats = useMemo(() => {
    const doc = candidate?.document as { faces?: unknown; edges?: unknown } | undefined;
    const faces = doc && Array.isArray(doc.faces) ? doc.faces.length : null;
    const edges = doc && Array.isArray(doc.edges) ? doc.edges.length : null;
    const withPath = (candidate?.objects ?? []).filter((o) => o.path);
    const commands = withPath.reduce((sum, o) => sum + (o.path!.match(/[MLHVCSQTAZmlhvcsqtaz]/g)?.length ?? 0), 0);
    const nodes = new Set<number>();
    let interior = 0;
    let cubics = 0;
    let authoritative = !!doc && Array.isArray(doc.edges);
    if (Array.isArray(doc?.edges)) for (const raw of doc.edges) {
      const edge = raw as { startNode?: number; endNode?: number; fit?: { segments?: Array<{ kind?: string }> } } | null;
      if (!edge || !Number.isSafeInteger(edge.startNode) || !Number.isSafeInteger(edge.endNode) || !Array.isArray(edge.fit?.segments) || !edge.fit.segments.length || edge.fit.segments.some((s) => !s || !["line", "cubic"].includes(s.kind ?? ""))) {
        authoritative = false;
        break;
      }
      nodes.add(edge.startNode!); nodes.add(edge.endNode!);
      interior += edge.fit.segments.length - 1;
      cubics += edge.fit.segments.filter((s) => s.kind === "cubic").length;
    }
    return { paths: withPath.length, commands, anchors: authoritative ? nodes.size + interior : null, cubics: authoritative ? cubics : null, faces, edges, truncated: !!candidate?.objectsTruncated };
  }, [candidate]);

  const applyTitle = failBlock
    ? "质量不达标（FAIL）：不能应用。请调整参数整图重算，或导出待调整稿人工处理"
    : !candidate
      ? "先完成一次重建并选中候选"
      : running
        ? "重建进行中"
        : partTarget ? "应用到拆件草稿，保持原位图" : "把选中的 SVG 作为节点主图（可撤销）";
  const layoutActionTitle = "QA 布局装载只读：真实重建/取消/应用/导出需核心与真实节点";
  const boxW = fit ? fit.w * zoom : undefined;
  const boxH = fit ? fit.h * zoom : undefined;
  // 首次切换render也必须按身份过滤旧结果，不能等effect清空后才撤下旧候选。
  const currentPreview = previewState.key === previewKey ? previewState : undefined;
  const currentVectorPreview = vectorPreviewState.key === vectorKey ? vectorPreviewState : undefined;
  const previewError = isReferenceView ? currentPreview?.error ?? "" : showVector ? currentVectorPreview?.error ?? "" : "";
  const previewLoading = isReferenceView ? readPreview && (!currentPreview || currentPreview.loading) : showVector && !!candidate && !currentVectorPreview;
  const previewSrc = !previewError ? isReferenceView ? visibleReference && (readPreview ? currentPreview?.url : previewRaw) : showVector ? highlightUrl ?? currentVectorPreview?.url : undefined : undefined;
  const onVectorDecodeError = (failedURL: string) => {
    const currentDraft = draftRef.current, current = currentDraft?.candidates.find(c => c.id === currentDraft.selectedCandidateId);
    if (currentDraft?.id !== vectorKey.draftId || currentDraft?.source !== vectorKey.source || current !== vectorKey.candidate || current?.svg !== vectorKey.svg) return;
    setVectorPreviewState(state => state.key === vectorKey && state.url === failedURL ? { key: vectorKey, error: "矢量SVG预览解码失败，未用PNG代替；原图与候选副本保留" } : state);
  };
  const onPreviewDecodeError = () => {
    if (isReferenceView) {
      const currentDraft = draftRef.current;
      const current = currentDraft ? selectVectorReviewReference(currentDraft, view === "independent-reference").reference : undefined;
      if (current?.id !== previewId || current?.src !== previewRaw || current?.hash !== previewHash) return;
      setPreviewState({ key: previewKey, loading: false, error: "高清参考预览解码失败，原图和旧候选已保留" });
      return;
    }
    const current = draftRef.current?.candidates.find(c => c.id === draftRef.current?.selectedCandidateId);
    if (current?.id !== candidate?.id || current?.preview !== previewRaw || current?.previewHash !== candidate?.previewHash) return;
    setPreviewState({ key: previewKey, loading: false, error: "候选预览解码失败：文件可能损坏或格式不受支持（原图与草稿不受影响）" });
  };

  /** 质量问题定位：bounds 裁限到源图后显示定位框并滚动到可见；objectId 可选联动选中对应路径（不改参数） */
  const locateIssue = (issue: VectorRebuildIssue) => {
    if (projectiveCandidate) return;
    if (!src) return;
    if (issue.objectId && objects.some((o: UiRebuildObject) => o.id === issue.objectId)) patch({ selectedObjectIds: [issue.objectId] });
    if (!issue.bounds || !Object.values(issue.bounds).every(Number.isFinite)) return;
    const x = Math.max(0, Math.min(src.width - 1, Math.round(issue.bounds.x)));
    const y = Math.max(0, Math.min(src.height - 1, Math.round(issue.bounds.y)));
    const box = {
      x,
      y,
      width: Math.max(1, Math.min(src.width - x, Math.round(issue.bounds.width))),
      height: Math.max(1, Math.min(src.height - y, Math.round(issue.bounds.height))),
    };
    setLocateBox(box);
    requestAnimationFrame(() => {
      const el = stageScroll.current;
      if (!el || !boxW || !boxH) return;
      el.scrollTo({
        left: ((box.x + box.width / 2) / src.width) * boxW - el.clientWidth / 2,
        top: ((box.y + box.height / 2) / src.height) * boxH - el.clientHeight / 2,
        behavior: "smooth",
      });
    });
  };
  const runFromPanel = () => {
    const current = draftRef.current;
    if (current?.config.engine === 'smart-vector' && !current.config.smart?.simpleColors)
      patch({config:{...current.config,smartBaseline:undefined,smart:normalizeSmartVectorConfig({...current.config.smart,simpleColors:true})}});
    void runAll(false);
  };
  const chooseEngine = (v: string) => {
                        // portal菜单不继承fieldset；用当前草稿再挡住运行期间的迟到选择。
                        const current = draftRef.current;
                        if (!current || current.execution === "running") return;
                        discardDraw(); setStageTool("object");
                         if (!ENGINE_OPTIONS.some(option => option.value === v)) return;
                         patch({ config: { ...current.config, engine: v as VectorRebuildEngine, ...(v === 'smart-vector' ? {smartBaseline:undefined,smart:normalizeSmartVectorConfig({...current.config.smart,simpleColors:true})} : {}), tolerance: v === "structured-redraw" ? 1 : 2 } });
    setProfessionalMode(false); setActiveStep(v === "smart-vector" ? 3 : 2);
  };
  useEffect(() => {
    if (!running) return;
    setActiveStep(3);
    const frame = requestAnimationFrame(() => Array.from(dialog.current?.querySelectorAll<HTMLButtonElement>('[data-vr-running] button:not(:disabled)') ?? []).find(button => button.getClientRects().length)?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(frame);
  }, [running]);
  const professionalAvailable = showProfessional || !!draft?.referenceRedrawEditor || !!draft?.candidates.some(c => c.referenceRedraw);
  const missingError = draft?.execution === "failed" && !error.trim() && !draft.error?.trim();
  const displayError = error.trim() ? error : draft?.error?.trim() ? draft.error : missingError ? "重建失败（未记录原因），请重试" : "";
  const errorDetails = missingError ? "这次失败没有保存错误原文，可能来自旧版本或中途中断。请重试；如再失败，详情会显示完整原因。" : displayError;
  const headerStatus = displayError || draft?.execution === "failed" ? "失败" : running ? "生成中" : draft?.attachment === "applied" ? "已应用" : candidate ? candidate.structured ? "待复核" : "待检查" : "就绪";
  const stepHeader = (number: number, title: string, summary: string) => <summary onClick={event => { event.preventDefault(); setActiveStep(activeStep === number ? 0 : number); }}>
    <span className={`vr-step-number ${activeStep > number ? "complete" : ""}`}>{activeStep > number ? "✓" : ["①", "②", "③"][number - 1]}</span>
    <strong>{title}</strong>{number === 2 && candidate ? <InfoTip label="当前候选与下次设置">当前预览：{engineLabel(candidate.engine)}；本区选择用于下一次重建，切换不会自动运行。</InfoTip> : null}<span className="vr-step-summary">{summary}</span><span className="vr-chevron">{activeStep === number ? "⌃" : "⌄"}</span>
  </summary>;

  return (
    <div className="le-overlay" onPointerDown={e=>{if(e.target===e.currentTarget)closePanel();}}>
      <section ref={dialog} className="vr-dialog nodrag nopan" role="dialog" aria-modal="true" aria-label="矢量重建">
        <header className="vr-head">
          <h2>
            <IcVector size={18} /> 矢量重建
          </h2>
          <span className="vr-head-meta">{src ? `${src.width}×${src.height}` : "读取原图…"}</span>
          <InfoTip label="任务状态详情" trigger={<span className={`vr-badge ${running ? "run" : displayError ? "warn" : ""}`} data-vr-status="true">{headerStatus}</span>}>
            {draft ? `修订 ${src?.revision} · ${EXEC_LABELS[draft.execution]} · ${draft.attachment === "stale" ? "来源已变化" : "草稿保留"}` : "正在载入草稿"}{layoutOnly ? " · QA 布局装载（只读）" : ""}
          </InfoTip>
          <button
            className="icon-btn"
            aria-label="关闭矢量重建"
            title={running ? "关闭面板，任务在后台继续，草稿保留" : "关闭，草稿保留"}
            onClick={closePanel}
          >
            <IcClose />
          </button>
        </header>

        {!draft ? (
          <div className="vr-loading">
            {error ? (
              <>
                <ErrorNotice className="dialog-error" message={vectorRebuildErrorSummary(error)} onClose={() => setError("")} />
                <details className="vr-load-error"><summary>详情</summary><pre>{error}</pre></details>
                <button className="btn" onClick={() => setRetryTick((v) => v + 1)}>
                  重试
                </button>
              </>
            ) : (
              "正在读取原图与草稿…"
            )}
          </div>
        ) : (
          <>
            <div className="vr-body">
              <section className="vr-preview">
                <div className="vr-toolbar">
                  {candidate?.structured ? <><button className={showAnchors?'btn sm on':'btn sm'} aria-pressed={showAnchors} onClick={()=>setShowAnchors(!showAnchors)}>显示锚点</button><button className="btn sm" aria-label="撤销部件调整" disabled={frozen||!moveHistory.current.past.length} onClick={()=>travelMove('undo')}><IcUndo size={14}/></button><button className="btn sm" aria-label="重做部件调整" disabled={frozen||!moveHistory.current.future.length} onClick={()=>travelMove('redo')}><IcRedo size={14}/></button></> : null}
                  <span className="vr-seg vr-stage-tools" role="group" aria-label="预览工具">
                    <button aria-label="移动工具" title={candidate?.structured ? "拖动部件移动；Ctrl+Z撤销，Ctrl+Y重做" : `移动工具（${hotkeys.vectorStageMove.toUpperCase() || "未绑定"}）：旧引擎已下线，共边编辑不可用` } disabled={!candidateSupportsMove(candidate)} aria-pressed={stageTool === "move"} onClick={() => chooseStageTool("move")}><IcMove size={16} /></button>
                    <button aria-label="选择工具" title={`选择工具（${hotkeys.vectorStageSelect.split("+").map(k => k.length === 1 ? k.toUpperCase() : k[0].toUpperCase() + k.slice(1)).join("+") || "未绑定"}）`} className={stageTool === "object" ? "on" : ""} aria-pressed={stageTool === "object"} onClick={() => chooseStageTool("object")}><IcCursor size={16} /></button>
                    <button aria-label="直接选择工具" title={candidateSupportsDirect(candidate)?`直接选择（${(hotkeys.vectorStageDirect??DEFAULT_HOTKEYS.vectorStageDirect).toUpperCase()}）；Shift多选/约束，Alt断开手柄，双击加点`:"仅结构化重绘候选支持直接选择锚点"} disabled={!candidateSupportsDirect(candidate)||frozen||layoutOnly} className={stageTool==='direct'?'on':''} aria-pressed={stageTool==='direct'} onClick={()=>chooseStageTool('direct')}><IcDirectSelect size={16}/></button>
                    <InfoTip label="直接选择说明">黑剪影与白面是两条独立路径，编辑一条不会带动另一条。Shift 点击或框选多个锚点；方向键每次 0.1 源像素，Shift 为 1。右键或可配置快捷键切换转角/平滑。</InfoTip>
                    <button aria-label="抓手工具" title={`抓手工具（${hotkeys.vectorStageHand.split("+").map(k => k.length === 1 ? k.toUpperCase() : k[0].toUpperCase() + k.slice(1)).join("+") || "未绑定"}）；按住空格临时抓手`} className={stageTool === "hand" ? "on" : ""} aria-pressed={stageTool === "hand"} onClick={() => chooseStageTool("hand")}><IcHand size={16} /></button>
                  </span>
                  <span className="vr-seg" role="group" aria-label="预览视图">
                    {([["source", "原图"], ["vector", "矢量"], ["overlay", "叠加"], ...(selectVectorReviewReference(draft).reference ? [["reference", "高清参考"] as const] : [])] as const).map(([v, lab]) => (
                      <button key={v} className={view === v || (v === "reference" && view === "independent-reference" && !candidate?.referenceInput) ? "on" : ""} disabled={v === "reference" ? !selectVectorReviewReference(draft).reference : !candidate && v !== "source"} onClick={() => { setView(v); if (v === "reference") setStageTool("object"); }}>
                        {lab}
                      </button>
                    ))}
                  </span>
                  <span className="vr-seg" role="group" aria-label="预览底色">
                    {([["checker", "棋盘"], ["white", "白"], ["black", "黑"]] as const).map(([v, lab]) => (
                      <button key={v} aria-label={lab === "棋盘" ? "棋盘底" : lab === "白" ? "白底" : "黑底"} className={background === v ? "on" : ""} onClick={() => setBackground(v)}>
                        {lab}
                      </button>
                    ))}
                  </span>
                  <button className="btn sm" aria-label="缩小" title="缩小（滚轮亦可）" onClick={() => buttonZoom(1 / 1.1)}>
                    −
                  </button>
                  <button className="btn sm" aria-label="适应窗口" title="适应窗口（100%）" onClick={() => buttonZoom()}>
                    {Math.round(zoom * 100)}%
                  </button>
                  <button className="btn sm" aria-label="放大" title="放大（滚轮亦可）" onClick={() => buttonZoom(1.1)}>
                    ＋
                  </button>
                </div>
                  {view === "overlay" ? (
                    <label className="vr-opacity" data-vr-opacity="true" title="叠加模式下矢量层不透明度">
                      叠加透明度
                      <input style={{backgroundSize: `${Math.max(0, Math.min(100, (Number(Math.round(overlayOpacity * 100)) - Number(0)) / (Number(100) - Number(0) || 1) * 100))}% var(--sp-1), 100% var(--sp-1)`}} type="range" className="range" min={0} max={100} step={5} value={Math.round(overlayOpacity * 100)} onChange={(e) => setOverlayOpacity(Number(e.target.value) / 100)} />
                      {Math.round(overlayOpacity * 100)}%
                    </label>
                  ) : null}

                {stageTool==='direct'?<label className="vr-hidden-toggle"><input type="checkbox" checked={showHiddenCompletion} disabled={frozen} onChange={e=>setShowHiddenCompletion(e.target.checked)}/>显示隐藏补全</label>:null}
                <div ref={stageScroll} className={`vr-stage ${background}`} data-vr-hand={handActive || undefined} style={{ cursor: handActive ? panning ? "grabbing" : "grab" : undefined }}
                  onPointerDownCapture={event => {
                    if (!handActive || event.button !== 0) return;
                    event.preventDefault(); event.stopPropagation(); discardDraw();
                    const el = event.currentTarget;
                    panStart.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, left: el.scrollLeft, top: el.scrollTop };
                    el.setPointerCapture(event.pointerId); setPanning(true);
                  }}
                  onPointerMove={event => {
                    const start = panStart.current;
                    if (!start || start.pointerId !== event.pointerId) return;
                    event.preventDefault(); event.stopPropagation();
                    event.currentTarget.scrollLeft = start.left - (event.clientX - start.x);
                    event.currentTarget.scrollTop = start.top - (event.clientY - start.y);
                  }}
                  onPointerUp={endPan} onPointerCancel={endPan} onLostPointerCapture={endPan} onDragStart={event => event.preventDefault()}
                >
                  <div className="vr-stage-center">
                    {fit && src?.src ? (
                      <div className="vr-stage-box" style={{ width: boxW, height: boxH }} data-vr-stage-box="true">
                        {view !== "vector" && !isReferenceView ? <img src={src.src} alt="原图" draggable={false} /> : null}
                        {view !== "source" && (isReferenceView ? visibleReference : !candidate?.structured && candidate) ? (
                          previewSrc ? (
                            <img key={isReferenceView ? previewKey : previewSrc} src={previewSrc} alt={isReferenceView ? "独立高清参考，待复核" : "矢量候选预览"} data-vr-reference-kind={isReferenceView ? referenceSelection?.kind : undefined} data-vr-vector-format={!isReferenceView ? "svg" : undefined} draggable={false} style={{ opacity: view === "overlay" ? overlayOpacity : 1 }} onError={event => isReferenceView ? onPreviewDecodeError() : onVectorDecodeError(event.currentTarget.getAttribute("src") ?? "")} />
                          ) : null
                        ) : null}
                        {previewLoading ? (
                          <span className="vr-badge" data-vr-preview-loading="true" style={{ position: "absolute", left: 8, top: 8, zIndex: 3, background: "var(--panel-solid)", color: "var(--text-3)" }}>
                            {isReferenceView ? "参考" : "候选"}预览读取中…
                          </span>
                        ) : null}
                        {previewError ? (
                          <p className="vr-warn" role="alert" data-vr-preview-error="true" style={{ position: "absolute", left: 8, top: 8, right: 8, zIndex: 3, margin: 0, background: "var(--panel-solid)" }}>
                            {previewError}
                          </p>
                        ) : null}
                        {/* 对象几何命中层：受控逐属性渲染（d/fill/fillRule/transform/stroke/strokeWidth/opacity），
                            按真实填充/描边几何命中，无 spread、不挂载未知 SVG DOM */}
                        {candidate?.structured && !isReferenceView && showVector ? <VectorStructuredStage value={structuredShown!} colors={highlightColors} width={candidate.width} height={candidate.height} selected={stageTool==="direct"?null:selectedPart} hidden={hiddenParts} anchors={showAnchors&&stageTool!=='direct'} interactive={!handActive&&!frozen&&!correctionTool&&stageTool!=='protect'&&stageTool!=='direct'} move={stageTool==='move'} screenWidth={boxW ?? 1} opacity={view==='overlay'?overlayOpacity:1} onSelect={setSelectedPart} onMove={movePart}/> : null}
                        {candidate?.structured&&!isReferenceView&&showVector&&stageTool==='direct'?<VectorDirectSelection key={candidate.id} value={candidate.structured} width={candidate.width} height={candidate.height} screenWidth={boxW??1} active={!handActive} disabled={running||moveBusy||manualBusy||refitBusy||layoutOnly} hidden={hiddenParts} showHidden={showHiddenCompletion} toggleKey={hotkeys.vectorAnchorToggle??DEFAULT_HOTKEYS.vectorAnchorToggle} onSelect={setSelectedPart} onPreview={setManualPreview} onCommit={commitManual} onError={setError}/>:null}
                        {candidate?.structured&&(correctionTool||correctionGesture)?<VectorCorrectionStage tool={frozen?null:correctionTool} gesture={correctionGesture} width={candidate.width} height={candidate.height} screenWidth={boxW??1} onGesture={setCorrectionGesture} onError={setError}/>:null}
                        {!candidate?.structured && !projectiveCandidate && !isReferenceView && viewBox && candidate ? (
                          <svg
                            className="vr-hit"
                            viewBox={`${viewBox.x} ${viewBox.y} ${viewBox.w} ${viewBox.h}`}
                            preserveAspectRatio="none"
                            style={{ pointerEvents: "none" }}
                          >
                            {objects.map((o: UiRebuildObject) => {
                              if (!o.path) return null;
                              const unavailable = objectUnavailableReason(o);
                              if (unavailable) return null;
                              const hasFill = !!o.fill && o.fill !== "none";
                              const hasStroke = !!o.stroke && o.stroke !== "none" && (o.strokeWidth ?? 0) > 0;
                              const on = selectedIds.includes(o.id);
                              return (
                                <path
                                  key={o.id}
                                  d={o.path}
                                  transform={o.transform}
                                  fillRule={o.fillRule === "evenodd" ? "evenodd" : "nonzero"}
                                  opacity={o.opacity}
                                  fill={hasFill ? "transparent" : "none"}
                                  stroke={hasStroke || on ? (on ? "var(--accent)" : "transparent") : "none"}
                                  strokeWidth={hasStroke ? (o.strokeWidth ?? 1) : on ? 1.5 : 0}
                                  strokeLinecap={o.strokeLinecap}
                                  // React类型暂缺SVG2的miter-clip；仅透传已验证的严格枚举字面值。
                                  strokeLinejoin={o.strokeLinejoin as SVGAttributes<SVGPathElement>["strokeLinejoin"]}
                                  vectorEffect={hasStroke ? undefined : "non-scaling-stroke"}
                                  className="vr-hit-path"
                                  style={{ pointerEvents: hasFill && hasStroke ? "painted" : hasFill ? "fill" : "stroke" }}
                                  onClick={() => { if (!handActive && stageTool === "object") toggleObject(o.id); }}
                                >
                                  <title>{`选择对象：${o.tag}${o.fill && o.fill !== "none" ? `（${o.fill}）` : ""}`}</title>
                                </path>
                              );
                            })}
                          </svg>
                        ) : null}
                        {/* 保护框层：源像素坐标按源宽高换算为百分比 */}
                        {draft.protectedRegions.map((r: VectorRebuildRegion) =>
                          src ? (
                            <div
                              key={r.id}
                              className="vr-region"
                              title={`保护框（源像素）：X ${r.x} · Y ${r.y} · 宽 ${r.width} · 高 ${r.height}`}
                              style={{
                                left: `${(r.x / src.width) * 100}%`,
                                top: `${(r.y / src.height) * 100}%`,
                                width: `${(r.width / src.width) * 100}%`,
                                height: `${(r.height / src.height) * 100}%`,
                              }}
                            />
                          ) : null,
                        )}
                        {drawRect ? (
                          <div
                            className="vr-region draw"
                            style={{ left: `${drawRect.x * 100}%`, top: `${drawRect.y * 100}%`, width: `${drawRect.w * 100}%`, height: `${drawRect.h * 100}%` }}
                          />
                        ) : null}
                        {locateBox && src ? (
                          <div
                            className="vr-issue-box"
                            data-vr-issue-box="true"
                            title={`质量问题范围（源像素）：${locateBox.x},${locateBox.y} · ${locateBox.width}×${locateBox.height}`}
                            style={{
                              left: `${(locateBox.x / src.width) * 100}%`,
                              top: `${(locateBox.y / src.height) * 100}%`,
                              width: `${(locateBox.width / src.width) * 100}%`,
                              height: `${(locateBox.height / src.height) * 100}%`,
                            }}
                          />
                        ) : null}
                        {!isReferenceView && !handActive && !frozen && (stageTool === "retrace" || stageTool === "protect" && !gateConstraints) ? (
                          <div className="vr-protect-capture" data-vr-capture="true" onPointerDown={beginDraw} onPointerMove={moveDraw} onPointerUp={endDraw} onPointerCancel={discardDraw} />
                        ) : null}
                        {stageTool === "retrace" && retraceBox && !frozen ? <div className="vr-tool-row" style={{ position: "absolute", zIndex: 4, bottom: 8, left: 8, flexWrap: "wrap", background: "var(--panel-solid)", padding: 6, borderRadius: 6 }}>
                          <PopSelect title="局部重描引擎" value={retraceBackend} triggerIcon options={[
                            { value: "inkvec", label: "Inkvec", icon: <IcVector size={14} />, disabled: !isTauri },
                            { value: "potrace", label: "Potrace", icon: <IcVector size={14} />, disabled: !isTauri },
                            { value: "unlimited-svg", label: "Unlimited-SVG", icon: <IcVector size={14} /> },
                            { value: "llm-svg", label: "AI 语义补画", icon: <IcVector size={14} /> },
                          ]} onChange={value => setRetraceBackend(value as RetraceBackend)} />
                          <button className="btn sm primary" disabled={layoutOnly || (!isTauri && retraceBackend !== "unlimited-svg" && retraceBackend !== "llm-svg")} onClick={confirmLocalRetrace}>确认重描</button>
                          <button className="btn sm" onClick={() => { discardDraw(); setStageTool("object"); }}>取消框选</button>
                        </div> : null}
                      </div>
                    ) : (
                      <div className="vr-empty">此节点没有可用的已确认图片</div>
                    )}
                  </div>
                </div>
                <div className="vr-preview-caption">
                  <span>{isReferenceView ? "高清参考 · 待复核" : view === "source" ? "原图" : view === "vector" ? "矢量候选" : "原图与矢量叠加"}{summaryReference ? ` · 参考 ${summaryReference.width}×${summaryReference.height}` : ""}</span>
                  <span>滚轮缩放 · 按住空格拖动画面</span>
                  <InfoTip label="预览与参考说明">
                    {frozen ? "重建进行中：输入已冻结；可取消或关闭，草稿保留。" : stageTool === "retrace" ? "在原图上拖动框选要重描的区域（至少 16×16 源像素）。" : stageTool === "protect" ? "在图上拖动绘制保护框；数值在更多设置中调整。" : handActive ? "拖动画面平移；不会选中对象。" : "直接点击形状按实际填充、孔洞和描边选择对象。"}
                    {summaryReference ? `参考 ${summaryReference.width}×${summaryReference.height} · ${summaryReference.schemaVersion === 2 ? "原图参考·未经增强" : summaryReference.dejpeg.observedSuccess ? "已收到去压缩完成事件" : "去压缩未确认"}；内容与结构待复核，原图保留。` : ""}
                    {isReferenceView && visibleReference ? <span data-vr-reference-caption="true">{referenceSelection?.kind === "candidate" ? `所选候选冻结输入：${visibleReference.id} · ${visibleReference.width}×${visibleReference.height}。新参考不会替换此历史输入。` : referenceSelection?.candidateHasNoReference ? "所选候选未使用高清参考；当前显示独立参考，并非该候选输入。" : "当前显示最新独立参考；内容和结构待人工复核。"}</span> : null}
                  </InfoTip>
                </div>
              </section>

              <aside className="vr-controls">
                <details className="vr-step" data-vr-step="1" open={!professionalMode && activeStep === 1} hidden={professionalMode}>
                  {stepHeader(1, "选择模式", engineLabel(draft.config.engine))}
                  <div className="vr-step-content"><div className="vr-mode-list" role="radiogroup" aria-label="重建模式">
                    {ENGINE_OPTIONS.map((option, index) => <div key={option.value} className={`vr-mode-card ${draft.config.engine === option.value ? "selected" : ""}`} style={index >= 2 ? { position: "relative", paddingTop: 20 } : undefined}>
                      <button type="button" role="radio" aria-checked={draft.config.engine === option.value} data-vr-engine={option.value} disabled={frozen} onClick={() => chooseEngine(option.value)}>
                        <span className="vr-mode-mark"><IcVector size={17} /></span><span><strong>{option.label}{index === 0 || option.value === "fine-vector" ? <small>推荐</small> : null}</strong><span>{MODE_DESCRIPTIONS[index] ?? option.desc}</span></span><span className="vr-radio-dot" />
                      </button><InfoTip label={`${option.label}说明`}>{option.desc}。严格保真尚未验收；执行完成不等于质量合格，请结合质量报告和原图复核。</InfoTip>
                      {option.value === "fine-vector" && <ExternalDepBadge kind="external-tool" corner
                        status={fineStatus?.[normalizeFineVectorConfig(draft.config.fine).backend]?.available ? "ready" : "missing"} detail={fineStatus?.message} />}
                      {option.value === "unlimited-svg" && <ExternalDepBadge kind="comfyui" corner
                        status={unlimitedStatus?.ready ? "ready" : unlimitedStatus && !unlimitedStatus.online ? "stopped" : "missing"} detail={unlimitedStatus?.message} />}
                    </div>)}
                    {professionalAvailable ? <div className="vr-mode-card"><button type="button" role="radio" aria-checked={false} data-vr-mode="professional" disabled={frozen} onClick={() => setProfessionalMode(true)}><span className="vr-mode-mark"><IcVector size={17} /></span><span><strong>照片精准重绘<small>专业</small></strong><span>用母版与对应点逐面校准</span></span><span className="vr-radio-dot" /></button><InfoTip label="专业模式说明">参考图精准重绘（候选）：本地母版、逐面测点和严格投影校准；需要人工提供可核验的对应关系。</InfoTip></div> : <button className="vr-text-button vr-professional-link" data-vr-show-professional="true" onClick={() => setShowProfessional(true)}>专业模式 ▸</button>}
                  </div><button className="btn vr-next" onClick={() => setActiveStep(draft.config.engine === "smart-vector" || engine === "source-svg" ? 3 : 2)}>下一步 →</button></div>
                </details>
                <details className="vr-step" data-vr-step="2" open={!professionalMode && activeStep === 2} hidden={professionalMode || draft.config.engine === "smart-vector" || engine === "source-svg"}>
                  {stepHeader(2, "关键设置", "按模式调整")}
                  <div className="vr-step-content"><fieldset disabled={frozen && !((advancedTrace || engine === "llm-svg") && textBusy)}>
                    {draft.config.engine === 'structured-redraw' && <><label>输出背景<PopSelect title="输出背景" disabled={frozen} value={draft.config.outputBackground === undefined || draft.config.outputBackground === "preserve" ? "preserve" : draft.config.outputBackground === "#ffffff" ? "#ffffff" : "custom"} triggerIcon options={[
                      { value: "preserve", label: "保持原图：透明处透明", icon: <IcVector size={14} /> },
                      { value: "#ffffff", label: "填充白色", icon: <IcVector size={14} /> },
                      { value: "custom", label: "指定颜色", icon: <IcVector size={14} /> },
                    ]} onChange={value => patch({ config: { ...draft.config, outputBackground: value === "custom" ? "#000000" : value } })} /></label>
                    {draft.config.outputBackground && !["preserve", "#ffffff"].includes(draft.config.outputBackground) ? <label>背景颜色<input aria-label="输出背景颜色" type="color" value={draft.config.outputBackground} disabled={frozen} onChange={event => patch({ config: { ...draft.config, outputBackground: event.target.value } })} /></label> : null}</>}
                    {draft.config.engine === 'structured-redraw' ? <div className="vr-key-settings"><label>细节</label><div className="vr-seg" role="group" aria-label="结构化细节">{[['精细',0.5],['标准',1],['简洁',1.5]].map(([name,value])=><button key={name} type="button" aria-pressed={draft.config.tolerance===value} className={draft.config.tolerance===value?'on':''} onClick={()=>patch({config:{...draft.config,tolerance:Number(value)}})}>{name}</button>)}</div><div className="vr-setting-row" data-vr-structured-colors><label>颜色数<InfoTip>自动选择主色；固定数量适合限制色盘。</InfoTip><PopSelect title="颜色数" value={String(draft.config.colorCount??'auto')} triggerIcon options={['auto',2,3,4,6,8,12,16,24,32].map(n=>({value:String(n),label:n==='auto'?'自动':String(n),icon:<IcVector size={14}/>}))} onChange={v=>{const config={...draft.config};if(v==='auto')delete config.colorCount;else config.colorCount=Number(v);patch({config});}}/></label><label>渐变<InfoTip>自动按边缘分区，保留平滑渐变。</InfoTip><PopSelect title="渐变" value={draft.config.gradient??'off'} triggerIcon options={[{value:'auto',label:'自动',icon:<IcVector size={14}/>},{value:'off',label:'关闭',icon:<IcVector size={14}/>}]} onChange={v=>patch({config:{...draft.config,gradient:v as 'auto'|'off'}})}/></label><label>文字孔洞<InfoTip>叠放让文字孔洞露出底色，减少碎片和接缝。</InfoTip><PopSelect title="文字孔洞" value={draft.config.layering??'cutout'} triggerIcon options={[{value:'stacked',label:'叠放',icon:<IcVector size={14}/>},{value:'cutout',label:'挖空',icon:<IcVector size={14}/>}]} onChange={v=>patch({config:{...draft.config,layering:v as 'stacked'|'cutout'}})}/></label></div><VectorStructuredText key={draft.source.hash} source={draft.source} config={draft.config} disabled={frozen} onBusy={setTextBusy} onAction={action} onChange={settings=>patch({config:{...draft.config,...settings}})}/><VectorStructureOptimizeSetting value={draft.config.structureOptimize??'auto'} disabled={frozen} onChange={structureOptimize=>patch({config:{...draft.config,structureOptimize}})}/><VectorStructuredDevice value={draft.config.computeDevice??'auto'} disabled={frozen} onChange={computeDevice=>patch({config:{...draft.config,computeDevice}})}/><VectorPartsStatus onRefresh={()=>runAll(false,false,false,undefined,undefined,true)} config={draft.config} onChange={value=>patch({config:{...draft.config,...value}})} disabled={frozen} onOpenSettings={async()=>{try{await drainSaves();if(mounted.current){closePanel();openVectorPartsSettings();}}catch(e){setError(errMsg(e));}}}/></div> : null}
                    {activeStep === 2 && !professionalMode && engine === "fine-vector" && <VectorFineControls
                      value={normalizeFineVectorConfig(draft.config.fine)} disabled={frozen} toolStatus={fineStatus} probing={probing}
                      onProbe={() => setProbeRevision(v => v + 1)}
                      onChange={fine => patch({ config: { ...draft.config, fine: normalizeFineVectorConfig({ ...draft.config.fine, ...fine }) } })} />}
                    {activeStep === 2 && !professionalMode && engine === "unlimited-svg" && <VectorUnlimitedControls
                      value={normalizeUnlimitedSvgConfig(draft.config.unlimited)} disabled={frozen} envStatus={unlimitedStatus} probing={probing}
                      onProbe={() => setProbeRevision(v => v + 1)}
                      onChange={unlimited => patch({ config: { ...draft.config, unlimited: normalizeUnlimitedSvgConfig({ ...draft.config.unlimited, ...unlimited }) } })} />}
                    {activeStep === 2 && engine === "llm-svg" && <Suspense fallback={<p className="vr-hint">正在加载语义精绘设置…</p>}><VectorLlmSvgControls config={semanticConfig} onChange={patchSemantic} disabled={frozen || layoutOnly} longestSide={Math.max(draft.source.width, draft.source.height)} /></Suspense>}
                    {activeStep === 2 && !professionalMode && (advancedTrace || engine === "llm-svg" && !semanticConfig.preserveTextAsPaths) && <VectorTextPanel
                      source={draft.source} textMode={draft.config.textMode ?? "trace"} textDraft={textDraft}
                      disabled={(frozen && !textBusy) || readonlyPersist} busy={textBusy} environment={textEnvironment} activeRowId={textRowId}
                      onSelectRow={id => {
                        setTextRowId(id);
                        const row = textDraft?.rows.find(r => r.id === id);
                        if (row) {
                          const [x, y, width, height] = row.sourceBox;
                          setLocateBox({ x, y, width, height });
                          setView("source");
                        } else setLocateBox(null);
                      }}
                      onModeChange={textMode => patch({ config: { ...draft.config, textMode } })}
                      onRecognize={recognizeLiveText} onCancelRecognize={() => runAbort.current?.abort()}
                      onDraftChange={next => patch({ config: { ...draft.config, textMode: "font", textDraft: next } })}
                      canFastReapply={canFastReapply} onFastReapply={applyLiveText} />}
                    {advancedTrace && liveRows?.length && candidate?.engine === engine && (draft.config.textMode !== "font"
                      || textDraft?.selectedIds.length !== liveRows.length || liveRows.some(row => !textDraft?.selectedIds.includes(row.id)))
                      ? <p className="vr-hint">文字轨道或替换行已变化。再次生成可更新去字底稿并恢复相应轮廓。</p> : null}
                  </fieldset>
                  <button className="btn vr-next" onClick={() => setActiveStep(3)}>下一步：生成并检查 →</button>
                  <details className="vr-more" data-vr-more="true" hidden={draft.config.engine === "smart-vector" || advancedTrace}><summary>更多设置 <span>按需调整</span></summary><div className="vr-more-content">
                <VectorStructureControls key={JSON.stringify([draft.id, draft.source.hash, draft.source.revision])} source={draft.source} review={draft.structureReview} frozen={frozen} readonlyPersist={readonlyPersist}
                  onAnalyze={modelKey => runAll(false, false, false, modelKey)}
                  onInvalidate={() => { const current = draftRef.current; if (!current?.structureReview || current.structureReview.reviewedRevision === undefined) return; const next = { ...current.structureReview }; delete next.reviewedRevision; patch({ structureReview: next }); }}
                  onSave={async structureReview => { patch({ structureReview }); await drainSaves(); }}
                  onLocate={box => { setLocateBox(box); setView("source"); setStageTool("object"); }} />

                                    <details className="vr-advanced">
                  <summary>对象与局部重算（{objects.length} 个图形对象 · 已选 {selectedIds.length}） <InfoTip label={`对象与局部重算（${objects.length} 个图形对象 · 已选 ${selectedIds.length}）说明`}>{projectiveCandidate ? "完整冻结裁切链；暂不支持局部选择/重算。导出保留可编辑路径、描边、填充与clipPath。" : HIT_CONTRACT_NOTE}</InfoTip></summary>
                  {objects.map((o: UiRebuildObject) => {
                    const unavailable = objectUnavailableReason(o);
                    return (
                      <div key={o.id} className={`vr-object-row ${selectedIds.includes(o.id) ? "on" : ""}`}>
                        <label>
                          <input
                            type="checkbox"
                            checked={selectedIds.includes(o.id)}
                            onChange={() => toggleObject(o.id)}
                            disabled={projectiveCandidate || frozen || !!unavailable}
                            title={unavailable ?? undefined}
                          />
                          <button type="button" className="vr-object-name" onClick={() => !unavailable && toggleObject(o.id)} disabled={projectiveCandidate || frozen || !!unavailable} title={unavailable ?? undefined}>
                            {o.tag}
                          </button>
                        </label>
                        <span className="vr-swatch" style={{ background: /^#[0-9a-f]{3,8}$/i.test(o.fill ?? "") ? o.fill : "transparent" }} title={o.fill ?? "（无填充色）"} />
                        <small>{unavailable ? (o.path ? "无几何" : "缺少几何") : o.stroke && o.stroke !== "none" ? "描边" : ""}</small>
                      </div>
                    );
                  })}
                  <button className="btn sm" disabled onClick={() => runAll(true)} title="旧引擎已下线，不能局部重算或编辑共边；历史候选仍可导出和应用">
                    局部重算
                  </button>
                  <span className="vr-context-help"><InfoTip label="参数说明">{LOCAL_RERUN_NOTE}</InfoTip></span>
                </details>


                    <details className="vr-advanced" data-vr-prepare="true"><summary>准备高清参考 <InfoTip>当前高清参考支持最长边1536以内；参考用于对照或专业模式校准重绘，原图保留。</InfoTip></summary><button className="btn sm" disabled={frozen || layoutOnly || Math.max(draft.source.width, draft.source.height) > 1536} onClick={() => runAll(false, false, true)}>准备高清参考</button>                  {(candidate?.referenceInput || candidate?.referenceRedraw) && draft.reference ? <button className={`btn sm${view === "independent-reference" ? " on" : ""}`} onClick={() => { setView("independent-reference"); setStageTool("object"); }}>最新独立参考</button> : null}</details>
                  </div></details></div>
                </details>
                <details className="vr-step" data-vr-step="3" open={!professionalMode && activeStep === 3} hidden={professionalMode}>
                  {stepHeader(3, "生成并检查", candidate ? `已有 ${draft.candidates.length} 个候选` : "保留原图")}
                  <div className="vr-step-content">
                    {unifiedCandidate?.unlimitedWarnings?.length ? <div className="vr-warn" role="alert"><strong>生成式矢量质量告警</strong>
                      <ul>{unifiedCandidate.unlimitedWarnings.map((warning, i) => <li key={i}>{warning}</li>)}</ul></div> : null}
                    {draft.config.engine === "smart-vector" && <div className="vr-simple-switches">
                      <label><input disabled={frozen} type="checkbox" checked={draft.config.smart?.removeBackground === true} onChange={e=>patch({config:{...draft.config,smartBaseline:undefined,smart:normalizeSmartVectorConfig({...draft.config.smart,simpleColors:true,removeBackground:e.target.checked})}})}/>去底色</label>
                      <label><input disabled={frozen} type="checkbox" checked={draft.config.smart?.groupColors !== false} onChange={e=>patch({config:{...draft.config,smartBaseline:undefined,smart:normalizeSmartVectorConfig({...draft.config.smart,simpleColors:true,groupColors:e.target.checked})}})}/>同色自动分组</label>
                    </div>}
                    {engine === "source-svg" ? <p className="vr-hint">原生 SVG 已直通，当前稿可直接分组与导出。</p>
                      : running ? <div className="vr-running" data-vr-running="true"><div className="vr-running-head"><strong>正在生成候选</strong><button className="vr-text-button" disabled={layoutOnly} title={layoutOnly ? layoutActionTitle : "只取消当前本地矢量任务"} onClick={cancelRun}>取消重建</button></div><div className="vr-progress" role="progressbar" aria-label="重建进度" aria-valuetext={progress || "正在处理"}><span /></div><span className="vr-hint">{progress ? vectorRebuildErrorSummary(progress) : "输入已冻结，请稍候"}</span></div> : <button className="btn primary vr-run" data-vr-run="true" disabled={!src?.src || layoutOnly || !!refusal || moveBusy || refitBusy || textBusy || manualBusy || !!manualPreview || svgEditBusy} title={layoutOnly ? layoutActionTitle : frozenReason || refusal || (!src?.src ? "原图尚未就绪" : "从同一原图建立新候选，保留已有候选")} onClick={runFromPanel}><IcVector size={18} />开始重建</button>}
                    {refusal ? <div className="vr-warn" role="alert">请调整不兼容的高级设置。<InfoTip>{refusal}；请调整高级参数或恢复默认。</InfoTip></div> : null}
                    {activeStep === 3 && refinableCandidate && <Suspense fallback={null}><VectorLlmSvgControls config={semanticConfig} onChange={patchSemantic} rounds={refinableCandidate.llmSvgReport?.rounds ?? draft.candidates.slice().reverse().find(item => item.llmSvgReport)?.llmSvgReport?.rounds} onRefine={refineSemantic} disabled={frozen || layoutOnly} busy={semanticBusy} progress={progress} onCancel={() => runAbort.current?.abort()} /></Suspense>}
                    <fieldset disabled={frozen}>                  {draft.candidates.length > 1 ? (
                    <label>
                      当前候选
                      <PopSelect
                        title="当前候选"
                        value={draft.selectedCandidateId ?? ""}
                        triggerIcon
                        options={draft.candidates.map((c: VectorRebuildCandidate) => ({
                          value: c.id,
                          label: `${engineLabel(c.engine)} · ${(c.elapsedMs / 1000).toFixed(1)}s`,
                          icon: <IcVector size={14} />,
                        }))}
                        onChange={(v) => { discardDraw(); setLocateBox(null); patch({ selectedCandidateId: v, selectedObjectIds: [] }); }}
                      />
                    </label>
                  ) : null}</fieldset>
                  {unifiedCandidate && production && <><VectorPartsGroupingPanel
                    key={unifiedCandidate.id}
                    svg={unifiedCandidate.svg} width={unifiedCandidate.width} height={unifiedCandidate.height}
                    parts={displayedProductionParts} truncated={production.truncated} holeCount={production.holeCount}
                    disabled={frozen || layoutOnly} highlightColor={productionColor}
                    selectedPartIds={productionSelection} exportWidthMm={wMm}
                    onSelectParts={setProductionSelection} onExportWidthMmChange={setExportWidthMm}
                    onHighlightColor={color => { setProductionColor(color); if (color) setView("vector"); }}
                    onColorAction={changeProductionColor} onPartsChange={changeParts}
                    onSplitPartBySpace={id => saveParts(splitPartBySpace(unifiedCandidate.svg, displayedProductionParts, id))}
                    onMergeSelectedParts={(name, role) => saveParts(mergeProductionParts(displayedProductionParts, productionSelection, name, role))}
                    onCheckHoles={() => { setProductionColor(null); setView("vector"); setBackground("checker"); }}
                    localRetraceActive={stageTool === "retrace"}
                    onStartLocalRetrace={unifiedCandidate.width === src?.width && unifiedCandidate.height === src.height ? () => {
                      discardDraw();
                      setLocateBox(null);
                      setRetraceBackend(engine === "llm-svg" ? "llm-svg" : isTauri ? normalizeFineVectorConfig(draft.config.fine).backend : "unlimited-svg");
                      setStageTool(stageTool === "retrace" ? "object" : "retrace");
                      setView("source");
                    } : undefined} />
                    <button type="button" className="btn sm" disabled={frozen || layoutOnly || !groupUndo.length}
                      onClick={() => saveGrouping(() => groupUndo[groupUndo.length - 1]!, true)}>撤销分组或改色</button>
                  </>}
                  {localBusy && <div className="vr-tool-row" role="status">{progress}<button className="btn sm" onClick={() => cancelRun()}>取消局部重描</button></div>}
                  {candidate?.engine === 'smart-vector' && candidate.engineVersion === SIMPLE_COLOR_VERSION
                    ? <VectorSimpleColors candidate={candidate} disabled={frozen} onRemove={removeColor}
                        onRestore={candidate.parentCandidateId && draft.candidates.some(c=>c.id===candidate.parentCandidateId) ? restoreBackground : undefined}/>
                    : candidate?.engine === 'smart-vector' ? <p className="gp-hint">旧稿可保留。选「智能矢量」重新生成后可逐色移除。</p> : null}
                  {candidate && candidate.engine !== 'smart-vector' ? <>
                    <button className="btn sm" disabled={backgroundDisabled} aria-expanded={backgroundOpen} onClick={() => setBackgroundOpen(v => !v)}><IcVector size={14} />背景调整</button>
                    <p className="gp-hint">合并已有背景碎块，保留前景并生成独立矢量候选。</p>
                    {candidate.engine === 'svg-background' ? <p className="gp-hint" data-vector-background-summary>{candidate.quality.issues.find(i => i.code === '背景调整')?.message}</p> : null}
                    {backgroundOpen ? <VectorBackgroundControls key={candidate.id} svg={candidate.svg} sourceSrc={draft.source.src} sourceHash={draft.source.hash} nodeId={nodeId} boardId={draft.boardId} disabled={backgroundDisabled} onBusy={setBackgroundBusy} onApply={saveBackground} onRestore={candidate.engine === 'svg-background' && draft.candidates.some(c => c.id === candidate.parentCandidateId) ? restoreBackground : undefined} /> : null}
                  </> : null}
                                        {candidate?.parameters?.flatColors === undefined && candidate?.document?.sourceBoundaryFallback === "pixel-label-grid-v1" ? <div className="vr-warn" role="alert" data-vr-pixel-grid="true">当前仍为旧像素格候选，请整图重建。<InfoTip label="旧候选说明">当前预览仍是旧像素格候选，可能出现像素台阶与过渡伪色对象；修改参数不会改变它。可使用结构化重绘建立新候选；现有结果与原图保留。</InfoTip></div> : null}
                    {candidate && (candidate.engine === "inkvec-constrained" || candidate.engine === "inkvec-quality") ? <span className="vr-badge" data-vr-retired-candidate title="历史候选可查看、导出和应用；新运行使用结构化重绘，旧引擎局部重算与共边编辑已停用">旧引擎候选（已下线）</span> : null}
                    {candidate?.structured ? <><header className="vr-setting-row"><b className="vr-quality-title">质量小结<InfoTip>像素测量随拟合更新，手动移动后不重新评分。补全仅以核心实际记录为准；无接触证据的区域可能未补全，请检查移动后的遮挡。</InfoTip></b>{candidate.structured.corrections.length?<span className="vr-badge" data-vr-correction-count>含人工校对 {candidate.structured.corrections.length} 条</span>:null}<span className="vr-badge q-NEEDS_REVIEW">待复核</span></header><div className="vr-quality-metrics" data-vr-structured-metrics="true"><span><span className="vr-metric-label">颜色数</span><b>{new Set(structuredShown!.parts.flatMap(p=>p.paints.filter(p=>p.fill!=='none').map(p=>p.gradient?JSON.stringify(p.gradient):p.fill)).concat(structuredShown!.paper==='none'?[]:[structuredShown!.paper])).size}</b></span><span><span className="vr-metric-label">渐变数</span><b>{new Set(structuredShown!.parts.flatMap(p=>p.paints.filter(p=>p.gradient).map(p=>JSON.stringify(p.gradient)))).size}</b></span><span><span className="vr-metric-label">对象数</span><b>{structuredShown!.parts.reduce((n,p)=>n+p.paints.length,structuredShown!.paper==='none'?0:1)}</b></span><span><span className="vr-metric-label">部件数</span><b>{candidate.structured.parts.length}</b></span><span><span className="vr-metric-label">锚点数</span><b>{structuredShown!.metrics.anchors}</b></span>{structuredShown!.metrics.shoelaces||structuredShown!.parts.some(p=>p.reference?.part==='鞋'||p.reference?.part==='鞋带')?<span><span className="vr-metric-label">鞋带根数</span><b>{structuredShown!.metrics.shoelaces}</b></span>:null}<span><span className="vr-metric-label">核心漏黑<InfoTip>{structuredShown!.metrics.coreMissing} 像素；源核心黑色 {structuredShown!.metrics.coreBlackPixels??"未知（旧稿请重新生成）"} 像素</InfoTip></span><b>{structuredShown!.metrics.coreBlackPixels!==undefined?`${(structuredShown!.metrics.coreMissing/Math.max(1,structuredShown!.metrics.coreBlackPixels)*100).toFixed(3)}%`:"—"}</b></span><span><span className="vr-metric-label">核心多黑<InfoTip>{structuredShown!.metrics.coreExtra} 像素；源核心白/彩色 {structuredShown!.metrics.coreColorPixels??"未知（旧稿请重新生成）"} 像素</InfoTip></span><b>{structuredShown!.metrics.coreColorPixels!==undefined?`${(structuredShown!.metrics.coreExtra/Math.max(1,structuredShown!.metrics.coreColorPixels)*100).toFixed(3)}%`:"—"}</b></span><span><span className="vr-metric-label">用时</span><b>{(candidate.elapsedMs/1000).toFixed(1)}s</b></span></div>{Object.keys(candidate.structured.offsets).length ? <span className="vr-badge">已手动调整</span> : null}{candidate.structured.compute?<p className="vr-hint vr-compute-report" data-vr-compute-report title={JSON.stringify({说明:"初次生成阶段用时（毫秒），设备仅指栅格检查；几何仍在 CPU",timings:candidate.structured.timings,compute:candidate.structured.compute},null,2)}>{candidate.structured.timings?<>主色 {(candidate.structured.timings.主色/1000).toFixed(2)} 秒 · 几何 {(candidate.structured.timings.几何/1000).toFixed(2)} 秒 · </>:null}设备 {candidate.structured.compute.device} · 几何拟合：CPU {candidate.structured.timings?.parallelFit?.threads??1} 线程{candidate.structured.optimization?<span data-vr-optimization-timing> · 结构优化 {(candidate.structured.optimization.elapsedMs/1000).toFixed(2)} 秒{optimizationParallelLabel(candidate.id)}</span>:null}{candidate.structured.compute.reason?<span data-vr-gpu-fallback> · GPU 回退：{candidate.structured.compute.reason}</span>:null}{candidate.structured.timings?.parallelFit?.reason?<span> · 并行回退：{candidate.structured.timings.parallelFit.reason}</span>:null}</p>:null}<VectorStructuredTextStatus value={candidate.structured}/><VectorSourceStatus value={candidate.structured}/><VectorStructureOptimization value={candidate.structured} disabled={frozen||optimizationBusy} onSwitch={active=>void switchOptimization(active)}/><VectorStructureCorrections src={draft.source.src} onColors={colors=>{setHighlightColors(colors);if(colors.length)setView("vector");}} value={candidate.structured} corrections={draft.structureCorrections??candidate.structured.corrections} gesture={correctionGesture} tool={correctionTool} disabled={frozen} width={candidate.width} height={candidate.height} onTool={tool=>{setCorrectionTool(tool);setCorrectionGesture(null);setShowAnchors(false);setView("source");setStageTool("object");}} onCancel={()=>{setCorrectionTool(null);setCorrectionGesture(null);}} onChange={changeCorrections} onRun={list=>{if(list)changeCorrections(list);setCorrectionTool(null);setCorrectionGesture(null);setHighlightColors([]);runAll(false);}}/><VectorStructuredParts disabled={frozen} onLocate={id=>{setSelectedPart(id);setView("vector");locatePart(id);}} onRename={(id,name)=>editPart(id,"rename",name)} onReorder={(id,direction)=>editPart(id,direction)} adjustment={selectedPart&&candidate.structured.parts.some(p=>p.id===selectedPart)?<VectorStructuredAdjustment key={candidate.id+selectedPart+refitRevision} sessionId={candidate.id+":"+refitRevision} nodeId={nodeId} boardId={draft.boardId} base={candidate.structured} partId={selectedPart} disabled={running||moveBusy||manualBusy||!!manualPreview||JSON.stringify(draft.structureCorrections??candidate.structured.corrections)!==JSON.stringify(candidate.structured.corrections)} onBusy={setRefitBusy} onActivity={setAdjustmentActivity} onRefit={async(adjustments,signal,onProgress)=>{
                      if(JSON.stringify(draftRef.current?.structureCorrections??candidate.structured!.corrections)!==JSON.stringify(candidate.structured!.corrections))throw Error("校对已变化，请按校对重新生成，不能复用旧主色缓存");
                      const base=candidate,source=draft.source;
                      const result=await startRefitParts(base.id,{...base.structured!,options:{...base.structured!.options,computeDevice:authRef.current?.config.computeDevice??'auto'}},adjustments,{signal,onProgress,recover:async()=>{const {fetchBytes}=await import("../../core/services/assetFiles");const {bytes}=await fetchBytes(source.src);if(signal.aborted)throw new DOMException("已取消","AbortError");if(await sha256Hex(bytes)!==source.hash)throw Error("原图内容已变化，不能重建缓存");return createOffscreenRasterBackend().decode(bytes);}}).promise;
                      const live=draftRef.current;if(signal.aborted||!mounted.current||live?.source.hash!==source.hash||live.selectedCandidateId!==base.id||live.candidates.find(c=>c.id===base.id)!==base)throw new DOMException("候选已变化","AbortError");return result.candidate;
                    }} onApply={async(value,signal)=>{signal.throwIfAborted();const before={past:[...moveHistory.current.past],future:[...moveHistory.current.future]},history={past:[...before.past],future:[...before.future]};try{await persistStructured(commitPartRefit(candidate.structured!,value,history),signal,()=>{moveHistory.current=history;});}catch(e){moveHistory.current=before;throw e;}}}/>:null} value={structuredShown!} selected={selectedPart} hidden={hiddenParts} onSelect={id=>{setSelectedPart(id);setView('vector');}} onHide={id=>setHiddenParts(prev=>{const next=new Set(prev);if(next.has(id))next.delete(id);else next.add(id);return next;})}/></> : null}
                    {candidate && !candidate.structured ? <section className="vr-quality" aria-label="质量报告">
                      <header><b className="vr-quality-title">质量小结<InfoTip label="如何检查">执行完成不等于质量合格。切换原图与矢量，或拖动叠加透明度，检查轮廓、孔洞、颜色及细小部件。FAIL禁止应用；待复核稿应用后仍需人工调整。档案 {quality?.profile ?? "无"} · 可编辑文字 {editableTextCount} 项 · RMSE {typeof quality?.rmse === "number" && Number.isFinite(quality.rmse) ? quality.rmse.toFixed(2) : "未统计"} · 边界 IoU {typeof quality?.edgeIou === "number" && Number.isFinite(quality.edgeIou) ? quality.edgeIou.toFixed(3) : "未统计"} · 透明 IoU {typeof quality?.alphaIou === "number" && Number.isFinite(quality.alphaIou) ? quality.alphaIou.toFixed(3) : "未统计"}</InfoTip></b><span className={`vr-badge q-${quality?.status ?? "unchecked"}`}>{QUALITY_LABELS[(quality?.status ?? "unchecked") as keyof typeof QUALITY_LABELS]}</span></header>
                      <div className="vr-quality-metrics" hidden={!!candidate.structured}><span><span className="vr-metric-label">图形对象</span><b>{objects.length}</b></span><span><span className="vr-metric-label">生成用时</span><b>{(candidate.elapsedMs / 1000).toFixed(1)}s</b></span><span><span className="vr-metric-label">边界重合</span><b>{typeof quality?.edgeIou === "number" && Number.isFinite(quality.edgeIou) ? `${(quality.edgeIou * 100).toFixed(1)}%` : "—"}</b></span></div>
                      <p className={quality?.status === "PASS" ? "vr-hint" : "vr-warn"} data-vr-quality-note="true">{quality?.status === "FAIL" ? "不达标，调整后再应用。" : quality?.status === "PASS" ? "检查通过，建议对比原图。" : "请先对比原图，再作为待调整稿使用。"}</p>
                    </section> : <span className="vr-hint" data-vr-empty-guide="true">生成后，在这里检查质量与候选。</span>}

                                    {quality?.issues.length ? (
                  <details className="vr-advanced">
                    <summary>质量问题定位（{quality.issues.length} 条）</summary>
                    {quality.issues.map((issue: VectorRebuildIssue, i: number) => (
                      <p key={`${issue.code}-${i}`} className="vr-issue">
                        <button
                          type="button"
                          className="vr-issue-locate"
                          disabled={projectiveCandidate || frozen || !(issue.bounds || (issue.objectId && objects.some((o: UiRebuildObject) => o.id === issue.objectId)))}
                          title={issue.bounds ? "在图上显示定位框并滚动到位置；已关联对象时同时选中" : issue.objectId ? "选中问题对象" : "此问题无范围与对象"}
                          onClick={() => locateIssue(issue)}
                        >
                          {issue.code}
                        </button>
                        {issue.message}
                        {issue.bounds ? (
                          <small>
                            　范围 {issue.bounds.x},{issue.bounds.y} · {issue.bounds.width}×{issue.bounds.height}（源像素）
                          </small>
                        ) : null}
                      </p>
                    ))}
                  </details>
                ) : null}

                {candidate?.engine === "smart-vector" ? <VectorSmartResult candidate={candidate} config={normalizeSmartVectorConfig(draft.config.smart)} disabled={frozen} onChange={value => { const current = draftRef.current; if (current && current.execution !== "running") patch({config:{...current.config,smart:normalizeSmartVectorConfig({...current.config.smart,...value})}}); }} onCollect={collectSmart} /> : null}
                {candidate ? (
                  <details className="vr-advanced">
                    <summary>编辑结构统计 <InfoTip label="编辑结构统计说明">
                      路径 {docStats.paths} 条{docStats.truncated ? "（对象列表已截断，统计不全）" : ""} · 共享锚点 {docStats.anchors ?? "未统计"} · 共享三次段 {docStats.cubics ?? "未统计"} · 路径指令 {docStats.commands}
                      {docStats.faces !== null ? ` · 面 ${docStats.faces}` : ""}{docStats.edges !== null ? ` · 共享边 ${docStats.edges}` : " · 无共享边界文档"}
                    </InfoTip></summary>
                    <span className="vr-context-help"><InfoTip label="参数说明">口径说明：共享锚点为文档中去重交点及边内部段端点，共享三次段每条边仅计一次；没有权威数据则不统计。路径指令为SVG序列化口径，截断列表统计不全。统计仅含图形对象，可编辑文字另列；此处不代表语义图层或生产拆件。</InfoTip></span>
                  </details>
                ) : null}

                  </div>
                </details>
                <div hidden={!professionalMode} className="vr-professional" data-vr-professional="true"><button className="vr-text-button" data-vr-back="true" onClick={() => { setProfessionalMode(false); setActiveStep(1); }}>← 返回普通模式</button><h3>照片精准重绘 <span>专业</span></h3>                <VectorReferenceRedrawControls key={draft.id} draft={draft} frozen={frozen || layoutOnly} onChange={referenceRedrawEditor => { const current = draftRef.current; if (!current || current.execution === "running" || !sameReferenceRedrawInputs(current, draft)) return; patch({ referenceRedrawEditor }); }} onReference={reference => { const current = draftRef.current; if (!current || current.execution === "running" || !sameReferenceRedrawInputs(current, draft)) return; patch({ reference }); }} onPrepare={() => runAll(false, false, true)} prepareDisabled={frozen || layoutOnly || Math.max(draft.source.width, draft.source.height) > 1536} onRun={calibration => runAll(false, false, false, undefined, calibration)} />
                  {professionalMode && draft.candidates.length > 1 ? <label>当前候选<PopSelect title="当前候选" disabled={frozen} value={draft.selectedCandidateId ?? ""} triggerIcon options={draft.candidates.map(c => ({ value: c.id, label: `${engineLabel(c.engine)} · ${(c.elapsedMs / 1000).toFixed(1)}s`, icon: <IcVector size={14} /> }))} onChange={v => { discardDraw(); setLocateBox(null); patch({ selectedCandidateId: v, selectedObjectIds: [] }); }} /></label> : null}
                  {running ? <div className="vr-running" data-vr-running="true"><div className="vr-progress" role="progressbar" aria-label="重建进度"><span /></div><button className="vr-text-button" disabled={layoutOnly} onClick={cancelRun}>取消重建</button></div> : null}
                  {professionalMode ? <div className="vr-professional-result">{candidate ? <><span className={`vr-badge q-${quality?.status ?? "unchecked"}`}>{QUALITY_LABELS[(quality?.status ?? "unchecked") as keyof typeof QUALITY_LABELS]}</span><span className="vr-hint">生成后请对比原图检查。</span></> : null}</div> : null}
                </div>
              </aside>
            </div>

            <footer className="vr-footer">
              <div className="vr-footer-status">
                {adjustmentActivity?.busy?<div key="adjustment-calculating" className="vr-adjustment-status" role="status" aria-live="polite" data-vr-adjustment-status><span>正在调节「{adjustmentActivity.name}」· {adjustmentActivity.status} · 已用 {adjustmentElapsed}</span><button className="btn sm" onClick={adjustmentActivity.cancel}>取消</button></div>:null}
                {quality?.issues.some(issue => issue.code === "quick-vectorize-transparent-preserve") ? <span className="vr-hint" data-vr-transparent-preserve="true">透明原图不支持平面两色，已按保色模式运行（同一引擎）</span> : null}

                <span hidden={!!adjustmentActivity&&!displayError} role={displayError ? "alert" : "status"} data-vr-footer-status="true">{displayError ? vectorRebuildErrorSummary(displayError) : running ? "正在重建，原图已保留" : draft.execution === "canceled" ? "已取消，草稿已保留" : draft.attachment === "applied" ? "候选已应用为新版本" : candidate ? "候选已生成，请对比原图检查" : "选择模式，开始第一次重建"}</span>
                {displayError ? <button className="vr-text-button" aria-expanded={showErrorDetails} data-vr-error-details="true" onClick={() => setShowErrorDetails(value => !value)}>详情</button> : <InfoTip label="当前操作说明">{progress || "原图与已有候选始终保留；参数只影响下一次重建。"}</InfoTip>}
                {displayError && showErrorDetails ? <div className="vr-error-details" data-vr-error-raw="true"><strong>错误详情</strong><button className="icon-btn" aria-label="关闭错误详情" onClick={() => setShowErrorDetails(false)}><IcClose size={14} /></button><pre>{errorDetails}</pre></div> : null}
              </div>
              <div className="vr-tool-row">
                <button className="vr-text-button" disabled={frozen || layoutOnly || partTarget&&!(candidate?.structured&&moveHistory.current.past.length)} title={layoutOnly?layoutActionTitle:frozenReason||(partTarget?"撤销本次部件移动":"撤销上一步画布操作，图片与草稿一起恢复")} onClick={() => { if(candidate?.structured && moveHistory.current.past.length)travelMove('undo');else undoApply(); }}>撤销</button>
                <button className="vr-text-button" onClick={discardDraft} disabled={frozen || !draft.candidates.length} title={frozenReason||(!draft.candidates.length?"尚无候选可放弃":"清空候选与选择，保留参数与保护框")}>{confirmDiscard ? "确认放弃草稿？" : "放弃草稿"}</button>
                <span className="vr-footer-divider" />
                <div ref={exportAnchor} className="vr-export-menu">
                  <button className="btn" aria-haspopup="menu" aria-expanded={exportOpen} disabled={!candidate||layoutOnly||frozen} title={layoutOnly?layoutActionTitle:frozenReason||(!candidate?"先完成一次重建并选中候选":"导出当前候选")} onClick={()=>setExportOpen(v=>!v)}><IcDownload size={14}/>导出<IcChevronD size={13}/></button>
                  {exportOpen?<PopLayer anchorRef={exportAnchor} onClose={()=>setExportOpen(false)} up><div role="menu" aria-label="导出候选">
                    {exportAvailability && unifiedCandidate ? (["master", "production"] as const).map(group => {
                      const label = group === "master" ? "可编辑母稿" : "生产交付件";
                      return <div key={group} role="group" aria-label={label}>
                        <div className="vr-hint" style={{ padding: "6px 10px" }}>{label}</div>
                        {UNIFIED_EXPORTS.filter(([format]) => exportAvailability[format].group === group).map(([format, title]) => {
                          const status = exportAvailability[format];
                          const illustrator = format === "ai" || format === "eps-ai"
                            || format === "pdf-outlined" && /<(?:[\w.-]+:)?text[\s/>]/.test(unifiedCandidate.svg);
                          return <button type="button" role="menuitem" className="pop-item" key={format}
                            disabled={!status.available || frozen} title={status.reason ?? title}
                            onClick={() => { setExportOpen(false); exportUnified(format); }}>
                            <IcDownload size={14}/>{title}{illustrator && <small className="vr-badge">Illustrator</small>}
                          </button>;
                        })}
                      </div>;
                    }) : (candidate?.engine==='smart-vector'?(['svg','pdf','ai','cdr','eps','png'] as const):candidate?.structured?(['svg','pdf','png'] as const):(['svg','png'] as const)).map(format=>{const reason=frozenReason||(layoutOnly?layoutActionTitle:!candidate?"先完成一次重建并选中候选":(candidate.engine==='smart-vector'&&format!=='svg'||format==='pdf')&&!isTauri?"需要桌面端导出":format==='ai'&&!smartApps.illustrator?"需要 Illustrator；转换可能启动应用":format==='cdr'&&!smartApps.coreldraw?"需要 CorelDRAW；转换可能启动应用":"");return <button role="menuitem" className="pop-item" key={format} disabled={!!reason} title={reason||`导出 ${format.toUpperCase()}${format==='png'?'，保持结果 Alpha；舞台衬底不参与导出':''}`} onClick={()=>{setExportOpen(false);if(candidate?.engine==='smart-vector')exportSmart(format);else if(format==='pdf')exportStructured();else void exportSvg(false,format==='png');}}><IcDownload size={14}/>{format.toUpperCase()}</button>;})}
                    {candidate?.structured?<button role="menuitem" className="pop-item" disabled={layoutOnly||frozen} title={frozenReason||(layoutOnly?layoutActionTitle:"导出部件与逐段绘制说明")} onClick={()=>{setExportOpen(false);void exportInstructions();}}><IcDownload size={14}/>绘制说明 Markdown</button>:null}
                    {candidate?.outlineSvg?<button role="menuitem" className="pop-item" disabled={layoutOnly||frozen} title={frozenReason||(layoutOnly?layoutActionTitle:"仅导出独立路径副本；工程继续保留可编辑文字，字体文件不打包")} onClick={()=>{setExportOpen(false);void exportSvg(true);}}><IcDownload size={14}/>文字转曲副本</button>:null}
                  </div></PopLayer>:null}
                </div>
                <button className="btn" disabled={frozen || !candidate || failBlock || layoutOnly} title={layoutOnly ? layoutActionTitle : frozenReason || applyTitle} onClick={() => apply("replace")}><IcCheck size={14} />{partTarget?'应用到拆件':'替换原图'}</button>
                {!partTarget&&<button className="btn primary" disabled={frozen || !candidate || failBlock || layoutOnly} title={layoutOnly?layoutActionTitle:frozenReason||(!candidate||failBlock?applyTitle:"保留原图，在下游建立 SVG 节点")} onClick={() => apply("new-node")}><IcCheck size={14} />输出为新节点</button>}
                {!candidate || failBlock || layoutOnly ? <InfoTip label="导出与应用条件">{layoutOnly ? layoutActionTitle : applyTitle}</InfoTip> : null}
              </div>
            </footer>
          </>
        )}
      </section>
    </div>
  );
}
