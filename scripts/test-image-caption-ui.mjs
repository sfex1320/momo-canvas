/** 真实本地配字界面与像素验收；隔离挂载，不初始化桌面应用、不调用模型。 */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {createServer} from './qa/p13-integ-vite.mjs';

const root=process.cwd(),cache=resolve(process.env.MOMO_QA_CACHE??'work/build-cache/stk-caption/ui-test');
const evidence=resolve(process.env.MOMO_QA_EVIDENCE??join(cache,'evidence'));
for(const key of ['TEMP','TMP','TMPDIR'])process.env[key]=cache;
await mkdir(cache,{recursive:true});await mkdir(evidence,{recursive:true});
const port=Number(process.env.MOMO_QA_PORT);
assert.ok(Number.isInteger(port)&&port>0&&port<=65535,'通过 MOMO_QA_PORT 提供合法端口');
const require=createRequire(import.meta.url),{chromium}=require(join(process.env.MOMO_QA_NODE_MODULES??'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules','playwright'));
const origin=`http://127.0.0.1:${port}`,checks=[],errors=[],blocked=[],screenshots=[],pixelResults=[],fontResults=[];
const stopNodeEdit=`const stop=()=>{throw Error('配字界面测试禁止调用其他图片编辑执行边界')};export const applyCropToNewNode=stop,applyDenoiseLocal=stop,applyGridSplitFractional=stop,applyInpaint=stop,applyMark=stop,applyOutpaint=stop,applyResize=stop,createStoryboardGroup=stop,redrawElementImage=stop,retouchElementText=stop,saveNodeImageToAssets=stop,spawnAiPresetNode=stop;export const nodeMainImage=n=>n?.data?.src??n?.data?.results?.[n?.data?.picked??0];`;
const entry=`
import {createRoot} from 'react-dom/client';
import {useBoard} from '/src/core/stores/boardStore';
import {useUi} from '/src/core/stores/uiStore';
import {useSettings} from '/src/core/stores/settingsStore';
import {NodeEditMenu} from '/src/modules/canvas/NodeEditMenu';
import {EditSurface} from '/src/modules/canvas/EditSurface';
import {Thumb} from '/src/ui/Thumb';
import {readImagePixels} from '/src/core/imagePixels';
import {getCaptionFonts} from '/src/core/imageCaption';
import {taskSignal,useRunTasks} from '/src/core/runControl';
import '/src/styles/theme.css';
import '/src/styles/base.css';
import '/src/modules/canvas/canvas.css';

const id='caption-source',boardId='caption-ui',size=420;
let original,fetchGate;
function fixtureImage(transparent=false){
 const c=document.createElement('canvas');c.width=c.height=size;const x=c.getContext('2d');
 if(!transparent){x.fillStyle='#d8e8e4';x.fillRect(0,0,size,size);}
 else{x.fillStyle='rgba(64,128,192,0.5)';x.fillRect(8,8,24,24);}
 x.fillStyle='#ecc990';x.beginPath();x.arc(210,165,105,0,Math.PI*2);x.fill();
 x.fillStyle='#304c4b';for(const cx of [170,250]){x.beginPath();x.arc(cx,150,9,0,Math.PI*2);x.fill();}
 x.lineWidth=6;x.strokeStyle='#304c4b';x.beginPath();x.arc(210,175,32,0.12,Math.PI-0.12);x.stroke();
 return c.toDataURL('image/png');
}
function reset(transparent=false){
 useUi.getState().closeMediaEdit();
 const source={id,type:'image',position:{x:0,y:0},measured:{width:320,height:320},data:{src:fixtureImage(transparent),name:'测试原图',status:'done'}};
 original=structuredClone(source);
 const nodes=[source],edges=[],meta={id:boardId,name:'本地配字验收',createdAt:1,updatedAt:1};
 useBoard.setState({activeId:boardId,boards:{[boardId]:{meta,nodes,edges}},order:[boardId],nodes,edges,loaded:true});
}
useSettings.setState(s=>({settings:{...s.settings,theme:'light',sound:false,codexChatEnabled:false,codexImageEnabled:false}}));
reset();
window.captionUi={
 reset,
 current:()=>useUi.getState().mediaEdit,
 original:()=>original,
 source:()=>useBoard.getState().nodes.find(n=>n.id===id),
 replace:src=>{useBoard.getState().updateData(id,{src});original=structuredClone(useBoard.getState().nodes.find(n=>n.id===id));},
 replaceFixture:()=>{useBoard.getState().updateData(id,{src:fixtureImage(true)});original=structuredClone(useBoard.getState().nodes.find(n=>n.id===id));},
 outputs:()=>useBoard.getState().nodes.filter(n=>n.id!==id),
 fonts:()=>getCaptionFonts(),
 tasks:()=>Object.keys(useRunTasks.getState().tasks),
 armFetch:()=>{
  if(fetchGate)throw Error('上一个配字读取闸门未释放');
  const src=useBoard.getState().nodes.find(n=>n.id===id).data.src,nativeFetch=window.fetch.bind(window);
  let resume;const released=new Promise(resolve=>{resume=resolve;});
  const gate=fetchGate={entered:false,released:false,restore:()=>{window.fetch=nativeFetch;}};
  window.fetch=async(input,init)=>{
   if(!gate.entered&&(typeof input==='string'?input:input.url)===src){
    gate.entered=true;await released;
    // 有意忽略取消信号，让原始读取迟到完成，验证产品自己的结果归属与取消守卫。
    return nativeFetch(input,{...init,signal:undefined});
   }
   return nativeFetch(input,init);
  };
  gate.release=()=>{gate.released=true;gate.restore();resume();};
 },
 gate:()=>({entered:!!fetchGate?.entered,released:!!fetchGate?.released,aborted:taskSignal('media:'+id)?.aborted??false}),
 releaseFetch:()=>{fetchGate?.release();fetchGate=undefined;},
 edges:()=>useBoard.getState().edges,
 open:()=>useUi.getState().openMediaEdit(id,'caption'),
 close:()=>useUi.getState().closeMediaEdit(),
 patch:p=>useUi.getState().patchMediaEdit(p),
 theme:theme=>{document.documentElement.dataset.theme=theme;},
 pixels:async(src,box)=>{
  const before=await readImagePixels(original.data.src),after=await readImagePixels(src);
  let changedInside=0,changedOutside=0,alphaOutside=0,transparentOutside=0;
  for(let y=0;y<before.height;y++)for(let x=0;x<before.width;x++){
   const offset=(y*before.width+x)*4,inside=x>=Math.floor(box.x)&&x<Math.ceil(box.x+box.w)&&y>=Math.floor(box.y)&&y<Math.ceil(box.y+box.h);
   const changed=before.data.subarray(offset,offset+4).some((v,i)=>v!==after.data[offset+i]);
   if(inside){if(changed)changedInside++;}
   else{if(changed)changedOutside++;if(before.data[offset+3]!==after.data[offset+3])alphaOutside++;if(before.data[offset+3]===0&&after.data[offset+3]===0)transparentOutside++;}
  }
  return {beforeWidth:before.width,beforeHeight:before.height,width:after.width,height:after.height,changedInside,changedOutside,alphaOutside,transparentOutside};
 },
};
function Fixture(){
 const src=useBoard(s=>s.nodes.find(n=>n.id===id)?.data?.src);
 return <main style={{padding:'24px',minHeight:'100vh',background:'var(--bg)',color:'var(--text-1)'}}>
  <h2 style={{fontSize:'var(--fs-18)',margin:'0 0 20px'}}>本地配字 · 原文准确保留</h2>
  <section style={{maxWidth:'920px',margin:'0 auto'}}>
   <div className="mnode-toolbar" style={{position:'relative',inset:'auto',transform:'none',maxWidth:'100%',width:'fit-content',opacity:1,pointerEvents:'auto'}}><NodeEditMenu id={id}/></div>
   <div style={{width:'min(420px,100%)',margin:'24px auto',background:'var(--bg-2)',borderRadius:'var(--r-lg)'}}><EditSurface id={id} src={src}><Thumb src={src} alt="测试原图" className="img-main" style={{display:'block',width:'100%',aspectRatio:'1'}}/></EditSurface></div>
  </section>
 </main>;
}
createRoot(document.getElementById('root')).render(<Fixture/>);
`;
// 依赖扫描与页面共用真实入口；空字符虚拟入口会被 Vite 扫描器当作外部模块。
const entryFile=join(cache,'caption-ui-entry.tsx').replaceAll('\\','/');await writeFile(entryFile,entry);
const server=await createServer({root,configFile:false,cacheDir:join(cache,'vite'),logLevel:'error',esbuild:{jsx:'automatic'},optimizeDeps:{entries:[entryFile]},server:{host:'127.0.0.1',port,strictPort:true,open:false,hmr:false,watch:{ignored:['**/work/**','**/docs/**','**/src-tauri/**']}},plugins:[{name:'caption-ui-isolated',enforce:'pre',resolveId(id){if(id==='/caption-ui-entry.tsx')return entryFile;if(id.startsWith('caption-ui:'))return '\0'+id;},async load(id){if(id==='\0caption-ui:node-edit')return stopNodeEdit;if(id==='\0caption-ui:runner')return 'export const collectUpstreamParts=()=>[];';},transform(source,id){const file=id.replaceAll('\\','/').split('?')[0];if(file.endsWith('/src/modules/canvas/NodeEditMenu.tsx'))return source.replace('"../../core/nodeEdit"','"caption-ui:node-edit"').replace('"../../core/runner"','"caption-ui:runner"');}}]});
let browser,page;
const check=async(name,run)=>{try{await run();checks.push({name,passed:true});console.log('PASS '+name);}catch(e){checks.push({name,passed:false,error:e.stack});console.error('FAIL '+name+': '+e.message);}};
const settle=()=>page.evaluate(async()=>{for(let i=0;i<4;i++)await new Promise(requestAnimationFrame);});
const waitPreview=async()=>{await page.waitForFunction(()=>{const me=window.captionUi.current();return !!me?.captionPreview&&!me?.captionError&&me.captionPreview.lines.map(line=>line.text).join('')===me.caption.text.replace(/\n/g,'');});await page.locator('.es-caption-preview').waitFor();return page.evaluate(()=>{const {src,...result}=window.captionUi.current().captionPreview;return result;});};
const openMenu=()=>page.getByRole('button',{name:/编辑/}).first().click();
const fillCaption=async text=>{await page.getByRole('textbox',{name:'配字文字',exact:true}).fill(text);return waitPreview();};
const assertSourceUnchanged=async()=>{
 const {source,original}=await page.evaluate(()=>({source:window.captionUi.source(),original:window.captionUi.original()}));
 assert.deepEqual(source.data,original.data,'原图完整数据必须保持不变');assert.deepEqual(source.position,original.position,'原图位置必须保持不变');
};
try{
 await server.listen();browser=await chromium.launch({headless:true,executablePath:process.env.MOMO_QA_CHROME??'C:/Program Files/Google/Chrome/Application/chrome.exe',downloadsPath:join(cache,'downloads'),args:['--disk-cache-dir='+join(cache,'chrome-cache')]});
 page=await browser.newPage({viewport:{width:1280,height:940}});page.setDefaultTimeout(5000);page.on('pageerror',e=>errors.push(e.stack??e.message));
 const startupDiagnostics=[];
 page.on('console',message=>{if(message.type()==='error')startupDiagnostics.push(message.text());});
 page.on('requestfailed',request=>startupDiagnostics.push(`${request.url()}：${request.failure()?.errorText}`));
 page.on('response',response=>{if(response.status()>=400)startupDiagnostics.push(`${response.status()} ${response.url()}`);});
 await page.route('**/*',r=>r.request().url().startsWith(origin+'/')||/^(data:|blob:)/.test(r.request().url())?r.continue():(blocked.push(r.request().url()),r.abort()));
 await page.goto(origin+'/scripts/qa/image-caption.html',{waitUntil:'domcontentloaded',timeout:120000});// Vite 首次编译是启动准备；沿页面加载的120秒期限等待真实入口，控件断言仍为5秒。
 try{await page.waitForFunction(()=>window.captionUi,undefined,{timeout:120000});}catch(error){throw Error(`${error.message}；启动诊断：${JSON.stringify({errors,startupDiagnostics})}`);}
 await check('编辑菜单配字入口与裁剪、切图并列且保留既有入口',async()=>{
  await openMenu();for(const name of ['裁剪','切图','配字'])assert.equal(await page.getByRole('button',{name:new RegExp('^'+name)}).isVisible(),true);
  const caption=page.getByRole('button',{name:/^配字/});assert.ok(await caption.locator('svg').count()>0);await caption.click();
  await page.locator('.ne-caption-session[aria-label="本地配字"]').waitFor();assert.equal(await page.getByRole('textbox',{name:'配字文字',exact:true}).isVisible(),true);
  assert.equal(await page.getByRole('button',{name:'生成配字图',exact:true}).isVisible(),true);assert.equal(await page.getByRole('button',{name:'退出配字',exact:true}).isVisible(),true);
 });
 await check('输入原文实时预览，记录实际字体和字号，预览不改变原图',async()=>{
  const result=await fillCaption('收到');assert.ok(result.fontUsed);assert.ok(result.fontSize>0);assert.deepEqual(result.lines.map(l=>l.text),['收到']);
  await assertSourceUnchanged();
  assert.deepEqual(await page.evaluate(()=>window.captionUi.outputs()),[]);
 });
 await check('位置、字号、字体使用带图标下拉，未安装字体不可选',async()=>{
  for(const field of ['position','size','font']){
   const control=page.locator('[data-caption-control="'+field+'"] .pop-trigger');await control.click();const items=page.locator('.pop-item');assert.ok(await items.count()>0);
   for(const item of await items.all())assert.ok(await item.locator('svg').count()>0,'选项须有图标');
   if(field==='font'){
    const fonts=await page.evaluate(()=>window.captionUi.fonts());let unavailable=0;
    for(const font of fonts){
     const item=items.filter({has:page.getByText(font.label,{exact:true})});assert.equal(await item.count(),1,'应列出字体 '+font.label);
     assert.equal(await item.isDisabled(),!font.available,font.label+' 的可选状态须与真实测宽结果一致');
     if(!font.available){unavailable++;assert.match(await item.locator('.pi-desc').innerText(),/未检测到|未安装|不可用/);}
     fontResults.push({value:font.value,label:font.label,available:font.available,disabled:await item.isDisabled()});
    }
    assert.ok(unavailable>0,'本机所有候选均可用，未覆盖真实不可用字体的灰显路径');
   }
   await page.locator('.pop-item:not([disabled])').first().click();
  }
 });
 await check('卡通样式使用本机字体与较粗描边，回退如实显示',async()=>{
  await page.locator('[data-caption-control="style"] .pop-trigger').click();await page.locator('.pop-item').filter({has:page.getByText('卡通',{exact:true})}).click();
  const result=await waitPreview(),spec=await page.evaluate(()=>window.captionUi.current().caption);
  assert.equal(spec.captionStyle,'cartoon');assert.ok(result.fontUsed);assert.equal(await page.getByRole('spinbutton',{name:'描边宽度百分比',exact:true}).inputValue(),'22');
  assert.match(await page.locator('.caption-hint').first().innerText(),/实际字体/);
  if(result.fontFallback)assert.match(await page.locator('.ne-caption-session').innerText(),/本机未找到卡通字体.*默认字体/);
  await page.locator('[data-caption-control="style"] .pop-trigger').click();await page.locator('.pop-item').filter({has:page.getByText('默认',{exact:true})}).click();await waitPreview();
 });
 await check('位置、手动字号、颜色、描边与粗体实际更新预览',async()=>{
  await page.locator('[data-caption-control="position"] .pop-trigger').click();await page.getByRole('button',{name:'居中',exact:true}).click();
  await page.locator('[data-caption-control="size"] .pop-trigger').click();await page.getByRole('button',{name:'手动',exact:true}).click();
  await page.getByRole('slider',{name:'配字字号滑杆',exact:true}).fill('20');
  await page.getByLabel('文字颜色',{exact:true}).fill('#8855dd');await page.getByLabel('描边颜色',{exact:true}).fill('#ffffff');
  await page.getByRole('spinbutton',{name:'描边宽度百分比',exact:true}).fill('8');await page.getByRole('spinbutton',{name:'描边宽度百分比',exact:true}).blur();
  await page.getByRole('checkbox',{name:'粗体',exact:true}).uncheck();
  const result=await waitPreview(),spec=await page.evaluate(()=>window.captionUi.current().caption);
  assert.equal(spec.position,'center');assert.equal(spec.size,.2);assert.equal(spec.color,'#8855dd');assert.equal(spec.strokeColor,'#ffffff');assert.equal(spec.strokeWidth,.08);assert.equal(spec.bold,false);
  assert.ok(Math.abs(result.box.y+result.box.h/2-210)<1,'居中预览必须定位到原图中央');assert.ok(result.fontSize>0&&result.fontSize<=84);
 });
 await check('生成下游图片和溯源线，原图完全不变，外框外逐像素一致',async()=>{
  const result=await fillCaption('收到');await page.getByRole('button',{name:'生成配字图',exact:true}).click();
  await page.waitForFunction(()=>window.captionUi.outputs().length===1);
  const [output]=await page.evaluate(()=>window.captionUi.outputs());assert.equal(output.type,'image');assert.equal(output.data.name,'配字 · 收到');assert.match(output.data.src,/^data:image\/png/);
  await assertSourceUnchanged();
  const edges=await page.evaluate(()=>window.captionUi.edges());assert.ok(edges.some(e=>e.source==='caption-source'&&e.target===output.id));
  const pixels=await page.evaluate(({src,box})=>window.captionUi.pixels(src,box),{src:output.data.src,box:result.box});pixelResults.push({kind:'opaque',...pixels});
  assert.equal(pixels.width,420);assert.equal(pixels.height,420);assert.equal(pixels.changedOutside,0);assert.ok(pixels.changedInside>0);
  const detail=JSON.stringify(output.data);assert.ok(detail.includes(result.fontUsed));assert.ok(detail.includes(String(result.fontSize)));
 });
 await check('透明原图配两行字，外框外颜色及透明度逐像素保留',async()=>{
  await page.evaluate(()=>{window.captionUi.reset(true);window.captionUi.open();});await settle();
  const result=await fillCaption('谢谢\n老板');assert.deepEqual(result.lines.map(l=>l.text),['谢谢','老板']);
  await page.getByRole('button',{name:'生成配字图',exact:true}).click();await page.waitForFunction(()=>window.captionUi.outputs().length===1);
  const [output]=await page.evaluate(()=>window.captionUi.outputs());const pixels=await page.evaluate(({src,box})=>window.captionUi.pixels(src,box),{src:output.data.src,box:result.box});pixelResults.push({kind:'transparent',...pixels});
  assert.equal(pixels.changedOutside,0);assert.equal(pixels.alphaOutside,0);assert.ok(pixels.transparentOutside>1000);assert.ok(pixels.changedInside>0);assert.equal(pixels.width,420);assert.equal(pixels.height,420);
  await assertSourceUnchanged();
 });
 await check('SVG 原图先栅格化，再生成原尺寸 PNG 配字图',async()=>{
  await page.evaluate(()=>{window.captionUi.reset();window.captionUi.replace('data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="420" height="420" viewBox="0 0 420 420"><rect width="420" height="420" fill="#d8e8e4"/><circle cx="210" cy="165" r="105" fill="#ecc990"/></svg>'));window.captionUi.open();});await settle();
  const result=await fillCaption('好的');await page.getByRole('button',{name:'生成配字图',exact:true}).click();await page.waitForFunction(()=>window.captionUi.outputs().length===1);
  const [output]=await page.evaluate(()=>window.captionUi.outputs());assert.match(output.data.src,/^data:image\/png/);
  const pixels=await page.evaluate(({src,box})=>window.captionUi.pixels(src,box),{src:output.data.src,box:result.box});pixelResults.push({kind:'svg',...pixels});
  assert.equal(pixels.width,420);assert.equal(pixels.height,420);assert.equal(pixels.changedOutside,0);assert.ok(pixels.changedInside>0);await assertSourceUnchanged();
 });
 await check('下拉展开时 Esc 只关闭下拉，再按 Esc 才退出配字',async()=>{
  await page.evaluate(()=>{window.captionUi.reset();window.captionUi.open();});await settle();await fillCaption('收到');
  await page.locator('[data-caption-control="font"] .pop-trigger').click();await page.locator('.pop-layer').waitFor();
  await page.keyboard.press('Escape');await settle();assert.equal(await page.locator('.pop-layer').count(),0);assert.equal(await page.evaluate(()=>window.captionUi.current()?.mode),'caption');
  await page.keyboard.press('Escape');await settle();assert.equal(await page.evaluate(()=>window.captionUi.current()),null);assert.equal(await page.locator('.es-caption-preview').count(),0);
 });
 for(const cancellation of ['close','replace'])await check(cancellation==='close'?'读取未返回时退出会话：迟到结果不创建图片或连线':'读取未返回时替换原图：迟到结果不创建图片或连线',async()=>{
  await page.evaluate(()=>{window.captionUi.reset();window.captionUi.open();});await settle();await fillCaption('收到');await page.evaluate(()=>window.captionUi.armFetch());
  try{
   await page.getByRole('button',{name:'生成配字图',exact:true}).click();await page.waitForFunction(()=>window.captionUi.gate().entered);
   assert.deepEqual(await page.evaluate(()=>window.captionUi.tasks()),['media:caption-source']);
   if(cancellation==='close')await page.getByRole('button',{name:'退出配字',exact:true}).click();else await page.evaluate(()=>window.captionUi.replaceFixture());
   await page.waitForFunction(()=>window.captionUi.gate().aborted);
   await page.evaluate(()=>window.captionUi.releaseFetch());await page.waitForFunction(()=>window.captionUi.tasks().length===0);await settle();
   assert.deepEqual(await page.evaluate(()=>window.captionUi.outputs()),[]);assert.deepEqual(await page.evaluate(()=>window.captionUi.edges()),[]);await assertSourceUnchanged();
  }finally{await page.evaluate(()=>window.captionUi.releaseFetch());}
 });
 await check('退出配字取消预览，未新建结果',async()=>{
  await page.evaluate(()=>{window.captionUi.reset();window.captionUi.open();});await settle();await fillCaption('好的');
  await page.getByRole('button',{name:'退出配字',exact:true}).click();await settle();assert.equal(await page.evaluate(()=>window.captionUi.current()),null);assert.equal(await page.locator('.es-caption-preview').count(),0);assert.deepEqual(await page.evaluate(()=>window.captionUi.outputs()),[]);
 });
 await check('动图拒绝本地配字并解释如何转成静态图',async()=>{
  await page.evaluate(()=>{window.captionUi.reset();window.captionUi.replace('data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7');window.captionUi.open();});await settle();
  await page.getByRole('textbox',{name:'配字文字',exact:true}).fill('好的');
  await page.waitForFunction(()=>/动图暂不支持本地配字，可以先转成静态图/.test(window.captionUi.current()?.captionError??''));
  assert.equal(await page.getByRole('button',{name:'生成配字图',exact:true}).isDisabled(),true);assert.deepEqual(await page.evaluate(()=>window.captionUi.outputs()),[]);
 });
 if(!process.env.MOMO_QA_SKIP_SHOTS)await check('三主题及窄窗口布局截图，控件无水平溢出',async()=>{
  await page.evaluate(()=>{window.captionUi.reset(true);window.captionUi.open();});await settle();await fillCaption('谢谢老板');
  for(const theme of ['light','dark','black'])for(const width of [1280,640]){
   await page.setViewportSize({width,height:940});await page.evaluate(theme=>window.captionUi.theme(theme),theme);await settle();
   const bar=await page.locator('.ne-caption-session').boundingBox();assert.ok(bar&&bar.x>=0&&bar.x+bar.width<=width+1,theme+' '+width+' 工具条越出视口');
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
   const file='caption-'+theme+'-'+width+'.png';await page.screenshot({path:join(evidence,file),animations:'disabled'});screenshots.push(file);
  }
 });
 await check('无未处理页面异常及外部请求',()=>{assert.deepEqual(errors,[]);assert.deepEqual(blocked,[]);});
}finally{
 await writeFile(join(evidence,'results.json'),JSON.stringify({checks,errors,blocked,screenshots,pixelResults,fontResults},null,2));await browser?.close();await server.close();
}
console.log(JSON.stringify({passed:checks.filter(c=>c.passed).length,total:checks.length}));process.exitCode=checks.some(c=>!c.passed)||errors.length?1:0;
