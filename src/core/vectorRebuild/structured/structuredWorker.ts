import type { WorkerRequest, WorkerResponse } from './types';
import { createOffscreenRasterBackend } from './backend';
import { structuredRedraw } from './pipeline';

// 每个调用独占一个 Worker；主线程 terminate 即取消全部同步计算与迟到结果。
const scope = globalThis as unknown as { onmessage: ((e: MessageEvent<WorkerRequest>) => void) | null; postMessage(message: WorkerResponse): void };
scope.onmessage = async ({data}) => {
  try {
    if (data.type !== 'run') throw Error('结构化重绘消息无效');
    const result=await structuredRedraw(data.input,createOffscreenRasterBackend(),progress=>scope.postMessage({type:'progress',progress}));
    scope.postMessage({type:'result',result});
  } catch (error) {
    const detail=error instanceof Error&&/[\u3400-\u9fff]/.test(error.message)?error.message:'请检查输入像素与浏览器离屏画布支持';
    scope.postMessage({type:'error',error:`结构化重绘失败：${detail}`});
  }
};
