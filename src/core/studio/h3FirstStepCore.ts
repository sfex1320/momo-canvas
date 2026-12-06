/** 第一阶段的可测试编排。每段独立落定，一次修正上限，不提交视频生成任务。 */
export type FirstStepIssue = {validatorId:string;ruleId:string;severity:'error'|'warning';message:string;line?:number;section?:string;autoFixable:boolean};
export type FirstStepSegment = {id:string;summary:string;locked?:boolean;promptFinalOverride?:string;locks?:{structure?:boolean;executionEn?:boolean;reviewZh?:boolean}};
export type FirstStepResult = {segmentId:string;issues:FirstStepIssue[];corrected:boolean;skipped?:boolean;error?:string};
export type FirstStepProgress = {stage:'write'|'review'|'validate'|'correct';segmentId:string;done:number;total:number};
export type FirstStepReport = {ok:number;failed:number;skipped:number;cancelled:boolean;segments:FirstStepResult[]};
export type FirstStepDeps<T extends FirstStepSegment> = {
  getSegment:(id:string)=>T|undefined;
  write:(segment:T,signal?:AbortSignal)=>Promise<T>;
  review:(segment:T,signal?:AbortSignal)=>Promise<T>;
  validate:(segment:T)=>FirstStepIssue[]|Promise<FirstStepIssue[]>;
  correct:(segment:T,issues:FirstStepIssue[],signal?:AbortSignal)=>Promise<T>;
  saveResult?:(result:FirstStepResult)=>void;
};
export function isFirstStepLocked(s:FirstStepSegment):boolean{return !!((s.locks?.structure??s.locked)||s.locks?.executionEn||s.locks?.reviewZh||s.promptFinalOverride);}
export async function runH3FirstStepCore<T extends FirstStepSegment>(ids:string[],deps:FirstStepDeps<T>,opts:{signal?:AbortSignal;onProgress?:(p:FirstStepProgress)=>void}={}):Promise<FirstStepReport>{
  const report:FirstStepReport={ok:0,failed:0,skipped:0,cancelled:false,segments:[]};
  for(const [index,id] of [...new Set(ids)].entries()){
    if(opts.signal?.aborted){report.cancelled=true;break;}
    let segment=deps.getSegment(id);
    if(!segment||isFirstStepLocked(segment)){report.skipped++;report.segments.push({segmentId:id,issues:[],corrected:false,skipped:true});continue;}
    let corrected=false;
    const progress=(stage:FirstStepProgress['stage'])=>{opts.signal?.throwIfAborted();opts.onProgress?.({stage,segmentId:id,done:index,total:ids.length});};
    try{
      progress('write');segment=await deps.write(segment,opts.signal);opts.signal?.throwIfAborted();
      const current=deps.getSegment(id);if(!current||isFirstStepLocked(current))throw Error('片段已锁定或移除，停止后续写作');
      progress('review');segment=await deps.review(segment,opts.signal);opts.signal?.throwIfAborted();
      progress('validate');let issues=await deps.validate(segment);opts.signal?.throwIfAborted();
      const errors=issues.filter(p=>p.severity==='error');
      if(errors.some(p=>p.autoFixable)){
        progress('correct');corrected=true;segment=await deps.correct(segment,errors,opts.signal);opts.signal?.throwIfAborted();
        progress('review');segment=await deps.review(segment,opts.signal);opts.signal?.throwIfAborted();
        progress('validate');issues=await deps.validate(segment);opts.signal?.throwIfAborted();
      }
      const result={segmentId:id,issues,corrected};report.segments.push(result);deps.saveResult?.(result);
      if(issues.some(p=>p.severity==='error'))report.failed++;else report.ok++;
    }catch(e){
      if(opts.signal?.aborted){report.cancelled=true;break;}
      const result={segmentId:id,issues:[],corrected,error:e instanceof Error?e.message:String(e)};report.segments.push(result);deps.saveResult?.(result);report.failed++;
    }
  }
  return report;
}
