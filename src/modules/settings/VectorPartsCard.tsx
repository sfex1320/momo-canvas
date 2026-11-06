import { useEffect, useRef, useState } from 'react';
import { useVectorParts } from '../../core/stores/vectorPartsStore';
import { isTauri } from '../../core/utils';
import { PopSelect } from '../../ui/PopSelect';
import { IcDownload, IcGlobe, IcTrash, IcClose } from '../../ui/icons';
import { SecHelp } from './shared';
import './vectorParts.css';

const LABEL = {checking:'检查中…',notInstalled:'未安装',installing:'安装中',installed:'已安装 · 已启用',damaged:'文件损坏',needsUpdate:'需更新'};
const mb = (n:number)=>(n/1024/1024).toFixed(1)+' MB';
export function VectorPartsCard() {
  const state = useVectorParts();
  const [source,setSource] = useState<'official'|'mirror'>('official'), [confirm,setConfirm] = useState(false);
  const ref = useRef<HTMLElement>(null);
  useEffect(()=>{void useVectorParts.getState().refresh();},[]);
  useEffect(()=>{if(state.focusRequested){ref.current?.scrollIntoView({block:'center'});ref.current?.focus();useVectorParts.setState({focusRequested:false});}},[state.focusRequested]);
  const installed=state.status.state==='installed', installing=(!state.verifying && !!state.taskId) || state.status.state==='installing';
  const blocked=state.busy||installing||(state.status.state==='checking'&&!state.error)||!isTauri;
  const partialBytes=state.status.partialBytes??0;
  const percent=state.progress ? Math.min(100,(state.progress.completed+(state.progress.total>0?state.progress.received/state.progress.total:0))/state.progress.steps*100) : 0;
  return <section id="vector-parts-settings" ref={ref} tabIndex={-1} className="set-card vector-parts-card" aria-label="部件识别（结构化重绘用）">
    <div className="set-card-h"><span className="set-card-title">安装与状态</span><span className="sec-h-tail"><span className={`set-badge ${installed?'ok':state.status.state==='damaged'||state.status.state==='needsUpdate'?'warn':'dim'}`}>{LABEL[state.status.state]}</span><SecHelp>结构化重绘前识别手、鞋、鞋带等部件，再交给现有几何管线。首次安装下载固定版本的 Python、CPU 依赖与 Grounded SAM 2 权重；逐文件校验 SHA-256。安装完成后只读取本地模型。未安装时仍可用几何分块。国内镜像与官方是同一版本和哈希，不会自动切换来源。取消后可续装，半成品与已校验文件保留。</SecHelp></span></div>
    <p className="set-card-d">下载约 1.4GB · 占用约 2GB 磁盘 · 只用 CPU，不需要显卡</p>
    <div className="vector-parts-actions"><label>下载源</label><PopSelect value={source} onChange={v=>setSource(v as typeof source)} disabled={blocked} triggerIcon options={[{value:'official',label:'官方（推荐）',icon:<IcGlobe size={14}/>},{value:'mirror',label:'国内镜像',desc:'国内网络推荐 · 与官方同一版本与哈希',icon:<IcDownload size={14}/>}]}/>
      {installing ? <button className="btn sm" disabled={!state.taskId||state.canceling} onClick={()=>void state.cancel()}><IcClose size={14}/>{state.canceling?'正在取消…':'取消安装'}</button> : <button className="btn sm primary" disabled={blocked||installed||state.status.state==='checking'} onClick={()=>void state.install(source)}><IcDownload size={14}/>{state.status.state==='checking'?'检查中…':installed?'已启用':partialBytes>0?`继续安装（已下载 ${mb(partialBytes)}）`:state.status.state==='notInstalled'?'安装':state.status.state==='needsUpdate'?'更新':'修复'}</button>}
      {!installing && (state.status.state!=='notInstalled'||!!state.status.message) && <button className="btn sm" disabled={blocked} onClick={()=>setConfirm(true)}><IcTrash size={14}/>卸载</button>}
      <button className="btn sm" disabled={blocked} onClick={()=>void state.refresh(true)}>刷新状态</button>
      {state.verifying ? <button className="btn sm" disabled={state.canceling} onClick={()=>void state.cancel()}><IcClose size={14}/>{state.canceling?'正在取消…':'取消校验'}</button> : <button className="btn sm" disabled={blocked||state.status.state==='notInstalled'||state.status.state==='checking'} onClick={()=>void state.verify()}>完整校验</button>}
    </div>
    {partialBytes>0 && !installed && <p className="set-hint">切换下载源会接着下，不会重头开始</p>}
    {state.progress && <div className="vector-parts-progress" role="status"><span>{state.progress.stage}</span><progress aria-label={state.verifying?"部件识别完整校验进度":"部件识别安装进度"} max={100} value={percent}/><span className="set-hint">步骤 {state.progress.step}/{state.progress.steps}{state.progress.total>0?(state.verifying?` · ${state.progress.received} / ${state.progress.total} 个文件`:` · ${mb(state.progress.received)} / ${mb(state.progress.total)}`):' · 正在处理'}</span></div>}
    {confirm && <div className="vector-parts-confirm" role="alertdialog" aria-label="确认卸载部件识别"><span>卸载本地模型和运行环境？之后结构化重绘将使用几何分块。</span><button className="btn sm" onClick={()=>setConfirm(false)}>保留</button><button className="btn sm" disabled={blocked} onClick={()=>{setConfirm(false);void state.uninstall();}}>确认卸载</button></div>}
    {!isTauri && <p className="set-hint">请在桌面应用中安装；浏览器预览使用几何分块。</p>}
    {isTauri && state.status.message && <p className="set-hint">{state.status.message}</p>}
    {state.error && <p className="set-hint danger" role="alert">{state.error}</p>}
  </section>;
}
