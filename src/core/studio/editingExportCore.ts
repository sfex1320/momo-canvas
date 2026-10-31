import type {RenderPlan} from "../directorRender";

export type EditingAudioProbeMetadata={hasAudio?:boolean;audioMetadataVersion?:number;audioStreamCount?:number;audioSampleRate?:number|null;audioChannels?:number|null;audioBitDepth?:number|null};
/** 只认新版原探测的单音轨mono/stereo；缺参/旧二进制/多轨不猜测、不丢声道。 */
export function editingAudioSourceMetadata(info:EditingAudioProbeMetadata){
 const invalid=()=>new Error("源音频参数未核验或超出现有单轨单/双声道范围，已停止工程导出；请更新原生程序并重新探测");
 if(info.audioMetadataVersion!==1||typeof info.hasAudio!=="boolean"||!Number.isSafeInteger(info.audioStreamCount))throw invalid();
 if(!info.hasAudio){if(info.audioStreamCount!==0||info.audioSampleRate!=null||info.audioChannels!=null||info.audioBitDepth!=null)throw invalid();return{hasAudio:false as const};}
 if(info.audioStreamCount!==1||![32000,44100,48000].includes(info.audioSampleRate!)||![1,2].includes(info.audioChannels!))throw invalid();
 if(info.audioBitDepth!=null&&(!Number.isSafeInteger(info.audioBitDepth)||info.audioBitDepth<=0||info.audioBitDepth>64))throw invalid();
 return{hasAudio:true as const,sampleRate:info.audioSampleRate!,channels:info.audioChannels!,...(info.audioBitDepth==null?{}:{bitDepth:info.audioBitDepth})};
}
export type EditingPiece={path:string;atSec:number;durSec:number;sourceKind:"clip"|"title";sourceIndex:number;bytes:number;sha256:string;sourceStartSec?:number;sourceEndSec?:number};
export type EditingStem={path:string;sourceAudioIndex:number;atSec:number;durSec:number;processing:"baked";bytes:number;sha256:string};
export type EditingBundle={schemaVersion:1;directory:string;manifestPath:string;totalSec:number;pieces:EditingPiece[];audioStems:EditingStem[];srtPath?:string;srtBytes?:number;srtSha256?:string};
const bundleError=()=>new Error("带卡工程的物理素材包不完整或与本次来源不符，已停止导出；已生成的成片和素材包保留。");
const close=(a:number,b:number)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<1e-7;
const leaf=(p:unknown):p is string=>typeof p==="string"&&!!p&&!/[\\/:\x00-\x1f]/.test(p)&&p!=="."&&p!=="..";
const normalized=(p:string)=>p.replace(/\\/g,"/").replace(/\/$/,"");
export function editingManifestPath(value:unknown):string {
  const b=value as EditingBundle;
  if(!b||b.schemaVersion!==1||typeof b.directory!=="string"||!(/^(?:[a-z]:[\\/]|\/)/i.test(b.directory))||/(?:^|\/)\.{1,2}(?:\/|$)|[\x00-\x1f]/.test(normalized(b.directory))||!/^momo_editing_[^\\/]+$/.test(normalized(b.directory).split("/").pop()!)||typeof b.manifestPath!=="string"||normalized(b.manifestPath)!==normalized(b.directory)+"/manifest.json")throw bundleError();
  return b.manifestPath;
}
/** 只验证原生回执和同包manifest；不重新计算插卡或编码时钟。 */
export function validateEditingBundle(plan:RenderPlan,value:unknown,rawManifest:unknown):EditingBundle {
  const b=value as EditingBundle,m=rawManifest as EditingBundle;
  editingManifestPath(b);
  if(!m||m.schemaVersion!==1||m.directory!=="."||m.manifestPath!=="manifest.json"||!Number.isFinite(b.totalSec)||b.totalSec<=0||!Array.isArray(b.pieces)||!b.pieces.length||b.pieces.length>512||!Array.isArray(b.audioStems)||b.audioStems.length>64||!Array.isArray(m.pieces)||!Array.isArray(m.audioStems))throw bundleError();
  const expand=(p:unknown)=>{if(!leaf(p))throw bundleError();return normalized(b.directory)+"/"+p;};
  const expected={...m,directory:normalized(b.directory),manifestPath:normalized(b.manifestPath),pieces:m.pieces.map(p=>({...p,path:expand(p?.path)})),audioStems:m.audioStems.map(a=>({...a,path:expand(a?.path)})),...(m.srtPath!==undefined?{srtPath:expand(m.srtPath)}:{})};
  const stable=(v:unknown):string=>JSON.stringify(v,(_,x)=>x&&typeof x==="object"&&!Array.isArray(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,x[k]])):x);
  const canonical={...b,directory:normalized(b.directory),manifestPath:normalized(b.manifestPath),pieces:b.pieces.map(p=>({...p,path:typeof p?.path==="string"?normalized(p.path):p?.path})),audioStems:b.audioStems.map(a=>({...a,path:typeof a?.path==="string"?normalized(a.path):a?.path})),...(b.srtPath!==undefined?{srtPath:normalized(b.srtPath)}:{})};
  if(stable(expected)!==stable(canonical))throw bundleError();
  const seen=new Set<string>(),file=(f:{path:string;bytes:number;sha256:string})=>{if(!f||typeof f.path!=="string"||!normalized(f.path).startsWith(normalized(b.directory)+"/")||!leaf(normalized(f.path).slice(normalized(b.directory).length+1))||seen.has(normalized(f.path).toLowerCase())||!Number.isSafeInteger(f.bytes)||f.bytes<=0||f.bytes>4*1024**3||typeof f.sha256!=="string"||!/^[0-9a-f]{64}$/.test(f.sha256))throw bundleError();seen.add(normalized(f.path).toLowerCase());};
  let cursor=0,lastClip=-1,totalBytes=0;const ends=plan.clips.map(()=>0),titles=new Set<number>();
  for(const p of b.pieces){file(p);totalBytes+=p.bytes;if(!close(p.atSec,cursor)||!Number.isFinite(p.durSec)||p.durSec<=0||!Number.isInteger(p.sourceIndex))throw bundleError();cursor=p.atSec+p.durSec;
    if(p.sourceKind==="clip"){const c=plan.clips[p.sourceIndex];if(!c||p.sourceIndex<lastClip||!close(p.sourceStartSec!,ends[p.sourceIndex])||!Number.isFinite(p.sourceEndSec)||p.sourceEndSec!<=p.sourceStartSec!||p.sourceEndSec!>c.durSec+1e-7)throw bundleError();ends[p.sourceIndex]=p.sourceEndSec!;lastClip=p.sourceIndex;}
    else if(p.sourceKind==="title"){if(!plan.titles[p.sourceIndex]||titles.has(p.sourceIndex)||p.sourceStartSec!==undefined||p.sourceEndSec!==undefined)throw bundleError();titles.add(p.sourceIndex);}
    else throw bundleError();
  }
  if(!close(cursor,b.totalSec)||ends.some((end,i)=>!close(end,plan.clips[i].durSec))||titles.size!==plan.titles.length)throw bundleError();
  const active=plan.audio.flatMap((a,i)=>!a.muted&&a.volume>0.001?[i]:[]),indices=new Set<number>();
  for(const a of b.audioStems){file(a);totalBytes+=a.bytes;if(a.processing!=="baked"||a.atSec!==0||!close(a.durSec,b.totalSec)||!active.includes(a.sourceAudioIndex)||indices.has(a.sourceAudioIndex))throw bundleError();indices.add(a.sourceAudioIndex);}
  if(indices.size!==active.length)throw bundleError();
  if(b.srtPath!==undefined){file({path:b.srtPath,bytes:b.srtBytes!,sha256:b.srtSha256!});totalBytes+=b.srtBytes!;if(b.srtBytes!>8*1024**2)throw bundleError();}
  else if(b.srtBytes!==undefined||b.srtSha256!==undefined||plan.srt||plan.sourceCues?.length)throw bundleError();
  if(totalBytes>16*1024**3)throw bundleError();return b;
}
/** 已烘焙分段只取整段，原变换/音量/淡化/字幕源时钟不得再次应用。 */
export function materializeEditingPlan(plan:RenderPlan,bundle:EditingBundle,srt:string):RenderPlan {
  return{width:plan.width,height:plan.height,fps:plan.fps,fit:plan.fit,assetCount:bundle.pieces.length+bundle.audioStems.length,totalSec:bundle.totalSec,srt,titles:[],clips:bundle.pieces.map(p=>({path:p.path,inSec:0,outSec:p.durSec,durSec:p.durSec,volume:1,muted:false})),audio:bundle.audioStems.map(a=>({path:a.path,atSec:a.atSec,volume:1,muted:false}))};
}
const xml=(s:string)=>s.replace(/[<>&"']/g,c=>({"<":"&lt;",">":"&gt;","&":"&amp;",'"':"&quot;","'":"&apos;"}[c]!));
export function editingFileUrl(path:string):string {
  const raw=path.replace(/\\/g,"/");
  return `file://localhost/${raw.replace(/^\//,"").split("/").map((part,i)=>i===0&&/^[a-z]:$/i.test(part)?part:encodeURIComponent(part)).join("/")}`;
}
/** 基础剪辑交换：入出点、原声、分离音轨与音量；与 MP4 共用同一份渲染计划。 */
export function premiereXml(plan:RenderPlan,name:string,durations:Record<string,number>={},hasAudio:Record<string,boolean>={},bundle?:EditingBundle,audioMetadata:Record<string,EditingAudioProbeMetadata>={}):string {
  const fps=plan.fps,frame=(s:number)=>Math.round(s*fps),rate=`<rate><timebase>${Math.round(fps)}</timebase><ntsc>${Math.abs(fps-Math.round(fps))>.01?"TRUE":"FALSE"}</ntsc></rate>`;
  const measured=(path:string)=>{const m=editingAudioSourceMetadata(audioMetadata[path]??{});if(hasAudio[path]!==undefined&&hasAudio[path]!==m.hasAudio)throw Error("源音轨存在性与实测参数冲突");return m;};
  const file=(path:string,id:string,duration:number,video:boolean)=>{const a=measured(path);return `<file id="${id}"><name>${xml(path.split(/[\\/]/).pop()??path)}</name><pathurl>${xml(editingFileUrl(path))}</pathurl>${rate}<duration>${frame(duration)}</duration><media>${video?`<video><samplecharacteristics>${rate}<width>${plan.width}</width><height>${plan.height}</height></samplecharacteristics></video>`:""}${a.hasAudio?`<audio><samplecharacteristics>${a.bitDepth!==undefined?`<depth>${a.bitDepth}</depth>`:""}<samplerate>${a.sampleRate}</samplerate></samplecharacteristics><channelcount>${a.channels}</channelcount></audio>`:""}</media></file>`;};
  const volume=(v:number)=>`<filter><effect><name>Audio Levels</name><effectid>audiolevels</effectid><effectcategory>audio</effectcategory><effecttype>audio</effecttype><mediatype>audio</mediatype><parameter><parameterid>level</parameterid><name>Level</name><value>${v}</value></parameter></effect></filter>`;
  let cursor=0;
  const videos:string[]=[],sound:string[][]=[[],[]];
  for(const [i,c] of plan.clips.entries()) {
    const at=bundle?bundle.pieces[i].atSec:cursor,duration=durations[c.path]??c.outSec,start=frame(at),end=frame(at+c.durSec),fid=`file-${i}`;
    const body=`<name>${xml(c.path.split(/[\\/]/).pop()??`片段 ${i+1}`)}</name><enabled>TRUE</enabled>${rate}<duration>${frame(duration)}</duration><start>${start}</start><end>${end}</end><in>${frame(c.inSec)}</in><out>${frame(c.outSec)}</out>`;
    videos.push(`<clipitem id="video-${i}">${body}${file(c.path,fid,duration,true)}</clipitem>`);
    const sourceAudio=measured(c.path);if(!c.muted&&sourceAudio.hasAudio)for(let channel=1;channel<=sourceAudio.channels;channel++)sound[channel-1].push(`<clipitem id="sound-${i}-${channel}">${body}<file id="${fid}"/><sourcetrack><mediatype>audio</mediatype><trackindex>${channel}</trackindex></sourcetrack>${volume(c.volume)}</clipitem>`);
    cursor=bundle?bundle.pieces[i].atSec+bundle.pieces[i].durSec:cursor+c.durSec;
  }
  const audio=plan.audio.filter(a=>!a.muted).map((a,i)=>{
    const dur=bundle?bundle.audioStems[i].durSec:Math.max(0,Math.min(durations[a.path]??plan.totalSec,plan.totalSec-a.atSec));
    const sourceAudio=measured(a.path);if(!sourceAudio.hasAudio)throw Error("启用的独立音轨没有实测声音");
    return Array.from({length:sourceAudio.channels},(_,i)=>i+1).map(ch=>`<track><clipitem id="audio-${i}-${ch}"><name>${xml(a.path.split(/[\\/]/).pop()??"音频")}</name><enabled>TRUE</enabled>${rate}<duration>${frame(durations[a.path]??dur)}</duration><start>${frame(a.atSec)}</start><end>${frame(a.atSec+dur)}</end><in>0</in><out>${frame(dur)}</out>${ch===1?file(a.path,`audio-file-${i}`,dur,false):`<file id="audio-file-${i}"/>`}<sourcetrack><mediatype>audio</mediatype><trackindex>${ch}</trackindex></sourcetrack>${volume(a.volume)}</clipitem></track>`).join("");
  }).join("");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE xmeml>\n<xmeml version="4"><sequence id="momo-sequence"><name>${xml(name)}</name><duration>${frame(cursor)}</duration>${rate}<media><video><format><samplecharacteristics>${rate}<width>${plan.width}</width><height>${plan.height}</height><pixelaspectratio>square</pixelaspectratio></samplecharacteristics></format><track>${videos.join("")}</track></video><audio><numOutputChannels>2</numOutputChannels>${sound.map(track=>`<track>${track.join("")}</track>`).join("")}${audio}</audio></media></sequence></xmeml>`;
}
