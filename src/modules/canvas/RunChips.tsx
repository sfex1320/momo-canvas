/** 运行小窗独立订阅账本；进度与计时不进入画布或监控按钮的状态。 */
import {memo,useEffect,useLayoutEffect,useRef,useState} from 'react';
import {useShallow} from 'zustand/react/shallow';
import {mergeRunTasks,runTaskLabel,useRunTasks,type RunTask} from '../../core/runControl';
import {useBoard} from '../../core/stores/boardStore';
import {useUi} from '../../core/stores/uiStore';
import {IcActivity,IcFlow,IcImage,IcScissors,IcText,IcUpscale,IcVector,IcVideo} from '../../ui/icons';

const keyOf=(task:RunTask)=>task.scope==='global'||!task.nodeId?task.runId??task.kind:task.boardId+':'+task.nodeId;
const elapsed=(ms:number)=>{const s=Math.max(0,Math.floor(ms/1000));return `${String(Math.floor(s/60)).padStart(2,'0')}:${String(s%60).padStart(2,'0')}`;};
const taskIcon=(task:RunTask)=>task.batchProgress?IcUpscale:task.editor==='vector'||/vector/i.test(task.kind)?IcVector:task.editor==='quick'?IcScissors:task.kind==='imageGen'?IcImage:task.kind==='videoGen'?IcVideo:task.kind==='comfy'?IcFlow:/chat|llmText/.test(task.kind)?IcText:IcActivity;

const RunChip=memo(function RunChip({taskKey}:{taskKey:string}){
  const task=useRunTasks(useShallow(s=>mergeRunTasks(s.tasks).find(t=>keyOf(t)===taskKey)));
  const name=useBoard(s=>{
    const node=(task?.boardId===s.activeId?s.nodes:s.boards[task?.boardId??'']?.nodes)?.find(n=>n.id===task?.nodeId);
    const data=node?.data as {name?:string;label?:string}|undefined;
    return data?.name||data?.label||runTaskLabel(task?.title||task?.kind||'');
  });
  const stage=useBoard(s=>{
    const node=(task?.boardId===s.activeId?s.nodes:s.boards[task?.boardId??'']?.nodes)?.find(n=>n.id===task?.nodeId);
    return task?.progress||(node?.data as {progress?:string}|undefined)?.progress||'';
  });
  const [now,setNow]=useState(Date.now);
  const timed=!!task&&!Number.isFinite(task.percent);
  useEffect(()=>{
    if(!timed)return;
    setNow(Date.now());
    const timer=setInterval(()=>setNow(Date.now()),1000);
    return()=>clearInterval(timer);
  },[timed,task?.startedAt]);
  if(!task)return null;
  const Icon=taskIcon(task),value=task.batchProgress?`${task.batchProgress.completed}/${task.batchProgress.total}`:timed?elapsed(now-task.startedAt):`${Math.round(Math.max(0,Math.min(100,task.percent!)))}%`;
  return <button className="run-chip glass" title={`${name}\n${runTaskLabel(task.kind)}${stage?` · ${stage}`:''}`} aria-label={`${name} · ${value}`} onClick={()=>useUi.getState().navigateRun(task)}>
    <Icon size={14}/><span className="run-chip-name">{name}</span><span className="run-chip-value">{value}</span>
  </button>;
});

export function RunChips({monitorOpen,shift}:{monitorOpen:boolean;shift:number}){
  // 列表只订阅成员及顺序，单个进度更新只刷新对应小窗。
  const keys=useRunTasks(useShallow(s=>mergeRunTasks(s.tasks).map(keyOf)));
  const agentOpen=useUi(s=>s.agentOpen),galleryOpen=useUi(s=>s.galleryOpen);
  const ref=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{
    const el=ref.current,wrap=el?.parentElement,canvas=el?.closest('.canvas-wrap'),toggle=wrap?.querySelector('.sysmon-toggle');
    if(!keys.length||!el||!wrap||!canvas||!toggle)return;
    let frame=0,attempts=0,obstacles:Element[]=[];
    const measure=()=>{
      const bounds=canvas.getBoundingClientRect(),anchor=wrap.getBoundingClientRect(),button=toggle.getBoundingClientRect();
      const gap=parseFloat(getComputedStyle(el).getPropertyValue('--sp-2'));
      let right=anchor.left-gap,top=anchor.top;
      // 表盘在按钮与小窗之间；左侧不足一格时，小窗换到表盘下一行。
      if(right-bounds.left-gap<112){right=button.left-gap;top=anchor.bottom+gap;}
      let left=bounds.left+gap;
      for(const item of obstacles){
        const box=item.getBoundingClientRect(),css=getComputedStyle(item);
        if(!box.width||!box.height||css.display==='none'||css.visibility==='hidden'||box.bottom<=top||box.top>=top+30)continue;
        if(item.matches('.agent-panel,.gallery-dock'))right=Math.min(right,box.left-gap);
        else if(box.right<=right)left=Math.max(left,box.right+gap);
      }
      const desired=Math.min(keys.length,3)*148+Math.max(0,Math.min(keys.length,3)-1)*4+(keys.length>3?44:0);
      el.style.width=`${Math.max(0,Math.min(desired,right-left))}px`;
      el.style.right=`${anchor.right-right}px`;
      el.style.top=`${top-anchor.top}px`;
      // 沿用添加坞、视图条和生成栏的实测边界，不改变它们的位置。
      const height=el.getBoundingClientRect().height;
      for(const item of obstacles.filter(item=>item.matches('.gen-panel,.dock,.view-ctrl'))){
        const box=item.getBoundingClientRect();
        if(box.width&&box.left<right&&box.right>left&&box.top<top+height&&box.bottom>top)top=Math.max(bounds.top,box.top-height-gap);
      }
      el.style.top=`${top-anchor.top}px`;
    };
    const resize=new ResizeObserver(measure);
    [canvas,wrap].forEach(item=>resize.observe(item));
    const sync=()=>{
      const next=[...document.querySelectorAll('.agent-panel,.gallery-dock'),...canvas.querySelectorAll('.gen-panel,.dock,.view-ctrl')];
      if(next.length!==obstacles.length||next.some((item,i)=>item!==obstacles[i])){
        obstacles.forEach(item=>resize.unobserve(item));obstacles=next;obstacles.forEach(item=>resize.observe(item));
      }
      measure();
    };
    const find=()=>{sync();if(++attempts<30&&((agentOpen&&!obstacles.some(e=>e.matches('.agent-panel')))||(galleryOpen&&!obstacles.some(e=>e.matches('.gallery-dock')))))frame=requestAnimationFrame(find);};
    const onMotion=(event:Event)=>{if(event.target instanceof Element&&event.target.matches('.sysmon-wrap,.agent-panel,.gallery-dock,.gen-panel,.dock'))sync();};
    find();window.addEventListener('resize',sync);document.addEventListener('transitionend',onMotion,true);document.addEventListener('animationend',onMotion,true);
    return()=>{resize.disconnect();cancelAnimationFrame(frame);window.removeEventListener('resize',sync);document.removeEventListener('transitionend',onMotion,true);document.removeEventListener('animationend',onMotion,true);};
  },[keys.length,monitorOpen,shift,agentOpen,galleryOpen]);
  if(!keys.length)return null;
  return <div ref={ref} className="run-chips" aria-label="运行中的节点">
    {keys.slice(0,3).map(key=><RunChip key={key} taskKey={key}/>)}
    {keys.length>3&&<button className="run-chips-more glass" title={`另有 ${keys.length-3} 个运行节点，打开完整列表`} aria-label={`查看全部 ${keys.length} 个运行节点`} onClick={()=>useUi.setState(s=>({runWindowRequest:s.runWindowRequest+1}))}>+{keys.length-3}</button>}
  </div>;
}
