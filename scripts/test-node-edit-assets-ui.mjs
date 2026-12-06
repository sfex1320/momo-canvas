/** 真实宫格切分 → 真实资产收录 → 真实资产库组件；仅文件与持久化边界隔离。 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url), root = process.cwd();
const { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const { chromium } = require(path.join(process.env.MOMO_QA_NODE_MODULES ?? 'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules', 'playwright'));
const dir = path.resolve(process.env.MOMO_QA_EVIDENCE ?? 'work/build-cache/ux-d/assets-ui');
const temporary = path.resolve(process.env.TEMP ?? 'work/build-cache/ux-d/tmp');
const cache = path.join(temporary, 'assets-ui');
for (const key of ['TEMP', 'TMP', 'TMPDIR']) process.env[key] = temporary;
await fs.mkdir(dir, { recursive: true }); await fs.mkdir(cache, { recursive: true });
const port = Number(process.env.MOMO_QA_PORT ?? 1760), origin = 'http://127.0.0.1:' + port;
const source = `import React from 'react';import {createRoot} from 'react-dom/client';import {ReactFlowProvider} from '@xyflow/react';
import {AssetLibrary} from './src/modules/assets/AssetLibrary';
import {applyGridSplitFractional} from './src/core/nodeEdit';
import {useAssets} from './src/core/stores/assetStore';import {useBoard} from './src/core/stores/boardStore';import {useSettings} from './src/core/stores/settingsStore';
import './src/styles/theme.css';import './src/styles/base.css';import '@xyflow/react/dist/style.css';
const q=window.assetsUiQa={writes:[],disk:new Map(),useAssets,useBoard};
const canvas=document.createElement('canvas');canvas.width=720;canvas.height=720;const x=canvas.getContext('2d');
const colors=['#e3dbce','#a9c3b2','#b5c7d9','#d8aa93','#ddc878','#a7b6d1','#d1b2ba','#a4c3be','#c4bbac'];
for(let r=0;r<3;r++)for(let c=0;c<3;c++){const i=r*3+c;x.fillStyle=colors[i];x.fillRect(c*240,r*240,240,240);x.fillStyle='#29483f';x.beginPath();x.arc(c*240+120,r*240+105,54+i*2,0,Math.PI*2);x.fill();x.fillStyle='#fffaf1';x.font='600 23px sans-serif';x.textAlign='center';x.fillText('MOMO '+(i+1),c*240+120,r*240+198);}
q.input=canvas.toDataURL('image/png');
const nodes=[{id:'source',type:'image',position:{x:0,y:0},data:{src:q.input,name:'春日色彩练习',status:'done'}}],edges=[];
useBoard.setState({activeId:'ux-d-assets-ui',loaded:false,nodes,edges,boards:{'ux-d-assets-ui':{meta:{id:'ux-d-assets-ui',name:'宫格编辑验收',createdAt:1,updatedAt:1},nodes,edges}}});
useAssets.setState({items:[],trash:[],folders:[],loaded:true,open:false});
const settings=useSettings.getState().settings;useSettings.setState({settings:{...settings,eagle:{...settings.eagle,enabled:false},save:{...settings.save,autoSave:false}}});
q.run=()=>applyGridSplitFractional('source',[1/3,2/3],[1/3,2/3]);q.open=()=>useAssets.getState().setOpen(true);
createRoot(document.getElementById('root')).render(<ReactFlowProvider><AssetLibrary/></ReactFlowProvider>);q.ready=true;`;
const eagleExports = [...(await fs.readFile('src/core/eagleSyncEngine.ts', 'utf8')).matchAll(/export (?:async )?function (\w+)\(/g)].map(m => m[1]);
const result = await build({ stdin: { contents: source, sourcefile: 'assets-ui.tsx', resolveDir: root, loader: 'tsx' }, bundle: true, write: false, format: 'esm', platform: 'browser', outfile: path.join(cache, 'assets-ui.mjs'), jsx: 'automatic', loader: { '.md': 'text', '.txt': 'text' }, logLevel: 'silent', plugins: [{ name: '资产库隔离边界', setup(b) {
  b.onLoad({ filter: /\.ts$/ }, async a => {
    const p = a.path.replaceAll('\\', '/');
    if (p.endsWith('/src/core/persist.ts')) return { contents: `const disk=new Map();export const releaseJSONStore=async()=>{};export const loadJSON=async(f,k)=>structuredClone(disk.get(f+':'+k)??null);export const loadJSONChecked=async(f,k)=>({ok:true,value:await loadJSON(f,k)});export const saveJSON=async(f,k,v)=>{disk.set(f+':'+k,structuredClone(v));};`, loader: 'ts' };
    if (p.endsWith('/src/core/eagleSyncEngine.ts')) return { contents: eagleExports.map(name => 'export const ' + name + '=()=>null;').join('\n'), loader: 'ts' };
    if (p.endsWith('/src/core/sound.ts')) return { contents: 'export const notifyDone=()=>{},notifyError=()=>{},playDone=()=>{},playError=()=>{},speak=()=>{};', loader: 'ts' };
    if (p.endsWith('/src/core/imageGeneration.ts')) return { contents: `export const generateImage=async()=>{throw Error('本地宫格验收禁止调用生成模型');};`, loader: 'ts' };
    if (p.endsWith('/src/core/services/assetFiles.ts')) {
      const original = (await fs.readFile(a.path, 'utf8')).replace('export async function storeAssetFile(', 'async function nativeStoreAssetFile(').replace('export async function deleteAssetFile(', 'async function nativeDeleteAssetFile(');
      return { contents: original + `
export async function storeAssetFile(bytes,ext,kind){const q=window.assetsUiQa;const src=await new Promise(resolve=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.readAsDataURL(new Blob([bytes],{type:mimeFromExt(ext)}));});const thumb=await makeImageThumb(src);q.writes.push({size:bytes.length,kind,ext});return{path:src,thumb:thumb?.thumb,size:bytes.length,width:thumb?.width,height:thumb?.height};}
export async function deleteAssetFile(){throw Error('本验收不应删除已去重文件');}`, loader: 'ts' };
    }
  });
} }] });
const js = result.outputFiles.find(f => f.path.endsWith('.mjs')).text;
const css = result.outputFiles.find(f => f.path.endsWith('.css'))?.text ?? '';
await fs.writeFile(path.join(cache, 'assets-ui.mjs'), js); await fs.writeFile(path.join(cache, 'assets-ui.css'), css);
const browser = await chromium.launch({ headless: true }), page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
const errors = [], remote = [], screenshots = [], checks = [];
page.on('pageerror', e => errors.push(e.message));
page.setDefaultTimeout(15000);
await page.route('**/*', async route => {
  const url = new URL(route.request().url());
  if (/^(data:|blob:)/.test(url.protocol)) return route.continue();
  if (url.origin !== origin) { remote.push(url.href); return route.abort(); }
  if (url.pathname === '/assets-ui.mjs') return route.fulfill({ contentType: 'application/javascript', body: js });
  if (url.pathname === '/assets-ui.css') return route.fulfill({ contentType: 'text/css', body: css });
  if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: '<!doctype html><html data-theme="light"><meta charset="utf-8"><link rel="stylesheet" href="/assets-ui.css"><title>本地切图收录验收</title><div id="root"></div><script type="module" src="/assets-ui.mjs"></script></html>' });
  return route.fulfill({ status: 404, body: '' });
});
async function shot(name) { await page.screenshot({ path: path.join(dir, name), animations: 'disabled' }); screenshots.push(name); }
try {
  await page.goto(origin, { timeout: 120000 }); await page.waitForFunction(() => window.assetsUiQa?.ready);
  await page.evaluate(() => window.assetsUiQa.run());
  const assets = await page.evaluate(() => window.assetsUiQa.useAssets.getState().items.map(({ id, kind, model, prompt, boardId, groupId, groupSlot, groupCover }) => ({ id, kind, model, prompt, boardId, groupId, groupSlot, groupCover })));
  assert.equal(assets.length, 9); assert.equal(new Set(assets.map(a => a.groupId)).size, 1); assert.equal(new Set(assets.map(a => a.groupSlot)).size, 9);
  assert.equal(assets.filter(a => a.groupCover).length, 1);
  for (const a of assets) { assert.equal(a.kind, 'image'); assert.equal(a.model, '宫格切分 3×3'); assert.match(a.prompt, /春日色彩练习 · 宫格切分 3×3/); assert.equal(a.boardId, 'ux-d-assets-ui'); assert.match(a.groupSlot, /^tile-r[123]c[123]$/); }
  checks.push('真实宫格切分收录九张：类型、操作标签、来源、画布及稳定组槽');
  await page.evaluate(() => window.assetsUiQa.run());
  assert.equal(await page.evaluate(() => window.assetsUiQa.useAssets.getState().items.length), 9);
  assert.equal(await page.evaluate(() => window.assetsUiQa.writes.length), 9);
  assert.deepEqual(await page.evaluate(() => window.assetsUiQa.useAssets.getState().items.map(a => a.id).sort()), assets.map(a => a.id).sort());
  checks.push('重做同切分保持原九个资产 ID，不写新文件');
  await page.evaluate(() => window.assetsUiQa.open()); await page.locator('.a-group-card').waitFor();
  assert.equal(await page.locator('.a-group-card').count(), 1);
  for (const theme of ['light', 'dark', 'black']) {
    await page.evaluate(t => document.documentElement.dataset.theme = t, theme);
    await shot('assets-group-' + theme + '.png');
    await page.locator('.a-group-card').click(); await page.locator('.a-group-panel').waitFor();
    assert.equal(await page.locator('.a-group-member').count(), 9);
    await page.locator('.a-group-member img').first().waitFor();
    await shot('assets-group-open-' + theme + '.png');
    await page.keyboard.press('Escape');
  }
  await page.setViewportSize({ width: 760, height: 820 });
  await page.locator('.a-group-card').click(); await page.locator('.a-group-panel').waitFor();
  await shot('assets-group-open-black-760.png');
  checks.push('三主题叠卡与九成员展开、760px 窄窗口截图');
  assert.deepEqual(errors, []); assert.deepEqual(remote, []);
  checks.push('无页面异常，无外部请求');
  console.log('PASS ' + checks.join('；'));
} catch (e) { errors.push(e.stack); process.exitCode = 1; console.error(e.stack); }
finally { await fs.writeFile(path.join(dir, 'results.json'), JSON.stringify({ checks, errors, remote, screenshots, noListen: true, scope: '真实本地切图、SHA 去重与资产库组件；隔离文件存储/持久化，无真实数据或模型' }, null, 2)); await browser.close(); }
