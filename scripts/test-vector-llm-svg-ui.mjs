import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';

const require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve('vite'))('esbuild');
const { chromium } = (() => {
  try { return require('playwright'); } catch {
    return createRequire(`${process.env.MOMO_QA_NODE_MODULES ?? 'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules'}/placeholder.js`)('playwright');
  }
})();

const width = 80;
const height = 60;
const origin = 'https://vector-llm-svg.invalid';
const svg = (body, w = width, h = height) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}">${body}</svg>`;
const red = svg('<rect x="12" y="10" width="52" height="38" fill="#ff0000"/>');
const green = svg('<rect x="12" y="10" width="52" height="38" fill="#00ff00"/>');
const wrong = svg('<rect x="55" y="38" width="23" height="20" fill="#0000ff"/>');
const instruction = '把红色矩形改为绿色';

const bundle = await build({
  stdin: {
    resolveDir: process.cwd(), loader: 'tsx',
    contents: `
      import { createRoot } from "react-dom/client";
      import { ReactFlowProvider } from "@xyflow/react";
      import { VectorRebuildPanel } from "./src/modules/canvas/VectorRebuildPanel";
      import { useBoard } from "./src/core/stores/boardStore";
      import { useSettings } from "./src/core/stores/settingsStore";
      import { useUi } from "./src/core/stores/uiStore";
      import "./src/styles/theme.css";
      import "./src/styles/base.css";

      const boardId = "llm-svg-ui", nodeId = "source";
      const canvas = document.createElement("canvas");
      canvas.width = ${width}; canvas.height = ${height};
      const context = canvas.getContext("2d");
      context.fillStyle = "#ff0000";
      context.fillRect(12, 10, 52, 38);
      const nodes = [{ id: nodeId, type: "image", position: { x: 0, y: 0 }, data: { src: canvas.toDataURL(), rev: 1, status: "done" } }];
      const edges = [];
      useBoard.setState({
        loaded: true, activeId: boardId, nodes, edges, archived: {}, order: [boardId],
        boards: { [boardId]: { meta: { id: boardId, name: "语义精绘验收", createdAt: 0, updatedAt: 0, viewport: { x: 0, y: 0, zoom: 1 } }, nodes, edges } },
      });
      useSettings.setState(({ settings }) => ({
        loaded: true, settings: {
          ...settings, sound: false, save: { ...settings.save, autoSave: false },
          models: {
            ...settings.models,
            providers: [],
            defaults: { ...settings.models.defaults, chat: "momo-test::qa-vision-model" },
          },
        },
      }));
      window.qa = {
        draft: () => useBoard.getState().nodes.find(node => node.id === nodeId)?.data.vectorRebuild,
        calls: [], replies: [],
      };
      createRoot(document.getElementById("root")).render(<ReactFlowProvider><VectorRebuildPanel /></ReactFlowProvider>);
      useUi.getState().setVectorRebuildNodeId(nodeId);
    `,
  },
  bundle: true, write: false, outfile: 'llm-svg-ui-qa.js', jsx: 'automatic', format: 'esm',
  loader: { '.md': 'text' },
  define: { 'import.meta.env': '{"DEV":true}', 'import.meta.hot': 'undefined' },
  plugins: [{
    name: 'semantic-chat-mock',
    setup(plugin) {
      plugin.onResolve({ filter: /dev\/mockPreferences$/ }, () => ({ path: 'preferences', namespace: 'semantic-chat-mock' }));
      plugin.onLoad({ filter: /^preferences$/, namespace: 'semantic-chat-mock' }, () => ({ contents: `
        export const getMockPreferences = () => ({ enabled: true });
        export const subscribeMockPreferences = () => () => {};
        export const getMockProviderCard = () => ({ id: 'momo-test', name: '离线测试', baseUrl: '', apiKey: '',
          models: { chat: { protocol: 'mock', models: ['qa-vision-model', 'qa-text-model'],
            visionOverrides: { 'qa-vision-model': true, 'qa-text-model': false } } } });
      ` }));
      plugin.onResolve({ filter: /services\/llm$/ }, args => args.importer.endsWith('llmSvg.ts')
        ? { path: 'chat', namespace: 'semantic-chat-mock' } : undefined);
      plugin.onLoad({ filter: /^chat$/, namespace: 'semantic-chat-mock' }, () => ({ contents: `
        export async function chatStream(card, messages, opts) {
          qa.calls.push({ model: card.model, text: messages.at(-1).text, disabledThinking: !!opts.disableThinking });
          const reply = qa.replies.shift();
          if (!reply) throw Error("测试模型收到意外请求");
          const text = typeof reply === "string" ? reply : '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' +
            reply.width + ' ' + reply.height + '"><rect width="' + reply.width + '" height="' + reply.height + '" fill="#0000ff"/></svg>';
          opts.onText?.(text.slice(0, 32), text.slice(0, 32));
          opts.onText?.(text.slice(32), text);
          return { text, reasoning: "", usage: { inTok: 100, outTok: 100 } };
        }
      ` }));
    },
  }],
});

async function selectedAfter(page, parent) {
  try {
    await page.waitForFunction(previous => {
      const draft = window.qa.draft();
      return draft?.selectedCandidateId && draft.selectedCandidateId !== previous && draft.execution !== 'running';
    }, parent, { timeout: 12_000 });
  } catch (error) {
    const status = await page.locator('[data-vr-footer-status]').textContent();
    throw new Error(`未生成新候选：${status}`, { cause: error });
  }
  return page.evaluate(() => {
    const draft = window.qa.draft();
    return draft.candidates.find(candidate => candidate.id === draft.selectedCandidateId);
  });
}

test('AI 语义精绘：设置、双轮生成、两种精修、局部回贴与窄窗主题', async () => {
  const browser = await chromium.launch({
    executablePath: process.env.MOMO_QA_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
    page.setDefaultTimeout(12_000);
    const pageErrors = [];
    const dialogs = [];
    page.on('pageerror', error => pageErrors.push(error.message));
    page.on('dialog', async dialog => { dialogs.push(dialog.message()); await dialog.dismiss(); });
    await page.route('**/*', route => {
      const url = route.request().url();
      if (url === `${origin}/`) return route.fulfill({ contentType: 'text/html', body: '<!doctype html><div id="root"></div>' });
      if (url === `${origin}/qa.js`) return route.fulfill({ contentType: 'text/javascript', body: bundle.outputFiles.find(file => file.path.endsWith('.js')).text });
      return route.abort();
    });
    await page.goto(`${origin}/`);
    await page.addStyleTag({ content: bundle.outputFiles.find(file => file.path.endsWith('.css')).text });
    await page.addScriptTag({ url: `${origin}/qa.js`, type: 'module' });

    const panel = page.getByRole('dialog', { name: '矢量重建' });
    const engines = panel.locator('[data-vr-engine]:visible');
    await engines.first().waitFor();
    assert.deepEqual(await engines.evaluateAll(items => items.map(item => item.dataset.vrEngine)),
      ['structured-redraw', 'smart-vector', 'fine-vector', 'unlimited-svg', 'llm-svg']);
    await panel.locator('[data-vr-engine="llm-svg"]').click();
    const round = number => panel.getByRole('button', { name: new RegExp(`^${number}\\s*轮`) });
    const thinking = panel.getByRole('switch', { name: /深度思考/ });
    assert.equal(await round(2).getAttribute('aria-pressed'), 'true');
    assert.equal(await thinking.getAttribute('aria-checked'), 'true');
    await panel.getByText('测试模型', { exact: false }).first().waitFor();
    assert.equal(await panel.locator('select').count(), 0, '不得使用原生 select');
    await panel.locator('[data-vr-llm-controls] .pop-trigger').first().click();
    await page.locator('.pop-item').first().waitFor();
    assert.equal(await page.locator('.pop-item').filter({ hasText: 'qa-text-model' }).count(), 0);
    await page.keyboard.press('Escape');
    await thinking.click();
    assert.equal(await thinking.getAttribute('aria-checked'), 'false');
    await thinking.click();
    assert.equal(await thinking.getAttribute('aria-checked'), 'true');
    for (const number of [1, 3, 2]) {
      await round(number).click();
      assert.equal(await round(number).getAttribute('aria-pressed'), 'true');
    }
    const brief = panel.locator('textarea:visible').first();
    for (const preset of ['去掉画面水印', '补全被遮挡/残缺部分', '拉正对称与几何边缘']) {
      await panel.getByRole('button', { name: preset, exact: true }).click();
      assert.ok((await brief.inputValue()).includes(preset));
    }
    await page.evaluate(replies => window.qa.replies.push(...replies), [wrong, red, green, red]);
    const start = panel.locator('[data-vr-run]');
    if (!(await start.isVisible())) await panel.locator('[data-vr-step="3"] > summary').click();
    await start.click();
    const first = await selectedAfter(page, null);
    assert.equal(first.engine, 'llm-svg');
    assert.equal(first.llmSvgReport.rounds.length, 2);
    assert.equal(first.llmSvgReport.rounds.filter(item => item.selected).length, 1);
    for (const label of [/第?\s*1\s*轮/, /第?\s*2\s*轮/, /边缘对齐|Edge IoU/, /色差|RMSE/, /图元/, /已采用/]) {
      await panel.getByText(label).filter({ visible: true }).first().waitFor();
    }
    const modify = panel.getByRole('button', { name: '按要求修改当前稿' });
    await panel.locator('textarea:visible').last().fill(instruction);
    await modify.click();
    const edited = await selectedAfter(page, first.id);
    assert.equal(edited.parentCandidateId, first.id);
    assert.match(edited.svg, /#00ff00/i);
    await panel.getByRole('button', { name: '对照原图再精修 1 轮' }).click();
    const refined = await selectedAfter(page, edited.id);
    assert.equal(refined.parentCandidateId, edited.id);
    assert.equal(refined.llmSvgReport.rounds.length, 1);
    assert.match(refined.svg, /#ff0000/i);
    const initialCalls = await page.evaluate(() => window.qa.calls);
    assert.equal(initialCalls.length, 4);
    assert.ok(initialCalls.every(call => call.model === 'qa-vision-model' && !call.disabledThinking));
    assert.ok(initialCalls[2].text.includes(instruction));
    assert.ok(!initialCalls[3].text.includes(instruction));

    await panel.getByRole('button', { name: '框选局部重描' }).click();
    const capture = panel.locator('[data-vr-capture]');
    await capture.scrollIntoViewIfNeeded();
    const frame = await capture.boundingBox();
    assert.ok(frame);
    await page.mouse.move(frame.x + frame.width * 24 / width, frame.y + frame.height * 20 / height);
    await page.mouse.down();
    await page.mouse.move(frame.x + frame.width * 44 / width, frame.y + frame.height * 40 / height, { steps: 5 });
    await page.mouse.up();
    const confirm = panel.getByRole('button', { name: '确认重描' });
    await confirm.waitFor();
    await confirm.locator('..').locator('.pop-trigger').click();
    await page.locator('.pop-item').filter({ hasText: 'AI 语义补画' }).click();
    await page.evaluate(() => window.qa.replies.push({ width: 36, height: 36 }, { width: 36, height: 36 }));
    await confirm.click();
    const patched = await selectedAfter(page, refined.id);
    assert.equal(patched.parentCandidateId, refined.id);
    assert.match(patched.svg, /<clipPath\b/);
    const local = await page.evaluate(async ({ before, after, width, height }) => {
      async function pixels(svg) {
        const image = new Image();
        image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
        await image.decode();
        const canvas = new OffscreenCanvas(width, height);
        const context = canvas.getContext('2d');
        context.drawImage(image, 0, 0, width, height);
        return context.getImageData(0, 0, width, height).data;
      }
      const [original, result] = await Promise.all([pixels(before), pixels(after)]);
      const center = (30 * width + 34) * 4;
      return {
        center: Array.from(result.slice(center, center + 4)),
        outside: original.every((value, index) => {
          const pixel = Math.floor(index / 4);
          const x = pixel % width;
          const y = Math.floor(pixel / width);
          return (x >= 24 && x < 44 && y >= 20 && y < 40) || value === result[index];
        }),
        calls: window.qa.calls.slice(4),
      };
    }, { before: refined.svg, after: patched.svg, width, height });
    assert.deepEqual(local.center, [0, 0, 255, 255]);
    assert.equal(local.outside, true, '裁剪框之外逐通道不变');
    assert.ok(local.calls.length >= 1 && local.calls.length <= 2);
    assert.match(local.calls[0].text, /局部补画选区/);

    await page.setViewportSize({ width: 800, height: 900 });
    for (const theme of ['light', 'dark', 'black']) {
      await page.evaluate(value => { document.documentElement.dataset.theme = value; }, theme);
      for (const step of [2, 3]) {
        const details = panel.locator(`[data-vr-step="${step}"]`);
        if (await details.getAttribute('open') === null) await details.locator('summary').first().click();
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        const overflow = await panel.evaluate(element => {
          const dialog = element.getBoundingClientRect();
          return Math.max(-dialog.left, dialog.right - innerWidth, element.scrollWidth - element.clientWidth,
            ...Array.from(element.querySelectorAll('.vr-controls, details[open][data-vr-step]'))
              .map(item => item.scrollWidth - item.clientWidth));
        });
        assert.ok(overflow <= 1, `${theme} 主题步骤 ${step} 横向溢出 ${overflow}px`);
      }
    }
    assert.deepEqual(dialogs, [], '测试模型不触发付费确认');
    assert.deepEqual(pageErrors, []);
  } finally {
    await browser.close();
  }
});
