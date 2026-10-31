// 离线请求与蒙版像素契约回归；不连接模型或桌面应用。
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdtemp,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const dir=await mkdtemp(join(tmpdir(),'momo-ps-model-request-'));let failures=0;
const test=async(name,fn)=>{try{await fn();console.log(`通过：${name}`);}catch(e){failures++;console.error(`失败：${name}\n${e.stack}`);}};
try{
 const result=await build({entryPoints:['src/core/photoshopBridge/modelRequest.ts'],bundle:true,platform:'node',format:'cjs',write:false});
 const file=join(dir,'request.cjs');await writeFile(file,result.outputFiles[0].contents);const e=require(file);
 await test('普通图片修改原文完整保留，三任务使用固定专用输出规范',()=>{
  const original='仅改变圆形颜色，保留排版';assert.equal(e.preparePhotoshopModelRequest({type:'image-edit',parameters:{prompt:original}}).prompt,original);
  for(const type of ['subject-mask','reference-style','texture']){const r=e.preparePhotoshopModelRequest({type,parameters:{prompt:original,...(type==='reference-style'?{referenceAssetId:'asset_ref'}:{})}});assert.equal(r.type,type);assert.equal(r.executionKind,`model-${type}`);assert.ok(r.prompt.endsWith(original));assert.equal(r.referenceAssetId,type==='reference-style'?'asset_ref':undefined);}
 });
 await test('请求未知字段、未冻结引用、空对象描述及媒体编码整体拒绝',()=>{
  for(const value of [{type:'asset-reference',parameters:{prompt:'x'}},{type:'reference-style',parameters:{prompt:'x'}},{type:'image-edit',parameters:{prompt:'x',referenceAssetId:'extra'}},{type:'subject-mask',parameters:{prompt:''}},{type:'texture',parameters:{prompt:'data:image/png;base64,AAAA'}},{type:'reference-style',parameters:{prompt:'x',referenceAssetId:'../other'}}])assert.throws(()=>e.preparePhotoshopModelRequest(value));
 });
 await test('四任务统一接受6000字符，超过上限在费用审阅前拒绝',()=>{for(const type of ['image-edit','subject-mask','reference-style','texture']){const parameters={prompt:'中'.repeat(6000),...(type==='reference-style'?{referenceAssetId:'asset_ref'}:{})};assert.ok(e.preparePhotoshopModelRequest({type,parameters}).prompt.endsWith(parameters.prompt));assert.throws(()=>e.preparePhotoshopModelRequest({type,parameters:{...parameters,prompt:parameters.prompt+'字'}}));}});
 await test('自定义单图模板保留旧编辑及蒙版/纹理，参考能力只在第二张实际图变量存在时发布',()=>{assert.deepEqual(e.photoshopModelCapabilities('custom:own',['{"image":"{{image}}"}']),['image-edit','subject-mask','texture']);for(const body of ['{"images":{{images}}}','{"a":"{{image}}","b":"{{image2}}"}'])assert.ok(e.photoshopModelCapabilities('custom:own',[body]).includes('reference-style'));assert.deepEqual(e.photoshopModelCapabilities('custom:own',['仅文本提示词']),[]);for(const protocol of ['codex','openai','gemini'])assert.equal(e.photoshopModelCapabilities(protocol).length,4);});
 await test('原尺寸灰阶非退化蒙版返回确定Alpha，彩色/透明/全白/全黑/尺寸错拒绝',()=>{
  const pixels=new Uint8ClampedArray([0,0,0,255,64,64,64,255,200,200,200,255,255,255,255,255]);
  assert.deepEqual([...e.validateSubjectMaskPixels({pixels,width:2,height:2},2,2)],[0,64,200,255]);
  for(const image of [{pixels:new Uint8ClampedArray([0,1,0,255,...pixels.slice(4)]),width:2,height:2},{pixels:new Uint8ClampedArray([0,0,0,254,...pixels.slice(4)]),width:2,height:2},{pixels:new Uint8ClampedArray(16).fill(255),width:2,height:2},{pixels:new Uint8ClampedArray([0,0,0,255,0,0,0,255,0,0,0,255,0,0,0,255]),width:2,height:2},{pixels,width:4,height:1}])assert.throws(()=>e.validateSubjectMaskPixels(image,2,2));
 });
}catch(e){failures++;console.error(e.message);}if(failures)process.exitCode=1;
