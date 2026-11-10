import type { WorkerRequest, WorkerResponse } from './types';
import { createOffscreenRasterBackend } from './backend';
import { StructuredRefitSessions } from './refit';
import { createParallelPartFitter } from './parallelFit';
import { createParallelPathOptimizer } from './parallelOptimize';

// 会话保留原始中间态；主线程terminate会回收本Worker及轮廓子线程，取消同步计算与迟到结果。
type Request=WorkerRequest|{type:'release';candidateId:string};
type Response=WorkerResponse&{retainedBytes?:number};
const scope = globalThis as unknown as { onmessage: ((e: MessageEvent<Request>) => void) | null; postMessage(message: Response): void };
const sessions=new StructuredRefitSessions(createParallelPartFitter(),undefined,createParallelPathOptimizer),backend=createOffscreenRasterBackend();
scope.onmessage = async ({data}) => {
  try {
    const progress=(progress:import('./types').StructuredProgress)=>scope.postMessage({type:'progress',progress});
    if(data.type==='release'){sessions.release(data.candidateId);return;}
    if(data.type==='run'){const id=data.candidateId??'current',result=await sessions.run(id,data.input,backend,progress);scope.postMessage({type:'result',result,checkpoint:sessions.checkpoint(id),retainedBytes:sessions.retainedBytes});}
    else if(data.type==='refitParts'){
      if(data.checkpoint&&!sessions.has(data.candidateId))sessions.restore(data.candidateId,data.checkpoint);
      if(!sessions.has(data.candidateId)&&!data.input&&!sessions.canRecover(data.candidate)){scope.postMessage({type:'cacheMiss'});return;}
      const result=await sessions.refit(data.candidateId,data.candidate,data.adjustments,backend,progress,data.input,data.qualityParts);
      scope.postMessage({type:'refitResult',result,checkpoint:sessions.checkpoint(data.candidateId),retainedBytes:sessions.retainedBytes});
    }else throw Error('结构化重绘消息无效');
  } catch (error) {
    const detail=error instanceof Error&&/[\u3400-\u9fff]/.test(error.message)?error.message:'请检查输入像素与浏览器离屏画布支持';
    scope.postMessage({type:'error',error:`结构化重绘失败：${detail}`});
  }
};
