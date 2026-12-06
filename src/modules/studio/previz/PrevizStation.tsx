import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { projectFrame } from "../../../core/studio/projectFrame";
import { useDirectorCtx } from "../../../core/directorContext";
import { useDirector } from "../../../core/stores/directorStore";
import type { DirectorProject, PrevizEntity } from "../../../core/types";
import { errMsg, isTauri } from "../../../core/utils";
import { buildPostTimeline } from "../../../core/directorTimeline";
import { directorSubtitleClock } from "../../../core/directorRender";
import { normalizeSubtitleStyle, scriptDialogueCues, wrapSubtitleText } from "../../../core/studio/scriptDialogueCues";
import { followStudioAppearance } from "./stageAppearance";
import "./previz-station.css";

type Draft = Record<string, unknown>;

function sourceSignature(source: unknown) {
  const text=JSON.stringify(source);
  let hash=2166136261;
  for(let i=0;i<text.length;i++) hash=Math.imul(hash ^ text.charCodeAt(i),16777619);
  return text.length.toString(36)+"-"+(hash>>>0).toString(36);
}

type StageCaption = {startSec:number;endSec:number;text:string};
function stageSubtitles(project:DirectorProject) {
  const segments:Record<string,{duration:number;shots:{id:string;from:number;to:number}[];cues:StageCaption[]}> = Object.create(null);
  const all=project.scenes.flatMap(scene=>scene.segments);
  for(const seg of all){
    const shots=seg.shots?.length?seg.shots.map(s=>({id:s.id,from:s.startSec,to:s.endSec})):[{id:seg.id,from:0,to:seg.durationSec}];
    segments[seg.id]={duration:seg.durationSec,shots,cues:scriptDialogueCues(seg)};
  }
  const track={style:normalizeSubtitleStyle(project.postTimeline?.subtitleStyle),segments,wrap:wrapSubtitleText,note:''};
  const authored=project.postTimeline?.subtitles;
  if(!authored?.length){
    if(project.postTimeline?.subtitlesAuthored)for(const segment of Object.values(segments))segment.cues=[];
    return track;
  }
  const intersect=(id:string,from:number,to:number,map:(t:number)=>number)=>{
    for(const cue of authored){
      const start=Math.max(cue.startSec,from),end=Math.min(cue.endSec,to);
      if(end>start&&cue.text.trim())segments[id].cues.push({startSec:map(start),endSec:map(end),text:cue.text});
    }
  };
  try{
    const view=buildPostTimeline(project);
    if(view.clips.length){
      // Restore the source shot clock from the authored final film, including
      // insert cards, trims and piecewise time remapping.
      const clock=directorSubtitleClock(view);
      view.clips.forEach((clip,index)=>{
        segments[clip.segment.id].cues=authored.filter(cue=>cue.text.trim()).flatMap(cue=>
          clock.sourceRanges(index,cue.startSec,cue.endSec).map(span=>({...span,text:cue.text})));
      });
      return track;
    }
  }catch{
    // A temporarily invalid cut should not interrupt stage editing. Script cues
    // still have authoritative segment bounds; final-edited cues do not.
    track.note='初剪时间线暂不能定位字幕，当前按片段台词预估。';
    return track;
  }
  let at=0;
  for(const seg of all){
    const start=at;segments[seg.id].cues=[];
    intersect(seg.id,start,start+seg.durationSec,t=>t-start);
    at+=seg.durationSec;
  }
  return track;
}

function stageInput(project: DirectorProject, segment?: string | null, single = false) {
  const rows = project.scenes.flatMap(scene => scene.segments.filter(g => !single || g.id === segment).flatMap(g => {
    const base = {segment:g.id, place:scene.location, line:(g.dialogue ?? []).join("，"), cast:g.characterIds, segmentDuration:g.durationSec};
    const shots = g.shots ?? [];
    if (!shots.length) return [{...base, shot:g.id, start:0, end:g.durationSec, duration:g.durationSec, action:g.summary || g.scriptText || "", sound:"", camera:"", size:""}];
    return shots.map(shot => ({...base, shot:shot.id, start:shot.startSec, end:shot.endSec, duration:shot.endSec-shot.startSec, action:shot.action,
      sound:shot.audio, camera:shot.camera, size:shot.shotSize}));
  }));
  const key = single ? "segment-"+segment : "film";
  const characters=(project.characters ?? []).map(c=>({id:c.id,name:c.name,description:c.identity||c.continuity}));
  const signature=sourceSignature([rows,characters,project.aspect]);
  const frame=projectFrame(project);
  return {signature,shortEdge:Math.min(frame.width,frame.height),id:project.id+":"+key, key, name:project.name, aspect:project.aspect, rows, segment,
    characters, legacy:project.threedEntities, saved:project.previsDrafts?.[key]};
}

type StageInput = ReturnType<typeof stageInput>;
type StageHost = {
  plan:(text:string,entities:PrevizEntity[],signal:AbortSignal)=>ReturnType<typeof import('../../director/threed/sceneAssistant').planSceneChanges>;
  advise:typeof import('../../director/threed/stagingAdvice').adviseStaging;
  openScript:(segment?:string)=>void;
  rebuild:()=>void;
  native?: import('./nativeModels').NativeStageModels;
  showObjectColors?: boolean;
  saveScene: (draft: Draft) => void;
  saveMovie: (blob: Blob) => Promise<void>;
  collectMovie: (blob: Blob, segment?: string) => Promise<void>;
  collectStill: (url:string,label:string,destination:string,segment?:string,prompt?:string,aspect?:string) => Promise<string|void>;
};
type StageApi = {mount:(input:StageInput & {subtitleTrack:ReturnType<typeof stageSubtitles>}, host:StageHost)=>void; close:()=>void; reset:(input:StageInput)=>void; setSubtitles:(track:ReturnType<typeof stageSubtitles>)=>void; seekSegment:(id?:string|null)=>void};

function FilmStage({project, segment, single, recover, standalone}: {project:DirectorProject; segment?:string|null; single:boolean; recover:()=>void; standalone?:boolean}) {
  const iframe = useRef<HTMLIFrameElement>(null);
  const api = useRef<StageApi | null>(null);
  const library = useRef<import('./nativeModels').NativeStageModels | undefined>(undefined);
  const latest=useRef(project);latest.current=project;
  const activeSegment=useRef(segment);activeSegment.current=segment;
  const subtitles=useMemo(()=>stageSubtitles(project),[project.scenes,project.postTimeline,project.audioTracks,project.qualityReports,project.targetDurationSec]);
  const subtitleRef=useRef(subtitles);subtitleRef.current=subtitles;
  useEffect(()=>{api.current?.setSubtitles(subtitles);},[subtitles]);
  const epoch = useRef(0);
  const [error,setError] = useState("");
  const [loading,setLoading] = useState(true);
  useLayoutEffect(()=>{if(iframe.current)return followStudioAppearance(iframe.current);},[]);
  const input = () => stageInput(useDirector.getState().getById(project.id) ?? project, segment, single);
  useLayoutEffect(() => () => { ++epoch.current; api.current?.close(); api.current = null; library.current?.dispose(); }, []);
  useEffect(() => { api.current?.seekSegment(segment); }, [segment]);

  async function connect() {
    const token=++epoch.current;
    setLoading(true);
    try {
      const stage = (iframe.current?.contentWindow as (Window & {momoPreviz?:StageApi})|null)?.momoPreviz;
      if (!stage) throw Error("本地预演资源未能加载。");
      const data = input();
      {
        const {NativeStageModels}=await import('./nativeModels');
        if(token!==epoch.current)return;
        const models=library.current??=new NativeStageModels(standalone);
        await models.loadCatalog();
        if(token!==epoch.current)return;
        const objects=data.saved?.nativeImported?[]:[...(data.legacy??[])];
        const drafts: Draft[] = data.saved ? [data.saved] : [];
        const sequence = data.saved?.stageSequence as {scenes?: {draft?: Draft}[]} | undefined;
        if(Array.isArray(sequence?.scenes)){
          for(const item of sequence.scenes)if(item?.draft)drafts.push(item.draft);
        }
        for(const draft of drafts)for(const key of ['actors','props']){
          const rows=draft[key];
          if(Array.isArray(rows))for(const row of rows)if(row?.nativeEntity)objects.push(row.nativeEntity);
        }
        for(const entity of objects)await models.load(entity);
        if(token!==epoch.current)return;
      }
      const host:StageHost = {
        async plan(text,entities,signal){
          const {planSceneChanges}=await import('../../director/threed/sceneAssistant');
          const {jobCenter}=await import('../../../core/studio/jobCenter');
          signal.throwIfAborted();
          const job=jobCenter.begin({projectId:project.id,kind:'analyze',label:'3D AI 布景',cancellable:false});
          try{const result=await planSceneChanges(text,entities,signal);signal.throwIfAborted();job.done('布景方案已生成');return result;}
          catch(error){if(signal.aborted)job.cancel();else job.fail(errMsg(error));throw error;}
        },
        async advise(idea,context,photo,signal){
          const {adviseStaging}=await import('../../director/threed/stagingAdvice');
          const {jobCenter}=await import('../../../core/studio/jobCenter');
          const job=jobCenter.begin({projectId:project.id,kind:'analyze',label:'3D 拍摄方案',cancellable:false});
          try{const result=await adviseStaging(idea,context,photo,signal);job.done('拍摄方案已生成');return result;}
          catch(error){if(signal.aborted)job.cancel();else job.fail(errMsg(error));throw error;}
        },
        openScript:(segmentId)=>{
          if (standalone) return;
          const store=useDirector.getState(),current=store.getById(project.id);
          if(!current)return;
          const segId=segmentId || activeSegment.current;
          if(segId && current.scenes.some(scene=>scene.segments.some(seg=>seg.id===segId)))useDirectorCtx.getState().setSeg(segId);
          store.updateProject(current.id,{studioUi:{...current.studioUi,station:'director'}});
        },
        rebuild:()=>api.current?.reset(stageInput(useDirector.getState().getById(project.id)??latest.current,activeSegment.current,single)),
        native:library.current,
        showObjectColors:standalone,
        async collectStill(url,label,destination,segId,prompt,aspect) {
          const name=project.name+" · "+label;
          if(destination==="file"){
            const {saveImageAs}=await import("../../../core/services/imageSaver");
            const {useSettings}=await import("../../../core/stores/settingsStore");
            const path=await saveImageAs(url,{...useSettings.getState().settings.save,format:url.startsWith("data:image/jpeg;")?"jpeg":"png"},{model:label,prompt:name});
            return path?"已保存到 "+path:isTauri?"已取消保存":"已下载"+label;
          }
          const {useAssets}=await import("../../../core/stores/assetStore");
          const asset=await useAssets.getState().collect({src:url,name,kind:"image",boardId:project.boardId,model:"3D 预演 · "+label,director:{projectId:project.id,role:"generated"}});
          if(!asset)throw Error("参考图未能保存到资产库");
          if (standalone) {
            const { useBoard, flushBoards } = await import("../../../core/stores/boardStore");
            const board = useBoard.getState();
            const node = board.activeId === project.boardId && board.nodes.find(item => item.id === project.nodeId && item.data.projectId === project.id);
            if (node) {
              board.updateData(node.id, { cover: url }, { boardId: project.boardId, result: true });
              await flushBoards();
            }
          }
          if(destination==="canvas"||destination==="generate"){
            const {useBoard}=await import("../../../core/stores/boardStore");
            const {applyWirePlan}=await import("../../../core/aiWire");
            const {planPlacement}=await import("../../../core/canvasTask/context");
            const board=useBoard.getState();
            if(board.activeId!==project.boardId)throw Error("参考图已入库，请切回项目画布后发送");
            const anchor=board.nodes.find(n=>n.id===project.nodeId)??board.nodes[board.nodes.length-1];
            const at=anchor?planPlacement(board.nodes,anchor.id):{x:0,y:0};
            const image={src:url,status:"done",name};
            if(destination==="generate"){
              applyWirePlan({summary:"按预演姿势生成场景",nodes:[
                {ref:"pose",kind:"image",note:label,data:image},
                {ref:"scene",kind:"imageGen",note:"按姿势生成场景",data:{name:"按姿势生成场景",prompt,aspect:aspect||latest.current.aspect}}
              ],edges:[{from:"pose",to:"scene",port:"image"}]},at);
              return "已连到项目画布的「按姿势生成场景」，打开节点即可选模型生成";
            }
            board.addNode("image",at,image);
          }
          if(destination==="shot"){
            const store=useDirector.getState();
            const target=store.getById(project.id)?.scenes.flatMap(s=>s.segments).find(s=>s.id===segId);
            if(!target)throw Error("参考图已入库，此镜头未关联项目片段");
            store.patchSegment(project.id,target.id,{slots:[...(target.slots??[]),{semantic:"layoutGuide",assetIds:[asset.id],auto:false,referenceRole:"spatialLayout",label}]});
          }
        },
        saveScene(draft) {
          const store=useDirector.getState(), current=store.getById(project.id);
          if (current) store.updateProject(project.id, {previsDrafts:{...current.previsDrafts, [data.key]:draft}});
        },
        async saveMovie(blob) {
          const {saveVideoAs} = await import("../../../core/services/imageSaver");
          const {useSettings} = await import("../../../core/stores/settingsStore");
          const url=URL.createObjectURL(blob);
          try { await saveVideoAs(url,useSettings.getState().settings.save,{model:"白模预演",prompt:project.name}); }
          finally { window.setTimeout(()=>URL.revokeObjectURL(url),5000); }
        },
        async collectMovie(blob, segmentId) {
          const {useAssets}=await import("../../../core/stores/assetStore");
          const url=URL.createObjectURL(blob);
          try {
            const asset=await useAssets.getState().collect({src:url,kind:"video",name:project.name+" · 白模预演.mp4",
              boardId:project.boardId,model:"白模预演",director:{projectId:project.id,role:"generated"}});
            if(!asset) throw Error("素材保存失败");
            if(segmentId) {
              const store=useDirector.getState();
              const target=store.getById(project.id)?.scenes.flatMap(s=>s.segments).find(g=>g.id===segmentId);
              if (!target) throw Error("文件已入库，原片段已移除");
              store.patchSegment(project.id,segmentId,{slots:[...(target.slots??[]),{semantic:"referenceVideo",assetIds:[asset.id],auto:false,label:"白模预演"}]});
            }
          } finally { URL.revokeObjectURL(url); }
        }
      };
      api.current=stage; stage.mount({...data,subtitleTrack:subtitleRef.current},host); setError("");
    } catch(e) {if(token===epoch.current)setError(errMsg(e));}
    finally {if(token===epoch.current)setLoading(false);}
  }
  const data=stageInput(project,segment,single);
  const stale = data.saved && data.saved.momoSource !== data.signature;
  return <>
    {loading && <div role="status" className="st-previs-notice">正在载入本地白模…</div>}
    {error && <div role="alert" className="st-previs-notice">{error} {segment && !single && <button className="st-btn" onClick={recover}>仅打开选中片段</button>}</div>}
    {(stale||error||single) && <div className="st-previs-recovery">
      {single&&<span>单片段工程</span>}{stale && <span role="status">台本有更新，当前显示已保存的布景</span>}
      <button className="st-btn" title="按当前台本重新布景。可在预演中撤销。" onClick={()=>{
        try {if(error){connect();return;} if(!api.current) throw Error("预演正在载入"); api.current.reset(input());setError("");}
        catch(e){setError(errMsg(e));}
      }}>从台本重新布景</button>
    </div>}
    <iframe title="白模摄影棚" ref={iframe} src={import.meta.env.BASE_URL+"director-previs/index.html"} onLoad={connect}
      hidden={!!error}/>
  </>;
}

export function PrevizStation({project, standalone}: {project:DirectorProject; standalone?:boolean}) {
  const selected = useDirectorCtx(s=>s.segId);
  const segment = standalone ? undefined : selected;
  const [single,setSingle]=useState(false);
  return <section className="st-previs" aria-label="3D 预演">
    <FilmStage key={project.id+(single?":"+segment:"")} project={project} segment={segment} single={single} recover={()=>setSingle(true)} standalone={standalone}/>
  </section>;
}
