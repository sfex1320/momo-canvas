/** 连续渐变专用协议；部分结果只校验完整性，完整矩阵仍由原分类器判定。 */
import {classifyContinuous,continuousKnownFailures} from './p13-integ-policy.mjs';

export const continuousFixtureNames=['qihang','frame','vertical','newyear','arch'];
export const continuousCaseIds=continuousFixtureNames.flatMap(name=>['auto','2','4','8'].map(color=>name+'/'+color));
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b),sorted=rows=>[...rows].sort();
const crashes=log=>/\b(?:TypeError|ReferenceError|SyntaxError|RangeError|ENOENT|EACCES)\b/.test(log);
const group=row=>row.name+'/'+row.colorCount;

export function classifyContinuousShard(report,execution,log=''){
 const validation={complete:false,caseResultsMatch:false,failuresMatch:false,childrenMatch:false,crashed:crashes(log)};
 try{
  const {index,count}=execution.shard??{};
  if(!Number.isSafeInteger(index)||!Number.isSafeInteger(count)||count<1||index<0||index>=count)throw Error('无效的连续渐变分片编号');
  const cases=continuousCaseIds.filter((_,i)=>i%count===index);
  if(report?.schemaVersion!==1||!same(report.shard,{index,count})||!same(report.caseIds,cases)||!Array.isArray(report.rows)||!Array.isArray(report.failures)||!Array.isArray(report.children))throw Error('连续渐变分片报告缺失或协议不符');
  const rows=report.rows,ids=rows.map(group),results=execution.caseResults??[],children=report.children;
  const gates=['gradient','stops','falseEdges','scanned','narrowBands','mae','snapshot','candidate','pureBudget','svg'];
  validation.complete=same(sorted(ids),sorted(cases))&&new Set(ids).size===ids.length&&rows.every(r=>gates.every(g=>typeof r.gates?.[g]==='boolean')&&Object.values(r.gates).every(v=>typeof v==='boolean')&&r.audit?.ok===r.gates.svg&&(r.name!=='qihang'||['gradientObjects','objects','anchors'].every(g=>typeof r.gates[g]==='boolean'))&&(r.name!=='arch'||typeof r.gates.buildings==='boolean'));
  validation.caseResultsMatch=results.length===cases.length&&new Set(results.map(r=>r.case)).size===results.length&&rows.every(r=>results.some(c=>c.case===group(r)&&c.status===(Object.values(r.gates??{}).some(p=>!p)?'failed':'passed')));
  const failures=rows.flatMap(r=>Object.entries(r.gates??{}).filter(([,pass])=>!pass).map(([gate])=>group(r)+': '+gate));
  validation.failuresMatch=same(sorted(failures),sorted(report.failures));
  validation.childrenMatch=children.length===cases.length&&new Set(children.map(c=>c.case)).size===children.length&&rows.every(r=>children.some(c=>c.case===group(r)&&!c.signal&&!c.error&&!c.reportError&&!c.crashed&&c.exitCode===(Object.values(r.gates??{}).some(p=>!p)?1:0)));
  validation.crashed ||= children.some(c=>c.crashed||c.signal||c.error||c.reportError);
  const clean=Object.entries(validation).every(([key,value])=>key==='crashed'?!value:value)&&!execution.timedOut&&!execution.signal&&!execution.error&&!execution.notRun;
  const expected=new Map(continuousKnownFailures.map(r=>[r.group,sorted(r.gates)]));
  const failed=rows.filter(r=>Object.values(r.gates??{}).some(p=>!p));
  const known=failed.every(r=>same(sorted(Object.entries(r.gates).filter(([,pass])=>!pass).map(([gate])=>gate)),expected.get(group(r))));
  const code=execution.code??execution.exitCode;
  const status=clean&&code===0&&!failed.length?'passed':clean&&code===1&&failed.length&&known?'expected-failure':'failed';
  return {status,continuousValidation:validation};
 }catch(error){return {status:'failed',continuousValidation:validation,matrixError:error.message};}
}

/** 不接受局部矩阵冒充完整结果；子进程仍逐项核对，按原五个夹具归并退出码。 */
export function mergeContinuousShards(executions){
 try{
  const count=executions[0]?.shard?.count;
  if(!Number.isSafeInteger(count)||executions.length!==count||!Array.from({length:count},(_,i)=>i).every(index=>executions.filter(r=>r.shard?.count===count&&r.shard.index===index).length===1))throw Error('连续渐变分片缺失、重复或总数不一致');
  for(const execution of executions){
   const checked=classifyContinuousShard(execution.continuousResult,execution,execution.continuousValidation?.crashed?'TypeError: 分片崩溃':''),valid=!checked.matrixError&&Object.entries(checked.continuousValidation).every(([key,value])=>key==='crashed'?!value:value),failed=execution.continuousResult?.rows.some(r=>Object.values(r.gates??{}).some(p=>!p));
   // 未知质量失败仍保留完整矩阵诊断；只有协议、退出或崩溃异常才提前拒绝。
   if(!valid||execution.caseResultsError||execution.timedOut||execution.signal||execution.error||execution.notRun||(execution.code??execution.exitCode)!==(failed?1:0)||!['passed','expected-failure','failed'].includes(execution.status))throw Error('连续渐变分片未通过完整性检查：'+execution.script);
  }
  const all=executions.flatMap(r=>r.continuousResult.rows),rows=continuousCaseIds.map(id=>all.find(r=>group(r)===id));
  const children=executions.flatMap(r=>r.continuousResult.children),failures=executions.flatMap(r=>r.continuousResult.failures);
  const exits=continuousFixtureNames.map(name=>({name,exitCode:children.some(c=>c.case.startsWith(name+'/')&&c.exitCode!==0)?1:0}));
  const code=executions.every(r=>(r.code??r.exitCode)===0)?0:1;
  return {...classifyContinuous({rows,failures,exits},'',{code}),continuousShardValidation:{complete:true,count,cases:all.length}};
 }catch(error){return {status:'failed',matrixError:error.message,continuousShardValidation:{complete:false}};}
}
