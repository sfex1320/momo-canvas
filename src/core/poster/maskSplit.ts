import type {PosterJob,PosterLayer} from '../types';
import type {PosterRenderer} from './export';
import {detectSheetParts} from '../partsDetect';

type PixelLayer=Pick<PosterLayer,'id'|'name'|'role'|'src'|'effect'|'productId'|'attachments'|'sourceTextId'>;
type SegmentResult={layers:PixelLayer[];backgroundSeed:string;occupied:string;warnings:string[];engine:string;model:string};
/** 面板预检与正式拆分共用同一底色判断；像素由字节安全加载后绘入画布。 */
export function posterBackground(canvas:ReturnType<PosterRenderer['createCanvas']>) {
 const pixels=canvas.getContext('2d')!.getImageData(0,0,canvas.width,canvas.height);
 const {uniform,background}=detectSheetParts(pixels.data,canvas.width,canvas.height);
 return {uniform,background};
}
/** 执行器可注入正式本地桥或回归运行器，两者使用同一输入和组装规则。 */
export async function splitPosterMasks(job:PosterJob,renderer:PosterRenderer,signal:AbortSignal,progress:(s:string)=>void,local:<T>(request:Record<string,unknown>,signal:AbortSignal)=>Promise<T>,background:(seed:string,prompt:string)=>Promise<string>,save:(src:string,name:string)=>Promise<string>){
 if(!job.sourceSrc||!job.plan||!['sam2','grabcut'].includes(job.splitEngine??''))throw Error('缺少原图、规划或蒙版引擎');
 signal.throwIfAborted();const image=await renderer.loadImage(job.sourceSrc);const canvas=renderer.createCanvas(job.sourceSize.width,job.sourceSize.height);canvas.getContext('2d')!.drawImage(image,0,0,canvas.width,canvas.height);const src=canvas.toDataURL('image/png');
 progress('按视觉范围与标记生成原尺寸实体蒙版…');
 const segments=await local<SegmentResult>({op:'poster_segment',image:src,plan:job.plan,texts:job.texts,engine:job.splitEngine},signal);signal.throwIfAborted();
 for(const l of segments.layers)l.src=await save(l.src,l.name);
 const detected=posterBackground(canvas),bgCanvas=renderer.createCanvas(canvas.width,canvas.height),warnings=[...segments.warnings];
 let savedBg:string;
 if(detected.uniform){
  progress('纯色底，已跳过 Qwen 补底');warnings.push('纯色底，已跳过 Qwen 补底');
  if(detected.background!=='transparent'){const ctx=bgCanvas.getContext('2d')!;ctx.fillStyle=`rgb(${detected.background.join(',')})`;ctx.fillRect(0,0,bgCanvas.width,bgCanvas.height);}
  savedBg=await save(bgCanvas.toDataURL('image/png'),'取样纯色背景');
 }else{
  const seed=await save(segments.backgroundSeed,'去除实体和光效后的背景参考');
  progress('本地 Qwen Image 2.1 补齐干净背景…');
  const bg=await background(seed,'编辑这张空场景参考：仅修复涂抹区域的墙面、背景渐变和台面纹理，让表面自然连续。保持参考画面的透视、颜色、亮度与构图。最终是一张空场景，只有原有背景和台面。不绘制任何产品或文字。');
  savedBg=await save(bg,'Qwen 2.1 干净背景候选');signal.throwIfAborted();
  const bgImage=await renderer.loadImage(savedBg) as HTMLImageElement;
  const w=bgImage.naturalWidth||bgImage.width,h=bgImage.naturalHeight||bgImage.height;if(Math.abs((w/h)/(canvas.width/canvas.height)-1)>.015)throw Error('背景返回画幅不符，原始候选已保留');
  bgCanvas.getContext('2d')!.drawImage(bgImage,0,0,canvas.width,canvas.height);
 }
 signal.throwIfAborted();
 progress('从原图估计独立投影、光晕与倒影…');
 const effects=await local<{layers:PixelLayer[];warnings:string[]}>({op:'poster_effects',image:src,background:bgCanvas.toDataURL('image/png'),occupied:segments.occupied,plan:job.plan},signal);signal.throwIfAborted();
 for(const l of effects.layers)l.src=await save(l.src,l.name);
 const b=job.plan.find(l=>l.role==='background')!;
 const physical=[...segments.layers,...effects.layers,{id:b.id,name:b.name,role:'background' as const,src:savedBg}];
 const layers:PosterLayer[]=physical.map(l=>({...l,box:[0,0,1,1],zIndex:l.role==='background'?0:l.role==='text'?job.plan!.length+1:job.plan!.length-job.plan!.findIndex(p=>p.id===l.id),visible:true,origin:l.role==='background'||l.effect?'repaired':'original',sourceHash:job.sourceHash,inferred:l.role!=='text',adopted:false}));
 return {layers,modelRevision:segments.model,warnings:[...warnings,...effects.warnings]};
}
