/** 表情包：真实模板配置、像素拆组与 ZIP 下载；所有模型执行边界拒绝运行。 */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {createServer} from './qa/p13-integ-vite.mjs';
const root=process.cwd(),cache=resolve(process.env.MOMO_QA_CACHE??'work/build-cache/stk-preset/ui');
const evidence=resolve(process.env.MOMO_QA_EVIDENCE??'work/build-cache/stk-preset/ui/evidence');
for(const key of ['TEMP','TMP','TMPDIR'])process.env[key]=cache;
await mkdir(cache,{recursive:true});await mkdir(evidence,{recursive:true});
const port=Number(process.env.MOMO_QA_PORT);
assert.ok(Number.isInteger(port)&&port>0&&port<=65535,'通过 MOMO_QA_PORT 提供合法端口');
const require=createRequire(import.meta.url),{chromium}=require(join(process.env.MOMO_QA_NODE_MODULES??'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules','playwright'));
const JSZip=require('jszip');
const origin=`http://127.0.0.1:${port}`,checks=[],errors=[],blocked=[],screenshots=[],layoutChecks=[];
const stop=`const stop=(...args)=>{(globalThis.__stickerExecutions??=[]).push(args);throw Error('禁止表情包界面测试调用模型执行边界')};`;
const runner=stop+`export const runFlow=stop,runCurrentNode=stop,runCanvasTaskNode=stop,llmTextTransform=stop,runImageGen=stop,runEnhanceLocal=stop,runVectorize=stop,runVideoGen=stop,runComfy=stop,runLlmText=stop,runRelight=stop,runMultiAngle=stop,runAudioGen=stop,runVideoDub=stop,runVideoEnhance=stop,runAllFlows=stop;export const collectUpstreamParts=()=>[],collectUpstream=()=>({texts:[],images:[],videos:[],audios:[]}),orderedInEdges=()=>[],readCanvasNodeOutput=collectUpstream,imagePromptInput=()=>({prompt:'',images:[]}),flowRunNodeIds=()=>[],isNodeDirty=()=>false,collectImageRefsFor=()=>[],RUNNABLE_KINDS=[];`;
const server=await createServer({root,configFile:false,cacheDir:join(cache,'vite'),logLevel:'error',esbuild:{jsx:'automatic'},optimizeDeps:{entries:['scripts/qa/sticker-ui.html']},server:{host:'127.0.0.1',port,strictPort:true,open:false,hmr:false,watch:{ignored:['**/work/**','**/docs/**','**/src-tauri/**']}},plugins:[{name:'sticker-ui-model-boundaries',enforce:'pre',resolveId(id,importer){const path=id.replaceAll('\\','/');if((path==='../../core/runner'||path==='./runner'||path==='../runner')&&importer?.replaceAll('\\','/').includes('/src/'))return '\0sticker:runner';if((path==='./imageGeneration'||path==='../imageGeneration')&&importer?.replaceAll('\\','/').includes('/src/'))return '\0sticker:image';},load(id){if(id==='\0sticker:runner')return runner;if(id==='\0sticker:image')return stop+'export const generateImage=stop;';}}]});
let browser,page;
const check=async(name,run)=>{try{await run();checks.push({name,passed:true});console.log('PASS '+name);}catch(e){const visible=await page.locator('body').innerText().catch(()=>''),state=await page.evaluate(()=>window.stickerUi?.snapshot()).catch(()=>null);checks.push({name,passed:false,error:e.stack,visible,state});console.error('FAIL '+name+': '+e.message+'\n页面：'+visible.slice(0,2000));}};
const settle=()=>page.evaluate(async()=>{await Promise.all(document.getAnimations().filter(animation=>animation.effect?.getComputedTiming().iterations!==Infinity).map(animation=>animation.finished.catch(()=>{})));for(let i=0;i<5;i++)await new Promise(requestAnimationFrame);});
const snapshot=()=>page.evaluate(()=>window.stickerUi.snapshot());
const openTemplates=async()=>{await page.evaluate(()=>window.stickerUi.openTemplates());await page.getByRole('group',{name:'AI 模板分类'}).waitFor();};
const settings=()=>page.getByRole('group',{name:'表情包设置'});
const labelsFit=async(label)=>{await settle();const rows=await page.getByRole('group',{name:'AI 模板分类'}).locator('.ai-label').evaluateAll(elements=>elements.filter(element=>/^表情包 · (9|16) 个$/.test(element.textContent??'')).map(element=>({text:element.textContent,width:element.clientWidth,contentWidth:element.scrollWidth})));assert.equal(rows.length,2);for(const row of rows)assert.ok(row.width>0&&row.contentWidth<=row.width,`${label} ${row.text} 应完整显示：${JSON.stringify(row)}`);layoutChecks.push({label,kind:'template-labels',rows});};
const cardFits=async(label)=>{await settle();const dimensions=await settings().evaluate(element=>{const card=element.getBoundingClientRect(),outer=element.closest('.pop-layer'),box=outer.getBoundingClientRect(),css=getComputedStyle(outer);return {cardWidth:card.width,outerWidth:box.width,decoration:['paddingLeft','paddingRight','borderLeftWidth','borderRightWidth'].reduce((sum,key)=>sum+parseFloat(css[key]||'0'),0)};});assert.ok(Math.abs(dimensions.outerWidth-dimensions.cardWidth-dimensions.decoration)<1,`${label} 浮层宽度应只包含设置卡及自身内边距：${JSON.stringify(dimensions)}`);layoutChecks.push({label,kind:'settings-width',...dimensions});};
const rowsDoNotOverlap=async(label,cols)=>{await settle();const current=await page.evaluate(()=>window.stickerUi.group());assert.equal(current.data.storyCols,cols);const boxes=await page.locator('.react-flow__node-image').evaluateAll(elements=>elements.map(element=>{const r=element.getBoundingClientRect();return {id:element.getAttribute('data-id'),left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,height:r.height};}));assert.equal(boxes.length,9);const byId=new Map(boxes.map(box=>[box.id,box])),ordered=current.data.storyOrder.map(id=>byId.get(id));assert.ok(ordered.every(box=>box?.width>0&&box.height>0),'读取全部真实图片节点的实测尺寸');for(let index=0;index<ordered.length;index++)for(let next=index+1;next<ordered.length;next++){const a=ordered[index],b=ordered[next];if(Math.floor(index/cols)!==Math.floor(next/cols))assert.ok(a.bottom<=b.top,`${label} 上下行（含拆分说明）不应相交：${JSON.stringify({a,b})}`);else assert.ok(a.right<=b.left,`${label} 同行图片应保留间距`);}layoutChecks.push({label,kind:'group-rows',cols,boxes});};
const setColumns=async(cols)=>{await page.locator('[aria-label="拆出的表情包"]').hover();await page.getByRole('button',{name:'每行格数',exact:true}).click();await page.getByRole('button',{name:`每行 ${cols} 格`,exact:true}).click();await page.waitForFunction(cols=>window.stickerUi.group()?.data.storyCols===cols,cols);};
const pictureAlpha=async(base64)=>page.evaluate(async base64=>{const image=new Image();image.src='data:image/png;base64,'+base64;await image.decode();const c=document.createElement('canvas');c.width=image.naturalWidth;c.height=image.naturalHeight;const ctx=c.getContext('2d');ctx.drawImage(image,0,0);const bytes=ctx.getImageData(0,0,c.width,c.height).data;let transparent=0,opaque=0;const counts=new Map();for(let i=0;i<bytes.length;i+=4){if(bytes[i+3]===0)transparent++;if(bytes[i+3]===255){opaque++;const color='#'+[bytes[i],bytes[i+1],bytes[i+2]].map(v=>v.toString(16).padStart(2,'0')).join('');counts.set(color,(counts.get(color)??0)+1);}}return {width:c.width,height:c.height,transparent,opaque,mainColor:[...counts].sort((a,b)=>b[1]-a[1])[0]?.[0]};},base64);
const shot=async(name)=>{const file=name+'.png';await page.screenshot({path:join(evidence,file),animations:'disabled',fullPage:true});screenshots.push(file);const overflow=await page.locator('.pop-layer').evaluateAll(elements=>elements.map(element=>{const r=element.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:innerWidth,height:innerHeight};}).filter(r=>r.left<0||r.right>r.width+1||r.top<0||r.bottom>r.height+1));assert.deepEqual(overflow,[],name+' 浮层应位于窗口内');};
try{
 await server.listen();browser=await chromium.launch({headless:true,executablePath:process.env.MOMO_QA_CHROME??'C:/Program Files/Google/Chrome/Application/chrome.exe',downloadsPath:join(cache,'downloads'),args:['--disk-cache-dir='+join(cache,'chrome-cache')]});
 page=await browser.newPage({viewport:{width:1280,height:1050},acceptDownloads:true});page.setDefaultTimeout(10000);
 page.on('pageerror',e=>errors.push(e.stack??e.message));
 await page.route('**/*',route=>route.request().url().startsWith(origin+'/')||/^(data:|blob:)/.test(route.request().url())?route.continue():(blocked.push(route.request().url()),route.abort()));
 await page.goto(origin+'/scripts/qa/sticker-ui.html',{waitUntil:'domcontentloaded',timeout:120000});await page.waitForFunction(()=>window.stickerUi);await page.locator('[data-testid="sticker-toolbar"]').waitFor();
 await check('模板面板含 9 个与 16 个表情入口，选中后配置再创建',async()=>{
  await openTemplates();for(const label of ['表情包 · 9 个','表情包 · 16 个'])assert.equal(await page.getByRole('button',{name:label,exact:true}).count(),1);await labelsFit('功能检查');
  await page.getByRole('button',{name:'表情包 · 9 个',exact:true}).click();await settings().waitFor();
  await cardFits('功能检查');
  assert.equal((await settings().getByLabel('表情列表').inputValue()).trim().split(/\r?\n/).length,9);
  assert.match(await settings().innerText(),/透明/);assert.equal((await snapshot()).nodes.filter(n=>n.type==='imageGen').length,0);
 });
 await check('卡片可选择绘画模型并按所选模型显示透明能力',async()=>{
  const picker=settings().getByRole('group',{name:'绘画模型'}).getByRole('button');
  await picker.click();await page.getByRole('button',{name:/^gpt-image-1(?:\s|$)/}).click();
  assert.match(await settings().innerText(),/纯色去底/);assert.match(await settings().innerText(),/不支持.*透明/);
  await picker.click();await page.getByRole('button',{name:/^gpt-image-2\.6-flare(?:\s|$)/}).click();
  assert.match(await settings().innerText(),/支持透明背景/);
 });
 await check('配字开关默认关闭，开启时补齐表情名并允许清空单项',async()=>{
  const toggle=settings().getByRole('switch',{name:'给表情配字',exact:true});assert.equal(await toggle.getAttribute('aria-checked'),'false');assert.equal(await settings().getByLabel('第 1 个配字',{exact:true}).count(),0);
  await toggle.click();assert.equal(await toggle.getAttribute('aria-checked'),'true');const expected=['开心大笑','比心','点赞','哭泣','生气','震惊','害羞','疑问','无语'];for(const [index,text] of expected.entries())assert.equal(await settings().getByLabel('第 '+(index+1)+' 个配字',{exact:true}).inputValue(),text);
  await settings().getByLabel('第 1 个配字',{exact:true}).fill('收'.repeat(41));await settings().getByRole('button',{name:'创建生成节点',exact:true}).click();assert.match(await settings().getByRole('alert').innerText(),/最多40字/);assert.equal((await snapshot()).nodes.filter(n=>n.type==='imageGen').length,0);
  await settings().getByLabel('第 1 个配字',{exact:true}).fill('一\n二\n三');await settings().getByRole('button',{name:'创建生成节点',exact:true}).click();assert.match(await settings().getByRole('alert').innerText(),/最多两行/);assert.equal((await snapshot()).nodes.filter(n=>n.type==='imageGen').length,0);
  await settings().getByLabel('第 1 个配字',{exact:true}).fill('收到');await settings().getByLabel('第 2 个配字',{exact:true}).fill('');
  await settings().getByRole('button',{name:'配字位置',exact:true}).click();await page.getByRole('button',{name:'顶部',exact:true}).click();
  await settings().getByRole('button',{name:'配字样式',exact:true}).click();await page.getByRole('button',{name:'卡通',exact:true}).click();assert.match(await settings().innerText(),/本机卡通字体/);
 });
 await check('自定义表情与风格进入节点，方形尺寸且不自动执行',async()=>{
  await settings().getByLabel('表情列表').fill('开心大笑\n比心');await settings().getByLabel('风格补充').fill('3D 黏土');
  await settings().getByRole('button',{name:'创建生成节点',exact:true}).click();await page.waitForFunction(()=>window.stickerUi.snapshot().nodes.some(n=>n.type==='imageGen'));
  const state=await snapshot(),node=state.nodes.find(n=>n.type==='imageGen');assert.equal(node.data.gridPresetId,'sticker9');assert.equal(node.data.gridAspect,'1:1');assert.equal(node.data.width,2048);assert.equal(node.data.height,2048);assert.equal(node.data.background,'transparent');assert.equal(node.data.stickerBackground,'transparent');assert.equal(node.data.stickerExpressions.length,9);assert.equal(node.data.stickerExpressions[0],'开心大笑');assert.deepEqual(node.data.stickerCaptions,['收到','','点赞','哭泣','生气','震惊','害羞','疑问','无语']);assert.equal(node.data.stickerCaptionPosition,'top');assert.equal(node.data.stickerCaptionStyle,'cartoon');assert.equal(node.data.modelId,'qa::gpt-image-2.6-flare');assert.match(node.data.prompt,/3D 黏土/);assert.equal(node.data.prompt.includes('收到'),false,'配字不能交给模型画进整图');assert.equal(node.data.status,'idle');assert.equal(node.data.results?.length??0,0);assert.equal(state.edges.some(e=>e.source==='sticker-source'&&e.target===node.id),true);assert.deepEqual(await page.evaluate(()=>globalThis.__stickerExecutions??[]),[]);
 });
 await check('真实拆分按钮建立阅读序透明图片组并保留拆分方式',async()=>{
  await page.evaluate(()=>{window.stickerUi.showGeneration();window.stickerUi.splitSession();});await page.getByRole('button',{name:'拆出表情',exact:true}).waitFor();await page.getByRole('button',{name:'拆出表情',exact:true}).click();
  await page.waitForFunction(()=>!!window.stickerUi.group());const state=await snapshot(),group=state.nodes.find(n=>n.type==='group'&&n.data.stickerPack);assert.equal(group.data.title,'表情包');assert.equal(group.data.storyOrder.length,9);
  const members=group.data.storyOrder.map(id=>state.nodes.find(n=>n.id===id));assert.equal(members.every(n=>n?.type==='image'&&n.parentId===group.id),true);assert.deepEqual(members.map(n=>n.data.name),['开心大笑','比心','点赞','哭泣','生气','震惊','害羞','疑问','无语']);
  const colors=await page.evaluate(()=>window.stickerUi.colors);for(const [index,member] of members.entries()){assert.equal(member.data.stickerSplit.method,'object');const result=await pictureAlpha(member.data.src.split(',')[1]);assert.equal(result.width,result.height);assert.ok(result.transparent>0);assert.ok(result.opaque>0);assert.equal(result.mainColor,colors[index]);}
  await page.locator('.sticker-split-note').first().waitFor();assert.deepEqual(await page.locator('.sticker-split-note').allTextContents(),Array.from({length:9},(_,i)=>'按对象拆分'+(i===1?'':' · 已配字')));
  assert.equal(await page.getByRole('button',{name:'导出图片包',exact:true}).count(),1);
  await rowsDoNotOverlap('三列初始',3);await setColumns(2);await rowsDoNotOverlap('改为两列',2);await setColumns(3);await rowsDoNotOverlap('恢复三列',3);
 });
 await check('拆出时本地配字，保留名字与框外像素，逐张记录实际字体',async()=>{
  const facts=await page.evaluate(async()=>{
    const {splitStickerImage}=await import('/src/core/stickerPixelClient.ts');const {readImagePixels}=await import('/src/core/imagePixels.ts');const state=window.stickerUi.snapshot(),source=state.nodes.find(n=>n.type==='imageGen'),group=window.stickerUi.group();const expected=await splitStickerImage(source.data.results[0],{n:3,background:'transparent'});
    const members=group.data.storyOrder.map(id=>state.nodes.find(n=>n.id===id));const rows=[];
    for(const [index,member] of members.entries()){
      const before=await readImagePixels(expected.cells[index].src),after=await readImagePixels(member.data.src),caption=member.data.caption;let outsideEqual=true,changedInside=0,allEqual=true;
      const box=caption?.box;for(let p=0;p<before.data.length;p+=4){const x=p/4%before.width,y=Math.floor(p/4/before.width),inside=box&&x>=box.x&&x<box.x+box.w&&y>=box.y&&y<box.y+box.h,alpha=before.data[p+3],tolerance=alpha===255?0:Math.ceil(255/Math.max(1,alpha));let equal=after.data[p+3]===alpha;
        if(alpha)for(let c=0;c<3;c++)if(Math.abs(after.data[p+c]-before.data[p+c])>tolerance)equal=false;
        if(!equal){allEqual=false;if(inside)changedInside++;else outsideEqual=false;}
      }
      rows.push({index,name:member.data.name,width:after.width,height:after.height,caption,reportDetail:member.data.reportDetail,outsideEqual,changedInside,allEqual});
    }return rows;
  });
  for(const row of facts){if(row.index===1){assert.equal(row.caption,undefined);assert.equal(row.allEqual,true);continue;}assert.equal(row.outsideEqual,true);assert.ok(row.changedInside>0);assert.equal(row.caption.captionStyle,'cartoon');assert.equal(row.caption.text,row.index===0?'收到':row.name);assert.ok(row.caption.fontUsed.length>0);assert.ok(row.reportDetail.includes(row.caption.fontUsed));const box=row.caption.box;assert.ok(box.x>=0&&box.y>=0&&box.w>0&&box.h>0&&box.x+box.w<=row.width&&box.y+box.h<=row.height);assert.ok(box.y<row.height/2,'顶部配字在图片上半部');}
  const titles=await page.locator('.sticker-split-note').evaluateAll(elements=>elements.map(element=>element.title));assert.ok(titles[0].includes('收到'));assert.ok(titles[0].includes(facts[0].caption.fontUsed));layoutChecks.push({label:'caption-pixels',kind:'caption-pixels',rows:facts});
 });
 await check('导出图片包的 ZIP 顺序、文件名、PNG 与透明像素',async()=>{
  const [download]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:'导出图片包',exact:true}).click()]);assert.match(download.suggestedFilename(),/\.zip$/i);const path=await download.path();const zip=await JSZip.loadAsync(await readFile(path));const files=Object.keys(zip.files).filter(name=>!zip.files[name].dir);assert.deepEqual(files,['01_开心大笑.png','02_比心.png','03_点赞.png','04_哭泣.png','05_生气.png','06_震惊.png','07_害羞.png','08_疑问.png','09_无语.png']);
  const colors=await page.evaluate(()=>window.stickerUi.colors);for(const [index,filename] of files.entries()){const bytes=await zip.file(filename).async('uint8array');assert.deepEqual([...bytes.slice(0,8)],[137,80,78,71,13,10,26,10]);const alpha=await pictureAlpha(Buffer.from(bytes).toString('base64'));assert.ok(alpha.transparent>0);assert.ok(alpha.opaque>0);assert.equal(alpha.mainColor,colors[index]);}
 });
 await check('不支持透明的模型显示纯色去底；绿色参考自动选择品红',async()=>{
  await page.evaluate(()=>{window.stickerUi.seed(true);window.stickerUi.model('gpt-image-1');});await settle();await openTemplates();await page.getByRole('button',{name:'表情包 · 16 个',exact:true}).click();await settings().waitFor();assert.match(await settings().innerText(),/纯色去底/);assert.match(await settings().innerText(),/不支持.*透明/);assert.equal((await settings().getByLabel('表情列表').inputValue()).trim().split(/\r?\n/).length,16);
  await settings().getByRole('button',{name:'创建生成节点',exact:true}).click();await page.waitForFunction(()=>window.stickerUi.snapshot().nodes.some(n=>n.type==='imageGen'));const node=(await snapshot()).nodes.find(n=>n.type==='imageGen');assert.equal(node.data.gridPresetId,'sticker16');assert.equal(node.data.stickerBackground,'key');assert.equal(node.data.stickerKeyColor,'#FF00FF');assert.equal(node.data.stickerCaptions,undefined,'未开启配字时不保存配字');assert.equal(node.data.background,undefined);assert.match(node.data.prompt,/#FF00FF/);
 });
 if(!process.env.MOMO_QA_SKIP_SHOTS)for(const theme of ['light','dark','black'])for(const width of [1280,760]){
  await page.setViewportSize({width,height:1050});await page.evaluate(theme=>{window.stickerUi.theme(theme);window.stickerUi.seed();window.stickerUi.model('gpt-image-2.6-flare');},theme);await settle();await openTemplates();await labelsFit(`${theme}-${width}`);await shot(`templates-${theme}-${width}`);
  await page.getByRole('button',{name:'表情包 · 9 个',exact:true}).click();await settings().waitFor();await settings().getByRole('switch',{name:'给表情配字',exact:true}).click();await cardFits(`${theme}-${width}`);await shot(`settings-${theme}-${width}`);
  await settings().getByRole('button',{name:'创建生成节点',exact:true}).click();await page.waitForFunction(()=>window.stickerUi.snapshot().nodes.some(n=>n.type==='imageGen'));await page.evaluate(()=>{window.stickerUi.showGeneration();window.stickerUi.splitSession();});await page.getByRole('button',{name:'拆出表情',exact:true}).waitFor();await settle();await shot(`split-${theme}-${width}`);
  await page.getByRole('button',{name:'拆出表情',exact:true}).click();await page.waitForFunction(()=>!!window.stickerUi.group());await page.getByRole('button',{name:'导出图片包',exact:true}).waitFor();await rowsDoNotOverlap(`${theme}-${width}三列`,3);await setColumns(2);await rowsDoNotOverlap(`${theme}-${width}两列`,2);await setColumns(3);await rowsDoNotOverlap(`${theme}-${width}恢复三列`,3);await page.locator('[aria-label="拆出的表情包"]').hover();await settle();await shot(`group-${theme}-${width}`);
 }
 await check('普通全图片组可导出，混合文本组不提供图片包入口',async()=>{
  await page.evaluate(()=>window.stickerUi.ordinaryGroup(false));await settle();assert.equal(await page.getByRole('button',{name:'导出图片包',exact:true}).count(),1);
  const [download]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:'导出图片包',exact:true}).click()]);const zip=await JSZip.loadAsync(await readFile(await download.path()));assert.deepEqual(Object.keys(zip.files).filter(name=>!zip.files[name].dir),['01_左图.png','02_右图.png']);
  await page.evaluate(()=>window.stickerUi.ordinaryGroup(true));await settle();assert.equal(await page.getByRole('button',{name:'导出图片包',exact:true}).count(),0);
 });
 await check('无未处理页面异常、模型执行与外部请求',async()=>{assert.deepEqual(errors,[]);assert.deepEqual(blocked,[]);assert.deepEqual(await page.evaluate(()=>globalThis.__stickerExecutions??[]),[]);});
}finally{await writeFile(join(evidence,'results.json'),JSON.stringify({checks,errors,blocked,screenshots,layoutChecks},null,2));await browser?.close();await server.close();}
console.log(JSON.stringify({passed:checks.filter(c=>c.passed).length,total:checks.length}));process.exitCode=checks.some(c=>!c.passed)||errors.length?1:0;
