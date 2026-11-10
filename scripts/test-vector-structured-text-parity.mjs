/** P18：直接比较 9410a9e 与本补丁的真实图描摹字节；不生成或修改历史门槛。 */
import fs from 'node:fs/promises';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const cache=path.resolve(process.env.MOMO_QA_CACHE??'work/build-cache/p18-w10/trace-parity'),evidence=path.resolve(process.env.MOMO_QA_EVIDENCE??"work/build-cache/qa/test-vector-structured-text-parity");
for(const k of ['TEMP','TMP','TMPDIR'])process.env[k]=cache;process.env.MOMO_QA_CACHE=cache;await fs.mkdir(cache,{recursive:true});await fs.mkdir(evidence,{recursive:true});
const {build,backend}=await import('./vector-structured-test-utils.mjs'),{prepareQihangTextFixture}=await import('./qa/p18-vector-text-fixtures.mjs');
const changed=new Set(['structured/pipeline.ts','structured/stageCache.ts','structured/types.ts','structured/refit.ts','structuredCandidate.ts','structuredRender.ts','smartConfig.ts','draft.ts'].map(p=>'src/core/vectorRebuild/'+p));
const oldPlugin={name:'p18-read-only-baseline',setup(b){b.onLoad({filter:/[\\/]src[\\/]core[\\/]vectorRebuild[\\/]/},args=>{const rel=path.relative(process.cwd(),args.path).replaceAll('\\','/');if(!changed.has(rel))return;return {contents:execFileSync('git',['show','9410a9e:'+rel],{cwd:process.cwd(),env:{...process.env,GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'NUL'},windowsHide:true,encoding:'utf8'}),loader:'ts',resolveDir:path.dirname(args.path)};});}};
async function load(baseline){const result=await build({stdin:{contents:"export {structuredRedraw} from './src/core/vectorRebuild/structured/pipeline';",resolveDir:process.cwd()},bundle:true,write:false,format:'esm',platform:'node',plugins:baseline?[oldPlugin]:[]}),file=path.join(cache,baseline?'9410a9e.mjs':'current.mjs');await fs.writeFile(file,result.outputFiles[0].text);return import(pathToFileURL(file).href);}
const old=await load(true),current=await load(false),qihang=await prepareQihangTextFixture(cache),rows=[];
try{for(const f of [{name:'autumn',path:'work/build-cache/parts-fixtures/autumn-poster-crop.png'},qihang]){
 const pixels=await backend.decode(await fs.readFile(f.path));
 for(const options of [{tolerance:1,colorCount:6,gradient:'off',layering:'cutout',structureOptimize:'off',computeDevice:'cpu'},{tolerance:1,colorCount:16,gradient:'auto',layering:'stacked',structureOptimize:'auto',computeDevice:'cpu'}]){
  const before=await old.structuredRedraw({...pixels,options},backend),after=await current.structuredRedraw({...pixels,options:{...options,textMode:'trace'}},backend);
  for(const key of ['svg','plan','parts','metrics'])assert.equal(typeof before[key]==='string'?before[key]:JSON.stringify(before[key]),typeof after[key]==='string'?after[key]:JSON.stringify(after[key]),f.name+'/'+options.layering+'/'+key);
  rows.push({name:f.name,options,passed:true,anchors:after.metrics.anchors.total,svgBytes:Buffer.byteLength(after.svg),beforeMs:before.timings.total,afterMs:after.timings.total});console.log('PASS 9410a9e 逐字节',f.name,options.layering);
 }
}}catch(e){rows.push({passed:false,error:String(e.stack??e)});console.error(e);process.exitCode=1;}
await fs.writeFile(path.join(evidence,'trace-real-parity.json'),JSON.stringify({baseline:'9410a9e',rows},null,2));
