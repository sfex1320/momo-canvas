/** 渐变只保存数值与色标；SVG、Worker 回评、PNG 预览共用同一合同。 */
import type { GradientFill } from './types';
export function validateGradient(value:unknown):GradientFill {
  const fail=():never=>{throw Error('结构化渐变无效：字段、坐标、半径或色标越界');};
  if(!value||typeof value!=='object'||Array.isArray(value))return fail();
  const v=value as Record<string,unknown>,keys=v.type==='linear'?['type','x1','y1','x2','y2','stops']:v.type==='radial'?['type','cx','cy','r','stops']:[];
  if(!keys.length)return fail();
  if(v.opaqueSource!==undefined){if(v.opaqueSource!==true)return fail();keys.push('opaqueSource');}
  if(!keys.length||Object.keys(v).length!==keys.length||Object.keys(v).some(k=>!keys.includes(k)))return fail();
  for(const k of keys.filter(k=>k!=='type'&&k!=='stops'&&k!=='opaqueSource'))if(typeof v[k]!=='number'||!Number.isFinite(v[k])||Math.abs(v[k] as number)>1e7)return fail();
  if(v.type==='radial'&&(v.r as number)<=0||v.type==='linear'&&v.x1===v.x2&&v.y1===v.y2)return fail();
  if(!Array.isArray(v.stops)||v.stops.length<2||v.stops.length>17)return fail();
  let previous=-1;
  for(const stop of v.stops){if(!stop||typeof stop!=='object'||Object.keys(stop).length!==2||typeof stop.offset!=='number'||!Number.isFinite(stop.offset)||stop.offset<0||stop.offset>1||stop.offset<=previous||!/^#[\da-f]{6}$/i.test(stop.color))return fail();previous=stop.offset;}
  if(v.stops[0].offset!==0||v.stops[v.stops.length-1].offset!==1)return fail();
  return structuredClone(value) as GradientFill;
}
export function canvasGradient(ctx:OffscreenCanvasRenderingContext2D,g:GradientFill):CanvasGradient {
  const fill=g.type==='linear'?ctx.createLinearGradient(g.x1,g.y1,g.x2,g.y2):ctx.createRadialGradient(g.cx,g.cy,0,g.cx,g.cy,g.r);
  for(const s of g.stops)fill.addColorStop(s.offset,s.color);return fill;
}
export function gradientDef(g:GradientFill,id:string,offset:number[]=[0,0]):string {
  const attrs=g.type==='linear'?`x1="${g.x1+offset[0]}" y1="${g.y1+offset[1]}" x2="${g.x2+offset[0]}" y2="${g.y2+offset[1]}"`:`cx="${g.cx+offset[0]}" cy="${g.cy+offset[1]}" r="${g.r}"`;
  const tag=g.type==='linear'?'linearGradient':'radialGradient';
  return `<defs><${tag} id="${id}" gradientUnits="userSpaceOnUse" ${attrs}>${g.stops.map(s=>`<stop offset="${s.offset}" stop-color="${s.color}"/>`).join('')}</${tag}></defs>`;
}
/** 受控 SVG 后端不依赖 DOMParser。仅解释本模块生成的渐变子集。 */
export function svgGradients(svg:string):Map<string,GradientFill> {
  const result=new Map<string,GradientFill>();
  for(const match of svg.matchAll(/<(linearGradient|radialGradient)\b([^>]*)>([\s\S]*?)<\/\1>/g)){
    const attr=(s:string,key:string)=>s.match(new RegExp(`\\b${key}="([^"]*)"`))?.[1];
    const id=attr(match[2],'id');if(!id)throw Error('渐变缺少标识');
    const coords=Object.fromEntries((match[1]==='linearGradient'?['x1','y1','x2','y2']:['cx','cy','r']).map(k=>[k,Number(attr(match[2],k))]));
    const stops=[...match[3].matchAll(/<stop\b[^>]*>/g)].map(([s])=>({offset:Number(attr(s,'offset')),color:attr(s,'stop-color')}));
    result.set(id,validateGradient({type:match[1]==='linearGradient'?'linear':'radial',...coords,stops}));
  }
  return result;
}
export function gradientRgb(g:GradientFill,x:number,y:number):number[] {
  const t=Math.max(0,Math.min(1,g.type==='linear'?((x-g.x1)*(g.x2-g.x1)+(y-g.y1)*(g.y2-g.y1))/((g.x2-g.x1)**2+(g.y2-g.y1)**2):Math.hypot(x-g.cx,y-g.cy)/g.r));
  const index=Math.max(1,g.stops.findIndex(s=>s.offset>=t)),a=g.stops[index-1],b=g.stops[index],f=(t-a.offset)/(b.offset-a.offset);
  return [1,3,5].map(i=>parseInt(a.color.slice(i,i+2),16)*(1-f)+parseInt(b.color.slice(i,i+2),16)*f);
}
