import {useEffect,useRef,type RefObject} from 'react';

/** 仅处理最上层对话框；浮出下拉和服务商编辑器保留各自的键盘所有权。 */
export function useDialogFocus(ref:RefObject<HTMLElement|null>,onClose:()=>void){
 const close=useRef(onClose);close.current=onClose;
 useEffect(()=>{
  const root=ref.current;if(!root)return;
  const previous=document.activeElement as HTMLElement|null;
  const controls=()=>Array.from(root.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], input:not(:disabled):not([type="hidden"]), textarea:not(:disabled), select:not(:disabled), summary, [tabindex="0"], [contenteditable="true"]')).filter(el=>el.getClientRects().length&&getComputedStyle(el).visibility!=='hidden');
  const top=()=>{const dialogs=Array.from(document.querySelectorAll('[aria-modal="true"]')).filter(el=>el.getClientRects().length);return dialogs[dialogs.length-1]===root;};
  (controls()[0]??root).focus({preventScroll:true});
  const key=(event:KeyboardEvent)=>{
   if(event.defaultPrevented||!top()||document.querySelector('.pop-layer, .prov-float'))return;
   if(event.key==='Escape'){event.preventDefault();event.stopPropagation();close.current();}
   if(event.key==='Tab'){
    const list=controls(),first=list[0],last=list[list.length-1];
    if(!first){event.preventDefault();root.focus();return;}
    if(!root.contains(document.activeElement)||(event.shiftKey&&document.activeElement===first)||(!event.shiftKey&&document.activeElement===last)){
     event.preventDefault();(event.shiftKey?last:first)?.focus();
    }
   }
  };
  window.addEventListener('keydown',key);
  return()=>{window.removeEventListener('keydown',key);if(previous?.isConnected)previous.focus({preventScroll:true});};
 },[ref]);
}
