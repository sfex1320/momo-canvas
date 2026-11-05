import {IcInfo,IcFlow,IcImage,IcText} from "../../ui/icons";
import {PopSelect} from "../../ui/PopSelect";
import { useEffect, useRef, useState } from "react";
import type { AgentRuntimeRun, OriginalPosterVariantRule, PosterFont } from "../../core/types";
import { useAssets } from "../../core/stores/assetStore";
import { useBoard } from "../../core/stores/boardStore";
import { useUi } from "../../core/stores/uiStore";
import { posterFonts } from "../../core/services/posterLocal";
import { agentDesignCurrentState, verifyAgentDesignCurrentDelivery, prepareAgentDesignBinding, renderAgentDesignDeliveries } from "../../core/agentRuntime/designDelivery";

const VARIANTS: OriginalPosterVariantRule[] = [
  { id: "wide3", width: 1920, height: 640, safePx: 32, bleedPx: 0 },
  { id: "wide16", width: 1920, height: 1080, safePx: 32, bleedPx: 0 },
  { id: "portrait3", width: 1200, height: 1800, safePx: 32, bleedPx: 0 },
  { id: "portrait5", width: 1200, height: 3000, safePx: 32, bleedPx: 0 },
];
const LABELS = ["产品或品牌名", "主标题", "副标题", "关键信息", "行动文案"];

/** 原助手内的窄入口；模型执行继续使用原任务按钮，本地落图只执行已保存的真实布局。 */
export function AgentDesignControls({ run, busy, act }: { run: AgentRuntimeRun; busy: boolean; act: (fn: () => Promise<unknown>) => void }) {
  const assets = useAssets(s => s.items), activeId = useBoard(s => s.activeId);
  const [taskId, setTaskId] = useState(""), [logo, setLogo] = useState(""), [hero, setHero] = useState("");
  const [copies, setCopies] = useState<string[]>(LABELS.map(() => ""));
  const [fonts, setFonts] = useState<PosterFont[]>([]), [font, setFont] = useState("");
  const [fixture, setFixture] = useState(false), [progress, setProgress] = useState("");
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(Error("设计交付面板已关闭")), []);
  useEffect(() => { if (activeId !== run.boardId) controller.current?.abort(Error("已切换画布")); }, [activeId, run.boardId]);
  const b = run.designBinding;
  const tasks = run.tasks.filter(t => t.kind === "llmText" && t.data.op === "custom" && t.textContract?.kind === "text" && !t.attempts.length);
  if (!run.applied || !b && !tasks.length) return null;
  const disabled = busy || ["planning", "running", "canceled"].includes(run.status) || activeId !== run.boardId;
  const readDisabled = busy || ["planning", "running"].includes(run.status) || activeId !== run.boardId;
  const images = assets.filter(a => !a.deletedAt && a.kind === "image" && /\.png$/i.test(a.path));
  const task = b && run.tasks.find(t => t.id === b.taskId);
  const render = (variantId?: string, newVersion = false) => act(async () => {
    if (controller.current) throw Error("此面板已有设计交付操作，请先等待或取消");
    const abort = new AbortController(); controller.current = abort; setProgress("开始本地排版，真实模型调用增加0次");
    const timer = setTimeout(() => abort.abort(Error("本次本地排版达到30分钟时限")), 30 * 60_000);
    try { for (const v of run.designBinding?.contract.variants ?? []) if ((!variantId || v.id === variantId) && run.designBinding?.current[v.id]) await verifyAgentDesignCurrentDelivery(run.id, v.id, abort.signal); await renderAgentDesignDeliveries(run.id, { variantId, newVersion, signal: abort.signal, onProgress: setProgress }); setProgress("文件、图层和版本记录已保存。请打开成品检查文字与视觉效果。"); }
    finally { clearTimeout(timer); if (controller.current === abort) controller.current = null; }
  });
  const readCurrent = (variantId: string, open = false) => act(async () => {
    if (controller.current) throw Error("此面板已有设计交付操作，请先等待或取消");
    const abort = new AbortController(); controller.current = abort;
    const timer = setTimeout(() => abort.abort(Error("本次只读核对达到2分钟时限")), 2 * 60_000);
    try { const current = await verifyAgentDesignCurrentDelivery(run.id, variantId, abort.signal); abort.signal.throwIfAborted(); if (open) useUi.getState().setLayerEditorNodeId(current.groupId); setProgress(open ? `${variantId}已核验并打开；导出仍须原海报检查` : `${variantId}当前文件、来源和画布已重新核验；未渲染或采用`); }
    finally { clearTimeout(timer); if (controller.current === abort) controller.current = null; }
  });
  return <details className="ar-log" open={!!b}>
    <summary>设计与四尺寸交付</summary>
    <small>真实模型在原文字任务中创作布局；本地排版保存独立PNG与可编辑图层。文件和像素规则通过后，仍须人工视觉审阅。</small>
    {!b || b.phase === "preparing" ? <>
      {!b ? <>
        <label>布局任务<PopSelect size="sm" triggerIcon aria-label="设计布局任务" disabled={disabled} value={taskId} onChange={value => setTaskId(value)} options={[{value: "", label: "选择首次执行前的通用文字任务", icon: <IcInfo/>}, ...(tasks.map(t =>({value: t.id, label: (t.goal), icon: <IcFlow/>})) ?? [])]}/></label>
        <label>真实Logo（PNG）<PopSelect size="sm" triggerIcon aria-label="设计Logo资产" disabled={disabled} value={logo} onChange={value => setLogo(value)} options={[{value: "", label: "选择原图库资产", icon: <IcInfo/>}, ...(images.map(a =>({value: a.id, label: (a.name) + " · " + (a.id), icon: <IcImage/>})) ?? [])]}/></label>
        <label>真实主图（PNG）<PopSelect size="sm" triggerIcon aria-label="设计主图资产" disabled={disabled} value={hero} onChange={value => setHero(value)} options={[{value: "", label: "选择原图库资产", icon: <IcInfo/>}, ...(images.map(a =>({value: a.id, label: (a.name) + " · " + (a.id), icon: <IcImage/>})) ?? [])]}/></label>
        {LABELS.map((label, i) => <label key={label}>{label}<input className="input sm" aria-label={`设计原文：${label}`} disabled={disabled} value={copies[i]} maxLength={2000} onChange={e => setCopies(old => old.map((v, j) => i === j ? e.target.value : v))} /></label>)}
        <div className="ar-actions"><button className="btn sm" disabled={disabled} onClick={() => act(async () => { const actual = await posterFonts(true); setFonts(actual); if (font && !actual.some(f => f.postScriptName === font)) setFont(""); })}>读取本机已安装字体</button></div>
        <label>排版字体<PopSelect size="sm" triggerIcon aria-label="设计排版字体" disabled={disabled} value={font} onChange={value => setFont(value)} options={[{value: "", label: "选择真实字体", icon: <IcInfo/>}, ...(fonts.map(f =>({value: f.postScriptName, label: (f.label) + " · " + (f.postScriptName), icon: <IcText/>})) ?? [])]}/></label>
        <label className="ar-check"><input type="checkbox" checked={fixture} disabled={disabled} onChange={e => setFixture(e.target.checked)} />这是测试样稿（四尺寸均实际印上“测试样稿”）</label>
        <small>四份独立尺寸：1920×640（3:1）、1920×1080（16:9）、1200×1800（2:3）、1200×3000（2:5）；安全区32px，零出血。原文逐字冻结，不代填品牌或虚构素材。</small>
      </> : <small>合同尚未全部保存。下方只恢复同一冻结输入，不提交模型。</small>}
      <button className="btn sm primary" disabled={disabled || !b && (!taskId || !logo || !hero || logo === hero || !font || copies.some(s => !s.trim()))} onClick={() => act(() => prepareAgentDesignBinding(run.id, b?.taskId ?? taskId, b ? { requiredCopy: b.contract.requiredCopy, sourceAssetIds: b.sources.map(s => ({ id: s.id, role: s.role })), variants: b.contract.variants, fontPostScriptNames: b.fonts.map(f => f.postScriptName), fixture: b.contract.fixture, ...(b.contract.fixture ? { fixtureLabel: b.contract.fixtureLabel } : {}) } : { requiredCopy: [...copies.map((text, i) => ({ id: `copy${i + 1}`, text, minFontSizePx: 24 })), ...(fixture ? [{ id: "fixture", text: "测试样稿", minFontSizePx: 24 }] : [])], sourceAssetIds: [{ id: logo, role: "logo" }, { id: hero, role: "image" }], variants: VARIANTS, fontPostScriptNames: [font], fixture, ...(fixture ? { fixtureLabel: "测试样稿" } : {}) }))}>{b ? "恢复合同保存" : "冻结设计输入"}</button>
    </> : <>
      <small>已冻结任务 {task?.goal ?? b.taskId} · {b.contract.fixture ? `测试样稿：${b.contract.fixtureLabel}` : "正式输入，尚需真实模型与视觉验收"}。字体：{b.fonts.map(f => f.label).join("、")}。</small>
      <details><summary>冻结原文和真实资产</summary>{b.contract.requiredCopy.map(c => <p key={c.id}>{c.text}</p>)}{b.sources.map(s => <small key={s.id}>{s.role === "logo" ? "Logo" : "主图"}：{s.id} · SHA256 {s.sha256}</small>)}</details>
      <small>{task?.status === "succeeded" ? "本轮原模型候选已完成工程检查，可以本地落图。" : "请使用原任务的执行/审核按钮完成布局，调用次数、模型和预算继续由原账本管理。"}</small>
      <div className="ar-actions"><button className="btn sm primary" disabled={disabled || task?.status !== "succeeded"} onClick={() => render()}>生成四尺寸 / 恢复本地保存</button></div>
      {b.contract.variants.map(v => { const d = b.deliveries.find(d => d.id === b.current[v.id]), state = agentDesignCurrentState(run.id, v.id); return <div key={v.id}><small>{v.width}×{v.height} · {d ? state.status === "verified" ? `已核验第${d.version}版（打开前再核）` : `第${d.version}版待核对${state.status === "quarantined" ? "（发布边界失效）" : ""}` : "尚无已核验版本"} · 历史 {b.deliveries.filter(d => d.variantId === v.id).length} 份</small>{state.reason ? <small className="ar-error">{state.reason}</small> : null}<div className="ar-actions">{d ? <button className="btn sm" disabled={readDisabled} onClick={() => readCurrent(v.id)}>核对当前版本（不生成）</button> : null}<button className="btn sm" disabled={disabled || task?.status !== "succeeded"} onClick={() => render(v.id, true)}>只另存此尺寸新版本</button>{d ? <button className="btn sm" disabled={readDisabled} onClick={() => readCurrent(v.id, true)}>打开原海报编辑器</button> : null}</div></div>; })}
    </>}
    {controller.current ? <button className="btn sm" onClick={() => controller.current?.abort(Error("用户取消设计排版"))}>取消本地排版</button> : null}
    {progress ? <small role="status">{progress}</small> : null}
  </details>;
}
