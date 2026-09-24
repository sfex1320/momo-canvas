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
 './http':'export const trimBase=s=>s.replace(/\\/+$/, "");export const readErrorBody=r=>r.text();export async function xfetch(url,init){globalThis.__imageQa.requests.push({url,...init});return new Response(JSON.stringify({data:[{b64_json:"YWJj"}],candidates:[{content:{parts:[{inline_data:{mime_type:"image/png",data:"YWJj"}}]}}]}));}',
 '../utils':'export const dataUrlToBlob=s=>new Blob([Buffer.from(s.split(",")[1],"base64")],{type:"image/png"});export const toDataUrl=async s=>s;',
 './utils':'export const isTauri=true;export const uid=()=>"img-"+(++globalThis.__imageQa.seq);export const toDataUrl=async s=>s;',
 './persist':'export const loadJSON=async()=>null;export const saveJSON=async()=>{};',
 '../modelMeta':'export const grsaiGptRoute=c=>c;export const gptSize=()=>({w:1024,h:1024});',
 '@tauri-apps/api/core':'export class Channel{};export async function invoke(cmd,p){if(cmd!=="codex_bridge_generate")throw Error(cmd);globalThis.__imageQa.requests.push(p.request);return {images:["data:image/png;base64,YWJj"]}}',
 './customProto':'export const resolveCustomProto=async()=>({name:"测试预设",submit:{url:"http://localhost/images",body:"{{prompt}} {{images}}"},resultPath:"data"});export const extractResultStrings=()=>["data:image/png;base64,YWJj"];export const render=s=>s;export async function runCustomFlow(p,vars){globalThis.__imageQa.requests.push(vars);return {}};',
};
const dir=await mkdtemp(join(tmpdir(),'momo-image-qa-'));const file=join(dir,'images.cjs');
try{
 const built=await build({entryPoints:[resolve('src/core/services/imageGen.ts')],bundle:true,platform:'node',format:'cjs',write:false,plugins:[{name:'隔离网络IPC',setup(b){b.onResolve({filter:/.*/},a=>mocks[a.path]?{path:a.path,namespace:'mock'}:undefined);b.onLoad({filter:/.*/,namespace:'mock'},a=>({contents:mocks[a.path],loader:'js'}));}}]});
 await writeFile(file,built.outputFiles[0].contents);const {generateImage}=require(file);
 for(const protocol of ['openai','gemini','custom:test','codex']){
  const card={protocol,baseUrl:'http://localhost/v1',model:'test-image',apiKey:''};
  const images=await generateImage(card,{operation:'generate',prompt:'画一只蓝猫',n:1});assert.equal(images[0],resultImage);
  await generateImage(card,{operation:'edit',prompt:'只把猫改成白色',refImages:images,n:1,newConversation:false});
  const request=q.requests.at(-1);
  if(protocol==='openai'){assert.ok(request.url.endsWith('/images/edits'));assert.equal(request.body.get('prompt'),'只把猫改成白色');assert.equal(await request.body.get('image').text(),'abc');}
  if(protocol==='gemini'){const parts=JSON.parse(request.body).contents[0].parts;assert.equal(parts[0].inline_data.data,'YWJj');assert.equal(parts[1].text,'只把猫改成白色');}
  if(protocol==='custom:test'){assert.deepEqual(JSON.parse(request.images),[resultImage]);assert.equal(request.prompt,'只把猫改成白色');}
  if(protocol==='codex'){assert.equal(request.operation,'edit');assert.equal(request.newConversation,true);assert.equal(request.prompt,'只把猫改成白色');assert.deepEqual(request.refs,[resultImage]);}
  const before=q.requests.length;await assert.rejects(()=>generateImage(card,{operation:'edit',prompt:'修改'}),/必须提供原图/);assert.equal(q.requests.length,before);
  console.log('通过：'+protocol+' 生成后编辑保留原图与修改原文；缺原图不提交。');
 }
}finally{delete globalThis.__imageQa;await unlink(file).catch(()=>{});await rmdir(dir);}
