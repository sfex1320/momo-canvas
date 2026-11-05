import type { AgentRuntimeRun } from '../types';

/** 探活失败必须停在提交意图与预算占用之前。 */
export async function assertAgentComfyReachable(host:string,ping:(h:string)=>Promise<{ok:boolean;err?:string}>,assertCurrent?:()=>void):Promise<void>{
 const result=await ping(host);
 if(!result.ok)throw Error(`本地ComfyUI当前不可达（${(result.err?.trim()||'服务未响应').slice(0,240)}），未写提交意图，未占用调用或子预算`);
 assertCurrent?.();
}

/** 与质量返工相同的下游闭包；已处置任务不触发探活。 */
export function agentComfyTasksInClosure(run:Pick<AgentRuntimeRun,'tasks'>,taskId:string,disposed?:(id:string)=>boolean):boolean{
 const affected=new Set([taskId]);let changed=true;
 while(changed){changed=false;for(const t of run.tasks)if(!affected.has(t.id)&&t.dependsOn.some(id=>affected.has(id))){affected.add(t.id);changed=true;}}
 return run.tasks.some(t=>affected.has(t.id)&&t.kind==='comfy'&&!disposed?.(t.id));
}
