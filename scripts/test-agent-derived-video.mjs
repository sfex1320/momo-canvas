// 真实描述与协调器；只替换本机FFmpeg、ComfyUI和文件端口，不接用户环境。
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const q=globalThis.__p19DerivedVideo={available:true,unavailable:'ComfyUI 离线',free:24*1024**3,calls:[],frames:{source:48,output:48},probe:{source:{durationSec:2,width:480,height:270,fps:24,hasAudio:true,audioMetadataVersion:1,audioStreamCount:1,audioSampleRate:48000,audioChannels:2},output:{durationSec:2,width:1280,height:720,fps:24,hasAudio:true,audioMetadataVersion:1,audioStreamCount:1,audioSampleRate:48000,audioChannels:2}},bytes:new Uint8Array([1,2,3]),badNative:false,outputBytes:new Uint8Array([4,5,6]),pcm:{source:[[0,.25,-.25,0],[.5,-.5,0,0]],output:[[0,.25,-.25,0],[.5,-.5,0,0]]}};
q.byteSource=src=>src==='source'?q.bytes:q.outputBytes;q.sha=src=>createHash('sha256').update(q.byteSource(src)).digest('hex');
const decodeClass=class{constructor(_channels,_length,rate){this.rate=rate;}async decodeAudioData(buffer){const which=new Uint8Array(buffer)[0]===1?'source':'output';return{sampleRate:this.rate,numberOfChannels:2,length:4,getChannelData:index=>Float32Array.from(q.pcm[which][index])};}};
globalThis.OfflineAudioContext=decodeClass;
const mocks={
 '../utils':`export const isTauri=true;`,
 '../stores/settingsStore':`export const useSettings={getState:()=>({settings:{comfy:{host:'http://127.0.0.1:8188'}}})};`,
 '../stores/directorStore':`export const useDirector={getState:()=>({mediaTool:{}})};`,
 './derivedAvailability':`export const readAgentSeedvrAvailability=async()=>({available:globalThis.__p19DerivedVideo.available,reason:globalThis.__p19DerivedVideo.unavailable});`,
 '../services/http':`export const xfetch=async()=>({ok:true,json:async()=>({system:{ram_free:64*1024**3},devices:[{type:'cuda',vram_free:globalThis.__p19DerivedVideo.free}]})});`,
 '../enhanceSeedvrVideo':`const q=globalThis.__p19DerivedVideo; export const checkSeedvrVideoAvailability=async()=>({ok:q.available,host:'http://127.0.0.1:8188',message:q.unavailable,objectInfo:{}});export const readSeedvrVideoMetadata=async()=>({width:480,height:270,durationSec:2,fps:24});export const runSeedvrVideoUpscale=async(_source,_data,callbacks)=>{q.calls.push('submit');callbacks?.onProgress?.({message:'处理帧',percent:50});return q.badNative?{ok:false,reason:'comfy',message:'输出不合格'}:{ok:true,src:'output',width:1280,height:720,models:{dit:'3b-Q4'},frames:48,framesEstimated:true,keepAudio:true,durationMs:100,notices:[],stageTimings:[]}};`,
 '../enhanceSeedvrVideoWorkflow':`export const buildSeedvrVideoWorkflow=()=>({resolution:720,models:{dit:'3b-Q4'},keepAudio:true});export const estimateSeedvrVideoResources=()=>({vramMb:8192,ramMb:4096});`,
 './videoDecodeHost':`export const readAgentFullVideoDecode=async path=>{const q=globalThis.__p19DerivedVideo;return{proof:{schemaVersion:1,requestId:'proof-'+path,sha256:q.sha(path),byteLength:3,decodedFrames:q.frames[path],videoScope:'all-moving',audioChecked:true,complete:true},meta:{...q.probe[path]}}};`,
 '../services/assetFiles':`export const localAssetPath=path=>path.startsWith('blob:')?null:path;export const fetchBytes=async src=>({bytes:globalThis.__p19DerivedVideo.byteSource(src)});`,
 '@tauri-apps/api/core':`export const invoke=async(command,args)=>{if(command!=='media_probe')throw Error('禁止其他native命令');return{...globalThis.__p19DerivedVideo.probe[args.input]}};`,
};
const b=await build({stdin:{contents:"export * from './src/core/agentRuntime/derivedCapabilities/videoEnhance';export * from './src/core/agentRuntime/derivedVideo';",resolveDir:process.cwd()},bundle:true,platform:'node',format:'cjs',write:false,logLevel:'silent',plugins:[{name:'只隔离本机执行端口',setup(build){build.onResolve({filter:/.*/},a=>mocks[a.path]?{path:a.path,namespace:'port'}:undefined);build.onLoad({filter:/.*/,namespace:'port'},a=>({contents:mocks[a.path],loader:'js'}));}}]});
const m={exports:{}};new Function('module','exports','require',b.outputFiles[0].text)(m,m.exports,require);const api=m.exports,c=api.videoEnhanceCapability;
let checks=0;
for(const data of [{resolution:720},{resolution:2160,batchSize:9,keepAudio:true}]){assert.doesNotThrow(()=>c.validate(data));checks++;}
for(const data of [{resolution:719},{resolution:720,keepAudio:false},{resolution:720,batchSize:6},{resolution:720,host:'http://remote'},{resolution:720,ditModel:''}]){assert.throws(()=>c.validate(data));checks++;}
assert.throws(()=>c.assertAvailable({},{}),/ComfyUI|显存|本机/);checks++;
assert.doesNotThrow(()=>c.assertAvailable({resolution:720},{seedvr:{available:true}}));checks++;
const progress=[];let r=await api.runAgentVideoEnhance('source',{resolution:720},undefined,s=>progress.push(s));assert.equal(r.outputs[0].src,'output');assert.match(r.report,/Agent/);assert.equal(q.calls.length,1);assert(progress.length);checks+=4;
q.available=false;await assert.rejects(api.runAgentVideoEnhance('source',{resolution:720}),/离线/);assert.equal(q.calls.length,1);q.available=true;checks+=2;
q.free=1024**3;await assert.rejects(api.runAgentVideoEnhance('source',{resolution:720}),/显存/);assert.equal(q.calls.length,1);q.free=24*1024**3;checks+=2;
const d={status:'done',resultUrl:'output',resultW:1280,resultH:720,resolution:720,productionReady:true};
let facts=await api.inspectAgentDerivedVideo('source','output',{resolution:720});assert.equal(facts.sourceFrames,48);assert.equal(facts.outputFrames,48);assert.equal(facts.productionReady,true);assert(c.outputChecks(d,{width:1280,height:720,videoFacts:facts}).every(v=>v.passed));checks+=4;
q.frames.output=47;facts=await api.inspectAgentDerivedVideo('source','output',{resolution:720});assert.equal(facts.productionReady,false);assert(c.outputChecks(d,{width:1280,height:720,videoFacts:facts}).some(v=>v.rule==='derived-video-frames'&&!v.passed));q.frames.output=48;checks+=2;
q.probe.output.hasAudio=false;q.probe.output.audioStreamCount=0;facts=await api.inspectAgentDerivedVideo('source','output',{resolution:720});assert.equal(facts.audioPreserved,false);assert(c.outputChecks(d,{width:1280,height:720,videoFacts:facts}).some(v=>v.rule==='derived-video-audio'&&!v.passed));q.probe.output.hasAudio=true;q.probe.output.audioStreamCount=1;checks+=2;
facts=await api.inspectAgentDerivedVideo('source','blob:output',{resolution:720});assert.equal(facts.productionReady,false);assert.match(facts.reason,/本地|落盘/);assert(c.outputChecks(d,{width:1280,height:720}).some(v=>!v.passed));checks+=3;
q.probe.output.width=1278;facts=await api.inspectAgentDerivedVideo('source','output',{resolution:720});assert.equal(facts.dimensionsVerified,false);q.probe.output.width=1280;checks++;
const trusted=facts;assert.equal(trusted.audioContentVerified,true);assert.match(trusted.sourceAudioSha256,/^[a-f0-9]{64}$/);assert.equal(trusted.sourceAudioSha256,trusted.outputAudioSha256);checks+=3;
q.pcm.output[0][1]=-.75;facts=await api.inspectAgentDerivedVideo('source','output',{resolution:720});assert.equal(facts.audioPreserved,false,'同元数据不同音乐不能冒充原音轨');assert.equal(facts.audioContentVerified,false);assert(c.outputChecks(d,{width:1280,height:720,videoFacts:facts}).some(v=>v.rule==='derived-video-audio'&&!v.passed));q.pcm.output[0][1]=.25;checks+=3;
delete globalThis.OfflineAudioContext;facts=await api.inspectAgentDerivedVideo('source','output',{resolution:720});assert.equal(facts.audioContentVerified,false);assert.equal(facts.productionReady,false);globalThis.OfflineAudioContext=decodeClass;checks+=2;
assert(c.outputChecks(d,{width:1280,height:720,videoFacts:{...trusted,audioPreserved:true,productionReady:true,audioContentVerified:undefined,sourceAudioSha256:undefined,outputAudioSha256:undefined}}).some(v=>v.rule==='derived-video-audio'&&!v.passed),'缺音频内容证明不得仅凭元数据通过');checks++;
q.probe.source.hasAudio=false;q.probe.source.audioStreamCount=0;q.probe.output.hasAudio=false;q.probe.output.audioStreamCount=0;facts=await api.inspectAgentDerivedVideo('source','output',{resolution:720});assert.equal(facts.audioPreserved,true);checks++;
const stop=new AbortController();stop.abort();const submitted=q.calls.length;await assert.rejects(api.runAgentVideoEnhance('source',{resolution:720},stop.signal));assert.equal(q.calls.length,submitted);checks+=2;
q.probe.source.audioMetadataVersion=undefined;facts=await api.inspectAgentDerivedVideo('source','output',{resolution:720});assert.equal(facts.audioPreserved,false);q.probe.source.audioMetadataVersion=1;checks++;
q.frames.output=0;facts=await api.inspectAgentDerivedVideo('source','output',{resolution:720});assert.equal(facts.framesVerified,false);q.frames.output=48;checks++;
q.badNative=true;await assert.rejects(api.runAgentVideoEnhance('source',{resolution:720}),/不合格/);checks++;
console.log(`PASS ${checks} Agent video schema/executor/EOF/audio/delivery checks; real ComfyUI/FFmpeg calls=0`);
