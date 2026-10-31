import type {PosterEffect,PosterLayer,PosterPlanLayer} from '../../core/types';
import {PopSelect} from '../../ui/PopSelect';
import {IcLayers} from '../../ui/icons';

export function PosterSemanticControls({value,onChange,disabled}:{value:Pick<PosterLayer,'role'|'effect'|'attachments'>;onChange:(p:Partial<PosterPlanLayer>)=>void;disabled:boolean}){
 return <>
  {value.role==='subject'&&<label>随主体保留的附属品<input className="input sm" disabled={disabled} value={(value.attachments??[]).join('、')} placeholder="例如：瓶盖、彩带、固定花饰" onChange={e=>onChange({attachments:e.target.value.split(/[、,，]/).map(s=>s.trim()).filter(Boolean)})}/></label>}
  {value.role==='decoration'&&<label>元素类型<PopSelect disabled={disabled} value={value.effect??''} options={[['','实体装饰'],['shadow','独立投影'],['glow','独立光晕'],['reflection','独立倒影']].map(([value,label])=>({value,label,icon:<IcLayers size={14}/>}))} onChange={v=>onChange({effect:(v||undefined) as PosterEffect|undefined})}/></label>}
 </>;
}
