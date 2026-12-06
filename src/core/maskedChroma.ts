// Two spatial scales distinguish fine grain from low-frequency color mottling.
// Opposing-neighbor contrast rejects edges before estimating the median residual.
export function maskedNoiseLevels(data: Uint8ClampedArray, mask: Uint8Array, width: number, height: number) {
  function estimate(radius: number) {
    const bright=new Uint32Array(256),color=new Uint32Array(256);
    const stride=Math.max(2,Math.ceil(Math.sqrt(width*height/60000)));
    const offsets=[-radius*4,radius*4,-width*radius*4,width*radius*4];
    let count=0;
    for(let y=radius;y<height-radius;y+=stride)for(let x=radius;x<width-radius;x+=stride){
      const p=y*width+x,j=p*4;
      if(mask[p]<80 || data[j+3]!==255)continue;
      if(offsets.some(o=>data[j+o+3]!==255))continue;
      let high=false;
      for(let c=0;c<3;c++) {
        if(Math.abs(data[j+offsets[0]+c]-data[j+offsets[1]+c])>14 || Math.abs(data[j+offsets[2]+c]-data[j+offsets[3]+c])>14){high=true;break;}
      }
      if(high)continue;
      const residual=(c:number)=>data[j+c]-(data[j+offsets[0]+c]+data[j+offsets[1]+c]+data[j+offsets[2]+c]+data[j+offsets[3]+c])/4;
      const red=residual(0),blue=residual(2),luma=.299*red+.587*residual(1)+.114*blue;
      bright[Math.min(255,Math.round(Math.abs(luma)*8))]++;
      color[Math.min(255,Math.round(Math.max(Math.abs(red-luma),Math.abs(blue-luma))*8))]++;
      count++;
    }
    function quantile(histogram:Uint32Array, portion:number) {
      let n=0;
      for(let i=0;i<histogram.length;i++) { n+=histogram[i]; if(n>=count*portion)return i/8; }
      return 0;
    }
    return {luma:quantile(bright,.5),scattered:quantile(bright,.85),chroma:quantile(color,.5),count};
  }
  const fine=estimate(1),broad=estimate(8);
  const clamp=(v:number)=>Math.max(0,Math.min(1,v));
  if(fine.count<6)return {luma:.45,chroma:0};
  const luma=clamp(Math.max((fine.luma-.15)/.95, Math.min(.38,(fine.scattered-.30)*1.4)));
  const strength=clamp(Math.max(fine.chroma-1,(broad.count<6?0:broad.chroma)-1.45)/1.65);
  // Mostly achromatic film grain needs far less broad color correction than colored speckle.
  const chroma=strength*clamp((fine.chroma+.5)/(.5+fine.luma)-.46);
  return {luma,chroma};
}


// A coarse RGB guide makes the scale of color cleanup independent of output resolution.
// Opaque samples from the selection alone contribute to the color estimate.
export function cleanMaskedChroma(source: Uint8ClampedArray, patch: Uint8ClampedArray, mask: Uint8Array, width: number, height: number, longEdge: number, amount: number) {
  if (amount <= 0) return;
  const step = Math.max(3, Math.ceil(longEdge / 200));
  const cols = Math.ceil(width / step), rows = Math.ceil(height / step);
  const cells = cols * rows;
  const mass = new Float32Array(cells);
  const rgb = new Float32Array(cells * 3);
  for (let y=0;y<height;y++) {
    const row = Math.floor(y / step) * cols;
    for (let x=0;x<width;x++) {
      const p = y*width+x, j = p*4, weight = mask[p]/255;
      if (!weight || source[j+3] !== 255) continue;
      const cell = row + Math.floor(x / step);
      mass[cell] += weight;
      for (let c=0;c<3;c++) rgb[cell*3+c] += weight*patch[j+c];
    }
  }
  for (let i=0;i<cells;i++) {
    if (mass[i]) for (let c=0;c<3;c++) rgb[i*3+c] /= mass[i];
  }
  const smooth = new Float32Array(cells*2);
  const edgeWeight = Float32Array.from({length:766}, (_,d)=>Math.exp(-d*d/(2*38*38)));
  for (let row=0;row<rows;row++) for (let col=0;col<cols;col++) {
    const cell=row*cols+col;
    if (!mass[cell]) continue;
    const center=cell*3;
    let total=0, red=0, blue=0;
    for (let h=Math.max(0,row-6);h<=Math.min(rows-1,row+6);h++) for (let k=Math.max(0,col-6);k<=Math.min(cols-1,col+6);k++) {
      const n=h*cols+k, i=n*3, distance=(h-row)**2+(k-col)**2;
      if (!mass[n] || distance>40) continue;
      const delta=Math.round(Math.abs(rgb[i]-rgb[center])+Math.abs(rgb[i+1]-rgb[center+1])+Math.abs(rgb[i+2]-rgb[center+2]));
      const weight=mass[n]*edgeWeight[delta]/(1+distance*.035);
      const luma=.299*rgb[i]+.587*rgb[i+1]+.114*rgb[i+2];
      red+=weight*(rgb[i]-luma); blue+=weight*(rgb[i+2]-luma); total+=weight;
    }
    smooth[2*cell]=red/total; smooth[2*cell+1]=blue/total;
  }
  for (let y=0;y<height;y++) for (let x=0;x<width;x++) {
    const p=y*width+x, j=p*4;
    if (!mask[p] || source[j+3]!==255) continue;
    const fx=Math.max(0,(x+.5)/step-.5),fy=Math.max(0,(y+.5)/step-.5);
    const x0=Math.floor(fx), y0=Math.floor(fy);
    let total=0,red=0,blue=0;
    for (let dy=0;dy<=1;dy++) for(let dx=0;dx<=1;dx++) {
      const cell=Math.min(rows-1,y0+dy)*cols+Math.min(cols-1,x0+dx);
      if(!mass[cell])continue;
      const k=3*cell;
      const delta=Math.abs(rgb[k]-patch[j])+Math.abs(rgb[k+1]-patch[j+1])+Math.abs(rgb[k+2]-patch[j+2]);
      const weight=(dx?fx-x0:1-fx+x0)*(dy?fy-y0:1-fy+y0)*edgeWeight[Math.round(delta)];
      red+=weight*smooth[cell*2];blue+=weight*smooth[cell*2+1];total+=weight;
    }
    // A tiny total means a fine feature in the full-size image disagrees with its coarse neighbors.
    if(total<.02)continue;
    const strength=amount*.89*Math.min(1,total*2);
    const luma=.299*patch[j]+.587*patch[j+1]+.114*patch[j+2];
    const dr=(red/total-(patch[j]-luma))*strength, db=(blue/total-(patch[j+2]-luma))*strength;
    patch[j]+=dr; patch[j+1]-=(.299*dr+.114*db)/.587; patch[j+2]+=db;
  }
}


