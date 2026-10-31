import { renderDecoded } from './renderIO';
import type { SceneCompositeData } from '../types';
const scope=globalThis as unknown as {onmessage:((e:MessageEvent<{data:SceneCompositeData;maxEdge?:number}>)=>void)|null;postMessage:(value:unknown)=>void};
scope.onmessage=async e=>{try{scope.postMessage({ok:true,...await renderDecoded(e.data.data,{maxEdge:e.data.maxEdge})});}catch(error){scope.postMessage({ok:false,error:error instanceof Error?error.message:'合成失败'});}};
