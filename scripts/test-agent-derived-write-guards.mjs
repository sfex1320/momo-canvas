// 两处异步写入/取证边界的真实源码回归；不执行原生放大、模型或文件服务。
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {resolve,join} from 'node:path';
const require=createRequire(import.meta.url),ts=require('typescript'),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const root=process.cwd(),evidence=resolve(process.env.MOMO_QA_EVIDENCE??'docs/qa/p19/derived/write-guards'),snapshots=resolve('scripts/fixtures/p19-derived-guards'),cache=resolve('work/build-cache/p19-derived/write-guards');await fs.mkdir(evidence,{recursive:true});await fs.mkdir(cache,{recursive:true});
const checks=[];async function check(name,fn){try{await fn();checks.push({name,exitCode:0});console.log('PASS '+name);}catch(error){checks.push({name,exitCode:1,error:error.stack??String(error)});console.error('FAIL '+name+'\n'+error.stack);}}
function functions(file,names){const source=readFileSync(file,'utf8'),ast=ts.createSourceFile(file,source,ts.ScriptTarget.Latest,true);return ast.statements.filter(n=>ts.isFunctionDeclaration(n)&&names.includes(n.name?.text)).map(n=>n.getText(ast)).join('\n');}
const q=globalThis.__p19WriteGuards={images:{},reads:[]};
const mock={
 files:`export const fetchBytes=async src=>{const q=globalThis.__p19WriteGuards;q.reads.push(src);return{bytes:new Uint8Array(q.images[src].data)}};export const assetToDataUrl=async src=>src;`,
 dims:`export const imageDims=async src=>{const f=globalThis.__p19WriteGuards.images[src];return f?{w:f.width,h:f.height}:null;};`,
 // 尺寸校验接真实纯函数，PNG 编码仍是禁止调用的像素执行边界。
 pixels:`${ts.transpileModule(functions('src/core/imagePixels.ts',['checkImageSize']),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText}export const canvasPng=()=>{throw Error('不调用配字像素编码')};export const readImagePixels=async src=>{const f=globalThis.__p19WriteGuards.images[src];return{...f,data:new Uint8ClampedArray(f.data)}};export const loadImage=async()=>{throw Error('不调用几何执行')};export const imagePng=async()=>{throw Error('不调用几何执行')};`,
};
const plugin={name:'只替换文件解码边界',setup(b){b.onResolve({filter:/(?:imageInfo|services\/assetFiles|imagePixels)$/},a=>({path:a.path.endsWith('imageInfo')?'dims':a.path.endsWith('imagePixels')?'pixels':'files',namespace:'file-port'}));b.onLoad({filter:/.*/,namespace:'file-port'},a=>({contents:mock[a.path],loader:'js'}));}};
async function bundle(contents,resolveDir=root){const result=await build({stdin:{contents,resolveDir,loader:'ts'},bundle:true,platform:'node',format:'cjs',write:false,logLevel:'silent',plugins:[plugin]});const m={exports:{}};new Function('module','exports','require',result.outputFiles[0].text)(m,m.exports,require);return{api:m.exports,code:result.outputFiles[0].text};}
const current=await bundle("export * from './src/core/agentRuntime/derivedOutputHost';export * from './src/core/agentRuntime/derivedQuality';export * from './src/core/agentRuntime/derivedImageGeometry';export * from './src/core/agentRuntime/derivedCapabilities/index';export {resolveAgentEnhanceTarget,assertAgentDerivedFactorTarget} from './src/core/agentRuntime/derivedTask';");
const oldHost=await bundle(readFileSync(join(snapshots,'before-output-host.ts'),'utf8'),resolve('src/core/agentRuntime'));
await fs.writeFile(join(cache,'compiled-current-host.cjs'),current.code);
await fs.writeFile(join(cache,'compiled-before-host.cjs'),oldHost.code);
const api=current.api,signatureFunctions=functions('src/core/runner.ts',['upstreamSig','selfSig','sigOf']);
const runnerNow=functions('src/core/runner.ts',['runAgentLocalEdit']),runnerBefore=readFileSync(join(snapshots,'before-hybrid-runner.ts'),'utf8');
const defer=()=>{let done;const promise=new Promise(resolve=>{done=resolve});return{promise,done};};
async function exerciseRunner(body,phase,mutation){
 const gate=defer(),entered=defer(),controller=new AbortController(),state={native:[],entered:false};
 let board={activeId:'board',nodes:[{id:'source',type:'image',data:{src:'source-image',rev:0},position:{x:0,y:0}},{id:'sourceB',type:'image',data:{src:'other-image',rev:0},position:{x:0,y:400}},{id:'derived',type:'imageEdit',data:{operation:'hybrid',factor:2,target:'4k',agentFactorTarget:'4k',engine:'hybrid',userQuote:'请分区放大',status:'idle'},position:{x:400,y:0}}],edges:[{source:'source',target:'derived',targetHandle:'in'}],updateData(id,patch){this.nodes=this.nodes.map(n=>n.id===id?{...n,data:{...n.data,...patch}}:n);}};
 const wait=async tag=>{if(phase===tag){state.entered=true;entered.done();await gate.promise;}};
 const env={useBoard:{getState:()=>board},getAgentDerivedCapability:api.getAgentDerivedCapability,assertAgentDerivedFactorTarget:api.assertAgentDerivedFactorTarget,orderedInEdges:id=>board.edges.filter(e=>e.target===id),taskSignal:()=>controller.signal,assertRunnerWrite(){},collectUpstream:()=>({images:[board.nodes.find(n=>n.id===board.edges[0].source).data.src],videos:[]}),imageDims:async()=>{await wait('image');return{w:100,h:50}},runEnhanceLocal:async id=>{state.native.push(board.nodes.find(n=>n.id===id).data.engine);board.updateData(id,{status:'done',result:'native-output',resultW:200,resultH:100});}};
 const load=spec=>{
  if(spec.endsWith('derivedNodeHost'))return{runAgentNewDerivedNode:async(_id,_sources,opts)=>{opts.assertCurrent();if(board.nodes.find(n=>n.id==='derived').data.engine!=='hybrid')throw Error('初始方式不一致');await opts.enhanceNative();}};
  if(spec.endsWith('derivedTask'))return wait('import').then(()=>({resolveAgentEnhanceTarget:api.resolveAgentEnhanceTarget,assertAgentDerivedFactorTarget:api.assertAgentDerivedFactorTarget}));
  throw Error('禁止未声明模块：'+spec);
 };
 const code=ts.transpileModule(signatureFunctions+'\n'+body+'\nexport {runAgentLocalEdit};',{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
 const m={exports:{}};new Function('module','exports','require',...Object.keys(env),code)(m,m.exports,load,...Object.values(env));
 const running=m.exports.runAgentLocalEdit('derived',{derivedUserText:'请分区放大',assertCurrent(){}}).then(()=>({}),error=>({error:String(error)}));
 await entered.promise;
 if(mutation==='engine')board.updateData('derived',{engine:'model'});
 if(mutation==='parameter')board.updateData('derived',{factor:3});
 if(mutation==='target')board.updateData('derived',{target:'8k'});
 if(mutation==='source')board.updateData('source',{src:'changed-source',rev:1});
 if(mutation==='edge')board.edges=[{...board.edges[0],source:'sourceB'}];
 if(mutation==='board')board={...board,activeId:'another-board'};
 const sourceAfterUser=JSON.stringify(board.nodes.filter(n=>n.type==='image'));
 gate.done();const outcome=await running;
 assert.equal(JSON.stringify(board.nodes.filter(n=>n.type==='image')),sourceAfterUser,'运行器不得写回源节点');
 return{native:state.native,target:board.nodes.find(n=>n.id==='derived').data.target,...outcome};
}
const red=[];
await check('旧逻辑红例：等待中改engine确能到达付费分支端口（没有实际模型调用）',async()=>{
 for(const phase of ['image','import']){const r=await exerciseRunner(runnerBefore,phase,'engine');assert.deepEqual(r.native,['model']);red.push({boundary:phase,oldNative:r.native,reason:'旧guard在原生调用之后'});}
});
for(const phase of ['image','import']){
 for(const mutation of ['engine','parameter','target','source','edge','board'])await check(`${phase}等待中${mutation}变化：零native调用`,async()=>{const r=await exerciseRunner(runnerNow,phase,mutation);assert.deepEqual(r.native,[]);assert.match(r.error,/变化|停止|修改/);assert.equal(r.target,mutation==='target'?'8k':'4k','拒绝后不得覆盖用户的目标尺寸');});
 await check(`${phase}等待正常恢复：只调用一次hybrid，不误拒`,async()=>{const r=await exerciseRunner(runnerNow,phase,'none');assert.deepEqual(r.native,['hybrid']);assert.equal(r.error,undefined);});
}
function image(w,h){const data=new Uint8ClampedArray(w*h*4);for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=(y*w+x)*4;data[i]=x;data[i+1]=y;data[i+2]=53;data[i+3]=255;}return{width:w,height:h,data};}
function hostFixture(grid=false){
 const source=image(32,16),outs=[0,...(grid?[1]:[])].map(col=>{const data=new Uint8ClampedArray(16*16*4);for(let y=0;y<16;y++)data.set(source.data.slice((y*32+col*16)*4,(y*32+col*16+16)*4),y*16*4);return{width:16,height:16,data};});
 q.images={source,...Object.fromEntries(outs.map((v,i)=>['out'+i,v]))};q.reads=[];
 const data=grid?{operation:'gridSplit',rows:1,cols:2}:{operation:'crop',rect:{x:0,y:0,w:.5,h:1}};
 const paths=outs.map((_,i)=>'out'+i),assets=paths.map((path,i)=>({id:'asset'+i,kind:'image',path})),task={id:'task',nodeId:'derived',kind:'imageEdit',data,dependsOn:[],inputs:['source-node'],attempts:[{id:'attempt',status:'submitted',signature:'input'}]};
 return{run:{id:'run',boardId:'board'},task,node:{id:'derived',type:'imageEdit',data:{...data,status:'done',result:paths[0],results:paths,resultW:16,resultH:16,productionReady:true}},result:{status:'done',outputs:paths,assetIds:assets.map(a=>a.id)},assets,source:'source',signature:'input',outputFingerprint:'output',verify(){},signal:new AbortController().signal};
}
const pass=quality=>quality.every(c=>c.passed||c.severity==='warning');
const facts=async input=>({geometryFacts:await api.inspectAgentImageGeometry(input.source,input.assets.map(a=>({src:a.path,w:0,h:0})),input.task.data)});
for(const field of ['source','out0','out1'])await check(`内容检查前后${field}同尺寸换字节：拒绝旧像素证明`,async()=>{
 const f=hostFixture(field==='out1');const result=await api.reviewAgentDerivedOutput({...f,readFacts:async()=>{const proof=await facts(f);q.images[field].data[0]^=7;return proof;}});
 assert.equal(pass(result.quality),false);assert(result.quality.some(c=>c.rule===(field==='source'?'derived-inspection-source':'derived-inspection-bytes')&&!c.passed));
 const task={...f.task,status:'needs_review',inputSignature:'input',outputFingerprint:'output',outputAssetIds:f.result.assetIds,quality:result.quality,attempts:[{...f.task.attempts[0],status:'done',outputFingerprint:'output',assetIds:f.result.assetIds,derived:result.derived}]};
 assert.equal(api.agentDerivedEvidenceCurrent({...f.run,tasks:[task]},task),undefined);
});
await check('旧逻辑红例：同尺寸换输出仍把旧像素结果配到新SHA',async()=>{const f=hostFixture();const r=await oldHost.api.reviewAgentDerivedOutput({...f,readFacts:async()=>{const proof=await facts(f);q.images.out0.data[0]^=7;return proof;}});assert(pass(r.quality));red.push({boundary:'output-byte-snapshot',oldQualityPassed:true});});
for(const grid of [false,true])await check(`${grid?'多切片':'单裁剪'}正常文件未变：完整内容检查通过`,async()=>{const f=hostFixture(grid),r=await api.reviewAgentDerivedOutput({...f,readFacts:()=>facts(f)});assert(pass(r.quality),JSON.stringify(r.quality));assert.equal(r.derived.assets.length,grid?2:1);assert(r.quality.some(c=>c.rule==='derived-inspection-source'&&c.passed));assert.equal(r.quality.filter(c=>c.rule==='derived-inspection-bytes'&&c.passed).length,grid?2:1);});
await check('旧enhance路径无readFacts：不增加字节检查或源文件读取',async()=>{
 q.images={source:{width:1280,height:720,data:new Uint8ClampedArray([0,0,0,255])},out0:{width:3840,height:2160,data:new Uint8ClampedArray([1,1,1,255])}};q.reads=[];
 const f={run:{id:'run',boardId:'board'},task:{id:'up',nodeId:'derived',kind:'enhanceLocal',data:{target:'4k',engine:'local'},dependsOn:[],inputs:['source-node'],attempts:[{id:'attempt',status:'submitted',signature:'input'}]},node:{id:'derived',type:'enhanceLocal',data:{target:'4k',engine:'local',status:'done',result:'out0',resultW:3840,resultH:2160,productionReady:true,qualityGate:'passed'}},result:{status:'done',outputs:['out0'],assetIds:['asset0']},assets:[{id:'asset0',kind:'image',path:'out0'}],source:'source',signature:'input',outputFingerprint:'output',verify(){},signal:new AbortController().signal};
 const r=await api.reviewAgentDerivedOutput(f);assert(pass(r.quality));assert(!r.quality.some(c=>c.rule.startsWith('derived-inspection-')));assert.deepEqual(q.reads,['out0']);
});
const report={task:'derived-write-guards',checks,passed:checks.filter(c=>!c.exitCode).length,failed:checks.filter(c=>c.exitCode).length,redEvidence:red,realNativeCalls:0,realModelCalls:0};await fs.writeFile(join(evidence,'summary.json'),JSON.stringify(report,null,2)+'\n');console.log(`write guards: ${report.passed} passed, ${report.failed} failed`);if(report.failed)process.exitCode=1;
