// 提取真实生图 runner 函数，隔离所有生成、图库、预算与界面端口。
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const root = process.cwd(), req = createRequire(path.join(root, 'package.json'));
const ts = req('typescript'), { build } = createRequire(req.resolve('vite'))('esbuild');
const source = ts.createSourceFile('runner.ts', await fs.readFile('src/core/runner.ts', 'utf8'), ts.ScriptTarget.Latest, true);
const fn = source.statements.find(n => ts.isFunctionDeclaration(n) && n.name?.text === 'runImageGen');
assert(fn);
const prefix = `
import { isMockCard } from "./mockProviderPolicy";
const q=globalThis.__imageRunner;
const useBoard={getState:()=>({nodes:[{id:'node',data:q.data}],activeId:'board'})};
const collectUpstream=()=>({texts:[],images:[]}),isSizeDirective=()=>false,rawImagePrompt=()=> '测试',brandPrompt=(_,p)=>p,localizePrompt=async p=>p,resolveAtRefs=p=>p,creativityPhrase=()=>null;
const upd=(_,p)=>Object.assign(q.data,p),taskSignal=()=>undefined,resolveModelCard=()=>q.cards[0],budgetGate=()=>({}),estimateCost=()=>0;
const imageFamily=()=> 'gpt',resolveImageSize=()=>({size:'1024x1024'}),isAutoImageSize=()=>false,applySizeDirective=()=>({}),familyMaxCount=()=>10;
const requireImageCount=(_,n)=>n,useSettings={getState:()=>({settings:{customProtocols:[]}})};
const imageDims=async src=>q.actual??({w:Number(src.split('-')[1]),h:Number(src.split('-')[1])});
const pushError=(...v)=>q.errors.push(v),toast=()=>{},modelKey=(id,m)=>id+'::'+m,pushHistory=(_,h)=>q.history=h;
const usePromptHist={getState:()=>({record:()=>{}})},useUi={getState:()=>({addGallery:()=>{}})},useUsage={getState:()=>({record:()=>{}})};
const isTauri=false,assetUrl=s=>s,collectToLibrary=()=>[],maybeAutoSave=async()=>{},agentImageRequestAssetId=()=>{},isAbortError=()=>false,errMsg=e=>e.message;
async function runGenWithFallback(_,card,signal,run){let error;for(const c of q.cards){try{return{result:await run(c),card:c,usedFallback:c!==card}}catch(e){error=e}}throw error}
async function generateImage(c,r){const index=++q.calls;q.backgrounds.push(r.background);if(q.failPrimary&&c===q.cards[0])throw Error('主模型失败');r.onRequestSpec?.(q.spec??{requestedSize:index+'x'+index});await new Promise(resolve=>setTimeout(resolve,4-index));r.onTiming?.({prepareMs:index,requestMs:index*1000,bodyMs:index,attempts:1});return ['result-'+index,'result-'+index+'-b']}
`;
const built = await build({ stdin: { contents: prefix + '\n' + fn.getText(source), loader: 'ts', resolveDir: path.join(root, 'src/core') }, bundle: true, write: false, platform: 'node', format: 'cjs', plugins: [{ name: '隔离本地端口', setup(b) {
  b.onResolve({ filter: /(?:localGgufStore|codexRecovery|imageAlpha)$/ }, a => ({ path: a.path.split('/').at(-1), namespace: 'port' }));
  b.onLoad({ filter: /.*/, namespace: 'port' }, a => ({ loader: 'js', contents: a.path === 'imageAlpha' ? 'export const imageAlpha=async()=>({hasAlpha:false,transparentFraction:0});' : a.path === 'codexRecovery' ? 'export const captureCodexRecoveryScope=async()=>{throw Error("禁止Codex调用")};export const bindCodexAgentScope=x=>x;' : 'export const useLocalGguf={getState:()=>({getByName:()=>undefined})};' }));
} }] });
const q = globalThis.__imageRunner = {};
const module = { exports: {} };new Function('module', 'exports', 'require', built.outputFiles[0].text)(module, module.exports, req);
const card = (protocol = 'openai', model = 'gpt-image-2.5-sunburst') => ({ id: protocol, protocol, model, name: model, baseUrl: 'https://fixture.invalid', apiKey: '' });
function reset(data = {}, cards = [card()]) { Object.assign(q, { calls: 0, backgrounds: [], errors: [], history: null, failPrimary: false, spec:undefined, actual:undefined, cards, data: { status: 'idle', prompt: '测试', count: 1, results: [], ...data } }); }
let failed = 0;
async function test(name, run) { try { await run();console.log('PASS ' + name); } catch (e) { failed++;console.error('FAIL ' + name, e); } }
await test('并行结果保持本次请求规格/耗时，单次多图共用耗时；记录历史参数', async () => {
  reset({ background: 'transparent', parallel: 3 });await module.exports.runImageGen('node');
  assert.equal(q.data.status, 'done');assert.equal(q.calls, 3);assert.equal(q.data.results.length, 6);
  for (let i = 0; i < 3; i++) {
    const a = q.data.resultDiagnostics[i * 2], b = q.data.resultDiagnostics[i * 2 + 1];
    assert.equal(a.requestedSize, (i + 1) + 'x' + (i + 1));assert.equal(a.timing.requestMs, (i + 1) * 1000);assert.equal(a.timing, b.timing);assert(a.timing.postMs >= 0);assert(a.timing.totalMs >= a.timing.postMs);assert.deepEqual(a.alpha, { requested: true, transparentFraction: 0 });
    assert.deepEqual(a.actual,{w:i+1,h:i+1});assert.equal(a.notice,undefined,'匹配当前请求的返回尺寸不提示偏差');
  }
  assert.equal(q.history.params.background, 'transparent');assert.equal(q.history.params.resultDiagnostics, q.data.resultDiagnostics);assert.equal(q.errors.length, 0);
});
await test('备用模型不支持透明要求时拒绝，不静默丢字段或二次生成', async () => {
  reset({ background: 'transparent' }, [card(), card('gemini', 'gemini-image')]);q.failPrimary = true;await module.exports.runImageGen('node');
  assert.equal(q.calls, 1);assert.equal(q.data.status, 'error');assert.match(q.data.error, /透明背景/);assert.deepEqual(q.backgrounds, ['transparent']);
});
await test('不支持的主模型交给原回退机制，支持的备用模型收到透明参数', async () => {
  reset({ background: 'transparent' }, [card('codex', 'codex-image'), card()]);await module.exports.runImageGen('node');
  assert.equal(q.calls, 1);assert.equal(q.data.status, 'done');assert.deepEqual(q.backgrounds, ['transparent']);assert(q.data.fallbackModel);
});
await test('旧节点不新增 Alpha 要求；不透明结果不补跑', async () => {
  reset();await module.exports.runImageGen('node');assert.equal(q.calls, 1);assert.equal(q.data.status, 'done');assert.equal(q.data.resultDiagnostics[0].alpha, undefined);
  reset({ background: 'transparent' });await module.exports.runImageGen('node');assert.equal(q.calls, 1);assert.equal(q.data.status, 'done');assert.equal(q.data.resultDiagnostics[0].alpha.transparentFraction, 0);
});
await test('Grsai 真实尺寸反例经runner冻结选择/发送/像素及原因，每次仅一笔',async()=>{
  for(const actual of [{w:1024,h:1024},{w:1376,h:768}]) for(const fixed of [true,false]){
    reset({aspect:'16:9',resolution:'4K'});q.actual=actual;
    q.spec={requestedAspect:fixed?'1:1':'16:9',requestedResolution:fixed?'1K':'4K',requestSpecKnown:true,protocolId:'offline',protocolName:'Grsai 生图',...(fixed?{fixedParameters:['aspect','resolution']}:{})};
    await module.exports.runImageGen('node');assert.equal(q.data.status,'done');assert.equal(q.calls,1);assert.equal(q.errors.length,1);
    const d=q.data.resultDiagnostics[0];assert.equal(d.selectedAspect,'16:9');assert.equal(d.selectedResolution,'4K');assert.deepEqual(d.actual,actual);
    assert.match(d.notice,fixed?/实际发送 1:1 · 1K.*模板写死/:/已按 4K 请求.*低于所选档位/);
    const frozen=structuredClone(d);q.data.aspect='1:1';q.data.resolution='1K';assert.deepEqual(q.data.resultDiagnostics[0],frozen);
  }
});
delete globalThis.__imageRunner;
if (failed) process.exitCode = 1;
