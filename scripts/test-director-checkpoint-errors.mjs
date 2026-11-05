/** 聚焦真实检查点模块：仅替换文件IO，不加载整套Agent宿主。 */
import assert from 'node:assert/strict';import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const q=globalThis.__d1Journal={error:undefined,writes:[],reports:[],data:{conversationId:'d1-checkpoint',messages:[{id:'u1',role:'user',text:'原记录',time:1}],summary:'',summaryUpto:0,running:false}};
try{
const built=await build({entryPoints:['src/core/agentRuntime/conversationJournal.ts'],bundle:true,write:false,platform:'node',format:'cjs',plugins:[{name:'文件IO隔离',setup(b){b.onResolve({filter:/^\.\.\/persist$/},()=>({path:'disk',namespace:'d1'}));b.onLoad({filter:/.*/,namespace:'d1'},()=>({contents:`export const loadJSONChecked=async()=>({ok:true,value:null});export const saveJSON=async(_f,_k,v)=>{const q=globalThis.__d1Journal;if(q.error)throw Error(q.error);q.writes.push(structuredClone(v))}` }));}}]});
const m={exports:{}};new Function('module','exports','require',built.outputFiles[0].text)(m,m.exports,require);
const create=()=>m.exports.createAgentConversationJournal(()=>q.data,e=>q.reports.push(e));const journal=create();await journal.load();
q.error='fixture write failure';await assert.rejects(journal.flush(),e=>/本地对话检查点未保存/.test(e.message)&&/原因：fixture write failure/.test(e.message));assert.equal(q.writes.length,0);assert.match(q.reports.at(-1),/fixture write failure/);
q.error='fixture reason '+ 'x'.repeat(10000);await assert.rejects(journal.flush(),e=>e.message.length<1200&&e.message.includes('fixture reason')&&e.message.includes('已截断'));
q.error=undefined;await journal.flush();assert.equal(q.reports.at(-1),undefined);const saved=structuredClone(q.writes);
q.data={...q.data,messages:[...q.data.messages,{id:'u2',role:'user',text:'后台变更',time:2}]};q.error='background fixture write failure';journal.changed();await new Promise(r=>setTimeout(r,300));assert.match(q.reports.at(-1),/原因：background fixture write failure/,'后台保存不能把原因覆盖为通用提示');assert.deepEqual(q.writes,saved,'失败保留已存记录');
const cold=create();await cold.load();await assert.rejects(journal.flush(),/本地对话检查点未保存/,'旧HMR实例不能写入新会话');
console.log('通过：真实Journal同步拒绝、中文原因、摘要限长、原记录保留、成功清错、后台原因保留与旧实例保护。');
}finally{delete globalThis.__d1Journal;delete globalThis[Symbol.for('momo.agent-conversation-journal.v1')];}
