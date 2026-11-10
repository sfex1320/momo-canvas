import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
let body;globalThis.__agentSchemaHttp=async(_url,init)=>{body=JSON.parse(init.body);return new Response(JSON.stringify({message:{content:'{}'},done:true})+'\n',{status:200})};
const dir=await mkdtemp(join(tmpdir(),'momo-schema-'));
try{
  const built=await build({logLimit:0,loader:{'.md':'text'},stdin:{contents:"export {streamOllamaChat} from './src/core/services/ollama';",resolveDir:resolve('.')},bundle:true,platform:'node',format:'cjs',write:false,plugins:[{name:'http-only',setup(b){b.onResolve({filter:/^\.\/http$/},()=>({path:'http',namespace:'mock'}));b.onLoad({filter:/.*/,namespace:'mock'},()=>({contents:'export const xfetch=(...a)=>globalThis.__agentSchemaHttp(...a);export const trimBase=s=>s.replace(/\\/$/, "");',loader:'js'}));}}]});
  const file=join(dir,'api.cjs');await writeFile(file,built.outputFiles[0].contents);const api=require(file);
  const schema={type:'object',additionalProperties:false,properties:{tasks:{type:'array'}}};
  await api.streamOllamaChat({baseUrl:'http://local',model:'qwen'},[{role:'user',text:'规划'}],{think:false,jsonSchema:schema});
  assert.deepEqual(body.format,schema,'规划必须通过现有Ollama适配器发送JSON Schema');assert.equal(body.think,false);assert.equal(body.stream,true);
  await api.streamOllamaChat({baseUrl:'http://local',model:'qwen'},[{role:'user',text:'正文'}],{think:true,numPredict:8192,jsonSchema:schema});assert.equal(body.think,true,'明确开启推理不能退为未传参数');assert.equal(body.options.num_predict,8192,'正文/审核推理必须可以限制本轮token');
  await api.streamOllamaChat({baseUrl:'http://local',model:'qwen'},[{role:'user',text:'普通对话'}],{});assert.ok(!('format' in body),'普通对话不能被强制JSON化');assert.ok(!('think' in body)&&!('options' in body),'旧调用缺省行为不变');
  console.log('通过：Ollama原适配器的按需JSON Schema、流式/关闭思考共存、普通对话兼容（隔离HTTP）。');
}finally{delete globalThis.__agentSchemaHttp;await rm(dir,{recursive:true,force:true})}
