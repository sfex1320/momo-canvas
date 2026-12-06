// 真实模板执行器与图片适配器，HTTP 边界全拦截；不读取用户配置或凭据。
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
const root = process.cwd(), core = path.join(root, 'src/core');
const evidence = path.resolve(process.env.MOMO_QA_EVIDENCE ?? 'work/build-cache/grsai/spec');
for (const name of ['TEMP', 'TMP', 'TMPDIR']) process.env[name] = path.join(root, 'work/build-cache/grsai/tmp');
await fs.mkdir(evidence, { recursive: true });
const require = createRequire(import.meta.url), { build } = createRequire(require.resolve('vite'))('esbuild');
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR42mP8/x8AAwMCAO+jhWQAAAAASUVORK5CYII=';
const image = 'data:image/png;base64,' + png;
const q = globalThis.__grsaiSpec = { calls: [], proto: null, first: { w: 1376, h: 768 } };
globalThis.fetch = async () => { throw Error('禁止真实网络'); };
const ports = new Map([
  ['utils', `export const isTauri=false;export const errMsg=e=>String(e?.message??e);export const dataUrlToBlob=s=>new Blob([Buffer.from(s.split(',')[1],'base64')],{type:'image/png'});export const toDataUrl=async()=>{throw Error('禁止外部下载')};`],
  ['stores/localGgufStore', 'export const useLocalGguf={getState:()=>({getByName:()=>undefined})};'],
  ['stores/logStore', 'export const redactSecrets=s=>s;export const sanitizeBody=s=>s;export const shouldSkipLog=()=>true;export const useRunLog={getState:()=>({push:()=>{}})};'],
  ['stores/settingsStore', 'export const useSettings={getState:()=>({settings:{customProtocols:[globalThis.__grsaiSpec.proto]}})};'],
  ['imageUpload', 'export const prepareImageUpload=async(refImages,mask)=>({refImages,mask});'],
  ['services/http', String.raw`export const trimBase=s=>s.replace(/\/+$/,'');export const readErrorBody=r=>r.text();export const bodyTooLargeHint=()=> '过大';export async function xfetch(url,init){const q=globalThis.__grsaiSpec;q.calls.push({url,body:JSON.parse(init.body)});return new Response(JSON.stringify({results:[{url:${JSON.stringify(image)}}],data:[{b64_json:${JSON.stringify(png)}}]}),{status:200,headers:{'content-type':'application/json'}});}`],
  ['codexBridge', `export const codexGenerate=async()=>{throw Error('禁止Codex图片调用')};`],
]);
const built = await build({stdin:{resolveDir:root,contents:`export {generateImage} from './src/core/services/imageGen';export {resolveImageSize} from './src/core/imageAutoSize';export * from './src/core/imageInfo';export {imageGenerationSupport} from './src/core/modelMeta';export {imageTierControl} from './src/core/imageTierControls';export {hiddenImageParameterNotice} from './src/modules/canvas/generationParameterNotice';export {migrateGrsaiImageProtocols} from './src/core/grsaiProtocolMigration';`},bundle:true,write:false,platform:'node',format:'cjs',logLevel:'silent',define:{'import.meta.env.DEV':'false'},plugins:[{name:'禁止远程与用户数据',setup(b){
  b.onResolve({filter:/^\./},a=>{
    const key=path.relative(core,path.resolve(a.resolveDir,a.path)).replaceAll('\\','/').replace(/\.tsx?$/,'');
    if(key==='imageInfo' && a.importer.endsWith('imageGen.ts')) return {path:'firstDims',namespace:'port'};
    return ports.has(key)?{path:key,namespace:'port'}:undefined;
  });
  b.onLoad({filter:/.*/,namespace:'port'},a=>({contents:a.path==='firstDims'?'export const imageDims=async()=>globalThis.__grsaiSpec.first;':ports.get(a.path),loader:'js',resolveDir:core}));
}}]});
const mod={exports:{}};new Function('module','exports','require',built.outputFiles[0].text)(mod,mod.exports,require);const api=mod.exports;
const card={id:'offline',name:'Grsai 离线夹具',model:'nano-banana-2.1',protocol:'custom:legacy',baseUrl:'https://grsai.dakka.com.cn',apiKey:''};
const body='{"model":"{{model}}","prompt":"{{prompt}}","images":{{?images}}{{images}}{{/images}}{{^images}}[]{{/images}},"aspectRatio":"1:1","imageSize":"1K","replyType":"json"}';
const old={id:'legacy',role:'image',name:'Grsai 生图',submit:{url:'{{baseUrl}}/v1/api/generate',method:'POST',body},resultPath:'results[].url'};
const checks=[], captures=[];
async function test(name,fn){try{await fn();checks.push({name,exitCode:0});console.log('PASS '+name);}catch(e){checks.push({name,exitCode:1,error:String(e.stack??e)});console.error('FAIL '+name,e);}}
async function run(proto,data={aspect:'16:9',resolution:'4K'},refs){
  q.proto=proto;q.calls=[];let spec;
  const resolved=api.resolveImageSize(card,data,refs?.length?q.first:null,!!refs?.length);
  const request={prompt:'桌面上的一只花瓶',...resolved,resolution:data.resolution,selectedAspect:data.aspect,selectedResolution:data.resolution,n:1,refImages:refs,singleSubmit:true,onRequestSpec:s=>{spec=s;}};
  const result=await api.generateImage(card,request);
  assert.equal(q.calls.length,1,'每个用例恰好一笔请求，无补跑、重投或换模型');assert.deepEqual(result,[image]);
  const capture={data,body:q.calls[0].body,spec};captures.push(capture);return capture;
}
await test('旧协议复现：实际 1:1/1K，旧版诊断为空（修复后须可诊断）',async()=>{
  const r=await run(old);assert.equal(r.body.aspectRatio,'1:1');assert.equal(r.body.imageSize,'1K');
  await fs.writeFile(path.join(evidence,'old-protocol.json'),JSON.stringify(r,null,2));
  if(process.argv.includes('--baseline')){assert.deepEqual(r.spec,{});return;}
  assert.equal(r.spec.selectedAspect,'16:9');assert.equal(r.spec.selectedResolution,'4K');assert.equal(r.spec.requestedAspect,'1:1');assert.equal(r.spec.requestedResolution,'1K');
  const notice=api.imageRequestNotice(r.spec,{w:1024,h:1024});assert.match(notice,/未按所选规格发送/);assert.match(notice,/实际发送 1:1 · 1K/);assert.match(notice,/模板写死/);assert.doesNotMatch(notice,/服务商.*降档/);
});
if(!process.argv.includes('--baseline')){
  const providers=[{id:card.id,name:card.name,baseUrl:card.baseUrl,apiKey:'',models:{image:{protocol:card.protocol,models:[card.model]}}}];
  const migrated=api.migrateGrsaiImageProtocols(providers,[old],[],1).protocols[0];
  await test('真实执行器请求矩阵：六比例×三档，仅提示词画面正文，每次一笔请求',async()=>{
    for(const aspect of ['1:1','16:9','9:16','4:3','3:4','21:9']) for(const resolution of ['1K','2K','4K']){
      const r=await run(migrated,{aspect,resolution});assert.equal(r.body.aspectRatio,aspect);assert.equal(r.body.imageSize,resolution);assert.deepEqual(r.body.images,[]);
      assert.equal(r.spec.requestedAspect,aspect);assert.equal(r.spec.requestedResolution,resolution);assert.equal(r.spec.fixedParameters,undefined);
      assert.equal(api.imageRequestNotice(r.spec,{w:4096,h:4096}),undefined);
    }
    assert.equal(api.imageGenerationSupport(card,[migrated]).aspect,true);assert.equal(api.imageGenerationSupport(card,[migrated]).resolution,true);
    assert.equal(api.imageTierControl(card,[migrated],'auto').tiers.length,3);
  });
  await test('自动/缺省与参考图：合法JSON、默认1K与1:1、首图最近比例，images条件不变',async()=>{
    for(const data of [{},{aspect:'auto'},{aspect:'auto',resolution:'4K'},{aspect:'',resolution:''}]){
      const noRef=await run(migrated,data);assert.equal(noRef.body.aspectRatio,'1:1');assert.equal(noRef.body.imageSize,data.resolution||'1K');assert.deepEqual(noRef.body.images,[]);
      const ref=await run(migrated,data,[image]);assert.equal(ref.body.aspectRatio,'16:9');assert.equal(ref.body.imageSize,data.resolution||'1K');assert.deepEqual(ref.body.images,[image]);
      assert.equal(api.imageRequestNotice(ref.spec,{w:4096,h:2160}),undefined);
    }
  });
  await test('Grsai 自动模式折算不出时保守1:1，不改变其他模型的拒绝语义',async()=>{
    const first=q.first;q.first=null;
    try { const r=await run(migrated,{aspect:'auto',resolution:'4K'},[image]);assert.equal(r.body.aspectRatio,'1:1'); }
    finally { q.first=first; }
    assert.throws(()=>api.resolveImageSize({...card,baseUrl:'https://fixture.invalid'},{aspect:'auto'},null,true),/无法读取/);
  });
  await test('Grsai GPT 仍走 OpenAI 图片接口，已迁移模板不会影响路由',async()=>{
    q.proto=migrated;q.calls=[];await api.generateImage({...card,model:'gpt-image-2.6-flare'},{prompt:'桌上的花瓶',size:'1024x1024',singleSubmit:true});
    assert.equal(q.calls.length,1);assert.equal(q.calls[0].url,'https://grsai.dakka.com.cn/v1/images/generations');assert.equal(q.calls[0].body.aspectRatio,undefined);
  });
  await test('极宽/极高首图仍折算到香蕉可用比例，其他模型保留超界拒绝',async()=>{
    const first=q.first;
    try { for(const [dims,aspect] of [[{w:8000,h:1000},'21:9'],[{w:1000,h:8000},'9:16']]) {
      q.first=dims;const r=await run(migrated,{aspect:'auto',resolution:'4K'},[image]);assert.equal(r.body.aspectRatio,aspect);assert.equal(r.body.imageSize,'4K');
      assert.throws(()=>api.resolveImageSize({...card,baseUrl:'https://fixture.invalid'},{aspect:'auto',resolution:'4K'},dims,true),/比例超出/);
    }} finally { q.first=first; }
  });
  await test('无规格的附加 imageConfig 对象不会遮蔽根级实际规格',async()=>{
    const proto={...migrated,submit:{...migrated.submit,body:migrated.submit.body.replace('"replyType"','"imageConfig":{"extra":true},"replyType"')}};
    const r=await run(proto);assert.equal(r.spec.requestedAspect,'16:9');assert.equal(r.spec.requestedResolution,'4K');assert.equal(api.imageRequestNotice(r.spec,{w:4096,h:2304}),undefined);
  });
  await test('消费能力与隐藏底注：固定、变量、未知模板，保存值均不变',async()=>{
    const data={aspect:'16:9',resolution:'4K'}, saved=structuredClone(data);
    assert.equal(api.imageGenerationSupport(card,[old]).aspect,false);assert.equal(api.imageGenerationSupport(card,[old]).resolution,false);
    assert.match(api.hiddenImageParameterNotice(data,card,[old]),/此协议未接入：比例、分辨率（不会发送）/);
    assert.deepEqual(data,saved);assert.equal(api.imageTierControl(card,[old],'16:9').tiers.length,0);
    assert.equal(api.imageGenerationSupport(card).aspect,true);
    const unknown={...old,submit:{...old.submit,body:'{"oops":{{?invalid}}'}};
    assert.equal(api.imageGenerationSupport(card,[unknown]).aspect,true);
  });
  await test('未发送/发送不符/低像素/一致各自有正确提示（两个真实尺寸夹具）',async()=>{
    const choice={selectedAspect:'16:9',selectedResolution:'4K',requestSpecKnown:true};
    const missing=api.imageRequestNotice(choice,{w:1024,h:1024});assert.match(missing,/未按所选规格发送/);assert.match(missing,/未发送/);
    for(const actual of [{w:1024,h:1024},{w:1376,h:768}]){
      const correct={...choice,requestedAspect:'16:9',requestedResolution:'4K'};
      assert.match(api.imageRequestNotice(correct,actual),/已按 4K 请求/);assert.match(api.imageRequestNotice(correct,actual),/低于所选档位/);
      assert.equal(api.imageRequestNotice(correct,{w:3840,h:2160}),undefined);
    }
    assert.equal(api.imageRequestNotice({...choice,requestSpecKnown:false},{w:1024,h:1024}),undefined,'未知模板不捏造未发送事实');
  });
}
await fs.writeFile(path.join(evidence,'result.json'),JSON.stringify({network:'全部拦截',checks,captures},null,2));
delete globalThis.__grsaiSpec;
if(checks.some(c=>c.exitCode))process.exitCode=1;
