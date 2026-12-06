import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';
const require = createRequire(import.meta.url);
const { chromium } = require('C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1200, height: 850 } });
const timeout = Number(process.env.MOMO_QA_TIMEOUT_MS ?? 30000);
page.setDefaultTimeout(timeout); page.setDefaultNavigationTimeout(timeout);
const errors = []; page.on('pageerror', e => errors.push(e.message));
await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { value: { writeText: async text => { window.mcpCopied = text; } } }));
try {
  await page.goto(process.env.MOMO_QA_URL ?? 'http://[::1]:1430/scripts/qa/local-mcp.html', { timeout: 120000 });
  const card=page.locator('.local-mcp-card');await card.waitFor();
  assert.equal(await card.getByRole('button',{name:'复制连接指令'}).isDisabled(),true);
  assert.equal(await card.locator('.local-mcp-connection').getAttribute('open'),null);
  await card.getByText('专用配置与高级设置',{exact:true}).click();
  // 用真实 normalize 导入旧 MCP 配置；仅修改此无头浏览器的隔离 localStorage。
  await page.evaluate(() => window.localMcpQA.useSettings.getState().importSettings({ mcp: { servers: [{id:'old',name:'已有服务',url:'http://127.0.0.1:5555/mcp',enabled:true}] } }));
  assert.deepEqual(await page.evaluate(() => window.localMcpQA.useSettings.getState().settings.mcp.localServer),{enabled:false,port:39881});
  await page.getByLabel('本机 MCP 端口').fill('80');await page.getByLabel('本机 MCP 端口').blur();
  await card.getByText('端口应为 1024–65535 的整数').waitFor();
  await page.getByLabel('本机 MCP 端口').fill('39882');await page.getByLabel('本机 MCP 端口').blur();
  await card.locator('.switch').click();
  const cfg=await page.evaluate(() => window.localMcpQA.useSettings.getState().settings.mcp);
  assert.equal(cfg.localServer.enabled,true);assert.equal(cfg.localServer.port,39882);assert.equal(cfg.servers[0].id,'old');
  await page.evaluate(() => {window.localMcpQA.useLocalMcpRuntime.setState({state:'running',info:{port:39882,url:'http://127.0.0.1:39882/mcp',token:'isolated-test-key',toolCount:6,workerReady:true}});window.localMcpQA.populate();});
  await card.getByRole('button',{name:'复制连接指令'}).click();
  const instruction=await page.evaluate(()=>window.mcpCopied);
  assert.ok(instruction.includes('http://127.0.0.1:39882/mcp'));assert.ok(instruction.includes('Bearer isolated-test-key'));
  assert.ok(instruction.includes('momo_workspace'));assert.ok(instruction.includes('不要把 JSON 和 TOML'));assert.ok(instruction.includes('尚未验证连接成功'));
  assert.ok(instruction.includes('enhanceLocal') && instruction.includes('vectorize') && instruction.includes('imageEdit') && instruction.includes('videoEnhance') && instruction.includes('识图对话模型计费') && instruction.includes('付费方式需在 MOMO 内手动运行'));
  assert.ok(!(await card.textContent()).includes('isolated-test-key'),'连接密钥只通过显式复制提供');
  await card.getByRole('button',{name:'复制 ZCode 配置'}).click();
  assert.equal(JSON.parse(await page.evaluate(()=>window.mcpCopied)).mcpServers.momo.headers.Authorization,'Bearer isolated-test-key');
  await card.getByRole('button',{name:'复制 Codex 配置'}).click();assert.ok((await page.evaluate(()=>window.mcpCopied)).includes('\nhttp_headers = '));
  await card.getByText('专用配置与高级设置',{exact:true}).click();
  assert.equal(await card.getByRole('button',{name:'审阅并执行'}).count(),1,'旧待审不能被较新的终态记录隐藏');
  assert.equal(await card.getByRole('button',{name:'拒绝',exact:true}).count(),1);
  const dir=process.env.MOMO_QA_EVIDENCE ?? 'docs/qa/local-mcp-20261007';await mkdir(dir,{recursive:true});
  await page.evaluate(() => {
    const store=window.localMcpQA.useLocalMcpTasks;
    const base=store.getState().tasks[0];
    store.setState({tasks:[{...base,taskId:'edit-done',status:'done',title:'运行画布节点',review:'运行图片裁剪',result:{type:'imageEdit',dimensions:{width:640,height:640},report:'Agent 裁剪'}},{...base,taskId:'video-done',status:'done',title:'运行画布节点',review:'运行视频放大',result:{type:'videoEnhance',dimensions:{width:1280,height:720},report:'Agent 视频放大'}},{...base,taskId:'processing-blocked',status:'error',title:'运行画布节点',review:'运行本地放大（矢量放大）',error:'图片不适合矢量放大，建议改用本地放大'},{...base,taskId:'processing-done',status:'done',title:'运行画布节点',review:'运行本地放大（本地放大）',result:{type:'enhanceLocal',dimensions:{width:3840,height:2160},report:'本地处理 · 2 秒'}},{...base,taskId:'vector-done',status:'done',title:'运行画布节点',review:'运行智能矢量',result:{type:'vectorize',dimensions:{width:800,height:600},report:'12 条路径'}},...store.getState().tasks]});
  });
  await card.getByText('已完成图片编辑 · 实际尺寸 640×640 · Agent 裁剪').waitFor();
  await card.getByText('已完成视频放大 · 实际尺寸 1280×720 · Agent 视频放大').waitFor();
  await card.getByText('图片不适合矢量放大，建议改用本地放大').waitFor();
  await card.getByText('已生成放大图片 · 实际尺寸 3840×2160 · 本地处理 · 2 秒').waitFor();
  await card.getByText('已生成 SVG 资产 · 实际尺寸 800×600 · 12 条路径').waitFor();
  for(const theme of ['light','dark','black']) {
    await page.evaluate(theme=>window.localMcpQA.useSettings.getState().update('theme',theme),theme);
    for(const width of [1200,850,520]) {
      await page.setViewportSize({width,height:850});
      const dims=await card.evaluate(e=>({width:e.clientWidth,scroll:e.scrollWidth}));assert.ok(dims.scroll<=dims.width+1,`${theme}/${width}: ${JSON.stringify(dims)}`);
      if(width===850 || width===520) {
        await page.locator('.settings-content').evaluate(e=>{e.scrollTop=0;});
        await page.screenshot({path:`${dir}/settings-${theme}-${width}.png`});
        if (width===850) {
          await card.locator('.set-card-h').getByRole('button',{name:'查看说明'}).click();
          await page.getByRole('tooltip').getByText('支持本地放大、智能矢量、图片裁剪、改尺寸、切图、抠图和视频放大',{exact:false}).waitFor();
          await page.screenshot({path:`${dir}/help-${theme}-${width}.png`,animations:"disabled"});
          await page.keyboard.press('Escape');
        }
        await card.getByText('已完成视频放大 · 实际尺寸 1280×720 · Agent 视频放大').scrollIntoViewIfNeeded();
        await page.screenshot({path:`${dir}/results-${theme}-${width}.png`});
      }
    }
  }
  await card.getByRole('button',{name:'拒绝',exact:true}).click();assert.equal(await card.getByRole('button',{name:'审阅并执行'}).count(),0);
  assert.deepEqual(errors,[]);
  console.log('通过：真实MCP设置页的旧配置迁移、启停/端口、复制配置、待审卡保留、拒绝及三主题/三窗口宽度布局。');
} finally {await browser.close();}
