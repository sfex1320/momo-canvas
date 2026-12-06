/**
 * 工业级 PSD 智能对象、原生矢量形状与出血/安全参考线编码器单元测试
 * 纯离线 Node 环境执行，不依赖 DOM Canvas，不启动任何桌面软件。
 */
import assert from 'node:assert/strict';
import { crc32, deflateSync } from 'node:zlib';
import { readPsd, writePsdUint8Array } from 'ag-psd';
import {
  buildPageGuidesPx,
  buildSmartPsd,
  verifySmartPsdBytes,
} from '../src/core/psdSmartCodec.ts';

/** 计算字节数组的 SHA-256 十六进制摘要（Web Crypto） */
async function sha256Hex(bytes) {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', copy);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** 在大字节数组中查找子序列首次出现的偏移位置 */
function findSubarrayOffset(haystack, needle) {
  outer: for (let i = 0; i <= haystack.length - needle.length; i++) {
    for (let j = 0; j < needle.length; j++) {
      if (haystack[i + j] !== needle[j]) continue outer;
    }
    return i;
  }
  return -1;
}

/** 构造合法最小 PNG 字节流（带自定义特征载荷供 SHA-256 唯一性验证） */
function createSamplePngBytes() {
  const chunk = (tag, payload) => {
    const bytes = Buffer.alloc(payload.length + 12);
    bytes.writeUInt32BE(payload.length);
    bytes.write(tag, 4, 'ascii');
    bytes.set(payload, 8);
    bytes.writeUInt32BE(crc32(bytes.subarray(4, -4)), bytes.length - 4);
    return bytes;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(1200, 0);
  header.writeUInt32BE(1600, 4);
  header.set([8, 6], 8);
  const density = Buffer.alloc(9);
  density.writeUInt32BE(11811, 0);
  density.writeUInt32BE(11811, 4);
  density[8] = 1;
  const rows = Buffer.alloc((1200 * 4 + 1) * 1600);
  for (let y = 0; y < 1600; y++) rows.fill(Buffer.from([42, 168, 224, 255]), y * 4801 + 1, (y + 1) * 4801);
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header), chunk('pHYs', density),
    chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0)),
  ]);
}

function preview(width, height, rgba) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < data.length; i += 4) data.set(rgba, i);
  return { width, height, data };
}

const passedSuites = [];
async function runCase(title, fn) {
  await fn();
  passedSuites.push(title);
  console.log(`通过：${title}`);
}

// 1. 出血线 + 安全线精确像素坐标与防 32 倍率错位验证 + 4 类全图层往返无损读回校验
await runCase('3mm出血(35px)+5mm安全线(59px)精确8条参考线及智能对象/矢量/文字/像素全层无损往返', async () => {
  const page = {
    trimWidthPx: 400,
    trimHeightPx: 600,
    bleedPx: 35,
    safePx: 59,
    dpi: 300,
  };

  const guides = buildPageGuidesPx(page);
  assert.equal(guides.length, 8, '出血+安全边距应生成 8 条参考线');
  assert.deepEqual(
    guides.map((g) => g.location),
    [35, 435, 35, 635, 94, 376, 94, 576],
    '参考线像素位置必须精确等于预期（禁止乘 32）',
  );
  assert.deepEqual(
    guides.map((g) => g.direction),
    ['vertical', 'vertical', 'horizontal', 'horizontal', 'vertical', 'vertical', 'horizontal', 'horizontal'],
  );
  assert.deepEqual(
    guides.map((g) => g.kind),
    ['trim', 'trim', 'trim', 'trim', 'safe', 'safe', 'safe', 'safe'],
  );

  const svgText = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 60"><rect width="120" height="60" rx="12" fill="#FF5500"/><circle cx="60" cy="30" r="18" fill="#FFFFFF"/></svg>';
  const svgBytes = new TextEncoder().encode(svgText);
  const pngBytes = createSamplePngBytes();

  const pixelBuf = new Uint8ClampedArray(80 * 50 * 4);
  for (let i = 0; i < pixelBuf.length; i += 4) {
    pixelBuf[i] = 42;
    pixelBuf[i + 1] = 168;
    pixelBuf[i + 2] = 224;
    pixelBuf[i + 3] = 255;
  }

  const { bytes, manifest } = await buildSmartPsd({
    page,
    layers: [
      {
        kind: 'vector-shape',
        name: '出血底板圆角矩形',
        left: 0,
        top: 0,
        width: 470,
        height: 670,
        shape: 'round-rect',
        cornerRadiusPx: 24,
        fill: { type: 'solid', r: 18, g: 24, b: 38 },
      },
      {
        kind: 'vector-shape',
        name: '渐变装饰椭圆',
        left: 95,
        top: 120,
        width: 280,
        height: 180,
        shape: 'ellipse',
        fill: {
          type: 'linear-gradient',
          angleDeg: 135,
          stops: [
            { offset: 0, r: 255, g: 120, b: 64 },
            { offset: 1, r: 138, g: 68, b: 255 },
          ],
        },
        stroke: { r: 255, g: 255, b: 255, widthPx: 2 },
      },
      {
        kind: 'smart-object',
        name: '品牌矢量Logo',
        left: 94,
        top: 94,
        width: 120,
        height: 60,
        fileName: 'brand-logo.svg',
        fileKind: 'svg',
        fileBytes: svgBytes,
        previewImageData: preview(120, 60, [255, 85, 0, 255]),
        intrinsicWidth: 240,
        intrinsicHeight: 120,
      },
      {
        kind: 'smart-object',
        name: '300DPI超分产品主体',
        left: 115,
        top: 220,
        width: 240,
        height: 300,
        fileName: 'product-sr-4x.png',
        fileKind: 'png',
        fileBytes: pngBytes,
        previewImageData: preview(240, 300, [42, 168, 224, 255]),
        intrinsicWidth: 1200,
        intrinsicHeight: 1600,
      },
      {
        kind: 'pixel',
        name: '局部光泽位图层',
        left: 100,
        top: 520,
        width: 80,
        height: 50,
        opacity: 0.85,
        imageData: { width: 80, height: 50, data: pixelBuf },
      },
      {
        kind: 'editable-text',
        name: '主标题文案',
        left: 94,
        top: 530,
        width: 282,
        height: 44,
        text: 'MOMO 年度盛典\n限时尊享',
        postScriptName: 'MicrosoftYaHei-Bold',
        fontSizePx: 32,
        previewImageData: preview(282, 44, [255, 246, 234, 220]),
        color: { r: 255, g: 246, b: 234 },
        align: 'center',
        lineHeightPx: 40,
        tracking: 20,
        fauxBold: true,
      },
    ],
  });

  assert.equal(manifest.width, 470);
  assert.equal(manifest.height, 670);
  assert.equal(manifest.dpi, 300);

  // 直接用 ag-psd 原始读取验证底层二进制结构
  const psd = readPsd(bytes, {
    useImageData: true,
    skipLinkedFilesData: false,
    skipThumbnail: true,
  });
  assert.equal(psd.width, 470);
  assert.equal(psd.height, 670);
  assert.equal(psd.imageResources?.resolutionInfo?.horizontalResolution, 300);

  const readGuides = psd.imageResources?.gridAndGuidesInformation?.guides ?? [];
  assert.deepEqual(
    readGuides.map((g) => g.location),
    [35, 435, 35, 635, 94, 376, 94, 576],
    '读回参考线不能出现 32 倍率错位',
  );

  // 验证两个内嵌智能对象字节流与 SHA-256 100% 无损保留
  assert.equal(psd.linkedFiles?.length, 2, 'psd.linkedFiles 必须包含 2 个内嵌文件');
  const expectedSvgHash = await sha256Hex(svgBytes);
  const expectedPngHash = await sha256Hex(pngBytes);

  const children = psd.children ?? [];
  assert.equal(children.length, 6);

  // 圆角矩形矢量形状层校验（含贝塞尔锚点像素坐标无归一化/翻转偏差校验）
  const roundRectLayer = children[0];
  assert.equal(roundRectLayer.vectorMask?.paths.length, 1);
  assert.equal(roundRectLayer.vectorMask?.paths[0].knots.length, 8, '圆角矩形应包含 8 个贝塞尔节点');
  assert.ok(Math.abs(roundRectLayer.vectorMask.paths[0].knots[0].points[2] - 24) < 0.02, '圆角起点 X 应为 24px');
  assert.ok(Math.abs(roundRectLayer.vectorMask.paths[0].knots[0].points[3] - 0) < 0.02, '圆角起点 Y 应为 0px');
  assert.equal(roundRectLayer.vectorFill?.type, 'color');

  // 线性渐变椭圆矢量形状层校验
  const ellipseLayer = children[1];
  assert.equal(ellipseLayer.vectorMask?.paths.length, 1);
  assert.equal(ellipseLayer.vectorMask?.paths[0].knots.length, 4, '椭圆应包含 4 个对称平滑节点');
  assert.ok(Math.abs(ellipseLayer.vectorMask.paths[0].knots[0].points[2] - 235) < 0.02, '椭圆顶锚点 X 应为 235px');
  assert.ok(Math.abs(ellipseLayer.vectorMask.paths[0].knots[0].points[3] - 120) < 0.02, '椭圆顶锚点 Y 应为 120px');
  assert.equal(ellipseLayer.vectorFill?.type, 'solid');
  assert.equal(ellipseLayer.vectorStroke?.strokeEnabled, true);

  // SVG 智能对象校验
  const svgLayer = children[2];
  assert.equal(svgLayer.placedLayer?.type, 'vector');
  assert.deepEqual(svgLayer.placedLayer?.transform, [94, 94, 214, 94, 214, 154, 94, 154]);
  const linkedSvg = psd.linkedFiles.find((f) => f.id === svgLayer.placedLayer?.id);
  assert.ok(linkedSvg?.data, 'SVG 智能对象必须保留内嵌原始字节');
  assert.equal(await sha256Hex(linkedSvg.data), expectedSvgHash);

  // PNG 智能对象校验
  const pngLayer = children[3];
  assert.equal(pngLayer.placedLayer?.type, 'raster');
  assert.deepEqual(pngLayer.placedLayer.resolution, { units: 'Density', value: 300 });
  assert.deepEqual([...pngLayer.imageData.data.subarray(0, 4)], [42, 168, 224, 255]);
  assert.deepEqual(pngLayer.placedLayer?.transform, [115, 220, 355, 220, 355, 520, 115, 520]);
  const linkedPng = psd.linkedFiles.find((f) => f.id === pngLayer.placedLayer?.id);
  assert.ok(linkedPng?.data, 'PNG 智能对象必须保留内嵌原始字节');
  assert.equal(await sha256Hex(linkedPng.data), expectedPngHash);

  // 可编辑文字层校验
  const textLayer = children[5];
  assert.equal(textLayer.text?.text, 'MOMO 年度盛典\n限时尊享');
  assert.equal(textLayer.text?.style?.font?.name, 'MicrosoftYaHei-Bold');
  assert.equal(textLayer.text?.style?.fontSize, 32);

  // 调用官方读回校验器
  const verification = await verifySmartPsdBytes(bytes, manifest);
  assert.equal(verification.passed, true, `校验应当通过：${JSON.stringify(verification.checks)}`);
  assert.ok(verification.checks.length >= 5);
  assert.ok(verification.checks.every((c) => c.passed));

  // 改变放置矩阵和活字变换，文件仍可解析，但校验清单必须拒绝。
  svgLayer.placedLayer.transform[0] += 10;
  textLayer.text.transform[4] += 4;
  const changed = await verifySmartPsdBytes(writePsdUint8Array(psd, { noBackground: true, trimImageData: false }), manifest);
  assert.equal(changed.passed, false);
  assert.equal(changed.checks.find(check => check.rule === 'psd-smart-objects')?.passed, false);
  assert.equal(changed.checks.find(check => check.rule === 'psd-editable-texts')?.passed, false);
});

// 2. bleedPx = 0 仅安全线场景（社媒线上画幅）与 pill / line / rect 形状覆盖
await runCase('bleedPx=0仅安全线场景生成4条安全参考线且胶囊/直线/直角矩形形状校验通过', async () => {
  const page = {
    trimWidthPx: 300,
    trimHeightPx: 400,
    bleedPx: 0,
    safePx: 20,
    dpi: 72,
  };
  const guides = buildPageGuidesPx(page);
  assert.equal(guides.length, 4, 'bleedPx=0 且 safePx>0 时仅生成 4 条安全线');
  assert.ok(guides.every((g) => g.kind === 'safe'));
  assert.deepEqual(guides.map((g) => g.location), [20, 280, 20, 380]);

  const { bytes, manifest } = await buildSmartPsd({
    page,
    layers: [
      {
        kind: 'vector-shape',
        name: '纯色底板',
        left: 0,
        top: 0,
        width: 300,
        height: 400,
        shape: 'rect',
        fill: {
          type: 'radial-gradient',
          stops: [
            { offset: 0, r: 40, g: 55, b: 90 },
            { offset: 1, r: 12, g: 16, b: 28 },
          ],
        },
      },
      {
        kind: 'vector-shape',
        name: '胶囊行动按钮',
        left: 60,
        top: 310,
        width: 180,
        height: 48,
        shape: 'pill',
        fill: { type: 'solid', r: 255, g: 90, b: 54 },
      },
      {
        kind: 'vector-shape',
        name: '装饰分割线',
        left: 40,
        top: 280,
        width: 220,
        height: 2,
        shape: 'line',
        fill: { type: 'solid', r: 220, g: 230, b: 245 },
      },
    ],
  });

  assert.equal(manifest.width, 300);
  assert.equal(manifest.height, 400);
  const verification = await verifySmartPsdBytes(bytes, manifest);
  assert.equal(verification.passed, true, JSON.stringify(verification.checks));
});

// 3. 篡改字节拦截验证：篡改内嵌智能对象字节、参考线字节或文件头必须被 verifySmartPsdBytes 准确报错拦截
await runCase('篡改智能对象内嵌字节或破坏头部后 verifySmartPsdBytes 准确返回 passed=false 拦截', async () => {
  const svgMarker = '<svg xmlns="http://www.w3.org/2000/svg"><text>INTEGRITY_GUARD_TOKEN_2026</text></svg>';
  const svgBytes = new TextEncoder().encode(svgMarker);
  const { bytes, manifest } = await buildSmartPsd({
    page: { trimWidthPx: 200, trimHeightPx: 200, bleedPx: 20, safePx: 30, dpi: 300 },
    layers: [
      {
        kind: 'smart-object',
        name: '防篡改矢量层',
        left: 50,
        top: 50,
        width: 140,
        height: 140,
        fileName: 'guard.svg',
        fileKind: 'svg',
        fileBytes: svgBytes,
        previewImageData: preview(140, 140, [0, 0, 0, 255]),
        intrinsicWidth: 140,
        intrinsicHeight: 140,
      },
    ],
  });

  // 3a. 篡改内嵌 SVG 的 1 个字节（不破坏 PSD 结构，但破坏 SHA-256 内容完整性）
  const tokenBytes = new TextEncoder().encode('INTEGRITY_GUARD_TOKEN_2026');
  const offset = findSubarrayOffset(bytes, tokenBytes);
  assert.ok(offset > 0, 'PSD 字节流中应能定位未压缩的内嵌 SVG 原始字节');
  const tamperedSmartBytes = bytes.slice();
  tamperedSmartBytes[offset] ^= 0x01;

  const smartVerify = await verifySmartPsdBytes(tamperedSmartBytes, manifest);
  assert.equal(smartVerify.passed, false, '内嵌智能对象字节被篡改时必须拒绝通过');
  const failedSmartRule = smartVerify.checks.find((c) => c.rule === 'psd-smart-objects');
  assert.equal(failedSmartRule?.passed, false, 'psd-smart-objects 规则必须准确标记失败');

  // 3b. 直接篡改 PSD 二进制 1032 资源块中的首条参考线坐标字节，验证原始 manifest 精准拦截
  const ir1032Header = new Uint8Array([0x38, 0x42, 0x49, 0x4d, 0x04, 0x08]); // '8BIM' + uint16(1032)
  const irOffset = findSubarrayOffset(bytes, ir1032Header);
  assert.ok(irOffset > 0, 'PSD 字节流中应包含 1032 参考线资源块签名');
  // 跳过 '8BIM'(4) + id(2) + pascalName('')(2) + blockSize(4) + version(4) + gridH(4) + gridV(4) + count(4) = 28 字节到达第 1 条 guide location
  const tamperedGuideBytes = bytes.slice();
  const view = new DataView(tamperedGuideBytes.buffer);
  assert.equal(view.getUint32(irOffset + 28), 20 * 32, '文件资源块仅由 ag-psd 编码一次固定点坐标');
  view.setUint32(irOffset + 28, 20 * 32 * 32, false); // 模拟外部误乘 32 倍率
  const guideVerify = await verifySmartPsdBytes(tamperedGuideBytes, manifest);
  assert.equal(guideVerify.passed, false, '二进制参考线坐标发生 32 倍错位时必须拒绝通过');
  assert.equal(
    guideVerify.checks.find((c) => c.rule === 'psd-guides')?.passed,
    false,
    'psd-guides 规则必须准确标记失败',
  );

  // 3c. 破坏 PSD 文件头 8BPS 签名
  const corruptedHeaderBytes = bytes.slice();
  corruptedHeaderBytes[0] = 0x00;
  const headerVerify = await verifySmartPsdBytes(corruptedHeaderBytes, manifest);
  assert.equal(headerVerify.passed, false, '损坏 PSD 头签名时必须安全拦截并返回 passed=false');
});

console.log(`PASS test-psd-smart-bleed (${passedSuites.length} suites)`);
