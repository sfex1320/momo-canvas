import { useState } from "react";
import { NumberInput } from "../../../ui/NumberInput";
import { addSubtitle, buildPostTimeline, type PostTimelineView, ensurePostTimeline, patchSubtitle, removeSubtitle } from "../../../core/directorTimeline";
import { generatedDirectorSubtitles, scriptVoiceOffsets } from "../../../core/directorRender";
import { useDirector } from "../../../core/stores/directorStore";
import { useAssets } from "../../../core/stores/assetStore";
import { assetUrl } from "../../../core/services/assetFiles";
import { audioDuration } from "../../../core/directorExport";
import { normalizeSubtitleStyle } from "../../../core/studio/scriptDialogueCues";
import { toast } from "../../../core/stores/uiStore";
import { uid, errMsg } from "../../../core/utils";
import { IcText, IcPlus, IcClose } from "../../../ui/icons";
import type { DirectorProject, PostSubtitleStyle } from "../../../core/types";

export function SubtitleEditor({project,view,total,playhead}:{project:DirectorProject;view:PostTimelineView;total:number;playhead:number}){
  const [busy,setBusy]=useState(false);
  const style=normalizeSubtitleStyle(project.postTimeline?.subtitleStyle);
  function applyStyle(patch:Partial<PostSubtitleStyle>){
    const store=useDirector.getState(),live=store.getById(project.id);
    if(live)store.updateProject(live.id,{postTimeline:{...ensurePostTimeline(live),subtitleStyle:normalizeSubtitleStyle({...style,...patch})}});
  }
  async function generate(){
    if(busy)return;setBusy(true);
    try{
      const durations=new Map<string,number>();
      const files=useAssets.getState().items;
      const ids=new Set(view.audio.filter(a=>!a.track.muted && ["dialogue","narration"].includes(a.track.kind)).map(a=>a.track.assetId));
      await Promise.all([...ids].map(async id=>{
        const asset=id&&files.find(f=>f.id===id&&!f.deletedAt);
        if(asset)durations.set(asset.id,await audioDuration(assetUrl(asset.path)));
      }));
      const store=useDirector.getState(),live=store.getById(project.id);
      if(!live)return;
      const pt=ensurePostTimeline(live),offsets=scriptVoiceOffsets(buildPostTimeline(live),durations);
      const audioTracks=live.audioTracks?.map(t=>offsets.has(t.id)?{...t,dialogueOffsetSec:offsets.get(t.id)}:t);
      const moved=audioTracks?.some((t,i)=>(t.dialogueOffsetSec??0)!==(live.audioTracks?.[i]?.dialogueOffsetSec??0));
      const cues=generatedDirectorSubtitles(buildPostTimeline({...live,audioTracks}),durations);
      const added=cues.filter(c=>!pt.subtitles.some(s=>s.sourceKey===c.sourceKey || (s.text===c.text&&Math.abs(s.startSec-c.startSec)<.02&&Math.abs(s.endSec-c.endSec)<.02)));
      if(added.length||moved)store.updateProject(live.id,{...(moved?{audioTracks}:{}),postTimeline:{...pt,subtitlesAuthored:true,subtitleStyle:normalizeSubtitleStyle(pt.subtitleStyle),
        subtitles:[...pt.subtitles,...added.map(c=>({...c,id:uid(8)}))]}});
      toast(added.length?`已添加 ${added.length} 条字幕`:cues.length?"台词已在字幕轨上":"当前采用片段没有可定位的台词",added.length?"ok":"info");
    }catch(e){toast(errMsg(e),"err");}finally{setBusy(false);}
  }
  function add(){
    const start=Math.max(0,Math.min(playhead,total-.1));
    addSubtitle(project.id,start,Math.min(start+2,total),"新字幕");
  }
  return <div className="ds-subed">
    <div className="ds-card-title"><IcText size={14}/>字幕（{view.subtitles.length} 条）</div>
    <div className="ds-subed-tools">
      <button className="btn sm" disabled={busy||!view.clips.length} onClick={()=>void generate()} title="配音按实际音轨定位；文稿按镜头原话定位，缺少标记时按句长估时">{busy?"定位中…":"自动配字幕"}</button>
      <button className="btn sm ghost" onClick={add} disabled={!view.clips.length}><IcPlus size={12}/>添加字幕</button>
      <label>字号 <select aria-label="字幕字号" value={style.fontPercent} onChange={e=>applyStyle({fontPercent:Number(e.target.value)})}>
        {[...new Set([2,3,4,5,6,8,style.fontPercent])].sort((a,b)=>a-b).map(n=><option key={n} value={n}>{n}%</option>)}</select></label>
      <label>位置 <select aria-label="字幕位置" value={style.position} onChange={e=>applyStyle({position:e.target.value==="top"?"top":"bottom"})}><option value="bottom">下方</option><option value="top">上方</option></select></label>
    </div>
    <div className="ds-subed-list">{view.subtitles.map(s=><div key={s.id} className="ds-subed-row">
      <NumberInput className="input sm nodrag ds-subed-t" aria-label="字幕开始秒" type="number" min={0} max={s.endSec-.001} step={.1} value={+s.startSec.toFixed(3)}
        onChange={e=>{const n=e.currentTarget.valueAsNumber;if(n>=0&&n<s.endSec)patchSubtitle(project.id,s.id,{startSec:n});}}/>
      <span aria-hidden>–</span>
      <NumberInput className="input sm nodrag ds-subed-t" aria-label="字幕结束秒" type="number" min={s.startSec+.001} max={total} step={.1} value={+s.endSec.toFixed(3)}
        onChange={e=>{const n=e.currentTarget.valueAsNumber;if(n>s.startSec&&n<=total)patchSubtitle(project.id,s.id,{endSec:n});}}/>
      <input className="input nodrag ds-subed-text" aria-label="字幕正文" value={s.text} onChange={e=>patchSubtitle(project.id,s.id,{text:e.target.value})}/>
      <button className="icon-btn danger" title="删除这条字幕" onClick={()=>removeSubtitle(project.id,s.id)}><IcClose size={12}/></button>
    </div>)}</div>
  </div>;
}
