import assert from 'node:assert/strict';
import path from 'node:path';
import {createRequire} from 'node:module';

const root=process.cwd(),require=createRequire(path.join(root,'package.json'));
const {build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const built=await build({logLimit:0,loader:{'.md':'text'},stdin:{resolveDir:root,contents:"export * from './src/core/agentRuntime/goalModelContext.ts';"},bundle:true,platform:'node',format:'cjs',write:false});
const module={exports:{}};
new Function('module','exports','require',built.outputFiles[0].text)(module,module.exports,require);
const {agentGoalModelPreferences,scopeAgentGoalModelRegistry:scope}=module.exports;
const chat='w5gKFyrb::qwen3.5:27b',remote='remote-provider::chat',image='codex-membership::codex-image',video='remote-provider::video';
const registry=[{key:chat,role:'chat',protocol:'ollama'},{key:remote,role:'chat',protocol:'openai'},{key:image,role:'image',protocol:'codex'},{key:video,role:'video',protocol:'openai'}];
const run={localExecutionScope:{policy:{chatModelKey:chat,comfyTemplateIds:['local-template']}},goalSupervisor:{enabled:true,modelKey:chat},tasks:[{kind:'llmText',data:{modelId:chat}},{kind:'llmText',data:{modelId:chat}},{kind:'comfy',data:{templateId:'local-template'}}]};
const preferences={modelId:chat,imageModelId:image};
// 与Host使用同一过滤条件；不禁止媒体角色，以覆盖误判的真实触发条件。
const hostRegistry=r=>registry.filter(c=>!r.localExecutionScope||c.role==='chat'&&c.key===r.localExecutionScope.policy.chatModelKey);
const inputs=[],tests=[],track=value=>{inputs.push({value,before:structuredClone(value)});return value;};
track(run);track(preferences);track(registry);
function test(name,fn){try{fn();tests.push({name,status:'PASS'});console.log(`PASS ${name}`);}catch(error){tests.push({name,status:'FAIL',error:String(error)});console.log(`FAIL ${name}: ${error}`);}}

test('原偏好复现图片模型误判，既有守卫保留',()=>{
  const filtered=track(hostRegistry(run));assert.deepEqual(filtered,[registry[0]]);
  assert.throws(()=>scope(filtered,run,preferences,new Set()),/助手该角色指定模型已失效/);
});
test('本地M1总控仅使用冻结27b，媒体候选为空',()=>{
  const filtered=track(hostRegistry(run)),result=scope(filtered,run,agentGoalModelPreferences(run,preferences),new Set());
  assert.deepEqual(result.modelSelectionScope.futureCandidates,{chat:[chat],image:[],video:[]});
  assert.deepEqual(result.registry,[registry[0]]);
});
test('本地范围忽略助手远程chat及媒体偏好',()=>{
  const prefs=track({modelId:remote,imageModelId:image,videoModelId:video});
  const selected=agentGoalModelPreferences(run,prefs);
  assert.deepEqual(selected,{modelId:chat,imageModelId:null,videoModelId:null});
  assert.deepEqual(scope(track(hostRegistry(run)),run,selected,new Set()).modelSelectionScope.futureCandidates,{chat:[chat],image:[],video:[]});
});
test('本地范围完全不读取助手全局偏好字段',()=>{
  const prefs={};for(const key of ['modelId','imageModelId','videoModelId'])Object.defineProperty(prefs,key,{get(){throw Error('本地范围读取了助手全局偏好');}});
  assert.deepEqual(agentGoalModelPreferences(run,prefs),{modelId:chat,imageModelId:null,videoModelId:null});
});
test('冻结chat在注册表中真实失效仍报错',()=>{
  const missing=track(registry.filter(c=>c.key!==chat).filter(c=>c.role==='chat'&&c.key===run.localExecutionScope.policy.chatModelKey));
  assert.throws(()=>scope(missing,run,agentGoalModelPreferences(run,preferences),new Set()),/总控或已冻结任务模型目录已失效/);
});
test('已有任务冻结模型真实失效仍报错',()=>{
  const changed=track({...structuredClone(run),tasks:[{kind:'llmText',data:{modelId:'missing::frozen'}}]});
  assert.throws(()=>scope(track(hostRegistry(changed)),changed,agentGoalModelPreferences(changed,preferences),new Set()),/总控或已冻结任务模型目录已失效/);
});
test('非本地范围保留原偏好三字段及有效选模结果',()=>{
  const normal=track({goalSupervisor:structuredClone(run.goalSupervisor),tasks:structuredClone(run.tasks)});
  const prefs=track({...preferences,videoModelId:video,conversationId:'不属于选模偏好'});
  const selected=agentGoalModelPreferences(normal,prefs);
  assert.deepEqual(selected,{modelId:chat,imageModelId:image,videoModelId:video});
  const result=scope(registry,normal,selected,new Set());
  assert.deepEqual(result,scope(registry,normal,prefs,new Set()));
  assert.deepEqual(result.modelSelectionScope.futureCandidates,{chat:[chat],image:[image],video:[video]});
  assert.deepEqual(agentGoalModelPreferences(normal,preferences),{modelId:chat,imageModelId:image,videoModelId:undefined});
  assert.deepEqual(agentGoalModelPreferences(normal,{modelId:null,imageModelId:'',videoModelId:null}),{modelId:null,imageModelId:'',videoModelId:null});
});
test('非本地范围失效图片偏好仍禁止静默切换',()=>{
  const normal=track({goalSupervisor:structuredClone(run.goalSupervisor),tasks:structuredClone(run.tasks)});
  const prefs=track({modelId:chat,imageModelId:'missing::image'});
  assert.throws(()=>scope(registry,normal,agentGoalModelPreferences(normal,prefs),new Set()),/助手该角色指定模型已失效/);
});
test('所有成功和失败路径均不修改run、偏好或注册表',()=>{
  for(const {value,before} of inputs)assert.deepEqual(value,before);
});
const result={pass:tests.filter(t=>t.status==='PASS').length,fail:tests.filter(t=>t.status==='FAIL').length,tests};
console.log(JSON.stringify(result,null,2));if(result.fail)process.exitCode=1;
