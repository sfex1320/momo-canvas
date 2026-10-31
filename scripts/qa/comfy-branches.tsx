import {useState} from 'react';
import {createRoot} from 'react-dom/client';
import type {ComfyData,ComfyTemplate} from '../../src/core/types';
import {useComfy} from '../../src/core/stores/comfyStore';
import {useBoard} from '../../src/core/stores/boardStore';
import {useUi} from '../../src/core/stores/uiStore';
import {useSettings} from '../../src/core/stores/settingsStore';
import {TemplateManager} from '../../src/modules/comfy/TemplateManager';
import {ComfyConfigPanel} from '../../src/modules/canvas/ComfyConfigPanel';
import '../../src/styles/theme.css';
import '../../src/styles/base.css';
import '../../src/modules/canvas/canvas.css';
import '../../src/modules/shell/shell.css';

if(location.hostname!=='[::1]')throw Error('分支验收仅允许独立 [::1] 来源，不访问用户配置');
document.documentElement.dataset.theme='light';

const workflow:ComfyTemplate['workflow']={
 '1':{class_type:'CheckpointLoaderSimple',inputs:{ckpt_name:'fixture.safetensors'},_meta:{title:'共享主模型'}},
 '2':{class_type:'CLIPTextEncode',inputs:{text:'海报 A 的原始提示词',clip:['1',1]},_meta:{title:'海报 A 提示词'}},
 '3':{class_type:'KSampler',inputs:{seed:101,model:['1',0],positive:['2',0]},_meta:{title:'海报 A 采样'}},
 '4':{class_type:'SaveImage',inputs:{images:['3',0],filename_prefix:'poster-a'},_meta:{title:'保存海报 A'}},
 '5':{class_type:'CLIPTextEncode',inputs:{text:'海报 B 的原始提示词',clip:['1',1]},_meta:{title:'海报 B 提示词'}},
 '6':{class_type:'KSampler',inputs:{seed:202,model:['1',0],positive:['5',0]},_meta:{title:'海报 B 采样'}},
 '7':{class_type:'SaveImage',inputs:{images:['6',0],filename_prefix:'poster-b'},_meta:{title:'保存海报 B'}},
 '8':{class_type:'PreviewImage',inputs:{images:['3',0]},_meta:{title:'预览海报 A'}},
};
const params:ComfyTemplate['params']=[
 {key:'1.ckpt_name',nodeId:'1',classType:'CheckpointLoaderSimple',input:'ckpt_name',label:'共享主模型 · 模型',kind:'text',value:'fixture.safetensors',options:['fixture.safetensors'],displayName:'模型',widget:'combo'},
 {key:'2.text',nodeId:'2',classType:'CLIPTextEncode',input:'text',label:'海报 A 提示词 · 提示词',kind:'text',value:'海报 A 的原始提示词',multiline:true,displayName:'提示词',widget:'text'},
 {key:'3.seed',nodeId:'3',classType:'KSampler',input:'seed',label:'海报 A 采样 · 随机种子',kind:'seed',value:101,min:0,max:4294967295,step:1,displayName:'随机种子',widget:'number'},
 {key:'5.text',nodeId:'5',classType:'CLIPTextEncode',input:'text',label:'海报 B 提示词 · 提示词',kind:'text',value:'海报 B 的原始提示词',multiline:true,displayName:'提示词',widget:'text'},
 {key:'6.seed',nodeId:'6',classType:'KSampler',input:'seed',label:'海报 B 采样 · 随机种子',kind:'seed',value:202,min:0,max:4294967295,step:1,displayName:'随机种子',widget:'number'},
];
const template:ComfyTemplate={id:'qa-independent',name:'多分支海报 · 独立模板',workflow,params,outputNodeId:'4',createdAt:0,variants:[
 {id:'default',name:'海报 A',color:'blue',nodeIds:['1','2','3','4','8'],outputNodeIds:['4'],params:params.filter(p=>p.nodeId==='2'||p.nodeId==='3'),slots:[]},
 {id:'poster-b',name:'海报 B',color:'green',nodeIds:['1','5','6','7'],outputNodeIds:['7'],params:params.filter(p=>p.nodeId==='5'||p.nodeId==='6'),slots:[]},
]};
const source:ComfyTemplate={...structuredClone(template),id:'qa-source',name:'只读源工作流',workflowId:'qa-source-workflow',sourceManaged:true};
const sourceOriginal=JSON.stringify(source),writes:ComfyTemplate[]=[];
useComfy.setState({loaded:true,templates:[template,source],upsert:tpl=>{
 writes.push(structuredClone(tpl));
 useComfy.setState(state=>({templates:[tpl,...state.templates.filter(item=>item.id!==tpl.id)]}));
},remove:id=>useComfy.setState(state=>({templates:state.templates.filter(item=>item.id!==id)}))});
useSettings.setState(state=>({settings:{...state.settings,comfy:{...state.settings.comfy,host:'http://[::1]:1430/__qa_comfy'}}}));
const data:ComfyData={templateId:template.id,variantId:'default',params:{},paramsByVariant:{},results:[],status:'idle'};
useBoard.setState({nodes:[{id:'qa-comfy-node',type:'comfy',position:{x:0,y:0},selected:true,data}],edges:[],updateData:(id,patch)=>{
 useBoard.setState(state=>({nodes:state.nodes.map(node=>node.id===id?{...node,data:{...node.data,...patch}}:node)}));
}});
useUi.setState({templateMgrOpen:true,templateMgrEdit:template.id,genPanelSuppressed:false});
(window as any).__comfyBranches={
 snapshot:()=>({templates:useComfy.getState().templates,writes,nodes:useBoard.getState().nodes,sourceOriginal,sourceCurrent:JSON.stringify(useComfy.getState().templates.find(t=>t.id===source.id))}),
 setVariant:(id?:string)=>useBoard.getState().updateData('qa-comfy-node',{variantId:id,params:{}}),
 setTemplateCase:(kind:'normal'|'single'|'no-default')=>{
  const saved=structuredClone([...writes].reverse().find(t=>t.id===template.id)??template);
  if(kind==='single')saved.variants=saved.variants?.filter(v=>v.id==='poster-b');
  if(kind==='no-default')saved.variants=saved.variants?.map(v=>({...v,id:v.id==='default'?'poster-a':v.id}));
  useComfy.setState(state=>({templates:state.templates.map(t=>t.id===template.id?saved:t)}));
  useBoard.getState().updateData('qa-comfy-node',{variantId:undefined,params:{}});
 },
 enableUpstream:()=>{
  useComfy.setState(state=>({templates:state.templates.map(t=>{
   if(t.id!==template.id)return t;
   const graph=structuredClone(t.workflow);
   graph['9']={class_type:'LoadImage',inputs:{image:'fixture.png'},_meta:{title:'共享参考图'}};
   for(const id of ['3','6'])graph[id].inputs.reference_image=['9',0];
   return {...t,workflow:graph};
  })}));
  const pixel=document.createElement('canvas');pixel.width=pixel.height=1;
  pixel.getContext('2d')!.fillRect(0,0,1,1);
  useBoard.setState(state=>({nodes:[...state.nodes.filter(n=>n.id!=='qa-upstream'),{id:'qa-upstream',type:'image',position:{x:-200,y:0},selected:false,data:{status:'done',src:pixel.toDataURL('image/png')}}],edges:[{id:'qa-image-edge',source:'qa-upstream',target:'qa-comfy-node'}]}));
 },
 setMappingCase:(kind:'empty'|'invalid'|'unselected')=>{
  if(kind==='empty')useComfy.setState(state=>({templates:state.templates.map(t=>t.id===template.id?{...t,variants:[...(t.variants??[]),{id:'mapping-empty',name:'映射空分支',color:'orange',nodeIds:[],outputNodeIds:[],params:[],slots:[]}]}:t)}));
  if(kind==='unselected')useComfy.setState(state=>({templates:state.templates.map(t=>t.id===template.id?{...t,variants:t.variants?.map(v=>({...v,id:v.id==='default'?'poster-a':v.id}))}:t)}));
  useBoard.getState().updateData('qa-comfy-node',{variantId:kind==='empty'?'mapping-empty':kind==='invalid'?'missing-branch':undefined,params:{}});
 },
};

function App(){
 const [mode,setMode]=useState('template');
 return <main className="qa-branch-page">
  <header><b>ComfyUI 分支编辑验收</b><button className="btn sm" onClick={()=>{setMode('template');useUi.setState({templateMgrOpen:true,templateMgrEdit:template.id});}}>编辑独立模板</button><button className="btn sm" onClick={()=>{setMode('template');useUi.setState({templateMgrOpen:true,templateMgrEdit:source.id});}}>编辑来源副本</button><button className="btn sm" onClick={()=>setMode('canvas')}>进入画布参数</button></header>
  {mode==='canvas'&&<ComfyConfigPanel/>}<TemplateManager/>
 </main>;
}
const style=document.createElement('style');
style.textContent='body{margin:0;background:var(--bg-canvas);color:var(--text-1)}.qa-branch-page{padding:20px}.qa-branch-page>header{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.qa-branch-page>header>b{margin-right:auto}.qa-branch-page .gen-panel{max-height:80vh}.qa-branch-page .cf-params{max-height:55vh}';
document.head.appendChild(style);
const root=createRoot(document.getElementById('root')!);root.render(<App/>);import.meta.hot?.dispose(()=>root.unmount());
