import type { SceneCompositeData, ScenePoint, SceneLayer } from '../types';
import { layerMesh, quadInverse } from './geometry.ts';
import { protectSceneArtwork } from './surface.ts';
export type Raster = {width:number;height:number;data:Uint8ClampedArray};
const texturePyramids=new WeakMap<Raster,Raster[]>();
/** 高频纹理先按投影单片尺寸低通采样，避免重复铺贴产生摩尔纹。 */
export function prefilterSceneTexture(source:Raster,width:number,height:number):Raster {
  const levels=texturePyramids.get(source)??[source];texturePyramids.set(source,levels);
  let src=source,level=0;
  while(src.width>1&&src.height>1&&Math.max(src.width/Math.max(1,width),src.height/Math.max(1,height))>1.5){
    level++;if(levels[level]){src=levels[level];continue;}
    const w=Math.max(1,Math.ceil(src.width/2)),h=Math.max(1,Math.ceil(src.height/2)),data=new Uint8ClampedArray(w*h*4);
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const ids=[[(x*2),(y*2)],[Math.min(src.width-1,x*2+1),y*2],[x*2,Math.min(src.height-1,y*2+1)],[Math.min(src.width-1,x*2+1),Math.min(src.height-1,y*2+1)]].map(([px,py])=>(py*src.width+px)*4);
      const alpha=ids.reduce((a,i)=>a+src.data[i+3],0),out=(y*w+x)*4;
      data[out+3]=alpha/4;if(alpha)for(let c=0;c<3;c++)data[out+c]=ids.reduce((a,i)=>a+src.data[i+c]*src.data[i+3],0)/alpha;
    }
    src={width:w,height:h,data};levels.push(src);
  }
  return src;
}
export function checkAbort(signal?:AbortSignal) {if(signal?.aborted)throw new DOMException('已取消合成','AbortError');}
function inside(p:ScenePoint,poly:ScenePoint[]) {
  let hit=false;for(let i=0,j=poly.length-1;i<poly.length;j=i++) {const a=poly[i],b=poly[j];if((a[1]>p[1])!==(b[1]>p[1])&&p[0]<(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0])hit=!hit;}return hit;
}
function distance(p:ScenePoint,a:ScenePoint,b:ScenePoint,aspect:number) {
  const dx=b[0]-a[0],dy=(b[1]-a[1])/aspect,px=p[0]-a[0],py=(p[1]-a[1])/aspect;
  const t=Math.max(0,Math.min(1,(px*dx+py*dy)/(dx*dx+dy*dy||1)));
  return Math.hypot(px-dx*t,py-dy*t);
}
export function textureUv(layer:SceneLayer,u:number,v:number,targetAspect:number,sourceAspect:number):ScenePoint|null {
  if(layer.fill==='contain'||layer.fill==='cover') {
    const ratio=targetAspect/sourceAspect;
    if((ratio>1)===(layer.fill==='contain'))u=(u-.5)*ratio+.5;else v=(v-.5)/ratio+.5;
  }
  if(layer.fill==='repeat') {
    const a=(layer.editRotation??0)*Math.PI/180,ratio=layer.tileAspect??targetAspect,x=(u-.5-(layer.editOffset?.[0]??0))*ratio,y=v-.5-(layer.editOffset?.[1]??0);
    u=(x*Math.cos(a)+y*Math.sin(a))/ratio/(layer.editScale?.[0]??1)+.5;
    v=(-x*Math.sin(a)+y*Math.cos(a))/(layer.editScale?.[1]??1)+.5;
    u=u*Math.max(.001,layer.repeat[0])+layer.offset[0];v=v*Math.max(.001,layer.repeat[1])+layer.offset[1];
    const mirrored=layer.tilePattern==='mirror'||(layer.tilePattern==='alternate'&&Math.abs((Math.floor(u)+Math.floor(v))%2)===1);
    u=((u%1)+1)%1;v=((v%1)+1)%1;if(mirrored)u=1-u;
  }
  else {u+=layer.offset[0];v+=layer.offset[1];if(u<0||v<0||u>1||v>1)return null;}
  if(layer.flipX)u=1-u;if(layer.flipY)v=1-v;
  return [layer.crop[0]+u*layer.crop[2],layer.crop[1]+v*layer.crop[3]];
}
/** 纯像素内核供 Worker、兼容路径及行为测试共用；不依赖 DOM。 */
export async function renderRaster(data:Pick<SceneCompositeData,'layers'|'regions'|'backgroundStrokes'>,background:Raster,sources:Map<string,Raster>,opts:{signal?:AbortSignal;scale?:number}={}):Promise<Raster> {
  const {width:w,height:h}=background,aspect=w/h,out={width:w,height:h,data:new Uint8ClampedArray(background.data)};
  const erasedAt=(strokes:NonNullable<SceneCompositeData['backgroundStrokes']>,point:ScenePoint,ratio:number)=>{
    let erased=false;for(const stroke of strokes)if(stroke.points.some((s,i)=>distance(point,s,stroke.points[Math.max(0,i-1)],ratio)<=stroke.radius))erased=stroke.erase;return erased;
  };
  if(data.backgroundStrokes?.length)for(let y=0;y<h;y++){
    if(y%64===0){checkAbort(opts.signal);await new Promise<void>(r=>setTimeout(r,0));}
    for(let x=0;x<w;x++)if(erasedAt(data.backgroundStrokes,[(x+.5)/w,(y+.5)/h],aspect))out.data[(y*w+x)*4+3]=0;
  }
  const expanded=data.layers.flatMap(l=>l.surfacePatches?.length?l.surfacePatches.map(p=>({...l,quad:p.quad,regionId:p.regionId,patchUv:p.uv})):l);
  for(const rawLayer of expanded) {
    const layer=protectSceneArtwork(rawLayer);
    const sceneStrokes=layer.strokes.filter(s=>s.space!=='source'),sourceStrokes=layer.strokes.filter(s=>s.space==='source');
    checkAbort(opts.signal);if(layer.hidden||layer.opacity<=0)continue;
    const original=sources.get(layer.source.src);if(!original)throw Error('合成素材未能读取');
    if(layer.crop.some(n=>!Number.isFinite(n))||layer.crop[2]<=0||layer.crop[3]<=0)throw Error('素材裁剪范围无效');
    const mesh=layerMesh(layer,aspect),region=layer.regionId?data.regions.find(r=>r.id===layer.regionId):undefined;
    if(layer.regionId&&!region)throw Error('合成区域已不存在，请重新选择区域');
    const mask=region?.visibilityMask?sources.get(region.visibilityMask):undefined;
    if(region?.visibilityMask&&!mask)throw Error('区域精细蒙版读取失败');
    const pixels=new Uint8ClampedArray(w*h*4),visited=new Uint8Array(w*h);
    const dist=(a:ScenePoint,b:ScenePoint)=>Math.hypot((a[0]-b[0])*w,(a[1]-b[1])*h);
    let mw=0,mh=0;
    for(let y=0;y<mesh.rows;y++)for(let x=1;x<mesh.cols;x++)mw+=dist(mesh.points[y*mesh.cols+x-1],mesh.points[y*mesh.cols+x]);
    for(let x=0;x<mesh.cols;x++)for(let y=1;y<mesh.rows;y++)mh+=dist(mesh.points[(y-1)*mesh.cols+x],mesh.points[y*mesh.cols+x]);
    const targetAspect=(mw/mesh.rows)/(mh/mesh.cols);
    const repeat=layer.fill==='repeat'?[layer.repeat[0]/(layer.editScale?.[0]??1),layer.repeat[1]/(layer.editScale?.[1]??1)]:[1,1];
    const src=prefilterSceneTexture(original,mw/mesh.rows/repeat[0]/layer.crop[2],mh/mesh.cols/repeat[1]/layer.crop[3]);
    const inverse=layer.mode==='free'||layer.mode==='plane'?quadInverse(layer.quad):undefined;
    const patch='patchUv' in rawLayer?rawLayer.patchUv as [number,number,number,number]:undefined;
    const textureLayer=patch?{...layer,flipX:false,flipY:false}:layer;
    const uvAt=(i:number):ScenePoint=>mesh.uv?.[i]??[(i%mesh.cols)/(mesh.cols-1),Math.floor(i/mesh.cols)/(mesh.rows-1)];
    let yieldedAt=Date.now();
    for(let row=0;row<mesh.rows-1;row++)for(let col=0;col<mesh.cols-1;col++) {
      const a=row*mesh.cols+col,b=a+1,d=a+mesh.cols,c=d+1;
      for(const ids of [[a,b,c],[a,c,d]]) {
        const p=ids.map(i=>[mesh.points[i][0]*w,mesh.points[i][1]*h]),uv=ids.map(uvAt);
        const minX=Math.max(0,Math.floor(Math.min(...p.map(v=>v[0])))),maxX=Math.min(w-1,Math.ceil(Math.max(...p.map(v=>v[0]))));
        const minY=Math.max(0,Math.floor(Math.min(...p.map(v=>v[1])))),maxY=Math.min(h-1,Math.ceil(Math.max(...p.map(v=>v[1]))));
        const det=(p[1][1]-p[2][1])*(p[0][0]-p[2][0])+(p[2][0]-p[1][0])*(p[0][1]-p[2][1]);
        for(let y=minY;y<=maxY;y++) {
          if(Date.now()-yieldedAt>12){checkAbort(opts.signal);await new Promise<void>(r=>setTimeout(r,0));yieldedAt=Date.now();}
          for(let x=minX;x<=maxX;x++) {
            const idx=y*w+x;if(visited[idx])continue;
            const f=((p[1][1]-p[2][1])*(x+.5-p[2][0])+(p[2][0]-p[1][0])*(y+.5-p[2][1]))/det;
            const g=((p[2][1]-p[0][1])*(x+.5-p[2][0])+(p[0][0]-p[2][0])*(y+.5-p[2][1]))/det,k=1-f-g;
            if(Math.min(f,g,k)<-1e-8)continue;visited[idx]=1;
            const point:ScenePoint=[(x+.5)/w,(y+.5)/h];
            if(region&&!mask&&(!inside(point,region.polygon)||region.holes.some(hole=>inside(point,hole))))continue;
            const visibility=mask?mask.data[(Math.min(mask.height-1,Math.floor(point[1]*mask.height))*mask.width+Math.min(mask.width-1,Math.floor(point[0]*mask.width)))*4]/255:1;
            if(!visibility)continue;
            if(erasedAt(sceneStrokes,point,aspect))continue;
            const local=inverse?inverse(point):[f*uv[0][0]+g*uv[1][0]+k*uv[2][0],f*uv[0][1]+g*uv[1][1]+k*uv[2][1]];
            const mapped=textureUv(textureLayer,local[0],local[1],targetAspect,src.width*layer.crop[2]/(src.height*layer.crop[3]));
            if(mapped&&patch){mapped[0]=patch[0]+mapped[0]*(patch[2]-patch[0]);mapped[1]=patch[1]+mapped[1]*(patch[3]-patch[1]);if(layer.flipX)mapped[0]=1-mapped[0];if(layer.flipY)mapped[1]=1-mapped[1];}
            if(!mapped||mapped.some(n=>n<0||n>1)||(layer.sourcePolygon&&layer.sourcePolygon.length>=3&&!inside(mapped,layer.sourcePolygon)))continue;
            if(erasedAt(sourceStrokes,mapped,src.width/src.height))continue;
            const sx=Math.max(0,layer.crop[0]*src.width,Math.min(src.width-1,(layer.crop[0]+layer.crop[2])*src.width-1,mapped[0]*src.width-.5));
            const sy=Math.max(0,layer.crop[1]*src.height,Math.min(src.height-1,(layer.crop[1]+layer.crop[3])*src.height-1,mapped[1]*src.height-.5));
            const x0=Math.floor(sx),y0=Math.floor(sy),fx=sx-x0,fy=sy-y0,di=idx*4;
            const samples=[(y0*src.width+x0)*4,(y0*src.width+Math.min(x0+1,src.width-1))*4,(Math.min(y0+1,src.height-1)*src.width+x0)*4,(Math.min(y0+1,src.height-1)*src.width+Math.min(x0+1,src.width-1))*4];
            const weights=[(1-fx)*(1-fy),fx*(1-fy),(1-fx)*fy,fx*fy];
            const alpha=samples.reduce((sum,si,j)=>sum+src.data[si+3]*weights[j],0);
            // 先预乘 Alpha 再插值，透明抠图边界不会混入隐藏底色。
            if(alpha>0)for(let j=0;j<3;j++) {const value=samples.reduce((sum,si,k)=>sum+src.data[si+j]*src.data[si+3]*weights[k],0)/alpha;pixels[di+j]=value*layer.brightness+(j===0?1:j===2?-1:0)*layer.temperature*40;}
            pixels[di+3]=alpha*visibility;
          }
        }
      }
    }
    // 两趟距离变换只向有效像素内部羽化，区域外和孔洞始终保留原背景。
    const feather=layer.feather*(opts.scale??1),edge=feather>0?new Float32Array(w*h):undefined;
    if(edge) {
      for(let y=0;y<h;y++)for(let x=0;x<w;x++) {const i=y*w+x;edge[i]=pixels[i*4+3]===0?0:Math.min(x?edge[i-1]+1:1,y?edge[i-w]+1:1,feather);}
      for(let y=h-1;y>=0;y--)for(let x=w-1;x>=0;x--) {const i=y*w+x;edge[i]=Math.min(edge[i],x<w-1?edge[i+1]+1:1,y<h-1?edge[i+w]+1:1);}
    }
    for(let i=0;i<w*h;i++) {
      const n=i*4,sa=pixels[n+3]/255*Math.max(0,Math.min(1,layer.opacity))*(edge?Math.min(1,edge[i]/feather):1);if(!sa)continue;
      const da=out.data[n+3]/255,oa=sa+da*(1-sa);
      for(let c=0;c<3;c++){const s=pixels[n+c]/255,d=out.data[n+c]/255;const blend=layer.blend==='multiply'?s*d:layer.blend==='screen'?s+d-s*d:s;out.data[n+c]=255*((1-sa)*da*d+sa*((1-da)*s+da*blend))/oa;}out.data[n+3]=oa*255;
    }
  }
  checkAbort(opts.signal);return out;
}
