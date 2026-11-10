import { drawStructuredText } from './structured/text';
import { compactStructuredResult, structuredSvg, type StructuredCandidate } from './structuredCandidate';
import { createReplay } from './structured/refit';
import type { StructuredRedrawResult, PartMask } from './structured/types';
export type PreparedStructuredOutput={structured:StructuredCandidate;svg:string;bytes:Uint8Array};
export type StructuredOutputRequest={result:StructuredRedrawResult;tolerance:number;background:string|null;masks:PartMask[];semantic:boolean;modelVersion?:string};
/** 主线程只接收紧凑的候选与 PNG；中间结果、重放指纹和栅格化在收尾 Worker 内完成。 */
export async function prepareStructuredOutputLocal(input:StructuredOutputRequest,signal?:AbortSignal,progress?:(message:string)=>void):Promise<PreparedStructuredOutput> {
  signal?.throwIfAborted();progress?.('保存结果…整理结构');
  const {result}=input,structured=compactStructuredResult(result,input.tolerance);
  if(structured.paper==='none'&&input.background)structured.paper=input.background;
  const svg=structuredSvg(structured,result.plan.width,result.plan.height);
  structured.semantic=input.semantic;
  progress?.('保存结果…记录重放信息');structured.replay=await createReplay(result,input.masks);
  if(input.modelVersion)structured.modelVersion=input.modelVersion;
  signal?.throwIfAborted();progress?.('保存结果…生成预览');
  const bytes=await structuredPng(structured,result.plan.width,result.plan.height,signal);
  return {structured,svg,bytes};
}
import { canvasGradient } from './structured/gradientPaint';
/** 只绘制已验证的受控路径；偏移后的PNG与导出SVG使用同一图层顺序。 */
export async function structuredPng(s: StructuredCandidate, width: number, height: number, signal?: AbortSignal): Promise<Uint8Array> {
  signal?.throwIfAborted();
  if (width * height > 16_777_216) throw Error('结构化预览超过16MP预算');
  const canvas = new OffscreenCanvas(width, height), ctx = canvas.getContext('2d');
  if (!ctx) throw Error('无法建立结构化离屏预览');
  if (s.paper !== 'none') { ctx.fillStyle = s.paper; ctx.fillRect(0, 0, width, height); }
  for (const part of s.parts.slice().sort((a,b)=>a.z-b.z)) {
    ctx.save(); const offset = s.offsets[part.id]; if (offset) ctx.translate(...offset);
    for (const paint of part.paints) {
      const path = new Path2D(paint.d);
      if (paint.fill !== 'none') { ctx.fillStyle = paint.gradient?canvasGradient(ctx,paint.gradient):paint.fill; ctx.fill(path, paint.fillRule??'evenodd'); }
      if (paint.stroke !== 'none' && paint.width > 0) { ctx.strokeStyle = paint.stroke; ctx.lineWidth = paint.width; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.stroke(path); }
    }
    ctx.restore();
  }
  if(s.textLayer)drawStructuredText(ctx,s.textLayer);
  const png = await canvas.convertToBlob({type:'image/png'}); signal?.throwIfAborted();
  return new Uint8Array(await png.arrayBuffer());
}

// 此模块同时是独立收尾线程入口，普通浏览器导入不会接管消息处理。
if(typeof document==='undefined'&&typeof self!=='undefined'){
  const scope=self as unknown as {onmessage:((event:MessageEvent<StructuredOutputRequest>)=>void)|null;postMessage(value:unknown,transfer?:Transferable[]):void};
  scope.onmessage=async({data})=>{
    try{const value=await prepareStructuredOutputLocal(data,undefined,stage=>scope.postMessage({stage}));scope.postMessage({value},[value.bytes.buffer as ArrayBuffer]);}
    catch(e){scope.postMessage({error:e instanceof Error?e.message:'结构化结果保存失败'});}
  };
}
