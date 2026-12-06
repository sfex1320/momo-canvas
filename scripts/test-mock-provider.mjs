// 开发测试服务商的纯规则、编码和生产裁剪合同；不调用任何远端服务。
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
const root = process.cwd(), require = createRequire(import.meta.url);
const cache = path.resolve(process.env.MOMO_QA_CACHE ?? 'work/build-cache/stk3-m');
const out = path.resolve(process.env.MOMO_QA_EVIDENCE ?? 'docs/qa/stk/stk3-m/unit');
Object.assign(process.env, { TEMP: cache, TMP: cache, TMPDIR: cache });
await fs.mkdir(cache, { recursive: true }); await fs.mkdir(out, { recursive: true });
const cases = [];
async function test(name, fn) { try { await fn(); cases.push({ name, passed: true }); console.log('PASS ' + name); } catch (error) { cases.push({ name, passed: false, error: String(error.stack ?? error) }); console.error('FAIL ' + name + ': ' + error.message); } }
const { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
let api;
await test('开发实现存在且可独立加载，规则模块不读取设置或请求网络', async () => {
  assert(await fs.stat('src/core/dev/mockRules.ts').catch(() => null), '尚未实现开发测试服务商规则');
  const bundled = await build({ stdin: { contents: "export * from './src/core/dev/mockRules'; export * from './src/core/dev/mockGif';", resolveDir: root }, bundle: true, platform: 'node', format: 'cjs', write: false, logLevel: 'silent' });
  const module = { exports: {} }; new Function('module', 'exports', 'require', bundled.outputFiles[0].text)(module, module.exports, require); api = module.exports;
});
if (api) {
  await test('中英文乘号宫格和模板编号正确解析，非宫格提示不误判', () => {
    for (const prompt of ['隐形3×3宫格', '隐形 3 x 3 宫格', '4X4宫格', '4乘4宫格']) assert.equal(api.parseMockGrid(prompt), prompt.includes('4') ? 4 : 3);
    assert.equal(api.parseMockGrid('自由绘画', 'sticker9'), 3); assert.equal(api.parseMockGrid('', 'sticker16'), 4);
    assert.equal(api.parseMockGrid('画3只小狗'), undefined); assert.equal(api.parseMockGrid('3×4宫格'), undefined);
  });
  await test('键色、真正透明和显式背景按本次请求判断', () => {
    assert.deepEqual(api.mockBackground({ prompt: '纯品红 #FF00FF 背景' }), { transparent: false, keyColor: '#FF00FF' });
    assert.equal(api.mockBackground({ prompt: '请用透明背景' }).transparent, true);
    assert.equal(api.mockBackground({ prompt: '透明背景', background: 'opaque' }).transparent, false);
    assert.equal(api.mockBackground({ prompt: '绿底 #00FF00', background: 'transparent' }).transparent, true);
    assert.equal(api.mockBackground({ prompt: '' }, '测试生图（透明）').transparent, true);
  });
  await test('尺寸、比例、张数、GIF帧数独立遵循请求并拒绝非法输入', () => {
    assert.deepEqual(api.mockImageSize({ size: '768x512' }), { w: 768, h: 512 });
    assert.deepEqual(api.mockImageSize({ aspect: '16:9', resolution: '1K' }), { w: 1024, h: 576 });
    assert.deepEqual(api.mockImageSize({ aspect: '9:16', resolution: '2K' }), { w: 1152, h: 2048 });
    assert.equal(api.mockImageCount({ n: 4 }), 4); assert.equal(api.mockImageCount({}), 1);
    assert.throws(() => api.mockImageCount({ n: 0 })); assert.throws(() => api.mockImageSize({ size: '0x100' }));
    assert.equal(api.mockGifOptions({}).frames, 8); assert.equal(api.mockGifOptions({ gifFrameCount: 16, gifFrameMs: 80 }).frames, 16);
    assert.throws(() => api.mockGifOptions({ gifFrameCount: 17 })); assert.throws(() => api.mockGifOptions({ gifFrameMs: 19 }));
  });
  await test('所有失败模式、第一次失败与30%随机种子可复现', () => {
    assert.equal(api.mockFailureDecision('none', 123, 1), undefined);
    assert.equal(api.mockFailureDecision('always', 123, 2), 'failure');
    assert.equal(api.mockFailureDecision('first', 123, 1), 'failure'); assert.equal(api.mockFailureDecision('first', 123, 2), undefined);
    assert.equal(api.mockFailureDecision('timeout', 123, 1), 'timeout');
    const sequence = seed => Array.from({ length: 2000 }, (_, i) => api.mockFailureDecision('random', seed, i + 1));
    const a = sequence(99), b = sequence(99), c = sequence(100);
    assert.deepEqual(a, b); assert.notDeepEqual(a, c);
    const ratio = a.filter(Boolean).length / a.length; assert(ratio > .26 && ratio < .34, '随机失败率接近30%');
  });
  await test('SVG调用共用清洗器，不保留脚本、事件或外链', () => {
    const svg = api.mockSvg(320, 240, '<script>alert(1)</script><image href="https://example.invalid/x" onload="alert(1)"/>');
    assert.match(svg, /<svg/); assert.match(svg, /测试模型/); assert.doesNotMatch(svg, /<script|onload|https:\/\/|<image/i);
    assert.match(svg, /width="320"/); assert.match(svg, /height="240"/);
  });
  await test('GIF真实编码带请求的全部图像帧、时长和尺寸', () => {
    const frames = [20, 90, 180].map(v => new Uint8ClampedArray(12 * 8 * 4).map((_, p) => p % 4 === 3 ? 255 : v));
    const bytes = api.encodeMockGif(12, 8, frames, 90);
    assert.equal(Buffer.from(bytes.subarray(0, 6)).toString(), 'GIF89a');
    assert.equal(bytes[6] | bytes[7] << 8, 12); assert.equal(bytes[8] | bytes[9] << 8, 8);
    let p = 13 + (bytes[10] & 128 ? 3 * 2 ** ((bytes[10] & 7) + 1) : 0), images = 0; const delays = [];
    const skip = () => { while (bytes[p]) p += bytes[p] + 1; p++; };
    while (p < bytes.length && bytes[p] !== 0x3b) {
      const kind = bytes[p++];
      if (kind === 0x21) { const label = bytes[p++]; if (label === 0xf9) delays.push(bytes[p + 2] | bytes[p + 3] << 8); skip(); }
      else if (kind === 0x2c) { const packed = bytes[p + 8]; p += 9; if (packed & 128) p += 3 * 2 ** ((packed & 7) + 1); p++; skip(); images++; }
      else assert.fail('GIF含未知块: ' + kind);
    }
    assert.equal(images, 3); assert.deepEqual(delays, [9, 9, 9]); assert.equal(bytes[p], 0x3b);
  });
  await test('GIF独立LZW解码跨9到12位及字典重置后逐像素正确', () => {
    const width=256,height=128,expected=new Uint8Array(width*height),rgba=new Uint8ClampedArray(width*height*4);let seed=123;
    for(let i=0;i<expected.length;i++){
      seed=(Math.imul(seed,1664525)+1013904223)>>>0;const color=seed>>>24;expected[i]=color;
      rgba.set([Math.round((color>>>5)*255/7),Math.round(((color>>>2)&7)*255/7),Math.round((color&3)*255/3),255],i*4);
    }
    const bytes=api.encodeMockGif(width,height,[rgba],100);let p=13+768;
    while(bytes[p]===0x21){p+=2;while(bytes[p])p+=1+bytes[p];p++;}
    assert.equal(bytes[p++],0x2c);p+=9;const minimum=bytes[p++],compressed=[];
    while(bytes[p]){const count=bytes[p++];for(let i=0;i<count;i++)compressed.push(bytes[p++]);}
    const clear=1<<minimum,end=clear+1,decoded=[],widths=new Set();let bit=0,size=minimum+1,dictionary=[],previous,resets=0;
    const reset=()=>{dictionary=Array.from({length:clear+2},(_,i)=>i<clear?[i]:undefined);size=minimum+1;previous=undefined;resets++;};reset();
    while(bit+size<=compressed.length*8){
      widths.add(size);let code=0;for(let n=0;n<size;n++,bit++)code|=((compressed[bit>>>3]>>>(bit&7))&1)<<n;
      if(code===clear){reset();continue;}if(code===end)break;
      const entry=dictionary[code]??(code===dictionary.length&&previous?[...previous,previous[0]]:undefined);assert(entry,'LZW码必须来自字典或合法的重复前缀');
      decoded.push(...entry);
      if(previous&&dictionary.length<4096){dictionary.push([...previous,entry[0]]);if(dictionary.length===(1<<size)&&size<12)size++;}
      previous=entry;assert(decoded.length<=expected.length,'不得写出超出图片尺寸的像素');
    }
    assert(resets>2,'必须覆盖字典耗尽后的清空');assert.deepEqual([...widths],[9,10,11,12]);assert.deepEqual(new Uint8Array(decoded),expected);
  });
}
await test('设置选择、导出、生产清理与模型能力边界', () => import('./test-mock-provider-config.mjs'));
await test('免费预算、记账、禁止备用切换及 Agent 次数账本', async () => { const result = await import('./test-mock-provider-billing.mjs'); assert(result.billingReport.cases.every(c => c.passed), '费用或账本验收失败'); });
if (process.argv.includes('--production')) await test('生产构建不包含开发服务商实现、设置入口及备用样片', async () => {
  const dist = path.resolve(process.env.MOMO_QA_DIST ?? 'work/build-cache/stk3-m/dist');
  const files = [];
  async function walk(dir) { for (const e of await fs.readdir(dir, { withFileTypes: true })) { const f = path.join(dir, e.name); if (e.isDirectory()) await walk(f); else files.push(f); } }
  await walk(dist); assert(files.some(f => f.endsWith('.js')), '必须检查实际生产构建');
  const sample = await fs.readFile('src/core/dev/mockSample.ts', 'utf8'), samplePrefix = sample.match(/data:video\/webm;base64,([A-Za-z0-9+/]{96})/)[1];
  for (const file of files) {
    assert.doesNotMatch(path.basename(file), /mock(?:Provider|Rules|Gif|Media|Preferences|Sample|Video)|DeveloperMock/i, file);
    const text = await fs.readFile(file, 'utf8');
    assert(!text.includes(samplePrefix), file + ' 含开发备用视频编码');
    for (const marker of ['MOMO_DEV_MOCK_PROVIDER', 'momo.dev.mock-provider', '测试服务商 · 不计费', '测试生图', '测试视频', '显示测试服务商', 'mock-provider-fallback.webm']) assert(!text.includes(marker), file + ' 含开发标记 ' + marker);
    assert(!/\.webm$/i.test(file), '开发备用样片不能进入发行包');
  }
});
await fs.writeFile(path.join(out, 'results.json'), JSON.stringify({ cases, passed: cases.every(c => c.passed) }, null, 2));
if (cases.some(c => !c.passed)) process.exitCode = 1;
