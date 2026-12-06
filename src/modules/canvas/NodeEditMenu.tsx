/**
 * 悬浮工具条「编辑」— 图片编辑与下游高清处理入口：
 *   聚焦裁剪：进入图上框选（EditSurface），本胶囊变为比例/确认条，确认后裁出局部生成新图片节点；
 *   局部重绘：进入图上蒙版涂抹，本胶囊变为工具条（工具/笔刷/提示词/通道/运行），结果就地写回；
 *   高清增强：弹卡调参后新建下游放大节点，由用户点击增强；扩图 / 尺寸调整仍就地写回；
 *   视频节点：视频配音（产物是新音轨视频，仍派生下游节点）。
 */
import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import { outPortType, useBoard } from "../../core/stores/boardStore";
import { evenSplit, toast, useUi } from "../../core/stores/uiStore";
import { applyCropToNewNode, applyDenoiseLocal, applyGridSplitFractional, applyInpaint, applyMark, applyOutpaint, applyResize, createStoryboardGroup, nodeMainImage, redrawElementImage, retouchElementText, saveNodeImageToAssets, spawnAiPresetNode } from "../../core/nodeEdit";
import { enhanceTargetForFactor } from "../../core/enhanceEstimate";
import { AI_PRESETS, AI_PRESET_GROUPS, type AiPreset } from "../../core/aiPresets";
import { collectUpstreamParts } from "../../core/runner";
import { imageDims } from "../../core/imageInfo";
import { abortNode, useRunTasks } from "../../core/runControl";
import { isTauri } from "../../core/utils";
import { ModelPicker } from "../../ui/ModelPicker";
import { NumberInput } from "../../ui/NumberInput";
import { resolveModelCard, useSettings } from "../../core/stores/settingsStore";
import { gptMarkupSupport, imageFamily, nearestAspect } from "../../core/modelMeta";
import { brushLimit, outpaintGeometry, gptOutpaintSize, editComposePlan } from "../../core/maskCanvas";
import { PopLayer, PopSelect } from "../../ui/PopSelect";
import { NumInput } from "../../ui/kit";
import { IcCaption } from "../../ui/icons";
import {SemanticCutoutCard} from './SemanticCutoutCard';
import {
  IcBlurSharpen, IcScissors, IcPoster, IcSuperResolution, IcToolbox, IcRefresh, IcArrowL, IcBox, IcBrush, IcCheck, IcChevronD, IcClose, IcCrop, IcDub, IcEnhance, IcExpand, IcGrid, IcIdCard, IcImage, IcLayers, IcLibrary, IcLoading, IcMarkup, IcOrbit, IcPerson, IcPose, IcResize, IcScan, IcTag, IcText, IcTimer, IcTrash, IcUndo, IcUpscale, IcVector, IcWand,
} from "../../ui/icons";
import type { EditChannel, ImageData, NodeKind, OutpaintPads, ResizeParams } from "../../core/types";
import "./nodeEditMarkup.css";
import { isStickerPreset } from "../../core/stickerPresets";

const TextureCleanupCard = lazy(() => import('./TextureCleanupCard').then(module => ({ default: module.TextureCleanupCard })));
const MaskedTextureDialog = lazy(() => import('./MaskedTextureDialog'));
const ReplicaLayoutDrawer = lazy(() => import('./ReplicaLayoutDrawer'));
const CaptionBar = lazy(() => import('./CaptionBar').then(module => ({ default: module.CaptionBar })));
const StickerPresetCard = lazy(() => import('./StickerPresetCard').then(module => ({ default: module.StickerPresetCard })));
const StickerSplitButton = lazy(() => import('./StickerSplitButton').then(module => ({ default: module.StickerSplitButton })));
const BlurSharpenBar = lazy(() => import('./BlurSharpenBar').then(module => ({ default: module.BlurSharpenBar })));

/* ================= 主入口：按会话/输出类型决定渲染什么 ================= */

export function NodeEditMenu({ id }: { id: string }) {
  const me = useUi((s) => (s.mediaEdit?.nodeId === id ? s.mediaEdit : null));
  const out = useBoard((s) => {
    const n = s.nodes.find((x) => x.id === id);
    return n ? outPortType(n.type as NodeKind, n.data as Record<string, unknown>) : null;
  });
  const imageSrc = useBoard(s => nodeMainImage(s.nodes.find(n => n.id === id), s.nodes, s.edges));
  const [decodedSource, setDecodedSource] = useState<string>();
  useEffect(() => {
    const image = new Image(); let alive = true;
    image.onload = () => { if (alive && image.naturalWidth > 0 && image.naturalHeight > 0) setDecodedSource(imageSrc); };
    image.onerror = () => { if (alive) setDecodedSource(undefined); };
    if (imageSrc) image.src = imageSrc;
    return () => { alive = false; image.onload = image.onerror = null; image.src = ""; };
  }, [imageSrc]);
  const isComposite = useBoard((s) => s.nodes.find(n => n.id === id)?.type === "sceneComposite");

  // 合成输出由可编辑几何决定；这里只提供收录，不开放通用原位重绘。
  if (isComposite) return imageSrc ? <EditMenuButton id={id} imageValid={decodedSource === imageSrc} saveOnly /> : null;
  if (me?.mode === "blurSharpen") return <Suspense fallback={<span className="gp-hint" role="status">正在加载模糊锐化…</span>}><BlurSharpenBar id={id} /></Suspense>;
  if (me?.mode === "caption") return <Suspense fallback={<span className="gp-hint" role="status">正在加载配字…</span>}><CaptionBar id={id} /></Suspense>;
  if (me?.mode === "crop") return <CropBar id={id} />;
  if (me?.mode === "gridsplit") return <GridSplitBar id={id} />;
  if (me?.mode === "inpaint") return <InpaintBar id={id} />;
  if (me?.mode === "mark") return <MarkBar id={id} />;
  if (imageSrc && out !== "image") return <EditMenuButton id={id} imageValid={decodedSource === imageSrc} saveOnly />;
  if (out === "video") return <><VideoDubButton id={id} /><VideoUpscaleMenu id={id} /></>;
  if (out === "image" && imageSrc) return <EditMenuButton id={id} imageValid={decodedSource === imageSrc} source={imageSrc} />;
  return null;
}

/* ================= 视频：既有视频配音（派生下游节点） ================= */

function VideoDubButton({ id }: { id: string }) {
  const spawn = () => {
    const s = useBoard.getState();
    const exist = s.edges.find((e) => e.source === id && s.nodes.find((n) => n.id === e.target)?.type === "videoDub");
    if (exist) {
      s.onNodesChange([{ type: "select", id: exist.target, selected: true }]);
      toast("画布上已有该处理节点，已为你选中", "ok");
      return;
    }
    s.spawnEdit(id, "videoDub");
  };
  return (
    <button className="nt-btn" title="视频配音：在下游新建配音节点（翻译/换音轨）" onClick={spawn}>
      <IcDub size={14} /> 视频配音
    </button>
  );
}

/** 保留已有配音按钮；视频编辑菜单只创建下游节点，不自动执行。 */
function VideoUpscaleMenu({id}:{id:string}) {
  const [open,setOpen]=useState(false),anchor=useRef<HTMLDivElement>(null);
  return <div className="pop-wrap" ref={anchor}>
    <button className={`nt-btn ${open?'on':''}`} aria-label="编辑视频" title="编辑视频" onClick={()=>setOpen(v=>!v)}><IcWand size={14}/> 编辑 <IcChevronD size={12}/></button>
    {open?<PopLayer anchorRef={anchor} onClose={()=>setOpen(false)} className="ne-menu-pop">
      <EditTool label="视频放大（SeedVR2）" desc="右侧新建处理节点，设置后手动运行" icon={<IcUpscale/>} onClick={()=>{setOpen(false);useBoard.getState().spawnEdit(id,'videoEnhance');}}/>
    </PopLayer>:null}
  </div>;
}

/* ================= 图片：编辑菜单 + 参数卡 ================= */

type View = "menu" | "quality" | "enhance" | "denoise" | "texture" | "maskedTexture" | "replicaLayout" | "gridUpscale" | "outpaint" | "resize" | "gridAI" | "elemRedraw" | "elemText" | "cutout";

function EditMenuButton({ id, imageValid, source, saveOnly = false }: { id: string; imageValid: boolean; source?: string; saveOnly?: boolean }) {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<View>("menu");
  const [nativeTiff, setNativeTiff] = useState<string>();
  useEffect(() => {
    if (!isTauri || !open || view !== 'quality' || imageValid || !source) return;
    const abort = new AbortController();
    void import('../../core/localEnhanceInput').then(m => m.localTiffSourceHint(source, abort.signal))
      .then(ok => { if (!abort.signal.aborted) setNativeTiff(ok ? source : undefined); })
      .catch(() => { if (!abort.signal.aborted) setNativeTiff(undefined); });
    return () => abort.abort();
  }, [open, view, imageValid, source]);
  const navigation=useUi(s=>s.nodeEditNavigation);
  useEffect(()=>{if(navigation?.nodeId===id){setView(navigation.view as View);setOpen(true);useUi.setState({nodeEditNavigation:null});}},[navigation,id]);
  const wrapRef = useRef<HTMLDivElement>(null);
  const openMediaEdit = useUi((s) => s.openMediaEdit);
  // 元素图层元数据：元素工坊拆解产物才有的「元素重绘 / 改字」专属入口
  const elemMeta = useBoard((s) => (s.nodes.find((n) => n.id === id)?.data as ImageData | undefined)?.elemMeta ?? null);
  const nodeRunning = useBoard(s => s.nodes.find(n => n.id === id)?.data.status === 'running');
  const close = () => {
    if (useUi.getState().mediaEdit?.mode === "outpaint") useUi.getState().closeMediaEdit();
    setOpen(false);
    setView("menu");
  };
  useEffect(() => () => {
    const ui = useUi.getState();
    if (ui.mediaEdit?.nodeId === id && ui.mediaEdit.mode === 'outpaint') ui.closeMediaEdit();
  }, [id]);
  return (
    <div ref={wrapRef} className="pop-wrap">
      <button className={`nt-btn ${open ? "on" : ""}`} title={saveOnly ? "保存当前成品到资产库" : "直接编辑这张图片（标记/裁剪/重绘/扩图/尺寸/增强）"} onClick={() => { if (open) close(); else setOpen(true); }}>
        <IcWand size={14} />
        编辑
        <IcChevronD size={12} className="chev" />
      </button>
      {open && (view === "replicaLayout" || view === "gridUpscale") ? <Suspense fallback={<span role="status">正在打开排版与选格高清…</span>}><ReplicaLayoutDrawer id={id} initialTab={view === "gridUpscale" ? "grid-upscale" : "replica"} onClose={close}/></Suspense> : open && view === "maskedTexture" ? <Suspense fallback={<span role="status">正在打开蒙版去纹理…</span>}><MaskedTextureDialog id={id} onClose={close}/></Suspense> : open ? (
        <PopLayer anchorRef={wrapRef} onClose={close} className={view === "menu" ? "ne-menu-pop" : view === "gridAI" ? "ne-ai-pop" : view === "outpaint" ? "ne-pop gp-scope ne-outpaint" : "ne-pop"}>
          <span hidden data-run-editor-node={id} data-run-editor-view={view}/>
          {view === "menu" ? (
            <div className="ne-tools" data-run-editor-node={id} data-run-editor-view={view}>
              {saveOnly ? <EditTool label="存入资产库" desc="收录当前成品，保留原图与历史资产" icon={<IcLibrary />} disabled={!imageValid || nodeRunning} disabledReason={nodeRunning ? "请等待本次处理结束后再收录" : "当前图片尚未加载或加载失败"} onClick={() => { close(); void saveNodeImageToAssets(id); }} /> : <><div className="ne-section-label">创作</div>
              <div className="ne-menu2">
                <EditTool label="拆件重绘" desc="立体转平面、识别框选、逐件高清" icon={<IcLayers />} onClick={() => { close(); useUi.setState({layerEditorMode:"quick",quickElementStep:null}); useUi.getState().setLayerEditorNodeId(id); }} />
                <EditTool label="1:1 还原排版" desc="矢量优先 + 智能对象 + 3mm 出血送 PS/CDR/AI" icon={<IcPoster />} disabled={!imageValid || nodeRunning} disabledReason={nodeRunning ? "请等待本次处理结束" : "当前图片尚未加载或加载失败"} onClick={() => setView("replicaLayout")} />
                <EditTool label="高清" desc="放大与清理工具" icon={<IcEnhance />} onClick={() => setView("quality")} />
                <EditTool label="局部重绘" desc="涂选区域，修改画面" icon={<IcBrush />} onClick={() => { close(); openMediaEdit(id, "inpaint"); }} />
                <EditTool label="模糊锐化" desc="高斯模糊或锐化，可只处理涂选区域" icon={<IcBlurSharpen />} disabled={!imageValid || nodeRunning} disabledReason={nodeRunning ? "请等待本次处理结束" : "当前图片尚未加载或加载失败"} onClick={() => { close(); openMediaEdit(id, "blurSharpen"); }} />
                <EditTool label="蒙版去纹理" desc="涂背景，原位比较保边去纹和局部重绘" icon={<IcLayers />} disabled={!imageValid || nodeRunning} disabledReason="请等待源图加载完成" onClick={() => setView("maskedTexture")} />
                <EditTool label="抠图" desc="输入人物、物品等关键词，保留透明主体" icon={<IcScissors />} onClick={() => setView('cutout')} />
                <EditTool label="创意模板" desc="分镜、机位与设定图" icon={<IcPoster />} onClick={() => setView("gridAI")} />
                <EditTool disabled={!imageValid} disabledReason="当前图片尚未加载或加载失败，请先提供有效图片" label="矢量重建" desc="描摹/重绘为可编辑 SVG" icon={<IcVector />} onClick={() => { close(); useUi.getState().setVectorRebuildNodeId(id); }} />
                {elemMeta && <EditTool label="重绘元素" desc="重画当前透明图层" icon={<IcRefresh />} onClick={() => setView("elemRedraw")} />}
                {elemMeta?.role === "text" && elemMeta.text && <EditTool label="改字" desc="模型重绘字形，保留风格" icon={<IcText />} onClick={() => setView("elemText")} />}
              </div>
              <div className="ne-section-label">整理</div>
              <div className="ne-menu2">
                <EditTool label="裁剪" desc="框选局部，另存图片" icon={<IcCrop />} onClick={() => { close(); openMediaEdit(id, "crop"); }} />
                <EditTool label="切图" desc="宫格拆分，创建分镜组" icon={<IcGrid />} onClick={() => { close(); openMediaEdit(id, "gridsplit"); }} />
                <EditTool label="选格高清" desc="点选宫格单格或多格，无损裁切并超分" icon={<IcSuperResolution />} disabled={!imageValid || nodeRunning} disabledReason={nodeRunning ? "请等待本次处理结束" : "当前图片尚未加载或加载失败"} onClick={() => setView("gridUpscale")} />
                <EditTool label="扩图" desc="向四周延展画面" icon={<IcExpand />} onClick={() => { openMediaEdit(id, "outpaint"); setView("outpaint"); }} />
                <EditTool label="标记" desc="画笔、点位与框选" icon={<IcTag />} onClick={() => { close(); openMediaEdit(id, "mark"); }} />
                <EditTool label="配字" desc="本机字体排字，免费生成新图片" icon={<IcCaption />} onClick={() => { close(); openMediaEdit(id, "caption"); }} />
              </div>
              <details className="ne-more">
                <summary><IcToolbox size={14} /> 更多工具 <IcChevronD size={12} /></summary>
                <div className="ne-menu2">
                  <EditTool label="尺寸" desc="调整像素，不增加细节" icon={<IcResize />} onClick={() => setView("resize")} />
                  <EditTool label="存入资产库" desc="收录当前成品，保留原图与历史资产" icon={<IcLibrary />} disabled={!imageValid || nodeRunning} disabledReason={nodeRunning ? "请等待本次处理结束后再收录" : "当前图片尚未加载或加载失败"} onClick={() => { close(); void saveNodeImageToAssets(id); }} />
                </div>
              </details></>}
            </div>
          ) : view === 'cutout' ? <SemanticCutoutCard id={id} onBack={()=>setView('menu')} onDone={close}/> : view === "quality" ? (
            <><CardHead title="高清" onBack={() => setView("menu")} /><div className="ne-quality">
              <EditTool label="本地去噪" desc="自动清理全图颗粒与杂色，保留原尺寸" icon={<IcWand />} disabled={!isTauri || !imageValid || nodeRunning} disabledReason={!isTauri ? "本地去噪需要桌面版" : "请等待原图就绪"} onClick={() => { close(); void applyDenoiseLocal(id, 55); }} />
              <EditTool label="蒙版去纹理" desc="涂选背景，在原位对比清理效果" icon={<IcLayers />} disabled={!imageValid || nodeRunning} disabledReason="请等待原图就绪" onClick={() => setView("maskedTexture")} />
              <EditTool label="本地放大" desc="自动检测规则波纹，再放大到目标尺寸" icon={<IcUpscale />} disabled={!isTauri || (!imageValid && (!source || nativeTiff !== source)) || nodeRunning} disabledReason={!isTauri ? "本地放大需要桌面版" : "请等待原图就绪"} onClick={() => { close(); useBoard.getState().spawnEdit(id, "enhanceLocal"); }} />
              <EditTool label="参考图重绘" desc="从原图、光影和线稿准备重绘参考" icon={<IcBrush />} disabled={!imageValid || nodeRunning} disabledReason="请等待原图就绪" onClick={() => setView("texture")} />
            </div></>
          ) : view === "texture" ? <Suspense fallback={<span role="status">正在打开去纹理…</span>}><TextureCleanupCard id={id} onBack={() => setView("quality")} onDone={close} onMask={() => setView("maskedTexture")}/></Suspense> : view === "enhance" ? (
            <EnhanceCard id={id} onBack={() => setView("menu")} onDone={close} />
          ) : view === "denoise" ? (
            <DenoiseCard id={id} onBack={() => setView("quality")} onMask={() => setView("maskedTexture")} />
          ) : view === "outpaint" ? (
            <OutpaintCard id={id} onBack={() => { useUi.getState().closeMediaEdit(); setView("menu"); }} onDone={close} />
          ) : view === "gridAI" ? (
            <AiPresetMenu id={id} onDone={close} />
          ) : view === "elemRedraw" ? (
            <ElemRedrawCard id={id} onBack={() => setView("menu")} onDone={close} />
          ) : view === "elemText" ? (
            <ElemTextCard id={id} orig={elemMeta?.text ?? ""} onBack={() => setView("menu")} onDone={close} />
          ) : (
            <ResizeCard id={id} onBack={() => setView("menu")} onDone={close} />
          )}
        </PopLayer>
      ) : null}
    </div>
  );
}

function EditTool({ label, desc, icon, onClick, disabled, disabledReason }: { label: string; desc: string; icon: ReactNode; onClick: () => void; disabled?: boolean; disabledReason?: string }) {
  return <button className="pop-item" disabled={disabled} title={disabled ? disabledReason : desc} onClick={onClick}><span className="pi-icon">{icon}</span><span className="pi-text"><span className="pi-label">{label}</span><span className="pi-desc">{desc}</span></span></button>;
}

/** 参数卡头部：返回箭头 + 标题 */
function CardHead({ title, onBack }: { title: string; onBack: () => void }) {
  return (
    <div className="pop-title gd-more-head">
      <button className="icon-btn" title="返回" onClick={onBack}>
        <IcArrowL size={13} />
      </button>
      {title}
    </div>
  );
}

/** 运行按钮（带 running 态） */
function RunBtn({ id, label, onRun, disabled }: { id: string; label: string; onRun: () => void; disabled?: boolean }) {
  const running = useBoard((s) => s.nodes.find((n) => n.id === id)?.data.status === "running");
  return (
    <button className="btn primary" disabled={!!running || disabled} style={{ opacity: running || disabled ? 0.6 : 1 }} onClick={onRun}>
      {running ? <IcLoading size={15} /> : <IcCheck size={15} />}
      {running ? "处理中…" : label}
    </button>
  );
}

/* ---------- 本地去噪 ---------- */
function DenoiseCard({ id, onBack, onMask }: { id: string; onBack: () => void; onMask: () => void }) {
  const [strength, setStrength] = useState(55);
  const running = useRunTasks((s) => s.tasks["media:" + id]?.kind === "本地去噪");
  const nodeRunning = useBoard((s) => s.nodes.find((n) => n.id === id)?.data.status === "running");
  const disabled = !isTauri || running || !!nodeRunning;
  return (
    <>
      <CardHead title="本地去噪" onBack={onBack} />
      <div className="gp-sec-title">强度<span className="gp-hint">适合散布的随机颗粒</span></div>
      <label className="ne-inline nodrag" title="调整自动去噪强度">
        <span>强度</span>
        <NumInput className="input" aria-label="去噪强度（1–100%）" min={1} max={100} value={strength} onCommit={(n) => setStrength(Math.max(1, Math.min(100, Math.round(n))))} />
        <span>%</span>
      </label>
      <button className="btn primary" aria-label="运行本地去噪" disabled={disabled} style={{ opacity: disabled ? 0.6 : 1 }} onClick={() => void applyDenoiseLocal(id, strength)}>
        {running ? <IcLoading size={15} /> : <IcCheck size={15} />}{running ? "处理中…" : "去噪"}
      </button>
      {running ? <button className="btn" aria-label="取消本地去噪" title="只取消本次本地去噪，不停止其他编辑任务" onClick={() => abortNode("media:" + id)}><IcClose size={14} /> 取消</button> : null}
      <button className="btn" disabled={running || !!nodeRunning} onClick={onMask}>处理局部细纹…</button>
      <details className="gp-foot"><summary>强度与模型</summary>强度是去噪结果的混合比例。保留原图尺寸与色彩配置，自动检测颗粒并保边处理。</details>
    </>
  );
}

/* ---------- 高清增强 ---------- */
function EnhanceCard({ id, onBack, onDone }: { id: string; onBack: () => void; onDone: () => void }) {
  const [factor, setFactor] = useState(2);
  const [focus, setFocus] = useState<"detail" | "face" | "none">("detail");
  const { dims } = useEditDimensions(id);
  const create = async () => {
    const board = useBoard.getState(), src = nodeMainImage(board.nodes.find(n => n.id === id));
    if (!src) { toast('当前节点还没有可编辑的图片', 'err'); return; }
    try {
      const current = await imageDims(src);
      if (!current) throw Error('无法读取原图尺寸');
      if (useBoard.getState().activeId !== board.activeId || nodeMainImage(useBoard.getState().nodes.find(n => n.id === id)) !== src) return;
      const target = enhanceTargetForFactor(current.w, current.h, factor);
      board.spawnEdit(id, 'enhanceLocal');
      const created = useBoard.getState().nodes.find(n => n.selected && n.type === 'enhanceLocal' && n.id !== id);
      if (created) useBoard.getState().updateData(created.id, { engine: 'model', imageModelId: undefined, modelFocus: focus, target, status: 'idle' });
      onDone();
    } catch (error) { toast(error instanceof Error ? error.message : '新建放大节点失败', 'err'); }
  };
  return (
    <>
      <CardHead title="模型重绘" onBack={onBack} />
      <div className="gp-sec-title">放大倍率</div>
      <div className="gp-seg">
        {[2, 4].map((f) => (
          <button key={f} className={factor === f ? "on" : ""} onClick={() => setFactor(f)}>
            {f}×
          </button>
        ))}
      </div>
      <div className="gp-sec-title">
        增强侧重<span className="gp-hint">用绘画模型重画细节，按次计费</span>
      </div>
      <div className="gp-seg ne-enhance-options">
        {([["detail", "细节纹理"], ["face", "人物面部"], ["none", "纯放大"]] as const).map(([v, lab]) => (
          <button key={v} className={focus === v ? "on" : ""} onClick={() => setFocus(v)}>
            {lab}
          </button>
        ))}
      </div>
      <RunBtn
        id={id}
        label={`新建放大节点（${factor}×）`}
        disabled={!dims}
        onRun={() => void create()}
      />
      <div className="gp-foot">{dims ? `目标长边 ${Math.round(Math.max(dims.w, dims.h) * factor)}px，按倍率精确换算为尺寸档或自定义像素。` : '正在读取原图尺寸…'}创建后不自动运行；在底栏点「增强」才调用模型，原图保留。</div>
    </>
  );
}

/* ---------- 扩图 ---------- */
const OP_RATIOS = ["1:1", "4:3", "3:4", "16:9", "9:16"];

function useEditModel(modelId?: string) {
  useSettings(s => s.settings.models);
  try { return resolveModelCard("image", modelId); } catch { return null; }
}

function useEditDimensions(id: string) {
  const src = useBoard(s => nodeMainImage(s.nodes.find(n => n.id === id)));
  const [dims, setDims] = useState<{ w: number; h: number } | null>(null);
  useEffect(() => {
    let alive = true;setDims(null);
    if (src) void imageDims(src).then(d => { if (alive) setDims(d); }).catch(() => {});
    return () => { alive = false; };
  }, [src]);
  return { dims, src };
}

function OutpaintCard({ id, onBack, onDone }: { id: string; onBack: () => void; onDone: () => void }) {
  const [pads, setPads] = useState<OutpaintPads>({ left: .25, right: .25, up: 0, down: 0 });
  const [prompt, setPrompt] = useState("");
  const [horizontal, setHorizontal] = useState(true), [vertical, setVertical] = useState(true);
  const me = useUi(s => s.mediaEdit), patch = useUi(s => s.patchMediaEdit);
  const channel = me?.channel ?? "auto", preserve = me?.preserveOutpaint !== false;
  const card = useEditModel(me?.modelId);
  const { dims, src } = useEditDimensions(id);
  const expected = dims ? outpaintGeometry(dims, pads) : null;
  const family = card ? imageFamily(card) : null;
  const gpt25 = family === "gpt" && /gpt[-_]?image[-_]?2\.5(?:$|[-_])/i.test(card?.model ?? "");
  const requestSize = expected && gpt25 ? gptOutpaintSize(expected) : null;
  const instruct = channel === "instruct" || (channel === "auto" && family !== "gpt");
  const unsupported = channel === "mask" && card?.protocol === "gemini";
  const unsafe = dims && expected ? editComposePlan("outpaint", preserve, dims, expected, pads).reason : undefined;
  const changed = pads.left + pads.right + pads.up + pads.down > 0;
  const adjust = (side: keyof OutpaintPads, value: number) => setPads(p => {
    const next = { ...p, [side]: value };
    if (horizontal && (side === "left" || side === "right")) next.left = next.right = value;
    if (vertical && (side === "up" || side === "down")) next.up = next.down = value;
    return next;
  });
  const applyRatio = (r: string) => {
    if (!dims) return;
    const [a, b] = r.split(":").map(Number), target = a / b, current = dims.w / dims.h;
    const clamp = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 100) / 100;
    setPads(target > current
      ? { left: clamp((dims.h * target / dims.w - 1) / 2), right: clamp((dims.h * target / dims.w - 1) / 2), up: 0, down: 0 }
      : { left: 0, right: 0, up: clamp((dims.w / target / dims.h - 1) / 2), down: clamp((dims.w / target / dims.h - 1) / 2) });
  };
  const previewScale = expected ? Math.min(280 / expected.w, 110 / expected.h) : 1;
  return <>
    <CardHead title="扩图" onBack={onBack} />
    <div className="ne-out-preview" aria-label="扩图比例预览：原图与四周扩展区">
      {dims && expected ? <div className="ne-out-frame" style={{ width: expected.w * previewScale, height: expected.h * previewScale }}>
        <img alt="原图区域" src={src} style={{ left: expected.l * previewScale, top: expected.t * previewScale, width: dims.w * previewScale, height: dims.h * previewScale }} />
      </div> : <span>读取原图尺寸中…</span>}
    </div>
    <div className="ne-out-size"><span>期望画布</span><b>{expected ? `${expected.w} × ${expected.h}` : "—"}</b><small>色块为扩展区</small></div>
    <div className="gp-seg">{OP_RATIOS.map(r => <button key={r} title={`居中外扩至接近 ${r}（单边最多 100%）`} onClick={() => applyRatio(r)}>{r}</button>)}</div>
    <div className="ne-out-links">
      <label className="ne-edit-check"><input type="checkbox" checked={horizontal} onChange={e => { setHorizontal(e.target.checked);if (e.target.checked) setPads(p => ({ ...p, right: p.left })); }} />左右联动</label>
      <label className="ne-edit-check"><input type="checkbox" checked={vertical} onChange={e => { setVertical(e.target.checked);if (e.target.checked) setPads(p => ({ ...p, down: p.up })); }} />上下联动</label>
    </div>
    <div className="ne-out-sliders">{([["left", "左"], ["right", "右"], ["up", "上"], ["down", "下"]] as const).map(([side, label]) =>
      <label key={side} className="ne-slider nodrag"><span>{label}</span><input style={{backgroundSize: `${Math.max(0, Math.min(100, (Number(Math.round(pads[side] * 100)) - Number(0)) / (Number(100) - Number(0) || 1) * 100))}% var(--sp-1), 100% var(--sp-1)`}} type="range" className="range" min={0} max={100} step={5} value={Math.round(pads[side] * 100)} onChange={e => adjust(side, Number(e.target.value) / 100)} /><b>{Math.round(pads[side] * 100)}%</b></label>)}</div>
    <ModelPicker role="image" compact value={me?.modelId} onChange={modelId => patch({ modelId })} />
    {card?.protocol === "codex" ? <div className="ne-edit-hint">输出尺寸由 Codex 决定，通常低于原图</div> : null}
    {requestSize ? <div className="ne-edit-hint">{!requestSize.valid ? requestSize.reason : instruct
      ? `请求 ${requestSize.w}×${requestSize.h}${expected && (expected.w !== requestSize.w || expected.h !== requestSize.h) ? " · 已适配尺寸约束" : ""}${requestSize.experimental ? " · 实验性高分辨率" : ""}`
      : "GPT 2.5：真蒙版请求 auto，输出尺寸由模型决定"}</div> : family === "banana" && expected
      ? <div className="ne-edit-hint">{instruct ? `请求比例 ${nearestAspect(expected.w / expected.h)}，实际输出由模型决定` : "真蒙版请求 auto，实际输出由模型决定"}</div> : card?.protocol !== "codex" ? <div className="ne-edit-hint">实际输出尺寸由所选模型决定</div> : null}
    <label className="ne-edit-check" title="原图内部逐像素保留，仅在与新增区域相邻的边缘窄羽化；比例偏差或尺寸超限时保留模型输出"><input type="checkbox" checked={preserve} onChange={e => patch({ preserveOutpaint: e.target.checked })} />保留原图像素</label>
    {preserve && unsafe ? <div className="ne-edit-hint">{unsafe}，将保留模型输出</div> : null}
    <input className="input nodrag" placeholder="扩展区域想要什么（可留空）" value={prompt} onChange={e => setPrompt(e.target.value)} />
    <PopSelect title="模型通道" value={channel} options={[
      { value: "auto", label: "自动", icon: <IcWand size={14} /> },
      { value: "mask", label: "真蒙版", icon: <IcBrush size={14} /> },
      { value: "instruct", label: "指令式", icon: <IcText size={14} /> },
    ]} onChange={value => patch({ channel: value as EditChannel })} />
    {unsupported ? <div className="ne-edit-hint">Gemini 不支持真蒙版，请选择指令式</div> : null}
    <RunBtn id={id} label="扩图并写回" disabled={!dims || !card || !changed || unsupported || requestSize?.valid === false} onRun={() => {
      void applyOutpaint(id, pads, prompt, channel);onDone();
    }} />
  </>;
}

/* ---------- 尺寸调整 ---------- */
/* ---------- 元素重绘：透明图层 → 铺白底图生图 → 色键抠回透明 ---------- */
function ElemRedrawCard({ id, onBack, onDone }: { id: string; onBack: () => void; onDone: () => void }) {
  const [text, setText] = useState("");
  return (
    <>
      <CardHead title="元素重绘" onBack={onBack} />
      <textarea
        className="textarea nodrag nowheel"
        rows={3}
        placeholder="描述要怎么改（留空 = 保持原样提升质量），如：换成红色外套、帽子改成贝雷帽"
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <div className="gp-foot">重绘后自动抠回透明底写回本图层（Ctrl+Z 可撤销）；使用图像角色默认模型，计费。</div>
      <RunBtn
        id={id}
        label="重绘元素"
        onRun={() => {
          onDone();
          void redrawElementImage(id, text);
        }}
      />
    </>
  );
}

/* ---------- 改字：文字图层换内容，保字体风格 ---------- */
function ElemTextCard({ id, orig, onBack, onDone }: { id: string; orig: string; onBack: () => void; onDone: () => void }) {
  const [text, setText] = useState("");
  return (
    <>
      <CardHead title="改字" onBack={onBack} />
      <div className="gp-sec-title">
        原文<span className="gp-hint">{orig ? `「${orig}」` : "（未识别出原文）"}</span>
      </div>
      <textarea
        className="textarea nodrag nowheel"
        rows={2}
        placeholder="输入替换成的新文字"
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <div className="gp-foot">保持原字体、颜色与质感，只换文字内容；改完仍抠回透明图层。</div>
      <RunBtn
        id={id}
        label="替换文字"
        onRun={() => {
          onDone();
          void retouchElementText(id, text);
        }}
      />
    </>
  );
}

/* ================= 会话条：宫格切分（图上拖线调格 + 勾选宫格 → 拆出 / 分镜组） ================= */

function GridSplitBar({ id }: { id: string }) {
  const me = useUi((s) => s.mediaEdit);
  const sticker = useBoard(state => isStickerPreset(state.nodes.find(node => node.id === id)?.data.gridPresetId as string | undefined));
  const patch = useUi((s) => s.patchMediaEdit);
  const close = useUi((s) => s.closeMediaEdit);
  const [specOpen, setSpecOpen] = useState(false);
  const specRef = useRef<HTMLDivElement>(null);
  // 自定义宫格悬停选格器（1-5 行 × 1-5 列）
  const [hover, setHover] = useState<{ r: number; c: number } | null>(null);
  if (!me) return null;
  const rows = me.gridYs.length + 1;
  const cols = me.gridXs.length + 1;
  const total = rows * cols;
  const uniform = rows === cols && [2, 3, 4, 5].includes(rows);
  const applyGrid = (nr: number, nc: number) =>
    patch({ gridRows: nr, gridCols: nc, gridXs: evenSplit(nc), gridYs: evenSplit(nr), gridPicked: [] });
  const pickedCount = me.gridPicked.length;
  return (
    <>
      <div ref={specRef} className="pop-wrap">
        <button className={`nt-btn ${specOpen ? "on" : ""}`} title="宫格规格：预设等分，或悬停选自定义行列（应用后仍可在图上拖动微调）" onClick={() => setSpecOpen((v) => !v)}>
          <IcGrid size={14} /> {uniform ? `${rows * rows}宫格（${rows}×${rows}）` : `自定义 ${rows}×${cols}`}
          <IcChevronD size={12} className="chev" />
        </button>
        {specOpen ? (
          <PopLayer anchorRef={specRef} onClose={() => setSpecOpen(false)} className="ne-pop gs-spec-pop">
            <div className="gs-spec">
              <div className="pop-list">
                {[2, 3, 4, 5].map((n) => (
                  <button
                    key={n}
                    className={`pop-item ${uniform && rows === n ? "on" : ""}`}
                    onClick={() => {
                      applyGrid(n, n);
                      setSpecOpen(false);
                    }}
                  >
                    <span className="pi-icon"><IcGrid size={15} /></span>
                    <span className="pi-text">
                      <span className="pi-label">{n * n}宫格（{n}×{n}）</span>
                    </span>
                  </button>
                ))}
              </div>
              <div className="gs-picker">
                <div className="gs-picker-t">自定义宫格</div>
                <div className="gs-picker-grid" onPointerLeave={() => setHover(null)}>
                  {Array.from({ length: 25 }, (_, k) => {
                    const r = Math.floor(k / 5);
                    const c = k % 5;
                    const on = !!hover && r <= hover.r && c <= hover.c;
                    return (
                      <button
                        key={k}
                        className={`gs-pick-cell ${on ? "on" : ""}`}
                        aria-label={`${r + 1} 行 ${c + 1} 列`}
                        onPointerEnter={() => setHover({ r, c })}
                        onClick={() => {
                          applyGrid(hover ? hover.r + 1 : 3, hover ? hover.c + 1 : 3);
                          setSpecOpen(false);
                        }}
                      />
                    );
                  })}
                </div>
                <div className="gs-picker-n">{hover ? `${hover.r + 1} 行 × ${hover.c + 1} 列 · 点击应用` : "悬停选行列（1-5）"}</div>
              </div>
            </div>
          </PopLayer>
        ) : null}
      </div>
      <button className="nt-btn" title="切割线恢复等分（保留已勾选的格子）" onClick={() => patch({ gridXs: evenSplit(cols), gridYs: evenSplit(rows) })}>
        <IcUndo size={13} /> 重置均分
      </button>
      <button className="nt-btn" title="按原图行列顺序全选，建立无缝整体；不裁掉任何内容" onClick={() => { close(); void createStoryboardGroup(id, Array.from({ length: total }, (_, i) => `${Math.floor(i / cols)}-${i % cols}`), me.gridXs, me.gridYs); }}>
        <IcGrid size={14} /> 整图无缝拆组
      </button>
      {sticker && <Suspense fallback={<button className="nt-btn" disabled title="正在加载拆分工具"><IcLoading size={14} /> 拆出表情</button>}><StickerSplitButton id={id} /></Suspense>}
      <span className="nt-label" title="在图上点击格子按点击顺序勾选（再点取消）">
        已选 {pickedCount}/{total}
      </span>
      <button className="nt-btn" title="退出切分（Esc）" onClick={close}>
        <IcClose size={13} />
      </button>
      <button
        className="nt-btn"
        title={`按当前切割线拆出全部 ${total} 格（阅读序摆在原图下方）`}
        onClick={() => {
          close();
          void applyGridSplitFractional(id, me.gridXs, me.gridYs);
        }}
      >
        <IcCrop size={14} /> 全部拆出
      </button>
      <button
        className="nt-btn primary"
        title="把勾选的格子按点击顺序包成一个无边框分镜组（整组可拖动，每片与原图连线）"
        disabled={!pickedCount}
        style={{ opacity: pickedCount ? 1 : 0.5 }}
        onClick={() => {
          close();
          void createStoryboardGroup(id, me.gridPicked, me.gridXs, me.gridYs);
        }}
      >
        <IcCheck size={14} /> 创建分镜组{pickedCount ? `（${pickedCount}）` : ""}
      </button>
    </>
  );
}

/* ================= 参数卡：AI 模板（分类大面板 → 铺生成节点，LibTV「九宫格 ▾」同款动线） ================= */

function aiPresetIcon(p: AiPreset) {
  switch (p.id) {
    case "ai-after3":
    case "ai-before5":
      return <IcTimer size={15} />;
    case "ai-portrait":
      return <IcPerson size={15} />;
    case "ai-cinema":
      return <IcEnhance size={15} />;
    case "ai-pano":
      return <IcOrbit size={15} />;
    case "ai-face3":
      return <IcScan size={15} />;
    case "ai-char3":
      return <IcPose size={15} />;
    case "ai-char-sheet":
      return <IcIdCard size={15} />;
    case "ai-scene-sheet":
      return <IcImage size={15} />;
    case "ai-product-sheet":
      return <IcBox size={15} />;
    default:
      return <IcGrid size={15} />;
  }
}

function AiPresetMenu({ id, onDone }: { id: string; onDone: () => void }) {
  const [sticker, setSticker] = useState<AiPreset | null>(null);
  const pick = (p: AiPreset) => {
    if (isStickerPreset(p.gridPresetId)) { setSticker(p); return; }
    const upstreamText = collectUpstreamParts(id)
      .filter((x) => x.kind === "text")
      .map((x) => x.value)
      .join("\n")
      .trim();
    const nid = spawnAiPresetNode(id, p, upstreamText);
    onDone();
    if (nid)
      toast(
        p.kind === "grid"
          ? `已铺「${p.label}」生成节点：可补场景描述后点生成；出图后「编辑 → 宫格切分」勾选创建分镜组`
          : `已铺「${p.label}」生成节点：可直接生成，也可先补场景描述`,
        "ok",
      );
  };
  return (
    sticker ? <Suspense fallback={<div className="gp-hint" role="status">正在加载表情包设置…</div>}><StickerPresetCard key={sticker.id} id={id} preset={sticker} onBack={() => setSticker(null)} onDone={onDone} /></Suspense> : <div className="ai-menu" role="group" aria-label="AI 模板分类">
      {AI_PRESET_GROUPS.map((group) => (
        <div key={group} className="ai-col">
          <div className="ai-col-t">{group}</div>
          {AI_PRESETS.filter((p) => p.group === group).map((p) => (
            <button key={p.id} className="ai-item" title={p.desc} onClick={() => pick(p)}>
              <span className="ai-ic">{aiPresetIcon(p)}</span>
              <span className="ai-label">{p.label}</span>
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}

function ResizeCard({ id, onBack, onDone }: { id: string; onBack: () => void; onDone: () => void }) {
  const [params, setParams] = useState<ResizeParams>({ mode: "mp", mp: 1, sideRef: "long", sideLen: 1024, scalePct: 50 });
  const [dims, setDims] = useState<{ w: number; h: number } | null>(null);
  useEffect(() => {
    let on = true;
    const src = nodeMainImage(useBoard.getState().nodes.find((n) => n.id === id));
    if (src) void imageDims(src).then((d) => on && d && setDims(d));
    return () => {
      on = false;
    };
  }, [id]);
  const patch = (p: Partial<ResizeParams>) => setParams((v) => ({ ...v, ...p }));
  return (
    <>
      <CardHead title="尺寸调整" onBack={onBack} />
      <div className="gp-sec-title">
        方式<span className="gp-hint">{dims ? `原图 ${dims.w}×${dims.h}` : ""} · 本地重采样，不调模型</span>
      </div>
      <div className="gp-seg">
        {([["mp", "总像素"], ["side", "边长"], ["scale", "倍率"]] as const).map(([v, lab]) => (
          <button key={v} className={params.mode === v ? "on" : ""} onClick={() => patch({ mode: v })}>
            {lab}
          </button>
        ))}
      </div>
      {params.mode === "mp" ? (
        <label className="ne-slider nodrag" title="目标总像素（百万）">
          <span>像素</span>
          <input style={{backgroundSize: `${Math.max(0, Math.min(100, (Number(Math.round(params.mp * 10)) - Number(1)) / (Number(40) - Number(1) || 1) * 100))}% var(--sp-1), 100% var(--sp-1)`}} type="range" className="range" min={1} max={40} step={1} value={Math.round(params.mp * 10)} onChange={(e) => patch({ mp: Number(e.target.value) / 10 })} />
          <b>{params.mp.toFixed(1)}M</b>
        </label>
      ) : params.mode === "side" ? (
        <div className="ne-inline nodrag">
          <PopSelect
            value={params.sideRef}
            options={[
              { value: "long", label: "长边" },
              { value: "short", label: "短边" },
              { value: "width", label: "宽" },
              { value: "height", label: "高" },
            ]}
            onChange={(v) => patch({ sideRef: v as ResizeParams["sideRef"] })}
          />
          <NumInput className="input" min={16} max={8192} value={params.sideLen} onCommit={(n) => patch({ sideLen: n })} />
        </div>
      ) : (
        <label className="ne-slider nodrag" title="缩放百分比（100 = 原尺寸）">
          <span>倍率</span>
          <input style={{backgroundSize: `${Math.max(0, Math.min(100, (Number(params.scalePct) - Number(10)) / (Number(400) - Number(10) || 1) * 100))}% var(--sp-1), 100% var(--sp-1)`}} type="range" className="range" min={10} max={400} step={5} value={params.scalePct} onChange={(e) => patch({ scalePct: Number(e.target.value) })} />
          <b>{params.scalePct}%</b>
        </label>
      )}
      <RunBtn
        id={id}
        label="重采样并写回"
        onRun={() => {
          onDone();
          void applyResize(id, params);
        }}
      />
    </>
  );
}

/* ================= 会话条：聚焦裁剪（图上框选时替换工具条内容） ================= */

const CROP_ASPECTS: [string, string][] = [
  ["free", "自由"],
  ["1:1", "1:1"],
  ["3:2", "3:2"],
  ["2:3", "2:3"],
  ["4:3", "4:3"],
  ["3:4", "3:4"],
  ["16:9", "16:9"],
  ["9:16", "9:16"],
];

function CropBar({ id }: { id: string }) {
  const me = useUi((s) => s.mediaEdit);
  const patch = useUi((s) => s.patchMediaEdit);
  const close = useUi((s) => s.closeMediaEdit);
  if (!me) return null;
  return (
    <>
      <span className="nt-label">
        <IcCrop size={13} /> 框选裁剪
      </span>
      <PopSelect
        title="裁剪比例"
        value={me.aspect}
        options={CROP_ASPECTS.map(([v, lab]) => ({ value: v, label: lab }))}
        onChange={(v) => patch({ aspect: v, rect: undefined })}
      />
      <button className="nt-btn" title="清除当前框选，重新拖拽" disabled={!me.rect} style={{ opacity: me.rect ? 1 : 0.45 }} onClick={() => patch({ rect: undefined })}>
        <IcUndo size={13} /> 重选
      </button>
      <button className="nt-btn" title="退出裁剪（Esc）" onClick={close}>
        <IcClose size={13} /> 取消
      </button>
      <button
        className="nt-btn primary"
        title="把框选区域裁出为一个新的图片节点"
        disabled={!me.rect}
        style={{ opacity: me.rect ? 1 : 0.45 }}
        onClick={() => me.rect && void applyCropToNewNode(id, me.rect)}
      >
        <IcCheck size={14} /> 裁剪输出
      </button>
    </>
  );
}

/* ================= 会话条：局部重绘（图上涂抹时替换工具条内容） ================= */

/** 原图像素直径：数值精调、范围拖动与光标预览共用同一状态。 */
function BrushControl({ id }: { id: string }) {
  const brush = useUi(s => s.mediaEdit?.brush ?? 64), patch = useUi(s => s.patchMediaEdit);
  const { dims } = useEditDimensions(id), maximum = dims ? brushLimit(dims) : 2048;
  const set = (value: number) => patch({ brush: Math.max(4, Math.min(maximum, Math.round(value))) });
  return <label className="nt-brush ne-brush" title="笔刷直径（原图像素）；[ 缩小，] 放大">
    <span>笔刷大小</span><span className="ne-brush-dot" aria-hidden="true"><i style={{ width: `${Math.max(15, Math.min(100, brush / maximum * 100))}%`, height: `${Math.max(15, Math.min(100, brush / maximum * 100))}%` }} /></span>
    <input style={{backgroundSize: `${Math.max(0, Math.min(100, (Number(brush) - Number(4)) / (Number(maximum) - Number(4) || 1) * 100))}% var(--sp-1), 100% var(--sp-1)`}} aria-label="笔刷大小滑杆" type="range" className="range" min={4} max={maximum} step={1} value={brush} onChange={e => set(Number(e.target.value))} />
    <NumberInput aria-label="笔刷大小（原图像素）" className="input" min={4} max={maximum} value={brush} onChange={e => set(Number(e.target.value))} /><span>px</span>
  </label>;
}

function InpaintBar({ id }: { id: string }) {
  const me = useUi((s) => s.mediaEdit);
  const patch = useUi((s) => s.patchMediaEdit);
  const close = useUi((s) => s.closeMediaEdit);
  const running = useBoard((s) => s.nodes.find((n) => n.id === id)?.data.status === "running");
  const card = useEditModel(me?.modelId);
  const markupSupport = card ? gptMarkupSupport(card) : { supported: false, reason: "请先选择支持标注引导的绘画模型" };
  const markupUnavailable = me?.channel === "markup" && !markupSupport.supported;
  const [channelNotice, setChannelNotice] = useState("");
  useEffect(() => {
    if (me?.channel === "markup" && markupSupport.supported) { setChannelNotice(""); return; }
    if (!markupUnavailable) return;
    const message = `标注引导不可用：${markupSupport.reason ?? "当前型号不支持"}，已改为自动`;
    setChannelNotice(message);
    patch({ channel: "auto" });
    toast(message);
  }, [me?.channel, markupUnavailable, markupSupport.supported, markupSupport.reason, patch]);
  if (!me) return null;
  const markup = me.channel === "markup" && markupSupport.supported;
  return (
    <div className="ne-edit-session gp-scope">
      <span className="nt-label">
        <IcBrush size={13} /> 局部重绘
      </span>
      <span className="nt-seg">
        {([["brush", "涂抹"], ["rect", "框选"], ["ellipse", "椭圆"], ["eraser", "橡皮"]] as const).map(([v, lab]) => (
          <button key={v} title={v === "ellipse" ? "拖拽选椭圆；Shift 正圆，Alt 减选" : v === "rect" ? "拖拽框选；Alt 减选" : undefined} className={me.tool === v ? "on" : ""} onClick={() => patch({ tool: v })}>
            {lab}
          </button>
        ))}
      </span>
      {me.tool !== "rect" && me.tool !== "ellipse" ? <BrushControl id={id} /> : null}
      <input
        className="input nt-prompt nodrag"
        placeholder={markup ? "描述希望模型如何修改标注的位置" : "选区改成什么（留空 = 自然修复）"}
        value={me.prompt}
        onChange={(e) => patch({ prompt: e.target.value })}
      />
      <ModelPicker role="image" compact up value={me.modelId} onChange={modelId => patch({ modelId })} />
      {markup ? <span className="ne-edit-hint" title="标注引导不使用蒙版，结果直接采用模型输出，尺寸以模型返回为准">采用模型原始输出</span> : <label className="ne-edit-check" title="蒙版外逐像素保留，重绘区域使用缩放后的模型结果"><input type="checkbox" checked={me.preserveInpaint} onChange={e => patch({ preserveInpaint: e.target.checked })} />保持原图尺寸</label>}
      {card?.protocol === "codex" ? <span className="ne-edit-hint" title="输出尺寸由 Codex 决定，通常低于原图">Codex 输出通常低于原图 ⓘ</span> : null}
      <PopSelect
        title="模型通道"
        aria-label="模型通道"
        triggerIcon
        value={me.channel}
        options={[
          { value: "auto", icon: <IcWand size={14} />, label: "自动", desc: "GPT 系走真蒙版，其余走指令式" },
          { value: "mask", icon: <IcBrush size={14} />, label: "真蒙版", desc: "images/edits mask 参数" },
          { value: "instruct", icon: <IcText size={14} />, label: "指令式", desc: "兼容性最好" },
          ...(markupSupport.supported ? [{ value: "markup", icon: <IcMarkup size={14} />, label: "标注引导（GPT 2.5/2.6）", desc: "按图上标注修改，不使用蒙版" }] : []),
        ]}
        onChange={(v) => { setChannelNotice(""); patch({ channel: v as EditChannel }); }}
      />
      <button className="nt-btn" title="撤销一步涂抹" onClick={() => patch({ undoTick: me.undoTick + 1 })}>
        <IcUndo size={13} />
      </button>
      <button className="nt-btn" title={markup ? "清空标注" : "清空蒙版"} onClick={() => patch({ clearTick: me.clearTick + 1 })}>
        <IcTrash size={13} />
      </button>
      <button className="nt-btn" title="退出重绘（Esc）" onClick={close}>
        <IcClose size={13} /> 取消
      </button>
      <button
        className="nt-btn primary"
        title={markup ? "按标注修改画面，结果写回本节点" : "只重绘涂抹区域，结果写回本节点"}
        disabled={!!running || !me.mask || !card || markupUnavailable}
        style={{ opacity: running || !me.mask ? 0.5 : 1 }}
        onClick={() => void applyInpaint(id)}
      >
        {running ? <IcLoading size={13} /> : <IcCheck size={14} />}
        {running ? "重绘中" : "重绘"}
      </button>
      {markup ? <span className="ne-edit-hint ne-channel-hint" role="status">在要改的东西周围圈一圈，模型按圈出的位置修改</span> : null}
      {channelNotice ? <span className="ne-edit-hint ne-channel-hint" role="status">{channelNotice}</span> : null}
    </div>
  );
}

/* ================= 会话条：标记（图上彩色批注，确认后本地合成） ================= */

function MarkBar({ id }: { id: string }) {
  const me = useUi((s) => s.mediaEdit);
  const patch = useUi((s) => s.patchMediaEdit);
  const close = useUi((s) => s.closeMediaEdit);
  const running = useBoard((s) => s.nodes.find((n) => n.id === id)?.data.status === "running");
  if (!me) return null;
  const tools = [
    ["brush", "画笔"], ["point", "点位"], ["rect", "框选"], ["roundRect", "圆角框"], ["eraser", "橡皮"],
  ] as const;
  return (
    <>
      <span className="nt-label"><IcTag size={13} /> 标记</span>
      <span className="nt-seg" role="group" aria-label="标记工具">
        {tools.map(([value, label]) => (
          <button
            key={value}
            type="button"
            className={me.markTool === value ? "on" : ""}
            aria-pressed={me.markTool === value}
            onClick={() => patch({ markTool: value })}
          >
            {label}
          </button>
        ))}
      </span>
      <label className="nt-color" title="标记颜色">
        <span className="sr-only">标记颜色</span>
        <input type="color" value={me.markColor} onChange={(e) => patch({ markColor: e.target.value })} />
      </label>
      <BrushControl id={id} />
      <label className="nt-opacity" title="标记透明度">
        <span>透明度</span>
        <input style={{backgroundSize: `${Math.max(0, Math.min(100, (Number(Math.round(me.markOpacity * 100)) - Number(20)) / (Number(100) - Number(20) || 1) * 100))}% var(--sp-1), 100% var(--sp-1)`}} type="range" className="range" min={20} max={100} step={5} value={Math.round(me.markOpacity * 100)} onChange={(e) => patch({ markOpacity: Number(e.target.value) / 100 })} />
      </label>
      <button className="nt-btn" aria-label="撤销一步标记" title="撤销一步（Ctrl+Z）" onClick={() => patch({ undoTick: me.undoTick + 1 })}><IcUndo size={13} /></button>
      <button className="nt-btn" aria-label="清空标记" title="清空所有标记" onClick={() => patch({ clearTick: me.clearTick + 1 })}><IcTrash size={13} /></button>
      <button className="nt-btn" title="退出标记（Esc）" onClick={close}><IcClose size={13} /> 取消</button>
      <button
        className="nt-btn primary"
        title="把标记层与原图合成为 PNG，并就地写回当前节点"
        disabled={!!running || !me.mark}
        style={{ opacity: running || !me.mark ? 0.5 : 1 }}
        onClick={() => void applyMark(id)}
      >
        {running ? <IcLoading size={13} /> : <IcCheck size={14} />}
        {running ? "合成中" : "合并标记"}
      </button>
    </>
  );
}
