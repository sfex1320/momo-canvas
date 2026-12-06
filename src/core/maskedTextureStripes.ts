/** 只寻找选区内跨样块重复的窄频峰；频率单位为每 64 像素的周期数。 */
const size = 64, samples = size * size;
const window1D = Float64Array.from({ length: size }, (_, i) => .5 - .5 * Math.cos(2 * Math.PI * (i + .5) / size));
const cosine = Float64Array.from({ length: size }, (_, i) => Math.cos(2 * Math.PI * i / size));
const sine = Float64Array.from({ length: size }, (_, i) => Math.sin(2 * Math.PI * i / size));
// 用局部九像素均值去除渐变和低频结构。单像素二阶差分会把相机颗粒
// 放大到盖过细条纹；频谱检出与幅度拟合必须使用同一个滤波器响应。
const radius = 4, span = radius * 2 + 1;
const boxResponse = cosine.map((_, k) => {
  let gain = 1;
  for (let n = 1; n <= radius; n++) gain += 2 * cosine[k * n & 63];
  return gain / span;
});
function subtractLocalMean(gray: Float32Array, data: Uint8ClampedArray, residual: Float32Array, width: number, height: number) {
  residual.fill(0);
  const columns = new Float64Array(width);
  for (let y = 0; y < span; y++) {
    for (let x = 0; x < width; x++) columns[x] += gray[y * width + x];
  }
  for (let y = radius; y < height - radius; y++) {
    if (y > radius) {
      const enter = (y + radius) * width, leave = (y - radius - 1) * width;
      for (let x = 0; x < width; x++) columns[x] += gray[enter + x] - gray[leave + x];
    }
    let sum = 0;
    for (let i = 0; i < span; i++) sum += columns[i];
    for (let x = radius; x < width - radius; x++) {
      if (x > radius) sum += columns[x + radius] - columns[x - radius - 1];
      const p = y * width + x;
      if (data[p * 4 + 3] === 255) residual[p] = gray[p] - sum / (span * span);
    }
  }
}
type FilterResponse = (x: number, y: number) => number;
const edgeResponse: FilterResponse = (x, y) => 1 - (cosine[x & 63] + cosine[y & 63]) * .5;
const meanResponse: FilterResponse = (x, y) => 1 - boxResponse[x & 63] * boxResponse[y & 63];
type Frequency = { x: number; y: number };
type Peak = Frequency & { fraction: number };

/** 固定尺寸 radix-2 FFT，行/列使用同一内核。 */
function fftLine(real: Float64Array, imag: Float64Array, start: number, stride: number) {
  for (let i = 1, j = 0; i < size; i++) {
    let bit = size >> 1;
    while (j & bit) { j ^= bit; bit >>= 1; }
    j ^= bit;
    if (i < j) {
      const a = start + i * stride, b = start + j * stride;
      [real[a], real[b]] = [real[b], real[a]];
      [imag[a], imag[b]] = [imag[b], imag[a]];
    }
  }
  for (let length = 2; length <= size; length *= 2) {
    const half = length / 2;
    for (let i = 0; i < size; i += length) for (let j = 0; j < half; j++) {
      const a = start + (i+j)*stride, b = a + half*stride, k = j*size/length;
      const r = real[b]*cosine[k] + imag[b]*sine[k], v = imag[b]*cosine[k] - real[b]*sine[k];
      real[b]=real[a]-r; imag[b]=imag[a]-v; real[a]+=r; imag[a]+=v;
    }
  }
}

function peakAt(residual: Float32Array, mask: Uint8Array, width: number, x0: number, y0: number, gain: FilterResponse): Peak | undefined {
  const real = new Float64Array(samples), imag = new Float64Array(samples);
  let coverage = 0;
  for (let y=0; y<size; y++) for (let x=0; x<size; x++) {
    const p = (y0+y)*width+x0+x, weight = window1D[x]*window1D[y]*mask[p]/255;
    real[y*size+x] = residual[p]*weight;
    coverage += weight;
  }
  if (coverage < samples*.14) return;
  for (let i=0; i<size; i++) { fftLine(real,imag,i*size,1); }
  for (let i=0; i<size; i++) { fftLine(real,imag,i,size); }
  let energy = 0, best = 0, fx = 0, fy = 0;
  for (let y=-31; y<=32; y++) for (let x=0; x<=32; x++) {
    if ((x===0 || x===32) && y<0) continue;
    const radius = Math.hypot(x,y);
    if (radius<3) continue;
    const i=(y&63)*size+x, power=real[i]**2+imag[i]**2;
    energy+=power;
    if (radius>=4 && power>best) {best=power;fx=x;fy=y;}
  }
  const fraction = best / energy;
  const response = gain(fx, fy);
  if (!energy || fraction < .14 || response <= 0 || 2*Math.sqrt(best)/coverage/response < 1.8) return;
  return {x:fx,y:fy,fraction};
}

function dominantFrequency(residual: Float32Array, mask: Uint8Array, width: number, height: number, gain: FilterResponse): Frequency | undefined {
  if (width<size || height<size) return;
  const nx=Math.min(5,1+Math.floor((width-size)/32)), ny=Math.min(5,1+Math.floor((height-size)/32));
  const peaks: Peak[]=[];
  for(let row=0;row<ny;row++) for(let column=0;column<nx;column++) {
    const x=Math.round((width-size)*column/Math.max(1,nx-1)), y=Math.round((height-size)*row/Math.max(1,ny-1));
    const peak=peakAt(residual,mask,width,x,y,gain); if(peak)peaks.push(peak);
  }
  if (peaks.length<2) return;
  let winner: Frequency | undefined, topScore=0;
  for (const peak of peaks) {
    const neighbors=peaks.filter(p=>Math.abs(peak.x-p.x)<=1 && Math.abs(peak.y-p.y)<=1);
    if(neighbors.length<Math.max(2,peaks.length*.5))continue;
    const score=neighbors.reduce((sum,p)=>sum+p.fraction,0);
    if(score>topScore){topScore=score;winner=peak;}
  }
  return winner;
}

/** 检出后在半块重叠的 Hann 窗中拟合正弦的相位与振幅，低相关样块不减。 */
function suppressDominantStripes(data: Uint8ClampedArray, mask: Uint8Array, width: number, height: number): boolean {
  if (width < size || height < size) return false;
  const gray = new Float32Array(width*height);
  for(let i=0;i<gray.length;i++){const j=i*4;gray[i]=(54*data[j]+183*data[j+1]+19*data[j+2])/256;}
  const residual = new Float32Array(gray.length);
  for(let y=1;y<height-1;y++)for(let x=1;x<width-1;x++){
    const p=y*width+x;
    if(data[p*4+3]===255)residual[p]=gray[p]-(gray[p-1]+gray[p+1]+gray[p-width]+gray[p+width])*.25;
  }
  let gain = edgeResponse;
  let frequency = dominantFrequency(residual, mask, width, height, gain);
  if (!frequency) {
    subtractLocalMean(gray, data, residual, width, height);
    gain = meanResponse;
    frequency = dominantFrequency(residual, mask, width, height, gain);
  }
  if(!frequency)return suppressCoherentTone(data, mask, residual, width, height);
  const patternCos=new Float32Array(samples),patternSin=new Float32Array(samples);
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const phase=(frequency.x*x+frequency.y*y)&63, i=y*size+x;
    patternCos[i]=cosine[phase];patternSin[i]=sine[phase];
  }
  const response=gain(frequency.x, frequency.y);
  // 正处 Nyquist 时只有余弦支，不能按双边频率把振幅翻倍。
  const basisScale=frequency.x%32===0 && frequency.y%32===0 ? 1 : 2;
  const correction = gray; correction.fill(0);
  let applied = false;
  for(let y0=-32;y0<height;y0+=32)for(let x0=-32;x0<width;x0+=32){
    let total=0, power=0, c=0,s=0;
    const xmin=Math.max(0,-x0),xmax=Math.min(size,width-x0),ymin=Math.max(0,-y0),ymax=Math.min(size,height-y0);
    for(let y=ymin;y<ymax;y++)for(let x=xmin;x<xmax;x++){
      const p=(y0+y)*width+x0+x,k=y*size+x;
      const weight=window1D[y]*window1D[x]*mask[p]/255;
      const r=residual[p];total+=weight;power+=weight*r*r;c+=r*weight*patternCos[k];s+=r*weight*patternSin[k];
    }
    if(total<samples*.055 || !power || basisScale*(c*c+s*s)/(power*total)<.30)continue;
    c*=basisScale/(total*response);s*=basisScale/(total*response);
    const amplitude=Math.hypot(c,s);
    if(amplitude<1.4 || amplitude>42)continue;
    for(let y=ymin;y<ymax;y++)for(let x=xmin;x<xmax;x++){
      const p=(y0+y)*width+x0+x,k=y*size+x;
      correction[p]+=.88*window1D[y]*window1D[x]*(c*patternCos[k]+s*patternSin[k]);
    }
  }
  for(let i=0;i<correction.length;i++) {
    if(!mask[i] || data[i*4+3]!==255 || Math.abs(correction[i])<.5)continue;
    applied=true;
    for(let channel=0;channel<3;channel++)data[i*4+channel]-=correction[i];
  }
  return applied;
}

// Recover a weak, phase-stable sinusoid that is spread across many parts of the selection.
// Strong isolated patterns (hair, text and motifs) do not vote as global low-amplitude noise.
function suppressCoherentTone(data: Uint8ClampedArray, mask: Uint8Array, residual: Float32Array, width: number, height: number): boolean {
  const nx=Math.min(10,Math.floor(width/size)),ny=Math.min(8,Math.floor(height/size));
  if(nx<2 || ny<2 || nx*ny<6)return false;
  type Spectrum={x:number;y:number;r:Float64Array;i:Float64Array;weight:number};
  const spectra:Spectrum[]=[], votes=new Uint16Array(samples);
  for(let row=0;row<ny;row++)for(let col=0;col<nx;col++){
    // Offset alternating rows to break sampling aliases in the phase-fit below.
    const x0=Math.round((width-size)*(col+.23*(row%2))/(nx-.75));
    const y0=Math.round((height-size)*(row+.19*(col%3))/(ny-.6));
    const r=new Float64Array(samples),i=new Float64Array(samples);
    let weight=0;
    for(let y=0;y<size;y++)for(let x=0;x<size;x++){
      const p=(y+y0)*width+x+x0, v=mask[p]/255*window1D[x]*window1D[y];
      if(data[p*4+3]!==255)continue;
      weight+=v; r[y*size+x]=residual[p]*v;
    }
    if(weight<samples*.18)continue;
    for(let k=0;k<size;k++)fftLine(r,i,k*size,1);
    for(let k=0;k<size;k++)fftLine(r,i,k,size);
    const pow=r.map((v,k)=>v*v+i[k]*i[k]);
    for(let ky=-24;ky<=24;ky++)for(let kx=0;kx<=24;kx++){
      if((kx===0 && ky<=0)||Math.hypot(kx,ky)<3.5)continue;
      const k=(ky&63)*size+kx;
      let neighborhood=0;
      for(let yy=-3;yy<=3;yy++)for(let xx=-3;xx<=3;xx++){
        if(Math.abs(yy)<2 && Math.abs(xx)<2)continue;
        neighborhood+=pow[((ky+yy)&63)*size+((kx+xx)&63)];
      }
      const amplitude=2*Math.sqrt(pow[k])/weight/meanResponse(kx,ky);
      if(amplitude>1.4 && amplitude<18 && pow[k]>neighborhood/40*3.1)votes[k]++;
    }
    spectra.push({x:x0,y:y0,r,i,weight});
  }
  if(spectra.length<6)return false;
  const bestBins=Array.from(votes.keys()).filter(k=>votes[k]>=Math.max(5,spectra.length*.42))
    .sort((a,b)=>votes[b]-votes[a]).slice(0,5);
  let best:{fx:number;fy:number;r:number;i:number;score:number}|undefined;
  for(const bin of bestBins){
    const kx=bin%size,ky=(Math.floor(bin/size)+32)%64-32;
    // Searching nearby physical frequencies tests the phase at each actual sample location.
    const sx=Math.ceil(width/size*1.6), sy=Math.ceil(height/size*1.6);
    const coefficients=spectra.map(p=>{
      const norm=2/p.weight/meanResponse(kx,ky),r=p.r[bin]*norm,i=p.i[bin]*norm;
      const amplitude=Math.hypot(r,i),clip=Math.min(1,8/Math.max(.001,amplitude));
      return {x:p.x,y:p.y,r:r*clip,i:i*clip};
    });
    const energy=coefficients.reduce((s,p)=>s+p.r*p.r+p.i*p.i,0)/coefficients.length;
    const angular=2*Math.PI/size;
    const cosY:Float64Array[]=[],sinY:Float64Array[]=[];
    for(let iy=-sy;iy<=sy;iy++){
      const fy=ky+.6*iy/sy;
      const phases=Float64Array.from(coefficients,p=>angular*(fy*p.y+(fy-ky)*(size-1)/2));
      cosY.push(phases.map(Math.cos));sinY.push(phases.map(Math.sin));
    }
    for(let ix=-sx;ix<=sx;ix++){
      const fx=kx+.6*ix/sx;
      const xPhase=coefficients.map(p=>{
        const phase=angular*(fx*p.x+(fx-kx)*(size-1)/2);
        const c=Math.cos(phase),s=Math.sin(phase);
        return [p.r*c+p.i*s,p.i*c-p.r*s];
      });
      for(let iy=-sy;iy<=sy;iy++){
        const fy=ky+.6*iy/sy;
        let real=0,imag=0;
        for(let n=0;n<coefficients.length;n++){
          const c=cosY[iy+sy][n],s=sinY[iy+sy][n];
          real+=xPhase[n][0]*c+xPhase[n][1]*s;
          imag+=xPhase[n][1]*c-xPhase[n][0]*s;
        }
        real/=coefficients.length;imag/=coefficients.length;
        const amplitude=Math.hypot(real,imag),score=amplitude*amplitude/energy;
        if(amplitude<1.5 || amplitude>11 || score<.44 || (best && score<=best.score))continue;
        best={fx:fx*angular,fy:fy*angular,r:real,i:imag,score};
      }
    }
  }
  if(!best)return false;
  const tone=refineCoherentTone(residual,mask,data,width,height,best);
  const cosX=Float64Array.from({length:width},(_,x)=>Math.cos(tone.fx*x));
  const sinX=Float64Array.from({length:width},(_,x)=>Math.sin(tone.fx*x));
  for(let y=0;y<height;y++){
    const c=Math.cos(tone.fy*y),s=Math.sin(tone.fy*y);
    const a=c*tone.r-s*tone.i,b=-s*tone.r-c*tone.i;
    for(let x=0;x<width;x++){
      const p=y*width+x,j=p*4;
      if(!mask[p] || data[j+3]!==255)continue;
      const correction=a*cosX[x]+b*sinX[x];
      for(let ch=0;ch<3;ch++)data[j+ch]-=correction;
    }
  }
  return true;
}


/** Refine the frequency and amplitude on independent spatial samples after FFT tiles agree.
 * Tile-bin quantisation attenuates weak stripes near a frequency-bin boundary. */
function refineCoherentTone(
  residual: Float32Array, mask: Uint8Array, data: Uint8ClampedArray,
  width: number, height: number, coarse: {fx: number; fy: number; r: number; i: number},
) {
  const stride = Math.max(3, Math.ceil(Math.sqrt(width * height / 18000)));
  const px: number[] = [], py: number[] = [], values: number[] = [];
  for (let y=radius; y<height-radius; y+=stride) {
    // Stagger the lattice so diagonal and horizontal tones do not alias the samples.
    const offset = (Math.floor(y/stride)*7) % stride;
    for (let x=radius+offset; x<width-radius; x+=stride) {
      const p = y*width+x;
      if (mask[p]<224 || data[4*p+3]!==255 || Math.abs(residual[p])>32) continue;
      px.push(x); py.push(y); values.push(residual[p]);
    }
  }
  if (values.length<400) return coarse;
  const response1D = (rad: number) => Math.abs(rad)<1e-6 ? 1 : Math.sin(span*rad*.5)/(span*Math.sin(rad*.5));
  const fractionalGain = (fx: number, fy: number) => 1-response1D(fx)*response1D(fy);
  const fit = (fx: number, fy: number, prior?: {r:number;i:number}) => {
    const gain = fractionalGain(fx,fy);
    let cc=0,ss=0,cs=0,rc=0,rs=0;
    for(let j=0;j<values.length;j++){
      const phase=fx*px[j]+fy*py[j], c=Math.cos(phase), s=-Math.sin(phase);
      const error=values[j]-(prior ? gain*(prior.r*c+prior.i*s) : 0);
      const weight=Math.min(1,6/Math.max(.01,Math.abs(error)));
      cc+=weight*c*c; ss+=weight*s*s; cs+=weight*c*s;
      rc+=weight*c*values[j]; rs+=weight*s*values[j];
    }
    const det=cc*ss-cs*cs;
    if(det<1 || gain<.02)return {fx,fy,r:0,i:0,power:0};
    const r=(ss*rc-cs*rs)/det, i=(cc*rs-cs*rc)/det;
    return {fx,fy,r:r/gain,i:i/gain,power:(r*rc+i*rs)/(cc+ss)};
  };
  let best=fit(coarse.fx,coarse.fy);
  for(const step of [.13,.05,.018]){
    const seed=best;
    for(let dy=-1;dy<=1;dy++) for(let dx=-1;dx<=1;dx++){
      if(!dx && !dy)continue;
      const trial=fit(seed.fx+dx*step*2*Math.PI/width,seed.fy+dy*step*2*Math.PI/height);
      if(trial.power>best.power)best=trial;
    }
  }
  for(let repeat=0;repeat<3;repeat++)best=fit(best.fx,best.fy,best);
  const amp=Math.hypot(best.r,best.i), priorAmp=Math.hypot(coarse.r,coarse.i);
  return amp>=.65*priorAmp && amp<=Math.min(12,priorAmp*1.85) ? best : coarse;
}


/** A second, globally coherent band may remain behind the first.
 * Only revisit selections with an accepted correction, and independently verify
 * the next pattern against the cleaned pixels before subtracting it. */
export function suppressTextureStripes(data: Uint8ClampedArray, mask: Uint8Array, width: number, height: number): boolean {
  if (!suppressDominantStripes(data, mask, width, height)) return false;
  const gray = new Float32Array(width*height);
  for(let p=0;p<gray.length;p++){
    const j=p*4;
    gray[p]=(54*data[j]+183*data[j+1]+19*data[j+2])/256;
  }
  const residual=new Float32Array(gray.length);
  subtractLocalMean(gray,data,residual,width,height);
  suppressCoherentTone(data,mask,residual,width,height);
  return true;
}
