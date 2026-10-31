import {useState} from 'react';
import {createRoot} from 'react-dom/client';
import {ReactFlowProvider} from '@xyflow/react';
import {PosterRebuildPanel} from '../../src/modules/canvas/PosterRebuildPanel';
import {NodeShell} from '../../src/modules/canvas/NodeShell';
import {PromptNode} from '../../src/modules/canvas/nodes/PromptNode';
import {ParamField} from '../../src/modules/comfy/ComfyParamField';
import {useBoard} from '../../src/core/stores/boardStore';
import '../../src/styles/theme.css';
import '../../src/styles/base.css';
import '../../src/modules/canvas/canvas.css';

if(location.hostname!=='127.0.0.1')throw Error('仅允许独立验收来源');
const image='data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="1696" height="2528"><rect width="1696" height="2528" fill="#37212e"/><text x="160" y="500" font-size="160" fill="#eee">山河同月</text></svg>');
const initial=[{id:'poster',type:'comfy',position:{x:0,y:0},data:{results:[],status:'running',picked:5}},{id:'prompt',type:'prompt',position:{x:0,y:0},data:{text:'主标题：山河同月\n副标题：月光所至，皆是故乡',status:'idle'}},{id:'error',type:'comfy',position:{x:0,y:0},data:{results:[image],picked:0,status:'error',error:'请求失败，请检查模型后重试'}}];
// 内存替身保留真实组件订阅；验收不写入用户画布或设置。
useBoard.setState({activeId:'feedback-fixture',nodes:initial as never,edges:[],updateData:(id,patch)=>useBoard.setState(state=>({nodes:state.nodes.map(n=>n.id===id?{...n,data:{...n.data,...patch}}:n)}))});
const state={calls:[] as Array<{src:string;signal?:AbortSignal;resolve:(job:unknown)=>void}>,fonts:0,mode:''};
(window as any).__feedback={state,image,snapshot:()=>{const d=useBoard.getState().nodes.find(n=>n.id==='error')!.data;return {status:d.status,error:d.error,images:(d.results as string[]).length};},change:(id:string,data:unknown)=>useBoard.setState(s=>({nodes:s.nodes.map(n=>n.id===id?{...n,data:{...n.data,...data as object}}:n)})),resolve:(index:number)=>{const request=state.calls[index];request.resolve({schemaVersion:1,id:`poster-job-${index}`,boardId:'feedback-fixture',sourceNodeId:'poster',sourceHash:`image-${index}`,sourceSrc:request.src,inputRevision:0,revision:0,stage:'draft',sourceSize:{width:1696,height:2528},outputSize:{width:1696,height:2528},layers:[],texts:[],issues:[],completedStages:{},splitEngine:'sam2',separationReviewRequired:true});}};
function App(){
 const [mode,setMode]=useState('poster');
 const error=useBoard(s=>s.nodes.find(n=>n.id==='error')!);
 const prompt=useBoard(s=>s.nodes.find(n=>n.id==='prompt')!);
 (window as any).__feedback.setMode=setMode;
 state.mode=mode;
 return <ReactFlowProvider>{mode==='poster'?<PosterRebuildPanel nodeId="poster" onClose={()=>setMode('closed')}/>:mode==='nodes'?<main style={{display:'flex',gap:40,padding:60,alignItems:'flex-start',flexWrap:'wrap'}}>
  <div data-case="media"><NodeShell id="error" title="工作流" icon={null} status={error.data.status as never} error={error.data.error as string} media width={340} selected={false}><div style={{height:410,background:'var(--panel-solid)'}}/></NodeShell></div>
  <div data-case="prompt"><PromptNode {...{id:'prompt',data:prompt.data,selected:false} as never}/></div>
  <div className="comfy-config-panel" style={{width:330}}><ParamField p={{key:'13.prompt',nodeId:'13',input:'prompt',label:'提示词',kind:'text',value:'原生工作流提示词'}} value={'原生工作流提示词'} onChange={()=>{}}/></div>
 </main>:<p data-closed>已关闭</p>}</ReactFlowProvider>;
}
document.documentElement.dataset.theme='light';
const root=createRoot(document.getElementById('root')!);root.render(<App/>);
