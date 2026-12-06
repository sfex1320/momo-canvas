type Grid = { cuts: number[]; pitch: number; phase: number; matched: number; expected: number };
type Edge = { a: number; b: number; delta: number[]; weight: number };
export type BackgroundBlockEstimate = { x?: Grid; y?: Grid; edges?: number; cells?: number; reason?: string };
const median=(a:number[])=>{
  if(!a.length)return 0;
  a.sort((x,y)=>x-y);
  const m=a.length>>1;
  return a.length%2?a[m]:(a[m-1]+a[m])*.5;
};

// Extrapolate two three-pixel strips to the seam. A linear ramp cancels
// while a step in the colour of the whole neighbouring cell is retained.
function seam(data:Uint8ClampedArray, i:number, stride:number, c:number) {
  i+=c;
  return .5*(data[i]+data[i+stride]+data[i+2*stride]-data[i-stride]-data[i-2*stride]-data[i-3*stride])-
    (data[i+3*stride]+data[i+4*stride]+data[i+5*stride]-data[i-4*stride]-data[i-5*stride]-data[i-6*stride])/6;
}
function profile(data:Uint8ClampedArray,mask:Uint8Array,w:number,h:number,vertical:boolean) {
  const n=vertical?w:h, across=vertical?h:w, step=vertical?1:w;
  const count=new Uint32Array(n), strength=new Float64Array(n);
  const spacing=Math.max(1,Math.round(Math.max(w,h)/1280));
  for(let other=0;other<across;other+=spacing) {
    for(let x=6,p=vertical?other*w+6:6*w+other;x<n-5;x++,p+=step) {
      if(mask[p]<200||mask[p-6*step]<200||mask[p+5*step]<200)continue;
      const i=p*4, s=4*step;
      if(data[i+3]!==255||data[i-6*s+3]!==255||data[i+5*s+3]!==255)continue;
      const r=seam(data,i,s,0),g=seam(data,i,s,1),b=seam(data,i,s,2);
      strength[x]+=Math.min(14,Math.sqrt((r*r+g*g+b*b)/3));count[x]++;
    }
  }
  let maxSupport=0;
  for(let x=0;x<n;x++){if(count[x])strength[x]/=count[x];maxSupport=Math.max(maxSupport,count[x]);}
  const valid=new Uint8Array(n), sharp=new Float32Array(n), required=Math.max(6,maxSupport*.075);
  for(let x=11;x<n-10;x++){
    if(Math.min(count[x],count[x-5],count[x+5])<required)continue;
    valid[x]=1;
    sharp[x]=strength[x]-(strength[x-3]+strength[x+3]+strength[x-4]+strength[x+4]+strength[x-5]+strength[x+5])/6;
  }
  return {valid,sharp};
}
function inferGrid(valid:Uint8Array,sharp:Float32Array):Grid|undefined {
  const n=sharp.length,noise:number[]=[];
  for(let x=0;x<n;x++)if(valid[x])noise.push(Math.abs(sharp[x]));
  if(noise.length<48)return;
  const threshold=Math.max(.30,3.8*median(noise));
  const peaks:number[]=[];
  for(let x=2;x<n-2;x++)if(valid[x]&&sharp[x]>threshold&&sharp[x]>=Math.max(sharp[x-2],sharp[x-1])&&sharp[x]>Math.max(sharp[x+1],sharp[x+2]))peaks.push(x);
  if(peaks.length<6)return;
  const strongest=peaks.slice().sort((a,b)=>sharp[b]-sharp[a]).slice(0,48).sort((a,b)=>a-b);
  const nearby=new Int32Array(n).fill(-1);
  for(const p of peaks)for(let x=Math.max(0,p-2);x<=Math.min(n-1,p+2);x++){
    if(nearby[x]===-1||Math.abs(nearby[x]-x)>Math.abs(p-x))nearby[x]=p;
  }
  let bestScore=0, best:Grid|undefined;
  const tried=new Set<string>();
  for(let i=0;i<strongest.length;i++)for(let j=i+1;j<strongest.length;j++){
    const gap=strongest[j]-strongest[i];
    if(gap>768)break;
    for(let div=1;div<=8;div++){
      let pitch=gap/div, origin=strongest[i];
      if(pitch<8||pitch>192)continue;
      const key=Math.round(pitch*8)+'/'+Math.round((origin%pitch)*2);
      if(tried.has(key))continue;
      tried.add(key);
      let count=0,expected=0,energy=0,sK=0,sV=0,sKK=0,sKV=0;
      for(let pass=0;pass<2;pass++){
        count=0;expected=0;energy=0;sK=0;sV=0;sKK=0;sKV=0;
        const first=Math.ceil((6-origin)/pitch),last=Math.floor((n-7-origin)/pitch);
        for(let k=first;k<=last;k++){
          const x=Math.round(origin+k*pitch);
          if(!valid[x])continue;
          expected++;
          const v=nearby[x];if(v<0)continue;
          count++;energy+=Math.min(12,sharp[v]);sK+=k;sV+=v;sKK+=k*k;sKV+=k*v;
        }
        if(count<6||count<expected*.67)break;
        const slope=(count*sKV-sK*sV)/(count*sKK-sK*sK);
        origin=(sV-slope*sK)/count;pitch=slope;
      }
      const ratio=count/Math.max(expected,1);
      if(count<6||ratio<.77||energy/count<Math.max(.46,threshold*1.3))continue;
      const score=energy/count*ratio**2*Math.sqrt(count);
      if(score<=bestScore)continue;
      const cuts=[0];
      for(let k=Math.ceil((1-origin)/pitch);k<=(n-1-origin)/pitch;k++){
        const x=Math.round(origin+k*pitch), measured=nearby[x];
        cuts.push(measured>0&&Math.abs(measured-x)<=1?measured:x);
      }
      cuts.push(n);bestScore=score;best={cuts,pitch,phase:((origin%pitch)+pitch)%pitch,matched:count,expected};
    }
  }
  return best;
}
function edge(data:Uint8ClampedArray,mask:Uint8Array,w:number,h:number,vertical:boolean,x:number,y0:number,y1:number,a:number,b:number):Edge|undefined {
  const limit=vertical?w:h;
  if(x<6||x+5>=limit)return;
  const stride=vertical?1:w, samples=[[] as number[],[] as number[],[] as number[]];
  for(let t=y0+2;t<y1-2;t++){
    const p=vertical?t*w+x:x*w+t;
    if(Math.min(mask[p-6*stride],mask[p],mask[p+5*stride])<200)continue;
    if(Math.min(data[(p-6*stride)*4+3],data[p*4+3],data[(p+5*stride)*4+3])<255)continue;
    for(let c=0;c<3;c++)samples[c].push(seam(data,p*4,4*stride,c));
  }
  const len=samples[0].length;
  if(len<Math.max(4,(y1-y0)*.2))return;
  const delta=samples.map(v=>median(v));
  const spread=Math.max(...samples.map((v,c)=>median(v.map(x=>Math.abs(x-delta[c])))));
  if(spread>6||Math.max(...delta.map(Math.abs))>18)return;
  return {a,b,delta,weight:Math.min(1,len/12)/(1+(spread/3.2)**2)};
}
/** Apply only where repeated seams in BOTH axes support coherent, additive
 * cell offsets. Maintain all within-cell detail and all unselected bytes. */
export function suppressBackgroundBlocks(data:Uint8ClampedArray,weights:Uint8Array,w:number,h:number,info?:BackgroundBlockEstimate):boolean {
  if(!Number.isSafeInteger(w)||!Number.isSafeInteger(h)||w<=0||h<=0||w*h!==weights.length||data.length!==4*w*h)throw new Error('背景选区与图像尺寸不一致');
  const fail=(why:string)=>{if(info)info.reason=why;return false;};
  const grid=(vertical:boolean)=>{const p=profile(data,weights,w,h,vertical);return inferGrid(p.valid,p.sharp);};
  const x=grid(true);if(info)info.x=x;if(!x)return fail('缺少重复的纵向边界');
  const y=grid(false);if(info)info.y=y;if(!y)return fail('缺少重复的横向边界');
  const nx=x.cuts.length-1,ny=y.cuts.length-1,n=nx*ny;
  // All graph edges follow the grid. Compact arrays keep fine 4K / 8K
  // selections from creating millions of little adjacency objects.
  const east=new Float32Array(n*4),south=new Float32Array(n*4);
  const degree=new Float32Array(n),neighbors=new Uint8Array(n);
  const rhs=new Float64Array(n*3),value=new Float64Array(n*3);
  const jumps:number[]=[],curls:number[]=[];
  const record=(grid:Float32Array,e:Edge|undefined)=>{
    if(!e)return;
    const {a,b,delta,weight}=e;
    grid[b*4+3]=weight;degree[a]+=weight;degree[b]+=weight;
    neighbors[a]++;neighbors[b]++;
    for(let c=0;c<3;c++){
      grid[b*4+c]=delta[c];
      rhs[a*3+c]-=weight*delta[c];rhs[b*3+c]+=weight*delta[c];
    }
    jumps.push(Math.hypot(...delta)/Math.sqrt(3));
  };
  for(let iy=0;iy<ny;iy++)for(let ix=0;ix<nx;ix++){
    const k=iy*nx+ix;
    if(ix)record(east,edge(data,weights,w,h,true,x.cuts[ix],y.cuts[iy],y.cuts[iy+1],k-1,k));
    if(iy)record(south,edge(data,weights,w,h,false,y.cuts[iy],x.cuts[ix],x.cuts[ix+1],k-nx,k));
    if(ix&&iy&&east[k*4+3]&&east[(k-nx)*4+3]&&south[k*4+3]&&south[(k-1)*4+3]){
      let total=0;
      for(let c=0;c<3;c++){
        const curl=east[k*4+c]-east[(k-nx)*4+c]-south[k*4+c]+south[(k-1)*4+c];
        total+=curl*curl;
      }
      curls.push(Math.sqrt(total/3));
    }
  }
  if(info)info.edges=jumps.length;
  if(jumps.length<18)return fail('网格交叉处的有效色样不足');
  const amplitude=median(jumps);
  if(curls.length<6||amplitude<.7||amplitude>9||median(curls)>Math.max(1.5,amplitude*.72))return fail('相邻颜色差不足以支持分块校正');
  // Solve the graph least-squares problem with a small zero-centred prior;
  // this pins each disconnected painted region without guessing its true tint.
  let cells=0;const used:number[]=[];
  for(let k=0;k<n;k++)if(degree[k]){used.push(k);if(neighbors[k]>=2)cells++;}
  if(info)info.cells=cells;
  for(let it=0;it<160;it++){
    let largest=0;
    for(const k of used){
      const left=east[4*k+3],top=south[4*k+3],right=east[4*(k+1)+3],bottom=south[4*(k+nx)+3];
      for(let c=0;c<3;c++){
        let num=rhs[k*3+c];
        if(left)num+=left*value[(k-1)*3+c];
        if(top)num+=top*value[(k-nx)*3+c];
        if(right)num+=right*value[(k+1)*3+c];
        if(bottom)num+=bottom*value[(k+nx)*3+c];
        const next=num/(degree[k]+.035),change=next-value[k*3+c];
        largest=Math.max(largest,Math.abs(change));value[k*3+c]=next;
      }
    }
    if(largest<.006)break;
  }
  // A deliberately regular two-colour checker can have the same boundary
  // shape. Leave strongly repeating cell colours alone.
  let pairCount=0,repeated=0,power=0;
  for(const k of used){
    for(const t of [k%nx>=2?k-2:-1,k-2*nx]){
      if(t<0||neighbors[t]<2||neighbors[k]<2)continue;
      pairCount++;
      for(let c=0;c<3;c++){repeated+=(value[k*3+c]-value[t*3+c])**2;power+=value[k*3+c]**2+value[t*3+c]**2;}
    }
  }
  if(pairCount<8||repeated<.12*power)return fail('规则重复的设计色块');
  let changed=false;
  for(const k of used){
    if(neighbors[k]<2)continue;
    const ix=k%nx,iy=Math.floor(k/nx);
    const offset=value.subarray(3*k,3*k+3);if(Math.max(...offset.map(Math.abs))>15)continue;
    for(let j=y.cuts[iy];j<y.cuts[iy+1];j++)for(let i=x.cuts[ix],p=j*w+i;i<x.cuts[ix+1];i++,p++){
      if(!weights[p]||data[4*p+3]!==255)continue;
      const mix=weights[p]/255;
      for(let c=0;c<3;c++){
        const idx=4*p+c,prev=data[idx];data[idx]-=mix*offset[c];if(data[idx]!==prev)changed=true;
      }
    }
  }
  if(info)info.reason=changed?'双向网格已校正':'校正量不足一个码值';
  return changed;
}
