import { appendStructuredText, validateStructuredTextLayer, masksWithoutNativeText } from './text';
/** P2c 单容差产品管线：栅格后端注入，算法层只消费像素，不访问宿主。 */
import type { Detection, DrawingPlan, PartMask, ProgressListener, RasterBackend, StructuredRedrawInput, StructuredRedrawResult, StructuredStage, VariantSummary } from './types';
import {structuredColorOptions} from '../smartConfig';
import { STRUCTURED_STAGES } from './types';
import { removeNoise } from './raster';
import { prepareColorPalette } from './colorMerge';
import { mergeDetections, voteParts, inferLayers } from './parts';
import { geometricParts, geometricLayers } from './fallback';
import { inferMissingLaces, buildDrawingSources, fitDrawing, partMasks } from './drawing';
import { completeOcclusion } from './occlusion';
import { validateStructureCorrections, resolveStructureCorrections, applyOwnershipLines } from './corrections';
import { layeredSvg, drawingPathD } from './render';
import { checkCore,computeDetail } from './compute';
import { pixelMetrics, pixelMetricReference, svgStructure } from './metrics';
import { optimizeStructure } from './optimize';
import { measureSourceFidelity, compareSourceFidelity, recordSourceComparison } from './sourceComparison';
import { StructuredStageCache, structuredStageKeys, reuseProgress, cacheHash } from './stageCache';

export const STRUCTURED_RESULT_LIMIT = 20 * 1024 * 1024;
export function assertResultSize(result: unknown): void {
  if (new TextEncoder().encode(JSON.stringify(result)).byteLength > STRUCTURED_RESULT_LIMIT) throw Error('结构化重绘结果超过 20MB，请缩小输入或减少部件');
}
/** 仅像素色差以共同白衬色回评；不回写源像素、标签或输出，核心分类排除透明像素。 */
function visiblePixels(rgba: Uint8ClampedArray): Uint8ClampedArray {
  for(let i=3;i<rgba.length;i+=4)if(rgba[i]!==255){
    const pixels=rgba.slice();
    for(let j=0;j<pixels.length;j+=4){const alpha=rgba[j+3]/255;for(let c=0;c<3;c++)pixels[j+c]=Math.round(rgba[j+c]*alpha+255*(1-alpha));pixels[j+3]=255;}
    return pixels;
  }
  return rgba;
}
function validate(input: StructuredRedrawInput): number {
  structuredColorOptions(input.options);
  const o=input.options;if(o?.colorCount!==undefined&&(!Number.isInteger(o.colorCount)||o.colorCount<2||o.colorCount>32))throw Error('颜色数必须为2–32的整数');
  if(o?.gradient!==undefined&&!['off','auto'].includes(o.gradient))throw Error('渐变选项无效');
  if(o?.layering!==undefined&&!['cutout','stacked'].includes(o.layering))throw Error('孔洞叠放选项无效');
  const {width,height,rgba,masks=[]} = input, tolerance = input.options?.tolerance ?? 1;
  if (!Number.isFinite(tolerance) || tolerance < .5 || tolerance > 1.5) throw Error('容差必须在 0.5–1.5 像素之间');
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 2 || height < 2 || width*height > 16_777_216 || !(rgba instanceof Uint8ClampedArray) || rgba.length !== width*height*4) throw Error('图像像素尺寸无效或超过 1600 万像素');
  if (masks.length > 256) throw Error('部件掩码超过 256 个');
  validateStructureCorrections(input.structureCorrections??[],width,height);
  for (const m of masks) {
    if (!m.label || m.label.length > 200 || !Number.isFinite(m.score) || m.score < 0 || m.score > 1 || m.bbox.length !== 4 || !m.bbox.every(Number.isFinite) || m.bbox[0] < 0 || m.bbox[1] < 0 || m.bbox[2] > width || m.bbox[3] > height || m.bbox[2] <= m.bbox[0] || m.bbox[3] <= m.bbox[1] || !(m.mask instanceof Uint8Array) || m.mask.length !== width*height || m.mask.some(v=>v!==0&&v!==1)) throw Error('部件掩码格式、边界或二值像素无效');
  }
  return tolerance;
}
/** 保留 P2 的得分/NMS、子字合组、三大感叹号推断规则；不接任何检测运行时。 */
export function prepareDetections(masks: PartMask[], height: number) {
  const input: Detection[] = masks.map((m,i)=>({label:m.label,score:m.score,box_xyxy:[...m.bbox],mask:m.mask,mask_pixels:m.mask.reduce((n,v)=>n+v,0),source:m.source??`mask-${i+1}`,part:''}));
  // 视觉框保留中文名称，不套用本地词表与解剖归并。
  if(input.length&&input.every(d=>d.source.startsWith('vision-')))return {detections:input.map(d=>({...d,part:d.label})),suppressed:[]};
  const merged = mergeDetections(input);
  if (!merged.detections.some(d=>d.part==='文字')) {
    const marks=merged.detections.filter(d=>d.part==='感叹/装饰'&&d.box_xyxy[2]-d.box_xyxy[0]>40&&d.box_xyxy[3]<height*.4);
    if(marks.length>=3&&Math.max(...marks.map(d=>d.box_xyxy[1]))-Math.min(...marks.map(d=>d.box_xyxy[1]))<height*.08) {
      const primary=marks[0];for(const d of marks){d.part='文字';d.semanticNote='推断：无 text 检测；上方三个并列大感叹号候选按文字簇处理，尚未 OCR 证实';if(d!==primary)d.mergeInto=primary.source;}
    }
  }
  return merged;
}
export interface RefitIntermediate { sources: import('./types').DrawingSource[]; completions: import('./occlusion').CompletionSource[]; purified?: import('./types').Purified; sourceLabels:Int16Array; masks:Map<number,Uint8Array> }
export async function structuredRedraw(input: StructuredRedrawInput, backend: RasterBackend, onProgress?: ProgressListener, retain?: (state:RefitIntermediate)=>void, fitSources?: (sources:import('./types').DrawingSource[],tolerance:number)=>Promise<import('./types').DrawingPart[]>, cache?: StructuredStageCache, createPathOptimizer?:()=>import('./parallelOptimize').PathOptimizer): Promise<StructuredRedrawResult> {
  if(input.options?.textMode!==undefined&&!['trace','font'].includes(input.options.textMode))throw Error('文字方式无效');
  const sourceInput=input;
  if(input.options?.textMode==='font')validate(input);
  const effectiveMasks=masksWithoutNativeText(input);
  const textLayer=input.options?.textMode==='font'?validateStructuredTextLayer(input.text?.layer,input.width,input.height):undefined;
  if(textLayer&&(!(input.text?.cleaned instanceof Uint8ClampedArray)||input.text.cleaned.length!==input.rgba.length))throw Error('文字去字底板尺寸无效');
  if(input.options?.textMode!==undefined){const {textMode:_,...options}=input.options;input={...input,options,...(textLayer?{rgba:input.text!.cleaned,masks:effectiveMasks}:{})};}
  const totalStart=performance.now(), tolerance=validate(input), {width:w,height:h,rgba}=input;
  const structureCorrections=structuredClone(input.structureCorrections??[]);
  const timings = Object.fromEntries([...STRUCTURED_STAGES,'total'].map(s=>[s,0])) as unknown as StructuredRedrawResult['timings'];
  let completed=0;
  const stage = <T>(name: StructuredStage, fn: ()=>T): T => {
    onProgress?.({stage:name,completed:completed++,total:8,detail:name==='几何'?'几何拟合：CPU 1 线程':`${name}：CPU`});
    const start=performance.now();try{return fn();}finally{timings[name]+=performance.now()-start;}
  };
  const keys=cache?await structuredStageKeys(sourceInput,effectiveMasks):undefined;
  type PaletteState={purified:import('./types').Purified;sourceLabels:Int16Array;noise:ReturnType<typeof removeNoise>};
  type StrokeState={sources:import('./types').DrawingSource[];masks:Map<number,Uint8Array>};
  type OutputState={result:StructuredRedrawResult;intermediate:RefitIntermediate};
  const outputHit=keys?cache!.get<OutputState>(keys.source,keys.output):undefined;
  if(outputHit){
    const {result,intermediate}=outputHit.value;retain?.(intermediate);
    onProgress?.(reuseProgress(['主色','部件','鞋带','层序','笔触','几何','补全','输出'],outputHit.timings,'输出'));
    result.timings={...timings,compute:result.timings.compute,rasterMs:0,coreMs:0,pixelMetricsMs:0,total:performance.now()-totalStart};return result;
  }
  const paletteHit=keys?cache!.get<PaletteState>(keys.source,keys.palette):undefined;
  const strokesHit=keys?cache!.get<StrokeState>(keys.source,keys.strokes):undefined;
  const partsHit=keys?cache!.get<{loaded:ReturnType<typeof prepareDetections>;state:import('./types').PartState;layers:import('./types').LayerOrder;semantic:boolean;vision:boolean}>(keys.source,keys.parts):undefined;
  const geometryHit=keys?cache!.get<import('./types').DrawingPart[]>(keys.source,keys.geometry):undefined;
  const reused:StructuredStage[]=[],saved:Partial<StructuredRedrawResult['timings']>={};
  for(const [hit,names] of [[paletteHit,['主色']],[partsHit,['部件','鞋带','层序']],[strokesHit,['笔触']],[geometryHit,['几何']]] as const)if(hit){reused.push(...names as readonly StructuredStage[]);Object.assign(saved,hit.timings);}
  if(reused.length)onProgress?.(reuseProgress(reused,saved,!paletteHit?'主色':!partsHit?'部件':!strokesHit?'笔触':!geometryHit?'几何':'补全'));
  const paletteState=paletteHit?.value??stage('主色',()=>{const purified=prepareColorPalette(rgba,w,h,input.options,structureCorrections),sourceLabels=purified.labels.slice(),noise=removeNoise(purified.labels,w,h,3);return {purified,sourceLabels,noise};});
  if(keys&&!paletteHit)cache!.set(keys.source,keys.palette,paletteState,{'主色':timings['主色']});
  const {purified,sourceLabels,noise}=paletteState;
  const partState=partsHit?.value??(()=>{
    const loaded=prepareDetections(input.masks??[],h),semantic=loaded.detections.length>0,vision=semantic&&loaded.detections.every(d=>d.source.startsWith('vision-'));
    const state=stage('部件',()=>semantic?voteParts(vision||input.options?.gradient==='auto'||input.options?.layering==='stacked'||purified.palette.some(c=>c.gradient)?{...purified,transparent:true}:purified,loaded.detections,w,h,vision):geometricParts(purified,w,h,input.options?.gradient==='auto'||input.options?.layering==='stacked'));
    for(const p of state.parts)if(semantic)p.semantic=!!p.detection;
    stage('鞋带',()=>{const corrections=resolveStructureCorrections(state,structureCorrections,w,h);if(semantic&&!vision)inferMissingLaces(state,purified.labels,w,h,corrections);applyOwnershipLines(state,corrections,w,h);});
    const layers=stage('层序',()=>semantic&&!vision?inferLayers(state,purified.labels,w,h):geometricLayers(state,purified.labels,w,h));
    return {loaded,state,layers,semantic,vision};
  })();
  if(keys&&!partsHit)cache!.set(keys.source,keys.parts,partState,{'部件':timings['部件'],'鞋带':timings['鞋带'],'层序':timings['层序']});
  const {loaded,state,layers,semantic,vision}=partState;
  const strokeState=strokesHit?.value??stage('笔触',()=>{const masks=partMasks(state);return {sources:buildDrawingSources(purified,state,layers,w,h,masks,input.options?.layering),masks};});
  if(keys&&!strokesHit)cache!.set(keys.source,keys.strokes,strokeState,{'笔触':timings['笔触']});
  const {sources,masks}=strokeState;
  let parts:import('./types').DrawingPart[];
  if(geometryHit)parts=geometryHit.value;
  else if(fitSources){onProgress?.({stage:'几何',completed:completed++,total:8});const start=performance.now();try{parts=await fitSources(sources,tolerance);}finally{timings['几何']+=performance.now()-start;}}
  else parts=stage('几何',()=>{let completed=0;const total=sources.reduce((n,s)=>n+s.geometries.length+s.laceEntries.reduce((n,e)=>n+e.contours.length,0),0);onProgress?.({stage:'几何',completed,total});return fitDrawing(sources,tolerance,undefined,undefined,()=>onProgress?.({stage:'几何',completed:++completed,total}));});
  if(keys&&!geometryHit)cache!.set(keys.source,keys.geometry,parts,{'几何':timings['几何']});
  const completions:import('./occlusion').CompletionSource[]=[];
  const occlusion=stage('补全',()=>semantic&&!vision?completeOcclusion(parts,state,purified,w,h,masks,tolerance,retain||cache?source=>completions.push(source):undefined):[]);
  retain?.({sources,completions,purified,sourceLabels,masks});
  onProgress?.({stage:'输出',completed:7,total:8});const outputStart=performance.now();
  const allPaths=parts.flatMap(p=>p.paths),samples=allPaths.reduce((n,p)=>n+p.deviation.samples,0);
  const variant: VariantSummary={tolerance,anchors:4+allPaths.reduce((n,p)=>n+p.anchors.length,0),paths:allPaths.length,maxDeviation:Math.max(0,...allPaths.map(p=>p.deviation.max)),meanDeviation:allPaths.reduce((n,p)=>n+p.deviation.mean*p.deviation.samples,0)/(samples||1),overTolerance:allPaths.filter(p=>p.deviation.max>tolerance).length,g1MaxSin:Math.max(0,...allPaths.map(p=>p.g1.maxSin))};
  const sourceSha256=keys?.sourceSha256??await cacheHash(sourceInput.rgba);
  const plan: DrawingPlan={transparent:rgba.some((v,i)=>i%4===3&&v<255),schema:'momo-part-redraw-p2',schemaVersion:2,name:'结构化重绘',width:w,height:h,sourceSha256,options:{tolerance,...Object.fromEntries(['colorCount','gradient','layering','partEngine','partVisionModelId'].filter(k=>input.options?.[k as keyof typeof input.options]!==undefined).map(k=>[k,input.options![k as keyof typeof input.options]])),...(input.options?.computeDevice?{computeDevice:input.options.computeDevice}:{}),scoreThreshold:.3,nmsThreshold:.55},...(structureCorrections.length?{structureCorrections}:{}),palette:purified.palette,white:state.white,black:state.black,parts,occlusion,variants:[variant],layers:{accepted:layers.accepted,rejected:layers.rejected,evidence:layers.evidence??[]},segmentation:{sources:loaded.detections.map(d=>({source:d.source})),missingDefaultGroups:[],suppressed:loaded.suppressed,detections:loaded.detections.map(({mask: _mask,...d})=>d),diagnostics:state.diagnostics,noise}};
  const svg=layeredSvg(plan),rasterStart=performance.now(),rendered=await backend.renderToPixels(svg,w,h);timings.rasterMs=performance.now()-rasterStart;
  if(rendered.width!==w||rendered.height!==h||rendered.rgba.length!==w*h*4)throw Error('栅格后端返回的像素尺寸不一致');
  const coreStart=performance.now(),checked=await checkCore(sourceLabels,rendered.rgba,plan.palette,state.black,w,h,input.options?.computeDevice),core=checked.metrics;timings.coreMs=performance.now()-coreStart;
  const pixelStart=performance.now(),reference=pixelMetricReference(visiblePixels(rgba),w,h),pixels=pixelMetrics(reference.pixels,visiblePixels(rendered.rgba),w,h,reference);timings.pixelMetricsMs=performance.now()-pixelStart;
  timings.compute=checked.report;onProgress?.({stage:'输出',completed:input.options?.layering==='stacked'?7:8,total:8,detail:computeDetail(checked.report)});
  const byPart=parts.map(p=>({id:p.id,part:p.part,z:p.z!,anchors:p.paths.reduce((s,p)=>s+p.anchors.length,0),silhouetteAnchors:p.paths.filter(p=>p.role==='silhouette').reduce((s,p)=>s+p.anchors.length,0)}));
  let result: StructuredRedrawResult={svg,plan,parts:parts.map((p,i)=>({id:p.id,name:p.part,z:p.z!,parentId:p.parentShoe??p.parentId??null,semantic:p.semantic??false,anchors:byPart[i].anchors,paths:p.paths.map(path=>({id:path.id,d:drawingPathD(path),role:path.role==='lace'?'鞋带':path.role==='face'||path.role.endsWith('-face')?'面':path.role==='detail'||path.role==='shoelace'?'笔触':'剪影',sourceRole:path.role,color:path.color,anchors:path.anchors.length}))})),metrics:{...pixels,anchors:{total:svgStructure(svg).anchors,paper:plan.transparent?0:4,byPart},shoelaceStrokes:allPaths.filter(p=>p.role==='lace').length,core},timings};
  if(input.options?.layering==='stacked'){
    onProgress?.({stage:'输出',completed:7,total:8,detail:'回源检查：按原尺寸与原图比较'});
    // 优化前快照复用已有回渲；只比较原图，不生成第二套挖空结果或缓存其测量值。
    result=recordSourceComparison(result,compareSourceFidelity(measureSourceFidelity(rgba,rendered.rgba,w,h,tolerance)));
  }
  timings['输出']=performance.now()-outputStart;timings.total=performance.now()-totalStart;
  let optimized=result,finalRaster:{svg:string;pixels:import('./types').RasterPixels}|undefined;
  if(input.options?.structureOptimize!=='off'){
    const started=performance.now(),optimizationSources=sources.map(source=>({...source}));
    try{
      // 后处理只在成功且大小验收通过后提交缓存，异常不能污染未优化结果。
      const next=await optimizeStructure({...result,timings:{...timings}},optimizationSources,input,backend,sourceLabels,{createPathOptimizer,rendered:{svg,pixels:rendered},reference,onProgress,onRendered:(svg,pixels)=>finalRaster={svg,pixels}});
      assertResultSize(next);optimized=next;sources.forEach((source,i)=>{source.geometries=optimizationSources[i].geometries;});
    }catch(error){
      if(error&&typeof error==='object'&&'name' in error&&error.name==='AbortError')throw error;
      const measure={objects:svgStructure(svg).paths,anchors:result.metrics.anchors.total,mae:result.metrics.color.maeRGB},reason=error instanceof Error?error.message:typeof error==='string'?error:'未知异常';
      optimized={...result,optimization:{before:measure,after:{...measure},revertedObjects:measure.objects,elapsedMs:performance.now()-started,tolerance,attempts:1,active:'before',failure:reason.trim().slice(0,400)||'未知异常'}};
    }
  }
  if(input.options?.layering==='stacked'){
    const started=performance.now();
    if(optimized.svg!==svg){
      const final=finalRaster?.svg===optimized.svg?finalRaster.pixels:await backend.renderToPixels(optimized.svg,w,h);
      optimized=recordSourceComparison(optimized,compareSourceFidelity(measureSourceFidelity(rgba,final.rgba,w,h,tolerance)));
    }
    // 最终稿未变化时直接沿用报告，不重复比较；用时仍计入原有输出阶段。
    optimized.timings['输出']+=performance.now()-started;
    onProgress?.({stage:'输出',completed:8,total:8,detail:optimized.plan.parts[0]?.semanticNotes.find(n=>n.startsWith('回源检查：'))});
  }
  // 逐对象/可见块及回源守门只检查去字图形；真字体在守门后叠加，不冒充墨迹验收。
  if(textLayer)optimized={...optimized,svg:appendStructuredText(optimized.svg,textLayer),plan:{...optimized.plan,options:{...optimized.plan.options,textMode:'font'},textLayer}};
  assertResultSize(optimized);timings.total=performance.now()-totalStart;optimized.timings.total=timings.total;
  if(keys)cache!.set(keys.source,keys.output,{result:optimized,intermediate:{sources,completions,sourceLabels,masks}},{...saved,...Object.fromEntries(Object.entries(timings).filter(([key])=>!reused.includes(key as StructuredStage))),...Object.fromEntries(reused.map(key=>[key,saved[key]??0]))});
  optimized.timings.total=performance.now()-totalStart;
  return optimized;
}
