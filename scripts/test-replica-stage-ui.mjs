/**
 * Wave 2 - (`ReplicaLayoutDrawer` & `InlineLayerStage`) 静态懒加载边界与组件逻辑/渲染测试
 * 运行方式：node scripts/test-replica-stage-ui.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const require = createRequire(import.meta.url);
let esbuild;
try {
  esbuild = require('esbuild');
} catch (error) {
  if (error.code !== 'MODULE_NOT_FOUND') throw error;
  esbuild = createRequire(require.resolve('vite/package.json'))('esbuild');
}

const ROOT = process.cwd();

function abs(relPath) {
  return path.resolve(ROOT, relPath);
}

function readUtf8(relPath) {
  const full = abs(relPath);
  assert.ok(fs.existsSync(full), `缺少目标文件: ${relPath}`);
  return fs.readFileSync(full, 'utf8');
}

/**
 * 解析 TSX 文件中的顶层静态 import 路径与动态 import() 调用路径
 */
function collectImportsFromTsx(relPath) {
  const code = readUtf8(relPath);
  const sf = ts.createSourceFile(relPath, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const staticImports = [];
  const dynamicImports = [];
  const lazyImports = [];

  function visit(node) {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const isTypeOnly = Boolean(node.importClause?.isTypeOnly);
      if (!isTypeOnly) {
        staticImports.push(node.moduleSpecifier.text);
      }
    }
    if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments.length >= 1 &&
      ts.isStringLiteral(node.arguments[0])
    ) {
      dynamicImports.push(node.arguments[0].text);
    }
    if (
      ts.isCallExpression(node) &&
      ((ts.isIdentifier(node.expression) && node.expression.text === 'lazy') ||
        (ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'lazy'))
    ) {
      const argText = node.arguments[0]?.getText(sf) ?? '';
      lazyImports.push(argText);
    }
    ts.forEachChild(node, visit);
  }

  visit(sf);
  return { code, staticImports, dynamicImports, lazyImports };
}

// ============================================================================
// 1. 静态源码守卫断言：100% React.lazy 动态引入，零首屏主包静态污染
// ============================================================================
function testStaticLazyBoundaries() {
  const requiredFiles = [
    'src/modules/canvas/ReplicaLayoutDrawer.tsx',
    'src/modules/canvas/InlineLayerStage.tsx',
    'src/modules/canvas/replicaLayout.css',
    'src/modules/canvas/NodeEditMenu.tsx',
    'src/modules/canvas/nodes/GroupNode.tsx',
  ];
  for (const file of requiredFiles) {
    assert.ok(fs.existsSync(abs(file)), `文件必须存在: ${file}`);
  }

  // 检查 NodeEditMenu.tsx
  const menuInfo = collectImportsFromTsx('src/modules/canvas/NodeEditMenu.tsx');
  for (const spec of menuInfo.staticImports) {
    assert.ok(
      !spec.includes('ReplicaLayoutDrawer'),
      `NodeEditMenu.tsx 严禁静态导入 ReplicaLayoutDrawer: ${spec}`,
    );
    assert.ok(
      !spec.includes('InlineLayerStage'),
      `NodeEditMenu.tsx 严禁静态导入 InlineLayerStage: ${spec}`,
    );
    assert.ok(
      !spec.includes('replicaLayout.css'),
      `NodeEditMenu.tsx 严禁静态导入 replicaLayout.css: ${spec}`,
    );
  }
  assert.ok(
    menuInfo.lazyImports.some((txt) => txt.includes('ReplicaLayoutDrawer')),
    'NodeEditMenu.tsx 必须通过 lazy(() => import(...)) 动态加载 ReplicaLayoutDrawer',
  );
  assert.ok(
    menuInfo.code.includes('1:1 还原排版'),
    'NodeEditMenu.tsx 创作分区必须提供「1:1 还原排版」入口',
  );
  assert.ok(
    menuInfo.code.includes('选格高清'),
    'NodeEditMenu.tsx 整理分区必须提供「选格高清」入口',
  );

  // 检查 GroupNode.tsx
  const groupInfo = collectImportsFromTsx('src/modules/canvas/nodes/GroupNode.tsx');
  for (const spec of groupInfo.staticImports) {
    assert.ok(
      !spec.includes('InlineLayerStage'),
      `GroupNode.tsx 严禁静态导入 InlineLayerStage: ${spec}`,
    );
    assert.ok(
      !spec.includes('ReplicaLayoutDrawer'),
      `GroupNode.tsx 严禁静态导入 ReplicaLayoutDrawer: ${spec}`,
    );
    assert.ok(
      !spec.includes('replicaLayout.css'),
      `GroupNode.tsx 严禁静态导入 replicaLayout.css: ${spec}`,
    );
  }
  assert.ok(
    groupInfo.lazyImports.some((txt) => txt.includes('InlineLayerStage')),
    'GroupNode.tsx 必须通过 lazy(() => import(...)) 动态加载 InlineLayerStage',
  );
  assert.ok(
    groupInfo.code.includes('原位图层舞台'),
    'GroupNode.tsx 组头工具栏必须提供「原位图层舞台」开关按钮',
  );

  // 检查懒加载组件内部导入 replicaLayout.css 且动态解耦
  const drawerInfo = collectImportsFromTsx('src/modules/canvas/ReplicaLayoutDrawer.tsx');
  assert.ok(
    drawerInfo.staticImports.includes('./replicaLayout.css'),
    'ReplicaLayoutDrawer.tsx 应在懒加载模块内导入 ./replicaLayout.css',
  );
  assert.ok(
    drawerInfo.dynamicImports.some((d) => d.includes('platform/hostLayout')),
    'ReplicaLayoutDrawer.tsx 应动态 import("../../platform/hostLayout") 探测宿主',
  );
  assert.ok(
    drawerInfo.dynamicImports.some((d) => d.includes('hostLayout/orchestrator')),
    'ReplicaLayoutDrawer.tsx 应动态 import("../../core/hostLayout/orchestrator") 执行排版',
  );

  const stageInfo = collectImportsFromTsx('src/modules/canvas/InlineLayerStage.tsx');
  assert.ok(
    stageInfo.staticImports.includes('./replicaLayout.css'),
    'InlineLayerStage.tsx 应在懒加载模块内导入 ./replicaLayout.css',
  );
  assert.ok(
    stageInfo.dynamicImports.some((d) => d.includes('core/nodeEdit')),
    'InlineLayerStage.tsx 应动态 import("../../core/nodeEdit") 调用 redrawElementImage',
  );

  // 检查 CSS 使用 theme.css 设计令牌（兼容 light / dark / black 三主题）
  const cssCode = readUtf8('src/modules/canvas/replicaLayout.css');
  for (const token of ['--panel', '--text-1', '--text-2', '--border', '--accent', '--sp-2', '--sp-3']) {
    assert.ok(cssCode.includes(token), `replicaLayout.css 应复用主题设计令牌 ${token}`);
  }
}

// ============================================================================
// 2. 用 esbuild 内存打包懒加载组件并在 Node 中执行纯逻辑与 SSR 渲染验证
// ============================================================================
async function bundleComponentForTest(entryRelPath, mockBoardState) {
  const entryAbs = abs(entryRelPath);
  const reactUrl = pathToFileURL(require.resolve('react')).href;
  const jsxRuntimeUrl = pathToFileURL(require.resolve('react/jsx-runtime')).href;
  const reactDomUrl = pathToFileURL(require.resolve('react-dom')).href;

  globalThis.__TEST_BOARD_STATE__ = mockBoardState;

  const result = await esbuild.build({
    entryPoints: [entryAbs],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'browser',
    target: 'esnext',
    jsx: 'automatic',
    plugins: [
      {
        name: 'test-isolation-stubs',
        setup(build) {
          build.onResolve({ filter: /\.css$/ }, (args) => ({
            path: args.path,
            namespace: 'css-stub',
          }));
          build.onLoad({ filter: /.*/, namespace: 'css-stub' }, () => ({
            contents: 'export default {};',
            loader: 'js',
          }));

          build.onResolve({ filter: /^react$/ }, () => ({ path: reactUrl, external: true }));
          build.onResolve({ filter: /^react\/jsx-runtime$/ }, () => ({
            path: jsxRuntimeUrl,
            external: true,
          }));
          build.onResolve({ filter: /^react-dom$/ }, () => ({ path: reactDomUrl, external: true }));

          build.onResolve(
            {
              filter:
                /(?:stores\/boardStore|stores\/uiStore|stores\/assetStore|stores\/settingsStore|services\/assetFiles|elementSplit|nodeEdit|platform\/hostLayout|hostLayout\/orchestrator|maskCanvas|imageInfo|utils)$/,
            },
            (args) => ({
              path: args.path,
              namespace: 'runtime-stub',
            }),
          );

          build.onLoad({ filter: /.*/, namespace: 'runtime-stub' }, (args) => {
            if (args.path.endsWith('boardStore')) {
              return {
                loader: 'js',
                contents: `
                  const getState = () => globalThis.__TEST_BOARD_STATE__;
                  export function useBoard(selector) {
                    return selector ? selector(getState()) : getState();
                  }
                  useBoard.getState = getState;
                  useBoard.subscribe = () => () => {};
                `,
              };
            }
            if (args.path.endsWith('uiStore')) {
              return {
                loader: 'js',
                contents: `
                  export function toast() {}
                  export function pushError() {}
                  export function useUi(selector) {
                    const s = {};
                    return selector ? selector(s) : s;
                  }
                  useUi.getState = () => ({ addGallery() {} });
                `,
              };
            }
            if (args.path.endsWith('assetStore')) {
              return {
                loader: 'js',
                contents: `
                  export const useAssets = { getState: () => ({ collect: async () => ({ id: 'a1' }) }) };
                `,
              };
            }
            if (args.path.endsWith('settingsStore')) {
              return {
                loader: 'js',
                contents: `
                  export function useSettings(selector) {
                    const s = { settings: { models: { providers: [], defaults: {} } } };
                    return selector ? selector(s) : s;
                  }
                  useSettings.getState = () => ({ settings: { models: { providers: [], defaults: {} } } });
                `,
              };
            }
            if (args.path.endsWith('assetFiles')) {
              return {
                loader: 'js',
                contents: `export const assetUrl = (p) => p;`,
              };
            }
            if (args.path.endsWith('elementSplit')) {
              return {
                loader: 'js',
                contents: `export async function composeLayerGroup() {}`,
              };
            }
            if (args.path.endsWith('nodeEdit')) {
              return {
                loader: 'js',
                contents: `
                  export const nodeMainImage = (n) => n?.data?.src ?? n?.data?.result ?? '';
                  export async function redrawElementImage() {}
                `,
              };
            }
            if (args.path.endsWith('platform/hostLayout')) {
              return {
                loader: 'js',
                contents: `
                  export async function detectHostLayoutApps() {
                    return { photoshop: true, coreldraw: false, illustrator: true };
                  }
                `,
              };
            }
            if (args.path.endsWith('hostLayout/orchestrator')) {
              return {
                loader: 'js',
                contents: `
                  export async function runOneToOneLayoutReplica(input) {
                    return {
                      blueprint: { id: 'bp_1', page: input.page, elements: [] },
                      adjustments: [],
                      warnings: [],
                      channelUsed: 'offline-file',
                      target: input.target,
                      psdVerified: true,
                      summaryText: '测试排版完成',
                    };
                  }
                `,
              };
            }
            if (args.path.endsWith('maskCanvas')) {
              return {
                loader: 'js',
                contents: `export async function loadImg() { throw new Error('DOM Image stub'); }`,
              };
            }
            if (args.path.endsWith('imageInfo')) {
              return {
                loader: 'js',
                contents: `export async function imageDims() { return { w: 1200, h: 1600 }; }`,
              };
            }
            return {
              loader: 'js',
              contents: `
                export const isTauri = false;
                export const uid = (len = 8) => 'id_' + String(len);
                export const errMsg = (e) => (e instanceof Error ? e.message : String(e));
              `,
            };
          });
        },
      },
    ],
  });

  const bundledJs = result.outputFiles[0].text;
  const dataUrl = `data:text/javascript;base64,${Buffer.from(bundledJs, 'utf8').toString('base64')}`;
  return import(dataUrl);
}

// ============================================================================
// 3. 测试 ReplicaLayoutDrawer 纯逻辑与双 Tab 渲染树
// ============================================================================
async function testReplicaLayoutDrawerModule() {
  const React = await import('react');
  const { renderToStaticMarkup } = await import('react-dom/server');

  const mockState = {
    activeId: 'b_test',
    nodes: [
      {
        id: 'node_img_1',
        type: 'image',
        position: { x: 100, y: 120 },
        data: { status: 'done', src: 'data:image/png;base64,iVBORw0KGgo=', name: '测试海报原图' },
      },
    ],
    edges: [],
    updateData() {},
    addNode() {
      return 'n_new';
    },
    connectNodes() {},
    onNodesChange() {},
    groupSelected() {},
    placeGroupMembers() {},
  };

  const drawerMod = await bundleComponentForTest(
    'src/modules/canvas/ReplicaLayoutDrawer.tsx',
    mockState,
  );
  const ReplicaLayoutDrawer = drawerMod.default;
  assert.equal(typeof ReplicaLayoutDrawer, 'function', 'ReplicaLayoutDrawer 默认导出必须为组件函数');

  const initDraft = drawerMod.createInitialReplicaDraftState();
  assert.equal(initDraft.pageSpec.bleedMm, 3, '默认出血必须为 3mm');
  assert.equal(initDraft.pageSpec.safeMm, 5, '默认安全边距必须为 5mm');
  assert.equal(initDraft.pageSpec.dpi, 300, '默认分辨率必须为 300 DPI');

  for (const bleed of [0, 2, 3, 5]) {
    const updated = drawerMod.applyReplicaPagePatch(initDraft.pageSpec, { bleedMm: bleed });
    assert.equal(updated.bleedMm, bleed, `切换出血档位 ${bleed}mm 必须生效`);
    assert.equal(updated.safeMm, 5, '切换出血档位不应意外重置安全边距');
  }

  const posterSpec = drawerMod.applyReplicaPagePatch(initDraft.pageSpec, {
    presetId: 'poster-60x90cm',
  });
  assert.equal(posterSpec.trimWidthMm, 600);
  assert.equal(posterSpec.trimHeightMm, 900);
  assert.equal(posterSpec.bleedMm, 3);

  const guides = drawerMod.computeReplicaGuideOverlayGeometry(initDraft.pageSpec);
  assert.equal(guides.bleedLabel, '出血 -3mm');
  assert.equal(guides.trimLabel, 'Trim 210×297mm');
  assert.equal(guides.safeLabel, '安全线 +5mm');
  assert.ok(
    guides.trimRectPct.left > 0 && guides.safeRectPct.left > guides.trimRectPct.left,
    '内缩安全框必须位于成品裁切框内部，裁切框必须位于外扩出血框内部',
  );

  assert.equal(drawerMod.formatReplicaRouteBadge('parametric-vector'), '原生矢量');
  assert.equal(drawerMod.formatReplicaRouteBadge('svg-vector'), 'SVG 曲线');
  assert.equal(drawerMod.formatReplicaRouteBadge('smart-bitmap'), '超分智能对象');
  assert.equal(drawerMod.formatReplicaRouteBadge('editable-text'), '可编辑活字');

  let picked = [];
  picked = drawerMod.toggleGridCellSelection(picked, 4, 9);
  picked = drawerMod.toggleGridCellSelection(picked, 0, 9);
  picked = drawerMod.toggleGridCellSelection(picked, 8, 9);
  assert.deepEqual(picked, [4, 0, 8], '宫格多选应保留用户点击先后顺序');
  picked = drawerMod.toggleGridCellSelection(picked, 0, 9);
  assert.deepEqual(picked, [4, 8], '再次点击已选宫格应取消选中');

  const rects = drawerMod.planSelectedGridCellCrops(1800, 1800, '3x3', [0, 4, 8], 2);
  assert.equal(rects.length, 3);
  assert.deepEqual(
    { x: rects[0].x, y: rects[0].y, w: rects[0].width, h: rects[0].height },
    { x: 0, y: 0, w: 598, h: 598 },
    '左上角格应贴齐外边缘并在右/下内侧扣除 2px 白线容差',
  );
  assert.deepEqual(
    { x: rects[1].x, y: rects[1].y, w: rects[1].width, h: rects[1].height },
    { x: 602, y: 602, w: 596, h: 596 },
    '中心格四边均相邻，每边各扣 2px 白线容差',
  );

  const htmlReplica = renderToStaticMarkup(
    React.createElement(ReplicaLayoutDrawer, {
      id: 'node_img_1',
      initialTab: 'replica',
      inlineForTest: true,
      onClose: () => {},
    }),
  );
  for (const expectedText of [
    '1:1 还原排版',
    'Photoshop (智能对象 PSD)',
    'CorelDRAW (.cdr 矢量优先)',
    'Illustrator (.ai 矢量优先)',
    '仅导出离线智能对象 PSD',
    '出血 -3mm',
    'Trim 210×297mm',
    '安全线 +5mm',
    '0mm',
    '2mm',
    '3mm',
    '5mm',
  ]) {
    assert.ok(
      htmlReplica.includes(expectedText),
      `Tab A 渲染树缺少关键内容: "${expectedText}"`,
    );
  }

  const htmlGrid = renderToStaticMarkup(
    React.createElement(ReplicaLayoutDrawer, {
      id: 'node_img_1',
      initialTab: 'grid-upscale',
      inlineForTest: true,
      onClose: () => {},
    }),
  );
  for (const expectedText of [
    '宫格选格高清',
    '2×2',
    '3×3',
    '4×4',
    '原图超清',
    '更多细节',
    '2x',
    '4x',
    '一键裁切并超分入组',
  ]) {
    assert.ok(
      htmlGrid.includes(expectedText),
      `Tab B 渲染树缺少关键内容: "${expectedText}"`,
    );
  }
}

// ============================================================================
// 4. 测试 InlineLayerStage 纯逻辑（调序 / 翻转 / 拖拽缩放 / 0 积分合成）与渲染树
// ============================================================================
async function testInlineLayerStageModule() {
  const React = await import('react');
  const { renderToStaticMarkup } = await import('react-dom/server');

  const mockGroupState = {
    activeId: 'b_stage',
    nodes: [
      {
        id: 'grp_1',
        type: 'group',
        position: { x: 0, y: 0 },
        data: {
          status: 'idle',
          layerGroup: true,
          artboard: {
            widthMm: 210,
            heightMm: 297,
            dpi: 300,
            bleedMm: 3,
            safeMm: 5,
            scale: 1,
            background: '#ffffff',
          },
          posterLayerOrder: ['layer_bg', 'layer_mid', 'layer_top'],
        },
      },
      {
        id: 'layer_bg',
        type: 'image',
        parentId: 'grp_1',
        position: { x: 24, y: 56 },
        data: {
          status: 'done',
          name: '深蓝底图',
          src: 'data:image/png;base64,iVBORw0KGgo=',
          elemMeta: { role: 'decoration', box: [0, 0, 1, 1] },
        },
      },
      {
        id: 'layer_mid',
        type: 'image',
        parentId: 'grp_1',
        position: { x: 120, y: 120 },
        data: {
          status: 'done',
          name: '产品主体',
          src: 'data:image/png;base64,iVBORw0KGgo=',
          elemMeta: { role: 'subject', box: [0.2, 0.25, 0.5, 0.5] },
        },
      },
      {
        id: 'layer_top',
        type: 'image',
        parentId: 'grp_1',
        position: { x: 180, y: 80 },
        data: {
          status: 'done',
          name: '顶部主标题',
          src: 'data:image/png;base64,iVBORw0KGgo=',
          elemMeta: { role: 'text', text: '新品首发', box: [0.15, 0.08, 0.7, 0.14] },
        },
      },
    ],
    edges: [],
    updateData() {},
    addNode() {
      return 'n_comp';
    },
  };

  const stageMod = await bundleComponentForTest(
    'src/modules/canvas/InlineLayerStage.tsx',
    mockGroupState,
  );
  const InlineLayerStage = stageMod.default;
  assert.equal(typeof InlineLayerStage, 'function', 'InlineLayerStage 默认导出必须为组件函数');

  const baseOrder = ['layer_bg', 'layer_mid', 'layer_top'];
  assert.deepEqual(
    stageMod.reorderStageLayerIds(baseOrder, 'layer_mid', 'up'),
    ['layer_bg', 'layer_top', 'layer_mid'],
    '上移一层应向顶层推进一位',
  );
  assert.deepEqual(
    stageMod.reorderStageLayerIds(baseOrder, 'layer_mid', 'down'),
    ['layer_mid', 'layer_bg', 'layer_top'],
    '下移一层应向底层后退一位',
  );
  assert.deepEqual(
    stageMod.reorderStageLayerIds(baseOrder, 'layer_bg', 'top'),
    ['layer_mid', 'layer_top', 'layer_bg'],
    '置顶应移至顶层末尾',
  );
  assert.deepEqual(
    stageMod.reorderStageLayerIds(baseOrder, 'layer_top', 'bottom'),
    ['layer_top', 'layer_bg', 'layer_mid'],
    '置底应移至底层开头',
  );

  const flip0 = { flipX: false, flipY: false };
  const flip1 = stageMod.toggleLayerFlipState(flip0, 'x');
  assert.deepEqual(flip1, { flipX: true, flipY: false });
  const flip2 = stageMod.toggleLayerFlipState(flip1, 'y');
  assert.deepEqual(flip2, { flipX: true, flipY: true });
  const flip3 = stageMod.toggleLayerFlipState(flip2, 'x');
  assert.deepEqual(flip3, { flipX: false, flipY: true });

  const movedBox = stageMod.translateLayerBox([0.2, 0.25, 0.4, 0.3], 0.1, -0.05);
  assert.ok(Math.abs(movedBox[0] - 0.3) < 1e-4 && Math.abs(movedBox[1] - 0.2) < 1e-4);
  assert.ok(Math.abs(movedBox[2] - 0.4) < 1e-4 && Math.abs(movedBox[3] - 0.3) < 1e-4);

  const origBox = [0.2, 0.2, 0.4, 0.2];
  const scaledSe = stageMod.scaleLayerBoxFromCorner(origBox, 'se', 0.2, 0.1);
  assert.ok(Math.abs(scaledSe[0] - 0.2) < 1e-4 && Math.abs(scaledSe[1] - 0.2) < 1e-4, '拖右下角时左上角锚点固定');
  assert.ok(
    Math.abs(scaledSe[2] / scaledSe[3] - 2) < 1e-3,
    `四角手柄缩放必须严格保持原宽高比 2:1，当前 ${scaledSe[2]} / ${scaledSe[3]}`,
  );
  assert.ok(scaledSe[2] > 0.55, '向外拖右下角应放大图层尺寸');

  const bgRgba = new Uint8ClampedArray(4 * 4 * 4);
  for (let i = 0; i < 16; i++) {
    bgRgba[i * 4] = 0;
    bgRgba[i * 4 + 1] = 0;
    bgRgba[i * 4 + 2] = 200;
    bgRgba[i * 4 + 3] = 255;
  }
  const fgRgba = new Uint8ClampedArray([
    250, 0, 0, 255,
    0, 250, 0, 255,
  ]);

  const compNormal = stageMod.compositeStageLayersRgba(
    [
      { rgba: bgRgba, width: 4, height: 4, box: [0, 0, 1, 1], visible: true },
      { rgba: fgRgba, width: 2, height: 1, box: [0.25, 0.5, 0.5, 0.25], visible: true, flipX: false, flipY: false },
    ],
    4,
    4,
  );
  const pxAt = (buf, x, y) => {
    const o = (y * 4 + x) * 4;
    return [buf[o], buf[o + 1], buf[o + 2], buf[o + 3]];
  };
  assert.deepEqual(pxAt(compNormal, 0, 0), [0, 0, 200, 255], '未覆盖区保持底图纯蓝');
  assert.deepEqual(pxAt(compNormal, 1, 2), [250, 0, 0, 255], '未翻转前景左格为红');
  assert.deepEqual(pxAt(compNormal, 2, 2), [0, 250, 0, 255], '未翻转前景右格为绿');

  const compFlipX = stageMod.compositeStageLayersRgba(
    [
      { rgba: bgRgba, width: 4, height: 4, box: [0, 0, 1, 1], visible: true },
      { rgba: fgRgba, width: 2, height: 1, box: [0.25, 0.5, 0.5, 0.25], visible: true, flipX: true, flipY: false },
    ],
    4,
    4,
  );
  assert.deepEqual(pxAt(compFlipX, 1, 2), [0, 250, 0, 255], 'flipX 后左格镜像为绿');
  assert.deepEqual(pxAt(compFlipX, 2, 2), [250, 0, 0, 255], 'flipX 后右格镜像为红');

  const compHidden = stageMod.compositeStageLayersRgba(
    [
      { rgba: bgRgba, width: 4, height: 4, box: [0, 0, 1, 1], visible: true },
      { rgba: fgRgba, width: 2, height: 1, box: [0.25, 0.5, 0.5, 0.25], visible: false, flipX: false, flipY: false },
    ],
    4,
    4,
  );
  assert.deepEqual(pxAt(compHidden, 1, 2), [0, 0, 200, 255], '隐藏图层不参与 0 积分合成');

  const stageHtml = renderToStaticMarkup(
    React.createElement(InlineLayerStage, {
      groupId: 'grp_1',
      onClose: () => {},
    }),
  );
  for (const expectedText of [
    '原位图层舞台',
    '深蓝底图',
    '产品主体',
    '顶部主标题',
    '水平翻转',
    '垂直翻转',
    '上移',
    '下移',
    '置顶',
    '置底',
    '重绘当前层',
    '0 积分',
  ]) {
    assert.ok(
      stageHtml.includes(expectedText),
      `InlineLayerStage 渲染树缺少关键控件文本: "${expectedText}"`,
    );
  }
}

async function main() {
  testStaticLazyBoundaries();
  await testReplicaLayoutDrawerModule();
  await testInlineLayerStageModule();

  const drawerMod = await bundleComponentForTest('src/modules/canvas/ReplicaLayoutDrawer.tsx', {
    activeId: 'b_test',
    nodes: [{ id: 'n1', type: 'image', position: { x: 0, y: 0 }, data: { status: 'done', src: 'data:image/png;base64,iVBORw0KGgo=' } }],
    edges: [],
  });
  assert.equal(drawerMod.formatAlignmentScoreLabel(0.986), '98.6 分', '0..1 对齐相似度应格式化为百分制评分');
  assert.equal(drawerMod.formatAlignmentScoreLabel(95.24), '95.2 分', '0..100 评分应兼容展示');

  console.log('PASS scripts/test-replica-stage-ui.mjs 全部静态懒加载守卫与组件/像素测试通过');
}

main().catch((err) => {
  console.error('FAIL scripts/test-replica-stage-ui.mjs:', err);
  process.exit(1);
});
