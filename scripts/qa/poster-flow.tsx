import {useEffect,useState} from 'react';
import {createRoot} from 'react-dom/client';
import type {PosterJob} from '../../src/core/types';
import {PosterRebuildPanel} from '../../src/modules/canvas/PosterRebuildPanel';
import {useComfy} from '../../src/core/stores/comfyStore';
import '../../src/styles/theme.css';
import '../../src/styles/base.css';
import '../../src/modules/canvas/canvas.css';

if(location.hostname!=='[::1]')throw Error('仅允许独立验收来源');
// 使用与面板相同的模块实例，避免热更新后的无时间戳动态导入创建第二份store。
(window as any).__posterFlowQA={useComfy};
document.documentElement.dataset.theme='light';
function App(){
 const [job,setJob]=useState<PosterJob>();
 useEffect(()=>{void fetch('/docs/qa/poster-rebuild/artifacts/fixture.json').then(response=>response.json()).then((source:PosterJob)=>{
  const variant=new URLSearchParams(location.search).get('case')??'empty';
  const plan:NonNullable<PosterJob['plan']>=[{id:'custom-product',name:'手工产品 A',role:'subject',description:'保留已有手工主体计划。',box:[.15,.2,.45,.55]},{id:'custom-background',name:'自定义背景',role:'background',description:'保留原场景，去除主体后补齐背景。',box:[0,0,1,1]}];
  const failed=variant.startsWith('failed');
  setJob({...source,id:`poster-flow-fixture-${variant}`,sourceNodeId:'fixture',sourceSrc:'/docs/qa/poster-rebuild/vision-five-20260926/35/original-preview.jpg',stage:failed?'failed':'draft',splitEngine:'sam2',layers:[],texts:variant==='with-text'?source.texts.map(t=>({...t,confirmed:true})):[],plan:variant.endsWith('existing')?plan:undefined,recognition:failed?{fingerprint:'failed-fixture',candidates:[{key:'fixture-vision',label:'失败视觉模型',error:'示例：视觉识别失败，没有有效计划'}],notes:['本轮没有有效规划，原计划保留；可调整模型后重试']}:undefined,recognitionReviewed:undefined,separationReviewRequired:true});
 });},[]);
 return job?<PosterRebuildPanel nodeId="fixture" fixture={{job,fonts:[]}} onClose={()=>{}}/>:<p>正在准备夹具…</p>;
}
const root=createRoot(document.getElementById('root')!);root.render(<App/>);import.meta.hot?.dispose(()=>root.unmount());
