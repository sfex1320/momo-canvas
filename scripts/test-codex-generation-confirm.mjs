/** U2：真实生成入口 + 真实预算闸；隔离模型、原生对话与像素 IO。 */
import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
assert.equal(existsSync('src/core/elementFlat.ts'),false,'P2删除无调用方的旧平面拆件执行器');
const splitSource=readFileSync('src/core/elementSplit.ts','utf8');
assert.doesNotMatch(splitSource,/export async function (splitElementsToCanvas|analyzeElements)/,'旧拆件入口不再保留');
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const t=globalThis.__u2Confirm={protocol:'codex',desktop:false,confirm:0,ask:0,started:0,generated:0,source:'source',model:'gpt-image-2.5',budget:{confirmOverCost:0.01}};
globalThis.window={confirm(){t.confirm++;return false;}};
const mocks={
 'stores/boardStore':`export const useBoard={getState:()=>({activeId:'b',nodes:[{id:'s',type:'image',position:{x:0,y:0},data:{src:globalThis.__u2Confirm.source}}],boards:{},updateData(){},addNode(){return 'out';}}),subscribe:()=>()=>{}};`,
 'stores/settingsStore':`export const resolveModelCard=()=>({id:'qa',name:'隔离模型',model:globalThis.__u2Confirm.model,protocol:globalThis.__u2Confirm.protocol});export const useSettings={getState:()=>({settings:{budget:globalThis.__u2Confirm.budget}})};`,
 'stores/localGgufStore':`export const useLocalGguf={getState:()=>({getByName:()=>undefined})};`,
 'stores/usageStore':`export const useUsage={getState:()=>({todayCost:()=>0,record(){}})};`,
 'stores/uiStore':`export const pushError=()=>{};export const toast=()=>{};`,
 'stores/assetStore':`export const useAssets={getState:()=>({collect:async()=>({id:'asset'})})};`,
 'nodeEdit':`export const nodeMainImage=n=>n?.data.src;`,
 'imageGeneration':`export const generateImage=async()=>{globalThis.__u2Confirm.generated++;throw Error('隔离停止');};`,
 'maskCanvas':`export const loadImg=async()=>{throw Error('隔离停止');};export const cropByRect=()=>{};export const chromaKey=()=>{};`,
 'imageInfo':`export const imageDims=async()=>{throw Error('隔离停止');};`,
 'pngDpi':`export const pngDataUrlWithDpi=()=>{};`,
 'layering':`export const completeBackgroundToDataUrl=()=>{};export const composePositionedLayers=()=>{};`,
 'stitchCanvas':`export const stackLayers=()=>{};`,
 'services/llm':`export const chatStream=()=>{};`,
 'runControl':"export const taskSignal=()=>undefined;export const markRunViewed=()=>{};export const isRunTaskError=()=>false;export const configureRunTaskNotifications=()=>{};export const trackRunCommand=async(kind,details,command)=>command();export const beginTask=()=>{globalThis.__u2Confirm.started++;return new AbortController().signal;};export const updateTask=()=>{};export const endTask=()=>{};export const acquireSlot=async()=>()=>{};export const abortNode=()=>{};export const isAbortError=()=>false;",
 'pricing':`export const estimateCost=()=>1;`,
 'utils':`export const isTauri=globalThis.__u2Confirm.desktop;export const errMsg=String;export const uid=()=> 'u2';export const parseJsonLoose=JSON.parse;export const dataUrlToBytes=()=>{};`,
 '@tauri-apps/plugin-dialog':`export const ask=async()=>{globalThis.__u2Confirm.ask++;return false;};`,
};
const bundle=await build({stdin:{contents:'export * from "./src/core/planarSheet";export * from "./src/core/capability/budget";',resolveDir:process.cwd()},bundle:true,write:false,platform:'node',format:'cjs',plugins:[{name:'isolated-io',setup(b){b.onResolve({filter:/.*/},a=>{const key=Object.keys(mocks).find(k=>a.path===k||a.path.endsWith('/'+k));return key?{path:key,namespace:'mock'}:undefined;});b.onLoad({filter:/.*/,namespace:'mock'},a=>({contents:mocks[a.path],loader:'js'}));}}]});
const checks=[];
for(const desktop of [false,true]){
 t.desktop=desktop;const m={exports:{}};new Function('module','exports','require',bundle.outputFiles[0].text)(m,m.exports,require);const api=m.exports;
 for(const protocol of ['codex','openai']){
  Object.assign(t,{protocol,confirm:0,ask:0,started:0,generated:0});
  const quote=api.quotePlanarSheet('s','原提示词',undefined,3000,2160);
  assert.equal(quote.needsConfirmation,protocol!=='codex');assert.equal(t.started,0);
  assert.deepEqual([quote.width,quote.height],[3008,2160]);
  await assert.rejects(api.generatePlanarSheet('s','原提示词',undefined,3000,2160),/报价|确认/);
  assert.equal(t.generated,0);
  await assert.rejects(api.generatePlanarSheet('s','原提示词',undefined,3000,2160,quote),/隔离停止/);
  assert.equal(t.confirm+t.ask,0);assert.equal(t.generated,1);assert.equal(t.started,1);
  await assert.rejects(api.generatePlanarSheet('s','原提示词',undefined,3000,2160,quote),/报价|确认/);
  checks.push({protocol,desktop,calls:t.confirm+t.ask,started:t.started});
  console.log(`通过：${desktop?'桌面':'浏览器'} ${protocol} 报价与执行均不调用系统弹窗，报价仅可消费一次`);
  for(const change of ['prompt','width','height','model','source','options']){
    const q=api.quotePlanarSheet('s','原提示词',undefined,3000,2160);t.generated=0;
    if(change==='source')t.source='changed';if(change==='model')t.model='gpt-image-2.5-sunburst';
    await assert.rejects(api.generatePlanarSheet('s',change==='prompt'?'新提示词':'原提示词',undefined,change==='width'?3001:3000,change==='height'?2161:2160,q,'s',change==='options'?{resolution:'4K'}:{}),/报价|确认/);
    assert.equal(t.generated,0);t.source='source';t.model='gpt-image-2.5';
  }
  console.log(`通过：${protocol} 提示词、原始宽高、模型、源图、档位变化均使旧报价失效`);
 }
 t.protocol='codex';assert.deepEqual(api.budgetGate(1,'生成',{billing:'subscription'}),{});
 assert.match(api.budgetGate(1).confirm,/是否继续/,'付费路由超过阈值仍须确认');
}
console.table(checks);
// 报价后预算也可能变化：付费执行前重验，订阅路径仍沿用原预算语义。
t.protocol='openai';t.budget={};
const m={exports:{}};new Function('module','exports','require',bundle.outputFiles[0].text)(m,m.exports,require);const api=m.exports;
const quote=api.quotePlanarSheet('s','原提示词',undefined,3000,2160);t.generated=0;
await assert.rejects(api.generatePlanarSheet('s','原提示词',undefined,3000,2160,{...quote}),/报价|确认/);assert.equal(t.generated,0);
t.budget={perRunCap:0.1};await assert.rejects(api.generatePlanarSheet('s','原提示词',undefined,3000,2160,quote),/生成平面总稿.*超过单次上限/);assert.equal(t.generated,0);
console.log('通过：伪造报价与报价后收紧预算均阻止执行，任务名使用生成平面总稿');
console.log('PASS 面板确认授权、Codex 直接运行与真实付费预算阈值保持；9 项通过');
