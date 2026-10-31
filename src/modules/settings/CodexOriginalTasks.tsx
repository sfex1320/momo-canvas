import {useState} from 'react';
import {codexOriginalTasks} from '../../core/codexBridge';
import {collectOriginalCodexGallery} from '../../core/codexRecovery';
import type {CodexOriginalInventory} from '../../core/types';
import {errMsg} from '../../core/utils';
export function CodexOriginalTasks(){
 const[data,setData]=useState<CodexOriginalInventory>(),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const read=async()=>{setBusy(true);setMessage('');try{setData(await codexOriginalTasks())}catch(e){setMessage(errMsg(e))}finally{setBusy(false)}};
 return <details><summary>原图片任务与结果恢复</summary><small>读取本机原任务回执。取回原版本不会新增生成；未保存原turn的旧任务保持待核对。</small><button className="btn sm" disabled={busy} onClick={()=>void read()}>读取原任务记录</button>{data?.records.length===0?<p>暂无可恢复记录。旧图片会话映射不能替代原任务回执。</p>:null}{data?.errors.map(e=><p key={e.id} role="status">原记录 {e.id}：{e.message}；其余原任务可继续核对。</p>)}{data?.records.map(r=><div key={r.id}><small>{new Date(r.createdAt).toLocaleString('zh-CN')} · {r.id} · {r.state}</small><p>{r.prompt.slice(0,180)}</p><button className="btn sm" disabled={busy||!r.turnId} onClick={()=>{setBusy(true);setMessage('');void collectOriginalCodexGallery(r).then(result=>setMessage(result.restored?`原结果已存入图库，共${result.assetIds.length}项，新增生成0次。`:`原任务状态：${result.state}，保留待核对。`)).catch(e=>setMessage(errMsg(e))).finally(()=>setBusy(false));}}>查询并取回原结果到图库</button><small>仅保存原版本；当前节点与采用版本保持不变。</small></div>)}{message?<p role="status">{message}</p>:null}</details>;
}
