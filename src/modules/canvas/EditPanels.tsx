import {beginTask,endTask} from '../../core/runControl';
import { exportSmartVector, type SmartVectorExportFormat } from '../../core/vectorRebuild/smartExport';
import { VectorSmartControls } from './VectorSmartControls';
import { migrateLegacyVectorize } from '../../core/vectorRebuild/legacy';
import { NumberInput } from "../../ui/NumberInput";
/**
 * 编辑类节点底部面板 — 与生成节点同款：单选「超清放大 / 智能矢量」节点时出现在画布下方。
 * 参数全部收进面板（节点本体只留预览/进度/空态）；选项图标用文字徽章 / 手绘图标，不再用彩色圆点。
 * 超清放大：目标 / 质量 / 格式 + 高级（内容模式·细节强度·Tile）；智能矢量：类型 + 参数弹卡 + 导出/入库。
 */
import { useEffect, useState, type ReactNode } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useBoard } from "../../core/stores/boardStore";
import { useAssets } from "../../core/stores/assetStore";
import { toast, pushError } from "../../core/stores/uiStore";
import { runFlow } from "../../core/runner";
import { enhanceTargetLong, estimateEnhanceResources } from "../../core/enhanceEstimate";
import { checkSeedvrAvailability, type SeedvrAvailability } from '../../core/enhanceSeedvr';
import { launchComfy, useComfyRuntime } from '../../core/comfyRuntime';
import { buildEnhanceModelRequest, nodeMainImage } from "../../core/nodeEdit";
import { useImageDims } from "../../core/imageInfo";
import { resolveModelCard, useSettings } from "../../core/stores/settingsStore";
import { ModelPicker } from "../../ui/ModelPicker";
import { PopSelect } from "../../ui/PopSelect";
import { InfoTip } from "../../ui/InfoTip";
import { NodeParamsPop } from "../../ui/NodeParamsPop";
import { NumInput, Switch, TxBadge } from "../../ui/kit";
import {
  IcBrush,
  IcCheck,
  IcClose,
  IcDiamond,
  IcDownload,
  IcFilter,
  IcGear,
  IcIdCard,
  IcImage,
  IcLayers,
  IcLibrary,
  IcLoading,
  IcSparkles,
  IcUpscale,
  IcVector,
  IcZap,
} from "../../ui/icons";
import { errMsg, isTauri } from "../../core/utils";
import { ENHANCE_ENGINES } from "../../core/types";
import type { EnhanceLocalData, VectorizeData } from "../../core/types";

/** 单选某类型节点时返回其 id（否则 null），与 GenConfigPanel 同款选择器 */
function useSelId(kind: "enhanceLocal" | "vectorize"): string | null {
  return useBoard((s) => {
    const sel = s.nodes.filter((n) => n.selected);
    return sel.length === 1 && sel[0].type === kind ? sel[0].id : null;
  });
}

/** 参数弹卡 chip（统一复用 NodeParamsPop）：触发按钮 + 向上弹出的圆角参数卡 */
function ParamsPop({ icon, label, title, children }: { icon?: ReactNode; label: string; title: string; children: ReactNode }) {
  return (
    <NodeParamsPop icon={icon} label={label} title={title} up>
      {children}
    </NodeParamsPop>
  );
}

/* ================= 超清放大 ================= */

const ENH_ENGINE_ICONS = { upscale: IcUpscale, sparkles: IcSparkles, vector: IcVector, layers: IcLayers, brush: IcBrush };
export const ENH_ENGINE_OPTS = ENHANCE_ENGINES.map(engine => {
  const Icon = ENH_ENGINE_ICONS[engine.icon];
  return { ...engine, icon: <Icon size={15} />, disabled: engine.value === 'hybrid' && !isTauri,
    desc: engine.value === 'hybrid' && !isTauri ? '需要桌面版：照片与渐变用本地像素放大' : engine.desc };
});
const ENH_FOCUS_OPTS = [
  { value: 'detail', label: '细节纹理', icon: <IcSparkles size={15} /> },
  { value: 'face', label: '人物面部', icon: <IcIdCard size={15} /> },
  { value: 'none', label: '纯放大', desc: '提示模型保留原貌，仍会重绘细节', icon: <IcUpscale size={15} /> },
];
const ENH_COLOR_OPTS = [
  { value: 'auto', label: '自动', icon: <IcSparkles size={15} /> },
  ...[8, 16, 24, 32].map(n => ({ value: String(n), label: `${n} 色`, icon: <IcLayers size={15} /> })),
];
function seedvrModelLabel(model?: string) {
  return model ? `SeedVR2 ${/3b/i.test(model) ? '3B' : /7b/i.test(model) ? '7B' : model}${/q4/i.test(model) ? ' Q4' : ''}` : 'SeedVR2 3B Q4';
}
/** 浮层实际打开时才重新请求；核心模块复用 60 秒缓存，无轮询。 */
function EnhanceSeedvrParams({ host, model, onModel, onStatus }: {
  host: string; model?: string; onModel: (value: string) => void; onStatus: (status: SeedvrAvailability) => void;
}) {
  const [status, setStatus] = useState<SeedvrAvailability>();
  useEffect(() => {
    const ctrl = new AbortController();
    void checkSeedvrAvailability({ host, signal: ctrl.signal }).then(s => { if (!ctrl.signal.aborted) { setStatus(s); onStatus(s); } }).catch(() => {});
    return () => ctrl.abort();
  }, [host]);
  const choices = status?.models.dit ?? [];
  return <>
    <div className="gp-sec-title">DiT 模型<span className="gp-hint">来自 ComfyUI 模型清单，默认 3B Q4</span></div>
    <PopSelect title="DiT 模型" aria-label="DiT 模型" triggerIcon value={model ?? status?.defaults.dit ?? ''}
      placeholder={status ? '没有可用的 DiT 模型' : '读取模型清单…'} disabled={!choices.length}
      options={[...(model && !choices.includes(model) ? [{ value: model, label: model, desc: '当前模型不在可用清单中，请重新选择', disabled: true, icon: <IcSparkles size={15} /> }] : []),
        ...choices.map(value => ({ value, label: value, icon: <IcSparkles size={15} /> }))]} onChange={onModel} />
    <div className="gp-foot">生成式模型可能改动细节，请核对文字、纹理和人脸。{status && !status.ok ? status.message : ''}</div>
  </>;
}

export const ENH_TARGET_OPTS = [
  { value: "4k", label: "4K", desc: "3840 长边", icon: <TxBadge t="4K" /> },
  { value: "8k", label: "8K", desc: "7680 长边", icon: <TxBadge t="8K" /> },
  { value: "16k", label: "16K 尺寸", desc: "15360 · 神经超分后插值扩展", icon: <TxBadge t="16K" /> },
  { value: "print", label: "印刷尺寸", desc: "mm × DPI 算像素（文化墙/展陈）", icon: <TxBadge t="mm" /> },
  { value: "custom", label: "自定义像素", desc: "按原图比例设置精确长边", icon: <TxBadge t="px" /> },
];
const ENH_PRESET_OPTS = [
  { value: "fast", label: "极速", desc: "SPAN 单模型 · 秒级出图", icon: <IcZap size={15} /> },
  { value: "balanced", label: "海报·文化墙", desc: "Nomos 保结构 · 手动开启细节融合", icon: <IcLayers size={15} /> },
  { value: "portrait", label: "人像", desc: "单主模型 + 人脸原貌保护", icon: <IcIdCard size={15} /> },
  { value: "professional", label: "印刷精修", desc: "保真融合 · 大重叠 · 无损后期", icon: <IcDiamond size={15} /> },
];
const ENH_FORMAT_OPTS = [
  { value: "png", label: "PNG", desc: "无损 · 默认", icon: <TxBadge t="PNG" /> },
  { value: "tiff", label: "TIFF", desc: "印刷工作流", icon: <TxBadge t="TIFF" wide /> },
  { value: "jpeg", label: "JPEG", desc: "有损 · 体积小", icon: <TxBadge t="JPEG" wide /> },
];
const ENH_CM_OPTS = [
  { value: "auto", label: "自动", desc: "识别图片类型，运行后显示判断", icon: <IcSparkles size={15} /> },
  { value: "photo", label: "照片", desc: "自然照片，优先保留原有质感", icon: <IcImage size={15} /> },
  { value: "illustration", label: "插画", desc: "插画线稿，可配合细节增强", icon: <IcBrush size={15} /> },
  { value: "poster", label: "海报", desc: "文字与大色块，建议保真强度", icon: <IcLayers size={15} /> },
  { value: "portrait", label: "人像", desc: "人物肤质，建议搭配人像档", icon: <IcIdCard size={15} /> },
];
const ENH_DEJPG_OPTS = [
  { value: "auto", label: "自动", desc: "压缩痕迹明显时才跑（默认）", icon: <IcSparkles size={15} /> },
  { value: "on", label: "强制开", desc: "每次都先跑 1x-DeJPG 去块", icon: <IcCheck size={15} /> },
  { value: "off", label: "关", desc: "不做去压缩预处理", icon: <IcClose size={15} /> },
];
const ENH_FACE_OPTS = [
  { value: "identity", label: "原貌保护", desc: "回注原图五官结构，不生成新细节（默认）", icon: <IcCheck size={15} /> },
  { value: "faceup", label: "FaceUpDAT", desc: "128–256px 人脸 ROI 增强 · 可能改变细节", icon: <IcIdCard size={15} /> },
  { value: "gfpgan", label: "GFPGAN", desc: "生成式小脸修复 · 340MB 按需下载", icon: <IcSparkles size={15} /> },
  { value: "codeformer", label: "CodeFormer", desc: "生成式小脸修复 · 377MB 按需下载", icon: <IcIdCard size={15} /> },
];

export function EnhanceConfigPanel() {
  const selId = useSelId("enhanceLocal");
  const node = useBoard((s) => (selId ? s.nodes.find((n) => n.id === selId) : undefined));
  const input = useBoard((s) => {
    if (!selId) return undefined;
    const edge = s.edges.find((e) => e.target === selId);
    return edge ? nodeMainImage(s.nodes.find((n) => n.id === edge.source)) : undefined;
  });
  const inputDims = useImageDims(input);
  const overlap = useSettings((s) => s.settings.enhance.tileOverlap);
  useSettings(s => s.settings.models);
  const comfyHost = useSettings(s => s.settings.comfy.host);
  const launching = useComfyRuntime(s => s.launching || s.selecting);
  const [seedvrStatus, setSeedvrStatus] = useState<SeedvrAvailability>();
  const engine = (node?.data as EnhanceLocalData | undefined)?.engine ?? 'local';
  useEffect(() => {
    setSeedvrStatus(undefined);
    if (!selId || engine !== 'seedvr') return;
    const ctrl = new AbortController();
    void checkSeedvrAvailability({ host: comfyHost, signal: ctrl.signal }).then(s => { if (!ctrl.signal.aborted) setSeedvrStatus(s); }).catch(() => {});
    return () => ctrl.abort();
  }, [selId, engine, comfyHost]);
  const upd = useBoard((s) => s.updateData);
  if (!selId || !node) return null;
  const d = node.data as EnhanceLocalData;
  const running = d.status === "running";
  const tObj = d.target as { mode?: "print"; wMm?: number; hMm?: number; dpi?: number };
  const isPrint = typeof d.target !== "string" && tObj.mode === "print";
  const print = isPrint ? { wMm: tObj.wMm ?? 0, hMm: tObj.hMm ?? 0, dpi: tObj.dpi ?? 300 } : null;
  const isCustom = typeof d.target !== 'string' && 'longEdge' in d.target;
  const targetKey = typeof d.target === "string" ? d.target : isPrint ? "print" : "custom";
  const pxW = print ? Math.round((print.wMm / 25.4) * print.dpi) : 0;
  const pxH = print ? Math.round((print.hMm / 25.4) * print.dpi) : 0;
  const estimate = inputDims && (engine === 'local' || engine === 'hybrid') ? estimateEnhanceResources(inputDims.w, inputDims.h, d, overlap) : null;
  const detectedLabel = d.detectedContentType ? { photo: "照片", illustration: "插画", poster: "海报" }[d.detectedContentType] : undefined;
  const contentOptions = ENH_CM_OPTS.map((option) => option.value === "auto" && detectedLabel
    ? { ...option, label: `自动 · 判断为${detectedLabel}` } : option);
  let modelPlan: ReturnType<typeof buildEnhanceModelRequest> | undefined, modelHint: string | undefined;
  if (engine === 'model' && inputDims) {
    try {
      modelPlan = buildEnhanceModelRequest(input ?? '', inputDims, enhanceTargetLong(d.target), resolveModelCard('image', d.imageModelId), d.modelFocus);
      modelHint = enhanceTargetLong(d.target) > modelPlan.maxLongEdge
        ? isTauri ? '模型重绘 → 本地放大；后段免费，自动完成目标尺寸。' : '浏览器预览仅输出模型上限内的实际尺寸；桌面版可接续本地放大。'
        : '模型返回后无振铃对齐到目标尺寸。';
    } catch (error) { modelHint = errMsg(error); }
  }

  return (
    <div className="gen-panel enh-config-panel">
      <div className="ed-main glass nowheel">
        <div className="gd-toolbar">
          <span className="ed-title">
            <IcUpscale size={15} /> 超清放大
          </span>
          <PopSelect triggerIcon up title="方式" aria-label="方式" value={engine} options={ENH_ENGINE_OPTS}
            disabled={running} onChange={value => upd(selId, { engine: value as EnhanceLocalData['engine'], blockedReason: undefined })} />
          <PopSelect
            triggerIcon
            up
            title="目标尺寸"
            aria-label="目标尺寸"
            value={targetKey}
            options={engine === 'local' ? ENH_TARGET_OPTS : ENH_TARGET_OPTS.map(o => o.value === '16k' ? { ...o, desc: '按当前方式处理，受目标像素与设备限制' } : o)}
            onChange={(v) => {
              if (v === "print") upd(selId, { target: { mode: "print", wMm: 1000, hMm: 700, dpi: 300 } });
              else if (v === 'custom') upd(selId, { target: { longEdge: enhanceTargetLong(d.target) } });
              else upd(selId, { target: v as "4k" | "8k" | "16k" });
            }}
          />
          {engine === 'local' || engine === 'hybrid' ? <div className="enh-preset-control">
            <PopSelect
              triggerIcon
              up
              title="质量"
              value={d.preset}
              options={ENH_PRESET_OPTS}
              onChange={(v) => upd(selId, { preset: v as EnhanceLocalData["preset"] })}
            />
            <InfoTip label="质量档位说明">极速适合快速预览；海报·文化墙保文字与色块；人像保护五官；印刷精修增加拼接重叠，适合后期输出。</InfoTip>
          </div> : null}
          <PopSelect
            triggerIcon
            up
            title="输出格式"
            aria-label="输出格式"
            value={engine === 'vector' ? 'png' : d.outputFormat}
            disabled={engine === 'vector'}
            options={ENH_FORMAT_OPTS}
            onChange={(v) => upd(selId, { outputFormat: v as EnhanceLocalData["outputFormat"] })}
          />
          <ParamsPop icon={<IcGear size={14} />} label="高级" title={engine === 'model' ? '模型重绘参数 · 按次计费' : engine === 'seedvr' ? 'SeedVR2 模型参数' : engine === 'vector' ? '矢量颜色参数' : engine === 'hybrid' ? '分区放大 · 本地像素与平面矢量' : '内容类型、细节与修复参数'}>
            {engine === 'model' ? <>
              <div className="gp-sec-title">绘画模型<span className="gp-hint">空值跟随全局默认</span></div>
              <ModelPicker role="image" value={d.imageModelId} disabled={running} onChange={value => upd(selId, { imageModelId: value })} />
              <div className="gp-sec-title">增强侧重<span className="gp-hint">会重画细节，请核对文字与人脸</span></div>
              <PopSelect title="增强侧重" aria-label="增强侧重" triggerIcon value={d.modelFocus ?? 'detail'} options={ENH_FOCUS_OPTS}
                disabled={running} onChange={value => upd(selId, { modelFocus: value as EnhanceLocalData['modelFocus'] })} />
              <div className="gp-foot">按次计费，每次增强只请求模型一次；不自动重试或换模型。{modelHint}</div>
              {modelPlan ? <div className="gp-foot">请求 {modelPlan.request.resolution ? `${modelPlan.request.resolution} · ${modelPlan.request.aspect}` : `${modelPlan.width}×${modelPlan.height}`}；此比例上限长边 {modelPlan.maxLongEdge}px。实际尺寸以返回为准。</div> : null}
            </> : engine === 'seedvr' ? <EnhanceSeedvrParams key={selId} host={comfyHost} model={d.seedvrDitModel}
              onModel={value => upd(selId, { seedvrDitModel: value })} onStatus={setSeedvrStatus} /> : engine === 'vector' ? <>
              <div className="gp-sec-title">颜色数<span className="gp-hint">少色线稿与平面色块；其余参数自动</span></div>
              <PopSelect title="颜色数" aria-label="颜色数" triggerIcon value={String(d.vectorColorCount ?? 'auto')} options={ENH_COLOR_OPTS}
                onChange={value => upd(selId, { vectorColorCount: value === 'auto' ? undefined : Number(value) as EnhanceLocalData['vectorColorCount'] })} />
              <div className="gp-foot">本地几何处理，不外发、不调用视觉模型；通过回评后同时收入 PNG 和 SVG。</div>
            </> : <>
            {engine === 'hybrid' ? <>
              <div className="gp-sec-title">平面区颜色数<span className="gp-hint">分区自动；本地结果只运行一次</span></div>
              <PopSelect title="平面区颜色数" aria-label="平面区颜色数" triggerIcon value={String(d.vectorColorCount ?? 'auto')} options={ENH_COLOR_OPTS}
                onChange={value => upd(selId, { vectorColorCount: value === 'auto' ? undefined : Number(value) as EnhanceLocalData['vectorColorCount'] })} />
              <div className="gp-foot">照片、渐变与纹理用本地像素放大；平面区矢量回渲、羽化后全图回评。平面不足 5% 或回评不通过时采用本地结果。合成输出为 8 位。</div>
            </> : null}
            <div className="gp-sec-title">
              内容类型<span className="gp-hint">自动判断供参考；手动选择用于细节路线</span>
            </div>
            <PopSelect
              triggerIcon
              title="内容类型"
              value={d.contentMode ?? "auto"}
              options={contentOptions}
              onChange={(v) => upd(selId, { contentMode: v as EnhanceLocalData["contentMode"] })}
            />
            <div className="gp-sec-title">
              细节强度<span className="gp-hint">越高越锐，也可能增加假纹理；0 保真，&gt;0 用非商用细节模型</span>
            </div>
            <label className="ne-slider nodrag">
              <span>强度</span>
              <input style={{backgroundSize: `${Math.max(0, Math.min(100, (Number(d.detailStrength) - Number(0)) / (Number(100) - Number(0) || 1) * 100))}% var(--sp-1), 100% var(--sp-1)`}}
                type="range"
                className="range"
                min={0}
                max={100}
                step={5}
                value={d.detailStrength}
                onChange={(e) => upd(selId, { detailStrength: Number(e.target.value) })}
              />
              <b>{d.detailStrength === 0 ? "保真" : d.detailStrength}</b>
            </label>
            <div className="gp-sec-title">
              去 JPEG<span className="gp-hint">超分前减少压缩方块，强制开启可能抹去细节</span>
            </div>
            <PopSelect
              triggerIcon
              title="去 JPEG"
              value={d.dejpeg ?? "auto"}
              options={ENH_DEJPG_OPTS}
              onChange={(v) => upd(selId, { dejpeg: v as EnhanceLocalData["dejpeg"] })}
            />
            {d.preset === "portrait" ? (
              <>
                <div className="gp-sec-title">
                  人脸处理<span className="gp-hint">原貌保护保留五官；增强与生成式修复可能改变细节</span>
                </div>
                <PopSelect
                  triggerIcon
                  title="人脸处理"
                  value={d.faceRestore ?? "identity"}
                  options={ENH_FACE_OPTS}
                  onChange={(v) => upd(selId, { faceRestore: v as EnhanceLocalData["faceRestore"] })}
                />
              </>
            ) : null}
            {d.preset === "professional" && engine !== "hybrid" ? (
              <div className="ed-switch-row">
                <span>
                  16 位容器<em>减少后续编辑量化；模型采样仍为 8 位（仅 PNG/TIFF）</em>
                </span>
                <Switch on={d.bitDepth === 16} onChange={(v) => upd(selId, { bitDepth: v ? 16 : 8 })} />
              </div>
            ) : null}
            <div className="gp-sec-title">
              Tile 边长<span className="gp-hint">0 = 自动平衡显存/速度；失败会继续自动降档</span>
            </div>
            <NumInput className="input nodrag" min={0} step={32} value={d.tileSize} onCommit={(n) => upd(selId, { tileSize: n })} />
            </>}
          </ParamsPop>
          <span className="gd-toolbar-sp" />
          <button className="btn primary" disabled={running || (engine === 'hybrid' && !isTauri)} onClick={() => void runFlow(selId)}>
            {running ? <IcLoading size={15} /> : <IcSparkles size={15} />}
            {running ? `增强中${d.progressPct === undefined ? '…' : ` ${d.progressPct}%`}` : "增强"}
          </button>
        </div>
        {isCustom ? <div className="enh-print nodrag">
          <label>长边(px)<NumInput className="input sm enh-long-edge" min={64} max={32768} value={enhanceTargetLong(d.target)}
            onCommit={longEdge => upd(selId, { target: { longEdge } })} /></label>
          <span className="enh-px">保留原图比例 · 编辑菜单按原图倍率精确换算</span>
        </div> : null}
        {isPrint && print ? (
          <div className="enh-print nodrag">
            <label>
              宽(mm)
              <NumInput min={1} value={print.wMm} onCommit={(n) => upd(selId, { target: { ...print, wMm: n } })} />
            </label>
            <label>
              高(mm)
              <NumInput min={1} value={print.hMm} onCommit={(n) => upd(selId, { target: { ...print, hMm: n } })} />
            </label>
            <label>
              DPI
              <NumInput min={72} value={print.dpi} onCommit={(n) => upd(selId, { target: { ...print, dpi: n } })} />
            </label>
            <span className="enh-px">≈ {pxW}×{pxH}px · 文化墙/展陈按实际尺寸算像素</span>
          </div>
        ) : null}
        {engine === 'hybrid' ? <div className="gp-foot enh-engine-status" role="status">
          <span>{isTauri ? '自动分区 · 平面用矢量，连续区用本地像素；不外发、不计云端费用。' : '分区放大需要桌面版，本预览无法运行本地放大。'}</span>
          <span>{d.resultEngine === 'hybrid' && d.report ? d.report : '结果显示两区占比；展开节点「分区详情」查看蒙版，悬停摘要查看耗时与回评。'}</span>
        </div> : engine === 'model' ? <div className="gp-foot enh-engine-status" role="status">
          <span>按次计费 · 用绘画模型重画细节，适合想要更精致的效果；会改动细节。模型与侧重在「高级」中设置。</span>
          <span>{modelHint ?? '连接原图后显示请求尺寸与后续处理方式。'}{!isTauri && d.outputFormat === 'tiff' ? '浏览器预览暂输出 PNG。' : ''}</span>
        </div> : engine === 'seedvr' ? <div className="gp-foot enh-engine-status" role="status">
          <span>{!seedvrStatus ? '正在检查本机 ComfyUI…' : seedvrStatus.ok
            ? d.seedvrDitModel && !seedvrStatus.models.dit.includes(d.seedvrDitModel) ? '所选 DiT 模型不可用，请在高级中重新选择' : `ComfyUI 已连接 · ${seedvrModelLabel(d.seedvrDitModel ?? seedvrStatus.defaults.dit)}`
            : seedvrStatus.message}</span>
          {seedvrStatus && ['offline', 'unconfigured'].includes(seedvrStatus.reason) ? <button className="btn sm" disabled={launching || running}
            onClick={() => void launchComfy().then(() => checkSeedvrAvailability({ host: comfyHost, refresh: true })).then(setSeedvrStatus).catch(e => toast(errMsg(e), 'err'))}>
            <IcZap size={13} />{launching ? 'ComfyUI 启动中…' : '启动 ComfyUI'}</button> : null}
          <span>首次运行需加载模型（约半分钟），之后每张约 10–20 秒</span>
        </div> : engine === 'vector' ? <div className="gp-foot enh-engine-status" role="status">
          <span>线稿、平面色块 · 本地 CPU 几何 · 输出 PNG＋SVG；复杂照片先做快速预检</span>
          {d.blockedReason ? <span>{d.blockedReason}</span> : <span>大面积颜色可能有偏差，完成后请核对。照片和复杂渐变建议用本地放大。</span>}
        </div> : estimate ? (
          <div className={`enh-est ${estimate.risk}`} role="status">
            <span>预计 {estimate.width}×{estimate.height}</span>
            <span>{estimate.tiles} Tile</span>
            <span>自动 Tile {estimate.tileSize}</span>
            <span>显存约 {estimate.vramMb >= 1024 ? `${(estimate.vramMb / 1024).toFixed(1)}GB` : `${estimate.vramMb}MB`}</span>
            <span>内存峰值约 {estimate.ramMb >= 1024 ? `${(estimate.ramMb / 1024).toFixed(1)}GB` : `${estimate.ramMb}MB`}</span>
            <span>磁盘约 {estimate.diskMb >= 1024 ? `${(estimate.diskMb / 1024).toFixed(1)}GB` : `${estimate.diskMb}MB`}</span>
            <span>约 {estimate.secondsLow}–{estimate.secondsHigh}s</span>
            {estimate.risk !== "ok" ? <b>{estimate.risk === "critical" ? "高资源任务：建议降低尺寸或分批处理" : "大图任务：请预留内存与磁盘"}</b> : null}
            {estimate.note ? <em>{estimate.note}</em> : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}

/* ================= 智能矢量 ================= */

export function VectorizeConfigPanel() {
  const selId = useSelId("vectorize");
  const node = useBoard((s) => (selId ? s.nodes.find((n) => n.id === selId) : undefined));
  const upd = useBoard((s) => s.updateData);
  const [apps, setApps] = useState({ illustrator: false, coreldraw: false });

  useEffect(() => {
    if (!isTauri || !selId) return;
    invoke<{ illustrator: boolean; coreldraw: boolean }>("vector_export_apps")
      .then(setApps)
      .catch(() => {});
  }, [selId]);

  if (!selId || !node) return null;
  const d = node.data as VectorizeData;
  const running = d.status === "running";

  const exportResult = async (format: SmartVectorExportFormat) => {
    if (!d.svg) return;
    const nodeBoard=useBoard.getState().activeId,taskId=`vector-export:${selId}`,signal=beginTask(taskId,"矢量导出",{nodeId:selId,boardId:useBoard.getState().activeId});
    try { const path = await exportSmartVector(d.svg, d.resultW ?? 1000, d.resultH ?? 1000, d, format, () => {
      signal.throwIfAborted();
      const board=useBoard.getState(),current=(board.activeId===nodeBoard?board.nodes:board.boards[nodeBoard]?.nodes)?.find(n => n.id === selId);
      if (current?.data.svg !== d.svg) throw Error("旧节点结果已变化，请重新导出");
    }); if (path) toast(`已导出 ${format.toUpperCase()} → ${path}`, "ok"); } catch(e) { endTask(taskId,signal,{error:errMsg(e)});if(!signal.aborted)pushError("智能矢量导出", errMsg(e)); }finally{endTask(taskId,signal);}
  };
  const saveSvg = () => exportResult("svg");
  const doExport = exportResult;

  /** 点击才把 SVG 收入资产库「矢量」分类（不再自动收录） */
  const collectSvg = async () => {
    if (!d.svg) return;
    if (d.productionReady === false && !window.confirm("这份 SVG 未通过生产质量门禁，仍要收入资产库吗？请先对比原图核对。")) return;
    const src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(d.svg)}`;
    const name = `智能矢量_${new Date().toLocaleTimeString("zh-CN", { hour12: false }).replace(/:/g, "-")}`;
    const it = await useAssets.getState().collect({ src, kind: "vector", name, model: "VTracer 智能矢量", nodeId: selId });
    toast(it ? "已收入资产库（矢量分类）" : "收入资产库失败", it ? "ok" : "err");
  };

  return (
    <div className="gen-panel">
      <div className="ed-main glass nowheel">
        <div className="gd-toolbar">
          <span className="ed-title">
            <IcVector size={15} /> 智能矢量
          </span>
          <ParamsPop icon={<IcFilter size={14} />} label="参数" title="矢量化参数（VTracer）">
            <VectorSmartControls value={d} disabled={running} onChange={patch => { if (useBoard.getState().nodes.find(n => n.id === selId)?.data.status !== "running") upd(selId, patch); }} />
          </ParamsPop>
          <button className="btn sm" disabled={running} onClick={() => void migrateLegacyVectorize(selId).catch(e => pushError("打开矢量重建", errMsg(e)))}>在矢量重建中打开</button>

          <span className="gd-toolbar-sp" />
          <button className="btn primary" disabled={running} onClick={() => void runFlow(selId)}>
            {running ? <IcLoading size={15} /> : <IcSparkles size={15} />}
            {running ? "转化中" : "矢量化"}
          </button>
        </div>
        {d.svg ? (
          <div className="ed-exports nodrag">
            <label>宽 mm <NumberInput className="input" type="number" min={1} max={20000} style={{width:82}} value={d.exportWidthMm??Math.round((d.resultW??1000)/96*25.4)} onChange={e=>upd(selId,{exportWidthMm:+e.target.value})}/></label>
            <PopSelect title="高清 PNG 倍率" triggerIcon value={String(d.exportScale??4)} options={[1,2,4,8].map(v=>({value:String(v),label:`${v} 倍 PNG`,icon:<IcImage size={14}/>}))} onChange={v=>upd(selId,{exportScale:+v})}/>
            <button className="btn sm" title="从矢量路径直接渲染高清 PNG，透明背景保留" onClick={()=>void doExport("png")}>高清 PNG</button>
            <span className="ed-exp-cap">导出</span>
            <button className="btn sm" title="保存 SVG 矢量文件" onClick={saveSvg}>
              <IcDownload size={13} /> SVG
            </button>
            <button
              className="btn sm"
              title="独立导出 EPS（印刷交换格式；渐变降级为纯填充，文字/位图不支持）"
              onClick={() => doExport("eps")}
            >
              EPS
            </button>
            <button
              className="btn sm"
              title="独立导出矢量 PDF，保留路径与毫米尺寸，无需 Illustrator"
              onClick={() => doExport("pdf")}
            >
              PDF
            </button>
            <button
              className="btn sm"
              disabled={!apps.illustrator}
              title={apps.illustrator ? "经 Illustrator 另存为原生 .ai" : "未检测到 Illustrator"}
              onClick={() => doExport("ai")}
            >
              AI
            </button>
            <button
              className="btn sm"
              disabled={!apps.coreldraw}
              title={apps.coreldraw ? "经 CorelDRAW 另存为原生 .cdr" : "未检测到 CorelDRAW"}
              onClick={() => doExport("cdr")}
            >
              CDR
            </button>
            <span className="ed-sep" />
            <button className="btn sm primary" title="以 SVG 格式存入资产库「矢量」分类" onClick={collectSvg}>
              <IcLibrary size={13} /> 收入资产库
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
