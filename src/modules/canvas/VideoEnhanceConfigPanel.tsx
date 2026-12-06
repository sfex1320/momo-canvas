/** 视频放大参数仅存节点；只在选中时检查现有 ComfyUI，不自动启动或运行。 */
import {useEffect,useState} from 'react';
import {useBoard} from '../../core/stores/boardStore';
import {useSettings} from '../../core/stores/settingsStore';
import {collectUpstream,runFlow} from '../../core/runner';
import {abortNode} from '../../core/runControl';
import {checkSeedvrVideoAvailability,readSeedvrVideoMetadata} from '../../core/enhanceSeedvrVideo';
import {estimateSeedvrVideoResources,normalizeSeedvrVideoBatch,buildSeedvrVideoWorkflow,type SeedvrVideoMetadata} from '../../core/enhanceSeedvrVideoWorkflow';
import type {SeedvrAvailability} from '../../core/enhanceSeedvr';
import type {VideoEnhanceData} from '../../core/types';
import {PopSelect} from '../../ui/PopSelect';
import {NumberInput} from '../../ui/NumberInput';
import {Switch} from '../../ui/kit';
import {IcFilmFrame,IcLoading,IcResize,IcStop,IcUpscale,IcLayers} from '../../ui/icons';
import {ExternalDepBadge} from '../../ui/ExternalDepBadge';
import {useComfyRuntime} from '../../core/comfyRuntime';

const targets=[720,1080,1440,2160].map(n=>({value:String(n),label:`短边 ${n}`,icon:<IcResize size={14}/>}));
function VideoToggle({label,on,onChange,disabled,title}:{label:string;on:boolean;onChange:(v:boolean)=>void;disabled:boolean;title?:string}) {
  return <div className="video-enhance-toggle" title={title}><span>{label}</span><fieldset disabled={disabled}><Switch label={label} on={on} onChange={onChange}/></fieldset></div>;
}
export function VideoEnhanceConfigPanel() {
  const node=useBoard(s=>{const n=s.nodes.find(n=>n.selected);return n?.type==='videoEnhance'&&!s.nodes.some(other=>other.selected&&other.id!==n.id)?n:undefined;});
  const id=node?.id,host=useSettings(s=>s.settings.comfy.host),upd=useBoard(s=>s.updateData),comfyLauncher=useComfyRuntime(s=>!!s.launcher);
  const input=useBoard(()=>id?collectUpstream(id).videos[0]:undefined);
  const [status,setStatus]=useState<SeedvrAvailability>(),[metadata,setMetadata]=useState<SeedvrVideoMetadata>();
  useEffect(()=>{
    setStatus(undefined);if(!id)return;
    const c=new AbortController();void checkSeedvrVideoAvailability({host,signal:c.signal}).then(s=>{if(!c.signal.aborted)setStatus(s);}).catch(()=>{});return()=>c.abort();
  },[id,host]);
  useEffect(()=>{
    setMetadata(undefined);if(!input)return;
    const c=new AbortController();void readSeedvrVideoMetadata(input,c.signal).then(m=>{if(!c.signal.aborted)setMetadata(m);}).catch(()=>{});return()=>c.abort();
  },[input]);
  if(!node||!id)return null;
  const d=node.data as VideoEnhanceData,running=d.status==='running';
  const models=(status?.models.dit??[]).filter(model=>/[37]b/i.test(model));
  const defaultLabel=status?.defaults.dit?status.defaults.dit.replace(/^seedvr2_ema_/i,'').replace(/\.(gguf|safetensors)$/i,''):'3B Q4 优先';
  const options=[{value:'',label:defaultLabel+' · 默认',icon:<IcLayers size={14}/>},...models.map(model=>({value:model,label:model.replace(/^seedvr2_ema_/i,'').replace(/\.(gguf|safetensors)$/i,''),desc:model,icon:<IcLayers size={14}/>}))];
  let plan:ReturnType<typeof buildSeedvrVideoWorkflow>|undefined,parameterError:string|undefined;
  if(status?.ok&&status.objectInfo)try{plan=buildSeedvrVideoWorkflow(status.objectInfo,d);}catch(e){parameterError=e instanceof Error?e.message:String(e);}
  const estimate=metadata?estimateSeedvrVideoResources(metadata,{...d,...(plan?{resolution:plan.resolution,batchSize:plan.batchSize,ditModel:plan.models.dit}:{})}):undefined;
  const batchMeta=status?.objectInfo?.SeedVR2VideoUpscaler?.input?.required?.batch_size;
  const batchConfig=Array.isArray(batchMeta)?batchMeta[1] as {min?:number;max?:number}:undefined;
  return <div className="gen-panel enh-config-panel video-enhance-panel">
    <div className="ed-main glass nowheel">
      <div className="gd-toolbar">
        <span className="ed-title"><IcUpscale size={15}/> 视频放大</span>
        <PopSelect up triggerIcon title="目标短边" aria-label="目标短边" value={String(d.resolution??1080)} options={targets} disabled={running} onChange={v=>upd(id,{resolution:Number(v)})}/>
        <PopSelect up triggerIcon title="SeedVR2 模型" aria-label="SeedVR2 模型" value={d.ditModel??''} options={options} disabled={running} onChange={ditModel=>upd(id,{ditModel:ditModel||undefined})}/>
        <label className="video-enhance-batch" title="批大小须为 4n+1：1、5、9、13…；越大越占显存"><IcFilmFrame size={14}/><span>批大小</span>
          <NumberInput className="input sm" aria-label="视频批大小" min={batchConfig?.min??1} max={batchConfig?.max??16384} step={4} disabled={running} value={d.batchSize??5}
            onChange={e=>upd(id,{batchSize:Number(e.target.value)})} onBlur={()=>{if(status?.objectInfo)try{upd(id,{batchSize:normalizeSeedvrVideoBatch(status.objectInfo,d.batchSize)});}catch{}}}/>
        </label>
        <VideoToggle label="保留原音轨" on={d.keepAudio!==false} disabled={running} onChange={keepAudio=>upd(id,{keepAudio})}/>
        <span className="gd-toolbar-sp"/>
        {running?<button className="btn" aria-label="停止视频放大" title="中断 ComfyUI 并清空其排队任务；下载时只停止本次读取" onClick={()=>abortNode(id)}><IcStop size={14}/> 停止</button>
          :<button className="btn primary" onClick={()=>void runFlow(id)}><IcUpscale size={15}/> 放大视频</button>}
      </div>
      <div className="gp-foot enh-engine-status" role="status">
        {/* 纯展示徽标：沿用面板已有的 SeedVR2 视频可用性检查结果，不另发探测 */}
        {status?<ExternalDepBadge kind="comfyui" status={status.ok?'ready':status.reason==='offline'&&comfyLauncher?'stopped':'missing'} detail="SeedVR2 视频放大需要本机 ComfyUI（含 Python）与 SeedVR2 插件"/>:null}
        <span>{!status?<><IcLoading size={12}/> 正在检查本机 ComfyUI…</>:status.ok?parameterError??'ComfyUI 已连接 · 原帧率直通 · '+(plan?`跨批重叠 ${plan.temporalOverlap} 帧`:'SeedVR2'):status.message}</span>
        <span>批大小按 4n+1；先用短视频和 3B Q4。模型可能改动细节，完成后请预览核对。</span>
      </div>
      {estimate?<div className={`enh-est ${estimate.longVideo?'warn':'ok'}`} title="按分辨率、批量和时长保守估算，不是显卡实测" role="status">{estimate.note}</div>:null}
      {plan?.notices.map(notice=><div className="gp-foot" key={notice}>{notice}</div>)}
      <div className="video-enhance-foot">
        <span className="gp-hint">视频结果会保留在 ComfyUI output/momo_tmp，可手动清理。</span>
        <VideoToggle label="完成后释放显存" title="调用 ComfyUI /free 卸载全部模型；默认保留缓存，下次运行更快" on={!!d.freeAfter} disabled={running} onChange={freeAfter=>upd(id,{freeAfter})}/>
      </div>
    </div>
  </div>;
}
