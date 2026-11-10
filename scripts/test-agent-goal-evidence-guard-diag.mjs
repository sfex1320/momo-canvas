import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import ts from 'typescript';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
let network=0,passed=0;
const deny=()=>{network++;throw Error('禁止网络');};
globalThis.fetch=deny;
for(const name of ['node:http','node:https']){require(name).request=deny;require(name).get=deny;}
require('node:net').Socket.prototype.connect=deny;require('node:tls').connect=deny;
const file='src/core/agentRuntime/goalSupervisorHost.ts',source=ts.createSourceFile(file,readFileSync(file,'utf8'),ts.ScriptTarget.Latest,true);
let declaration;
function visit(n){if(ts.isVariableStatement(n)&&n.declarationList.declarations.some(d=>d.name.getText(source)==='deliveryEvidence'))declaration=n.getText(source);else ts.forEachChild(n,visit);}
visit(source);assert.ok(declaration);
const code=`import {agentFingerprint as preflightFingerprint} from './src/core/agentRuntime/fingerprint.ts';
export function reader(deps){const {current,useAgentRuns,agentGoalDeliveryLedgerFingerprint,useBoard,useAgent,readReusedAssetReceipt,useAssets,isAgentTaskDisposed,agentTaskSignature,agentTaskOutputFingerprint,agentRunModelsSignature,reuseAssetVersion,localAssetPath,fetchBytes,reuseHashBytes,buildAgentGoalDeliveryEvidence,evidenceGuards}=deps; ${declaration} return deliveryEvidence;}`;
const built=await build({logLimit:0,loader:{'.md':'text'},stdin:{contents:code,loader:'ts',resolveDir:process.cwd()},bundle:true,platform:'node',format:'cjs',write:false,define:{'import.meta.env':'{"DEV":true}'},logLevel:'error'});
const mod={exports:{}};new Function('module','exports','require',built.outputFiles[0].text)(mod,mod.exports,require);
async function fixture(){
 const run={id:'run',boardId:'board',goal:'目标',tasks:[{id:'task',status:'pending',outputAssetIds:['asset']}],goalSupervisor:{manifestFrozen:true,toolReceipts:[]},ledger:'旧'};
 const board={activeId:'board',nodes:[{id:'n1',type:'note',data:{progress:1,text:'私密正文'},position:{x:0,y:0}}],edges:[]},assets={items:[{id:'asset',path:'x',name:'旧'}],trash:[]},agent={conversationId:'conversation'},runs={runs:[run]},guards=new WeakMap();
 const deps={current:()=>run,useAgentRuns:{getState:()=>runs},agentGoalDeliveryLedgerFingerprint:r=>r.ledger,useBoard:{getState:()=>board},useAgent:{getState:()=>agent},useAssets:{getState:()=>assets},readReusedAssetReceipt:()=>{},isAgentTaskDisposed:()=>false,agentTaskSignature:()=>'',agentTaskOutputFingerprint:()=>'',agentRunModelsSignature:()=>'',reuseAssetVersion:async()=>'',localAssetPath:()=>false,fetchBytes:async()=>{},reuseHashBytes:async()=>'',buildAgentGoalDeliveryEvidence:()=>({}),evidenceGuards:guards};
 const packet=await mod.exports.reader(deps)(run);return{run,board,assets,agent,runs,guard:guards.get(packet)};
}
async function check(name,fn){await fn();passed++;console.log('PASS '+name);}
const prefix='完整证据读取期间原账本/节点/资产来源变化';
await check('无变化不抛',async()=>{const f=await fixture();assert.doesNotThrow(f.guard);});
await check('节点 data.progress 只报告字段',async()=>{const f=await fixture();f.board.nodes[0].data.progress=2;assert.throws(f.guard,e=>e.message.startsWith(prefix)&&e.message.includes('[nodes:n1:data.progress]')&&!e.message.includes('私密正文'));});
await check('资产变化',async()=>{const f=await fixture();f.assets.items[0].name='新';assert.throws(f.guard,/\[assets\]/);});
await check('账本变化',async()=>{const f=await fixture();f.run.ledger='新';assert.throws(f.guard,/\[ledger\]/);});
await check('多类变化及开发日志不含正文',async()=>{const f=await fixture(),logs=[],debug=console.debug;console.debug=(...args)=>logs.push(args.join(' '));try{f.run.ledger='新';f.board.edges.push({id:'edge'});f.agent.conversationId='另一个';f.runs.runs.push({id:'peer',boardId:'board'});f.board.nodes[0].position.x=2;assert.throws(f.guard,e=>{for(const part of ['[ledger]','[peers]','[conversation]','[edges]','[nodes:n1:position]'])assert.ok(e.message.includes(part));assert.ok(logs[0].includes(e.message.slice(prefix.length).trim()));assert.ok(!logs[0].includes('私密正文'));return true;});}finally{console.debug=debug;}});
await check('节点增删及数量上限',async()=>{const f=await fixture();f.board.nodes.push(...Array.from({length:7},(_,i)=>({id:`added${i}`,type:'note',data:{},position:{x:0,y:0}})));assert.throws(f.guard,e=>e.message.includes('[nodes:added0,added1,added2,added3,added4:added]'));});
await check('节点排序变化仍拒绝',async()=>{const f=await fixture();f.board.nodes.push({id:'n2',type:'note',data:{},position:{x:0,y:0}});const packet=await mod.exports.reader({current:()=>f.run,useAgentRuns:{getState:()=>f.runs},agentGoalDeliveryLedgerFingerprint:r=>r.ledger,useBoard:{getState:()=>f.board},useAgent:{getState:()=>f.agent},useAssets:{getState:()=>f.assets},readReusedAssetReceipt:()=>{},isAgentTaskDisposed:()=>false,agentTaskSignature:()=>'',agentTaskOutputFingerprint:()=>'',agentRunModelsSignature:()=>'',reuseAssetVersion:async()=>'',localAssetPath:()=>false,fetchBytes:async()=>{},reuseHashBytes:async()=>'',buildAgentGoalDeliveryEvidence:()=>({}),evidenceGuards:f.guards??(f.guards=new WeakMap())})(f.run);f.board.nodes.reverse();assert.throws(f.guards.get(packet),/\[nodes::order\]/);});
console.log(JSON.stringify({passed,failed:0,network}));
