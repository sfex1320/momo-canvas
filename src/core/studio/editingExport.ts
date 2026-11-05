import {trackRunCommand} from '../runControl';
import {invoke} from "@tauri-apps/api/core";
import {join,resourceDir} from "@tauri-apps/api/path";
import {open} from "@tauri-apps/plugin-dialog";
import {copyFile,mkdir,writeTextFile,readTextFile,stat} from "@tauri-apps/plugin-fs";
import {useDirector} from "../stores/directorStore";
import {buildRenderPlan,renderToMp4} from "../directorRender";
import type {RenderPlan} from "../directorRender";
import {isTauri,uid} from "../utils";
import {loadJSON,saveJSON} from "../persist";
import {premiereXml,editingManifestPath,validateEditingBundle,materializeEditingPlan,editingAudioSourceMetadata} from "./editingExportCore";
import type {EditingBundle,EditingAudioProbeMetadata} from "./editingExportCore";
import type {DirectorProject} from "../types";

export async function chooseEditingPython() {
  const path=await open({title:"选择已安装 pyJianYingDraft 0.3.0 的 Python",filters:[{name:"Python",extensions:["exe"]}]});
  if(typeof path==="string")await saveJSON("editing-tools.json","v1",{pythonPath:path});
}
export async function exportEditingProject(project:DirectorProject,preset:string,target:"premiere"|"jianying"):Promise<string|null> {
  return trackRunCommand('剪辑工程导出',{projectId:project.id,editor:'director'},async()=>{
  if(!isTauri)throw Error("剪辑工程导出需要桌面端");
  const built=buildRenderPlan(project,preset);
  if(!built.plan.clips.length)throw Error("请先采用至少一个视频片段");
  if(built.missing.length)throw Error("部分采用素材缺失，请修复后再导出工程");
  if(built.plan.titles.length)return exportTitleEditingProject(project,built.plan,target);
  let pythonPath="";
  if(target==="jianying") {
    pythonPath=(await loadJSON<{pythonPath:string}>("editing-tools.json","v1"))?.pythonPath??"";
    if(!pythonPath)pythonPath=(await invoke<string[]>("production_detect",{roots:[await resourceDir()]})).find(p=>p.includes("jianying"))??"";
    if(!pythonPath)throw Error("未找到剪映导出环境，请点“剪映环境”选择已安装 pyJianYingDraft 0.3.0 的 Python");
  }
  const folder=await open({directory:true,title:target==="premiere"?"选择工程交付目录":"选择剪映草稿根目录（全局设置 → 草稿位置）"});
  if(typeof folder!=="string")return null;
  const name=`${project.name.replace(/[<>:"/\\|?*\x00-\x1f]/g,"_").slice(0,60)||"MOMO"}-${uid(6)}`;
  const dest=await join(folder,name),media=await join(dest,"素材");
  await mkdir(media,{recursive:true});
  const plan=structuredClone(built.plan),paths=new Map<string,string>(),durations:Record<string,number>={},hasAudio:Record<string,boolean>={},audioMetadata:Record<string,EditingAudioProbeMetadata>={};
  for(const path of new Set([...plan.clips.map(c=>c.path),...plan.audio.map(a=>a.path),...plan.titles.map(t=>t.imagePath).filter((p):p is string=>!!p)])) {
    const out=await join(media,`${String(paths.size+1).padStart(3,"0")}_${path.split(/[\\/]/).pop()}`);
    await copyFile(path,out);paths.set(path,out);
    const info=await invoke<{durationSec?:number;hasAudio?:boolean}&EditingAudioProbeMetadata>("media_probe",{input:out,ffprobePath:useDirector.getState().mediaTool.ffprobePath??null});
    if(info.durationSec)durations[out]=info.durationSec;
    if(target==="premiere"){editingAudioSourceMetadata(info);audioMetadata[out]=info;}
    if(typeof info.hasAudio==="boolean")hasAudio[out]=info.hasAudio;
  }
  plan.clips=plan.clips.map(c=>({...c,path:paths.get(c.path)!}));plan.audio=plan.audio.map(a=>({...a,path:paths.get(a.path)!}));plan.titles=plan.titles.map(t=>({...t,imagePath:t.imagePath?paths.get(t.imagePath):undefined}));
  await writeTextFile(await join(dest,"时间线.json"),JSON.stringify({name,plan,durations,audioMetadata},null,2));
  if(plan.srt)await writeTextFile(await join(dest,"字幕.srt"),plan.srt);
  if(target==="premiere")await writeTextFile(await join(dest,"Premiere.xml"),premiereXml(plan,project.name,durations,hasAudio,undefined,audioMetadata));
  else await invoke("production_run",{taskId:uid(12),pythonPath,request:{op:"jianying",directory:dest,name,plan,durations}});
  await writeTextFile(await join(dest,"交接说明.txt"),target==="premiere"?"在 Premiere 中导入 Premiere.xml，字幕.srt 单独拖入。入出点、片段顺序、原声与分离音轨、音量已导出。XML 以项目帧率量化毫秒时间。转场、淡化、旋转、镜像和标题卡请在 PR 中重设；完整参数保存在时间线.json，MP4 导出保留这些效果。移动文件夹后可在 PR 重新链接素材目录。":"重新打开剪映，在草稿列表选择本工程。草稿由 pyJianYingDraft 0.3.0 创建，基础剪辑、配乐与字幕可继续编辑；实际兼容性以本机剪映版本为准。转场、淡化、旋转和镜像已按支持项写入；标题卡请在剪映补排。移动文件夹后需重连素材。时间线.json 保留原始剪辑参数。");
  return dest;

  },{cancelOnNull:true});
}

/** 原只读流式指纹，不把大文件读进WebView；复制前后都核实真实字节。 */
async function verifyEditingFile(file:{path:string;bytes:number;sha256:string}) {
  const before=await stat(file.path);
  if(!before.isFile||before.isSymlink||before.size!==file.bytes||file.bytes<=0||file.bytes>4*1024**3)throw Error("工程素材文件大小不符或不是普通文件");
  const proof=await invoke<{size:number;mtimeMs:number;fingerprint:string}>("eagle_file_fingerprint",{path:file.path}),after=await stat(file.path);
  // Eagle取整到毫秒，文件API的Date可能四舍五入；前后Date仍必须完全相等。
  if(proof.size!==file.bytes||proof.fingerprint!==file.sha256||after.size!==before.size||!before.mtime||!after.mtime||before.mtime.getTime()!==after.mtime.getTime()||!Number.isFinite(proof.mtimeMs)||Math.abs(proof.mtimeMs-after.mtime.getTime())>1)throw Error("工程素材SHA或文件时间已变化，已停止导出");
}

async function exportTitleEditingProject(project:DirectorProject,source:RenderPlan,target:"premiere"|"jianying"):Promise<string|null> {
  let pythonPath="";
  if(target==="jianying") {
    pythonPath=(await loadJSON<{pythonPath:string}>("editing-tools.json","v1"))?.pythonPath??"";
    if(!pythonPath)pythonPath=(await invoke<string[]>("production_detect",{roots:[await resourceDir()]})).find(p=>p.includes("jianying"))??"";
    if(!pythonPath)throw Error("未找到剪映导出环境，请点“剪映环境”选择已安装 pyJianYingDraft 0.3.0 的 Python");
  }
  const folder=await open({directory:true,title:target==="premiere"?"选择工程交付目录":"选择剪映草稿根目录（全局设置 → 草稿位置）"});
  if(typeof folder!=="string")return null;
  const name=`${project.name.replace(/[<>:"/\\|?*\x00-\x1f]/g,"_").slice(0,60)||"MOMO"}-${uid(6)}`,original=structuredClone(source);
  // 未取得版本1完整实物包前不创建交付目录；原生成功的成片/包不会因后续消费失败被删除。
  const rendered=await renderToMp4(structuredClone(original),await join(folder,`${name}-工程成片.mp4`),undefined,uid(12),{retainPieces:true});
  const manifestPath=editingManifestPath(rendered.editingBundle),manifestStat=await stat(manifestPath);
  if(!manifestStat.isFile||manifestStat.size<=0||manifestStat.size>1024**2)throw Error("工程物理包清单缺失或过大");
  let manifest:unknown;
  try{manifest=JSON.parse(await readTextFile(manifestPath));}catch{throw Error("工程物理包清单无法读取，已停止导出");}
  const bundle=validateEditingBundle(original,rendered.editingBundle,manifest);
  if(bundle.pieces.reduce((n,p)=>n+p.bytes,0)+bundle.audioStems.reduce((n,a)=>n+a.bytes,0)+(bundle.srtBytes??0)+manifestStat.size>16*1024**3)throw Error("工程物理素材包超出16GiB");
  const ffprobePath=useDirector.getState().mediaTool.ffprobePath??null;
  const durations:Record<string,number>={},hasAudio:Record<string,boolean>={},audioMetadata:Record<string,EditingAudioProbeMetadata>={};
  for(const file of [...bundle.pieces,...bundle.audioStems]) {
    await verifyEditingFile(file);
    const info=await invoke<{durationSec?:number;hasAudio?:boolean;corrupt?:boolean;width?:number;height?:number;fps?:number}&EditingAudioProbeMetadata>("media_probe",{input:file.path,ffprobePath});
    const durationValid="sourceKind"in file?info.durationSec!>=file.durSec-.002&&info.durationSec!<=file.durSec+1/original.fps+.002:Math.abs(info.durationSec!-file.durSec)<=.002;
    if(info.corrupt!==false||typeof info.hasAudio!=="boolean"||!Number.isFinite(info.durationSec)||!durationValid)throw Error("工程物理素材的实际时长不符");
    if("sourceKind"in file&&(info.width!==original.width||info.height!==original.height||!Number.isFinite(info.fps)||Math.abs(info.fps!-original.fps)>.01))throw Error("工程物理画面的尺寸或帧率不符");
    if(!("sourceKind"in file)&&info.hasAudio!==true)throw Error("工程独立音轨缺少真实音频");
    if(target==="premiere"){editingAudioSourceMetadata(info);audioMetadata[file.path]=info;}
    durations[file.path]=info.durationSec!;hasAudio[file.path]=info.hasAudio===true;
  }
  let srt="";
  if(bundle.srtPath){await verifyEditingFile({path:bundle.srtPath,bytes:bundle.srtBytes!,sha256:bundle.srtSha256!});srt=await readTextFile(bundle.srtPath);}
  const dest=await join(folder,name),media=await join(dest,"素材"),paths=new Map<string,string>();
  await mkdir(dest);
  await mkdir(media);
  for(const file of [...bundle.pieces,...bundle.audioStems]) {
    const out=await join(media,`${String(paths.size+1).padStart(3,"0")}_${file.path.split(/[\\/]/).pop()}`);
    await copyFile(file.path,out);await verifyEditingFile({...file,path:out});paths.set(file.path,out);durations[out]=durations[file.path];hasAudio[out]=hasAudio[file.path];if(target==="premiere")audioMetadata[out]=audioMetadata[file.path];
  }
  const delivered:EditingBundle={...bundle,pieces:bundle.pieces.map(p=>({...p,path:paths.get(p.path)!})),audioStems:bundle.audioStems.map(a=>({...a,path:paths.get(a.path)!}))};
  if(bundle.srtPath){const out=await join(dest,"字幕.srt");await copyFile(bundle.srtPath,out);await verifyEditingFile({path:out,bytes:bundle.srtBytes!,sha256:bundle.srtSha256!});delivered.srtPath=out;}
  const plan=materializeEditingPlan(original,delivered,srt);
  await writeTextFile(await join(dest,"时间线.json"),JSON.stringify({name,plan,durations,audioMetadata,editingBundle:delivered,originalPlan:original},null,2));
  if(target==="premiere")await writeTextFile(await join(dest,"Premiere.xml"),premiereXml(plan,project.name,durations,hasAudio,delivered,audioMetadata));
  else await invoke("production_run",{taskId:uid(12),pythonPath,request:{op:"jianying",directory:dest,name,plan,durations,editingBundle:delivered}});
  await writeTextFile(await join(dest,"交接说明.txt"),`${target==="premiere"?"在 Premiere 中导入 Premiere.xml，字幕.srt 单独拖入。":"重新打开剪映，在草稿列表选择本工程；兼容性以本机剪映版本为准。"}画面按原生成片的实际分段和时间排列，原声包含在各画面分段中，外音独立保留。工程未映射成片的最终总线峰值保护，强重叠高峰值需在剪辑软件中核对，以同目录参考 MP4 为准。变换、音量、淡化和卡片已烘焙，不要重复应用。标题、黑场和图片卡可剪切、移动，不能直接改字；修改文字需回原工程重新导出。字幕使用同一次原生渲染的实际SRT。XML按项目帧率量化，剪映按微秒记录。工程成片和原始物理素材包保留在所选目录，交付素材副本位于本工程“素材”目录。`);
  return dest;
}
