// 真实视觉消息入口与浏览器转换，禁止模型、文件和网络调用。
import assert from 'node:assert/strict';
import path from 'node:path';
import {createRequire} from 'node:module';
import {mkdir,writeFile} from 'node:fs/promises';
const require=createRequire(import.meta.url),root=process.cwd(),core=path.join(root,'src/core');
const {build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const {chromium}=require('C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const forbidden="export const xfetch=()=>{throw Error('禁止网络')};export const trimBase=s=>s;export const readErrorBody=async()=>'';";
const ports=new Map([['services/http',forbidden],['services/localLlm',"export const ensureRunningFromCard=()=>{throw Error('禁止模型启动')};export const isLocalGgufCard=()=>false;"],['services/assetFiles',"export const fetchBytes=async src=>{if(src!=='asset://localhost/denoise.png')throw Error('禁止读取外部文件');return {bytes:Uint8Array.from(atob(window.denoiseFixture),ch=>ch.charCodeAt(0)),mime:'application/octet-stream'};};"],['codexBridge',"export const codexText=()=>{throw Error('禁止会员调用')};"],['services/modelRequestScope',"export const withModelRequestScope=(_card,_kind,run)=>run();"]]);
const built=await build({stdin:{contents:"import {prepareVisionMessages} from './src/core/services/llm';window.g26Vision=prepareVisionMessages;",resolveDir:root},bundle:true,write:false,platform:'browser',format:'iife',define:{'import.meta.env.DEV':'false'},plugins:[{name:'隔离视觉输入边界',setup(b){b.onResolve({filter:/^\./},a=>{const key=path.relative(core,path.resolve(a.resolveDir,a.path)).replaceAll('\\','/').replace(/\.tsx?$/,'');return ports.has(key)?{path:key,namespace:'fixture'}:undefined;});b.onLoad({filter:/.*/,namespace:'fixture'},a=>({contents:ports.get(a.path),loader:'js'}));}}]});
const browser=await chromium.launch({headless:true});
try{
  const page=await browser.newPage();await page.setContent('<!doctype html><body></body>');await page.addScriptTag({content:built.outputFiles[0].text});
  const checks=await page.evaluate(async()=>{
    const checks=[],check=(name,ok)=>{if(!ok)throw Error(name);checks.push({name,passed:true});};
    const gif='data:image/gif;base64,R0lGODlhAgABAIAAAP8AAAD/ACH5BAEKAAAALAAAAAACAAEAAAICBAoAOw==';
    const svg='data:image/svg+xml;base64,'+btoa('<svg xmlns="http://www.w3.org/2000/svg" width="2000" height="1000"><rect width="2000" height="1000" fill="red"/></svg>');
    const canvas=document.createElement('canvas');canvas.width=32;canvas.height=16;canvas.getContext('2d').fillRect(0,0,32,16);const png=canvas.toDataURL();
    const messages=[{role:'user',text:'按图一和图二分析',images:[gif,svg,png]},{role:'assistant',text:'已有说明'}],before=JSON.stringify(messages);
    const prepared=await window.g26Vision(messages);
    for(const [index,label]of [[0,'GIF'],[1,'SVG']])check(label+' 视觉输入统一转 PNG',prepared[0].images[index].startsWith('data:image/png;base64,iVBORw0KGgo'));
    check('原始消息与图片数组保持不变',JSON.stringify(messages)===before&&prepared[0]!==messages[0]&&prepared[0].images!==messages[0].images);
    check('旧小 PNG 参考逐字节保留',prepared[0].images[2]===png);
    check('无图片消息保留原对象和顺序',prepared[1]===messages[1]);
    const image=new Image();image.src=prepared[0].images[1];await image.decode();check('SVG 按视觉入口现有长边1600限制栅格化',image.naturalWidth===1600&&image.naturalHeight===800);
    const large=document.createElement('canvas');large.width=3840;large.height=2160;large.getContext('2d').fillRect(0,0,3840,2160);window.denoiseFixture=large.toDataURL().split(',')[1];
    const local = await window.g26Vision([{role:'user',text:'编辑这张图',images:['asset://localhost/denoise.png']}]);
    const preview=new Image();preview.src=local[0].images[0];await preview.decode();
    check('本地静态资产转为 1600×900 的内嵌视觉输入',local[0].images[0].startsWith('data:image/')&&preview.naturalWidth===1600&&preview.naturalHeight===900);
    const first=new Image();first.src=prepared[0].images[0];await first.decode();check('GIF 第一帧固有尺寸保留',first.naturalWidth===2&&first.naturalHeight===1);
    try{await window.g26Vision([{role:'user',text:'分析',images:['data:image/svg+xml;base64,'+btoa('<svg><rect width="2" height="2"/></svg>')]}]);check('无尺寸 SVG 拒绝',false);}catch(e){check('无固定尺寸 SVG 中文明确提示',e.message.includes('没有固定尺寸'));}
    return checks;
  });
  assert.equal(checks.length,9);for(const item of checks)console.log('PASS '+item.name);
  if(process.env.MOMO_QA_EVIDENCE){await mkdir(process.env.MOMO_QA_EVIDENCE,{recursive:true});await writeFile(path.join(process.env.MOMO_QA_EVIDENCE,'gpt-image-26-vision.json'),JSON.stringify({checks,networkRequests:0},null,2));}
  console.log('通过：真实 prepareVisionMessages 视觉图片预处理，9 项，无真实模型请求。');
}finally{await browser.close();}
