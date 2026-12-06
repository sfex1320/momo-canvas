/** 扫描真实执行时间上限，防止计时门落入并发道；不运行任何业务测试。 */
import assert from 'node:assert/strict';
import {readdir,readFile} from 'node:fs/promises';
import {resolve,join,basename} from 'node:path';
import {pathToFileURL} from 'node:url';
import ts from 'typescript';
import * as policy from './qa/p13-integ-policy.mjs';

const configurationName=/^(?:timeout|poll(?:Interval)?|interval|debounce|throttle|cooldown)Ms$/i;
const timeName=name=>!configurationName.test(name)&&(/(?:Ms$|_ms$|Share$|[pP]95$)/.test(name)||/^(?:ms$|elapsed|duration|p95$|longtask|maxBlocking$|latency)/i.test(name));
const propertyName=node=>ts.isIdentifier(node)||ts.isStringLiteralLike(node)?node.text:undefined;
const finalName=node=>ts.isPropertyAccessExpression(node)?node.name.text:ts.isElementAccessExpression(node)?propertyName(node.argumentExpression):ts.isIdentifier(node)?node.text:undefined;
function unwrap(node){while(ts.isParenthesizedExpression(node)||ts.isAsExpression(node)||ts.isNonNullExpression(node))node=node.expression;return node;}
function numberValue(node,lookup=()=>undefined,seen=new Set()){
 node=unwrap(node);
 if(ts.isIdentifier(node)){
  if(seen.has(node))return NaN;
  const initializer=lookup(node);if(!initializer)return NaN;
  return numberValue(initializer,lookup,new Set([...seen,node]));
 }
 if(ts.isParenthesizedExpression(node))return numberValue(node.expression,lookup,seen);
 if(ts.isNumericLiteral(node))return Number(node.text.replaceAll('_',''));
 if(ts.isPrefixUnaryExpression(node)){const value=numberValue(node.operand,lookup,seen);return node.operator===ts.SyntaxKind.MinusToken?-value:node.operator===ts.SyntaxKind.PlusToken?value:NaN;}
 if(ts.isBinaryExpression(node)){
  const a=numberValue(node.left,lookup,seen),b=numberValue(node.right,lookup,seen);
  switch(node.operatorToken.kind){case ts.SyntaxKind.AsteriskToken:return a*b;case ts.SyntaxKind.SlashToken:return a/b;case ts.SyntaxKind.PlusToken:return a+b;case ts.SyntaxKind.MinusToken:return a-b;case ts.SyntaxKind.AsteriskAsteriskToken:return a**b;}
 }
 return NaN;
}
function hasPositiveNumber(node){
 if(ts.isNumericLiteral(node)&&numberValue(node)>0)return true;
 return ts.forEachChild(node,hasPositiveNumber)===true;
}
function identifiers(node){
 const names=[];const visit=n=>{if(ts.isIdentifier(n))names.push(n.text);else if(ts.isElementAccessExpression(n)&&ts.isStringLiteralLike(n.argumentExpression))names.push(n.argumentExpression.text);ts.forEachChild(n,visit);};visit(node);return names;
}
function everyTimeParameter(node,comparison){
 if(!ts.isIdentifier(node))return false;
 for(let p=comparison.parent;p;p=p.parent){
  if(!(ts.isArrowFunction(p)||ts.isFunctionExpression(p)))continue;
  const parameter=p.parameters[0];
  if(!parameter||!ts.isIdentifier(parameter.name)||parameter.name.text!==node.text)continue;
  const call=p.parent;
  return ts.isCallExpression(call)&&ts.isPropertyAccessExpression(call.expression)&&call.expression.name.text==='every'&&identifiers(call.expression.expression).some(timeName);
 }
 return false;
}
function isTimingQuantity(node,comparison){
 node=unwrap(node);
 if(ts.isCallExpression(node)&&['Number','parseFloat'].includes(finalName(node.expression))&&node.arguments.length===1)return finalName(unwrap(node.arguments[0]))==='duration'?false:isTimingQuantity(node.arguments[0],comparison);
 const last=finalName(node);
 // 数组长度与冷却/轮询配置属于数量或策略合同，不是一次运行的耗时。
 if(last&&(/^(?:length|size|count)$/i.test(last)||configurationName.test(last)))return false;
 if(last==='waitMs')for(let p=comparison.parent;p&&!ts.isStatement(p);p=p.parent){
  if(ts.isBinaryExpression(p)&&p.operatorToken.kind===ts.SyntaxKind.BarBarToken&&/\.action\b/.test(p.left.getText()))return false;
 }
 const names=identifiers(node);
 if(names.some(name=>/^(?:options?|config(?:uration)?|settings|limits?|policy)$/i.test(name)))return false;
 // 媒体成品时长及它与预期时长的误差不是运行速度；保留 durationMs 等明确耗时字段。
 if(names.includes('duration')&&!names.some(name=>name!=='duration'&&timeName(name))){
  if(names.some(name=>/^(?:video|audio|media|stream|format|info|clip|track|movie)$/i.test(name))||ts.isCallExpression(node)&&['Number','parseFloat'].includes(finalName(node.expression))||names.includes('abs'))return false;
 }
 if(names.some(timeName)||/^(?:max|maximum|median|mean)$/i.test(last??'')&&names.some(name=>/performance|timings?$/i.test(name)))return true;
 if(ts.isBinaryExpression(node)&&identifiers(node).includes('now'))return true;
 return everyTimeParameter(node,comparison);
}
function inGateContext(node){
 const gateName=name=>/^(?:gates?|checks?|passed|targets?|pass|ok|success)$/i.test(name??'');
 for(let p=node.parent;p;p=p.parent){
  if(ts.isCallExpression(p)){
   const name=finalName(p.expression)??'';
   if(/^(?:setTimeout|setInterval|waitFor.*|waitUntil|until)$/i.test(name))return false;
   if(/^(?:assert|check|ok|ensure|expect)$/i.test(name)||ts.isPropertyAccessExpression(p.expression)&&/^assert\w*$/i.test(p.expression.expression.getText()))return true;
  }
  if(ts.isVariableDeclaration(p)&&gateName(finalName(p.name)))return true;
  if(ts.isPropertyAssignment(p)&&gateName(propertyName(p.name)))return true;
  if(ts.isBinaryExpression(p)&&p.operatorToken.kind===ts.SyntaxKind.EqualsToken&&gateName(finalName(p.left)))return true;
 }
 return false;
}

/** 只返回有断言/门语境的正数上限；语法树自然排除注释、字符串、等待与配置。 */
export function detectUpperTimingGates(source,fileName='test.mjs'){
 const ast=ts.createSourceFile(fileName,source,ts.ScriptTarget.Latest,true),gates=[],bindings=new Map();
 const collect=node=>{
  if(ts.isVariableDeclaration(node)&&ts.isIdentifier(node.name)&&ts.isVariableDeclarationList(node.parent)&&(node.parent.flags&ts.NodeFlags.Const)&&node.initializer){
   let scope=node.parent;while(scope&&!ts.isBlock(scope)&&!ts.isSourceFile(scope))scope=scope.parent;
   if(!bindings.has(scope))bindings.set(scope,new Map());bindings.get(scope).set(node.name.text,node.initializer);
  }
  ts.forEachChild(node,collect);
 };collect(ast);
 const lookup=node=>{for(let scope=node;scope;scope=scope.parent){const value=bindings.get(scope)?.get(node.text);if(value)return value;}};
 const visit=node=>{
  if(ts.isBinaryExpression(node)){
   const op=node.operatorToken.kind,forward=[ts.SyntaxKind.LessThanToken,ts.SyntaxKind.LessThanEqualsToken].includes(op),reverse=[ts.SyntaxKind.GreaterThanToken,ts.SyntaxKind.GreaterThanEqualsToken].includes(op);
   const value=forward?node.left:node.right,bound=forward?node.right:node.left,limit=numberValue(bound,lookup);
   const relativeLimit=!Number.isFinite(limit)&&isTimingQuantity(bound,node)&&hasPositiveNumber(bound);
   if((forward||reverse)&&(Number.isFinite(limit)&&limit>0||relativeLimit)&&isTimingQuantity(value,node)&&inGateContext(node)){
    const {line,character}=ast.getLineAndCharacterOfPosition(node.getStart(ast));
    gates.push({line:line+1,column:character+1,text:node.getText(ast),...(Number.isFinite(limit)?{limit}:{relativeLimit:bound.getText(ast)})});
   }
  }
  ts.forEachChild(node,visit);
 };
 visit(ast);return gates;
}

/** 导出扫描与校验，负向验证可使用内存策略，不改坏仓库。 */
export async function scanTimingGates(root=process.cwd()){
 const files=(await readdir(join(root,'scripts'),{withFileTypes:true})).filter(e=>e.isFile()&&/^test-.*\.mjs$/.test(e.name)).map(e=>'scripts/'+e.name);
 async function walk(dir){for(const e of await readdir(join(root,dir),{withFileTypes:true})){const file=dir+'/'+e.name;if(e.isDirectory())await walk(file);else if(e.isFile()&&e.name.endsWith('.test.ts'))files.push(file);}}
 await walk('src');files.sort();const gates=[];
 for(const file of files){const script=file.startsWith('scripts/')?basename(file):file;for(const gate of detectUpperTimingGates(await readFile(join(root,file),'utf8'),file))gates.push({script,file,...gate});}
 return {files:files.map(file=>file.startsWith('scripts/')?basename(file):file),gates};
}
export function validateTimingLanes({files,gates},{timingNamePattern,testOverrides={},timingGateParallelAllowed={}}=policy){
 assert.ok(timingNamePattern instanceof RegExp,'策略必须导出 timingNamePattern，驱动和守卫共用');
 const errors=[],recognized=new Set(gates.map(row=>row.script));
 const matches=name=>{timingNamePattern.lastIndex=0;return timingNamePattern.test(name);};
 const treatment=row=>testOverrides[row.script]?.lane==='serial'?'登记独占':matches(row.script)&&!testOverrides[row.script]?.lane?'已按名独占':typeof timingGateParallelAllowed[row.script]==='string'&&timingGateParallelAllowed[row.script].trim()?'登记可并发':undefined;
 const rows=gates.map(gate=>({...gate,treatment:treatment(gate),reason:timingGateParallelAllowed[gate.script]}));
 for(const gate of rows)if(!gate.treatment)errors.push(gate.script+':'+gate.line+' '+gate.text+'\n  上限计时门不能进入并发段：在 testOverrides 登记 lane:\'serial\'；或在 timingGateParallelAllowed 登记门限与实测至少 5 倍余量依据。');
 for(const [script,reason]of Object.entries(timingGateParallelAllowed)){
  if(!files.includes(script))errors.push('可并发计时登记已过期，测试不存在：'+script);
  else if(!recognized.has(script))errors.push('可并发计时登记已过期，测试已无上限计时门：'+script);
  const threshold=typeof reason==='string'?Number(reason.match(/门限\s*([\d._]+)\s*ms/i)?.[1]?.replaceAll('_','')):NaN;
  const measured=typeof reason==='string'?Number(reason.match(/实测\s*([\d._]+)\s*ms/i)?.[1]?.replaceAll('_','')):NaN;
  if(!(threshold>0&&measured>0))errors.push('可并发计时登记必须写明“门限Nms、实测Mms”及来源：'+script);
  else{
   if(threshold/measured<5)errors.push('可并发计时门实测余量不足5倍：'+script);
   for(const gate of gates.filter(gate=>gate.script===script))if(gate.limit!==threshold)errors.push('可并发登记与当前门限不符，须重新独占或核实余量：'+script+':'+gate.line+' '+gate.text);
  }
 }
 return {rows,errors};
}

export function runDetectorSelfTests(){
 const positives=[
  'assert.ok(result.performance.longTasks.every(ms=>ms<=50));',
  'assert.ok(result.performance.firstMatchMs<=15000);',
  'row.gates={time:row.optimizationShare<=.30};',
  'assert(report.waitingLongtaskMaxMs<=200);assert(report.maximumMs.receive<=300);',
  'assert.ok(metrics.large.medianMs <= 1500);',
  'check("帧",()=>{assert.ok(result.frames.p95<=16);});',
  'assert.ok(performanceResult.durations.every(piece=>piece<=50));',
  'assert.ok(cancel.ms<250);assert.ok(modelCancel.ms<250);',
  'assert.ok(metrics.performance.ms<1500);',
  'assert.ok(ms<60000);',
  'assert.ok(result.elapsedMs<30_000);',
  'assert.ok(row.maxBlocking<=200);',
  'const checks={repeat:same.elapsedMs<=2000};if(!checks.repeat)failures.push("超时");',
  'assert.ok(performance.now()-started < 1500);',
  'assert.ok([1,2].every(n=>n>0) && durations.every(n=>n<50));',
  'assert.ok(durationMs < 2 * 1000);',
  'const checks={toleranceWithinHalf:tolerance.elapsedMs<=full.elapsedMs*.5};',
  'assert.ok(result.undoPerformance.max<=50);',
  'assert.ok(1000 >= metrics.elapsedMs);',
  'assert.ok(metrics.frameP95<=16);',
  'const LIMIT_MS=1000; assert.ok(metrics.elapsedMs<=LIMIT_MS);',
  'const LIMIT_MS=1000; {const LIMIT_MS=2000; assert.ok(metrics.elapsedMs<=LIMIT_MS);}',
 ];
 const negatives=[
  'assert.ok(x.elapsedMs>=0);',
  'const opts={timeoutMs:300000};',
  'setTimeout(r,250);',
  'assert(timing.pollMs >= 2900);',
  'await page.waitForFunction(()=>elapsedMs<1000);',
  'await waitFor(()=>durationMs<1000);',
  'for(let ms=0;ms<500;ms++)work();',
  'const message="assert.ok(elapsedMs<3)"; // assert.ok(durationMs<3)',
  'assert.ok(result.longTasks.length<=2);',
  'assert.ok(result.timings.length<=2);',
  'assert.ok(Math.abs(video.duration-2)<.25);',
  'assert(Number(v.duration)>=4&&Number(v.duration)<=15);',
  'ok(p.action!=="retry_same"||p.waitMs<=60000);',
  'const row={elapsedMs:elapsed,within30s:elapsed<=30000};console.warn(row.within30s);',
  'assert.ok(solids.reduce((n,c)=>n+c.share,0)<=.001);',
  'assert.ok(diagnostics.blockingFailures[0].evidence.text.length<=240);',
  'assert.ok(options.timeoutMs<=300000);',
  'assert.ok(durations.every((sample,index)=>index<50));',
  'assert.ok(Number(result.longTasks.length)<=2);',
  'ok(p.action!=="retry_same" || (p.waitMs<=60000));',
  'assert.ok(options.pollIntervalMs<=1000);',
  'assert.ok(options.maxMs<=1000);',
  'assert.ok(clip.duration<=15);',
  "assert(h3second.params['8.prompt'].indexOf('修改：转身')<h3second.params['8.prompt'].indexOf('overall_soundscape:'));",
 ];
 for(const source of positives)assert.ok(detectUpperTimingGates(source).length,'漏识别上限计时门：'+source);
 for(const source of negatives)assert.deepEqual(detectUpperTimingGates(source),[],'误识别非执行计时门：'+source);
 const multiline='// 前置说明\nassert.ok(\n  metrics.elapsedMs <= 1000\n);';
 assert.equal(detectUpperTimingGates(multiline)[0].line,3,'行号须指向门本身');
 const inventory={files:['test-one.mjs'],gates:[{script:'test-one.mjs',line:3,text:'elapsedMs<1000'}]};
 const isolated={timingNamePattern:/perf/,testOverrides:{'test-one.mjs':{lane:'serial'}}};
 assert.deepEqual(validateTimingLanes(inventory,isolated).errors,[]);
 const named={files:['test-one-perf.mjs'],gates:[{script:'test-one-perf.mjs',line:3,text:'elapsedMs<1000',limit:1000}]};
 assert.ok(validateTimingLanes(named,{timingNamePattern:/perf/,testOverrides:{'test-one-perf.mjs':{lane:'browser'}}}).errors.length,'显式并发覆盖不能冒充按名独占');
 const wide={files:['test-wide.mjs'],gates:[{script:'test-wide.mjs',line:1,text:'elapsedMs<1000',limit:1000}]};
 assert.deepEqual(validateTimingLanes(wide,{timingNamePattern:/perf/,timingGateParallelAllowed:{'test-wide.mjs':'门限1000ms，实测100ms，余量10倍，离线日志'}}).errors,[]);
 assert.ok(validateTimingLanes(wide,{timingNamePattern:/perf/,timingGateParallelAllowed:{'test-wide.mjs':'ok'}}).errors.length,'空洞理由不能作为实测依据');
 const tightened={...wide,gates:[{...wide.gates[0],text:'elapsedMs<50',limit:50}]};
 assert.ok(validateTimingLanes(tightened,{timingNamePattern:/perf/,timingGateParallelAllowed:{'test-wide.mjs':'门限1000ms，实测100ms，余量10倍，离线日志'}}).errors.length,'新增紧门不能复用旧宽门依据');
 assert.ok(validateTimingLanes(wide,{timingNamePattern:/perf/,timingGateParallelAllowed:{'test-wide.mjs':'门限1000ms，实测300ms，余量3.33倍，离线日志'}}).errors.length,'实测余量必须至少五倍');
 assert.match(validateTimingLanes(inventory,{...isolated,testOverrides:{}}).errors.join('\n'),/test-one\.mjs:3[\s\S]*elapsedMs<1000[\s\S]*lane:'serial'[\s\S]*timingGateParallelAllowed/);
 for(const changed of [{files:[],gates:[]},{files:inventory.files,gates:[]}])assert.match(validateTimingLanes(changed,{...isolated,timingGateParallelAllowed:{'test-one.mjs':'门1000ms，实测100ms，余量10倍'}}).errors.join('\n'),/已过期/);
 assert.match(validateTimingLanes(inventory,{...isolated,timingGateParallelAllowed:{'test-one.mjs':''}}).errors.join('\n'),/必须写明/);
 console.log('计时门识别自测：'+positives.length+' 组正例、'+negatives.length+' 组反例、跨行定位及策略反向检查通过');
}

if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 runDetectorSelfTests();
 if(!process.argv.includes('--self-test')){
  const inventory=await scanTimingGates(),result=validateTimingLanes(inventory);
  for(const row of result.rows)console.log(row.script+':'+row.line+' | '+row.text+' | '+(row.treatment??'未登记')+(row.reason?' | '+row.reason:''));
  console.log('扫描 '+inventory.files.length+' 个测试；识别 '+result.rows.length+' 道上限计时门，覆盖 '+new Set(result.rows.map(row=>row.script)).size+' 个测试。');
  if(result.errors.length){console.error(result.errors.join('\n'));process.exitCode=1;}else console.log('计时门分道守卫：通过');
 }
}
