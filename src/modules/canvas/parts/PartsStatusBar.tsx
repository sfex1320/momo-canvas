import {memo} from 'react';
import {useRunTasks} from '../../../core/runControl';
import {RECOGNITION_SLOW_MS} from '../../../core/quickElements';
import {useBoard} from '../../../core/stores/boardStore';
import type {ImageData} from '../../../core/types';
import {pushError} from '../../../core/stores/uiStore';
import {errMsg} from '../../../core/utils';
import {useEmptyPartTextFonts} from './useEmptyPartTextFonts';

function EmptyPartTextFonts({nodeId,busy}:{nodeId:string;busy:boolean}) {
  const job=useBoard(s=>(s.nodes.find(n=>n.id===nodeId)?.data as ImageData|undefined)?.quickElementJob);
  useEmptyPartTextFonts(job,busy,fn=>{void fn().catch(e=>pushError('拆件字体',errMsg(e)));});return null;
}

export type PartsRecognitionAttempt={kind:'plan'|'describe';jobId:string;startedAt:number;state:'running'|'failed'};
/** 秒级进度直接订阅已有任务的字符串；不经父面板或后台视图会话广播。 */
export const PartsStatusBar = memo(function PartsStatusBar({nodeId,busy,chosen,ready,recognition,onRetry}:{nodeId:string;busy:boolean;chosen:number;ready:number;recognition?:PartsRecognitionAttempt;onRetry?:()=>void}) {
  const progress=useRunTasks(state=>Object.values(state.tasks).find(t=>t.nodeId===nodeId&&t.kind==='元素快速拆件')?.progress??state.tasks[`quick-panel:${nodeId}`]?.progress??'');
  const retry=recognition&&(recognition.state==='failed'||Date.now()-recognition.startedAt>=RECOGNITION_SLOW_MS);
  return <div className="qe-status"><EmptyPartTextFonts nodeId={nodeId} busy={busy}/><span role="status">{busy&&progress?progress:`已选 ${chosen} · 就绪 ${ready}`}</span>{retry&&<button className="btn sm" onClick={onRetry}>换模型重试</button>}</div>;
});
