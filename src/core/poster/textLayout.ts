import type {PosterFont,PosterJob,PosterText} from '../types';
import type {PosterRenderer} from './export';
import {loadImg} from '../maskCanvas';

export function fontRenderer(fonts:PosterFont[]):PosterRenderer {
 return {createCanvas(w,h){const c=document.createElement('canvas');c.width=w;c.height=h;return c;},loadImage:loadPosterImage,hasFont:name=>fonts.some(f=>f.postScriptName===name)};
}
export function loadPosterImage(src:string):Promise<HTMLImageElement>{return loadImg(src);}
export function textOverflow(t:PosterText,job:PosterJob) {
 const ctx=document.createElement('canvas').getContext('2d')!;
 ctx.font=`${t.fontStyle??'normal'} ${t.fontWeight??400} ${t.fontSizePx}px "${(t.fontFamily||t.fontPostScriptName).replace(/["\\]/g,'')}"`;
 ctx.letterSpacing=`${t.letterSpacingPx}px`;
 const width=Math.max(...t.confirmedText.split('\n').map(l=>ctx.measureText(l).width));
 const available=t.sourceBox[2]/job.sourceSize.width*job.outputSize.width;
 return {width,available,overflow:width>available+1,suggestedSize:fitTextWidth(size=>{ctx.font=`${t.fontStyle??'normal'} ${t.fontWeight??400} ${size}px "${(t.fontFamily||t.fontPostScriptName).replace(/["\\]/g,'')}"`;return Math.max(...t.confirmedText.split('\n').map(line=>ctx.measureText(line).width));},Math.max(1,available),4,Math.max(4,t.fontSizePx))};
}
export function rankFonts(fonts:PosterFont[],query:string){const q=query.toLowerCase().trim();return [...fonts].filter(f=>!q||`${f.label} ${f.family} ${f.postScriptName}`.toLowerCase().includes(q)).sort((a,b)=>Number(/yahei|heiti|simhei/i.test(b.postScriptName))-Number(/yahei|heiti|simhei/i.test(a.postScriptName)));}

/** 以真实字形边界放入原框，保留字形比例；透视梯形需保留像素或手动调整。 */
export async function fitPosterText(t:PosterText,job:PosterJob):Promise<PosterText>{
 const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d')!;
 const font=`${t.fontStyle??'normal'} ${t.fontWeight??400} ${t.fontSizePx}px "${(t.fontFamily||t.fontPostScriptName).replace(/["\\]/g,'')}"`;
 await document.fonts.load(font,t.confirmedText);ctx.font=font;ctx.textAlign='left';ctx.textBaseline='alphabetic';ctx.letterSpacing=`${t.letterSpacingPx}px`;
 const lines=t.confirmedText.split('\n'),metrics=lines.map(line=>ctx.measureText(line));
 const left=Math.min(...metrics.map(m=>-m.actualBoundingBoxLeft)),right=Math.max(...metrics.map(m=>m.actualBoundingBoxRight));
 const top=Math.min(...metrics.map((m,i)=>i*t.lineHeightPx-m.actualBoundingBoxAscent)),bottom=Math.max(...metrics.map((m,i)=>i*t.lineHeightPx+m.actualBoundingBoxDescent));
 if(!(right>left&&bottom>top))throw Error('文字字形为空，请检查字体');
 const [x,y,w,h]=t.sourceBox,p=t.sourcePolygon.length===4?t.sourcePolygon:[[x,y],[x+w,y],[x+w,y+h],[x,y+h]];
 const error=Math.hypot(p[2][0]-(p[1][0]+p[3][0]-p[0][0]),p[2][1]-(p[1][1]+p[3][1]-p[0][1]));
 if(error>Math.max(3,Math.min(w,h)*.12))throw Error('该文字为透视梯形，普通原生文字无法精确还原，请保留像素外观或手动调整');
 const sx=job.outputSize.width/job.sourceSize.width,sy=job.outputSize.height/job.sourceSize.height;
 const ux=(p[1][0]-p[0][0])*sx,uy=(p[1][1]-p[0][1])*sy,vx=(p[3][0]-p[0][0])*sx,vy=(p[3][1]-p[0][1])*sy;
 const width=Math.hypot(ux,uy),height=Math.hypot(vx,vy);
 if(!width||!height)throw Error('文字框为空，请重新校准');
 // OCR 行数与确认文案可能不同，不能把单行字硬拉到整个多行框高度。
 const scale=Math.min(width/(right-left),height/(bottom-top));
 const a=ux/width*scale,b=uy/width*scale,c=vx/height*scale,d=vy/height*scale;
 return {...t,align:'left',rotationDeg:0,baselinePx:-top,transform:[a,b,c,d,p[0][0]*sx-a*left,p[0][1]*sy-b*left]};
}

export function fitTextWidth(measure:(size:number)=>number,targetWidth:number,min:number,max:number){
 if(![targetWidth,min,max].every(Number.isFinite)||targetWidth<=0||min<=0||max<min)throw Error('字体匹配尺寸无效');
 for(let i=0;i<24;i++){const mid=(min+max)/2,w=measure(mid);if(!Number.isFinite(w))throw Error('字体测量失败');if(w>targetWidth)max=mid;else min=mid;}
 return min;
}

// 仅拆件启用；阈值和投影下限避免纸纹、孤立像素成为文字边界。
export const PART_INK_COLOR_FLOOR=16,PART_INK_PROJECTION_RATIO=.015;
export const PART_INK_MIN_AREA_RATIO=.04,PART_INK_MAX_AREA_RATIO=.97;
function posterInkRegion(pixels:Uint8ClampedArray,width:number,height:number):{box:[number,number,number,number];hasInk:boolean} {
 const full:[number,number,number,number]=[0,0,width,height],edges:number[][]=[[],[],[]];
 const rgb=(i:number,k:number)=>Math.round(pixels[i*4+k]*pixels[i*4+3]/255+255-pixels[i*4+3]);
 for(let y=0;y<height;y++)for(let x=0;x<width;x++)if(!x||!y||x===width-1||y===height-1)for(let k=0;k<3;k++)edges[k].push(rgb(y*width+x,k));
 const bg=edges.map(a=>a.sort((a,b)=>a-b)[Math.floor(a.length/2)]),hist=new Uint32Array(256),diff=new Uint8Array(width*height);
 for(let i=0;i<diff.length;i++){diff[i]=Math.round(Math.hypot(...bg.map((v,k)=>rgb(i,k)-v))/Math.sqrt(3));hist[diff[i]]++;}
 let sum=0;for(let i=0;i<256;i++)sum+=i*hist[i];
 let count=0,partial=0,best=-1,threshold=0;
 for(let i=0;i<255;i++){count+=hist[i];partial+=i*hist[i];if(!count||count===diff.length)continue;const variance=count*(diff.length-count)*(partial/count-(sum-partial)/(diff.length-count))**2;if(variance>best){best=variance;threshold=i;}}
 threshold=Math.max(PART_INK_COLOR_FLOOR,threshold);
 const rows=new Uint32Array(height),cols=new Uint32Array(width);
 for(let y=0;y<height;y++)for(let x=0;x<width;x++)if(diff[y*width+x]>threshold){rows[y]++;cols[x]++;}
 const minRow=Math.max(2,Math.ceil(width*PART_INK_PROJECTION_RATIO)),minCol=Math.max(2,Math.ceil(height*PART_INK_PROJECTION_RATIO));
 // 行列交集再投影，孤立边缘噪点即使落在文字同行也不会扩框。
 const strong=(x:number,y:number)=>x>=0&&y>=0&&x<width&&y<height&&rows[y]>=minRow&&cols[x]>=minCol&&diff[y*width+x]>threshold;
 let left=width,right=-1,top=height,bottom=-1;
 for(let y=0;y<height;y++)for(let x=0;x<width;x++)if(diff[y*width+x]>PART_INK_COLOR_FLOOR){
  let connected=strong(x,y);
  // 保留强墨迹相邻一像素的抗锯齿，避免 Otsu 的中间灰阶裁掉真实笔锋。
  for(let dy=-1;dy<=1&&!connected;dy++)for(let dx=-1;dx<=1&&!connected;dx++)connected=strong(x+dx,y+dy);
  if(connected){left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);}
 }
 if(right<left)return {box:full,hasInk:false};
 const w=right-left+1,h=bottom-top+1,ratio=w*h/(width*height);
 return {box:ratio<PART_INK_MIN_AREA_RATIO||ratio>=PART_INK_MAX_AREA_RATIO?full:[left,top,w,h],hasInk:true};
}

export const tightPosterInkBox=(pixels:Uint8ClampedArray,width:number,height:number)=>posterInkRegion(pixels,width,height).box;

/** 比较小幅灰度边缘，给出候选而非原字体认定；仅处理真实登记字体的有界子集。 */
export async function matchPosterFonts(t:PosterText,job:PosterJob,fonts:PosterFont[],options?:{orientation?:PosterText['orientation'];tightInk?:boolean}){
 const image=await loadPosterImage(job.sourceSrc!);
 function signature(canvas:HTMLCanvasElement){
  const small=document.createElement('canvas');small.width=128;small.height=48;
  const c=small.getContext('2d')!;c.fillStyle='#fff';c.fillRect(0,0,128,48);c.drawImage(canvas,0,0,128,48);
  const pixels=c.getImageData(0,0,128,48).data,gray=(i:number)=>(pixels[i*4]*.299+pixels[i*4+1]*.587+pixels[i*4+2]*.114),out=new Float32Array(126*46);let norm=0;
  for(let y=1,k=0;y<47;y++)for(let x=1;x<127;x++,k++){const i=y*128+x,v=Math.abs(gray(i+1)-gray(i-1))+Math.abs(gray(i+128)-gray(i-128));out[k]=v;norm+=v*v;}
  norm=Math.sqrt(norm)||1;return out.map(v=>v/norm);
 }
 let sourceHasInk:boolean|undefined;
 const roi=document.createElement('canvas'),[x,y,w,h]=t.sourceBox;
 roi.width=Math.max(1,Math.round(w));roi.height=Math.max(1,Math.round(h));roi.getContext('2d')!.drawImage(image,x,y,w,h,0,0,roi.width,roi.height);let source=roi;
 if(options?.tightInk){
  if(Math.abs(t.rotationDeg||0)===90){const upright=document.createElement('canvas');upright.width=roi.height;upright.height=roi.width;const ctx=upright.getContext('2d')!;ctx.translate(upright.width/2,upright.height/2);ctx.rotate(-(t.rotationDeg||0)*Math.PI/180);ctx.drawImage(roi,-roi.width/2,-roi.height/2);source=upright;}
  const {box,hasInk}=posterInkRegion(source.getContext('2d')!.getImageData(0,0,source.width,source.height).data,source.width,source.height),tight=document.createElement('canvas');sourceHasInk=hasInk;tight.width=box[2];tight.height=box[3];if(hasInk)tight.getContext('2d')!.drawImage(source,...box,0,0,tight.width,tight.height);source=tight;
 }
 const original=signature(source),ranked=[];
 for(const font of fonts.slice(0,32)){
  const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d')!,lines=t.confirmedText.split('\n');
  const css=`${font.style??'normal'} ${font.weight??400} 48px "${font.family.replace(/["\\]/g,'')}"`;
  await document.fonts.load(css,lines[0]);ctx.font=css;
  if(options?.orientation==='vertical'){
   const size=Math.max(1,t.fontSizePx||48),step=48*(1+(t.letterSpacingPx||0)/size),column=48*(t.lineHeightPx||size*1.2)/size;
   const runs=lines.flatMap((line,j)=>[...line].map((text,i)=>({text,x:-j*column,y:i*step}))),metrics=runs.map(run=>ctx.measureText(run.text));
   const left=Math.min(...runs.map((run,i)=>run.x-metrics[i].actualBoundingBoxLeft)),right=Math.max(...runs.map((run,i)=>run.x+metrics[i].actualBoundingBoxRight)),top=Math.min(...runs.map((run,i)=>run.y-metrics[i].actualBoundingBoxAscent)),bottom=Math.max(...runs.map((run,i)=>run.y+metrics[i].actualBoundingBoxDescent));
   canvas.width=Math.max(1,Math.ceil(right-left));canvas.height=Math.max(1,Math.ceil(bottom-top));ctx.font=css;ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.fillStyle='#000';runs.forEach(run=>ctx.fillText(run.text,run.x-left,run.y-top));
   const shape=signature(canvas);ranked.push({font,distance:shape.reduce((sum,v,i)=>sum+(v-original[i])**2,0),...(options?.tightInk?{hasInk:sourceHasInk}:{})});continue;
  }
  const metrics=lines.map(line=>ctx.measureText(line)),left=Math.max(...metrics.map(m=>m.actualBoundingBoxLeft)),right=Math.max(...metrics.map(m=>m.actualBoundingBoxRight)),ascent=Math.max(...metrics.map(m=>m.actualBoundingBoxAscent)),descent=Math.max(...metrics.map(m=>m.actualBoundingBoxDescent));
  canvas.width=Math.max(1,Math.ceil(left+right));canvas.height=Math.max(1,Math.ceil(ascent+descent+(lines.length-1)*58));ctx.font=css;ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.fillStyle='#000';lines.forEach((line,i)=>ctx.fillText(line,left,ascent+i*58));
  const shape=signature(canvas);ranked.push({font,distance:shape.reduce((sum,v,i)=>sum+(v-original[i])**2,0),...(options?.tightInk?{hasInk:sourceHasInk}:{})});
 }
 return ranked.sort((a,b)=>a.distance-b.distance).slice(0,5);
}

/** 前景须有真实透明像素，禁止把 RGB 白底文件冒充透明层。 */
export async function inspectPosterLayer(src:string,foreground:boolean) {
 const image=await loadPosterImage(src),c=document.createElement('canvas');c.width=image.width;c.height=image.height;
 const ctx=c.getContext('2d')!;ctx.drawImage(image,0,0);
 const data=ctx.getImageData(0,0,c.width,c.height).data;
 // RGBA 解码会有极低 Alpha 噪点；单个非零/非255像素不能证明图层有效。
 let transparent=0,visible=0;for(let i=3;i<data.length;i+=4){if(data[i]<240)transparent++;if(data[i]>=16)visible++;}
 if(visible<4)throw Error('图层几乎没有可见内容，请检查分层归属或重新拆层');
 const minimumTransparent=Math.max(4,Math.ceil(c.width*c.height*.0001));
 if(foreground&&transparent<minimumTransparent)throw Error('前景层没有有效透明区域，请先校准分层或人工精修');
 return {width:c.width,height:c.height};
}
