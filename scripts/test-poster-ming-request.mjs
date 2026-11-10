// 截获生产适配器实际提交的工作流；层标签必须遵守随附MING模板的格式。
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
globalThis.__mingRequestQA={};
const mocks={comfy:`export const normalizeHost=x=>x;export async function runComfyTemplate(host,tpl,params,opts){globalThis.__mingRequestQA={host,tpl,opts};opts.onPromptId('本次任务');return {imageOutputs:[0,1].map(i=>({nodeId:'22',batchIndex:i,promptId:'本次任务',src:'层'+i}))}};`,http:`export async function xfetch(){throw Error('不应请求历史或网络')};`,utils:`export const toDataUrl=()=>{throw Error('不应下载')};`};
const result=await build({entryPoints:['src/core/poster/ming.ts'],bundle:true,platform:'node',format:'cjs',write:false,plugins:[{name:'mock-comfy-transport',setup(b){b.onResolve({filter:/.*/},a=>{const k=a.path.split('/').at(-1);if(k in mocks)return {path:k,namespace:'mock'};});b.onLoad({filter:/.*/,namespace:'mock'},a=>({contents:mocks[a.path],loader:'js'}));}}]});
await mkdir((process.env.MOMO_QA_CACHE??'work/build-cache/qa/test-poster-ming-request')+"/",{recursive:true});const file=resolve((process.env.MOMO_QA_CACHE??'work/build-cache/qa/test-poster-ming-request')+"/test.cjs");await writeFile(file,result.outputFiles[0].contents);const api=require(file);
const job={id:'隔离海报',sourceSrc:'原图',inferenceTier:1024,seed:42,sourceHash:'source-hash',plan:[{id:'text',name:'文字',role:'text',description:'All typography only.'},{id:'subject',name:'主体',role:'subject',description:'Coffee cup and beans only.'}]};
const resultLayers=await api.decomposePoster(job,'本地服务',new AbortController().signal,{progress(){},prompt(){},async image(){}});
const {tpl,opts}=globalThis.__mingRequestQA;
assert.match(tpl.workflow['10'].inputs.value,/^Layer 1: All typography only\./);
assert.match(tpl.workflow['10'].inputs.value,/\nLayer 2: Coffee cup and beans only\./);
assert.match(tpl.workflow['10'].inputs.value,/No duplicated object across layers/);
assert.match(tpl.workflow['10'].inputs.value,/Exclude these other layer contents/);
assert.equal(tpl.workflow['8'].inputs.value,2);assert.equal(tpl.workflow['16'].inputs.seed,42);assert.equal(opts.imageSlotMap['4.image'],'原图');
assert.deepEqual(resultLayers.map(l=>l.id),['text','subject']);
console.log('通过：生产MING请求的层标签、层数、原图、种子与结果编号一致');

const linked=await api.decomposePoster({...job,plan:job.plan.map((l,i)=>i?l:{...l,role:'decoration',productId:'subject'})},'本地服务',new AbortController().signal,{progress(){},prompt(){},async image(){}});
assert.equal(linked[0].productId,'subject','模型结果必须保留规划的产品归属');
