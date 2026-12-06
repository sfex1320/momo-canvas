/** 隔离挂载真实模板、拆分与图片组；生图结果仅由合成夹具提供。 */
import {useState} from 'react';
import {createRoot} from 'react-dom/client';
import {ReactFlow,ReactFlowProvider} from '@xyflow/react';
import {NodeEditMenu} from '../../src/modules/canvas/NodeEditMenu';
import {GroupNode} from '../../src/modules/canvas/nodes/GroupNode';
import {ImageNode} from '../../src/modules/canvas/nodes/ImageNode';
import {useBoard} from '../../src/core/stores/boardStore';
import {useUi} from '../../src/core/stores/uiStore';
import {useSettings} from '../../src/core/stores/settingsStore';
import type {AppNode,ProviderCard} from '../../src/core/types';
import '../../src/styles/theme.css';
import '../../src/styles/base.css';
import '../../src/modules/canvas/canvas.css';
import '@xyflow/react/dist/style.css';

const COLORS=['#bd3d48','#d57f31','#6752b9','#3a7bbb','#b4458f','#8d5937','#335f7b','#bd6455','#4d558f'];
function sheet(empty=false){
  const canvas=document.createElement('canvas');canvas.width=canvas.height=480;
  const ctx=canvas.getContext('2d')!;
  for(let index=0;index<9;index++){
    if(empty&&index===2)continue;
    const x=index%3*160,y=Math.floor(index/3)*160;
    ctx.fillStyle=COLORS[index];ctx.fillRect(x+52,y+46,56,68);
    ctx.fillStyle='#f4ddc4';ctx.fillRect(x+68,y+54,24,24);
    ctx.fillStyle='#302528';ctx.fillRect(x+72,y+61,3,3);ctx.fillRect(x+85,y+61,3,3);
    ctx.fillRect(x+76,y+70,8,3);
  }
  return canvas.toDataURL('image/png');
}
function photo(green=false){
  const canvas=document.createElement('canvas');canvas.width=canvas.height=240;
  const ctx=canvas.getContext('2d')!;ctx.fillStyle=green?'#19c43c':'#edcdb5';ctx.fillRect(0,0,240,240);
  ctx.fillStyle='#4b425c';ctx.fillRect(70,115,100,125);ctx.fillStyle='#e6b795';ctx.beginPath();ctx.arc(120,80,46,0,Math.PI*2);ctx.fill();
  return canvas.toDataURL('image/png');
}
const provider:ProviderCard={id:'qa',name:'本地测试服务',baseUrl:'https://offline.invalid',apiKey:'offline',enabled:true,models:{image:{protocol:'openai',models:['gpt-image-2.6-flare','gpt-image-1']}}};
useSettings.setState(s=>({settings:{...s.settings,theme:'light',codexChatEnabled:false,codexImageEnabled:false,models:{providers:[provider],defaults:{image:'qa::gpt-image-2.6-flare'}}}}));
let show:(id:string)=>void=()=>{};
let seeded=0;
function seed(green=false){
  const src=photo(green),id='sticker-source';
  useUi.getState().closeMediaEdit();
  const nodes:AppNode[]=[{id,type:'image',position:{x:0,y:0},data:{src,name:'参考形象',status:'done'},measured:{width:320,height:320}}];
  const activeId='sticker-ui-'+(++seeded);
  useBoard.setState({activeId,nodes,edges:[],boards:{[activeId]:{nodes,edges:[],meta:{id:activeId,name:'表情包测试',createdAt:Date.now(),updatedAt:Date.now()}} as any},order:[activeId],archived:{},loaded:true} as any);
  show(id);return id;
}
seed();
(window as any).stickerUi={
  theme:(theme:string)=>{document.documentElement.dataset.theme=theme;},
  model:(model:string)=>useSettings.setState(s=>({settings:{...s.settings,models:{...s.settings.models,defaults:{...s.settings.models.defaults,image:'qa::'+model}}}})),
  seed:(green=false)=>seed(green),
  openTemplates:()=>useUi.setState({nodeEditNavigation:{nodeId:'sticker-source',view:'gridAI'}}),
  snapshot:()=>{const s=useBoard.getState();return {activeId:s.activeId,nodes:s.nodes.map(n=>({id:n.id,type:n.type,parentId:n.parentId,position:n.position,data:n.data})),edges:s.edges};},
  showGeneration:(empty=false)=>{
    const state=useBoard.getState(),node=state.nodes.find(n=>n.type==='imageGen');
    if(!node)throw Error('尚未建立生成节点');
    state.updateData(node.id,{status:'done',results:[sheet(empty)],picked:0});
    useUi.getState().closeMediaEdit();show(node.id);return node.id;
  },
  splitSession:()=>{const node=useBoard.getState().nodes.find(n=>n.type==='imageGen');if(!node)throw Error('没有表情宫格');show(node.id);useUi.getState().openMediaEdit(node.id,'gridsplit');},
  group:()=>useBoard.getState().nodes.find(n=>n.type==='group'&&n.data.stickerPack),
  ordinaryGroup:(mixed=false)=>{
    useUi.getState().closeMediaEdit();
    const image=photo(),nodes:AppNode[]=[
      {id:'ordinary-images',type:'group',position:{x:0,y:0},data:{status:'idle',title:'普通图片组'},style:{width:720,height:420}},
      {id:'ordinary-a',type:'image',parentId:'ordinary-images',position:{x:24,y:56},data:{status:'done',src:image,name:'左图'}},
      {id:'ordinary-b',type:mixed?'prompt':'image',parentId:'ordinary-images',position:{x:368,y:56},data:mixed?{status:'idle',text:'文字内容'}:{status:'done',src:image,name:'右图'}},
    ];
    const activeId='ordinary-ui-'+(++seeded);
    useBoard.setState({activeId,nodes,edges:[],boards:{[activeId]:{nodes,edges:[],meta:{id:activeId,name:'图片组测试',createdAt:Date.now(),updatedAt:Date.now()}} as any},order:[activeId],archived:{},loaded:true} as any);show('ordinary-a');
  },
  colors:COLORS,
};
const nodeTypes={group:GroupNode,image:ImageNode};
function ResultGroup(){
  const nodes=useBoard(s=>s.nodes),edges=useBoard(s=>s.edges);
  const group=nodes.find(n=>n.type==='group'&&(n.data.stickerPack||n.id==='ordinary-images'));
  if(!group)return null;
  const members=nodes.filter(n=>n.parentId===group.id);
  const display=[{...group,position:{x:0,y:0},selected:true},...members];
  const ids=new Set(display.map(n=>n.id));
  return <section aria-label="拆出的表情包" style={{height:700,marginTop:24,border:'1px solid var(--border)',borderRadius:'var(--r-lg)',overflow:'hidden'}}>
    <ReactFlowProvider><ReactFlow key={group.id} nodes={display} edges={edges.filter(e=>ids.has(e.source)&&ids.has(e.target))} nodeTypes={nodeTypes} fitView fitViewOptions={{padding:.15}} minZoom={.1} maxZoom={1.5} nodesDraggable={false} nodesConnectable={false} elementsSelectable={false} proOptions={{hideAttribution:true}}/></ReactFlowProvider>
  </section>;
}
function Fixture(){
  const [id,setId]=useState('sticker-source');show=setId;
  const source=useBoard(s=>s.nodes.find(n=>n.id===id)?.data);
  const image=source?.src??(source?.results as string[]|undefined)?.[Number(source?.picked??0)];
  return <main style={{padding:24,minHeight:'100vh',background:'var(--bg)',color:'var(--text-1)'}}>
    <h2 style={{fontSize:'var(--fs-18)',margin:'0 0 20px'}}>表情包 · 从参考照片到透明图片包</h2>
    <div className="mnode-toolbar" data-testid="sticker-toolbar" style={{position:'relative',inset:'auto',transform:'none',width:'fit-content',maxWidth:'100%',flexWrap:'wrap',opacity:1,pointerEvents:'auto'}}><NodeEditMenu key={seeded+':'+id} id={id}/></div>
    <img src={image as string} alt="测试参考图或表情宫格" style={{display:'block',width:300,maxWidth:'100%',marginTop:20,borderRadius:'var(--r-lg)',background:'repeating-conic-gradient(var(--bg-canvas) 0 25%,var(--panel-solid) 0 50%) 0/20px 20px'}}/>
    <ResultGroup/>
  </main>;
}
createRoot(document.getElementById('root')!).render(<Fixture/>);
