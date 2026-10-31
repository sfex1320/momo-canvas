import type { ScenePoint, SceneQuad, ScenePathPoint, SceneMesh, SceneLayer } from '../types';

const cross = (a: ScenePoint, b: ScenePoint, c: ScenePoint) => (b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
/** 单应性映射：梯形内部也遵循透视，不使用双线性插值冒充透视。 */
export function mapQuad(q: SceneQuad, u: number, v: number): ScenePoint {
  const [a,b,c,d]=q, dx=b[0]-c[0], dy=b[1]-c[1], ex=d[0]-c[0], ey=d[1]-c[1];
  const sx=a[0]-b[0]+c[0]-d[0], sy=a[1]-b[1]+c[1]-d[1], det=dx*ey-ex*dy;
  let g=0,h=0;
  if (Math.abs(sx)+Math.abs(sy)>1e-12) { if(Math.abs(det)<1e-12) throw Error('四角透视已退化'); g=(sx*ey-ex*sy)/det; h=(dx*sy-sx*dy)/det; }
  const z=1+g*u+h*v;
  if(z<=1e-10) throw Error('四角透视穿过无穷远平面');
  return [(a[0]+(b[0]-a[0]+g*b[0])*u+(d[0]-a[0]+h*d[0])*v)/z,(a[1]+(b[1]-a[1]+g*b[1])*u+(d[1]-a[1]+h*d[1])*v)/z];
}
/** 为每个目标像素反查原始 UV，避免分片线性插值产生透视误差。 */
export function quadInverse(q:SceneQuad):(p:ScenePoint)=>ScenePoint {
  const [a,b,c,d]=q,dx=b[0]-c[0],dy=b[1]-c[1],ex=d[0]-c[0],ey=d[1]-c[1];
  const sx=a[0]-b[0]+c[0]-d[0],sy=a[1]-b[1]+c[1]-d[1],det=dx*ey-ex*dy;
  const g=Math.abs(sx)+Math.abs(sy)<1e-12?0:(sx*ey-ex*sy)/det,h=Math.abs(sx)+Math.abs(sy)<1e-12?0:(dx*sy-sx*dy)/det;
  const aa=b[0]-a[0]+g*b[0],bb=d[0]-a[0]+h*d[0],dd=b[1]-a[1]+g*b[1],ee=d[1]-a[1]+h*d[1];
  return ([x,y])=>{const A=aa-x*g,B=bb-x*h,D=dd-y*g,E=ee-y*h,F=x-a[0],G=y-a[1],z=A*E-B*D;return [(F*E-B*G)/z,(A*G-F*D)/z];};
}
function pathTable(path: ScenePathPoint[], aspect: number) {
  if(path.length<2 || !(aspect>0)) throw Error('路径至少需要两个点');
  const table: {p:ScenePoint; left:number; right:number; length:number}[]=[];
  let length=0;
  for(let s=0;s<path.length-1;s++) {
    const a=path[s],b=path[s+1],c=a.out??a.p,d=b.in??b.p;
    if([a.left,a.right,b.left,b.right].some(n=>!Number.isFinite(n)||n<0)) throw Error('路径宽度无效');
    for(let i=s?1:0;i<=96;i++) {
      const t=i/96,k=1-t;
      const p:ScenePoint=[0,1].map(j=>k*k*k*a.p[j]+3*k*k*t*c[j]+3*k*t*t*d[j]+t*t*t*b.p[j]) as ScenePoint;
      if(table.length) {const prev=table[table.length-1].p;length+=Math.hypot(p[0]-prev[0],(p[1]-prev[1])/aspect);}
      table.push({p,left:a.left*(1-t)+b.left*t,right:a.right*(1-t)+b.right*t,length});
    }
  }
  if(!(length>1e-8)) throw Error('路径已退化');
  return table;
}
function sampleTable(table: ReturnType<typeof pathTable>,t:number,aspect:number) {
  const target=Math.max(0,Math.min(1,t))*table[table.length-1].length;
  let i=1;while(i<table.length-1&&table[i].length<target)i++;
  const a=table[i-1],b=table[i],f=(target-a.length)/(b.length-a.length||1);
  const point:ScenePoint=[a.p[0]+(b.p[0]-a.p[0])*f,a.p[1]+(b.p[1]-a.p[1])*f];
  const dx=b.p[0]-a.p[0],dy=(b.p[1]-a.p[1])/aspect,n=Math.hypot(dx,dy);
  if(n<1e-12) throw Error('路径切线已退化');
  const l=a.left*(1-f)+b.left*f,r=a.right*(1-f)+b.right*f;
  return {point,left:[point[0]+dy/n*l,point[1]-dx/n*l*aspect] as ScenePoint,right:[point[0]-dy/n*r,point[1]+dx/n*r*aspect] as ScenePoint};
}
export function samplePath(path: ScenePathPoint[],t:number,aspect:number) {return sampleTable(pathTable(path,aspect),t,aspect);}
export function validateMesh(mesh:SceneMesh):void {
  const {cols,rows,points,uv}=mesh;
  if(!Number.isInteger(cols)||!Number.isInteger(rows)||cols<2||rows<2||cols*rows>65536||points.length!==cols*rows || (uv&&uv.length!==points.length)) throw Error('网格尺寸无效');
  if([...points,...(uv??[])].some(p=>p.length!==2||p.some(n=>!Number.isFinite(n)))) throw Error('网格坐标无效');
  let sign=0;
  for(let y=0;y<rows-1;y++)for(let x=0;x<cols-1;x++) {
    const a=points[y*cols+x],b=points[y*cols+x+1],c=points[(y+1)*cols+x+1],d=points[(y+1)*cols+x];
    for(const n of [cross(a,b,c),cross(a,c,d),cross(a,b,d),cross(b,c,d)]) {
      if(Math.abs(n)<1e-12)throw Error('网格退化或折叠，请调整控制点或减小路径宽度');
      if(sign&&Math.sign(n)!==sign)throw Error('网格折叠，请调整控制点或减小路径宽度');sign=Math.sign(n);
    }
  }
  // 一致的局部朝向仍可能整条路径绕回自交，因此同时检查外边界。
  const boundary:ScenePoint[]=[];
  for(let x=0;x<cols;x++)boundary.push(points[x]);
  for(let y=1;y<rows;y++)boundary.push(points[y*cols+cols-1]);
  for(let x=cols-2;x>=0;x--)boundary.push(points[(rows-1)*cols+x]);
  for(let y=rows-2;y>0;y--)boundary.push(points[y*cols]);
  for(let i=0;i<boundary.length;i++)for(let j=i+2;j<boundary.length;j++) {
    if(i===0&&j===boundary.length-1)continue;
    const a=boundary[i],b=boundary[(i+1)%boundary.length],c=boundary[j],d=boundary[(j+1)%boundary.length];
    if(cross(a,b,c)*cross(a,b,d)<-1e-16&&cross(c,d,a)*cross(c,d,b)<-1e-16)throw Error('网格边界自交折叠，请调整路径');
  }
}
export function layerMesh(layer:SceneLayer,aspect:number):SceneMesh {
  if(layer.mode==='mesh'&&layer.mesh) {validateMesh(layer.mesh);return layer.mesh;}
  const cols=layer.mode==='path'?2:25,rows=layer.mode==='path'?129:25,points:ScenePoint[]=[],uv:ScenePoint[]=[];
  const table=layer.mode==='path'?pathTable(layer.path,aspect):undefined;
  for(let y=0;y<rows;y++) {
    const v=y/(rows-1),s=table?sampleTable(table,v,aspect):undefined;
    for(let x=0;x<cols;x++) {const u=x/(cols-1);points.push(s?[s.left[0]*(1-u)+s.right[0]*u,s.left[1]*(1-u)+s.right[1]*u]:mapQuad(layer.quad,u,v));uv.push([u,v]);}
  }
  const mesh={cols,rows,points,uv};validateMesh(mesh);return mesh;
}
