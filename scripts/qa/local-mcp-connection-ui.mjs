import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';

const require = createRequire(import.meta.url);
const { chromium } = require('C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const dir = 'docs/qa/local-mcp-connection-ui-20261007';
const baseline = process.argv.includes('--baseline');
await mkdir(dir, { recursive: true });
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 850, height: 900 } });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { value: { writeText: async text => { window.mcpCopied = text; } } }));
const checks = [];
const check = (name, actual, expected = true) => {
  checks.push({ name, actual, expected, passed: actual === expected });
};
const ready = async (port = 39882, token = 'isolated-test-key') => {
  await page.evaluate(({ port, token }) => {
    const { useSettings, useLocalMcpRuntime } = window.localMcpQA;
    const mcp = useSettings.getState().settings.mcp;
    useSettings.getState().update('mcp', { ...mcp, localServer: { enabled: true, port } });
    useLocalMcpRuntime.setState({ state: 'running', info: { port, url: `http://127.0.0.1:${port}/mcp`, token, toolCount: 6, workerReady: true } });
  }, { port, token });
};

try {
  await page.goto('http://[::1]:1430/scripts/qa/local-mcp.html', { timeout: 120000 });
  const card = page.locator('.local-mcp-card');
  await card.waitFor();
  await page.evaluate(() => window.localMcpQA.useSettings.getState().update('theme', 'light'));
  const button = card.getByRole('button', { name: '复制连接指令', exact: true });
  const instruction = card.getByRole('textbox', { name: '完整连接指令', exact: true });
  const toggle = card.getByRole('switch', { name: '允许外部 Agent 连接' });
  const toggleBox = await toggle.boundingBox(), buttonBox = await button.boundingBox();
  check('开关与复制按钮之间保留至少 8px 间距', buttonBox.y - toggleBox.y - toggleBox.height >= 8);
  check('复制按钮下方显示完整指令文本框', await instruction.count(), 1);
  await page.screenshot({ path: `${dir}/${baseline ? 'before' : 'off'}-light.png` });
  if (!baseline) {
    check('关闭时不可复制', await button.isDisabled());
    check('关闭时不显示失效连接内容', await instruction.inputValue(), '');
    await ready();
    await button.click();
    const copied = await page.evaluate(() => window.mcpCopied);
    check('文本框与复制指令完全一致', await instruction.inputValue(), copied);
    check('复制内容包含当前端点', copied.includes('http://127.0.0.1:39882/mcp'));
    check('复制内容包含完整 Bearer 连接密钥', copied.includes('Bearer isolated-test-key'));
    check('完整指令为只读可选择文本', await instruction.evaluate(e => e.readOnly && !e.disabled));
    await instruction.focus();
    check('聚焦可选中完整代码', await instruction.evaluate(e => e.selectionStart === 0 && e.selectionEnd === e.value.length));
    check('指令文本框位于复制按钮下方', (await instruction.boundingBox()).y >= (await button.boundingBox()).y + (await button.boundingBox()).height + 6);

    await card.getByText('专用配置与高级设置', { exact: true }).click();
    const json = card.getByRole('textbox', { name: '完整 JSON 配置', exact: true });
    const toml = card.getByRole('textbox', { name: '完整 Codex TOML 配置', exact: true });
    await card.getByRole('button', { name: '复制 JSON 配置', exact: true }).click();
    const jsonCopied = await page.evaluate(() => window.mcpCopied);
    check('JSON 文本框与复制内容一致', await json.inputValue(), jsonCopied);
    check('JSON 请求头可直接使用', JSON.parse(jsonCopied).mcpServers.momo.headers.Authorization, 'Bearer isolated-test-key');
    await card.getByRole('button', { name: '复制 Codex 配置', exact: true }).click();
    const tomlCopied = await page.evaluate(() => window.mcpCopied);
    check('TOML 文本框与复制内容一致', await toml.inputValue(), tomlCopied);
    check('TOML 使用真实换行', tomlCopied.includes('\nhttp_headers = ') && !tomlCopied.includes('\\n'));

    for (const theme of ['light', 'dark', 'black']) {
      await page.evaluate(theme => window.localMcpQA.useSettings.getState().update('theme', theme), theme);
      for (const width of [1200, 850, 520]) {
        await page.setViewportSize({ width, height: 900 });
        const dims = await page.locator('.settings-content').evaluate(e => ({ width: e.clientWidth, scroll: e.scrollWidth }));
        check(`${theme}/${width} 设置内容不产生横向溢出`, dims.scroll <= dims.width + 1);
        const overlaps = await card.evaluate(e => {
          const children = [...e.children].filter(c => c.getBoundingClientRect().height > 0);
          return children.slice(1).some((c, i) => c.getBoundingClientRect().top < children[i].getBoundingClientRect().bottom - 1);
        });
        check(`${theme}/${width} 卡片区块无重叠`, !overlaps);
        if (width === 850 || width === 520) await page.screenshot({ path: `${dir}/${theme}-${width}.png` });
      }
    }

    await page.evaluate(() => {
      const s = window.localMcpQA.useSettings.getState();
      s.update('mcp', { ...s.settings.mcp, localServer: { ...s.settings.mcp.localServer, port: 39883 } });
    });
    check('端口变化立即禁用旧配置复制', await button.isDisabled());
    check('端口变化立即清除旧指令', await instruction.inputValue(), '');
    check('端口变化立即清除旧 JSON', await json.inputValue(), '');
    await ready(39883, 'new-isolated-test-key');
    await button.click();
    check('新连接预览更新到新端点', (await instruction.inputValue()).includes('http://127.0.0.1:39883/mcp'));
    check('新连接不沿用旧端点', !(await instruction.inputValue()).includes('39882'));
    await toggle.click();
    check('关闭开关立即禁用复制', await button.isDisabled());
    check('关闭开关立即清除完整指令', await instruction.inputValue(), '');
    check('关闭开关立即清除专用配置', await toml.inputValue(), '');
    await page.evaluate(() => window.localMcpQA.useLocalMcpRuntime.setState({ state: 'error', error: '隔离启动失败' }));
    check('错误状态不显示旧连接密钥', await instruction.inputValue(), '');
    check('运行时无页面异常', errors.length, 0);
  }
  await writeFile(`${dir}/${baseline ? 'before' : 'report'}.json`, JSON.stringify({ checks, errors }, null, 2));
  const failures = checks.filter(c => !c.passed);
  console.log(JSON.stringify({ passed: checks.length - failures.length, failed: failures.map(({ name, actual, expected }) => ({ name, actual, expected })) }, null, 2));
  assert.equal(failures.length, 0, 'MCP 连接 UI 验证存在失败项');
} finally {
  await browser.close();
}
