import {useEffect,useState} from 'react';
import type {AgentRuntimeRun} from '../../core/types';
import {snapshotAgentCanvasProject as snapshotAgentProjectCheckpoint,restoreAgentCanvasProject as restoreAgentProjectCheckpoint} from '../../core/agentRuntime/canvasBridge';

/** 原稳定项目的恢复握手；不把旧run复制回来，也不自动重新执行未知生成。 */
export function AgentProjectCheckpointControls({run,busy,onBoard,act}:{run:AgentRuntimeRun;busy:boolean;onBoard:boolean;act:(fn:()=>Promise<unknown>)=>void}){
 const [notice,setNotice]=useState('');useEffect(()=>setNotice(''),[run.id,run.revision]);if(!run.applied)return null;const cp=run.projectCheckpoint,disabled=busy||!onBoard||['running','planning','canceled'].includes(run.status);
 return <details className="agent-input-controls"><summary>项目保存与恢复</summary><small>核对原任务、节点、预算账本和本地文件。恢复不会覆盖新编辑，也不自动重投生成。</small><button className="btn sm" disabled={disabled} onClick={()=>act(async()=>{setNotice('');const saved=await snapshotAgentProjectCheckpoint(run.id);setNotice(`已保存原项目版本 ${saved.revision}，核对 ${saved.assets.length} 份文件；新增生成0。`);})}>保存稳定项目检查点</button>{cp?<><small>原检查点：版本 {cp.revision} · {new Date(cp.createdAt).toLocaleString()}</small>{cp.revision!==run.revision?<small>检查点属于旧版本；保留原来源，请先保存当前版本。</small>:null}<button className="btn sm" disabled={disabled||cp.revision!==run.revision} onClick={()=>act(async()=>{setNotice('');const restored=await restoreAgentProjectCheckpoint(run.id,cp.id);setNotice(`已核对恢复原项目：待执行 ${restored.pendingTaskIds.length} 项，未知结果 ${restored.unresolvedTaskIds.length} 项；未提交生成。`);})}>核对恢复原项目</button></>:null}{notice?<p role="status">{notice}</p>:null}</details>;
}
