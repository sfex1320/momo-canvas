import "../scripts/early-workflow.css";
import {IcLayers,IcInfo,IcImage} from "../../../ui/icons";
import {PopSelect} from "../../../ui/PopSelect";
import {useRef,useState} from "react";
import {useBackgroundSession} from '../../../core/backgroundSession';
import {trackRunCommand} from '../../../core/runControl';
import {useDirector} from "../../../core/stores/directorStore";
import {useAssets} from "../../../core/stores/assetStore";
import {assetUrl,assetToDataUrl} from "../../../core/services/assetFiles";
import {resolveModelCard} from "../../../core/stores/settingsStore";
import {mirrorProjectAsset} from "../../../core/studio/projectAssetRouter";
import {chatStream} from "../../../core/services/llm";
import {errMsg,parseJsonLoose,uid} from "../../../core/utils";
import {toast} from "../../../core/stores/uiStore";
import {CharacterLibraryStation} from "./CharacterLibraryStation";
import {Thumb} from "../../../ui/Thumb";
import {IcPlus,IcUpload} from "../../../ui/icons";
import type {AgentBibleLink,AgentBibleSelection,DirectorProject} from "../../../core/types";
import {agentBibleVersionMatches} from "../../../core/agentRuntime/bibleVersions";
import {adoptAgentDirectorBibleVersion,agentBibleAdoptionIssue} from "../../../core/agentRuntime/directorBridge";

type Kind="character"|"scene"|"prop";
type BibleEntity={id:string;name:string;description:string;assetIds:string[];agentBible?:AgentBibleLink};
/** 原素材页内回看历史；选择只读，明确采用才写当前定义。 */
export function AgentBibleVersionControls({project,kind,entity,busy=false}:{project:DirectorProject;kind:AgentBibleSelection["kind"];entity:BibleEntity;busy?:boolean}) {
  const [choice,setChoice]=useState(""),[saving,setSaving]=useState(false),[error,setError]=useState("");
  const inFlight=useRef(false),link=entity.agentBible,archiveOnly=!!project.packageArchive;
  if(!link?.versions.length)return null;
  const version=link.versions.find(v=>v.id===(choice||link.activeVersionId))??link.versions[0];
  const active=link.versions.find(v=>v.id===link.activeVersionId);
  const matches=active&&agentBibleVersionMatches(kind,{...entity,continuity:entity.description},active);
  const adopt=async()=>{
    if(inFlight.current||busy||archiveOnly)return;inFlight.current=true;setSaving(true);setError("");
    try{await adoptAgentDirectorBibleVersion(link.runId,project.id,{kind,entityId:entity.id,versionId:version.id});toast("已明确采用并保存；旧版本和媒体已保留");}
    catch(e){setError(errMsg(e));toast(errMsg(e),"err");}
    finally{inFlight.current=false;setSaving(false);}
  };
  return <section><div className="sw-section-title"><h3>{kind==="style"?"Agent风格版本":"Agent正文版本"}</h3><button className="st-btn" disabled={busy||saving||archiveOnly} onClick={adopt}>{saving?"保存采用中…":"采用此版本"}</button></div>
    <p>{archiveOnly?`外部归档：原来源只供回看，不是本项目执行授权；缺失引用 ${project.packageArchive!.assets.filter(a=>a.status==="missing").length} 项。`:!active?"尚未明确采用历史版本":matches?"当前内容与采用版本逐字一致":"当前内容已人工修改，与采用版本不再逐字相同"}</p>
    <p>{kind==="style"?"回看不会替换原项目风格。明确采用只将整份版本正文写入原风格框；参考仅保留来源，不自动投喂图片槽，其他规则不改。实际变化后原绑定镜头需复核，旧媒体保留。":"回看不会替换当前稿。明确采用后更新名称、定义与引用；实际内容改变时，原绑定镜头需重新核对，旧版本和媒体保留。"}</p>
    <label>来源版本<PopSelect size="sm" triggerIcon value={version.id} disabled={saving} onChange={value =>setChoice(value)} aria-label="来源版本" options={[...(link.versions.map((v,i)=>({value: v.id, label: (i+1) + ". " + (v.name) + " · " + (v.source.attemptId), icon: <IcLayers/>})) ?? [])]}/></label>
    <small>原任务 {version.source.taskId} · 原请求版本 {version.source.requestRevision}</small>
    <label>版本定义<textarea className="st-area" rows={7} readOnly value={version.body}/></label>
    <p>引用资产：{version.assetIds.length?version.assetIds.join("、"):"本条目未指定图片引用"}</p>
    {archiveOnly&&<p>归档文件：{version.assetIds.map(id=>{const a=project.packageArchive!.assets.find(a=>a.sourceAssetId===id);return `${id} → ${a?.status==="available"?a.localAssetId:"缺失"}`;}).join("；")||"本条目未指定图片引用"}</p>}
    {(error||agentBibleAdoptionIssue(project.id))&&<p role="alert">{agentBibleAdoptionIssue(project.id)||error}</p>}
  </section>;
}
export function AgentStyleBibleVersionControls({project,busy=false}:{project:DirectorProject;busy?:boolean}) {
  const link=project.agentStyleBible;
  if(!link)return null;
  const entity:BibleEntity={id:`${link.runId}_style_${link.taskId}`,name:link.versions[0]?.name??"项目风格",description:project.ruleSet?.positive.style??"",assetIds:[],agentBible:link};
  return <AgentBibleVersionControls key={`${project.id}:${entity.id}`} project={project} kind="style" entity={entity} busy={busy}/>;
}
export function MaterialStation({project}:{project:DirectorProject}) {
  const {useState,useRef}=useBackgroundSession(`director-material:${project.id}`);
  const [advanced,setAdvanced]=useState(false),[kind,setKind]=useState<Kind>("character"),[selected,setSelected]=useState("");
  const [busy,setBusy]=useState(false),[attach,setAttach]=useState(false);
  const input=useRef<HTMLInputElement>(null),assets=useAssets(s=>s.items);
  const entries=[...project.characters.map(c=>({id:c.id,kind:"character" as Kind,name:c.name,description:c.continuity,assetIds:c.assetIds??[],agentBible:c.agentBible})),...(project.assetDefinitions??[])];
  const list=entries.filter(d=>d.kind===kind),entry=list.find(d=>d.id===selected)??list[0];
  const update=(id:string,patch:{name?:string;description?:string;assetIds?:string[]})=>{
    const p=useDirector.getState().getById(project.id)!;
    if(p.characters.some(c=>c.id===id))useDirector.getState().updateProject(p.id,{characters:p.characters.map(c=>c.id===id?{...c,...(patch.name!==undefined?{name:patch.name}:{}),...(patch.description!==undefined?{continuity:patch.description}:{}),...(patch.assetIds?{assetIds:patch.assetIds}:{}),rev:(c.rev??0)+1,updatedAt:Date.now()}:c)});
    else useDirector.getState().updateProject(p.id,{assetDefinitions:(p.assetDefinitions??[]).map(d=>d.id===id?{...d,...patch}:d)});
  };
  const add=(name?:string,assetIds:string[]=[])=>{
    const p=useDirector.getState().getById(project.id)!,id=uid(8),label=name??`${kind==="character"?"人物":kind==="scene"?"场景":"道具"} ${list.length+1}`;
    if(kind==="character")useDirector.getState().updateProject(p.id,{characters:[...p.characters,{id,name:label,continuity:"",assetIds}]});
    else useDirector.getState().updateProject(p.id,{assetDefinitions:[...(p.assetDefinitions??[]),{id,kind,name:label,description:"",assetIds}]});
    setSelected(id);
  };
  const upload=async(files:File[])=>{
    if(busy)return;setBusy(true);const target=attach?entry?.id:undefined;
    try{for(const file of files){if(!file.type.startsWith("image/"))continue;const item=await useAssets.getState().importFileGetItem(file);if(!item)continue;
      if(!item.director)useAssets.getState().patchItem(item.id,{director:{projectId:project.id,role:"reference"}});
      await mirrorProjectAsset({projectId:project.id,category:kind,assetId:item.id});
      if(target){const p=useDirector.getState().getById(project.id)!;const ids=p.characters.find(c=>c.id===target)?.assetIds??p.assetDefinitions?.find(d=>d.id===target)?.assetIds??[];update(target,{assetIds:[...new Set([...ids,item.id])]});}
      else add(file.name.replace(/\.[^.]+$/,""),[item.id]);
    }}catch(e){toast(errMsg(e),"err");}finally{setBusy(false);}
  };
  const identify=async()=>{if(!entry)return;const image=assets.find(a=>a.id===entry.assetIds[0]);if(!image)return;setBusy(true);const target=entry.id;try{await trackRunCommand('素材识图填写',{projectId:project.id,editor:'director'},async()=>{const r=await chatStream(resolveModelCard("chat"),[{role:"user",text:`为创作素材建议一个简短名称和外观定义，类别：${kind}。不推断真实人物身份。只返回 JSON {"name":"名称","description":"可见外观、服装或空间布局"}`,images:[await assetToDataUrl(image.path,image.mime)]}]);const v=parseJsonLoose(r.text) as {name?:string;description?:string};if(typeof v?.name!=="string"||typeof v.description!=="string")throw Error("未获得有效定义");update(target,{name:v.name,description:v.description});});}catch(e){toast(errMsg(e),"err");}finally{setBusy(false);}};
  if(advanced)return <><button className="st-btn" onClick={()=>setAdvanced(false)}>返回素材</button><CharacterLibraryStation project={project}/></>;
  return <div className="sw-layout" onDragOver={e=>{if(Array.from(e.dataTransfer.items).some(i=>i.type.startsWith("image/"))){e.preventDefault();e.stopPropagation();}}} onDrop={e=>{if(Array.from(e.dataTransfer.files).some(f=>f.type.startsWith("image/"))){e.preventDefault();e.stopPropagation();void upload(Array.from(e.dataTransfer.files));}}} onPaste={e=>{if((e.target as HTMLElement).closest("input,textarea,[contenteditable=true]"))return;if(Array.from(e.clipboardData.files).some(f=>f.type.startsWith("image/"))){e.preventDefault();e.stopPropagation();void upload(Array.from(e.clipboardData.files));}}}>
    <aside className="sw-list"><div className="sw-list-head"><b>项目素材</b><button className="st-btn" aria-label="新增素材定义" onClick={()=>add()}><IcPlus size={14}/></button></div><div className="sw-chips">{(["character","scene","prop"] as Kind[]).map(k=><button className={`st-btn ${kind===k?"primary":""}`} key={k} onClick={()=>{setKind(k);setSelected("");}}>{k==="character"?"人物":k==="scene"?"场景":"道具"}</button>)}</div>{list.map(d=><button className={`sw-segment ${entry?.id===d.id?"on":""}`} key={d.id} onClick={()=>setSelected(d.id)}><b>{d.name}</b><small>{d.assetIds.length} 张参考图</small></button>)}<button className="st-btn" onClick={()=>setAdvanced(true)}>角色与音色档案</button></aside>
    <main className="sw-page"><header className="sw-header"><div><h2>{kind==="character"?"人物素材":kind==="scene"?"场景素材":"道具素材"}</h2></div><button className="st-btn primary" onClick={()=>useDirector.getState().updateProject(project.id,{studioUi:{...project.studioUi,station:"director"}})}>编写分段</button></header>
      <div className="sw-upload sc-material-import">
        <button className="st-btn" disabled={busy} onClick={()=>input.current?.click()}><IcUpload size={14}/>{busy?"处理中…":"选择图片"}</button>
        {!entry && <button className="st-btn" onClick={()=>add()}><IcPlus size={14}/>手动新建</button>}
        <span>可拖入或粘贴图片</span>
        {entry && <label><input type="checkbox" checked={attach} onChange={e=>setAttach(e.target.checked)}/>追加到当前素材</label>}
        <input hidden multiple type="file" accept="image/*" ref={input} onChange={e=>{void upload(Array.from(e.target.files??[]));e.target.value="";}}/>
      </div>
      {entry&&<section><div className="sw-section-title"><h3>素材定义</h3><button className="st-btn" disabled={busy||!entry.assetIds.length} onClick={()=>void identify()}>识图填写</button></div><label>名称<input className="st-input" value={entry.name} onChange={e=>update(entry.id,{name:e.target.value})}/></label><label>定义<textarea className="st-area" rows={5} value={entry.description} onChange={e=>update(entry.id,{description:e.target.value})} placeholder="写下需要在各片段保持一致的特征…"/></label><div className="sw-thumbs">{entry.assetIds.map(id=>{const a=assets.find(a=>a.id===id);return a?<div key={id}><Thumb src={assetUrl(a.path)} alt={a.name}/><button className="st-btn" onClick={()=>update(entry.id,{assetIds:entry.assetIds.filter(x=>x!==id)})}>解除绑定</button></div>:<span key={id}>参考素材缺失</span>;})}</div><label>从资产库绑定<PopSelect size="sm" triggerIcon value="" onChange={value =>{if(value)update(entry.id,{assetIds:[...new Set([...entry.assetIds,value])]});}} aria-label={"从资产库绑定"} options={[{value: "", label: "选择已有图片…", icon: <IcInfo/>}, ...(assets.filter(a=>a.kind==="image"&&!a.deletedAt&&!entry.assetIds.includes(a.id)).map(a=>({value: a.id, label: (a.name), icon: <IcImage/>})) ?? [])]}/></label></section>}
      {entry&&entry.agentBible&&<AgentBibleVersionControls key={`${project.id}:${entry.id}`} project={project} kind={entry.kind} entity={entry} busy={busy}/>}
    </main>
  </div>;
}
