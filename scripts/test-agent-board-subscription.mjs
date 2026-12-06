// 只执行生产在途订阅；模型和文件边界不参与此项。
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{transform}=createRequire(require.resolve('vite/package.json'))('esbuild');
const source=(await readFile('src/core/agentRuntime/runtime.ts','utf8')).replaceAll('\r\n','\n');
const start=source.indexOf('  const owned = new Map<string, string>();'),end=source.indexOf('\n  try {\n    run = getAgentRun(id);',start);assert(start>=0&&end>start);
const code=(await transform(`export function host(useBoard,getAgentRun,agentTaskSignature,controller,id,requestAnimationFrame){${source.slice(start,end)}return{owned,unsubscribe};}`,{loader:'ts',format:'cjs'})).code,module={exports:{}};new Function('module','exports',code)(module,module.exports);
function fixture(){
 let state={activeId:'board',nodes:[{id:'input',type:'image',data:{src:'old'},position:{x:0,y:0}},{id:'out',type:'imageGen',data:{status:'running'},position:{x:0,y:0}}],edges:[]},listener,calls=0,removed=false;
 const run={boardId:'board',tasks:[{id:'task',nodeId:'out'}]},frames=[],controller=new AbortController();
 const api=module.exports.host({getState:()=>state,subscribe:f=>{listener=f;return()=>{listener=undefined};}},()=>{if(removed)throw Error('原任务已移除');return run;},()=>{calls++;return state.nodes[0].data.src;},controller,'run',f=>frames.push(f));api.owned.set('task','old');
 return{api,controller,frames,removeRun:()=>{removed=true;},get calls(){return calls;},get state(){return state;},change:patch=>{const before=state;state={...state,...patch};listener?.(state,before);},flush:()=>{for(const f of frames.splice(0))f(0);}};
}
let f=fixture();for(let i=0;i<20;i++)f.change({nodes:f.state.nodes.map(n=>({...n,selected:!!(i%2),position:{x:i,y:0}})),viewport:{x:i,y:0,zoom:1}});f.flush();assert.equal(f.calls,0,'拖动、选择、视口变化不应重新哈希在途输入');
f=fixture();for(let i=0;i<20;i++)f.change({nodes:f.state.nodes.map(n=>n.id==='out'?{...n,data:{...n.data,progress:i}}:n)});assert.equal(f.calls,0);assert.equal(f.frames.length,1,'同帧进度只安排一次输入检查');f.flush();assert.equal(f.calls,1);assert.equal(f.controller.signal.aborted,false);
f=fixture();f.change({nodes:f.state.nodes.map(n=>n.id==='input'?{...n,data:{src:'changed'}}:n)});f.flush();assert.equal(f.controller.signal.aborted,true,'修改真实输入仍停止相关生成');
f=fixture();f.change({activeId:'other'});assert.equal(f.controller.signal.aborted,true,'切换画布必须立即停止');
f=fixture();f.change({edges:[{source:'input',target:'out'}]});f.api.unsubscribe();f.flush();assert.equal(f.calls,0,'取消订阅后排队检查不得再访问任务');
f=fixture();f.removeRun();assert.doesNotThrow(()=>f.change({viewport:{x:1,y:0,zoom:1}}));assert.equal(f.controller.signal.aborted,true,'任务移除时停止原执行，不让订阅异常打断画布更新');
console.log(JSON.stringify({passed:6,failed:0}));
