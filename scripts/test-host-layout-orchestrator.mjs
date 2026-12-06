/**
 * Wave 2 Task 5 (`w2a-replica-orchestrator`) 离线全链路单元测试
 *
 * 验证范围（全程纯内存 / mock 桩，0 网络请求、0 桌面 GUI 启动）：
 * 1. 平台桥 `src/platform/hostLayout.ts` 在无原生/无算力桥环境下安全探测与直白中文错误契约；
 * 2. 四路分类防呆（`classifyElementRoute`）+ `mediaPromptRules` 纯画面重绘提示词净化 + 低于 300DPI 自动触发 4x 超分钩子 + `-3mm` 出血外扩 + `+5mm` 安全区内推 + 字体缺失回退告警；
 * 3. `channel: 'auto'` 且本机无宿主时，自动降级产出通过 `verifySmartPsdBytes` 严格校验的智能对象 + 8 条参考线增强 `.psd`；
 * 4. 外部 `ps-mcp` 防栅格化铁律（严禁调用会强制 `rasterizeLayer` 的 `place_image`）及 `coreldraw` / `illustrator` MCP 序列适配；
 * 5. 宿主导回预览图存在 `12px` 偏移时，自动触发第 2 轮坐标毫米修正并收敛对齐评分。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';

import {
  detectHostLayoutApps,
  executeHostLayoutJob,
  importCdrPreview,
  stageHostLayoutAssets,
  saveOrDownloadOfflinePsd,
} from '../src/platform/hostLayout.ts';
import {
  bindMcpCapabilityRegistry,
  detectMountedHostMcpCapabilities,
  resolveSafeDeliveryRoute,
  buildMcpLayoutSteps,
  executeMcpHostLayout,
} from '../src/core/hostLayout/mcpAdapter.ts';
import { encodeMinimalRgbaPng, generateBlueprintAssets } from '../src/core/hostLayout/assetGenerator.ts';
import { runOneToOneLayoutReplica } from '../src/core/hostLayout/orchestrator.ts';
import { verifySmartPsdBytes } from '../src/core/psdSmartCodec.ts';
import { validateMediaPrompt } from '../src/core/mediaPromptRules.ts';

const mockCapabilityStore = new Map();
bindMcpCapabilityRegistry({
  listCapabilities: () => [...mockCapabilityStore.values()],
  executeCapability: async (id) => {
    if (!mockCapabilityStore.has(id)) {
      return { kind: 'error', error: `未知能力 ${id}` };
    }
    return { kind: 'done', text: 'ok' };
  },
});
function registerCapability(def) {
  mockCapabilityStore.set(def.id, def);
}
function unregisterCapability(id) {
  mockCapabilityStore.delete(id);
}

let passed = 0;

/** 在纯内存 Trim 画布上绘制实心矩形，用于模拟参考图与宿主导回预览图 */
function createTrimPreviewRgba(
  width,
  height,
  trimWidthMm,
  trimHeightMm,
  bgRgb,
  foregroundBoxes,
  extraOffsetPx = { dx: 0, dy: 0 },
) {
  const buf = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < buf.length; i += 4) {
    buf[i] = bgRgb[0];
    buf[i + 1] = bgRgb[1];
    buf[i + 2] = bgRgb[2];
    buf[i + 3] = 255;
  }

  for (const fg of foregroundBoxes) {
    const x0 = Math.round((fg.boxMm.xMm / trimWidthMm) * width) + extraOffsetPx.dx;
    const y0 = Math.round((fg.boxMm.yMm / trimHeightMm) * height) + extraOffsetPx.dy;
    const x1 =
      Math.round(((fg.boxMm.xMm + fg.boxMm.widthMm) / trimWidthMm) * width) +
      extraOffsetPx.dx;
    const y1 =
      Math.round(((fg.boxMm.yMm + fg.boxMm.heightMm) / trimHeightMm) * height) +
      extraOffsetPx.dy;

    const cx0 = Math.max(0, Math.min(width, x0));
    const cy0 = Math.max(0, Math.min(height, y0));
    const cx1 = Math.max(0, Math.min(width, x1));
    const cy1 = Math.max(0, Math.min(height, y1));

    for (let y = cy0; y < cy1; y++) {
      for (let x = cx0; x < cx1; x++) {
        const idx = (y * width + x) * 4;
        buf[idx] = fg.rgb[0];
        buf[idx + 1] = fg.rgb[1];
        buf[idx + 2] = fg.rgb[2];
        buf[idx + 3] = 255;
      }
    }
  }
  return buf;
}

// ============================================================================
// 1. 平台桥 `src/platform/hostLayout.ts` 与 `src/platform/index.ts` 契约核验
// ============================================================================
{
  const platformIndexText = await fs.readFile(
    path.resolve(process.cwd(), 'src/platform/index.ts'),
    'utf8',
  );
  assert.match(platformIndexText, /export\s+\*\s+from\s+["']\.\/hostLayout["']/u);
  assert.equal(typeof detectHostLayoutApps, 'function');
  assert.equal(typeof executeHostLayoutJob, 'function');
  assert.equal(typeof importCdrPreview, 'function');

  const status = await detectHostLayoutApps();
  assert.deepEqual(status, {
    photoshop: false,
    coreldraw: false,
    illustrator: false,
  });

  await assert.rejects(
    () =>
      executeHostLayoutJob({
        targetApp: 'photoshop',
        page: { trimWidthMm: 210, trimHeightMm: 297, bleedMm: 3, safeMm: 5, dpi: 300 },
        elements: [],
        outputDocumentPath: 'G:\\temp\\offline_test.psd',
      }),
    /宿主|算力|PSD/u,
  );

  await assert.rejects(
    () => importCdrPreview('G:\\temp\\a.cdr'),
    /CorelDRAW|桌面/u,
  );
  passed++;
  console.log('PASS [1/5] 平台桥无原生/无算力桥安全探测与错误契约通过');
}

// ============================================================================
// 2 & 3. 四路分类防呆 + 4x 本地超分 + 3mm 出血 / 5mm 安全线 + 离线智能对象 8 参考线 PSD
// ============================================================================
{
  const promptsSeen = [];
  let upscaleCalls = 0;
  let svgGenCalls = 0;

  const outcome = await runOneToOneLayoutReplica({
    sourceImage: 'asset://mock-reference-poster.png',
    title: '夏季生椰拿铁促销海报',
    presetId: 'a4-portrait', // 210x297mm, bleedMm=3, safeMm=5, dpi=300
    channel: 'auto',
    ports: {
      detectHostApps: async () => ({
        photoshop: false,
        coreldraw: false,
        illustrator: false,
      }),
      detectMcpCapabilities: () => ({
        photoshop: [],
        coreldraw: [],
        illustrator: [],
      }),
      analyzeReferenceLayout: async () => ({
        title: '夏季生椰拿铁促销海报',
        candidates: [
          {
            // 贴边深色底图：即使 VLM 误建议 smart-bitmap，纯色平滑统计也应二次防呆路由为 parametric-vector
            raw: {
              id: 'el-bg',
              name: '深色贴边底板',
              role: 'background',
              suggestedKind: 'smart-bitmap',
              shapeHint: 'rect',
              boxMm: { xMm: 0, yMm: 0, widthMm: 210, heightMm: 297 },
            },
            patchStats: {
              uniqueColorRatio: 0.01,
              gradientSmoothness: 0.98,
              edgeDensity: 0.01,
            },
            fill: { type: 'solid', colorHex: '#121826' },
            zIndex: 0,
          },
          {
            // 左上角扁平贴边 Logo：应路由为 svg-vector 并拉回 +5mm 安全区
            raw: {
              id: 'el-logo',
              name: '品牌扁平徽标',
              role: 'logo',
              boxMm: { xMm: 1, yMm: 1.5, widthMm: 38, heightMm: 12 },
            },
            patchStats: {
              uniqueColorRatio: 0.08,
              gradientSmoothness: 0.72,
              edgeDensity: 0.14,
            },
            fillHintHex: '#F59E0B',
            zIndex: 10,
          },
          {
            // 中间摄影产品主体：低分辨率（512x614 < 300DPI）且原始提示词含违规参数/画字词
            raw: {
              id: 'el-product',
              name: '冰镇生椰拿铁玻璃杯',
              role: 'subject',
              boxMm: { xMm: 55, yMm: 72, widthMm: 100, heightMm: 120 },
            },
            patchStats: {
              uniqueColorRatio: 0.68,
              gradientSmoothness: 0.32,
              edgeDensity: 0.42,
            },
            prompt:
              'gpt-image-2.6-flare quality=high size=1024x1024 4K 预算不超过5元 写上促销文字 冰镇生椰拿铁玻璃杯商业摄影特写，水珠晶莹',
            zIndex: 20,
          },
          {
            // 底部贴边促销标题：应路由为 editable-text、拉回 +5mm 安全区（y+h <= 292），缺失字体自动回退
            raw: {
              id: 'el-title',
              name: '底部促销主标题',
              role: 'text',
              text: '冰爽生椰 · 第二杯半价',
              boxMm: { xMm: 25, yMm: 286, widthMm: 160, heightMm: 10 },
            },
            fontPostScriptName: 'NonExistentBrandFont-Heavy',
            fontFamily: 'NonExistent Brand Font',
            fontSizePt: 28,
            colorHex: '#F8FAFC',
            align: 'center',
            zIndex: 30,
          },
        ],
      }),
      assetPorts: {
        installedPostScriptFonts: new Set(['MicrosoftYaHei', 'MicrosoftYaHei-Bold']),
        generateVectorSvg: async ({ element }) => {
          svgGenCalls++;
          return {
            svg: `<svg viewBox="0 0 120 40"><script>alert(1)</script><rect x="2" y="2" width="116" height="36" rx="8" fill="${element.fillHintHex ?? '#F59E0B'}"/><circle cx="22" cy="20" r="10" fill="#FFFFFF"/></svg>`,
          };
        },
        generateTransparentBitmap: async ({ prompt }) => {
          promptsSeen.push(prompt);
          // 100x120mm @ 300DPI 需要 1181x1417px；此处返回 512x614px（约 130 DPI < 300 DPI）
          return {
            widthPx: 512,
            heightPx: 614,
          };
        },
        upscaleBitmap4x: async ({ input, scale }) => {
          upscaleCalls++;
          assert.equal(scale, 4);
          return {
            widthPx: input.widthPx * 4,
            heightPx: input.heightPx * 4,
          };
        },
      },
    },
  });

  // 验证四路元素路由
  const bgEl = outcome.blueprint.elements.find((e) => e.id === 'el-bg');
  const logoEl = outcome.blueprint.elements.find((e) => e.id === 'el-logo');
  const prodEl = outcome.blueprint.elements.find((e) => e.id === 'el-product');
  const titleEl = outcome.blueprint.elements.find((e) => e.id === 'el-title');

  assert.ok(bgEl && logoEl && prodEl && titleEl, '四路元素均须完整保留');
  assert.equal(bgEl.kind, 'parametric-vector', '纯色贴边底块须防呆路由为 parametric-vector');
  assert.equal(logoEl.kind, 'svg-vector', '扁平 Logo 须路由为 svg-vector');
  assert.equal(prodEl.kind, 'smart-bitmap', '摄影产品主体须路由为 smart-bitmap');
  assert.equal(titleEl.kind, 'editable-text', '促销标题须路由为 editable-text');

  // 验证出血外扩（-3mm）与安全区内推（+5mm）
  assert.deepEqual(
    bgEl.boxMm,
    { xMm: -3, yMm: -3, widthMm: 216, heightMm: 303 },
    '贴边背景须四边外扩至 -3mm 出血线',
  );
  assert.ok(logoEl.boxMm.xMm >= 5 && logoEl.boxMm.yMm >= 5, '贴边 Logo 须拉回 +5mm 安全区');
  assert.equal(titleEl.boxMm.yMm, 282, '底部贴边文字（高10mm）须拉回至 y=282mm（底边 292mm = 297-5mm）');
  assert.ok(
    outcome.adjustments.some((a) => a.elementId === 'el-bg' && a.reason === 'extend-to-bleed'),
  );
  assert.ok(
    outcome.adjustments.some((a) => a.elementId === 'el-title' && a.reason === 'pull-into-safe-zone'),
  );

  // 验证 SVG 净化（剔除 <script> 并补齐 xmlns）
  assert.equal(svgGenCalls, 1);
  assert.ok(
    logoEl.kind === 'svg-vector' &&
      logoEl.svgContent?.includes('xmlns="http://www.w3.org/2000/svg"') &&
      !logoEl.svgContent.includes('<script'),
    'SVG 内容必须经过 sanitizeSvg 净化且闭合有效',
  );

  // 验证生图提示词纯净无参数词且触发本地 4x 超分
  assert.equal(promptsSeen.length, 1);
  assert.deepEqual(
    validateMediaPrompt(promptsSeen[0], { kind: 'image', localCaption: true }),
    [],
    `重绘提示词必须 100% 符合 mediaPromptRules，实测：${promptsSeen[0]}`,
  );
  assert.equal(upscaleCalls, 1, '低于 300DPI 的主体位图必须自动触发 4x 本地超分钩子');
  assert.equal(prodEl.kind === 'smart-bitmap' && prodEl.upscaled4x, true);
  assert.equal(prodEl.kind === 'smart-bitmap' && prodEl.intrinsicWidthPx, 2048);
  assert.equal(prodEl.kind === 'smart-bitmap' && prodEl.intrinsicHeightPx, 2456);

  // 验证缺失字体回退与印前告警
  assert.equal(
    titleEl.kind === 'editable-text' && titleEl.fontPostScriptName,
    'MicrosoftYaHei',
  );
  assert.ok(
    outcome.warnings.some((w) => w.code === 'MISSING_FONT_FALLBACK' && w.elementId === 'el-title'),
  );

  // 验证无宿主自动降级产出智能对象 + 8 条参考线增强 PSD 并通过二进制读回核验
  assert.equal(outcome.channelUsed, 'offline-file');
  assert.equal(outcome.psdVerified, true);
  assert.ok(outcome.psdBytes instanceof Uint8Array && outcome.psdBytes.byteLength > 256);
  assert.ok(outcome.psdManifest);
  assert.equal(outcome.psdManifest.guides.length, 8, '3mm 出血 + 5mm 安全距须生成精确 8 条参考线');
  assert.equal(
    outcome.psdManifest.layers.filter((l) => l.kind === 'smart-object').length,
    2,
    'SVG Logo 与超分产品位图均须以嵌入型智能对象写入 PSD',
  );

  const psdVerify = await verifySmartPsdBytes(outcome.psdBytes, outcome.psdManifest);
  assert.equal(
    psdVerify.passed,
    true,
    `离线增强 PSD 必须通过 verifySmartPsdBytes 全部核验：${JSON.stringify(psdVerify.checks)}`,
  );

  passed++;
  console.log('PASS [2/5] 四路防呆、纯画面提示词、300DPI 4x 超分、出血/安全线与 8 参考线智能对象 PSD 核验通过');
}

// ============================================================================
// 4. 外部 MCP 双通道融合与 `ps-mcp` 防栅格化 `place_image` 铁律核验
// ============================================================================
{
  const mockMcpIds = [
    'mcp__ps_mcp__create_document',
    'mcp__ps_mcp__place_image',
    'mcp__ps_mcp__open_document',
    'mcp__coreldraw_srv__create_document',
    'mcp__coreldraw_srv__add_guideline',
    'mcp__coreldraw_srv__create_layer',
    'mcp__coreldraw_srv__create_rectangle',
    'mcp__coreldraw_srv__import_svg',
    'mcp__coreldraw_srv__import_image',
    'mcp__coreldraw_srv__create_text_frame',
    'mcp__coreldraw_srv__render_preview',
    'mcp__illustrator__create_document',
    'mcp__illustrator__import_svg_as_editable',
  ];

  try {
    for (const id of mockMcpIds) {
      registerCapability({
        id,
        source: 'mcp',
        title: id,
        description: `[MCP] ${id}`,
        risk: 'read',
        meta: { category: 'external', costClass: 'none', output: 'text', landsOnCanvas: false },
        inputSchema: { type: 'object', properties: {} },
        validate: (v) => (v && typeof v === 'object' ? v : {}),
        confirm: () => ({ type: 'none' }),
        run: async () => ({ text: 'ok' }),
      });
    }

    const detected = detectMountedHostMcpCapabilities();
    assert.equal(detected.photoshop.length, 3);
    assert.equal(detected.coreldraw.length, 8);
    assert.equal(detected.illustrator.length, 2);

    // 4a. auto 模式下本机已装 Photoshop：优先走 native-com 无损桥，规避 ps-mcp 的 place_image
    const routeAutoWithPs = resolveSafeDeliveryRoute({
      target: 'photoshop',
      channel: 'auto',
      hostApps: { photoshop: true, coreldraw: false, illustrator: false },
      mcpCapabilities: detected,
      elements: [{ kind: 'svg-vector', role: 'logo' }, { kind: 'smart-bitmap', role: 'subject' }],
      bleedMm: 3,
      safeMm: 5,
    });
    assert.equal(routeAutoWithPs.resolvedChannel, 'native-com');
    assert.equal(routeAutoWithPs.avoidedRasterizingPlaceImage, true);
    assert.ok(!routeAutoWithPs.mcpToolsToUse.some((t) => t.endsWith('place_image')));

    // 4b. 显式强制 channel: 'mcp' 走外部 ps-mcp：绝不调用 place_image，自动先用 psdSmartCodec 生成智能对象 PSD 再 open_document
    const routeForcedPsMcp = resolveSafeDeliveryRoute({
      target: 'photoshop',
      channel: 'mcp',
      hostApps: { photoshop: false, coreldraw: false, illustrator: false },
      mcpCapabilities: detected,
      elements: [{ kind: 'smart-bitmap', role: 'subject' }],
      bleedMm: 3,
      safeMm: 5,
    });
    assert.equal(routeForcedPsMcp.resolvedChannel, 'mcp');
    assert.equal(routeForcedPsMcp.prepareSmartPsdBeforeMcp, true);
    assert.equal(routeForcedPsMcp.avoidedRasterizingPlaceImage, true);
    assert.ok(
      !routeForcedPsMcp.mcpToolsToUse.some((t) => t.includes('place_image')),
      'ps-mcp 工具序列严禁包含会栅格化智能对象的 place_image',
    );

    const calledPsTools = [];
    const psMcpOutcome = await runOneToOneLayoutReplica({
      sourceImage: 'asset://mock-ps-mcp.png',
      target: 'photoshop',
      channel: 'mcp',
      outputDocumentPath: 'G:\\temp\\ps_mcp_safe.psd',
      ports: {
        detectHostApps: async () => ({ photoshop: false, coreldraw: false, illustrator: false }),
        detectMcpCapabilities: () => detected,
        writeOfflinePsdFile: async () => {},
        executeMcpJob: async (job, mcpCaps, route, psdBytes) => {
          assert.ok(psdBytes instanceof Uint8Array && psdBytes.byteLength > 100, '交由 ps-mcp 打开前须已生成无损 PSD');
          assert.equal(route.avoidedRasterizingPlaceImage, true);
          return await executeMcpHostLayout(job, mcpCaps, route, {
            callTool: async (step) => {
              calledPsTools.push(step.toolName);
              return { text: 'opened' };
            },
          });
        },
        analyzeReferenceLayout: async () => ({
          candidates: [
            {
              raw: {
                id: 'bg-ps',
                name: '背景',
                role: 'background',
                shapeHint: 'rect',
                boxMm: { xMm: 0, yMm: 0, widthMm: 210, heightMm: 297 },
              },
              fill: { type: 'solid', colorHex: '#1E293B' },
            },
            {
              raw: {
                id: 'logo-ps',
                name: '徽标',
                role: 'logo',
                boxMm: { xMm: 12, yMm: 12, widthMm: 32, heightMm: 12 },
              },
            },
          ],
        }),
        assetPorts: {
          generateVectorSvg: async () => ({
            svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 24"><rect width="64" height="24" fill="#38BDF8"/></svg>',
          }),
        },
      },
    });
    assert.equal(psMcpOutcome.channelUsed, 'mcp');
    assert.equal(psMcpOutcome.psdVerified, true);
    assert.equal(psMcpOutcome.routeMeta?.avoidedRasterizingPlaceImage, true);
    assert.ok(!calledPsTools.includes('place_image'), '实测调用栈中绝不能出现 place_image');
    assert.ok(calledPsTools.includes('open_document'));

    // 4c. CorelDRAW MCP 标准化工具调用序列验证
    const cdrSteps = buildMcpLayoutSteps(
      {
        targetApp: 'coreldraw',
        title: 'CDR测试海报',
        page: { trimWidthMm: 210, trimHeightMm: 297, bleedMm: 3, safeMm: 5, dpi: 300, colorMode: 'CMYK' },
        elements: [
          {
            id: 'c1',
            name: '底板',
            kind: 'parametric-vector',
            role: 'background',
            zIndex: 0,
            xMm: -3,
            yMm: -3,
            widthMm: 216,
            heightMm: 303,
            shape: 'rect',
            fillHex: '#FFFFFF',
          },
          {
            id: 'c2',
            name: '标志',
            kind: 'svg-vector',
            role: 'logo',
            zIndex: 1,
            xMm: 10,
            yMm: 10,
            widthMm: 40,
            heightMm: 15,
            assetPath: 'G:\\temp\\logo.svg',
          },
          {
            id: 'c3',
            name: '主图',
            kind: 'smart-bitmap',
            role: 'subject',
            zIndex: 2,
            xMm: 50,
            yMm: 60,
            widthMm: 110,
            heightMm: 140,
            assetPath: 'G:\\temp\\hero.png',
          },
          {
            id: 'c4',
            name: '标题',
            kind: 'editable-text',
            role: 'text',
            zIndex: 3,
            xMm: 20,
            yMm: 230,
            widthMm: 170,
            heightMm: 20,
            text: '匠心品质',
            fontPostScriptName: 'MicrosoftYaHei',
            fontSizePt: 32,
          },
        ],
        outputDocumentPath: 'G:\\temp\\out.cdr',
        previewPngPath: 'G:\\temp\\out.preview.png',
      },
      detected,
    );
    const cdrToolNames = cdrSteps.map((s) => s.toolName);
    assert.deepEqual(cdrToolNames.slice(0, 3), ['create_document', 'add_guideline', 'create_layer']);
    assert.ok(cdrToolNames.includes('create_rectangle'));
    assert.ok(cdrToolNames.includes('import_svg'));
    assert.ok(cdrToolNames.includes('import_image'));
    assert.ok(cdrToolNames.includes('create_text_frame'));
    assert.equal(cdrToolNames.at(-1), 'render_preview');
  } finally {
    for (const id of mockMcpIds) unregisterCapability(id);
  }

  passed++;
  console.log('PASS [3/5] MCP 双通道探测、ps-mcp 防栅格化铁律与 CorelDRAW 序列适配通过');
}

// ============================================================================
// 5. 素材生成器独立验证 & 宿主导回预览图 12px 偏移触发第 2 轮坐标收敛闭环
// ============================================================================
{
  const previewW = 160;
  const previewH = 240;
  const trimW = 210;
  const trimH = 297;

  // 参考图理想布局：深色底 + 中部亮黄色主视觉块（xMm=52.5, yMm=74.25, w=52.5, h=59.4 -> 像素 [40..80, 60..108]）
  const idealBoxMm = { xMm: 52.5, yMm: 74.25, widthMm: 52.5, heightMm: 59.4 };
  const refRgba = createTrimPreviewRgba(
    previewW,
    previewH,
    trimW,
    trimH,
    [18, 24, 38],
    [{ boxMm: idealBoxMm, rgb: [245, 158, 11] }],
  );

  let hostExecuteCount = 0;
  const recordedJobs = [];

  // 宿主渲染偏差模型：宿主引擎对前景元素存在恒定的 +12px 水平系统偏差；
  // 第 1 轮未补偿时画面偏右 +12px，编排器据此将元素坐标左移补偿 -12px 对应的毫米数后，第 2 轮渲染即精确对齐参考图！
  const outcome = await runOneToOneLayoutReplica({
    sourceImage: 'asset://mock-12px-shift-ref.png',
    target: 'illustrator',
    channel: 'native-com',
    outputDocumentPath: 'G:\\temp\\converge_test.ai',
    maxRefinementRounds: 2,
    ports: {
      detectHostApps: async () => ({ photoshop: false, coreldraw: false, illustrator: true }),
      detectMcpCapabilities: () => ({ photoshop: [], coreldraw: [], illustrator: [] }),
      analyzeReferenceLayout: async () => ({
        referenceTrimRgba: {
          width: previewW,
          height: previewH,
          data: refRgba,
        },
        candidates: [
          {
            raw: {
              id: 'bg-conv',
              name: '底板',
              role: 'background',
              shapeHint: 'rect',
              boxMm: { xMm: 0, yMm: 0, widthMm: trimW, heightMm: trimH },
            },
            fill: { type: 'solid', colorHex: '#121826' },
            zIndex: 0,
          },
          {
            raw: {
              id: 'hero-conv',
              name: '核心几何图形',
              role: 'logo',
              boxMm: { ...idealBoxMm },
            },
            fillHintHex: '#F59E0B',
            zIndex: 10,
          },
        ],
      }),
      assetPorts: {
        generateVectorSvg: async () => ({
          svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="#F59E0B"/></svg>',
          assetPath: 'G:\\temp\\hero_conv.svg',
        }),
      },
      executeNativeHostJob: async (job) => {
        hostExecuteCount++;
        recordedJobs.push(structuredClone(job));
        return {
          targetApp: 'illustrator',
          documentPath: job.outputDocumentPath,
          previewPngPath: 'G:\\temp\\converge_test.preview.png',
          bytes: 4096,
          warnings: [],
        };
      },
      renderPreviewTrimRgba: async ({ blueprint }) => {
        const hero = blueprint.elements.find((e) => e.id === 'hero-conv');
        return {
          width: previewW,
          height: previewH,
          data: createTrimPreviewRgba(
            previewW,
            previewH,
            trimW,
            trimH,
            [18, 24, 38],
            [{ boxMm: hero.boxMm, rgb: [245, 158, 11] }],
            { dx: 12, dy: 0 }, // 宿主存在 +12px 右偏，需编排器反向修正 xMm 收敛
          ),
        };
      },
    },
  });

  assert.ok(hostExecuteCount >= 2, `12px 偏移必须触发第 2 轮宿主重排，实测执行轮数: ${hostExecuteCount}`);
  assert.ok(outcome.refinementRounds >= 1, 'refinementRounds 须记录至少 1 轮微调');
  assert.ok(outcome.alignmentReport, '必须产出最终叠图对齐评估报告');
  assert.ok(
    outcome.alignmentReport.similarityScore >= 0.99,
    `第 2 轮微调后对齐相似度须收敛至 >= 0.99，实测: ${outcome.alignmentReport.similarityScore}`,
  );
  const round1HeroX = recordedJobs[0].elements.find((e) => e.id === 'hero-conv').xMm;
  const round2HeroX = recordedJobs[1].elements.find((e) => e.id === 'hero-conv').xMm;
  const expectedShiftMm = -12 * (trimW / previewW); // -15.75mm
  assert.ok(
    Math.abs(round2HeroX - round1HeroX - expectedShiftMm) < 1.5,
    `第 2 轮元素 xMm (${round2HeroX}) 应较第 1 轮 (${round1HeroX}) 反向修正约 ${expectedShiftMm}mm`,
  );

  // 补充直接调用 generateBlueprintAssets 的幂等性验证
  const assetCheck = await generateBlueprintAssets(outcome.blueprint);
  assert.equal(assetCheck.blueprint.elements.length, 2);

  passed += 2;
  console.log('PASS [4/5 & 5/5] 12px 预览偏移第 2 轮坐标毫米收敛与素材生成器独立验证通过');
}


{
  const width = 97, height = 83;
  const rgba = Uint8ClampedArray.from({ length: width * height * 4 }, (_, i) => i % 4 === 3 ? 255 : i % 251);
  const png = encodeMinimalRgbaPng(width, height, rgba);
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  assert.equal(view.getUint32(16), width);
  assert.equal(view.getUint32(20), height);
  assert.equal(new DataView(encodeMinimalRgbaPng(2048, 2048).buffer).getUint32(16), 2048);
  assert.deepEqual(await stageHostLayoutAssets([{ id: 'png', fileName: 'photo.png', bytes: png }]), []);

  const sourceImage = 'data:image/png;base64,' + Buffer.from(png).toString('base64');
  const assetResult = await generateBlueprintAssets({
    id: 'preserve', sourceImage, page: { trimWidthMm: 8, trimHeightMm: 7, bleedMm: 3, safeMm: 0, dpi: 100 },
    elements: [{ id: 'photo', name: '摄影', role: 'subject', kind: 'smart-bitmap', visible: true, zIndex: 0,
      boxMm: { xMm: 0, yMm: 0, widthMm: 8, heightMm: 7 }, sourceCropRatio: [0, 0, 1, 1] }],
  });
  assert.deepEqual(assetResult.assetsByElementId.get('photo').bytes, png, '默认资产端口须逐字节保留完整源 PNG');

  const temporary = await fs.mkdtemp(path.join(tmpdir(), 'momo-host-layout-test-'));
  const paths = new Map();
  try {
    const result = await runOneToOneLayoutReplica({
      sourceImage, channel: 'native-com', target: 'illustrator',
      page: { trimWidthMm: 8, trimHeightMm: 7, bleedMm: 3, safeMm: 0, dpi: 100 },
      ports: {
        detectHostApps: async () => ({ illustrator: true, photoshop: false, coreldraw: false }),
        detectMcpCapabilities: () => ({ illustrator: [], photoshop: [], coreldraw: [] }),
        analyzeReferenceLayout: async () => ({
          candidates: [
            { raw: { id: 'photo', role: 'subject', boxMm: { xMm: 0, yMm: 0, widthMm: 8, heightMm: 7 } },
              sourceCropRatio: [0, 0, 1, 1] },
            { raw: { id: 'logo', role: 'logo', boxMm: { xMm: 1, yMm: 1, widthMm: 2, heightMm: 2 } },
              svgContent: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2 2"><circle cx="1" cy="1" r="1"/></svg>' },
          ],
        }),
        stageAssets: async (items) => Promise.all(items.map(async ({ id, fileName, bytes }) => {
          const assetPath = path.join(temporary, fileName);
          paths.set(id, assetPath);
          await fs.writeFile(assetPath, bytes);
          return { id, assetPath, bytes: bytes.length };
        })),
        executeNativeHostJob: async job => {
          assert.equal(job.elements.length, 2);
          for (const el of job.elements) assert.equal(el.assetPath, paths.get(el.id));
          assert.deepEqual(new Uint8Array(await fs.readFile(paths.get('photo'))), png);
          assert.match(await fs.readFile(paths.get('logo'), 'utf8'), /<circle\b/u);
          assert.equal(path.dirname(job.outputDocumentPath), temporary);
          return { targetApp: job.targetApp, bytes: 1, documentPath: job.outputDocumentPath, warnings: [] };
        },
      },
    });
    assert.equal(result.blueprint.elements.find(el => el.id === 'photo').imageAssetPath, paths.get('photo'));
    assert.equal(result.blueprint.elements.find(el => el.id === 'logo').svgAssetPath, paths.get('logo'));
  } finally {
    for (const file of paths.values()) await fs.rm(file, { force: true });
    await fs.rmdir(temporary);
  }

  let link;
  globalThis.document = {
    body: { appendChild: () => {} },
    createElement: () => (link = { click() { this.clicked = true; }, remove() { this.removed = true; } }),
  };
  try {
    assert.deepEqual(await saveOrDownloadOfflinePsd('print.psd', Uint8Array.of(56, 66, 80, 83)), { downloaded: true });
    assert.equal(link.download, 'print.psd');
    assert.ok(link.clicked && link.removed);
    assert.match(link.href, /^blob:/u);
  } finally { delete globalThis.document; }
  passed++;
  console.log('PASS 真实 PNG 编码和原字节保留、宿主临时资产落盘及 PSD 下载入口');
}

{
  const require = createRequire(import.meta.url);
  const esbuild = createRequire(require.resolve('vite/package.json'))('esbuild');
  const built = await esbuild.build({
    stdin: { contents: "export { instantiatePosterSpecOnBoard } from './src/core/assistantReplica';"
      + "export { createFreePosterFromBrief } from './src/core/poster/freePosterSpec';"
      + "export { useBoard } from './src/core/stores/boardStore';"
      + "export { useSettings } from './src/core/stores/settingsStore';"
      + "export { analyzeReferenceWithVisionModel } from './src/core/hostLayout/orchestrator';",
      resolveDir: process.cwd(), loader: 'ts' },
    bundle: true, platform: 'node', format: 'esm', write: false, loader: { '.md': 'text' },
  });
  const { instantiatePosterSpecOnBoard, createFreePosterFromBrief, useBoard, useSettings, analyzeReferenceWithVisionModel } = await import(
    'data:text/javascript;base64,' + Buffer.from(built.outputFiles[0].text).toString('base64')
  );
  const spec = createFreePosterFromBrief({
    brief: '夏日咖啡', aspect: '3:4', headline: '夏日咖啡', subheadline: '冰爽浓郁', cta: '即刻品尝',
    referenceImageUrl: 'data:image/png;base64,iVBORw0KGgo=',
  });
  const boardId = useBoard.getState().activeId;
  // Initialise only the in-memory test store and use the actual fragment command.
  useBoard.setState({ loaded: true });
  const groupId = instantiatePosterSpecOnBoard(useBoard.getState(), spec, { x: 24, y: 48 }, boardId);
  const { nodes, edges } = useBoard.getState();
  const group = nodes.find(n => n.id === groupId);
  assert.equal(group.type, 'group');
  assert.equal(group.data.groupRole, 'posterJob');
  assert.equal(group.data.freePosterSpec.id, spec.id);
  assert.deepEqual(group.position, { x: 24, y: 48 });
  const layers = nodes.filter(n => n.parentId === groupId && n.data.posterLayerId);
  assert.equal(layers.length, spec.layers.length);
  for (const layer of spec.layers) {
    const node = layers.find(n => n.data.posterLayerId === layer.id);
    assert.equal(node.extent, 'parent');
    assert.ok(node.position.x >= 0 && node.position.y >= 0);
    assert.equal(node.data.posterLayerRole, layer.role);
    if (layer.kind === 'text') {
      assert.equal(node.type, 'prompt');
      assert.equal(node.data.text, layer.text);
      assert.equal(node.data.fontSizePt, layer.fontSizePt);
    } else if (layer.kind === 'subject') {
      assert.equal(node.type, 'imageGen');
      assert.deepEqual(validateMediaPrompt(node.data.prompt, { kind: 'image', localCaption: true }), []);
      const reference = nodes.find(n => n.id === edges.find(e => e.target === node.id)?.source);
      assert.equal(reference.data.src, spec.referenceImageUrl);
    } else {
      assert.equal(node.type, 'image');
      assert.match(decodeURIComponent(node.data.src), /<svg\b[\s\S]*<\/svg>$/u);
    }
  }
  passed++;
  console.log('PASS 海报组、相对坐标、可编辑图层和真实生图参考连线');

  const savedState = new Map();
  globalThis.localStorage = { getItem: key => savedState.get(key) ?? null,
    setItem: (key, value) => savedState.set(key, String(value)), removeItem: key => savedState.delete(key) };
  const settings = useSettings.getState().settings;
  const provider = { id: 'vision-test', name: '视觉测试', baseUrl: 'https://vision.invalid/v1', apiKey: '',
    models: { chat: { protocol: 'openai', models: ['gpt-4o'] } } };
  useSettings.setState({ settings: { ...settings, models: { ...settings.models, providers: [provider],
    defaults: { ...settings.models.defaults, chat: 'vision-test::gpt-4o' } } } });
  const source = 'data:image/png;base64,' + Buffer.from(encodeMinimalRgbaPng(1, 1)).toString('base64');
  const request = { sourceImage: source, page: { trimWidthMm: 210, trimHeightMm: 297, bleedMm: 3, safeMm: 5, dpi: 300 } };
  const oldFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async (url, init) => {
    ++calls;
    assert.equal(String(url), 'https://vision.invalid/v1/chat/completions');
    const { messages, model } = JSON.parse(init.body);
    assert.equal(model, 'gpt-4o');
    assert.equal(messages.at(-1).content[0].image_url.url, source);
    const text = JSON.stringify({ title: '视觉分析结果', layers: [
      { name: '主体', role: 'subject', boxMm: { xMm: 50, yMm: 40, widthMm: 105, heightMm: 100 },
        sourceCropRatio: [0.25, 0.2, 0.5, 0.4] },
      { name: '真实文字', role: 'text', text: '今日新品', colorHex: '#FE0199', fontSizePt: 32, bold: true,
        boxMm: { xMm: 5, yMm: 230, widthMm: 190, heightMm: 40 } },
    ] });
    return new Response('data: ' + JSON.stringify({ choices: [{ delta: { content: text } }] }) + '\n\ndata: [DONE]\n\n',
      { headers: { 'content-type': 'text/event-stream' } });
  };
  try {
    const result = await analyzeReferenceWithVisionModel(request);
    assert.equal(calls, 1);
    assert.equal(result.title, '视觉分析结果');
    assert.deepEqual(result.candidates[0].sourceCropRatio, [0.25, 0.2, 0.5, 0.4]);
    assert.equal(result.candidates[1].raw.text, '今日新品');
    assert.equal(result.candidates[1].bold, true);
    assert.equal(result.candidates[1].fontSizePt, 32);

    const fallback = await analyzeReferenceWithVisionModel({ ...request, visionModelKey: 'momo-test::mock' });
    assert.equal(calls, 1, '测试服务商不能提交视觉请求或静默切换模型');
    assert.equal(fallback.candidates.length, 1);
    assert.equal(fallback.candidates[0].imageSrc, source);
    assert.equal(fallback.warnings[0].code, 'ANALYSIS_FALLBACK');
  } finally {
    globalThis.fetch = oldFetch;
    useSettings.setState({ settings });
  }
  passed++;
  console.log('PASS 默认视觉端口完成真实多模态请求构造、流式响应解析和无模型回退');
}
console.log(`ALL PASSED: test-host-layout-orchestrator (${passed}/8 suites green)`);
