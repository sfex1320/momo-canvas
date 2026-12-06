/** 创作助手内部布局与本轮媒体入口；隔离导入端口，零模型/原生业务请求。 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { createServer } from './qa/p13-integ-vite.mjs';

const root = process.cwd(), require = createRequire(import.meta.url);
const cache = path.resolve(process.env.MOMO_QA_CACHE ?? 'work/build-cache/stk2-b/panel-layout');
const evidence = path.resolve(process.env.MOMO_QA_EVIDENCE ?? 'work/build-cache/stk2-b/evidence/panel-layout');
for (const folder of [cache, evidence]) {
  const rel = path.relative(root, folder);
  assert(/^G:[\\/]/i.test(folder) && rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel), '缓存、证据须在当前 G 盘工作区');
  await fs.mkdir(folder, { recursive: true });
}
for (const key of ['TEMP', 'TMP', 'TMPDIR']) process.env[key] = cache;
const port = Number(process.env.MOMO_QA_PORT);
assert(Number.isSafeInteger(port) && port >= 1 && port <= 65535, '通过 MOMO_QA_PORT 指定合法端口');
const origin = 'http://127.0.0.1:' + port;
const { chromium } = require(path.join(process.env.MOMO_QA_NODE_MODULES ?? 'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules', 'playwright'));
let videoBytes;
const mediaRequests = [], videoDiagnostics = [];

// 按时间片输出的直播 WebM 缺少 Duration，补入实际媒体时长供文件寻帧。
function finishWebm(bytes, durationMs) {
  const element = (at, limit) => {
    const vint = (offset, isId = false) => {
      let length = 1;
      while (length <= 8 && !(bytes[offset] & (1 << (8 - length)))) length++;
      assert(length <= 8 && offset + length <= limit,
        `WebM 录制不完整：偏移 0x${offset.toString(16)} 的${isId ? '元素 ID' : '长度字段'} 无效，边界 ${limit}，字节 ${bytes.subarray(offset, Math.min(offset + 8, limit)).toString('hex') || 'EOF'}`);
      if (isId) return { length, value: bytes.subarray(offset, offset + length).toString('hex') };
      let value = bytes[offset] & ((1 << (8 - length)) - 1);
      const unknown = value === (1 << (8 - length)) - 1 && bytes.subarray(offset + 1, offset + length).every(byte => byte === 255);
      for (let i = 1; i < length; i++) value = value * 256 + bytes[offset + i];
      return { length, value: unknown ? null : value };
    };
    const id = vint(at, true), size = vint(at + id.length), data = at + id.length + size.length;
    const end = size.value === null ? limit : data + size.value;
    assert(end <= limit && end >= data, 'WebM 元素未越界');
    return { at, data, end, id: id.value, idLength: id.length, size };
  };
  const find = (start, end, id) => {
    for (let at = start; at < end;) { const item = element(at, end); if (item.id === id) return item; assert(item.end > at); at = item.end; }
    throw Error('技术 WebM 缺少元素 ' + id);
  };
  const sizeBytes = (size, preferred) => {
    let length = preferred;
    while (size >= 2 ** (7 * length) - 1) length++;
    const out = Buffer.alloc(length); let value = size;
    for (let i = length - 1; i >= 0; i--) { out[i] = value % 256; value = Math.floor(value / 256); }
    out[0] |= 1 << (8 - length); return out;
  };
  const segment = find(0, bytes.length, '18538067'), info = find(segment.data, segment.end, '1549a966');
  const scale = find(info.data, info.end, '2ad7b1'); let nanosecondsPerTick = 0;
  for (const byte of bytes.subarray(scale.data, scale.end)) nanosecondsPerTick = nanosecondsPerTick * 256 + byte;
  assert(nanosecondsPerTick > 0 && Number.isFinite(durationMs) && durationMs > 0);
  const duration = Buffer.alloc(11); duration.set([0x44, 0x89, 0x88]); duration.writeDoubleBE(durationMs * 1e6 / nanosecondsPerTick, 3);
  const children = [];
  for (let at = info.data; at < info.end;) { const child = element(at, info.end); if (child.id !== '4489') children.push(bytes.subarray(at, child.end)); at = child.end; }
  const data = Buffer.concat([...children, duration]);
  const fixedInfo = Buffer.concat([bytes.subarray(info.at, info.at + info.idLength), sizeBytes(data.length, info.size.length), data]);
  const delta = fixedInfo.length - (info.end - info.at);
  const segmentSize = segment.size.value === null ? bytes.subarray(segment.at + segment.idLength, segment.data) : sizeBytes(segment.size.value + delta, segment.size.length);
  return Buffer.concat([bytes.subarray(0, segment.at + segment.idLength), segmentSize, bytes.subarray(segment.data, info.at), fixedInfo, bytes.subarray(info.end)]);
}

async function recordWebmFixture() {
  const mime = 'video/webm;codecs=vp8';
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d'), stream = canvas.captureStream(12);
  const recorder = new MediaRecorder(stream, { mimeType: mime });
  const video = document.createElement('video'), source = new MediaSource();
  const url = URL.createObjectURL(source), chunks = [], started = performance.now();
  const { promise: failure, reject: fail } = Promise.withResolvers();
  let paints = 0, advances = 0, bufferedEnd = 0, readyToStop = false, drawTimer;
  const draw = () => {
    ctx.fillStyle = paints++ % 2 ? '#547b6e' : '#d5e5de';
    ctx.fillRect(0, 0, 64, 64);
  };
  const stats = () => ({
    paints, advances, durationMs: Math.round(bufferedEnd * 1000),
    elapsedMs: Math.round(performance.now() - started), chunkSizes: chunks.map(chunk => chunk.size),
  });
  const deadline = setTimeout(() => fail(Error('等候编码视频超过 12 秒')), 12000);
  try {
    const opened = new Promise(resolve => { source.onsourceopen = resolve; });
    video.src = url;
    await Promise.race([opened, failure]);
    const buffer = source.addSourceBuffer(mime);
    const stopped = new Promise(resolve => { recorder.onstop = resolve; });
    recorder.onerror = event => fail(Error(event.error?.message ?? '录制器出错'));
    let appended = Promise.resolve();
    recorder.ondataavailable = ({ data }) => {
      chunks.push(data);
      if (!data.size) return;
      // 分块可以切在元素中间。交给浏览器顺序解封装，只有完整视频帧才能推进可播放区间。
      appended = appended.then(async () => {
        const bytes = await data.arrayBuffer();
        await new Promise((resolve, reject) => {
          buffer.onupdateend = resolve;
          buffer.onerror = () => reject(Error('浏览器无法解析录制分块'));
          buffer.appendBuffer(bytes);
        });
        const range = buffer.buffered;
        if (!range.length || range.end(0) <= bufferedEnd) return;
        bufferedEnd = range.end(0);
        advances++;
        if (advances >= 3 && bufferedEnd - range.start(0) >= 0.9 && recorder.state === 'recording') {
          readyToStop = true;
          recorder.stop();
        }
      }).catch(fail);
    };
    recorder.start(100);
    draw(); drawTimer = setInterval(draw, 90);
    await Promise.race([stopped, failure]);
    await Promise.race([appended, failure]);
    if (!readyToStop) throw Error('录制器提前停止');
    return { ...stats(), bytes: [...new Uint8Array(await new Blob(chunks).arrayBuffer())] };
  } catch (error) {
    const { elapsedMs, durationMs, chunkSizes } = stats();
    throw Error(`WebM 录制不完整：${error.message}（耗时 ${elapsedMs} ms，绘制 ${paints} 次，分块字节 [${chunkSizes}]，可播放区间推进 ${advances} 次，末端 ${durationMs} ms）`);
  } finally {
    clearTimeout(deadline); clearInterval(drawTimer);
    recorder.ondataavailable = null;
    if (recorder.state !== 'inactive') recorder.stop();
    stream.getTracks().forEach(track => track.stop());
    video.removeAttribute('src'); video.load(); URL.revokeObjectURL(url);
  }
}
const server = await createServer({ root, configFile: false, cacheDir: path.join(cache, 'vite'), esbuild: { jsx: 'automatic' }, logLevel: 'error',
  optimizeDeps: { entries: ['scripts/qa/agent-p19-design-ui.html'] },
  server: { host: '127.0.0.1', port, strictPort: true, hmr: false, open: false, watch: { ignored: ['**/work/**', '**/docs/**', '**/src-tauri/**'] } },
  plugins: [{ name: 'stk2-b-controlled-video-import', enforce: 'pre',
    configureServer(vite) { vite.middlewares.use((request, response, next) => {
      if (!request.url?.startsWith('/__qa_video/')) return next();
      if (!videoBytes) { response.statusCode = 404; response.end(); return; }
      response.setHeader('Content-Type', 'video/webm'); response.setHeader('Accept-Ranges', 'bytes');
      const range = request.headers.range, match = range?.match(/^bytes=(\d*)-(\d*)$/);
      let start = 0, end = videoBytes.length - 1;
      if (range) {
        if (!match || !match[1] && !match[2]) { response.statusCode = 416; response.setHeader('Content-Range', 'bytes */' + videoBytes.length); response.end(); return; }
        start = match[1] ? Number(match[1]) : Math.max(0, videoBytes.length - Number(match[2]));
        end = match[1] && match[2] ? Math.min(end, Number(match[2])) : end;
        if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end) { response.statusCode = 416; response.setHeader('Content-Range', 'bytes */' + videoBytes.length); response.end(); return; }
        response.statusCode = 206; response.setHeader('Content-Range', `bytes ${start}-${end}/${videoBytes.length}`);
      }
      const body = videoBytes.subarray(start, end + 1); response.setHeader('Content-Length', body.length);
      mediaRequests.push({ url: request.url, range, status: response.statusCode, bytes: body.length });
      response.end(request.method === 'HEAD' ? undefined : body);
    }); },
    transform(source, id) {
      if (!id.replaceAll('\\', '/').split('?')[0].endsWith('/src/modules/canvas/nodes/VideoNode.tsx')) return;
      const start = source.indexOf('export async function importVideoFile('), end = source.indexOf('\nexport const VideoNode', start);
      assert(start > 0 && end > start, '只隔离既有文件导入执行边界，保留真实面板与媒体预览');
      return source.slice(0, start) + `export async function importVideoFile(file: File): Promise<{src: string; dur: number}> {
        const host = window as typeof window & { __panelVideoImports?: Array<{name:string;type:string;size:number}> };
        (host.__panelVideoImports ??= []).push({name:file.name,type:file.type,size:file.size});
        const src = location.origin + '/__qa_video/' + encodeURIComponent(file.name);
        useAssets.setState(s => ({items: [{id:'qa-video-'+file.name,kind:'video',name:file.name,path:src,mime:file.type,size:file.size,createdAt:1,folderId:null,source:'import'},...s.items.filter(item=>item.path!==src)]}));
        return {src,dur:4};
      }
      ` + source.slice(end);
    },
  }],
});

const checks = [], errors = [], externalRequests = [], screenshots = [], geometry = [], transforms = { fileImport: 'controlled persistent-address port', videoPreview: 'real WebM decoder' };
let browser, page;
const check = async (name, action) => {
  try { const value = await action(); checks.push({ name, passed: true, ...(value === undefined ? {} : { value }) }); console.log('PASS ' + name); }
  catch (error) { checks.push({ name, passed: false, error: error.stack ?? String(error) }); console.error('FAIL ' + name + ': ' + error.message); }
};
const frames = () => page.evaluate(async () => { for (let i = 0; i < 4; i++) await new Promise(resolve => requestAnimationFrame(resolve)); });
const width = async () => Math.round((await page.locator('.agent-panel').boundingBox()).width);
const separator = () => page.getByRole('separator', { name: '调整助手宽度', exact: true });
const scene = async name => { await page.evaluate(name => window.p19QA.setScene(name), name); await frames(); };
const waitSaved = async value => page.waitForFunction(async value => {
  const { loadJSON } = await import('/src/core/persist.ts'); return (await loadJSON('agent-prefs.json', 'v1'))?.panelWidth === value;
}, value);
const dragTo = async target => {
  const old = await width(), box = await separator().boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + Math.min(150, box.height / 2));
  await page.mouse.down(); await page.mouse.move(box.x + box.width / 2 + old - target, box.y + Math.min(150, box.height / 2), { steps: 8 }); await page.mouse.up(); await frames();
  assert.equal(await width(), target); await waitSaved(target);
};
const inputGeometry = async () => page.locator('.agent-panel').evaluate(panel => {
  const rect = selector => { const el = selector === ':scope' ? panel : panel.querySelector(selector), r = el.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height }; };
  return { panel: rect(':scope'), input: rect('textarea'), tools: rect('.ag-in-tools'), send: rect('.send-btn'), rows: panel.querySelector('textarea').rows,
    toolDirection: getComputedStyle(panel.querySelector('.ag-in-tools')).flexDirection,
    container: { name: getComputedStyle(panel).containerName, type: getComputedStyle(panel).containerType },
    overflow: [...panel.querySelectorAll('.ag-head,.ag-msgs,.ag-input-wrap,.ag-input-row,.ag-run-results')].map(el => ({ name: el.className, scroll: el.scrollWidth, client: el.clientWidth })),
    documentOverflow: document.documentElement.scrollWidth > innerWidth };
});

try {
  await server.listen();
  browser = await chromium.launch({ headless: true, executablePath: process.env.MOMO_QA_CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    downloadsPath: path.join(cache, 'downloads'), args: ['--disk-cache-dir=' + path.join(cache, 'chrome-cache')], env: process.env });
  const context = await browser.newContext({ viewport: { width: 1280, height: 1000 } });
  await context.route('**/*', route => { const url = new URL(route.request().url()); if ([origin].includes(url.origin) || ['data:', 'blob:'].includes(url.protocol)) return route.continue(); externalRequests.push(url.origin); return route.abort(); });
  page = await context.newPage(); page.setDefaultTimeout(6000); page.on('pageerror', error => errors.push(String(error)));
  await page.goto(origin + '/scripts/qa/agent-p19-design-ui.html', { waitUntil: 'domcontentloaded', timeout: 90000 }); await separator().waitFor();

  await check('左缘拖动到320和720，关闭重开与冷重载保留720', async () => {
    assert.equal(await width(), 400, '旧数据缺省400'); await dragTo(320); await dragTo(720);
    await page.evaluate(() => window.p19QA.panelOpen(false)); await page.locator('.agent-panel').waitFor({ state: 'detached' });
    await page.evaluate(() => window.p19QA.panelOpen(true)); await separator().waitFor(); assert.equal(await width(), 720);
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 90000 }); await separator().waitFor(); assert.equal(await width(), 720);
  });
  await check('双击恢复400，方向键10/40、Home320和End720完整可用', async () => {
    await separator().dblclick(); await frames(); assert.equal(await width(), 400); await waitSaved(400);
    await separator().focus(); await separator().press('ArrowLeft'); await frames(); assert.equal(await width(), 410);
    await separator().press('ArrowRight'); await frames(); assert.equal(await width(), 400);
    await separator().press('Shift+ArrowLeft'); await frames(); assert.equal(await width(), 440);
    await separator().press('Home'); await frames(); assert.equal(await width(), 320);
    await separator().press('End'); await frames(); assert.equal(await width(), 720); await waitSaved(720);
  });
  await check('鼠标拖动松手后离开不残留强调线，键盘聚焦仍可见', async () => {
    await page.locator('textarea').focus(); await dragTo(400); await page.mouse.move(20, 20);
    await page.waitForTimeout(180);
    const pointer = await separator().evaluate(el => ({ visible: el.matches(':focus-visible'), color: getComputedStyle(el, '::before').backgroundColor }));
    assert.equal(pointer.color, 'rgba(0, 0, 0, 0)', '鼠标松手并移出后强调线必须消失');
    await page.keyboard.press('Tab'); await separator().focus(); await separator().press('End'); await frames();
    const keyboard = await separator().evaluate(el => ({ visible: el.matches(':focus-visible'), color: getComputedStyle(el, '::before').backgroundColor }));
    assert.equal(keyboard.visible, true); assert.notEqual(keyboard.color, 'rgba(0, 0, 0, 0)', '键盘焦点保留可见强调线');
    await page.locator('textarea').focus(); await page.mouse.move(20, 20);
    return { pointer, keyboard };
  });
  await check('窗口收窄只临时限制显示宽度，恢复窗口后保持720偏好', async () => {
    await page.setViewportSize({ width: 800, height: 1000 }); await frames(); assert.equal(await width(), 560);
    await page.setViewportSize({ width: 320, height: 1000 }); await frames(); assert.equal(await width(), 320);
    assert.equal(await page.evaluate(() => window.p19QA.useAgent.getState().panelWidth), 720);
    await page.setViewportSize({ width: 1280, height: 1000 }); await frames(); assert.equal(await width(), 720);
  });
  await check('三主题320/720容器无横向溢出，工具与发送均在输入框右侧且上下排列', async () => {
    const columns = {};
    for (const target of [320, 720]) {
      await page.evaluate(target => window.p19QA.useAgent.getState().setPanelWidth(target), target); await scene('completed');
      for (const theme of ['light', 'dark', 'black']) {
        await page.evaluate(theme => window.p19QA.setTheme(theme), theme); await frames(); const value = await inputGeometry(); geometry.push({ target, theme, ...value });
        assert.equal(Math.round(value.panel.width), target); assert.equal(value.container.name, 'agent'); assert.equal(value.container.type, 'inline-size');
        assert(value.tools.left >= value.input.right - 1 && value.send.left >= value.input.right - 1, '工具和发送均在输入框右侧');
        assert(value.tools.bottom <= value.send.top + 1, '工具必须位于发送上方'); assert.equal(value.documentOverflow, false);
        for (const el of value.overflow) assert(el.scroll <= el.client + 1, `${target}px ${el.name} 横向溢出 ${el.scroll}/${el.client}`);
        const file = `panel-${theme}-${target}.png`; await page.screenshot({ path: path.join(evidence, file), animations: 'disabled' }); screenshots.push(file);
      }
      columns[target] = await page.locator('[data-agent-run-id="p19-current"] .ag-run-results').evaluate(el => getComputedStyle(el).gridTemplateColumns.split(' ').length);
    }
    assert(columns[720] > columns[320], '宽面板应实际增加成果网格列数'); return columns;
  });
  await check('2行紧凑模式工具横排，4行模式保留textarea高度', async () => {
    await page.setViewportSize({ width: 1280, height: 551 }); await scene('selection'); const compact = await inputGeometry();
    assert.equal(compact.rows, 2); assert.equal(compact.toolDirection, 'row'); assert(compact.tools.bottom <= compact.send.top + 1); assert(compact.tools.left >= compact.input.right - 1);
    await page.setViewportSize({ width: 1280, height: 1000 }); await frames(); const normal = await inputGeometry(); assert.equal(normal.rows, 4); assert(normal.input.height > compact.input.height);
    return { compact, normal };
  });
  await check('图片和视频混合所选通过工具按钮显式引用，文字不计数，重复引用不复制', async () => {
    await scene('selection');
    await page.evaluate(origin => {
      window.p19QA.useBoard.setState(s => ({ nodes: [...s.nodes, { id: 'selected-video', type: 'video', position: { x: 0, y: 0 }, data: { status: 'done', src: origin + '/__qa_video/selected.webm', name: '选中视频', dur: 4 } }] }));
      window.p19QA.select(['result-0', 'selected-video', 'plain-text']);
    }, origin); await frames();
    const button = page.getByRole('button', { name: '引用所选 2 张', exact: true }); await button.waitFor();
    assert.equal(await page.locator('.ag-reference-plan').count(), 0); assert.equal(await page.getByText('已选 2 个节点', { exact: true }).count(), 0);
    assert.deepEqual(await page.evaluate(() => [window.p19QA.useAgent.getState().attachments.length, window.p19QA.useAgent.getState().mediaAttachments.length]), [0, 0]);
    await button.click(); await button.click();
    assert.deepEqual(await page.evaluate(() => [window.p19QA.useAgent.getState().attachments.length, window.p19QA.useAgent.getState().mediaAttachments.length]), [1, 1]);
    await page.evaluate(() => window.p19QA.select([])); await frames(); assert.equal(await button.count(), 0);
  });
  const fixture = page.evaluate(recordWebmFixture).then(({ bytes, ...recording }) => {
    videoDiagnostics.push({ recording });
    videoBytes = finishWebm(Buffer.from(bytes), recording.durationMs);
    assert(videoBytes.length > 100);
  });
  await check('生成本地可解码的WebM技术夹具，不访问摄像头或麦克风', async () => {
    await fixture;
    const probe = await page.evaluate(async origin => {
      const video = document.createElement('video'); video.muted = true; video.preload = 'auto';
      try {
        await new Promise((resolve, reject) => {
          const timer = setTimeout(() => reject(Error('技术视频解码超过6秒')), 6000);
          video.onloadeddata = () => { clearTimeout(timer); resolve(); };
          video.onerror = () => { clearTimeout(timer); reject(Error('技术视频解码失败：' + video.error?.message)); };
          video.src = origin + '/__qa_video/fixture-probe.webm';
        });
        if (!Number.isFinite(video.duration) || video.duration <= 0) throw Error('技术视频缺少有限时长');
        await new Promise((resolve, reject) => {
          const timer = setTimeout(() => reject(Error('技术视频寻帧超过6秒：' + video.readyState + '/' + video.duration)), 6000);
          video.onseeked = () => { clearTimeout(timer); resolve(); };
          video.onerror = () => { clearTimeout(timer); reject(Error('技术视频寻帧失败：' + video.error?.message)); };
          video.currentTime = Math.min(0.3, video.duration / 3);
        });
        const canvas = document.createElement('canvas'); canvas.width = video.videoWidth; canvas.height = video.videoHeight; const ctx = canvas.getContext('2d'); ctx.drawImage(video, 0, 0);
        return { duration: video.duration, width: video.videoWidth, height: video.videoHeight, pixel: [...ctx.getImageData(0, 0, 1, 1).data] };
      } finally { video.src = ''; }
    }, origin);
    assert.equal(probe.width, 64); assert.equal(probe.height, 64); assert.equal(probe.pixel[3], 255); videoDiagnostics.push({ fixtureProbe: probe });
    return { bytes: videoBytes.length, probe };
  });
  for (const route of ['选择', '粘贴', '拖入']) await check(route + '视频仅加入本轮媒体附件，首帧/时长可见并可删除', async () => {
    await fixture;
    await scene('selection'); const before = await page.evaluate(() => window.p19QA.useBoard.getState().nodes.map(node => node.id));
    const name = route + '.webm';
    if (route === '选择') {
      assert.equal(await page.locator('.agent-panel input[type="file"]').getAttribute('accept'), 'image/*,video/*');
      await page.locator('.agent-panel input[type="file"]').setInputFiles({ name, mimeType: 'video/webm', buffer: videoBytes });
    } else await page.evaluate(({ route, name, bytes }) => {
      const file = new File([new Uint8Array(bytes)], name, { type: 'video/webm' }), transfer = new DataTransfer(); transfer.items.add(file);
      const event = route === '粘贴' ? new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }) : new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true });
      document.querySelector(route === '粘贴' ? '.agent-panel textarea' : '.agent-panel').dispatchEvent(event);
    }, { route, name, bytes: [...videoBytes] });
    await page.waitForFunction(() => window.p19QA.useAgent.getState().mediaAttachments.length === 1);
    const state = await page.evaluate(() => ({ images: window.p19QA.useAgent.getState().attachments, media: window.p19QA.useAgent.getState().mediaAttachments, ids: window.p19QA.useBoard.getState().nodes.map(node => node.id) }));
    assert.deepEqual(state.images, []); assert.deepEqual(state.ids, before, '准备附件阶段不落无关画布节点'); assert.equal(state.media[0].name, name); assert.equal(state.media[0].kind, 'video'); assert.equal(state.media[0].dur, 4); assert.equal(state.media[0].src, origin + '/__qa_video/' + encodeURIComponent(name));
    const card = page.locator('.ag-att-item.ag-att-video'); await card.waitFor(); assert.match(await card.innerText(), /4s|0:04|4\s*秒/);
    try { await page.waitForFunction(() => document.querySelector('.ag-att-video img')?.naturalWidth > 0); }
    catch (error) { videoDiagnostics.push({ route, html: await card.innerHTML(), requests: mediaRequests.filter(row => row.url.includes(encodeURIComponent(name))) }); throw error; }
    if (route === '选择') { const file = 'panel-video-reference.png'; await page.locator('.agent-panel').screenshot({ path: path.join(evidence, file), animations: 'disabled' }); screenshots.push(file); }
    await page.evaluate(() => window.p19QA.useAgent.setState(state => ({ mediaAttachments: state.mediaAttachments.map(({dur, ...media}) => media) })));
    await card.locator('.vt-dur').waitFor({state:'visible'}); assert.match(await card.locator('.vt-dur').innerText(), /\d+[sm:]|\d+:\d+/,'已有素材未登记时长时仍显示封面读取的实际时长');
    await page.getByRole('button', { name: '移除视频 ' + name, exact: true }).click(); assert.equal(await page.evaluate(() => window.p19QA.useAgent.getState().mediaAttachments.length), 0);
  });
  await check('拖入音频明确提示且不产生图片、视频或画布节点', async () => {
    await scene('selection'); const before = await page.evaluate(() => window.p19QA.useBoard.getState().nodes.map(node => node.id));
    await page.evaluate(() => { const transfer = new DataTransfer(); transfer.items.add(new File(['audio'], '声音.wav', { type: 'audio/wav' })); document.querySelector('.agent-panel').dispatchEvent(new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true })); });
    await page.waitForFunction(async () => { const { useUi } = await import('/src/core/stores/uiStore.ts'); return useUi.getState().toasts.some(toast => toast.msg === '暂不支持音频附件'); });
    assert.deepEqual(await page.evaluate(() => [window.p19QA.useAgent.getState().attachments.length, window.p19QA.useAgent.getState().mediaAttachments.length]), [0, 0]); assert.deepEqual(await page.evaluate(() => window.p19QA.useBoard.getState().nodes.map(node => node.id)), before);
  });
  await check('编辑这张图追加附件，保留已有图片且去重', async () => {
    await scene('selection');
    await page.evaluate(() => { const q = window.p19QA; q.useAgent.getState().addAttachments([q.images[0]]); q.patchMessage({ text: '已生成图片', results: [{ kind: 'image', src: q.images[1], prompt: '第二张图片' }] }); }); await frames();
    const edit = page.getByRole('button', { name: '编辑这张图', exact: true }); await edit.click(); await edit.click();
    assert.deepEqual(await page.evaluate(() => window.p19QA.useAgent.getState().attachments), await page.evaluate(() => window.p19QA.images.slice(0, 2)));
  });
  await check('同一回复三张起使用缩略图网格，三主题320/400三列和720五列', async () => {
    await scene('selection');
    await page.evaluate(() => { const q = window.p19QA; q.patchMessage({ text: '已完成9张表情，可点图放大查看。', results: Array.from({ length: 9 }, (_, i) => ({ kind: 'image', src: q.images[i % 3], prompt: '表情 ' + (i + 1) })) }); });
    const gridGeometry = [];
    for (const target of [320, 400, 720]) for (const theme of ['light', 'dark', 'black']) {
      await page.evaluate(({target,theme}) => { window.p19QA.useAgent.getState().setPanelWidth(target); window.p19QA.setTheme(theme); }, {target,theme}); await frames();
      const grid = page.locator('.ag-results-grid'); assert.equal(await grid.count(), 1, '多张图片应使用网格');
      const value = await grid.evaluate(el => ({ columns: getComputedStyle(el).gridTemplateColumns.split(' ').length, width: el.clientWidth, scroll: el.scrollWidth, cards: [...el.querySelectorAll('.ag-result-image')].map(card => { const r = card.getBoundingClientRect(), preview = card.querySelector('.ag-res-preview').getBoundingClientRect(); return { width: r.width, height: r.height, previewWidth: preview.width, previewHeight: preview.height, actions: getComputedStyle(card.querySelector('.ag-res-acts')).position }; }) }));
      assert.equal(value.columns, target === 720 ? 5 : 3); assert.equal(value.cards.length, 9); assert(value.scroll <= value.width + 1);
      for (const card of value.cards) { assert(Math.abs(card.previewWidth - card.previewHeight) < 1, '缩略图保持正方形：' + JSON.stringify(card)); assert.equal(card.actions, 'absolute', '操作按钮不占下一行'); }
      gridGeometry.push({target,theme,...value});
      if (target !== 400) { const file = `result-grid-${theme}-${target}.png`; await page.screenshot({ path: path.join(evidence, file), animations: 'disabled' }); screenshots.push(file); }
    }
    return gridGeometry;
  });
  await check('网格预览、悬停编辑、键盘操作和画布定位可用，1至2张保留大图', async () => {
    const preview = page.getByRole('button', { name: '预览第1张图片', exact: true }); await preview.click();
    assert.equal(await page.evaluate(async () => { const {useUi}=await import('/src/core/stores/uiStore.ts'); return useUi.getState().lightbox === window.p19QA.images[0]; }), true);
    await page.evaluate(async () => { const {useUi}=await import('/src/core/stores/uiStore.ts'); useUi.getState().setLightbox(null); window.p19QA.useAgent.setState({attachments:[]}); });
    const card = page.locator('.ag-result-image').first(); await card.hover();
    const edit = page.getByRole('button', { name: '编辑第1张图片', exact: true }); await edit.click();
    assert.deepEqual(await page.evaluate(() => window.p19QA.useAgent.getState().attachments), [await page.evaluate(() => window.p19QA.images[0])]);
    await page.mouse.move(20,20); await preview.focus(); await page.keyboard.press('Tab'); assert.equal(await edit.evaluate(el => el === document.activeElement), true); await edit.press('Enter');
    assert.equal(await page.evaluate(() => window.p19QA.useAgent.getState().attachments.length), 1, '编辑重复点击仍去重');
    const locate = page.getByRole('button', { name: '定位第1张图片', exact: true }); await locate.focus(); await locate.press('Enter');
    assert.deepEqual(await page.evaluate(() => window.p19QA.useBoard.getState().nodes.filter(n => n.selected).map(n => n.id)), ['result-0']);
    for (const count of [1, 2]) {
      await page.evaluate(count => { const q=window.p19QA; q.patchMessage({results:q.images.slice(0,count).map(src => ({kind:'image',src,prompt:'大图结果'}))}); }, count); await frames();
      assert.equal(await page.locator('.ag-results-grid').count(), 0); assert.equal(await page.getByRole('button', {name:'编辑这张图',exact:true}).count(), count);
      assert(await page.locator('.ag-result').first().evaluate(el => el.clientWidth > 260), '少量结果保留原大图尺寸');
    }
  });
  await check('无未处理异常或外网/付费模型请求，截图总量小于20MB', async () => {
    assert.deepEqual(errors, []); assert.deepEqual(externalRequests, []);
    const bytes = (await Promise.all(screenshots.map(file => fs.stat(path.join(evidence, file))))).reduce((sum, file) => sum + file.size, 0); assert(bytes < 20 * 1024 * 1024); return { screenshotBytes: bytes };
  });
} catch (error) { checks.push({ name: '浏览器测试环境', passed: false, error: error.stack ?? String(error) }); }
finally {
  await browser?.close(); await server.close();
  const result = { at: new Date().toISOString(), port, scope: '真实AgentPanel/AgentRunFeed/Store/CSS/VideoThumb；导入文件持久地址端口受控，不替代原生落盘和委托上下文专项', checks, passed: checks.filter(row => row.passed).length, failed: checks.filter(row => !row.passed).length, geometry, screenshots, transforms, videoDiagnostics, mediaRequests, errors, externalRequests, realModelCalls: 0 };
  await fs.writeFile(path.join(evidence, 'summary.json'), JSON.stringify(result, null, 2)); console.log(JSON.stringify({ passed: result.passed, failed: result.failed, evidence })); if (result.failed) process.exitCode = 1;
}
