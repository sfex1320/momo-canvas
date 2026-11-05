import type {PosterJob,PosterLayer,PosterText} from '../types';
import type {PosterRenderer} from './export';
import {posterGeometryIssues} from './quality';

/** 传入当前蒙版像素空间的文字框；横排/竖排均以短边估计字高。 */
export function textRepairPadding(text:Pick<PosterText,'sourceBox'>){return Math.max(2,Math.round(.12*Math.min(text.sourceBox[2],text.sourceBox[3])));}

/** 原图文字区域，不冒充精确字形分割；补底只改区域内，保留像素层可无损回退。 */
export function posterTextMask(job:PosterJob,text:PosterText,renderer:PosterRenderer,width:number,height:number,padding=2){
 const canvas=renderer.createCanvas(width,height),ctx=canvas.getContext('2d')!;
 ctx.fillStyle='#000';ctx.fillRect(0,0,width,height);
 const sx=width/job.sourceSize.width,sy=height/job.sourceSize.height;
 const [x,y,w,h]=text.sourceBox;
 const points=text.sourcePolygon.length===4?text.sourcePolygon:[[x,y],[x+w,y],[x+w,y+h],[x,y+h]];
 ctx.fillStyle='#fff';ctx.strokeStyle='#fff';ctx.lineWidth=padding*2;ctx.lineJoin='round';ctx.beginPath();
 points.forEach(([px,py],i)=>i?ctx.lineTo(px*sx,py*sy):ctx.moveTo(px*sx,py*sy));ctx.closePath();ctx.fill();ctx.stroke();
 const expanded=ctx.getImageData(0,0,width,height);
 for(let i=0;i<expanded.data.length;i+=4){const value=expanded.data[i]>0?255:0;expanded.data[i]=expanded.data[i+1]=expanded.data[i+2]=value;}
 ctx.putImageData(expanded,0,0);
 // 邻字按其原多边形外扩2px保护，避免大字扩张切入下方小字。
 ctx.fillStyle='#000';ctx.strokeStyle='#000';ctx.lineWidth=4;
 for(const other of job.texts){if(other.id===text.id)continue;
  const [ox,oy,ow,oh]=other.sourceBox,polygon=other.sourcePolygon.length===4?other.sourcePolygon:[[ox,oy],[ox+ow,oy],[ox+ow,oy+oh],[ox,oy+oh]];
  ctx.beginPath();polygon.forEach(([px,py],i)=>i?ctx.lineTo(px*sx,py*sy):ctx.moveTo(px*sx,py*sy));ctx.closePath();ctx.fill();ctx.stroke();
 }
 // 二值蒙版让原像素层完整覆盖修补区，避免重复半透明的蒙版边缘。
 const pixels=ctx.getImageData(0,0,width,height);let count=0;
 for(let i=0;i<pixels.data.length;i+=4){const value=pixels.data[i]===255?255:0;pixels.data[i]=pixels.data[i+1]=pixels.data[i+2]=value;if(value)count++;}
 if(!count||count>width*height*.9)throw Error(`文字「${text.confirmedText}」区域为空或过大，请校准文字框`);
 ctx.putImageData(pixels,0,0);return canvas;
}

export async function splitOriginalText(job:PosterJob,renderer:PosterRenderer,repair:(src:string,mask:string)=>Promise<string>,signal:AbortSignal,progress:(m:string)=>void):Promise<PosterLayer[]>{
 if(!job.sourceSrc||!job.texts.length)throw Error('请先识别或手工圈定文字区域');
 if(job.texts.some(t=>!t.confirmed))throw Error('请先校对全部文字与位置');
 const geometry=posterGeometryIssues(job);if(geometry.length)throw Error(geometry.map(i=>i.message).join('；'));
 const {width,height}=job.sourceSize,original=renderer.createCanvas(width,height),ctx=original.getContext('2d')!;
 ctx.drawImage(await renderer.loadImage(job.sourceSrc),0,0,width,height);
 const pixels=ctx.getImageData(0,0,width,height),layers:PosterLayer[]=[];
 let background=job.sourceSrc;
 for(const [index,text]of job.texts.entries()){
  signal.throwIfAborted();progress(`原图文字分层与局部补底 ${index+1}/${job.texts.length}…`);
  const mask=posterTextMask(job,text,renderer,width,height,textRepairPadding(text)),md=mask.getContext('2d')!.getImageData(0,0,width,height);
  const cutout=renderer.createCanvas(width,height),cc=cutout.getContext('2d')!,cp=cc.createImageData(width,height);cp.data.set(pixels.data);
  for(let i=0;i<cp.data.length;i+=4)if(!md.data[i])cp.data[i+3]=0;
  cc.putImageData(cp,0,0);
  background=await repair(background,mask.toDataURL('image/png'));signal.throwIfAborted();
  layers.push({id:`original-${text.id}`,sourceTextId:text.id,name:`原文字 · ${text.confirmedText.slice(0,20)}`,role:'text',src:cutout.toDataURL('image/png'),box:[0,0,1,1],zIndex:index+1,visible:true,origin:'original',sourceHash:job.sourceHash,inferred:false,adopted:false});
 }
 return [{id:'original-background',name:'原图局部补底',role:'background',src:background,box:[0,0,1,1],zIndex:0,visible:true,origin:'repaired',sourceHash:job.sourceHash,inferred:true,adopted:false},...layers];
}
