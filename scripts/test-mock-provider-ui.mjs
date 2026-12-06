/** 开发版假模型：使用真实设置、画布、模板、运行器、资产收录与错误重试；禁止外部请求。 */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {createServer} from './qa/p13-integ-vite.mjs';

const root=process.cwd(),cache=resolve(process.env.MOMO_QA_CACHE??'work/build-cache/stk3-m/ui');
const evidence=resolve(process.env.MOMO_QA_EVIDENCE??'docs/qa/stk/stk3-m/ui');
for(const key of ['TEMP','TMP','TMPDIR'])process.env[key]=cache;
await mkdir(cache,{recursive:true});await mkdir(evidence,{recursive:true});
const port=Number(process.env.MOMO_QA_PORT);
assert.ok(Number.isInteger(port)&&port>0&&port<=65535,'请通过 MOMO_QA_PORT 提供合法端口');
const require=createRequire(import.meta.url);
const {chromium}=require(join(process.env.MOMO_QA_NODE_MODULES??'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules','playwright'));
const JSZip=require('jszip');
const origin=`http://127.0.0.1:${port}`,checks=[],errors=[],blocked=[],screenshots=[],facts=[];
// 不替换生成/运行边界：开发模型本身必须保证不会联网。
const server=await createServer({root,configFile:false,cacheDir:join(cache,'vite'),logLevel:'error',esbuild:{jsx:'automatic'},optimizeDeps:{entries:['scripts/qa/mock-provider-ui.html'],noDiscovery:true,include:['react','react/jsx-runtime','react/jsx-dev-runtime','react-dom','react-dom/client','zustand','zustand/shallow','zustand/react/shallow','nanoid','ag-psd','jszip','@xyflow/react','@tauri-apps/api/core','@tauri-apps/api/path','@tauri-apps/api/event','@tauri-apps/api/app','@tauri-apps/api/window','@tauri-apps/plugin-dialog','@tauri-apps/plugin-fs','@tauri-apps/plugin-store','@tauri-apps/plugin-http','@tauri-apps/plugin-opener','@tauri-apps/plugin-updater','@tauri-apps/plugin-process','@crabnebula/tauri-plugin-drag','pdfjs-dist','pdf-lib','opencc-js','opencc-js/t2cn']},server:{host:'127.0.0.1',port,strictPort:true,open:false,hmr:false,watch:{ignored:['**/work/**','**/docs/**','**/src-tauri/**']}}});
let browser,page;
const snapshot=()=>page.evaluate(()=>window.mockUi.snapshot());
const check=async(name,run)=>{try{await run();checks.push({name,passed:true});console.log('PASS '+name);}catch(error){checks.push({name,passed:false,error:error.stack,visible:(await page.locator('body').innerText().catch(()=>'')).slice(0,7000),state:await snapshot().then(state=>({nodes:state.nodes.map(node=>({id:node.id,type:node.type,status:node.data.status,error:node.data.error,modelId:node.data.modelId,results:node.data.results?.map(src=>src.slice(0,60))})),errors:state.errors,preferences:state.preferences,transitions:state.transitions})).catch(()=>null)});console.error('FAIL '+name+': '+error.message);throw error;}};
const settle=()=>page.evaluate(async()=>{await Promise.all(document.getAnimations().filter(animation=>animation.effect?.getComputedTiming().iterations!==Infinity).map(animation=>animation.finished.catch(()=>{})));for(let i=0;i<5;i++)await new Promise(requestAnimationFrame);});
const currentNode=async id=>(await snapshot()).nodes.find(node=>node.id===id);
const option=label=>page.locator('.pop-item').filter({has:page.locator('.pi-label').filter({hasText:new RegExp('^'+label+'(?:\\s|$)')})});
const selectModel=async(label,id)=>{
 await page.locator('.gen-panel:visible .model-picker .pop-trigger').click();
 await option(label).click();
 await page.waitForFunction(({id,label})=>window.mockUi.snapshot().nodes.find(node=>node.id===id)?.data.modelId==='momo-test::'+label,{id,label});
};
const generate=async(id,status='done')=>{
 const node=await currentNode(id);assert.ok(node?.data.modelId?.startsWith('momo-test::'),'运行前必须显式选择测试模型');
 const callsBefore=Object.values((await snapshot()).usage).reduce((sum,row)=>sum+row.calls,0);
 await page.locator('.gen-panel:visible .gd-send').click();
 await page.waitForFunction(({id,status,callsBefore})=>{const state=window.mockUi.snapshot(),value=state.nodes.find(node=>node.id===id)?.data.status,calls=Object.values(state.usage).reduce((sum,row)=>sum+row.calls,0);return calls>callsBefore&&(value===status||value==='error');},{id,status,callsBefore},{timeout:90000});
 const finished=await currentNode(id);assert.equal(finished.data.status,status,finished.data.error); 
};
const openSettings=async()=>{await page.getByRole('button',{name:'开发者设置',exact:true}).click();await page.getByTestId('mock-provider-settings').waitFor();return page.getByTestId('mock-provider-settings');};
const closeSettings=async()=>{await page.getByRole('dialog',{name:'设置',exact:true}).getByRole('button',{name:'关闭',exact:true}).click();};
const shot=async(name)=>{if(!name.includes('failure'))await page.waitForFunction(()=>document.querySelectorAll('.toast').length===0,null,{timeout:12000});await settle();const file=name+'.png';await page.screenshot({path:join(evidence,file),animations:'disabled',fullPage:true});screenshots.push(file);const overflow=await page.locator('.pop-layer').evaluateAll(elements=>elements.map(element=>{const r=element.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:innerWidth,height:innerHeight};}).filter(row=>row.left<0||row.right>row.width+1||row.top<0||row.bottom>row.height+1));assert.deepEqual(overflow,[],name+' 浮层不能超出窗口');};
const pngFacts=async src=>page.evaluate(async src=>{const image=new Image();image.src=src;await image.decode();const canvas=document.createElement('canvas');canvas.width=image.naturalWidth;canvas.height=image.naturalHeight;const ctx=canvas.getContext('2d');ctx.drawImage(image,0,0);const data=ctx.getImageData(0,0,canvas.width,canvas.height).data;let transparent=0,solid=0;for(let i=3;i<data.length;i+=4){if(data[i]===0)transparent++;if(data[i]>=250)solid++;}return {width:canvas.width,height:canvas.height,transparent,solid};},src);
try{
 await server.listen();
 browser=await chromium.launch({headless:true,executablePath:process.env.MOMO_QA_CHROME??'C:/Program Files/Google/Chrome/Application/chrome.exe',downloadsPath:join(cache,'downloads'),args:['--disk-cache-dir='+join(cache,'chrome-cache')]});
 page=await browser.newPage({viewport:{width:1280,height:1050},acceptDownloads:true});page.setDefaultTimeout(15000);
 page.on('pageerror',error=>errors.push(error.stack??error.message));
 await page.route('**/*',route=>route.request().url().startsWith(origin+'/')||/^(data:|blob:)/.test(route.request().url())?route.continue():(blocked.push(route.request().url()),route.abort()));
 await page.goto(origin+'/scripts/qa/mock-provider-ui.html',{waitUntil:'domcontentloaded',timeout:120000});
 await page.waitForFunction(()=>window.mockUi);await page.locator('.gen-panel:visible .model-picker').waitFor();
 await check('设置默认关闭，打开开关后服务商立即出现在模型下拉',async()=>{
  const before=await snapshot();assert.equal(before.preferences.enabled,false);assert.equal(before.providers.some(provider=>provider.id==='momo-test'),false);
  const card=await openSettings();assert.match(await card.innerText(),/只在开发版出现/);const toggle=card.getByRole('switch',{name:'显示测试服务商',exact:true});assert.equal(await toggle.getAttribute('aria-checked'),'false');
  await toggle.click();await page.waitForFunction(()=>window.mockUi.snapshot().providers.some(provider=>provider.id==='momo-test'));
  const delay=card.getByLabel('测试延迟秒数',{exact:true});assert.equal(await delay.inputValue(),'2');await delay.fill('0');await delay.blur();
  assert.equal((await snapshot()).preferences.delaySeconds,0);await closeSettings();await selectModel('测试生图','mock-image');
 });
 await check('宫格3乘3与4乘4、透明与键色的全部切片均无测试水印，单图仍保留',async()=>{
  const rows=await page.evaluate(async()=>{
   const api=window.mockUi,rows=[];
   // 检查水印底板本身。半透明深蓝覆在透明底或品红键色上会生成这两种颜色。
   // Chromium 在半透明曲线边缘偶尔生成独立的黑灰点，不能把它们判为水印。
   const watermarkColors=[[35,45,65],[68,38,94]];
   const ink=image=>{
    let count=0;
    for(let p=0;p<image.data.length;p+=4){
     if(image.data[p+3]<200)continue;
     if(watermarkColors.some(color=>color.every((value,channel)=>Math.abs(value-image.data[p+channel])<=3)))count++;
    }
    return count;
   };
   for(const n of [3,4])for(const background of ['transparent','key']){
    const options={n,background,...(background==='key'?{keyColor:'#FF00FF'}:{})};
    const [src]=await api.imageService({prompt:`隐形${n}×${n}宫格，${background==='key'?'背景纯色#FF00FF':'透明背景'}`,size:'768x768',n:1,...(background==='transparent'?{background:'transparent'}:{})},background==='transparent'?'测试生图（透明）':'测试生图');
    const split=await api.splitStickerImage(src,options),counts=[];
    for(const cell of split.cells)counts.push(ink(await api.readImagePixels(cell.src)));
    rows.push({n,background,method:split.method,cells:split.cells.length,watermarkPixels:counts,sheetWatermarkPixels:ink(await api.readImagePixels(src))});
   }
   const [single]=await api.imageService({prompt:'独立单图',size:'768x768',n:1,background:'transparent'},'测试生图（透明）');
   return {rows,singleWatermarkPixels:ink(await api.readImagePixels(single))};
  });
  facts.push({name:'grid-watermark',...rows});
  for(const row of rows.rows){assert.equal(row.method,'object');assert.equal(row.cells,row.n*row.n);assert.equal(row.sheetWatermarkPixels,0,'整幅宫格不画水印');assert.deepEqual(row.watermarkPixels,Array(row.n*row.n).fill(0),'任何表情切片都不应包含水印像素');}
  assert.ok(rows.singleWatermarkPixels>100,'非宫格单图继续绘制原水印');
 });
 await check('真实生图节点返回本地图片，并有测试角标、提示与资产标签',async()=>{
  await generate('mock-image');const state=await snapshot(),node=state.nodes.find(node=>node.id==='mock-image');assert.equal(node.data.results.length,1);assert.match(node.data.results[0],/^data:image\/png;base64,/);
  const pixel=await pngFacts(node.data.results[0]);assert.equal(pixel.width,512);assert.equal(pixel.height,512);assert.ok(pixel.solid>0);facts.push({name:'image',...pixel});
  const badge=page.locator('[data-id="mock-image"] .res-badge').filter({hasText:/^测试$/});await badge.waitFor();assert.match(await badge.getAttribute('title'),/测试服务商生成，未调用任何模型/);
  await page.waitForFunction(()=>window.mockUi.snapshot().assets.some(asset=>asset.gen?.modelId?.startsWith('momo-test::')));
  const asset=(await snapshot()).assets.find(asset=>asset.gen?.modelId?.startsWith('momo-test::'));assert.ok(asset.tags.includes('测试模型'));
  const mockRows=Object.entries((await snapshot()).usage).filter(([key])=>key.includes('|momo-test|'));assert.equal(mockRows.length,1);assert.equal(mockRows[0][1].calls,1);assert.equal(mockRows[0][1].estCost,0);
 });
 await check('多张结果遵守张数并成组收录，已有日预算超额仍可免费运行',async()=>{
  await page.evaluate(()=>{window.mockUi.overBudget();window.mockUi.image({modelId:'momo-test::测试生图',count:3});});await generate('mock-image');
  await page.waitForFunction(()=>window.mockUi.snapshot().assets.filter(asset=>asset.gen?.modelId==='momo-test::测试生图').length>=4);
  const state=await snapshot(),node=state.nodes.find(node=>node.id==='mock-image');assert.equal(node.data.results.length,3);assert.equal(state.todayCost,10);
  const assets=state.assets.filter(asset=>node.data.results.includes(asset.path)||asset.nodeId==='mock-image').filter(asset=>asset.groupId);const groups=new Map();for(const asset of assets){const list=groups.get(asset.groupId)??[];list.push(asset);groups.set(asset.groupId,list);}const batch=[...groups.values()].find(rows=>rows.length===3);assert.ok(batch,'同次三张生成结果应归入同一个资产组');assert.equal(new Set(batch.map(asset=>asset.groupSlot)).size,3);assert.ok(batch.every(asset=>asset.tags.includes('测试模型')));
 });
 await check('资产库可隐藏测试结果，同时保留普通本地参考资产',async()=>{
  await page.evaluate(()=>window.mockUi.addReferenceAsset());await page.getByTitle(/^资产库/).click();await page.locator('.assetlib-mask').waitFor();assert.ok(await page.locator('.al-grid .a-card').count()>1);
  await page.getByRole('button',{name:'测试结果筛选',exact:true}).click();await option('隐藏测试结果').click();await page.waitForFunction(()=>document.querySelectorAll('.al-grid .a-card').length===1);assert.match(await page.locator('.al-grid').innerText(),/本地参考/);assert.doesNotMatch(await page.locator('.al-grid').innerText(),/测试模型/);
  await page.getByRole('button',{name:'测试结果筛选',exact:true}).click();await option('包含测试结果').click();assert.ok(await page.locator('.al-grid .a-card').count()>1);await page.getByRole('button',{name:'关闭资产库',exact:true}).click();
 });
 await check('第一次失败会显示节点错误与报错中心，手动重试成功',async()=>{
  const card=await openSettings();await card.getByRole('button',{name:'失败方式',exact:true}).click();await option('第一次失败后成功').click();await closeSettings();
  await page.evaluate(()=>window.mockUi.image({modelId:'momo-test::测试生图',prompt:'失败模拟与手动重试'}));await generate('mock-image','error');
  const state=await snapshot(),node=state.nodes.find(node=>node.id==='mock-image');assert.match(node.data.error,/失败|错误|429|503/);await page.locator('[data-id="mock-image"] .mnode-err').waitFor();assert.ok(state.errors.some(error=>error.message.includes(node.data.error)));
  await page.getByTitle(/^报错中心/).click();await page.locator('.ep-list').waitFor();assert.match(await page.locator('.ep-list').innerText(),/失败|错误|429|503/);await shot('first-failure-error-center');await page.getByTitle(/^报错中心/).click();
  await generate('mock-image');assert.equal((await currentNode('mock-image')).data.error,undefined);await page.evaluate(()=>window.mockUi.setPrefs({failureMode:'none'}));
 });
 await check('表情包模板通过测试模型实际生成，按对象拆出9张并显示本地配字',async()=>{
  await page.getByRole('button',{name:'准备表情参考图',exact:true}).click();await page.evaluate(()=>window.mockUi.openTemplates());await page.getByRole('group',{name:'AI 模板分类'}).waitFor();await page.getByRole('button',{name:'表情包 · 9 个',exact:true}).click();
  const card=page.getByRole('group',{name:'表情包设置'});await card.waitFor();await card.getByRole('group',{name:'绘画模型'}).getByRole('button').click();await option('测试生图（透明）').click();
  const captions=card.getByRole('switch',{name:'给表情配字',exact:true});assert.equal(await captions.getAttribute('aria-checked'),'false');await captions.click();await card.getByLabel('第 1 个配字',{exact:true}).fill('收到');
  await card.getByRole('button',{name:'创建生成节点',exact:true}).click();await page.waitForFunction(()=>window.mockUi.snapshot().nodes.some(node=>node.type==='imageGen'));
  const generated=(await snapshot()).nodes.find(node=>node.type==='imageGen');assert.equal(generated.data.gridPresetId,'sticker9');assert.equal(generated.data.modelId,'momo-test::测试生图（透明）');assert.equal(generated.data.background,'transparent');
  await page.evaluate(id=>window.mockUi.show(id),generated.id);await generate(generated.id);const output=(await currentNode(generated.id)).data.results[0],alpha=await pngFacts(output);assert.ok(alpha.transparent>0&&alpha.solid>0);facts.push({name:'sticker-sheet',...alpha});
  await page.evaluate(id=>window.mockUi.splitSession(id),generated.id);await page.getByRole('button',{name:'拆出表情',exact:true}).click();await page.waitForFunction(()=>!!window.mockUi.group());
  const state=await snapshot(),group=state.nodes.find(node=>node.type==='group'&&node.data.stickerPack);assert.equal(group.data.storyOrder.length,9);const members=group.data.storyOrder.map(id=>state.nodes.find(node=>node.id===id));assert.ok(members.every(node=>node.parentId===group.id&&node.data.stickerSplit.method==='object'));assert.equal(members[0].data.caption.text,'收到');assert.ok(members.every(node=>node.data.caption?.fontUsed));
  for(const member of members){const pixel=await pngFacts(member.data.src);assert.ok(pixel.transparent>0&&pixel.solid>0);}
  await page.evaluate(id=>window.mockUi.show(id),group.id);await page.locator('.sticker-split-note').first().waitFor();assert.equal(await page.locator('.sticker-split-note').count(),9);assert.ok((await page.locator('.sticker-split-note').allTextContents()).every(text=>text.includes('已配字')));
 });
 await check('表情包图片包可导出9张真正透明PNG',async()=>{
  const group=await page.evaluate(()=>window.mockUi.group());await page.locator(`[data-id="${group.id}"]`).hover({position:{x:12,y:12}});await page.getByRole('button',{name:'导出图片包',exact:true}).waitFor();
  const [download]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:'导出图片包',exact:true}).click()]);const zip=await JSZip.loadAsync(await readFile(await download.path()));const names=Object.keys(zip.files).filter(name=>!zip.files[name].dir);assert.equal(names.length,9);assert.equal(new Set(names).size,9);assert.ok(names.every(name=>name.endsWith('.png')));
  for(const name of names){const bytes=await zip.file(name).async('uint8array');assert.deepEqual([...bytes.slice(0,8)],[137,80,78,71,13,10,26,10]);const pixel=await pngFacts('data:image/png;base64,'+Buffer.from(bytes).toString('base64'));assert.ok(pixel.transparent>0&&pixel.solid>0);}
 });
 if(!process.env.MOMO_QA_SKIP_SHOTS)for(const theme of ['light','dark','black'])for(const width of [1280,760]){
  await page.setViewportSize({width,height:1050});await page.evaluate(theme=>{window.mockUi.theme(theme);window.mockUi.show(window.mockUi.group().id);},theme);await settle();await shot(`sticker-group-${theme}-${width}`);
  await openSettings();await shot(`developer-settings-${theme}-${width}`);await closeSettings();
 }
 await check('视频节点经真实运行器生成本地可播放WebM并标为测试结果',async()=>{
  await page.setViewportSize({width:1280,height:1050});await page.getByRole('button',{name:'准备视频节点',exact:true}).click();await selectModel('测试视频','mock-video');await generate('mock-video');
  const state=await snapshot(),node=state.nodes.find(node=>node.id==='mock-video');assert.ok(node.data.resultUrl);const media=await page.evaluate(async src=>{const response=await fetch(src),bytes=new Uint8Array(await response.arrayBuffer());const video=document.createElement('video');video.preload='auto';video.muted=true;video.src=src;await new Promise((resolve,reject)=>{const timeout=setTimeout(()=>reject(Error('视频无法解码')),15000);video.onloadeddata=()=>{clearTimeout(timeout);resolve();};video.onerror=()=>{clearTimeout(timeout);reject(Error('视频解码失败'));};});return {header:[...bytes.slice(0,4)],size:bytes.length,width:video.videoWidth,height:video.videoHeight,duration:Number.isFinite(video.duration)?video.duration:null};},node.data.resultUrl);assert.deepEqual(media.header,[26,69,223,163]);assert.ok(media.size>100&&media.width>0&&media.height>0);assert.ok(Math.abs(media.width/media.height-16/9)<.03);facts.push({name:'video',...media});
  const badge=page.locator('[data-id="mock-video"] .res-badge').filter({hasText:/^测试$/});await badge.waitFor();assert.match(await badge.getAttribute('title'),/测试服务商生成，未调用任何模型/);await shot('test-video-result');
 });
 await check('真实服务层：动图逐帧解码、SVG清洗、参考图、透明与宫格、取消和失败、视频备用样片',async()=>{
  const details=await page.evaluate(async()=>{
   const api=window.mockUi,ensure=(condition,message)=>{if(!condition)throw Error(message);},saved={...api.prefs()},result={gifs:[],grids:[],failures:[]};
   const tiny={prompt:'本地测试服务规格核验',size:'96x64',n:1};
   const hash=bytes=>{let value=2166136261;for(const byte of bytes)value=Math.imul(value^byte,16777619)>>>0;return value;};
   const summarize=image=>{const alpha=new Set(),samples=[];for(let p=3;p<image.data.length;p+=4)alpha.add(image.data[p]);return {width:image.width,height:image.height,alpha:[...alpha].sort((a,b)=>a-b)};};
   const rejected=async(operation,label)=>{try{await operation();throw Error(label+'未按预期失败');}catch(error){if(error.message===label+'未按预期失败')throw error;return {name:error.name,message:error.message};}};
   try{
    api.setPrefs({enabled:true,delaySeconds:0,failureMode:'none',seed:17});
    for(const frames of [2,16]){
     const [src]=await api.imageService({...tiny,outputFormat:'gif',gifFrameCount:frames,gifFrameMs:60,gifSize:'inherit'});ensure(src.startsWith('data:image/gif;base64,'),'GIF结果MIME必须正确');
     ensure(typeof ImageDecoder==='function'&&await ImageDecoder.isTypeSupported('image/gif'),'当前浏览器需要原生GIF解码能力');
     const decoder=new ImageDecoder({data:new Uint8Array(await (await fetch(src)).arrayBuffer()),type:'image/gif',preferAnimation:true});
     try{
      await decoder.completed;await decoder.tracks.ready;ensure(decoder.tracks.selectedTrack.frameCount===frames,'GIF实际帧数必须等于请求帧数');const hashes=[],times=[];
      const canvas=document.createElement('canvas');canvas.width=96;canvas.height=64;const ctx=canvas.getContext('2d');
      for(let frameIndex=0;frameIndex<frames;frameIndex++){const {image}=await decoder.decode({frameIndex,completeFramesOnly:true});try{ensure(image.displayWidth===96&&image.displayHeight===64,'GIF帧尺寸必须为96×64');ctx.clearRect(0,0,96,64);ctx.drawImage(image,0,0);hashes.push(hash(ctx.getImageData(0,0,96,64).data));times.push(image.duration);ensure(image.duration===60000,'GIF实际每帧时长必须为60毫秒');}finally{image.close();}}
      ensure(new Set(hashes).size>1,'GIF必须包含真实变化的画面');result.gifs.push({frames,hashes,frameDurationUs:times});canvas.width=canvas.height=1;
     }finally{decoder.close();}
    }
    const [svgSrc]=await api.imageService({...tiny,prompt:'<script>alert(1)</script><image href="https://bad.invalid/a">',outputFormat:'svg'});
    ensure(svgSrc.startsWith('data:image/svg+xml;base64,'),'SVG结果MIME必须正确');const svg=await (await fetch(svgSrc)).text(),documentSvg=new DOMParser().parseFromString(svg,'image/svg+xml');
    ensure(documentSvg.querySelectorAll('parsererror,script,foreignObject,iframe').length===0,'SVG必须是可解析且无可执行子树的图形');ensure(![...documentSvg.querySelectorAll('*')].some(element=>[...element.attributes].some(attribute=>/^on/i.test(attribute.name)||/^(?:https?:|javascript:)/i.test(attribute.value)&&attribute.name!=='xmlns')),'SVG不得携带事件或外链');ensure(api.sanitizeSvg(svg)===svg,'服务返回SVG必须已经经过共享清洗器');ensure(svg.includes('测试模型'),'SVG必须保留测试模型标识');result.svg={length:svg.length,sanitized:true};
    const reference=document.createElement('canvas');reference.width=96;reference.height=64;const referenceCtx=reference.getContext('2d');referenceCtx.fillStyle='#d03040';referenceCtx.fillRect(0,0,48,64);referenceCtx.fillStyle='#3050c0';referenceCtx.fillRect(48,0,48,64);
    const [edited]=await api.imageService({...tiny,size:'192x128',operation:'edit',refImages:[reference.toDataURL('image/png')]});const referencePixels=await api.readImagePixels(edited),left=(55*192+20)*4,right=(55*192+170)*4;
    ensure(referencePixels.width===192&&referencePixels.height===128,'参考图应按请求尺寸缩放');ensure(referencePixels.data[left]>referencePixels.data[left+2]+40&&referencePixels.data[right+2]>referencePixels.data[right]+40,'编辑样图应保留第一张参考图左右色块特征');result.reference={size:[192,128],left:[...referencePixels.data.slice(left,left+4)],right:[...referencePixels.data.slice(right,right+4)]};reference.width=reference.height=1;
    const [transparent]=await api.imageService({...tiny,size:'256x256',background:'transparent'},'测试生图（透明）');const alpha=summarize(await api.readImagePixels(transparent));ensure(JSON.stringify(alpha.alpha)==='[0,254]','透明PNG的Alpha必须且只能为0或254');result.transparent=alpha;
    for(const spec of [{n:3,background:'key',keyColor:'#FF00FF',size:'480x480'},{n:4,background:'transparent',size:'512x512'}]){
     const [src]=await api.imageService({prompt:`隐形${spec.n}×${spec.n}宫格，${spec.background==='key'?'背景纯色'+spec.keyColor:'透明背景'}`,size:spec.size,n:1,...(spec.background==='transparent'?{background:'transparent'}:{})},spec.background==='transparent'?'测试生图（透明）':'测试生图');
     const sourcePixels=await api.readImagePixels(src),sourceAlpha=summarize(sourcePixels);ensure(sourceAlpha.alpha.every(value=>value===0||value===254),'宫格源图Alpha必须为0/254');const split=await api.splitStickerImage(src,{n:spec.n,background:spec.background,...(spec.keyColor?{keyColor:spec.keyColor}:{})});ensure(split.method==='object','宫格必须通过真实按对象拆分');ensure(split.cells.length===spec.n*spec.n,'宫格必须切出n²个结果');
     for(const cell of split.cells){const summary=summarize(await api.readImagePixels(cell.src));ensure(summary.alpha.includes(0)&&summary.alpha.some(value=>value>=250),'每个切片均需有透明背景和不透明主体');}
     result.grids.push({n:spec.n,background:spec.background,method:split.method,cells:split.cells.length,sourceAlpha:sourceAlpha.alpha});
    }
    const progress=[];api.setPrefs({delaySeconds:.3});let start=performance.now();await api.imageService({...tiny,size:'64x48',onProgress:message=>progress.push(message)});const elapsed=performance.now()-start;ensure(elapsed>=250&&progress.length>=2&&progress.some(message=>message.includes('100%')),'延迟应实际等待并持续回报进度');result.delay={elapsed,progress};
    api.setPrefs({delaySeconds:.6});const controller=new AbortController(),cancelProgress=[],timer=setTimeout(()=>controller.abort(),25);let cancel;
    try{cancel=await rejected(()=>api.imageService({...tiny,size:'64x48',signal:controller.signal,onProgress:message=>cancelProgress.push(message)}),'取消');}finally{clearTimeout(timer);}ensure(cancel.name==='AbortError'&&cancelProgress.length>0,'延迟中的取消必须抛出AbortError且不能返回图片');result.cancel=cancel;
    api.setPrefs({delaySeconds:0,failureMode:'always'});for(let index=0;index<2;index++){const failure=await rejected(()=>api.imageService({...tiny,size:'64x48'}),'总是失败');ensure(/生成失败.*503/.test(failure.message),'总是失败应使用真实格式中文错误');result.failures.push(failure);}
    api.setPrefs({failureMode:'timeout'});start=performance.now();const timeout=await rejected(()=>api.imageService({...tiny,size:'64x48',timeoutMs:25}),'超时');ensure(/生成超时/.test(timeout.message)&&performance.now()-start>=20,'超时模拟必须等待并返回中文超时错误');result.timeout=timeout;
    const trace=async()=>{api.setPrefs({failureMode:'none'});api.setPrefs({failureMode:'random',seed:17});const rows=[];for(let index=0;index<12;index++){try{await api.imageService({...tiny,size:'64x48',prompt:'随机失败序列'+index});rows.push('success');}catch(error){ensure(/生成失败.*503/.test(error.message),'随机失败只允许预期模拟错误');rows.push('failure');}}return rows;};const first=await trace(),second=await trace();ensure(JSON.stringify(first)===JSON.stringify(second),'同一种子的随机失败序列必须可复现');ensure(first.includes('failure')&&first.includes('success'),'随机失败序列必须同时覆盖成功与失败');result.random=first;
    api.setPrefs({failureMode:'none',delaySeconds:0});const descriptor=Object.getOwnPropertyDescriptor(window,'MediaRecorder'),reports=[],videoProgress=[];let clip;
    try{Object.defineProperty(window,'MediaRecorder',{configurable:true,writable:true,value:undefined});clip=await api.videoService({prompt:'备用样片测试',duration:'2',aspect:'16:9',onProgress:message=>videoProgress.push(message),onSpecApplied:report=>reports.push(report)});}finally{if(descriptor)Object.defineProperty(window,'MediaRecorder',descriptor);else delete window.MediaRecorder;}
    const video=document.createElement('video');video.preload='auto';video.muted=true;const loaded=new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('备用样片解码超时')),15000);video.onloadeddata=()=>{clearTimeout(timer);resolve();};video.onerror=()=>{clearTimeout(timer);reject(Error('备用样片解码失败'));};});video.src=clip;await loaded;
    try{ensure(video.videoWidth===320&&video.videoHeight===180&&Math.abs(video.duration-2)<.25,'备用样片须可解码且为320×180、2秒、16:9');const preview=document.createElement('canvas');preview.width=320;preview.height=180;const ctx=preview.getContext('2d');ctx.drawImage(video,0,0);const pixels=ctx.getImageData(180,110,140,70).data;let watermarkInk=0;for(let p=0;p<pixels.length;p+=4)if(pixels[p]<100&&pixels[p+1]<100&&pixels[p+2]<100)watermarkInk++;ensure(watermarkInk>20,'备用样片右下角应有可见水印');ensure(videoProgress.some(message=>message.includes('本地测试样片'))&&reports.some(report=>report.durationSec===2),'备用路线必须如实回报本地样片和规格');result.fallbackVideo={width:video.videoWidth,height:video.videoHeight,duration:video.duration,watermarkInk,reports,progress:videoProgress};preview.width=preview.height=1;}finally{video.removeAttribute('src');video.load();}
    const recorderDescriptor=Object.getOwnPropertyDescriptor(window,'MediaRecorder'),capture=HTMLCanvasElement.prototype.captureStream,tracks=[];
    try{
     HTMLCanvasElement.prototype.captureStream=function(...args){const stream=capture.apply(this,args);tracks.push(...stream.getTracks());return stream;};
     class UnavailableRecorder { static isTypeSupported(){return true;} constructor(){throw Error('模拟录制器初始化失败');} }
     Object.defineProperty(window,'MediaRecorder',{configurable:true,writable:true,value:UnavailableRecorder});
     const fallback=await api.videoService({prompt:'录制器初始化失败后的资源释放',duration:'2',aspect:'16:9'});ensure(/^data:video\/webm;base64,/.test(fallback),'初始化失败仍应返回本地样片');ensure(tracks.length>0&&tracks.every(track=>track.readyState==='ended'),'录制器初始化失败必须停止已创建的视频轨道');result.recorderFailure={tracks:tracks.length,allEnded:true};
    }finally{HTMLCanvasElement.prototype.captureStream=capture;if(recorderDescriptor)Object.defineProperty(window,'MediaRecorder',recorderDescriptor);else delete window.MediaRecorder;}
   }finally{api.setPrefs(saved);}
   return result;
  });
  facts.push({name:'service-media',...details});
 });
 await check('无页面异常、外部网络请求或付费记录',async()=>{assert.deepEqual(errors,[]);assert.deepEqual(blocked,[]);const state=await snapshot();for(const [key,row] of Object.entries(state.usage))if(key.includes('|momo-test|'))assert.equal(row.estCost,0);});
}finally{
 await writeFile(join(evidence,'results.json'),JSON.stringify({checks,errors,blocked,screenshots,facts},null,2));
 await browser?.close();await server.close();
}
console.log(JSON.stringify({passed:checks.filter(check=>check.passed).length,total:checks.length,evidence}));
process.exitCode=checks.some(check=>!check.passed)||errors.length||blocked.length?1:0;



