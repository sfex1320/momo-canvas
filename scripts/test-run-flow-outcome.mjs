// 执行真实 runner 的流程调度函数，隔离生成器，验证旧结果不能冒充本轮完成。
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import vm from 'node:vm';
const require = createRequire(import.meta.url);
const { transform } = createRequire(require.resolve('vite/package.json'))('esbuild');
const source = await readFile('src/core/runner.ts', 'utf8');
const start = source.indexOf('async function runSequence('), end = source.indexOf('/** 一键运行画布上的所有工作流', start);
assert.ok(start > 0 && end > start);
const code = (await transform(source.slice(start, end).replace("await import('./agentRuntime/store')",'__agentStore').replace("await import('./agentRuntime/assetReplacement')",'__agentReplacement').replaceAll('export async function', 'async function').replaceAll('export function', 'function'), {loader:'ts',format:'cjs'})).code;
let state;
let upstreamRuns=0;
const agentRuns=[];
const sandbox = { __agentStore:{loadAgentRuns:async()=>{},useAgentRuns:{getState:()=>({runs:agentRuns})}},__agentReplacement:{assertAgentAssetReplacementReady:r=>{if(r.blocked)throw Error('采用尚未完成');}},useBoard:{getState:()=>state}, toast(){}, notifyDone(){}, NODE_LABEL:{}, hasFreshOutput:n=>n.data.status==='done'&&!n.data.stale, nodeOutput:n=>({texts:n.data.result?[n.data.result]:[],images:[],videos:[],audios:[]}), abortNode(){}, visitChain:(_id,_nodes,_edges,_seen,order)=>order.push(...state.order), RUNNERS:{
 imageGen:async id=>{const n=state.nodes.find(n=>n.id===id);if(n.data.prompt)n.data.status='done';},
 llmText:async id=>{upstreamRuns++;state.nodes.find(n=>n.id===id).data.status='error';},
} };
vm.createContext(sandbox);vm.runInContext(code+'\nglobalThis.runFlowForTest=runFlow;globalThis.runCurrentForTest=runCurrentNode;',sandbox);
state={nodes:[{id:'target',type:'imageGen',data:{status:'done',prompt:'',results:['old.png']}}],edges:[],order:['target'],updateData(id,p){Object.assign(this.nodes.find(n=>n.id===id).data,p);}};
assert.equal(await sandbox.runFlowForTest('target'),false,'空提示词早退必须保留旧图但报告本轮未完成');
assert.deepEqual(state.nodes[0].data.results,['old.png']);
state={...state,nodes:[{id:'up',type:'llmText',data:{status:'idle'}},{id:'target',type:'imageGen',data:{status:'done',prompt:'猫',results:['old.png']}}],order:['up','target']};
assert.equal(await sandbox.runFlowForTest('target'),false,'上游失败不能交付目标旧图');
state={...state,nodes:[{id:'target',type:'imageGen',data:{status:'idle',prompt:'猫'}}],order:['target']};
assert.equal(await sandbox.runFlowForTest('target'),true);
state={...state,nodes:[{id:'up',type:'llmText',data:{status:'done',result:'手动调整的文字',stale:true}},{id:'target',type:'imageGen',data:{status:'idle',prompt:'猫'}}],edges:[{source:'up',target:'target'}],order:['up','target']};
const before=upstreamRuns;
assert.equal(await sandbox.runCurrentForTest('target'),true,'仅本节点应允许复用已存在但待更新的上游结果');
assert.equal(upstreamRuns,before,'仅本节点不得启动上游运行器');
assert.equal(state.nodes[0].data.result,'手动调整的文字');
state.nodes[0].data.result='';state.nodes[1].data.status='idle';
assert.equal(await sandbox.runCurrentForTest('target'),false,'直接上游没有输出时须阻止运行');
assert.equal(state.nodes[1].data.status,'idle');
const originalFlowState=state;
state={...state,nodes:[{id:'target',type:'imageGen',data:{status:'idle',prompt:'猫'}}],order:['target'],edges:[]};
const events=[];
assert.equal(await sandbox.runFlowForTest('target',undefined,{
  beforeNode:id=>events.push('before:'+id),
  runNode:async(id,runDefault)=>{events.push('override:'+id);await runDefault();},
  afterNode:id=>events.push('after:'+id),
}),true,'可替换执行入口仍沿用原流程结果判定');
assert.deepEqual(events,['before:target','override:target','after:target']);
state.nodes[0].data.status='idle';
await assert.rejects(sandbox.runFlowForTest('target',undefined,{runNode:async()=>{throw Error('检查失败');},afterNode:()=>events.push('failed-after')}),/检查失败/);
assert.equal(events.at(-1),'failed-after','执行失败时仍完成收尾');
state=originalFlowState;
state.activeId='board';agentRuns.push({boardId:'board',blocked:true});state.nodes[1].data.status='idle';await assert.rejects(sandbox.runFlowForTest('target'),/采用尚未完成/);assert.equal(state.nodes[1].data.status,'idle');
console.log('通过：真实流程调度的空输入早退、上游失败和本轮完成语义。');
