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

/** 长任务只增加时限；独占由实际计时、原生资源及不可改道写入决定。 */
export function testExecutionPolicy(script){
 const timingSensitive=script==='test-vector-reference-redraw-budget.mjs';
 const timeoutMs=/^test-vector-(?:optimize-visual-scan|structured-stage-cache)\.mjs$/.test(script)?3600000:/^test-vector-structured-(?:refit|stage-cache-bench|stage-cache-baseline)\.mjs$/.test(script)?600000:/continuous-gradient-real|snapshot-fixtures|structure-optimize-alpha-real/.test(script)?1800000:300000;
 const exclusive=timingSensitive;
 return {timeoutMs,timingSensitive,exclusive,...(timingSensitive?{timingReason:'100ms 运行中取消计时敏感；失败仅重试一次，两次结果独立记录'}:{})};
}
export async function runWithTimingRetry(script,run,onRetry=()=>{}){
 const first=await run(1);if(!testExecutionPolicy(script).timingSensitive)return first;
 const timingAttempts=[{attempt:1,...first}];
 if(first.code!==0){await onRetry(first);timingAttempts.push({attempt:2,...await run(2)});}
 const last=timingAttempts[timingAttempts.length-1];
 return {...last,timingSensitive:true,timingAttempts,passedAfterRetry:timingAttempts.length===2&&last.code===0};
}

/** P14：只影响执行策略；业务测试范围和断言不变。 */
export const policyVersion=3;
export const fixtureRoots=['work/build-cache/parts-fixtures','work/build-cache/vector-samples','work/vector-quality','转矢量测试','docs/qa'];
export const fixtureExcludes=['docs/qa/p14/r1','docs/qa/p14/r2','docs/qa/p14/r3a']; // 驱动证据不是业务基线，避免证据文件给自身指纹加输入。
export const sharedServers=new Set(['test-parts-popover-runtime.mjs','test-parts-p9a-runtime.mjs','test-planar-step-runtime.mjs','test-vector-rebuild-ui.mjs']);
export const smokeTests={
 'test-p13-integ-driver.mjs':'驱动清单、前置生产者和严格失败分类',
 'test-p13-integration-runtime.mjs':'拆件识别→重绘→文字→组装→PSD/PDF/SVG 导出合同，模型和原生 IPC 使用桩',
 'test-vector-structure-optimize.mjs':'实际结构化管线→优化→候选验证→前后切换',
 'test-vector-parts-vision-runtime.mjs':'识别→部件→真实模块 Worker→矢量结果，视觉模型使用桩',
 'test-parts-vector-runner-runtime.mjs':'拆件→虚拟矢量宿主→运行→回填',
 'test-run-chips-runtime.mjs':'运行任务→提示节点→UI 状态',
 'test-run-flow-outcome.mjs':'上游生产者→流程执行→本轮结果判定',
};
// 这些测试/辅助文件的历史固定输出不能在本任务中重写，保留原路径并独占执行。
export const serialModules={
 'scripts/p11-runtime-harness.mjs':'固定 work/build-cache/p11-w6/runtime 及共享生成入口',
 'scripts/qa/structured-simplify-utils.mjs':'固定结构化历史缓存/入口',
 'scripts/test-parts-core-perf-runtime.mjs':'前后计时对照不得与重测试重叠',
 'scripts/test-parts-fingerprint.mjs':'固定 p11-w6/fingerprint 缓存',
 'scripts/test-parts-box-lock-runtime.mjs':'固定 p11-w2/box-lock 缓存',
 'scripts/test-parts-comfy-runtime.mjs':'固定 p11-w5/comfy-ui 缓存',
 'scripts/test-parts-mask-runtime.mjs':'固定 qa/p10b 入口和导出文件',
 'scripts/test-parts-nomask-fill.mjs':'固定 p11-w2 证据文件',
 'scripts/test-run-chips-runtime.mjs':'固定 p13-runchips 入口',
 'scripts/test-vector-palette-worker-runtime.mjs':'固定 p13-perf/palette-worker 缓存',
 'scripts/test-vector-rebuild-media.mjs':'固定历史 review-independent-media 模块与证据',
 'scripts/test-vector-rebuild-svg.mjs':'固定历史 review-independent-svg 证据',
 'scripts/test-vector-reference-projective-faces.mjs':'固定投影 faces .build 目录',
 'scripts/bench-vector-vspeed.mjs':'固定 cpuprofile 路径及性能测量',
 'scripts/test-vector-svg-structure.mjs':'固定 work/build-cache/svg-structure/objects-test.mjs',
 'scripts/test-vector-text-plan.mjs':'固定 work/agent-runs 历史证据文件',
};
// 已逐项核对完整写入链：环境变量覆盖全部输出，或原审计实际命中只读/未执行分支。
export const parallelModules={
 'scripts/test-parts-comfy-engine.mjs':{reason:'esbuild write:false，模块从 data URL 导入，无共享文件写入'},
 'scripts/test-vector-reference.mjs':{reason:'只读源码，协议包保留内存；实际文件操作是内存桩'},
 'scripts/test-vector-reference-redraw-editor-ui.mjs':{reason:'证据、Chrome profile/cache/downloads 全部位于已有环境根；公共 TMP 仅建目录，无固定文件',environment:{VECTOR_REFERENCE_EDITOR_EVIDENCE_DIR:'.'}},
 'scripts/test-parts-text-quality.mjs':{reason:'固定 parts-fixtures 目录仅 readdir/readFile；输出经现有 CACHE/EVIDENCE 隔离',environment:{MOMO_QA_CACHE:'.',MOMO_QA_EVIDENCE:'.'}},
 'scripts/test-vector-structured-parity.mjs':{reason:'固定历史文件只在显式 --record-v2/--record-v3 分支写入；驱动不传 record，常规输出全部走 MOMO_QA_CACHE',environment:{MOMO_QA_CACHE:'.'}},
};
// 后续 R3b–R3d 采用这里的精确 case id；本轮不启用真实测试分片。
export const expectedCaseFailures={
 'test-vector-structured-stage-cache.mjs':[
  {case:'画板 1 · 六色',reason:'eccc189 同样拒绝：结构化重绘结果超过 20MB',expectedErrors:['结构化重绘结果超过 20MB']},
  {case:'画板 2 · 六色',reason:'eccc189 同样拒绝：part-shoelace-2-lace-7 无填充轮廓',expectedErrors:['part-shoelace-2-lace-7','无填充轮廓']},
 ],
};
// 明确无外部夹具的纯协议检查；未声明的测试保守读取全部已知夹具根。
export const testOverrides={
 'test-run-flow-outcome.mjs':{fixtures:[]},
 'test-run-task-coverage.mjs':{fixtures:[]},
 'test-p13-integ-driver.mjs':{fixtures:[],alwaysRun:true},
 'test-vector-optimize-visual-scan.mjs':{shards:{normal:4,full:8}},
 'test-vector-continuous-gradient-real.mjs':{shards:{normal:10,full:20}}, // 20 个完整用例；全速每片一项，预期失败仍按完整矩阵逐门判定。
 'test-parts-pdf-font-fallback.mjs':{nativeResources:false}, // 只有 #native 项才实际调用 cargo。
 'test-vector-structured-stage-cache.mjs':{shards:{normal:8,full:34}}, // 普通每片4–5项，全速每片1项；单元检查仅0片执行。
};
export const producerOutputs={
 'test-parts-text-color-real.mjs':{test:'test-parts-text-color-real.mjs',path:'color-real.json'},
 'test-vector-structure-optimize-real.mjs':{test:'test-vector-structure-optimize-real.mjs',path:'autumn-compact.json'},
 'test-vector-reference-projective-integration.mjs':{cache:'projective-fixture'},
 'p13-vguard-snapshot-fixtures.mjs':{test:'p13-vguard-snapshot-fixtures.mjs',path:''},
};
