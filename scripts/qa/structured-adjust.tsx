/** 真实组件、真实 Worker 与真实画布事务；仅宿主采用浏览器本地存储。 */
import React from 'react';
import {createRoot} from 'react-dom/client';
import {VectorRebuildEditor} from '../../src/modules/canvas/VectorRebuildPanel';
import {useBoard} from '../../src/core/stores/boardStore';
import {openVectorRebuild,saveVectorRebuild,runVectorRebuild} from '../../src/core/vectorRebuild';
import {startStructuredRedraw,startRefitParts,releaseStructuredSession} from '../../src/core/vectorRebuild/structured/client';
import {compactStructuredResult} from '../../src/core/vectorRebuild/structuredCandidate';
import {createReplay} from '../../src/core/vectorRebuild/structured/refit';
import {createOffscreenRasterBackend} from '../../src/core/vectorRebuild/structured/backend';
import '../../src/styles/theme.css';
import '../../src/styles/base.css';
import '../../src/modules/canvas/canvas.css';
// 只在此 QA 页面拦截真实 Worker 的调节结果；生产入口不导入此模块。
const NativeWorker=window.Worker;
let held=false;
const deliveries:Array<()=>void>=[];
window.Worker=class extends NativeWorker{
  constructor(url: string|URL,options?:WorkerOptions){
    super(url,options);
    this.addEventListener('message',event=>{
      if(!held||event.data?.type!=='refitResult')return;
      event.stopImmediatePropagation();
      const receiver=this.onmessage;
      deliveries.push(()=>receiver?.call(this,event));
    });
  }
};
const gate={hold:()=>{held=true;},waiting:()=>deliveries.length,release:()=>{held=false;deliveries.splice(0).forEach(deliver=>deliver());}};
const boardId='structured-adjust-isolated',src='/work/build-cache/vector-samples/duck-192.png';
const node={id:'adjust-source',type:'image',position:{x:0,y:0},data:{src,status:'done',rev:0,name:'调节小黄鸭'}} as any;
useBoard.setState({activeId:boardId,loaded:true,boards:{[boardId]:{meta:{id:boardId,name:'调节 QA',updatedAt:0},nodes:[node],edges:[]}},nodes:[node],edges:[]});
const root=createRoot(document.getElementById('root')!);let mounts=0;
const mount=()=>root.render(<VectorRebuildEditor key={++mounts} nodeId={node.id} partMasks={[]}/>);
const get=()=>{const d=useBoard.getState().nodes.find(n=>n.id===node.id)!.data.vectorRebuild!;return d;};
const prepare=async()=>{let d=await openVectorRebuild(node.id);d=saveVectorRebuild({...d,config:{...d.config,engine:'structured-redraw',tolerance:1}});const r=await runVectorRebuild(d,()=>{},undefined,[]);if(r.execution!=='done')throw Error(r.error);mount();return r;};
const benchmark=async(path:string)=>{
  const backend=createOffscreenRasterBackend(),bytes=new Uint8Array(await fetch(path).then(r=>r.arrayBuffer())),input={...await backend.decode(bytes),masks:[]},id='adjust-cancel-bench',stages:any[]=[];
  let t=performance.now();const result=await startStructuredRedraw(input,{candidateId:id}).promise,initialMs=performance.now()-t;
  const candidate=compactStructuredResult(result,1);candidate.replay=await createReplay(result);
  const patch={[candidate.parts[0].id]:{tolerance:2.19,smoothing:73}},controller=new AbortController();let abortAt=0;
  t=performance.now();let canceled=false;
  try{await startRefitParts(id,candidate,patch,{signal:controller.signal,recover:async()=>{throw Error('热会话不应读原图');},onProgress:p=>{if(p.stage==='几何'&&p.completed>=1&&!controller.signal.aborted){abortAt=performance.now();controller.abort();}}}).promise;}catch(e){if((e as Error).name!=='AbortError')throw e;canceled=true;}
  const stopMs=performance.now()-abortAt;
  t=performance.now();let recoverCalls=0;
  const next=await startRefitParts(id,candidate,patch,{recover:async()=>{recoverCalls++;return input;},onProgress:p=>stages.push(p)}).promise;
  const restoredMs=performance.now()-t;releaseStructuredSession(id);
  return{width:input.width,height:input.height,initialMs,stopMs,canceled,restoredMs,recoverCalls,stages,parts:candidate.parts.length,paths:candidate.parts[0].paths.length,anchorsBefore:candidate.metrics.anchors,anchorsAfter:next.candidate.metrics.anchors};
};
const smart=async()=>{root.render(null);const d=get(),c=d.candidates[0];saveVectorRebuild({...d,candidates:[{...c,engine:'smart-vector',structured:undefined}],config:{...d.config,engine:'smart-vector'}});mount();};
const legacy=async(engine:'inkvec-constrained'|'inkvec-quality')=>{
  root.render(null);const d=get(),c=d.candidates[0];
  saveVectorRebuild({...d,config:{...d.config,engine,tolerance:2},candidates:[{...c,engine,structured:undefined,engineVersion:'历史冻结版本',parameters:{...d.config,engine},document:{generation:1}}],selectedCandidateId:c.id});
  mount();return openVectorRebuild(node.id);
};
Object.assign(window,{structuredAdjustQA:{prepare,get,mount,benchmark,smart,legacy,board:useBoard,gate}});
await prepare();Object.assign(window,{structuredAdjustReady:true});
