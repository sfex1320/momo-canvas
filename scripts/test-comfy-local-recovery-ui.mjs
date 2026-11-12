// 真实 ComfyNode 的隔离渲染：只替换宿主/存储/媒体预览端口，不启动 MOMO 或 ComfyUI。
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve,join,isAbsolute} from 'node:path';
import {fileURLToPath} from 'node:url';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';

const root=resolve('.'),require=createRequire(import.meta.url);
const {build,transformSync}=createRequire(require.resolve('vite/package.json'))('esbuild');
const runtime=process.env.MOMO_QA_NODE_MODULES??'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules';
const {chromium}=require(join(runtime,'playwright'));
const evidence=resolve(process.env.MOMO_QA_EVIDENCE??'docs/qa/p19/comfyread/ui');
const insideWorkspace=evidence.startsWith(root+'\\')||evidence.startsWith(root+'/');
assert.ok(insideWorkspace&&/^G:[\\/]/i.test(evidence),'截图只写入当前 G 盘工作区指定的 MOMO_QA_EVIDENCE');
await mkdir(evidence,{recursive:true});
const saved=Object.getOwnPropertyDescriptor(globalThis,'__comfyLocalUi');
const poster='data:image/svg+xml;charset=utf-8,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="360"><rect width="600" height="360" fill="#cad9e3"/><circle cx="430" cy="92" r="46" fill="#f9edc1"/><path d="M0 260L160 120L340 300L470 180L600 300V360H0Z" fill="#779d98"/></svg>');
const serviceSource=await readFile('src/core/services/comfy.ts','utf8'),ts=require('typescript');
const serviceAst=ts.createSourceFile('comfy.ts',serviceSource,ts.ScriptTarget.Latest,true,ts.ScriptKind.TS);
const variants=serviceAst.statements.filter(s=>ts.isFunctionDeclaration(s)&&['activeVariant','findVariant'].includes(s.name?.text));
assert.equal(variants.length,2);
const variantCode=transformSync(variants.map(s=>s.getText(serviceAst)).join('\n'),{loader:'ts'}).code;
const stubs={
 '/NodeShell':`import React from 'react';export {mediaNodeWidth} from ${JSON.stringify(fileURLToPath(new URL('../src/core/imageInfo.ts',import.meta.url)))};export const NodeShell=p=>React.createElement('section',{className:'mnode '+(p.media?'media ':'')+p.status+(p.selected?' sel':''),style:{width:p.width}},React.createElement('div',{className:'mnode-head'},React.createElement('span',{className:'kind-ic'},p.icon),React.createElement('span',{className:'title'},p.title)),React.createElement('div',{className:'mnode-toolbar nodrag nowheel'},p.headExtra),p.children);export const PortIn=()=>null;export const PortOut=()=>null;`,
 '/EditSurface':`import React from 'react';export const EditSurface=p=>React.createElement('div',{'data-edit-src':p.src},p.children);`,
 '/stores/boardStore':`export const useBoard=s=>s(globalThis.__comfyLocalUi.board);useBoard.getState=()=>globalThis.__comfyLocalUi.board;`,
 '/stores/comfyStore':`export const useComfyTemplates=()=>globalThis.__comfyLocalUi.templates;`,
 '/stores/settingsStore':`export const useSettings=s=>s(globalThis.__comfyLocalUi.settings);useSettings.getState=()=>globalThis.__comfyLocalUi.settings;`,
 '/stores/uiStore':`export const toast=()=>{};export const useUi=()=>null;useUi.getState=()=>({setLightboxList:()=>{}});`,
 '/services/imageSaver':`export const saveImageAs=()=>{throw Error('隔离界面不保存文件');};export const saveVideoAs=saveImageAs;`,
 '/services/comfy':`${variantCode}export const COMFY_SLOT_NONE='__none__';export const effectiveParams=()=>[];export const buildImageEntries=()=>[];export const recoverComfyImageUrl=()=>{throw Error('隔离界面不得访问服务');};`,
 '/comfyRuntime':`export const loadComfyRuntime=()=>{};export const useComfyRuntime={getState:()=>({})};`,
 '/comfyOutput':`export const comfyFileFromView=()=>undefined;export const comfyOutputRoots=()=>[];`,
 '/utils':`export const isTauri=false;export const errMsg=e=>String(e);`,
 '/runner':`export const runFlow=()=>{throw Error('隔离界面不得执行工作流');};export const runCurrentNode=runFlow;`,
 '/Thumb':`import React from 'react';export const Thumb=p=>React.createElement('img',{className:p.className,src:p.src,alt:p.alt});`,
 '/VideoThumb':`import React from 'react';export const VideoThumb=p=>React.createElement('div',{className:'vthumb '+p.className,'data-video-src':p.src},React.createElement('img',{src:${JSON.stringify(poster)},alt:'隔离视频预览示意图',style:{width:'100%',display:'block'}}));export const useVideoDims=src=>src?{w:1920,h:1080}:null;`,
 '/ComfyParamField':`export const ParamField=()=>null;`,
};
const compiled=await build({entryPoints:['src/modules/canvas/nodes/ComfyNode.tsx'],bundle:true,platform:'node',format:'cjs',write:false,external:['react','react/jsx-runtime'],logLevel:'silent',plugins:[{name:'本机恢复状态隔离',setup(b){b.onResolve({filter:/.*/},args=>{const key=Object.keys(stubs).find(key=>args.path.endsWith(key));if(key)return{path:key,namespace:'port'};if(args.namespace==='port'&&isAbsolute(args.path))return{path:args.path,namespace:'file'};});b.onLoad({filter:/.*/,namespace:'port'},args=>({contents:stubs[args.path]}));}}]});
const loaded={exports:{}};new Function('module','exports','require',compiled.outputFiles[0].text)(loaded,loaded.exports,require);
const template={id:'qa',name:'隔离工作流'},summary='从本机文件恢复 · 读取已有结果，无需重新生成';
function render(patch={}){
 const data={status:'done',templateId:'qa',params:{},results:[],...patch},before=structuredClone(data);
 globalThis.__comfyLocalUi={templates:[template],settings:{settings:{comfy:{host:'http://localhost:8188'},save:{}}},board:{nodes:[{id:'qa-node',data}],updateData(){throw Error('隔离界面不写用户数据');}}};
 const html=renderToStaticMarkup(React.createElement(loaded.exports.ComfyNode,{id:'qa-node',data,selected:true}));
 assert.deepEqual(data,before,'展示不得修改原结果');return html;
}
const recoveredImage=render({results:[poster],progress:'从本机文件恢复'});
const recoveredVideo=render({videoResults:['blob:isolated-video'],progress:'从本机文件恢复'});
const normalImage=render({results:[poster]});
const runningImage=render({results:[poster],status:'running',progress:'从本机文件恢复'});
assert.ok(recoveredImage.includes('role="status"')&&recoveredImage.includes(summary),'恢复图片必须显示真实结果来源');
assert.ok(recoveredVideo.includes('role="status"')&&recoveredVideo.includes(summary),'恢复视频必须显示真实结果来源');
assert.ok(!normalImage.includes(summary),'普通 HTTP 成功不得冒充本机恢复');
assert.ok(!runningImage.includes('class="gp-hint" role="status"'),'运行中不显示上一份恢复摘要');
const theme=await readFile('src/styles/theme.css','utf8');
// base.css 的游标 import 在此静态隔离页面内不需要；样式规则原样加载。
const base=(await readFile('src/styles/base.css','utf8')).replace(/^@import\s+[^;]+;/gm,'');
const canvas=await readFile('src/modules/canvas/canvas.css','utf8');
const harness='body{padding:var(--sp-6);background:var(--canvas-bg);overflow:auto}h1{font-size:var(--fs-title);font-weight:600;margin-bottom:var(--sp-2)}.qa-note{font-size:var(--fs-12);color:var(--text-2);line-height:1.6;margin-bottom:var(--sp-8)}.qa-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:var(--sp-8);align-items:start}.qa-case{padding-top:var(--sp-8)}.qa-label{font-size:var(--fs-13);color:var(--text-2);margin-bottom:calc(var(--sp-8) * 2)}.qa-footer{font-size:var(--fs-12);color:var(--text-2);margin-top:var(--sp-8);line-height:1.6}@media(max-width:650px){.qa-grid{grid-template-columns:1fr}}';
const documentFor=(themeName,imageMarkup=recoveredImage)=>`<!doctype html><html lang="zh-CN" data-theme="${themeName}"><head><meta charset="utf-8"><style>${theme}\n${base}\n${canvas}\n${harness}</style></head><body><h1>ComfyUI 结果恢复</h1><p class="qa-note">隔离组件验收 · 使用真实 ComfyNode 与三主题样式<br>仅展示已有结果，未启动 MOMO 或 ComfyUI</p><main class="qa-grid"><article class="qa-case" data-case="image"><p class="qa-label">图片结果</p>${imageMarkup}</article><article class="qa-case" data-case="video"><p class="qa-label">视频结果（预览为隔离示意图）</p>${recoveredVideo}</article></main><p class="qa-footer">灰色摘要说明本次结果从本机已有文件读取，不重新提交生成。</p></body></html>`;
const browser=await chromium.launch({headless:true});
const errors=[],requests=[],screenshots=[],measurements=[];
try{
 const page=await browser.newPage({viewport:{width:1180,height:760}});
 page.on('pageerror',error=>errors.push(error.message));
 await page.route('**/*',route=>{const url=route.request().url();if(url.startsWith('data:')||url.startsWith('blob:'))return route.continue();requests.push(url);return route.abort();});
 for(const name of ['light','dark','black']){
  for(const narrow of [false,true]){
   await page.setViewportSize(narrow?{width:540,height:1100}:{width:1180,height:760});
   await page.setContent(documentFor(name),{waitUntil:'load'});
   await page.locator('.qa-grid img').first().waitFor();
   assert.equal(await page.getByRole('status').filter({hasText:summary}).count(),2,'图片和视频都显示恢复摘要');
   const stats=await page.evaluate(()=>({width:innerWidth,scrollWidth:document.body.scrollWidth,items:[...document.querySelectorAll('.gp-hint')].map(el=>{const r=el.getBoundingClientRect(),css=getComputedStyle(el);return{text:el.textContent,x:r.x,right:r.right,width:r.width,height:r.height,fontSize:css.fontSize,color:css.color,weight:css.fontWeight,scrollWidth:el.scrollWidth,clientWidth:el.clientWidth};})}));
   assert.ok(stats.scrollWidth<=stats.width,'窄窗口不能产生页面横向溢出');
   for(const item of stats.items){assert.ok(item.width>0&&item.height>0&&item.x>=0&&item.right<=stats.width,'恢复摘要完整位于可视宽度内');assert.ok(item.scrollWidth<=item.clientWidth,'摘要不截断');assert.equal(item.fontSize,'12px','摘要沿用灰色小字样式');assert.equal(item.weight,'400');}
   const namePart=`${name}${narrow?'-narrow':''}.png`;await page.screenshot({path:join(evidence,namePart),fullPage:true});screenshots.push(namePart);measurements.push({theme:name,narrow,...stats});
  }
 }
 const relativeControls=()=>page.locator('[data-case="image"] .mnode').evaluate(el=>{const origin=el.getBoundingClientRect();return{toolbar:[...el.querySelectorAll('.mnode-toolbar button')].map(button=>{const r=button.getBoundingClientRect();return{text:button.textContent,aria:button.getAttribute('aria-label'),x:r.x-origin.x,y:r.y-origin.y,width:r.width,height:r.height};}),media:(()=>{const r=el.querySelector('.img-main').getBoundingClientRect();return{x:r.x-origin.x,y:r.y-origin.y,width:r.width,height:r.height};})()};});
 await page.setViewportSize({width:1180,height:760});
 await page.setContent(documentFor('light',normalImage),{waitUntil:'load'});const ordinary=await relativeControls();
 await page.setContent(documentFor('light'),{waitUntil:'load'});const recovered=await relativeControls();
 assert.deepEqual(recovered,ordinary,'新增来源摘要不能移动已有工具条或媒体位置');
 assert.deepEqual(errors,[]);assert.deepEqual(requests,[]);
 const result={passed:true,exitCode:0,scope:'真实 ComfyNode 隔离静态渲染；宿主、存储和视频预览为替身，不代表原生 GUI/真实解码验收',checks:['恢复图片来源摘要','恢复视频来源摘要','普通成功不误标','运行中不显示旧摘要','三主题和窄窗口灰色小字无截断','原工具条和媒体位置不变','零页面错误、零网络请求'],screenshots,measurements,controls:{ordinary,recovered},errors,requests};
 await writeFile(join(evidence,'results.json'),JSON.stringify(result,null,2)+'\n');
 console.log(`通过：${result.checks.length} 项恢复状态检查，${screenshots.length} 张三主题/窄窗口截图；未启动应用或服务。`);
}finally{await browser.close();if(saved)Object.defineProperty(globalThis,'__comfyLocalUi',saved);else delete globalThis.__comfyLocalUi;}
