import { svgSourceUrl } from "../../core/vectorRebuild/svgSource";
import {beginTask,endTask} from '../../core/runControl';
import { exportSmartVector, type SmartVectorExportFormat } from '../../core/vectorRebuild/smartExport';
import { VectorSmartControls } from './VectorSmartControls';
import { VectorBackgroundLegacy } from './VectorBackgroundLegacy';
import { migrateLegacyVectorize } from '../../core/vectorRebuild/legacy';
import { NumberInput } from "../../ui/NumberInput";
import { SkinTextureMaskControl, SkinTextureStrength } from './SkinTextureControls';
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
import { ExternalDepBadge } from "../../ui/ExternalDepBadge";
import { collectUpstream, runFlow } from "../../core/runner";
import { enhanceTargetLong, estimateEnhanceResources } from "../../core/enhanceEstimate";
import { checkSeedvrAvailability, type SeedvrAvailability } from '../../core/enhanceSeedvr';
import { checkVosrAvailability, type VosrAvailability } from '../../core/enhanceVosr';
import { launchComfy, useComfyRuntime } from '../../core/comfyRuntime';
import { buildEnhanceModelRequest } from "../../core/nodeEdit";
import { useImageDims } from "../../core/imageInfo";
import { resolveModelCard, useSettings } from "../../core/stores/settingsStore";
import { ModelPicker } from "../../ui/ModelPicker";
import { PopSelect } from "../../ui/PopSelect";
import { NodeParamsPop } from "../../ui/NodeParamsPop";
import { NumInput, Switch, TxBadge } from "../../ui/kit";
import {
  IcBrush,
  IcClose,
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
  IcSuperResolution,
  IcVector,
  IcZap,
} from "../../ui/icons";
import { errMsg, isTauri } from "../../core/utils";
import { ENHANCE_ENGINES, isEnhanceEngineRetired } from "../../core/types";
import type { EnhanceLocalData, VectorizeData } from "../../core/types";
import { buildEnhanceNodeUpscalePatch, readEnhanceNodeUpscaleState, type EnhanceUpscaleNodeFields } from "./nodes/EnhanceLocalNode";
import { formatDetailWeightPercent } from "../../core/upscaleModes";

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

const ENH_ENGINE_ICONS = { upscale: IcUpscale, superResolution: IcSuperResolution, sparkles: IcSparkles, vector: IcVector, layers: IcLayers, brush: IcBrush };
export const ENH_ENGINE_OPTS = ENHANCE_ENGINES.filter(engine => !isEnhanceEngineRetired(engine.value)).map(engine => {
  const Icon = ENH_ENGINE_ICONS[engine.icon];
  return { ...engine, icon: <Icon size={15} />, disabled: (engine.value === 'hybrid' || engine.value === 'vosr') && !isTauri,
    desc: engine.value === 'hybrid' && !isTauri ? '需要桌面版：照片与渐变用本地像素放大' : engine.value === 'vosr' && !isTauri ? '需要桌面版与本机 ComfyUI、VOSR 插件及权重' : engine.desc };
});
const ENH_FOCUS_OPTS = [
  { value: 'detail', label: '细节纹理', icon: <IcSparkles size={15} /> },
  { value: 'face', label: '人物面部', icon: <IcIdCard size={15} /> },
  { value: 'none', label: '纯放大', desc: '提示模型保留原貌，仍会重绘细节', icon: <IcUpscale size={15} /> },
];
const ENH_SKIN_OPTS = [
  { value: 'off', label: '皮肤质感 · 关', icon: <IcClose size={15} /> },
  { value: 'light', label: '皮肤质感 · 轻', icon: <IcIdCard size={15} /> },
  { value: 'medium', label: '皮肤质感 · 中', icon: <IcSparkles size={15} /> },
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
const ENH_FORMAT_OPTS = [
  { value: "png", label: "PNG", desc: "无损 · 默认", icon: <TxBadge t="PNG" /> },
  { value: "tiff", label: "TIFF", desc: "印刷工作流", icon: <TxBadge t="TIFF" wide /> },
  { value: "jpeg", label: "JPEG", desc: "有损 · 体积小", icon: <TxBadge t="JPEG" wide /> },
];
export function EnhanceConfigPanel() {
  const selId = useSelId("enhanceLocal");
  const node = useBoard((s) => (selId ? s.nodes.find((n) => n.id === selId) : undefined));
  // 与运行器同序，包含组内图片、跳过文字与按画布位置排序的多图输入；只返回稳定字符串。
  const input = useBoard(() => selId ? collectUpstream(selId).images[0] : undefined);
  const inputDims = useImageDims(input);
  const overlap = useSettings((s) => s.settings.enhance.tileOverlap);
  useSettings(s => s.settings.models);
  const comfyHost = useSettings(s => s.settings.comfy.host);
  const launching = useComfyRuntime(s => s.launching || s.selecting);
  const comfyLauncher = useComfyRuntime(s => !!s.launcher);
  const [seedvrStatus, setSeedvrStatus] = useState<SeedvrAvailability>();
  const [vosrStatus, setVosrStatus] = useState<VosrAvailability>();
  const engine = (node?.data as EnhanceLocalData | undefined)?.engine ?? 'local';
  const retired = isEnhanceEngineRetired(engine);
  useEffect(() => {
    setSeedvrStatus(undefined);
    if (!selId || engine !== 'seedvr' || retired) return;
    const ctrl = new AbortController();
    void checkSeedvrAvailability({ host: comfyHost, signal: ctrl.signal }).then(s => { if (!ctrl.signal.aborted) setSeedvrStatus(s); }).catch(() => {});
    return () => ctrl.abort();
  }, [selId, engine, comfyHost, retired]);
  useEffect(() => {
    setVosrStatus(undefined);
    if (!selId || engine !== 'vosr') return;
    const ctrl = new AbortController();
    void checkVosrAvailability({ host: comfyHost, signal: ctrl.signal }).then(s => { if (!ctrl.signal.aborted) setVosrStatus(s); }).catch(() => {});
    return () => ctrl.abort();
  }, [selId, engine, comfyHost]);
  const upd = useBoard((s) => s.updateData);
  if (!selId || !node) return null;
  const d = node.data as EnhanceLocalData & EnhanceUpscaleNodeFields;
  const upscaleState = readEnhanceNodeUpscaleState(d);
  const boardId = useBoard.getState().activeId;
  const running = d.status === "running";
  const tObj = d.target as { mode?: "print"; wMm?: number; hMm?: number; dpi?: number };
  const isPrint = typeof d.target !== "string" && tObj.mode === "print";
  const print = isPrint ? { wMm: tObj.wMm ?? 0, hMm: tObj.hMm ?? 0, dpi: tObj.dpi ?? 300 } : null;
  const isCustom = typeof d.target !== 'string' && 'longEdge' in d.target;
  const targetKey = typeof d.target === "string" ? d.target : isPrint ? "print" : "custom";
  const pxW = print ? Math.round((print.wMm / 25.4) * print.dpi) : 0;
  const pxH = print ? Math.round((print.hMm / 25.4) * print.dpi) : 0;
  const estimate = inputDims && (engine === 'local' || engine === 'hybrid') ? estimateEnhanceResources(inputDims.w, inputDims.h, d, overlap) : null;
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
          {!retired ? (
            <span className="nt-seg nodrag" role="group" aria-label="底部超分语义档位">
              <button
                type="button"
                className={upscaleState.mode === "fidelity-hd" ? "on" : ""}
                disabled={running}
                onClick={() => upd(selId, buildEnhanceNodeUpscalePatch(d, { mode: "fidelity-hd" }))}
              >
                原图超清
              </button>
              <button
                type="button"
                className={upscaleState.mode === "more-detail" ? "on" : ""}
                disabled={running}
                onClick={() => upd(selId, buildEnhanceNodeUpscalePatch(d, { mode: "more-detail" }))}
              >
                更多细节{upscaleState.mode === "more-detail" ? ` ${formatDetailWeightPercent(upscaleState.detailWeight)}` : ""}
              </button>
            </span>
          ) : null}
          <PopSelect triggerIcon up title="方式" aria-label="方式" value={engine} options={ENH_ENGINE_OPTS}
            placeholder={retired ? ENHANCE_ENGINES.find(item => item.value === engine)?.label + '（已下架）' : undefined}
            disabled={running} onChange={value => upd(selId, { engine: value as EnhanceLocalData['engine'], blockedReason: undefined })} />
          <PopSelect
            triggerIcon
            up
            title="目标尺寸"
            aria-label="目标尺寸"
            value={targetKey}
            disabled={retired}
            options={engine === 'local' ? ENH_TARGET_OPTS : ENH_TARGET_OPTS.map(o => o.value === '16k' ? { ...o, desc: '按当前方式处理，受目标像素与设备限制' } : o)}
            onChange={(v) => {
              if (v === "print") upd(selId, { target: { mode: "print", wMm: 1000, hMm: 700, dpi: 300 } });
              else if (v === 'custom') upd(selId, { target: { longEdge: enhanceTargetLong(d.target) } });
              else upd(selId, { target: v as "4k" | "8k" | "16k" });
            }}
          />
          <PopSelect
            triggerIcon
            up
            title="输出格式"
            aria-label="输出格式"
            value={engine === 'vector' ? 'png' : d.outputFormat}
            disabled={engine === 'vector' || retired}
            options={ENH_FORMAT_OPTS}
            onChange={(v) => upd(selId, { outputFormat: v as EnhanceLocalData["outputFormat"] })}
          />
          {engine === 'vosr' ? <PopSelect triggerIcon up title="皮肤质感" aria-label="皮肤质感" value={d.skinTexture ?? 'off'} options={ENH_SKIN_OPTS}
            disabled={running || !isTauri} onChange={value => upd(selId, { skinTexture: value as EnhanceLocalData['skinTexture'] })} /> : null}
          <ParamsPop icon={<IcGear size={14} />} label="高级" title={engine === 'vosr' ? '皮肤质感 · 本机 FaceUpDAT' : engine === 'model' ? '模型重绘参数 · 按次计费' : engine === 'seedvr' ? 'SeedVR2 模型参数' : engine === 'vector' ? '矢量颜色参数' : engine === 'hybrid' ? '分区放大 · 本地像素与平面矢量' : '输出位深与分块大小'}>
            {retired ? <div className="gp-foot">此方式已下架，旧参数与成品保留。请先在「方式」中选择 VOSR 超分或本地放大。</div> : engine === 'vosr' ? <>
              <SkinTextureStrength value={d.skinTextureStrength} disabled={running || !isTauri} onChange={value => upd(selId, { skinTextureStrength: value })} />
              <div className="gp-foot">皮肤区域：{d.skinTextureMask ? d.skinTextureMask.source === input ? '手工选区' : '原图已变化，请重画或恢复自动' : '自动检测'}；可在下方工具栏「调整皮肤区」。</div>
              <div className="gp-foot">{isTauri ? '仅开启皮肤质感后处理；0 强度保留 VOSR 底图。调整皮肤区只保存选区，点击增强才执行。' : '皮肤质感和手工皮肤区仅桌面版支持。'}</div>
            </> : engine === 'model' ? <>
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
            {engine !== "hybrid" && d.outputFormat !== "jpeg" ? (
              <div className="ed-switch-row">
                <span>
                  16 位 PNG / TIFF<em>保留原稿细微色阶与透明度，模型按 8 位采样</em>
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
          {engine === 'vosr' ? <SkinTextureMaskControl source={input} dims={inputDims} value={d.skinTextureMask} disabled={running || !isTauri}
            onChange={value => {
              const current = useBoard.getState();
              if (current.activeId === boardId && current.nodes.some(n => n.id === selId && n.type === 'enhanceLocal' && n.data.engine === 'vosr') && collectUpstream(selId).images[0] === input) upd(selId, { skinTextureMask: value });
            }} /> : null}
          <span className="gd-toolbar-sp" />
          <button className="btn primary" disabled={running || ((engine === 'hybrid' || engine === 'vosr') && !isTauri)} onClick={() => retired ? toast('此方式已下架，请先选择新的放大方式', 'err') : void runFlow(selId)}>
            {running ? <IcLoading size={15} /> : <IcSparkles size={15} />}
            {running ? `增强中${d.progressPct === undefined ? '…' : ` ${d.progressPct}%`}` : "增强"}
          </button>
        </div>
        {isCustom && !retired ? <div className="enh-print nodrag">
          <label>长边(px)<NumInput className="input sm enh-long-edge" min={64} max={32768} value={enhanceTargetLong(d.target)}
            onCommit={longEdge => upd(selId, { target: { longEdge } })} /></label>
          <span className="enh-px">保留原图比例 · 编辑菜单按原图倍率精确换算</span>
        </div> : null}
        {isPrint && print && !retired ? (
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
        {retired ? <div className="gp-foot enh-engine-status" role="status">
          <span>{ENHANCE_ENGINES.find(item => item.value === engine)?.label}（已下架）</span>
          <span>旧节点参数只读，历史成品与报告保留。此方式已下架，请先选择新的放大方式。</span>
        </div> : engine === 'vosr' ? <div className="gp-foot enh-engine-status" role="status">
          {/* 纯展示徽标：沿用面板已有的 VOSR 可用性检查结果，不另发探测 */}
          {vosrStatus ? <ExternalDepBadge kind="comfyui" detail="VOSR 2.0 超分需要本机 ComfyUI（含 Python）与 VOSR 插件"
            status={vosrStatus.ok ? 'ready' : vosrStatus.reason === 'offline' && comfyLauncher ? 'stopped' : 'missing'} /> : null}
          <span>{!isTauri ? '需要桌面版与本机 ComfyUI。' : !vosrStatus ? '正在检查本机 ComfyUI VOSR 2.0…' : vosrStatus.message}</span>
          <span>按目标选最小可达的 2–4 整数倍率，超过 4× 后重采样到目标；PNG 保留透明。</span>
          <span className="gp-hint">皮肤质感只给选中皮肤加有限的亮度细纹，眼、唇、眉、发际线不动；带噪点的照片可能带回颗粒，建议先看局部预览或用轻档。{!isTauri ? '皮肤质感仅桌面版支持。' : ''}</span>
          {d.outputFormat !== 'png' ? <span>{d.outputFormat === 'tiff' ? 'TIFF 沿用 8 位 RGB 白底输出，不保留 Alpha；透明素材请选择 PNG。' : 'JPEG 不保留 Alpha；透明素材请选择 PNG。'}</span> : null}
          <button className="btn sm" disabled={running} onClick={() => void checkVosrAvailability({ host: comfyHost, refresh: true }).then(setVosrStatus).catch(e => toast(errMsg(e), 'err'))}>重新检查</button>
        </div> : engine === 'hybrid' ? <div className="gp-foot enh-engine-status" role="status">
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
    const src = svgSourceUrl(d.svg);
    const name = `智能矢量_${new Date().toLocaleTimeString("zh-CN", { hour12: false }).replace(/:/g, "-")}`;
    const it = await useAssets.getState().collect({ src, kind: "vector", name, model: "VTracer 智能矢量", nodeId: selId, deduplicate:true });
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
          {d.svg ? <NodeParamsPop icon={<IcVector size={14} />} label="背景调整" title="矢量背景调整" layerClassName="vector-background-dialog" up>
            <VectorBackgroundLegacy nodeId={selId} />
            <p className="gp-hint">保存后可用画布撤销恢复原矢量。</p>
          </NodeParamsPop> : null}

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
            <ExternalDepBadge kind="illustrator" status={apps.illustrator ? "ready" : "missing"}
              detail={apps.illustrator ? "本机 Adobe Illustrator 已检测到，可另存为原生 .ai" : "未检测到本机 Adobe Illustrator，点击前往设置入口"} />
            <button
              className="btn sm"
              disabled={!apps.coreldraw}
              title={apps.coreldraw ? "经 CorelDRAW 另存为原生 .cdr" : "未检测到 CorelDRAW"}
              onClick={() => doExport("cdr")}
            >
              CDR
            </button>
            <ExternalDepBadge kind="coreldraw" status={apps.coreldraw ? "ready" : "missing"}
              detail={apps.coreldraw ? "本机 CorelDRAW 已检测到，可另存为原生 .cdr" : "未检测到本机 CorelDRAW，点击前往设置入口"} />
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
