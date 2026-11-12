// 捕获：SAM不可用仍花对话调用、改用别的算法、Alpha或目标重叠不合格仍交付。
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const q=globalThis.__p19Cutout={available:true,calls:[],pixels:null,sourcePixels:null,raw:{summary:'目标',regions:[{id:'a',name:'人物',box:[.2,.2,.8,.8],positivePoints:[[.5,.5]],negativePoints:[]}]}};
const mocks={
 '../utils':`export const isTauri=true;`,
 '../posterEnv':`export const posterModelFiles=async()=>[globalThis.__p19Cutout.available];`,
 '@tauri-apps/api/path':`export const appDataDir=async()=> 'fixture';export const join=async(...p)=>p.join('/');`,
 '@tauri-apps/plugin-fs':`export const exists=async()=>globalThis.__p19Cutout.available;`,
 '../stores/settingsStore':`export const resolveModelCard=()=>({id:'chat',model:'vision',name:'识图'});`,
 '../modelMeta':`export const chatCaps=()=>({vision:true});`,
 '../sceneComposite/runtime':`export const sceneVision=async()=>{globalThis.__p19Cutout.calls.push('chat');return globalThis.__p19Cutout.raw};`,
 '../services/posterLocal':`export const refineScenePixelBatch=async()=>{globalThis.__p19Cutout.calls.push('sam');return {regions:[{id:'a',src:'mask'}]};};`,
 '../semanticMask':`export const composeSemanticMask=async(src,masks,signal,options)=>{if(options.retry)throw Error('禁止重试');globalThis.__p19Cutout.calls.push('compose');return {src:'output',width:10,height:10}};`,
 '../imagePixels':`export const readImagePixels=async src=>src==='source'?(globalThis.__p19Cutout.sourcePixels??globalThis.__p19Cutout.pixels):globalThis.__p19Cutout.pixels;`,
};
const b=await build({stdin:{contents:"export * from './src/core/agentRuntime/derivedCutout';export {cutoutOperation} from './src/core/agentRuntime/derivedCapabilities/cutout';",resolveDir:process.cwd()},bundle:true,platform:'node',format:'cjs',write:false,logLevel:'silent',plugins:[{name:'仅隔离真实环境和模型',setup(b){b.onResolve({filter:/.*/},a=>mocks[a.path]?{path:a.path,namespace:'ports'}:undefined);b.onLoad({filter:/.*/,namespace:'ports'},a=>({contents:mocks[a.path],loader:'js'}));}}]});
const m={exports:{}};new Function('module','exports','require',b.outputFiles[0].text)(m,m.exports,require);const a=m.exports,c=a.cutoutOperation;
assert.equal(c.costClass,'chat');assert(c.fields.includes('keyword'));assert.equal(c.fieldSchema('keyword').maxLength,200);
assert.doesNotThrow(()=>c.validate({operation:'cutout',keyword:'人物'}));
for(const data of [{operation:'cutout',keyword:''},{operation:'crop',keyword:'人'},{operation:'cutout',keyword:'人',engine:'rembg'},{operation:'cutout',keyword:'人',modelId:3}])assert.throws(()=>c.validate(data));
assert.throws(()=>c.assertAvailable({operation:'cutout',keyword:'人'},{}),/SAM|Python/);
const pixels={width:10,height:10,data:new Uint8ClampedArray(400)};for(let y=2;y<8;y++)for(let x=2;x<8;x++)pixels.data[(y*10+x)*4+3]=255;q.pixels=pixels;
const measured=a.measureAgentCutoutAlpha(pixels,[[.2,.2,.8,.8]]);assert.equal(measured.foregroundFraction,.36);assert.equal(measured.overlap,1);assert.equal(measured.foregroundPixels,36);
const result=await a.runAgentCutout('source',{operation:'cutout',keyword:'人'});assert.deepEqual(q.calls,['chat','sam','compose']);assert.equal(result.outputs[0].src,'output');assert.deepEqual(result.facts.targetBoxes,[[.2,.2,.8,.8]]);
const facts=await a.inspectAgentCutout('source','output',{operation:'cutout',keyword:'人'},result.facts);const checks=c.outputChecks({}, {width:10,height:10,sourceWidth:10,sourceHeight:10,cutoutFacts:facts});assert(checks.every(q=>q.passed));
for(const fact of [{...facts,foregroundPixels:0,foregroundFraction:0},{...facts,foregroundPixels:100,foregroundFraction:1},{...facts,overlap:.49},{...facts,expectedTargetCount:2,segmentedTargetCount:1}])assert(c.outputChecks({}, {width:10,height:10,sourceWidth:10,sourceHeight:10,cutoutFacts:fact}).some(q=>!q.passed));
assert(c.outputChecks({}, {width:10,height:10,sourceWidth:10,sourceHeight:10,cutoutFacts:{}}).some(q=>!q.passed));
q.sourcePixels={width:20,height:10,data:new Uint8ClampedArray(800)};const changed=await a.inspectAgentCutout('source','output',{},result.facts);assert.equal(changed.sourceWidth,20);assert(c.outputChecks({}, {width:10,height:10,sourceWidth:20,sourceHeight:10,cutoutFacts:changed}).some(q=>q.rule==='derived-dimensions'&&!q.passed));q.sourcePixels=null;
q.available=false;q.calls=[];await assert.rejects(a.runAgentCutout('source',{operation:'cutout',keyword:'人'}),/SAM|Python/);assert.deepEqual(q.calls,[]);
q.available=true;q.pixels={...pixels,data:new Uint8ClampedArray(400)};const empty=await a.runAgentCutout('source',{operation:'cutout',keyword:'人'});assert(c.outputChecks({}, {width:10,height:10,sourceWidth:10,sourceHeight:10,cutoutFacts:empty.facts}).some(q=>!q.passed));
console.log('PASS cutout schema, availability, executor, actual Alpha gates; real SAM/chat calls=0');
