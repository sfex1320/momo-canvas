// 真实图库收录与文件层，Tauri 文件/索引写入只记录在内存中；不接触 AppData。
import assert from 'node:assert/strict';
import path from 'node:path';
import {createRequire} from 'node:module';
import {mkdir,writeFile} from 'node:fs/promises';
const require=createRequire(import.meta.url),root=process.cwd(),core=path.join(root,'src/core');
const {build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const prefix=path.join(root,'work/build-cache/g26-core/assets/virtual').replaceAll('\\','/');
const q=globalThis.__g26AssetIo={files:new Map(),saves:[],eagle:[],prefix};
const mocks=new Map([
  ['persist',"export const loadJSON=async()=>undefined;export const saveJSON=async(name,key,data)=>{globalThis.__g26AssetIo.saves.push({name,key,data});};"],
  ['stores/boardStore',"export const useBoard={getState:()=>({activeId:'g26-board',nodes:[{id:'g26-image'}],boards:{'g26-board':{meta:{id:'g26-board',name:''},nodes:[{id:'g26-image'}]}}})};"],
  ['stores/uiStore',"export const toast=()=>{};"],
  ['eagleSyncEngine',"export const queueEaglePush=ids=>globalThis.__g26AssetIo.eagle.push(ids);"],
  ['services/http',"export const xfetch=async()=>{throw Error('禁止网络请求');};"],
  ['@tauri-apps/api/core',"export const convertFileSrc=src=>'asset://localhost/'+encodeURIComponent(src);"],
  ['@tauri-apps/api/path',"export const appDataDir=async()=>globalThis.__g26AssetIo.prefix;export const join=async(...parts)=>parts.join('/');"],
  ['@tauri-apps/plugin-fs',"export const mkdir=async()=>{};export const exists=async()=>false;export const writeFile=async(file,bytes)=>{const q=globalThis.__g26AssetIo;if(!file.startsWith(q.prefix+'/'))throw Error('越界写入');q.files.set(file,new Uint8Array(bytes));};export const readFile=async()=>{throw Error('禁止真实文件读取');};export const remove=async()=>{};export const stat=async()=>({isFile:true,size:0});export const readDir=async()=>[];"],
]);
const previous={window:globalThis.window,Image:globalThis.Image};
globalThis.window={__TAURI_INTERNALS__:{}};
// 缩略图独立降级为 null；本测试核验原始文件，浏览器真实像素在 inputs 测试覆盖。
globalThis.Image=class{set src(_value){queueMicrotask(()=>this.onerror?.());}};
try{
  const built=await build({stdin:{resolveDir:root,contents:"export {useAssets,flushAssets} from './src/core/stores/assetStore';export {extFromMime,mimeFromExt} from './src/core/services/assetFiles';export {normalizeImageResult} from './src/core/services/imageResult';"},bundle:true,write:false,platform:'node',format:'cjs',plugins:[{name:'内存文件与索引',setup(b){b.onResolve({filter:/.*/},a=>{const key=a.path.startsWith('.')?path.relative(core,path.resolve(a.resolveDir,a.path)).replaceAll('\\','/').replace(/\.tsx?$/,''):a.path;return mocks.has(key)?{path:key,namespace:'memory'}:undefined;});b.onLoad({filter:/.*/,namespace:'memory'},a=>({loader:'js',contents:mocks.get(a.path)}));}}]});
  const module={exports:{}};new Function('module','exports','require',built.outputFiles[0].text)(module,module.exports,require);
  const api=module.exports,checks=[];await api.useAssets.getState().init();
  const svg='<svg xmlns="http://www.w3.org/2000/svg" width="8" height="4" onload="alert(1)"><script>alert(1)</script><rect width="8" height="4" fill="red"/></svg>';
  for(const [ext,bare,mime]of [['gif','R0lGODlhAgABAIAAAP8AAAD/ACH5BAEKAAAALAAAAAACAAEAAAICBAoAOw==','image/gif'],['svg',Buffer.from(svg).toString('base64'),'image/svg+xml']]){
    const src=api.normalizeImageResult(bare,'',ext),expected=new Uint8Array(Buffer.from(src.split(',')[1],'base64'));
    assert.equal(api.extFromMime(mime),ext);assert.equal(api.mimeFromExt(ext),mime);
    const item=await api.useAssets.getState().collect({src,kind:'image',nodeId:'g26-image',name:'2.6 '+ext,model:'gpt-image-2.6-flare'});
    assert(item,'真实 collect 必须返回已保存资产');assert(item.path.endsWith('.'+ext));assert.equal(item.mime,mime);assert.equal(item.boardId,'g26-board');assert.equal(item.size,expected.length);
    assert.deepEqual(q.files.get(item.path),expected,'真实 storeAssetFile 写入的原始字节必须完全相同');
    if(ext==='svg')assert.doesNotMatch(new TextDecoder().decode(q.files.get(item.path)),/<script|onload/i);
    checks.push({format:ext,path:item.path,mime:item.mime,size:item.size,bytesPreserved:true});console.log('PASS '+ext.toUpperCase()+' 真实 collect → storeAssetFile，扩展名/MIME/原始字节一致');
  }
  await api.flushAssets();assert.equal(api.useAssets.getState().items.length,2);assert.equal(q.files.size,2);assert.equal(q.saves.at(-1).data.items.length,2);
  if(process.env.MOMO_QA_EVIDENCE){await mkdir(process.env.MOMO_QA_EVIDENCE,{recursive:true});await writeFile(path.join(process.env.MOMO_QA_EVIDENCE,'gpt-image-26-assets.json'),JSON.stringify({checks,fileWrites:'内存 Tauri 桩',appDataAccess:false,networkRequests:0},null,2));}
  console.log('通过：GIF/SVG 真实资产收录与落盘路径（2 项；文件写入为内存桩）。');
}finally{globalThis.window=previous.window;globalThis.Image=previous.Image;delete globalThis.__g26AssetIo;}
