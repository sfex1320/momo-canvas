import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const result=await build({entryPoints:['src/core/services/asrWav.ts'],bundle:true,platform:'node',format:'cjs',write:false});
const mod={exports:{}};new Function('module','exports',result.outputFiles[0].text)(mod,mod.exports);
const {encodeAsrWav}=mod.exports;
const bytes=encodeAsrWav(new Float32Array([-2,-1,0,1,2,NaN]));
const view=new DataView(bytes.buffer);
assert.equal(new TextDecoder().decode(bytes.slice(0,4)),'RIFF');
assert.equal(view.getUint32(4,true),bytes.length-8);
assert.equal(view.getUint16(22,true),1);
assert.equal(view.getUint32(24,true),16000);
assert.equal(view.getUint16(34,true),16);
assert.deepEqual(Array.from({length:6},(_,i)=>view.getInt16(44+i*2,true)),[-32768,-32768,0,32767,32767,0]);
assert.throws(()=>encodeAsrWav(new Float32Array()),/空/);
assert.throws(()=>encodeAsrWav(new Float32Array(16000*181)),/180/);
console.log('通过：本地 ASR WAV 格式、幅度边界、无效采样和时长限制。');

const q={calls:[],local:{loaded:true,status:{models:[{id:'whisper-base',name:'Base',ready:true},{id:'whisper-tiny',name:'Tiny',ready:true}]}},saved:null};
globalThis.__asrQa=q;
globalThis.document={documentElement:{setAttribute(){},classList:{toggle(){}}}};
const mocks={
 '../persist':'export const loadJSON=async()=>globalThis.__asrQa.saved;export const saveJSON=async(f,k,v)=>{globalThis.__asrQa.saved=v};',
 '../utils':'export const isTauri=false;export const uid=()=>"qa";',
 './localGgufStore':'export const useLocalGguf={getState:()=>({models:[],init:async()=>{}})};',
 './localAsrStore':'export const useLocalAsr={getState:()=>({...globalThis.__asrQa.local,init:async()=>{}})};',
 './uiStore':'export const toast=()=>{};',
 './logStore':'export const registerSecretSource=()=>{};',
 '../modelMeta':'export const grsaiGptRoute=c=>c;',
 './asrWav':'export const prepareAsrWav=async()=>new Uint8Array([1,2,3]);',
 './http':'export const trimBase=s=>s;export const readErrorBody=async()=>"";export const xfetch=async()=>{throw Error("不得上传到网络")};',
 '@tauri-apps/api/core':'export async function invoke(cmd,args){const q=globalThis.__asrQa;q.calls.push({cmd,args});if(cmd==="local_asr_cancel"){q.finish?.("已取消");return;}return new Promise(resolve=>{q.finish=resolve;if(!q.hang)resolve("本地识别文字")});}',
};
const bundle=await build({stdin:{contents:'export {useSettings,resolveModelCard,providersOfRole} from "./src/core/stores/settingsStore";export {transcribe} from "./src/core/services/asr";',resolveDir:process.cwd()},bundle:true,platform:'node',format:'cjs',write:false,plugins:[{name:'隔离持久化与IPC',setup(b){b.onResolve({filter:/.*/},a=>Object.hasOwn(mocks,a.path)?{path:a.path,namespace:'qa'}:undefined);b.onLoad({filter:/.*/,namespace:'qa'},a=>({contents:mocks[a.path],loader:'js'}));}}]});
const api={exports:{}};new Function('module','exports','require',bundle.outputFiles[0].text)(api,api.exports,require);
const {useSettings,resolveModelCard,providersOfRole,transcribe}=api.exports;
await useSettings.getState().init();
assert.equal(useSettings.getState().settings.models.defaults.asr,'local-asr::whisper-base');
assert.equal(providersOfRole('asr')[0].id,'local-asr');
const baseSettings=useSettings.getState().settings;
const remote={id:'remote',name:'云端',baseUrl:'https://example.invalid',apiKey:'',models:{asr:{protocol:'openai',models:['remote-model']}}};
useSettings.getState().importSettings({...baseSettings,models:{providers:[remote],defaults:{asr:'local-asr::whisper-base'}}});
assert.equal(useSettings.getState().settings.models.defaults.asr,'local-asr::whisper-base','配置归一化不得丢失本地默认');
assert.equal(resolveModelCard('asr').model,'whisper-base');
assert.equal(resolveModelCard('asr','local-asr::whisper-tiny').model,'whisper-tiny');
q.local.status.models[0].ready=false;
assert.throws(()=>resolveModelCard('asr'),/不会上传/);
assert.throws(()=>resolveModelCard('asr','local-asr::gone'),/不会上传/);
assert.equal(resolveModelCard('asr','remote::remote-model').model,'remote-model');
q.local.loaded=false;assert.throws(()=>resolveModelCard('asr'),/正在加载/);q.local.loaded=true;
q.local.status.models[0].ready=true;
assert.equal(await transcribe(resolveModelCard('asr'),{audio:new Blob(['test']),lang:'zh',hint:'简体中文，赛博朋克，海报'}),'本地识别文字');
assert.equal(q.calls.at(-1).cmd,'local_asr_transcribe');assert.equal(q.calls.at(-1).args.modelId,'whisper-base');
assert.equal(q.calls.at(-1).args.language,'zh');assert.equal(q.calls.at(-1).args.hint,'简体中文，赛博朋克，海报','领域提示必须沿真实本地服务传给识别引擎');
const preabort=new AbortController();preabort.abort();const before=q.calls.length;
await assert.rejects(()=>transcribe(resolveModelCard('asr'),{audio:new Blob(['test']),signal:preabort.signal}),e=>e.name==='AbortError');assert.equal(q.calls.length,before);
q.hang=true;const abort=new AbortController();const pending=transcribe(resolveModelCard('asr'),{audio:new Blob(['test']),signal:abort.signal});
await new Promise(resolve=>setTimeout(resolve,0));abort.abort();await assert.rejects(()=>pending,e=>e.name==='AbortError');
assert.equal(q.calls.at(-1).cmd,'local_asr_cancel');
console.log('通过：本地默认加载与迁移、模型切换、缺文件不转云端、真实服务路由、开始前与进行中取消。');
delete globalThis.__asrQa;
