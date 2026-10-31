/** 源目录只读浏览；运行缓存随文件变化，定制修改在独立模板进行。 */
import { useEffect, useMemo, useState, useRef, type ReactNode } from "react";
import type { ComfySyncedWorkflow } from "../../core/types";
import { useComfySync } from "../../core/stores/comfySyncStore";
import { useComfy, useComfyTemplates } from "../../core/stores/comfyStore";
import { useBoard } from "../../core/stores/boardStore";
import { useUi, toast } from "../../core/stores/uiStore";
import { useSettings } from "../../core/stores/settingsStore";
import { isTauri, errMsg } from "../../core/utils";
import { loadJSON, saveJSON } from "../../core/persist";
import { addSource, detectWorkflowDirs, removeSource, rescanSourceNow, resumeSource, pauseSource, updateSource, trackWorkflows, importWorkflowTemplate, importWorkflowRevision, openInComfy, listWorkflowRevisions, togglePinRevision, diffRevisionVsCurrent, type DiffView, startEngine, installBridge, bridgeInstalledInComfy } from "../../core/comfySync/engine";
import { isCatalogWorkflow, matchesWorkflow, workflowFolder, workflowFolderKey } from "../../core/comfySync/catalog";
import { syncHealthOf } from "../../core/comfySync/health";
import { ComfyLaunchButton } from "../../ui/ComfyLaunchButton";
import { PopLayer, PopSelect } from "../../ui/PopSelect";
import { Switch } from "../../ui/kit";
import { IcClose, IcDiff, IcEdit, IcFlow, IcFolder, IcGear, IcGlobe, IcHistory, IcLoading, IcPause, IcPlay, IcPlus, IcRefresh, IcSearch, IcStar, IcTrash, IcRows } from "../../ui/icons";
import "./comfySync.css";
export { syncHealthOf } from "../../core/comfySync/health";
const STATUS: Record<ComfySyncedWorkflow["status"], string> = { untracked:"待同步", pending_import:"同步中", syncing:"同步中", synced:"可使用", source_changed:"待更新", invalid:"文件无效", source_offline:"来源离线", source_deleted:"源已删除", detached:"本地副本", paused:"已暂停", derive_failed:"待转换" };
export function SyncCenter() {
  const open = useUi(s => s.comfySyncOpen);
  return open ? <SyncCenterBody onClose={() => useUi.getState().setComfySyncOpen(false)} /> : null;
}
export function SyncCenterBody({ onClose }: { onClose: () => void }) {
  const { sources, workflows, events, running } = useComfySync();
  const templates = useComfyTemplates();
  const syncEnabled = useSettings(s => s.settings.comfy.syncV2Enabled !== false);
  const [query, setQuery] = useState("");
  const [sourceFilter, setSourceFilter] = useState("all");
  const [view, setView] = useState<"list" | "folders">("folders");
  const [viewLoaded, setViewLoaded] = useState(false);
  const [folder, setFolder] = useState<string | null>(null);
  const [editSource, setEditSource] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [bridge, setBridge] = useState(false);
  const [candidates, setCandidates] = useState<string[]>([]);
  const [history, setHistory] = useState<ComfySyncedWorkflow | null>(null);
  const [revisions, setRevisions] = useState<Awaited<ReturnType<typeof listWorkflowRevisions>>>([]);
  const [diff, setDiff] = useState<DiffView | null>(null);
  const action = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try { await fn(); } catch (e) { if (errMsg(e) !== "已取消") toast(errMsg(e), "err"); }
    finally { setBusy(false); }
  };
  useEffect(() => {
    if (isTauri && syncEnabled) void startEngine();
    void loadJSON<string>("comfy-sync-view.json", "mode").then(v => { if (v === "list" || v === "folders") setView(v); setViewLoaded(true); });
    if (isTauri) void bridgeInstalledInComfy().then(setBridge).catch(() => undefined);
  }, [syncEnabled]);
  useEffect(() => { if (viewLoaded) void saveJSON("comfy-sync-view.json", "mode", view); }, [view, viewLoaded]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { if (document.querySelector(".pop-layer")) return; if (history) setHistory(null); else onClose(); } };
    window.addEventListener("keydown", key); return () => window.removeEventListener("keydown", key);
  }, [onClose, history]);
  const visible = useMemo(() => workflows.filter(w => isCatalogWorkflow(w) && sources.some(s => s.id === w.sourceId)), [workflows, sources]);
  const filtered = useMemo(() => visible.filter(w => (sourceFilter === "all" || w.sourceId === sourceFilter) && matchesWorkflow(w, query, sources.find(s => s.id === w.sourceId)?.name)).sort((a,b) => a.relativePath.localeCompare(b.relativePath, "zh-CN", {numeric:true})), [visible, query, sourceFilter, sources]);
  const groups = useMemo(() => {
    const map = new Map<string, {key:string; name:string; source:string; items:ComfySyncedWorkflow[]}>();
    for (const w of filtered) {
      const key = workflowFolderKey(w);
      if (!map.has(key)) map.set(key, {key, name:workflowFolder(w), source:sources.find(s => s.id === w.sourceId)?.name ?? "", items:[]});
      map.get(key)!.items.push(w);
    }
    return [...map.values()];
  }, [filtered, sources]);
  useEffect(() => { if (folder && !groups.some(g => g.key === folder)) setFolder(null); }, [groups, folder]);
  const add = () => action(async () => {
    const { open } = await import("@tauri-apps/plugin-dialog");
    const root = await open({directory:true,title:"选择 ComfyUI 工作流目录或安装目录"});
    if (typeof root !== "string") return;
    const dirs = await detectWorkflowDirs(root);
    if (dirs.length > 1) setCandidates(dirs);
    else await addSource({rootPath:dirs[0] ?? root});
  });
  const addWorkflowToCanvas = (w: ComfySyncedWorkflow) => action(async () => {
    if (!w.templateId) await trackWorkflows([w.workflowId]);
    const tpl = useComfy.getState().templates.find(t => t.workflowId === w.workflowId);
    if (!tpl) throw new Error("工作流尚未就绪，请启动 ComfyUI 并检查同步提示");
    const board = useBoard.getState();
    const vp = board.boards[board.activeId]?.meta.viewport;
    const pos = vp ? {x:(240-vp.x)/vp.zoom,y:(180-vp.y)/vp.zoom} : {x:120,y:120};
    board.addNode("comfy", pos, {templateId:tpl.id});
    onClose(); toast(`已添加「${w.displayName}」到画布`, "ok");
  });
  const importCopy = (w: ComfySyncedWorkflow) => action(async () => {
    const copy = await importWorkflowTemplate(w.workflowId);
    onClose(); useUi.getState().setTemplateMgr(true, copy.id);
    toast("已导入独立模板，修改不会影响源文件", "ok");
  });
  const showHistory = (w: ComfySyncedWorkflow) => action(async () => { setRevisions(await listWorkflowRevisions(w.workflowId)); setDiff(null); setHistory(w); });
  const rows = (items: ComfySyncedWorkflow[]) => items.map(w => <div className="cfs-row" key={w.workflowId} data-status={w.status}>
    <IcFlow size={18}/><div className="cfs-row-main"><b title={w.displayName}>{w.displayName}</b><span className="cfs-hint" title={w.absolutePath}>{w.relativePath}</span>{w.warnings.length > 0 && <span className="cfs-warn" title={w.warnings.join("\n")}>{w.warnings[0].replace(/^SYNC_[A-Z_]+:\s*/, "")}</span>}</div>
    <span className={`cfs-badge ${w.status === "synced" ? "ok" : "warn"}`}><i/>{STATUS[w.status]}</span>
    <div className="cfs-acts">
      <button className="btn sm" disabled={busy || !isTauri || !templates.some(t => t.workflowId === w.workflowId)} onClick={() => void addWorkflowToCanvas(w)} title="添加到画布，按源文件工作流运行"><IcPlus size={14}/>使用</button>
      <button className="btn sm" disabled={busy || !isTauri} onClick={() => void importCopy(w)} title="复制到工作流模板，独立调整节点和参数"><IcEdit size={14}/>导入定制</button>
      <WorkflowMenu name={w.displayName}>
        <button disabled={!isTauri || busy} onClick={() => void action(() => openInComfy(w.workflowId))}><IcGlobe size={14}/>在 ComfyUI 打开</button>
        <button disabled={!isTauri || busy} onClick={() => void showHistory(w)}><IcHistory size={14}/>版本记录</button>
        <button disabled={!isTauri || busy} onClick={() => void action(() => trackWorkflows([w.workflowId]))}><IcRefresh size={14}/>重新同步</button>
        <button disabled={!isTauri} onClick={() => void action(async () => { const {revealItemInDir}=await import("@tauri-apps/plugin-opener"); await revealItemInDir(w.absolutePath); })}><IcFolder size={14}/>打开所在目录</button>
      </WorkflowMenu>
    </div>
  </div>);
  return <div className="cfs-mask" onClick={onClose}><div className="cfs-panel" role="dialog" aria-modal="true" aria-label="Comfy 工作流同步" onClick={e => e.stopPropagation()}>
    <header className="cfs-head"><h2><IcFlow size={18}/>Comfy 工作流同步<span className={`cfs-dot cfs-dot-${syncHealthOf(sources, visible, running)}`}/></h2><div className="cfs-head-acts"><ComfyLaunchButton/><button className="btn sm" onClick={() => {onClose();useUi.getState().openSettings("comfy");}}><IcGear size={15}/>设置</button><button className="btn sm" disabled={busy || !isTauri} onClick={() => void add()}><IcPlus size={15}/>添加来源</button><button className="btn sm" disabled={busy || !isTauri || !sources.length} onClick={() => void action(async () => {for (const s of sources.filter(s => s.enabled)) await rescanSourceNow(s.id);})}>{busy ? <IcLoading size={15}/> : <IcRefresh size={15}/>}扫描</button><button className="icon-btn" title="关闭" onClick={onClose}><IcClose size={18}/></button></div></header>
    <p className="cfs-guide">源目录实时同步 · 可直接使用，定制请导入模板副本。删除源文件后列表自动移除，独立模板保留。</p>
    {!isTauri && <p className="cfs-guide">浏览器可预览界面；目录监听与工作流操作需在桌面应用中使用。</p>}
    {!syncEnabled && <p className="cfs-guide">目录同步已关闭。<button className="btn sm" onClick={() => useSettings.getState().update("comfy", {...useSettings.getState().settings.comfy,syncV2Enabled:true})}>开启实时同步</button></p>}
    <section className="cfs-sources">{sources.map(s => <div className="cfs-source" key={s.id}><div className="cfs-source-main"><IcFolder size={16}/><b className="cfs-source-name">{s.name}</b><span className="cfs-path" title={s.rootPath}>{s.rootPath}</span><span className="cfs-badge">{!s.enabled ? "已暂停" : s.status === "online" ? "实时监听" : s.status === "scanning" ? "扫描中" : "目录不可用"}</span><div className="cfs-acts"><button className="icon-btn" disabled={!isTauri || busy} title={s.enabled ? "暂停来源监听" : "恢复来源监听"} onClick={() => void action(() => s.enabled ? pauseSource(s.id) : resumeSource(s.id))}>{s.enabled ? <IcPause size={15}/> : <IcPlay size={15}/>}</button><button className="icon-btn" title="来源设置" onClick={() => setEditSource(editSource === s.id ? null : s.id)}><IcGear size={15}/></button><button className="icon-btn" title="移除来源，保留独立模板" disabled={!isTauri || busy} onClick={() => {if (confirm(`移除来源「${s.name}」？源文件和独立模板会保留。`)) void action(() => removeSource(s.id));}}><IcTrash size={15}/></button></div></div>
      {editSource === s.id && <div className="cfs-source-edit"><label>来源名称<input className="input sm" value={s.name} onChange={e => void updateSource(s.id,{name:e.target.value})}/></label><label><Switch on={s.includeSubdirectories} onChange={v => void updateSource(s.id,{includeSubdirectories:v})}/>扫描子目录</label><label className="cfs-ignore-row">忽略规则<textarea className="textarea sm" value={s.ignorePatterns.join("\n")} onChange={e => void updateSource(s.id,{ignorePatterns:e.target.value.split(/\r?\n/).filter(Boolean)})}/></label><span className="cfs-hint">文件保存、改名、删除触发扫描；本机每 15 秒补扫。源文件始终只读。</span></div>}
    </div>)}</section>
    <section className="cfs-list"><div className="cfs-list-bar"><div className="cfs-search"><IcSearch size={16}/><input className="input sm" aria-label="搜索工作流" placeholder={'搜索名称、文件夹；空格组合，双引号精确匹配'} value={query} onChange={e => setQuery(e.target.value)}/>{query && <button className="icon-btn" title="清空搜索" onClick={() => setQuery("")}><IcClose size={14}/></button>}</div><PopSelect value={sourceFilter} triggerIcon title="来源筛选" options={[{value:"all",label:"全部来源",icon:<IcFlow size={14}/>},...sources.map(s=>({value:s.id,label:s.name,icon:<IcFolder size={14}/>}))]} onChange={setSourceFilter}/><div className="cfs-view-toggle" role="group" aria-label="工作流展示方式"><button aria-pressed={view === "list"} onClick={() => setView("list")}><IcRows size={15}/>列表</button><button aria-pressed={view === "folders"} onClick={() => setView("folders")}><IcFolder size={15}/>文件夹</button></div></div>
    <div className="cfs-result-count">{query ? `找到 ${filtered.length} / ${visible.length} 个工作流` : `${filtered.length} 个工作流`}</div>
    <div className="cfs-rows">{!filtered.length ? <div className="cfs-empty sm">{query ? "没有匹配的工作流，请检查关键词或清空筛选。" : sources.length ? "正在识别目录中的工作流；请确认目录内存在工作流 JSON。" : "添加 ComfyUI 工作流目录后，自动识别并实时同步。"}</div> : view === "list" || query.trim() ? rows(filtered) : groups.map(g => <section className="cfs-folder-group" key={g.key}><button className="cfs-folder-head" aria-expanded={folder === g.key} onClick={() => setFolder(folder === g.key ? null : g.key)}><IcFolder size={19}/><span><b>{g.name}</b><small>{g.source}</small></span><em>{g.items.length} 个工作流</em><span aria-hidden="true">{folder === g.key ? "−" : "+"}</span></button>{folder === g.key && <div className="cfs-folder-body">{rows(g.items)}</div>}</section>)}</div></section>
    <footer className="cfs-events"><details><summary>同步记录 · {events.length}</summary><div className="cfs-event-list">{events.length ? events.slice(0,30).map(e => <div key={e.id} className={`cfs-event lv-${e.level}`}><time>{new Date(e.createdAt).toLocaleTimeString()}</time><span>{e.message}</span></div>) : <span className="cfs-hint">暂无记录</span>}</div></details><button className="btn sm" disabled={busy || !isTauri} onClick={() => void action(async () => {await installBridge();setBridge(await bridgeInstalledInComfy());toast(bridge ? "同步桥已更新；请保存 ComfyUI 中未保存的内容后刷新页面" : "同步桥已安装；首次安装请重启 ComfyUI","ok");})}><IcGlobe size={14}/>{bridge ? "更新同步桥" : "安装同步桥（可选）"}</button></footer>
    {candidates.length > 0 && <div className="cfs-sublayer"><div className="cfs-subpanel"><h3>选择工作流目录</h3>{candidates.map(path => <button key={path} className="cfs-candidate" disabled={busy} onClick={() => void action(async () => {await addSource({rootPath:path});setCandidates([]);})}>{path}</button>)}<button className="btn sm" onClick={() => setCandidates([])}>取消</button></div></div>}
    {history && <div className="cfs-sublayer"><div className="cfs-subpanel wide"><h3>{history.displayName} · 版本记录<button className="icon-btn" title="关闭版本记录" onClick={() => setHistory(null)}><IcClose size={16}/></button></h3><p className="cfs-hint">源文件只读。此处可查看历史差异、保留快照；定制请导入独立模板。</p><div className="cfs-rev-list">{revisions.map(r => <div className="cfs-rev" key={r.revision}><b>v{r.revision}</b><span>{new Date(r.createdAt).toLocaleString()}</span><div className="cfs-acts"><button className="btn sm" disabled={busy} onClick={() => void action(async () => {const copy = await importWorkflowRevision(history.workflowId,r.revision);onClose();useUi.getState().setTemplateMgr(true,copy.id);})}>导入此版本</button><button className="icon-btn" title="对比当前版本" onClick={() => void action(async () => setDiff(await diffRevisionVsCurrent(history.workflowId,r.revision)))}><IcDiff size={15}/></button><button className="icon-btn" title={r.pinned ? "取消保留" : "保留快照"} onClick={() => void action(async () => {await togglePinRevision(history.workflowId,r.revision);setRevisions(await listWorkflowRevisions(history.workflowId));})}><IcStar size={15}/>{r.pinned ? "已保留" : ""}</button></div></div>)}</div>{diff && <div className="cfs-diff"><b>{diff.title}</b><p>{diff.summary}</p>{diff.rows.map((r,i)=><p key={i} title={r.detail}>{r.text}</p>)}</div>}</div></div>}
  </div></div>;
}

function WorkflowMenu({ name, children }: { name: string; children: ReactNode }) {
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  return <><button ref={anchor} className="icon-btn cfs-more-trigger" aria-label={`${name}的更多操作`} aria-expanded={open} onClick={() => setOpen(v => !v)}>···</button>
    {open && <PopLayer anchorRef={anchor} onClose={() => setOpen(false)} className="cfs-action-menu"><div onClick={() => setOpen(false)}>{children}</div></PopLayer>}
  </>;
}
