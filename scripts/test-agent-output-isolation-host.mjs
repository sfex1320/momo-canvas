const { agentEvidenceDir, readAgentFixture } = await import('file:///' + process.cwd().replaceAll('\\', '/') + '/scripts/qa/agent-test-support.mjs');
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
const root=process.cwd(),req=createRequire(path.join(root,'package.json')),ts=req('typescript'),esbuild=createRequire(req.resolve('vite'))('esbuild');
const out=path.resolve(process.env.MOMO_AGENT_OUTPUT_ROOT||agentEvidenceDir('output-isolation-host'));await fs.mkdir(out,{recursive:true});
const sourcePath=process.env.MOMO_AGENT_RUNTIME_SOURCE||path.join(root,'src/core/agentRuntime/runtime.ts'),source=await fs.readFile(sourcePath,'utf8'),ast=ts.createSourceFile(sourcePath,source,ts.ScriptTarget.Latest,true),fn=ast.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text==='assertInputBoardIdle');assert(fn,'缺少实际Runtime守卫');
const helper=path.join(root,'src/core/agentRuntime/outputIsolation.ts'),helperExists=await fs.stat(helper).then(()=>true,()=>false);
const contents=`${helperExists?"import {isolatedCanceledOutputRuns} from './src/core/agentRuntime/outputIsolation';":''}
import {isAgentTaskDisposed} from './src/core/agentRuntime/taskDisposition';
import {agentContentReviewHasPendingResult,isSelectedKnownInvalidReview} from './src/core/agentRuntime/knownInvalidContentReview';
import {hasPendingAgentComfyParameterUpdate} from './src/core/agentRuntime/comfyParameter';
import {hasPendingAgentInputRebind} from './src/core/agentRuntime/inputRebind';
import {hasPendingAgentAssetReplacement} from './src/core/agentRuntime/assetReplacement';
import {hasPendingAgentSeedUpdate} from './src/core/agentRuntime/seedUpdate';
import {hasPendingAgentImageSizeUpdate} from './src/core/agentRuntime/imageSizeUpdate';
import {hasPendingAgentVideoDurationUpdate} from './src/core/agentRuntime/videoDurationUpdate';
let q;export const bind=value=>q=value;
const useBoard={getState:()=>q.board},useAssets={getState:()=>({loaded:true,items:q.assets})},useAgentRuns={getState:()=>({runs:q.runs})},useRunTasks={getState:()=>({tasks:q.runTasks})};
const consumerInputOwners=new Map(),sharedOutputOperations=new Map(),controllers=new Map(),locks=new Set();export {controllers,locks};
const agentDirectorOperationActive=id=>q.directorActive.has(id),hasCanvasNodeFlight=(boardId,nodeId)=>q.flightNodes.has(nodeId);
${fn.getText(ast)}
export {assertInputBoardIdle};`;
const built=await esbuild.build({logLimit:0,loader:{'.md':'text'},stdin:{contents,resolveDir:root,loader:'ts'},bundle:true,write:false,format:'esm',platform:'node'}),bundle=path.join(out,'actual-host-source.mjs');await fs.writeFile(bundle,built.outputFiles[0].text);const api=await import(pathToFileURL(bundle).href+'?v='+Date.now());
function fixture(){
 const own={id:'r',boardId:'b',revision:4,status:'paused',applied:true,tasks:[{id:'t',nodeId:'r_t',kind:'imageGen',data:{},status:'succeeded',inputs:[],dependsOn:[],outputAssetIds:['old'],attempts:[{id:'done',status:'done',assetIds:['old']}]}]};
 const historical={id:'history',boardId:'b',revision:1,status:'canceled',applied:true,tasks:[{id:'old-task',nodeId:'old-node',kind:'llmText',data:{},status:'needs_review',inputs:[],dependsOn:[],outputAssetIds:[],attempts:[{id:'unknown-generation',status:'unknown',assetIds:[],contentReviews:[]}]}]};
 const q={runs:[own,historical],board:{loaded:true,activeId:'b',boards:{b:{}},nodes:[{id:'r_t',type:'imageGen',position:{x:0,y:0},data:{status:'done',results:['G:/local/old.png']}},{id:'new-node',type:'image',position:{x:10,y:0},data:{status:'done',src:'G:/local/new.png'}},{id:'old-node',type:'llmText',position:{x:20,y:0},data:{status:'idle',prompt:'原取消任务'}}],edges:[]},assets:[{id:'old',kind:'image',boardId:'b',nodeId:'r_t',path:'G:/local/old.png',size:100,agentRun:{runId:'r',taskId:'t',attemptId:'done',version:4,inputAssetIds:[]}},{id:'new',kind:'image',boardId:'b',nodeId:'new-node',path:'G:/local/new.png',size:100,source:'import'}],runTasks:{},directorActive:new Set(),flightNodes:new Set()};
 api.controllers.clear();api.locks.clear();api.bind(q);return{q,target:{runId:'r',taskId:'t',oldAssetId:'old',newAssetId:'new'}};
}
const tests=[];async function check(name,work){try{await work();tests.push({name,status:'PASS'});}catch(error){tests.push({name,status:'FAIL',error:String(error.stack||error)});}}
await check('实际Runtime允许与完整目标不相交的历史取消unknown，保留原记录',()=>{const{q,target}=fixture(),before=JSON.stringify(q);assert.doesNotThrow(()=>api.assertInputBoardIdle('r','b',target));assert.equal(JSON.stringify(q),before);});
await check('不传输出target的旧输入/参数合同仍全板拒绝unknown',()=>{fixture();assert.throws(()=>api.assertInputBoardIdle('r','b'),/未知|在途/);});
await check('历史取消unknown后来与目标接线相交时，同一实际守卫立即拒绝',()=>{const{q,target}=fixture();assert.doesNotThrow(()=>api.assertInputBoardIdle('r','b',target));q.board.edges.push({id:'late-edge',source:'old-node',target:'r_t'});assert.throws(()=>api.assertInputBoardIdle('r','b',target),/未知|在途/);});
await check('真正controller、手动任务、节点flight和导演操作仍全板阻断',()=>{for(const kind of ['controller','manual','flight','director']){const{q,target}=fixture();if(kind==='controller')api.controllers.set('history',new AbortController());if(kind==='manual')q.runTasks['old-node']={};if(kind==='flight')q.flightNodes.add('old-node');if(kind==='director')q.directorActive.add('history');assert.throws(()=>api.assertInputBoardIdle('r','b',target),/在途|排队|核对/);}});
await check('目标自身unknown和无关非取消unknown或submitted均不豁免',()=>{for(const kind of ['target','paused','submitted']){const{q,target}=fixture();if(kind==='target')q.runs[0].tasks[0].attempts[0].status='unknown';if(kind==='paused')q.runs[1].status='paused';if(kind==='submitted')q.runs[1].tasks[0].attempts[0].status='submitted';assert.throws(()=>api.assertInputBoardIdle('r','b',target),/未知|在途/);}});
await check('其他run已有未结束参数或采用事务仍全板阻断',()=>{const{q,target}=fixture();q.runs[1].seedUpdate={id:'pending-seed',phase:'prepared'};assert.throws(()=>api.assertInputBoardIdle('r','b',target),/未知|在途/);});
const result={scope:'真实Runtime assertInputBoardIdle AST＋真实纯事务守卫；私有controller/飞行任务端口隔离，非真实App',sourcePath,tests,pass:tests.filter(x=>x.status==='PASS').length,fail:tests.filter(x=>x.status==='FAIL').length,newModelCalls:0};await fs.writeFile(path.join(out,'result.json'),JSON.stringify(result,null,2));console.log(JSON.stringify({pass:result.pass,fail:result.fail}));if(result.fail)process.exitCode=1;
