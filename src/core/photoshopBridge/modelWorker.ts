/** 专用模型调度只接既有费用预览对象；没有预览/未知提交不调用生成器。 */
export type ModelEntry = {job:{jobId:string;status:string;execution?:{executionKind?:string;canvas:{taskId:string;boardId:string;sourceNodeId:string;outputNodeId:string};review?:{reviewId:string};cancellationRequested?:boolean}};request:unknown;reviewRequested:boolean;confirmedReview:string|null};
export interface ModelWorkerPort<P> {
  entries():Promise<ModelEntry[]>; ready(value:boolean,capabilities?:string[]):Promise<void>; available():boolean;capabilities?():string[];
  prepare(entry:ModelEntry):Promise<{execution:NonNullable<ModelEntry['job']['execution']>;preview:P}>;
  update(jobId:string,update:Record<string,unknown>):Promise<unknown>;
  run(entry:ModelEntry,preview:P,beforeSubmit:()=>Promise<void>):Promise<{status:'done'|'failed'|'unknown'|'blocked';bytes?:Uint8Array}>;
  publish(jobId:string,bytes:Uint8Array):Promise<unknown>;
  abort(outputNodeId:string):void;
}
export function createPhotoshopModelWorker<P>(port:ModelWorkerPort<P>) {
  const safeCodes=new Set(['MODEL_TASK_UNAVAILABLE','MODEL_REQUEST_INVALID','MODEL_INPUT_MISSING','MODEL_BOARD_CHANGED','MODEL_SOURCE_NODE_MISMATCH','MODEL_INPUT_ASSET_MISSING','MODEL_SOURCE_NODE_MISSING','MODEL_INPUT_DIGEST_CHANGED','MODEL_SOURCE_CHANGED','MODEL_PLAN_RESTORE_REQUIRED','MODEL_PLAN_CONFLICT','MODEL_FROZEN_PARAMETERS_CHANGED','MODEL_REVIEW_REQUIRES_ONE_STEP','MODEL_REFERENCE_INVALID','MODEL_REFERENCE_MISSING','MODEL_REFERENCE_DIGEST_CHANGED']);
  const invalidResultCodes=new Set(['MODEL_MASK_DIMENSIONS_INVALID','MODEL_MASK_NOT_GRAYSCALE','MODEL_MASK_DEGENERATE','MODEL_OUTPUT_DIMENSIONS_INVALID']);
  const reviews=new Map<string,P>(),flights=new Map<string,Promise<void>>(),contexts=new Map<string,ModelEntry>(),aborted=new Set<string>();let poll:Promise<void>|undefined,closed=false;
  async function finish(entry:ModelEntry,status:'failed'|'unknown',error:string){await port.update(entry.job.jobId,{action:'finish',status,error});}
  async function start(entry:ModelEntry){
    const id=entry.job.jobId,reviewId=entry.confirmedReview,preview=reviewId?reviews.get(reviewId):undefined;
    if(!reviewId||!preview){await finish(entry,'unknown','MODEL_REVIEW_EXPIRED');return;}
    reviews.delete(reviewId);let submitted=false;
    try{
      const result=await port.run(entry,preview,async()=>{if(closed)throw Error('MODEL_WORKER_STOPPED');await port.update(id,{action:'submitted',reviewId});submitted=true;});
      if(result.status==='done'&&result.bytes?.length)await port.publish(id,result.bytes);
      else await finish(entry,result.status==='unknown'||(submitted&&result.status==='blocked')?'unknown':'failed',result.status==='unknown'?'MODEL_REMOTE_RESULT_UNKNOWN':'MODEL_EXECUTION_BLOCKED');
    }catch(error){const known=error instanceof Error&&invalidResultCodes.has(error.message);await finish(entry,known?'failed':submitted?'unknown':'failed',known?(error as Error).message:submitted?'MODEL_REMOTE_RESULT_UNKNOWN':'MODEL_CONFIRM_BLOCKED');}
  }
  function launch(entry:ModelEntry,fn:()=>Promise<void>){
    const id=entry.job.jobId;if(flights.has(id))return;
    contexts.set(id,entry);const task=Promise.resolve().then(fn).catch(()=>{}).finally(()=>{flights.delete(id);contexts.delete(id);aborted.delete(id);});flights.set(id,task);
  }
  return {
    tick():Promise<void>{
      if(closed)return Promise.resolve();
      if(poll)return poll;
      poll=(async()=>{
        const available=port.available();await port.ready(available,available?port.capabilities?.():[]);
        for(const entry of await port.entries()){
          const id=entry.job.jobId;
          if(flights.has(id)){
            if((entry.job.execution?.cancellationRequested||entry.job.status==='cancelled')&&!aborted.has(id)){const output=entry.job.execution?.canvas.outputNodeId;if(output){port.abort(output);aborted.add(id);}}
            continue;
          }
          if(!available)continue;
          if(entry.job.status==='created'&&entry.reviewRequested)launch(entry,async()=>{
            try{const prepared=await port.prepare(entry),reviewId=prepared.execution.review?.reviewId;if(!reviewId||closed)throw Error('MODEL_REVIEW_MISSING');await port.update(id,{action:'review',execution:prepared.execution});reviews.set(reviewId,prepared.preview);}
            catch(error){await finish(entry,'failed',error instanceof Error&&safeCodes.has(error.message)?error.message:'MODEL_PREVIEW_BLOCKED');}
          });
          else if(entry.job.status==='queued')launch(entry,()=>start(entry));
        }
        // 收费生成在 flights 内；轮询/取消不等待模型结束。
      })().finally(()=>{poll=undefined;});return poll;
    },
    async settled(){await poll;while(flights.size)await Promise.all([...flights.values()]);},
    async close(){closed=true;reviews.clear();for(const e of contexts.values()){const output=e.job.execution?.canvas.outputNodeId;if(output&&!aborted.has(e.job.jobId)){port.abort(output);aborted.add(e.job.jobId);}}await port.ready(false);await poll;while(flights.size)await Promise.all([...flights.values()]);},
  };
}
