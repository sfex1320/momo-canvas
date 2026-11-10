/** 核验 20MB 拒绝是否已存在于任务基线；不扩大结果上限。 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import {build,backend,out} from './vector-structured-test-utils.mjs';
import {loadInput} from './test-vector-structured-parity.mjs';
const reference='eccc189',bundle=await build({stdin:{contents:"export {structuredRedraw} from './src/core/vectorRebuild/structured/pipeline';",resolveDir:process.cwd()},bundle:true,write:false,format:'esm',platform:'node',plugins:[{name:'只读任务基线',setup(b){b.onLoad({filter:/[\\/]src[\\/].*\.(?:ts|tsx)$/},({path:file})=>({loader:file.endsWith('.tsx')?'tsx':'ts',contents:execFileSync('git',['show',reference+':'+path.relative(process.cwd(),file).replaceAll('\\','/')],{encoding:'utf8',maxBuffer:16*1024*1024})}));}}]});
const name=process.env.MOMO_QA_LIMIT_FIXTURE??'画板 1',expected=process.env.MOMO_QA_BASELINE_EXPECT_ERROR??'超过 20MB';
const file=path.join(out,'stage-cache-limit-baseline.mjs');await fs.writeFile(file,bundle.outputFiles[0].text);const api=await import(pathToFileURL(file).href),input=await loadInput(name);
input.options={tolerance:1,gradient:'auto',layering:'stacked',structureOptimize:'auto',computeDevice:'cpu',partEngine:'local',colorCount:6};
let error;try{await api.structuredRedraw(input,backend);}catch(e){error=e.message;}
const result={reference,name,options:input.options,error,expected,baselineRejected:(error??'').includes(expected)},evidence=path.resolve(process.env.MOMO_QA_EVIDENCE??"work/build-cache/qa/test-vector-structured-stage-cache-limit");await fs.mkdir(evidence,{recursive:true});await fs.writeFile(path.join(evidence,'stage-cache-limit-'+name+'.json'),JSON.stringify(result,null,2));
assert.ok(result.baselineRejected,'必须在未改动的 eccc189 上复现同一拒绝，不能把本轮回归当作历史限制');console.log('PASS：eccc189 的'+name+'六色冷启动同样拒绝：'+error);
