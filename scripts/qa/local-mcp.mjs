import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';
const require = createRequire(import.meta.url);
const { chromium } = require('C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1200, height: 850 } });
const errors = []; page.on('pageerror', e => errors.push(e.message));
await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { value: { writeText: async text => { window.mcpCopied = text; } } }));
try {
  await page.goto('http://[::1]:1430/scripts/qa/local-mcp.html');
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
  assert.ok(!(await card.textContent()).includes('isolated-test-key'),'连接密钥只通过显式复制提供');
  await card.getByRole('button',{name:'复制 ZCode 配置'}).click();
  assert.equal(JSON.parse(await page.evaluate(()=>window.mcpCopied)).mcpServers.momo.headers.Authorization,'Bearer isolated-test-key');
  await card.getByRole('button',{name:'复制 Codex 配置'}).click();assert.ok((await page.evaluate(()=>window.mcpCopied)).includes('\nhttp_headers = '));
  await card.getByText('专用配置与高级设置',{exact:true}).click();
  assert.equal(await card.getByRole('button',{name:'审阅并执行'}).count(),1,'旧待审不能被较新的终态记录隐藏');
  assert.equal(await card.getByRole('button',{name:'拒绝',exact:true}).count(),1);
  const dir='docs/qa/local-mcp-20261007';await mkdir(dir,{recursive:true});
  for(const theme of ['light','dark','black']) {
    await page.evaluate(theme=>window.localMcpQA.useSettings.getState().update('theme',theme),theme);
    for(const width of [1200,850,520]) {
      await page.setViewportSize({width,height:850});
      const dims=await card.evaluate(e=>({width:e.clientWidth,scroll:e.scrollWidth}));assert.ok(dims.scroll<=dims.width+1,`${theme}/${width}: ${JSON.stringify(dims)}`);
      if(width===850)await page.screenshot({path:`${dir}/settings-${theme}.png`});
    }
  }
  await card.getByRole('button',{name:'拒绝',exact:true}).click();assert.equal(await card.getByRole('button',{name:'审阅并执行'}).count(),0);
  assert.deepEqual(errors,[]);
  console.log('通过：真实MCP设置页的旧配置迁移、启停/端口、复制配置、待审卡保留、拒绝及三主题/三窗口宽度布局。');
} finally {await browser.close();}
