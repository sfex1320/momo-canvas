import { chatStream } from '../../../core/services/llm';
import { resolveModelCard } from '../../../core/stores/settingsStore';
import type { PrevizEntity } from '../../../core/types';
import { isTauri, uid } from '../../../core/utils';
import { BODY_PRESETS, PROP_PRESETS, entityPos, entityRotY } from './mannequin';

type Op = {op?:unknown;id?:unknown;name?:unknown;preset?:unknown;color?:unknown;x?:unknown;z?:unknown;rotY?:unknown};
const crowd=['crowd33','crowd22','crowdLine'];
const colors=['#4F8EF7','#3FB56A','#E25A8A','#8A5CF6','#E0A228','#3FC5C9'];
const system=`你是 3D 导演台的布景助手。根据用户的自然语言描述输出严格 JSON。
{"ops":[{"op":"add","preset":"male","name":"演员","x":0,"z":0,"rotY":0,"color":"#4F8EF7"},{"op":"move","id":"现有对象ID","x":1},{"op":"remove","id":"现有对象ID"},{"op":"clear"}]}
可用体型 male/female/strong/slim/teen/child/wide/chibi，群众 crowd33/crowd22/crowdLine，道具 ${Object.keys(PROP_PRESETS).join('/')}。
x/z 是地面坐标（米，-10 到 10），rotY 是朝向角（度）；颜色用十六进制；人物位置至少间隔0.8米。移动、移除优先用现有ID。clear仅在用户要求清空场景时使用，保留机位。`;
const coord=(value:unknown,original:number,lo:number,hi:number)=>{
  if(value===undefined)return original;
  if(typeof value!=='number'||!Number.isFinite(value))throw Error('布景模型返回的坐标或角度无效');
  return Math.max(lo,Math.min(hi,value));
};
function geometry(pos:[number,number,number],rotY:number) {
  return {pos,rotDeg:[0,rotY,0] as [number,number,number],x:Math.round(50+pos[0]/.24),y:Math.round(50+pos[2]/.24),angle:Math.round(((180-rotY)%360+360)%360)};
}
export async function planSceneChanges(text:string,entities:PrevizEntity[],signal?:AbortSignal){
  signal?.throwIfAborted();
  const card=resolveModelCard('chat');
  if(card.id==='codex-membership'&&!isTauri)throw Error('当前 Codex 对话需要 MOMO 桌面端，也可在设置中配置其他对话模型');
  const refs=entities.map(e=>({id:e.id,name:e.name,preset:e.preset,kind:e.kind,pos:entityPos(e),rotY:entityRotY(e)}));
  const {text:raw}=await chatStream(card,[{role:'user',text:'当前场景实体：'+JSON.stringify(refs)+'\n用户要求：'+text}],{system,signal});
  signal?.throwIfAborted();
  const block=raw.replace(/```(?:json)?/gi,'').match(/\{[\s\S]*\}/);
  let ops:Op[]|undefined;
  try{if(block)ops=JSON.parse(block[0]).ops;}catch{throw Error('布景模型没有返回有效的 JSON，场景已保留');}
  if(!Array.isArray(ops)||!ops.length)throw Error('模型没有返回布景操作，场景已保留');
  let next=[...entities];
  for(const op of ops){
    if(!op||typeof op!=='object')throw Error('模型返回的操作无效');
    if(op.op==='clear'){next=next.filter(e=>e.kind==='camera');continue;}
    if(op.op==='add'){
      const preset=String(op.preset),character=Object.prototype.hasOwnProperty.call(BODY_PRESETS,preset)||crowd.includes(preset);
      if(!character&&!Object.prototype.hasOwnProperty.call(PROP_PRESETS,preset))throw Error('模型选择的预设不可用：'+preset);
      const x=coord(op.x,0,-10,10),z=coord(op.z,0,-10,10),r=coord(op.rotY,0,-360,360);
      const color=typeof op.color==='string'&&/^#[a-f0-9]{6}$/i.test(op.color)?op.color:colors[next.length%colors.length];
      next.push({id:uid(8),kind:character?'character':'prop',name:typeof op.name==='string'&&op.name.trim()?op.name.trim():'实体 '+(next.length+1),preset,color,scale3:[1,1,1],...geometry([x,0,z],r)});
      continue;
    }
    if(op.op!=='move'&&op.op!=='remove')throw Error('不支持的布景操作');
    let matches=typeof op.id==='string'?next.filter(e=>e.id===op.id):next.filter(e=>e.name===op.name);
    const name=op.name;
    if(!op.id&&!matches.length&&typeof name==='string'&&name.trim())matches=next.filter(e=>e.name.includes(name));
    if(matches.length!==1)throw Error('无法唯一确定要修改的实体：'+String(name??op.id??''));
    const old=matches[0],i=next.indexOf(old);
    if(op.op==='remove'){next.splice(i,1);continue;}
    const pos=entityPos(old),rotation=geometry([coord(op.x,pos[0],-10,10),pos[1],coord(op.z,pos[2],-10,10)],coord(op.rotY,entityRotY(old),-360,360));
    rotation.rotDeg[0]=old.rotDeg?.[0]??0;rotation.rotDeg[2]=old.rotDeg?.[2]??0;
    next[i]={...old,...rotation};
  }
  const added=next.filter(e=>!entities.some(old=>old.id===e.id)),removed=entities.filter(e=>!next.some(n=>n.id===e.id)).map(e=>e.id);
  const moved=next.filter(e=>entities.some(old=>old.id===e.id&&old!==e));
  return {next,added,moved,removed,model:card.name+' · '+card.model,message:'AI 布景完成：新增 '+added.length+' · 移动 '+moved.length+' · 移除 '+removed.length};
}
