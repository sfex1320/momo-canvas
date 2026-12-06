import type { DirectorProject, VideoResolution } from "../types";

export const projectAspects = ["16:9","9:16","1:1","4:3","3:4","3:2","2:3","2:1","1:2","3:1","1:3"];
export const frameTiers: Record<string,number> = {"480p":480,"720p":720,"1080p":1080,"2K":1440,"4K":2160};
export function aspectRatio(aspect?:string) {
  const [x,y] = (aspect ?? "").split(":").map(Number);
  return x>0 && y>0 && Number.isFinite(x/y) ? x/y : 16/9;
}
export function frameAtShortEdge(aspect:string,short:number) {
  const ratio=aspectRatio(aspect), even=(n:number)=>Math.max(2,Math.round(n/2)*2);
  return {width:even(short*Math.max(1,ratio)), height:even(short*Math.max(1,1/ratio))};
}
export function closestTier(short:number){
  return Object.keys(frameTiers).reduce((a,b)=>Math.abs(frameTiers[a]-short)<=Math.abs(frameTiers[b]-short)?a:b);
}
export function mpToSize(aspect: string, mp: number): { width: number; height: number } {
  const m = aspect.match(/^(\d+(?:\.\d+)?)\s*:\s*(\d+(?:\.\d+)?)$/);
  const r = m && Number(m[2]) > 0 ? Number(m[1]) / Number(m[2]) : 16 / 9;
  const total = Math.max(0.01, Number.isFinite(mp) ? mp : 1) * 1_000_000;
  const h0 = Math.sqrt(total / r);
  const q = (v: number) => Math.max(16, Math.round(v / 16) * 16);
  return { width: q(h0 * r), height: q(h0) };
}

/** Older project presets stored landscape dimensions even when the project was vertical. */
export function projectFrame(p:Pick<DirectorProject,"aspect"|"resolutionMP"|"videoSpecDefaults">): Required<VideoResolution> {
  const res=p.videoSpecDefaults?.resolution;
  if(res?.width && res.height){
    const short=Math.min(res.width,res.height);
    return {label:res.label,...frameAtShortEdge(p.aspect,short)};
  }
  if(p.resolutionMP && p.resolutionMP>0){
    const size=mpToSize(p.aspect??"16:9",p.resolutionMP);
    return {label:res?.label??closestTier(Math.min(size.width,size.height)),...size};
  }
  const label=res?.label??"1080p";
  return {label,...frameAtShortEdge(p.aspect,frameTiers[label]??1080)};
}
export const projectFps=(p:DirectorProject)=>p.videoSpecDefaults?.fps??p.ruleSet?.generation?.fps??24;
