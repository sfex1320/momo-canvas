import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { test } from 'node:test';

const require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve('vite'))('esbuild');
const qaRequire = createRequire(
  `${process.env.MOMO_QA_NODE_MODULES ?? 'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules'}/placeholder.js`,
);
const { chromium } = qaRequire('playwright');

const namespace = 'http://www.w3.org/2000/svg';
const pathData = 'M2 2H84V54H2ZM18 14H44V36H18Z';
const vectorSvg = `<svg xmlns="${namespace}" width="100" height="60" viewBox="0 0 100 60"><path fill="#ff0000" fill-rule="evenodd" d="${pathData}"/><circle cx="93" cy="12" r="6" fill="#0000ff"/></svg>`;
const pixel = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGMAAQAABQABDQottAAAAABJRU5ErkJggg==';
const rasterSvg = `<svg xmlns="${namespace}" width="100" height="60"><image width="100" height="60" href="data:image/png;base64,${pixel}"/></svg>`;

const bundle = await build({
  stdin: {
    resolveDir: process.cwd(),
    loader: 'tsx',
    contents: `
      import { createRoot } from "react-dom/client";
      import { ReactFlowProvider } from "@xyflow/react";
      import { SmartCanvas } from "./src/modules/canvas/SmartCanvas";
      import { VectorRebuildPanel } from "./src/modules/canvas/VectorRebuildPanel";
      import { useBoard } from "./src/core/stores/boardStore";
      import { useSettings } from "./src/core/stores/settingsStore";
      import { useAssets } from "./src/core/stores/assetStore";
      import { useUi } from "./src/core/stores/uiStore";
      import { appendStructuredText } from "./src/core/vectorRebuild/structured/text";
      import "./src/styles/theme.css";
      import "./src/styles/base.css";

      const boardId = "vector-wave3a-qa";
      const nodes = [], edges = [];
      useBoard.setState({
        loaded: true, activeId: boardId, nodes, edges, archived: {}, order: [boardId],
        boards: { [boardId]: { meta: { id: boardId, name: "Wave 3A", createdAt: 0, updatedAt: 0, viewport: { x: 0, y: 0, zoom: 1 } }, nodes, edges } },
      });
      useSettings.setState(state => ({
        loaded: true, settings: {
          ...state.settings, sound: false, save: { ...state.settings.save, autoSave: false },
          comfy: { ...state.settings.comfy, host: "http://127.0.0.1:8188" },
        },
      }));
      useAssets.setState({ loaded: true, items: [], folders: [], trash: [], open: false });
      window.qa = {
        nodes: () => useBoard.getState().nodes,
        toasts: () => useUi.getState().toasts,
        open: id => useUi.getState().setVectorRebuildNodeId(id),
        seedLiveText: (id, engine) => {
          const board = useBoard.getState();
          const node = board.nodes.find(item => item.id === id);
          const draft = node.data.vectorRebuild;
          const original = draft.candidates[0];
          const row = {
            id: "heading", rawText: "HelloWorld", confirmedText: "HelloWorld", confirmed: true,
            sourceBox: [4, 38, 74, 14], sourcePolygon: [[4,38],[78,38],[78,52],[4,52]],
            fontPostScriptName: "ArialMT", fontFamily: "Arial", color: "#101010", align: "left",
            fontSizePx: 12, lineHeightPx: 14, baselinePx: 12, letterSpacingPx: 0,
            rotationDeg: 0, transform: [1,0,0,1,4,38], mode: "editable",
          };
          const textLayer = { recognized: 1, rows: [row], protected: [], removalMethod: "background-fill", guard: "graphics-only" };
          const candidate = {
            ...original, engine, baseSvg: original.svg,
            svg: appendStructuredText(original.svg, textLayer), textLayer,
            unlimitedWarnings: engine === "unlimited-svg" ? ["检测到零面积退化路径"] : undefined,
          };
          const textDraft = {
            schemaVersion: 1, sourceHash: draft.source.hash, width: 100, height: 60, rows: [row],
            ignored: [], selectedIds: [row.id],
          };
          board.updateData(id, {
            vectorRebuild: {
              ...draft, config: { ...draft.config, engine, textMode: "font", textDraft },
              candidates: [candidate], selectedCandidateId: candidate.id,
            },
          }, { result: true, boardId });
        },
      };
      createRoot(document.getElementById("root")).render(
        <ReactFlowProvider><div className="workspace"><SmartCanvas /></div><VectorRebuildPanel /></ReactFlowProvider>
      );
    `,
  },
  bundle: true,
  write: false,
  outfile: 'wave3a-qa.js',
  jsx: 'automatic',
  format: 'esm',
  loader: { '.md': 'text' },
  define: { 'import.meta.env': '{"DEV":true}', 'import.meta.hot': 'undefined' },
});

const js = bundle.outputFiles.find(file => file.path.endsWith('.js'));
const css = bundle.outputFiles.find(file => file.path.endsWith('.css'));

async function openHarness(browser, native = false) {
  const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => {
    const url = route.request().url();
    if (url === 'https://vector-wave3a.invalid/') {
      return route.fulfill({ contentType: 'text/html', body: '<div id="root"></div>' });
    }
    if (url === 'https://vector-wave3a.invalid/qa.js') {
      return route.fulfill({ contentType: 'text/javascript', body: js.text });
    }
    return route.abort();
  });
  await page.goto('https://vector-wave3a.invalid/');
  if (native) await page.evaluate(() => {
    window.nativeCalls = [];
    window.__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } },
      transformCallback: () => 1,
      convertFileSrc: path => path,
      invoke: async (command, args) => {
        window.nativeCalls.push({ command, args });
        if (command === 'vector_export_apps') return { illustrator: true, coreldraw: false };
        return undefined;
      },
    };
  });
  await page.addStyleTag({ content: css.text });
  await page.addScriptTag({ url: 'https://vector-wave3a.invalid/qa.js', type: 'module' });
  await page.locator('.react-flow__pane').waitFor();
  return { page, errors };
}

async function dropFile(page, name, content, type = '', path) {
  await page.locator('.react-flow__pane').evaluate((target, data) => {
    const transfer = new DataTransfer();
    const file = new File([data.content], data.name, { type: data.type });
    if (data.path) Object.defineProperty(file, 'path', { value: data.path });
    transfer.items.add(file);
    target.dispatchEvent(new DragEvent('drop', {
      bubbles: true, cancelable: true, clientX: 480, clientY: 400, dataTransfer: transfer,
    }));
  }, { name, content, type, path });
}

async function mockComfy(page) {
  await page.evaluate(() => {
    const originalFetch = window.fetch;
    const calls = window.comfyCalls = [];
    window.fetch = async (input, init) => {
      const url = new URL(typeof input === 'string' ? input : input.url ?? input.href, location.href);
      if (url.origin !== 'http://127.0.0.1:8188') return originalFetch(input, init);
      calls.push(url.pathname);
      if (url.pathname === '/object_info') return Response.json({
        LoadImage: {}, SaveSVGNode: {}, UnlimitedSVG_ImageToSVG: {},
        CLIPLoader: { input: { required: { clip_name: [['unlimited_svg_bf16.safetensors']] } } },
      });
      if (url.pathname === '/upload/image') {
        const image = await createImageBitmap(init.body.get('image'));
        window.comfyUploadSize = [image.width, image.height];
        image.close();
        return Response.json({ name: 'crop.png' });
      }
      if (url.pathname === '/prompt') return Response.json({ prompt_id: 'wave3a-job' });
      if (url.pathname === '/history/wave3a-job') return Response.json({
        'wave3a-job': { outputs: { 4: {
          svg: ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><path d="M0 0H64V64H0Z" fill="#00ff00"/></svg>'],
        } } },
      });
      throw Error('Unexpected Comfy request: ' + url.pathname);
    };
  });
}

test('原格式拖放直通、生产件核对、导出菜单与四引擎设置', async () => {
  const browser = await chromium.launch({
    executablePath: process.env.MOMO_QA_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
  });
  try {
    const { page, errors } = await openHarness(browser);
    const button = name => page.getByRole('button', { name, exact: true });
    const node = name => page.evaluate(name => window.qa.nodes().find(item => item.data.name === name), name);
    const candidate = async () => {
      const { vectorRebuild } = (await node('mother.svg')).data;
      return vectorRebuild.candidates.find(item => item.id === vectorRebuild.selectedCandidateId);
    };
    await dropFile(page, 'mother.svg', vectorSvg);
    await page.waitForFunction(() => window.qa.nodes().some(item => item.data.vectorRebuild?.selectedCandidateId));
    const source = await node('mother.svg');
    assert.equal(source.type, 'image');
    assert.match(source.data.src, /^data:image\/svg\+xml/);
    const original = await candidate();
    assert.equal(original.engine, 'source-svg');
    assert.ok(original.svg.includes(pathData), '原始路径数据保留');
    assert.equal(original.width, 100);
    assert.equal(original.height, 60);

    await dropFile(page, 'wrapper.svg', rasterSvg, 'image/svg+xml');
    await page.waitForFunction(() => window.qa.toasts().some(item => item.msg.includes('该 SVG 内含位图')));
    const wrapper = await node('wrapper.svg');
    assert.equal(wrapper.type, 'image');
    assert.equal(wrapper.data.vectorRebuild, undefined);

    await dropFile(page, 'invalid.svg', `<svg xmlns="${namespace}"><script>invalid</script></svg>`, 'image/svg+xml');
    await page.waitForFunction(() => window.qa.toasts().some(item => item.type === 'err' && item.msg.includes('SVG')));
    assert.equal(await node('invalid.svg'), undefined);

    await page.evaluate(id => window.qa.open(id), source.id);
    await page.getByRole('tab', { name: '按制作件分组' }).waitFor();
    const partName = page.getByLabel('制作件名称 1');
    await partName.fill('生产底板');
    await page.waitForFunction(() => {
      const draft = window.qa.nodes().find(item => item.data.name === 'mother.svg').data.vectorRebuild;
      return draft.candidates.find(item => item.id === draft.selectedCandidateId).productionParts?.some(part => part.name === '生产底板');
    });
    const regrouped = await candidate();
    assert.ok(regrouped.svg.includes(pathData), '制作件命名保留原始路径');
    assert.equal(await page.evaluate(async ([before, after]) => {
      async function render(svg) {
        const canvas = document.createElement('canvas');
        canvas.width = 100;
        canvas.height = 60;
        const image = new Image();
        image.src = 'data:image/svg+xml,' + encodeURIComponent(svg);
        await image.decode();
        canvas.getContext('2d').drawImage(image, 0, 0);
        return canvas.toDataURL();
      }
      return await render(before) === await render(after);
    }, [original.svg, regrouped.svg]), true, '命名制作件的浏览器回渲须为零像素差');
    await button('孔洞透底检查').click();
    assert.equal(await page.locator('.vr-stage.checker').count(), 1);
    const width = page.getByRole('spinbutton', { name: '宽（mm）' });
    await width.fill('250');
    assert.equal(await page.getByLabel('高（mm）').textContent(), '150 mm');
    await page.getByRole('tab', { name: '按颜色选取' }).click();
    await page.getByRole('button', { name: /^去除此色 #ff0000$/i }).click();
    await page.waitForFunction(() => {
      const draft = window.qa.nodes().find(item => item.data.name === 'mother.svg').data.vectorRebuild;
      return !draft.candidates.find(item => item.id === draft.selectedCandidateId).svg.includes('#ff0000');
    });
    await button('撤销分组或改色').click();
    await page.waitForFunction(() => {
      const draft = window.qa.nodes().find(item => item.data.name === 'mother.svg').data.vectorRebuild;
      return draft.candidates.find(item => item.id === draft.selectedCandidateId).svg.includes('#ff0000');
    });
    assert.equal((await candidate()).id, original.id);

    await button('导出').click();
    const menu = page.getByRole('menu');
    const master = menu.getByRole('group', { name: '可编辑母稿' });
    const production = menu.getByRole('group', { name: '生产交付件' });
    await master.getByRole('menuitem', { name: /^AI\s*Illustrator$/ }).waitFor();
    assert.deepEqual((await production.getByRole('menuitem').allTextContents()).map(name => name.trim()),
      ['PDF（可编辑分层）', 'PDF（文字转曲）', 'EPS（经 Illustrator 转曲）Illustrator', 'EPS（纯色应急）', '高清 PNG']);
    const download = page.waitForEvent('download');
    await master.getByRole('menuitem', { name: 'SVG', exact: true }).click();
    const output = await download;
    assert.match(output.suggestedFilename(), /\.svg$/i);
    const chunks = [];
    for await (const chunk of await output.createReadStream()) chunks.push(chunk);
    assert.ok(Buffer.concat(chunks).toString('utf8').includes(pathData), 'SVG 文件保留原生路径');

    await mockComfy(page);
    await button('框选局部重描').click();
    const capture = page.locator('[data-vr-capture]');
    const bounds = await capture.boundingBox();
    assert.ok(bounds);
    await page.mouse.move(bounds.x + bounds.width * .2, bounds.y + bounds.height * .2);
    await page.mouse.down();
    await page.mouse.move(bounds.x + bounds.width * .6, bounds.y + bounds.height * .6, { steps: 5 });
    await page.mouse.up();
    await button('确认重描').waitFor();
    await button('Unlimited-SVG').click();
    const retraceMenu = page.locator('.pop-layer').filter({ hasText: '局部重描引擎' });
    assert.equal(await retraceMenu.getByRole('button', { name: 'Inkvec', exact: true }).isDisabled(), true);
    assert.equal(await retraceMenu.getByRole('button', { name: 'Potrace', exact: true }).isDisabled(), true);
    await retraceMenu.getByRole('button', { name: 'Unlimited-SVG', exact: true }).click();
    await button('确认重描').click();
    await page.waitForFunction(() => {
      const draft = window.qa.nodes().find(item => item.data.name === 'mother.svg').data.vectorRebuild;
      return draft.candidates.some(item => item.id === draft.selectedCandidateId && item.parentCandidateId);
    });
    const child = await candidate();
    assert.equal(child.parentCandidateId, original.id);
    assert.equal(child.engine, 'unlimited-svg');
    assert.match(child.svg, /<clipPath/);
    assert.ok(child.svg.includes('#00ff00'));
    assert.deepEqual(await page.evaluate(async svg => {
      const canvas = document.createElement('canvas');
      canvas.width = 100;
      canvas.height = 60;
      const image = new Image();
      image.src = 'data:image/svg+xml,' + encodeURIComponent(svg);
      await image.decode();
      const ctx = canvas.getContext('2d');
      ctx.drawImage(image, 0, 0);
      return [Array.from(ctx.getImageData(30, 20, 1, 1).data), Array.from(ctx.getImageData(10, 10, 1, 1).data)];
    }, child.svg), [[0, 255, 0, 255], [255, 0, 0, 255]], '重描只改变框内像素');
    assert.deepEqual(await page.evaluate(() => window.comfyCalls),
      ['/object_info', '/upload/image', '/prompt', '/history/wave3a-job']);
    const [cropWidth, cropHeight] = await page.evaluate(() => window.comfyUploadSize);
    assert.ok(cropWidth >= 54 && cropWidth <= 58 && cropHeight >= 38 && cropHeight <= 42,
      `使用源像素坐标并加边框，实际上传 ${cropWidth}×${cropHeight}`);

    const mode = page.locator('[data-vr-step="1"]');
    await mode.locator('summary').click();
    assert.deepEqual(await mode.locator('[data-vr-engine]').evaluateAll(items => items.map(item => item.dataset.vrEngine)),
      ['structured-redraw', 'smart-vector', 'fine-vector', 'unlimited-svg', 'llm-svg']);
    await mode.locator('[data-vr-engine="fine-vector"]').click();
    await page.locator('.vr-fine').waitFor();
    await page.getByRole('region', { name: '文字处理' }).waitFor();
    await mode.locator('summary').click();
    await mode.locator('[data-vr-engine="unlimited-svg"]').click();
    await page.locator('.vr-unlimited').waitFor();
    await page.getByRole('region', { name: '文字处理' }).waitFor();

    const seededBase = (await node('mother.svg')).data.vectorRebuild.candidates[0].svg;
    await page.evaluate(id => {
      window.qa.open(null);
      window.qa.seedLiveText(id, 'unlimited-svg');
    }, source.id);
    await page.getByRole('dialog', { name: '矢量重建' }).waitFor({ state: 'hidden' });
    await page.evaluate(id => window.qa.open(id), source.id);
    await page.getByText('检测到零面积退化路径', { exact: false }).first().waitFor();
    await page.locator('[data-vr-step="2"] > summary').click();
    const proofreading = page.getByLabel('校对文字 第 1 行');
    await proofreading.fill('Hello World');
    const fastApply = button('立即应用文字改动（不重跑描摹）');
    await fastApply.click();
    await page.waitForFunction(() => {
      const draft = window.qa.nodes().find(item => item.data.name === 'mother.svg').data.vectorRebuild;
      return draft.candidates.find(item => item.id === draft.selectedCandidateId).svg.includes('Hello World');
    });
    assert.equal((await candidate()).id, original.id, '改字只刷新当前候选');
    assert.equal((await candidate()).baseSvg, seededBase, '改字复用去字底稿');
    await page.getByLabel('替换文字 第 1 行').uncheck();
    await fastApply.waitFor({ state: 'hidden' });
    await page.setViewportSize({ width: 800, height: 900 });
    const dialog = page.getByRole('dialog', { name: '矢量重建' });
    await proofreading.scrollIntoViewIfNeeded();
    for (const theme of ['light', 'dark', 'black']) {
      await page.evaluate(value => { document.documentElement.dataset.theme = value; }, theme);
      const box = await dialog.boundingBox();
      assert.ok(box && box.x >= 0 && box.x + box.width <= 800, `${theme} 主题窄窗口的面板应保持在可视宽度内`);
      if (process.env.MOMO_QA_EVIDENCE) {
        await mkdir(process.env.MOMO_QA_EVIDENCE, { recursive: true });
        await dialog.screenshot({ path: join(process.env.MOMO_QA_EVIDENCE, `wave3a-${theme}.png`) });
      }
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

test('AI、PDF、EPS 和 CDR 拖放提示，Illustrator 通过宿主桥接打开原件', async () => {
  const browser = await chromium.launch({
    executablePath: process.env.MOMO_QA_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
  });
  try {
    const { page, errors } = await openHarness(browser, true);
    for (const extension of ['ai', 'pdf', 'eps']) {
      const name = `master.${extension}`;
      const path = `G:/qa/${name}`;
      await dropFile(page, name, 'original content', '', path);
      const notice = page.locator('.vr-import-notice').filter({ hasText: name });
      await notice.waitFor();
      await notice.getByRole('button', { name: '用 Illustrator 打开' }).click();
      await page.waitForFunction(path => window.nativeCalls.some(call =>
        call.command === 'open_with_illustrator' && call.args.path === path), path);
      await notice.getByRole('button', { name: '关闭提示' }).click();
    }
    await dropFile(page, 'master.cdr', 'cdr content', '', 'G:/qa/master.cdr');
    const cdrNotice = page.locator('.vr-import-notice').filter({ hasText: 'master.cdr' });
    await cdrNotice.waitFor();
    assert.match(await cdrNotice.textContent(), /CorelDRAW/);
    assert.equal(await cdrNotice.getByRole('button', { name: '用 Illustrator 打开' }).count(), 0);
    assert.equal(await page.evaluate(() => window.nativeCalls.some(call =>
      call.command === 'open_with_illustrator' && String(call.args?.path ?? '').endsWith('.cdr'))), false);
    await cdrNotice.getByRole('button', { name: '关闭提示' }).click();
    assert.ok(await page.evaluate(() => window.nativeCalls.some(call => call.command === 'vector_export_apps')));
    assert.deepEqual(await page.evaluate(() => window.qa.nodes()), []);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
