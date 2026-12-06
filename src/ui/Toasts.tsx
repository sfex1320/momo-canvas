import {useUi} from '../core/stores/uiStore';

/** 沿用全局通知样式；运行完成通知提供明确的查看操作。 */
export function Toasts(){
  const toasts=useUi(s=>s.toasts);
  return <div className="toasts" aria-live="polite">{toasts.map(t=><div key={t.id} className={`toast ${t.type==='err'?'err':t.type==='ok'?'ok':''}`} title={t.type==='err'?'点击查看报错历史':undefined} onClick={t.type==='err'?()=>useUi.getState().setErrlogOpen(true):undefined}>
    <span>{t.msg}</span>{t.action&&<button className="btn sm toast-action" style={{pointerEvents:'auto'}} onClick={e=>{e.stopPropagation();t.action?.run();useUi.setState(s=>({toasts:s.toasts.filter(row=>row.id!==t.id)}));}}>{t.action.label}</button>}
  </div>)}</div>;
}
