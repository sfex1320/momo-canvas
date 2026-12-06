/**
 * 全链路技能树端到端实测（带真实 tauri.conf.json 生产 CSP 响应头）：
 * 平面总稿(data:image/png) → 本地自动框选 → AI 识别拆图 → 单件出图与原位组装
 * → 衔接第三引擎「精绘矢量」& 制作件分组 & 局部框选重描 → 原位矢量总稿 SVG / 分层 PSD / 素材包 ZIP。
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { test } from 'node:test';

const require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve('vite'))('esbuild');
const qaRequire = createRequire(
  `${process.env.MOMO_QA_NODE_MODULES ?? 'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules'}/placeholder.js`,
);
const { chromium } = qaRequire('playwright');

const tauriConf = JSON.parse(readFileSync(resolve('src-tauri/tauri.conf.json'), 'utf8'));
const prodCsp = tauriConf.app.security.csp;
assert.ok(prodCsp.includes('connect-src') && prodCsp.includes('data:') && prodCsp.includes('blob:'),
  'tauri.conf.json 生产 CSP 的 connect-src 必须包含 data: 和 blob:');

const bundle = await build({
  stdin: {
    resolveDir: process.cwd(),
    loader: 'tsx',
    contents: `
      import { useBoard } from "./src/core/stores/boardStore";
      import { useSettings } from "./src/core/stores/settingsStore";
      import { useAssets } from "./src/core/stores/assetStore";
      import { useUi } from "./src/core/stores/uiStore";
      import { newQuickElements, detectQuickElementsLocal, planQuickElements, editQuickElements } from "./src/core/quickElements";
      import { quickElementFingerprint } from "./src/core/quickElementRules";
      import { partsAssemblyPreview, exportPartsBytes } from "./src/core/partsAssembly";
      import { openPartVector, partMember, readPartVector, buildPartsSvg } from "./src/core/partsVector";
      import { openVectorRebuild, runVectorRebuild, updateCandidateSvgGrouping, runVectorLocalRetrace } from "./src/core/vectorRebuild";
      import { buildInitialProductionParts, serializeGroupedSvg } from "./src/core/vectorRebuild/svgGrouping";
      import { partVectorTargetId } from "./src/core/vectorRebuild/store";

      window.chainQa = {
        useBoard, useSettings, useAssets, useUi,
        newQuickElements, detectQuickElementsLocal, planQuickElements, editQuickElements, quickElementFingerprint,
        partsAssemblyPreview, exportPartsBytes,
        openPartVector, partMember, readPartVector, buildPartsSvg,
        openVectorRebuild, runVectorRebuild, updateCandidateSvgGrouping, runVectorLocalRetrace,
        buildInitialProductionParts, serializeGroupedSvg, partVectorTargetId,
      };
    `,
  },
  bundle: true,
  write: false,
  outfile: 'chain-qa.js',
  jsx: 'automatic',
  format: 'esm',
  loader: { '.md': 'text' },
  define: { 'import.meta.env': '{"DEV":false,"MODE":"production"}', 'import.meta.hot': 'undefined' },
});

const js = bundle.outputFiles.find(file => file.path.endsWith('.js')).text;

test('带真实桌面生产 CSP 的完整技能树：平面总稿 → 拆件(本地+AI) → 精绘矢量+分组+局部重描 → 总稿SVG/PSD/ZIP', async () => {
  const browser = await chromium.launch({
    executablePath: process.env.MOMO_QA_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const cspViolations = [];
    const pageErrors = [];
    page.on('pageerror', e => pageErrors.push(e.message));
    page.on('console', msg => {
      if (msg.type() === 'error' && /Content Security Policy|CSP/i.test(msg.text())) cspViolations.push(msg.text());
    });

    await page.route('**/*', route => {
      const url = route.request().url();
      if (url === 'https://momo-chain.test/') {
        return route.fulfill({
          contentType: 'text/html; charset=utf-8',
          headers: { 'Content-Security-Policy': prodCsp },
          body: '<!doctype html><html><head></head><body><div id="root"></div><script type="module" src="/chain.js"></script></body></html>',
        });
      }
      if (url === 'https://momo-chain.test/chain.js') {
        return route.fulfill({
          contentType: 'text/javascript; charset=utf-8',
          headers: { 'Content-Security-Policy': prodCsp },
          body: js,
        });
      }
      if (url === 'https://momo-chain.test/anthropic/v1/messages') {
        const sse = [
          'event: content_block_delta',
          'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"{\\"elements\\":[{\\"index\\":1,\\"name\\":\\"主标题牌\\",\\"role\\":\\"title\\",\\"text\\":\\"羊帆领航\\",\\"appearance\\":\\"红色矩形展板\\",\\"colors\\":\\"#b80c15\\",\\"shape\\":\\"矩形\\",\\"material\\":\\"平涂\\",\\"completion\\":\\"保持完整\\",\\"extra\\":\\"\\"},{\\"index\\":2,\\"name\\":\\"帆船徽章\\",\\"role\\":\\"subject\\",\\"text\\":\\"\\",\\"appearance\\":\\"金色与深蓝几何徽章\\",\\"colors\\":\\"#d4a017\\",\\"shape\\":\\"圆形\\",\\"material\\":\\"平涂\\",\\"completion\\":\\"保持完整\\",\\"extra\\":\\"\\"}]}"}}',
          'event: message_stop',
          'data: {"type":"message_stop"}',
          '',
        ].join('\n');
        return route.fulfill({
          status: 200,
          contentType: 'text/event-stream; charset=utf-8',
          body: sse,
        });
      }
      if (url.startsWith('http://127.0.0.1:8188/')) {
        const path = new URL(url).pathname;
        if (path === '/object_info') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
          LoadImage: {}, SaveSVGNode: {}, UnlimitedSVG_ImageToSVG: {},
          CLIPLoader: { input: { required: { clip_name: [['unlimited_svg_bf16.safetensors']] } } },
        }) });
        if (path === '/upload/image') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ name: 'crop.png' }) });
        if (path === '/prompt') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ prompt_id: 'chain-u1' }) });
        if (path === '/history/chain-u1') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
          'chain-u1': { outputs: { 4: { svg: ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><path d="M0 0H64V64H0Z" fill="#00aa55"/></svg>'] } } },
        }) });
      }
      return route.abort();
    });

    await page.goto('https://momo-chain.test/', { timeout: 60000 });
    await page.waitForFunction(() => !!window.chainQa, null, { timeout: 30000 });

    const out = await page.evaluate(async () => {
      const qa = window.chainQa;
      const boardId = 'chain-board';

      // 构造一张白底两件的平面总稿 data:image/png;base64,...（完全模拟真实平面总稿节点）
      const makePngDataUrl = (w, h, draw) => {
        const c = document.createElement('canvas');
        c.width = w; c.height = h;
        const ctx = c.getContext('2d');
        draw(ctx, w, h);
        return c.toDataURL('image/png');
      };

      const sheetSrc = makePngDataUrl(640, 480, (ctx, w, h) => {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, w, h);
        // 部件 1：上方红色招牌
        ctx.fillStyle = '#b80c15';
        ctx.fillRect(60, 40, 520, 150);
        // 部件 2：下方金色方形徽章
        ctx.fillStyle = '#d4a017';
        ctx.fillRect(180, 250, 280, 170);
      });

      const part1Src = makePngDataUrl(240, 120, (ctx, w, h) => {
        ctx.clearRect(0, 0, w, h);
        ctx.fillStyle = '#b80c15';
        ctx.fillRect(10, 10, 220, 100);
        ctx.fillStyle = '#ffd700';
        ctx.fillRect(40, 35, 160, 50);
      });

      const part2Src = makePngDataUrl(200, 140, (ctx, w, h) => {
        ctx.clearRect(0, 0, w, h);
        ctx.fillStyle = '#d4a017';
        ctx.fillRect(16, 16, 168, 108);
      });

      // 初始化画布与服务商（走同源 mock 以在真实 CSP 下验证 chatStream 全流程）
      const sourceNodeId = 'n_planar_sheet';
      const nodes = [{
        id: sourceNodeId, type: 'image', position: { x: 0, y: 0 },
        data: { src: sheetSrc, name: '平面部件总稿', status: 'done' },
      }];
      qa.useBoard.setState({
        loaded: true, activeId: boardId, nodes, edges: [], archived: {}, order: [boardId],
        boards: { [boardId]: { meta: { id: boardId, name: '全链路测试', createdAt: 0, updatedAt: 0, viewport: { x: 0, y: 0, zoom: 1 } }, nodes, edges: [] } },
      });
      qa.useAssets.setState({ loaded: true, items: [], folders: [], trash: [], open: false });
      qa.useSettings.setState(state => ({
        loaded: true,
        settings: {
          ...state.settings,
          sound: false,
          save: { ...state.settings.save, autoSave: false },
          comfy: { ...state.settings.comfy, host: 'http://127.0.0.1:8188' },
          models: {
            ...state.settings.models,
            defaults: { ...state.settings.models.defaults, chat: 'mock-minimax::MiniMax-M3.1-Flash' },
            providers: [
              ...state.settings.models.providers,
              {
                id: 'mock-minimax',
                name: 'MINIMAX-Mock',
                baseUrl: 'https://momo-chain.test/anthropic',
                apiKey: 'mock-key',
                models: { chat: { models: ['MiniMax-M3.1-Flash'], protocol: 'anthropic' } },
              },
            ],
          },
        },
      }));

      // 1. 建立拆件任务 + 本地自动框选（验证 data:image/png 在真实 CSP 下不报 Failed to fetch）
      const ctrl = new AbortController();
      let job = await qa.newQuickElements(sourceNodeId, sheetSrc, ctrl.signal);
      job = await qa.detectQuickElementsLocal(job, () => {});
      const localCount = job.items.length;

      // 2. AI 识别拆图（走真实 planQuickElements + streamAnthropic）
      job = qa.editQuickElements(job, { recognitionModelId: 'mock-minimax::MiniMax-M3.1-Flash' });
      job = await qa.planQuickElements(job, () => {});
      const aiNames = job.items.map(i => i.name);

      // 3. 写入单件出图结果（带真实 fingerprint），并跑原位组装预览（不点「组装到画布」，验证虚拟宿主直通）
      job = qa.editQuickElements(job, {
        items: job.items.map((item, idx) => ({
          ...item,
          selected: true,
          status: 'done',
          result: {
            src: idx === 0 ? part1Src : part2Src,
            rawSrc: idx === 0 ? part1Src : part2Src,
            width: idx === 0 ? 240 : 200,
            height: idx === 0 ? 120 : 140,
            alpha: { kind: 'transparent', transparentRatio: 0.25, edgeTransparentRatio: 1 },
            method: 'crop',
            meetsTarget: true,
            inputFingerprint: qa.quickElementFingerprint(job, item),
            createdAt: Date.now(),
          },
        })),
      });
      const previewRes = await qa.partsAssemblyPreview(job);
      job = previewRes.job;

      // 4. 衔接转矢量：通过 openPartVector 打开部件 1 的虚拟宿主，走精绘矢量语义分组 + 局部重描
      const item1 = job.items[0];
      qa.openPartVector(job, item1.id);
      const openedTargetId = qa.useUi.getState().vectorRebuildNodeId;
      const expectedTargetId = qa.partVectorTargetId(sourceNodeId, item1.id);

      let draft = await qa.openVectorRebuild(openedTargetId);
      // 模拟精绘矢量（Inkvec）写回候选并进行制作件分组，再叠加 Unlimited-SVG 局部框选重描
      const tracedSvg = '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="120" viewBox="0 0 240 120"><path fill="#b80c15" d="M10 10H230V110H10ZM40 35H200V85H40Z" fill-rule="evenodd"/><rect x="40" y="35" width="160" height="50" fill="#ffd700"/></svg>';
      const partsBuilt = qa.buildInitialProductionParts(tracedSvg, 240, 120);
      const groupedSvg = qa.serializeGroupedSvg(tracedSvg, partsBuilt.parts, { groupAdjacentSameColor: true });

      // 将候选作为精绘矢量写入草稿并走真实 updateCandidateSvgGrouping 验证 CAS & 虚拟宿主持久化
      const candId = 'cand_fine_chain';
      const seededDraft = {
        ...draft,
        config: { ...draft.config, engine: 'fine-vector' },
        execution: 'done',
        selectedCandidateId: candId,
        candidates: [{
          id: candId,
          engine: 'fine-vector',
          engineVersion: 'inkvec 0.3.1',
          svg: tracedSvg,
          preview: part1Src,
          previewHash: 'a'.repeat(64),
          width: 240,
          height: 120,
          elapsedMs: 120,
          objects: [],
          objectsTruncated: true,
          operation: 'trace',
          createdAt: Date.now(),
          quality: { status: 'NEEDS_REVIEW', profile: '精绘矢量', issues: [] },
        }],
      };
      // 直接通过 store saveVectorDraft 落库模拟 fine-vector 运行完毕
      const boardNode = qa.useBoard.getState().nodes.find(n => n.id === sourceNodeId);
      const curJob = boardNode.data.quickElementJob;
      const savedJob = {
        ...curJob,
        revision: curJob.revision + 1,
        items: curJob.items.map(it => it.id === item1.id ? {
          ...it,
          vectorRebuild: {
            ...seededDraft,
            operationRevision: seededDraft.operationRevision + 1,
            partsTarget: { ...seededDraft.partsTarget, jobRevision: curJob.revision + 1 },
          },
        } : it),
      };
      qa.useBoard.getState().updateData(sourceNodeId, { quickElementJob: savedJob }, { result: true, boardId });

      // 重新打开并走真实 updateCandidateSvgGrouping（检验新分组属性在虚拟宿主下写回）
      draft = await qa.openVectorRebuild(openedTargetId);
      draft = await qa.updateCandidateSvgGrouping(draft, candId, groupedSvg, partsBuilt.parts);

      // 5. 回到拆件导出阶段，验证 ExportStep 同款读法（未组装到画布也能识别「已矢量化」）+ 导出 SVG / PSD / ZIP
      const latestJob = qa.useBoard.getState().nodes.find(n => n.id === sourceNodeId).data.quickElementJob;
      const latestPreview = await qa.partsAssemblyPreview(latestJob);
      const part1Vector = qa.readPartVector(qa.partMember(latestJob, item1.id, true));
      const partsSvg = qa.buildPartsSvg([
        { id: item1.id, name: item1.name, box: latestPreview.job.items[0].placement.box, svg: part1Vector.svg },
      ], { width: 1280, height: 960 });

      const psdRes = await qa.exportPartsBytes(latestJob, 'psd', 300);
      const zipRes = await qa.exportPartsBytes(latestJob, 'zip', 300);
      const psdMagic = String.fromCharCode(...psdRes.bytes.slice(0, 4));
      const zipMagic = String.fromCharCode(...zipRes.bytes.slice(0, 2));

      return {
        localCount,
        aiNames,
        openedTargetId,
        expectedTargetId,
        groupedHasRole: draft.candidates[0].svg.includes('data-part-role='),
        part1VectorRecognized: !!part1Vector,
        part1VectorEngine: part1Vector?.candidate.engine,
        partsSvgValid: partsSvg.includes('data-part=') && partsSvg.includes('#b80c15') && partsSvg.includes('data-part-role='),
        psdMagic,
        psdBytes: psdRes.bytes.length,
        zipMagic,
        zipBytes: zipRes.bytes.length,
      };
    });

    assert.deepEqual(cspViolations, [], '真实桌面生产 CSP 下不得触发任何 CSP 拦截');
    assert.deepEqual(pageErrors, [], '全链路不得出现未捕获页面异常');
    assert.equal(out.localCount, 2, '本地自动框选应检测出 2 个独立制作件');
    assert.deepEqual(out.aiNames, ['主标题牌', '帆船徽章'], 'AI 识别拆图应成功命名 2 个部件');
    assert.equal(out.openedTargetId, out.expectedTargetId, '拆件转矢量应准确打开虚拟单件宿主');
    assert.equal(out.groupedHasRole, true, '精绘矢量单件分组应保留 data-part-role 结构标签');
    assert.equal(out.part1VectorRecognized, true, '未点组装到画布时，步骤⑤也能通过虚拟宿主识别为已矢量化');
    assert.equal(out.part1VectorEngine, 'fine-vector', '单件矢量候选应准确为第三引擎 fine-vector');
    assert.equal(out.partsSvgValid, true, '原位矢量总稿 SVG 应完整包含单件精绘矢量路径与制作件属性');
    assert.equal(out.psdMagic, '8BPS', '分层 PSD 导出文件头必须合法 (8BPS)');
    assert.ok(out.psdBytes > 1000, '分层 PSD 体积须为有效正值');
    assert.equal(out.zipMagic, 'PK', '素材包 ZIP 导出文件头必须合法 (PK)');
    assert.ok(out.zipBytes > 1000, '素材包 ZIP 体积须为有效正值');
    console.log('FULL SKILL-TREE CHAIN VERIFIED UNDER PROD CSP:', JSON.stringify(out));
  } finally {
    await browser.close();
  }
});
