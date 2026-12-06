import { useEffect } from 'react';
import { useVectorParts, openVectorPartsSettings } from '../../core/stores/vectorPartsStore';
import {useSettings,resolveModelCard} from '../../core/stores/settingsStore';
import {chatCaps} from '../../core/modelMeta';
import type {StructuredOptions} from '../../core/vectorRebuild/structured/types';
import { ExternalDepBadge } from '../../ui/ExternalDepBadge';
import { InfoTip } from '../../ui/InfoTip';
import {PopSelect} from '../../ui/PopSelect';
import {ModelPicker} from '../../ui/ModelPicker';
import {IcBox,IcBrain,IcVector} from '../../ui/icons';
import type {StructuredCandidate} from '../../core/vectorRebuild/structuredCandidate';

/** 使用候选中持久化的对应版本报告，切换优化前后及重新打开面板时保持同源。 */
export function VectorSourceStatus({value}:{value:StructuredCandidate}) {
  if(value.options.layering!=='stacked')return null;
  const note=value.parts.flatMap(p=>p.notes).find(n=>n.startsWith('回源检查：'));
  return <p className="vr-hint" data-vr-source-comparison role="status" title="初次生成的最终SVG按原尺寸与原图比较；通道差大于48并按容差腐蚀。核心占比大于0.5%或MAE大于12时提示与原图差异，只提示，不自动切换模式。手动调整后请重新生成以更新报告。">{note??'旧稿未记录回源检查，请重新生成。'}</p>;
}
type PartConfig=Pick<StructuredOptions,'partEngine'|'partVisionModelId'>;
export function VectorPartsStatus({config={},onChange,disabled=false,onRefresh,onOpenSettings=openVectorPartsSettings}:{config?:PartConfig;onChange?:(value:PartConfig)=>void;disabled?:boolean;onRefresh?:()=>void;onOpenSettings?:()=>void}) {
  const status=useVectorParts(s=>s.status);
  useSettings(s=>s.settings.models);
  useEffect(()=>{void useVectorParts.getState().refresh();},[]);
  const installed=status.state==='installed',engine=config.partEngine??'local';
  let visionError='';
  if(engine==='vision')try{if(!chatCaps(resolveModelCard('chat',config.partVisionModelId)).vision)visionError='所选对话模型不支持识图，请选择视觉模型';}catch(e){visionError=(e as Error).message;}
  return <div className="vr-part-engine" data-vr-part-engine>
    <div className="vr-setting-row"><span>部件识别</span><div className="vr-part-engine-options">
      {onChange?<PopSelect title="部件识别" triggerIcon value={engine} disabled={disabled} onChange={partEngine=>onChange({partEngine:partEngine as PartConfig['partEngine']})} options={[{value:'local',label:'本地模型',icon:<IcBox size={14}/>},{value:'vision',label:'视觉模型',icon:<IcBrain size={14}/>},{value:'geometry',label:'几何分块',icon:<IcVector size={14}/>}]}/>:null}
      {engine==='local'?(status.state==='checking'?<span className="vr-badge" role="status">检查中…</span>:installed?<span className="vr-badge">部件识别：已启用</span>:<button type="button" className="vr-badge" disabled={disabled} onClick={onOpenSettings}>{status.state==='installing'?'安装中 · 查看进度':status.state==='damaged'?'需修复 · 去设置':status.state==='needsUpdate'?'需更新 · 去设置':'未安装 · 去设置安装'}</button>):null}
      {engine==='local'&&status.state!=='checking'?<ExternalDepBadge kind="python" status={installed?'ready':'missing'} detail="本地语义部件识别需要本机 Python（uv 独立环境）"/>:null}
      {onRefresh&&engine!=='geometry'?<button type="button" className="vr-text-button" disabled={disabled} onClick={onRefresh} title="重新识别当前原图；视觉模型可能产生费用">重新识别</button>:null}
      <InfoTip>{engine==='vision'?'仅向所选模型发送最长边不超过1024的JPEG识图副本；框只投票，边界来自原图颜色连通面。':engine==='geometry'?'仅按背景及前景连通面分组，不调用识别模型。':installed?'使用本地 Grounded SAM 2 识别手、鞋、鞋带等部件；原图在本机处理。':'当前使用几何自动分块；可在模型配置中安装部件识别。'}</InfoTip>
    </div></div>
    {engine==='vision'?<><div className="vr-setting-row"><label>识图模型</label><ModelPicker role="chat" value={config.partVisionModelId} compact disabled={disabled} onChange={partVisionModelId=>onChange?.({partVisionModelId})}/></div><p className="vr-hint">图片会发给所选模型，可能产生费用</p>{visionError?<p className="vr-hint" role="alert">{visionError}</p>:null}</>:null}
  </div>;
}
