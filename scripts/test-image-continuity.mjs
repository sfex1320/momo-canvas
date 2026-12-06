// 真实图片适配器的生成→改图链路，网络/IPC 隔离；不生成收费图片。
import {createRequire} from 'node:module';
import {mkdtemp,writeFile,unlink,rmdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import assert from 'node:assert/strict';
const require=createRequire(import.meta.url);
const {build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const q={requests:[],seq:0};globalThis.__imageQa=q;globalThis.window={dispatchEvent(){}};
const resultImage='data:image/png;base64,YWJj';
const mocks={
 '../imageInfo':'export const imageDims=async()=>({w:1536,h:1024});',
 // 字节读取仍是执行边界；本用例只传静态内嵌 PNG，不允许新入口访问文件或网络。
 './services/assetFiles':'export const fetchBytes=async()=>{throw Error("本链路测试禁止读取本机或远程资产")};',
 // 网络提示由 HTTP 层负责；图片链路测试保留相同的导出接口。
 './http':'export const trimBase=s=>s.replace(/\\/+$/, "");export const readErrorBody=r=>r.text();export const bodyTooLargeHint=()=>"413 请求体过大";export async function xfetch(url,init,options){globalThis.__imageQa.requests.push({url,...init,options});const next=globalThis.__imageQa.responses?.shift();if(next)return new Response(JSON.stringify(next.body??{error:"unsupported response_format"}),{status:next.status});return new Response(JSON.stringify({data:[{b64_json:"YWJj"}],candidates:[{content:{parts:[{inline_data:{mime_type:"image/png",data:"YWJj"}}]}}]}));}',
 '../utils':'export const dataUrlToBlob=s=>new Blob([Buffer.from(s.split(",")[1],"base64")],{type:"image/png"});export const toDataUrl=async s=>s;',
 './utils':'export const isTauri=true;export const uid=()=>"img-"+(++globalThis.__imageQa.seq);export const toDataUrl=async s=>s;',
 './persist':'export const loadJSON=async()=>null;export const saveJSON=async()=>{};',
 '../modelMeta':'export {normalizeGptImageSize,isGptImageModel,transparentBackgroundSupport,gptImage26Features,gptMarkupSupport,imageNegativeSupport,imageSeedSupport} from "./src/core/modelMeta.ts";export const familyMaxCount=()=>4;export const grsaiGptRoute=c=>c;export const imageFamily=c=>c.protocol==="gemini"?"banana":"gpt";export const nearestAspect=()=>"3:2";export const gptSize=()=>({w:1024,h:1024});',
 '@tauri-apps/api/core':'export class Channel{};export async function invoke(cmd,p){if(cmd!=="codex_bridge_generate")throw Error(cmd);globalThis.__imageQa.requests.push(p.request);return {images:["data:image/png;base64,YWJj"]}}',
 './customProto':'export const resolveCustomProto=async()=>({name:"测试预设",submit:{url:"http://localhost/images",body:"{{prompt}} {{images}}"},resultPath:"data"});export const extractResultStrings=()=>["data:image/png;base64,YWJj"];export const render=s=>s;export async function runCustomFlow(p,vars,progress,signal,options){globalThis.__imageQa.requests.push({...vars,options});return {}};',
};
const dir=await mkdtemp(join(tmpdir(),'momo-image-qa-'));const file=join(dir,'images.cjs');
mocks['./utils']+='export const dataUrlToBlob=s=>new Blob([Buffer.from(s.split(",")[1],"base64")],{type:s.match(/^data:([^;]+)/)?.[1]??"image/png"});';
mocks['./modelMeta']=mocks['../modelMeta'];
try{
 const built=await build({entryPoints:[resolve('src/core/services/imageGen.ts')],bundle:true,platform:'node',format:'cjs',write:false,plugins:[{name:'隔离网络IPC',setup(b){b.onResolve({filter:/.*/},a=>mocks[a.path]?{path:a.path,namespace:'mock'}:undefined);b.onLoad({filter:/.*/,namespace:'mock'},a=>({contents:mocks[a.path],loader:'js',resolveDir:process.cwd()}));}}]});
 await writeFile(file,built.outputFiles[0].contents);const {generateImage}=require(file);
 for(const protocol of ['openai','gemini','custom:test','codex']){
  const card={protocol,baseUrl:'http://localhost/v1',model:'test-image',apiKey:''};
  let spec;
  const images=await generateImage(card,{operation:'generate',prompt:'画一只蓝猫',n:1,onRequestSpec:s=>spec=s});assert.equal(images[0],resultImage);
  if(protocol==='openai')assert.equal(spec.requestedSize,'1024x1024');
  if(protocol==='gemini')assert.equal(spec.requestedResolution,'1K');
  if(protocol==='custom:test'){assert.equal(spec.requestSpecKnown,false,'非JSON模板保留未知，不能捏造实际规格');assert.equal(spec.requestedSize,undefined);assert.equal(spec.requestedResolution,undefined);assert.equal(spec.protocolName,'测试预设');}
  await generateImage(card,{operation:'edit',prompt:'只把猫改成白色',refImages:images,n:1,newConversation:false});
  const request=q.requests.at(-1);
  if(protocol!=='codex')assert.equal(request.options?.timeoutMs ?? request.options?.submitTimeoutMs,600000,'生图应默认等待10分钟');
  if(protocol==='openai'){assert.ok(request.url.endsWith('/images/edits'));assert.equal(request.body.get('size'),'1536x1024');assert.equal(request.body.get('prompt'),'只把猫改成白色');assert.equal(await request.body.get('image').text(),'abc');}
  if(protocol==='gemini'){const parts=JSON.parse(request.body).contents[0].parts;assert.equal(parts[0].inline_data.data,'YWJj');assert.equal(parts[1].text,'只把猫改成白色');}
  if(protocol==='custom:test'){assert.deepEqual(JSON.parse(request.images),[resultImage]);assert.equal(request.prompt,'只把猫改成白色');}
  if(protocol==='codex'){assert.equal(request.operation,'edit');assert.equal(request.newConversation,true);assert.equal(request.prompt,'只把猫改成白色');assert.deepEqual(request.refs,[resultImage]);}
  if(protocol!=='codex'){
   await generateImage(card,{prompt:'测试自定义等待',timeoutMs:180000});
   const configured=q.requests.at(-1);assert.equal(configured.options?.timeoutMs??configured.options?.submitTimeoutMs,180000);
  }
  const before=q.requests.length;await assert.rejects(()=>generateImage(card,{operation:'edit',prompt:'修改'}),/必须提供原图/);assert.equal(q.requests.length,before);
  console.log('通过：'+protocol+' 生成后编辑保留原图与修改原文；缺原图不提交。');
 }
 const card={protocol:'openai',baseUrl:'http://localhost/v1',model:'test-image',apiKey:''},added=[];
 const check=async(name,run)=>{try{await run();added.push({name,status:'PASS'})}catch(error){added.push({name,status:'FAIL',error:String(error)})}};
 await check('严格生图失败不得另发兼容POST',async()=>{q.requests=[];q.responses=[{status:400},{status:200,body:{data:[{b64_json:'YWJj'}]}}];await assert.rejects(generateImage(card,{prompt:'原Agent单份请求',n:1,singleSubmit:true}),/400/);assert.equal(q.requests.length,1);assert.equal(q.responses.length,1);});
 // AGENTS.md 2026-11-02：GPT Image 不再发送 response_format，也不再用第二个 POST 兼容重试。
 await check('手动GPT请求同样不发送response_format且400不重发',async()=>{q.requests=[];q.responses=[{status:400},{status:200,body:{data:[{b64_json:'YWJj'}]}}];await assert.rejects(generateImage(card,{prompt:'原手动兼容行为',n:1}),/400/);assert.equal(q.requests.length,1);assert.equal(q.responses.length,1);assert.equal(Object.hasOwn(JSON.parse(q.requests[0].body),'response_format'),false);});
 await check('严格Gemini多POST在首笔之前整体拒绝',async()=>{q.requests=[];delete q.responses;await assert.rejects(generateImage({...card,protocol:'gemini'},{prompt:'不能以一个意图发多POST',n:2,singleSubmit:true}),/单次|单笔|多次|多个|一次/);assert.equal(q.requests.length,0);});
 await check('严格Gemini合法单份仍只发一笔',async()=>{q.requests=[];delete q.responses;assert.deepEqual(await generateImage({...card,protocol:'gemini'},{prompt:'单份仍可提交',n:1,singleSubmit:true}),[resultImage]);assert.equal(q.requests.length,1);});
 console.log(JSON.stringify({added,pass:added.filter(t=>t.status==='PASS').length,fail:added.filter(t=>t.status==='FAIL').length,newModelCalls:0,networkCalls:0}));assert.equal(added.filter(t=>t.status==='FAIL').length,0);
}finally{delete globalThis.__imageQa;await unlink(file).catch(()=>{});await rmdir(dir);}
