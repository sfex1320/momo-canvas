export function schedulingPhases(plan){
 const exclusive=new Set(plan.tests.filter(t=>t.lane==='serial').map(t=>t.baseScript??t.script));let changed=true;
 while(changed){changed=false;for(const t of plan.tests)if(!exclusive.has(t.baseScript??t.script)&&t.dependencies.some(d=>exclusive.has(d))){exclusive.add(t.baseScript??t.script);changed=true;}}
 return [plan.tests.filter(t=>!exclusive.has(t.baseScript??t.script)),plan.tests.filter(t=>exclusive.has(t.baseScript??t.script))];
}
/** 槽位、浏览器上限和依赖就绪影响测试结果，必须进入执行指纹。 */
export function readyCandidates(pending,completed,running,concurrency,exclusive){
 if(running.length>=(exclusive?1:concurrency.jobs))return [];
 const browsers=running.filter(t=>t.lane==='browser').length;
 return pending.filter(t=>t.dependencies.every(d=>completed.has(d))&&(exclusive||t.lane!=='browser'||browsers<concurrency.browserJobs));
}
