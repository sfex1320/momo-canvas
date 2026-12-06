/** 矢量共用背景拟合的确定性合成验收；不使用模型、DOM、显卡或真实工程数据。 */
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { deflateSync } from 'node:zlib'

const out = path.resolve(process.env.MOMO_QA_EVIDENCE ?? 'work/build-cache/up-s4/fit')
const temporary = path.resolve(process.env.TEMP ?? 'work/build-cache/ux-e/tmp')
for (const key of ['TEMP', 'TMP', 'TMPDIR']) process.env[key] = temporary
await fs.mkdir(out, { recursive: true }); await fs.mkdir(temporary, { recursive: true })
const require = createRequire(import.meta.url)
const { build } = createRequire(require.resolve('vite/package.json'))('esbuild')
const file = path.join(out, 'backgroundFit.mjs')
await build({ entryPoints: ['src/core/backgroundFit.ts'], bundle: true, platform: 'node', format: 'esm', outfile: file })
const { fitBackground, renderBackground, renderBackground16, sampleBackground, backgroundModelToSvg } = await import(pathToFileURL(file).href + '?' + Date.now())

function png(bytes, width, height) {
  const crc32 = b => { let c = 0xffffffff; for (const x of b) { c ^= x; for (let i = 0; i < 8; i++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1 } return (c ^ 0xffffffff) >>> 0 }
  const chunk = (type, data) => { const name = Buffer.from(type), length = Buffer.alloc(4), crc = Buffer.alloc(4); length.writeUInt32BE(data.length); crc.writeUInt32BE(crc32(Buffer.concat([name, data]))); return Buffer.concat([length, name, data, crc]) }
  const header = Buffer.alloc(13); header.writeUInt32BE(width, 0); header.writeUInt32BE(height, 4); header[8] = 8; header[9] = 6
  const rows = Buffer.alloc(height * (width * 4 + 1))
  for (let y = 0; y < height; y++) Buffer.from(bytes.buffer, bytes.byteOffset + y * width * 4, width * 4).copy(rows, y * (width * 4 + 1) + 1)
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]), chunk('IHDR', header), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))])
}
function generator(seed = 42) { return () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return (seed + .5) / 4294967296 } }
function dirty(source, width, height, mode = 'all') {
  const bytes = source.slice(), random = generator()
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) for (let c = 0; c < 3; c++) {
    const p = (y * width + x) * 4 + c
    let v = bytes[p]
    if (mode === 'all' || mode === 'noise') v += Math.sqrt(-2 * Math.log(random())) * Math.cos(2 * Math.PI * random()) * 2
    if (mode === 'all' || mode === 'stripe') v += y % 7 === 0 ? -10 : x % 19 === 0 ? 5 : 0
    if (mode === 'all' || mode === 'jpeg') v += ((Math.floor(x / 8) * 3 + Math.floor(y / 8) * 7) % 5 - 2) * .9
    if (mode === 'all' || mode === 'band') v = Math.round(v / 5) * 5
    if ((mode === 'all' || mode === 'black') && x >= width * .23 && x < width * .41 && y >= height * .40 && y < height * .66) v = c === 0 ? 12 : 3
    bytes[p] = Math.max(0, Math.min(255, Math.round(v)))
  }
  return bytes
}
function mae(a, b, include = () => true) { let sum = 0, count = 0; for (let p = 0; p < a.length / 4; p++) if (include(p)) for (let c = 0; c < 3; c++) { sum += Math.abs(a[p * 4 + c] - b[p * 4 + c]); count++ } return sum / Math.max(1, count) }
const width = 320, height = 240, metrics = []
const models = [
  { kind: 'solid', space: 'linear-srgb', stops: [{ position: 0, color: '#C81E32' }] },
  { kind: 'linear', space: 'linear-srgb', angle: 24, stops: [{ position: 0, color: '#7D0A23' }, { position: 1, color: '#F55046' }] },
  { kind: 'radial', space: 'linear-srgb', center: [.39, .44], aspect: 1.22, radius: Math.hypot(.61, .56 / 1.22), stops: [{ position: 0, color: '#FA6637' }, { position: 1, color: '#850C23' }] },
  { kind: 'smooth', space: 'linear-srgb', stops: [{ position: 0, color: '#CC4444' }, { position: 1, color: '#EE4444' }], coefficients: [[.43,.12,.03,-.05,.10,.04,.025,.03,-.055,.025,.02], [.055,.018,.015,.015,-.02,.01], [.055,.01,-.015,.01,.018,.025]] },
]

for (const truth of models) {
  const clean = renderBackground(truth, width, height, { dither: false }), corrupted = dirty(clean, width, height)
  const started = performance.now(), fitted = fitBackground(corrupted, width, height)
  const restored = renderBackground(fitted.model, width, height), error = mae(clean, restored)
  const threshold = truth.kind === 'solid' ? 1 : truth.kind === 'smooth' ? 2.5 : 2
  const row = { fixture: truth.kind, detected: fitted.model.kind, threshold, mae: error, dirtyMae: mae(clean, corrupted), elapsedMs: performance.now() - started, model: fitted.model, evaluation: fitted.evaluation }
  metrics.push(row); console.log(JSON.stringify(row))
  assert.equal(fitted.model.kind, truth.kind, `${truth.kind} 背景种类应正确`)
  assert.ok(error <= threshold, `${truth.kind} 恢复误差 ${error} 应 ≤${threshold}`)
  assert.ok(fitted.evaluation.outlierFraction > .025, '应记录黑块等离群像素')
  if (truth.kind === 'linear') { await fs.writeFile(path.join(out, 'red-dirty.png'), png(corrupted, width, height)); await fs.writeFile(path.join(out, 'red-clean.png'), png(restored, width, height)); await fs.writeFile(path.join(out, 'red-truth.png'), png(clean, width, height)) }
  assert.deepEqual(JSON.parse(JSON.stringify(fitted.model)), fitted.model, '模型可直接序列化')
}

// 每一类污染分别验收，避免组合用例恰好掩盖某一类错误。
for (const mode of ['stripe', 'black', 'noise', 'jpeg', 'band']) {
  const clean = renderBackground(models[1], width, height, { dither: false }), corrupted = dirty(clean, width, height, mode)
  const fitted = fitBackground(corrupted, width, height), error = mae(clean, renderBackground(fitted.model, width, height))
  metrics.push({ fixture: `linear-${mode}`, detected: fitted.model.kind, mae: error, threshold: 2 })
  assert.equal(fitted.model.kind, 'linear'); assert.ok(error <= 2, `${mode} 误差 ${error} 应 ≤2`)
}

// 多段颜色节点不能退化为两个端点。
const multi = { ...models[1], angle: 72, stops: [{ position: 0, color: '#780A20' }, { position: .5, color: '#C44239' }, { position: 1, color: '#F87850' }] }
const multiClean = renderBackground(multi, width, height, { dither: false }), multiFit = fitBackground(dirty(multiClean, width, height), width, height, { kind: 'linear' })
const multiError = mae(multiClean, renderBackground(multiFit.model, width, height)); metrics.push({ fixture: 'linear-multiple-stops', mae: multiError, threshold: 2 }); assert.ok(multiError <= 2)

const ramp = { kind: 'linear', space: 'linear-srgb', angle: 0, stops: [{ position: 0, color: '#A01020' }, { position: 1, color: '#E84040' }] }
const ramp8 = renderBackground(ramp, 1024, 64), ramp16 = renderBackground16(ramp, 1024, 1)
for (let c = 0; c < 3; c++) for (let x = 1; x < 1024; x++) assert.ok(ramp16[x * 4 + c] >= ramp16[(x - 1) * 4 + c], '16 位渐变应单调')
for (let y = 1; y < 64; y++) {
  let longJump = 0
  for (let x = 0; x < 1024; x++) { const p = (y * 1024 + x) * 4; longJump = Math.abs(ramp8[p] - ramp8[p - 1024 * 4]) >= 2 ? longJump + 1 : 0; assert.ok(longJump < 8, '不能形成相邻行大于等于两级跳变的长色带') }
}
for (let x = 1; x < 1024; x++) {
  let longJump = 0
  for (let y = 0; y < 64; y++) { const p = (y * 1024 + x) * 4; longJump = [0, 1, 2].some(c => Math.abs(ramp8[p + c] - ramp8[p - 4 + c]) >= 2) ? longJump + 1 : 0; assert.ok(longJump < 8, '相邻列也不能形成大于等于两级跳变的长色带') }
}
for(let x=1;x<1024;x++){let longJump=0;for(let y=0;y<64;y++){const p=(y*1024+x)*4;longJump=Math.abs(ramp8[p]-ramp8[p-4])>=2?longJump+1:0;assert.ok(longJump<8,'不能形成相邻列大于等于两级跳变的长色带')}}
for (let p = 0; p < ramp8.length / 4; p++) { const x = p % 1024, y = Math.floor(p / 1024), expected = sampleBackground(ramp, x / 1023, y / 63); for (let c = 0; c < 3; c++) assert.ok(Math.abs(ramp8[p * 4 + c] - expected[c] * 255) <= 1, '抖动含量化误差不得超过一级') }
assert.match(backgroundModelToSvg(ramp, 'red-gradient'), /color-interpolation="linearRGB"/)
assert.match(backgroundModelToSvg(models[2]), /radialGradient/)
assert.equal(backgroundModelToSvg(models[3]), null)
assert.throws(() => backgroundModelToSvg(ramp, '\" onload=\"bad'), /标识/)

// 单像素、非法模型与加权拟合仍服务于矢量背景调整。
const clean = renderBackground(models[1], width, height, { dither: false })
assert.equal(fitBackground(Uint8ClampedArray.from([200,30,50,255]),1,1).model.kind,'solid')
for(const operation of [()=>renderBackground(models[1],-1,3),()=>renderBackground16(models[1],NaN,3),()=>backgroundModelToSvg({...models[0],stops:[{position:0,color:'#FFFFFF\" onload=\"x'}]}),()=>renderBackground({...models[1],angle:NaN},2,2),()=>backgroundModelToSvg({...models[2],radius:0}),()=>fitBackground(clean,width,height,{kind:'unknown'})])assert.throws(operation,/背景|请选择|径向/)
const adjusted=structuredClone(models[3]);adjusted.stops[0].color='#FFFFFF';assert.ok(sampleBackground(adjusted,0,0)[0]>.99,'柔光模型的首色微调必须生效')
const weighted=clean.slice(),backgroundWeight=new Uint8Array(width*height)
for(let p=0;p<width*height;p++){const x=p%width;if(x<width*.45)backgroundWeight[p]=255;else{weighted[p*4]=15;weighted[p*4+1]=80;weighted[p*4+2]=190}}
const weightedFit=fitBackground(weighted,width,height,{kind:'linear',weights:backgroundWeight}),weightedError=mae(clean,renderBackground(weightedFit.model,width,height))
metrics.push({fixture:'weighted-background',mae:weightedError,threshold:2})
assert.ok(weightedError<2,'背景权重应排除大面积前景并可外推渐变')

await fs.writeFile(path.join(out,'metrics.json'),JSON.stringify(metrics,null,2))
console.log(`背景拟合与矢量导出验收通过，${metrics.length} 组指标；证据 ${out}`)
