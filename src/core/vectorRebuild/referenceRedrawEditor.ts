import { PROJECTIVE_WORK_MAXIMUM } from "./projectiveWork";
/** 持久人工校准：只做数据/身份校验，不拟合，不调用 SVGLoader、模型或 Runtime。 */
import type { VectorProjectiveRedrawObject, VectorProjectiveRedrawSurface, VectorRebuildCandidate, VectorReferenceRedrawEditor, VectorStructureSource } from "../types";
import { sha256Hex } from "./hash";
import { validateProjectiveRedrawExtensions } from "./projectiveRedraw";
type Geometry = VectorProjectiveRedrawObject["geometry"];
type Source = VectorStructureSource & { revision: number };
export const MASTER_GEOMETRY_DOMAIN = "momo-vector-master-geometry/v1";
const rec = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= 1e7;
const text = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= 512;
const hash = (v: unknown): v is string => typeof v === "string" && /^[a-f0-9]{64}$/.test(v);
const tuple = (v: unknown, n: number): v is number[] => Array.isArray(v) && v.length === n && v.every(finite);
const point = (v: unknown) => v === null || tuple(v, 2);
const evidence = (v: unknown) => ["measured", "derived", "estimated", "unknown"].includes(String(v));
const keys = (v: Record<string, unknown>, allowed: string[]) => Object.keys(v).every(k => allowed.includes(k));
const identity = (v: unknown, revision = false): boolean => rec(v) && keys(v, ["hash", "width", "height", ...(revision ? ["revision"] : [])]) && hash(v.hash) && finite(v.width) && v.width > 0 && finite(v.height) && v.height > 0 && (!revision || Number.isSafeInteger(v.revision) && Number(v.revision) >= 0);
export const sameRedrawIdentity = (a: VectorStructureSource, b: VectorStructureSource | undefined, revision = false) => !!b && a.hash === b.hash && a.width === b.width && a.height === b.height && (!revision || (a as Source).revision === (b as Source).revision);
function canonicalGeometry(g: Geometry, visit?: () => void): Geometry {
  visit?.();
  if (!rec(g)) throw Error("母版几何无效");
  if (g.kind === "rectangle") {
    if (!keys(g, ["kind", "x", "y", "width", "height"]) || ![g.x,g.y,g.width,g.height].every(finite) || g.width <= 0 || g.height <= 0) throw Error("矩形须为有限正尺寸");
    return { kind: "rectangle", x: g.x || 0, y: g.y || 0, width: g.width, height: g.height };
  }
  if (g.kind !== "bezier" || !keys(g,["kind","contours"]) || !Array.isArray(g.contours) || !g.contours.length || g.contours.length > 256) throw Error("母版子路径无效");
  let count=0;
  const contours=g.contours.map(c=>{
    visit?.();
    if (!rec(c) || !keys(c,["closed","segments"]) || typeof c.closed!=="boolean" || !Array.isArray(c.segments) || !c.segments.length || (count+=c.segments.length)>8192) throw Error("母版曲线超限或无效");
    const segments=c.segments.map((s,index)=>{
      visit?.();
      if(!Array.isArray(s)||s.length!==4||!s.every(p=>tuple(p,2)))throw Error("母版只接受普通有限三次曲线");
      const previous=c.segments[index-1];
      if(previous&&(previous[3][0]!==s[0][0]||previous[3][1]!==s[0][1]))throw Error("同一母版子路径的曲线须连续，断开部分请显式分为subpath");
      return s.map(p=>{visit?.();return p.map(n=>{visit?.();return n||0;});}) as typeof s;
    });
    return {closed:c.closed,segments};
  });
  return {kind:"bezier",contours};
}
/** 精确载荷：domain + LF + JSON.stringify({geometry:固定字段顺序几何,fillRule})。 */
export function canonicalMasterGeometry(geometry: Geometry, fillRule: "nonzero" | "evenodd", visit?: () => void): string {
  if(!["nonzero","evenodd"].includes(fillRule))throw Error("fillRule无效");
  const payload={geometry:canonicalGeometry(geometry,visit),fillRule};
  // 序列化前逐节点通知，调用方可扣同一WorkBudget；JSON/UTF8/SHA是有界字节primitive。
  const account=(value:unknown):void=>{visit?.();if(Array.isArray(value))for(const v of value)account(v);else if(rec(value))for(const v of Object.values(value))account(v);};
  if(visit)account(payload);
  return MASTER_GEOMETRY_DOMAIN+"\n"+JSON.stringify(payload);
}
export async function hashMasterGeometry(geometry: Geometry, fillRule: "nonzero" | "evenodd", visit?: () => void): Promise<string> {
  return sha256Hex(new TextEncoder().encode(canonicalMasterGeometry(geometry,fillRule,visit)));
}
export function newUnknownSurface(role: VectorProjectiveRedrawSurface["role"], id: string): VectorProjectiveRedrawSurface {
  return {id,role,status:"unknown",reason:"尚未取得该面的独立校准与深度证据",points:[],supportDepth:null,depthSource:"unknown",incidentFaceIDs:[]};
}
export async function createRectangleMaster(x:number,y:number,width:number,height:number,id=`rectangle-${crypto.randomUUID()}`):Promise<VectorProjectiveRedrawObject>{
  const geometry:Geometry={kind:"rectangle",x,y,width,height};
  return {id,label:"矩形母版（待校准）",geometry,master:{id,version:"1",sha256:await hashMasterGeometry(geometry,"nonzero"),adapterVersion:`rectangle-v1;geometry=${MASTER_GEOMETRY_DOMAIN}`,shapeConfirmed:false},surfaces:[newUnknownSurface("front",`${id}-front`)],style:{fill:"none",stroke:"#1557cc",strokeWidthPx:1,linecap:"butt",linejoin:"miter",miterLimit:4,fillRule:"nonzero",opacity:1}};
}
export function createReferenceRedrawEditor(source:Source,reference:VectorStructureSource):VectorReferenceRedrawEditor{
  if(!identity({hash:source.hash,width:source.width,height:source.height,revision:source.revision},true)||!identity({hash:reference.hash,width:reference.width,height:reference.height}))throw Error("请先准备有效原图与独立参考");
  return {schemaVersion:1,contentRevision:0,geometryBindings:{},plan:{schemaVersion:2,route:"projective-surface-v1",source:{hash:source.hash,width:source.width,height:source.height,revision:source.revision},reference:{hash:reference.hash,width:reference.width,height:reference.height},referenceToSource:[source.width/reference.width,0,0,0,source.height/reference.height,0,0,0,1],maxResidualPx:2,sourceApproximationPx:.1,cameraId:"manual-camera",frameId:"source-pixel-frame",objects:[],scene:{coordinateFrame:"source-pixel",cameraId:"manual-camera",frameId:"source-pixel-frame",faces:[]},occlusionPolicies:[]}};
}
/** 只校验可持久化结构；不以 JSON 合法代替拟合/holdout/T1/T2 几何门。 */
export function normalizeReferenceRedrawEditor(value:unknown):VectorReferenceRedrawEditor|undefined{
  try{
    if(!rec(value)||!keys(value,["schemaVersion","plan","selectedObjectId","selectedSurfaceId","selectedPointId","contentRevision","geometryBindings"])||value.schemaVersion!==1||JSON.stringify(value).length>1_000_000)return;
    for(const k of ["selectedObjectId","selectedSurfaceId","selectedPointId"])if(value[k]!==undefined&&!text(value[k]))return;
    if(value.contentRevision!==undefined&&(!Number.isSafeInteger(value.contentRevision)||Number(value.contentRevision)<0))return;
    const p=value.plan;
    if(!rec(p)||!keys(p,["schemaVersion","route","source","reference","referenceToSource","maxResidualPx","sourceApproximationPx","cameraId","frameId","objects","scene","occlusionPolicies"])||p.schemaVersion!==2||p.route!=="projective-surface-v1"||!identity(p.source,true)||!identity(p.reference)||!tuple(p.referenceToSource,9)||!finite(p.maxResidualPx)||p.maxResidualPx<=0||p.maxResidualPx>2||!finite(p.sourceApproximationPx)||p.sourceApproximationPx<=0||p.sourceApproximationPx>.1||!text(p.cameraId)||!text(p.frameId)||!Array.isArray(p.objects)||p.objects.length>16)return;
    if(!rec(p.scene)||!keys(p.scene,["coordinateFrame","cameraId","frameId","faces"])||p.scene.coordinateFrame!=="source-pixel"||p.scene.cameraId!==p.cameraId||p.scene.frameId!==p.frameId||!Array.isArray(p.scene.faces)||p.scene.faces.length>5000||!Array.isArray(p.occlusionPolicies)||p.occlusionPolicies.length>5000)return;
    // 原始面 DTO 留给 T2 编译；这里拒绝非 JSON/非有限值，不截断/重建面或猜深度。
    const plain=(v:unknown,depth=0):boolean=>depth<=32&&(v===null||typeof v==="string"||typeof v==="boolean"||typeof v==="number"&&Number.isFinite(v)||Array.isArray(v)&&v.every(x=>plain(x,depth+1))||rec(v)&&Object.entries(v).every(([k,x])=>!["__proto__","prototype","constructor"].includes(k)&&plain(x,depth+1)));
    if(!plain(p.scene)||!p.occlusionPolicies.every(v=>rec(v)&&keys(v,["faceId","policy"])&&text(v.faceId)&&["opaque-hidden-line","non-occluding"].includes(String(v.policy))))return;
    const ids=new Set<string>();let points=0,extensionWork=PROJECTIVE_WORK_MAXIMUM;
    for(const o of p.objects){
      if(!rec(o)||!keys(o,["id","label","geometry","master","surfaces","style","connectors","silhouettes","observedLines","observedCurves"])||!text(o.id)||ids.has(o.id)||(o.label!==undefined&&!text(o.label)))return;ids.add(o.id);
      const m=o.master,s=o.style;
      if(!rec(m)||!keys(m,["id","version","sha256","sourceSha256","adapterVersion","shapeConfirmed","importInfo"])||!text(m.id)||!text(m.version)||!hash(m.sha256)||typeof m.shapeConfirmed!=="boolean"||(m.sourceSha256!==undefined&&!hash(m.sourceSha256))||(m.adapterVersion!==undefined&&!text(m.adapterVersion)))return;
      if(m.importInfo!==undefined){const i=m.importInfo;if(!rec(i)||!keys(i,["viewBox","unit","transformBaked","elementId","elementIndex","subpathIds"])||!tuple(i.viewBox,4)||i.viewBox[2]<=0||i.viewBox[3]<=0||i.unit!=="px"||i.transformBaked!==true||!text(i.elementId)||!Number.isSafeInteger(i.elementIndex)||Number(i.elementIndex)<0||!Array.isArray(i.subpathIds)||i.subpathIds.length>256||!i.subpathIds.every(text))return;}
      const color=(v:unknown)=>typeof v==='string'&&/^(?:none|#[a-f0-9]{3}|#[a-f0-9]{6})$/i.test(v);
      if(!rec(s)||!keys(s,["fill","stroke","strokeWidthPx","linecap","linejoin","miterLimit","fillRule","opacity"])||!color(s.fill)||!color(s.stroke)||!finite(s.strokeWidthPx)||s.strokeWidthPx<0||s.strokeWidthPx>100000||!["butt","round","square"].includes(String(s.linecap))||!["miter","round","bevel"].includes(String(s.linejoin))||!["nonzero","evenodd"].includes(String(s.fillRule))||!finite(s.opacity)||s.opacity<0||s.opacity>1||(s.miterLimit!==undefined&&(!finite(s.miterLimit)||s.miterLimit<1||s.miterLimit>64)))return;
      canonicalMasterGeometry(o.geometry as Geometry,s.fillRule as "nonzero"|"evenodd");
      if(!Array.isArray(o.surfaces)||!o.surfaces.length||o.surfaces.length>32)return;
      const faces=new Set<string>();
      for(const f of o.surfaces){
        if(!rec(f)||!keys(f,["id","role","status","reason","points","supportDepth","depthSource","incidentFaceIDs","lineGroups","visibleSpans"])||!text(f.id)||faces.has(f.id)||!["front","back","side"].includes(String(f.role))||!["known","unknown"].includes(String(f.status))||typeof f.reason!=="string"||f.reason.length>512||!evidence(f.depthSource)||(f.supportDepth!==null&&!tuple(f.supportDepth,3))||!Array.isArray(f.incidentFaceIDs)||f.incidentFaceIDs.length>5000||!f.incidentFaceIDs.every(text)||!Array.isArray(f.points)||(points+=f.points.length)>2048)return;faces.add(f.id);
        const pointIds=new Set<string>();
        for(const q of f.points){if(!rec(q)||!keys(q,["id","model","reference","role","source","uncertaintyPx","note"])||!text(q.id)||pointIds.has(q.id)||!point(q.model)||!point(q.reference)||!["fit","holdout","unused"].includes(String(q.role))||!evidence(q.source)||(q.uncertaintyPx!==null&&(!finite(q.uncertaintyPx)||q.uncertaintyPx<0))||(q.note!==undefined&&(typeof q.note!=="string"||q.note.length>512)))return;pointIds.add(q.id);}
      }
      validateProjectiveRedrawExtensions(o as unknown as VectorProjectiveRedrawObject,()=>{if(extensionWork<1)throw Error("编辑稿扩展工作预算已耗尽");extensionWork--;},n=>{if((points+=n)>2048)throw Error("编辑稿全局观测超过2048");},p as unknown as VectorReferenceRedrawEditor["plan"]);
    }
    if(value.geometryBindings!==undefined){if(!rec(value.geometryBindings)||Object.keys(value.geometryBindings).length>16)return;for(const [id,b]of Object.entries(value.geometryBindings)){if(!ids.has(id)||!rec(b)||!keys(b,["sha256","version"])||!hash(b.sha256)||!text(b.version))return;}}
    return structuredClone(value) as unknown as VectorReferenceRedrawEditor;
  }catch{return;}
}
export function addEditorObjects(editor:VectorReferenceRedrawEditor,objects:VectorProjectiveRedrawObject[]):VectorReferenceRedrawEditor{
  if(editor.plan.objects.length+objects.length>16)throw Error("最多16个独立对象");
  const next=structuredClone(editor);next.contentRevision=(next.contentRevision??0)+1;
  for(const o of objects){if(next.plan.objects.some(p=>p.id===o.id))throw Error("对象ID重复，请新建独立母版ID");next.plan.objects.push(structuredClone(o));(next.geometryBindings??={})[o.id]={sha256:o.master.sha256,version:o.master.version};}
  const last=objects[objects.length-1];if(last){next.selectedObjectId=last.id;next.selectedSurfaceId=last.surfaces[0]?.id;delete next.selectedPointId;}return next;
}
export function replaceEditorObject(editor:VectorReferenceRedrawEditor,id:string,replacement:VectorProjectiveRedrawObject):VectorReferenceRedrawEditor{
  const next=structuredClone(editor),index=next.plan.objects.findIndex(o=>o.id===id);if(index<0)throw Error("所选对象已变化");
  next.plan.objects[index]={...structuredClone(replacement),id,surfaces:next.plan.objects[index].surfaces,master:{...replacement.master,shapeConfirmed:false}};
  next.contentRevision=(next.contentRevision??0)+1;return next;
}
export function editorBindingProblems(editor:VectorReferenceRedrawEditor,source:Source,reference:VectorStructureSource|undefined):string[]{
  const problems:string[]=[];
  if(!sameRedrawIdentity(editor.plan.source,source,true))problems.push("原图身份已变化：旧测点保留，编辑稿已失效");
  if(!sameRedrawIdentity(editor.plan.reference,reference))problems.push("参考身份已变化：旧测点保留，当前参考不会替代绑定参考");
  for(const o of editor.plan.objects){const binding=editor.geometryBindings?.[o.id];if(!binding||binding.sha256!==o.master.sha256||binding.version!==o.master.version)problems.push(`${o.label??o.id}：母版几何/版本已变化，须核对对应点后显式重新绑定`);}
  return problems;
}
export function copyCandidateToEditor(receipt:NonNullable<VectorRebuildCandidate["referenceRedraw"]>,source:Source,reference:VectorStructureSource|undefined):VectorReferenceRedrawEditor{
  if(receipt.calibration.schemaVersion!==2)throw Error("旧schema1保留原JSON入口，不能自动升级为投影编辑稿");
  if(!sameRedrawIdentity(receipt.reference,reference)||!sameRedrawIdentity(receipt.calibration.reference,receipt.reference))throw Error("候选冻结参考与当前参考不一致，拒绝替换绑定");
  if(!sameRedrawIdentity(receipt.calibration.source,source,true))throw Error("候选原图身份不一致");
  const plan=structuredClone(receipt.calibration);for(const o of plan.objects)o.master.shapeConfirmed=false;
  const editor=normalizeReferenceRedrawEditor({schemaVersion:1,contentRevision:0,plan,geometryBindings:Object.fromEntries(plan.objects.map(o=>[o.id,{sha256:o.master.sha256,version:o.master.version}]))});
  if(!editor)throw Error("候选校准结构无效");return editor;
}
