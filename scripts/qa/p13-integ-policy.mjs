/** 最终回归的依赖与失败分类；预期失败保留非零码，绝不计为通过。 */
// 兼容旧调用方；默认全收录，真实环境排除逐项登记于 p18-integ-outside.json。
export const suiteOnly={};
export const dependencies={
 'test-parts-text-quality-runtime.mjs':['test-parts-text-color-real.mjs'],
 'test-vector-structure-optimize-ui.mjs':['test-vector-structure-optimize-real.mjs'],
 'test-vector-reference-projective-integration-ui.mjs':['test-vector-reference-projective-integration.mjs'],
 'test-vector-vguard-snapshot-real.mjs':['p13-vguard-snapshot-fixtures.mjs'],
};
export const historicalFailures={};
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
export function classifyExit(script,result,log,registry=historicalFailures){
 if(result.notRun)return 'not-run';
 if(result.code===0)return 'passed';
 const known=registry[script];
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
export const policyVersion=4;
// 文件名计时规则由驱动与守卫共用；保持原匹配行为。
export const timingNamePattern=/perf|benchmark|bench|vspeed-timings|redraw-budget/;
// 并发例外用“门限Nms、实测Mms”记录至少五倍余量与来源，守卫核对门限并反查过期登记。
export const timingGateParallelAllowed={
 'test-enhance-seedvr.mjs':'executionMs 门限120000ms；regression3.log:237 整项实测22080ms（作为门内耗时保守上界），余量5.43倍；本门另用虚拟时钟区分媒体回传与执行归因。',
};
export const fixtureRoots=['work/build-cache/parts-fixtures','work/build-cache/vector-samples','work/vector-quality','转矢量测试','docs/qa','work/build-cache/p14/upscale-fixtures','work/build-cache/p16-fixtures'];
export const fixtureExcludes=['docs/qa/p14/r1','docs/qa/p14/r2','docs/qa/p14/r3a']; // 驱动证据不是业务基线，避免证据文件给自身指纹加输入。
export const sharedServers=new Set(['test-parts-popover-runtime.mjs','test-parts-p9a-runtime.mjs','test-planar-step-runtime.mjs','test-vector-rebuild-ui.mjs']);
export const smokeTests={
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
 'test-parts-font-match-runtime.mjs':{lane:'serial'}, // 长任务≤50ms、首次两行匹配≤15000ms，12路负载曾达52ms/18.0秒，必须独占计时。
 'test-vector-structure-optimize-real.mjs':{lane:'serial'}, // 优化墙钟占比≤30%；AGENTS记录12路并发下30.08%、单独复跑22.2%/27.6%，不能并发。
 'test-vector-structure-optimize-ui.mjs':{lane:'serial'}, // 依赖结构优化实测结果，与实测一起独占，避免并发争用改变结果。
 'test-agent-run-main-thread.mjs':{lane:'serial'}, // 等待长任务≤200ms、单图≤300ms，主线程计时不能与并发负载争用。
 'test-blur-sharpen.mjs':{lane:'serial'}, // 2400×1430模糊中位≤1500ms，CPU计时不能混入12路负载。
 'test-parts-layer-groups-runtime.mjs':{lane:'serial'}, // 选择处理帧P95≤16ms，浏览器主线程帧门不能并发。
 'test-parts-selection-runtime.mjs':{lane:'serial'}, // 单选/多选处理帧P95≤16ms，浏览器主线程帧门不能并发。
 'test-parts-ocr-auto-runtime.mjs':{lane:'serial'}, // 字体比较分片每段≤50ms，主线程长任务门不能并发。
 'test-parts-redraw-parallel-runtime.mjs':{lane:'serial'}, // 识别与模型阶段取消均<250ms，取消响应计时不能并发。
 'test-poster-repair-seam.mjs':{lane:'serial'}, // Chromium原尺寸校正<1500ms，CPU与浏览器争用会污染性能门。
 'test-parts-assembly-cache-runtime.mjs':{lane:'serial'}, // 组装交互帧P95≤16ms，原固定缓存审计已独占，显式锁定计时合同。
 'test-parts-undo-steps-runtime.mjs':{lane:'serial'}, // 撤销阻塞与长任务均≤50ms，12路争用会污染主线程计时。
 'test-vector-palette-real-runtime.mjs':{lane:'serial'}, // 色板操作主线程阻塞≤200ms，浏览器计时不能并发。
 'test-enhance-vector-precheck.mjs':{lane:'serial'}, // 矢量预检<30000ms，原固定输出已独占，显式锁定性能门。
 'test-vector-structured-gradient-real.mjs':{lane:'serial'}, // 叠放真实耗时≤STACKED_TIME_MAX_MS（31531.9824ms），整项97061ms无5倍余量依据，必须独占。
 'test-vector-structured-gradient.mjs':{lane:'serial'}, // 16MP扫描<60000ms；整项实测94534ms不足以证明5倍余量，保守独占。
 'test-enhance-worker.mjs':{lane:'serial'}, // Worker处理<30000ms；整项实测15033ms不足以证明5倍余量，保守独占。
 'src/core/comfySync/comfySync.test.ts':{lane:'serial'}, // 挂起正文在<2000ms内拒绝，整项6611ms无门内5倍余量依据，超时响应需独占。
 'test-vector-structured-joints.mjs':{timeoutMs:600000}, // 历史单跑172秒、首次整套264秒、驱动单跑187秒；12路并发超过原300秒时限。
 'test-vector-structured-stage-cache-limit.mjs':{timeoutMs:600000}, // 历史单跑149秒、首次整套267秒、驱动单跑205秒；12路并发超过原300秒时限。
 'test-ux-h-ui.mjs':{timeoutMs:600000}, // 首次整套203秒、驱动单跑164秒；12路并发超过原300秒时限。

 'test-run-flow-outcome.mjs':{fixtures:[]},
 'test-run-task-coverage.mjs':{fixtures:[]},
 'test-p13-integ-driver.mjs':{fixtures:[],timeoutMs:900000}, // stk：嵌套运行整套驱动，耗时随测试总数增长（约830项），直接运行243秒，整套负载下超过5分钟。
 // 聚合入口仍完整执行子测试；独占避免与同批叶子争用旧缓存/端口。
 'test-vector-structured-text-browser.mjs':{timeoutMs:1800000}, // P18 W10：真实浏览器逐张比对，整套负载下超过 5 分钟。
 'test-vector-structured-text-parity.mjs':{timeoutMs:1800000}, // P18 W10：与基线逐字节对照多张样例，整套负载下超过 5 分钟。
 'test-agent-initial-manual-video.mjs':{timeoutMs:900000}, // P19：本地 FFmpeg 合成视频的 43 项技术检查，单独运行 160–383 秒，整套负载下两次超过 5 分钟。
 'test-parts-p5b-suite.mjs':{lane:'serial',timeoutMs:1200000},
 'test-parts-p6b-suite.mjs':{lane:'serial',timeoutMs:1200000},
 'test-parts-p6c-suite.mjs':{lane:'serial',timeoutMs:1200000},
 'test-vector-vspeed-suite.mjs':{lane:'serial',timeoutMs:1200000},
 'test-parts-selection-regressions.mjs':{lane:'serial',timeoutMs:1200000},
 'test-canvas-subscription-regressions.mjs':{lane:'serial',timeoutMs:1200000},
 'test-p10d3-regressions.mjs':{lane:'serial',timeoutMs:1200000},
 'test-group-toolbar-regressions.mjs':{lane:'serial',timeoutMs:1200000},
 'test-enhance-vector-colors.mjs':{timeoutMs:1200000}, // W16b：原图 CPU 诊断实测 14.3 分钟，断言不变。
 'test-p13-perf-suite.mjs':{timeoutMs:1200000,lane:'serial'},
 'test-p18-integ-deps.mjs':{lane:'serial',timeoutMs:900000}, // 内部自测分配父级范围的多个端口。stk：8项真实采集随依赖报告v3变重，主仓全夹具下整套负载超过5分钟。
 'test-parts-cross-origin.mjs':{lane:'serial'},
 'test-ux-f-walkthrough.mjs':{lane:'serial'}, // ux-j：四段接力含真实视频帧解码与整站冷加载，避免整套并发争用；仍用默认 300 秒门槛。
 'test-b3-ui.mjs':{lane:'browser'},
 'test-vector-rebuild-dpi.mjs':{lane:'browser'},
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
