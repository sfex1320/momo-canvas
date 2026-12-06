/** 调度排序和估算属于外围；资源上限仍使用执行器的核心规则。 */
import {schedulingPhases,readyCandidates} from './integ-execution-policy.mjs';
export function nextScheduled(pending,completed,running,concurrency,exclusive){
 return readyCandidates(pending,completed,running,concurrency,exclusive).sort((a,b)=>(b.estimatedMs??30000)-(a.estimatedMs??30000)||a.script.localeCompare(b.script))[0];
}
/** 与执行器共用分段/就绪/槽位规则；假定所选项全部执行，不猜测缓存命中或环境跳过。 */
export function estimatePlan(plan){
 const phases=schedulingPhases(plan),completed=new Set(),finished=new Set(),groups=new Map();
 for(const test of plan.tests){const name=test.baseScript??test.script;if(!groups.has(name))groups.set(name,[]);groups.get(name).push(test.script);}
 const buildWallMs=plan.args.includes('--skip-build')&&!plan.requiresDist?0:(plan.args.includes('--skip-build')?[plan.buildEstimates?.build??30000]:Object.values(plan.buildEstimates??{tsc:30000,build:30000})).reduce((n,v)=>n+v,0);
 let wall=buildWallMs,totalWorkMs=buildWallMs,maxParallel=0;const phaseMs=[];
 for(const [index,tests]of phases.entries()){
  const pending=[...tests],running=[],start=wall;
  while(pending.length||running.length){
   let next;while((next=nextScheduled(pending,completed,running.map(r=>r.test),plan.concurrency,index===1))){pending.splice(pending.indexOf(next),1);const ms=next.estimatedMs??30000;running.push({test:next,end:wall+ms});totalWorkMs+=ms;maxParallel=Math.max(maxParallel,running.length);}
   if(!running.length)throw Error('无法估算前置生产者：'+pending.map(t=>t.script).join('、'));
   wall=Math.min(...running.map(r=>r.end));
   for(let i=running.length-1;i>=0;i--)if(running[i].end===wall){const {test}=running.splice(i,1)[0];finished.add(test.script);const base=test.baseScript??test.script;if(groups.get(base).every(name=>finished.has(name)))completed.add(base);}
  }phaseMs.push(wall-start);
 }
 const bundleCheckMs=plan.quick?(plan.bundleEstimate?.estimatedMs??180000):0;
 return {speed:plan.speed,logicalCores:plan.logicalCores,concurrency:plan.concurrency,portRange:[plan.port,plan.portEnd],exclusivePosition:'last',logicalTests:groups.size,queueItems:plan.tests.length,estimatedWallMs:wall+bundleCheckMs,bundleCheckBudgetMs:bundleCheckMs,bundleEstimate:plan.bundleEstimate,...(plan.quick?{quick:plan.quick}:{}),totalWorkMs,averageParallelism:wall?totalWorkMs/wall:0,maxParallel,buildWallMs,parallelWallMs:phaseMs[0],exclusiveWallMs:phaseMs[1],durationSources:Object.fromEntries(['cache','seq-durations','fallback-30s'].map(source=>[source,plan.tests.filter(t=>t.durationSource===source).length])),unknownDurations:plan.tests.filter(t=>t.durationSource==='fallback-30s').map(t=>t.script),assumption:'所选项全部执行，不扣除缓存命中或未启用的原生项；缺耗时的项按30秒，忽略负载变化及调度开销；快档静态预检按完整所选入口数量与历史耗时估算'};
}
