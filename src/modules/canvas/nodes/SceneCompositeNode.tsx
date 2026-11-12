// @refresh reset
import { AgentMediaNotice } from './AgentMediaNotice';
import { lazy, Suspense, memo, useEffect, useMemo } from "react";
import { createPortal } from "react-dom";
import type { NodeProps } from "@xyflow/react";
import type { SceneCompositeData } from "../../../core/types";
import { useBoard } from "../../../core/stores/boardStore";
import {useBoardInputVersion} from '../../../core/stores/boardSelectors';
import {resolveSceneInputs,sceneSources} from '../../../core/sceneComposite/bindings';
import { useSettings } from "../../../core/stores/settingsStore";
import { normalizeScene, sceneSignature } from "../../../core/sceneComposite/state";
import { analyzeScene, fuseSceneBackground, syncSceneInputs, stopScene } from "../../../core/sceneComposite/runtime";
import { useUi, toast } from "../../../core/stores/uiStore";
import { runFlow } from "../../../core/runner";
import { IcImage } from "../../../ui/icons";
import { Thumb } from "../../../ui/Thumb";
import { NodeShell, PortIn, PortOut } from "../NodeShell";
const SceneEditor = lazy(() => import("../sceneComposite/SceneEditor").then(m => ({ default: m.SceneEditor })));
import { useScenePreview, sceneUiError } from "../sceneComposite/useScenePreview";
import { backgroundSourceKey, hasCurrentFusion, sceneBackgrounds } from "../../../core/sceneComposite/background";

/** 编辑器依附节点；主图点击仍交给 React Flow 选中节点。 */
export const SceneCompositeNode = memo(function SceneCompositeNode({ id, data, selected }: NodeProps) {
  const stored = useMemo(() => normalizeScene(data as Partial<SceneCompositeData>), [data]);
  const inputVersion = useBoardInputVersion(useBoard,id), edges = useBoard(s => s.edges);
  const d = useMemo(()=>resolveSceneInputs(stored,sceneSources(useBoard.getState().nodes,edges,id),true),[id,stored,inputVersion,edges]);
  const defaults = useSettings(s => s.settings.models.defaults);
  const open=useUi(s=>s.sceneEditorNodeId===id);
  const setOpen=(value:boolean)=>useUi.setState({sceneEditorNodeId:value?id:null});
  const preview = useScenePreview(d);
  const sourceKey = JSON.stringify([backgroundSourceKey(d), d.autoPlace ? d.layers.map(l => [l.id, l.source.src, !!l.manual, !!l.hidden]) : [], d.modelId ?? defaults.chat, d.calibrationModelId, d.fusionModelId ?? defaults.image]);
  useEffect(() => { syncSceneInputs(id); }, [id, inputVersion, edges]);
  useEffect(() => {
    if (!d.autoAnalyze || !d.background?.src) return;
    const timer = window.setTimeout(() => { void analyzeScene(id).catch(error => {
      if (useBoard.getState().nodes.some(node => node.id === id)) toast(sceneUiError(error), "err");
    }); }, 700);
    return () => window.clearTimeout(timer);
  }, [id, sourceKey, d.autoAnalyze]);
  const stale = !!d.result && d.outputKey !== sceneSignature(d);
  const backgrounds = sceneBackgrounds(d).length;
  const fusionPending = backgrounds > 1 && d.backgroundMode !== "layout" && !hasCurrentFusion(d);
  const busy = preview.updating || d.analysisStatus === "running" || d.fusionStatus === "running";
  const status = d.fusionStatus === "running" ? "正在融合连续场景…" : d.analysisStatus === "running" ? "正在智能摆放…" : preview.error ? "预览更新失败" : busy ? "正在更新预览…" : fusionPending ? "临时排布 · 等待场景融合" : d.backgroundMode === "layout" && backgrounds > 1 ? "临时排布预览" : "实时合成预览";
  const retryIntelligence = async () => {
    try { if (preview.error) { preview.retry(); return; } if (d.fusionError) await fuseSceneBackground(id, true); await analyzeScene(id, true); }
    catch (error) { toast(sceneUiError(error), "err"); }
  };
  return <div className="sc-node-wrap" data-sc-drop-id={id} data-sc-drop-role="auto" title="拖入图片节点：首张作为背景，后续按拖入顺序加入素材图层">
    <NodeShell id={id} title="智能合成" icon={<IcImage size={17} />} status={d.status} error={d.error} selected={selected} width={360}
      headExtra={<button className={`nt-btn ${open ? "on" : ""}`} onClick={() => setOpen(!open)}>{open ? "收起编辑" : "编辑合成"}</button>}>
      <div className="sc-node-body">
        <div className="sc-node-image">{preview.src ? <Thumb src={preview.src} alt={preview.stale ? "上次预览，正在更新" : "实时合成预览"} className="sc-node-preview" res /> : d.background ? <Thumb src={d.background.src} alt="背景原图，等待合成预览" className="sc-node-preview" res /> : <div className="sc-node-empty gen-empty">拖入背景与产品图片<br />自动识别并实时合成</div>}{d.background && <span className="sc-preview-badge" role="status">{status}{preview.stale ? " · 旧预览" : ""}</span>}</div>
        {(preview.error || d.fusionError || d.analysisError) && <div className="sc-node-notice"><span title={sceneUiError(preview.error || d.fusionError || d.analysisError)}>{preview.error ? "预览失败" : d.fusionError ? "融合失败" : "区域识别未完成 · 可自由编辑"}</span><button className="btn sm nodrag" disabled={d.analysisStatus === "running" || d.fusionStatus === "running"} onClick={() => void retryIntelligence()}>{preview.error ? "重试预览" : "重试智能更新"}</button></div>}
        <div className="sc-node-foot"><span>{backgrounds} 背景 · {d.layers.length} 产品{stale ? " · 输出待更新" : ""}</span><button className="btn sm nodrag" onClick={() => setOpen(!open)}>{open ? "收起" : "编辑"}</button>{(d.analysisStatus === "running" || d.fusionStatus === "running") && <button className="btn sm nodrag" onClick={() => stopScene(id)}>停止</button>}<button className="btn sm primary nodrag" disabled={!d.background || d.status === "running"} onClick={() => void runFlow(id)}>输出</button></div>
        <AgentMediaNotice data={data as Record<string, unknown>}/>
      </div><PortIn /><PortOut kind="image" />
    </NodeShell>
    {open && createPortal(<Suspense fallback={<div role="status" className="gp-hint">加载中…</div>}><SceneEditor id={id} data={stored} onClose={() => setOpen(false)} /></Suspense>, document.body)}
  </div>;
});
