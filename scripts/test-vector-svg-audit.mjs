/** V2b：用 Chromium 原生 DOM 执行生产审计，不替换 auditSvg。 */
import test, {after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const {chromium}=require('C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
for(const key of ['TEMP','TMP','TMPDIR'])process.env[key]??=process.cwd()+'/work/build-cache/tmp';
const out=process.env.MOMO_QA_EVIDENCE??process.env.MOMO_QA_OUT??"work/build-cache/qa/test-vector-svg-audit";
await fs.mkdir(out,{recursive:true});
const bundle=await build({entryPoints:['src/core/vectorRebuild/svgAudit.ts'],bundle:true,write:false,format:'iife',globalName:'auditApi',platform:'browser'});
const structureBundle=await build({stdin:{contents:[
 "export * from './src/core/vectorRebuild/structuredCandidate';",
 "export * from './src/core/vectorRebuild/structured/manual';",
 "export {StructuredRefitSessions} from './src/core/vectorRebuild/structured/refit';",
 "export {createOffscreenRasterBackend} from './src/core/vectorRebuild/structured/backend';",
 "export {normalizeVectorCandidate} from './src/core/vectorRebuild/draft';",
].join('\n'),resolveDir:process.cwd()},bundle:true,write:false,format:'iife',globalName:'structureApi',platform:'browser'});
const browser=await chromium.launch({headless:true}),page=await browser.newPage(),results=[];
// localhost 安全上下文供真实引擎的 WebCrypto 指纹使用；页面本身由测试隔离响应。
await page.route('http://127.0.0.1/v2b-audit',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><title>V2b SVG 审计回归</title>'}));
await page.goto('http://127.0.0.1/v2b-audit', { timeout: 120000 });
await page.addScriptTag({content:bundle.outputFiles[0].text});
await page.addScriptTag({content:structureBundle.outputFiles[0].text});
after(async()=>{await browser.close();await fs.writeFile(out+'/audit-results.json',JSON.stringify({scope:'Chromium 原生 DOMParser/XMLSerializer + 生产 auditSvg',results},null,2));});
const wrap=body=>`<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20">${body}</svg>`;
const audit=svg=>page.evaluate(svg=>auditApi.auditSvg(svg),svg);

test('真实 V2 duck-192、画板1–3与语义候选通过审计；所有 id/data-*、路径及几何原样保留',async()=>{
 const files=(await fs.readdir('docs/qa/svg-structure-20261103')).filter(n=>/^(?:duck-192|board-[123])-(?:cpu|mask)-after\.svg$|^semantic-board-[123]\.svg$/.test(n));
 assert.equal(files.length,11);
 for(const file of files){
  const svg=await fs.readFile('docs/qa/svg-structure-20261103/'+file,'utf8');
  const result=await page.evaluate(svg=>{
   const snapshot=s=>{const doc=new DOMParser().parseFromString(s,'image/svg+xml');return{
    paths:[...doc.querySelectorAll('path')].map(e=>e.getAttribute('d')),
    attributes:[...doc.querySelectorAll('*')].flatMap((e,index)=>[...e.attributes].filter(a=>a.name==='id'||a.name.startsWith('data-')).map(a=>[index,e.localName,a.name,a.value])),
   };};
   const a=auditApi.auditSvg(svg);return{audit:a.ok?{ok:true}:a,before:snapshot(svg),after:a.ok?snapshot(a.svg):null,repeat:a.ok?auditApi.auditSvg(a.svg).ok:false};
  },svg);
  results.push({file,ok:result.audit.ok,paths:result.before.paths.length,attributes:result.before.attributes.length,...(!result.audit.ok?{reason:result.audit.reason}:{})});
  assert.ok(result.audit.ok,file+': '+result.audit.reason);
  assert.deepEqual(result.after,result.before,file+' 的路径、中文对象名和结构属性不得改变');
  assert.ok(result.repeat);
 }
});

test('所有精确属性及旧 data-part/data-z 可共存，空鞋带关系和中文 id 保留',async()=>{
 const svg=wrap('<g id="左鞋" data-part="左鞋" data-part-id="part-shoe-1" data-parent-shoe="shoe-1" data-z="1" data-layer="线条"><path id="鞋带_第一根" data-element="线条_黑色_连通元素_1" data-role="lace" data-source-path="lace-1" data-lace-index="0" data-over="lace-2 鞋带_第三根" data-under="" d="M0,0L1,1"/></g>');
 const result=await audit(svg);assert.ok(result.ok,result.reason);
 for(const name of ['id="左鞋"','id="鞋带_第一根"','data-under=""','data-over="lace-2 鞋带_第三根"'])assert.ok(result.svg.includes(name),name);
 assert.ok((await audit(wrap(`<g data-part="${'名'.repeat(256)}"/>`))).ok,'256字符边界允许');
});

test('真实生成/重拟合/手动编辑/改名/移动/撤销重做/旧稿迁移均通过审计',async()=>{
 const checked=await page.evaluate(async()=>{
  const api=structureApi,backend=api.createOffscreenRasterBackend(),sessions=new api.StructuredRefitSessions(),rgba=new Uint8ClampedArray(32*32*4).fill(255),checked=[];
  for(let y=6;y<26;y++)for(let x=8;x<24;x++){const i=(y*32+x)*4;rgba[i]=rgba[i+1]=rgba[i+2]=0;}
  const verify=(name,svg)=>{const a=auditApi.auditSvg(svg);if(!a.ok)throw Error(name+': '+a.reason);const parse=s=>new DOMParser().parseFromString(s,'image/svg+xml');
   const snapshot=s=>[...parse(s).querySelectorAll('g,path')].map(e=>[...e.attributes].map(a=>[a.name,a.value]));
   if(JSON.stringify(snapshot(svg))!==JSON.stringify(snapshot(a.svg)))throw Error(name+' 审计改变对象属性');
   checked.push({name,paths:parse(a.svg).querySelectorAll('path').length});
  };
  const generated=await sessions.run('audit-entrypoints',{width:32,height:32,rgba,options:{tolerance:1}},backend);
  verify('layeredSvg 首次生成',generated.svg);
  const original=api.compactStructuredResult(generated,1),id=original.parts[0].id;
  verify('structuredSvg 持久化生成',api.structuredSvg(original,32,32));
  const refitted=await sessions.refit('audit-entrypoints',original,{[id]:{tolerance:1.25,smoothing:50}},backend);
  verify('部件重拟合',refitted.svg);
  const history={past:[],future:[]};let value=refitted.candidate;
  value=api.renameStructuredPart(value,id,'中文部件',history);verify('部件改名',api.structuredSvg(value,32,32));
  value=api.commitPartMove(value,id,[1,2],history);verify('移动',api.structuredSvg(value,32,32));
  value=api.travelPartMove(value,history,'undo');verify('撤销',api.structuredSvg(value,32,32));
  value=api.travelPartMove(value,history,'redo');verify('重做',api.structuredSvg(value,32,32));
  const part=value.parts[0],path=part.paths.find(p=>!p.role.startsWith('occlusion-'));
  value=api.replaceManualGeometry(value,path.id,api.editSubpath(api.manualGeometry(path),0,g=>api.moveAnchors(g,[0],[.1,0])),32,32);
  verify('手动编辑',api.structuredSvg(value,32,32));
  const source={width:32,height:32,hash:'a'.repeat(64),revision:1};
  const raw={id:'old-schema-1',engine:'structured-redraw',structured:value,svg:api.structuredSvg(value,32,32),width:32,height:32,preview:'preview',objects:[],quality:{status:'NEEDS_REVIEW',profile:'structured-redraw',issues:[]}};
  const restored=api.normalizeVectorCandidate(JSON.parse(JSON.stringify(raw)),source);
  if(!restored)throw Error('旧稿往返丢失候选');verify('schemaVersion 1 读取/名称迁移',restored.svg);
  return checked;
 });
 assert.equal(checked.length,9);results.push({entrypoints:checked});
});

test('未列名或错误元素上的 data 属性拒绝',async()=>{
 for(const body of ['<g data-x="1"/>','<path data-x="1"/>','<g data-element="x"/>','<path data-part-id="x"/>','<svg data-layer="x"/>','<rect data-role="lace"/>']){
  const r=await audit(wrap(body));assert.equal(r.ok,false,body);results.push({rejected:body,reason:r.reason});
 }
});

test('已列名 data 值拒绝协议、URL、尖括号、控制字符及超长；鞋带索引和关系列表严格校验',async()=>{
 const invalid=['javascript:alert(1)','url(http://example.invalid/a)','url(#local)','https://example.invalid','//example.invalid','&lt;','&gt;','x&#10;y','x&#9;y','x&#13;y','x&#127;y','x&#x85;y','x'.repeat(257)];
 const attrs={g:['data-part','data-z','data-part-id','data-parent-shoe','data-layer'],path:['data-element','data-role','data-source-path','data-lace-index','data-over','data-under']};
 for(const [tag,names] of Object.entries(attrs))for(const name of names)for(const value of invalid){
  const r=await audit(wrap(`<${tag} ${name}="${value}"/>`));assert.equal(r.ok,false,`${tag}/${name} 必须拒绝 ${value}`);
 }
 for(const value of ['-1','1.5','NaN','Infinity','1e2','+1',' 1','','9007199254740992'])assert.equal((await audit(wrap(`<path data-lace-index="${value}"/>`))).ok,false,'无效索引 '+value);
 for(const name of ['data-over','data-under'])for(const value of ['lace-1,lace-2','lace-1/other','1lace',' lace-1','lace-1 ','lace-1&#9;lace-2'])assert.equal((await audit(wrap(`<path ${name}="${value}"/>`))).ok,false,'无效关系列表 '+value);
 results.push({negativeValueChecks:Object.values(attrs).flat().length*invalid.length+9+12,ok:true});
});
