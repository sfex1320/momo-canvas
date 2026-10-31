import {createRoot} from 'react-dom/client';
import {ReactFlowProvider} from '@xyflow/react';
import {AssetLibrary} from '../../src/modules/assets/AssetLibrary';
import {ComfyConfigPanel} from '../../src/modules/canvas/ComfyConfigPanel';
import {useAssets} from '../../src/core/stores/assetStore';
import {useBoard} from '../../src/core/stores/boardStore';
import {useSettings} from '../../src/core/stores/settingsStore';
import {useComfy} from '../../src/core/stores/comfyStore';
import {getNativeDragAsset} from '../../src/modules/assets/dragState';
import '../../src/styles/theme.css';
import '../../src/styles/base.css';
import '../../src/modules/canvas/canvas.css';
if(location.hostname!=='[::1]')throw Error('仅允许隔离测试来源');
document.documentElement.dataset.theme='light';
const pic='data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="130"><rect width="200" height="130" fill="skyblue"/></svg>');
useAssets.setState({loaded:false,open:true,items:[{id:'asset',boardId:'qa',kind:'image',name:'拖拽整张卡片',path:pic,mime:'image/svg+xml',size:100,createdAt:1,source:'canvas',folderId:null}],folders:[],trash:[]});
useBoard.setState({activeId:'qa',nodes:[{id:'comfy',type:'comfy',selected:true,position:{x:0,y:0},data:{templateId:'qa',status:'idle',params:{},results:[]}}],edges:[]});
useSettings.setState(s=>({settings:{...s.settings,shortcuts:[{id:'folder',kind:'folder',name:'测试文件夹',path:'C:/qa'}],comfy:{...s.settings.comfy,host:'http://[::1]:1430/__qa_comfy'}}}));
useComfy.setState({loaded:true,templates:[{id:'qa',name:'00_统一工作台_比例与原生2K · 测试',createdAt:1,params:[
 {key:'4.transparent',nodeId:'4',input:'transparent',kind:'toggle',value:true,label:'透明PNG'},
 {key:'4.prompt',nodeId:'4',input:'prompt',kind:'text',value:'海报提示词',label:'提示词'},
 {key:'4.negative',nodeId:'4',input:'negative',kind:'text',value:'避免文字与杂乱背景',label:'负面提示词'},
 {key:'4.mode',nodeId:'4',input:'mode',kind:'text',value:'文生图',label:'任务'},
 {key:'4.aspect',nodeId:'4',input:'aspect',kind:'text',value:'16:9',label:'比例'},
],workflow:{'4':{class_type:'Qwen21UnifiedEncode',inputs:{}}}}]});
(window as any).__assetQA={open:(v:boolean)=>useAssets.getState().setOpen(v),dragging:getNativeDragAsset,moreParams:()=>useComfy.setState(s=>({templates:s.templates.map(t=>({...t,params:[...t.params,...Array.from({length:12},(_,i)=>({key:`4.extra${i}`,nodeId:'4',input:`extra${i}`,kind:'number' as const,value:i,label:`扩展选项 ${i+1}`}))]}))}))};
createRoot(document.getElementById('root')!).render(<ReactFlowProvider><AssetLibrary/><ComfyConfigPanel/></ReactFlowProvider>);
