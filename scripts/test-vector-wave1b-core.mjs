import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtemp, readFile, rmdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { test } from 'node:test';

const require = createRequire(import.meta.url);
const esbuild = createRequire(require.resolve('vite'))('esbuild');
const { chromium } = createRequire(
  'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/placeholder.js',
)('playwright');
const content = await esbuild.build({
  stdin: {
    resolveDir: process.cwd(),
    contents: [
      ...['sourceImport', 'cornerRefine', 'svgGrouping', 'unlimitedSvgPost']
        .map(name => 'export * from "./src/core/vectorRebuild/' + name + '";'),
      'export * from "./src/core/comfyUnlimitedSvg";',
      'export * from "./src/core/externalDepLinks";',
      'export * from "./src/ui/ExternalDepBadge";',
      'export { useUi } from "./src/core/stores/uiStore";',
      'export { useVectorParts } from "./src/core/stores/vectorPartsStore";',
      'export { createElement } from "react";',
      'export { createRoot } from "react-dom/client";',
    ].join('\n'),
  },
  jsx: 'automatic', bundle: true, write: false, format: 'iife', globalName: 'wave',
  loader: { '.css': 'empty' },
  define: { 'process.env.NODE_ENV': '"production"', 'import.meta.env.DEV': 'false', 'import.meta.hot': 'undefined' },
});
const tmp = await mkdtemp(resolve('work/build-cache/wave1b-browser-'));
let browser;
try {
  browser = await chromium.launch({
    executablePath: process.env.MOMO_QA_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
    env: { ...process.env, TEMP: tmp, TMP: tmp, TMPDIR: tmp },
  });
  const page = await browser.newPage();
  await page.route('**/*', route => route.request().url() === 'http://wave1b.test/'
    ? route.fulfill({ contentType: 'text/html', body: '<!doctype html><div id="mount"></div>' })
    : route.abort());
  await page.goto('http://wave1b.test/');
  await page.addScriptTag({ content: content.outputFiles[0].text });
  await page.addStyleTag({ content: await readFile('src/ui/externalDepBadge.css', 'utf8') });
  const call = (method, ...args) => page.evaluate(({ method, args }) => wave[method](...args), { method, args });
  const svg = (body, attrs = 'viewBox="0 0 100 100"') =>
    '<svg xmlns="http://www.w3.org/2000/svg" ' + attrs + '>' + body + '</svg>';

  const rect = '<rect width="20" height="20" fill="#f00"/>';
  const bounds = { width: 100, height: 100 };
  const opts = { targetWidth: 100, targetHeight: 100, idPrefix: 'qa', removeWhiteBg: false };
  const clean = (body, options = {}, attrs) => call('validateAndCleanUnlimitedSvg', svg(body, attrs), { ...opts, ...options });
  const render = async (text, samples) => page.evaluate(async ({ text, samples }) => {
    const image = new Image();
    image.src = 'data:image/svg+xml,' + encodeURIComponent(text);
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 100;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(image, 0, 0, 100, 100);
    return samples
      ? samples.map(([x, y]) => [...ctx.getImageData(x, y, 1, 1).data])
      : [...ctx.getImageData(0, 0, 100, 100).data];
  }, { text, samples });

  await test('drop classification respects extension and MIME', async () => {
    for (const [name, mime, expected] of [
      [' vector.SvG ', 'image/png', 'svg'], ['art.AI', '', 'illustrator-native'],
      ['art.cdr', 'image/jpeg', 'illustrator-native'], ['art', 'IMAGE/WEBP; a=b', 'raster'],
      ['art.constructor', '', 'other'], ['art', '__proto__', 'other'],
    ]) assert.equal(await call('classifyVectorDropFile', name, mime), expected);
  });
  await test('valid vector is sanitized and preserves dimensions', async () => {
    const result = await call('inspectRawSvg', svg('<!--comment-->' + rect, 'width="1in" viewBox="0 0 10 5"'));
    assert.equal(result.kind, 'native-vector');
    assert.equal(result.width, 96);
    assert.equal(result.height, 48);
    assert.equal(result.elementCount, 1);
    assert.doesNotMatch(result.sanitizedSvg, /comment/);
  });
  await test('bitmap wrapper ignores decorative definitions and rejects remote image', async () => {
    const image = '<image width="100" height="100" href="data:image/png;base64,AA=="/>';
    for (const body of [image, '<defs>' + rect + '</defs>' + image]) {
      assert.equal((await call('inspectRawSvg', svg(body))).kind, 'raster-wrapper');
    }
    assert.equal((await call('inspectRawSvg', svg(image.replace('data:image/png;base64,AA==', 'https://example.test/image.png')))).kind, 'invalid');
  });
  await test('rejects inert-only, script, event, mixed-image and malformed SVG', async () => {
    for (const input of [
      svg('<defs>' + rect + '</defs>'), svg(rect + '<script/>'), svg('<g onclick="void 0">' + rect + '</g>'),
      svg(rect + '<image/>'), '<!DOCTYPE svg>' + svg(rect), '<svg>', '<html/>',
    ]) assert.equal((await call('inspectRawSvg', input)).kind, 'invalid', input);
  });
  await test('balanced preserves every byte; sharp preserves closed holes and restores flat cubics', async () => {
    const input = svg("<!--<path d='M0 0 C1 0 2 0 3 0'/>--><path fill-rule='evenodd' d='M0 0 C3 .1 7 0 10 0 V10 H0 Z M2 2H8V8H2Z'/>");
    assert.deepEqual(await call('refineSvgCorners', input, 'balanced'), {
      svg: input, straightenedSegments: 0, sharpenedCorners: 0, smoothedRuns: 0,
    });
    const result = await call('refineSvgCorners', input, 'sharp');
    assert.equal(result.straightenedSegments, 1);
    assert.match(result.svg, /M 0 0 L 10 0 L 10 10 L 0 10 Z M2 2H8V8H2Z/);
    assert.match(result.svg, /fill-rule='evenodd'/);
    assert.match(result.svg, /<!--<path d='M0 0 C1 0 2 0 3 0'/);
    assert.doesNotMatch(result.svg, /NaN|Infinity/);
  });
  await test('sharp preserves a small enclosed curve and high-precision untouched vertices', async () => {
    const loop = svg('<path d="M0 0 C.2 .2 .2 -.2 0 0 Z"/>');
    assert.equal((await call('refineSvgCorners', loop, 'sharp')).svg, loop);
    const precise = svg('<path d="M0 0 C2 0 3 0 5 0 L5 .000031 Z"/>');
    assert.match((await call('refineSvgCorners', precise, 'sharp')).svg, /0.000031/);
    for (const d of ['M1e309 0 L2 0', 'M 0 0 C2 1', 'M1e308 0 C1e308 0 1e308 0 1e308 0']) {
      assert.equal((await call('refineSvgCorners', svg('<path d="' + d + '"/>'), 'sharp')).straightenedSegments, 0);
    }
  });
  await test('coincident closing corner does not shift the following relative hole', async () => {
    const d = 'M1 0 H9 V9 H0 V1 C0 .45 .45 0 1 0 Z m2 2h4v4h-4z';
    const result = await call('refineSvgCorners', svg('<path d="' + d + '"/>'), 'sharp', { flatnessPx: 0.01 });
    assert.equal(result.sharpenedCorners, 1);
    const [item] = await call('extractSvgItems', result.svg);
    const pathData = / d="([^"]+)"/.exec(item.xml)[1];
    const points = await call('samplePathSubpaths', pathData);
    assert.deepEqual(points[1].points[0], { x: 3, y: 2 });
    assert.equal(points[1].closed, true);
  });
  await test('color extraction, inherited recolor, default black and removal', async () => {
    const source = svg('<g fill="#f00">' + rect + '<rect x="25" width="10" height="10"/></g><circle cx="70" cy="40" r="5"/>');
    assert.deepEqual((await call('extractSvgColors', source)).map(x => [x.color, x.count]), [['#ff0000', 2], ['#000000', 1]]);
    assert.equal((await call('extractSvgColors', await call('replaceSvgColor', source, '#000', '#fff')))[1].color, '#ffffff');
    assert.equal((await call('extractSvgColors', await call('replaceSvgColor', source, 'red', '#00ff00')))[0].color, '#00ff00');
    assert.equal((await call('extractSvgItems', await call('replaceSvgColor', source, '#f00', 'remove'))).length, 1);
    await assert.rejects(call('replaceSvgColor', source, 'none', '#fff'), /颜色/);
  });
  await test('spatial grouping joins touching foreground, separates islands and enforces limit', async () => {
    const source = svg(rect + '<rect x="21" width="10" height="20"/><rect x="80" width="10" height="20"/>');
    const { parts } = await call('buildInitialProductionParts', source, 100, 100);
    assert.deepEqual(parts.map(p => p.itemIndices), [[0, 1], [2]]);
    assert.equal((await call('buildInitialProductionParts', source, 100, 100, 2)).truncated, true);
    const merged = await call('mergeProductionParts', parts, parts.map(p => p.id), 'all', 'custom');
    assert.equal(merged.length, 1);
    assert.equal((await call('splitPartBySpace', source, merged, merged[0].id)).length, 2);
  });
  await test('group serialization is pixel-identical across occlusion and preserves OCG metadata', async () => {
    const body = '<rect id="a" width="55" height="55" fill="#f00"/>' +
      '<rect id="b" x="30" y="30" width="70" height="70" fill="#00f"/>' +
      '<rect id="c" x="40" y="40" width="40" height="40" fill="#f00"/>' + rect;
    const parts = [{ id: 'piece', name: 'A & B', role: 'custom', itemIndices: [0, 2, 3] }];
    const source = svg(body);
    const result = await call('serializeGroupedSvg', source, parts);
    assert.deepEqual(await render(result), await render(source));
    assert.equal(result.match(/data-part="piece"/g).length, 2);
    assert.match(result, /<title>A &amp; B<\/title>/);
    assert.match(result, /data-color-group=/);
    assert.equal(await call('serializeGroupedSvg', result, parts), result);
  });
  await test('retrace clips in canvas space across transforms, and prefixes root and gradient IDs', async () => {
    const base = svg('<g transform="translate(10 0)"><rect width="100" height="100" fill="#00f"/></g>');
    const patch = svg('<defs><linearGradient id="paint"><stop offset="0" stop-color="#f00"/></linearGradient></defs><rect x="5" y="5" width="60" height="60" fill="url(#paint)"/>',
      'id="root" viewBox="5 5 60 60"');
    const result = await call('compositeLocalRetraceSvg', base, patch,
      { x: 20, y: 30, width: 40, height: 40, padLeft: 5, padTop: 5 }, bounds, 'local');
    assert.match(result, /id="local-root"/);
    assert.match(result, /fill="url\(#local-paint\)"/);
    assert.match(result, /data-part="local-retrace-local"/);
    assert.deepEqual(await render(result, [[19, 35], [20, 30], [59, 69], [60, 65], [40, 70]]),
      [[0, 0, 255, 255], [255, 0, 0, 255], [255, 0, 0, 255], [0, 0, 255, 255], [0, 0, 255, 255]]);
    await assert.rejects(call('compositeLocalRetraceSvg', base, svg('<script/>'),
      { x: 20, y: 30, width: 40, height: 40, padLeft: 5, padTop: 5 }, bounds, 'local'), /净化/);
  });
  await test('loopback address and normalized template contract', async () => {
    for (const host of ['localhost:8188', 'http://127.0.0.1/', 'https://[::1]:8188']) {
      assert.match(await call('assertUnlimitedSvgLocalHost', host), /^https?:\/\//);
    }
    for (const host of ['https://example.test', 'localhost.evil.test', 'http://a@localhost', 'http://localhost/path', 'http://localhost?x=1', 'http://localhost#x', 'ftp://localhost']) {
      await assert.rejects(call('assertUnlimitedSvgLocalHost', host));
    }
    const config = await call('normalizeUnlimitedSvgConfig', { scope: 'full', maxTokens: 2, seed: -1, imageSize: 12 });
    assert.equal(config.removeWhiteBg, false);
    assert.equal(config.maxTokens, 16384);
    assert.equal(config.seed, 0);
    assert.equal(config.imageSize, 2048);
    const template = await call('createUnlimitedSvgTemplate', config, 'in.png', 'unlimited_svg_bf16.safetensors');
    assert.deepEqual(Object.values(template).map(node => node.class_type), ['LoadImage', 'CLIPLoader', 'UnlimitedSVG_ImageToSVG', 'SaveSVGNode']);
    assert.deepEqual(template['3'].inputs.mask, ['1', 1]);
    await assert.rejects(call('createUnlimitedSvgTemplate', config, '../in.png', 'model'));
  });
  await test('Comfy preflight requires all nodes and supports both weight-list shapes', async () => {
    const results = await page.evaluate(async () => {
      const info = Object.fromEntries(wave.UNLIMITED_SVG_REQUIRED_NODES.map(name => [name, {}]));
      const names = ['other.safetensors', 'unlimited_svg_q4.safetensors', 'unlimited_svg_bf16.safetensors'];
      const run = (nodes, host = 'localhost') => wave.probeUnlimitedSvgEnvironment(host, undefined, (url, init) => {
        if (!url.endsWith('/object_info') || init.redirect !== 'error') throw Error('request contract');
        return Promise.resolve(Response.json(nodes));
      });
      const probes = [];
      for (const list of [[names, {}], names, [[]]]) {
        info.CLIPLoader = { input: { required: { clip_name: list } } };
        probes.push(await run(info));
      }
      for (const name of wave.UNLIMITED_SVG_REQUIRED_NODES) probes.push(await run({ ...info, [name]: [] }));
      probes.push(await run(info, 'https://remote.test'));
      return probes;
    });
    for (const result of results.slice(0, 2)) {
      assert.equal(result.ready, true);
      assert.equal(result.defaultModel, 'unlimited_svg_bf16.safetensors');
      assert.equal(result.models.length, 2);
    }
    assert.equal(results[2].ready, false);
    assert.deepEqual(results.slice(3, 7).flatMap(r => r.missingNodes), ['LoadImage', 'CLIPLoader', 'UnlimitedSVG_ImageToSVG', 'SaveSVGNode']);
    assert.equal(results[7].online, false);
  });
  await test('Comfy upload, history and file-view success with no redirects', async () => {
    const result = await page.evaluate(async () => {
      const requests = [];
      const stages = [];
      let polled = false;
      const run = await wave.runUnlimitedSvgViaComfy({
        host: 'localhost:8188', png: new Uint8Array([1]), pollMs: 10,
        modelName: 'unlimited_svg_bf16.safetensors', clientId: 'qa',
        onProgress: p => stages.push(p.stage),
        fetch: async (url, init) => {
          requests.push([new URL(url).pathname, init.redirect, init.method || 'GET']);
          if (url.endsWith('/upload/image')) return Response.json({ name: init.body.get('image').name });
          if (url.endsWith('/prompt')) return Response.json({ prompt_id: 'test' });
          if (url.endsWith('/queue')) return Response.json({ queue_running: [[0, 'test']] });
          if (url.endsWith('/history/test')) {
            if (!polled) { polled = true; return Response.json({}); }
            return Response.json({ test: { outputs: { 4: { svg: [{ filename: 'output.svg', subfolder: 'svg' }] } } } });
          }
          if (url.includes('/view?')) return new Response('<svg/>');
          throw Error(url);
        },
      });
      return { run, requests, stages };
    });
    assert.equal(result.run.filename, 'output.svg');
    assert.equal(result.run.subfolder, 'svg');
    assert.deepEqual(result.stages, ['upload', 'running', 'done']);
    assert.ok(result.requests.every(request => request[1] === 'error'));
  });
  await test('Comfy cancellation after submission sends interrupt and removes accepted job', async () => {
    const result = await page.evaluate(async () => {
      const controller = new AbortController();
      const requests = [];
      let error = '';
      try {
        await wave.runUnlimitedSvgViaComfy({
          host: 'localhost:8188', png: new Uint8Array([1]), clientId: 'qa', modelName: 'model', signal: controller.signal,
          fetch: async (url, init) => {
            requests.push([new URL(url).pathname, init.method, typeof init.body === 'string' ? init.body : null]);
            if (url.endsWith('/upload/image')) return Response.json({ name: 'source.png' });
            if (url.endsWith('/prompt')) { controller.abort(); return Response.json({ prompt_id: 'late' }); }
            if (url.endsWith('/queue') && !init.method) return Response.json({ queue_running: [[0, 'late']] });
            if (url.endsWith('/queue') && !init.method) return Response.json({ queue_running: [[0, 'late']] });
            return Response.json({});
          },
        });
      } catch (e) { error = e.name; }
      return { requests, error };
    });
    assert.equal(result.error, 'AbortError');
    assert.ok(result.requests.some(([path, method]) => path === '/interrupt' && method === 'POST'));
    assert.ok(result.requests.some(([path, method, body]) => path === '/queue' && method === 'POST' && JSON.parse(body).delete[0] === 'late'));
  });
  await test('subject crop uses 6px margin, alpha threshold and canvas bounds', async () => {
    const result = await page.evaluate(() => {
      const rgba = new Uint8ClampedArray(30 * 20 * 4);
      const empty = wave.computeOpaqueSubjectCrop(rgba, 30, 20);
      rgba[3] = 15;
      rgba[(10 * 30 + 28) * 4 + 3] = 16;
      return { empty, crop: wave.computeOpaqueSubjectCrop(rgba, 30, 20) };
    });
    assert.deepEqual(result.empty, { x: 0, y: 0, width: 30, height: 20 });
    assert.deepEqual(result.crop, { x: 22, y: 4, width: 8, height: 13 });
  });
  await test('postprocessing rejects empty, malformed, active and non-drawing content', async () => {
    for (const body of ['<defs/>', '<defs><clipPath id="a">' + rect + '</clipPath></defs>', '<path d="M0 0"/>', rect + '<script/>']) {
      await assert.rejects(clean(body), /空结果|净化/);
    }
    await assert.rejects(call('validateAndCleanUnlimitedSvg', svg(rect).slice(0, -2), opts), /良构/);
  });
  await test('zero-area closed paths are detected through use and IDs remain unique', async () => {
    const result = await clean('<defs><path id="p" d="M2 2 L8 8 L2 2 Z"/></defs><use href="#p"/><use href="#p" x="10"/>' + rect);
    assert.equal(result.drawableCount, 3);
    assert.equal(result.degenerateWarnings.length, 1);
    assert.match(result.degenerateWarnings[0], /2 处/);
    assert.doesNotMatch(result.svg, /<use/);
    const ids = [...result.svg.matchAll(/ id="([^"]+)"/g)].map(match => match[1]);
    assert.equal(new Set(ids).size, ids.length);
    assert.equal((await clean('<path d="M2 2 L8 8 Z"/>' + rect)).degenerateWarnings.length, 1);
  });
  await test('missing paint reference uses fallback and numeric dimensions map into crop', async () => {
    const result = await clean('<rect width="10" height="10" fill="url(#gone)"/>', {
      crop: { x: 20, y: 30, width: 20, height: 20 }, fallbackFill: '#0f0',
    }, 'width="10" height="10" id="root"');
    assert.equal(result.repairedRefs.length, 1);
    assert.match(result.svg, /id="qa-root"/);
    assert.deepEqual(await render(result.svg, [[19, 30], [20, 30], [39, 49], [40, 50]]),
      [[0, 0, 0, 0], [0, 255, 0, 255], [0, 255, 0, 255], [0, 0, 0, 0]]);
  });
  await test('white background removal respects actual shape, stacking, clipping and 95% threshold', async () => {
    const white = '<rect width="100" height="100" fill="#fff"/>';
    const keep = '<rect id="keep" x="50" y="50" width="10" height="10" fill="#fff"/>';
    const result = await clean(white + rect + keep, { removeWhiteBg: true });
    assert.equal(result.removedWhiteBg, true);
    assert.equal(result.drawableCount, 2);
    assert.match(result.svg, /id="qa-keep"/);
    for (const body of [
      '<circle cx="50" cy="50" r="50" fill="#fff"/>' + rect,
      rect + white,
      '<rect width="94.99" height="100" fill="#fff"/>' + rect,
      '<rect width="100" height="100" fill="#ffffff80"/>' + rect,
      '<defs><clipPath id="clip"><rect width="10" height="10"/></clipPath></defs><g clip-path="url(#clip)">' + white + '</g>' + rect,
    ]) assert.equal((await clean(body, { removeWhiteBg: true })).removedWhiteBg, false, body);
    assert.equal((await clean(white.replace('width="100"', 'width="95"') + rect, { removeWhiteBg: true })).removedWhiteBg, true);
    await assert.rejects(clean(white, { removeWhiteBg: true }), /空结果/);
  });
  await test('dependency actions use the existing settings tabs', async () => {
    const result = await page.evaluate(() => {
      const settings = [];
      wave.useUi.setState({ openSettings: tab => settings.push(tab) });
      for (const kind of ['comfyui', 'python', 'illustrator', 'coreldraw', 'external-vector']) wave.openExternalDepSetup(kind);
      return { settings, focusPython: wave.useVectorParts.getState().focusRequested };
    });
    assert.deepEqual(result.settings, ['comfy', 'vectorParts']);
    assert.equal(result.focusPython, true);
  });
  await test('badge renders ready, stopped and missing with explicit actions', async () => {
    await page.evaluate(() => {
      const root = wave.createRoot(document.getElementById('mount'));
      root.render(['ready', 'stopped', 'missing'].map(status => wave.createElement('div', { key: status, style: { position: 'relative', width: 150, height: 35 } }, wave.createElement(wave.ExternalDepBadge, {
        key: status, kind: status === 'missing' ? 'python' : 'comfyui', status, corner: true,
        ...(status === 'stopped' ? { onAction: () => { window.badgeClicked = true; } } : {}),
      }))));
    });
    for (const [status, label] of [['ready', '已就绪'], ['stopped', '未启动'], ['missing', '未安装']]) {
      const badge = page.locator('.extdep-corner .extdep[data-status="' + status + '"]');
      await badge.waitFor({ state: 'attached' });
      assert.match(await badge.getAttribute('title'), new RegExp(label));
    }
    await page.locator('.extdep[data-status="stopped"]').click();
    assert.equal(await page.evaluate(() => window.badgeClicked), true);
  });
  await test('sharp preserves a thin closed lens', async () => {
    const lens = svg('<path d="M0 0 C3 .1 7 .1 10 0 C7 -.1 3 -.1 0 0 Z"/>');
    assert.equal((await call('refineSvgCorners', lens, 'sharp')).svg, lens);
  });
  await test('wrapper rejects stylesheets and external references', async () => {
    const image = '<image width="100" height="100" href="data:image/png;base64,AA=="/>';
    for (const body of ['<style>@import "https://example.test/css";</style>' + image,
      '<a href="https://example.test/">' + image + '</a>',
      '<defs><image href="https://example.test/p.png"/></defs>' + image]) {
      assert.equal((await call('inspectRawSvg', svg(body))).kind, 'invalid', body);
    }
  });
  await test('grouping preserves prior external layer metadata', async () => {
    const source = svg('<g id="previous" data-part="source"><title>Existing</title>' + rect + '</g>',
      'id="part-1-" viewBox="0 0 100 100"');
    const result = await call('serializeGroupedSvg', source,
      [{ id: '1?', name: 'New', role: 'custom', hidden: true, itemIndices: [0] }]);
    assert.match(result, /data-part="source"><title>Existing<\/title>/);
    assert.match(result, /id="part-1--2"/);
    assert.match(result, /data-part-hidden="true"/);
    assert.deepEqual(await render(result, [[5, 5]]), [[0, 0, 0, 0]]);
  });
  await test('Comfy pre-abort makes no request and deadline reaches in-flight upload', async () => {
    const result = await page.evaluate(async () => {
      const controller = new AbortController();
      controller.abort();
      const requests = [];
      const run = signal => wave.runUnlimitedSvgViaComfy({
        host: 'localhost', png: new Uint8Array([1]), modelName: 'model', timeoutMs: 1000, signal,
        fetch: (url, init) => {
          requests.push(new URL(url).pathname);
          return new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason), { once: true }));
        },
      }).catch(error => error.name);
      return { cancelled: await run(controller.signal), timedOut: await run(), requests };
    });
    assert.deepEqual(result, { cancelled: 'AbortError', timedOut: 'TimeoutError', requests: ['/upload/image'] });
  });
  await test('nested use preserves transforms and reports degenerate descendants', async () => {
    const result = await clean('<defs><g id="shape"><rect width="5" height="5" fill="#f00"/><path d="M0 0L2 2Z"/></g>' +
      '<use id="inner" href="#shape" x="10"/></defs><use href="#inner" x="20"/>');
    assert.deepEqual(await render(result.svg, [[20, 1], [30, 1], [35, 1]]), [[0, 0, 0, 0], [255, 0, 0, 255], [0, 0, 0, 0]]);
    assert.equal(result.degenerateWarnings.length, 1);
    await assert.rejects(clean(rect + '<use id="loop" href="#loop"/>'), /净化/);
  });
  await test('cancelling a queued job leaves another running job alone', async () => {
    const result = await page.evaluate(async () => {
      const controller = new AbortController();
      const calls = [];
      await wave.runUnlimitedSvgViaComfy({
        host: 'localhost', png: new Uint8Array([1]), clientId: 'qa', modelName: 'model', signal: controller.signal,
        fetch: async (url, init) => {
          const path = new URL(url).pathname;
          calls.push([path, init.method || 'GET']);
          if (path === '/upload/image') return Response.json({ name: 'input.png' });
          if (path === '/prompt') { controller.abort(); return Response.json({ prompt_id: 'pending' }); }
          if (path === '/queue' && !init.method) return Response.json({ queue_running: [[0, 'other']] });
          return Response.json({});
        },
      }).catch(e => { if (e.name !== 'AbortError') throw e; });
      return calls;
    });
    assert.ok(result.some(([path, method]) => path === '/queue' && method === 'POST'));
    assert.ok(result.every(([path]) => path !== '/interrupt'));
  });
  await test('Comfy reports execution errors and rejects unsafe output descriptors before view', async () => {
    const result = await page.evaluate(async () => {
      const run = async entry => {
        const urls = [];
        const error = await wave.runUnlimitedSvgViaComfy({
          host: 'localhost', png: new Uint8Array([1]), clientId: 'qa', modelName: 'model',
          fetch: async url => {
            const path = new URL(url).pathname;
            urls.push(path);
            if (path === '/upload/image') return Response.json({ name: 'input.png' });
            if (path === '/prompt') return Response.json({ prompt_id: 'job' });
            if (path === '/history/job') return Response.json({ job: entry });
            throw Error('unexpected request');
          },
        }).catch(e => e.message);
        return { urls, error };
      };
      return [
        await run({ status: { status_str: 'error', messages: [['execution_error', { exception_message: 'CUDA out of memory' }]] } }),
        await run({ outputs: { 4: { images: [{ filename: 'out.svg', subfolder: '../outside' }] } } }),
      ];
    });
    assert.match(result[0].error, /显存不足/);
    assert.match(result[1].error, /不能越出/);
    assert.ok(result.every(item => !item.urls.includes('/view')));
  });
} finally {
  await browser?.close();
  await rmdir(tmp);
}
