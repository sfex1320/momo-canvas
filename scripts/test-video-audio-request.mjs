// 原Ark模块/请求序列化直测；只替HTTP端口，首个请求即截获退出，不连接供应商。
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
const [rootArg=process.cwd(),outArg=(process.env.MOMO_QA_EVIDENCE??'work/build-cache/qa/test-video-audio-request'),depsArg=process.cwd()]=process.argv.slice(2);
const root=path.resolve(rootArg),out=path.resolve(outArg),deps=path.resolve(depsArg),require=createRequire(path.join(deps,'package.json'));
const {build}=createRequire(require.resolve('vite/package.json'))('esbuild'),sha=b=>createHash('sha256').update(b).digest('hex');
const sourcePath=path.join(root,'src/core/services/videoAdapters.ts'),source=await fs.readFile(sourcePath),tests=[];
await fs.mkdir(out,{recursive:true});
const q={requests:[],remoteCalls:0,networkAttempts:0},originalFetch=globalThis.fetch,stop=Error('仅截获请求，不提交');
q.capture=(url,init)=>{q.requests.push({url,method:init.method,body:JSON.parse(init.body)});throw stop;};
globalThis.__videoAudioRequestQA=q;
globalThis.fetch=()=>{q.networkAttempts++;throw Error('禁止真实网络');};
const check=async(name,fn)=>{try{await fn();tests.push({name,status:'PASS'});console.log('PASS '+name);}catch(e){tests.push({name,status:'FAIL',error:String(e)});console.error('FAIL '+name+': '+e.message);}};
try{
 const mocks={
  './http.ts':`export const trimBase=s=>s.replace(/\\/+$/,'');export const xfetch=(...a)=>globalThis.__videoAudioRequestQA.capture(...a);`,
  './remoteSubmitGuard':`const reject=()=>{globalThis.__videoAudioRequestQA.remoteCalls++;throw Error('本检查不进入远程提交授权');};export const remoteRequestGuard=reject,reportRemoteJob=reject,reportRemoteTerminal=reject;`,
 };
 const compiled=await build({stdin:{contents:source.toString('utf8'),resolveDir:path.dirname(sourcePath),loader:'ts'},bundle:true,write:false,platform:'node',format:'cjs',plugins:[{name:'仅隔离HTTP端口',setup(b){b.onResolve({filter:/.*/},a=>Object.hasOwn(mocks,a.path)?{path:a.path,namespace:'fixture'}:undefined);b.onLoad({filter:/.*/,namespace:'fixture'},a=>({contents:mocks[a.path],loader:'js'}));}}]});
 const file=path.join(out,'actual-video-adapters.cjs');await fs.writeFile(file,compiled.outputFiles[0].contents);const api=require(file);
 const card=Object.freeze({id:'fixture-ark',name:'人工协议检查',protocol:'ark',baseUrl:'https://ark-fixture.invalid',model:'doubao-seedance-2-0-fixture',apiKey:''}),base=Object.freeze({prompt:'人工参数检查，不生成',duration:'7'});
 for(const audio of [false,true])await check('Ark显式'+audio+'发送官方generate_audio且没有旧audio键',()=>{const {body}=api.buildArkSeedanceBody(card,{...base,audio});assert.equal(body.generate_audio,audio);assert.equal(Object.hasOwn(body,'audio'),false);});
 await check('缺省和显式undefined均省略两音频键，保持原供应商默认',()=>{for(const req of [base,{...base,audio:undefined}]){const {body}=api.buildArkSeedanceBody(card,req);assert.equal(Object.hasOwn(body,'generate_audio'),false);assert.equal(Object.hasOwn(body,'audio'),false);assert.deepEqual(body,{model:card.model,content:[{type:'text',text:base.prompt}],duration:7,watermark:false});}});
 await check('其余Ark body/report完整保持，原输入没有变更',()=>{const req={...base,image:'fixture-first',refImages:['fixture-ref'],lastFrame:'fixture-last',video:'fixture-video',resolution:'1080p',aspect:'9:16',seed:0,fps:24},before=structuredClone(req);const {body,report}=api.buildArkSeedanceBody(card,req);assert.deepEqual(body,{model:card.model,content:[{type:'text',text:base.prompt},{type:'image_url',image_url:{url:'fixture-first'}},{type:'image_url',image_url:{url:'fixture-ref'}},{type:'image_url',image_url:{url:'fixture-last',role:'last_frame'}},{type:'video_url',video_url:{url:'fixture-video'}}],duration:7,watermark:false,resolution:'1080p',ratio:'9:16',seed:0});assert.deepEqual(report,{durationSec:7,resolution:'1080p',unapplied:[{field:'fps',reason:'火山方舟协议没有帧率直出参数——未发送 fps'}]});assert.deepEqual(req,before);for(const audio of [false,true]){const changed=api.buildArkSeedanceBody(card,{...req,audio});const {generate_audio,...rest}=changed.body;assert.deepEqual(rest,body);assert.deepEqual(changed.report,report);}});
 for(const audio of [false,true,undefined])await check('原genArkSeedance序列化'+String(audio)+'至首个HTTP端口，截获即停止',async()=>{q.requests.length=0;const req={...base,...(audio===undefined?{}:{audio})};await assert.rejects(api.genArkSeedance(card,req),e=>e===stop);assert.equal(q.requests.length,1);const sent=q.requests[0];assert.equal(sent.method,'POST');assert.equal(sent.url,card.baseUrl+'/api/v3/contents/generations/tasks');assert.deepEqual(sent.body,api.buildArkSeedanceBody(card,req).body);assert.equal(Object.hasOwn(sent.body,'audio'),false);assert.equal(Object.hasOwn(sent.body,'generate_audio'),audio!==undefined);if(audio!==undefined)assert.equal(sent.body.generate_audio,audio);});
 await check('0网络/0模型/0上传，未进入提交授权或轮询',()=>{assert.equal(q.networkAttempts,0);assert.equal(q.remoteCalls,0);});
}catch(e){tests.push({name:'直接脚本',status:'FAIL',error:e.stack??String(e)});}
finally{
 globalThis.fetch=originalFetch;delete globalThis.__videoAudioRequestQA;
 const result={schemaVersion:1,at:new Date().toISOString(),status:tests.every(t=>t.status==='PASS')?'PASS_VIDEO_AUDIO_REQUEST_ISOLATED':'FAIL_VIDEO_AUDIO_REQUEST_ISOLATED',sourcePath,sourceSha256:sha(source),scriptSha256:sha(await fs.readFile(fileURLToPath(import.meta.url))),tests,pass:tests.filter(t=>t.status==='PASS').length,fail:tests.filter(t=>t.status==='FAIL').length,networkCalls:0,newModelCalls:0,uploads:0,AppConnections:0,backendAcceptance:'UNVERIFIED',scope:'原完整videoAdapters模块和原genArkSeedance序列化；HTTP端口截获抛错，非真实生成或后端接受证明'};
 await fs.writeFile(path.join(out,'result.json'),JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify({status:result.status,pass:result.pass,fail:result.fail}));if(result.fail)process.exitCode=1;
}
