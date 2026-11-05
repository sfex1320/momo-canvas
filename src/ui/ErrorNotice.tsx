import {useEffect,useRef} from 'react';
import {compactError} from '../core/errorText';
import {IcClose} from './icons';
import './errorNotice.css';

/** 关闭只收起提示，调用方保留结果和诊断记录。 */
export type ErrorNoticeProps = {message:string;onClose:()=>void;className?:string;loading?:boolean;autoHideMs?:number;tone?:'info'|'error'};
export function ErrorNotice({message,onClose,className='',loading=false,autoHideMs,tone}:ErrorNoticeProps){
 const compact = tone !== undefined || autoHideMs !== undefined;
 const duration = autoHideMs ?? (tone === 'info' ? 3000 : tone === 'error' ? 6000 : 0);
 const close = useRef(onClose);close.current=onClose;
 const timer=useRef<ReturnType<typeof setTimeout> | undefined>(undefined),remaining=useRef(duration),started=useRef(0),hovered=useRef(false);
 const clear=()=>{clearTimeout(timer.current);timer.current=undefined;};
 const resume=()=>{clear();if(duration<=0||hovered.current)return;started.current=Date.now();timer.current=setTimeout(()=>close.current(),Math.max(0,remaining.current));};
 useEffect(()=>{clear();remaining.current=duration;resume();return clear;},[message,duration,tone]);
 useEffect(()=>{if(!compact)return;const key=(e:KeyboardEvent)=>{if(e.key==='Escape'&&!e.defaultPrevented){e.preventDefault();e.stopImmediatePropagation();close.current();}};window.addEventListener('keydown',key,true);return()=>window.removeEventListener('keydown',key,true);},[compact]);
 return <div className={`error-feedback ${compact?'error-notice ':''}${className}`} data-tone={tone} onPointerEnter={()=>{hovered.current=true;if(timer.current){remaining.current=Math.max(0,remaining.current-(Date.now()-started.current));clear();}}} onPointerLeave={()=>{hovered.current=false;resume();}}>
  <p className="error-feedback-message" role={loading||tone==='info'?'status':'alert'}>{compactError(message)}</p>
  <button type="button" className={`btn error-feedback-close${compact?' icon-btn':''}`} aria-label={compact?'关闭提示':undefined} onClick={onClose}>{compact?<IcClose size={14}/>: '关闭'}</button>
 </div>;
}

/** 图片尚未准备好时使用紧凑提示，避免撑成空白编辑器。 */
export function ErrorDialog({message,onClose,loading=false}:{message:string;onClose:()=>void;loading?:boolean}){
 const root=useRef<HTMLElement>(null);
 useEffect(()=>{const previous=document.activeElement as HTMLElement|null;root.current?.querySelector('button')?.focus();const key=(event:KeyboardEvent)=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();onClose();}if(event.key==='Tab'){event.preventDefault();root.current?.querySelector('button')?.focus();}};const element=root.current;element?.addEventListener('keydown',key);return()=>{element?.removeEventListener('keydown',key);previous?.focus({preventScroll:true});};},[onClose]);
 return <div className="error-dialog-overlay"><section ref={root} className="error-dialog" role="dialog" aria-modal="true" aria-label={loading?'正在准备图片':'错误提示'}>
  <ErrorNotice message={message} onClose={onClose} loading={loading}/>
 </section></div>;
}
