/** D1 真实组件夹具。独立浏览器上下文，不读取用户存储、不生成媒体、不启动本地服务。 */
import {useState} from 'react';
import {sendAgentMessage} from '../../src/core/agentEngine';
import {Titlebar} from '../../src/modules/shell/Titlebar';
import {useAgent} from '../../src/core/stores/agentStore';
import {createRoot} from 'react-dom/client';
import {ReactFlowProvider} from '@xyflow/react';
import {DirectorStudio} from '../../src/modules/director/DirectorStudio';
import {AgentDirectorControls} from '../../src/modules/agent/AgentDirectorControls';
import {AgentDesignControls} from '../../src/modules/agent/AgentDesignControls';
import {AgentInputControls} from '../../src/modules/agent/AgentInputControls';
import {AgentAssetReplacementControls} from '../../src/modules/agent/AgentAssetReplacementControls';
import {AgentImageSizeControls} from '../../src/modules/agent/AgentImageSizeControls';
import {AgentVideoDurationControls} from '../../src/modules/agent/AgentVideoDurationControls';
import {AutonomousPanel} from '../../src/modules/agent/AutonomousPanel';
import {VideoConfigPanel} from '../../src/modules/canvas/GenConfigPanel';
import {GgufImportDialog} from '../../src/modules/settings/GgufImportDialog';
import {PromptAiTools} from '../../src/ui/PromptAiTools';
import {useBoard,defaultData} from '../../src/core/stores/boardStore';
import {useDirector} from '../../src/core/stores/directorStore';
import {useDirectorCtx} from '../../src/core/directorContext';
import {useUi,pushError} from '../../src/core/stores/uiStore';
import {useAssets} from '../../src/core/stores/assetStore';
import {useSettings} from '../../src/core/stores/settingsStore';
import {useSkills} from '../../src/core/stores/skillStore';
import {useAgentRuns} from '../../src/core/agentRuntime/store';
import {useComfy} from '../../src/core/stores/comfyStore';
import {PROTO_PRESETS} from '../../src/core/protoPresets';


import '../../src/styles/theme.css';import '../../src/styles/base.css';import '../../src/modules/agent/agent.css';import '../../src/modules/settings/settings.css';import '../../src/modules/canvas/canvas.css';
if(!import.meta.env.DEV||location.hostname!=='[::1]')throw Error('仅限本机开发验收');
const image='/app-icon.svg';
const asset=(id,kind='image',path=image)=>({id,kind,path,name:'验收素材 '+id,createdAt:1,boardId:'d1'});
const assets=[asset('image-old','image','/d1-old.png'),asset('image-new','image','/d1-new.png'),asset('video-1','video','/d1-1.mp4'),asset('video-2','video','/d1-2.mp4'),asset('audio','audio','/d1.wav')];
const task=(id,kind,data={})=>({id,nodeId:id,kind,goal:'验收'+id,data,status:'succeeded',dependsOn:[],inputs:[],outputAssetIds:[],attempts:[],createdAt:1});
const imageTask={...task('image-task','imageGen',{modelId:'qa::gpt-image-2.5'}),inputs:['input-old'],outputAssetIds:['image-old']};
const videoTask={...task('video-task','videoGen',{modelId:'qa::seedance-2.0',duration:'10',aspect:'16:9',resolution:'720p'}),outputAssetIds:['video-1','video-2']};
const textTask={...task('layout-task','llmText',{op:'custom'}),status:'pending',textContract:{kind:'text'}};
const run={id:'d1-run',boardId:'d1',applied:true,status:'succeeded',mode:'confirm',revision:1,goal:'下拉验收',tasks:[imageTask,videoTask,textTask],limits:{maxCalls:120,maxTasks:50,maxConcurrency:1,timeoutMs:3600000,maxRetries:0},events:[],createdAt:1,updatedAt:1,directorBinding:{projectId:'d1-project',shots:[{taskId:videoTask.id,segmentId:'seg'}]}};
const version=(id)=>({id,name:'人物资料 '+id,body:'角色外观定义 '+id,contentPath:'characters.0',assetIds:[],source:{runId:run.id,taskId:'bible',attemptId:id,requestRevision:1},createdAt:1});
const link={runId:run.id,taskId:'bible',activeVersionId:'v1',versions:[version('v1'),version('v2')]};
const project={id:'d1-project',nodeId:'director',boardId:'d1',name:'D1 有资料短片',schemaVersion:3,createdAt:1,updatedAt:1,targetDurationSec:120,aspect:'16:9',script:'验收剧本',characters:[{id:'person',name:'主角',continuity:'人物外观',assetIds:[],agentBible:link}],assetDefinitions:[{id:'place',kind:'scene',name:'车站',description:'傍晚车站',assetIds:[],agentBible:link},{id:'prop',kind:'prop',name:'背包',description:'蓝色背包',assetIds:[],agentBible:link}],agentStyleBible:link,scenes:[{id:'scene',location:'车站',segments:[{id:'seg',sceneId:'scene',summary:'主角走进车站',durationSec:8,dialogue:[],characterIds:['person'],definitionIds:['place'],shots:[{id:'shot',action:'走进车站',startSec:0,endSec:8,shotSize:'中景',camera:'固定',audio:''}],takes:[],musicIntent:'none',relayMode:'auto'}]}],audioTracks:[{id:'track',kind:'music',text:'已有配乐',assetId:'audio',muted:false}],recipes:[],globalSlots:[],timeline:[],postTimeline:{clipOverrides:{},titleCards:[],subtitles:[],fit:'contain'},studioUi:{station:'characters',segId:'seg'}};
const node=(id,type,data={})=>({id,type,position:{x:0,y:0},data:{...defaultData(type),...data}});
const nodes=[node('director','director',{projectId:project.id}),node('input-old','image',{src:'/d1-old.png',label:'原输入图'}),node('input-new','image',{src:'/d1-new.png',label:'新输入图'}),node(imageTask.id,'imageGen',{...imageTask.data,results:['/d1-old.png'],picked:0}),{...node(videoTask.id,'videoGen',videoTask.data),selected:true}];
useBoard.setState({loaded:true,activeId:'d1',nodes,edges:[{id:'edge',source:'input-old',target:imageTask.id}],boards:{d1:{meta:{id:'d1',name:'D1 隔离画布',createdAt:1,updatedAt:1},nodes,edges:[]}},order:['d1']});
useDirector.setState({loaded:true,projects:[project],init:async()=>{}});useAssets.setState({loaded:true,items:assets,trash:[]});useComfy.setState({loaded:true,templates:[]});useAgentRuns.setState({loaded:true,runs:[run],init:async()=>{}});useDirectorCtx.setState({segId:'seg'});
const proto={...PROTO_PRESETS.find(p=>p.key==='apimart-video').proto,id:'preset-apimart-video'};
useSettings.setState(s=>({loaded:true,settings:{...s.settings,customProtocols:[...s.settings.customProtocols.filter(p=>p.id!==proto.id),proto],models:{providers:[{id:'qa',name:'隔离模型',baseUrl:'http://127.0.0.1:1',apiKey:'fixture',models:{chat:{protocol:'ollama',models:['qwen3.5:9b','qwen3.5:4b']},image:{protocol:'openai',models:['gpt-image-2.5']},video:{protocol:'custom:preset-apimart-video',models:['seedance-2.0']}}}],defaults:{}}}}));
useSkills.setState({loaded:true,skills:[{id:'d1-skill',name:'D1 带选项规则',description:'深层变量验收',contexts:['prompt.text'],enabled:true,variables:[{key:'style',label:'验收风格',type:'select',default:'纪实',options:['纪实','电影']}],system:'',prompt:'{{style}}',createdAt:1,updatedAt:1}]});
function App(){const [mode,setMode]=useState('agent'),[busy,setBusy]=useState(false);const act=fn=>void fn().catch(e=>pushError('D1 隔离操作',String(e)));Object.assign(window,{d1:{change:(m)=>{useUi.setState({directorOpen:m==='material'||m==='segments',directorNodeId:'director',directorProjectId:project.id,ggufImportOpen:m==='gguf'});if(m==='material'||m==='segments')useDirector.getState().updateProject(project.id,{studioUi:{station:m==='material'?'characters':'director',segId:'seg'}});useAgentRuns.setState({runs:m==='autonomous'?[]:[run]});setMode(m)},writeFailure:async()=>{await useAgent.getState().initPrefs();useAgent.setState({messages:[{id:'d1-write',role:'user',text:'保存失败验证',time:1}]});const original=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(k==='momo:agent-conversation.json:v1')throw Error('fixture write failure');return original.call(this,k,v)};let success=false;try{useAgent.setState({draft:'验证检查点写失败',mode:'agent'});await sendAgentMessage();success=!useAgent.getState().messages.some(m=>m.role==='assistant'&&m.text.includes('出错了'));}finally{Storage.prototype.setItem=original}useUi.setState({errlogOpen:true});return{success,error:useAgent.getState().conversationError,log:useUi.getState().errlog}},busy:setBusy,board:useBoard,director:useDirector,runs:useAgentRuns,ui:useUi,run,project}});
return <ReactFlowProvider><main style={{maxWidth:900,margin:'var(--sp-4) auto',padding:'var(--sp-4)',color:'var(--text-1)',background:'var(--panel)'}}>
{mode==='errors'?<Titlebar/>:mode==='agent'?<div className="ar-panel"><section className="ar-run" data-case="director"><AgentDirectorControls run={run} busy={busy} act={act}/></section><section className="ar-run" data-case="design"><AgentDesignControls run={run} busy={busy} act={act}/></section><section className="ar-run" data-case="size"><AgentImageSizeControls run={run} task={imageTask} busy={busy} act={act}/></section><section className="ar-run" data-case="duration"><AgentVideoDurationControls run={run} task={videoTask} busy={busy} act={act}/></section><section className="ar-run" data-case="input"><AgentInputControls run={run} task={imageTask} busy={busy} act={act}/></section><section className="ar-run" data-case="replacement"><AgentAssetReplacementControls run={run} task={imageTask} busy={busy} act={act}/></section></div>:mode==='autonomous'?<AutonomousPanel/>:mode==='video'?<div className="gp-scope" style={{position:'relative',height:600}}><VideoConfigPanel/></div>:mode==='prompt'?<PromptAiTools value="原提示词" onApply={v=>Object.assign(window,{d1Prompt:v})}/>:null}
</main><DirectorStudio/><GgufImportDialog/></ReactFlowProvider>}
createRoot(document.getElementById('root')!).render(<App/>);

