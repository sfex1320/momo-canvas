import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';

const require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve('vite'))('esbuild');
const runtime = 'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/placeholder.js';

test('Wave 2B text proofing and production grouping', async () => {
  const bundle = await build({
    stdin: {
      resolveDir: process.cwd(),
      loader: 'tsx',
      contents: `
        import React, { useState } from 'react';
        import { createRoot } from 'react-dom/client';
        import { VectorTextPanel } from './src/modules/canvas/VectorTextPanel';
        import { VectorPartsGroupingPanel } from './src/modules/canvas/VectorPartsGroupingPanel';
        import { mergeProductionParts } from './src/core/vectorRebuild/svgGrouping';

        const source = { hash: 'a'.repeat(64), width: 200, height: 100 };
        const row = {
          id: 'one', rawText: 'HelloWorld', confirmedText: 'HelloWorld', confirmed: true,
          sourceBox: [10, 20, 80, 16], sourcePolygon: [[10,20],[90,20],[90,36],[10,36]],
          fontPostScriptName: 'LegacyFont', fontFamily: 'Legacy Font', fontSizePx: 14,
          lineHeightPx: 17, baselinePx: 12, letterSpacingPx: 0, color: '#111111',
          align: 'left', rotationDeg: 0, transform: [1,0,0,1,10,20], mode: 'editable',
        };
        const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect width="10" height="10" fill="#ff0000"/><rect x="50" width="10" height="10" fill="#0000ff"/></svg>';
        const events = window.events = {};
        function App() {
          const [mode, setMode] = useState('trace');
          const [draft, setDraft] = useState({ schemaVersion: 1, sourceHash: source.hash, width: 200, height: 100, rows: [row], ignored: [], selectedIds: ['one'] });
          const [busy, setBusy] = useState(false);
          const [active, setActive] = useState(null);
          const [parts, setParts] = useState([
            { id: 'red', name: '红色部件', role: 'logo', itemIndices: [0] },
            { id: 'blue', name: '蓝色部件', role: 'logo', itemIndices: [1] },
          ]);
          const [ids, setIds] = useState([]);
          const [color, setColor] = useState(null);
          const [width, setWidth] = useState(100);
          const [retrace, setRetrace] = useState(false);
          return <>
            <VectorTextPanel source={source} textMode={mode} textDraft={draft} disabled={busy} busy={busy}
              environment={{ ready: true, lamaReady: false, fonts: [{ family: 'Arial', postScriptName: 'ArialMT' }], message: 'Python ready' }}
              activeRowId={active} onSelectRow={id => { setActive(id); events.row = id; }}
              onModeChange={setMode} onRecognize={() => setBusy(true)} onCancelRecognize={() => setBusy(false)}
              canFastReapply onFastReapply={() => { events.fast = true; }}
              onDraftChange={(next, structure) => { setDraft(next); events.edit = { next, structure }; }} />
            <VectorPartsGroupingPanel svg={svg} width={200} height={100} parts={parts} holeCount={3}
              highlightColor={color} selectedPartIds={ids} exportWidthMm={width} disabled={false}
              onHighlightColor={setColor} onColorAction={(...args) => { events.color = args; }}
              onPartsChange={setParts} onSelectParts={setIds}
              onSplitPartBySpace={id => { events.split = id; }}
              onMergeSelectedParts={(name, role) => {
                const next = mergeProductionParts(parts, ids, name, role);
                setParts(next); setIds([]); events.merged = next;
              }}
              onCheckHoles={() => { events.holes = true; }}
              onExportWidthMmChange={mm => { setWidth(mm); events.width = mm; }}
              onStartLocalRetrace={() => setRetrace(true)} localRetraceActive={retrace} />
          </>;
        }
        createRoot(document.getElementById('root')).render(<App />);
      `,
    },
    bundle: true, write: false, jsx: 'automatic', loader: { '.css': 'empty' },
    define: { 'import.meta.env': '{}', 'import.meta.hot': 'undefined' },
  });
  const { chromium } = createRequire(runtime)('playwright');
  const browser = await chromium.launch({
    executablePath: process.env.MOMO_QA_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
  });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.setContent('<div id="root"></div>');
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    const button = (name) => page.getByRole('button', { name, exact: true });
    const event = (name) => page.evaluate(key => window.events[key], name);

    assert.equal(await page.getByLabel('校对文字 第 1 行').count(), 0);
    await button('换成可编辑文字（真字体）').click();
    assert.match(await button('本机字体 第 1 行').innerText(), /Legacy Font/);
    const text = page.getByLabel('校对文字 第 1 行');
    await text.fill('Hello World');
    assert.equal((await event('edit')).next.rows[0].confirmedText, 'Hello World');
    assert.equal((await event('edit')).structure, false);
    assert.equal(await event('row'), 'one');
    await button('本机字体 第 1 行').click();
    await page.getByText('Arial', { exact: true }).click();
    assert.equal((await event('edit')).next.rows[0].fontPostScriptName, 'ArialMT');
    await page.getByLabel('X 第 1 行（px）').fill('36');
    await page.getByLabel('Y 第 1 行（px）').fill('42');
    assert.deepEqual((await event('edit')).next.rows[0].transform.slice(4), [36, 42]);
    await button('还原 OCR 初值').click();
    assert.equal(await text.inputValue(), 'HelloWorld');
    assert.deepEqual((await event('edit')).next.rows[0].transform, [1, 0, 0, 1, 10, 20]);
    assert.equal((await event('edit')).structure, false);
    await page.getByLabel('替换文字 第 1 行').uncheck();
    assert.deepEqual((await event('edit')).next.selectedIds, []);
    assert.equal((await event('edit')).structure, true);
    await page.getByLabel('替换文字 第 1 行').check();
    await button('立即应用文字改动（不重跑描摹）').click();
    assert.equal(await event('fast'), true);
    await button('重新识别').click();
    await button('取消识别').click();
    await button('全部恢复轮廓（转曲）').click();
    assert.deepEqual((await event('edit')).next.selectedIds, []);
    assert.equal((await event('edit')).structure, true);

    await page.getByRole('tab', { name: '按颜色选取' }).click();
    const red = button('#ff0000 · 1 个对象');
    await red.click();
    assert.equal(await red.getAttribute('aria-pressed'), 'true');
    await page.getByLabel('批量改色 #ff0000').fill('#123456');
    assert.deepEqual(await event('color'), ['#ff0000', '#123456']);
    await button('去除此色 #ff0000').click();
    assert.deepEqual(await event('color'), ['#ff0000', 'remove']);
    await page.getByRole('tab', { name: '按制作件分组' }).click();
    const names = page.getByRole('tabpanel').getByRole('textbox');
    assert.equal(await names.first().inputValue(), '蓝色部件');
    await button('上移 红色部件').click();
    assert.equal(await names.first().inputValue(), '红色部件');
    await button('隐藏 蓝色部件').click();
    assert.equal(await button('显示 蓝色部件').count(), 1);
    await button('显示 蓝色部件').click();
    const blueRole = page.getByRole('group', { name: '角色 蓝色部件' }).getByRole('button', { name: '装饰件' });
    await blueRole.click();
    assert.equal(await blueRole.getAttribute('aria-pressed'), 'true');
    await button('按空间拆件 蓝色部件').click();
    assert.equal(await event('split'), 'blue');
    await page.getByLabel('选择 蓝色部件').check();
    await page.getByLabel('选择 红色部件').check();
    await page.getByLabel('合并名称').fill('双色标志');
    await page.getByLabel('合并角色').selectOption('logo');
    await button('确认合并').click();
    assert.deepEqual((await event('merged')).map(({ name, role, itemIndices }) => ({ name, role, itemIndices })), [
      { name: '双色标志', role: 'logo', itemIndices: [0, 1] },
    ]);

    await button('孔洞透底检查').click();
    assert.equal(await event('holes'), true);
    assert.equal(await page.getByText('复合路径孔洞 3 处').count(), 1);
    await page.getByLabel('宽（mm）').fill('250');
    assert.equal(await event('width'), 250);
    assert.equal(await page.getByLabel('高（mm）').innerText(), '125 mm');
    await button('框选局部重描').click();
    assert.equal(await button('框选局部重描').getAttribute('aria-pressed'), 'true');
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
