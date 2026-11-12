import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ReactFlowProvider } from '@xyflow/react';
import { NodeEditMenu } from '../../src/modules/canvas/NodeEditMenu';
import { ComfyConfigPanel } from '../../src/modules/canvas/ComfyConfigPanel';
import { BoardHistoryPop } from '../../src/modules/shell/Titlebar';
import { PopSelect } from '../../src/ui/PopSelect';
import { ModelPicker } from '../../src/ui/ModelPicker';
import { IcFlow } from '../../src/ui/icons';
import { useBoard } from '../../src/core/stores/boardStore';
import { useSettings } from '../../src/core/stores/settingsStore';
import { useComfy } from '../../src/core/stores/comfyStore';
import { getSystemStats } from '../../src/core/services/sysmon';
import { SysMonitor } from '../../src/modules/canvas/SysMonitor';
import '../../src/styles/theme.css';
import '../../src/styles/base.css';
import '../../src/modules/shell/shell.css';
import '../../src/modules/settings/settings.css';
import '../../src/modules/canvas/canvas.css';
import '../../src/modules/canvas/vectorRebuild.css';
import '../../src/modules/director/ds3d.css';
import '../../src/modules/director/director.css';
import '../../src/modules/comfy/comfy-param.css';

if (location.hostname !== '[::1]') throw Error('只允许独立浏览器本机验收');
const image = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"><rect width="320" height="180" fill="#8aa4c0"/></svg>');
const record = (id: string) => ({meta:{id,name:`历史画布 ${id}`,updatedAt:1700000000000},nodes:[],edges:[]});
const seedHistory = (count: number) => useBoard.setState({activeId:'active', boards:{active:record('active')},order:['active'],archived:Object.fromEntries(Array.from({length:count},(_,i)=>[String(i),record(String(i))]))});
const seedComfy = (count = 13) => {
  const params = Array.from({length:count},(_,i)=>({key:`1.p${i}`,nodeId:'1',input:i===1?'prompt':i===6?'negative':`p${i}`,kind:i===1||i===6?'text' as const:'number' as const,value:i===1||i===6?'测试长文本\n第二行内容':i,label:i===0?'图片尺寸':i===1?'提示词':i===4?'模型强度':i===6?'负面提示词':`参数 ${i+1}`,multiline:i===1||i===6}));
  useComfy.setState({loaded:true,templates:[{id:'qa',name:'隔离瀑布流工作流',createdAt:1,params,workflow:{'1':{class_type:'QA',inputs:{}}}}]});
  useBoard.setState({nodes:[{id:'comfy',type:'comfy',selected:true,position:{x:0,y:0},data:{templateId:'qa',status:'idle',params:{},results:[],paramColumns:4}}],edges:[]});
};
await useBoard.getState().init();
seedHistory(25);
useSettings.setState(s=>({settings:{...s.settings,models:{...s.settings.models,defaults:{...s.settings.models.defaults,image:'codex-membership::codex-image'}},comfy:{...s.settings.comfy,host:'http://[::1]:1430/__qa_comfy'}}}));
const purged: string[] = [];
const families = ['多角度 / 打光 .range','扩图 / 笔刷 .ne-slider','矢量调节 .vr-adjustment','设置音量 .set-range','ComfyUI .cf-widget-numeric','导演台混音 .ds-mixer-vol','3D 骨骼 .ds3d-joint','精细蒙版 / 合成画笔'];
function Fixture() {
  const [mode,setMode] = useState('sliders'), [monitor,setMonitor] = useState(false), [value,setValue] = useState(48);
  const archived = useBoard(s=>s.archived);
  Object.assign(window,{uiFixes:{setMode:(mode:string)=>{if(mode==='comfy')seedComfy();if(mode==='edit')useBoard.setState({nodes:[{id:'image',type:'image',position:{x:0,y:0},data:{src:image,status:'done'}}],edges:[]});setMode(mode);},seedHistory,seedComfy,columns:(n:number|undefined)=>useBoard.getState().updateData('comfy',{paramColumns:n}),board:useBoard,purged,getSystemStats}});
  return <ReactFlowProvider><main style={{padding:24,color:'var(--text-1)'}}>
    <h3>U1 · {mode === 'sliders'?'滑杆主题与状态':mode==='comfy'?'ComfyUI 真实参数面板':mode==='history'?'历史批量删除':'真实图片编辑菜单'}</h3>
    <SysMonitor shift={0}/>
    <div className="sysmon-wrap" style={{right:16}}>{monitor?<div className="sysmon glass"><span>CPU 25 · 内存 45 · GPU 12 · 显存 33</span></div>:null}<button className="sysmon-toggle glass" aria-label="隔离监控展开" onClick={()=>setMonitor(!monitor)}><IcFlow size={15}/></button></div>
    {mode==='sliders'?<>
      <div className="qa-slider-grid">{families.map((family,i)=><section className={['slider-row','ne-slider','vr-adjustment','set-range','cf-widget-numeric','ds-mixer-vol','ds3d-joint','sc-brush-size'][i]} key={family}><b>{family}</b>{['正常','悬停','聚焦','禁用'].map((state,j)=><label key={state}><span>{state}</span><input aria-label={`${family} ${state}`} type="range" className={i===4?'cf-widget-slider':'range'} style={{backgroundSize:`${value}% var(--sp-1), 100% var(--sp-1)`}} value={value} disabled={j===3} min={0} max={100} onChange={e=>setValue(+e.target.value)}/></label>)}</section>)}</div>
      <div className="qa-select-grid">{['gp-scope','ne-pop','set-page','gd-toolbar'].map(scope=><section className={scope} key={scope}><ModelPicker role="image" compact onChange={()=>{}}/><PopSelect value="qa" options={[{value:'qa',label:'参数全宽下拉',icon:<IcFlow/>}]} onChange={()=>{}}/></section>)}</div>
    </>:null}
    {mode==='edit'?<div className="mnode sel" style={{position:'relative',margin:'80px auto',width:320}}><div className="mnode-toolbar"><NodeEditMenu id="image"/></div></div>:null}
    {mode==='comfy'?<ComfyConfigPanel/>:null}
    {mode==='history'?<BoardHistoryPop list={Object.values(archived)} onPick={async id=>{await useBoard.getState().restoreBoard(id);}} onPurge={async id=>{const before=useBoard.getState().archived[id];await useBoard.getState().purgeBoard(id);if(before&&!useBoard.getState().archived[id])purged.push(id);}}/>:null}
  </main></ReactFlowProvider>;
}
const style = document.createElement('style');
style.textContent = `body{margin:0;background:var(--bg-canvas);overflow:auto}.qa-slider-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:var(--sp-3);margin-top:var(--sp-6)}.qa-slider-grid>section{display:flex;flex-direction:column;align-items:stretch;padding:var(--sp-3);border:1px solid var(--panel-border);background:var(--panel-solid);border-radius:var(--r-md);gap:var(--sp-1)}.qa-slider-grid b{font-size:var(--fs-13);width:auto}.qa-slider-grid label{display:flex;align-items:center;gap:var(--sp-2)}.qa-slider-grid label>span{font-size:var(--fs-12);width:var(--sp-8);color:var(--text-2)}.qa-slider-grid input[type=range]{width:100%;flex:1}.qa-select-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:var(--sp-3);margin-top:var(--sp-4)}.qa-select-grid>section{min-width:0;display:flex;flex-direction:column;gap:var(--sp-2)}.qa-select-grid .pop-wrap,.qa-select-grid .pop-trigger{width:100%}.qa-select-grid .ne-pop{position:static;min-width:0;padding:0;box-shadow:none}`;
document.head.append(style);
createRoot(document.getElementById('root')!).render(<Fixture/>);
