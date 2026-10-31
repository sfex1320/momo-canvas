import {createRoot} from 'react-dom/client';
import {ReactFlowProvider,useReactFlow,useUpdateNodeInternals} from '@xyflow/react';
import {useEffect} from 'react';
import {SmartCanvas} from '../../src/modules/canvas/SmartCanvas';
import {useBoard} from '../../src/core/stores/boardStore';
import {useUi} from '../../src/core/stores/uiStore';
import {useSettings} from '../../src/core/stores/settingsStore';
import '../../src/styles/theme.css';
import '../../src/styles/base.css';
if(location.hostname!=='[::1]')throw Error('只允许隔离测试来源');
document.documentElement.dataset.theme='dark';
const picture=(w:number,h:number,color:string)=>'data:image/svg+xml,'+encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="${color}"/><circle cx="50%" cy="40%" r="20%" fill="#d9e6f2"/></svg>`);
const realPictures=new URLSearchParams(location.search).has('real');
const seed=()=>[
 {id:'a',type:'image',position:{x:90,y:120},selected:true,measured:{width:420,height:238},data:{src:realPictures?'/work/agent-runs/20261031-interaction-native/fixtures/真实生成参考.png':picture(1670,942,'#647c91'),name:'真实生成参考',status:'done'}},
 {id:'b',type:'image',position:{x:560,y:120},selected:true,measured:{width:400,height:480},data:{src:realPictures?'/work/agent-runs/20261031-interaction-native/fixtures/透明花瓶.png':picture(1145,1374,'#b0a695'),name:'透明花瓶',status:'done'}},
 {id:'c',type:'image',position:{x:1060,y:180},selected:false,measured:{width:320,height:200},data:{src:picture(800,500,'#376cf0'),name:'单独图片',status:'done'}}
] as any[];
const reset=()=>useBoard.setState({loaded:false,activeId:'qa-group',boards:{'qa-group':{meta:{id:'qa-group',name:'分组隔离验收',updatedAt:0,createdAt:0,viewport:{x:0,y:0,zoom:0.75}},nodes:[],edges:[]}},order:['qa-group'],nodes:seed(),edges:[],canUndo:false,canRedo:false});
reset();useUi.setState({agentOpen:false,galleryOpen:false,zen:true});useSettings.setState(s=>({settings:{...s.settings,shortcuts:[]}}));
(window as any).__groupQA={reset,board:useBoard,theme:(theme:string)=>document.documentElement.dataset.theme=theme,state:()=>useBoard.getState().nodes,group:()=>{useBoard.getState().groupSelected();return useBoard.getState().nodes.find(n=>n.type==='group')?.id},baseline:()=>{
 reset();const s=useBoard.getState();s.groupSelected();let nodes=useBoard.getState().nodes;const g=nodes.find(n=>n.type==='group')!,m=nodes.filter(n=>n.parentId===g.id);const autoSideBySide=m[0].position.x!==m[1].position.x;
 useBoard.setState({nodes:nodes.map(n=>n.id===g.id?{...n,style:{width:1800,height:1700}}:n)});
 (useBoard.getState().fitGroupToMembers as any)(g.id,{shrink:true,recordUndo:true});const after=useBoard.getState().nodes.find(n=>n.id===g.id)!;
 return {autoSideBySide,autoPositions:m.map(n=>n.position),fitShrinks:Number(after.style?.width)<1800&&Number(after.style?.height)<1700,hasLayoutApi:typeof(useBoard.getState() as any).setGroupLayout==='function',hasAttachApi:typeof(useBoard.getState() as any).addNodesToGroup==='function'};
}};
function QaHelpers(){const flow=useReactFlow(),measure=useUpdateNodeInternals();useEffect(()=>{Object.assign((window as any).__groupQA,{measure:()=>measure(useBoard.getState().nodes.map(n=>n.id)),fit:()=>flow.fitView({padding:0.18}),focusGroup:(id:string)=>{const n=useBoard.getState().nodes.find(n=>n.id===id);return n&&flow.setViewport({x:90-n.position.x,y:115-n.position.y,zoom:1})}})},[flow,measure]);return null}
const root=createRoot(document.getElementById('root')!);root.render(<ReactFlowProvider><QaHelpers/><SmartCanvas/></ReactFlowProvider>);import.meta.hot?.dispose(()=>root.unmount());
