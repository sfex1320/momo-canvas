import type {PosterJob} from '../../core/types';
import {PopSelect} from '../../ui/PopSelect';
import {IcLayers} from '../../ui/icons';
import {selectRepairVersion} from '../../core/poster/repairVersions';

export function PosterRepairVersions({job,layerId,disabled,onPatch}:{job:PosterJob;layerId:string;disabled:boolean;onPatch:(patch:Partial<PosterJob>)=>void}){
 const versions=job.repairVersions?.[layerId]??[],candidate=job.repairCandidates?.[layerId];
 if(!versions.length)return null;
 return <div className="poster-repair-versions"><label>历史版本<PopSelect disabled={disabled} value={candidate?.src??''} options={[{value:'',label:'选择历史版本',icon:<IcLayers size={14}/>},...versions.map((v,i)=>({value:v.src,label:i===0?'最初拆分图层':`候选 ${i} · ${v.model??(v.method==='manual'?'导入图片':'本地修补')}`,icon:<IcLayers size={14}/>}))]} onChange={src=>{if(src)onPatch(selectRepairVersion(job,layerId,src));}}/></label>{candidate?.config?.prompt&&<p>此候选使用的要求：{candidate.config.prompt}</p>}<p>选择历史版本只切换编辑基底；确认采用后才替换图层。修改基底后请重新绘制局部蒙版。</p></div>;
}
