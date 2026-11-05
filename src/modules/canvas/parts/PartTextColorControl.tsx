import {useEffect,useId,useRef,useState} from 'react';

type PickerWindow=Window & {EyeDropper?:new()=>{open:()=>Promise<{sRGBHex:string}>}};
const valid=(color:string)=>/^#[0-9a-f]{6}$/i.test(color);
/** 文字草稿在控件内编辑；原生取色拖动合并为一次提交。 */
export function PartTextColorControl({color,candidates=[],disabled,onCommit}:{color:string;candidates?:string[];disabled:boolean;onCommit:(color:string)=>void}) {
  const [draft,setDraft]=useState(color),[error,setError]=useState(''),[picking,setPicking]=useState(false),errorId=useId();
  const pending=useRef<string|undefined>(undefined),timer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined),commitRef=useRef(onCommit);
  commitRef.current=onCommit;
  const cancel=()=>{clearTimeout(timer.current);pending.current=undefined;};
  useEffect(()=>{cancel();setDraft(color);setError('');},[color]);
  useEffect(()=>()=>cancel(),[]);
  const apply=(value:string)=>{if(disabled)return;if(!valid(value)){setError('请输入 #rrggbb');return;}cancel();setError('');setDraft(value.toLowerCase());if(value.toLowerCase()!==color.toLowerCase())commitRef.current(value.toLowerCase());};
  const flush=()=>{const value=pending.current;if(value)apply(value);};
  const native=(value:string)=>{setDraft(value);setError('');pending.current=value;clearTimeout(timer.current);timer.current=setTimeout(flush,300);};
  const EyeDropper=(window as PickerWindow).EyeDropper;
  return <div className="qe-color-field"><div className="qe-color-row" role="group" aria-label="文字颜色">
    <span className="qe-color-swatch" style={{backgroundColor:color}} aria-label={`当前颜色 ${color}`}/>
    <input className="input sm qe-color-hex" aria-label="文字颜色十六进制" aria-invalid={!!error} aria-describedby={error?errorId:undefined} value={draft} disabled={disabled} spellCheck={false}
      onChange={e=>{cancel();setDraft(e.target.value);setError('');}} onBlur={()=>apply(draft)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();apply(draft);}}}/>
    <input type="color" aria-label="原生文字取色" value={valid(draft)?draft:color} disabled={disabled} onChange={e=>native(e.target.value)} onPointerUp={flush} onBlur={flush}/>
    {candidates.map(candidate=><button type="button" key={candidate} className="qe-color-swatch" style={{backgroundColor:candidate}} title={candidate} aria-label={`候选颜色 ${candidate}`} aria-pressed={candidate.toLowerCase()===color.toLowerCase()} disabled={disabled} onClick={()=>apply(candidate)}/>)}
    {EyeDropper&&<button type="button" className="btn sm" disabled={disabled||picking} onClick={async()=>{setPicking(true);try{const value=await new EyeDropper().open();apply(value.sRGBHex);}catch(e){if((e as Error).name!=='AbortError')setError('屏幕取色未完成');}finally{setPicking(false);}}}>屏幕取色</button>}
  </div>{error&&<p id={errorId} className="qe-task-error" role="alert">{error}</p>}</div>;
}
