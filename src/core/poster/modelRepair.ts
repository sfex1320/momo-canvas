import type {ImageResultDiagnostic,ModelCard,PosterRepairConfig,PosterLayer} from '../types';
import type {ImageGenReq} from '../services/imageGen';
import type {PosterRenderer} from './export';
import {gptSize,grsaiGptRoute,nearestAspect} from '../modelMeta';
import {repairOwnership} from './semantics';

/** 模型只负责候选，最终按本地白色蒙版合回；黑色区域逐字节保留。 */
export function mergeRepairPixels(original:Uint8ClampedArray,generated:Uint8ClampedArray,mask:Uint8ClampedArray){
 if(original.length!==generated.length||original.length!==mask.length)throw Error('修补像素尺寸不一致');
 const out=new Uint8ClampedArray(original);
 for(let i=0;i<out.length;i+=4){const amount=mask[i]/255*(mask[i+3]/255);if(!amount)continue;
  const a0=original[i+3]/255,a1=generated[i+3]/255,alpha=a0*(1-amount)+a1*amount;
  for(let c=0;c<3;c++)out[i+c]=alpha?(original[i+c]*a0*(1-amount)+generated[i+c]*a1*amount)/alpha:0;
  out[i+3]=alpha*255;
 }return out;
}

/** 截断的精确欧氏距离平方；两类像素共用纵向扫描，再分别做逐行抛物线下包络。 */
function repairBoundaryDistance(inside:Uint8Array,w:number,h:number,cap:number){
 const n=w*h,d=new Uint16Array(n);d.fill(cap);
 for(let i=w;i<n;i++)d[i]=inside[i]!==inside[i-w]?1:Math.min(cap,d[i-w]+1);
 for(let i=n-w-1;i>=0;i--)d[i]=Math.min(d[i],inside[i]!==inside[i+w]?1:d[i+w]+1);
 const a=new Float64Array(w),b=new Float64Array(w),v=new Int32Array(w),z=new Float64Array(w+1),limit=cap*cap;
 for(let y=0;y<h;y++){
  const row=y*w;
  for(let x=0;x<w;x++){const i=row+x,square=d[i]*d[i];a[x]=inside[i]?0:square;b[x]=inside[i]?square:0;}
  for(let side=0;side<2;side++){
   const f=side?b:a;let k=0;v[0]=0;z[0]=-Infinity;z[1]=Infinity;
   for(let x=1;x<w;x++){
    let p=v[k],s=(f[x]+x*x-f[p]-p*p)/(2*(x-p));
    while(s<=z[k]){p=v[--k];s=(f[x]+x*x-f[p]-p*p)/(2*(x-p));}
    v[++k]=x;z[k]=s;z[k+1]=Infinity;
   }
   k=0;for(let x=0;x<w;x++){while(z[k+1]<x)k++;if(inside[row+x]===side){const dx=x-v[k];d[row+x]=Math.min(limit,dx*dx+f[v[k]]);}}
  }
 }return d;
}

/** 仅调整修补区RGB并在内侧过渡；不改Alpha、原图或蒙版，返回候选副本与色调诊断。 */
export function harmonizeRepairPatch(original:Uint8ClampedArray,generated:Uint8ClampedArray,mask:Uint8ClampedArray,w:number,h:number){
 const n=w*h;
 if(!Number.isSafeInteger(w)||!Number.isSafeInteger(h)||Math.min(w,h)<1||Math.max(w,h)>8192||original.length!==n*4||generated.length!==n*4||mask.length!==n*4)throw Error('修补像素尺寸不一致');
 const pixels=new Uint8ClampedArray(generated),meanDeltaRgb:[number,number,number]=[0,0,0];let maxCorrection=0;
 const r=Math.max(3,Math.round(.006*Math.max(w,h))),feather=Math.max(2,Math.round(.004*Math.max(w,h))),inside=new Uint8Array(n);
 for(let p=0;p<n;p++)inside[p]=mask[p*4]&&mask[p*4+3]?1:0;
 const distance=repairBoundaryDistance(inside,w,h,Math.max(r,feather)+1);
 const scale=Math.max(1,Math.max(w,h)/256),gw=Math.ceil(w/scale),gh=Math.ceil(h/scale),cells=gw*gh;
 const cellX=new Uint16Array(w),cellY=new Uint16Array(h),active=new Uint8Array(cells),known=new Uint8Array(cells);
 for(let x=0;x<w;x++)cellX[x]=Math.min(gw-1,Math.floor(x*gw/w));for(let y=0;y<h;y++)cellY[y]=Math.min(gh-1,Math.floor(y*gh/h));
 const samples:Array<[number[],number[],number[]]|undefined>=new Array(cells);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const p=y*w+x,i=p*4,g=cellY[y]*gw+cellX[x];
  if(inside[p]){active[g]=1;continue;}
  if(distance[p]>r*r||!original[i+3]||!generated[i+3])continue;
  const bin=samples[g]??(samples[g]=[[],[],[]]);for(let c=0;c<3;c++)bin[c].push(original[i+c]-generated[i+c]);
 }
 const clamp=(v:number)=>Math.max(-64,Math.min(64,v));
 const median=(values:number[])=>{values.sort((a,b)=>a-b);const m=values.length>>1;return values.length%2?values[m]:(values[m-1]+values[m])/2;};
 const boundary:[number[],number[],number[]]=[[],[],[]],field=new Float32Array(cells*3);
 for(let g=0;g<cells;g++){const bin=samples[g];if(!bin)continue;known[g]=1;for(let c=0;c<3;c++){const value=clamp(median(bin[c]));field[g*3+c]=value;boundary[c].push(value);}}
 // 没有可比较的可见边界时不臆造色调；透明层与空蒙版保持原候选。
 if(!boundary[0].length)return {pixels,meanDeltaRgb,maxCorrection};
 const initial=boundary.map(median),unknown:number[]=[],neighbors=new Int32Array(cells*4);neighbors.fill(-1);
 for(let g=0;g<cells;g++){
  if(!known[g])for(let c=0;c<3;c++)field[g*3+c]=initial[c];
  if(!active[g]||known[g])continue;unknown.push(g);
  const x=g%gw,y=Math.floor(g/gw),adjacent=[x?g-1:-1,x+1<gw?g+1:-1,y?g-gw:-1,y+1<gh?g+gw:-1];
  for(let k=0;k<4;k++){const q=adjacent[k];if(q>=0&&(active[q]||known[q]))neighbors[g*4+k]=q;}
 }
 // Dirichlet边界固定；无采样的图像边缘使用零通量。SOR有界迭代，避免大图耗时失控。
 for(let iteration=0;iteration<400;iteration++){
  let change=0;
  for(const g of unknown){const base=g*3,offset=g*4;let count=0,s0=0,s1=0,s2=0;
   for(let k=0;k<4;k++){const q=neighbors[offset+k];if(q<0)continue;const j=q*3;count++;s0+=field[j];s1+=field[j+1];s2+=field[j+2];}
   if(!count)continue;
   const next0=clamp(field[base]+1.85*(s0/count-field[base])),next1=clamp(field[base+1]+1.85*(s1/count-field[base+1])),next2=clamp(field[base+2]+1.85*(s2/count-field[base+2]));
   change=Math.max(change,Math.abs(next0-field[base]),Math.abs(next1-field[base+1]),Math.abs(next2-field[base+2]));field[base]=next0;field[base+1]=next1;field[base+2]=next2;
  }
  if(change<.025)break;
 }
 const left=new Uint16Array(w),right=new Uint16Array(w),fraction=new Float32Array(w);
 for(let x=0;x<w;x++){const gx=Math.max(0,Math.min(gw-1,(x+.5)*gw/w-.5));left[x]=Math.floor(gx);right[x]=Math.min(gw-1,left[x]+1);fraction[x]=gx-left[x];}
 let corrected=0;
 for(let y=0;y<h;y++){
  const gy=Math.max(0,Math.min(gh-1,(y+.5)*gh/h-.5)),top=Math.floor(gy),bottom=Math.min(gh-1,top+1),fy=gy-top;
  for(let x=0;x<w;x++){
   const p=y*w+x,i=p*4;if(!inside[p]||!original[i+3]||!generated[i+3])continue;
   const fx=fraction[x],tl=(top*gw+left[x])*3,tr=(top*gw+right[x])*3,bl=(bottom*gw+left[x])*3,br=(bottom*gw+right[x])*3;
   const t=Math.min(1,Math.max(0,(Math.sqrt(distance[p])-1)/(feather-1))),blend=t*t*(3-2*t);corrected++;
   for(let c=0;c<3;c++){
    const delta=clamp((field[tl+c]*(1-fx)+field[tr+c]*fx)*(1-fy)+(field[bl+c]*(1-fx)+field[br+c]*fx)*fy);
    meanDeltaRgb[c]+=delta;maxCorrection=Math.max(maxCorrection,Math.abs(delta));
    const value=Math.max(0,Math.min(255,generated[i+c]+delta));pixels[i+c]=original[i+c]*(1-blend)+value*blend;
   }
  }
 }
 if(corrected)for(let c=0;c<3;c++)meanDeltaRgb[c]/=corrected;
 return {pixels,meanDeltaRgb,maxCorrection};
}

export async function modelRepair(src:string,maskSrc:string,card:ModelCard,config:PosterRepairConfig,signal:AbortSignal,onProgress:(s:string)=>void,renderer:PosterRenderer,generate:(card:ModelCard,req:ImageGenReq)=>Promise<string[]>,onGenerated?:(src:string)=>Promise<void>,target?:Pick<PosterLayer,'name'|'role'|'effect'|'attachments'|'productId'> & {description?:string;excluded?:string[]}){
 signal.throwIfAborted();card=grsaiGptRoute(card);
 const regenerate=config.operation==='regenerate',replace=config.operation==='replace'||regenerate;
 if(replace&&!config.prompt.trim())throw Error('整层替换请填写新元素或背景的要求');
 const original=await renderer.loadImage(src) as HTMLImageElement,w=original.naturalWidth||original.width,h=original.naturalHeight||original.height;
 signal.throwIfAborted();
 if(!w||!h||w*h>24_000_000||Math.max(w,h)>8192)throw Error('图层尺寸超出局部修补范围');
 const canvas=renderer.createCanvas(w,h),ctx=canvas.getContext('2d')!;ctx.drawImage(original,0,0,w,h);
 const source=ctx.getImageData(0,0,w,h),maskCanvas=renderer.createCanvas(w,h),mc=maskCanvas.getContext('2d')!;
 const maskImage=await renderer.loadImage(maskSrc) as HTMLImageElement;
 signal.throwIfAborted();
 if((maskImage.naturalWidth||maskImage.width)!==w||(maskImage.naturalHeight||maskImage.height)!==h)throw Error('修补蒙版必须与图层同尺寸');
 mc.drawImage(maskImage,0,0,w,h);const mask=mc.getImageData(0,0,w,h);let coverage=0;
 const apiMask=mc.createImageData(w,h),annotated=ctx.createImageData(w,h);annotated.data.set(source.data);
 for(let i=0;i<mask.data.length;i+=4){const amount=mask.data[i]/255*mask.data[i+3]/255;coverage+=amount;
  apiMask.data[i+3]=Math.round(255*(1-amount));
  if(amount){annotated.data[i]=255;annotated.data[i+1]=Math.round(source.data[i+1]*(1-amount*.7));annotated.data[i+2]=Math.round(source.data[i+2]*(1-amount*.7));annotated.data[i+3]=255;}
 }
 if(!replace&&(coverage<1||coverage>w*h*.9))throw Error('请绘制有效局部蒙版，不能覆盖整张图');
 const input=canvas.toDataURL('image/png');mc.putImageData(apiMask,0,0);const openAiMask=maskCanvas.toDataURL('image/png');
 ctx.putImageData(annotated,0,0);const marked=canvas.toDataURL('image/png');
 const size=config.resolution==='original'?'auto':(()=>{const v=gptSize(`${w}:${h}`,config.resolution);if(!v)throw Error('该画幅不支持此分辨率档，请使用跟随原图');return `${v.w}x${v.h}`;})();
 const nativeMask=card.protocol==='openai';
 const ownership=regenerate&&!target?.effect?(target?.role==='background'?'重新设计背景，排除产品实体和海报文字。':'重新设计一件独立元素，物件种类、外形、材质及附属品以用户要求为准；参考图只提供摆放位置、朝向和构图范围，不要求复制旧物体。外部真实透明，排除其他物件、海报文字和独立投影光晕。'):repairOwnership(target);
 const prompt=replace?`${ownership}替换整层，保持完整画布、物体大致位置、透视与原构图关系。不要新增无关元素。用户要求：${config.prompt.trim()}`:`${nativeMask?'只修补蒙版允许区域。':'第一张图的红色区域是修补范围；红色仅为标记，不得出现在结果中。第二张是原图。'}${ownership}保持画布、透视、构图、未遮挡主体和光照一致。补齐区域内缺失结构与纹理，不添加文字或水印。${config.prompt.trim()}`;
 let sent:Pick<ImageResultDiagnostic,'requestedSize'|'requestedResolution'>={};
 signal.throwIfAborted();
 onProgress(`正在使用 ${card.model} 生成局部修补候选…`);
 const result=await generate(card,{operation:'edit',prompt,refImages:replace||nativeMask?[input]:[marked,input],mask:!replace&&nativeMask?openAiMask:undefined,background:target&&target.role!=='background'?'transparent':undefined,size,aspect:config.resolution==='original'?'auto':card.protocol==='gemini'?nearestAspect(w/h):`${w}:${h}`,resolution:config.resolution==='original'?undefined:config.resolution,quality:config.quality,n:1,newConversation:true,signal,onProgress,onRequestSpec:s=>{sent=s;}});
 if(!result[0])throw Error('模型未返回修补图');await onGenerated?.(result[0]);signal.throwIfAborted();
 const image=await renderer.loadImage(result[0]) as HTMLImageElement,actual={w:image.naturalWidth||image.width,h:image.naturalHeight||image.height};
 if(Math.abs((actual.w/actual.h)/(w/h)-1)>.015)throw Error(`模型返回 ${actual.w}×${actual.h}，画幅与原图不符，未替换图层`);
 if(actual.w*actual.h>24_000_000||Math.max(actual.w,actual.h)>8192)throw Error('模型原始候选已保留，但尺寸超过图层处理上限');
 if(replace){canvas.width=actual.w;canvas.height=actual.h;}
 ctx.clearRect(0,0,canvas.width,canvas.height);ctx.drawImage(image,0,0,canvas.width,canvas.height);const generated=ctx.getImageData(0,0,canvas.width,canvas.height);
 let colorNotice:string|undefined;
 if(!replace){
  const harmonized=harmonizeRepairPatch(source.data,generated.data,mask.data,w,h);generated.data.set(harmonized.pixels);
  colorNotice=`已按边界色调校正（平均 ΔRGB ${harmonized.meanDeltaRgb.map(v=>v.toFixed(1)).join(' / ')}）。`;
 }
 if(!replace)generated.data.set(mergeRepairPixels(source.data,generated.data,mask.data));
 if(target&&target.role!=='background'){
  let visible=0,transparent=0;for(let i=3;i<generated.data.length;i+=4){if(generated.data[i]>=16)visible++;if(generated.data[i]<240)transparent++;}
  if(visible<4||transparent<Math.max(4,canvas.width*canvas.height*.0001))throw Error('前景候选没有有效透明内容，原始结果已保留；请精修蒙版或更换支持透明输出的模型');
 }
 ctx.putImageData(generated,0,0);
 const actualSize=`${actual.w}x${actual.h}`;
 const mismatch=(sent.requestedSize&&sent.requestedSize!=='auto'&&sent.requestedSize!==actualSize)||(sent.requestedResolution==='4K'&&Math.max(actual.w,actual.h)<3840);
 const notice=mismatch?`请求 ${sent.requestedSize??sent.requestedResolution}，模型实际返回 ${actualSize}；${replace?'整层候选保留返回分辨率':`仅将蒙版区域合回 ${w}×${h} 图层`}，未自动补跑。`:!sent.requestedSize&&!sent.requestedResolution?'此通道未报告实际发送尺寸；请核对模型返回像素。':undefined;
 signal.throwIfAborted();return {src:canvas.toDataURL('image/png'),method:'model',model:card.model,diagnostic:{...sent,actual,notice:[notice,colorNotice].filter(Boolean).join(' ')||undefined}};
}
