// 真实设计来源工具与领取守卫；只隔离原生字体、图库和状态端口，不读用户数据或请求模型。
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { agentEvidenceDir } from './qa/agent-test-support.mjs';

const require = createRequire(import.meta.url), { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const out = resolve(process.argv[2] ?? agentEvidenceDir('design-context-dataurl'));
await mkdir(out, { recursive: true });
const q = {};
globalThis.__designContextDataUrlQA = q;
const ports = {
  '../stores/agentStore': 'export const useAgent={getState:()=>globalThis.__designContextDataUrlQA.agent};',
  '../stores/boardStore': 'export const useBoard={getState:()=>globalThis.__designContextDataUrlQA.board};',
  '../stores/assetStore': 'export const useAssets={getState:()=>globalThis.__designContextDataUrlQA.assets};',
  '../services/posterLocal': 'export const posterFonts=async()=>[{postScriptName:"MicrosoftYaHei",family:"Microsoft YaHei",label:"微软雅黑"}];',
  '../services/assetFiles': 'export const assetUrl=s=>"asset:"+s;',
  '../utils': `export {hashDataUrl} from ${JSON.stringify(resolve('src/core/utils.ts'))};export const isTauri=true;export const uid=()=>"context_"+(++globalThis.__designContextDataUrlQA.nonce);`,
  './store': 'export const getAgentRun=()=>{throw Error("本测试不读取任务持久层")};',
  './designDelivery': 'export const renderAgentDesignDeliveries=()=>{throw Error("本测试不运行设计交付")};',
};
const bundled = await build({ logLimit: 0, loader: { '.md': 'text' }, stdin: {
  contents: 'export * from "./src/core/agentRuntime/conversationDesign";export {hashDataUrl} from "./src/core/utils";', resolveDir: process.cwd(), loader: 'ts',
}, bundle: true, platform: 'node', format: 'cjs', write: false, plugins: [{ name: '隔离原生IO，保留真实内容匹配与语义守卫', setup(b) {
  b.onResolve({ filter: /.*/ }, a => a.importer.endsWith('conversationDesign.ts') && Object.hasOwn(ports, a.path) ? { path: a.path, namespace: 'qa' } : undefined);
  b.onLoad({ filter: /.*/, namespace: 'qa' }, a => ({ contents: ports[a.path], loader: 'js', resolveDir: process.cwd() }));
} }] });
const moduleFile = join(out, 'actual-design-context.cjs');
await writeFile(moduleFile, bundled.outputFiles[0].contents);
const design = require(moduleFile);

// 自包含的16×16 PNG；内容匹配使用生产 hashDataUrl，不复制其算法到桩里。
function pngDataUrl(rgb) {
  const chunk = (name, data) => {
    const type = Buffer.from(name), payload = Buffer.concat([type, data]);
    let crc = 0xffffffff;
    for (const byte of payload) { crc ^= byte; for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0); }
    const result = Buffer.alloc(data.length + 12);
    result.writeUInt32BE(data.length); payload.copy(result, 4); result.writeUInt32BE((crc ^ 0xffffffff) >>> 0, result.length - 4);
    return result;
  };
  const header = Buffer.alloc(13); header.writeUInt32BE(16); header.writeUInt32BE(16, 4); header[8] = 8; header[9] = 2;
  const row = Buffer.from([0, ...Array.from({ length: 16 }, () => rgb).flat()]);
  const bytes = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', deflateSync(Buffer.concat(Array(16).fill(row)))), chunk('IEND', Buffer.alloc(0))]);
  return 'data:image/png;base64,' + bytes.toString('base64');
}
const logoSrc = pngDataUrl([20, 80, 160]), photoSrc = pngDataUrl([210, 160, 40]), otherSrc = pngDataUrl([170, 30, 90]);
const node = (id, src, selected = false) => ({ id, type: 'image', selected, position: { x: 0, y: 0 }, data: { status: 'done', src } });
const asset = (id, src, extra = {}) => ({ id, kind: 'image', name: id, path: `G:/fixture/${id}.png`, mime: 'image/png', size: 256, source: 'canvas', boardId: 'original-board', nodeId: 'original-' + id, createdAt: 10, contentHash: design.hashDataUrl(src), ...extra });
function reset() {
  Object.keys(q).forEach(key => delete q[key]); q.nonce = 0;
  q.board = { loaded: true, activeId: 'board', nodes: [node('dragged-logo', logoSrc), node('dragged-photo', photoSrc)], edges: [] };
  q.agent = { running: true, conversationId: 'chat', messages: [{ id: 'user', role: 'user', text: '请用 Logo 和办公主图设计四个比例，文案：Momo 智能画布' }, { id: 'assistant', role: 'assistant', text: '' }] };
  q.assets = { loaded: true, items: [asset('logo', logoSrc), asset('photo', photoSrc)], init: async () => {} };
  q.controller = new AbortController();
}
const turn = () => ({ messageId: 'assistant', goal: q.agent.messages[0].text, signal: q.controller.signal });
const read = () => design.agentConversationDesignContextTool.run({}, { channel: 'assistant', boardId: 'board', signal: q.controller.signal });
const ids = data => data.assets.map(a => a.id);
const request = data => ({ contextHandle: data.contextHandle, input: {
  requiredCopy: [{ id: 'brand', text: 'Momo 智能画布', minFontSizePx: 24 }], sourceAssetIds: [{ id: 'logo', role: 'logo' }, { id: 'photo', role: 'image' }],
  variants: [{ id: 'wide3', width: 1800, height: 600, safePx: 30, bleedPx: 0 }, { id: 'wide16', width: 1600, height: 900, safePx: 45, bleedPx: 0 }, { id: 'portrait3', width: 1000, height: 1500, safePx: 50, bleedPx: 0 }, { id: 'portrait5', width: 800, height: 2000, safePx: 40, bleedPx: 0 }],
  fontPostScriptNames: ['MicrosoftYaHei'], fixture: false,
} });
const checks = [];
async function check(name, fn) {
  try { await fn(); checks.push({ name, passed: true }); console.log('PASS ' + name); }
  catch (error) { checks.push({ name, passed: false, error: error.message }); console.error('FAIL ' + name + ': ' + error.message); }
}

await check('跨画布图库图片拖成两个未选中 dataURL 节点后，清单含原素材 ID 且只读', async () => {
  reset(); const before = JSON.stringify([q.board, q.assets.items]); const { data, text } = await read();
  assert.deepEqual(ids(data), ['logo', 'photo']); assert.equal(JSON.stringify([q.board, q.assets.items]), before);
  assert.equal(data.fonts[0].postScriptName, 'MicrosoftYaHei'); assert.ok(!text.includes('G:/') && !text.includes('data:image'));
  assert.deepEqual(design.claimAgentConversationDesign(request(data), turn()).input.sourceAssetIds, [{ id: 'logo', role: 'logo' }, { id: 'photo', role: 'image' }]);
});
await check('同内容优先当前画布记录，较新的外画布副本不会替换它', async () => {
  reset(); q.assets.items = [asset('newer-foreign', logoSrc, { createdAt: 100 }), asset('logo', logoSrc, { boardId: 'board', createdAt: 1 }), q.assets.items[1]];
  assert.deepEqual(ids((await read()).data), ['logo', 'photo']);
});
await check('同内容优先节点直接引用记录：原路径、asset URL 与 nodeId 均生效', async () => {
  for (const match of ['path', 'url', 'nodeId']) {
    reset(); q.assets.items.unshift(asset('newer-foreign', logoSrc, { createdAt: 100 }));
    const logo = q.assets.items.find(a => a.id === 'logo');
    if (match === 'nodeId') logo.nodeId = 'direct';
    q.board.nodes.push(node('direct', match === 'path' ? logo.path : match === 'url' ? 'asset:' + logo.path : ''));
    assert.deepEqual(ids((await read()).data), ['logo', 'photo'], match);
  }
});
await check('同优先级按创建时间取最新，图库数组先后不影响代表记录', async () => {
  for (const reversed of [false, true]) {
    reset(); const duplicates = [asset('old-logo', logoSrc, { createdAt: 1 }), asset('logo', logoSrc, { createdAt: 100 })];
    q.assets.items = [...(reversed ? duplicates.reverse() : duplicates), q.assets.items[1]];
    assert.deepEqual(ids((await read()).data), ['logo', 'photo']);
  }
});
await check('当前画布与直接引用同属优先级，仍按最新选择', async () => {
  reset(); const original = q.assets.items[0]; q.board.nodes.push(node('direct', original.path));
  q.assets.items.unshift(asset('current-logo', logoSrc, { boardId: 'board', createdAt: 100 }));
  assert.deepEqual(ids((await read()).data), ['current-logo', 'photo']);
});
await check('不同内容、已删除、非图片和非 PNG 素材均不进入清单或抢占代表', async () => {
  reset(); q.assets.items.unshift(asset('unrelated', otherSrc), asset('deleted', logoSrc, { deletedAt: 1, boardId: 'board', createdAt: 100 }), asset('video', logoSrc, { kind: 'video', boardId: 'board' }), asset('jpeg', logoSrc, { path: 'G:/fixture/jpeg.jpg', boardId: 'board' }));
  assert.deepEqual(ids((await read()).data), ['logo', 'photo']);
});
await check('非图片节点中的 dataURL 不被当成图片来源', async () => {
  reset(); q.board.nodes.push({ ...node('text', otherSrc), type: 'prompt' }); q.assets.items.push(asset('unrelated', otherSrc));
  assert.deepEqual(ids((await read()).data), ['logo', 'photo']);
});
await check('旧资产无内容哈希时，路径、asset URL、节点 ID 和所属画布匹配保持可用', async () => {
  reset(); q.assets.items = ['path', 'url', 'node-id', 'board-owned'].map(id => asset(id, otherSrc, { contentHash: undefined, ...(id === 'board-owned' ? { boardId: 'board' } : {}) }));
  q.assets.items[2].nodeId = 'old-node';
  q.board.nodes = [node('path-node', q.assets.items[0].path), node('url-node', 'asset:' + q.assets.items[1].path), node('old-node', '')];
  assert.deepEqual(ids((await read()).data), ['path', 'url', 'node-id', 'board-owned']);
});
await check('先按内容去重再限制40项，不让重复记录挤掉不同素材', async () => {
  reset(); q.assets.items = [...Array.from({ length: 45 }, (_, i) => asset('logo-' + i, logoSrc, { createdAt: i })), ...Array.from({ length: 44 }, (_, i) => asset('unique-' + i, photoSrc, { boardId: 'board', contentHash: 'distinct-' + i }))];
  const list = ids((await read()).data); assert.equal(list.length, 40); assert.equal(new Set(list).size, 40);
  assert.equal(list[0], 'logo-44'); assert.equal(list[1], 'unique-0'); assert.equal(list[39], 'unique-38');
});
await check('未选中来源换图或删除后，领取旧设计清单被拒绝', async () => {
  for (const mutate of [() => { q.board.nodes[0].data.src = otherSrc; }, () => { q.board.nodes.shift(); }]) {
    reset(); const { data } = await read(); assert.deepEqual(ids(data), ['logo', 'photo']); mutate();
    assert.throws(() => design.claimAgentConversationDesign(request(data), turn()), /素材.*变化|来源.*变化/);
  }
});
await check('领取后的未选中来源换图，继续操作的守卫仍拒绝', async () => {
  reset(); const { data } = await read(), claimed = design.claimAgentConversationDesign(request(data), turn()); claimed.check();
  q.board.nodes[1].data.src = otherSrc; assert.throws(() => claimed.check(), /素材.*变化|来源.*变化/);
});
await check('图库 sourceStamp、选区、选中文字、画布、对话及取消守卫保持生效', async () => {
  for (const mutate of [() => { q.assets.items[0].path = 'G:/fixture/changed.png'; }, () => { q.board.nodes[0].selected = false; }, () => { q.board.nodes[0].data.text = '新文案'; }, () => { q.board.activeId = 'other'; }, () => { q.agent.conversationId = 'other'; }, () => q.controller.abort()]) {
    reset(); q.board.nodes[0].selected = true; const { data } = await read(); mutate();
    assert.throws(() => design.claimAgentConversationDesign(request(data), turn()));
  }
});
await check('未选入设计的其他内联图片变化不阻止已选来源领取，句柄仍只可领取一次', async () => {
  reset(); q.board.nodes.push(node('unrelated-node', otherSrc)); q.assets.items.push(asset('unrelated', otherSrc));
  const { data } = await read(); q.board.nodes[2].data.src = logoSrc;
  const claimed = design.claimAgentConversationDesign(request(data), turn()); claimed.check();
  assert.throws(() => design.claimAgentConversationDesign(request(data), turn()), /句柄/);
});
// 使用本地Canvas像素宿主，验证生产渲染与PSD导出，不能靠源码字符串猜名称。
await check('新设计图层使用普通名称，多个同角色编号；PSD沿用名称并保留来源校验',async()=>{
 const runtime=process.env.MOMO_QA_NODE_MODULES??'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules';
 const {createCanvas,loadImage,ImageData}=require(join(runtime,'@napi-rs/canvas'));
 const {initializeCanvas,readPsd}=require('ag-psd');initializeCanvas(createCanvas,(w,h)=>new ImageData(w,h));
 const previousDocument=globalThis.document;
 globalThis.document={createElement:tag=>{assert.equal(tag,'canvas');return createCanvas(1,1);},fonts:{load:async()=>[]}};
 try{
  const rendered=await build({logLimit:0,stdin:{contents:'export {renderOriginalPosterVariant} from "./src/core/poster/originalPoster";export {buildPosterPsd} from "./src/core/poster/export";',resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'cjs',write:false,external:['ag-psd'],plugins:[{name:'仅隔离默认图片加载接口，保留渲染与导出',setup(b){b.onResolve({filter:/maskCanvas$/},()=>({path:'maskCanvas',namespace:'image-port'}));b.onLoad({filter:/.*/,namespace:'image-port'},()=>({contents:'export const loadImg=()=>{throw Error("测试必须使用显式像素宿主")};',loader:'js'}));}}]});
  const file=join(out,'actual-poster-layers.cjs');await writeFile(file,rendered.outputFiles[0].contents);const poster=require(file);
  const font={postScriptName:'ArialMT',family:'Arial',label:'Arial'},renderer={createCanvas,loadImage,hasFont:name=>name===font.postScriptName};
  const assets=[];
  for(const [id,color]of [['source-logo-a','#2050a0'],['source-image-a','#d19020'],['source-logo-b','#209060'],['source-image-b','#b03060']]){
   const c=createCanvas(16,16);c.getContext('2d').fillStyle=color;c.getContext('2d').fillRect(0,0,16,16);
   const bytes=new Uint8Array(c.toBuffer('image/png')),sha256=Buffer.from(await crypto.subtle.digest('SHA-256',bytes)).toString('hex');assets.push({id,bytes,sha256,width:16,height:16});
  }
  for(const count of [2,4]){
   const selected=assets.slice(0,count),sourceAssets=selected.map(a=>({id:a.id,role:a.id.includes('logo')?'logo':'image',sha256:a.sha256}));
   const contract={schemaVersion:1,fixture:false,requiredCopy:[{id:'headline',text:'DESIGN',minFontSizePx:8}],sourceAssets,variants:[{id:'wide',width:320,height:160,safePx:8,bleedPx:0}]};
   const spec={...structuredClone(contract),variants:contract.variants.map(v=>({...v,elements:[{id:'background',type:'background',color:'#ffffff'},...selected.map((a,i)=>({id:'visual-'+i,type:'image',assetId:a.id,fit:'contain',x:12+i*44,y:12,width:32,height:32})),{id:'headline',type:'text',copyId:'headline',fontPostScriptName:font.postScriptName,fontSizePx:16,minFontSizePx:8,lineHeightPx:20,color:'#101010',x:12,y:80,width:290,height:32}]}))};
   const original=JSON.stringify(spec),input={spec,contract,variantId:'wide',identity:{boardId:'board',nodeId:'source',jobId:'layer-name-'+count},assets:selected,fonts:[font],renderer,signal:new AbortController().signal,assertCurrent:()=>{},loadFont:async()=>[]};
   const result=await poster.renderOriginalPosterVariant(input),visuals=result.job.layers.filter(l=>l.role!=='background'&&!l.textId),names=count===2?['Logo','主图']:['Logo','主图','Logo 2','主图 2'];
   assert.deepEqual(visuals.map(l=>l.name),names);assert.equal(JSON.stringify(spec),original,'渲染不能改写资产ID或原合同');
   for(const [i,layer]of visuals.entries()){assert.equal(layer.id,'visual-'+i);assert.equal(layer.sourceHash,selected[i].sha256);assert(!selected.some(a=>layer.name.includes(a.id)),'显示名不能包含素材ID');}
   const psd=readPsd(await poster.buildPosterPsd(result.job,result.png,72,renderer),{skipLayerImageData:true,skipCompositeImageData:true,skipThumbnail:true});
   assert.deepEqual(psd.children.filter(l=>l.name!=='声明式背景'&&l.name!=='DESIGN').map(l=>l.name),names,'PSD应沿用生产图层名称');
  }
 }finally{if(previousDocument===undefined)delete globalThis.document;else globalThis.document=previousDocument;}
});
await writeFile(join(out, 'result.json'), JSON.stringify({ checks, scope: '真实内容匹配、去重和领取守卫；原生IO隔离，不运行应用、不发真实模型请求', passed: checks.filter(c => c.passed).length, failed: checks.filter(c => !c.passed).length }, null, 2));
if (checks.some(c => !c.passed)) process.exitCode = 1;
