// 经过真实 chatStream 和图片压缩函数，只隔离浏览器解码与桌面 IPC。
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const requests=[];
globalThis.__codexVisionQa={requests};
globalThis.Image=class { set src(value){const [w,h]=value.split(',')[1].split('x').map(Number);this.naturalWidth=w;this.naturalHeight=h;queueMicrotask(()=>this.onload());} };
globalThis.document={createElement:()=>({width:0,height:0,getContext:()=>({drawImage(){}}),toDataURL(){return `data:image/jpeg;base64,${this.width}x${this.height}`;}})};
const mocks={
 '../codexBridge':'export async function codexText(request){globalThis.__codexVisionQa.requests.push(request);return {text:"图片已读取"};}',
 './http':'export const xfetch=()=>{},trimBase=()=>{},readErrorBody=()=>{};',
 '../modelMeta':'export const builtinSearchTools=()=>{},anthropicWebSearchTools=()=>{};',
 './ollama':'export const streamOllamaChat=()=>{};export const ollamaCompletionDiagnostic=()=>undefined;',
 './localLlm':'export const ensureRunningFromCard=()=>{},isLocalGgufCard=()=>false;',
};
try {
 const built=await build({entryPoints:['src/core/services/llm.ts'],bundle:true,platform:'node',format:'cjs',write:false,plugins:[{name:'视觉宿主隔离',setup(b){b.onResolve({filter:/.*/},a=>mocks[a.path]?{path:a.path,namespace:'mock'}:undefined);b.onLoad({filter:/.*/,namespace:'mock'},a=>({contents:mocks[a.path],loader:'js'}));}}]});
 const mod={exports:{}};new Function('module','exports','require',built.outputFiles[0].text)(mod,mod.exports,require);
 const sources=['data:image/png;base64,1536x1024','data:image/png;base64,1080x1920','data:image/png;base64,4000x2000'];
 await mod.exports.chatStream({protocol:'codex'},[{role:'user',text:'图1背景，图2人物，图3产品',images:sources}],{});
 assert.deepEqual(requests[0].messages[0].images,[sources[0],'data:image/jpeg;base64,900x1600','data:image/jpeg;base64,1600x800'],'Codex 图片必须按目标长边压缩，不能把数组序号当作尺寸');
 assert.deepEqual(sources,['data:image/png;base64,1536x1024','data:image/png;base64,1080x1920','data:image/png;base64,4000x2000'],'不能改写原图来源');
 console.log('通过：真实 Codex 对话适配入口保留背景细节、人物比例与多图顺序，不再产生 1×1 附件。');
} finally {delete globalThis.__codexVisionQa;delete globalThis.Image;delete globalThis.document;}
