import type { Layer, LayerTextData } from 'ag-psd';
import { writePsd } from 'ag-psd';
import type { PosterJob, PosterText, PosterLayer, PosterMatrix } from '../types';
import { layerRect } from '../layerGeometry.ts';
import { mapPosterRect, multiplyPosterMatrices, posterOutputSize } from './geometry.ts';
import {sourceAlphaCeiling} from './reliability.ts';
import {isolationIssues} from './isolation.ts';
import {productLinkNumbers} from './products.ts';
import {loadImg} from '../maskCanvas';

/** 可注入本机字体登记及画布，服务不读取store，也不调用模型。 */
export type PosterRenderer = {
  createCanvas: (w:number,h:number)=>HTMLCanvasElement;
  loadImage: (src:string)=>Promise<CanvasImageSource>;
  hasFont: (postScriptName:string)=>boolean;
};
const browserRenderer: PosterRenderer = {
  createCanvas(w,h) { const c=document.createElement('canvas');c.width=w;c.height=h;return c; },
  loadImage: loadImg,
  // 字体名必须由调用方的真实字体清单核验，浏览器的 fonts.check 会把回退字体误判为存在。
  hasFont:()=>false,
};

function context(canvas: HTMLCanvasElement) {
  const ctx=canvas.getContext('2d');if(!ctx)throw Error('无法创建海报渲染画布');return ctx;
}
function orderedLayers(job: PosterJob) {
  const ids=new Set<string>(), texts=new Set<string>();
  for(const layer of job.layers) {
    if(ids.has(layer.id)||!Number.isFinite(layer.zIndex))throw Error('海报图层标识重复或层序无效');
    ids.add(layer.id);
    if(layer.textId&&layer.visible){if(texts.has(layer.textId))throw Error('同一文字不能绘制两次');texts.add(layer.textId);}
    if(!layer.box.every(Number.isFinite)||layer.box[2]<=0||layer.box[3]<=0)throw Error('海报图层坐标无效');
  }
  if(new Set(job.texts.map(t=>t.id)).size!==job.texts.length)throw Error('海报文字标识重复');
  return [...job.layers].sort((a,b)=>a.zIndex-b.zIndex);
}
function validateText(t:PosterText,renderer:PosterRenderer) {
  if(!t.confirmed)throw Error(`文字「${t.id}」尚未校对`);
  if(!t.fontConfirmed||!renderer.hasFont(t.fontPostScriptName))throw Error(`缺少或尚未确认字体：${t.fontPostScriptName}`);
  if(!t.confirmedText.length)throw Error('文字内容为空');
  if(![t.fontSizePx,t.lineHeightPx,t.letterSpacingPx,t.baselinePx,t.rotationDeg].every(Number.isFinite)||t.fontSizePx<=0||t.lineHeightPx<=0)throw Error('文字尺寸无效');
  if(!/^#[\da-f]{6}$/i.test(t.color))throw Error('文字颜色必须为六位十六进制颜色');
  mapPosterRect(t.sourceBox,t.transform);
}
function matrixFor(t:PosterText):PosterMatrix {
  const r=t.rotationDeg*Math.PI/180;
  return multiplyPosterMatrices(t.transform,[Math.cos(r),Math.sin(r),-Math.sin(r),Math.cos(r),0,0]);
}
export function textData(t:PosterText):LayerTextData {
  const rgb=parseInt(t.color.slice(1),16);
  return {
    text:t.confirmedText,shapeType:'point',orientation:t.orientation??'horizontal',antiAlias:'smooth',
    transform:multiplyPosterMatrices(matrixFor(t),[1,0,0,1,0,t.baselinePx]),
    style:{font:{name:t.fontPostScriptName},fontSize:t.fontSizePx,autoLeading:false,leading:t.lineHeightPx,tracking:t.letterSpacingPx/t.fontSizePx*1000,autoKerning:false,kerning:0,fillColor:{r:rgb>>16,g:(rgb>>8)&255,b:rgb&255}},
    paragraphStyle:{justification:t.align},
  };
}

/** 竖排按 Unicode 字符逐字定位，列从右向左；横排保留原有换行行为。 */
export function textRuns(t:PosterText) {
  const lines=t.confirmedText.replace(/\r\n?/g,'\n').split('\n');
  return t.orientation==='vertical'?lines.flatMap((line,column)=>[...line].map((text,i)=>({text,x:-column*t.lineHeightPx,y:i*(t.fontSizePx+t.letterSpacingPx)}))):lines.map((text,i)=>({text,x:0,y:i*t.lineHeightPx}));
}

export function renderText(t:PosterText,renderer:PosterRenderer) {
  validateText(t,renderer);
  const probe=context(renderer.createCanvas(1,1));
  const font=`${t.fontStyle??'normal'} ${t.fontWeight??400} ${t.fontSizePx}px "${(t.fontFamily??t.fontPostScriptName).replace(/["\\]/g,'')}"`;
  probe.font=font;probe.textAlign=t.align;probe.textBaseline='alphabetic';
  // 相同排字参数驱动位图缓存与PSD文字数据；间距由浏览器Canvas实现。
  probe.letterSpacing=`${t.orientation==='vertical'?0:t.letterSpacingPx}px`;
  const runs=textRuns(t);
  let minX=0,minY=0,maxX=1,maxY=1;
  for(const run of runs){
    const metrics=probe.measureText(run.text),baseline=t.baselinePx+run.y;
    minX=Math.min(minX,run.x-metrics.actualBoundingBoxLeft);maxX=Math.max(maxX,run.x+metrics.actualBoundingBoxRight);
    minY=Math.min(minY,baseline-metrics.actualBoundingBoxAscent);maxY=Math.max(maxY,baseline+metrics.actualBoundingBoxDescent);
  }
  const matrix=matrixFor(t),rect=mapPosterRect([minX-2,minY-2,maxX-minX+4,maxY-minY+4],matrix);
  if(rect.width>8192||rect.height>8192||rect.width*rect.height>24_000_000)throw Error('文字缓存超过安全尺寸上限');
  const canvas=renderer.createCanvas(rect.width,rect.height),ctx=context(canvas);
  ctx.setTransform(matrix[0],matrix[1],matrix[2],matrix[3],matrix[4]-rect.left,matrix[5]-rect.top);
  ctx.font=font;ctx.textAlign=t.align;ctx.textBaseline='alphabetic';ctx.fillStyle=t.color;ctx.letterSpacing=`${t.orientation==='vertical'?0:t.letterSpacingPx}px`;
  runs.forEach(run=>ctx.fillText(run.text,run.x,t.baselinePx+run.y));
  return {canvas,left:rect.left,top:rect.top,text:textData(t)};
}

async function renderLayer(job:PosterJob,layer:PosterLayer,renderer:PosterRenderer):Promise<Layer> {
  if(layer.textId) {
    const text=job.texts.find(t=>t.id===layer.textId);
    if(!text)throw Error(`图层「${layer.name}」缺少文字数据`);
    if(text.mode==='editable')return {name:layer.name,hidden:!layer.visible,...renderText(text,renderer)};
  }
  if(!layer.src)throw Error(`图层「${layer.name}」缺少图像资产`);
  const rect=layerRect(layer.box,job.outputSize.width,job.outputSize.height);
  if(rect.width>8192||rect.height>8192||rect.width*rect.height>24_000_000)throw Error('图层超过安全尺寸上限');
  const canvas=renderer.createCanvas(rect.width,rect.height);
  context(canvas).drawImage(await renderer.loadImage(layer.src),0,0,rect.width,rect.height);
  return {name:layer.name,canvas,left:rect.left,top:rect.top,hidden:!layer.visible};
}

async function renderJob(job:PosterJob,renderer:PosterRenderer) {
  const {width,height}=posterOutputSize({posterJob:job});
  const canvas=renderer.createCanvas(width,height),ctx=context(canvas),children:Layer[]=[];
  const links=productLinkNumbers(job.layers);
  for(const layer of orderedLayers(job)) {
    const placed=await renderLayer(job,layer,renderer);
    if(links.has(layer.id)){placed.linkGroup=links.get(layer.id);placed.linkGroupEnabled=true;}
    children.push(placed);
    if(!placed.hidden)ctx.drawImage(placed.canvas!,placed.left!,placed.top!);
  }
  // 对整组合成应用一次原透明边界，不能逐层相乘导致半透明边缘越来越淡。
  if(job.preserveSourceAlpha&&job.sourceSrc){
    const source=renderer.createCanvas(width,height),sc=context(source);
    sc.drawImage(await renderer.loadImage(job.sourceSrc),0,0,width,height);
    const original=sc.getImageData(0,0,width,height);
    if(original.data.some((v,i)=>i%4===3&&v<255)){
      const bitmapLayers=children.filter(l=>!l.text),textLayers=children.filter(l=>!!l.text);
      const firstText=children.findIndex(l=>!!l.text);
      if(firstText>=0&&children.slice(firstText).some(l=>!l.text&& !l.hidden))throw Error('保留透明边界时，可编辑文字层须放在位图层上方');
      // 原透明边界只约束位图；改字后的新字形不能被旧字的 Alpha 轮廓裁掉。
      ctx.clearRect(0,0,width,height);
      for(const layer of bitmapLayers)if(!layer.hidden)ctx.drawImage(layer.canvas!,layer.left!,layer.top!);
      const pixels=ctx.getImageData(0,0,width,height);
      const constrained=sourceAlphaCeiling(pixels.data,original.data),mask=renderer.createCanvas(width,height),mc=context(mask),md=mc.createImageData(width,height);
      for(let i=0;i<md.data.length;i+=4){
        const factor=!original.data[i+3]?0:pixels.data[i+3]?Math.round(constrained[i+3]/pixels.data[i+3]*255):255;
        md.data[i]=md.data[i+1]=md.data[i+2]=factor;md.data[i+3]=255;
      }
      mc.putImageData(md,0,0);pixels.data.set(constrained);ctx.putImageData(pixels,0,0);
      for(const layer of textLayers)if(!layer.hidden)ctx.drawImage(layer.canvas!,layer.left!,layer.top!);
      return {canvas,children:[{name:'原图透明边界',opened:true,blendMode:'normal' as const,children:bitmapLayers,mask:{canvas:mask,left:0,top:0,defaultColor:0}},...textLayers]};
    }
  }
  return {canvas,children};
}

export async function renderPosterComposite(job:PosterJob,renderer:PosterRenderer=browserRenderer) {
  return (await renderJob(job,renderer)).canvas;
}

/** 新模式每次从语义重建合成图，传入的旧预览缓存不作为真源。字号按像素存入PSD，不再次乘DPI。 */
export async function buildPosterPsd(job:PosterJob,_compositeSrc:string,dpi:number,renderer:PosterRenderer=browserRenderer):Promise<Uint8Array> {
  const issues=isolationIssues(job,true);if(issues.length)throw Error(issues.map(i=>i.message).join('；'));
  if(!Number.isFinite(dpi)||dpi<=0||dpi>1200)throw Error('PSD的DPI必须在0至1200之间');
  if(!job.layers.length)throw Error('至少保留一个海报图层');
  const {width,height}=posterOutputSize({posterJob:job});
  const {canvas,children}=await renderJob(job,renderer);
  // ag-psd 数据数组为底→顶；Photoshop图层面板显示顺序恰好相反。
  return new Uint8Array(writePsd({width,height,canvas,children,imageResources:{resolutionInfo:{horizontalResolution:dpi,horizontalResolutionUnit:'PPI',widthUnit:'Inches',verticalResolution:dpi,verticalResolutionUnit:'PPI',heightUnit:'Inches'}}},{generateThumbnail:true}));
}
