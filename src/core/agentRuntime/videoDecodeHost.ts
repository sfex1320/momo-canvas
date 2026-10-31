import {invoke} from '@tauri-apps/api/core';
import {stat,readFile} from '@tauri-apps/plugin-fs';
import type {AgentVideoFullDecodeProof} from '../types';
import {localAssetPath} from '../services/assetFiles';
import {isTauri} from '../utils';
import {loadJSON} from '../persist';
import {useDirector} from '../stores/directorStore';
import {readVideoMetadata} from '../videoEdit';
import {createAgentVideoDecodeCheck} from './videoDecodeCheck';

/** 原本地文件→新完整解码→同SHA副本的首帧/尺寸。缺工具或旧壳不降级为通过。 */
export async function readAgentFullVideoDecode(path:string,assertCurrent:()=>void,signal:AbortSignal){
 if(!isTauri||!localAssetPath(path))throw Error('视频完整解码需要原桌面端的本地视频与FFmpeg');
 const guard=()=>{signal.throwIfAborted();assertCurrent();};guard();
 let decodedBytes:Uint8Array|undefined;
 const readFingerprint=async()=>{
  guard();const before=await stat(path);guard();if(!before.isFile||before.size<=0||before.size>128*1024*1024)throw Error('完整视频检查仅接128MiB以内本地文件');
  const bytes=await readFile(path);guard();const after=await stat(path);guard();if(bytes.byteLength!==before.size||after.size!==before.size||after.mtime?.getTime()!==before.mtime?.getTime())throw Error('读取完整视频期间文件变化');
  const sha256=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new Uint8Array(bytes).buffer)),v=>v.toString(16).padStart(2,'0')).join('');guard();decodedBytes=bytes;return{sha256,byteLength:bytes.byteLength};
 };
 const check=createAgentVideoDecodeCheck({readFingerprint,newId:()=>crypto.randomUUID(),decode:async(path,expected,requestId,signal)=>{
  const originalPath=useDirector.getState().mediaTool?.ffmpegPath,prefs=originalPath?undefined:await loadJSON<{ffmpegPath?:string}>('production-tools.json','v1');guard();
  const ffmpegPath=originalPath||prefs?.ffmpegPath||null;
  const stop=()=>void invoke('media_video_decode_cancel',{requestId}).catch(()=>{});signal.addEventListener('abort',stop,{once:true});
  try{const pending=invoke<AgentVideoFullDecodeProof>('media_video_decode',{input:path,expectedSha256:expected.sha256,requestId,ffmpegPath});if(signal.aborted)stop();const proof=await pending;guard();return proof;}finally{signal.removeEventListener('abort',stop);}
 }});
 const full=await check(path,guard,signal);guard();if(!decodedBytes)throw Error('完整视频检查缺少原字节副本');
 const src=URL.createObjectURL(new Blob([new Uint8Array(decodedBytes).buffer]));
 try{const meta=await readVideoMetadata(src);guard();const last=await readFingerprint();guard();if(last.sha256!==full.proof.sha256||last.byteLength!==full.proof.byteLength)throw Error('读取尺寸期间原视频变化');return{...full,meta};}
 finally{URL.revokeObjectURL(src);decodedBytes=undefined;}
}
