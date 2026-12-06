/** 模糊锐化：真实画布、样式、Worker、资产收录与撤销；只隔离持久化边界。 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import net from 'node:net';
import { createRequire } from 'node:module';
import { createServer } from './qa/p13-integ-vite.mjs';
const root=process.cwd(),base=path.resolve('work/build-cache/ux-m');
const evidence=path.resolve(process.env.MOMO_QA_EVIDENCE??path.join(base,'evidence/ui'));
const cache=path.resolve(process.env.MOMO_QA_CACHE??path.join(base,'cache/ui'));
const temporary=path.resolve(process.env.TEMP??path.join(base,'tmp'));
for(const key of ['TEMP','TMP','TMPDIR'])process.env[key]=temporary;
await Promise.all([evidence,cache,temporary].map(p=>fs.mkdir(p,{recursive:true})));
const port=process.env.MOMO_QA_PORT?Number(process.env.MOMO_QA_PORT):await new Promise((resolve,reject)=>{const s=net.createServer();s.once('error',reject);s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>resolve(p));});});
const origin='http://127.0.0.1:'+port,require=createRequire(import.meta.url);
const {chromium}=require(path.join(process.env.MOMO_QA_NODE_MODULES??'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules','playwright'));
const server=await createServer({root,configFile:false,configLoader:'runner',cacheDir:path.join(cache,'vite'),logLevel:'error',
  optimizeDeps:{entries:[],noDiscovery:true,include:[...Object.keys(require('../package.json').dependencies),'react/jsx-runtime','react/jsx-dev-runtime','react-dom/client','zustand/react/shallow','zustand/shallow','opencc-js/t2cn']},
  server:{host:'127.0.0.1',port,strictPort:true,hmr:false,open:false},plugins:[{name:'blur-persist-isolation',enforce:'pre',load(id){if(id.replaceAll('\\','/').endsWith('/src/core/persist.ts'))return 'export const loadJSON=async()=>null;export const loadJSONChecked=async()=>({ok:true,value:null});export const saveJSON=async()=>{};export const releaseJSONStore=async()=>{};';}}]});
let browser,page;const checks=[],errors=[],remote=[],shots=[];
const test=async(name,run)=>{if(process.argv.includes('--visual-only')&&!name.startsWith('三主题')&&!name.startsWith('无页面'))return;try{await run();checks.push({name,passed:true});console.log('PASS '+name);}catch(error){checks.push({name,passed:false,error:error.stack});console.error('FAIL '+name+': '+error.message);}};
const settle=()=>page.evaluate(async()=>{await document.fonts.ready;for(let i=0;i<4;i++)await new Promise(requestAnimationFrame);});
const setup=async options=>{await page.keyboard.press('Escape');await page.evaluate(options=>window.blurQA.setup(options),options??{});await page.locator('.react-flow__node-image').waitFor();await page.evaluate(()=>window.blurQA.center());await settle();};
const open=async()=>{await page.getByRole('button',{name:'编辑',exact:true}).click();await page.getByRole('button',{name:/^模糊锐化 /}).click();await page.getByRole('group',{name:'模糊锐化编辑会话',exact:true}).waitFor();await page.locator('.es-bs-preview').waitFor();await page.waitForFunction(()=>!window.blurQA.useUi.getState().mediaEdit?.filterPreviewBusy);};
const shot=async name=>{await settle();await page.screenshot({path:path.join(evidence,name+'.png'),animations:'disabled'});shots.push(name+'.png');};
const snapshot=()=>page.evaluate(()=>{const q=window.blurQA,b=q.useBoard.getState();return {nodes:b.nodes,edges:b.edges,assets:q.useAssets.getState().items,session:q.useUi.getState().mediaEdit,tasks:q.useRunTasks.getState().tasks};});
try{
  await server.listen();browser=await chromium.launch({headless:true,downloadsPath:path.join(cache,'downloads'),args:['--disk-cache-dir='+path.join(cache,'chrome-cache')]});
  page=await browser.newPage({viewport:{width:1366,height:900}});page.setDefaultTimeout(20000);
  await page.addInitScript(()=>{window.__blurWorkerRequests=[];const NativeWorker=window.Worker;window.Worker=class extends NativeWorker{postMessage(message,...args){if(message?.options&&message?.image)window.__blurWorkerRequests.push({radius:message.options.radius,maxDimension:message.options.maxDimension});super.postMessage(message,...args);}};});
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/*',route=>{const url=route.request().url();if(url.startsWith(origin+'/')||/^(data:|blob:)/.test(url))return route.continue();remote.push(url);return route.abort();});
  await page.goto(origin+'/scripts/qa/blur-sharpen.html',{waitUntil:'domcontentloaded',timeout:120000});await page.waitForFunction(()=>window.blurQA?.flow);
  await test('主菜单局部重绘后是模糊锐化；高清包含独立去纹理入口',async()=>{
    await setup();await page.getByRole('button',{name:'编辑',exact:true}).click();
    const names=await page.locator('.ne-menu2').first().locator('.pi-label').allTextContents();assert.equal(names[names.indexOf('局部重绘')+1],'模糊锐化');
    await shot('menu-light');await page.getByRole('button',{name:/^高清 /}).click();
    assert.deepEqual(await page.locator('.ne-quality .pi-label').allTextContents(),['本地放大','VOSR 超分','模型重绘','本地去噪','去纹理']);
    assert.equal(await page.locator('.ne-quality [role="separator"]').count(),1);assert.equal(await page.getByRole('button',{name:/背景修复|模糊锐化/}).count(),0);await shot('quality-menu');
  });
  await test('色调只取可信的原图统计，已有画面描述仅按结果辨认', async () => {
    await setup();
    const observed = await page.evaluate(async () => {
      const { textureSourceTone } = await import('/src/core/textureSourceTone.ts');
      const { createTextureOutput, textureSourceDescription } = await import('/src/core/textureCleanupRuntime.ts');
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 32;
      const ctx = canvas.getContext('2d');
      const sample = fn => {
        const im = ctx.createImageData(32, 32);
        for (let p = 0; p < 1024; p++) im.data.set(fn(p), p * 4);
        return textureSourceTone(im);
      };
      const neutral = v => [v,v,v,255];
      const skin = [189,127,97,255], blue = [45,54,74,255], red = [200,65,60,255], green = [41,127,70,255];
      const tones = [
        sample(() => neutral(255)), sample(() => neutral(0)), sample(() => neutral(128)),
        sample(() => blue), sample(() => red), sample(() => skin),
        sample(i => [skin,blue,red,green][i % 4]), sample(i => i % 2 ? neutral(0) : neutral(255)),
        sample(i => i % 3 ? [24,56,97,0] : red), sample(() => [100,0,0,0]),
        sample(i => i % 4 ? neutral(128) : [0,0,255,100]),
      ];
      ctx.fillStyle='rgb(45,54,74)';
      ctx.fillRect(0,0,32,32);
      const src = canvas.toDataURL(), q = window.blurQA;
      q.useBoard.getState().updateData('source',{src});
      await createTextureOutput('source','guides','medium','沿用原画风。',new AbortController().signal,true,true);
      const b = q.useBoard.getState(), gen=b.nodes.find(n=>n.type==='imageGen');
      const prefix = gen.data.prompt;
      const check = history => {
        q.useBoard.getState().updateData(gen.id,{history, prompt:'下一张图的草稿'});
        return textureSourceDescription('source');
      };
      const framed = {results:[src],prompt:'低角度拍摄的古城楼。'};
      const imported = [
        check([framed]), check([framed,framed]),
        check([framed,{...framed,prompt:'另一条描述'}]),
        check([{...framed,results:['old.png']}]), check([{...framed,prompt:'字'.repeat(1201)}]),
      ];
      return {tones,prefix,imported};
    });
    assert.deepEqual(observed.tones, [
      '保留偏亮的整体明度。','保留偏暗的整体明度。','','保留偏暗的整体明度和冷蓝灰主调。',
      '保留偏红的暖色主调。','保留偏暖的整体色调。','','','','','',
    ]);
    assert.equal(observed.prefix,'保留偏暗的整体明度和冷蓝灰主调。\n沿用原画风。');
    assert.deepEqual(observed.imported,['低角度拍摄的古城楼。','低角度拍摄的古城楼。','','','']);
  });

  await test('直接选择画布线稿，检查比例、原图外观、输入顺序、失效和撤销', async () => {
    await setup();
    await page.evaluate(() => {
      const q = window.blurQA, board = q.useBoard.getState();
      const image = document.createElement('canvas');
      image.width = 320; image.height = 210;
      const ctx = image.getContext('2d'); ctx.fillStyle='white'; ctx.fillRect(0,0,320,210); ctx.fillStyle='#272727';ctx.fillRect(133,0,4,210);
      const picked = image.toDataURL();
      const make = (id, type, data) => ({id,type,position:{x:-2200,y:-1500},data});
      q.useBoard.setState({nodes:[...board.nodes,
        make('wrong-line','image',{src:q.image(120,120),name:'方形线稿',status:'done'}),
        make('given-line','imageGen',{results:[q.image(90,90),picked],picked:1,prompt:'',name:'已绘制玫瑰线稿',status:'done'}),
        {...make('hidden-line','image',{src:picked,name:'已隐藏线稿'}),hidden:true}
      ]});
    });
    await page.getByTestId('rf__node-source').getByRole('button',{name:'编辑',exact:true}).click();
    await page.getByRole('button',{name:/^高清 /}).click();
    await page.getByRole('button',{name:/^去纹理 /}).click();
    await page.getByText('高级设置',{exact:true}).click();
    const selectLine = page.getByRole('button',{name:'结构线稿',exact:true});
    await selectLine.click();
    assert.equal(await page.locator('.pop-item').filter({hasText:'已隐藏线稿'}).count(),0);
    await page.locator('.pop-item').filter({hasText:'方形线稿'}).click();
    await page.getByRole('button',{name:'仅在本机准备参考图',exact:true}).click();
    await page.getByRole('alert').filter({hasText:'宽高比不一致'}).waitFor();
    assert.equal(await page.evaluate(()=>window.blurQA.useBoard.getState().nodes.length),4);
    await selectLine.click();
    await page.locator('.pop-item').filter({hasText:'已绘制玫瑰线稿'}).click();
    await shot('existing-canvas-line');
    await page.getByRole('button',{name:'仅在本机准备参考图',exact:true}).click();
    await page.waitForFunction(()=>window.blurQA.useBoard.getState().nodes.length===8);
    const inspection=await page.evaluate(async()=>{
      const q=window.blurQA,b=q.useBoard.getState(),gen=b.nodes.at(-1);
      const line=b.nodes.find(n=>n.data.name==='画布线稿'),selected=b.nodes.find(n=>n.id==='given-line');
      const before=await q.readImagePixels(selected.data.results[1]), after=await q.readImagePixels(line.data.src);
      const {orderedInEdges}=await import('/src/core/runner.ts');
      const order=orderedInEdges(gen.id,b.nodes,b.edges).map(e=>b.nodes.find(n=>n.id===e.source).data.name);
      return {same:before.data.length===after.data.length && before.data.every((v,i)=>v===after.data[i]),dims:line.data.dims,
        source:b.edges.find(e=>e.target===line.id).source,order,selection:b.nodes.filter(n=>n.selected).map(n=>n.id)};
    });
    assert.deepEqual(inspection,{same:true,dims:{w:320,h:210},source:'given-line',
      order:['原图外观参考','光影色稿','画布线稿'],selection:['source']});
    const stale=await page.evaluate(async()=>{
      const q=window.blurQA;q.useBoard.getState().undo();
      const before=q.useBoard.getState(), ref=before.nodes.find(n=>n.id==='given-line');
      const {createTextureOutput}=await import('/src/core/textureCleanupRuntime.ts');
      const task=createTextureOutput('source','guides','medium','保留画风',new AbortController().signal,false,false,{id:ref.id,src:ref.data.results[1]});
      q.useBoard.getState().updateData(ref.id,{picked:0});
      try {await task;return '意外成功';} catch(err){return {nodes:q.useBoard.getState().nodes.length,edges:q.useBoard.getState().edges.length,error:err.message};}
    });
    assert.deepEqual(stale,{nodes:4,edges:0,error:'所选画布线稿已变化，请重新选择'});
  });

  await test('去纹理按外观选项生成三图或双图、待运行生图节点与本地柔化成品', async () => {
    await setup();
    const openTexture = async () => {
      await page.getByRole('button', { name: '编辑', exact: true }).click();
      await page.getByRole('button', { name: /^高清 / }).click();
      await page.getByRole('button', { name: /^去纹理 / }).click();
    };
    await openTexture();
    assert.equal(await page.getByRole('button',{name:'处理方式',exact:true}).count(),0);
    await shot('texture-quick-default');
    assert.match(await page.locator('.gp-foot').filter({hasText:'自动净线'}).innerText(),/原图外观与色彩/);
    await page.getByRole('button',{name:'仅在本机准备参考图',exact:true}).click();
    await page.waitForFunction(()=>window.blurQA.useBoard.getState().nodes.length===5);
    const quick=await page.evaluate(()=>window.blurQA.useBoard.getState().nodes.slice(1).map(n=>[n.data.name,n.data.status]));
    assert.deepEqual(quick,[['原图外观参考','done'],['光影色稿','done'],['结构线稿','done'],['三参考去纹理重绘','idle']]);
    await page.evaluate(()=>window.blurQA.useBoard.getState().undo());
    await openTexture();
    await page.route('**/src/core/textureRecognition.ts*', route => route.fulfill({contentType:'application/javascript',
      body:"export async function recognizeTextureSource(src){if(!src.startsWith('data:image/'))throw Error('未收到原图');return {text:'原稿左侧青色方块，右侧浅色背景。',model:'测试视觉模型'};}" }));
    await page.getByRole('button',{name:'识别原图并创建重绘节点',exact:true}).click();
    await page.waitForFunction(()=>window.blurQA.useBoard.getState().nodes.length===5);
    assert.match(await page.evaluate(()=>window.blurQA.useBoard.getState().nodes.at(-1).data.prompt),/原稿左侧青色方块/);
    await page.unroute('**/src/core/textureRecognition.ts*');
    await page.evaluate(()=>window.blurQA.useBoard.getState().undo());
    await openTexture();
    await page.getByText('高级设置',{exact:true}).click();
    await page.getByRole('button', { name: '画风', exact: true }).click();
    await page.locator('.pop-item').filter({ hasText: '平涂动画' }).click();
    await page.getByLabel('画面与保留细节').fill('保留左侧方块');
    await page.getByText('调整画风描述', {exact: true}).click();
    await page.getByRole('textbox', {name:'画风描述'}).fill('平涂动画，边界柔和');
    await shot('texture-advanced');
    const advanced=page.getByText('高级设置',{exact:true});
    await advanced.click();
    assert.equal(await page.getByRole('textbox',{name:'画风描述'}).count(),0);
    await advanced.click();
    assert.equal(await page.getByLabel('画面与保留细节').inputValue(),'保留左侧方块');
    assert.equal(await page.getByRole('textbox',{name:'画风描述'}).inputValue(),'平涂动画，边界柔和');
    await advanced.click();
    await page.getByRole('button', { name: '创建重绘节点' }).click();
    await page.waitForFunction(() => window.blurQA.useBoard.getState().nodes.length === 5);
    const readState = () => page.evaluate(() => {
      const b = window.blurQA.useBoard.getState();
      return { nodes: b.nodes.map(n => ({ id: n.id, type: n.type, prompt: n.data.prompt, status: n.data.status, name: n.data.name, dims: n.data.dims })), edges: b.edges.map(e => [e.source, e.target]) };
    });
    const prepared = await readState();
    const [source, identity, color, line, gen] = prepared.nodes;
    assert.deepEqual([line.name, color.name, identity.name, gen.status], ['结构线稿', '光影色稿', '原图外观参考', 'idle']);
    assert.match(gen.prompt, /平涂动画，边界柔和/); assert.match(gen.prompt,/彩色原图/); assert.match(gen.prompt, /保留左侧方块/);
    assert.deepEqual(prepared.edges, [[source.id,identity.id],[source.id,color.id],[source.id,line.id],[identity.id,gen.id],[color.id,gen.id],[line.id,gen.id]]);
    await page.evaluate(() => window.blurQA.useBoard.getState().undo());
    assert.equal((await readState()).nodes.length, 1);
    await openTexture();
    await page.getByText('高级设置',{exact:true}).click();
    await page.getByLabel('附上原图作外观参考').uncheck();
    await page.getByRole('button',{name:'仅在本机准备参考图',exact:true}).click();
    await page.waitForFunction(() => window.blurQA.useBoard.getState().nodes.length === 4);
    const dual = await readState();
    assert.equal(dual.edges.length,4);
    assert.doesNotMatch(dual.nodes.find(n=>n.type==='imageGen').prompt,/彩色原图|摄影/);
    await page.evaluate(() => window.blurQA.useBoard.getState().undo());
    await openTexture();
    await page.getByText('高级设置',{exact:true}).click();
    await page.getByRole('button', { name: '处理方式', exact: true }).click();
    await page.locator('.pop-item').filter({ hasText: '本地保边柔化' }).click();
    await page.getByRole('button', { name: '生成柔化图片' }).click();
    await page.waitForFunction(() => window.blurQA.useAssets.getState().items.length === 1);
    const smooth = await readState();
    assert.equal(smooth.nodes[1].name, '保边柔化');
    assert.deepEqual(smooth.nodes[1].dims, { w: 640, h: 420 });
    assert.deepEqual(smooth.edges, [[source.id, smooth.nodes[1].id]]);
  });


  await test('旧背景修复成品与图层组成员正常显示且无修复入口',async()=>{
    await setup({legacy:true});assert.equal(await page.locator('.enh-local-report').textContent(),'旧背景修复成品');assert.equal(await page.locator('.enh-local-report').getAttribute('title'),'原有背景修复详情保留');
    await page.evaluate(()=>{const q=window.blurQA,b=q.useBoard.getState(),g={id:'group',type:'group',position:{x:-24,y:-24},data:{label:'图层组',layerGroup:true},style:{width:380,height:300}};q.useBoard.setState({nodes:[g,...b.nodes.map(n=>({...n,parentId:'group',position:{x:24,y:24}}))]});});
    await page.getByRole('button',{name:'编辑',exact:true}).click();await page.getByRole('button',{name:/^高清 /}).click();assert.equal(await page.getByRole('button',{name:/背景修复|替换该图层/}).count(),0);assert.equal((await snapshot()).nodes.find(n=>n.id==='source').data.model,'背景修复 · 线性渐变');await shot('legacy-result');
  });
  await test('数值双向同步、空串恢复、两种方式分别记忆且实时预览不改源',async()=>{
    await setup();await open();const original=(await snapshot()).nodes[0].data.src;
    await page.getByRole('spinbutton',{name:'模糊半径',exact:true}).fill('12.5');await page.getByRole('spinbutton',{name:'模糊半径',exact:true}).press('Tab');assert.equal(await page.getByRole('slider',{name:'模糊半径滑杆',exact:true}).inputValue(),'12.5');
    await page.getByRole('spinbutton',{name:'模糊半径',exact:true}).fill('');await page.getByRole('spinbutton',{name:'模糊半径',exact:true}).press('Tab');assert.equal(await page.getByRole('spinbutton',{name:'模糊半径',exact:true}).inputValue(),'12.5');
    await page.getByRole('button',{name:'锐化',exact:true}).click();assert.equal(await page.getByRole('spinbutton',{name:'锐化强度',exact:true}).inputValue(),'60');
    await page.getByRole('slider',{name:'锐化强度滑杆',exact:true}).fill('85');assert.equal(await page.getByRole('spinbutton',{name:'锐化强度',exact:true}).inputValue(),'85');
    await page.getByRole('button',{name:'模糊',exact:true}).click();assert.equal(await page.getByRole('spinbutton',{name:'模糊半径',exact:true}).inputValue(),'12.5');
    await page.getByRole('slider',{name:'模糊半径滑杆',exact:true}).fill('20');await page.waitForFunction(()=>!window.blurQA.useUi.getState().mediaEdit.filterPreviewBusy);
    assert.equal((await snapshot()).nodes[0].data.src,original);assert.equal((await snapshot()).nodes.length,1);assert.equal((await snapshot()).assets.length,0);
    const preview=await page.locator('.es-bs-preview').getAttribute('src');assert.notEqual(preview,original);
    await page.getByRole('button',{name:'对比',exact:true}).click();assert.equal(await page.locator('.es-bs-preview').count(),0);await page.getByRole('button',{name:'对比',exact:true}).click();await page.locator('.es-bs-preview').waitFor();
    await page.getByRole('button',{name:'取消',exact:true}).click();await page.evaluate(()=>window.blurQA.open());await page.getByRole('spinbutton',{name:'模糊半径',exact:true}).waitFor();assert.equal(await page.getByRole('spinbutton',{name:'模糊半径',exact:true}).inputValue(),'20');
    await page.getByRole('button',{name:'锐化',exact:true}).click();assert.equal(await page.getByRole('spinbutton',{name:'锐化强度',exact:true}).inputValue(),'85');
  });
  await test('涂抹/椭圆/Alt减选、撤销与清空；局部应用选区外像素不变',async()=>{
    await setup();await open();await page.getByRole('button',{name:'框选',exact:true}).click();
    const c=page.getByLabel('蒙版涂抹画布'),r=await c.boundingBox();
    await page.mouse.move(r.x+r.width*.3,r.y+r.height*.25);await page.mouse.down();await page.mouse.move(r.x+r.width*.7,r.y+r.height*.75,{steps:5});await page.mouse.up();
    await page.waitForFunction(()=>!!window.blurQA.useUi.getState().mediaEdit.mask);await page.getByText('已涂选：仅处理选区内',{exact:false}).waitFor();await shot('selection-rect');
    const first=(await snapshot()).session.mask;
    await page.getByRole('button',{name:'椭圆',exact:true}).click();await page.keyboard.down('Alt');await page.mouse.move(r.x+r.width*.4,r.y+r.height*.35);await page.mouse.down();await page.mouse.move(r.x+r.width*.55,r.y+r.height*.6,{steps:4});await page.mouse.up();await page.keyboard.up('Alt');
    assert.notEqual((await snapshot()).session.mask,first);await page.getByRole('button',{name:'撤销选区',exact:true}).click();await page.waitForFunction(first=>window.blurQA.useUi.getState().mediaEdit.mask===first,first);
    await page.getByRole('button',{name:'清空选区',exact:true}).click();await page.waitForFunction(()=>!window.blurQA.useUi.getState().mediaEdit.mask);await page.getByText('未涂选：处理整张图',{exact:false}).waitFor();
    await page.getByRole('button',{name:'涂抹',exact:true}).click();await page.mouse.move(r.x+r.width*.5,r.y+r.height*.3);await page.mouse.down();await page.mouse.move(r.x+r.width*.65,r.y+r.height*.5,{steps:7});await page.mouse.up();await page.waitForFunction(()=>!!window.blurQA.useUi.getState().mediaEdit.mask);
    await page.getByRole('button',{name:'应用',exact:true}).click();await page.waitForFunction(()=>window.blurQA.useBoard.getState().nodes.length===2&&window.blurQA.useAssets.getState().items.length===1&&!window.blurQA.useUi.getState().mediaEdit);
    const s=await snapshot(),n=s.nodes.find(n=>n.id!=='source');assert.equal(n.data.blurSharpen.local,true);assert.match(n.data.model,/局部/);
    const pixelCheck=await page.evaluate(async()=>{const q=window.blurQA,b=q.useBoard.getState(),a=await q.readImagePixels(b.nodes[0].data.src),z=await q.readImagePixels(b.nodes[1].data.src);return {outside:[...a.data.slice(0,64)].join()===[...z.data.slice(0,64)].join(),same:a.width===z.width&&a.height===z.height};});assert.deepEqual(pixelCheck,{outside:true,same:true});
  });
  await test('整图应用生成新节点、自动连线/入库、一次撤销与重做',async()=>{
    await setup();await open();await page.getByRole('button',{name:'模糊',exact:true}).click();await page.getByRole('spinbutton',{name:'模糊半径',exact:true}).fill('8');await page.getByRole('spinbutton',{name:'模糊半径',exact:true}).press('Tab');
    await page.getByRole('button',{name:'应用',exact:true}).click();await page.waitForFunction(()=>window.blurQA.useBoard.getState().nodes.length===2&&window.blurQA.useAssets.getState().items.length===1&&!window.blurQA.useUi.getState().mediaEdit);
    const s=await snapshot(),n=s.nodes.find(n=>n.id!=='source');assert.equal(s.nodes[0].data.src,await page.evaluate(()=>window.blurQA.src));assert.equal(n.data.model,'高斯模糊 · 8px');assert.equal(s.assets[0].model,n.data.model);assert.equal(s.assets[0].boardId,'blur-qa-board');assert.equal(s.assets[0].nodeId,n.id);assert.equal(s.edges[0].source,'source');assert.equal(s.edges[0].target,n.id);assert.equal(n.data.blurSharpen.local,false);assert.match(n.data.reportDetail,/已存入资产库/);
    assert.ok(n.position.x>=320+48||n.position.y>=210+48);await shot('applied-new-node');
    await page.evaluate(()=>window.blurQA.useBoard.getState().undo());assert.equal((await snapshot()).nodes.length,1);assert.equal((await snapshot()).edges.length,0);await page.evaluate(()=>window.blurQA.useBoard.getState().redo());assert.equal((await snapshot()).nodes.length,2);assert.equal((await snapshot()).edges.length,1);
  });
  await test('取消、关闭、换源、删节点、切画布拒绝迟到写回；运行条可见',async()=>{
    for(const action of ['cancel','close','source','delete','board']){
      await setup();await open();const outcome=await page.evaluate(async action=>{const q=window.blurQA;const pending=q.applyBlurSharpen('source');const registered=Object.keys(q.useRunTasks.getState().tasks).some(id=>id.startsWith('blurSharpen:'));await new Promise(requestAnimationFrame);const chips=!!document.querySelector('.run-chips');if(action==='cancel'){const {abortNode}=await import('/src/core/runControl.ts');abortNode('blurSharpen:source');}if(action==='close')q.useUi.getState().closeMediaEdit();if(action==='source')q.useBoard.getState().updateData('source',{src:q.image(640,421)});if(action==='delete')q.useBoard.setState({nodes:[]});if(action==='board')q.useBoard.setState({activeId:'other'});const result=await pending;await new Promise(r=>setTimeout(r,100));return {registered,chips,result,nodes:q.useBoard.getState().nodes.filter(n=>n.id!=='source').length,assets:q.useAssets.getState().items.length,tasks:Object.keys(q.useRunTasks.getState().tasks).length};},action);
      assert.equal(outcome.registered,true,action);assert.equal(outcome.chips,true,action+' 运行小窗必须可见');assert.equal(outcome.result,undefined,action);assert.equal(outcome.nodes,0,action);assert.equal(outcome.assets,0,action);assert.equal(outcome.tasks,0,action);
    }
  });
  await test('真实拖动低分辨率预览，松手恢复原尺寸；Worker原尺寸耗时留证',async()=>{
    await setup();await page.evaluate(()=>{const q=window.blurQA;q.useBoard.getState().updateData('source',{src:q.image(2400,1430)});});await open();
    const range=page.getByRole('slider',{name:'模糊半径滑杆',exact:true}),box=await range.boundingBox();
    await page.evaluate(()=>window.__blurWorkerRequests.length=0);await page.mouse.move(box.x+box.width*.08,box.y+box.height/2);await page.mouse.down();
    for(const value of [.12,.16,.2,.24]){await page.mouse.move(box.x+box.width*value,box.y+box.height/2,{steps:3});await page.waitForTimeout(130);}
    await page.mouse.up();await page.waitForFunction(()=>!window.blurQA.useUi.getState().mediaEdit.filterPreviewBusy,null,{timeout:30000});
    const requests=await page.evaluate(()=>window.__blurWorkerRequests);assert.ok(requests.some(r=>r.maxDimension===1024),'拖动使用1024预览');assert.ok(requests.some(r=>r.maxDimension===undefined),'松手请求原尺寸');
    const size=await page.locator('.es-bs-wrap').evaluate(el=>[Number(el.dataset.previewWidth),Number(el.dataset.previewHeight)]);assert.deepEqual(size,[2400,1430]);
    const performance=await page.evaluate(async()=>{const q=window.blurQA,src=q.image(2400,1430),times=[];let output;for(let i=0;i<3;i++){output=await q.processBlurSharpenImage(src,{mode:'blur',radius:20});times.push(output.elapsedMs);}return {width:output.width,height:output.height,radius:20,timesMs:times,workingBytes:output.workingBytes};});
    await fs.writeFile(path.join(evidence,'worker-performance.json'),JSON.stringify({performance,previewRequests:requests},null,2));assert.deepEqual([performance.width,performance.height],[2400,1430]);
  });
  await test('真实运行小窗跳回当前会话，取消按钮终止Worker',async()=>{
    await setup();await page.evaluate(()=>{const q=window.blurQA;q.useBoard.getState().updateData('source',{src:q.image(2400,1430)});});await open();
    await page.getByRole('button',{name:'应用',exact:true}).click();await page.locator('.run-chip').waitFor();
    assert.equal(await page.getByRole('button',{name:'处理中',exact:true}).isDisabled(),true);await shot('running-worker');
    await page.locator('.run-chip').click();await page.getByRole('button',{name:'取消',exact:true}).click();
    await page.waitForFunction(()=>!Object.keys(window.blurQA.useRunTasks.getState().tasks).length);const state=await snapshot();assert.equal(state.nodes.length,1);assert.equal(state.edges.length,0);assert.equal(state.assets.length,0);assert.equal(state.session,null);
  });
  await test('三主题与窄窗截图，主滑杆宽于笔刷且无横向溢出',async()=>{
    for(const [theme,width] of [['light',1366],['dark',1366],['black',1366],['dark',600],['black',390]]){
      await page.setViewportSize({width,height:1000});await setup({theme});await open();await page.evaluate(()=>window.blurQA.useUi.getState().patchMediaEdit({filterMode:'blur',blurRadius:8,sharpenAmount:60}));await page.waitForFunction(()=>!window.blurQA.useUi.getState().mediaEdit.filterPreviewBusy);await page.evaluate(()=>window.blurQA.flow.setViewport({x:(document.querySelector('.canvas-wrap').clientWidth-320)/2,y:600,zoom:1},{duration:0}));
      const box=await page.locator('.mnode-toolbar').evaluate(el=>{const r=el.getBoundingClientRect(),s=el.querySelector('.ne-edit-session');return {x:r.x,right:r.right,scroll:s.scrollWidth,width:s.clientWidth};});assert.ok(box.x>=-1&&box.right<=width+1,JSON.stringify(box));if(width<=600)assert.ok(box.x>=78,'会话必须避开左侧画布工具栏');assert.ok(box.scroll<=box.width+1,JSON.stringify(box));
      await shot('session-'+theme+'-'+width);await page.getByRole('button',{name:'锐化',exact:true}).click();await page.waitForFunction(()=>!window.blurQA.useUi.getState().mediaEdit.filterPreviewBusy);await shot('sharpen-'+theme+'-'+width);
    }
  });
  await test('无页面异常、网络或模型调用',async()=>{assert.deepEqual(errors,[]);assert.deepEqual(remote,[]);});
}finally{await fs.writeFile(path.join(evidence,'results.json'),JSON.stringify({checks,errors,remote,shots,port},null,2));await browser?.close();await server.close();}
console.log(JSON.stringify({passed:checks.filter(x=>x.passed).length,total:checks.length,shots:shots.length}));process.exitCode=checks.some(x=>!x.passed)?1:0;
