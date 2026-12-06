/** 矢量背景共用拟合；仅依赖像素和数字，可供 Worker、Node 与矢量导出共用。 */
export type BackgroundKind = 'solid' | 'linear' | 'radial' | 'smooth'
export type BackgroundStop = { position: number; color: string }
export type BackgroundModel = {
  kind: BackgroundKind
  /** 在线性光插值，避免高饱和红色渐变中间发暗。 */
  space: 'linear-srgb'
  stops: BackgroundStop[]
  angle?: number
  center?: [number, number]
  radius?: number
  aspect?: number
  /** 二维四阶多项式，RGB 三通道，系数次序由 polynomialBasis 固定。 */
  coefficients?: number[][]
}
export type BackgroundEvaluation = {
  candidates: { kind: BackgroundKind; residual: number; score: number }[]
  outlierFraction: number
  outlierGrid: { columns: number; rows: number; values: number[] }
}
export type BackgroundFitOptions = { kind?: BackgroundKind | 'auto'; weights?: Float32Array | Uint8Array }
type Sample = { x: number; y: number; rgb: number[]; weight: number }
const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v))
const linear = (v: number) => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4
const srgb = (v: number) => v <= .0031308 ? 12.92 * v : 1.055 * Math.max(0, v) ** (1 / 2.4) - .055
const median = (a: number[]) => { a.sort((x, y) => x - y); return a.length ? a[a.length >> 1] : 0 }
const rgbHex = (a: number[]) => '#' + a.map(v => Math.round(clamp(srgb(v)) * 255).toString(16).padStart(2, '0')).join('').toUpperCase()
const parseColor = (color: string) => {
  if (!/^#[0-9a-f]{6}$/i.test(color)) throw new Error('背景颜色需要六位十六进制色值')
  return [1, 3, 5].map(i => linear(parseInt(color.slice(i, i + 2), 16) / 255))
}

function checkPixels(rgba: Uint8ClampedArray, width: number, height: number) {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1 || rgba.length !== width * height * 4)
    throw new Error('背景图像的像素或尺寸不完整')
}

function checkSize(width: number, height: number) {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1 || !Number.isSafeInteger(width * height * 4))
    throw new Error('背景输出尺寸需要正整数')
}

/** 统一验证 Worker、Node 和 SVG 导出接收的可序列化模型。 */
export function validateBackgroundModel(model: BackgroundModel) {
  if (!model || !['solid', 'linear', 'radial', 'smooth'].includes(model.kind) || model.space !== 'linear-srgb') throw new Error('背景模型种类或颜色空间不支持')
  if (!Array.isArray(model.stops) || !model.stops.length || model.stops.length > 33) throw new Error('背景模型需要一至三十三个颜色节点')
  let previous = -1
  for (const stop of model.stops) {
    if (!Number.isFinite(stop.position) || stop.position < 0 || stop.position > 1 || stop.position <= previous) throw new Error('背景颜色节点位置需要在零至一之间并依次增加')
    previous = stop.position; parseColor(stop.color)
  }
  if (model.angle !== undefined && !Number.isFinite(model.angle)) throw new Error('背景方向需要有效角度')
  if (model.center !== undefined && (model.center.length !== 2 || model.center.some(v => !Number.isFinite(v)))) throw new Error('径向背景圆心需要两个有效坐标')
  if (model.radius !== undefined && (!Number.isFinite(model.radius) || model.radius <= 0)) throw new Error('径向背景半径需要大于零')
  if (model.aspect !== undefined && (!Number.isFinite(model.aspect) || model.aspect <= 0)) throw new Error('径向背景椭圆比需要大于零')
  if (model.kind === 'smooth' && (!model.coefficients || model.coefficients.length !== 3 || model.coefficients.some(c => !c.length || c.length > 15 || c.some(v => !Number.isFinite(v)))))
    throw new Error('柔光背景缺少有效的三通道曲面系数')
}

/** 每个小格直接从原尺寸分层取样，中值先滤掉细纹，再由全局稳健回归排除整块污点。 */
function collectSamples(rgba: Uint8ClampedArray, width: number, height: number, weights?: Float32Array | Uint8Array, originalRefinement = false) {
  if (weights && weights.length !== width * height) throw new Error('背景蒙版尺寸与图片不一致')
  const cols = Math.min(originalRefinement ? 64 : 46, width), rows = Math.min(originalRefinement ? 64 : 46, height), out: Sample[] = []
  for (let gy = 0; gy < rows; gy++) for (let gx = 0; gx < cols; gx++) {
    const channels: number[][] = [[], [], []], xs: number[] = [], ys: number[] = [], ws: number[] = []
    const x0 = gx * width / cols, x1 = (gx + 1) * width / cols
    const y0 = gy * height / rows, y1 = (gy + 1) * height / rows
    const nx = originalRefinement ? 1 : Math.min(7, Math.ceil(x1 - x0)), ny = originalRefinement ? 1 : Math.min(7, Math.ceil(y1 - y0))
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      // 精修取原像素并错开周期，避免恰好总落在条纹或 JPEG 块的同一相位。
      const ox = originalRefinement ? .2 + .6 * ((gx * .414213562 + gy * .618033989) % 1) : .5
      const oy = originalRefinement ? .2 + .6 * ((gx * .732050808 + gy * .236067978) % 1) : .5
      const x = Math.min(width - 1, Math.floor(x0 + (i + ox) * (x1 - x0) / nx))
      const y = Math.min(height - 1, Math.floor(y0 + (j + oy) * (y1 - y0) / ny))
      const p = y * width + x, a = rgba[p * 4 + 3] / 255
      const w = a * (weights ? (weights instanceof Uint8Array ? weights[p] / 255 : weights[p]) : 1)
      if (w <= .02) continue
      for (let c = 0; c < 3; c++) channels[c].push(rgba[p * 4 + c] / 255)
      xs.push(x / Math.max(1, width - 1)); ys.push(y / Math.max(1, height - 1)); ws.push(w)
    }
    if (xs.length) out.push({ x: median(xs), y: median(ys), rgb: channels.map(a => linear(median(a))), weight: median(ws) })
  }
  return out
}

function solve(a: number[][], b: number[]) {
  const n = b.length, m = a.map((r, i) => [...r, b[i]])
  for (let j = 0; j < n; j++) {
    let best = j
    for (let i = j + 1; i < n; i++) if (Math.abs(m[i][j]) > Math.abs(m[best][j])) best = i
    ;[m[j], m[best]] = [m[best], m[j]]
    const d = m[j][j]
    if (Math.abs(d) < 1e-12) continue
    for (let k = j; k <= n; k++) m[j][k] /= d
    for (let i = 0; i < n; i++) if (i !== j) {
      const f = m[i][j]
      for (let k = j; k <= n; k++) m[i][k] -= f * m[j][k]
    }
  }
  return m.map((r, i) => Number.isFinite(r[n]) && Math.abs(r[i]) > 1e-10 ? r[n] : 0)
}

const dot = (a: number[], b: number[]) => a.reduce((s, v, i) => s + v * b[i], 0)
const colorResidual = (a: number[], b: number[]) => a.reduce((s, v, c) => s + Math.abs(clamp(srgb(v)) - clamp(srgb(b[c]))), 0) * 255 / 3

/** Tukey 迭代按颜色整体降权，避免黑块污染方向、色值或柔光曲面。 */
function regress(samples: Sample[], bases: number[][], iterations = 7) {
  const n = bases[0].length, w = samples.map(s => s.weight)
  let coefficients: number[][] = [], residuals: number[] = []
  for (let it = 0; it < iterations; it++) {
    const a = Array.from({ length: n }, () => Array(n).fill(0) as number[])
    const b = Array.from({ length: 3 }, () => Array(n).fill(0) as number[])
    for (let p = 0; p < samples.length; p++) {
      const basis = bases[p], weight = w[p]
      for (let j = 0; j < n; j++) {
        for (let k = 0; k <= j; k++) a[j][k] += basis[j] * basis[k] * weight
        for (let c = 0; c < 3; c++) b[c][j] += basis[j] * samples[p].rgb[c] * weight
      }
    }
    for (let j = 0; j < n; j++) { for (let k = 0; k < j; k++) a[k][j] = a[j][k]; a[j][j] += 1e-7 }
    coefficients = b.map(channel => solve(a, channel))
    residuals = samples.map((s, i) => colorResidual(s.rgb, coefficients.map(c => dot(c, bases[i]))))
    const cutoff = Math.max(2.5, median([...residuals]) * 4)
    for (let p = 0; p < w.length; p++) { const u = residuals[p] / cutoff; w[p] = samples[p].weight * (u < 1 ? (1 - u * u) ** 2 : .000001) }
  }
  const sorted = [...residuals].sort((a, b) => a - b)
  const residual = sorted.slice(0, Math.max(1, Math.floor(sorted.length * .82))).reduce((s, x) => s + x, 0) / Math.max(1, Math.floor(sorted.length * .82))
  return { coefficients, residual }
}

function polynomialBasis(x: number, y: number) {
  x = x * 2 - 1; y = y * 2 - 1
  return [1, x, y, x*x, x*y, y*y, x*x*x, x*x*y, x*y*y, y*y*y, x**4, x*x*x*y, x*x*y*y, x*y*y*y, y**4]
}

function projection(x: number, y: number, angle: number) {
  const a = angle * Math.PI / 180, dx = Math.cos(a), dy = Math.sin(a)
  return clamp((x * dx + y * dy - Math.min(0, dx) - Math.min(0, dy)) / (Math.abs(dx) + Math.abs(dy)))
}
function hats(t: number, count = 5) {
  t = clamp(t) * (count - 1)
  return Array.from({ length: count }, (_, i) => Math.max(0, 1 - Math.abs(t - i)))
}
function fitStops(samples: Sample[], ts: number[], count = 5, iterations = 7) {
  const bases=ts.map(t=>hats(t,count)),result=regress(samples,bases,iterations)
  const supports=Array.from({length:count},(_,i)=>bases.reduce((sum,b,p)=>sum+b[i]*samples[p].weight,0)),minimum=Math.max(2,samples.length*.002)
  const known=supports.map((support,i)=>support>minimum?i:-1).filter(i=>i>=0)
  // 用户背景蒙版可能未覆盖某个 stop；以最近的已知斜率外推，不能把无取样位置拟成黑色。
  if(known.length)for(let i=0;i<count;i++)if(supports[i]<=minimum){
    const nearest=[...known].sort((a,b)=>Math.abs(a-i)-Math.abs(b-i)),a=nearest[0],b=nearest[1]??a
    for(const channel of result.coefficients)channel[i]=a===b?channel[a]:channel[a]+(i-a)*(channel[a]-channel[b])/(a-b)
  }
  return { stops: Array.from({ length: count }, (_, i) => ({ position: i / (count - 1), color: rgbHex(result.coefficients.map(c => c[i])) })), residual: result.residual }
}
function radialRadius(cx: number, cy: number, aspect: number) {
  return Math.max(...[0, 1].flatMap(x => [0, 1].map(y => Math.hypot(x - cx, (y - cy) / aspect))))
}

/** 粗尺度决定种类和几何后，以原分辨率分层像素精修颜色；不把污点带进曲面。 */
function refineModel(samples: Sample[], model: BackgroundModel): BackgroundModel {
  if (model.kind === 'solid') {
    const fit=regress(samples,samples.map(()=>[1]))
    return {...model,stops:[{position:0,color:rgbHex(fit.coefficients.map(c=>c[0]))}]}
  }
  if (model.kind === 'smooth') {
    const fit=regress(samples,samples.map(s=>polynomialBasis(s.x,s.y)))
    return {...model,coefficients:fit.coefficients,stops:[{position:0,color:rgbHex(fit.coefficients.map(c=>dot(c,polynomialBasis(0,0))))},{position:1,color:rgbHex(fit.coefficients.map(c=>dot(c,polynomialBasis(1,1))))}]}
  }
  const [cx,cy]=model.center??[.5,.5]
  const ts=samples.map(s=>model.kind==='linear'?projection(s.x,s.y,model.angle??0):Math.hypot(s.x-cx,(s.y-cy)/(model.aspect??1))/(model.radius??1))
  return {...model,stops:fitStops(samples,ts,model.stops.length).stops}
}

function candidateModels(samples: Sample[]) {
  const solidFit = regress(samples, samples.map(() => [1]))
  const solid: BackgroundModel = { kind: 'solid', space: 'linear-srgb', stops: [{ position: 0, color: rgbHex(solidFit.coefficients.map(c => c[0])) }] }
  const plane = regress(samples, samples.map(s => [1, s.x, s.y]))
  let channel = 0
  for (let c = 1; c < 3; c++) if (Math.hypot(...plane.coefficients[c].slice(1)) > Math.hypot(...plane.coefficients[channel].slice(1))) channel = c
  let angle = Math.atan2(plane.coefficients[channel][2], plane.coefficients[channel][1]) * 180 / Math.PI
  let linearFit = fitStops(samples, samples.map(s => projection(s.x, s.y, angle)))
  for (const step of [8, 2, .5]) {
    for (const sign of [-1, 1]) {
      const trialAngle = angle + step * sign
      const trial = fitStops(samples, samples.map(s => projection(s.x, s.y, trialAngle)), 5, 4)
      if (trial.residual + .003 < linearFit.residual) { angle = trialAngle; linearFit = trial }
    }
  }
  const linearModel: BackgroundModel = { kind: 'linear', space: 'linear-srgb', angle: (angle + 360) % 360, stops: linearFit.stops }
  const smoothFit = regress(samples, samples.map(s => polynomialBasis(s.x, s.y)))
  const smooth: BackgroundModel = { kind: 'smooth', space: 'linear-srgb', coefficients: smoothFit.coefficients,
    stops: [{ position: 0, color: rgbHex(smoothFit.coefficients.map(c => dot(c, polynomialBasis(0, 0)))) }, { position: 1, color: rgbHex(smoothFit.coefficients.map(c => dot(c, polynomialBasis(1, 1)))) }] }
  let cx = .5, cy = .5, aspect = 1
  const radialTrial = (x: number, y: number, a: number, iterations = 4) => {
    const radius = radialRadius(x, y, a)
    return { ...fitStops(samples, samples.map(s => Math.hypot(s.x - x, (s.y - y) / a) / radius), 5, iterations), radius }
  }
  let radialFit = radialTrial(cx, cy, aspect)
  for (const step of [.25, .12, .05, .02, .008]) {
    for (let pass = 0; pass < 2; pass++) {
      for (let axis = 0; axis < 3; axis++) for (const sign of [-1, 1]) {
        const x = axis === 0 ? clamp(cx + sign * step, -.5, 1.5) : cx
        const y = axis === 1 ? clamp(cy + sign * step, -.5, 1.5) : cy
        const a = axis === 2 ? clamp(aspect * Math.exp(sign * step), .35, 3) : aspect
        const trial = radialTrial(x, y, a)
        if (trial.residual + .002 < radialFit.residual) { cx = x; cy = y; aspect = a; radialFit = trial }
      }
    }
  }
  radialFit = radialTrial(cx, cy, aspect, 7)
  const radial: BackgroundModel = { kind: 'radial', space: 'linear-srgb', center: [cx, cy], aspect, radius: radialFit.radius, stops: radialFit.stops }
  const models = [solid, linearModel, radial, smooth]
  const penalties = [0, .38, .64, 1.25]
  return models.map((model, i) => {
    const sample=prepareSampler(model),residuals = samples.map(s => colorResidual(s.rgb, sample(s.x, s.y)))
    residuals.sort((a, b) => a - b)
    const end = Math.max(1, Math.floor(samples.length * .82)), residual = residuals.slice(0, end).reduce((s, x) => s + x, 0) / end
    return { model, residual, score: residual + penalties[i] }
  })
}

/** 每次运算只准备一次色值和几何参数，不使用常驻或无界的模型缓存。 */
function prepareSampler(model: BackgroundModel) {
  validateBackgroundModel(model)
  const stops = model.stops
  const colors = stops.map(s => parseColor(s.color)), a = (model.angle ?? 0) * Math.PI / 180, dx = Math.cos(a), dy = Math.sin(a), span = Math.abs(dx) + Math.abs(dy)
  const [cx, cy] = model.center ?? [.5, .5], aspect = model.aspect ?? 1, radius = model.radius ?? 1
  const coefficients = model.coefficients
  if (model.kind === 'smooth' && coefficients) {
    const start = coefficients.map(c => dot(c, polynomialBasis(0, 0))), end = coefficients.map(c => dot(c, polynomialBasis(1, 1)))
    // 首尾色微调以线性光偏移作用于曲面，既保留柔光结构，也让界面调色真实生效。
    return (x: number, y: number) => {
      const basis = polynomialBasis(x, y), t = clamp((x + y) / 2)
      return coefficients.map((c, i) => clamp(dot(c, basis) + (colors[0][i] - start[i]) * (1 - t) + (colors[colors.length - 1][i] - end[i]) * t))
    }
  }
  return (x: number, y: number) => {
    const t = model.kind === 'linear' ? clamp((x*dx+y*dy-Math.min(0,dx)-Math.min(0,dy))/span) : model.kind === 'radial' ? Math.hypot(x-cx,(y-cy)/aspect)/radius : 0
    if (stops.length === 1 || t <= stops[0].position) return colors[0]
    for (let i = 1; i < stops.length; i++) if (t <= stops[i].position) {
      const u = clamp((t-stops[i-1].position)/(stops[i].position-stops[i-1].position)), from=colors[i-1], to=colors[i]
      return from.map((v,c)=>v*(1-u)+to[c]*u)
    }
    return colors[colors.length-1]
  }
}

/** 坐标归一化为 0..1；返回未量化的 sRGB 浮点值。 */
export function sampleBackground(model: BackgroundModel, x: number, y: number): [number, number, number] {
  return prepareSampler(model)(x, y).map(v => clamp(srgb(v))) as [number, number, number]
}

function evaluateSamples(samples: Sample[], model: BackgroundModel, candidates: BackgroundEvaluation['candidates']): BackgroundEvaluation {
  const sample = prepareSampler(model), own = candidates.find(c => c.kind === model.kind)
  const residuals = samples.map(s => colorResidual(s.rgb, sample(s.x, s.y)))
  const sorted = [...residuals].sort((a,b)=>a-b), end=Math.max(1,Math.floor(sorted.length*.82)), residual=sorted.slice(0,end).reduce((s,v)=>s+v,0)/end
  const threshold = Math.max(8, residual * 4), columns=8,rows=8,counts=Array(64).fill(0) as number[],bad=Array(64).fill(0) as number[]
  let outliers=0
  samples.forEach((s,i)=>{
    const p=Math.min(rows-1,Math.floor(s.y*rows))*columns+Math.min(columns-1,Math.floor(s.x*columns))
    counts[p]++;if(residuals[i]>threshold){bad[p]++;outliers++}
  })
  return {candidates:candidates.length?candidates.map(c=>c.kind===model.kind?{...c,residual,score:residual+(own?own.score-own.residual:0)}:c):[{kind:model.kind,residual,score:residual}],
    outlierFraction:samples.length?outliers/samples.length:0,outlierGrid:{columns,rows,values:bad.map((n,i)=>counts[i]?n/counts[i]:0)}}
}

/** 按实际使用的冻结/手调模型评估，不重新拟合，也允许全透明图。 */
export function evaluateBackground(rgba: Uint8ClampedArray,width:number,height:number,model:BackgroundModel,weights?:Float32Array|Uint8Array) {
  checkPixels(rgba,width,height)
  return evaluateSamples(collectSamples(rgba,width,height,weights),model,[])
}

export function fitBackground(rgba: Uint8ClampedArray, width: number, height: number, options: BackgroundFitOptions = {}) {
  checkPixels(rgba, width, height)
  if (options.kind && !['auto','solid','linear','radial','smooth'].includes(options.kind)) throw new Error('请选择支持的背景种类')
  const samples = collectSamples(rgba, width, height, options.weights)
  if (!samples.length) throw new Error('可用于拟合的背景像素不足，请增加背景范围')
  const candidates = candidateModels(samples)
  const requested = options.kind && options.kind !== 'auto' ? options.kind : undefined
  const originalSamples=collectSamples(rgba,width,height,options.weights,true)
  const refined=candidates.map(c=>{
    const model=refineModel(originalSamples,c.model),sample=prepareSampler(model),residuals=originalSamples.map(s=>colorResidual(s.rgb,sample(s.x,s.y))).sort((a,b)=>a-b)
    const end=Math.max(1,Math.floor(residuals.length*.82)),residual=residuals.slice(0,end).reduce((s,v)=>s+v,0)/end
    return {model,residual,score:residual+c.score-c.residual}
  })
  const selected=requested?refined.find(c=>c.model.kind===requested)!:[...refined].sort((a,b)=>a.score-b.score)[0],model=selected.model
  const evaluation = evaluateSamples(originalSamples,model,refined.map(c=>({kind:c.model.kind,residual:c.residual,score:c.score})))
  return { model, evaluation }
}

/** 8×8 有序抖动，量化前仅加 −0.492..+0.492 级，且无随机状态。 */
const BAYER = [0,32,8,40,2,34,10,42,48,16,56,24,50,18,58,26,12,44,4,36,14,46,6,38,60,28,52,20,62,30,54,22,3,35,11,43,1,33,9,41,51,19,59,27,49,17,57,25,15,47,7,39,13,45,5,37,63,31,55,23,61,29,53,21]
export function renderBackground(model: BackgroundModel, width: number, height: number, options: { dither?: boolean } = {}) {
  checkSize(width,height)
  const sample=prepareSampler(model)
  const out = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const rgb = sample(x / Math.max(1, width - 1), y / Math.max(1, height - 1)).map(v=>clamp(srgb(v))), p = (y * width + x) * 4
    const d = options.dither === false ? 0 : (BAYER[(y & 7) * 8 + (x & 7)] + .5) / 64 - .5
    for (let c = 0; c < 3; c++) out[p + c] = Math.round(rgb[c] * 255 + d)
    out[p + 3] = 255
  }
  return out
}
export function renderBackground16(model: BackgroundModel, width: number, height: number) {
  checkSize(width,height)
  const sample=prepareSampler(model)
  const out = new Uint16Array(width * height * 4)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const rgb = sample(x / Math.max(1, width - 1), y / Math.max(1, height - 1)).map(v=>clamp(srgb(v))), p = (y * width + x) * 4
    for (let c = 0; c < 3; c++) out[p + c] = Math.round(rgb[c] * 65535)
    out[p + 3] = 65535
  }
  return out
}

/** smooth 无等价 SVG 单渐变，明确返回 null，供矢量调用方保留曲面或选择其他模型。 */
export function backgroundModelToSvg(model: BackgroundModel, id = 'background'): string | null {
  validateBackgroundModel(model)
  if (!/^[A-Za-z_][\w.-]*$/.test(id)) throw new Error('渐变标识只能包含字母、数字、下划线和短横线')
  if (model.kind === 'smooth') return null
  if (model.kind === 'solid') return `<linearGradient id="${id}" color-interpolation="linearRGB"><stop stop-color="${model.stops[0].color}"/></linearGradient>`
  const stops = model.stops.map(s => `<stop offset="${s.position}" stop-color="${s.color}"/>`).join('')
  if (model.kind === 'linear') {
    const a = (model.angle ?? 0) * Math.PI / 180, dx = Math.cos(a), dy = Math.sin(a), span = Math.abs(dx) + Math.abs(dy)
    return `<linearGradient id="${id}" x1="${.5-dx*span/2}" y1="${.5-dy*span/2}" x2="${.5+dx*span/2}" y2="${.5+dy*span/2}" color-interpolation="linearRGB">${stops}</linearGradient>`
  }
  const [cx, cy] = model.center ?? [.5, .5]
  return `<radialGradient id="${id}" cx="${cx}" cy="${cy}" r="${model.radius ?? 1}" gradientTransform="translate(${cx} ${cy}) scale(1 ${model.aspect ?? 1}) translate(${-cx} ${-cy})" color-interpolation="linearRGB">${stops}</radialGradient>`
}
