import type {SceneRegion} from './types';

export type SemanticRepairOptions={fillHoles?:boolean;retryMissing?:boolean};
export type SemanticRepairRegion=Pick<SceneRegion,'polygon'|'holes'|'positivePoints'|'negativePoints'>;
export type SemanticRepairImage={width:number;height:number;data:Uint8ClampedArray};

const inside=(x:number,y:number,polygon:number[][])=>{
  let hit=false;
  for(let i=0,j=polygon.length-1;i<polygon.length;j=i++){
    const a=polygon[i],b=polygon[j];
    if((a[1]>y)!==(b[1]>y)&&x<(b[0]-a[0])*(y-a[1])/(b[1]-a[1])+a[0])hit=!hit;
  }
  return hit;
};

/** 关键词框是搜索范围；所有开关组合都约束框外、显式孔洞与负点。 */
export function semanticMaskConstraints(width:number,height:number,region:SemanticRepairRegion){
  const allowed=new Uint8Array(width*height),p=region.polygon;
  const left=Math.max(0,Math.floor(Math.min(...p.map(v=>v[0]))*width)),right=Math.min(width,Math.ceil(Math.max(...p.map(v=>v[0]))*width));
  const top=Math.max(0,Math.floor(Math.min(...p.map(v=>v[1]))*height)),bottom=Math.min(height,Math.ceil(Math.max(...p.map(v=>v[1]))*height));
  for(let y=top;y<bottom;y++)allowed.fill(1,y*width+left,y*width+right);
  for(const hole of region.holes??[]){
    const x0=Math.max(left,Math.floor(Math.min(...hole.map(v=>v[0]))*width)),x1=Math.min(right,Math.ceil(Math.max(...hole.map(v=>v[0]))*width));
    const y0=Math.max(top,Math.floor(Math.min(...hole.map(v=>v[1]))*height)),y1=Math.min(bottom,Math.ceil(Math.max(...hole.map(v=>v[1]))*height));
    for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++)if(inside((x+.5)/width,(y+.5)/height,hole))allowed[y*width+x]=0;
  }
  const radius=Math.max(1,Math.round(Math.max(width,height)*.002));
  for(const [px,py] of region.negativePoints??[]){
    const cx=Math.min(width-1,Math.floor(px*width)),cy=Math.min(height-1,Math.floor(py*height));
    for(let y=Math.max(0,cy-radius);y<=Math.min(height-1,cy+radius);y++)for(let x=Math.max(0,cx-radius);x<=Math.min(width-1,cx+radius);x++)if((x-cx)**2+(y-cy)**2<=radius**2)allowed[y*width+x]=0;
  }
  return {allowed,left,right,top,bottom};
}

/** 8 邻域把对角裂缝也视为外部连通，不能用四邻域误封住背景。 */
function components(binary:Uint8Array,width:number,height:number,visit:(indices:Int32Array,length:number)=>void){
  const seen=new Uint8Array(binary.length),queue=new Int32Array(binary.length);
  for(let i=0;i<binary.length;i++){
    if(!binary[i]||seen[i])continue;
    let head=0,tail=1;queue[0]=i;seen[i]=1;
    while(head<tail){const at=queue[head++],x=at%width,y=Math.floor(at/width);
      for(let yy=Math.max(0,y-1);yy<=Math.min(height-1,y+1);yy++)for(let xx=Math.max(0,x-1);xx<=Math.min(width-1,x+1);xx++){
        const next=yy*width+xx;if(binary[next]&&!seen[next]){seen[next]=1;queue[tail++]=next;}
      }
    }
    visit(queue,tail);
  }
}

function colorSupport(image:SemanticRepairImage,alpha:Uint8Array,region:SemanticRepairRegion){
  const {data,width,height}=image,bins=new Map<number,{count:number;color:number[]}>();let count=0;
  for(let i=0;i<alpha.length;i++)if(alpha[i]>=128&&data[i*4+3]>=128){
    const r=data[i*4],g=data[i*4+1],b=data[i*4+2],key=(r>>4)*256+(g>>4)*16+(b>>4),bin=bins.get(key);
    if(bin){bin.count++;bin.color[0]+=r;bin.color[1]+=g;bin.color[2]+=b;}else bins.set(key,{count:1,color:[r,g,b]});count++;
  }
  const palette=[...bins.values()].filter(b=>b.count>=Math.max(2,count*.004)).sort((a,b)=>b.count-a.count).slice(0,64).map(b=>b.color.map(c=>c/b.count));
  const background:number[][]=[];
  for(const [px,py] of region.negativePoints??[]){
    const x=Math.min(width-1,Math.floor(px*width)),y=Math.min(height-1,Math.floor(py*height)),i=(y*width+x)*4;
    if(data[i+3]>=128)background.push([data[i],data[i+1],data[i+2]]);
  }
  const cache=new Map<number,boolean>();
  return (i:number)=>{
    if(data[i*4+3]<128||!palette.length)return false;
    const r=data[i*4],g=data[i*4+1],b=data[i*4+2],key=(r>>3)*1024+(g>>3)*32+(b>>3);
    const saved=cache.get(key);if(saved!==undefined)return saved;
    // 以桶中心判色，缓存不依赖遍历时首先遇到哪个像素。
    const color=[(r>>3)*8+4,(g>>3)*8+4,(b>>3)*8+4];
    const distance=(p:number[])=>p.reduce((sum,c,k)=>sum+(c-color[k])**2,0);
    const fg=Math.min(...palette.map(distance)),bg=Math.min(...background.map(distance));
    const good=fg<=36**2&&bg>fg+12**2;cache.set(key,good);return good;
  };
}

/** 颜色不能证明物体语义。只强化模型已有但 SAM 漏掉的可靠正点，不在凹口背景猜新点。 */
function reinforceMissingPoints(image:SemanticRepairImage,alpha:Uint8Array,region:SemanticRepairRegion,allowed:Uint8Array,shortSide:number){
  const {width,height,data}=image,chosen:[number,number][]=[],positive=region.positivePoints??[];
  const radius=Math.max(2,Math.min(8,Math.round(shortSide*.015))),budget=Math.min(3,24-positive.length);
  const index=(p:number[])=>Math.min(height-1,Math.floor(p[1]*height))*width+Math.min(width-1,Math.floor(p[0]*width));
  const negatives=(region.negativePoints??[]).map(index);
  const colorDistance=(a:number,b:number)=>[0,1,2].reduce((sum,c)=>sum+(data[a*4+c]-data[b*4+c])**2,0);
  for(const point of positive){
    if(chosen.length>=budget)break;
    const anchor=index(point);if(!allowed[anchor]||alpha[anchor]>=128||data[anchor*4+3]<128)continue;
    const ax=anchor%width,ay=Math.floor(anchor/width),left=Math.max(0,ax-radius),right=Math.min(width-1,ax+radius),top=Math.max(0,ay-radius),bottom=Math.min(height-1,ay+radius);
    const localWidth=right-left+1,localHeight=bottom-top+1,eligible=new Uint8Array(localWidth*localHeight);
    for(let y=top;y<=bottom;y++)for(let x=left;x<=right;x++){
      const i=y*width+x,distance=colorDistance(i,anchor);
      if(allowed[i]&&alpha[i]<128&&data[i*4+3]>=128&&distance<=24**2&&negatives.every(n=>colorDistance(i,n)>distance+12**2))eligible[(y-top)*localWidth+x-left]=1;
    }
    // 只能在与原正点同一个近邻色块中补点；小裂缝或背景色歧义交给人工复核。
    components(eligible,localWidth,localHeight,(indices,length)=>{
      if(length<16||chosen.length>=budget)return;
      const localAnchor=(ay-top)*localWidth+ax-left;let anchored=false;
      for(let k=0;k<length;k++)if(indices[k]===localAnchor)anchored=true;
      if(!anchored)return;
      const picks=Math.min(budget-chosen.length,Math.max(1,Math.floor(length/24)));
      for(let pick=0;pick<picks;pick++){
        let best=-1,bestScore=-1;
        for(let k=0;k<length;k++){
          const at=indices[k],x=at%localWidth+left,y=Math.floor(at/localWidth)+top;
          let separation=(x-ax)**2+(y-ay)**2;
          for(const p of chosen)separation=Math.min(separation,(x+.5-p[0]*width)**2+(y+.5-p[1]*height)**2);
          if(separation<2)continue;
          let support=0;for(let yy=Math.max(top,y-1);yy<=Math.min(bottom,y+1);yy++)for(let xx=Math.max(left,x-1);xx<=Math.min(right,x+1);xx++)support+=eligible[(yy-top)*localWidth+xx-left];
          if(support<5)continue;
          const score=support*100+separation;if(score>bestScore){bestScore=score;best=y*width+x;}
        }
        if(best<0)break;
        chosen.push([(best%width+.5)/width,(Math.floor(best/width)+.5)/height]);
      }
    });
  }
  return chosen;
}

export function repairSemanticMask(image:SemanticRepairImage,mask:Uint8Array,region:SemanticRepairRegion,options:SemanticRepairOptions={}){
  const {width,height}=image,n=width*height;
  if(!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1||mask.length!==n||image.data.length!==n*4)throw Error('关键词蒙版尺寸不一致');
  const bounds=semanticMaskConstraints(width,height,region),alpha=mask.slice(),added=new Uint8Array(n);
  let clippedPixels=0,foreground=0,holesFilled=0,filledPixels=0;
  for(let i=0;i<n;i++){if(!bounds.allowed[i]){if(alpha[i])clippedPixels++;alpha[i]=0;}if(alpha[i]>=128)foreground++;}
  const agrees=options.fillHoles===false?()=>false:colorSupport(image,alpha,region);
  if(options.fillHoles!==false&&foreground>=16){
    const background=Uint8Array.from(alpha,a=>a<128?1:0);
    components(background,width,height,(indices,length)=>{
      if(length>foreground*.18)return;
      let matches=0;
      for(let k=0;k<length;k++){
        const i=indices[k],x=i%width,y=Math.floor(i/width);
        if(!bounds.allowed[i]||x<=bounds.left||x>=bounds.right-1||y<=bounds.top||y>=bounds.bottom-1)return;
        if(agrees(i))matches++;
      }
      if(matches/length<.9)return;
      for(let k=0;k<length;k++){const i=indices[k];alpha[i]=255;added[i]=1;}holesFilled++;filledPixels+=length;
    });
  }
  const retryPoints=options.retryMissing!==false&&foreground>=64?reinforceMissingPoints(image,alpha,region,bounds.allowed,Math.min(bounds.right-bounds.left,bounds.bottom-bounds.top)):[];
  return {alpha,added,retryPoints,holesFilled,filledPixels,clippedPixels,width,height};
}

export function mergeSemanticRetry(before:Uint8Array,retry:Uint8Array,image:SemanticRepairImage,region:SemanticRepairRegion){
  const {width,height}=image;
  if(before.length!==width*height||retry.length!==before.length)throw Error('补点蒙版尺寸不一致');
  const {allowed}=semanticMaskConstraints(width,height,region);
  const reject=(reason:string)=>({accepted:false,reason,alpha:before.slice()});
  let original=0,total=0,outside=0,overlap=0,growth=0;
  for(let i=0;i<before.length;i++){
    if(before[i]>=128)original++;
    if(retry[i]>=128){total++;if(!allowed[i])outside++;if(before[i]>=128)overlap++;else if(allowed[i])growth++;}
  }
  if(!original||!total)return reject('补点结果没有有效前景，保留原蒙版');
  if(outside>Math.max(4,total*.04))return reject('补点结果越出目标范围过多，保留原蒙版');
  const hits=(p:number[])=>retry[Math.min(height-1,Math.floor(p[1]*height))*width+Math.min(width-1,Math.floor(p[0]*width))]>=128;
  if((region.negativePoints??[]).some(hits))return reject('补点结果包含背景点，保留原蒙版');
  if(!(region.positivePoints??[]).every(hits))return reject('补点结果仍未覆盖前景点，保留原蒙版');
  if(overlap/original<.85)return reject('补点结果丢失原前景过多，保留原蒙版');
  if(growth>original*.9)return reject('补点结果扩张过大，保留原蒙版');
  if(!growth)return reject('补点结果没有新增前景，保留原蒙版');
  return {accepted:true,reason:'补点结果已通过框、前景点、背景点和扩张检查',alpha:Uint8Array.from(before,(a,i)=>allowed[i]?Math.max(a,retry[i]):0)};
}

export type SemanticRepairEntry={id:string;holesFilled:number;filledPixels:number;clippedPixels:number;suggestedPoints:[number,number][];retry:'not-needed'|'disabled'|'unavailable'|'accepted'|'rejected'|'failed';reason?:string};
export type SemanticRepairReport={fillHoles:boolean;retryMissing:boolean;retryCount:number;regions:SemanticRepairEntry[]};
export function semanticRepairSummary(report:SemanticRepairReport){
  const holes=report.regions.reduce((n,r)=>n+r.holesFilled,0),accepted=report.regions.filter(r=>r.retry==='accepted').length;
  const notes=[report.fillHoles?(holes?`已填补内部缺口 ${holes} 处`:'未发现可安全填补的内部缺口'):'内部缺口修补已关闭'];
  if(report.retryCount)notes.push(`补点重算 ${report.retryCount} 次，采用 ${accepted} 项`);
  else if(!report.retryMissing)notes.push('补点重算已关闭');
  else if(report.regions.some(r=>r.retry==='unavailable'))notes.push('发现疑似漏选，未执行补点重算');
  for(const r of report.regions)if(r.reason&&r.retry!=='accepted')notes.push(r.reason);
  notes.push('仍建议人工检查边缘、遮挡和漏选');return notes.join('；');
}
