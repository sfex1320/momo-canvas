import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { test } from 'node:test';

const require = createRequire(import.meta.url);
const esbuild = createRequire(require.resolve('vite'))('esbuild');
const { chromium } = createRequire(
  'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/placeholder.js',
)('playwright');

// Exercise the real runner, draft/store CAS, runControl, browser PNG/SVG and Comfy workflow.
// Stub only the board, local models, OCR, transport and filesystem.
const boundary = {
  'stores/boardStore': 'export const useBoard={getState:()=>qa.board.getState(),subscribe:fn=>qa.board.subscribe(fn)};',
  'stores/uiStore': 'export const toast=()=>{};export const pushError=()=>{};export const useUi={getState:()=>({})};',
  'stores/settingsStore': 'export const useSettings={getState:()=>({settings:{comfy:{host:qa.host}}})};export const providersOfRole=()=>[];export const resolveModelCard=()=>{throw Error("unexpected model call");};export const describeModelSelection=resolveModelCard;',
  'nodeImages': 'export const nodeMainImage=node=>node?.data.src;',
  'localModelRegistry': 'export const modelFilePath=async()=>qa.upscale?"G:/qa/model":undefined;export const bundledModelPath=async()=>undefined;',
  'services/posterLocal': 'export const posterFonts=async()=>[];export const recognizePoster=async()=>{throw Error("unexpected OCR");};',
  'services/assetFiles': [
    'export const assetsDir=async()=>"G:/qa";export const assetUrl=path=>path;',
    'export const localAssetPath=()=>null;',
    'export async function fetchBytes(src){return {bytes:qa.inputs[src],mime:"image/png"};}',
    'export async function deleteAssetFile(path){qa.deleted.push(path);delete qa.inputs[path];}',
    'export async function storeAssetFile(bytes,ext){if(ext!=="png")throw Error("expected PNG");const path="preview-"+qa.saves++;qa.inputs[path]=bytes;qa.afterStore?.();return {path};}',
  ].join('\n'),
  'vectorRebuild/structuredText': [
    'export async function prepareStructuredTextForRun(pixels,_source,config){',
    'qa.textRuns++;const cleaned=pixels.rgba.slice();cleaned.fill(0,0,4);',
    'return {text:{cleaned,layer:{recognized:config.textDraft.rows.length,rows:config.textDraft.rows.filter(r=>config.textDraft.selectedIds.includes(r.id)),protected:[],removalMethod:"background-fill",guard:"graphics-only"}}};}',
  ].join('\n'),
  'services/http': [
    'export const trimBase=host=>host.replace(/\\/+$/,"");',
    'export const readErrorBody=async response=>response.text();',
    'export const xfetch=(url,init)=>qa.comfyFetch(url,init);',
  ].join('\n'),
  '@tauri-apps/api/core': [
    'export class Resource{};export class Channel{};',
    'export const convertFileSrc=path=>path;',
    'export async function invoke(cmd,args){const {onEvent,...data}=args??{};qa.calls.push({cmd,data});return qa.native(cmd,data,onEvent);}',
  ].join('\n'),
  '@tauri-apps/api/path': 'export const join=async (...parts)=>parts.join("/");',
  '@tauri-apps/plugin-fs': [
    'export const exists=async path=>path==="G:/qa/model";',
    'export async function writeFile(path,bytes){qa.files[path]=bytes;}',
    'export async function writeTextFile(path,text){qa.files[path]=text;}',
    'export async function remove(path){qa.deleted.push(path);delete qa.files[path];}',
  ].join('\n'),
};
const stub = new Map(Object.entries(boundary).map(([id, value]) => [
  id.startsWith('@') ? id : resolve('src/core', id), value,
]));
const bundle = await esbuild.build({
  stdin: {
    contents: [
      'export * from "./src/core/vectorRebuild/runner";',
      'export * from "./src/core/vectorRebuild/draft";',
      'export * from "./src/core/vectorRebuild/fineConfig";',
      'export * from "./src/core/vectorRebuild/unifiedExport";',
      'export * from "./src/core/vectorRebuild/svgGrouping";',
      'export { createStore } from "zustand/vanilla";',
    ].join('\n'),
    resolveDir: process.cwd(),
  },
  bundle: true, write: false, platform: 'browser', format: 'iife', globalName: 'wave',
  define: { 'import.meta.env.DEV': 'false', 'import.meta.hot': 'undefined' },
  logLevel: 'error',
  plugins: [{ name: 'wave2a-host-boundary', setup(build) {
    build.onResolve({ filter: /.*/ }, args => {
      const id = args.path.startsWith('.') ? resolve(dirname(args.importer), args.path) : args.path;
      return stub.has(id) ? { path: id, namespace: 'qa-boundary' } : undefined;
    });
    build.onLoad({ filter: /.*/, namespace: 'qa-boundary' }, args => ({ contents: stub.get(args.path), loader: 'js' }));
  } }],
});

const cache = resolve('work/build-cache');
await mkdir(cache, { recursive: true });
const temp = await mkdtemp(resolve(cache, 'wave2a-browser-'));
let browser;
try {
  browser = await chromium.launch({
    executablePath: process.env.MOMO_QA_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true, env: { ...process.env, TEMP: temp, TMP: temp, TMPDIR: temp },
  });
  const page = await browser.newPage();
  await page.route('**/*', route => route.request().url() === 'http://localhost:8189/'
    ? route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Wave 2A QA</title>' })
    : route.abort());
  await page.goto('http://localhost:8189/');
  await page.evaluate(() => { window.__TAURI_INTERNALS__ = {}; });
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  await page.evaluate(() => {
    window.fixtureSvg = (body = '<path d="M0 0H64V64H0Z" fill="#ff0000"/>', w = 64, h = w) =>
      '<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '">' + body + '</svg>';
    window.fixturePng = async (w, h, draw) => {
      const canvas = new OffscreenCanvas(w, h);
      draw(canvas.getContext('2d'));
      return new Uint8Array(await (await canvas.convertToBlob()).arrayBuffer());
    };
    window.resetQa = async (engine = 'fine-vector', textMode = 'trace') => {
      const sourceBytes = await fixturePng(64, 64, ctx => {
        ctx.fillStyle = '#ff0000';
        ctx.fillRect(16, 18, 32, 28);
        ctx.fillRect(0, 0, 1, 1);
      });
      const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', sourceBytes))].map(n => n.toString(16).padStart(2, '0')).join('');
      const textDraft = {
        schemaVersion: 1, sourceHash: hash, width: 64, height: 64, selectedIds: ['line'], ignored: [],
        rows: [{
          id: 'line', rawText: 'QA', confirmedText: 'QA', sourceBox: [3, 32, 25, 12], sourcePolygon: [[3, 32], [28, 32], [28, 44], [3, 44]],
          fontPostScriptName: 'ArialMT', fontFamily: 'Arial', color: '#101010', align: 'left', fontSizePx: 10, lineHeightPx: 12,
          baselinePx: 10, letterSpacingPx: 0, rotationDeg: 0, transform: [1, 0, 0, 1, 3, 32],
        }],
      };
      const draft = {
        schemaVersion: 1, id: 'qa-draft', boardId: 'board', nodeId: 'node',
        source: { src: 'original', revision: 1, hash, width: 64, height: 64 },
        config: { engine, textMode, textDraft, tolerance: 1, protectDetails: false, lockedPalette: [] },
        execution: 'idle', attachment: 'draft', candidates: [], selectedObjectIds: [], protectedRegions: [], operationRevision: 0,
      };
      window.qa = {
        calls: [], deleted: [], files: {}, inputs: { original: sourceBytes }, saves: 0, textRuns: 0, messages: [],
        host: 'http://127.0.0.1:8188', comfy: [], textDraft,
        async native(cmd, data) {
          if (cmd === 'vector_external_status') return { inkvec: { available: true }, potrace: { available: false } };
          if (cmd === 'enhance_upscale') {
            qa.inputs[data.outPath] = await fixturePng(128, 128, ctx => ctx.fillRect(0, 0, 128, 128));
            return { outPath: data.outPath, width: 128, height: 128 };
          }
          if (cmd === 'vector_external_trace') {
            const image = await createImageBitmap(new Blob([new Uint8Array(data.inputBytes)], { type: 'image/png' }));
            const { width, height } = image;
            const ctx = new OffscreenCanvas(width, height).getContext('2d');
            ctx.drawImage(image, 0, 0);
            qa.uploadedAlpha = ctx.getImageData(0, 0, 1, 1).data[3];
            image.close();
            return {
              svg: fixtureSvg('<path d="M0 0H' + width + 'V' + height + 'H0Z" fill="' + (qa.traceColor || '#ff0000') + '"/>', width, height),
              width, height, originalWidth: width, originalHeight: height, elapsedMs: 5, pathCount: 1,
              rmse: 4, edgeIou: .92, alphaIou: .95, binaryVersion: 'mock', engine: data.config.engine,
            };
          }
          if (cmd.endsWith('_cancel')) return;
          if (cmd === 'parts_vector_pdf') {
            qa.pdfInput = new TextDecoder().decode(qa.files[data.svgPath]);
            if (qa.pdfFailure) throw Error('文字缺少本机字体');
            return { warning: 'test warning' };
          }
          if (cmd === 'vector_export') return {};
          throw Error('unexpected IPC ' + cmd);
        },
        async comfyFetch(url, init) {
          const pathname = new URL(url).pathname;
          qa.comfy.push(pathname);
          if (pathname === '/object_info') {
            if (qa.offline) return new Response('', { status: 503 });
            return Response.json({
              LoadImage: {}, SaveSVGNode: {}, UnlimitedSVG_ImageToSVG: {},
              CLIPLoader: { input: { required: { clip_name: [[ 'unlimited_svg_bf16.safetensors' ]] } } },
            });
          }
          if (pathname === '/upload/image') {
            const image = await createImageBitmap(init.body.get('image'));
            qa.uploadedSize = [image.width, image.height];
            image.close();
            return Response.json({ name: 'source.png' });
          }
          if (pathname === '/prompt') return Response.json({ prompt_id: 'job' });
          if (pathname === '/history/job') {
            if (qa.pauseComfy) return new Promise((_, reject) => {
              init.signal.addEventListener('abort', () => reject(init.signal.reason), { once: true });
              qa.pauseComfy.abort();
            });
            return Response.json({ job: { outputs: { 4: { svg: [qa.generated ?? fixtureSvg('<path d="M0 0H64V64H0Z" fill="#00ff00"/><path d="M2 2L4 4Z"/>')] } } } });
          }
          if (pathname === '/queue') return Response.json({ queue_running: [[0, 'job']], queue_pending: [] });
          if (pathname === '/interrupt') return Response.json({});
          throw Error('unexpected Comfy request ' + pathname);
        },
      };
      const node = { id: 'node', type: 'image', data: { src: 'original', rev: 1, vectorRebuild: draft } };
      qa.board = wave.createStore(() => ({
        activeId: 'board', nodes: [node], edges: [], boards: { board: { nodes: [], edges: [] } },
        updateData(id, patch) {
          qa.board.setState(state => ({ nodes: state.nodes.map(n => n.id === id ? { ...n, data: { ...n.data, ...patch } } : n) }));
        },
      }));
      qa.run = (signal) => wave.runVectorRebuild(draft, message => qa.messages.push(message), signal);
      qa.current = () => qa.board.getState().nodes[0].data.vectorRebuild;
      return draft;
    };
    window.sampleQa = async (candidate, points) => {
      const image = await createImageBitmap(new Blob([qa.inputs[candidate.preview]], { type: 'image/png' }));
      const ctx = new OffscreenCanvas(image.width, image.height).getContext('2d');
      ctx.drawImage(image, 0, 0);
      image.close();
      return points.map(([x, y]) => [...ctx.getImageData(x, y, 1, 1).data]);
    };
  });

  await test('normalizes fine settings and probes the exact desktop IPC arguments', async () => {
    const result = await page.evaluate(async () => {
      await resetQa();
      const fine = wave.normalizeFineVectorConfig({ maxDim: 0, minArea: -1, maxColors: 500, colorMerge: 1, turdsize: -10 });
      const fallback = wave.normalizeFineVectorConfig({ maxDim: 1, maxColors: NaN, threshold: 500 });
      const status = await wave.probeExternalVectorTools({ inkvec: 'G:/qa/inkvec.exe' });
      return { fine, fallback, status, calls: qa.calls };
    });
    assert.equal(result.fine.maxDim, 0);
    assert.equal(result.fine.minArea, .1);
    assert.equal(result.fine.maxColors, 256);
    assert.equal(result.fine.colorMerge, .5);
    assert.equal(result.fine.turdsize, 0);
    assert.equal(result.fallback.maxDim, 256);
    assert.equal(result.fallback.maxColors, 64);
    assert.equal(result.fallback.threshold, 255);
    assert.equal(result.status.inkvec.available, true);
    assert.deepEqual(result.calls, [{ cmd: 'vector_external_status', data: { customInkvec: 'G:/qa/inkvec.exe', customPotrace: null } }]);
  });

  await test('external tools are explicitly unavailable in browser preview', async () => {
    const webPage = await browser.newPage();
    try {
      await webPage.addScriptTag({ content: bundle.outputFiles[0].text });
      const status = await webPage.evaluate(() => wave.probeExternalVectorTools());
      assert.equal(status.inkvec.available, false);
      assert.equal(status.potrace.available, false);
      assert.match(status.message, /桌面版/);
    } finally {
      await webPage.close();
    }
  });

  await test('round-trips new settings, validates production metadata, and keeps retired variants read-only', async () => {
    const result = await page.evaluate(async () => {
      const draft = await resetQa();
      const old = ['inkvec-constrained', 'inkvec-quality', 'vtracer-baseline'];
      const raw = engine => ({
        id: engine, engine, svg: fixtureSvg(), preview: 'legacy', width: 64, height: 64,
        quality: { status: 'NEEDS_REVIEW', issues: [] },
      });
      draft.config.fine = { backend: 'potrace' };
      draft.config.unlimited = { scope: 'full' };
      draft.candidates = [...old.map(raw), {
        ...raw('fine-vector'), baseSvg: fixtureSvg(),
        productionParts: [{ id: 'p', name: 'Production', role: 'logo', itemIndices: [0] }],
        unlimitedWarnings: ['warn'],
      }];
      const normalized = wave.asVectorRebuildDraft(draft);
      const bad = ['<svg/>', 'x'.repeat(16 * 1024 * 1024 + 1)].map(baseSvg => {
        try { return wave.asVectorRebuildDraft({ ...draft, candidates: [{ ...raw('fine-vector'), baseSvg }] }) === undefined; }
        catch (error) { return /底稿 SVG 无效/.test(error.message); }
      });
      return { active: wave.VECTOR_REBUILD_ENGINES, draft: normalized, bad, plan: old.map(engine =>
        wave.getVectorRebuildExecutionPlan({ ...draft, config: { ...draft.config, engine } }).config.engine) };
    });
    assert.deepEqual(result.active, ['structured-redraw', 'smart-vector', 'fine-vector', 'unlimited-svg', 'llm-svg']);
    assert.equal(result.draft.config.fine.backend, 'potrace');
    assert.equal(result.draft.config.unlimited.scope, 'full');
    assert.equal(result.draft.config.textMode, 'trace');
    assert.deepEqual(result.draft.candidates.slice(0, 2).map(c => c.engine), ['inkvec-quality', 'vtracer-baseline']);
    assert.equal(result.draft.candidates.at(-1).productionParts[0].role, 'logo');
    assert.deepEqual(result.bad, [true, true]);
    assert.deepEqual(result.plan, ['structured-redraw', 'structured-redraw', 'smart-vector']);
  });

  await test('fine tracing reports missing preprocessing, sends cleaned PNG, and reapplies text without any new engine call', async () => {
    const result = await page.evaluate(async () => {
      await resetQa('fine-vector', 'font');
      const first = await qa.run();
      if (first.execution !== 'done') throw Error(first.error);
      const base = first.candidates[0];
      const next = structuredClone(qa.textDraft);
      next.rows[0].confirmedText = 'Q A <&>';
      next.rows[0].fontSizePx = 14;
      next.rows[0].transform[4] += 5;
      const updated = await wave.reapplyCandidateLiveText(first, base.id, next);
      const selected = updated.candidates[0];
      const before = qa.saves;
      let selectionError, casError;
      try { await wave.reapplyCandidateLiveText(updated, base.id, { ...next, selectedIds: [] }); } catch (error) { selectionError = error.message; }
      try { await wave.reapplyCandidateLiveText(first, base.id, next); } catch (error) { casError = error.message; }
      return {
        base, selected, changedPreview: base.previewHash !== selected.previewHash,
        alpha: qa.uploadedAlpha, calls: qa.calls.map(call => call.cmd), textRuns: qa.textRuns,
        execution: first.execution, messages: qa.messages, selectionError, casError, before, saves: qa.saves,
      };
    });
    assert.equal(result.execution, 'done');
    assert.equal(result.alpha, 0);
    assert.equal(result.textRuns, 1);
    assert.deepEqual(result.calls, ['vector_external_trace']);
    assert.ok(result.messages.some(message => message.includes('已跳过低清预处理，按原图描摹')));
    assert.equal(result.base.quality.rmse, 4);
    assert.equal(result.selected.baseSvg, result.base.baseSvg);
    assert.match(result.selected.svg, /Q A &lt;&amp;&gt;/);
    assert.ok(result.changedPreview);
    assert.match(result.selectionError, /重新描摹/);
    assert.match(result.casError, /草稿已被更新/);
    assert.equal(result.before, result.saves);
  });

  await test('2× refinement maps geometry back to the original viewBox and removes the staging file', async () => {
    const result = await page.evaluate(async () => {
      await resetQa();
      qa.upscale = true;
      const draft = await qa.run();
      if (draft.execution !== 'done') throw Error(draft.error);
      const candidate = draft.candidates[0];
      return {
        svg: candidate.svg, rgba: await sampleQa(candidate, [[63, 63]]), deleted: qa.deleted,
        calls: qa.calls.map(c => [c.cmd, c.data.taskId]),
      };
    });
    assert.match(result.svg, /viewBox="0 0 64 64"/);
    assert.match(result.svg, /matrix\(0.5 0 0 0.5 0 0\)/);
    assert.deepEqual(result.rgba, [[255, 0, 0, 255]]);
    assert.equal(result.deleted.length, 1);
    assert.deepEqual(result.calls.map(c => c[0]), ['enhance_upscale', 'vector_external_trace']);
    assert.equal(result.calls[0][1], result.calls[1][1] + '-sr');
  });

  await test('native external cancellation targets the registered task and does not attach a result', async () => {
    const result = await page.evaluate(async () => {
      const draft = await resetQa();
      draft.config.fine = { lowResPreprocess: 'off' };
      const ctrl = new AbortController();
      qa.native = async (cmd, args, onEvent) => {
        if (cmd === 'vector_external_trace') {
          ctrl.abort();
          onEvent.onmessage({ kind: 'stage', data: { stage: 'registered' } });
          throw Error('canceled');
        }
      };
      const final = await qa.run(ctrl.signal);
      return { final, calls: qa.calls };
    });
    assert.equal(result.final.execution, 'canceled');
    assert.equal(result.final.candidates.length, 0);
    assert.ok(result.calls.slice(1).every(c => c.cmd === 'vector_external_cancel' && c.data.taskId === result.calls[0].data.taskId));
    assert.equal(result.calls.length, 3);
  });

  await test('patches a padded Potrace selection, retains the parent, and preserves pixels outside the clip', async () => {
    const result = await page.evaluate(async () => {
      const draft = await resetQa();
      draft.config.fine = { backend: 'potrace', customPotracePath: 'G:/qa/potrace.exe', threshold: 96, invert: true };
      const first = await qa.run();
      if (first.execution !== 'done') throw Error(first.error);
      const parent = first.candidates[0];
      let invalid;
      try { await wave.runVectorLocalRetrace(first, parent.id, [24, 22, 15, 16], 'fine-vector', () => {}); } catch (error) { invalid = error.message; }
      qa.traceColor = '#0000ff';
      const patched = await wave.runVectorLocalRetrace(first, parent.id, [24, 22, 16, 18], 'fine-vector', () => {});
      const child = patched.candidates.find(c => c.id === patched.selectedCandidateId);
      const input = qa.calls[1].data;
      const png = await createImageBitmap(new Blob([new Uint8Array(input.inputBytes)]));
      const size = [png.width, png.height];
      png.close();
      return { parent, child, invalid, size, config: input.config, count: patched.candidates.length,
        pixels: await sampleQa(child, [[23, 22], [24, 22], [39, 39], [40, 39]]) };
    });
    assert.match(result.invalid, /16×16/);
    assert.equal(result.count, 2);
    assert.equal(result.child.parentCandidateId, result.parent.id);
    assert.deepEqual(result.size, [32, 34]);
    assert.equal(result.config.engine, 'potrace');
    assert.equal(result.config.customBinaryPath, 'G:/qa/potrace.exe');
    assert.equal(result.config.threshold, 96);
    assert.equal(result.config.invert, true);
    assert.deepEqual(result.pixels, [[255, 0, 0, 255], [0, 0, 255, 255], [0, 0, 255, 255], [255, 0, 0, 255]]);
  });

  await test('local Unlimited-SVG uses the same padded-crop and clip pipeline', async () => {
    const result = await page.evaluate(async () => {
      const draft = await resetQa();
      const imported = await wave.importSourceSvgCandidate(draft, fixtureSvg());
      qa.generated = fixtureSvg('<rect width="64" height="64" fill="#00ff00"/>');
      const full = { ...imported, config: { ...imported.config, unlimited: { scope: 'full' } } };
      const patched = await wave.runVectorLocalRetrace(full, imported.selectedCandidateId,
        { x: 0, y: 0, width: 16, height: 16 }, 'unlimited-svg', () => {});
      const child = patched.candidates.find(c => c.id === patched.selectedCandidateId);
      return { engine: child.engine, calls: qa.comfy, size: qa.uploadedSize,
        pixels: await sampleQa(child, [[15, 15], [16, 16]]) };
    });
    assert.equal(result.engine, 'unlimited-svg');
    assert.deepEqual(result.calls, ['/object_info', '/upload/image', '/prompt', '/history/job']);
    assert.deepEqual(result.size, [24, 24]);
    assert.deepEqual(result.pixels, [[0, 255, 0, 255], [255, 0, 0, 255]]);
  });

  await test('Unlimited-SVG preflights, crops cleaned input, restores coordinates and reports degenerate paths', async () => {
    const result = await page.evaluate(async () => {
      await resetQa('unlimited-svg', 'font');
      const done = await qa.run();
      const candidate = done.candidates[0];
      return { done, candidate, comfy: qa.comfy, size: qa.uploadedSize, ipc: qa.calls.length,
        pixels: candidate && await sampleQa(candidate, [[0, 0], [32, 32]]), messages: qa.messages };
    });
    assert.equal(result.done.execution, 'done', result.done.error);
    assert.deepEqual(result.comfy, ['/object_info', '/upload/image', '/prompt', '/history/job']);
    assert.deepEqual(result.size, [44, 40]);
    assert.equal(result.ipc, 0);
    assert.match(result.candidate.svg, /viewBox="0 0 64 64"/);
    assert.ok(result.candidate.unlimitedWarnings.length);
    assert.deepEqual(result.pixels, [[0, 0, 0, 0], [0, 255, 0, 255]]);
  });

  await test('Unlimited-SVG fails closed for offline/non-loopback configuration and interrupts its running job', async () => {
    const r = await page.evaluate(async () => {
      await resetQa('unlimited-svg', 'font');
      qa.offline = true;
      const offline = await qa.run();
      const offlineCalls = qa.comfy.slice();
      const offlineTextRuns = qa.textRuns;
      await resetQa('unlimited-svg');
      qa.host = 'https://example.invalid:8188';
      const remote = await qa.run();
      const remoteCalls = qa.comfy.slice();
      await resetQa('unlimited-svg');
      qa.pauseComfy = new AbortController();
      const stopped = await qa.run(qa.pauseComfy.signal);
      return { offline, offlineCalls, offlineTextRuns, remote, remoteCalls, stopped, comfy: qa.comfy, ipc: qa.calls.length };
    });
    assert.equal(r.offline.execution, 'failed');
    assert.match(r.offline.error, /ComfyUI/);
    assert.deepEqual(r.offlineCalls, ['/object_info']);
    assert.equal(r.offlineTextRuns, 0);
    assert.equal(r.remote.execution, 'failed');
    assert.deepEqual(r.remoteCalls, []);
    assert.equal(r.stopped.execution, 'canceled');
    assert.ok(r.comfy.includes('/interrupt'));
    assert.equal(r.ipc, 0);
  });

  await test('imports source SVG without raster staging, updates grouping, and rolls back a late preview on CAS/source change', async () => {
    const result = await page.evaluate(async () => {
      const draft = await resetQa();
      const shape = fixtureSvg('<rect id="shape" width="32" height="32" fill="#f00"/>');
      const imported = await wave.importSourceSvgCandidate(draft, shape);
      const original = imported.candidates[0];
      const imports = qa.saves;
      const parts = wave.buildInitialProductionParts(original.svg, 64, 64).parts;
      const grouped = wave.serializeGroupedSvg(original.svg, parts);
      const edited = await wave.updateCandidateSvgGrouping(imported, original.id, grouped, parts);
      qa.afterStore = () => qa.board.getState().updateData('node', {
        vectorRebuild: { ...edited, operationRevision: edited.operationRevision + 1 },
      });
      let late;
      try { await wave.updateCandidateSvgGrouping(edited, original.id, shape, []); } catch (error) { late = error.message; }
      qa.afterStore = undefined;
      const current = qa.current();
      qa.inputs.original = await fixturePng(64, 64, ctx => ctx.fillRect(0, 0, 64, 64));
      let sourceError, rasterError;
      try { await wave.updateCandidateSvgGrouping(current, original.id, shape, []); } catch (error) { sourceError = error.message; }
      try { await wave.importSourceSvgCandidate(current, fixtureSvg('<image href="data:image/png;base64,AAAA"/>')); } catch (error) { rasterError = error.message; }
      return { original, imports, selected: current.candidates[0], late, sourceError, rasterError, deleted: qa.deleted };
    });
    assert.equal(result.original.engine, 'source-svg');
    assert.match(result.original.preview, /^data:image\/svg\+xml/);
    assert.equal(result.imports, 0);
    assert.equal(result.selected.id, result.original.id);
    assert.equal(result.selected.productionParts.length, 1);
    assert.match(result.selected.svg, /data-part=/);
    assert.match(result.late, /草稿已被更新/);
    assert.match(result.sourceError, /源图内容/);
    assert.match(result.rasterError, /位图/);
    assert.deepEqual(result.deleted, ['preview-1']);
  });

  await test('regrouping applies the latest position once and supports clearing groups', async () => {
    const result = await page.evaluate(async () => {
      const draft = await resetQa();
      const original = await wave.importSourceSvgCandidate(draft, fixtureSvg('<rect width="20" height="20" fill="#f00"/>'));
      const id = original.selectedCandidateId;
      const parts = wave.buildInitialProductionParts(original.candidates[0].svg, 64, 64).parts;
      const move = async (current, offset) => {
        const updated = parts.map(part => ({ ...part, offset }));
        const svg = wave.serializeGroupedSvg(current.candidates[0].svg, updated);
        return wave.updateCandidateSvgGrouping(current, id, svg, updated);
      };
      const first = await move(original, [6, 0]);
      const second = await move(first, [10, 0]);
      const cleared = await wave.updateCandidateSvgGrouping(second, id, second.candidates[0].svg, []);
      return {
        moved: await sampleQa(second.candidates[0], [[9, 2], [10, 2], [29, 2], [30, 2]]),
        cleared: await sampleQa(cleared.candidates[0], [[0, 2], [19, 2], [20, 2]]),
      };
    });
    assert.deepEqual(result.moved.map(pixel => pixel[3]), [0, 255, 255, 0]);
    assert.deepEqual(result.cleared.map(pixel => pixel[3]), [255, 255, 0]);
  });

  await test('export dispatch uses native format contracts, strict PDF and guarded temporary cleanup', async () => {
    const result = await page.evaluate(async () => {
      await resetQa();
      const apps = { illustrator: true, coreldraw: true };
      const plain = { svg: fixtureSvg(), width: 64, height: 32 };
      const live = { ...plain, svg: fixtureSvg('<text font-family="Arial" font-size="10">Live</text>') };
      const gradient = { ...plain, svg: fixtureSvg('<defs><linearGradient id="g"><stop offset="0" stop-color="#f00"/></linearGradient></defs><rect width="10" height="10" fill="url(#g)"/>') };
      const formats = wave.getExportFormatAvailability(live, apps, true);
      const desktop = wave.getExportFormatAvailability(live, {}, false);
      const noAI = wave.getExportFormatAvailability(live, {}, true);
      const opts = { outPath: 'G:/qa/out', apps, scale: 3, wMm: 52 };
      const guarded = [];
      const guard = path => guarded.push(path ?? '');
      await wave.exportVectorCandidate(plain, 'svg', opts, guard);
      const written = qa.files[opts.outPath];
      const pdf = await wave.exportVectorCandidate(live, 'pdf', opts, guard);
      const containsText = qa.pdfInput.includes('Live');
      await wave.exportVectorCandidate(plain, 'pdf-outlined', opts, guard);
      for (const format of ['pdf-outlined', 'ai', 'eps-ai']) await wave.exportVectorCandidate(live, format, opts, guard);
      for (const format of ['cdr', 'eps', 'png']) await wave.exportVectorCandidate(plain, format, opts, guard);
      let epsError, guardedError, fontError;
      try { await wave.exportVectorCandidate(gradient, 'eps', opts, guard); } catch (error) { epsError = error.message; }
      const count = qa.calls.length;
      try {
        await wave.exportVectorCandidate(plain, 'pdf', opts, path => {
          if (path && Object.keys(qa.files).length > 1) throw Error('stale guard');
        });
      } catch (error) { guardedError = error.message; }
      const unchanged = qa.calls.length === count;
      qa.pdfFailure = true;
      try { await wave.exportVectorCandidate(live, 'pdf', opts, guard); } catch (error) { fontError = error.message; }
      return { calls: qa.calls, formats, desktop, noAI, written, pdf, containsText, epsError, guardedError, fontError,
        unchanged, files: Object.keys(qa.files), deleted: qa.deleted, guarded };
    });
    assert.equal(result.formats.svg.group, 'master');
    assert.equal(result.formats.ai.group, 'master');
    assert.equal(result.formats.pdf.group, 'production');
    assert.equal(result.formats.eps.available, false);
    assert.equal(result.formats.png.available, false);
    assert.equal(result.noAI['pdf-outlined'].available, false);
    assert.equal(result.desktop.pdf.available, false);
    assert.match(result.written, /<path/);
    assert.equal(result.pdf.warning, 'test warning');
    assert.equal(result.containsText, true);
    assert.deepEqual(result.calls.slice(0, 2).map(c => [c.cmd, c.data.allowLiveText]), [['parts_vector_pdf', true], ['parts_vector_pdf', false]]);
    assert.deepEqual(result.calls.slice(2, 8).map(c => c.data.format), ['pdf-outlined', 'ai', 'eps-ai', 'cdr', 'eps', 'png']);
    assert.equal(result.calls[7].data.wMm, 192);
    assert.equal(result.calls[7].data.hMm, 96);
    assert.match(result.epsError, /渐变/);
    assert.equal(result.guardedError, 'stale guard');
    assert.match(result.fontError, /缺少本机字体/);
    assert.equal(result.unchanged, true);
    assert.deepEqual(result.files, ['G:/qa/out']);
    assert.equal(result.deleted.length, 4);
    assert.ok(result.guarded.includes('G:/qa/out'));
  });
} finally {
  await browser?.close();
  // Only remove this run's resolved per-test directory.
  assert.ok(temp.startsWith(resolve(cache, 'wave2a-browser-')));
  await rm(temp, { recursive: true, force: true });
}
