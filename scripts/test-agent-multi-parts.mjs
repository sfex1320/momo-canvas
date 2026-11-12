// 拆件多阶段协议：人工确认、逐件请求和真实导出回读；全部模型为离线桩。
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const mocks={
 '../quickElements':`export const newQuickElements=async()=>{throw Error('本测试禁止原生创建')};export const detectQuickElementsLocal=newQuickElements;export const editQuickElements=newQuickElements;export const quoteQuickElements=newQuickElements;export const runQuickElements=newQuickElements;`,
 '../partsAssembly':`export const preparePartsAssembly=async()=>{throw Error('本测试禁止原生组装')};export const assembleParts=preparePartsAssembly;export const partsExportData=preparePartsAssembly;export const exportPartsBytes=preparePartsAssembly;`,
 '../imagePixels':`export const readImagePixels=async()=>{throw Error('本测试必须显式提供像素')};`,
};
const b=await build({stdin:{contents:"export * from './src/core/agentRuntime/multiStepParts';export {partsCapability} from './src/core/agentRuntime/derivedCapabilities/parts';",resolveDir:process.cwd()},bundle:true,platform:'node',format:'cjs',write:false,external:['ag-psd'],logLevel:'silent',plugins:[{name:'拆件原生边界',setup(b){b.onResolve({filter:/.*/},a=>mocks[a.path]?{path:a.path,namespace:'ports'}:undefined);b.onLoad({filter:/.*/,namespace:'ports'},a=>({contents:mocks[a.path],loader:'js'}));}}]});
const m={exports:{}};new Function('module','exports','require',b.outputFiles[0].text)(m,m.exports,require);const a=m.exports,c=a.partsCapability;
const base={version:1,id:'job',boardId:'b',sourceNodeId:'parts',sourceSrc:'sheet',sourceSize:{width:20,height:10},revision:1,requirements:'保留配色',config:{resolution:'original',quality:'auto',view:'original'},detection:'local',items:[{id:'a',name:'主体',role:'subject',description:'红色主体',selected:true,box:[0,0,.5,1],status:'idle'},{id:'b',name:'装饰',role:'decoration',description:'圆形装饰',selected:true,box:[.5,0,.5,1],status:'idle'}]};
let job,calls,updated;
const reset=()=>{job=structuredClone(base);calls=[];updated=[];};
const result=(item)=>({src:item.id+'.png',rawSrc:item.id+'.png',width:10,height:10,alpha:{kind:'opaque',visibleFraction:1,transparentFraction:0,message:'可见'},method:'crop',inputFingerprint:'unused',meetsTarget:true});
const pixels=()=>({width:10,height:10,data:new Uint8ClampedArray(400).fill(255)});
const native={
 latest:()=>job,
 edit:(_j,patch)=>(job={...job,...patch,revision:job.revision+1}),
 run:async(j,ids,action,_progress,_quote,strict)=>{calls.push(action);for(const id of ids){const item=j.items.find(i=>i.id===id);if(action==='redraw')await strict.generate({id:'p',model:'frozen'}, {prompt:'重绘'+id,refImages:['sheet'],n:1},id);job={...job,revision:job.revision+1,items:job.items.map(i=>i.id===id?{...i,status:'done',result:{...result(i),method:action}}:i)};}return job;},
 quote:j=>({revision:j.revision,cards:new Map(j.items.map(i=>[i.id,{id:'p',model:'frozen'}])),ids:j.items.map(i=>i.id),cost:1,models:['frozen']}),
 prepare:async j=>j,
 assemble:async j=>(calls.push('assemble'),j),
 file:async()=>{throw Error('此用例不导出');},
 pixels:async()=>pixels(),
};
const ports=(extra={})=>({id:'parts',source:'sheet',job,confirmedSelection:a.agentPartsSelectionSignature(job),skipRedraw:false,signal:new AbortController().signal,assertCurrent(){},update:patch=>updated.push(patch),generate:async req=>(calls.push('image:'+req.slot),{src:'generated.png',w:10,h:10}),persistFile:async f=>({path:f.name,bytes:f.bytes}),native,...extra});
assert.equal(c.kind,'parts');assert.equal(c.nodeKind,'imageEdit');assert.equal(c.multiStage,true);assert.equal(c.costClass,'paid');
for(const field of c.fields)assert(c.fieldSchema(field),field);
assert.doesNotThrow(()=>c.validate({redraw:true,exportFormats:['psd','zip'],outputScale:2}));
for(const value of [{redraw:'yes'},{resolution:'8K'},{resolution:['2K']},{quality:['auto']},{exportFormats:['pdf']},{exportFormats:['zip','zip']},{outputScale:3},{outputScale:true},{unknown:true},{modelId:''},{modelId:'comfy-template:secret'}])assert.throws(()=>c.validate(value));
reset();await assert.rejects(a.runAgentParts({},ports({confirmedSelection:''})),/确认/);assert.deepEqual(calls,[]);
reset();await assert.rejects(a.runAgentParts({},ports({job:undefined})),/尚未准备/);assert.deepEqual(calls,[]);
reset();const original=a.agentPartsSelectionSignature(job);job.items[0].box=[0,0,.4,1];await assert.rejects(a.runAgentParts({},ports({confirmedSelection:original})),/变化|确认/);assert.deepEqual(calls,[]);
reset();const cropped=await a.runAgentParts({redraw:true},ports({skipRedraw:true}));assert.equal(cropped.outputs.length,2);assert.deepEqual(calls,['crop']);assert.equal(cropped.facts.redrawn,false);assert(cropped.report.includes('原像素'));assert.equal(job.items[0].result.method,'crop');
reset();const redrawn=await a.runAgentParts({modelId:'p::frozen',redraw:true},ports());assert.equal(redrawn.outputs.length,2);assert.deepEqual(calls,['redraw','image:a','image:b']);assert.equal(redrawn.facts.itemCount,2);assert(redrawn.facts.items.every(i=>i.visiblePixels===100));
assert(c.outputChecks({status:'done',results:redrawn.outputs.map(o=>o.src)}, {partsFacts:redrawn.facts}).every(q=>q.passed));
assert(c.outputChecks({status:'done',multiStepFacts:redrawn.facts}, {}).some(q=>!q.passed),'不能采用节点里旧的检查通过值');
reset();const before=a.agentPartsSelectionSignature(job);job.items[0].status='done';job.items[0].result=result(job.items[0]);assert.equal(a.agentPartsSelectionSignature(job),before,'处理结果不改变用户确认的选框');
reset();job.items[0].textMode='editable';job.items[0].textConversion={baseSrc:'old-result',mode:'editable',texts:[{id:'text',confirmedText:'保留原字',sourceBox:[0,0,8,8]}]};const textSelection=a.agentPartsSelectionSignature(job);job.items[0].textConversion.baseSrc='new-result';job.items[0].textConversion.rendered=[];assert.equal(a.agentPartsSelectionSignature(job),textSelection,'重绘更新底板与渲染缓存不改变人工确认');job.items[0].textConversion.texts[0].confirmedText='用户改字';assert.notEqual(a.agentPartsSelectionSignature(job),textSelection,'用户文字变化仍需重新确认');
reset();job.items=[];await assert.rejects(a.runAgentParts({},ports()),/至少|没有/);assert.deepEqual(calls,[]);
reset();job.items=Array.from({length:17},(_,i)=>({...base.items[0],id:'p'+i}));await assert.rejects(a.runAgentParts({},ports()),/16|分批/);assert.deepEqual(calls,[]);
for(const failure of ['模型拒绝','费用未知，需明确允许','已提交结果未知，禁止重投']){reset();let submitted=0;await assert.rejects(a.runAgentParts({modelId:'p::frozen'},ports({generate:async()=>{submitted++;throw Error(failure);}})),new RegExp(failure));assert.equal(submitted,1,'失败或未知只发一次');}
reset();await assert.rejects(a.runAgentParts({},ports({native:{...native,pixels:async()=>({...pixels(),data:new Uint8ClampedArray(400)})}})),/像素|透明|空/);
reset();await assert.rejects(a.runAgentParts({exportFormats:['zip']},ports({skipRedraw:true,native:{...native,file:async()=>({format:'zip',name:'parts.zip',mime:'application/zip',bytes:new Uint8Array([1,2])})}})),/导出|ZIP|zip|签名|central/i);
// 生成真实PNG容器并封装ZIP；验证保存后逐件解码，不接受只有正确文件头的坏图片。
const {deflateSync}=require('node:zlib'),JSZip=require('jszip');
const crc=bytes=>{let c=0xffffffff;for(const b of bytes){c^=b;for(let k=0;k<8;k++)c=c&1?0xedb88320^(c>>>1):c>>>1;}return(c^0xffffffff)>>>0;};
const chunk=(tag,bytes)=>{const body=Buffer.concat([Buffer.from(tag),bytes]),out=Buffer.alloc(bytes.length+12);out.writeUInt32BE(bytes.length);body.copy(out,4);out.writeUInt32BE(crc(body),out.length-4);return out;};
const ihdr=Buffer.alloc(13);ihdr.writeUInt32BE(10);ihdr.writeUInt32BE(10,4);ihdr[8]=8;ihdr[9]=6;const raw=Buffer.alloc(10*(1+10*4),255);for(let row=0;row<10;row++)raw[row*41]=0;
const png=Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',ihdr),chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]);
const packed=async()=>{const z=new JSZip();for(const i of ['a','b'])z.file(i+'.png',png);z.file('素材信息.json',JSON.stringify({outputSize:{width:20,height:10},items:['a','b'].map(id=>({filename:id+'.png',width:10,height:10}))}));return new Uint8Array(await z.generateAsync({type:'uint8array'}));};
reset();let decoded=0;const exported=await a.runAgentParts({exportFormats:['zip'],outputScale:1},ports({skipRedraw:true,native:{...native,file:async()=>({format:'zip',name:'parts.zip',mime:'application/zip',bytes:await packed(),width:20,height:10}),pixels:async src=>{if(src.startsWith('data:'))decoded++;return pixels();}}}));assert.equal(decoded,2);assert.equal(exported.files[0].readable,true);assert.equal(exported.files[0].itemCount,2);
reset();await assert.rejects(a.runAgentParts({exportFormats:['zip']},ports({skipRedraw:true,native:{...native,file:async()=>({format:'zip',name:'parts.zip',mime:'application/zip',bytes:await packed(),width:20,height:10}),pixels:async src=>src.startsWith('data:')?{...pixels(),data:new Uint8ClampedArray(400)}:pixels()}})),/有效像素/);
const psdLib=require('ag-psd'),imageData=(width,height)=>({width,height,data:new Uint8ClampedArray(width*height*4).fill(255)});
psdLib.initializeCanvas(()=>{throw Error('PSD回读必须直接读取ImageData')},imageData);
const psdBytes=new Uint8Array(psdLib.writePsd({width:20,height:10,imageData:imageData(20,10),children:[{name:'原总稿（参考）',hidden:true,imageData:imageData(20,10)},{name:'主体',imageData:imageData(10,10)},{name:'装饰',imageData:imageData(10,10)}]},{generateThumbnail:false}));
await a.inspectAgentPartsFile('psd',psdBytes,{itemCount:2,width:20,height:10});
await assert.rejects(a.inspectAgentPartsFile('psd',psdBytes,{itemCount:3,width:20,height:10}),/图层数量/);
await assert.rejects(a.inspectAgentPartsFile('psd',psdBytes,{itemCount:2,width:21,height:10}),/尺寸/);
await assert.rejects(a.inspectAgentPartsFile('psd',psdBytes.slice(0,-4),{itemCount:2,width:20,height:10,sha256:await a.agentPartsFileSha256(psdBytes)}),/保存不完整/);
const badSignature=psdBytes.slice();badSignature[0]=0;await assert.rejects(a.inspectAgentPartsFile('psd',badSignature,{itemCount:2,width:20,height:10}),/signature/i);
reset();const psdExport=await a.runAgentParts({exportFormats:['psd']},ports({skipRedraw:true,native:{...native,file:async()=>({format:'psd',name:'parts.psd',mime:'image/vnd.adobe.photoshop',bytes:psdBytes,width:20,height:10})}}));assert.equal(psdExport.files[0].readable,true);
reset();await assert.rejects(a.runAgentParts({exportFormats:['psd']},ports({skipRedraw:true,native:{...native,file:async()=>({format:'psd',name:'parts.psd',mime:'image/vnd.adobe.photoshop',bytes:psdBytes,width:20,height:10})},persistFile:async f=>({path:f.name,bytes:f.bytes.slice(0,-4)})})),/保存不完整/);
// 第二层直接运行生产逐件队列，验证它没有通过原手工generateImage绕过统一付费端口。
const live={state:null,requests:[],usage:[],collected:[],fail:false,controllers:new Map()};globalThis.__agentPartsNative=live;
const nativeMocks={
 './stores/boardStore':`export const useBoard={getState:()=>globalThis.__agentPartsNative.state,subscribe:()=>()=>{}};`,
 './stores/assetStore':`export const useAssets={getState:()=>({collect:async value=>{globalThis.__agentPartsNative.collected.push(value);return {path:value.src}}})};`,
 './stores/settingsStore':`export const providersOfRole=()=>[{id:'p',models:{image:{models:['frozen']}}}];export const resolveModelCard=()=>({id:'p',model:'frozen',protocol:'openai',name:'绘画'});`,
 './stores/usageStore':`export const useUsage={getState:()=>({record:(_c,value)=>globalThis.__agentPartsNative.usage.push(value)})};`,
 './nodeEdit':`export const nodeMainImage=n=>n?.data.result;`,
 './services/assetFiles':`export const assetUrl=path=>path;export const assetToDataUrl=async src=>src;export const fetchBytes=()=>{throw Error('禁止真实读取')};`,
 './maskCanvas':`export const loadImg=async()=>({naturalWidth:20,naturalHeight:10});`,
 './services/llm':`export const chatStream=()=>{throw Error('禁止真实对话')};`,
 './imageGeneration':`export const generateImage=()=>{throw Error('严格拆件不得调用手工生图')};`,
 './pricing':`export const estimateCost=()=>1;`,
 './capability/budget':`export const budgetGate=()=>({});`,
 './runControl':`export const useRunTasks={getState:()=>({tasks:{}})};export const beginTask=id=>{const c=new AbortController();globalThis.__agentPartsNative.controllers.set(id,c);return c.signal;};export const endTask=()=>{};export const abortNode=id=>globalThis.__agentPartsNative.controllers.get(id)?.abort();export const acquireSlot=async()=>()=>{};export const updateTask=()=>{};`,
 './utils':`export const errMsg=e=>e.message;export const uid=()=> 'qa';export const isTauri=false;export const sanitizeFilename=s=>s;export const parseJsonLoose=()=>{throw Error('禁止识图')};`,
 './partsText':`export const checkPartResultText=async(_i,r)=>r;export const partTextReference=async(_j,_i,src)=>({src,preprocessed:true});export const autoCleanPartText=()=>{throw Error('本例无OCR')};export const supplementMergedPartText=async j=>j;`,
 './imagePixels':`export const imageCanvas=()=>{throw Error('本例走像素端口')};export const imagePng=()=>{throw Error('本例不导出')};`,
 './partsPixelClient':`export const retainPartsPixelSheet=()=>()=>{};export const runPartsPixelTask=async task=>task.type==='detect'?{uniform:true,background:[255,255,255],parts:[],diagnostics:{warnings:[]}}:task.type==='crop'?{png:'crop',reference:{w:10,h:10}}:{width:10,height:10,alpha:{kind:'transparent',visibleFraction:1,transparentFraction:0,message:'可见'}};`,
 './partsComfyEngine':`export const parsePartsComfyKey=()=>undefined;export const partsComfyUnavailable=()=>undefined;export const partsRedrawCard=()=>{throw Error('禁止Comfy')};export const runPartsComfy=partsRedrawCard;`,
 './persist':`export const loadJSON=async()=>null;export const saveJSON=async()=>{};`,
};
const nativeBundle=await build({entryPoints:['src/core/quickElements.ts'],bundle:true,platform:'node',format:'cjs',write:false,logLevel:'silent',plugins:[{name:'逐件生产边界',setup(b){b.onResolve({filter:/.*/},v=>nativeMocks[v.path]?{path:v.path,namespace:'native-parts'}:undefined);b.onLoad({filter:/.*/,namespace:'native-parts'},v=>({contents:nativeMocks[v.path],loader:'js'}));}}]});
const nm={exports:{}};new Function('module','exports','require',nativeBundle.outputFiles[0].text)(nm,nm.exports,require);
const startNative=()=>{live.requests=[];live.usage=[];live.collected=[];job=structuredClone(base);live.state={activeId:'b',nodes:[{id:'parts',type:'imageEdit',data:{result:'different-preview',agentCapability:'parts',multiStepSource:'sheet',quickElementJob:job}}],updateData(id,patch){this.nodes=this.nodes.map(n=>n.id===id?{...n,data:{...n.data,...patch}}:n);}};return job;};
const quote=j=>({revision:j.revision,ids:['a','b'],cards:new Map(j.items.map(i=>[i.id,{id:'p',model:'frozen',protocol:'openai'}])),models:['frozen'],cost:2});
let liveJob=startNative();assert.equal(nm.exports.quickElementSourceImage(live.state.nodes[0]),'sheet');
const strict={assertCurrent(){},generate:async(_card,request,id)=>{live.requests.push(id);assert.equal(request.n,1);return ['out-'+id];}};
const actual=await nm.exports.runQuickElements(liveJob,['a','b'],'redraw',()=>{},quote(liveJob),strict);assert.deepEqual(actual.items.map(i=>i.status),['done','done']);assert.deepEqual(live.requests,['a','b']);assert.equal(live.usage.length,0,'严格请求费用由统一执行层记录，不重复计数');
liveJob=startNative();await assert.rejects(nm.exports.runQuickElements(liveJob,['a','b'],'redraw',()=>{},quote(liveJob),{...strict,generate:async(_c,_r,id)=>{live.requests.push(id);throw Error('已提交结果未知');}}),/已提交结果未知/);assert.deepEqual(live.requests,['a'],'已提交未知时不继续下一件或重投');
liveJob=startNative();await assert.rejects(nm.exports.runQuickElements(liveJob,['a','b'],'redraw',()=>{},quote(liveJob),{...strict,generate:async(_c,_r,id)=>{live.requests.push(id);live.controllers.get('quick-elements:job').abort();return ['late-output'];}}),/abort/i);assert.deepEqual(live.requests,['a'],'面板停止后不提交第二件');
console.log('PASS parts schema, confirmation, free crop, strict redraw, refusal/unknown/no-retry, pixels and export readback');
