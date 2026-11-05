// 复用真实节点夹具；仅模型 HTTP 响应由浏览器 QA 拦截，不调用真实服务。
import './sphere-interaction.tsx';
import {useBoard} from '../../src/core/stores/boardStore';
import {useSettings} from '../../src/core/stores/settingsStore';
import {useAssets} from '../../src/core/stores/assetStore';
import {buildAnglePrompt,buildRelightPrompt} from '../../src/core/cameraLight';
import {runCurrentNode,collectUpstream} from '../../src/core/runner';
import * as runControl from '../../src/core/runControl';
import type {MultiAngleData,RelightData} from '../../src/core/types';
if(!import.meta.env.DEV)throw Error('仅限开发验收');
const c=document.createElement('canvas');c.width=c.height=96;const ctx=c.getContext('2d')!;ctx.fillStyle='#809fc4';ctx.fillRect(0,0,96,96);ctx.fillStyle='#eee0cd';ctx.fillRect(28,12,40,72);const source=c.toDataURL('image/png');
useBoard.getState().updateData('ref',{src:source});
const board=useBoard.getState(),boardId=board.activeId!;
useBoard.setState({loaded:true,boards:{[boardId]:{meta:{id:boardId,name:'多光源隔离验收',createdAt:0,updatedAt:0},nodes:board.nodes,edges:board.edges}},archived:{},order:[boardId]});
useAssets.setState({loaded:false,items:[],folders:[]});
useSettings.setState(s=>({settings:{...s.settings,save:{...s.settings.save,autoSave:false},models:{providers:[{id:'qa',name:'隔离服务',baseUrl:location.origin+'/__qa_angle_light/v1',apiKey:'qa-only',models:{image:{protocol:'openai',models:['gpt-image-2']}}}],defaults:{image:'qa::gpt-image-2'}}}}));
Object.assign(window,{angleLightQA:{
 source,runControl,run:(id:string)=>runCurrentNode(id),
 prompt:(id:string)=>{const node=useBoard.getState().nodes.find(n=>n.id===id)!;return id==='camera'?buildAnglePrompt(node.data as MultiAngleData,[]):buildRelightPrompt(node.data as RelightData,[]);},
 output:(id:string)=>{useBoard.getState().updateData(id,{outMode:'prompt'});const texts=collectUpstream('qa-output').texts;return texts;},
 downstream:()=>{const s=useBoard.getState();useBoard.setState({nodes:[...s.nodes,{id:'qa-output',type:'note',position:{x:-600,y:0},data:{text:'',status:'idle'}}],edges:[...s.edges,{id:'lc',source:'light',target:'qa-output'},{id:'cc',source:'camera',target:'qa-output'}]});},
 }});
