#!/usr/bin/env node
/** 六件真实夹具：本地 OCR/LaMa + 45 秒模拟模型；--dry-run 仅验证管线，禁止付费请求。 */
import assert from 'node:assert/strict';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve,join,basename} from 'node:path';
import {runtimeQA,evidence} from './p13-speed-harness.mjs';
import {cliOptions,localRunner,posterBridge} from './p13-local-runner.mjs';
const options=cliOptions(),fixture=resolve('work/build-cache/parts-fixtures/real-20261106'),original=JSON.parse(await readFile(join(fixture,'job.fixture.json'),'utf8'));
const readAsset=async ref=>{const name=ref.slice(14);if(!ref.startsWith('fixture-asset:')||basename(name)!==name)throw Error('夹具路径无效');return 'data:image/png;base64,'+(await readFile(join(fixture,'assets',name))).toString('base64');};
const fixtureSrc=await readAsset(original.sourceSrc),modelOutputs=await Promise.all(original.items.map(i=>readAsset(i.result.rawSrc)));
const fixtureFonts=JSON.parse(await readFile('work/build-cache/parts-fixtures/production-fonts.json','utf8'));
const runner=options.dryRun?undefined:await localRunner(options,'bench');
const report={mode:options.dryRun?'simulated':'real-local-with-simulated-model',modelDelayMs:options.dryRun?20:45000,fixtures:original.items.map(i=>i.name),baselineSeconds:{total:699,model:256,localGaps:443,source:'任务 brief 及用户日志，非本轮对照实测'},records:runner?.records??[]};let failure;
try{
 report.run=await runtimeQA(async page=>page.evaluate(async({original,fixtureSrc,modelOutputs,fonts,dryRun})=>{
  const q=window.qa;q.reset(6,true);q.modelMs=dryRun?20:45000;q.modelJitter=0;q.residual=true;q.fonts=Array.isArray(fonts)?fonts:fonts.fonts;
  const base=q.job(),j={...base,sourceSrc:fixtureSrc,sourceSize:original.sourceSize,requirements:original.requirements,items:original.items.map((i,n)=>({...i,name:'件-'+n+' '+i.name,placement:undefined,result:undefined,previousResults:undefined,status:'idle',selected:true,mask:{mode:'none'},textMode:'editable',textConversion:{...i.textConversion,textOnly:false,candidate:undefined,rendered:undefined,baseSrc:fixtureSrc}}))};
  q.useBoard.getState().updateData('source',{src:fixtureSrc,quickElementJob:j});q.modelOutputs=dryRun?modelOutputs.map((_,n)=>q.makeImage(n)):modelOutputs;
  const start=performance.now(),result=await q.run();return {totalMs:performance.now()-start,modelPeak:q.modelPeak,localPeak:dryRun?q.localPeak:undefined,modelCalls:q.requests.length,usageRecords:q.usage.length,percent:q.progress.at(-1)?.percent,items:result.items.map(i=>({id:i.id,name:i.name,status:i.status,error:i.error,timings:i.result?.timings,residuals:i.result?.textResiduals,textCheckError:i.result?.textCheckError,adopted:i.textConversion?.candidate?.adopted,extraCalls:i.result?.textRemoval?.extraCalls??0}))};
 },{original,fixtureSrc,modelOutputs,fonts:fixtureFonts,dryRun:options.dryRun}),runner?{bridge:{source:posterBridge,handler:(op,args)=>runner.run(op,args)}}:{});
 assert.equal(report.run.items.length,6);const extra=report.run.items.reduce((n,i)=>n+i.extraCalls,0);assert.ok(report.run.items.every(i=>i.extraCalls<=1),'每件最多额外局部去字一次');assert.equal(report.run.modelCalls,6+extra,'六次整件重绘加实际额外去字，不能隐式重试');assert.equal(report.run.usageRecords,report.run.modelCalls,'每次请求独立记账');assert.equal(report.run.percent,100);assert.ok(report.run.items.every(i=>i.status==='done'&&i.timings),'六件均须完成分段计时');
 if(!options.dryRun)assert.ok(report.run.items.every(i=>!i.textCheckError),'真实本地 OCR/LaMa 不得把失败当作成功测量');
}catch(error){failure=error;report.error=error.message;}finally{await runner?.close();report.pythonStarts=runner?.starts??0;const out=resolve(options.out??join(evidence,options.dryRun?'redraw-bench-dry-run.json':'redraw-bench-real.json'));await mkdir(resolve(out,'..'),{recursive:true});await writeFile(out,JSON.stringify(report,null,2));}
if(failure)throw failure;console.log(JSON.stringify({mode:report.mode,totalMs:report.run.totalMs,items:report.run.items.map(i=>({name:i.name,...i.timings})),note:options.dryRun?'桩流程通过，不能作为真实性能证据':'本地为真实推理，模型为 45 秒隔离桩'},null,2));
