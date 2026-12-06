/** 运行真实文字组件的识别入口；隔离OCR端口，验证任务归属入口与取消/失败传播。 */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const q=globalThis.__vectorTextTask={};
const built=await build({entryPoints:['src/modules/canvas/VectorStructuredText.tsx'],bundle:true,write:false,platform:'node',format:'cjs',external:['react/jsx-runtime'],logLevel:'silent',plugins:[{name:'任务入口测试端口',setup(b){
 const ports={
  react:'export const useState=v=>[v,()=>{}];export const useEffect=()=>{};export const useRef=v=>({current:v});',
  '../../core/vectorRebuild/structuredText':"export const recognizeStructuredText=async(source,signal)=>{const q=globalThis.__vectorTextTask;assertSignal(signal);return q.recognize(source,signal);};const assertSignal=s=>{if(!(s instanceof AbortSignal))throw Error('必须收到可取消信号');};",
  '../../core/utils':"export const isTauri=false;export const errMsg=e=>String(e);",
  '../../ui/PopSelect':'export const PopSelect=()=>null;',
  '../../ui/InfoTip':'export const InfoTip=()=>null;',
  '../../ui/ExternalDepBadge':'export const ExternalDepBadge=()=>null;',
  '../../ui/icons':'export const IcText=()=>null;export const IcVector=()=>null;',
 };
 b.onResolve({filter:/.*/},a=>Object.hasOwn(ports,a.path)?{path:a.path,namespace:'port'}:undefined);b.onLoad({filter:/.*/,namespace:'port'},a=>({contents:ports[a.path],loader:'js'}));
}}]});const m={exports:{}};new Function('module','exports','require',built.outputFiles[0].text)(m,m.exports,require);
const findButton=(value,label)=>{if(!value||typeof value!=='object')return undefined;if(value.type==='button'&&value.props.children===label)return value;for(const child of Array.isArray(value)?value:Object.values(value.props??{})){const found=findButton(child,label);if(found)return found;}};
const parent=await readFile('src/modules/canvas/VectorRebuildPanel.tsx','utf8');
assert.match(parent,/<VectorStructuredText[^>]*onAction=\{action\}/,'OCR必须复用持有nodeId/boardId/editor的现有action');
let calls=0,changes=0,inside=false;const ctrl=new AbortController();
const props={source:{hash:'source',width:10,height:10},config:{textMode:'font'},disabled:false,onBusy:()=>{},onChange:()=>changes++,onAction:async work=>{calls++;inside=true;try{await work(ctrl.signal);}finally{inside=false;}}};
q.recognize=async()=>{assert.equal(inside,true,'OCR只能在父任务登记后运行');return {rows:[],selectedIds:[]};};
const button=findButton(m.exports.VectorStructuredText(props),'识别文字');assert.ok(button);await button.props.onClick();await new Promise(r=>setTimeout(r,0));assert.equal(calls,1);assert.equal(changes,1);
// 重新调用识别函数，事件处理器返回void，直接提取真实组件闭包使拒绝可由断言接收。
const ts=require('typescript'),text=await readFile('src/modules/canvas/VectorStructuredText.tsx','utf8'),ast=ts.createSourceFile('text.tsx',text,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);let declaration;
const visit=node=>{if(ts.isVariableDeclaration(node)&&node.name.getText(ast)==='recognize')declaration=node;ts.forEachChild(node,visit);};visit(ast);assert.ok(declaration);
const code=ts.transpileModule(declaration.getText(ast),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText.replace(/import\([^)]*\)/,'Promise.resolve(port)');
const getRecognize=new Function('onAction','source','controller','setBusy','onBusy','setError','alive','sourceKey','onChange','busyCallback','errMsg','port',code+';return recognize;');
const make=(action,recognize)=>getRecognize(action,props.source,{current:null},()=>{},()=>{},()=>{},{current:true},{current:'source'},()=>{}, {current:()=>{}},String,{recognizeStructuredText:recognize});
const failure=Error('OCR失败');await assert.rejects(make(async work=>work(new AbortController().signal),async()=>{throw failure;})(),e=>e===failure);
const stop=new AbortController();let entered;const gate=new Promise(r=>entered=r);const pending=make(async work=>work(stop.signal),async(_source,signal)=>{entered();return new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}));})();await gate;stop.abort();await assert.rejects(pending,e=>e.name==='AbortError');
delete globalThis.__vectorTextTask;console.log('PASS：真实OCR入口经父任务登记；成功、失败和全局取消均保留原归属与终态。');
