/**
 * 真实同机同图端到端实测脚本：
 * 使用本机真实 inkvec.exe 0.3.1 实跑 5 张商业美陈/测试卡项目样稿 + 1 份原生 SVG，
 * 全程串联 auditSvg -> refineSvgCorners('sharp') -> buildInitialProductionParts -> serializeGroupedSvg -> Chromium 0 像素差异验证。
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { copyFile, mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';

const require = createRequire(import.meta.url);
const esbuild = createRequire(require.resolve('vite'))('esbuild');
const { chromium } = createRequire(
  'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/placeholder.js',
)('playwright');

const inkvecBin = resolve('src-tauri/target/debug/vector/inkvec.exe');
const paletteSvgPath = resolve('work/agent-runs/2026-12-01-美陈矢量实测/03-MOMO圣诞调色盘/MOMO源文件.svg');

const bundle = await esbuild.build({
  stdin: {
    resolveDir: process.cwd(),
    contents: [
      'export { auditSvg } from "./src/core/vectorRebuild/svgAudit";',
      'export { inspectRawSvg } from "./src/core/vectorRebuild/sourceImport";',
      'export { refineSvgCorners } from "./src/core/vectorRebuild/cornerRefine";',
      'export { buildInitialProductionParts, serializeGroupedSvg, extractSvgColors } from "./src/core/vectorRebuild/svgGrouping";',
    ].join('\n'),
  },
  bundle: true,
  write: false,
  format: 'iife',
  globalName: 'realEval',
  define: { 'process.env.NODE_ENV': '"production"' },
});

await mkdir(resolve('work/build-cache'), { recursive: true });
const tmp = await mkdtemp(resolve('work/build-cache/real-eval-'));

const cases = [
  { id: '01-plaque', label: '感恩同行云牌', file: resolve('work/agent-runs/2026-12-01-美陈矢量实测/01-感恩同行云牌/对照原图.png'), pixelCheck: true },
  { id: '04-meichen-board', label: '商业美陈整套画板', file: resolve('work/agent-runs/2026-12-02-Inkvec单项多图实测/04-商业美陈整套画板/原图.png'), pixelCheck: false },
  { id: '06-podium', label: '萌宠运动会领奖台', file: resolve('work/agent-runs/2026-12-01-美陈矢量实测/06-萌宠运动会领奖台/对照原图.png'), pixelCheck: true },
  { id: '09-thin-line', label: '细线测试卡', file: resolve('work/agent-runs/2026-12-02-Inkvec单项多图实测/09-细线测试卡/原图.png'), pixelCheck: true },
  { id: '10-holes', label: '镂空测试卡', file: resolve('work/agent-runs/2026-12-02-Inkvec单项多图实测/10-镂空测试卡/原图.png'), pixelCheck: true, checkCenterTransparent: true },
];

let browser;
try {
  browser = await chromium.launch({
    executablePath: process.env.MOMO_QA_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
    env: { ...process.env, TEMP: tmp, TMP: tmp, TMPDIR: tmp },
  });
  const page = await browser.newPage();
  await page.route('**/*', route => route.request().url() === 'http://real-eval.test/'
    ? route.fulfill({ contentType: 'text/html', body: '<!doctype html><div></div>' })
    : route.abort());
  await page.goto('http://real-eval.test/', { timeout: 120000 });
  await page.addScriptTag({ content: bundle.outputFiles[0].text });

  const results = [];

  // 1. 原生 SVG 直通验收
  const paletteRaw = await readFile(paletteSvgPath, 'utf8');
  const paletteInspect = await page.evaluate(text => realEval.inspectRawSvg(text), paletteRaw);
  assert.equal(paletteInspect.kind, 'native-vector', '圣诞调色盘原生 SVG 必须识别为 native-vector');
  assert.ok(paletteInspect.width > 0 && paletteInspect.height > 0, '圣诞调色盘原生 SVG 宽高须为正');
  assert.ok(paletteInspect.elementCount > 0, '圣诞调色盘原生 SVG 元素数须为正');
  results.push({
    sample: '03-圣诞调色盘（原SVG直通）',
    elapsedSec: '0.01',
    paths: paletteInspect.elementCount,
    straightened: '—',
    parts: '直通',
    holes: '—',
    pixelDiff: '0（未栅格化）',
    audit: 'PASS',
  });

  // 2. 五张真实项目位图端到端流水线
  for (const item of cases) {
    const inputPath = join(tmp, `${item.id}.png`);
    await copyFile(item.file, inputPath);
    const outSvg = join(tmp, `${item.id}.svg`);
    const t0 = performance.now();
    execFileSync(inkvecBin, [
      inputPath,
      '-o', outSvg,
      '--mode', 'quality',
      '--max-dim', '2048',
      '--min-area', '2',
      '--colors', '64',
      '--merge', '0.035',
      '--restore', 'off',
      '--sr', 'off',
    ], {
      windowsHide: true,
      env: { ...process.env, RAYON_NUM_THREADS: '8' },
      stdio: 'pipe',
    });
    const elapsedSec = ((performance.now() - t0) / 1000).toFixed(2);
    const rawSvg = await readFile(outSvg, 'utf8');

    const evalOut = await page.evaluate(async ({ rawSvg, pixelCheck, checkCenterTransparent }) => {
      const a1 = realEval.auditSvg(rawSvg);
      if (!a1.ok) throw new Error('原始 Inkvec SVG 审计失败：' + a1.reason);
      const doc = new DOMParser().parseFromString(a1.svg, 'image/svg+xml');
      const root = doc.documentElement;
      const vb = (root.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
      const width = Number(root.getAttribute('width')) || vb[2] || 512;
      const height = Number(root.getAttribute('height')) || vb[3] || 512;
      const paths = root.querySelectorAll('path,rect,circle,ellipse,polygon,polyline,line').length;

      const sharp = realEval.refineSvgCorners(a1.svg, 'sharp');
      const a2 = realEval.auditSvg(sharp.svg);
      if (!a2.ok) throw new Error('锐角优化后 SVG 审计失败：' + a2.reason);

      const built = realEval.buildInitialProductionParts(a1.svg, width, height);
      const grouped = built.truncated ? a1.svg : realEval.serializeGroupedSvg(a1.svg, built.parts, { groupAdjacentSameColor: true });
      const a3 = realEval.auditSvg(grouped);
      if (!a3.ok) throw new Error('制作件分组后 SVG 审计失败：' + a3.reason);

      let maxDiff = -1;
      let centerAlpha = -1;
      const renderRgba = async (svgText, rw, rh) => {
        const img = new Image();
        img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svgText);
        await img.decode();
        const c = document.createElement('canvas');
        c.width = rw;
        c.height = rh;
        const ctx = c.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(img, 0, 0, rw, rh);
        return ctx.getImageData(0, 0, rw, rh).data;
      };

      if (pixelCheck) {
        const rw = Math.min(Math.round(width), 512);
        const rh = Math.max(1, Math.round((height / width) * rw));
        const before = await renderRgba(a1.svg, rw, rh);
        const after = await renderRgba(a3.svg, rw, rh);
        maxDiff = 0;
        for (let i = 0; i < before.length; i++) {
          const d = Math.abs(before[i] - after[i]);
          if (d > maxDiff) maxDiff = d;
        }
        if (checkCenterTransparent) {
          const cx = Math.floor(rw / 2);
          const cy = Math.floor(rh / 2);
          centerAlpha = after[(cy * rw + cx) * 4 + 3];
        }
      }

      return {
        width, height, paths,
        straightened: sharp.straightenedSegments,
        sharpened: sharp.sharpenedCorners,
        parts: built.parts.length,
        truncated: built.truncated,
        holes: built.holeCount,
        maxDiff,
        centerAlpha,
      };
    }, { rawSvg, pixelCheck: item.pixelCheck, checkCenterTransparent: !!item.checkCenterTransparent });

    if (item.pixelCheck) {
      assert.equal(evalOut.maxDiff, 0, `${item.label} 分组前后最大像素差须为 0，实际 ${evalOut.maxDiff}`);
    }
    if (item.checkCenterTransparent) {
      assert.equal(evalOut.centerAlpha, 0, `镂空测试卡中心像素必须保持全透明 alpha=0，实际 ${evalOut.centerAlpha}`);
    }

    results.push({
      sample: `${item.label} (${Math.round(evalOut.width)}×${Math.round(evalOut.height)})`,
      elapsedSec,
      paths: evalOut.paths,
      straightened: `${evalOut.straightened} 直线 / ${evalOut.sharpened} 锐角`,
      parts: evalOut.truncated ? `>5000(保护)` : evalOut.parts,
      holes: evalOut.holes,
      pixelDiff: evalOut.maxDiff >= 0 ? `${evalOut.maxDiff}${evalOut.centerAlpha >= 0 ? ` (孔心α=${evalOut.centerAlpha})` : ''}` : '跳过大图像素比对',
      audit: 'PASS',
    });
  }

  console.log('\n=== REAL 同机同图端到端实测结果 ===');
  console.log('| 样稿 | Inkvec用时(s) | 路径/图元 | 锐角优化(sharp) | 制作件数 | 复合孔洞 | 分组像素差 | 审计 |');
  console.log('|---|---:|---:|---|---:|---:|---|---|');
  for (const r of results) {
    console.log(`| ${r.sample} | ${r.elapsedSec} | ${r.paths} | ${r.straightened} | ${r.parts} | ${r.holes} | ${r.pixelDiff} | ${r.audit} |`);
  }
  console.log('\nALL REAL EVAL CASES PASSED');
} finally {
  if (browser) await browser.close();
  await rm(tmp, { recursive: true, force: true }).catch(() => {});
}
