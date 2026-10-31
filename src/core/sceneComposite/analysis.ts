import type { SceneAnalysis, SceneLayer, ScenePathPoint, ScenePoint, SceneQuad, SceneRegion } from "../types";
import { validSceneQuad } from "./state.ts";

export const SCENE_PIXEL_HINTS = `每面另外给 positivePoints 和 negativePoints 数组：positivePoints 为3至8个真实干净表面内部点，分散覆盖受光和阴影区域，不能落在家具或图案之外；negativePoints 为3至12个遮挡物内部点，包括台灯、沙发、植物叶片、门洞，每点必须真的落在遮挡物上。没有遮挡时给空数组。不把噪点碎片作为独立面。另将沙发、桌子、人物等主体作为独立对象区域返回：对象轮廓沿可见边缘，不能拿包围矩形代替。非平面物体不返回quad，前景点只在该对象上、负点只在对象外。`;

export const SCENE_ANALYSIS_SYSTEM = `你是画面区域识别助手。只返回 JSON：{"summary":"画面概述","regions":[{"id":"稳定区域名","name":"中文名称","semantic":"可见物体或表面","polygon":[[x,y]],"holes":[[[x,y]]],"quad":[[x,y],[x,y],[x,y],[x,y]],"path":[{"p":[x,y],"in":[x,y],"out":[x,y],"left":0.05,"right":0.05}]}]}。
polygon、holes 和提示点相对原图宽高归一化到 0..1；quad 描述完整支撑平面，照片裁切到画外的四角允许在 -2..3 内延伸，不能把图像边界当墙体棱线。path 的 left/right 分别是以背景宽度为单位的左、右半宽，不是像素或完整宽度。仅标真实可见且可供贴合的区域，不臆造被遮挡部分。四角按左上、右上、右下、左下；弯曲道路等须给独立连续中心路径和左右半宽，人物、车辆不可误作路面。遮挡或孔洞放 holes，不并入可贴区域。
按实体与朝向分面：主墙、相邻墙、门柱正面、门柱窄侧面、门洞内侧与顶面、窗洞侧面、地面分别标识，绝不把不同朝向合成一个平面。同一实体各面填写相同 surfaceGroup（例如右侧门柱），name 明确正面/侧面/顶面。窄侧面真实可见也必须识别；看不见的背面不能臆造。每个平面提供独立 quad，其四角描述透视支撑平面，polygon/holes 仅描述可见贴合范围；家具遮挡不应把透视四角变成家具的包围框。相邻面沿真实共享棱线对齐；不得用图像轴对齐矩形替代倾斜平面。桌面只标台面上表面的四条真实棱线，远边较短、近边较长时返回对应梯形，绝不框住桌腿、桌前立面或沙发。对每条 quad 边复核：沿同一实体平面的边沿延伸、符合其消失方向，不能使用物体检测 bbox。单张照片不得编造厘米尺寸。
字段约束：holes 必须为数组，没有孔洞时给 []；quad 和 path 是可选字段，不适用时直接省略，不要返回 null 或空数组。普通墙面不提供 path。所有 polygon/holes 都是简单多边形，首点不要在末尾重复。holes 的每一点与每条边必须全部位于 polygon 内部；沙发、台灯等遮挡如果与区域外边界相连，沿其可见轮廓裁切 polygon 外轮廓，不要用伸到 polygon 外面的完整物件作为孔洞。同时检查大面与细窄侧面，返回完整有效的可贴表面。无法识别时返回空 regions，不编造置信率。`;

const obj = (v: unknown): Record<string,unknown> | null => v && typeof v === "object" && !Array.isArray(v) ? v as Record<string,unknown> : null;
const pt = (v: unknown): v is ScenePoint => Array.isArray(v) && v.length===2 && v.every(x=>typeof x==="number" && Number.isFinite(x) && x>=0 && x<=1);
const cross = (a:ScenePoint,b:ScenePoint,c:ScenePoint) => (b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
const area = (p:ScenePoint[]) => p.reduce((s,a,i)=>{const b=p[(i+1)%p.length];return s+a[0]*b[1]-b[0]*a[1]},0)/2;
const onSegment = (a:ScenePoint,b:ScenePoint,p:ScenePoint) => Math.abs(cross(a,b,p))<1e-9 &&
  p[0]>=Math.min(a[0],b[0])-1e-9 && p[0]<=Math.max(a[0],b[0])+1e-9 &&
  p[1]>=Math.min(a[1],b[1])-1e-9 && p[1]<=Math.max(a[1],b[1])+1e-9;
const intersects = (a:ScenePoint,b:ScenePoint,c:ScenePoint,d:ScenePoint) => {
  const x=cross(a,b,c), y=cross(a,b,d), z=cross(c,d,a), w=cross(c,d,b);
  return (x*y< -1e-10 && z*w< -1e-10) ||
    (Math.abs(x)<1e-9 && onSegment(a,b,c)) || (Math.abs(y)<1e-9 && onSegment(a,b,d)) ||
    (Math.abs(z)<1e-9 && onSegment(c,d,a)) || (Math.abs(w)<1e-9 && onSegment(c,d,b));
};
export const validSceneContour = (v: unknown, manual=false): v is ScenePoint[] => {
  const validPoint=(p:unknown):p is ScenePoint=>manual?Array.isArray(p)&&p.length===2&&p.every(n=>typeof n==='number'&&Number.isFinite(n)&&n>=-2&&n<=3):pt(p);
  if (!Array.isArray(v) || v.length<3 || v.length>256 || !v.every(validPoint) || Math.abs(area(v))<1e-6) return false;
  if (v.some((p,i)=>Math.hypot(p[0]-v[(i+1)%v.length][0],p[1]-v[(i+1)%v.length][1])<1e-6)) return false;
  for(let i=0;i<v.length;i++) for(let j=i+1;j<v.length;j++) {
    if (j===i+1 || (i===0 && j===v.length-1)) continue;
    if (intersects(v[i],v[(i+1)%v.length],v[j],v[(j+1)%v.length])) return false;
  }
  return true;
};
const polygon=validSceneContour;
const inside = (p:ScenePoint, poly:ScenePoint[]) => {
  let hit=false;
  for(let i=0,j=poly.length-1;i<poly.length;j=i++) {
    const a=poly[i], b=poly[j];
    if ((a[1]>p[1]) !== (b[1]>p[1]) && p[0] < (b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0]) hit=!hit;
  }
  return hit;
};
const insideOrBoundary = (p:ScenePoint,poly:ScenePoint[]) => inside(p,poly) || poly.some((v,i)=>onSegment(v,poly[(i+1)%poly.length],p));
const holeInside = (hole:ScenePoint[],outer:ScenePoint[]) => hole.every((p,i)=>{
  const next=hole[(i+1)%hole.length];
  if (!insideOrBoundary(p,outer) || !insideOrBoundary([(p[0]+next[0])/2,(p[1]+next[1])/2],outer)) return false;
  return !outer.some((q,j)=>{
    const end=outer[(j+1)%outer.length];
    const x=cross(p,next,q),y=cross(p,next,end),z=cross(q,end,p),w=cross(q,end,next);
    return x*y < -1e-10 && z*w < -1e-10;
  });
});
export const validSceneHoles=(holes:ScenePoint[][],outer:ScenePoint[],manual=false)=>holes.every(h=>validSceneContour(h,manual)&&holeInside(h,outer));
const path = (v: unknown): v is ScenePathPoint[] => Array.isArray(v) && v.length>=2 && v.length<=64 && v.every(x=>{
  const p=obj(x); return p && pt(p.p) && (p.in===undefined || pt(p.in)) && (p.out===undefined || pt(p.out)) &&
    typeof p.left==="number" && Number.isFinite(p.left) && p.left>0 && p.left<=1 &&
    typeof p.right==="number" && Number.isFinite(p.right) && p.right>0 && p.right<=1;
}) && v.every((x,i)=>i===0 || Math.hypot(x.p[0]-v[i-1].p[0],x.p[1]-v[i-1].p[1])>1e-5);

/** 仅补齐完整末项之后缺失的容器闭括号，不补字段、坐标或字符串。 */
export function sceneVisibleResponse(text:string):string {
  return text.replace(/<(think|reasoning)>[\s\S]*?(?:<\/\1>|$)/gi,'').trim();
}
export function parseSceneJson(text: string): unknown {
  const clean=sceneVisibleResponse(text).replace(/```(?:json)?/gi,'').trim();
  const start=clean.indexOf('{');if(start<0)return null;
  const body=clean.slice(start);try{return JSON.parse(body);}catch{/* 检查只缺容器闭合的回答 */}
  if(!/[}\]]$/.test(body))return null;
  const stack:string[]=[];let quoted=false,escaped=false;
  for(const c of body){if(quoted){if(escaped)escaped=false;else if(c==='\\')escaped=true;else if(c==='"')quoted=false;continue;}
    if(c==='"')quoted=true;else if(c==='{'||c==='[')stack.push(c==='{'?'}':']');else if(c==='}'||c===']'){if(stack.pop()!==c)return null;}}
  if(quoted||!stack.length)return null;
  try{return JSON.parse(body+stack.reverse().join(''));}catch{return null;}
}

export function parseSceneAnalysis(value: unknown): SceneAnalysis {
  if (typeof value === "string") {
    const stripped = value.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
    try { value=JSON.parse(stripped); } catch { throw new Error("场景分析不是有效 JSON"); }
  }
  const root=obj(value);
  if (!root || !Array.isArray(root.regions)) throw new Error("场景分析缺少 regions 数组");
  if (root.regions.length>32) throw new Error("场景分析区域超过 32 个，请缩小识别范围");
  const warnings:string[] = [];
  const regions:SceneRegion[] = [];
  const ids=new Set<string>();
  root.regions.forEach((v,i)=>{
    const raw=obj(v);
    const ring=(p:unknown)=>Array.isArray(p)&&p.length>3&&JSON.stringify(p[0])===JSON.stringify(p[p.length-1])?p.slice(0,-1):p;
    // 仅规范无歧义的空字段与闭环点，不猜坐标尺度或用包围框替代平面。
    const r=raw?{...raw,polygon:ring(raw.polygon),holes:raw.holes==null?[]:Array.isArray(raw.holes)?raw.holes.map(ring):raw.holes,
      quad:raw.quad==null||(Array.isArray(raw.quad)&&!raw.quad.length)?undefined:raw.quad,
      path:raw.path==null||(Array.isArray(raw.path)&&!raw.path.length)?undefined:raw.path} as Record<string,unknown>:null;
    const name=String(r?.name || `候选${i+1}`);
    const fail=(reason:string)=>warnings.push(`区域「${name}」无效：${reason}`);
    if (!r || !polygon(r.polygon)) return fail("轮廓自交、退化或坐标越界");
    if (!Array.isArray(r.holes) || r.holes.length>32 || !r.holes.every((h:unknown)=>polygon(h) && holeInside(h,r.polygon as ScenePoint[]))) return fail("孔洞轮廓无效或位于区域之外");
    if (r.quad!==undefined && !validSceneQuad(r.quad,-2,3)) return fail("四角顺序、形状或坐标无效");
    if (r.path!==undefined && !path(r.path)) return fail("曲线路径控制点或宽度无效");
    const id=typeof r.id==="string" && r.id.trim() ? r.id.trim() : `region-${i+1}`;
    if (ids.has(id)) return fail("区域 id 重复");
    ids.add(id);
    regions.push({ id, name, semantic:typeof r.semantic==="string"?r.semantic:"", polygon:r.polygon,
      holes:r.holes, manual:false, surfaceGroup:typeof r.surfaceGroup==='string' ? r.surfaceGroup.slice(0,100) : undefined,
      positivePoints:Array.isArray(r.positivePoints)?r.positivePoints.filter(pt).slice(0,24):undefined,
      negativePoints:Array.isArray(r.negativePoints)?r.negativePoints.filter(pt).slice(0,32):undefined,
      ...(r.quad?{quad:r.quad as SceneQuad}:{}), ...(r.path?{path:r.path as ScenePathPoint[]}:{}) });
  });
  if (!regions.length) throw new Error(`场景分析未返回有效区域${warnings.length?`：${warnings.join("；")}`:""}`);
  return { summary:typeof root.summary==="string"?root.summary:"",regions,warnings };
}

/** 自动摆放必须有可用位置；不把无效回答静默当成居中成功。 */
export function parseScenePlacement(value: unknown, regions: SceneRegion[]): NonNullable<SceneLayer['suggestion']> {
  const r = obj(value);
  if (!r || !['free','plane','path'].includes(String(r.mode))) throw new Error('素材摆放建议缺少有效方式，请重新智能识别');
  const mode = r.mode as 'free'|'plane'|'path', region = regions.find(v => v.id === r.regionId);
  if (mode !== 'free' && !region) throw new Error('素材摆放建议没有匹配可用区域，请重新智能识别');
  if (mode === 'path' && !region?.path?.length) throw new Error('道路建议缺少有效曲线路径，请重新智能识别');
  if (r.quad !== undefined && !validSceneQuad(r.quad)) throw new Error('自动摆放四角无效，请重新智能识别');
  if (mode === 'free' && !r.quad) throw new Error('物件自动摆放缺少位置，请重新智能识别');
  if (mode === 'plane' && !r.quad && !region?.quad) throw new Error('表面自动贴合缺少透视四角，请重新智能识别');
  if (r.sourcePolygon !== undefined && r.sourcePolygon !== null && !polygon(r.sourcePolygon)) throw new Error('素材前景轮廓无效，请重新智能识别');
  const repeat = Array.isArray(r.repeat) && r.repeat.length === 2 && r.repeat.every(v => typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= 64) ? r.repeat as ScenePoint : [1,1] as ScenePoint;
  const fill = ['contain','cover','stretch','repeat'].includes(String(r.fill)) ? r.fill as SceneLayer['fill'] : mode === 'free' ? 'contain' : 'cover';
  const blend = ['normal','multiply','screen'].includes(String(r.blend)) ? r.blend as SceneLayer['blend'] : 'normal';
  return { name: String(r.name || '合成素材').slice(0,100), mode, regionId: mode === 'free' ? undefined : region?.id,
    ...(r.quad ? { quad: r.quad as SceneQuad } : {}), ...(r.sourcePolygon ? { sourcePolygon: r.sourcePolygon as ScenePoint[] } : {}), fill, repeat, blend };
}
