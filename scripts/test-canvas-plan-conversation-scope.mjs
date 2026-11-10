import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';

const root=process.cwd(),out=(process.env.MOMO_QA_EVIDENCE??(path.join(root,"work/build-cache/qa/test-canvas-plan-conversation-scope")));
await fs.mkdir(out,{recursive:true});
const req=createRequire(path.join(root,'package.json')),esbuild=createRequire(req.resolve('vite'))('esbuild');
const source=await fs.readFile(path.join(root,'src/modules/agent/CanvasPlanCards.tsx'),'utf8');
const mocks={
 react:`const h=()=>globalThis.__planScope;export const useEffect=f=>h().effects.push(f),useState=x=>[x,()=>{}];`,
 jsx:`export const jsx=(type,props,key)=>({type,props:props||{},key}),jsxs=jsx,Fragment='fragment';`,
 board:`const h=()=>globalThis.__planScope;export const useBoard=Object.assign(f=>f(h().board),{getState:()=>h().board});`,
 plans:`const h=()=>globalThis.__planScope;export const useCanvasPlans=f=>f({records:h().records,error:h().error}),loadCanvasPlans=async()=>h().calls.push(['load']);`,
 agent:`const h=()=>globalThis.__planScope;export const useAgent=Object.assign(f=>f({running:false}),{getState:()=>({setDraft:x=>h().calls.push(['draft',x])})});`,
 runtime:`const h=()=>globalThis.__planScope;export const applyCanvasPlan=async x=>h().calls.push(['apply',x]),cancelCanvasPlan=async x=>h().calls.push(['cancel',x]);`,
 ui:`export const pushError=()=>{throw Error('unexpected error')};`,
 flow:`export const useReactFlow=()=>({fitView:()=>{}});`,
 image:`export const nodeMainImage=n=>n?.data?.src;`,
 utils:`export const errMsg=String;`,
 icons:`export const IcCheck='icon',IcClose='icon',IcImage='icon',IcLoading='icon',IcText='icon';`,
 thumb:`export const Thumb='thumb';`,
 execution:`export const CanvasExecutionCard='execution-card';`,
};
const aliases=[[/^react$/,'react'],[/^react\/jsx-runtime$/,'jsx'],[/^@xyflow\/react$/,'flow'],[/boardStore$/,'board'],[/agentStore$/,'agent'],[/canvasTask\/store$/,'plans'],[/canvasTask\/runtime$/,'runtime'],[/uiStore$/,'ui'],[/nodeImages$/,'image'],[/utils$/,'utils'],[/icons$/,'icons'],[/Thumb$/,'thumb'],[/CanvasExecutionCard$/,'execution']];
const built=await esbuild.build({entryPoints:[path.join(root,'src/modules/agent/CanvasPlanCards.tsx')],bundle:true,write:false,platform:'node',format:'esm',jsx:'automatic',plugins:[{name:'existing-controlled-component-ports',setup(b){b.onResolve({filter:/\.css$/},()=>({path:'empty',namespace:'mock'}));b.onResolve({filter:/.*/},a=>{const m=aliases.find(([r])=>r.test(a.path));if(m)return{path:m[1],namespace:'mock'}});b.onLoad({filter:/.*/,namespace:'mock'},a=>({contents:mocks[a.path]||'',loader:'js'}))}}]});
const file=path.join(out,'actual-component.mjs');await fs.writeFile(file,built.outputFiles[0].text);
const {CanvasPlanCards}=await import(pathToFileURL(file).href+'?v='+Date.now());
const record=(taskId,boardId,status)=>({taskId,boardId,status,goal:'保留目标'+taskId,sourceNodeId:'src',nodeIds:{p:'p'},planRevision:2,plan:{summary:'方案'+taskId,branches:[{id:'x',title:'方案一',promptRef:'p'}],nodes:[{ref:'p',data:{text:'真实旧提示'}}]},model:{name:'原模型'},aspect:'16:9',resolution:'1K'});
const all=(tree,p)=>{const list=[];const walk=x=>{if(Array.isArray(x))return x.forEach(walk);if(x&&typeof x==='object'&&x.props){if(p(x))list.push(x);walk(x.props.children)}};walk(tree);return list};
const text=n=>Array.isArray(n)?n.map(text).join(''):n&&typeof n==='object'?text(n.props?.children):n==null||typeof n==='boolean'?'':String(n);
const button=(q,t)=>all(q.tree,n=>n.type==='button'&&text(n)===t)[0];
function host(){const q={calls:[],effects:[],records:[record('current','b','preview'),record('applying','b','applying'),record('history','b','applied'),record('foreign','other','preview'),record('missing','deleted','applied'),record('cancelled','b','cancelled')]};q.board={activeId:'b',nodes:[{id:'src',data:{src:'old.png'}},{id:'p',data:{text:'old'}}],boards:{b:{meta:{name:'当前画布'}},other:{meta:{name:'其他画布'},nodes:[]}},switchBoard:id=>q.calls.push(['switch',id]),onNodesChange:x=>q.calls.push(['selection',x])};q.render=()=>{globalThis.__planScope=q;q.effects=[];const expand=n=>{if(Array.isArray(n))return n.map(expand);if(!n||typeof n!=='object')return n;if(typeof n.type==='function')return expand(n.type(n.props));return{...n,props:{...n.props,children:expand(n.props.children)}}};q.tree=expand({type:CanvasPlanCards,props:{}});q.effects.forEach(f=>f());};return q;}
const tests=[];async function test(name,fn){try{await fn();tests.push({name,status:'PASS'})}catch(e){tests.push({name,status:'FAIL',error:String(e.stack||e)})}}
await test('仅当前画布，其他/已删除画布与取消记录均不挤入对话，原记录逐字保留',()=>{const q=host(),before=structuredClone(q.records);q.render();const t=text(q.tree);assert(t.includes('方案current')&&t.includes('方案applying'));assert(!t.includes('方案foreign')&&!t.includes('方案missing')&&!t.includes('方案cancelled'));assert.deepEqual(q.records,before);assert(q.calls.every(c=>c[0]==='load'));});
await test('已应用方案完整收在默认关闭历史，待审阅/落图中待办保持默认可见',()=>{const q=host();q.render();const history=all(q.tree,n=>n.type==='details'&&text(n.props.children?.[0]).startsWith('此前方案'))[0];assert(history,'缺此前方案折叠区');assert.equal(history.props.open,undefined);assert(text(history).includes('方案history'));assert.equal(all(history,n=>n.type==='execution-card').length,1);const direct=q.tree.props.children.flat(Infinity).filter(n=>n?.type==='article');assert.equal(direct.length,2);});
await test('用户回原画布可访问旧方案；active画布不存在时不显示孤立方案',()=>{const q=host();q.board.activeId='other';q.render();assert(text(q.tree).includes('方案foreign'));assert(!text(q.tree).includes('方案current'));q.board.activeId='deleted';q.render();assert.equal(all(q.tree,n=>n.type==='article').length,0);});
await test('保留原应用/修改/取消/定位和已应用执行卡，只显式点击才调用原接口',async()=>{const q=host();q.records=[q.records[0]];q.render();assert.deepEqual(q.calls,[['load']]);await button(q,'应用到画布').props.onClick();for(let i=0;i<5;i++)await Promise.resolve();assert(q.calls.some(c=>c[0]==='apply'&&c[1]==='current'));button(q,'修改方案').props.onClick();assert(q.calls.some(c=>c[0]==='draft'));await button(q,'取消').props.onClick();for(let i=0;i<5;i++)await Promise.resolve();assert(q.calls.some(c=>c[0]==='cancel'&&c[1]==='current'));assert(button(q,'定位画布'));});
const result={at:new Date().toISOString(),scope:'完整实际CanvasPlanCards及PlanCard，受控React与原store/runtime端口；不连接应用',sourceSHA256:createHash('sha256').update(source).digest('hex'),tests,pass:tests.filter(t=>t.status==='PASS').length,fail:tests.filter(t=>t.status==='FAIL').length,newModelCalls:0};
await fs.writeFile(path.join(out,process.argv.includes('--red')?'red-result.json':'result.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result));if(result.fail)process.exitCode=1;
