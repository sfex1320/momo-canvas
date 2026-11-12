// 验证真实协议适配器的多轮正文、分块解码、流内错误及停止；网络和模型加载隔离，不调用收费服务。
import {createRequire} from 'node:module';
import {mkdtemp,writeFile,unlink,rmdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import assert from 'node:assert/strict';
const require=createRequire(import.meta.url);
const {build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const q={requests:[],response:null};globalThis.__chatQa=q;
const mocks={
 './http':'export const trimBase=s=>s.replace(/\\/+$/, "");export const readErrorBody=r=>r.text();export async function xfetch(url,init){const q=globalThis.__chatQa;q.requests.push({url,...init});return q.response;}',
 // GIF/SVG 转换由真实浏览器用例覆盖；本桩只保留既有静态参考，不接执行入口。
 '../imageUpload': "export const prepareImageReference=async s=>{const lower=s.toLowerCase(),path=lower.split('?')[0].split('#')[0];if(lower.startsWith('data:image/gif')||lower.startsWith('data:image/svg+xml')||path.endsWith('.gif')||path.endsWith('.svg'))throw Error('本用例禁止执行 GIF/SVG 转换');return s;};",
 '../utils':'export const shrinkForVision=async s=>s;',
 '../modelMeta':'export const builtinSearchTools=()=>undefined;export const anthropicWebSearchTools=()=>undefined;',
 './localLlm':'export const isLocalGgufCard=c=>c.protocol==="llamacpp";export const ensureRunningFromCard=async()=>"http://127.0.0.1:18080";',
 '../codexBridge':'export async function codexText(request,signal,progress){globalThis.__chatQa.requests.push(request);progress({delta:"你好"});return {text:"你好"}}',
};
const dir=await mkdtemp(join(tmpdir(),'momo-chat-qa-'));
const file=join(dir,'services.cjs');
function response(text){const bytes=new TextEncoder().encode(text);return new Response(new ReadableStream({start(c){for(let i=0;i<bytes.length;i+=2)c.enqueue(bytes.slice(i,i+2));c.close();}}));}
try {
 const built=await build({stdin:{contents:'export {chatStream} from "./src/core/services/llm";export {transcribe} from "./src/core/services/asr";export {generateAudio} from "./src/core/services/audioGen";',resolveDir:resolve('.')},bundle:true,platform:'node',format:'cjs',write:false,plugins:[{name:'服务边界',setup(b){b.onResolve({filter:/.*/},a=>Object.hasOwn(mocks,a.path)?{path:a.path,namespace:'mock'}:a.path==='./customProto'?{path:a.path,namespace:'mock'}:undefined);b.onLoad({filter:/.*/,namespace:'mock'},a=>({contents:mocks[a.path]??'export const absolutize=()=>{};export const extractResultStrings=()=>[];export const resolveCustomProto=()=>{};export const runCustomFlow=()=>{};',loader:'js'}));}}]});
 await writeFile(file,built.outputFiles[0].contents);const {chatStream,transcribe,generateAudio}=require(file);
 const messages=[{role:'user',text:'主角叫阿青',images:['data:image/png;base64,YQ==']},{role:'assistant',text:'记住了'},{role:'user',text:'她叫什么？'}];
 for(const protocol of ['openai','anthropic','gemini','ollama','llamacpp']){
  const event=protocol==='anthropic'?{type:'content_block_delta',delta:{type:'text_delta',text:'阿青'}}:protocol==='gemini'?{candidates:[{content:{parts:[{text:'阿青'}]}}]}:protocol==='ollama'?{message:{content:'阿青'},done:true}:{choices:[{delta:{content:'阿青'}}]};
  q.response=response((protocol==='ollama'?'':'data: ')+JSON.stringify(event)+'\n');
  const seen=[];const r=await chatStream({protocol,baseUrl:'http://127.0.0.1:18080/v1',model:'test',apiKey:''},messages,{system:'延续角色设定',onText:t=>seen.push(t)});
  assert.equal(r.text,'阿青');assert.equal(seen.at(-1),'阿青');
  const body=JSON.parse(q.requests.at(-1).body);const history=body.messages??body.contents;
  assert.deepEqual(history.filter(m=>m.role!=='system').map(m=>m.role),protocol==='gemini'?['user','model','user']:['user','assistant','user']);
  assert.ok(JSON.stringify(body).includes('主角叫阿青'));assert.ok(JSON.stringify(body).includes('YQ=='));
  console.log('通过：'+protocol+' 多轮角色、参考图和 UTF-8 分块流');
 }
 for(let i=0;i<2;i++)await chatStream({protocol:'codex'},messages,{conversationId:'same-session'});
 assert.equal(q.requests.at(-1).conversationId,'same-session');assert.equal(q.requests.at(-2).conversationId,'same-session');
 for(const protocol of ['openai','anthropic','gemini','ollama']) {
  const prefix=protocol==='ollama'?'':'data: ';
  const partial=protocol==='ollama'?{message:{content:'半句'}}:protocol==='anthropic'?{type:'content_block_delta',delta:{type:'text_delta',text:'半句'}}:protocol==='gemini'?{candidates:[{content:{parts:[{text:'半句'}]}}]}:{choices:[{delta:{content:'半句'}}]};
  q.response=response(prefix+JSON.stringify(partial)+'\n'+prefix+JSON.stringify({error:{message:'服务暂时不可用'}})+'\n');
  await assert.rejects(()=>chatStream({protocol,baseUrl:'http://127.0.0.1:18080/v1',model:'test',apiKey:''},messages),/服务暂时不可用/,'流中错误不能吞掉并把半句当成功');
 }
 let cancelled=false;
 q.response=new Response(new ReadableStream({cancel(){cancelled=true;}}));
 const stop=new AbortController();const pending=chatStream({protocol:'openai',baseUrl:'http://localhost/v1',model:'test'},messages,{signal:stop.signal});
 setTimeout(()=>stop.abort(),20);
 let timer;try { await assert.rejects(()=>Promise.race([pending,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('停止超时')),500);})]),e=>e.name==='AbortError'); } finally {clearTimeout(timer);}
 assert.equal(cancelled,true);console.log('通过：流内错误不伪装成功，停止中断挂起的流并释放读取器。');
 for(const protocol of ['openai','anthropic','gemini','ollama']) {
  const end=protocol==='openai'?'[DONE]':JSON.stringify(protocol==='anthropic'?{type:'message_stop'}:protocol==='gemini'?{candidates:[{finishReason:'STOP'}]}:{done:true});
  const part=protocol==='anthropic'?{type:'content_block_delta',delta:{type:'text_delta',text:'完成'}}:protocol==='gemini'?{candidates:[{content:{parts:[{text:'完成'}]}}]}:protocol==='ollama'?{message:{content:'完成'}}:{choices:[{delta:{content:'完成'}}]};
  const prefix=protocol==='ollama'?'':'data: ';
  q.response=new Response(new ReadableStream({start(c){c.enqueue(new TextEncoder().encode(prefix+JSON.stringify(part)+'\n'+prefix+end+'\n'));}}));
  let terminalTimer;try {
   const completed=await Promise.race([chatStream({protocol,baseUrl:'http://localhost/v1',model:'test'},messages),new Promise((_,reject)=>{terminalTimer=setTimeout(()=>reject(Error('收到完成标记后仍在等待连接关闭')),500);})]);
   assert.equal(completed.text,'完成');
  }finally{clearTimeout(terminalTimer);}
 }
 console.log('通过：各协议收到完成标记立即结束，不等待长连接关闭。');
 q.response=new Response(JSON.stringify({text:'本地识别成功'}));
 const local={protocol:'openai',baseUrl:'http://127.0.0.1:18080/v1',model:'local-asr',name:'本地识别',apiKey:''};
 assert.equal(await transcribe(local,{audio:new Blob(['voice'],{type:'audio/webm'}),lang:'zh'}),'本地识别成功');
 assert.equal(q.requests.at(-1).url,'http://127.0.0.1:18080/v1/audio/transcriptions');assert.equal(q.requests.at(-1).body.get('file').name,'speech.webm');
 globalThis.FileReader=class{async readAsDataURL(blob){this.result='data:audio/mpeg;base64,'+Buffer.from(await blob.arrayBuffer()).toString('base64');this.onload();}};
 q.response=new Response(new Uint8Array(256),{headers:{'content-type':'audio/mpeg'}});
 assert.match(await generateAudio({...local,model:'local-tts'},{text:'你好',voice:'local-speaker'}),/^data:audio\/mpeg/);
 assert.equal(q.requests.at(-1).url,'http://127.0.0.1:18080/v1/audio/speech');assert.equal(JSON.parse(q.requests.at(-1).body).voice,'local-speaker');
 console.log('通过：本地 ASR/TTS 兼容接口、录音格式、空密钥和音色透传。');
} finally {delete globalThis.__chatQa;await unlink(file).catch(()=>{});await rmdir(dir);}
