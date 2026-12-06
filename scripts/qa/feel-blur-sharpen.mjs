import assert from 'node:assert/strict';
import { createReadStream, createWriteStream } from 'node:fs';
import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('../../', import.meta.url));
assert.equal(path.resolve(), path.resolve(root), 'Run from the worktree root');
const base = path.join(root, 'work/build-cache/bs-feel');
const temporary = path.join(base, 'tmp');
for (const key of ['TEMP', 'TMP', 'TMPDIR']) process.env[key] = temporary;
const args = new Set(process.argv.slice(2));
for (const arg of args) assert(['--smoke', '--measure-only', '--cancel-only', '--visuals-only'].includes(arg), arg);
const smoke = args.has('--smoke');
const cancelOnly = args.has('--cancel-only');
const visualsOnly = args.has('--visuals-only');
assert(!(cancelOnly || visualsOnly) || args.size === 1, 'Resume modes must be used alone');
const output = path.join(base, ...(smoke ? ['smoke'] : []));
const cache = path.join(base, 'cache');
const generated = path.join(base, 'fixtures');
const evidence = path.join(output, 'visuals');
const browserArtifacts = path.join(temporary, 'browser-artifacts');
await Promise.all([temporary, cache, generated, evidence, browserArtifacts].map(dir => fs.mkdir(dir, { recursive: true })));

const port = Number(process.env.MOMO_QA_PORT ?? 2150);
assert(Number.isInteger(port) && port >= 2150 && port <= 2159);
const origin = `http://127.0.0.1:${port}`;
const require = createRequire(import.meta.url);
const playwright = process.env.MOMO_QA_NODE_MODULES ?? 'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules';
const { chromium } = require(path.join(playwright, 'playwright'));
const main = 'G:/Project/momo智能画布';
const p14 = `${main}/work/build-cache/p14/upscale-fixtures`;
const roomOriginal = 'room-source';
const originals = {
  rolecard: `${p14}/01-rolecard.png`,
  mars: `${p14}/03-mars.png`,
  photo4k: `${main}/work/build-cache/parts-fixtures/real-20261106/assets/blob-86920eb53b7f.png`,
  [roomOriginal]: `${main}/测试素材/智能合成-20260927/01-室内场景.png`,
};
const sizes = [
  { id: 'rolecard', tier: '1K', width: 1024, height: 1024 },
  { id: 'room-2400x1600', tier: '2.4K', width: 2400, height: 1600, derived: true },
  { id: 'photo4k', tier: '4K', width: 3840, height: 2160 },
  { id: 'room-6000x4000', tier: '24MP', width: 6000, height: 4000, derived: true },
];
const derived = Object.fromEntries(sizes.filter(fixture => fixture.derived).map(({ id }) => [id, path.join(generated, `${id}.png`)]));
const fixtures = { ...originals, ...derived };
const fixtureUrl = id => `${origin}/__feel/${id}.png`;
const server = await createServer({
  root, configFile: false, configLoader: 'runner', cacheDir: path.join(cache, 'vite'), logLevel: 'error',
  optimizeDeps: {
    entries: [], noDiscovery: true,
    include: [...Object.keys(require('../../package.json').dependencies), 'react/jsx-runtime', 'react/jsx-dev-runtime', 'react-dom/client', 'zustand/react/shallow', 'zustand/shallow', 'opencc-js/t2cn'],
  },
  server: { host: '127.0.0.1', port, strictPort: true, hmr: false, open: false, watch: null },
  plugins: [{
    name: 'feel-fixtures-and-persist-isolation', enforce: 'pre',
    load(id) {
      if (id.replaceAll('\\', '/').endsWith('/src/core/persist.ts')) return 'export const loadJSON=async()=>null;export const loadJSONChecked=async()=>({ok:true,value:null});export const saveJSON=async()=>{};export const releaseJSONStore=async()=>{};';
    },
    configureServer(vite) {
      vite.middlewares.use((request, response, next) => {
        const key = /^\/__feel\/([a-z0-9-]+)\.png$/.exec(request.url)?.[1];
        if (!key || !Object.hasOwn(fixtures, key)) return next();
        if (request.method === 'POST' && Object.hasOwn(derived, key) && request.headers.origin === origin) {
          void pipeline(request, createWriteStream(derived[key] + '.partial')).then(async () => {
            await fs.rename(derived[key] + '.partial', derived[key]);
            response.writeHead(204).end();
          }).catch(() => { if (!response.destroyed) response.writeHead(500).end(); });
        } else if (request.method === 'GET') {
          const stream = createReadStream(fixtures[key]);
          stream.once('open', () => { response.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=3600' }); stream.pipe(response); });
          stream.once('error', () => response.destroy());
        } else response.writeHead(405).end();
      });
    },
  }],
});

function installProbe() {
  const jobs = [], blobJobs = new WeakMap(), responseJobs = new WeakMap(), urls = new Map();
  let trace, lastData, sourceAtStart;
  const now = () => performance.now();
  const taskId = 'blurSharpen:source';
  const selector = { range: '.bs-strength input[type="range"]', number: '.bs-strength input[type="number"]', mask: '.es-bs-wrap canvas.es-mask' };
  const state = () => {
    const qa = window.blurQA;
    const board = qa.useBoard.getState(), ui = qa.useUi.getState(), task = qa.useRunTasks.getState().tasks[taskId];
    return {
      nodes: board.nodes.map(({ id, data }) => ({ id, result: Boolean(data.src), ...(id === 'source' ? { resultIsOriginal: data.src === sourceAtStart } : {}), dims: data.dims, blurSharpen: data.blurSharpen })),
      edges: board.edges.map(({ id, source, target }) => ({ id, source, target })),
      assets: qa.useAssets.getState().items.length,
      session: ui.mediaEdit?.mode === 'blurSharpen', running: Boolean(task), mask: Boolean(ui.mediaEdit?.mask),
    };
  };
  const NativeWorker = window.Worker;
  window.Worker = class extends NativeWorker {
    constructor(...parameters) {
      super(...parameters);
      this.addEventListener('message', ({ data }) => {
        const job = this.feelJob;
        if (!job) return;
        const at = now();
        if (data.progress) job.progress.push({ at, stage: data.progress });
        if (data.error) job.error = data.error;
        if (data.result) {
          const { url, ...result } = data.result;
          job.done = at;
          job.result = result;
          if (job.kind === 'preview') lastData = { url, job };
        }
      });
    }
    postMessage(message, ...other) {
      if (message?.image && ['blur', 'sharpen'].includes(message?.options?.mode)) {
        const { mode, radius, amount, maxDimension, brush } = message.options;
        const job = {
          id: jobs.length + 1, posted: now(), phase: trace?.label ?? null,
          kind: window.blurQA?.useRunTasks.getState().tasks[taskId] ? 'apply' : 'preview',
          mode, value: mode === 'blur' ? radius : amount, cap: maxDimension ?? null, mask: Boolean(message.mask), brush,
          inputBytes: message.image.bytes.byteLength, progress: [],
        };
        jobs.push(job);
        this.feelJob = job;
      }
      return super.postMessage(message, ...other);
    }
    terminate() {
      if (this.feelJob) this.feelJob.terminated = now();
      return super.terminate();
    }
  };
  const originalFetch = window.fetch, originalBlob = Response.prototype.blob;
  const createURL = URL.createObjectURL, revokeURL = URL.revokeObjectURL;
  window.fetch = function (...parameters) {
    if (!lastData || parameters[0] !== lastData.url) return originalFetch.apply(this, parameters);
    const { job } = lastData;
    lastData = undefined;
    return originalFetch.apply(this, parameters).then(response => { responseJobs.set(response, job); return response; });
  };
  Response.prototype.blob = function (...parameters) {
    const job = responseJobs.get(this);
    if (!job) return originalBlob.apply(this, parameters);
    return originalBlob.apply(this, parameters).then(blob => { blobJobs.set(blob, job); return blob; });
  };
  URL.createObjectURL = function (blob) {
    const url = createURL.call(this, blob);
    const job = blobJobs.get(blob);
    if (job) { job.blobAt = now(); urls.set(url, job); }
    return url;
  };
  URL.revokeObjectURL = function (url) {
    urls.delete(url);
    return revokeURL.call(this, url);
  };
  const nativeFill = CanvasRenderingContext2D.prototype.fillRect;
  CanvasRenderingContext2D.prototype.fillRect = function (...parameters) {
    const result = nativeFill.apply(this, parameters);
    if (trace?.label === 'brush' && trace.inkEvent && this.canvas.matches(selector.mask) && this.fillStyle === '#ff3355') {
      trace.inkPending.push({ index: trace.inkEvent.index, eventAt: trace.inkEvent.at, drawn: now() });
      trace.inkEvent = null;
    }
    return result;
  };
  const nativeEncode = HTMLCanvasElement.prototype.toDataURL;
  HTMLCanvasElement.prototype.toDataURL = function (...parameters) {
    const active = trace?.label === 'brush' && trace.events.some(event => event.type === 'pointerup');
    const start = active ? now() : 0;
    const result = nativeEncode.apply(this, parameters);
    if (active) trace.canvasEncoding.push({ start, duration: now() - start, width: this.width, height: this.height, chars: result.length });
    return result;
  };
  const longTasks = [], longTaskSupported = PerformanceObserver.supportedEntryTypes.includes('longtask');
  const recordTasks = entries => { for (const entry of entries) longTasks.push({ at: entry.startTime, duration: entry.duration }); };
  const observer = longTaskSupported ? new PerformanceObserver(list => recordTasks(list.getEntries())) : null;
  observer?.observe({ type: 'longtask', buffered: true });

  const ready = image => image?.complete && image.naturalWidth > 0;
  const readView = () => {
    const rendered = document.querySelector('.es-bs-preview');
    const preview = ready(rendered) && urls.get(rendered.currentSrc || rendered.src);
    const source = document.querySelector('.es-bs-source');
    const showingOriginal = source?.parentElement?.dataset.comparing === 'true' && source.style.visibility !== 'hidden' && ready(source.querySelector('img.img-main'));
    const outputImage = document.querySelector('.react-flow__node-image:not([data-id="source"]) img.img-main');
    return { preview, showingOriginal, output: ready(outputImage) ? outputImage.closest('[data-id]').dataset.id : null };
  };
  const frame = timestamp => {
    if (trace) {
      const at = now(), rendered = readView();
      trace.frames.push(timestamp);
      for (const [channel, key] of Object.entries({ preview: rendered.preview?.id ?? null, compare: rendered.showingOriginal ? 'original' : rendered.preview ? 'processed' : null, output: rendered.output, number: document.querySelector(selector.number)?.value ?? null, session: document.querySelector('.bs-session') ? 'open' : 'closed' })) {
        const previous = trace.channels[channel];
        if (previous?.presentAt === null && (previous.key === key || channel === 'number')) {
          previous.presentAt = at;
          trace.views.push({ channel, ...previous });
        }
        if (!previous || previous.key !== key) trace.channels[channel] = { key, readyAt: at, presentAt: null };
      }
      for (const ink of trace.inkFrame) trace.ink.push({ ...ink, presentAt: at });
      trace.inkFrame = trace.inkPending.splice(0);
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);

  for (const type of ['pointerdown', 'pointermove', 'pointerup', 'input', 'click', 'keydown']) {
    document.addEventListener(type, event => {
      if (!trace || !(event.target instanceof Element)) return;
      let target;
      if (event.target.closest(selector.range)) target = 'range';
      else if (event.target.closest(selector.number)) target = 'number';
      else if (event.target.closest(selector.mask)) target = 'mask';
      else if (type === 'click' || type === 'pointerdown') target = event.target.closest('button')?.textContent.trim() ?? null;
      else if (type === 'keydown' && event.ctrlKey && event.key.toLowerCase() === 'z') target = 'undo';
      if (!target) return;
      const at = event.timeStamp, observed = now();
      const index = trace.events.length;
      trace.events.push({ type, target, at, observed, trusted: event.isTrusted, ...(type === 'input' ? { value: Number(event.target.value) } : {}), ...(type.startsWith('pointer') ? { x: event.clientX, y: event.clientY, buttons: event.buttons } : {}) });
      if (type === 'pointermove' && event.buttons === 1 && target === 'mask') trace.inkEvent = { at, index };
    }, { capture: true, passive: true });
  }

  const result = (query = {}) => {
    if (!trace) return null;
    const { channel = 'preview', since = -Infinity, key, mode, value, cap, mask, postedAfter } = query;
    return trace.views.find(view => {
      if (view.channel !== channel || view.presentAt < since || view.key === null && key !== null || key !== undefined && view.key !== key) return false;
      if (channel !== 'preview') return true;
      const job = jobs[view.key - 1];
      return (mode === undefined || job.mode === mode) && (value === undefined || job.value === value) && (cap === undefined || job.cap === cap) && (mask === undefined || job.mask === mask) && (postedAfter === undefined || job.posted >= postedAfter);
    }) ?? null;
  };
  window.feel = {
    state, result, longTaskSupported,
    connect() {
      const { useBoard, useUi, useRunTasks, useAssets } = window.blurQA;
      for (const store of [useBoard, useUi, useRunTasks, useAssets]) store.subscribe(() => {
        if (!trace || !['apply', 'undo', 'cancel', 'brush'].includes(trace.label)) return;
        const snapshot = state(), serialized = JSON.stringify(snapshot);
        if (serialized !== trace.lastState) {
          trace.lastState = serialized;
          trace.changes.push({ at: now(), ...snapshot });
        }
      });
    },
    begin(label) {
      sourceAtStart = window.blurQA.useBoard.getState().nodes.find(node => node.id === 'source')?.data.src;
      const initial = state();
      trace = { label, start: now(), initial, frames: [], events: [], views: [], channels: {}, firstJob: jobs.length, ink: [], inkFrame: [], inkPending: [], changes: [], canvasEncoding: [], lastState: JSON.stringify(initial) };
      return trace.start;
    },
    marker(type, target) { return trace?.events.find(event => event.type === type && (target.endsWith('*') ? event.target.startsWith(target.slice(0, -1)) : target === event.target)); },
    appliedJob() { return jobs.slice(trace.firstJob).find(job => job.kind === 'apply') ?? null; },
    settings() {
      const edit = window.blurQA.useUi.getState().mediaEdit;
      return edit ? { mode: edit.filterMode ?? 'blur', radius: edit.blurRadius ?? 8, amount: edit.sharpenAmount ?? 60, dragging: edit.filterDragging, mask: Boolean(edit.mask), value: Number(document.querySelector(selector.number)?.value) } : null;
    },
    finish() {
      const end = now();
      if (observer) recordTasks(observer.takeRecords());
      const { label, start, initial, frames, events, views, firstJob, ink, changes, canvasEncoding } = trace;
      const capture = { label, start, end, initial, final: state(), frames, events, views, jobs: jobs.slice(firstJob), ink, changes, canvasEncoding, longTasks: longTasks.filter(entry => entry.at + entry.duration >= start && entry.at <= end) };
      trace = undefined;
      return capture;
    },
  };
}

const rangeNames = { blur: '模糊半径滑杆', sharpen: '锐化强度滑杆' };
const spinNames = { blur: '模糊半径', sharpen: '锐化强度' };
const modeNames = { blur: '模糊', sharpen: '锐化' };
const endpoints = { blur: 100, sharpen: 200 };
const round = value => value === null ? null : Math.round(value * 10) / 10;
const quantile = (values, percentile) => {
  if (!values.length) return null;
  const sorted = [...values].sort((left, right) => left - right);
  const rank = (sorted.length - 1) * percentile;
  return round(sorted[Math.floor(rank)] + (sorted[Math.ceil(rank)] - sorted[Math.floor(rank)]) * (rank % 1));
};
const stats = values => ({ count: values.length, p50: quantile(values, 0.5), p95: quantile(values, 0.95), max: quantile(values, 1) });
const duration = (end, start) => round(end - start);
const findEvent = (trace, type, target, filter = () => true) => trace.events.find(event => event.type === type && event.target === target && filter(event));
function frameMetrics(trace, start, end) {
  const gaps = trace.frames.slice(1).flatMap((at, index) => at >= start && at <= end ? [at - trace.frames[index]] : []);
  const tasks = trace.longTasks.filter(task => task.at < end && task.at + task.duration > start).map(task => task.duration);
  return { frames: stats(gaps), framesOver50: gaps.filter(value => value > 50).length, longTasks: { count: tasks.length, max: tasks.length ? Math.max(...tasks) : 0 } };
}

let browser, page;
const run = { schemaVersion: 1, started: new Date().toISOString(), units: 'ms except dimensions, counts and user-entered parameters', environment: null, fixtures: [], trials: [], cancellations: [], visuals: [], errors: [], remote: [] };
const resultPath = path.join(output, 'results.json');
const report = visualsOnly || cancelOnly ? JSON.parse(await fs.readFile(resultPath, 'utf8')) : run;
if (cancelOnly) {
  const complete = sizes.every(fixture => [1, 2, 3].every(attempt => report.trials.some(trial =>
    trial.fixture === fixture.id && trial.attempt === attempt && trial.undo && trial.apply && trial.brush)));
  assert.ok(complete && report.trials.length === 12 && !report.finished && report.visuals.length === 0, 'Cancel resume requires exactly 12 completed ordinary trials without visuals');
  assert.deepEqual(report.errors, []);
  assert.deepEqual(report.remote, []);
  if (report.failure) {
    report.priorCancellationFailures ??= [];
    report.priorCancellationFailures.push({ failure: report.failure, trace: report.failureTrace, settings: report.failureSettings });
    delete report.failure;
    delete report.failureTrace;
    delete report.failureSettings;
  }
}
if (visualsOnly) {
  assert.ok(report.finished && !report.failure && report.trials.length === 12 && report.cancellations.length === 3, 'Complete --measure-only before --visuals-only');
  report.visuals = [];
  delete report.visualFailure;
  delete report.visualFinished;
}
const saveReport = () => fs.writeFile(resultPath, JSON.stringify(report, null, 2) + '\n');
const button = name => page.getByRole('button', { name, exact: true });
const range = mode => page.getByRole('slider', { name: rangeNames[mode], exact: true });
const spin = mode => page.getByRole('spinbutton', { name: spinNames[mode], exact: true });
const start = label => page.evaluate(label => window.feel.begin(label), label);
const finish = () => page.evaluate(() => window.feel.finish());
const settings = () => page.evaluate(() => window.feel.settings());
const busy = () => page.waitForFunction(() => !window.blurQA.useUi.getState().mediaEdit?.filterPreviewBusy);
const paint = async query => {
  await page.waitForFunction(query => !!window.feel.result(query), query);
  return page.evaluate(query => window.feel.result(query), query);
};
const marker = async (target, type = 'click') => {
  const event = await page.evaluate(({ type, target }) => window.feel.marker(type, target), { type, target });
  assert.ok(event?.trusted, `${type} ${target} not trusted/observed`);
  return event.at;
};
const sourceNode = () => page.locator('.react-flow__node-image[data-id="source"]');

async function setup(fixture, viewport = { width: 1366, height: 900 }) {
  await page.setViewportSize(viewport);
  await page.evaluate(async ({ url, width, height, narrow, title }) => {
    const qa = window.blurQA;
    window.feelFixtureURLs ??= new Map();
    let source = window.feelFixtureURLs.get(url);
    if (!source) {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`Fixture unavailable: ${url}`);
      source = URL.createObjectURL(await response.blob());
      window.feelFixtureURLs.set(url, source);
    }
    const image = new Image();
    image.src = source;
    await image.decode();
    if (image.naturalWidth !== width || image.naturalHeight !== height) throw new Error(`${title}: fixture is ${image.naturalWidth}×${image.naturalHeight}, expected ${width}×${height}`);
    const tileWidth = narrow ? 254 : 320;
    qa.setup({ theme: 'dark', width: tileWidth, source });
    const board = qa.useBoard.getState(), { activeId } = board;
    const nodes = board.nodes.map(node => ({ ...node, selected: false, data: { ...node.data, name: title, dims: { w: width, h: height }, tileSize: { w: tileWidth, h: tileWidth * height / width } } }));
    qa.useBoard.setState({ nodes, boards: { ...board.boards, [activeId]: { ...board.boards[activeId], nodes } } });
    await qa.flow.setViewport({ x: (document.querySelector('.canvas-wrap').clientWidth - tileWidth) / 2, y: narrow ? 570 : 370, zoom: 1 }, { duration: 0 });
    await document.fonts.ready;
  }, { url: fixtureUrl(fixture.id), width: fixture.width, height: fixture.height, narrow: viewport.width < 600, title: fixture.id });
  const image = sourceNode().locator('img.img-main');
  await image.waitFor();
  await image.evaluate(image => image.decode());
  await image.click();
}

async function open() {
  await button('编辑').click();
  const item = page.getByRole('button', { name: /^模糊锐化 / });
  await item.waitFor();
  await start('open');
  await item.click();
  const click = await marker('模糊锐化*');
  const view = await paint({ cap: null, since: click, postedAfter: click });
  await busy();
  const trace = await finish();
  const job = trace.jobs.find(job => job.id === view.key);
  return { metrics: { visibleMs: duration(view.presentAt, click), readyMs: duration(view.readyAt, click), workerMs: round(job.result.elapsedMs) }, trace };
}

async function setValue(mode, value) {
  const before = await settings();
  if (before.mode === mode && before.value === value) {
    await busy();
    return;
  }
  const startAt = await start('prepare');
  if (before.mode !== mode) await button(modeNames[mode]).click();
  if (Number(await spin(mode).inputValue()) !== value) {
    await spin(mode).fill(String(value));
    await spin(mode).press('Enter');
  }
  await paint({ mode, value, cap: null, postedAfter: startAt });
  await busy();
  await finish();
  assert.equal((await settings()).value, value);
}

async function boxFor(locator) {
  await locator.waitFor();
  const box = await locator.boundingBox();
  assert.ok(box?.width > 0 && box.height > 0, 'Missing UI hit area');
  return box;
}

async function moveAlong(points, budgetMs) {
  const started = performance.now();
  for (const [index, point] of points.entries()) {
    const until = started + budgetMs * (index + 1) / points.length - performance.now();
    if (until > 1) await sleep(until);
    await page.mouse.move(point.x, point.y);
  }
  return duration(performance.now(), started);
}

async function startDrag(mode, label, steps = 90, time = 1500) {
  const box = await boxFor(range(mode));
  const left = box.x + 6, width = box.width - 12, middle = box.y + box.height / 2;
  await page.mouse.move(left, middle);
  const startAt = await start(label);
  await page.mouse.down();
  const points = Array.from({ length: steps }, (_, index) => ({ x: left + width * (index + 1) / steps, y: middle }));
  const driverMs = await moveAlong(points, time);
  return { startAt, driverMs };
}

function dragMetrics(trace, mode, driverMs, view, held) {
  const down = findEvent(trace, 'pointerdown', 'range'), up = findEvent(trace, 'pointerup', 'range');
  const moves = trace.events.filter(event => event.type === 'pointermove' && event.target === 'range' && event.buttons === 1);
  assert.ok(down?.trusted && moves.length >= 80 && moves.every(event => event.trusted), `${mode}: only ${moves.length} trusted range moves`);
  const lastMove = moves.at(-1).at;
  const numeric = trace.events.filter(event => event.type === 'input' && event.target === 'range' && event.at >= down.at && event.at <= (up?.at ?? lastMove));
  const numberPaints = trace.views.filter(sample => sample.channel === 'number');
  const numberDelays = numeric.flatMap((event, index) => {
    const nextInput = numeric[index + 1]?.at ?? Infinity;
    const sample = numberPaints.find(sample => Number(sample.key) === event.value && sample.key !== null && sample.readyAt >= event.at && sample.readyAt < nextInput);
    return sample ? [sample.presentAt - event.at] : [];
  });
  assert.ok(numeric.every(event => event.trusted) && numberDelays.length > 0, 'No paired visible numbers');
  assert.equal(numeric.at(-1).value, endpoints[mode], 'Native slider did not reach its terminal value');
  const capped = trace.views.flatMap(sample => {
    const job = sample.channel === 'preview' ? trace.jobs.find(job => job.id === sample.key) : null;
    return job?.cap === 1024 && job.mode === mode ? [{ at: sample.presentAt, readyAt: sample.readyAt, value: job.value, id: job.id }] : [];
  });
  const until = up?.at ?? lastMove;
  const refreshes = capped.filter(sample => sample.at >= down.at && sample.at <= until);
  const terminal = capped.find(sample => sample.value === endpoints[mode]);
  return {
    moves: moves.length, driverMs, browserMoveMs: duration(lastMove, down.at), releaseGapMs: up ? duration(up.at, lastMove) : null,
    refreshCount: refreshes.length, refreshIntervals: stats(refreshes.slice(1).map((sample, index) => sample.at - refreshes[index].at)), refreshes,
    cappedFinalMs: terminal ? duration(Math.max(terminal.at, lastMove), lastMove) : null,
    cappedFinalBeforeRelease: terminal ? !up || terminal.at <= up.at : null,
    fullAfterUpMs: !held && up?.trusted ? duration(view.presentAt, up.at) : null,
    inputs: numeric.length, numeric: stats(numberDelays),
    ...frameMetrics(trace, down.at, until),
  };
}

async function drag(mode, fixture, held = false) {
  await setValue(mode, 0);
  const { startAt, driverMs } = await startDrag(mode, `${held ? 'held' : 'drag'}-${mode}`);
  const query = { mode, value: endpoints[mode], mask: false, postedAfter: startAt };
  if (held) await paint({ ...query, cap: 1024 });
  await page.mouse.up();
  const view = await paint({ ...query, cap: null });
  await busy();
  const trace = await finish();
  const job = trace.jobs.find(job => job.id === view.key);
  assert.deepEqual([job.result.width, job.result.height], [fixture.width, fixture.height]);
  const metrics = dragMetrics(trace, mode, driverMs, view, held);
  if (!held) assert.ok(metrics.fullAfterUpMs >= 0 && metrics.fullAfterUpMs !== null);
  else assert.notEqual(metrics.cappedFinalMs, null, `${mode}: hold did not display the capped end value`);
  return { metrics, trace };
}

async function typeValue() {
  await setValue('blur', 20);
  const startAt = await start('number');
  await spin('blur').fill('37.5');
  await spin('blur').press('Enter');
  const view = await paint({ mode: 'blur', value: 37.5, cap: null, postedAfter: startAt });
  await busy();
  const trace = await finish();
  const input = findEvent(trace, 'input', 'number', event => event.value === 37.5);
  assert.ok(input?.trusted);
  return { metrics: { visibleMs: duration(view.presentAt, input.at) }, trace };
}

async function switchModes() {
  await setValue('sharpen', 150);
  await setValue('blur', 37.5);
  const changes = {};
  for (const [mode, value] of [['sharpen', 150], ['blur', 37.5]]) {
    await start(`switch-${mode}`);
    await button(modeNames[mode]).click();
    const click = await marker(modeNames[mode]);
    const view = await paint({ mode, value, cap: null, postedAfter: click });
    await busy();
    const observed = await settings();
    assert.equal(observed.value, value);
    assert.equal(observed.radius, 37.5);
    assert.equal(observed.amount, 150);
    changes[mode] = { metrics: { visibleMs: duration(view.presentAt, click), preserved: true, ...observed }, trace: await finish() };
  }
  return changes;
}

const maskCanvas = () => page.locator('.es-bs-wrap canvas.es-mask');
async function brush() {
  await setValue('blur', 20);
  await button('涂抹').click();
  const box = await boxFor(maskCanvas());
  const sizes = await maskCanvas().evaluate(canvas => ({ width: canvas.width, height: canvas.height }));
  const points = Array.from({ length: 100 }, (_, index) => ({
    x: box.x + (0.17 + index / 99 * 0.66) * box.width,
    y: box.y + (0.50 + 0.16 * Math.sin(index * Math.PI * 2 / 99)) * box.height,
  }));
  await page.mouse.move(points[0].x - 3, points[0].y);
  await start('brush');
  await page.mouse.down();
  const driverMs = await moveAlong(points, 1667);
  await page.mouse.up();
  const up = await marker('mask', 'pointerup');
  const view = await paint({ mode: 'blur', value: 20, cap: null, mask: true, postedAfter: up });
  await busy();
  const trace = await finish();
  const down = findEvent(trace, 'pointerdown', 'mask');
  const moves = trace.events.filter(event => event.target === 'mask' && event.type === 'pointermove' && event.buttons === 1);
  assert.ok(down?.trusted && moves.length >= 95 && moves.every(event => event.trusted) && trace.ink.length > 0);
  const commit = trace.changes.find(change => change.at >= up && change.mask);
  assert.ok(commit && trace.canvasEncoding.length);
  const metrics = {
    moves: moves.length, driverMs, sizes, inkDraw: stats(trace.ink.map(ink => ink.drawn - ink.eventAt)), inkPaint: stats(trace.ink.map(ink => ink.presentAt - ink.eventAt)),
    upToMaskMs: duration(commit.at, up), maskToPreviewMs: duration(view.presentAt, commit.at), upToPreviewMs: duration(view.presentAt, up),
    maskEncodingMs: round(trace.canvasEncoding.reduce((total, item) => total + item.duration, 0)),
    ...frameMetrics(trace, down.at, up), commitFrame: frameMetrics(trace, up, view.presentAt),
  };
  const clearAt = await start('clear');
  await page.getByRole('button', { name: '清空选区', exact: true }).click();
  await paint({ mode: 'blur', value: 20, cap: null, mask: false, postedAfter: clearAt });
  await busy();
  await finish();
  return { metrics, trace };
}

async function compare() {
  const changes = {};
  for (const direction of ['original', 'processed']) {
    await start(`compare-${direction}`);
    await button('对比').click();
    const down = await marker('对比', 'pointerdown');
    const click = await marker('对比');
    const view = await paint({ channel: 'compare', key: direction, since: click });
    changes[direction] = { metrics: { visibleMs: duration(view.presentAt, click), fromDownMs: duration(view.presentAt, down) }, trace: await finish() };
  }
  return changes;
}

async function apply(fixture) {
  await setValue('blur', 20);
  await start('apply');
  await button('应用').click();
  const click = await marker('应用');
  await page.waitForFunction(() => {
    const state = window.feel.state();
    return state.nodes.length === 2 && state.assets === 1 && !state.session && !state.running;
  });
  const view = await paint({ channel: 'output', since: click });
  const trace = await finish();
  const landed = trace.changes.find(change => change.nodes.length === 2);
  const output = trace.final.nodes.find(node => node.id !== 'source');
  const job = trace.jobs.find(job => job.kind === 'apply');
  assert.equal(trace.final.edges.length, 1);
  assert.equal(trace.final.edges[0].target, output.id);
  assert.equal(output.result, true);
  assert.equal(output.blurSharpen.sourceNodeId, 'source');
  assert.equal(output.blurSharpen.radius, 20);
  assert.equal(view.key, output.id);
  assert.deepEqual(output.dims, { w: fixture.width, h: fixture.height });
  assert.deepEqual([job.result.width, job.result.height, job.cap], [fixture.width, fixture.height, null]);
  return { metrics: { visibleMs: duration(view.presentAt, click), nodeMs: duration(landed.at, click), settledMs: duration(trace.changes.find(change => change.assets === 1 && !change.session && !change.running).at, click), workerMs: round(job.result.elapsedMs), ...frameMetrics(trace, click, view.presentAt) }, trace };
}

async function undo() {
  await start('undo');
  await page.keyboard.press('Control+z');
  const key = await marker('undo', 'keydown');
  await page.waitForFunction(() => window.feel.state().nodes.length === 1 && window.feel.state().edges.length === 0);
  const view = await paint({ channel: 'output', key: null, since: key });
  const trace = await finish();
  const change = trace.changes.find(change => change.nodes.length === 1 && change.edges.length === 0);
  assert.ok(change && trace.final.nodes[0].id === 'source' && trace.final.nodes[0].result);
  return { metrics: { visibleMs: duration(view.presentAt, key), stateMs: duration(change.at, key), assetsAfter: trace.final.assets }, trace };
}

async function cancel(fixture, guardMs) {
  await setup(fixture);
  await open();
  await setValue('blur', 20);
  await start('cancel');
  await button('应用').click();
  const applyAt = await marker('应用');
  await page.waitForFunction(() => {
    const job = window.feel.appliedJob();
    return !!job && !job.done && !job.terminated && job.progress.length > 0;
  });
  await button('取消').click();
  const click = await marker('取消');
  const view = await paint({ channel: 'session', key: 'closed', since: click });
  await page.waitForFunction(() => !window.feel.state().session && !window.feel.state().running);
  await sleep(guardMs);
  const trace = await finish();
  const job = trace.jobs.find(job => job.kind === 'apply');
  const cleared = trace.changes.find(change => !change.running && !change.session);
  assert.ok(job.posted >= applyAt && job.posted < click && job.terminated >= click && !job.done && job.progress.some(stage => stage.at < click));
  assert.ok(cleared && trace.initial.nodes[0].result && trace.initial.nodes[0].resultIsOriginal);
  assert.deepEqual(trace.final, { ...trace.initial, session: false });
  const lateWrites = trace.changes.filter(change => change.nodes.length !== 1 || change.edges.length || change.assets || change.nodes[0]?.id !== 'source' || !change.nodes[0].resultIsOriginal);
  assert.deepEqual(lateWrites, []);
  return { metrics: { visibleMs: duration(view.presentAt, click), stateMs: duration(cleared.at, click), terminateMs: duration(job.terminated, click), applyToCancelMs: duration(click, applyAt), workerInFlightMs: duration(click, job.posted), guardMs: duration(trace.end, view.presentAt), lateWrites: lateWrites.length }, trace };
}

async function generateFixture(fixture) {
  return page.evaluate(async ({ url, save, width, height }) => {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = 'high';
    context.drawImage(image, 0, 0, width, height);
    const png = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    const response = await fetch(save, { method: 'POST', body: png });
    if (!response.ok) throw new Error(`Failed to save generated fixture: ${response.status}`);
    return { sourceWidth: image.naturalWidth, sourceHeight: image.naturalHeight, pngBytes: png.size, method: 'Full-frame Canvas 2D drawImage; imageSmoothingQuality=high; PNG; no crop' };
  }, { url: fixtureUrl(roomOriginal), save: fixtureUrl(fixture.id), width: fixture.width, height: fixture.height });
}

async function launch() {
  await server.listen();
  browser = await chromium.launch({ headless: true, downloadsPath: path.join(cache, 'downloads'), artifactsDir: browserArtifacts,
    args: [`--disk-cache-dir=${path.join(cache, 'chrome-cache')}`, '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] });
  page = await browser.newPage({ viewport: { width: 1366, height: 900 }, serviceWorkers: 'block' });
  page.setDefaultTimeout(60000);
  page.on('pageerror', error => report.errors.push(error.stack ?? error.message));
  page.on('request', request => { if (!request.url().startsWith(`${origin}/`) && !/^(data|blob):/.test(request.url())) report.remote.push(request.url()); });
  await page.addInitScript(installProbe);
  await page.goto(`${origin}/scripts/qa/blur-sharpen.html`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForFunction(() => window.blurQA?.flow);
  await page.evaluate(() => window.feel.connect());
  const environment = {
    ...(await page.evaluate(() => ({ userAgent: navigator.userAgent, hardwareConcurrency: navigator.hardwareConcurrency, devicePixelRatio, longTaskSupported: window.feel.longTaskSupported }))),
    headless: true, chromium: browser.version(), node: process.version, playwright: require(path.join(playwright, 'playwright/package.json')).version,
    os: `${os.type()} ${os.release()} ${os.arch()}`, cpu: os.cpus()[0]?.model, hostLogicalProcessors: os.cpus().length,
    memoryGiB: round(os.totalmem() / 2 ** 30), port, temp: process.env.TEMP, tmp: process.env.TMP, tmpdir: process.env.TMPDIR, viewport: '1366×900', theme: 'dark',
  };
  assert.ok(environment.longTaskSupported, 'Longtask observation unavailable');
  if (visualsOnly) report.visualEnvironment = environment;
  else if (cancelOnly) report.cancelEnvironment = environment;
  else report.environment = environment;
}

async function measure() {
  const selected = smoke ? sizes.slice(0, 1) : sizes;
  for (const fixture of selected) {
    const original = originals[fixture.derived ? roomOriginal : fixture.id];
    const derivation = fixture.derived ? await generateFixture(fixture) : null;
    report.fixtures.push({ ...fixture, original, ...(derivation ? { derivation, generated: path.relative(base, derived[fixture.id]) } : {}) });
    for (let attempt = 1; attempt <= (smoke ? 1 : 3); attempt++) {
      console.log(`${fixture.tier} ${fixture.width}×${fixture.height} trial ${attempt}`);
      const trial = { fixture: fixture.id, attempt };
      report.trials.push(trial);
      await setup(fixture);
      trial.open = await open();
      await saveReport();
      for (const mode of ['blur', 'sharpen']) {
        trial[mode] = await drag(mode, fixture);
        trial[`held-${mode}`] = await drag(mode, fixture, true);
        await saveReport();
      }
      trial.number = await typeValue();
      trial.switch = await switchModes();
      trial.brush = await brush();
      await saveReport();
      trial.compare = await compare();
      trial.apply = await apply(fixture);
      trial.undo = await undo();
      await saveReport();
      console.log(JSON.stringify({ open: trial.open.metrics.visibleMs, blur: trial.blur.metrics.fullAfterUpMs, sharpen: trial.sharpen.metrics.fullAfterUpMs, apply: trial.apply.metrics.visibleMs }));
    }
  }
  report.measureFinished = new Date().toISOString();
  await saveReport();
}

async function measureCancellations() {
  report.cancelStarted = new Date().toISOString();
  const largest = sizes.at(-1);
  const guardMs = Math.ceil(Math.max(...report.trials.filter(trial => trial.fixture === largest.id).map(trial => Math.max(trial.apply.metrics.visibleMs, trial.apply.metrics.settledMs)))) + 2000;
  for (let attempt = report.cancellations.length + 1; attempt <= 3; attempt++) {
    console.log(`24MP cancel ${attempt}, observing ${guardMs} ms`);
    const sample = await cancel(largest, guardMs);
    console.log(JSON.stringify(sample.metrics));
    report.cancellations.push({ attempt, ...sample });
    await saveReport();
  }
  report.cancelFinished = new Date().toISOString();
}

async function saveCrop(subject, version, useSource = false, compareMask = false) {
  const { fixture, left, top, name } = subject;
  const capture = await page.evaluate(async ({ useSource, compareMask, left, top, width, height, url }) => {
    const load = async src => { const image = new Image(); image.src = src; await image.decode(); return image; };
    const sourceUrl = window.feelFixtureURLs.get(url);
    const image = useSource ? await load(sourceUrl) : document.querySelector('.es-bs-preview');
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    const crop = bitmap => {
      if (bitmap.naturalWidth !== width || bitmap.naturalHeight !== height || left + 512 > width || top + 512 > height) throw new Error('Crop must be 512×512 at native scale');
      context.clearRect(0, 0, 512, 512);
      context.drawImage(bitmap, left, top, 512, 512, 0, 0, 512, 512);
    };
    crop(image);
    const png = canvas.toDataURL('image/png').split(',')[1];
    if (!compareMask) return { png };
    const processed = context.getImageData(0, 0, 512, 512).data;
    crop(await load(sourceUrl));
    const original = context.getImageData(0, 0, 512, 512).data;
    crop(await load(window.blurQA.useUi.getState().mediaEdit.mask));
    const selection = context.getImageData(0, 0, 512, 512).data;
    const pixels = { outside: 0, inside: 0, changedOutside: 0, changedInside: 0, firstSelectedColumn: null, lastSelectedColumn: null };
    for (let index = 0; index < original.length; index += 4) {
      const changed = [0, 1, 2, 3].some(channel => original[index + channel] !== processed[index + channel]);
      if (selection[index + 3]) {
        const column = index / 4 % 512;
        pixels.firstSelectedColumn = Math.min(pixels.firstSelectedColumn ?? column, column);
        pixels.lastSelectedColumn = Math.max(pixels.lastSelectedColumn ?? column, column);
        pixels.inside++;
        if (changed) pixels.changedInside++;
      } else {
        pixels.outside++;
        if (changed) pixels.changedOutside++;
      }
    }
    return { png, pixels };
  }, { useSource, compareMask, left, top, width: fixture.width, height: fixture.height, url: fixtureUrl(fixture.id) });
  const { png, ...evidenceDetails } = capture;
  if (compareMask) assert.ok(evidenceDetails.pixels.inside && evidenceDetails.pixels.outside && evidenceDetails.pixels.changedInside);
  const file = `visuals/${name}-${version}.png`;
  await fs.writeFile(path.join(output, file), Buffer.from(png, 'base64'));
  const entry = { file, fixture: fixture.id, original: originals[fixture.id], crop: { left, top, width: 512, height: 512, scale: 1 }, ...evidenceDetails };
  report.visuals.push(entry);
  return entry;
}

async function subjectCrops(subject) {
  const { left, top, fixture, name } = subject;
  console.log(`Native visual crops: ${name}`);
  await setup(fixture);
  await open();
  await saveCrop(subject, 'original', true);
  for (const [mode, values] of [['blur', [8, 30, 100]], ['sharpen', [60, 150, 200]]]) {
    for (const value of values) {
      await setValue(mode, value);
      await saveCrop(subject, `${mode}-${value}`);
    }
  }
  await setValue('blur', 30);
  await button('框选').click();
  await maskCanvas().evaluate(async (canvas, dimensions) => {
    if (canvas.width !== dimensions.width || canvas.height !== dimensions.height) throw new Error('Mask dimensions do not match the source');
  }, { width: fixture.width, height: fixture.height });
  const box = await boxFor(maskCanvas());
  const rectStart = { x: box.x + (left + 256) * box.width / fixture.width, y: box.y + (top + 48) * box.height / fixture.height };
  const rectEnd = { x: box.x + (left + 470) * box.width / fixture.width, y: box.y + (top + 470) * box.height / fixture.height };
  await page.mouse.move(rectStart.x, rectStart.y);
  const startAt = await start('visual-feather');
  await page.mouse.down();
  await page.mouse.move(rectEnd.x, rectEnd.y, { steps: 10 });
  await page.mouse.up();
  await marker('mask', 'pointerup');
  const view = await paint({ mode: 'blur', value: 30, cap: null, mask: true, postedAfter: startAt });
  await busy();
  const trace = await finish();
  const job = trace.jobs.find(candidate => candidate.id === view.key);
  assert.ok(job.result.local && job.result.featherPx > 0);
  const entry = await saveCrop(subject, 'local-blur-30-feather-edge', false, true);
  entry.feather = { px: job.result.featherPx, effectivePx: job.result.effectiveFeatherPx, tool: '框选' };
  await saveReport();
}

async function sessionScreens(fixture, viewport) {
  console.log(`Session screenshots: ${viewport.width}×${viewport.height}`);
  await setup(fixture, viewport);
  await open();
  await setValue('blur', 0);
  const { startAt } = await startDrag('blur', 'visual-drag');
  for (const [phase, cap] of [['drag', 1024], ['released', null]]) {
    if (cap === null) await page.mouse.up();
    const view = await paint({ mode: 'blur', value: 100, cap, mask: false, postedAfter: startAt });
    assert.equal(Boolean((await settings()).dragging), cap !== null);
    const image = await page.locator('.es-bs-preview').evaluate(image => ({ width: image.naturalWidth, height: image.naturalHeight }));
    assert.equal(Math.max(image.width, image.height), cap ?? Math.max(fixture.width, fixture.height));
    const file = `visuals/session-room-${viewport.width}-${phase}-blur-100-${cap ? 'cap' + cap : 'native' + fixture.width}.png`;
    await page.screenshot({ path: path.join(output, file), timeout: 30000 });
    report.visuals.push({ file, fixture: fixture.id, viewport, phase, cap, image, theme: 'dark', frameTime: view.presentAt });
  }
  await busy();
  await finish();
  await saveReport();
}

async function visuals() {
  report.visualStarted = new Date().toISOString();
  for (const subject of [
    { name: 'rolecard-face', fixture: sizes[0], left: 512, top: 90 },
    { name: 'autumn-poster-text', fixture: sizes[2], left: 900, top: 500 },
    { name: 'mars-sky-gradient', fixture: { id: 'mars', width: 1024, height: 1024 }, left: 480, top: 0 },
  ]) await subjectCrops(subject);
  const room = sizes[1];
  for (const viewport of [{ width: 1366, height: 900 }, { width: 390, height: 1000 }]) await sessionScreens(room, viewport);
  assert.equal(report.visuals.length, 28);
  report.visualFinished = new Date().toISOString();
}

try {
  await launch();
  if (!visualsOnly) {
    if (!cancelOnly) await measure();
    if (!smoke) await measureCancellations();
    assert.deepEqual(report.errors, []);
    assert.deepEqual(report.remote, []);
    report.finished = new Date().toISOString();
    await saveReport();
  }
  if (!smoke && !cancelOnly && !args.has('--measure-only')) await visuals();
  assert.deepEqual(report.errors, []);
  assert.deepEqual(report.remote, []);
} catch (error) {
  const failure = visualsOnly || report.finished ? 'visualFailure' : 'failure';
  report[failure] = { error: error.stack ?? error.message };
  if (page && !page.isClosed()) {
    try { report[failure].trace = await finish(); } catch {}
    try { report[failure].settings = await settings(); } catch {}
    try { await page.screenshot({ path: path.join(output, `${failure}.png`), timeout: 5000 }); } catch {}
  }
  throw error;
} finally {
  await saveReport();
  await browser?.close();
  await server.close();
}
