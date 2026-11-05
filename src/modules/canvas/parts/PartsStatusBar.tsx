import {memo} from 'react';
import {useRunTasks} from '../../../core/runControl';

/** 秒级进度直接订阅已有任务的字符串；不经父面板或后台视图会话广播。 */
export const PartsStatusBar = memo(function PartsStatusBar({nodeId,busy,chosen,ready}:{nodeId:string;busy:boolean;chosen:number;ready:number}) {
  const progress=useRunTasks(state=>state.tasks[`quick-panel:${nodeId}`]?.progress ?? '');
  return <span role="status">{busy&&progress?progress:`已选 ${chosen} · 就绪 ${ready}`}</span>;
});
