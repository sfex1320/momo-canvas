/** 直接绘制 SVG：真实清洗、XML 校验和浏览器像素检查；不连接模型或外部网络。 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { createServer } from './qa/p13-integ-vite.mjs';

const root = process.cwd(), require = createRequire(import.meta.url);
const cache = resolve(process.env.MOMO_QA_CACHE ?? 'work/build-cache/stk4-svg/core');
const evidence = resolve(process.env.MOMO_QA_EVIDENCE ?? join(cache, 'evidence'));
for (const key of ['TEMP', 'TMP', 'TMPDIR']) process.env[key] = cache;
await mkdir(cache, { recursive: true }); await mkdir(evidence, { recursive: true });
assert.ok(existsSync(join(root, 'src/core/svgDraw.ts')), '缺少直接绘制 SVG 的生产模块');
const port = Number(process.env.MOMO_QA_PORT);
assert.ok(Number.isInteger(port) && port > 0 && port <= 65535, '通过 MOMO_QA_PORT 提供合法 QA 端口');
const origin = `http://127.0.0.1:${port}`, cases = [], errors = [], external = [];
const server = await createServer({ root, configFile: false, cacheDir: join(cache, 'vite'), logLevel: 'error', optimizeDeps: { entries: [] },
  plugins: [{ name: 'svg-draw-pure-host', configureServer(vite) {
    vite.middlewares.use('/__svg-draw-pure', (_req, res) => { res.setHeader('Content-Type', 'text/html'); res.end('<!doctype html><meta charset="utf-8"><title>直接绘制矢量检查</title>'); });
  } }],
  server: { host: '127.0.0.1', port, strictPort: true, open: false, hmr: false, preTransformRequests: false,
    watch: { ignored: ['**/work/**', '**/docs/**', '**/src-tauri/**'] } },
});
let browser;
try {
  await server.listen();
  const { chromium } = require(join(process.env.MOMO_QA_NODE_MODULES ?? 'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules', 'playwright'));
  browser = await chromium.launch({ headless: true, executablePath: process.env.MOMO_QA_CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    args: ['--explicitly-allowed-ports=' + port, '--disk-cache-dir=' + join(cache, 'chrome-cache')] });
  const page = await browser.newPage(); page.on('pageerror', error => errors.push(String(error)));
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === origin || ['data:', 'blob:'].includes(url.protocol)) return route.continue();
    external.push(url.href); return route.abort();
  });
  await page.goto(origin + '/__svg-draw-pure', { timeout: 120000 });
  cases.push(...await page.evaluate(async () => {
    const api = await import('/src/core/svgDraw.ts');
    const cases = [], ok = (condition, message) => { if (!condition) throw Error(message); };
    const equal = (actual, expected, message) => ok(JSON.stringify(actual) === JSON.stringify(expected), `${message}: ${JSON.stringify(actual)}`);
    const test = async (name, fn) => { try { const data = await fn(); cases.push({ name, passed: true, ...(data === undefined ? {} : { data }) }); } catch (error) { cases.push({ name, passed: false, error: String(error.stack ?? error) }); } };
    const rejects = async (fn, pattern) => { try { await fn(); } catch (error) { ok(pattern.test(error.message), '错误原因应可读且对应失败：' + error.message); return error.message; } throw Error('错误 SVG 没有被拒绝'); };
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><g id="background"><circle cx="32" cy="32" r="30" fill="#2769bc"/></g><g id="subject"><path d="M18 22h25v20H18z" fill="white"/></g><g id="text"><text x="21" y="37" font-size="10" font-family="sans-serif">C</text></g></svg>';
    const input = { brief: '画一个蓝色圆形的咖啡杯图标', size: '64x64', style: '扁平', palette: '#2769bc,白色' };
    await test('围栏与前后说明中抽取完整 SVG，记录元素、分组和代码大小', async () => {
      const result = await api.validateSvgDrawResult('这是图标：\n```svg\n' + svg + '\n```\n已完成。');
      equal([result.width, result.height], [64, 64], '应使用真实 viewBox 尺寸');
      equal(result.groups, ['background', 'subject', 'text'], '保留语义分组');
      equal(result.elementCount, 6, '元素数包含分组和图形，不把根 svg 计作可编辑元素');
      equal(result.byteLength, new TextEncoder().encode(result.svg).byteLength, '代码大小按 UTF-8 字节记录');
      equal(result.summary, '矢量 · 6 个元素 · 3 个分组', '结果摘要应准确');
      return { elementCount: result.elementCount, groups: result.groups, bytes: result.byteLength };
    });
    await test('脚本、事件、foreignObject、外链和位图被清洗，静态图形保留', async () => {
      const dirty = svg.replace('<g id="background">', '<script>globalThis.__svgExecuted=1</script><foreignObject><div>不可执行</div></foreignObject><image href="https://offline.invalid/photo.png"/><image href="data:image/png;base64,iVBORw0KGgo="/><filter id="evil"><feImage href="https://offline.invalid/filter.png"/></filter><style>@import url(https://offline.invalid/font.css);</style><g id="background" onclick="globalThis.__svgExecuted=2" style="fill:url(https://offline.invalid/a)">');
      const result = await api.validateSvgDrawResult(dirty);
      ok(!/<(?:script|foreignObject|image|feImage)\b|\bon\w+\s*=|offline\.invalid|@import|data:image/i.test(result.svg), '清洗结果中不能保留执行代码、事件或外链位图');
      ok(result.svg.includes('id="subject"') && result.svg.includes('<path'), '可编辑主体应保留');
      ok(!globalThis.__svgExecuted, '不得执行 SVG 中的脚本和事件');
    });
    await test('拒绝缺失或错误 viewBox、错配 XML 和多份 SVG', async () => {
      for (const value of ['没有 SVG', '<svg><circle r="20"/></svg>', '<svg viewBox="0 0 0 64"><rect width="64" height="64"/></svg>', '<svg viewBox="0 0 NaN 64"/>', '<svg viewBox="0 0 64 64"><g><rect width="64" height="64"/></svg>', '<svg viewBox="0 0 64 64"><g id="x" id="x"/></svg>', svg + svg]) {
        await rejects(() => api.validateSvgDrawResult(value), /SVG|viewBox|画幅|尺寸|解析|完整|一份|多个|格式|闭合|重复/);
      }
    });
    await test('拒绝透明空图、画外内容、空路径和只剩一个像素的图形', async () => {
      for (const body of ['', '<g id="empty"/>', '<rect width="64" height="64" opacity="0"/>', '<rect x="100" y="100" width="10" height="10"/>', '<path d=""/>', '<rect width="1" height="1"/>']) {
        await rejects(() => api.validateSvgDrawResult('<svg viewBox="0 0 64 64">' + body + '</svg>'), /空|透明|可见|像素|图形/);
      }
    });
    await test('超过 512KiB、3000 个元素或 64 层嵌套均拒绝', async () => {
      await rejects(() => api.validateSvgDrawResult(svg.replace('</svg>', '<desc>' + '中'.repeat(180000) + '</desc></svg>')), /512|过大|大小/);
      await rejects(() => api.validateSvgDrawResult('<svg viewBox="0 0 64 64">' + '<rect width="64" height="64"/>'.repeat(3001) + '</svg>'), /3000|元素|数量/);
      await rejects(() => api.validateSvgDrawResult('<svg viewBox="0 0 64 64">' + '<g>'.repeat(65) + '<rect width="64" height="64"/>' + '</g>'.repeat(65) + '</svg>'), /嵌套|层|深/);
    });
    await test('尺寸、配色、语义分组与安全规则进入短系统提示，修改包含上一版代码', async () => {
      const messages = api.buildSvgDrawMessages({ ...input, baseSvg: svg, brief: '只把杯子换成黄色，其他不变' });
      const system = messages.find(row => row.role === 'system').content, user = messages.filter(row => row.role === 'user').map(row => row.content).join('\n');
      ok(system.length < 1600 && /viewBox/.test(system) && /foreignObject/.test(system) && /id/.test(system) && /<image>/.test(system), '系统提示须简短且明确安全和分组要求');
      for (const value of [svg, '只把杯子换成黄色', '64x64', '#2769bc', '扁平']) ok(user.includes(value), '修改请求缺少原图代码或用户要求：' + value.slice(0, 40));
      ok(/只改|只修改|必要/.test(user), '修改模式应保护未指定部分');
    });
    await test('短字段闭合校验，拒绝未知字段、危险原文和非法尺寸比例', async () => {
      equal(api.validateSvgDrawInput(input), input, '合法短字段保留');
      for (const value of [{ brief: '' }, { brief: '图'.repeat(401) + '\u0000' }, { brief: '图标', runId: '伪造' }, { brief: '图标', size: '0x64' }, { brief: '图标', size: '9000x64' }, { brief: '图标', aspect: '0:1' }, { brief: '图标', palette: ['blue'] }, { brief: '图标', baseSvg: '中'.repeat(180000) }]) {
        await rejects(() => api.validateSvgDrawInput(value), /要求|描述|参数|字段|尺寸|比例|颜色|配色|512|代码|文字|为空|字/);
      }
    });
    await test('400字绘制要求原样接受，超长说明按原序确定性压缩且先检查完整原文', async () => {
      const boundary = '图'.repeat(400);
      equal(api.validateSvgDrawInput({ brief: boundary }).brief, boundary, '400字边界不得截短');
      const long = '保留蓝色圆形杯身。' + '保留白色把手。'.repeat(60) + '背景透明。';
      const normalized = api.validateSvgDrawInput({ brief: long }).brief;
      equal(normalized, '保留蓝色圆形杯身。保留白色把手。背景透明。', '先按原序去除重复约束，后面的独立要求仍保留');
      equal(api.validateSvgDrawInput({ brief: long }).brief, normalized, '多次压缩结果一致');
      equal(api.validateSvgDrawInput({ brief: '图'.repeat(401) }).brief, boundary, '没有重复句时按400字容量收束');
      equal(api.validateSvgDrawInput({ brief: '😀'.repeat(401) }).brief, '😀'.repeat(400), '按Unicode字符压缩，不截断代理对');
      ok(api.buildSvgDrawMessages({ brief: long })[1].content.includes(normalized), '模型收到压缩后的要求');
      for (const suffix of ['\u0000', 'data:image/png;base64,abcd', '<svg/>']) await rejects(() => api.validateSvgDrawInput({ brief: boundary + suffix }), /要求|文字|描述|代码|编码|字符/);
    });
    await test('第一次结果无效时给同一模型一次修正反馈，第二次成功才交付', async () => {
      const requests = [];
      const result = await api.generateSvgDraw(input, async (messages, attempt) => { requests.push({ messages: structuredClone(messages), attempt }); return requests.length === 1 ? '<svg viewBox="0 0 64 64"/>' : svg; });
      equal(requests.length, 2, '只能请求两次'); equal(requests.map(row => row.attempt), [0, 1], '修正使用同一回调');
      ok(requests[1].messages.some(row => row.role === 'user' && /空|透明|可见|像素/.test(row.content)), '修正必须带可读失败原因');
      equal(result.groups, ['background', 'subject', 'text'], '返回修正后的真实 SVG');
    });
    await test('两次无效后结束，禁止第三次自动请求；零重试模式仅一次', async () => {
      let requests = 0;
      await rejects(() => api.generateSvgDraw(input, async () => { requests++; return '<svg viewBox="0 0 64 64"/>'; }), /空|透明|可见|像素|失败/);
      equal(requests, 2, '第二次无效后禁止第三次请求'); requests = 0;
      await rejects(() => api.generateSvgDraw(input, async () => { requests++; return '<svg viewBox="0 0 64 64"/>'; }, { allowRepair: false }), /空|透明|可见|像素|失败/);
      equal(requests, 1, '尊重用户零重试预算');
    });
    await test('网络错误和取消不触发修正请求', async () => {
      let requests = 0;
      await rejects(() => api.generateSvgDraw(input, async () => { requests++; throw Error('网络离线'); }), /网络离线/); equal(requests, 1, '网络错误不得自动重投');
      const controller = new AbortController(); controller.abort(); requests = 0;
      await rejects(() => api.generateSvgDraw(input, async () => { requests++; return svg; }, { signal: controller.signal }), /abort|取消/i); equal(requests, 0, '已取消时不能请求模型');
    });
    await test('没有 DOMParser 时仍核验 XML 层级、尺寸并进行像素拒空', async () => {
      const parser = globalThis.DOMParser;
      try {
        globalThis.DOMParser = undefined;
        const result = await api.validateSvgDrawResult(svg); equal([result.width, result.height], [64, 64], '轻量解析保留尺寸');
        await rejects(() => api.validateSvgDrawResult('<svg viewBox="0 0 64 64"><g></svg>'), /解析|格式|闭合|完整/);
        await rejects(() => api.validateSvgDrawResult('<svg viewBox="0 0 64 64"><rect width="64" height="64" fill="none"/></svg>'), /空|透明|可见|像素/);
      } finally { globalThis.DOMParser = parser; }
    });
    return cases;
  }));
  assert.deepEqual(errors, [], '纯模块宿主不应发生页面错误'); assert.deepEqual(external, [], 'SVG 校验不得请求外部资源');
} finally {
  await browser?.close(); await server.close();
  await writeFile(join(evidence, 'summary.json'), JSON.stringify({ cases, errors, external }, null, 2));
}
for (const row of cases) console.log(`${row.passed ? 'PASS' : 'FAIL'} ${row.name}${row.error ? ': ' + row.error : ''}`);
assert.equal(cases.filter(row => !row.passed).length, 0, '直接绘制 SVG 纯模块检查失败');
console.log(`直接绘制 SVG：${cases.length} 项通过`);
