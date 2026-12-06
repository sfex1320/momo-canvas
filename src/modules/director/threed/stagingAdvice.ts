import { chatCaps } from '../../../core/modelMeta';
import { chatStream } from '../../../core/services/llm';
import { resolveModelCard } from '../../../core/stores/settingsStore';
import { isTauri } from '../../../core/utils';

type Context = {
  catalog: Record<string,string>;
  objects: {name:string;kind:string;x:number;y:number;z:number}[];
  availableProps:number;
};
type Point = [number,number,number];
function point(value:unknown):Point {
  if(!Array.isArray(value)||value.length!==3||!value.every(n=>typeof n==='number'&&Number.isFinite(n)&&Math.abs(n)<=30))
    throw Error('模型返回的位置超出舞台范围，请重新生成方案');
  return [value[0],value[1],value[2]];
}
function label(value:unknown) {
  if(typeof value!=='string'||!value.trim())throw Error('模型没有给出完整的拍摄说明');
  return value.trim().slice(0,480);
}
export async function adviseStaging(idea:string,context:Context,photo:string|undefined,signal:AbortSignal) {
  signal.throwIfAborted();
  const card=resolveModelCard('chat');
  if(card.id==='codex-membership'&&!isTauri)throw Error('请在 MOMO 桌面端使用当前对话模型');
  if(photo&&!chatCaps(card).vision)throw Error('当前对话模型未开启识图。请移除参考图，或在模型设置中选择视觉模型。');
  const system='你是影视预演摄影指导。根据拍摄意图和可选的参考照片，指出可见主体、前中后景和光向，清楚区分观察和推测，提供一个可落地的拍摄方案。物件可用白模近似。坐标是舞台米数，X向右，Y向上，Z向布景深处。只返回 JSON：'
    +'{"observation":"主体与空间关系","composition":"镜头角度、焦段效果和取舍","lighting":"灯光位置和理由","props":[{"kind":"目录键","name":"物件","pos":[0,0,2],"yaw":0}],"camera":{"pos":[0,1.6,-4],"aim":[0,1,1],"fov":36},"light":{"pos":[-3,3,-1],"aim":[0,1,1]}}。'
    +'已有的物品尽量复用，最多新增6件且不超过可用名额；props可为空。水平位置在舞台中心附近，高度非负，机位不能和注视点重合，fov是垂直视角18至85度。照片只提供视觉参考。';
  const started=performance.now();
  const response=await chatStream(card,[{role:'user',text:JSON.stringify({idea,stage:context}),...(photo?{images:[photo]}:{})}],{system,signal});
  signal.throwIfAborted();
  const block=response.text.match(/\{[\s\S]*\}/);
  if(!block)throw Error('模型没有返回可应用的拍摄方案');
  const raw=JSON.parse(block[0]);
  if(!Array.isArray(raw.props)||raw.props.length>Math.min(6,context.availableProps))throw Error('建议物件超过当前场景可用名额');
  const props=raw.props.map((p:{kind:string;pos:unknown;name:unknown;yaw:number})=>{
    if(!p||!Object.prototype.hasOwnProperty.call(context.catalog,p.kind)||!Number.isFinite(p.yaw)||Math.abs(p.yaw)>360)throw Error('建议物件或角度不在当前素材库范围');
    const pos=point(p.pos);if(pos[1]<0)throw Error('物件位置低于地面');
    return {kind:p.kind,name:label(p.name).slice(0,60),pos,yaw:p.yaw};
  });
  const camera={pos:point(raw.camera?.pos),aim:point(raw.camera?.aim),fov:raw.camera?.fov};
  const light={pos:point(raw.light?.pos),aim:point(raw.light?.aim)};
  if(!Number.isFinite(camera.fov)||camera.fov<18||camera.fov>85||[camera,light].some(r=>r.pos[1]<0||Math.hypot(...r.pos.map((n,i)=>n-r.aim[i]))<0.1))throw Error('模型给出的机位或灯位无效');
  return {observation:label(raw.observation),composition:label(raw.composition),lighting:label(raw.lighting),props,camera,light,
    model:card.name+' · '+card.model,seconds:Math.round((performance.now()-started)/100)/10};
}

