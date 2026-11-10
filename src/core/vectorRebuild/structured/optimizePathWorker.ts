/** 不读源像素或 store；每批路径运行同一个串行候选函数。 */
import { optimizePathBatch, type PathOptimizationBatch } from './parallelOptimize';
import type { DrawingPath } from './types';
const scope=globalThis as unknown as {onmessage:((e:MessageEvent<{paths:DrawingPath[];tolerance:number}>)=>void)|null;postMessage(value:PathOptimizationBatch|{error:string}):void};
scope.onmessage=({data})=>{
  try{scope.postMessage(optimizePathBatch(data.paths,data.tolerance));}
  catch(error){scope.postMessage({error:error instanceof Error?error.message:'结构优化候选计算失败'});}
};
