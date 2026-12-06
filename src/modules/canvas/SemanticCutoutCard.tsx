import {useBackgroundSession} from '../../core/backgroundSession';
import {beginTask,endTask,updateTask} from '../../core/runControl';
import {semanticCutout} from '../../core/semanticCutout';
import {useBoard} from '../../core/stores/boardStore';
import {nodeMainImage} from '../../core/nodeImages';
import {ModelPicker} from '../../ui/ModelPicker';
import {sceneUiError} from './sceneComposite/useScenePreview';
import {pushError,toast} from '../../core/stores/uiStore';
import './sceneComposite/sceneComposite.css';

export function SemanticCutoutCard({id,onBack,onDone}:{id:string;onBack:()=>void;onDone:()=>void}){
  const {useState,useRef}=useBackgroundSession(`cutout:${id}`);
  const src=useBoard(s=>nodeMainImage(s.nodes.find(n=>n.id===id))),boardId=useBoard(s=>s.activeId);
  const [word,setWord]=useState('人物'),[model,setModel]=useState<string>(),[busy,setBusy]=useState(false),[progress,setProgress]=useState(''),[error,setError]=useState('');
  const [result,setResult]=useState<{src:string;source:string;keyword:string;model?:string;warnings:string[];repairSummary?:string}>();
  const task=useRef<AbortController|undefined>(undefined);


  const run=async()=>{if(!src)return;task.current?.abort();const signal=beginTask('cutout:'+id,'关键词抠图',{nodeId:id,boardId,editor:'edit',editView:'cutout'}),c=new AbortController(),stop=()=>c.abort();signal.addEventListener('abort',stop);const unsubscribe=useBoard.subscribe(s=>{const n=(s.activeId===boardId?s.nodes:s.boards[boardId]?.nodes)?.find(n=>n.id===id);if(!n||nodeMainImage(n)!==src)c.abort();});task.current=c;setBusy(true);setError('');setResult(undefined);
    try{const out=await semanticCutout(src,word,model,c.signal,message=>{setProgress(message);updateTask('cutout:'+id,{progress:message},signal);});if(c.signal.aborted)return;setResult({...out,source:src,keyword:word,model});}
    catch(e){endTask('cutout:'+id,signal,{error:sceneUiError(e),cancelled:c.signal.aborted});if(!c.signal.aborted){setError(sceneUiError(e));pushError('关键词抠图',sceneUiError(e));}}finally{unsubscribe();signal.removeEventListener('abort',stop);endTask('cutout:'+id,signal,{cancelled:c.signal.aborted});if(task.current===c)setBusy(false);}};
  const adopt=()=>{if(!result||result.source!==src||result.keyword!==word||result.model!==model)return;
    const s=useBoard.getState(),n=s.nodes.find(n=>n.id===id);if(!n||s.activeId!==boardId||nodeMainImage(n)!==result.source)return;
    const parent=s.nodes.find(p=>p.id===n.parentId),nid=s.addNode('image',{x:n.position.x+(parent?.position.x??0)+(n.measured?.width??300)+80,y:n.position.y+(parent?.position.y??0)},
      {src:result.src,name:`${word} · 透明抠图`,status:'done'});s.connectNodes(id,nid,'in','out');
    void import('../../core/localEditLandingAssets').then(({collectLocalEditLanding})=>collectLocalEditLanding({boardId,operation:'关键词抠图',source:String(n.data.name||n.data.prompt||'图片'),outputs:[{nodeId:nid,src:result.src,name:`${word} · 透明抠图`}]}))
      .catch(e=>pushError('关键词抠图收录',`透明图片已生成，资产库收录失败：${sceneUiError(e)}`));
    toast('已生成透明图片节点，原图保留','ok');onDone();};
  const valid=!!result&&result.source===src&&result.keyword===word&&result.model===model;
  return <div className="sc-cutout"><div className="pop-title"><button className="btn sm" onClick={onBack}>返回</button> 关键词抠图</div>
    <label className="sc-field"><span>保留什么</span><input aria-label="抠图关键词" className="input" placeholder="人物、沙发、桌面…" value={word} onChange={e=>setWord(e.target.value)}/></label>
    <details><summary>识别模型</summary><ModelPicker role="chat" value={model} onChange={setModel}/></details>
    <p className="sc-hint">视觉模型定位后由本地 SAM 2.1 分割；自动检查同色内部缺口，漏掉原前景点时最多补点重算一轮。输出原尺寸透明 PNG，仍建议检查蒙版。</p>
    <div className="sc-actions"><button className="btn primary" disabled={!src||!word.trim()||busy} onClick={()=>void run()}>开始抠图</button>{busy&&<button className="btn" onClick={()=>{task.current?.abort();setBusy(false);}}>停止</button>}</div>
    {busy&&<p role="status">{progress}</p>}{error&&<p role="alert" className="sc-error">{error}</p>}
    {valid&&<><img className="sc-cutout-preview" src={result.src} alt="透明抠图预览"/><p className="sc-hint" role="status">{result.repairSummary??'旧结果未记录自动修补，仍建议人工检查蒙版'}</p>{result.warnings.map((w,i)=><p className="sc-hint" key={i}>{w}</p>)}<button className="btn primary" onClick={adopt}>生成图片节点</button></>}
  </div>;
}
