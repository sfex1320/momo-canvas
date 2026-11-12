/** 视频放大节点本体只展示空态、进度与实际视频；参数统一放底栏。 */
import {memo} from 'react';
import type {NodeProps} from '@xyflow/react';
import {NodeShell,PortIn,PortOut,mediaNodeWidth} from '../NodeShell';
import {IcDownload,IcUpscale,IcVideo} from '../../../ui/icons';
import {VideoThumb,useVideoDims} from '../../../ui/VideoThumb';
import {saveVideoAs} from '../../../core/services/imageSaver';
import {useSettings} from '../../../core/stores/settingsStore';
import {toast} from '../../../core/stores/uiStore';
import {errMsg} from '../../../core/utils';
import type {VideoEnhanceData} from '../../../core/types';

export const VideoEnhanceNode=memo(function VideoEnhanceNode({id,data,selected}:NodeProps) {
  const d=data as VideoEnhanceData,running=d.status==='running',dims=useVideoDims(d.resultUrl);
  const save=async()=>{
    if(!d.resultUrl)return;
    try {const saved=await saveVideoAs(d.resultUrl,useSettings.getState().settings.save,{model:'SeedVR2 视频放大'});if(saved)toast(`已保存 → ${saved}`,'ok');}
    catch(error){toast(errMsg(error),'err');}
  };
  return <NodeShell id={id} title="视频放大" icon={<IcUpscale size={17}/>} status={d.status} error={d.error} selected={selected}
    width={mediaNodeWidth(dims,360)} media hideUpstream headExtra={d.resultUrl?<button className="nt-btn" title="保存到本地" onClick={()=>void save()}><IcDownload size={14}/> 保存</button>:null}>
    <div className="mnode-body">
      {running?<div className="enh-running" role="status">
        <div className="enh-stage">{d.progress??'准备视频放大…'}</div>
        <div className="enh-bar"><div className="enh-bar-fill" style={{width:`${d.progressPct??0}%`}}/></div>
        <div className="enh-pct">{d.progressPct===undefined?'处理中…':`${d.progressPct}%`}</div>
      </div>:d.resultUrl?<div className="media-main" title={d.reportDetail}>
        <VideoThumb className="img-main" previewOnClick={false} src={d.resultUrl}/>
        <span className="res-badge">{d.resultW}×{d.resultH} · {((d.elapsedMs??0)/1000).toFixed(1)} 秒</span>
      </div>:<div className="gen-empty"><IcVideo size={24}/><span>连接一段视频到左侧<br/>选中后在底栏点「放大视频」</span></div>}
      {!running&&d.reportDetail?<div className="enh-report" title={d.reportDetail} aria-label="视频放大处理详情">{typeof data.agentSummary === 'string' ? data.agentSummary : d.resultUrl?'SeedVR2 · 视频':'已停止'}</div>:null}
    </div>
    <PortIn/><PortOut kind="video"/>
  </NodeShell>;
});
