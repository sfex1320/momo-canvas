/** 最终回归的依赖与失败分类；预期失败保留非零码，绝不计为通过。 */
export const suiteOnly={
 'test-parts-p5b-suite.mjs':'旧总控含 Python/默认构建；逐叶子执行',
 'test-parts-p6b-suite.mjs':'旧总控含 Python/默认构建；逐叶子执行',
 'test-parts-p6c-suite.mjs':'旧总控含默认构建；逐叶子执行',
 'test-parts-p11-regression.mjs':'旧总控读取外部工作区与 AppData；逐叶子执行',
 'test-parts-w5-regression.mjs':'旧总控读取外部工作区与 AppData；逐叶子执行',
 'test-parts-selection-regressions.mjs':'旧总控含 AppData Python；逐叶子执行',
 'test-p13-perf-suite.mjs':'重复叶子并覆盖旧证据；逐叶子执行',
 'test-vector-vspeed-suite.mjs':'重复叶子并含默认构建；逐叶子执行',
};
export const dependencies={
 'test-parts-text-quality-runtime.mjs':['test-parts-text-color-real.mjs'],
 'test-vector-structure-optimize-ui.mjs':['test-vector-structure-optimize-real.mjs'],
 'test-vector-reference-projective-integration-ui.mjs':['test-vector-reference-projective-integration.mjs'],
 'test-vector-vguard-snapshot-real.mjs':['p13-vguard-snapshot-fixtures.mjs'],
};
export const historicalFailures={
 'test-vector-structured-joints.mjs':{reason:'缺历史画板 1.png',signature:'ENOENT[\\s\\S]*转矢量测试[\\s\\S]*画板 1\\.png'},
 'test-vector-structured-manual.mjs':{reason:'缺历史画板 1.png',signature:'ENOENT[\\s\\S]*转矢量测试[\\s\\S]*画板 1\\.png'},
 'test-vector-structured-refit.mjs':{reason:'缺历史画板 1.png',signature:'ENOENT[\\s\\S]*转矢量测试[\\s\\S]*画板 1\\.png'},
 'test-vector-svg-audit.mjs':{reason:'缺 11 份真实 V2 SVG 夹具（当前为 0）；其余四个审计用例通过',fixtureAssertion:true,signature:'真实 V2 duck-192[\\s\\S]*ℹ pass 4[\\s\\S]*ℹ fail 1[\\s\\S]*0 !== 11[\\s\\S]*actual: 0,[\\s\\S]*expected: 11'},
 'test-parts-clean.mjs':{reason:'缺 P9b 冻结 partsClean.ts 历史源码夹具',signature:'ENOENT[\\s\\S]*p9b[\\s\\S]*partsClean\\.ts'},
 'test-parts-mask.mjs':{reason:'缺历史去字夹具 notext-p02.png',signature:'ENOENT[\\s\\S]*notext-p02\\.png'},
 'test-vector-alpha-native.mjs':{reason:'缺历史 duck-2880 / 画板原图',signature:'ENOENT[\\s\\S]*(duck-2880|画板)'},
 'test-vector-structured-automatic.mjs':{reason:'缺画板原图及历史语义证据',signature:'缺少本机证据目录'},
 'test-vector-structured-parity.mjs':{reason:'缺画板原图及历史语义证据',signature:'缺少本机证据目录'},
 'test-vector-structured-simplify.mjs':{reason:'缺历史 duck-192.png',signature:'ENOENT[\\s\\S]*duck-192\\.png'},
 'test-vector-svg-structure.mjs':{reason:'缺历史 duck-192.png',signature:'ENOENT[\\s\\S]*duck-192\\.png'},
 'test-run-task-coverage.mjs':{reason:'已知长任务登记清单与当前源码不一致',signature:'AssertionError'},
};
// 每组的门逐项匹配；表外门或缺结果文件均属于意外失败。
export const continuousKnownFailures=[
 {
  "group": "newyear/auto",
  "gates": [
   "falseEdges"
  ]
 },
 {
  "group": "newyear/4",
  "gates": [
   "falseEdges"
  ]
 },
 {
  "group": "arch/auto",
  "gates": [
   "buildings",
   "falseEdges"
  ]
 },
 {
  "group": "arch/2",
  "gates": [
   "buildings",
   "falseEdges"
  ]
 },
 {
  "group": "arch/4",
  "gates": [
   "buildings",
   "falseEdges"
  ]
 },
 {
  "group": "arch/8",
  "gates": [
   "buildings",
   "falseEdges"
  ]
 }
];
export const nativeGroups={
 'test-parts-text-groups.mjs':'rust',
 'test-parts-pdf-layers.mjs':'rust',
 'test-vector-gpu-real.mjs':'gpu',
 'p12-text-real-e2e.mjs':'python',
 'test-parts-pdf-font-fallback.mjs#native':'rust',
};
export function orderTests(names){
 const result=[],seen=new Set(),active=new Set();
 const visit=name=>{if(seen.has(name))return;if(active.has(name))throw Error('循环依赖：'+name);active.add(name);for(const dep of dependencies[name]??[])visit(dep);active.delete(name);seen.add(name);result.push(name);};
 for(const name of names)visit(name);return result;
}
export function classifyExit(script,result,log){
 if(result.notRun)return 'not-run';
 if(result.code===0)return 'passed';
 const known=historicalFailures[script];
 const unrelated=/TypeError|ReferenceError|SyntaxError|RangeError/.test(log)||script!=='test-run-task-coverage.mjs'&&/AssertionError/.test(log)&&!(known?.fixtureAssertion&&/ℹ tests 5[\s\S]*ℹ pass 4[\s\S]*ℹ fail 1/.test(log)&&!log.includes('ℹ fail 2'));
 return !result.timedOut&&!unrelated&&known&&new RegExp(known.signature).test(log)?'expected-failure':'failed';
}

/** 真实矩阵只认可完整20组与已登记的失败门；子进程崩溃、缺行、未知门一律失败。 */
export function classifyContinuous(result,log,exit,known=continuousKnownFailures){
 const expected=new Map(known.map(r=>[r.group,[...r.gates].sort()])),fixtures=['qihang','frame','vertical','newyear','arch'],colors=['auto','2','4','8'];
 const rows=(result.rows??[]).map(r=>{const failed=Object.entries(r.gates??{}).filter(([,pass])=>!pass).map(([gate])=>gate).sort(),group=r.name+'/'+r.colorCount;return {group,failedGates:failed,status:!failed.length?'passed':JSON.stringify(expected.get(group))===JSON.stringify(failed)?'expected-failure':'failed'};});
 const complete=rows.length===20&&fixtures.every(f=>colors.every(c=>rows.filter(r=>r.group===f+'/'+c).length===1));
 const failures=rows.flatMap(r=>r.failedGates.map(g=>r.group+': '+g)).sort();
 const failuresMatch=JSON.stringify(failures)===JSON.stringify([...(result.failures??[])].sort());
 const exits=result.exits??[],childrenMatch=exits.length===fixtures.length&&fixtures.every(f=>{const child=exits.filter(e=>e.name===f);return child.length===1&&child[0].exitCode===(rows.some(r=>r.group.startsWith(f+'/')&&r.failedGates.length)?1:0);});
 const crashed=/\b(?:TypeError|ReferenceError|SyntaxError|RangeError|ENOENT|EACCES)\b/.test(log);
 const clean=complete&&failuresMatch&&childrenMatch&&!crashed&&!exit.timedOut;
 const status=clean&&exit.code===0&&!failures.length?'passed':clean&&exit.code===1&&rows.some(r=>r.status==='expected-failure')&&rows.every(r=>r.status!=='failed')?'expected-failure':'failed';
 return {status,matrix:rows,matrixValidation:{complete,failuresMatch,childrenMatch,crashed},matrixFailures:result.failures};
}

/** 慢拟合单独给十分钟；可见块实图矩阵与其他实图套件一样显式留足时间。 */
export function testExecutionPolicy(script){
 const timingSensitive=script==='test-vector-reference-redraw-budget.mjs';
 const timeoutMs=script==='test-vector-optimize-visual-scan.mjs'?3600000:script==='test-vector-structured-refit.mjs'?600000:/continuous-gradient-real|snapshot-fixtures|structure-optimize-alpha-real/.test(script)?1800000:300000;
 return {timeoutMs,timingSensitive,...(timingSensitive?{timingReason:'100ms 运行中取消计时敏感；失败仅重试一次，两次结果独立记录'}:{})};
}
export async function runWithTimingRetry(script,run,onRetry=()=>{}){
 const first=await run(1);if(!testExecutionPolicy(script).timingSensitive)return first;
 const timingAttempts=[{attempt:1,...first}];
 if(first.code!==0){await onRetry(first);timingAttempts.push({attempt:2,...await run(2)});}
 const last=timingAttempts[timingAttempts.length-1];
 return {...last,timingSensitive:true,timingAttempts,passedAfterRetry:timingAttempts.length===2&&last.code===0};
}
