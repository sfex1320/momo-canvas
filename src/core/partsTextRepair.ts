import type {ModelCard, QuickElementResult} from './types';
import {imageCanvas, canvasPng, loadImage} from './imagePixels';
import {annotateMaskOnImage, maskToOpenAiMask, composeInpaint, editComposePlan} from './maskCanvas';
import {generateImage} from './imageGeneration';
import {imageFamily, nearestAspect} from './modelMeta';
import {budgetGate} from './capability/budget';
import {estimateCost} from './pricing';
import {useUsage} from './stores/usageStore';
import {acquireSlot} from './runControl';
import {parsePartsComfyKey, runPartsComfy} from './partsComfyEngine';

export type PartTextRepairReport=NonNullable<QuickElementResult['textRemoval']>;
export {PART_TEXT_SMALL_REPAIR_COVERAGE,partTextRepairPlan} from './partsTextSheet';
export const PART_TEXT_BLUR_NOVEL_FRACTION=.35, PART_TEXT_BLUR_COLOR_DELTA=24;
export const PART_TEXT_BLUR_TEXTURE_RATIO=.22, PART_TEXT_BLUR_RING_TEXTURE=4;

/** 文字蒙版为黑白 RGB；局部重绘工具读取 Alpha，必须显式转换，不能直接传黑底图。 */
export async function partTextAlphaMask(mask:HTMLCanvasElement) {
  const c=document.createElement('canvas');c.width=mask.width;c.height=mask.height;
  const ctx=c.getContext('2d')!,p=mask.getContext('2d')!.getImageData(0,0,c.width,c.height);
  for(let i=0;i<p.data.length;i+=4){p.data[i+3]=p.data[i]>127?255:0;p.data[i]=p.data[i+1]=p.data[i+2]=255;}
  ctx.putImageData(p,0,0);return canvasPng(c);
}

/** 只比较修补蒙版及其外圈，按最长边768采样；黑白衬底都比较，捕捉透明底的过渡色。 */
export async function inspectPartTextRepair(src:string,mask:HTMLCanvasElement):Promise<NonNullable<PartTextRepairReport['blur']>> {
  const original=await imageCanvas(src),scale=Math.min(1,768/Math.max(mask.width,mask.height));
  const w=Math.max(1,Math.round(mask.width*scale)),h=Math.max(1,Math.round(mask.height*scale));
  const c=document.createElement('canvas');c.width=w;c.height=h;const ctx=c.getContext('2d')!;
  ctx.drawImage(original,0,0,w,h);const p=ctx.getImageData(0,0,w,h).data;ctx.clearRect(0,0,w,h);ctx.drawImage(mask,0,0,w,h);
  const m=ctx.getImageData(0,0,w,h).data,inside=new Uint8Array(w*h),integral=new Uint32Array((w+1)*(h+1));let count=0;
  for(let y=0;y<h;y++){let row=0;for(let x=0;x<w;x++){const n=y*w+x;inside[n]=m[n*4]>127?1:0;count+=inside[n];row+=inside[n];integral[(y+1)*(w+1)+x+1]=integral[y*(w+1)+x+1]+row;}}
  const radius=Math.max(4,Math.min(48,Math.round(Math.sqrt(count)*.25))),ring:number[]=[],core:number[]=[];
  const sum=(l:number,t:number,r:number,b:number)=>integral[b*(w+1)+r]-integral[t*(w+1)+r]-integral[b*(w+1)+l]+integral[t*(w+1)+l];
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){const n=y*w+x;if(p[n*4+3]<32)continue;
    if(inside[n])core.push(n);else if(sum(Math.max(0,x-radius),Math.max(0,y-radius),Math.min(w,x+radius+1),Math.min(h,y+radius+1)))ring.push(n);}
  const bins=new Map<string,{n:number;rgb:number[]}>();
  const visible=(n:number)=>{const i=n*4,a=p[i+3]/255;return [0,255].flatMap(bg=>[p[i],p[i+1],p[i+2]].map(v=>v*a+bg*(1-a)));};
  for(const n of ring){const rgb=visible(n),key=rgb.map(v=>Math.floor(v/24)).join(',');const b=bins.get(key)??{n:0,rgb:[0,0,0,0,0,0]};b.n++;rgb.forEach((v,k)=>b.rgb[k]+=v);bins.set(key,b);}
  const palette:number[][]=[];let covered=0;
  for(const b of [...bins.values()].sort((a,b)=>b.n-a.n)){palette.push(b.rgb.map(v=>v/b.n));covered+=b.n;if(covered>=ring.length*.9||palette.length>=16)break;}
  let novel=0;const patches=new Map<number,{count:number;novel:number}>(),columns=Math.ceil(w/32);
  for(const n of core){const color=visible(n),different=palette.length&&Math.min(...palette.map(rgb=>Math.max(...rgb.map((v,k)=>Math.abs(v-color[k])))))>PART_TEXT_BLUR_COLOR_DELTA;
    if(different)novel++;const key=Math.floor(n/w/32)*columns+Math.floor(n%w/32),patch=patches.get(key)??{count:0,novel:0};patch.count++;if(different)patch.novel++;patches.set(key,patch);}
  const texture=(indices:number[],region:boolean)=>{let total=0,n=0;for(const index of indices)for(const d of [1,w]){const next=index+d;if(next>=w*h||d===1&&index%w===w-1||!!inside[next]!==region||p[next*4+3]<160)continue;total+=(Math.abs(p[index*4]-p[next*4])+Math.abs(p[index*4+1]-p[next*4+1])+Math.abs(p[index*4+2]-p[next*4+2]))/3;n++;}return n?total/n:0;};
  const innerTexture=texture(core,true),ringTexture=texture(ring,false),textureRatio=ringTexture?innerTexture/ringTexture:1,novelFraction=core.length?novel/core.length:0;
  // 按32×32局部块守门，避免较大的文字并集把一团明显色块的面积摊薄。
  const novelPatchFraction=Math.max(0,...[...patches.values()].filter(p=>p.novel>=64).map(p=>p.novel/p.count)),enough=core.length>=64&&ring.length>=64;
  const reasons=[...(enough&&Math.max(novelFraction,novelPatchFraction)>=PART_TEXT_BLUR_NOVEL_FRACTION?['修补区大面积颜色偏离周边主色']:[]),...(enough&&ringTexture>=PART_TEXT_BLUR_RING_TEXTURE&&textureRatio<PART_TEXT_BLUR_TEXTURE_RATIO?['修补区纹理明显低于周边']:[])];
  return {suspected:!!reasons.length,novelFraction,novelPatchFraction,innerTexture,ringTexture,textureRatio,samples:core.length,ringSamples:ring.length,reasons};
}

/** 最多提交一次；统一预算、同一冻结模型、原生蒙版或标注图，复用局部重绘的内侧羽化合成。 */
export async function modelPartTextRepair(src:string,mask:HTMLCanvasElement,card:ModelCard,prompt:string,signal:AbortSignal,onAttempt:()=>void) {
  signal.throwIfAborted();const comfy=!!parsePartsComfyKey(card.id);
  const alpha=await partTextAlphaMask(mask),family=imageFamily(card),native=!comfy&&card.protocol==='openai'&&family==='gpt';
  const refs=native?[src]:[src,await annotateMaskOnImage(src,alpha)],apiMask=native?await maskToOpenAiMask(alpha,mask.width,mask.height):undefined;
  const release=await acquireSlot(signal);
  let outputs:string[];
  try{
    if(!useUsage.getState().loaded)await useUsage.getState().init();
    const gate=budgetGate(comfy?0:estimateCost(card.model,{images:1}),'模型局部去字 · 多计费 1 次',{billing:card.protocol==='codex'?'subscription':undefined});
    if(gate.block)throw Error(gate.block);
    if(gate.confirm&&!window.confirm(gate.confirm))throw Error('已取消额外计费，未提交模型局部去字');
    signal.throwIfAborted();onAttempt();const started=Date.now();
    try{
      const instructions=native?prompt:prompt+'\n图2是同一张图的半透明红色区域标注，只删除标出区域内文字；标记颜色不能画进结果。';
      outputs=comfy?await runPartsComfy(card.id,instructions,refs,undefined,signal,()=>{}):await generateImage(card,{operation:'edit',prompt:instructions,refImages:refs,mask:apiMask,n:1,size:'auto',aspect:family==='banana'?nearestAspect(mask.width/mask.height):undefined,signal});
      if(!outputs[0])throw Error('模型未返回去字图片');
      if(!comfy)useUsage.getState().record(card,{ok:true,images:outputs.length,durMs:Date.now()-started});
    }catch(e){if(!comfy)useUsage.getState().record(card,{ok:false,durMs:Date.now()-started});throw e;}
  }finally{release();}
  signal.throwIfAborted();const output=await loadImage(outputs[0]),plan=editComposePlan('inpaint',true,{w:mask.width,h:mask.height},{w:output.naturalWidth,h:output.naturalHeight});
  if(!plan.composited)throw Error(plan.reason);
  return composeInpaint(src,outputs[0],alpha);
}
