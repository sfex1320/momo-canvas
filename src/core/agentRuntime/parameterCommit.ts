/** 原参数事务共用提交顺序；不持有store、锁、预算或第二执行器。 */
export type AgentParameterCommitPorts<I>={phase:(intent:I)=>string;appliedPhase:string;guard:(intent:I,signal:AbortSignal)=>void;flush:()=>Promise<void>;saveBoard:(intent:I,signal:AbortSignal)=>Promise<void>;publish:(intent:I,signal:AbortSignal)=>Promise<void>;verify:(intent:I,signal:AbortSignal)=>Promise<void>;current:(intent:I)=>I;conflict:(intent:I,error:unknown)=>Promise<void>};
export function createAgentParameterCommit<I>(p:AgentParameterCommitPorts<I>){return async(i:I,s:AbortSignal):Promise<I>=>{
 p.guard(i,s);
 if(p.phase(i)===p.appliedPhase){await p.flush();p.guard(i,s);await p.saveBoard(i,s);}
 p.guard(i,s);if(p.phase(i)!=='board_saved')throw Error('参数更新尚未保存原画布');
 await p.publish(i,s);
 try{await p.verify(i,s);return p.current(i);}catch(error){if(!s.aborted)await p.conflict(i,error);throw error;}
 };}
