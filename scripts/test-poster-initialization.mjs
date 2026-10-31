import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';

const require=createRequire(import.meta.url),ts=require('typescript');
const {transformSync}=createRequire(require.resolve('vite/package.json'))('esbuild');
const source=await readFile(new URL('../src/core/poster/pipeline.ts',import.meta.url),'utf8');
const ast=ts.createSourceFile('pipeline.ts',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TS);
const declarations=ast.statements.filter(statement=>ts.isFunctionDeclaration(statement)&&['locate','savePosterDraft','newPoster'].includes(statement.name?.text));
assert.equal(declarations.length,3,'隔离加载真实草稿创建与写回函数');
const code=transformSync(declarations.map(statement=>statement.getText(ast)).join('\n'),{loader:'ts',format:'cjs'}).code;
let q;
const reset=()=>{
 q={calls:[],writes:[],sequence:0,hooks:{},board:{activeId:'a',nodes:[{id:'source',type:'image',data:{src:'A'}}],edges:[],boards:{},archived:{}}};
 q.board.updateData=(id,patch)=>{
  q.writes.push({id,patch});
  const all=[q.board.nodes,...Object.values(q.board.boards).map(board=>board.nodes),...Object.values(q.board.archived).map(board=>board.nodes)];
  for(const nodes of all){const node=nodes.find(node=>node.id===id);if(node)Object.assign(node.data,patch);}
 };
 return q.board.nodes[0];
};
const useBoard={getState:()=>q.board};
const nodeMainImage=node=>node?.data.src;
const loadPosterImage=async src=>{q.calls.push(['解码',src]);await q.hooks.decode?.(src);return {width:600,height:900};};
const fetchBytes=async src=>{q.calls.push(['读取',src]);await q.hooks.read?.(src);return {bytes:new Uint8Array([1,2,3])};};
const crypto={subtle:{digest:async()=>{q.calls.push(['哈希']);await q.hooks.hash?.();return new Uint8Array([4,5,6]).buffer;}}};
const loaded={exports:{}};
new Function('module','exports','useBoard','nodeMainImage','loadPosterImage','fetchBytes','crypto','uid','containPosterMatrix','posterTemplate',code)(loaded,loaded.exports,useBoard,nodeMainImage,loadPosterImage,fetchBytes,crypto,()=>String(++q.sequence),()=>[1,0,0,1,0,0],()=>({workflow:{}}));
const {newPoster}=loaded.exports;
const defer=()=>{let resolve;const promise=new Promise(done=>{resolve=done;});return {promise,resolve};};
const hold=phase=>{const entered=defer(),released=defer();q.hooks[phase]=async()=>{entered.resolve();await released.promise;};return {entered,released};};

reset();const alreadyCancelled=new AbortController();alreadyCancelled.abort();
await assert.rejects(newPoster('source','A',alreadyCancelled.signal),{name:'AbortError'},'已取消的初始化不能开始读取');
assert.deepEqual(q.calls,[]);assert.deepEqual(q.writes,[]);

for(const phase of ['decode','read','hash']){
 const node=reset(),oldDraft={id:'原草稿'};node.data.posterDraft=oldDraft;
 const controller=new AbortController(),gate=hold(phase),pending=newPoster('source','A',controller.signal);
 await gate.entered.promise;controller.abort();gate.released.resolve();
 await assert.rejects(pending,{name:'AbortError'},`${phase} 等待中取消不得继续创建草稿`);
 assert.deepEqual(q.writes,[]);assert.equal(node.data.posterDraft,oldDraft);
 const steps={decode:1,read:2,hash:3};assert.equal(q.calls.length,steps[phase],`${phase} 取消后不进入下一阶段`);
}

const original=reset(),aGate=defer(),aEntered=defer();
q.hooks.decode=async src=>{if(src==='A'){aEntered.resolve();await aGate.promise;}};
const slowA=newPoster('source','A');await aEntered.promise;
original.data.src='B';const fastB=await newPoster('source','B');aGate.resolve();
await assert.rejects(slowA,/原图已变化|输入已修改|图片已变化/,'A 慢 B 快时迟到的 A 必须被拦截');
assert.equal(original.data.posterDraft,fastB);assert.equal(q.writes.length,1);assert.equal(fastB.sourceSrc,'B');

reset();const changed=hold('hash'),changing=newPoster('source','A');await changed.entered.promise;
q.board.nodes=[];changed.released.resolve();
await assert.rejects(changing,/原图已变化|输入已修改|图片已变化/,'哈希期间删除源节点不得写回草稿');assert.deepEqual(q.writes,[]);

for(const archived of [false,true]){
 const sourceNode=reset(),gate=hold('decode'),pending=newPoster('source','A');await gate.entered.promise;
 const sourceBoard={nodes:q.board.nodes,edges:q.board.edges};
 if(archived)q.board.archived.a=sourceBoard;else q.board.boards.a=sourceBoard;
 q.board.activeId='b';q.board.nodes=[{id:'other',type:'image',data:{src:'other'}}];q.board.edges=[];
 gate.released.resolve();const job=await pending;
 assert.equal(job.boardId,'a');assert.equal(sourceNode.data.posterDraft,job);assert.equal(q.board.nodes[0].data.posterDraft,undefined);
 assert.equal(q.writes.length,1,`${archived?'归档':'切换'}画布后仍可创建原画布有效草稿`);
}

const normal=reset(),job=await newPoster('source','A');
assert.equal(normal.data.posterDraft,job);assert.deepEqual(job.sourceSize,{width:600,height:900});assert.deepEqual(job.outputSize,{width:600,height:900});
assert.equal(job.preserveSourceAlpha,true);assert.equal(job.splitEngine,'sam2');assert.equal(job.sourceHash,'040506');
console.log('通过：真实 newPoster 的预取消、三阶段取消、A慢/B快、源节点删除、切画布/归档写回和正常创建。');
