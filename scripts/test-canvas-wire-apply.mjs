// 使用真实 boardStore 与 applyWirePlan 验证单步撤销及共享防环规则；持久化和其他工位隔离。
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
const require=createRequire(import.meta.url);
const {build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const dir=await mkdtemp(join(tmpdir(),'momo-wire-apply-'));
const mocks={
  persist:'export const saveJSON=async()=>{};export const loadJSON=async()=>null;export const loadJSONChecked=async()=>({ok:true,value:null});',
  blobStore:'export const externalizeBoards=async x=>x;export const hydrateBoards=async x=>x;export const gcBlobs=async()=>{};',
  uiStore:'export const useUi={getState:()=>({})};',
  genPrefStore:'export const genPrefFor=()=>({});export const useGenPref={getState:()=>({remember(){}})};',
  directorStore:'export const useDirector={getState:()=>({archived:[],projects:[]})};',
  utils:'let seq=0;export const uid=()=>String(++seq);export const parseJsonLoose=JSON.parse;',
  settingsStore:'export const resolveModelCard=()=>({});',
  modelMeta:'export const chatCaps=()=>({vision:true});',
  llm:'export const chatStream=()=>{throw Error("不应调用模型")};export const chatOnce=chatStream;',
};
try {
  const result=await build({stdin:{contents:`export {applyWirePlan} from './src/core/aiWire';export {useBoard} from './src/core/stores/boardStore';`,resolveDir:resolve('.')},bundle:true,platform:'node',format:'cjs',write:false,plugins:[{name:'隔离存储和其他工位',setup(b){b.onResolve({filter:/.*/},a=>{const key=a.path.split('/').at(-1);return Object.hasOwn(mocks,key)?{path:key,namespace:'mock'}:undefined});b.onLoad({filter:/.*/,namespace:'mock'},a=>({contents:mocks[a.path],loader:'js'}));}}]});
  const file=join(dir,'wire.cjs');await writeFile(file,result.outputFiles[0].contents);const {applyWirePlan,useBoard}=require(file);
  const source={id:'product',type:'image',position:{x:50,y:70},data:{src:'product.png',status:'done'}};
  useBoard.setState({activeId:'a',boards:{a:{meta:{id:'a',name:'测试',updatedAt:0},nodes:[source],edges:[]}},nodes:[source],edges:[]});
  const plan={summary:'三方案',nodes:[],edges:[]},nodeIds={};
  for(let i=1;i<=3;i++){
    plan.nodes.push({ref:'p'+i,kind:'prompt',note:'提示'+i,data:{text:'广告'+i}},{ref:'g'+i,kind:'imageGen',note:'生成'+i,data:{modelId:'p::image',prompt:'',count:1}});
    plan.edges.push({from:'p'+i,to:'g'+i,port:'text'},{from:'source',to:'g'+i,port:'image'});nodeIds['p'+i]='prompt'+i;nodeIds['g'+i]='gen'+i;
  }
  const options={boardId:'a',existingRefs:{source:'product'},nodeIds};
  const map=applyWirePlan(plan,{x:500,y:70},options);
  assert.equal(map.g2,'gen2');assert.equal(map.source,'product');assert.equal(useBoard.getState().nodes.length,7);assert.equal(useBoard.getState().edges.length,6);
  assert.deepEqual(useBoard.getState().nodes.find(n=>n.id==='product').position,{x:50,y:70});
  assert.throws(()=>applyWirePlan(plan,{x:500,y:70},options),/重复|存在/);
  useBoard.getState().undo();assert.deepEqual(useBoard.getState().nodes.map(n=>n.id),['product']);assert.equal(useBoard.getState().edges.length,0);
  useBoard.getState().redo();assert.equal(useBoard.getState().nodes.length,7);assert.equal(useBoard.getState().edges.length,6);
  useBoard.getState().undo();
  const cycle={summary:'坏计划',nodes:[{ref:'x',kind:'prompt',note:'测试',data:{text:'x'}}],edges:[{from:'source',to:'x',port:'image'},{from:'x',to:'source',port:'text'}]};
  assert.throws(()=>applyWirePlan(cycle,{x:500,y:70},{boardId:'a',existingRefs:{source:'product'},nodeIds:{x:'x'}}),/循环/);
  assert.equal(useBoard.getState().nodes.length,1);
  console.log('通过：真实 boardStore 一次撤销/重做整套六节点六边，保留原图位置，复用真实防环，坏计划零写入。');
} finally { await rm(dir,{recursive:true,force:true}); }
