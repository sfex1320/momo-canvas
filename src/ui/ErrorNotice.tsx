import {useEffect,useRef} from 'react';
import {compactError} from '../core/errorText';
import './errorNotice.css';

/** 关闭只收起提示，调用方保留结果和诊断记录。 */
export function ErrorNotice({message,onClose,className='',loading=false}:{message:string;onClose:()=>void;className?:string;loading?:boolean}){
 return <div className={`error-feedback ${className}`}>
  <p className="error-feedback-message" role={loading?'status':'alert'}>{compactError(message)}</p>
  <button type="button" className="btn error-feedback-close" onClick={onClose}>关闭</button>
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
