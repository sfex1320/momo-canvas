/** M1：只拟合指定部件；会话中间态永不写入草稿。 */
import type { DrawingPart, PartAdjustments, RasterBackend, StructuredRedrawInput, StructuredRedrawResult, StructuredProgress } from './types';
import { structuredRedraw, type RefitIntermediate } from './pipeline';
import { fitDrawing } from './drawing';
import { fitPath, signedPolylineDistance } from './geometry';
import { compoundPath } from './laces';
import { layeredSvg, normalizeProximityWinding } from './render';
import { coreBlackMetrics } from './core';
import {checkCore,computeDetail} from './compute';
import { svgStructure } from './metrics';
import { compactStructuredResult, compactResultParts, structuredSvg, validateStructured, validatePartAdjustments, type StructuredCandidate } from '../structuredCandidate';
import { applyManualEdits } from './manual';
import type { PartFitter, ParallelFitDiagnostics } from './parallelFit';
import { StructuredStageCache, retainedBytes, STRUCTURED_STAGE_CACHE_BYTES } from './stageCache';
export { smoothingParameters } from './geometry';
export const pointSliderTolerance=(value:number)=>Number((3-2.7*value/100).toFixed(6));
export const tolerancePointSlider=(value:number)=>(3-value)/2.7*100;
export interface RefitResult { candidate:StructuredCandidate; svg:string; parts:StructuredCandidate['parts']; elapsedMs:number; notes?:{parallelFit:ParallelFitDiagnostics} }
type SessionState=Omit<RefitIntermediate,'purified'>;
interface Session { state:SessionState; result:StructuredRedrawResult; fingerprint:string; fitted:Map<string,DrawingPart>; verified:Set<string>; distances:WeakMap<import("./types").Point[],(p:import("./types").Point)=>number> }
/** 仅内存检查点，距离函数缓存不可克隆；原始轮廓与已完成拟合保留。 */
export type RefitCheckpoint=Omit<Session,'distances'>;
const digest=async(value:string)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)))).map(v=>v.toString(16).padStart(2,'0')).join('');
// 原始的路径/绘制字节及原选项参与核验；人工名称、层序、位移和非确定性耗时不参与。
export async function originalFingerprint(result:StructuredRedrawResult) {
  const s=compactStructuredResult(result,result.plan.options.tolerance);
  return digest(JSON.stringify({source:result.plan.sourceSha256,options:{tolerance:s.options.tolerance,...Object.fromEntries(['colorCount','gradient','layering'].filter(k=>s.options[k as keyof typeof s.options]!==undefined).map(k=>[k,s.options[k as keyof typeof s.options]]))},corrections:s.corrections,parts:s.parts.map(p=>({id:p.id,paths:p.paths,paints:p.paints}))}));
}
export async function createReplay(result:StructuredRedrawResult,masks:StructuredRedrawInput['masks']=[]):Promise<NonNullable<StructuredCandidate['replay']>> {
  return {fingerprint:await originalFingerprint(result),masks:masks.map(({mask,...m})=>{
    const runs:number[]=[];let previous=0,count=0;for(const value of mask){if(value!==previous){runs.push(count);count=0;previous=value;}count++;}runs.push(count);
    return {label:m.label,score:m.score,bbox:[...m.bbox],...(m.source!==undefined?{source:m.source}:{}),runs};
  })};
}
export function replayMasks(candidate:StructuredCandidate,width:number,height:number) {
  if(!candidate.replay)throw Error('此旧稿没有原始检测快照，请先按原选项重新生成候选');
  return candidate.replay.masks.map(({runs,...m})=>{
    if(runs.reduce((n,v)=>n+v,0)!==width*height||m.bbox[2]>width||m.bbox[3]>height)throw Error('重建掩码尺寸与原图不一致');
    const mask=new Uint8Array(width*height);let offset=0;for(let i=0;i<runs.length;i++){if(i%2)mask.fill(1,offset,offset+runs[i]);offset+=runs[i];}return {...m,mask};
  });
}
/** 最近两候选，取消时客户端保留检查点并 terminate Worker 立即打断同步拟合。 */
export class StructuredRefitSessions {
  private sessions=new Map<string,Session>();
  private replaySources=new Map<string,string>();
  constructor(private parallelFit?: ((source:import('./types').DrawingSource,tolerance:number,smoothing?:number,onContour?:()=>void)=>Promise<DrawingPart>) & Partial<Pick<PartFitter,'diagnostics'|'fitSources'>>, readonly stageCache=new StructuredStageCache(),private createPathOptimizer?:()=>import('./parallelOptimize').PathOptimizer){}
  private fitDiagnostics():ParallelFitDiagnostics{return this.parallelFit?.diagnostics??{mode:'serial'};}
  private geometryDetail(){const d=this.fitDiagnostics();return `几何拟合：CPU ${d.mode==='parallel'?d.threads??1:1} 线程${d.reason?`（并行回退：${d.reason}）`:''}`;}
  get retainedBytes(){return retainedBytes([...this.sessions.values()])+this.stageCache.bytes;}
  release(id:string){this.sessions.delete(id);}
  get size(){return this.sessions.size;}
  canRecover(candidate:StructuredCandidate){const source=this.replaySources.get(candidate.replay?.fingerprint??'');return !!source&&this.stageCache.has(source,candidate.textLayer?'pixels:'+candidate.replay?.fingerprint:'pixels');}
  has(id:string){return this.sessions.has(id);}
  checkpoint(id:string):RefitCheckpoint|undefined{const session=this.sessions.get(id);if(!session)return;const {distances:_,...checkpoint}=session;return checkpoint;}
  restore(id:string,checkpoint:RefitCheckpoint){this.remember(id,{...checkpoint,distances:new WeakMap()});}
  private remember(id:string,session:Session){this.sessions.delete(id);this.sessions.set(id,session);while(this.sessions.size>2)this.sessions.delete(this.sessions.keys().next().value!);}
  async run(id:string,input:StructuredRedrawInput,backend:RasterBackend,onProgress?:(p:StructuredProgress)=>void){
    let state!:SessionState;const result=await structuredRedraw(input,backend,onProgress,({sources,completions,sourceLabels,masks})=>state={sources,completions,sourceLabels,masks},this.parallelFit?async(sources,tolerance)=>{
      let completed=0;const total=sources.reduce((n,s)=>n+s.geometries.length+s.laceEntries.reduce((n,e)=>n+e.contours.length,0),0),tick=()=>onProgress?.({stage:'几何',completed:++completed,total,detail:this.geometryDetail()});
      onProgress?.({stage:'几何',completed,total,detail:this.geometryDetail()});
      if(this.parallelFit!.fitSources)return this.parallelFit!.fitSources(sources,tolerance,undefined,tick);
      const parts:DrawingPart[]=[];for(const source of sources)parts.push(source.geometries.length>=1?await this.parallelFit!(source,tolerance,undefined,tick):fitDrawing([source],tolerance,undefined,undefined,tick)[0]);return parts;
    }:undefined,this.stageCache,this.createPathOptimizer);
    Object.assign(result.timings,{parallelFit:this.fitDiagnostics()});
    // 草稿仍只支持现有三档；管线的连续容差可回传原始结果，不伪造可恢复草稿。
    if(![.5,1,1.5].includes(result.plan.options.tolerance)){this.stageCache.trimTo(STRUCTURED_STAGE_CACHE_BYTES-retainedBytes([...this.sessions.values()]));return result;}
    const compact=compactStructuredResult(result,result.plan.options.tolerance),fingerprint=await originalFingerprint(result),source=`${input.width}x${input.height}:${result.plan.sourceSha256}`;
    const pixelKey=input.text?'pixels:'+fingerprint:'pixels';
    if(!this.stageCache.has(source,pixelKey))this.stageCache.set(source,pixelKey,{width:input.width,height:input.height,rgba:input.rgba,...(input.text?{text:input.text}:{})});
    this.replaySources.delete(fingerprint);this.replaySources.set(fingerprint,source);while(this.replaySources.size>32)this.replaySources.delete(this.replaySources.keys().next().value!);
    this.remember(id,{state,result,fingerprint,fitted:new Map(),distances:new WeakMap(),verified:new Set([JSON.stringify(compact.parts.map(p=>[p.id,p.paths,p.paints]))])});
    this.stageCache.trimTo(STRUCTURED_STAGE_CACHE_BYTES-retainedBytes([...this.sessions.values()]));return result;
  }
  async refit(id:string,raw:StructuredCandidate,patch:PartAdjustments,backend:RasterBackend,onProgress?:(p:StructuredProgress)=>void,input?:StructuredRedrawInput,qualityParts?:string[]):Promise<RefitResult>{
    const start=performance.now(),candidate=validateStructured(raw);
    patch=validatePartAdjustments(patch,candidate.parts.map(p=>p.id));
    let session=this.sessions.get(id);
    if(!session){
      const source=this.replaySources.get(candidate.replay?.fingerprint??'');
      input??=source?this.stageCache.get<StructuredRedrawInput>(source,candidate.textLayer?'pixels:'+candidate.replay?.fingerprint:'pixels')?.value:undefined;
      if(!input)throw Error('结构化会话缓存缺失');
      await this.run(id,{...input,...(candidate.textLayer&&input.text?{text:{...input.text,layer:candidate.textLayer}}:{}),options:candidate.options,structureCorrections:candidate.corrections,masks:replayMasks(candidate,input.width,input.height)},backend,onProgress);
      session=this.sessions.get(id)!;
    }
    if(candidate.replay&&candidate.replay.fingerprint!==session.fingerprint){this.sessions.delete(id);throw Error('原候选逐字节核验失败：原图、选项、校对或拟合版本已变化，未替换候选');}
    this.remember(id,session);
    const {state,result}=session,adjustments={...candidate.adjustments,...patch},changed=Object.keys(patch);
    const jobs=[...Object.keys(candidate.adjustments??{}),...changed];
    const sourceId=(partId:string)=>result.plan.parts.find(p=>p.id===partId)?.sourcePartId??partId;
    const count=(partId:string)=>{const s=state.sources.find(s=>s.id===sourceId(partId))!;return s.geometries.length+s.laceEntries.reduce((n,e)=>n+e.contours.length,0)+state.completions.filter(c=>c.partId===sourceId(partId)).reduce((n,c)=>n+c.contours.length,0);};
    const total=[...jobs].reduce((n,id)=>n+count(id),0);let completed=0;
    const tick=(n=1)=>onProgress?.({stage:'几何',completed:completed+=n,total,detail:this.geometryDetail()});
    onProgress?.({stage:'几何',completed,total,detail:this.geometryDetail()});
    const distanceFor=(points:import("./types").Point[],side?:number)=>{let distance=session!.distances.get(points);if(!distance){distance=signedPolylineDistance(points,true,side);session!.distances.set(points,distance);}return distance;};
    const fitPart=async(partId:string,tolerance:number,smoothing:number)=>{
      const key=JSON.stringify([partId,tolerance,smoothing]);const existing=session!.fitted.get(key);if(existing){tick(count(partId));return existing;}
      const original=result.plan.parts.find(p=>p.id===partId)!,source=state.sources.find(p=>p.id===sourceId(partId))!;
      if(tolerance===candidate.options.tolerance&&smoothing===50){session!.fitted.set(key,original);tick(count(partId));return original;}
      const fitted=this.parallelFit&&source.geometries.length>=1?await this.parallelFit(source,tolerance,smoothing,()=>tick()):fitDrawing([source],tolerance,smoothing,distanceFor,()=>tick())[0],paths=new Map(fitted.paths.map(p=>[p.id,p]));
      for(const c of state.completions.filter(c=>c.partId===sourceId(partId))){
        const fits=c.contours.map(contour=>{const fit=fitPath(contour.points,true,{...contour.options,signedDistance:distanceFor(contour.points,contour.options.materialSide),sidePolicy:c.path.role.endsWith('face')?'face':'silhouette',tolerance,smoothing});tick();return fit;});
        paths.set(c.path.id,{...c.path,...compoundPath(fits,c.path)});
      }
      const part=normalizeProximityWinding({...original,paths:original.paths.map(p=>paths.get(p.id)??p)});
      for(const path of part.paths)for(const fit of path.subpaths??[path])if(fit.sidedDeviation){const side=fit.optimizer.sidePolicy==='face'?'outward':'inward';if(fit.sidedDeviation[side]>(fit.optimizer.limitedSide??.3)+1e-9)throw Error('局部拟合违反单侧黑线限制，已拒绝候选');}
      session!.fitted.set(key,part);if(session!.fitted.size>128)session!.fitted.delete(session!.fitted.keys().next().value!);return part;
    };
    // 回开已调整草稿先重建旧参数，并检查路径/绘制字节，不以重跑结果覆盖旧草稿。
    const render=(all:PartAdjustments)=>{
      const parts=result.plan.parts.map(p=>all[p.id]?session!.fitted.get(JSON.stringify([p.id,all[p.id].tolerance,all[p.id].smoothing]))!:p),plan={...result.plan,parts},svg=layeredSvg(plan);
      const view={...result,svg,plan,parts:result.parts.map(p=>({...p,anchors:parts.find(q=>q.id===p.id)!.paths.reduce((n,p)=>n+p.anchors.length,0)})),metrics:{...result.metrics,anchors:{...result.metrics.anchors,total:svgStructure(svg).anchors}}};
      return {view,compact:{parts:compactResultParts(view),metrics:{anchors:view.metrics.anchors.total}}};
    };
    const signature=JSON.stringify(candidate.parts.map(p=>[p.id,p.paths,p.paints]));
    for(const [id,a] of Object.entries(candidate.adjustments??{}))await fitPart(id,a.tolerance,a.smoothing);
    if(!session.verified.has(signature)){
      const old=applyManualEdits({...candidate,parts:render(candidate.adjustments??{}).compact.parts},candidate.manualEdits??{});
      if(JSON.stringify(old.parts.map(p=>[p.id,p.paths,p.paints]))!==signature)throw Error('原候选逐字节核验失败：重建路径与草稿不一致，未替换候选');
      session.verified.add(signature);
    }
    for(const partId of changed){const a=adjustments[partId];await fitPart(partId,a.tolerance,a.smoothing);}
    onProgress?.({stage:'输出',completed:0,total:1});
    const {view,compact:rawCompact}=render(adjustments);
    const overwritten=new Set(candidate.parts.filter(p=>changed.includes(p.id)).flatMap(p=>p.paths.map(p=>p.id))),manualEdits=Object.fromEntries(Object.entries(candidate.manualEdits??{}).filter(([id])=>!overwritten.has(id)));
    const compact=applyManualEdits({...candidate,parts:rawCompact.parts,metrics:{...candidate.metrics,anchors:rawCompact.metrics.anchors}},manualEdits);
    const pixels=await backend.renderToPixels(structuredSvg({...compact,textLayer:undefined,offsets:{}},result.plan.width,result.plan.height),result.plan.width,result.plan.height),refitMetrics={...candidate.refitMetrics};
    for(const partId of qualityParts??changed){const part=view.plan.parts.find(p=>p.id===partId)!,mask=state.masks.get(part.index)!,w=result.plan.width,h=result.plan.height,region=new Uint8Array(w*h);
      // 部件掩码外扩3px，核心分类仍读取完整源标签的八邻域，不把裁切边当核心。
      const [x0,y0,x1,y1]=part.sourcePartId?part.bbox:[0,0,w,h];
      for(let y=Math.max(0,Math.floor(y0));y<Math.min(h,Math.ceil(y1));y++)for(let x=Math.max(0,Math.floor(x0));x<Math.min(w,Math.ceil(x1));x++)if(mask[y*w+x])for(let yy=Math.max(0,y-3);yy<=Math.min(h-1,y+3);yy++)for(let xx=Math.max(0,x-3);xx<=Math.min(w-1,x+3);xx++)region[yy*w+xx]=1;
      const core=coreBlackMetrics(state.sourceLabels,pixels.rgba,result.plan.palette,result.plan.black,w,h,region);
      refitMetrics[partId]={maxDeviation:Math.max(0,...part.paths.map(p=>p.deviation.max)),coreMissing:core.coreMissingBlackPixels,coreExtra:core.coreExtraBlackPixels,coreBlackPixels:core.coreBlackPixels,coreColorPixels:core.coreColorPixels};
    }
    const checked=await checkCore(state.sourceLabels,pixels.rgba,result.plan.palette,result.plan.black,result.plan.width,result.plan.height,candidate.options.computeDevice),core=checked.metrics;
    onProgress?.({stage:'输出',completed:0,total:1,detail:`${computeDetail(checked.report)} · ${this.geometryDetail()}`});
    for(const [id,a] of Object.entries(adjustments))if(a.tolerance===candidate.options.tolerance&&a.smoothing===50)delete adjustments[id];
    const next=validateStructured({...candidate,compute:checked.report,...(candidate.manualEdits?{manualEdits}:{}),adjustments,refitMetrics,parts:candidate.parts.map(p=>({...p,paths:compact.parts.find(q=>q.id===p.id)!.paths,paints:compact.parts.find(q=>q.id===p.id)!.paints,anchors:compact.parts.find(q=>q.id===p.id)!.anchors})),metrics:{...candidate.metrics,anchors:compact.metrics.anchors,coreMissing:core.coreMissingBlackPixels,coreExtra:core.coreExtraBlackPixels,coreBlackPixels:core.coreBlackPixels,coreColorPixels:core.coreColorPixels}});
    session.verified.add(JSON.stringify(next.parts.map(p=>[p.id,p.paths,p.paints])));if(session.verified.size>64)session.verified.delete(session.verified.values().next().value!);
    onProgress?.({stage:'输出',completed:changed.length+1,total:changed.length+1});
    this.stageCache.trimTo(STRUCTURED_STAGE_CACHE_BYTES-retainedBytes([...this.sessions.values()]));
    return {candidate:next,svg:structuredSvg(next,result.plan.width,result.plan.height),parts:next.parts.filter(p=>changed.includes(p.id)),elapsedMs:performance.now()-start,notes:{parallelFit:this.fitDiagnostics()}};
  }
}
