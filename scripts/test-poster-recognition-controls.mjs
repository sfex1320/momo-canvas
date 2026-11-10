import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const {renderToStaticMarkup}=require('react-dom/server');
const models=[{id:'a',role:'chat',name:'甲',model:'MiniMax-M3',protocol:'openai',baseUrl:'https://example.test/a'},{id:'b',role:'chat',name:'乙',model:'k3',protocol:'openai',baseUrl:'https://example.test/b'},{id:'text',role:'chat',name:'文本',model:'text-only',protocol:'openai',baseUrl:'https://example.test/text'}];
globalThis.posterRecognitionUI={models,defaultKey:'a::MiniMax-M3'};
const stubs={
 settings:`export const splitModelKey=k=>{const [pid,model]=(k??'').split('::');return {pid,model};};export const modelKey=(p,m)=>p+'::'+m;export const providersOfRole=()=>globalThis.posterRecognitionUI.models.map(c=>({id:c.id,models:{chat:{models:[c.model]}}}));export function resolveModelCard(role,key){const q=globalThis.posterRecognitionUI;const card=q.models.find(c=>c.id===splitModelKey(key??q.defaultKey).pid)??q.models[0];if(!card)throw Error('还没有可用的对话模型：请到设置 → 模型配置添加');return card;}export const useSettings=selector=>selector({settings:{models:{defaults:{chat:globalThis.posterRecognitionUI.defaultKey}}}});`,
 picker:`import {createElement} from 'react';export function ModelPicker(props){return createElement('button',{type:'button','data-model':props.value??''},'选择识别模型');}`,
 gguf:`export const useLocalGguf={getState:()=>({getByName:()=>undefined})};`,
};
const built=await build({entryPoints:['src/modules/canvas/PosterRecognitionControls.tsx'],bundle:true,platform:'node',format:'cjs',write:false,packages:'external',plugins:[{name:'隔离识别配置',setup(b){
 b.onResolve({filter:/stores\/settingsStore$/},()=>({path:'settings',namespace:'stub'}));
 b.onResolve({filter:/ui\/ModelPicker$/},()=>({path:'picker',namespace:'stub'}));
 b.onResolve({filter:/stores\/localGgufStore$/},()=>({path:'gguf',namespace:'stub'}));
 b.onLoad({filter:/.*/,namespace:'stub'},a=>({contents:stubs[a.path],loader:'js',resolveDir:process.cwd()}));
}}]});
await mkdir((process.env.MOMO_QA_CACHE??'work/build-cache/qa/test-poster-recognition-controls')+"/",{recursive:true});
const file=resolve((process.env.MOMO_QA_CACHE??'work/build-cache/qa/test-poster-recognition-controls')+"/test.cjs");await writeFile(file,built.outputFiles[0].contents);
const {PosterRecognitionControls}=require(file);
const layers=[{id:'product',name:'礼盒',role:'subject',description:'独立产品',box:[.2,.2,.5,.6]},{id:'bg',name:'背景',role:'background',description:'背景',box:[0,0,1,1]}];
const report={fingerprint:'failed',candidates:[{key:'a::MiniMax-M3',label:'甲 · MiniMax-M3',error:'连接失败，请检查服务地址'},{key:'b::k3',label:'乙 · k3',layers}],notes:['甲识别失败，未作为共同确认依据']};
const job={sourceHash:'source',sourceSize:{width:100,height:200},texts:[],plan:layers,recognitionConfig:{modelId:'a::MiniMax-M3',reviewerIds:['b::k3']},recognition:report};
let patches=[],runs=[],manuals=0;
const controls=(j=job)=>PosterRecognitionControls({job:j,disabled:false,compact:true,onPatch:p=>patches.push(p),onRun:f=>runs.push(f),onManual:()=>manuals++});
function elements(element){if(!element||typeof element!=='object')return [];if(Array.isArray(element))return element.flatMap(elements);return [element,...elements(element.props?.children)];}
function textOf(value){if(value==null||typeof value==='boolean')return '';if(typeof value!=='object')return String(value);return Array.isArray(value)?value.map(textOf).join(''):textOf(value.props?.children);}
function button(tree,text){const value=elements(tree).find(e=>e.type==='button'&&textOf(e).includes(text));assert.ok(value,`应有明确的「${text}」入口`);return value;}
let tree=controls(),details=elements(tree).filter(e=>e.type==='details');
assert.equal(details.find(e=>textOf(e.props.children[0]).startsWith('识别模型')).props.open,true,'失败后换模型入口直接展开');
assert.equal(details.find(e=>textOf(e.props.children[0]).startsWith('识别结果')).props.open,true,'失败详情不能藏在折叠项');
button(tree,'重试失败模型').props.onClick();assert.deepEqual(runs,[false],'失败重试保留报告，以复用成功模型结果');
button(tree,'重新识别全部').props.onClick();assert.deepEqual(runs,[false,true],'全部重新识别必须是另一个显式动作');
button(tree,'手动规划').props.onClick();assert.equal(manuals,1);assert.deepEqual(patches,[],'人工入口交给外层打开已有计划，不擅自覆盖');
const picker=elements(tree).find(e=>typeof e.type==='function'&&e.type.name==='ModelPicker');
picker.props.onChange('b::k3');assert.equal(patches[0].recognitionConfig.modelId,'b::k3');assert.equal(patches[0].recognitionReviewed,undefined,'手动换模型使确认失效，但不自动发请求');assert.equal(runs.length,2);
const html=renderToStaticMarkup(tree);assert.match(html,/连接失败，请检查服务地址/);
tree=controls({...job,recognition:{...report,candidates:[report.candidates[0]]}});
assert.equal(elements(tree).some(e=>e.type==='button'&&textOf(e).includes('重新识别全部')),false,'全失败时不增加与失败重试重复的按钮');
tree=controls({...job,recognition:{...report,candidates:[report.candidates[1]]}});
assert.equal(elements(tree).some(e=>e.type==='button'&&textOf(e)==='手动规划'),false,'正常流程保持原有人工入口，不加重复按钮');
tree=controls({...job,recognition:undefined,recognitionConfig:{modelId:'deleted::missing'}});
assert.match(renderToStaticMarkup(tree),/不可用/);assert.match(renderToStaticMarkup(tree),/未改用默认模型/);
assert.equal(button(tree,'识别元素').props.disabled,true,'失效的显式模型不能回退其他计费服务');
tree=controls({...job,recognition:undefined,recognitionConfig:{modelId:'text::text-only'}});
assert.match(renderToStaticMarkup(tree),/支持看图/);assert.equal(button(tree,'识别元素').props.disabled,true);
globalThis.posterRecognitionUI.models=[];
tree=controls({...job,recognition:undefined,recognitionConfig:{}});assert.match(renderToStaticMarkup(tree),/还没有可用/);button(tree,'手动规划').props.onClick();assert.equal(manuals,2,'没有配置模型仍可人工计划');
delete globalThis.posterRecognitionUI;
console.log('通过：失败详情可见、换模型与明确重试、成功缓存保留、人工入口、不可用/非视觉配置阻断且不自动换服务');
