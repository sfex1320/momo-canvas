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
export function gradientOffset(g:GradientFill,x:number,y:number):number {
  return Math.max(0,Math.min(1,g.type==='linear'?((x-g.x1)*(g.x2-g.x1)+(y-g.y1)*(g.y2-g.y1))/((g.x2-g.x1)**2+(g.y2-g.y1)**2):Math.hypot(x-g.cx,y-g.cy)/g.r));
}
const stopColors=new Map<string,number[]>();
const stopRgb=(color:string):number[]=>{let rgb=stopColors.get(color);if(!rgb){rgb=[1,3,5].map(i=>parseInt(color.slice(i,i+2),16));if(stopColors.size>=4096)stopColors.clear();stopColors.set(color,rgb);}return rgb;};
export function gradientStopRgb(g:GradientFill,t:number):number[] {
  const index=Math.max(1,g.stops.findIndex(s=>s.offset>=t)),a=g.stops[index-1],b=g.stops[index],f=(t-a.offset)/(b.offset-a.offset);
  const x=stopRgb(a.color),y=stopRgb(b.color);return [x[0]*(1-f)+y[0]*f,x[1]*(1-f)+y[1]*f,x[2]*(1-f)+y[2]*f];
}
export function gradientRgb(g:GradientFill,x:number,y:number):number[] {return gradientStopRgb(g,gradientOffset(g,x,y));}

/** 沿色场方向比较低通后的局部弯曲量，排除源图本来就有的颜色转折与硬边。 */
export const NARROW_BAND_LIMITS={scanAcross:33,scanAlong:97,windowRatios:[.015,.03,.06],sourceJump:6,resultJump:24,minAlpha:128,maxAlphaSpread:2,minExcess:6,minCoherent:3,maxBands:0};
export function gradientNarrowBands(source:Uint8ClampedArray,result:Uint8ClampedArray|undefined,w:number,h:number,gradients:GradientFill[]=[],owned?:(x:number,y:number)=>boolean,ownedWindow=true){
 const T=NARROW_BAND_LIMITS,fields:GradientFill[]=gradients.length?gradients:[{type:'linear',x1:0,y1:0,x2:0,y2:h,stops:[{offset:0,color:'#000000'},{offset:1,color:'#ffffff'}]}],examples:{x:number;y:number;excess:number;a:number;b:number}[]=[];let scanned=0,maxExcess=0,coherent=0;
 const sample=(p:Uint8ClampedArray|undefined,x:number,y:number,c:number)=>{const px=Math.round(x),py=Math.round(y);return px<0||py<0||px>=w||py>=h?NaN:p?p[(py*w+px)*4+c]:gradientRgb(active,x,y)[c];};
 let active:GradientFill=fields[0];
 for(const g of fields){active=g;const found=new Map<string,{x:number;y:number;excess:number;a:number;b:number}>();
  for(let a=1;a<=T.scanAcross;a++)for(let b=1;b<=T.scanAlong;b++){
   const x=w*a/(T.scanAcross+1),y=h*b/(T.scanAlong+1);if(owned&&!owned(x,y))continue;const dx=g.type==='radial'?x-g.cx:g.x2-g.x1,dy=g.type==='radial'?y-g.cy:g.y2-g.y1,n=Math.hypot(dx,dy);if(!n)continue;
   const ux=dx/n,uy=dy/n,span=1/Math.max(Math.abs(ux)/w,Math.abs(uy)/h);let best=0;
   for(const ratio of T.windowRatios){const r=Math.max(4,span*ratio);let valid=true,minAlpha=255,maxAlpha=0;
    for(let j=-Math.ceil(r*1.25);j<=Math.ceil(r*1.25)&&valid;j++){const px=x+ux*j,py=y+uy*j,alpha=sample(source,px,py,3);minAlpha=Math.min(minAlpha,alpha);maxAlpha=Math.max(maxAlpha,alpha);
     if(!Number.isFinite(alpha)||alpha<T.minAlpha||ownedWindow&&owned&&!owned(px,py)){valid=false;break;}
     for(let c=0;c<3;c++)if(Math.abs(sample(source,px+ux,py+uy,c)-sample(source,px-ux,py-uy,c))>T.sourceJump||result&&Math.abs(sample(result,px+ux,py+uy,c)-sample(result,px-ux,py-uy,c))>T.resultJump)valid=false;
    }
    if(!valid||maxAlpha-minAlpha>T.maxAlphaSpread)continue;
    const smooth=(p:Uint8ClampedArray|undefined,t:number,c:number)=>{let sum=0;for(let j=-2;j<=2;j++)sum+=sample(p,x+ux*(t+j*r/16),y+uy*(t+j*r/16),c)*(3-Math.abs(j));return sum/9;};
    let actual=0,original=0;for(let c=0;c<3;c++){actual=Math.max(actual,Math.abs(smooth(result,0,c)-(smooth(result,-r,c)+smooth(result,r,c))/2));original=Math.max(original,Math.abs(smooth(source,0,c)-(smooth(source,-r,c)+smooth(source,r,c))/2));}
    const excess=actual-original;best=Math.max(best,excess);scanned++;
   }
   maxExcess=Math.max(maxExcess,best);if(best>T.minExcess)found.set(a+','+b,{x:Math.round(x),y:Math.round(y),excess:best,a,b});
  }
  // 至少三条相邻扫描线有额外弯曲，孤立的重建边缘或单个像素误差不冒充窄带。
  for(const hit of found.values())if([-1,0,1].every(da=>[-2,-1,0,1,2].some(db=>found.has((hit.a+da)+','+(hit.b+db))))){coherent++;examples.push(hit);}
 }
 examples.sort((a,b)=>b.excess-a.excess);return {count:coherent,scanned,maxExcess,examples:examples.slice(0,16).map(({a,b,...hit})=>hit)};
}

/** 限制按有效色域归一化后的色标二阶变化；宽转折保留，极短区间不能折出孤立窄弧。 */
export function limitGradientCurvature(g:GradientFill,curvature=800):GradientFill {
 let first=0;while(first+1<g.stops.length&&g.stops[first].color===g.stops[first+1].color)first++;
 const span=1-g.stops[first].offset;if(!span)return g;
 let co=g.stops.map(s=>stopRgb(s.color));
 for(let round=0;round<12;round++){const previous=co;co=previous.map((rgb,i)=>{if(i<=first||i===co.length-1)return rgb;
  const left=(g.stops[i].offset-g.stops[i-1].offset)/span,right=(g.stops[i+1].offset-g.stops[i].offset)/span,t=left/(left+right),limit=curvature*left*right;
  return rgb.map((v,c)=>{const chord=previous[i-1][c]*(1-t)+previous[i+1][c]*t;return chord+Math.max(-limit,Math.min(limit,v-chord));});
 });}
 const stops=g.stops.map((s,i)=>({...s,color:'#'+co[i].map(v=>Math.max(0,Math.min(255,Math.round(v))).toString(16).padStart(2,'0')).join('')}));
 for(let i=0;i<first;i++)stops[i]={...stops[i],color:stops[first].color};return {...g,stops};
}
