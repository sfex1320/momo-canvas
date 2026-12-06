function refineEllipse(train: Sample[],hold: Sample[],first: Field | undefined): Field | undefined {
  const chosen=train.length>700?train.filter((_,i)=>i%Math.ceil(train.length/700)===0):train
  const starts=[[0,0,1],[-.35,.2,.8],[.35,-.2,1.3]]
  if(first?.kind==='radial')starts.unshift([first.centerX,first.centerY,first.aspect])
  const idx=[[0,1,2,3,6],[0,1,2,4,7],[0,1,2,5,8]]
  let winner:Field|undefined, error=Infinity
  for(const [cx,cy,aspect] of starts){
    const initial=fit('radial',chosen,cx,cy,aspect)
    if(!initial)continue
    let p=Float64Array.from([cx,cy,Math.log(aspect),...initial.rgb,...initial.dx])
    function calc(v:Float64Array,derivatives:boolean) {
      const norm=new Float64Array(81),b=new Float64Array(9),row=new Float64Array(5);let loss=0
      const a=Math.exp(v[2])
      for(const s of chosen){
        const xx=(s.x-v[0])*a, y=s.y-v[1], r=Math.max(.0001,Math.sqrt(xx*xx+y*y))
        for(let c=0;c<3;c++){
          const residual=s.color[c]-v[c+3]-r*v[c+6],w=1/Math.sqrt(1+(residual/1.2)**2)
          loss+=1/w-1
          if(!derivatives)continue
          const d=v[c+6]/r;row[0]=-xx*a*d;row[1]=-y*d;row[2]=xx*xx*d;row[3]=1;row[4]=r
          for(let i=0;i<5;i++){
            const u=idx[c][i];b[u]+=w*residual*row[i]
            for(let j=i;j<5;j++)norm[u*9+idx[c][j]]+=w*row[i]*row[j]
          }
        }
      }
      if(!derivatives)return {loss}
      for(let i=0;i<9;i++){for(let j=0;j<i;j++)norm[i*9+j]=norm[j*9+i];norm[i*9+i]+=.0001}
      return {loss,step:solve(norm,b,9)}
    }
    for(let k=0;k<20;k++){
      const base=calc(p,true),d=base.step
      if(!d)break
      let scale=1/Math.max(1,Math.abs(d[0])*3,Math.abs(d[1])*3,Math.abs(d[2])*2)
      let changed=false
      for(let j=0;j<8;j++,scale*=.5){
        const next=p.map((v,i)=>v+d[i]*scale)
        if(Math.abs(next[0])>1.6||Math.abs(next[1])>1.6||Math.abs(next[2])>1.45)continue
        if(calc(next,false).loss<base.loss-1e-8){p=next;changed=true;break}
      }
      if(!changed)break
    }
    const model=fit('radial',train,p[0],p[1],Math.exp(p[2]))
    const score=evaluate(model,hold)
    if(score.loss<error){winner=model;error=score.loss}
  }
  return winner
}


/** Estimate gradient parameters from repeated 8-bit code transitions.
 * Only complete, locally homogeneous measurement cells contribute. */
interface ToneModel { kind: 'flat'|'linear'|'radial'; centerX:number; centerY:number; aspect:number; rgb:number[]; dx:number[]; dy:number[] }
interface ToneGrid { channels:Float32Array[];ok:Uint8Array;w:number;h:number;step:number }
function solve(a:Float64Array,b:Float64Array,n:number) {
  for(let i=0;i<n;i++) {
    let best=i
    for(let k=i+1;k<n;k++)if(Math.abs(a[k*n+i])>Math.abs(a[best*n+i]))best=k
    if(Math.abs(a[best*n+i])<1e-7)return undefined
    if(best!==i){for(let j=i;j<n;j++){const t=a[i*n+j];a[i*n+j]=a[best*n+j];a[best*n+j]=t}const t=b[i];b[i]=b[best];b[best]=t}
    for(let k=i+1;k<n;k++){
      const f=a[k*n+i]/a[i*n+i];for(let j=i;j<n;j++)a[k*n+j]-=f*a[i*n+j];b[k]-=f*b[i]
    }
  }
  for(let i=n-1;i>=0;i--){for(let j=i+1;j<n;j++)b[i]-=a[i*n+j]*b[j];b[i]/=a[i*n+i]}
  return b
}
function quantizer(sigma:number) {
  const slope=new Float64Array(2049), change=new Float64Array(2049)
  for(let i=0;i<slope.length;i++){
    const x=i/2048-.5
    slope[i]=(Math.exp(-.5*((x-.5)/sigma)**2)+Math.exp(-.5*((x+.5)/sigma)**2))/(sigma*Math.sqrt(2*Math.PI))
  }
  change[0]=-.5
  for(let i=1;i<change.length;i++)change[i]=change[i-1]+(slope[i]+slope[i-1])/4096
  return {slope,change}
}
export function calibrateQuantizedTone(model:ToneModel,g:ToneGrid,width:number,height:number):void {
  if(model.kind==='flat' || g.w*g.h<4000)return
  const radial=model.kind==='radial', n=9, m=radial?5:3, block=16
  const ids=Array.from({length:3},(_,c)=>radial?[0,1,2,3+c,6+c]:[c,c+3,c+6])
  const old=Float64Array.from(radial?[model.centerX,model.centerY,Math.log(model.aspect),...model.rgb,...model.dx]:[...model.rgb,...model.dx,...model.dy]),p=old.slice()
  const xc=Float64Array.from({length:g.w},(_,i)=>Math.min(width-.5,(i+.5)*g.step)/width-.5)
  const yc=Float64Array.from({length:g.h},(_,i)=>Math.min(height-.5,(i+.5)*g.step)/height-.5)
  const blockCols=Math.floor(g.w/block),blockRows=Math.floor(g.h/block),mask=g.ok, valid:number[]=[]
  for(let by=0;by<blockRows;by++)for(let bx=0;bx<blockCols;bx++){
    const first=by*block*g.w+bx*block;let used=0,large=0
    for(let j=0;j<block;j+=2)for(let i=0;i<block;i+=2){
      const xx=bx*block+i, yy=by*block+j, pos=first+j*g.w+i
      if(!mask[pos])continue
      used++
      const x=xc[xx],y=yc[yy],v=radial?Math.hypot((x-model.centerX)*model.aspect,y-model.centerY):x
      let max=0
      for(let c=0;c<3;c++)max=Math.max(max,Math.abs(g.channels[c][pos]-(model.rgb[c]+model.dx[c]*v+model.dy[c]*y)))
      if(max>11)large++
    }
    if(used===64&&large<=3)valid.push(first)
  }
  if(valid.length<28)return
  // Fixed holdback stripes are scored without contributing to estimation.
  const chosen=valid.filter((_,i)=>i%7!==3),test=valid.filter((_,i)=>i%7===3)
  if(test.length<4)return
  const basis=new Float64Array(5)
  function objective(coeff:Float64Array,pass:number,train:boolean,scale:number) {
    const estimate=new Float64Array(n*n),target=new Float64Array(n),table=quantizer(scale)
    let loss=0,observations=0
    const source=train?chosen:test
    const spacing=g.w*g.h>300000?2:1
    const aspect=radial?Math.exp(coeff[2]):1
    const sums=new Float64Array(3*m),sumE=new Float64Array(3),sumW=new Float64Array(3)
    for (let q=0;q<source.length;q++){
      const pos=source[q],x0=pos%g.w,y0=(pos-x0)/g.w
      sums.fill(0);sumE.fill(0);sumW.fill(0)
      for(let j=(pass+q)%spacing;j<block;j+=spacing)for(let i=(pass*3+q)%spacing;i<block;i+=spacing){
        const index=pos+j*g.w+i,x=xc[x0+i],y=yc[y0+j]
        if(!mask[index])continue
        const dx=radial?(x-coeff[0])*aspect:x, dy=radial?y-coeff[1]:y
        const r=radial?Math.max(.00001,Math.sqrt(dx*dx+dy*dy)):0
        for(let c=0;c<3;c++){
          const indices=ids[c],v=radial?coeff[c+3]+coeff[c+6]*r:coeff[c]+coeff[c+3]*x+coeff[c+6]*y
          const z=Math.floor(v+.5),at=Math.min(2048,Math.max(0,Math.round((v-z+.5)*2048)))
          const error=g.channels[c][index]-z-table.change[at]
          const weight=Math.min(1,5/Math.max(.1,Math.abs(error)))
          sumE[c]+=weight*error;sumW[c]+=weight
          if(!train){loss+=weight*error*error;observations++;continue}
          const slope=table.slope[at]
          if(radial){
            const dr=coeff[c+6]*slope/r
            basis[0]=-dx*aspect*dr;basis[1]=-dy*dr;basis[2]=dx*dx*dr;basis[3]=slope;basis[4]=r*slope
          }else{basis[0]=slope;basis[1]=slope*x;basis[2]=slope*y}
          for(let a=0;a<m;a++){
            const wa=weight*basis[a],u=indices[a]
            sums[c*m+a]+=wa;target[u]+=wa*error
            for(let b=a;b<m;b++)estimate[u*n+indices[b]]+=wa*basis[b]
          }
        }
      }
      for(let c=0;c<3;c++){
        if(sumW[c]<2)continue
        const denom=.999/sumW[c]
        if(!train){loss-=sumE[c]*sumE[c]*denom;continue}
        for(let a=0;a<m;a++){
          const v=denom*sums[c*m+a],u=ids[c][a]
          target[u]-=v*sumE[c]
          for(let b=a;b<m;b++)estimate[u*n+ids[c][b]]-=v*sums[c*m+b]
        }
      }
    }
    if(!train)return {loss:loss/Math.max(1,observations)}
    for(let i=0;i<n;i++){estimate[i*n+i]+=.0001;for(let j=0;j<i;j++)estimate[i*n+j]=estimate[j*n+i]}
    return {step:solve(estimate,target,n)}
  }
  let iteration=0
  for(const sigma of [.24,.16,.10,.062,.04,.027]){
    for(let j=0;j<2;j++){
      const d=objective(p,iteration++,true,sigma).step
      if(!d)return
      let length=.01
      for(let k=radial?3:0;k<n;k++)length=Math.max(length,Math.abs(d[k]))
      const clip=Math.min(1,.3*sigma/length)
      for(let k=0;k<n;k++)p[k]+=clip*d[k]
    }
  }
  if(!p.every(Number.isFinite))return
  const before=objective(old,0,false,.10).loss!,after=objective(p,0,false,.10).loss!
  if(after>before-.0002)return
  for(const x of [-.5,0,.5])for(const y of [-.5,0,.5])for(let c=0;c<3;c++){
    const v=(s:Float64Array)=>radial?s[c+3]+s[c+6]*Math.hypot((x-s[0])*Math.exp(s[2]),y-s[1]):s[c]+x*s[c+3]+y*s[c+6]
    if(Math.abs(v(old)-v(p))>.9)return
  }
  if(radial){model.centerX=p[0];model.centerY=p[1];model.aspect=Math.exp(p[2])}
  for(let c=0;c<3;c++){
    model.rgb[c]=p[(radial?3:0)+c];model.dx[c]=p[(radial?6:3)+c];if(!radial)model.dy[c]=p[6+c]
  }
}


/** Fit a selected, opaque flat/gradient layer. All colour values use the input's
 * 8-bit RGB space. weights are 0..255 per pixel. The function leaves rejected
 * regions byte-identical and does not change alpha or edit a translucent pixel. */
export type FittedTone = 'flat' | 'linear' | 'radial'
type C3 = [number, number, number]
type Sample = { x: number; y: number; color: C3 }
interface Field {
  kind: FittedTone
  centerX: number
  centerY: number
  aspect: number
  rgb: C3
  dx: C3
  dy: C3
}

const zeros = (): C3 => [0, 0, 0]
function value(f: Field, x: number, y: number, channel: number) {
  return f.rgb[channel] + f.dx[channel] * x + f.dy[channel] * y
}
function coordinates(f: Field, x: number, y: number) {
  return f.kind === 'radial' ? Math.hypot((x - f.centerX) * f.aspect, y - f.centerY) : x
}
function median(sorted: number[]) {
  const m = sorted.length >> 1
  return sorted.length % 2 ? sorted[m] : (sorted[m - 1] + sorted[m]) / 2
}

function fit(kind: FittedTone, samples: Sample[], cx = 0, cy = 0, aspect = 1, iterations = 6): Field | undefined {
  const model: Field = { kind, centerX: cx, centerY: cy, aspect, rgb: zeros(), dx: zeros(), dy: zeros() }
  const weights = new Float64Array(samples.length).fill(1)
  const vx = Float64Array.from(samples, s => kind === 'flat' ? 0 : coordinates(model,s.x,s.y))
  for (let step = 0; step < iterations; step++) {
    let weight = 0, sx = 0, sy = 0, xx = 0, yy = 0, xy = 0
    const sum = zeros(), xc = zeros(), yc = zeros()
    for (let j = 0; j < samples.length; j++) {
      const s = samples[j], w = weights[j], x = vx[j], y = kind === 'linear' ? s.y : 0
      weight += w; sx += w*x; sy += w*y; xx += w*x*x; yy += w*y*y; xy += w*x*y
      for (let c = 0; c < 3; c++) {
        const v = w*s.color[c]
        sum[c] += v; xc[c] += x*v; yc[c] += y*v
      }
    }
    if (weight < 1) return undefined
    const a = xx - sx*sx/weight, b = xy - sx*sy/weight, d = yy - sy*sy/weight
    if ((kind === 'linear' && a*d-b*b < 1e-10) || (kind === 'radial' && a < 1e-8)) return undefined
    for (let c = 0; c < 3; c++) {
      const u = xc[c] - sx*sum[c]/weight, v = yc[c] - sy*sum[c]/weight
      if (kind === 'linear') {
        model.dx[c] = (u*d-v*b)/(a*d-b*b)
        model.dy[c] = (v*a-u*b)/(a*d-b*b)
      } else if (kind === 'radial') model.dx[c] = u/a
      model.rgb[c] = (sum[c]-model.dx[c]*sx-model.dy[c]*sy)/weight
    }
    if (step+1 === iterations) break
    for (let j = 0; j < samples.length; j++) {
      const s = samples[j]; let sq = 0
      for (let c = 0; c < 3; c++) {
        const err = s.color[c] - value(model,vx[j],s.y,c)
        sq += err*err
      }
      weights[j] = Math.pow(Math.min(1,1.8/Math.max(.1,Math.sqrt(sq))),1.3)
    }
  }
  return model
}

function evaluate(model: Field | undefined, rows: Sample[]) {
  if (!model) return { med: Infinity, coverage: 0, loss: Infinity }
  const err = rows.map(s => {
    const x = coordinates(model,s.x,s.y)
    return Math.max(...s.color.map((v,c) => Math.abs(v-value(model,x,s.y,c))))
  }).sort((a,b)=>a-b)
  const med = median(err)
  const coverage = err.filter(v => v <= 4.5).length / err.length
  return { med, coverage, loss: med + .2*err[Math.floor(err.length*.7)] }
}

function bestField(rows: Sample[], ratio: number): Field | undefined {
  if (rows.length < 24) return undefined
  const train = rows.filter((_,i)=>i%5!==2), hold = rows.filter((_,i)=>i%5===2)
  const flat = fit('flat',train), linear = fit('linear',train)
  const f = evaluate(flat,hold), l = evaluate(linear,hold)
  let selected = f.loss <= l.loss+.16 ? flat : linear
  let quality = selected === flat ? f : l
  if (quality.med > .33) {
    const coarse = train.length <= 540 ? train : train.filter((_,i)=>i%Math.ceil(train.length/540)===0)
    for (const aspect of Math.abs(ratio-1) < .05 ? [1] : [1,ratio]) {
      let cx = 0, cy = 0, best = Infinity
      for (const increment of [.25,.1,.045,.02,.01,.005,.0025,.0012,.0006]) {
        const startX = cx, startY = cy
        const span = increment === .25 ? 3 : 1
        for (let j=-span; j<=span; j++) for (let i=-span; i<=span; i++) {
          const x = startX+i*increment, y = startY+j*increment
          const trial = fit('radial',coarse,x,y,aspect,3)
          if (!trial) continue
          let loss = 0
          for (const s of coarse) {
            const radius = coordinates(trial,s.x,s.y)
            for(let c=0;c<3;c++) {
              const residual = value(trial,radius,s.y,c)-s.color[c]
              loss += Math.sqrt(1 + residual*residual)-1
            }
          }
          if (loss < best) { best = loss; cx = x; cy = y }
        }
      }
      const radial = fit('radial',train,cx,cy,aspect)
      const r = evaluate(radial,hold)
      if (r.loss+.3 < quality.loss) { selected = radial; quality = r }
    }
  }
  if (quality.med>.4) {
    const ellipse=refineEllipse(train,hold,selected)
    const check=evaluate(ellipse,hold)
    if(ellipse && check.loss+(selected?.kind==='radial'?.015:.075)<quality.loss) {selected=ellipse;quality=check}
  }
  if (!selected || quality.coverage < .73 || quality.med > 3.3) return undefined
  return fit(selected.kind,rows,selected.centerX,selected.centerY,selected.aspect)
}

interface Grid {
  channels: Float32Array[]
  ok: Uint8Array
  rough: Float32Array
  w: number
  h: number
  step: number
}
function measure(data: Uint8ClampedArray, mask: ArrayLike<number>, w: number, h: number): Grid {
  const step = Math.max(1,Math.ceil(Math.max(w,h)/1100)), gw = Math.ceil(w/step), gh = Math.ceil(h/step)
  const n = gw*gh, channels = Array.from({length:3},()=>new Float32Array(n))
  const ok = new Uint8Array(n), rough = new Float32Array(n)
  for (let j=0; j<gh; j++) for (let i=0; i<gw; i++) {
    const p=j*gw+i, x0=i*step, y0=j*step, x1=Math.min(x0+step,w), y1=Math.min(y0+step,h)
    let sum0=0,sum1=0,sum2=0,square=0,count=0
    for (let y=y0; y<y1; y++) for (let x=x0; x<x1; x++) {
      const offset=y*w+x, s=4*offset
      if (mask[offset]<220 || data[s+3]!==255) continue
      const r=data[s],g=data[s+1],b=data[s+2]
      sum0+=r;sum1+=g;sum2+=b;square+=r*r+g*g+b*b;count++
    }
    if (count < .9*(x1-x0)*(y1-y0)) continue
    ok[p]=1
    channels[0][p]=sum0/count;channels[1][p]=sum1/count;channels[2][p]=sum2/count
    rough[p]=Math.sqrt(Math.max(0,(square/count-(sum0*sum0+sum1*sum1+sum2*sum2)/(count*count))/3))
  }
  return {channels,ok,rough,w:gw,h:gh,step}
}
function samples(g: Grid,w: number,h: number) {
  const result: Sample[] = []
  const tile = Math.max(8,Math.round(Math.max(g.w,g.h)/56))
  for (let y=0; y+tile<=g.h; y+=tile) for (let x=0; x+tile<=g.w; x+=tile) {
    const values: number[][]=[[],[],[]]
    // Subsample large tiles at established cell centres.
    const stride = Math.max(1,Math.floor(tile/14))
    let n=0, sx=0, sy=0
    for (let b=y; b<y+tile; b+=stride) for (let a=x; a<x+tile; a+=stride) {
      n++
      const p=b*g.w+a
      if (!g.ok[p]) continue
      sx+=Math.min(w-.5,(a+.5)*g.step)/w-.5
      sy+=Math.min(h-.5,(b+.5)*g.step)/h-.5
      for (let c=0;c<3;c++) values[c].push(g.channels[c][p])
    }
    if (values[0].length<n*.9) continue
    const count=values[0].length
    const color=values.map(v=>{
      v.sort((a,b)=>a-b)
      const lo=v[Math.floor(count*.1)],hi=v[Math.min(count-1,Math.floor(count*.9))]
      return v.reduce((s,n)=>s+Math.max(lo,Math.min(hi,n)),0)/count
    }) as C3
    result.push({x:sx/count,y:sy/count,color})
  }
  return result
}
function box(a: Float32Array, w: number,h: number,r: number) {
  const tmp = new Float32Array(a.length), res = new Float32Array(a.length)
  for (let y=0;y<h;y++) {
    let sum=0
    for(let x=0;x<Math.min(w,r+1);x++) sum+=a[y*w+x]
    for(let x=0;x<w;x++){
      tmp[y*w+x]=sum/(Math.min(w-1,x+r)-Math.max(0,x-r)+1)
      if(x-r>=0)sum-=a[y*w+x-r]
      if(x+r+1<w)sum+=a[y*w+x+r+1]
    }
  }
  for(let x=0;x<w;x++){
    let sum=0
    for(let y=0;y<Math.min(h,r+1);y++)sum+=tmp[y*w+x]
    for(let y=0;y<h;y++){
      res[y*w+x]=sum/(Math.min(h-1,y+r)-Math.max(0,y-r)+1)
      if(y-r>=0)sum-=tmp[(y-r)*w+x]
      if(y+r+1<h)sum+=tmp[(y+r+1)*w+x]
    }
  }
  return res
}

/** Most tiles of a clean 8-bit ramp have adjacent colour changes of at most
 * one code value in both directions. Test the original samples independently
 * of the fitted geometry to avoid repainting a naturally elliptical gradient. */
function hasCleanSteps(data: Uint8ClampedArray, mask: ArrayLike<number>, w: number, h: number) {
  const tile = Math.max(16, Math.round(Math.max(w,h)/60))
  const stride = Math.max(1, Math.floor(tile/13))
  const reach = Math.max(1, Math.ceil(Math.max(w,h)/1100))
  let regular=0, valid=0
  for (let y=0; y+tile<h; y+=tile) for(let x=0; x+tile<w; x+=tile) {
    let checked=0, jumps=0
    for (let j=y; j<y+tile-reach; j+=stride) for (let i=x; i<x+tile-reach; i+=stride) {
      const p=j*w+i, q=p+reach, t=p+reach*w
      if(mask[p]<220 || mask[q]<220 || mask[t]<220 || data[4*p+3]!==255 || data[4*q+3]!==255 || data[4*t+3]!==255)continue
      checked++
      for (let c=0;c<3;c++) {
        if (Math.abs(data[4*p+c]-data[4*q+c])>1 || Math.abs(data[4*p+c]-data[4*t+c])>1) {jumps++;break}
      }
    }
    if (checked < Math.max(12,.55*((tile-reach)/stride)**2))continue
    valid++
    if (jumps <= checked*.005) regular++
  }
  return valid>=16 && regular>=valid*.94
}
export function fitSelectedTone(data: Uint8ClampedArray, mask: Uint8Array | Uint8ClampedArray, width: number,height: number): FittedTone | undefined {
  if (!Number.isInteger(width)||!Number.isInteger(height)||width<8||height<8||data.length!==4*width*height||mask.length!==width*height)return undefined
  const g=measure(data,mask,width,height), f=bestField(samples(g,width,height),width/height)
  if (!f) return undefined
  if (hasCleanSteps(data,mask,width,height)) return f.kind
  calibrateQuantizedTone(f,g,width,height)
  const bad=new Float32Array(g.w*g.h), noise=new Float32Array(bad.length), probe:number[]=[]
  for(let j=0;j<g.h;j++)for(let i=0;i<g.w;i++){
    const p=j*g.w+i, y=Math.min(height-.5,(j+.5)*g.step)/height-.5
    const x=coordinates(f,Math.min(width-.5,(i+.5)*g.step)/width-.5,y)
    if(!g.ok[p]){bad[p]=1;continue}
    let max=0
    for(let c=0;c<3;c++){
      g.channels[c][p]-=value(f,x,y,c)
      max=Math.max(max,Math.abs(g.channels[c][p]))
    }
    if(max>24)bad[p]=1
    if(p%17===0)probe.push(max)
  }
  if(!probe.length)return undefined
  probe.sort((a,b)=>a-b)
  // A clean 8-bit ramp needs no additional quantization.
  if(probe[Math.min(probe.length-1,Math.floor(.9*probe.length))]<=.8) return f.kind
  for (const v of g.channels) {
    const low=box(v,g.w,g.h,4), fine=box(v,g.w,g.h,2)
    for(let p=0;p<v.length;p++) {
      if(!g.ok[p])continue
      if(Math.abs(low[p])>8.5)bad[p]=1
      noise[p]+=(v[p]-fine[p])**2/3
    }
  }
  const power=box(noise,g.w,g.h,4),roughProbe:number[]=[]
  for(let p=0;p<power.length;p++){
    power[p]+=g.rough[p]**2
    if(g.ok[p] && p%17===0)roughProbe.push(power[p])
  }
  roughProbe.sort((a,b)=>a-b)
  const threshold=Math.max(25,2.7*median(roughProbe))
  for(let p=0;p<power.length;p++)if(power[p]>threshold)bad[p]=1
  const border=box(bad,g.w,g.h,3)
  for(let y=0;y<height;y++){
    const v=(y+.5)/height-.5
    for(let i=0;i<width;i++){
      const p=y*width+i, b=4*p, tile=Math.floor(y/g.step)*g.w+Math.floor(i/g.step)
      if(!mask[p] || data[b+3]!==255 || border[tile]>0)continue
      const x=coordinates(f,(i+.5)/width-.5,v)
      let delta=0
      for(let c=0;c<3;c++)delta=Math.max(delta, Math.abs(value(f,x,v,c)-data[b+c]))
      if(delta>24)continue
      for(let c=0;c<3;c++)data[b+c]+=mask[p]/255*(value(f,x,v,c)-data[b+c])
    }
  }
  return f.kind
}

