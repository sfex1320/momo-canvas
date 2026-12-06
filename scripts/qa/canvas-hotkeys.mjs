import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import { runScopeQA } from './canvas-hotkeys-scopes.mjs';
const require = createRequire(import.meta.url);
const { chromium } = require('C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const dir = process.env.MOMO_QA_EVIDENCE??process.env.STRUCTURED_HOTKEYS_EVIDENCE??'work/build-cache/qa/canvas-hotkeys';
await mkdir(dir, { recursive: true });
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1500, height: 950 } });
const results = [], errors = [];
page.setDefaultTimeout(7000);
page.on('pageerror', e => errors.push(e.message));
const check = async (name, fn) => {
  if (process.env.MOMO_QA_FILTER && !name.includes(process.env.MOMO_QA_FILTER)) return;
  try { await fn(); results.push({ name, ok: true }); console.log(`通过：${name}`); }
  catch (e) { results.push({ name, ok: false, error: e.message }); console.error(`失败：${name}：${e.message}`); await page.screenshot({ path: `${dir}/failure-${results.length}.png` }); }
};
try {
  await page.goto(`${process.env.MOMO_QA_URL || `http://[::1]:${process.env.MOMO_QA_PORT ?? 1430}`}/scripts/qa/canvas-hotkeys.html`, { timeout: 120000 });
  await page.waitForFunction(() => window.__momo?.useBoard.getState().loaded && window.canvasHotkeysQA);
  await page.evaluate(async () => {
    const { useSettings } = await import('/src/core/stores/settingsStore.ts');
    const { DEFAULT_HOTKEYS } = await import('/src/core/types.ts');
    useSettings.getState().update('hotkeys', DEFAULT_HOTKEYS);
    Object.assign(window.__momo, { useSettings });
    window.__momo.useBoard.getState().newBoard();
  });
  await page.locator('.react-flow__pane').waitFor();
  await check('干净画布删除与撤销', async () => {
    const id = await page.evaluate(() => window.__momo.useBoard.getState().addNode('note', { x: 100, y: 100 }, { text: '快捷键验收' }));
    await page.keyboard.press('Delete');
    await page.waitForFunction(id => !window.__momo.useBoard.getState().nodes.some(n => n.id === id), id);
    await page.keyboard.press('Control+z');
    assert.ok(await page.evaluate(id => window.__momo.useBoard.getState().nodes.some(n => n.id === id), id));
  });
  await check('输入后点击画布立即恢复快捷键', async () => {
    await page.evaluate(() => window.__momo.useBoard.getState().addNode('note', { x: 200, y: 100 }, { text: '输入内容' }));
    const input = page.locator('.react-flow__node textarea').first();
    await input.fill('焦点留在输入框');
    await page.locator('.react-flow__pane').click({ position: { x: 1000, y: 650 } });
    const active = await page.evaluate(() => ({ tag: document.activeElement.tagName, cls: document.activeElement.className }));
    await writeFile(`${dir}/focus-after.json`, JSON.stringify(active, null, 2));
    const before = await page.evaluate(() => window.__momo.useBoard.getState().nodes.length);
    await page.keyboard.press('4');
    assert.equal(await page.evaluate(() => window.__momo.useBoard.getState().nodes.length), before + 1, JSON.stringify(active));
  });
  await check('助手输入后点击节点立即恢复快捷键', async () => {
    await page.evaluate(() => { document.activeElement?.blur(); window.__momo.useUi.getState().setAgentOpen(true); });
    const input = page.locator('.agent-panel textarea').first();
    await input.fill('尚未发送的测试文字');
    await page.locator('.note-head').first().click({ position: { x: 70, y: 10 } });
    const active = await page.evaluate(() => document.activeElement.tagName);
    const before = await page.evaluate(() => window.__momo.useBoard.getState().nodes.length);
    await page.keyboard.press('4');
    assert.equal(await page.evaluate(() => window.__momo.useBoard.getState().nodes.length), before + 1, active);
    await page.evaluate(() => window.__momo.useUi.getState().setAgentOpen(false));
  });
  await check('移动画布拖动后释放文本焦点', async () => {
    await page.evaluate(() => { window.__momo.useUi.getState().setAgentOpen(true); window.__momo.useUi.setState({ tool: 'move' }); });
    await page.locator('.agent-panel textarea').first().fill('测试拖动焦点');
    assert.ok(await page.evaluate(() => document.elementFromPoint(250, 700)?.classList.contains('react-flow__pane')), '拖动必须落在画布空白');
    await page.mouse.move(250, 700); await page.mouse.down(); await page.mouse.move(290, 740); await page.mouse.up();
    const active = await page.evaluate(() => document.activeElement.tagName);
    const before = await page.evaluate(() => window.__momo.useBoard.getState().nodes.length);
    await page.keyboard.press('4');
    assert.equal(await page.evaluate(() => window.__momo.useBoard.getState().nodes.length), before + 1, active);
  });
  await page.evaluate(() => { document.activeElement?.blur(); window.__momo.useUi.getState().setAgentOpen(false); });
  await check('切换画布后保留原画布撤销历史', async () => {
    const { id, boardId } = await page.evaluate(() => { const b = window.__momo.useBoard; b.getState().newBoard(); const id = b.getState().addNode('note', { x: 100, y: 100 }); b.getState().snapshot(true); b.getState().removeNode(id); return { id, boardId: b.getState().activeId }; });
    await page.evaluate(boardId => { const b = window.__momo.useBoard.getState(); b.newBoard(); b.switchBoard(boardId); b.undo(); }, boardId);
    assert.ok(await page.evaluate(id => window.__momo.useBoard.getState().nodes.some(n => n.id === id), id));
  });
  await check('画布历史按最近访问淘汰', async () => {
    const result = await page.evaluate(() => {
      const b = window.__momo.useBoard; const ids = [];
      for (let i = 0; i < 8; i++) { b.getState().newBoard(); ids.push(b.getState().activeId); b.getState().addNode('note', { x: 0, y: 0 }); }
      b.getState().switchBoard(ids[0]);
      b.getState().newBoard(); b.getState().addNode('note', { x: 0, y: 0 });
      b.getState().switchBoard(ids[1]); const evicted = b.getState().canUndo;
      b.getState().switchBoard(ids[0]); return { evicted, retained: b.getState().canUndo };
    });
    assert.deepEqual(result, { evicted: false, retained: true });
  });
  await check('已删除节点的迟到结果不写入活动画布旧记录', async () => {
    const result = await page.evaluate(() => {
      const b = window.__momo.useBoard; b.getState().newBoard(); const boardId = b.getState().activeId;
      const id = b.getState().addNode('imageGen', { x: 100, y: 100 });
      b.getState().newBoard(); b.getState().switchBoard(boardId);
      b.getState().removeNode(id); b.getState().updateData(id, { results: ['迟到结果'], status: 'done' }, { result: true });
      return b.getState().boards[boardId].nodes.some(n => n.id === id && n.data.results?.includes('迟到结果'));
    });
    assert.equal(result, false);
  });
  await check('撤销删除运行节点后不永久 running', async () => {
    const status = await page.evaluate(() => { const b = window.__momo.useBoard.getState(); b.newBoard(); const id = b.addNode('imageGen', { x: 100, y: 100 }, { status: 'running' }); b.snapshot(true); b.removeNode(id); b.undo(); return window.__momo.useBoard.getState().nodes.find(n => n.id === id)?.data.status; });
    assert.notEqual(status, 'running');
  });
  const imageId = await page.evaluate(() => {
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = 128;
    canvas.getContext('2d').fillRect(20, 20, 88, 88);
    const b = window.__momo.useBoard.getState(); b.newBoard();
    const id = b.addNode('image', { x: 100, y: 100 }, { src: canvas.toDataURL(), status: 'done', name: '测试图片' });
    window.canvasHotkeysQA.imageId = id;
    return id;
  });
  const panelCases = [
    ['设置', () => page.evaluate(() => window.__momo.useUi.getState().openSettings()), '.modal-mask', '.modal-mask [aria-label="关闭"]', true],
    ['资产库', () => page.evaluate(() => window.__momo.useAssets.getState().setOpen(true)), '.assetlib-mask', '[aria-label="关闭资产库"]', true],
    ['生成记录', () => page.evaluate(() => window.__momo.useUi.getState().setGalleryOpen(true)), '.gallery-dock', '.gallery-dock [title="关闭"]', false],
    ['创作助手', () => page.evaluate(() => window.__momo.useUi.getState().setAgentOpen(true)), '.agent-panel', null, false],
    ['矢量重建', () => page.evaluate(id => window.__momo.useUi.getState().setVectorRebuildNodeId(id), imageId), '.vr-dialog', '[aria-label="关闭矢量重建"]', true],
    ['元素快速拆件', () => page.evaluate(id => window.__momo.useUi.getState().setLayerEditorNodeId(id), imageId), '.qe-dialog', '[aria-label="关闭拆件重绘"]', true],
    ['海报精修', async () => { await page.evaluate(id => window.__momo.useUi.getState().setLayerEditorNodeId(id), imageId); await page.locator('.qe-dialog').getByRole('button', { name: /海报精修/ }).click(); }, '.poster-dialog', '[aria-label="关闭海报编辑"]', true],
    ['灯箱', () => page.evaluate(id => { const b = window.__momo.useBoard.getState(); window.__momo.useUi.getState().setLightbox(b.nodes.find(n => n.id === id).data.src); }, imageId), '.lightbox', null, true],
    ['搜索', async () => { await page.evaluate(() => window.__momo.useUi.getState().setSearchOpen(true)); await page.locator('.palette-wrap input').focus(); }, '.palette-wrap', null, true],
    ['Spotlight', async () => { await page.evaluate(() => window.__momo.useUi.getState().setSpotlightOpen(true)); await page.locator('.palette-wrap input').focus(); }, '.palette-wrap', null, true],
    ['模板管理', () => page.evaluate(() => window.__momo.useUi.getState().setTemplateMgr(true)), '.modal-mask', '.modal-mask [aria-label="关闭"]', true],
    ['同步中心', () => page.evaluate(() => window.__momo.useUi.getState().setComfySyncOpen(true)), '.cfs-panel', '.cfs-panel [title="关闭"]', true],
    ['报错中心', () => page.evaluate(() => window.__momo.useUi.getState().setErrlogOpen(true)), '.err-pop:not(.rl-pop)', '.err-center > button[title^="报错中心"]', true],
    ['ErrorNotice 对话框', () => page.evaluate(() => window.canvasHotkeysQA.setMode('error')), '.error-dialog', '.error-dialog button', true],
    ['PopLayer', async () => { await page.evaluate(() => window.canvasHotkeysQA.setMode('pop')); await page.locator('#qa-fixtures .pop-trigger').click(); }, '.pop-layer', null, true],
    ['右键菜单', () => page.locator('.react-flow__pane').click({ button: 'right', position: { x: 300, y: 600 } }), '.cm-root', null, true],
  ];
  const resetPanels = () => page.evaluate(() => {
    const u = window.__momo.useUi.getState(); u.closeSettings(); u.setGalleryOpen(false); u.setAgentOpen(false); u.setTemplateMgr(false); u.setComfySyncOpen(false); u.setLayerEditorNodeId(null); u.setVectorRebuildNodeId(null); u.setLightbox(null); u.setSearchOpen(false); u.setSpotlightOpen(false); u.setErrlogOpen(false); u.setRunLogOpen(false); u.closeMediaEdit(); window.__momo.useAssets.getState().setOpen(false); window.canvasHotkeysQA.setMode(''); document.activeElement?.blur();
  });
  await check('扩图通过编辑触发钮关闭后清理阻塞状态', async () => {
    await resetPanels();
    try {
      await page.evaluate(id => { const b = window.__momo.useBoard; b.setState({ nodes: b.getState().nodes.map(n => ({ ...n, selected: n.id === id })) }); }, imageId);
      await page.keyboard.press('f'); await page.waitForTimeout(350);
      const node = page.locator(`.react-flow__node[data-id="${imageId}"]`);
      await node.hover(); const trigger = node.getByRole('button', { name: /^编辑/ }).first();
      await trigger.click(); await page.locator('.pop-layer').getByText('扩图', { exact: true }).click();
      assert.equal(await page.evaluate(() => window.__momo.useUi.getState().mediaEdit?.mode), 'outpaint');
      await page.locator('.ne-outpaint').waitFor({ state: 'visible' });
      await page.screenshot({ path: `${dir}/outpaint-open.png` });
      await trigger.click(); await page.locator('.pop-layer').waitFor({ state: 'hidden' });
      assert.equal(await page.evaluate(() => window.__momo.useUi.getState().mediaEdit), null, '扩图浮层已关闭，不应留下不可见的 mediaEdit');
      const count = await page.evaluate(() => window.__momo.useBoard.getState().nodes.length);
      await page.keyboard.press('4'); assert.equal(await page.evaluate(() => window.__momo.useBoard.getState().nodes.length), count + 1);
    } finally { await resetPanels(); }
  });
  await check('切画布退出原节点编辑状态', async () => {
    await resetPanels();
    try {
      await page.evaluate(id => { window.canvasHotkeysQA.imageBoardId = window.__momo.useBoard.getState().activeId; window.__momo.useUi.getState().openMediaEdit(id, 'crop'); window.__momo.useBoard.getState().newBoard(); }, imageId);
      assert.equal(await page.evaluate(() => window.__momo.useUi.getState().mediaEdit), null);
      await page.keyboard.press('4'); assert.equal(await page.evaluate(() => window.__momo.useBoard.getState().nodes.length), 1);
    } finally { await resetPanels(); await page.evaluate(() => window.__momo.useBoard.getState().switchBoard(window.canvasHotkeysQA.imageBoardId)); }
  });
  for (let round = 1; round <= 3; round++) for (const [name, open, selector, closeSelector, blocking] of panelCases) {
    await check(`${round}/3 ${name} 打开让位、关闭后删除/撤销`, async () => {
      await resetPanels();
      const id = await page.evaluate(() => window.__momo.useBoard.getState().addNode('note', { x: 500, y: 250 }, { text: '待删除' }));
      try {
        await open(); await page.locator(selector).first().waitFor({ state: 'visible' });
        if (blocking) {
          await page.keyboard.press('Delete');
          assert.ok(await page.evaluate(id => window.__momo.useBoard.getState().nodes.some(n => n.id === id), id), '弹层打开时不能删除画布节点');
        }
        if (closeSelector) await page.locator(closeSelector).first().click();
        else if (name === '创作助手') await page.evaluate(() => window.__momo.useUi.getState().setAgentOpen(false));
        else await page.keyboard.press('Escape');
        await page.locator(selector).first().waitFor({ state: 'hidden' });
        if (name === 'PopLayer') await page.evaluate(() => window.canvasHotkeysQA.setMode(''));
        await page.evaluate(id => { const b = window.__momo.useBoard; b.setState({ nodes: b.getState().nodes.map(n => ({ ...n, selected: n.id === id })) }); }, id);
        // 真实点击空白交还焦点，再选节点（不靠测试主动 blur）。
        await page.locator('.react-flow__pane').click({ position: { x: 250, y: 650 } });
        await page.evaluate(id => { const b = window.__momo.useBoard; b.setState({ nodes: b.getState().nodes.map(n => ({ ...n, selected: n.id === id })) }); }, id);
        await page.keyboard.press('Delete');
        assert.ok(await page.evaluate(id => !window.__momo.useBoard.getState().nodes.some(n => n.id === id), id));
        await page.keyboard.press('Control+z');
        assert.ok(await page.evaluate(id => window.__momo.useBoard.getState().nodes.some(n => n.id === id), id));
      } finally { await resetPanels(); await page.keyboard.press('Escape'); }
    });
  }
  await check('图片编辑菜单（真实 PopLayer）打开/退出', async () => {
    await resetPanels();
    await page.evaluate(id => { const b = window.__momo.useBoard; b.setState({ nodes: b.getState().nodes.map(n => ({ ...n, selected: n.id === id })) }); }, imageId);
    const node = page.locator(`.react-flow__node[data-id="${imageId}"]`);
    await node.hover();
    await node.getByRole('button', { name: /^编辑/ }).first().click();
    await page.locator('.pop-layer').waitFor();
    await page.keyboard.press('Delete');
    assert.ok(await page.evaluate(id => window.__momo.useBoard.getState().nodes.some(n => n.id === id), imageId));
    await page.keyboard.press('Escape'); await page.locator('.pop-layer').waitFor({ state: 'hidden' });
  });
  for (const mode of ['inpaint', 'mark', 'gridsplit', 'crop', 'outpaint']) await check(`mediaEdit ${mode} 输入撤销让位与退出恢复`, async () => {
    await resetPanels();
    try {
      if (mode === 'outpaint') {
        const node = page.locator(`.react-flow__node[data-id="${imageId}"]`); await node.hover(); await node.getByRole('button', { name: /^编辑/ }).first().click(); await page.locator('.pop-layer').getByText('扩图', { exact: true }).click();
      } else await page.evaluate(({ id, mode }) => window.__momo.useUi.getState().openMediaEdit(id, mode), { id: imageId, mode });
      await page.evaluate(() => window.canvasHotkeysQA.setMode('text'));
      const input = page.getByLabel('QA 多行输入框');
      await input.fill('文本自己的撤销'); await input.press('End'); await input.press('Backspace');
      const tick = await page.evaluate(() => window.__momo.useUi.getState().mediaEdit.undoTick);
      await input.press('Control+z');
      assert.equal(await page.evaluate(() => window.__momo.useUi.getState().mediaEdit.undoTick), tick, '文本 Ctrl+Z 不能修改蒙版历史');
      await page.evaluate(id => { const b = window.__momo.useBoard; b.setState({ nodes: b.getState().nodes.map(n => ({ ...n, selected: n.id === id })) }); }, imageId);
      await input.press('Delete');
      assert.ok(await page.evaluate(id => window.__momo.useBoard.getState().nodes.some(n => n.id === id), imageId));
      await page.evaluate(() => window.canvasHotkeysQA.setMode(''));
      // outpaint 的退出按钮在生成栏，其余模式由 EditSurface 捕获 Escape。
      if (mode === 'outpaint') { await page.keyboard.press('Escape'); await page.locator('.pop-layer').waitFor({ state: 'hidden' }); }
      else await page.keyboard.press('Escape');
      assert.equal(await page.evaluate(() => window.__momo.useUi.getState().mediaEdit), null);
    } finally { await resetPanels(); }
  });
  const seed = async (kind = 'single') => page.evaluate(kind => {
    const b = window.__momo.useBoard; b.getState().newBoard();
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = 128; canvas.getContext('2d').fillRect(10, 10, 100, 100); const png = canvas.toDataURL();
    const payload = { status: 'done', prompt: '完整参数', modelId: 'qa::image', results: [png], picked: 0, history: [{ results: [png], params: { seed: 42 } }], referenceImages: [png], rev: 7 };
    const nodes = [{ id: 'a', type: 'imageGen', position: { x: 100, y: 100 }, data: payload, selected: true }, { id: 'b', type: 'imageGen', position: { x: 500, y: 100 }, data: { ...payload, prompt: '未删节点' }, selected: kind === 'multi' }];
    if (kind === 'group' || kind === 'member') {
      nodes.unshift({ id: 'g', type: 'group', position: { x: 40, y: 50 }, data: { name: '组', status: 'idle' }, selected: kind === 'group', style: { width: 800, height: 400 } });
      nodes.find(n => n.id === 'a').parentId = 'g'; nodes.find(n => n.id === 'a').extent = 'parent';
      nodes.find(n => n.id === 'a').selected = kind === 'member';
    }
    const edges = [{ id: 'ab', source: 'a', target: 'b', sourceHandle: 'out', targetHandle: 'in', selected: kind === 'edge' }];
    if (kind === 'edge') nodes.forEach(n => { n.selected = false; });
    const state = b.getState(); b.setState({ nodes, edges, boards: { ...state.boards, [state.activeId]: { ...state.boards[state.activeId], nodes, edges } } });
    window.__momo.useUi.getState().setGenPanelSuppressed(true); document.activeElement?.blur();
  }, kind);
  const shape = () => page.evaluate(() => {
    const b = window.__momo.useBoard.getState();
    return JSON.parse(JSON.stringify({ nodes: b.nodes.map(n => ({ id: n.id, type: n.type, position: n.position, parentId: n.parentId, extent: n.extent, data: n.data })), edges: b.edges.map(e => ({ id: e.id, source: e.source, target: e.target, sourceHandle: e.sourceHandle, targetHandle: e.targetHandle })) }));
  });
  for (const kind of ['single', 'multi', 'edge', 'member', 'group']) await check(`删除/撤销完整矩阵：${kind}，一条历史、两种重做`, async () => {
    await seed(kind); const before = await shape();
    await page.keyboard.press('Delete');
    const deleted = await shape(); assert.notDeepEqual(deleted, before);
    if (kind === 'group') { assert.equal(deleted.nodes.find(n => n.id === 'a').parentId, undefined); assert.deepEqual(deleted.nodes.find(n => n.id === 'a').position, { x: 140, y: 150 }); assert.equal(deleted.edges.length, 1); }
    await page.keyboard.press('Control+z'); assert.deepEqual(await shape(), before);
    assert.equal(await page.evaluate(() => window.__momo.useBoard.getState().canUndo), false, '本次删除恰好一条历史');
    await page.keyboard.press('Control+y'); assert.deepEqual(await shape(), deleted);
    await page.keyboard.press('Control+z'); await page.keyboard.press('Control+Shift+z'); assert.deepEqual(await shape(), deleted);
  });
  await check('连续两次快速删除是两条历史', async () => {
    await seed();
    await page.keyboard.press('Delete');
    await page.evaluate(() => { const b = window.__momo.useBoard; b.setState({ nodes: b.getState().nodes.map(n => ({ ...n, selected: true })) }); });
    await page.keyboard.press('Delete');
    assert.equal((await shape()).nodes.length, 0);
    await page.keyboard.press('Control+z'); assert.deepEqual((await shape()).nodes.map(n => n.id), ['b']);
    await page.keyboard.press('Control+z'); assert.equal((await shape()).nodes.length, 2);
  });
  await check('删除后立即添加仍保持独立撤销边界', async () => {
    await seed();
    const snapshots = await page.evaluate(() => {
      const b = window.__momo.useBoard.getState(); b.removeNode('a'); b.addNode('note', { x: 0, y: 0 });
      b.undo(); const first = window.__momo.useBoard.getState().nodes.map(n => n.id); b.undo();
      return [first, window.__momo.useBoard.getState().nodes.map(n => n.id)];
    });
    assert.deepEqual(snapshots, [['b'], ['a', 'b']]);
  });
  for (const entry of ['右键批量', '节点工具条', '左侧清空']) await check(`删除入口共用事务：${entry}`, async () => {
    await seed(entry === '右键批量' ? 'multi' : 'single'); const before = await shape();
    await page.keyboard.press('f'); await page.waitForTimeout(350);
    const node = page.locator('.react-flow__node[data-id="a"]');
    if (entry === '右键批量') { await node.click({ button: 'right' }); await page.locator('.cm-root').getByRole('button', { name: /删除 2 个/ }).click(); }
    if (entry === '节点工具条') { await node.hover(); await node.locator('button[title^="删除"]').click(); }
    if (entry === '左侧清空') { await page.getByTitle('一键清空画布：移除全部节点与连线（需点两次确认，可撤销）').click(); await page.getByTitle(/^再点一次确认清空整个画布/).click(); }
    assert.notDeepEqual(await shape(), before);
    await page.keyboard.press('Control+z'); assert.deepEqual(await shape(), before);
    assert.equal(await page.evaluate(() => window.__momo.useBoard.getState().canUndo), false);
  });
  for (const label of ['QA 输入框', 'QA 多行输入框', 'QA 可编辑文字']) await check(`文本语义：${label} Delete/Backspace/Ctrl+Z/C/V/A`, async () => {
    await seed(); const before = await shape();
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.evaluate(() => window.canvasHotkeysQA.setMode('text'));
    const input = page.getByLabel(label); await input.focus();
    const value = () => input.evaluate(el => 'value' in el ? el.value : el.textContent);
    await input.press('Control+a'); await page.keyboard.type('abc'); assert.equal(await value(), 'abc');
    await input.press('Backspace'); assert.equal(await value(), 'ab');
    await input.press('Control+z'); assert.notEqual(await value(), 'ab', 'Ctrl+Z 必须执行文本撤销');
    await page.evaluate(() => navigator.clipboard.writeText('隔离粘贴验收'));
    await input.press('Control+a'); await input.press('Control+v'); assert.equal(await value(), '隔离粘贴验收');
    await input.press('Control+a'); await input.press('Control+c'); assert.equal(await page.evaluate(() => navigator.clipboard.readText()), '隔离粘贴验收');
    await input.press('Delete'); assert.equal(await value(), '');
    assert.deepEqual(await shape(), before);
    await page.evaluate(() => window.canvasHotkeysQA.setMode(''));
    await page.locator('.react-flow__pane').click({ position: { x: 250, y: 650 } });
    const count = (await shape()).nodes.length; await page.keyboard.press('4'); assert.equal((await shape()).nodes.length, count + 1);
  });
  await check('隐藏 dialog 不阻塞，可见 dialog 仍让位', async () => {
    await seed();
    await page.evaluate(() => { const d = document.createElement('div'); d.id = 'hidden-dialog-qa'; d.setAttribute('role', 'dialog'); d.hidden = true; document.body.append(d); });
    await page.keyboard.press('Delete'); assert.equal((await shape()).nodes.length, 1);
    await page.evaluate(() => document.getElementById('hidden-dialog-qa').remove());
  });
  const pressAction = async action => {
    const combo = await page.evaluate(action => window.canvasHotkeysQA.useSettings.getState().settings.hotkeys[action], action);
    const names = { ctrl: 'Control', shift: 'Shift', alt: 'Alt', space: 'Space', enter: 'Enter', tab: 'Tab', delete: 'Delete', arrowleft: 'ArrowLeft', arrowright: 'ArrowRight' };
    await page.keyboard.press(combo.split('+').map(x => names[x.toLowerCase()] || x).join('+'));
  };
  const catalog = await page.evaluate(() => window.canvasHotkeysQA.NODE_CATALOG.map(({ kind, hotkey }) => ({ kind, hotkey })));
  for (const { kind, hotkey } of catalog) await check(`快捷键 ${hotkey} 添加 ${kind} 仅一次`, async () => {
    await resetPanels(); await page.evaluate(() => window.__momo.useBoard.getState().newBoard());
    const combo = await page.evaluate(action => window.canvasHotkeysQA.DEFAULT_HOTKEYS[action], hotkey);
    if (!combo) await page.evaluate(action => { const s = window.canvasHotkeysQA.useSettings.getState(); s.update('hotkeys', { ...s.settings.hotkeys, [action]: 'ctrl+alt+q' }); }, hotkey);
    await pressAction(hotkey);
    assert.deepEqual(await page.evaluate(() => window.__momo.useBoard.getState().nodes.map(n => n.type)), [kind]);
    await page.evaluate(() => { const s = window.canvasHotkeysQA.useSettings.getState(); s.update('hotkeys', window.canvasHotkeysQA.DEFAULT_HOTKEYS); });
  });
  const panelActions = { assets: ['assets', 'open'], gallery: ['ui', 'galleryOpen'], agent: ['ui', 'agentOpen'], settings: ['ui', 'settingsOpen'], modelSettings: ['ui', 'settingsOpen'], errCenter: ['ui', 'errlogOpen'], runLog: ['ui', 'runLogOpen'], search: ['ui', 'searchOpen'], spotlight: ['ui', 'spotlightOpen'], comfySync: ['ui', 'comfySyncOpen'], templateManager: ['ui', 'templateMgrOpen'], skillManager: ['ui', 'skillMgrOpen'], director: ['ui', 'directorOpen'] };
  for (const [action, [store, property]] of Object.entries(panelActions)) await check(`快捷键 ${action} 正确打开面板`, async () => {
    await resetPanels(); await pressAction(action);
    assert.equal(await page.evaluate(({ store, property }) => (store === 'assets' ? window.__momo.useAssets : window.__momo.useUi).getState()[property], { store, property }), true);
    await page.evaluate(() => { window.__momo.useUi.getState().setSkillMgrOpen(false); window.__momo.useUi.getState().setDirectorOpen(false); });
    await resetPanels();
  });
  for (const action of ['assets', 'gallery', 'agent', 'errCenter', 'runLog']) await check(`开关面板 ${action} 同键关闭`, async () => {
    await seed();
    try {
    const [store, property] = panelActions[action];
    const isOpen = () => page.evaluate(({ store, property }) => (store === 'assets' ? window.__momo.useAssets : window.__momo.useUi).getState()[property], { store, property });
    await pressAction(action); assert.equal(await isOpen(), true);
    if (['assets', 'errCenter', 'runLog'].includes(action)) {
      const before = await shape(); await page.keyboard.press('Delete'); await page.keyboard.press('Control+z'); assert.deepEqual(await shape(), before);
    }
    await pressAction(action); assert.equal(await isOpen(), false);
    } finally { await resetPanels(); }
  });
  await check('开关面板遇到其他弹层时不关闭', async () => {
    await resetPanels();
    try {
      await pressAction('errCenter');
      await page.evaluate(() => { const d = document.createElement('div'); d.id = 'toggle-dialog-qa'; d.setAttribute('role', 'dialog'); d.style.cssText = 'position:fixed;width:10px;height:10px'; document.body.append(d); });
      await pressAction('errCenter');
      assert.equal(await page.evaluate(() => window.__momo.useUi.getState().errlogOpen), true);
    } finally { await page.evaluate(() => document.getElementById('toggle-dialog-qa')?.remove()); await resetPanels(); }
  });
  for (const [action, property] of [['moveTool', 'tool'], ['popLock', 'popLock'], ['zen', 'zen']]) await check(`快捷键 ${action} 切换恰好一次`, async () => {
    await resetPanels(); const before = await page.evaluate(p => window.__momo.useUi.getState()[p], property);
    await pressAction(action); assert.notEqual(await page.evaluate(p => window.__momo.useUi.getState()[p], property), before);
    await pressAction(action); assert.equal(await page.evaluate(p => window.__momo.useUi.getState()[p], property), before);
  });
  await check('快捷键 duplicate/ignore/group/align/theme/newBoard/sendToAgent', async () => {
    await seed(); await pressAction('duplicate'); assert.equal((await shape()).nodes.length, 3);
    await pressAction('ignore'); assert.equal((await shape()).nodes.filter(n => n.data.ignored).length, 1);
    await page.evaluate(() => { const b = window.__momo.useBoard; b.setState({ nodes: b.getState().nodes.map(n => ({ ...n, selected: !n.parentId })) }); });
    await pressAction('group'); assert.equal((await shape()).nodes.filter(n => n.type === 'group').length, 1);
    await pressAction('align');
    const theme = await page.evaluate(() => window.canvasHotkeysQA.useSettings.getState().settings.theme); await pressAction('theme'); assert.notEqual(await page.evaluate(() => window.canvasHotkeysQA.useSettings.getState().settings.theme), theme);
    await page.evaluate(() => window.canvasHotkeysQA.useAgent.setState({ attachments: [], mediaAttachments: [] }));
    await pressAction('sendToAgent'); assert.ok(await page.evaluate(() => window.canvasHotkeysQA.useAgent.getState().attachments.length > 0));
    await resetPanels(); const id = await page.evaluate(() => window.__momo.useBoard.getState().activeId); await pressAction('newBoard'); assert.notEqual(await page.evaluate(() => window.__momo.useBoard.getState().activeId), id);
  });
  await check('快捷键 fitView/zoomIn/zoomOut 实际改变视口', async () => {
    await seed(); await pressAction('fitView'); await page.waitForTimeout(350);
    const read = () => page.locator('.zoom-pct').textContent(); const initial = await read();
    await pressAction('zoomIn'); await page.waitForTimeout(180); assert.notEqual(await read(), initial);
    const zoomed = await read(); await pressAction('zoomOut'); await page.waitForTimeout(180); assert.notEqual(await read(), zoomed);
  });
  for (const action of ['runSelected', 'runAll']) await check(`快捷键 ${action} 执行真实文本 runner（隔离 HTTP），仅一次`, async () => {
    await resetPanels();
    let requests = 0;
    await page.route('**/qa-hotkeys-api/**', route => { requests++; return route.fulfill({ status: 200, contentType: 'text/event-stream', body: 'data: {"choices":[{"delta":{"content":"运行快捷键验收"}}]}\n\ndata: [DONE]\n\n' }); });
    try {
      await page.evaluate(() => { const b = window.__momo.useBoard; b.getState().newBoard(); window.canvasHotkeysQA.useSettings.getState().upsertProvider({ id: 'hotkeys-qa', name: '本机隔离 QA', baseUrl: `${location.origin}/qa-hotkeys-api/v1`, apiKey: '', models: { chat: { protocol: 'openai', models: ['qa-text'] } } }); const nodes = [{ id: 'p', type: 'prompt', position: { x: 0, y: 0 }, data: { text: '只输出验收文字', status: 'done' } }, { id: 'c', type: 'llmText', position: { x: 400, y: 0 }, selected: true, data: { status: 'idle', op: 'custom', custom: '输出文字', modelId: 'hotkeys-qa::qa-text' } }]; b.setState({ nodes, edges: [{ id: 'pc', source: 'p', target: 'c', sourceHandle: 'out', targetHandle: 'in' }] }); document.activeElement?.blur(); });
      await pressAction(action); await page.waitForFunction(() => window.__momo.useBoard.getState().nodes.find(n => n.id === 'c')?.data.status === 'done');
      assert.equal((await shape()).nodes.find(n => n.id === 'c').data.result, '运行快捷键验收'); assert.equal(requests, 1);
    } finally { await page.unroute('**/qa-hotkeys-api/**'); }
  });
  await check('Backspace 仅在显式改绑后删除；title 跟随绑定，解绑无旁路', async () => {
    await seed(); await page.keyboard.press('Backspace'); assert.equal((await shape()).nodes.length, 2);
    await page.evaluate(() => { const s = window.canvasHotkeysQA.useSettings.getState(); s.update('hotkeys', { ...s.settings.hotkeys, delete: 'Backspace', undo: 'ctrl+alt+z' }); });
    assert.ok(await page.locator('button[title="删除 (BACKSPACE)"]').count());
    assert.ok(await page.locator('button[title="撤销 (CTRL+ALT+Z)"]').count());
    await page.keyboard.press('Delete'); assert.equal((await shape()).nodes.length, 2);
    await page.keyboard.press('Backspace'); assert.equal((await shape()).nodes.length, 1);
    await page.keyboard.press('Control+Alt+z'); assert.equal((await shape()).nodes.length, 2);
    await page.evaluate(() => { const s = window.canvasHotkeysQA.useSettings.getState(); s.update('hotkeys', { ...s.settings.hotkeys, delete: '' }); });
    await page.keyboard.press('Delete'); await page.keyboard.press('Backspace'); assert.equal((await shape()).nodes.length, 2);
    await page.evaluate(() => window.canvasHotkeysQA.useSettings.getState().update('hotkeys', window.canvasHotkeysQA.DEFAULT_HOTKEYS));
  });
  await check('固定手势：Ctrl 点击多选', async () => {
    await seed(); await pressAction('fitView'); await page.waitForTimeout(350);
    await page.keyboard.down('Control');
    try { await page.locator('.react-flow__node[data-id="b"]').click({ position: { x: 20, y: 45 } }); }
    finally { await page.keyboard.up('Control'); }
    assert.equal(await page.evaluate(() => window.__momo.useBoard.getState().nodes.filter(n => n.selected).length), 2);
  });
  await check('固定手势：Alt 拖动复制且原件不移动', async () => {
    await seed(); await pressAction('fitView'); await page.waitForTimeout(350);
    const before = (await shape()).nodes.find(n => n.id === 'a').position;
    const rect = await page.locator('.react-flow__node[data-id="a"]').boundingBox(); assert.ok(rect);
    await page.keyboard.down('Alt');
    try { await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2); await page.mouse.down(); await page.mouse.move(rect.x + rect.width / 2 + 90, rect.y + rect.height / 2 + 60, { steps: 6 }); await page.mouse.up(); }
    finally { await page.keyboard.up('Alt'); }
    const after = await shape(); assert.equal(after.nodes.length, 3); assert.deepEqual(after.nodes.find(n => n.id === 'a').position, before);
    assert.notDeepEqual(after.nodes.find(n => !['a', 'b'].includes(n.id)).position, before);
  });
  await check('固定手势：Space 临时平移，松开后恢复', async () => {
    await seed(); await page.evaluate(() => window.__momo.useUi.setState({ tool: 'select' }));
    const viewport = page.locator('.react-flow__viewport'); const before = await viewport.getAttribute('style');
    await page.keyboard.down('Space');
    try { await page.mouse.move(250, 700); await page.mouse.down(); await page.mouse.move(320, 750, { steps: 4 }); await page.mouse.up(); }
    finally { await page.keyboard.up('Space'); }
    assert.notEqual(await viewport.getAttribute('style'), before); assert.equal(await page.evaluate(() => window.__momo.useUi.getState().tool), 'select');
  });
  await check('固定键：画布 Ctrl+V 粘贴文本', async () => {
    await seed(); await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.evaluate(() => navigator.clipboard.writeText('画布粘贴验收')); await page.keyboard.press('Control+v');
    await page.waitForFunction(() => window.__momo.useBoard.getState().nodes.length === 3);
    assert.ok((await shape()).nodes.some(n => n.type === 'prompt' && n.data.text === '画布粘贴验收'));
  });
  for (const deleted of [true, false]) await check(`异步真实 runner/隔离 HTTP：${deleted ? '删除后撤销，拒绝迟到结果' : '切板后只写回发起节点'}`, async () => {
    await resetPanels(); let pending; let resolveRequest;
    const requested = new Promise(resolve => { resolveRequest = resolve; });
    await page.route('**/qa-hotkeys-api/**', route => { pending = route; resolveRequest(); });
    try {
      const boardId = await page.evaluate(() => {
        const q = window.canvasHotkeysQA, b = window.__momo.useBoard; b.getState().newBoard();
        q.useSettings.getState().upsertProvider({ id: 'hotkeys-qa', name: '本机隔离 QA', baseUrl: `${location.origin}/qa-hotkeys-api/v1`, apiKey: '', models: { chat: { protocol: 'openai', models: ['qa-text'] } } });
        const nodes = [{ id: 'up', type: 'prompt', position: { x: 0, y: 0 }, data: { text: '输入', status: 'done' } }, { id: 'async', type: 'llmText', position: { x: 400, y: 0 }, data: { status: 'idle', op: 'custom', custom: '只回复文本', modelId: 'hotkeys-qa::qa-text' } }];
        b.setState({ nodes, edges: [{ id: 'up-async', source: 'up', target: 'async', sourceHandle: 'out', targetHandle: 'in' }] });
        q.asyncSettled = false; q.asyncError = undefined; q.runner.runCurrentNode('async').catch(e => { q.asyncError = String(e); }).finally(() => { q.asyncSettled = true; });
        return b.getState().activeId;
      });
      await Promise.race([requested, new Promise((_, reject) => setTimeout(() => reject(Error('隔离请求未发出')), 7000))]);
      await page.evaluate(deleted => { const b = window.__momo.useBoard.getState(); if (deleted) { b.removeNode('async'); b.undo(); } b.newBoard(); }, deleted);
      await pending.fulfill({ status: 200, contentType: 'text/event-stream', body: 'data: {"choices":[{"delta":{"content":"隔离迟到结果"}}]}\n\ndata: [DONE]\n\n' }).catch(() => {});
      await page.waitForFunction(() => window.canvasHotkeysQA.asyncSettled);
      assert.equal(await page.evaluate(() => window.__momo.useBoard.getState().nodes.length), 0, '新画布不能收到旧结果');
      await page.evaluate(id => window.__momo.useBoard.getState().switchBoard(id), boardId);
      const node = (await shape()).nodes.find(n => n.id === 'async');
      assert.notEqual(node.data.status, 'running');
      if (deleted) assert.notEqual(node.data.result, '隔离迟到结果');
      else assert.equal(node.data.result, '隔离迟到结果');
      assert.equal(await page.evaluate(() => Object.keys(window.canvasHotkeysQA.runControl.useRunTasks.getState().tasks).length), 0);
    } finally { await page.unroute('**/qa-hotkeys-api/**'); }
  });
  await check('导演节点删除/撤销/重做的项目归档同步', async () => {
    await seed();
    const projectId = await page.evaluate(() => {
      const b = window.__momo.useBoard, p = window.canvasHotkeysQA.useDirector.getState().createProject('director-delete-qa', b.getState().activeId, '删除事务 QA');
      b.setState({ nodes: [{ id: 'director-delete-qa', type: 'director', position: { x: 100, y: 100 }, data: { projectId: p.id, status: 'idle' } }], edges: [] });
      b.getState().removeNode('director-delete-qa'); return p.id;
    });
    const archived = () => page.evaluate(id => window.canvasHotkeysQA.useDirector.getState().archived.some(p => p.id === id), projectId);
    assert.equal(await archived(), true); await page.keyboard.press('Control+z'); assert.equal(await archived(), false);
    await page.keyboard.press('Control+y'); assert.equal(await archived(), true);
  });
  await check('矢量异步守卫：删除取消所属任务、拒绝保存，撤销恢复为 canceled', async () => {
    await seed();
    const result = await page.evaluate(async () => {
      const b = window.__momo.useBoard.getState(), q = window.canvasHotkeysQA;
      const source = b.nodes.find(n => n.id === 'a').data.results[0];
      const draft = { schemaVersion: 1, id: 'vector-draft-qa', boardId: b.activeId, nodeId: 'a', source: { src: source, hash: 'qa-hash', width: 128, height: 128, revision: 7 }, config: { engine: 'structured-redraw', protectDetails: true, tolerance: 1, lockedPalette: [] }, execution: 'running', attachment: 'draft', candidates: [], selectedObjectIds: [], protectedRegions: [], operationRevision: 1 };
      const signal = q.runControl.beginTask('vectorRebuild:a', 'vectorRebuild');
      b.updateData('a', { vectorRebuild: draft }, { result: true }); b.removeNode('a');
      const { requireActiveDraft } = await import('/src/core/vectorRebuild/store.ts');
      let rejected = false; try { requireActiveDraft(draft); } catch (e) { rejected = String(e).includes('节点已删除'); }
      b.undo(); const execution = window.__momo.useBoard.getState().nodes.find(n => n.id === 'a').data.vectorRebuild.execution;
      q.runControl.endTask('vectorRebuild:a', signal); return { aborted: signal.aborted, rejected, execution };
    });
    assert.deepEqual(result, { aborted: true, rejected: true, execution: 'canceled' });
  });
  await check('导演台真实监看器：片段/Take/采用/提示词焦点及画布作用域隔离', async () => {
    await resetPanels();
    const projectId = await page.evaluate(() => {
      const q = window.canvasHotkeysQA, b = window.__momo.useBoard; b.getState().newBoard();
      const p = q.useDirector.getState().createProject('director-hotkeys-qa', b.getState().activeId, '监看器快捷键 QA');
      const takes = id => [1, 2].map(i => ({ id: `${id}-take-${i}`, segmentId: id, kind: 'image', target: 'storyboard', status: 'done', promptSnapshot: '隔离版本', createdAt: i }));
      q.useDirector.getState().updateProject(p.id, { tailFrameRelay: false, scenes: [{ id: 'scene', location: '室内', segments: ['seg1', 'seg2'].map(id => ({ id, sceneId: 'scene', summary: id, dialogue: [], shots: [], durationSec: 5, takes: takes(id), slots: [] })) }] });
      q.useDirectorCtx.getState().setSeg('seg1');
      window.__momo.useUi.setState({ directorProjectId: p.id, directorNodeId: p.nodeId, directorOpen: true }); return p.id;
    });
    try {
      const monitor = page.locator('[aria-label="导演台监看器"]'); await monitor.waitFor(); await monitor.focus();
      await pressAction('dirNextSeg'); assert.equal(await page.evaluate(() => window.canvasHotkeysQA.useDirectorCtx.getState().segId), 'seg2');
      await pressAction('dirPrevSeg'); assert.equal(await page.evaluate(() => window.canvasHotkeysQA.useDirectorCtx.getState().segId), 'seg1');
      await page.keyboard.press('1'); assert.equal(await page.evaluate(() => window.canvasHotkeysQA.useDirectorCtx.getState().takeId), 'seg1-take-1');
      await pressAction('dirApprove'); assert.equal(await page.evaluate(id => window.canvasHotkeysQA.useDirector.getState().getById(id).scenes[0].segments[0].approvedTakeId, projectId), 'seg1-take-1');
      await pressAction('dirPrompt'); await page.waitForFunction(() => document.activeElement?.tagName === 'TEXTAREA' && document.activeElement.closest('.h3-right'));
      await page.keyboard.type('文本框自己的 i a p'); assert.equal(await page.evaluate(() => window.canvasHotkeysQA.useDirectorCtx.getState().segId), 'seg1');
      await monitor.focus(); await pressAction('director'); assert.equal(await page.evaluate(() => window.__momo.useUi.getState().directorOpen), false);
    } catch (error) {
      await writeFile(`${dir}/monitor-focus-diagnostic.json`, JSON.stringify(await page.evaluate(() => ({ active: document.activeElement?.outerHTML.slice(0, 500), headings: [...document.querySelectorAll('.h3-right .st-group-h')].map(e => e.textContent), editors: [...document.querySelectorAll('.h3-right textarea')].map(e => ({ hidden: !e.getClientRects().length, disabled: e.disabled, readonly: e.readOnly, value: e.value.slice(0, 40) })) })), null, 2));
      await page.screenshot({ path: `${dir}/monitor-failure.png` }); throw error;
    } finally { await page.evaluate(() => window.__momo.useUi.getState().setDirectorOpen(false)); }
  });
  if (!process.env.MOMO_QA_FILTER) {
    const inventory = await runScopeQA(check, catalog);
    await writeFile(`${dir}/hotkey-inventory.json`, JSON.stringify(inventory, null, 2));
    await writeFile(`${dir}/hotkey-inventory.md`, '| 动作 | 默认键 | 验证结果 |\n|---|---|---|\n' + inventory.map(r => `| ${r.label} (${r.action}) | ${r.defaultKey} | ${r.result} |`).join('\n') + '\n');
  }
  await page.screenshot({ path: `${dir}/canvas-after.png` });
} finally {
  await writeFile(`${dir}/results.json`, JSON.stringify({ results, errors }, null, 2));
  await browser.close();
}
if (results.some(r => !r.ok) || errors.length) process.exitCode = 1;
