/** 真实组件和执行模块，隔离浏览器存储；网络由 Playwright 替身接管。 */
import { createRoot } from 'react-dom/client';
import { Toasts } from '../../src/ui/Toasts';
import { DirectorStudio } from '../../src/modules/director/DirectorStudio';
import { useDirector, flushDirectorProjects } from '../../src/core/stores/directorStore';
import { useAssets, flushAssets, assetVisibleInProject } from '../../src/core/stores/assetStore';
import { useBoard } from '../../src/core/stores/boardStore';
import { useComfy } from '../../src/core/stores/comfyStore';
import { useSettings } from '../../src/core/stores/settingsStore';
import { useSkills } from '../../src/core/stores/skillStore';
import { useUi } from '../../src/core/stores/uiStore';
import { useAgentRuns } from '../../src/core/agentRuntime/store';
import { useDirectorCtx } from '../../src/core/directorContext';
import { runBatch, cancelBatch, stopBatchHard, previewSegmentPrompt } from '../../src/core/directorQueue';
import { precheckBatch } from '../../src/core/directorPrecheck';
import { approveTake } from '../../src/core/directorEngine';
import { buildRenderPlan } from '../../src/core/directorRender';
import { exportEditingProject } from '../../src/core/studio/editingExport';
import '../../src/styles/theme.css';
import '../../src/styles/base.css';
if (!import.meta.env.DEV || !['127.0.0.1', '[::1]', 'localhost'].includes(location.hostname)) throw Error('仅限隔离本机开发验收');
const workflow = {
  '1': { class_type:'LoadImage',inputs:{image:'a.png'},_meta:{title:'Picture 1'} },
  '2': { class_type:'LoadImage',inputs:{image:'b.png'},_meta:{title:'Picture 2'} },
  '3': { class_type:'LoadImage',inputs:{image:'c.png'},_meta:{title:'Picture 3'} },
  '4': { class_type:'MiniMaxH3ReferenceToVideo',inputs:{prompt:'',width:768,height:432,fps:24,num_frames:360,seed:123,ref_1:['1',0],ref_2:['2',0],ref_3:['3',0]} },
  '5': { class_type:'VHS_VideoCombine',inputs:{images:['4',0],frame_rate:24,format:'video/h264-mp4',filename_prefix:'ux-f'} },
};
const template:any={id:'ux-f-ref3',name:'H3 三图 Ref2VA 替身',createdAt:1,workflow,params:[{key:'prompt',nodeId:'4',input:'prompt',kind:'text',label:'提示词',value:'',semantic:'prompt'}],outputNodeId:'5'};
useBoard.setState({loaded:true,activeId:'ux-f',nodes:[],edges:[],boards:{'ux-f':{meta:{id:'ux-f',name:'隔离走查',createdAt:1,updatedAt:1},nodes:[],edges:[]}},order:['ux-f']});
await useDirector.getState().init(); await useAssets.getState().init();
useComfy.setState({loaded:true,templates:[template],init:async()=>{}});useSkills.setState({loaded:true,skills:[]});useAgentRuns.setState({loaded:true,runs:[]});
useSettings.setState(s=>({loaded:true,settings:{...s.settings,comfy:{...s.settings.comfy,host:'http://ux-f-comfy.invalid'},models:{providers:[],defaults:{}}}}));
let project=useDirector.getState().projects.find(p=>p.nodeId==='ux-f-node')??useDirector.getState().createProject('ux-f-node','ux-f','四段 H3 隔离短片');
useUi.setState({directorOpen:true,directorProjectId:project.id,directorNodeId:project.nodeId});
const current=()=>useDirector.getState().getById(project.id)!;
const events:any[]=[];
const api={director:useDirector,assets:useAssets,comfy:useComfy,ui:useUi,ctx:useDirectorCtx,events,current,template,
  station:(station:string)=>useDirector.getState().updateProject(project.id,{studioUi:{station:station as any,segId:current().scenes[0]?.segments[0]?.id??null}}),
  bind:async()=>{const images=[];for(const [i,name] of ['人物甲','人物乙','场景','人工首帧'].entries()){const c=document.createElement('canvas');c.width=64;c.height=64;const x=c.getContext('2d')!;x.fillStyle=['red','green','blue','yellow'][i];x.fillRect(0,0,64,64);images.push(await useAssets.getState().collect({src:c.toDataURL(),kind:'image',name,director:{projectId:project.id,role:'reference'}}));}
    const recipe:any={id:'ux-f-recipe',name:template.name,engine:'comfy',output:'video',mode:'r2v',templateId:template.id,defaultParams:{},capabilitySnapshot:{maxDurationSec:60,firstFrame:false,lastFrame:false,referenceImages:3,referenceVideos:0,referenceAudio:0,nativeAudio:false}};
    useDirector.getState().updateProject(project.id,{tailFrameRelay:true,freeMemBetween:true,scenes:current().scenes.map(s=>({...s,segments:s.segments.map(g=>({...g,slots:images.map((a,i)=>({semantic:i===3?'firstFrame':'referenceImage',assetIds:[a!.id],auto:false,label:a!.name})) as any}))}))});return images.map(a=>a?.id);},
  precheck:()=>precheckBatch(current(),'selected',current().scenes.flatMap(s=>s.segments).map(s=>s.id)),
  run:(op:any='missing',ids?:string[])=>runBatch(project.id,op,ids,(...e)=>events.push(e)),cancel:cancelBatch,stop:stopBatchHard,
  preview:()=>previewSegmentPrompt(current(),current().scenes[0].segments[0]),
  approve:(i:number,on=true)=>{const s=current().scenes.flatMap(s=>s.segments)[i];if(on)approveTake(project.id,s.id,s.takes!.find(t=>t.status==='done')!.id);else useDirector.getState().patchSegment(project.id,s.id,{approvedTakeId:undefined});},
  renderPlan:()=>buildRenderPlan(current(),'1080h'),export:async(target:any)=>{try{return await exportEditingProject(current(),'1080h',target)}catch(e){return String(e)}},
  projectAssets:()=>useAssets.getState().items.filter(a=>assetVisibleInProject(a,project.id,true)),
  flush:async()=>{await flushDirectorProjects();await flushAssets();},
};
Object.assign(window,{uxf:api});
createRoot(document.getElementById('root')!).render(<><DirectorStudio/><Toasts/></>);

