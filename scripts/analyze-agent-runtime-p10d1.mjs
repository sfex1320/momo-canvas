// 只读分析事先复制的账本；不读取真实正文到日志，不导入或执行 Agent Runtime。
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {spawnSync,execFileSync} from 'node:child_process';
import {performance} from 'node:perf_hooks';
import {cache,report,digest} from './p10d1-save-harness.mjs';
if(!global.gc){const r=spawnSync(process.execPath,['--expose-gc',...process.argv.slice(1)],{env:process.env,stdio:'inherit'});process.exit(r.status??1);}
const file=cache+'/real/agent-runtime.json',text=await readFile(file,'utf8'),shape=JSON.parse(text),runs=shape.v1;
assert(Array.isArray(runs));
const bytes=v=>Buffer.byteLength(JSON.stringify(v)??''),sum=a=>a.reduce((a,b)=>a+b,0),receipts=runs.flatMap(r=>r.goalSupervisor?.receipts??[]),receiptFields={};
for(const receipt of receipts)for(const [key,value] of Object.entries(receipt))receiptFields[key]=(receiptFields[key]??0)+bytes(value);
const runStats=runs.map(r=>({status:r.status,runBytes:bytes(r),supervisorBytes:bytes(r.goalSupervisor),receipts:r.goalSupervisor?.receipts?.length??0,receiptsBytes:bytes(r.goalSupervisor?.receipts)}));
const serialization=[];
for(let i=0;i<10;i++){
 global.gc();const before=process.memoryUsage(),t=performance.now();let serialized=JSON.stringify({v1:runs});const elapsedMs=performance.now()-t,after=process.memoryUsage();
 serialization.push({elapsedMs,chars:serialized.length,heapExtraBytes:after.heapUsed-before.heapUsed,rssDeltaBytes:after.rss-before.rss});serialized=null;
}
// 一次正常提交写 previous 备份和 next 主文件；用同尺寸快照近似双次序列化，包含两个字符串同时存活的上界。
global.gc();const baseline=process.memoryUsage(),started=performance.now();let backup=JSON.stringify({v1:runs}),current=JSON.stringify({v1:runs});
const pair={elapsedMs:performance.now()-started,chars:backup.length+current.length,heapExtraBytes:process.memoryUsage().heapUsed-baseline.heapUsed};backup=current=null;
const archiveStatuses=new Set(['succeeded','failed','canceled']),terminal=runs.filter(r=>archiveStatuses.has(r.status)),bodyBytes=sum(receipts.map(r=>bytes(r.request)+bytes(r.responseText)));
const storeSource=await readFile('src/core/agentRuntime/store.ts','utf8'),persistSource=await readFile('src/core/persist.ts','utf8');
const callSites=execFileSync('rg',['-n','changeAgentRuns?\\(','src/core/agentRuntime'],{encoding:'utf8'}).trim().split(/\r?\n/);
await report('agent-runtime-analysis',{source:'work/build-cache/p10d1/real/agent-runtime.json',sourceSHA256:digest(text),fileBytes:Buffer.byteLength(text),compactBytes:bytes(shape),runs:runs.length,statuses:runStats.reduce((a,r)=>(a[r.status]=(a[r.status]??0)+1,a),{}),supervisorReceipts:{count:receipts.length,totalBytes:sum(runStats.map(r=>r.receiptsBytes)),maxRunReceiptsBytes:Math.max(...runStats.map(r=>r.receiptsBytes)),maxSingleReceiptBytes:Math.max(...receipts.map(bytes)),fieldBytes:receiptFields,bodyBytes},topRuns:runStats.sort((a,b)=>b.runBytes-a.runBytes).slice(0,10),serialization,pair,frequency:{acceptedChangeCalls:1,saveJSONCallsPerAcceptedChange:2,debounceMs:0,coalescing:false,serialQueue:true,callSiteLines:callSites.length,observedWritesPerSecond:null,reason:'只分析副本及静态触发路径，没有监视运行中的应用；历史事件/updatedAt不能等同写盘次数。'},archiveEstimate:{terminalRuns:terminal.length,terminalBytes:sum(terminal.map(bytes)),retainedRuns:runs.length-terminal.length},sources:{store:digest(storeSource),persist:digest(persistSource)},limitations:['JSON.stringify是JS/IPC近似；未计Rust序列化、磁盘耗时及原生进程内存。','未执行changeAgentRuns的隔离克隆、排序、校验；实际提交的峰值和耗时可能更高。','没有对原账本或Agent工作线作任何代码/数据修改。']});
