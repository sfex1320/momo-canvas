// 核对实际 runner 的参数、单次提交和结果提示；所有执行边界均隔离。
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const root=process.cwd(),req=createRequire(path.join(root,'package.json'));
const ts=req('typescript'),{build}=createRequire(req.resolve('vite'))('esbuild');
const ast=ts.createSourceFile('runner.ts',await fs.readFile('src/core/runner.ts','utf8'),ts.ScriptTarget.Latest,true);
const fn=ast.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text==='runImageGen');
assert(fn);
const pre=`
import { isMockCard } from "./mockProviderPolicy";
const q=globalThis.__g26Runner;
const useBoard={getState:()=>({nodes:[{id:'node',data:q.data}],activeId:'board'})};
const collectUpstream=()=>({texts:[],images:q.refs??[]}),isSizeDirective=()=>false,rawImagePrompt=()=> '测试',brandPrompt=(_,p)=>p,localizePrompt=async p=>p,resolveAtRefs=p=>p,creativityPhrase=()=>null;
const upd=(_,p)=>Object.assign(q.data,p),taskSignal=()=>undefined,resolveModelCard=()=>q.card,budgetGate=()=>({}),estimateCost=()=>0;
const imageFamily=()=> 'gpt',resolveImageSize=()=>{if(q.rejectStaticSize)throw Error('静态尺寸不合法');return {size:'1024x1024'}},isAutoImageSize=()=>false,applySizeDirective=()=>({}),familyMaxCount=()=>10;
const requireImageCount=(_,n)=>n,useSettings={getState:()=>({settings:{customProtocols:[]}})};
const imageDims=async()=>q.actual,imageSizeNotice=(requested,actual)=>actual&&requested!==actual.w+'x'+actual.h?'尺寸不符':undefined;
const pushError=(...v)=>q.errors.push(v),toast=()=>{},modelKey=(id,m)=>id+'::'+m,pushHistory=(_,h)=>q.history=h;
const usePromptHist={getState:()=>({record:()=>{}})},useUi={getState:()=>({addGallery:()=>{}})},useUsage={getState:()=>({record:()=>{}})};
const isTauri=false,assetUrl=s=>s,collectToLibrary=(kind,results,meta)=>{q.assetMeta=meta;return[]},maybeAutoSave=async()=>{},agentImageRequestAssetId=()=>{},isAbortError=()=>false,errMsg=e=>e.message;
async function runGenWithFallback(_,card,signal,run,options){q.fallbackOptions=options;return{result:await run(card),card,usedFallback:false}}
async function generateImage(c,r){q.requests.push(r);if(q.failure)throw Error(q.failure);r.onRequestSpec?.({requestedSize:'1024x1024'});if(q.notice)r.onResultNotice?.(q.notice);return q.results}
`;
const built=await build({stdin:{contents:pre+'\n'+fn.getText(ast),loader:'ts',resolveDir:path.join(root,'src/core')},bundle:true,write:false,platform:'node',format:'cjs',plugins:[{name:'隔离本地端口',setup(b){
b.onResolve({filter:/(?:localGgufStore|codexRecovery|imageAlpha)$/},a=>({path:a.path.split('/').at(-1),namespace:'port'}));
b.onLoad({filter:/.*/,namespace:'port'},a=>({loader:'js',contents:a.path==='imageAlpha'?'export const imageAlpha=async(src,threshold=255)=>{globalThis.__g26Runner.alphaThreshold=threshold;return {hasAlpha:true,transparentFraction:threshold===250?.458:1}};':a.path==='codexRecovery'?'export const captureCodexRecoveryScope=async()=>{throw Error("禁止Codex调用")};export const bindCodexAgentScope=x=>x;':'export const useLocalGguf={getState:()=>({getByName:()=>undefined})};'}));
}}]});
const q=globalThis.__g26Runner={};const mod={exports:{}};new Function('module','exports','require',built.outputFiles[0].text)(mod,mod.exports,req);
function reset(data={},extra={}){Object.assign(q,{card:{id:'fixture',name:'测试模型',model:'gpt-image-2.6-flare',protocol:'openai',baseUrl:'https://fixture.invalid',apiKey:''},requests:[],errors:[],history:null,results:['data:image/png;base64,YWJj'],actual:{w:1024,h:1024},notice:undefined,failure:undefined,fallbackOptions:undefined,assetMeta:undefined,refs:[],rejectStaticSize:false,alphaThreshold:undefined,data:{status:'idle',prompt:'测试',count:1,results:[],...data},...extra});}
const rows=[];
async function test(name,run){try{await run();rows.push({name,passed:true});console.log('PASS '+name);}catch(e){rows.push({name,passed:false,error:e.stack});console.error('FAIL '+name,e);}}
await test('节点新字段传入请求并保存历史',async()=>{reset({outputFormat:'gif',gifFrameCount:6,gifFrameMs:120,gifSize:'inherit',svgModel:'gpt-6.1-terra',svgReasoning:'high',complexity:'medium'});await mod.exports.runImageGen('node');assert.equal(q.data.status,'done');assert.equal(q.requests.length,1);for(const [key,value]of Object.entries({outputFormat:'gif',gifFrameCount:6,gifFrameMs:120,gifSize:'inherit',svgModel:'gpt-6.1-terra',svgReasoning:'high',complexity:'medium'})){assert.equal(q.requests[0][key],value);assert.equal(q.history.params[key],value);assert.equal(q.assetMeta.gen[key],value);}assert.equal(q.fallbackOptions.singleSubmit,true);});
await test('生成透明诊断显式使用250阈值，原统计默认值不变',async()=>{
  reset({background:'transparent'});await mod.exports.runImageGen('node');assert.equal(q.data.status,'done');assert.equal(q.alphaThreshold,250);assert.equal(q.data.resultDiagnostics[0].alpha.transparentFraction,.458);
});
await test('GIF 自动尺寸绕过静态尺寸解析，沿用时仍校验',async()=>{
  reset({outputFormat:'gif'},{rejectStaticSize:true});await mod.exports.runImageGen('node');assert.equal(q.data.status,'done');assert.equal(q.requests[0].size,'auto');
  reset({outputFormat:'gif',gifSize:'inherit'},{rejectStaticSize:true});await mod.exports.runImageGen('node');assert.equal(q.data.status,'error');assert.equal(q.requests.length,0);
});
await test('SVG 有上游图或节点固定参考图时零提交',async()=>{
  reset({outputFormat:'svg',svgModel:'gpt-6.1-terra'},{refs:['data:image/png;base64,YWJj']});await mod.exports.runImageGen('node');
  assert.equal(q.data.status,'error');assert.match(q.data.error,/SVG 只能文字生成，不能带参考图/);assert.equal(q.requests.length,0);
});
await test('SVG 多张或多路在提交前拒绝，不静默改数',async()=>{for(const data of [{count:2},{parallel:2}]){reset({outputFormat:'svg',...data});await mod.exports.runImageGen('node');assert.equal(q.data.status,'error');assert.match(q.data.error,/SVG.*(?:1|单张|单路)/i);assert.equal(q.requests.length,0);}});
await test('仅支持的 GIF/SVG 强制单次提交，普通 PNG 与 2.5 使用相同重试设置',async()=>{
  for(const outputFormat of ['gif','svg']){reset({outputFormat},{failure:'服务端失败（500）'});await mod.exports.runImageGen('node');assert.equal(q.data.status,'error');assert.equal(q.requests.length,1);assert.equal(q.fallbackOptions.singleSubmit,true);assert.equal(q.requests[0].singleSubmit,true);}
  const modes=[];for(const model of ['gpt-image-2.5-flare','gpt-image-2.6-flare'])for(const outputFormat of [undefined,'png']){reset({outputFormat});q.card.model=model;await mod.exports.runImageGen('node');assert.equal(q.data.status,'done');assert.equal(q.requests.length,1);assert.equal(Boolean(q.fallbackOptions.singleSubmit),false);assert.equal(Boolean(q.requests[0].singleSubmit),false);modes.push(Boolean(q.fallbackOptions.singleSubmit));}assert.deepEqual(modes,[false,false,false,false]);
});
await test('GIF/SVG 节点切到 2.5 后按静态请求生成，诊断说明且节点设置保留',async()=>{
  for(const outputFormat of ['gif','svg']){reset({outputFormat,gifFrameCount:99,gifFrameMs:1,complexity:'old-value',count:2,parallel:2});q.card.model='gpt-image-2.5-flare';await mod.exports.runImageGen('node');assert.equal(q.data.status,'done');assert.equal(q.requests.length,2);for(const request of q.requests){for(const key of ['outputFormat','gifFrameCount','gifFrameMs','complexity'])assert.equal(Object.hasOwn(request,key),false,key);assert.equal(request.n,2);assert.equal(Boolean(request.singleSubmit),false);}assert.match(q.data.resultDiagnostics[0].notice,new RegExp('不支持.*'+outputFormat,'i'));assert.match(q.data.resultDiagnostics[0].notice,/静态图片/);assert.equal(q.errors.length,0);for(const [key,value]of Object.entries({outputFormat,gifFrameCount:99,gifFrameMs:1,complexity:'old-value'})){assert.equal(q.data[key],value);assert.equal(q.history.params[key],value);assert.equal(q.assetMeta.gen[key],value);}}
});
await test('无固有尺寸的 SVG 标为矢量，不报尺寸不符',async()=>{reset({outputFormat:'svg'},{results:['data:image/svg+xml;base64,'+Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0L5 5"/></svg>').toString('base64')],actual:{w:300,h:150}});await mod.exports.runImageGen('node');assert.equal(q.data.status,'done');const d=q.data.resultDiagnostics[0];assert.equal(d.actual,null);assert.match(d.notice,/矢量.*无固定像素尺寸/);assert.doesNotMatch(d.notice,/尺寸不符|不一致/);assert.equal(q.errors.length,0,'无固定像素尺寸是结果说明，不写入错误中心');});
await test('文件头格式冲突与上传转换说明保存在结果诊断',async()=>{reset({outputFormat:'gif'},{notice:'响应格式与文件内容不一致，已按 GIF 保存；已转成 PNG 第一帧'});await mod.exports.runImageGen('node');assert.equal(q.data.status,'done');assert.match(q.data.resultDiagnostics[0].notice,/按 GIF 保存/);assert.match(q.data.resultDiagnostics[0].notice,/PNG 第一帧/);});
await test('正常参考图转换仅保存结果说明，不制造尺寸错误',async()=>{reset({}, {notice:'GIF 已转成 PNG 第一帧'});await mod.exports.runImageGen('node');assert.equal(q.data.status,'done');assert.match(q.data.resultDiagnostics[0].notice,/PNG 第一帧/);assert.equal(q.errors.length,0);});
await test('参考图转换不掩盖真实尺寸偏差，偏差仍记录到错误中心',async()=>{reset({}, {actual:{w:512,h:512},notice:'GIF 已转成 PNG 第一帧'});await mod.exports.runImageGen('node');assert.equal(q.data.status,'done');assert.match(q.data.resultDiagnostics[0].notice,/请求 1024×1024，实际 512×512/);assert.match(q.data.resultDiagnostics[0].notice,/PNG 第一帧/);assert.equal(q.errors.length,1);assert.match(q.errors[0][1],/返回尺寸与请求不一致/);});
const evidence=process.env.MOMO_QA_EVIDENCE;if(evidence){await fs.mkdir(evidence,{recursive:true});await fs.writeFile(path.join(evidence,'g26-runner.json'),JSON.stringify(rows,null,2));}
delete globalThis.__g26Runner;if(rows.some(r=>!r.passed))process.exitCode=1;
