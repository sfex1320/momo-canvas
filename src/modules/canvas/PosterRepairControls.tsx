import type {PosterRepairConfig} from '../../core/types';
import {ModelPicker} from '../../ui/ModelPicker';
import {PopSelect} from '../../ui/PopSelect';
import {IcLayers} from '../../ui/icons';
import {ExternalDepBadge,type ExternalDepStatus} from '../../ui/ExternalDepBadge';
import {useComfyDepStatus} from '../../ui/useComfyDepStatus';
import {resolveModelCard,useSettings} from '../../core/stores/settingsStore';
import {gptQualities} from '../../core/modelMeta';

export const defaultPosterRepair:PosterRepairConfig={method:'telea',resolution:'original',quality:'auto',prompt:''};
export function PosterRepairControls({value,onChange,disabled,hasCandidate=false,pythonStatus}:{hasCandidate?:boolean;/** 纯展示徽标用：面板已有的 LaMa 环境检查结果，未检测时不传 */pythonStatus?:ExternalDepStatus;value:PosterRepairConfig;onChange:(v:PosterRepairConfig)=>void;disabled:boolean}){
 useSettings(s=>s.settings.models);
 const comfyStatus=useComfyDepStatus();
 let model='';try{model=resolveModelCard('image',value.modelId).model;}catch{/* 未配置时由选择器显示空态。 */}
 const patch=(p:Partial<PosterRepairConfig>)=>onChange({...value,...p});
 const options=(items:[string,string][])=>items.map(([value,label])=>({value,label,icon:<IcLayers size={14}/>}));
 return <fieldset disabled={disabled} className="poster-repair-config"><label>编辑基底<PopSelect value={value.base??'layer'} options={options([['layer','当前已采用图层'],...(hasCandidate?[['candidate','当前候选 · 继续修改'] as [string,string]]:[]),['original','最初拆分图层']])} onChange={base=>patch({base:base as PosterRepairConfig['base']})}/></label><label>局部补齐方式<PopSelect value={value.method} options={options([['telea','简单背景 · 本地'],['lama','LaMa 纹理修补 · CPU'],['model','所选绘画模型 · 生成候选'],['qwen21','本地 Qwen Image 2.1 · 补齐/透明材质'],['erase','擦除为透明']])} onChange={v=>patch({method:v as PosterRepairConfig['method']})}/>{value.method==='lama'&&pythonStatus?<span><ExternalDepBadge kind="python" status={pythonStatus} detail="LaMa 纹理修补需要本机 Python 海报环境（可选 LaMa 权重）"/></span>:null}</label>
 {(value.method==='model'||value.method==='qwen21')&&<><label>操作范围<PopSelect value={value.operation??'repair'} options={options([['repair','蒙版内补齐'],['replace','整层继续修改（保留外形）'],['regenerate','重新设计元素（生成新候选）']])} onChange={operation=>patch({operation:operation as PosterRepairConfig['operation']})}/></label>{value.method==='model'?<label>修补模型<ModelPicker role="image" value={value.modelId} onChange={modelId=>patch({modelId,quality:'auto'})}/></label>:<p><ExternalDepBadge kind="comfyui" status={comfyStatus} detail="本地 Qwen Image 2.1 补齐需要本机 ComfyUI（含 Python）服务在线"/>{' '}使用当前 ComfyUI 的 Qwen Image 2.1。透明玻璃可选整层替换并写明保留瓶盖、标签、折射与透光；结果需对比原物。质量档由本地固定工作流控制。</p>}<label>生成分辨率<PopSelect value={value.resolution} options={options([['original','跟随原图'],['2K','2K 请求'],['4K','4K 请求']])} onChange={v=>patch({resolution:v as PosterRepairConfig['resolution']})}/></label>{value.method==='model'&&<label>质量<PopSelect value={value.quality} options={gptQualities(model).map(v=>({...v,icon:<IcLayers size={14}/>}))} onChange={quality=>patch({quality})}/></label>}<label>补齐／替换要求<textarea className="input" value={value.prompt} placeholder="例如：补齐纸张边缘和阴影，保持产品外形" onChange={e=>patch({prompt:e.target.value})}/></label><p>配置只用于当前层。点击生成候选才调用所选服务，可能计费。{value.operation==='regenerate'?'无需蒙版；以参考图的位置和朝向重新设计，外形与材质按新提示词生成。':value.operation==='replace'?'无需蒙版；以编辑基底继续修改整体，尽量保持原外形。':'局部补齐只合回蒙版内。'}4K 是请求档，不会自动重试。</p></>}
 </fieldset>;
}
