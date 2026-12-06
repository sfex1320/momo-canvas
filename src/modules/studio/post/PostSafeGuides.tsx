import "./post-safe-guides.css";
import {useLayoutEffect,useRef} from "react";

export function PostSafeToggle({enabled,onChange}:{enabled:boolean;onChange:(enabled:boolean)=>void}) {
  return <button type="button" className={`st-btn sm${enabled?" primary":""}`} aria-pressed={enabled}
    title="动作框每边留 5%，字幕安全框每边留 10%。辅助线仅用于监看。" onClick={()=>onChange(!enabled)}>辅助线</button>;
}

/** The take monitor displays the source at its natural aspect, including letterbox space. */
export function SourceSafeGuides({source,aspect,position}:{source?:string;aspect:string;position?:"top"|"bottom"}) {
  const frame=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{
    const box=frame.current,monitor=box?.parentElement;
    if(!box||!monitor)return;
    const fit=()=>{
      const media=monitor.querySelector("video,img");
      const r=media?.getBoundingClientRect(),area=monitor.getBoundingClientRect();
      const [w,h]=aspect.split(":").map(Number),ratio=w/h>0?w/h:16/9;
      const availableWidth=Math.min(area.width,area.height*ratio);
      const actual=r&&r.width>0&&r.height>0;
      Object.assign(box.style,{width:(actual?r.width:availableWidth)+"px",height:(actual?r.height:availableWidth/ratio)+"px",
        left:(actual?r.left-area.left:(area.width-availableWidth)/2)+"px",top:(actual?r.top-area.top:(area.height-availableWidth/ratio)/2)+"px"});
    };
    const observer=new ResizeObserver(fit);
    observer.observe(monitor);
    const attach=()=>{const m=monitor.querySelector("video,img");if(m)observer.observe(m);fit();};
    const inserted=new MutationObserver(attach);inserted.observe(monitor,{childList:true,subtree:true});
    monitor.addEventListener("load",fit,true);monitor.addEventListener("loadedmetadata",fit,true);attach();
    return ()=>{observer.disconnect();inserted.disconnect();monitor.removeEventListener("load",fit,true);monitor.removeEventListener("loadedmetadata",fit,true);};
  },[source,aspect]);
  return <div ref={frame} style={{position:"absolute",pointerEvents:"none"}}><PostSafeGuides enabled position={position}/></div>;
}

export function PostSafeGuides({enabled,position}:{enabled:boolean;position?:"top"|"bottom"}) {
  if (!enabled) return null;
  return <div className="po-safe-guides" aria-label="动作与字幕安全区">
    <div className="po-safe-action" title="动作安全区"/>
    <div className="po-safe-title" title="标题安全区">
      <span className={position==="top"?"po-safe-top":"po-safe-bottom"}>字幕</span>
    </div>
  </div>;
}
