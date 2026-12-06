// 真实计划器、持久记录、受控应用与布线实例化；只隔离模型、图片解码和画布宿主。
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
const require = createRequire(import.meta.url), ts = require('typescript');
const { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
// 只抽取真实纯尺寸守卫；不导入其像素解码和资源读取执行模块。
const pixelsFile = 'src/core/imagePixels.ts', pixelsAst = ts.createSourceFile(pixelsFile, readFileSync(pixelsFile, 'utf8'), ts.ScriptTarget.Latest, true);
const sizeGuard = pixelsAst.statements.find(n => ts.isFunctionDeclaration(n) && n.name?.text === 'checkImageSize');
assert.ok(sizeGuard, '使用真实纯尺寸校验声明');
const sizeGuardCode = ts.transpileModule(sizeGuard.getText(pixelsAst), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
const raw = { summary: '产品的三个广告方向', nodes: [], edges: [], branches: [] };
for (let i=1;i<=3;i++) {
  raw.nodes.push({ref:'p'+i,kind:'prompt',note:'提示词'+i,data:{text:'产品广告方向'+i}}, {ref:'g'+i,kind:'imageGen',note:'广告'+i,data:{prompt:'',count:1}});
  raw.edges.push({from:'source',to:'g'+i,port:'image'},{from:'p'+i,to:'g'+i,port:'text'});
  raw.branches.push({id:'b'+i,title:'方向'+i,promptRef:'p'+i,outputRef:'g'+i});
}
const source = {id:'source-node',type:'image',position:{x:0,y:0},selected:true,data:{src:'data:image/png;base64,private-image',status:'done'}};
const history=[];
const board={activeId:'a',boards:{a:{meta:{name:'产品画布'},nodes:[]},b:{meta:{name:'其他画布'},nodes:[]}},nodes:[structuredClone(source)],edges:[],
  insertFragment(nodes,edges){history.push({nodes:structuredClone(this.nodes),edges:structuredClone(this.edges)});this.nodes.push(...nodes);this.edges.push(...edges)},
};
const q={board,seq:0,raw,chats:[],card:{id:'provider',model:'image-v1',name:'测试',protocol:'openai',apiKey:'SECRET'},vision:true,dimHook:undefined};
globalThis.__canvasQA=q;
const storage=new Map();globalThis.localStorage={getItem:k=>storage.get(k)??null,setItem(k,v){if(q.failSave)throw Error('模拟磁盘失败');storage.set(k,v)}};
const mocks={
  boardStore:`export const useBoard={getState:()=>globalThis.__canvasQA.board}; export const defaultData=k=>k==='prompt'?{status:'idle',text:''}:{status:'idle',results:[],modelId:'old-model',picked:0};export const edgeClassFor=p=>p;export const NODE_INPUTS={};export const NODE_LABEL={};export const outPortType=k=>k==='prompt'?'text':'image';export const wouldCycle=()=>false;`,
  settingsStore:`export const resolveModelCard=()=>globalThis.__canvasQA.card;export const modelKey=(id,model)=>id+'::'+model;`,
  agentStore:`export const useAgent={getState:()=>({modelId:'chat',imageModelId:'image'})};`,
  utils:`export const isTauri=false;export const uid=()=>String(++globalThis.__canvasQA.seq);export const parseJsonLoose=JSON.parse;`,
  // 尺寸归一化是纯计算，接真实模块；型号/识图能力仍由原宿主控制。
  modelMeta:`export {normalizeGptImageSize} from ${JSON.stringify(resolve('src/core/modelMeta.ts').replaceAll('\\','/'))};export const chatCaps=()=>({vision:globalThis.__canvasQA.vision});export const imageFamily=()=>"gpt";`,
  imageInfo:`export async function imageDims(){const q=globalThis.__canvasQA;if(q.dimHook)await q.dimHook();return q.missing?null:{w:1024,h:1024}}`,
  // 标题只读配字元数据；图片字节与像素执行超出本组范围，调用即拒绝。
  assetFiles:`export const fetchBytes=()=>{throw Error('画布规划宿主不得读取图片文件或访问网络')};`,
  imagePixels:`${sizeGuardCode}const stop=()=>{throw Error('画布规划宿主不得解码、栅格化或编码像素')};export const rasterizeImageBytes=stop,imageCanvas=stop,canvasPng=stop,loadImage=stop;`,
  llm:`export async function chatStream(card,msgs,opts){const q=globalThis.__canvasQA;q.chats.push({msgs,opts});if(q.chatHook)await q.chatHook();return {text:JSON.stringify(q.raw)}}export const chatOnce=()=>{throw Error('不应调用旧规划器')};`,
};
const dir=await mkdtemp(join(tmpdir(),'momo-canvas-runtime-'));
try {
  const built=await build({stdin:{contents:`export * from './src/core/canvasTask/runtime';export * from './src/core/canvasTask/store';export * from './src/core/canvasTask/context';`,resolveDir:resolve('.')},bundle:true,platform:'node',format:'cjs',write:false,plugins:[{name:'宿主边界',setup(b){b.onResolve({filter:/.*/},a=>{const key=a.path.split('/').at(-1);return Object.hasOwn(mocks,key)?{path:key,namespace:'mock'}:undefined});b.onLoad({filter:/.*/,namespace:'mock'},a=>({contents:mocks[a.path],loader:'js',resolveDir:a.path==='modelMeta'?resolve('.'):undefined}));}}]});
  const file=join(dir,'runtime.cjs');await writeFile(file,built.outputFiles[0].contents);
  let api=require(file);
  const preview=await api.proposeCanvasPlan('三个广告方案，16:9，2K','a',['source-node']);
  assert.equal(board.nodes.length,1,'预览不可落图');assert.equal(history.length,0);
  assert.equal(q.chats.length,1);assert.deepEqual(q.chats[0].msgs[0].images,[source.data.src]);
  assert.ok(!q.chats[0].msgs[0].text.includes('private-image'),'文字上下文不复制图像编码');
  const disk=storage.get('momo:canvas-task-plans.json:v1');assert.ok(!disk.includes('private-image'));assert.ok(!disk.includes('SECRET'));
  assert.equal(preview.aspect,'16:9');assert.equal(preview.resolution,'2K');
  const a=api.applyCanvasPlan(preview.taskId),b=api.applyCanvasPlan(preview.taskId);assert.equal(a,b,'双击合并同一应用尝试');await Promise.all([a,b]);
  assert.equal(history.length,1,'计划只产生一次撤销快照');assert.equal(board.nodes.length,7);assert.equal(board.edges.length,6);
  assert.equal(board.nodes.filter(n=>n.type==='image').length,1,'引用产品原图，不创建空白素材节点');
  const generated=board.nodes.filter(n=>n.type==='imageGen');assert.equal(generated.length,3);assert.ok(generated.every(n=>n.data.modelId==='provider::image-v1'&&n.data.aspect==='16:9'&&n.data.resolution==='2K'));
  assert.equal(board.edges.filter(e=>e.source==='source-node').length,3);assert.equal(q.chats.length,1,'应用不可请求模型');
  await api.applyCanvasPlan(preview.taskId);assert.equal(history.length,1);
  delete require.cache[file];api=require(file);await api.loadCanvasPlans();await api.applyCanvasPlan(preview.taskId);assert.equal(history.length,1,'重载记录后不可重复落图');
  Object.assign(board,history[0]);await api.applyCanvasPlan(preview.taskId);assert.equal(board.nodes.length,1,'撤销后不可自动重建');
  let p=await api.proposeCanvasPlan('三个方案','a',['source-node']);
  board.activeId='b';await assert.rejects(api.applyCanvasPlan(p.taskId),/画布/);assert.equal(history.length,1);board.activeId='a';
  board.nodes[0].data.src='changed.png';await assert.rejects(api.applyCanvasPlan(p.taskId),/变化/);board.nodes[0]=structuredClone(source);
  board.nodes[0].position={x:100,y:300};await api.applyCanvasPlan(p.taskId);assert.equal(history.length,2,'仅移动不阻止应用');
  Object.assign(board,{nodes:[structuredClone(source)],edges:[]});
  p=await api.proposeCanvasPlan('三个方案','a',['source-node']);
  q.dimHook=()=>{board.activeId='b'};await assert.rejects(api.applyCanvasPlan(p.taskId),/画布/);assert.equal(history.length,2);q.dimHook=undefined;board.activeId='a';
  const oldCard=q.card;q.card={...oldCard,model:'fallback'};await assert.rejects(api.applyCanvasPlan(p.taskId),/模型/);q.card=oldCard;
  const warn=console.warn;const warnings=[];console.warn=(...args)=>warnings.push(args);
  try { q.failSave=true;await assert.rejects(api.applyCanvasPlan(p.taskId),/磁盘/);assert.equal(history.length,2,'无法落盘时不能落图');assert.equal(warnings.length,1); }
  finally { q.failSave=false;console.warn=warn; }
  await api.cancelCanvasPlan(p.taskId);await assert.rejects(api.applyCanvasPlan(p.taskId),/取消/);
  q.vision=false;const calls=q.chats.length;await assert.rejects(api.proposeCanvasPlan('三个方案','a',['source-node']),/视觉/);assert.equal(q.chats.length,calls);q.vision=true;
  q.missing=true;await assert.rejects(api.proposeCanvasPlan('三个方案','a',['source-node']),/读取/);q.missing=false;
  p=await api.proposeCanvasPlan('三个方案','a',['source-node']);const revised=await api.proposeCanvasPlan('换成极简','a',[],undefined,p.taskId);assert.equal(revised.taskId,p.taskId);assert.equal(revised.planRevision,2);
  await api.changeCanvasPlans(records=>records.map(r=>r.taskId===p.taskId?{...r,status:'applying'}:r));
  delete require.cache[file];api=require(file);await api.loadCanvasPlans();await assert.rejects(api.applyCanvasPlan(p.taskId),/待核对/);assert.equal(history.length,2);
  const abort=new AbortController();q.chatHook=()=>abort.abort();await assert.rejects(api.proposeCanvasPlan('三个方案','a',['source-node'],abort.signal));q.chatHook=undefined;
  console.log('通过：真实视觉引用、无密钥/媒体落盘、预览零落图、一次撤销、双击/重启/撤销防重、切画布/换图/模型变更检查、落盘失败阻断、取消、修订、未知状态保护。');
} finally { delete globalThis.__canvasQA;await rm(dir,{recursive:true,force:true}); }
