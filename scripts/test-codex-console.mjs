// 执行真实 Codex 独立对话组件的发送/重置处理器；仅隔离渲染宿主与 IPC。
import {createRequire} from 'node:module';
import {mkdtemp,writeFile,unlink,rmdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import assert from 'node:assert/strict';
const require=createRequire(import.meta.url);
const {build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const q={state:[],index:0,seq:0,requests:[]};globalThis.__consoleQa=q;globalThis.document={body:{}};
q.useState=initial=>{const i=q.index++;if(!(i in q.state))q.state[i]=typeof initial==='function'?initial():initial;return [q.state[i],v=>q.state[i]=typeof v==='function'?v(q.state[i]):v];};
const mocks={
 react:'export const useState=globalThis.__consoleQa.useState;export const useRef=initial=>useState(()=>({current:initial}))[0];export const useEffect=()=>{};',
 'react/jsx-runtime':'export const jsx=(type,props)=>({type,props});export const jsxs=jsx;',
 'react-dom':'export const createPortal=v=>v;',
 '../../core/utils':'export const isTauri=true;export const uid=()=>"console-"+(++globalThis.__consoleQa.seq);export const errMsg=String;',
 '../../core/codexBridge':'export async function codexText(request){globalThis.__consoleQa.requests.push(request);return {text:"已记住"};}',
 '../../ui/icons':'export const IcClose=()=>null,IcFolder=()=>null,IcSend=()=>null,IcStop=()=>null;',
};
const dir=await mkdtemp(join(tmpdir(),'momo-console-qa-'));const file=join(dir,'console.cjs');
function find(node,predicate){if(!node)return;if(Array.isArray(node)){for(const n of node){const r=find(n,predicate);if(r)return r;}return;}if(predicate(node))return node;return find(node.props?.children,predicate);}
try{
 const built=await build({entryPoints:[resolve('src/modules/agent/CodexConsole.tsx')],bundle:true,platform:'node',format:'cjs',write:false,loader:{'.css':'empty'},plugins:[{name:'隔离宿主',setup(b){b.onResolve({filter:/.*/},a=>mocks[a.path]?{path:a.path,namespace:'mock'}:undefined);b.onLoad({filter:/.*/,namespace:'mock'},a=>({contents:mocks[a.path],loader:'js'}));}}]});
 await writeFile(file,built.outputFiles[0].contents);const {CodexConsole}=require(file);
 const render=()=>{q.index=0;return CodexConsole({onClose(){}});};
 const send=async text=>{find(render(),n=>n.type==='textarea').props.onChange({target:{value:text}});find(render(),n=>n.type==='button'&&Array.isArray(n.props.children)&&n.props.children.includes('发送')).props.onClick();await new Promise(setImmediate);};
 await send('主角叫阿青');await send('她叫什么？');
 assert.ok(q.requests[0].conversationId,'独立 Codex 对话必须传入稳定会话身份');
 assert.equal(q.requests[1].conversationId,q.requests[0].conversationId,'连续发送不能开新会话');
 find(render(),n=>n.type==='button'&&n.props.children==='新对话').props.onClick();
 await send('新故事');assert.notEqual(q.requests[2].conversationId,q.requests[0].conversationId);
 assert.equal(q.requests[2].messages.length,1);console.log('通过：独立 Codex 对话连续发送复用身份，新对话重置身份与历史。');
}finally{delete globalThis.__consoleQa;await unlink(file).catch(()=>{});await rmdir(dir);}
