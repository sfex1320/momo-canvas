/** 执行真实工位预检入口；只替换网络、存储、校验结果和提交边界。 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),ts=require('typescript');
const out=path.resolve(process.env.MOMO_QA_EVIDENCE??'work/build-cache/ux-h-fix2/batch-precheck');
await fs.mkdir(out,{recursive:true});
const source=await fs.readFile('src/modules/studio/h3/H3Station.tsx','utf8');
const ast=ts.createSourceFile('H3Station.tsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
let initializer;
function visit(n){if(ts.isVariableDeclaration(n)&&n.name.getText(ast)==='runWithPrecheck')initializer=n.initializer;ts.forEachChild(n,visit);}
visit(ast);assert.ok(initializer,'检查真实工位入口');
const code=ts.transpileModule(`const runWithPrecheck=${initializer.getText(ast)};`,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React}}).outputText;
const checks=[];
const segs=[{id:'bad',summary:'错误段'},{id:'good',summary:'合格段'}];
const report={errors:[{segmentId:'bad',summary:'错误段',issues:[{severity:'error',message:'时间格式错误'}]}],warning:''};
const blank={errors:[],warning:''};
async function runCase(name,options={},verify){
  const calls=[],notices=[],reports=[],asks=[];
  const pre={summary:'预检',issues:options.billing?[{level:'warn',message:'远程计费，请确认'}]:[],blockedSegIds:new Set(options.blocked??[]),remoteSegIds:new Set(options.billing?['bad']:[])};
  const ports={project:{id:'p'},skipInvalid:options.skip??false,precheckBatch:async()=>{if(options.precheckError)throw Error('引擎预检异常');return pre;},
    useH3ValidatorSettings:{getState:()=>({init:async()=>{if(options.initError)throw Error('校验设置读取失败');}})},
    collectBatchTasks:()=>segs.map(segment=>({segment})),
    validateBatchSegments:(_project,segments)=>{if(options.validationError)throw Error('校验器异常');return {...report,errors:report.errors.filter(r=>segments.some(s=>s.id===r.segmentId))};},
    validateProjectSegment:(_project,seg)=>seg.id==='bad'?[{severity:'error',message:'时间格式错误'}]:[],
    setBatchValidation:r=>reports.push(r),setAsk:a=>asks.push(a),notifyPrecheck:(...n)=>notices.push(n),errMsg:e=>e.message,
    React:{createElement:()=>({}),Fragment:'fragment'},
  };
  const entry=Function(...Object.keys(ports),`${code}\nreturn runWithPrecheck;`)(...Object.values(ports));
  try{
    await entry(options.op??'missing',options.op==='selected'?segs.map(s=>s.id):undefined,async(ids,exclude)=>calls.push({ids,exclude}));
    await verify({calls,notices,reports,asks});checks.push({name,pass:true});
  }catch(e){checks.push({name,pass:false,error:e.stack});}
}
await runCase('本地错误稿默认照常执行且不弹额外确认',{},({calls,asks,reports})=>{assert.equal(calls.length,1);assert.equal(asks.length,0);assert.equal(reports[0].errors.length,1);assert.ok(!calls[0].exclude?.includes('bad'));});
await runCase('显式跳过只排除错误段，仍执行合格段',{skip:true,op:'selected'},({calls,asks})=>{assert.equal(asks.length,0);assert.deepEqual(calls,[{ids:['good'],exclude:['bad']}]);});
await runCase('全部错误段被跳过时不提交空批次',{skip:true,blocked:['good']},({calls,notices})=>{assert.equal(calls.length,0);assert.match(notices.map(n=>n[0]).join('；'),/跳过/);});
await runCase('校验设置初始化失败仅提醒一次并照常执行',{initError:true,skip:true},({calls,notices,asks})=>{assert.equal(calls.length,1);assert.equal(asks.length,0);assert.equal(notices.filter(n=>/校验/.test(n[0])).length,1);assert.ok(!calls[0].exclude?.includes('bad'));});
await runCase('校验器异常提醒后不跳过未完成校验的段',{validationError:true,skip:true},({calls,notices})=>{assert.equal(calls.length,1);assert.ok(!calls[0].exclude?.includes('bad'));assert.equal(notices.filter(n=>/校验/.test(n[0])).length,1);});
await runCase('远程仍只需原有一次计费确认',{billing:true},async({calls,asks})=>{assert.equal(calls.length,0);assert.equal(asks.length,1);await asks[0].run();assert.equal(calls.length,1);assert.equal(asks.length,1);});
await runCase('错误远程段全部跳过后，本地合格段直接执行',{billing:true,skip:true},({calls,asks})=>{assert.equal(asks.length,0);assert.equal(calls.length,1);assert.deepEqual(calls[0].exclude,['bad']);});
await runCase('引擎离线等原有阻断不因校验放行',{blocked:['bad','good']},({calls,notices})=>{assert.equal(calls.length,0);assert.match(notices[0][0],/预检拦截/);});
await runCase('原有预检异常仍阻断提交',{precheckError:true},({calls,notices})=>{assert.equal(calls.length,0);assert.match(notices[0][0],/引擎预检异常/);});
await fs.writeFile(path.join(out,'results.json'),JSON.stringify({checks},null,2));
console.log(JSON.stringify({checks},null,2));if(checks.some(c=>!c.pass))process.exitCode=1;
