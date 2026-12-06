/** 编辑会话不能随图片节点缩成竖列：真实 SmartCanvas、NodeShell、编辑组件及原始样式。 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { createServer, transformWithEsbuild } from './qa/p13-integ-vite.mjs';

const root = process.cwd(), base = resolve('work/build-cache/ux-k');
const output = resolve(process.env.MOMO_QA_EVIDENCE ?? join(base, 'screenshots'));
const cache = resolve(process.env.MOMO_QA_CACHE ?? join(base, 'cache/layout'));
const tmp = resolve(process.env.TEMP ?? join(base, 'tmp'));
for (const key of ['TEMP', 'TMP', 'TMPDIR']) process.env[key] = tmp;
await Promise.all([output, cache, tmp].map(dir => mkdir(dir, { recursive: true })));
const port = Number(process.env.MOMO_QA_PORT ?? 2040);
assert.ok(Number.isInteger(port) && port > 0 && port <= 65535, '使用调度方提供的合法 QA 端口');
const origin = `http://127.0.0.1:${port}`, require = createRequire(import.meta.url);
const { chromium } = require(join(process.env.MOMO_QA_NODE_MODULES ?? 'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules', 'playwright'));
const regressionOnly = process.argv.includes('--regression-only');
const narrowOnly = process.argv.includes('--narrow-only');
const fixture = String.raw`
import {createRoot} from 'react-dom/client';
import {ReactFlowProvider,useReactFlow} from '@xyflow/react';
import {SmartCanvas} from '/src/modules/canvas/SmartCanvas';
import {useBoard} from '/src/core/stores/boardStore';
import {useUi} from '/src/core/stores/uiStore';
import {useSettings} from '/src/core/stores/settingsStore';
import {useRunTasks,beginTask,endTask} from '/src/core/runControl';
import '/src/styles/theme.css';import '/src/styles/base.css';
let id='edit-layout-image', sequence=0;const boardId='edit-layout-board';
const c=document.createElement('canvas');c.width=640;c.height=420;const x=c.getContext('2d');
x.fillStyle='#c9d9cd';x.fillRect(0,0,640,420);x.fillStyle='#53776e';x.beginPath();x.ellipse(320,275,190,90,0,0,Math.PI*2);x.fill();
x.fillStyle='#f3ebd7';x.fillRect(296,112,48,140);x.beginPath();x.ellipse(320,112,125,46,0,0,Math.PI*2);x.fill();
const src=c.toDataURL('image/png');
const qa=window.editLayoutQA={board:useBoard,ui:useUi,tasks:useRunTasks,blocked:[],src};
useSettings.setState(s=>({loaded:true,settings:{...s.settings,sound:false,codexChatEnabled:false,codexImageEnabled:false,models:{providers:[
 {id:'qa',name:'离线 Codex',enabled:true,baseUrl:'https://offline.invalid',apiKey:'offline',models:{image:{protocol:'codex',models:['codex-image']}}},
 {id:'gpt',name:'离线 GPT',enabled:true,baseUrl:'https://offline.invalid',apiKey:'offline',models:{image:{protocol:'openai',models:['gpt-image-2.6-flare']}}}
],defaults:{image:'qa::codex-image'}}}}));
qa.setup=({width=240,mode='inpaint',running=false,theme='light',markup=false}={})=>{
 useUi.getState().closeMediaEdit();useRunTasks.setState({tasks:{},recent:[]});
 id='edit-layout-image-'+(++sequence);
 document.documentElement.dataset.theme=theme;
 const type=['videoEnhance','enhanceLocal','vectorize'].includes(mode)?mode:'image';
 const data=type==='image'?{src,status:running?'running':'done',name:'编辑布局验收',storyTile:true,tileSize:{w:width,h:width*420/640}}:
  type==='videoEnhance'?{status:'idle',resolution:1080,batchSize:5,keepAudio:true}:
  type==='enhanceLocal'?{status:'idle',target:'4k',engine:'local',preset:'balanced',tileSize:0,detailStrength:0,contentMode:'auto',outputFormat:'png'}:
  {status:'idle',preset:'auto',colorMode:'auto',hierarchical:'stacked',colorPrecision:0,filterSpeckle:0,pathPrecision:2,geometry:true};
 const nodes=[{id,type,selected:true,position:{x:0,y:0},data}],edges=[];
 const meta={id:boardId,name:'编辑会话离线验收',createdAt:1,updatedAt:1,viewport:{x:0,y:0,zoom:1}};
 useBoard.setState({loaded:true,activeId:boardId,nodes,edges,boards:{[boardId]:{meta,nodes,edges}},order:[boardId],archived:{}});
 useUi.setState({agentOpen:false,runLogOpen:false,tool:'move',genPanelSuppressed:type==='image',toasts:[]});
 if(['inpaint','mark','crop','gridsplit','caption','blurSharpen'].includes(mode)){
  useUi.getState().openMediaEdit(id,mode);
  useUi.getState().patchMediaEdit({modelId:markup?'gpt::gpt-image-2.6-flare':'qa::codex-image',channel:markup?'markup':'auto',prompt:'保留构图，修改选中的区域',mask:mode==='blurSharpen'?undefined:src,caption:{...useUi.getState().mediaEdit.caption,text:'春日好心情'}});
 }
 if(running)beginTask(mode==='blurSharpen'?'blurSharpen:'+id:'layout-task',mode==='blurSharpen'?'模糊锐化':'局部重绘',{nodeId:id,boardId,editor:'media',mediaMode:mode==='blurSharpen'?'blurSharpen':'inpaint'});
};
qa.center=async(width=240)=>{const r=document.querySelector('.canvas-wrap').getBoundingClientRect();await qa.flow.setViewport({x:r.width/2-width/2,y:390,zoom:1},{duration:0});};
qa.setup();
function App(){qa.flow=useReactFlow();return <div className="workspace" style={{inset:'10px 0 0'}}><SmartCanvas/></div>;}
createRoot(document.getElementById('root')).render(<ReactFlowProvider><App/></ReactFlowProvider>);
`;
const stopEdit = `const stop=()=>{window.editLayoutQA.blocked.push('执行边界');throw Error('布局验收禁止调用图片编辑服务')};export const applyCropToNewNode=stop,applyDenoiseLocal=stop,applyGridSplitFractional=stop,applyInpaint=stop,applyMark=stop,applyOutpaint=stop,applyResize=stop,createStoryboardGroup=stop,redrawElementImage=stop,retouchElementText=stop,saveNodeImageToAssets=stop,spawnAiPresetNode=stop;export const nodeMainImage=n=>n?.data?.src??n?.data?.results?.[n?.data?.picked??0];`;
const server = await createServer({root,configFile:false,configLoader:'runner',cacheDir:join(cache,'vite'),logLevel:'error',
  optimizeDeps:{entries:[],noDiscovery:true,include:[...Object.keys(require('../package.json').dependencies),'react/jsx-runtime','react/jsx-dev-runtime','react-dom/client','zustand/react/shallow','zustand/shallow','opencc-js/t2cn']},
  server:{host:'127.0.0.1',port,strictPort:true,hmr:false,open:false},
  plugins:[{name:'edit-layout-fixture',enforce:'pre',configureServer(s){s.middlewares.use((req,res,next)=>{
    if(req.url?.split('?')[0]!=='/edit-layout.html')return next();res.setHeader('Content-Type','text/html');
    res.end('<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>编辑会话布局验收</title><div id="root"></div><script type="module" src="/edit-layout.tsx"></script></html>');
  });},resolveId(id){if(id==='/edit-layout.tsx')return '\0edit-layout.tsx';if(id.startsWith('edit-layout:'))return '\0'+id;},
  load(id){if(id==='\0edit-layout.tsx')return fixture;if(id==='\0edit-layout:node-edit')return stopEdit;
    if(id==='\0edit-layout:video-check')return `export const checkSeedvrVideoAvailability=async()=>({available:false,reason:'离线界面验收',models:{dit:[],vae:[]},defaults:{}});export const readSeedvrVideoMetadata=async()=>undefined;`;
    if(id.replaceAll('\\','/').endsWith('/src/core/persist.ts'))return `export const loadJSON=async()=>null;export const loadJSONChecked=async()=>({ok:true,value:null});export const saveJSON=async()=>{};export const releaseJSONStore=async()=>{};`;},
  transform(code,id){if(id==='\0edit-layout.tsx')return transformWithEsbuild(code,id,{loader:'tsx',jsx:'automatic'});
    const file=id.replaceAll('\\','/').split('?')[0];
    if(file.endsWith('/src/modules/canvas/NodeEditMenu.tsx'))return code.replace('"../../core/nodeEdit"','"edit-layout:node-edit"');
    if(file.endsWith('/src/modules/canvas/VideoEnhanceConfigPanel.tsx'))return code.replace("'../../core/enhanceSeedvrVideo'","'edit-layout:video-check'");}
  }]
});
let browser,page;const errors=[],requests=[],checks=[],shots=[];
const check=async(name,run)=>{try{await run();checks.push({name,passed:true});console.log('PASS '+name);}catch(error){checks.push({name,passed:false,error:error.stack});console.error('FAIL '+name+': '+error.message);}};
const settle=()=>page.evaluate(async()=>{await document.fonts.ready;for(let i=0;i<5;i++)await new Promise(requestAnimationFrame);});
const setup=async options=>{
  await page.keyboard.press('Escape');await page.evaluate(options=>window.editLayoutQA.setup(options),options);
  await page.locator('.react-flow__node').first().waitFor();await settle();
  await page.evaluate(width=>window.editLayoutQA.center(width),options.width??240);await settle();
};
// 按真实控件中心分组，而非按 CSS 字符串猜行数；故恢复有缺陷的百分比宽度会使测试失败。
const geometry=()=>page.locator('.ne-edit-session').evaluate(el=>{
  const box=e=>{const r=e.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height,right:r.right,bottom:r.bottom};};
  const bounds=box(el),toolbar=box(el.closest('.mnode-toolbar')),rows=[];
  for(const child of el.children){const r=box(child);if(!r.width||!r.height)continue;const mid=r.y+r.height/2;
    let row=rows.find(row=>Math.abs(row.mid-mid)<12);if(!row){row={mid,items:[]};rows.push(row);}
    row.items.push({text:child.getAttribute('aria-label')||child.getAttribute('placeholder')||child.textContent?.trim(),hint:child.classList.contains('ne-channel-hint'),...r});
  }
  const overflow=[...el.querySelectorAll('button,input,label,.ne-edit-hint,.pop-trigger')].filter(e=>{const r=box(e);return r.width&&r.height&&(r.x<bounds.x-1||r.right>bounds.right+1);}).map(e=>e.getAttribute('aria-label')||e.textContent);
  return {bounds,toolbar,rows,overflow,viewport:innerWidth};
});
const capture=async(name,selector='.mnode-toolbar')=>{
  await settle();const file=name+'.png';await page.screenshot({path:join(output,file),animations:'disabled'});
  const layout=await page.locator(selector).evaluate(el=>{const r=el.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height,right:r.right,bottom:r.bottom,scrollWidth:el.scrollWidth,clientWidth:el.clientWidth};});
  shots.push({file,layout});return layout;
};
try{
  await server.listen();browser=await chromium.launch({headless:true,downloadsPath:join(cache,'downloads'),args:['--disk-cache-dir='+join(cache,'chrome-cache')]});
  page=await browser.newPage({viewport:{width:1366,height:900}});page.setDefaultTimeout(15000);
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/*',route=>{const url=route.request().url();if(url.startsWith(origin+'/')||/^(data:|blob:)/.test(url))return route.continue();requests.push(url);return route.abort();});
  await page.goto(origin+'/edit-layout.html',{waitUntil:'domcontentloaded',timeout:120000});await page.waitForFunction(()=>window.editLayoutQA?.flow);
  for(const running of [false,true])await check(`240px 节点 / 1366px 窗口 / ${running?'运行中':'未运行'}：最多三行且不空出整行`,async()=>{
    await setup({width:240,running});const actual=await geometry();
    await writeFile(join(output,`regression-${running?'running':'idle'}.json`),JSON.stringify(actual,null,2));
    await capture(`regression-${running?'running':'idle'}`);
    assert.ok(actual.rows.length<=3,`实际 ${actual.rows.length} 行，会话宽 ${actual.bounds.width}`);
    const sparse=actual.rows.filter(row=>row.items.length===1&&!row.items[0].hint&&actual.bounds.width-row.items[0].width>140);
    assert.deepEqual(sparse,[],'不能一行一个控件并留下大块空白');assert.deepEqual(actual.overflow,[],'控件不能溢出会话');
    assert.ok(actual.toolbar.x>=0&&actual.toolbar.right<=1366,'整个工具条须留在视口内');
  });
  for(const width of [240,360])for(const running of [false,true])await check('模糊锐化 '+width+'/1366/'+(running?'运行中':'未运行'),async()=>{
    await page.setViewportSize({width:1366,height:900});await setup({width,mode:'blurSharpen',running});
    const actual=await geometry();await capture('blur-sharpen-'+width+'-'+(running?'running':'idle'));
    assert.ok(actual.rows.length<=3,'模糊锐化会话最多三行');assert.deepEqual(actual.overflow,[]);
    const sparse=actual.rows.filter(row=>row.items.length===1&&!row.items[0].hint&&actual.bounds.width-row.items[0].width>140);
    assert.deepEqual(sparse,[],'不能让单个控件独占一行');
    const strength=await page.locator('.bs-strength > .range').boundingBox(),brush=await page.locator('.bs-brush > .range').boundingBox();
    assert.ok(strength.width>brush.width*1.5,'主滑杆明显长于笔刷滑杆');
    assert.ok(actual.toolbar.x>=0&&actual.toolbar.right<=1366);
  });
  if(!regressionOnly&&!narrowOnly){
    let index=0;
    for(const viewport of [1920,1366,1014])for(const width of [240,360,520])for(const running of [false,true])await check(`布局矩阵 ${viewport}/${width}/${running?'运行中':'未运行'}`,async()=>{
      const theme=['light','dark','black'][index++%3];await page.setViewportSize({width:viewport,height:900});await setup({width,running,theme});
      const actual=await geometry(),layout=await capture(`inpaint-${theme}-${viewport}-node${width}-${running?'running':'idle'}`);
      assert.ok(actual.rows.length<=3,`实际 ${actual.rows.length} 行`);assert.deepEqual(actual.overflow,[]);
      assert.ok(layout.x>=0&&layout.right<=viewport,'会话工具条必须在视口内');
    });
    for(const viewport of [1366,600])for(const mode of ['caption','crop','gridsplit','mark','outpaint','resize','videoEnhance','enhanceLocal','vectorize','markup'])await check(`相邻编辑布局 ${mode}/${viewport}`,async()=>{
      await page.setViewportSize({width:viewport,height:1000});const width=360,theme=viewport===600?'black':'light';
      await setup({width,mode:mode==='markup'?'inpaint':mode,markup:mode==='markup',theme});let selector='.mnode-toolbar';
      if(['outpaint','resize'].includes(mode)){
        await page.getByRole('button',{name:'编辑',exact:true}).click();
        if(mode==='resize')await page.locator('.ne-more > summary').click();
        await page.getByRole('button',{name:mode==='outpaint'?'扩图 向四周延展画面':'尺寸 调整像素，不增加细节',exact:true}).click();selector=mode==='outpaint'?'.ne-outpaint':'.ne-pop';
      }
      if(['videoEnhance','enhanceLocal','vectorize'].includes(mode))selector='.gen-panel > .ed-main';
      await page.locator(selector).waitFor();const layout=await capture(`${mode}-${theme}-${viewport}`,selector);
      // 裁剪/标记等既有工具条的实测结果也留证；未在本轮改变其设计。
      if(['caption','markup','outpaint','resize','videoEnhance','enhanceLocal','vectorize'].includes(mode)){
        assert.ok(layout.x>=-1&&layout.right<=viewport+1,'编辑面板须在视口内');assert.ok(layout.scrollWidth<=layout.clientWidth+1,'编辑面板不能横向溢出');
      }
    });
  }
  if(!regressionOnly)for(const viewport of [420,360])for(const mode of ['inpaint','inpaint-running','caption'])await check(`极窄窗口 ${mode}/${viewport}`,async()=>{
    await page.setViewportSize({width:viewport,height:1000});
    const running=mode==='inpaint-running';await setup({width:240,mode:mode==='caption'?'caption':'inpaint',running,theme:viewport===420?'dark':'light'});
    // 短图下移给表单留出真实画布空间；不覆盖被测工具条或会话的样式。
    await page.evaluate(()=>window.editLayoutQA.flow.setViewport({x:(document.querySelector('.canvas-wrap').clientWidth-240)/2,y:550,zoom:1},{duration:0}));
    const actual=await geometry(),layout=await capture(`${mode}-${viewport}`);
    assert.deepEqual(actual.overflow,[],'极窄窗内控件不能溢出会话');
    assert.ok(layout.x>=-1&&layout.right<=viewport+1,'极窄窗内工具条不能横向溢出');
    if(mode!=='caption')assert.ok(actual.rows.some(row=>row.items.length>=3),'极窄窗仍须成组横排，不能全条一行一个控件');
  });
  await check('无页面异常、真实模型请求或执行调用',async()=>{assert.deepEqual(errors,[]);assert.deepEqual(requests,[]);assert.deepEqual(await page.evaluate(()=>window.editLayoutQA.blocked),[]);});
}finally{
  await writeFile(join(output,'results.json'),JSON.stringify({checks,shots,errors,requests},null,2));
  await browser?.close();await server.close();
}
console.log(JSON.stringify({passed:checks.filter(c=>c.passed).length,total:checks.length,screenshots:shots.length}));
process.exitCode=checks.some(c=>!c.passed)?1:0;
