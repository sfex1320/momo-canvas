import type {AgentQualityCheck,AgentVideoFullDecodeProof} from '../types';
type Fingerprint={sha256:string;byteLength:number};
export type AgentVideoDecodePorts={readFingerprint:(path:string,signal:AbortSignal)=>Promise<Fingerprint>;decode:(path:string,expected:Fingerprint,requestId:string,signal:AbortSignal)=>Promise<AgentVideoFullDecodeProof>;newId:()=>string};
/** 只接受本次完整解码凭证；文件身份和任务版本跨每个await复验，不缓存路径成功。 */
export function createAgentVideoDecodeCheck(ports:AgentVideoDecodePorts){
 return async(path:string,assertCurrent:()=>void,signal:AbortSignal):Promise<{proof:AgentVideoFullDecodeProof;quality:AgentQualityCheck}>=>{
  const guard=()=>{signal.throwIfAborted();assertCurrent();};guard();
  const before=await ports.readFingerprint(path,signal);guard();
  if(!/^[a-f0-9]{64}$/u.test(before.sha256)||!Number.isSafeInteger(before.byteLength)||before.byteLength<=0||before.byteLength>128*1024*1024)throw Error('视频缺少有界真实字节指纹');
  const requestId=ports.newId(),proof=await ports.decode(path,before,requestId,signal);guard();
  if(!proof||proof.schemaVersion!==1||proof.requestId!==requestId||proof.sha256!==before.sha256||proof.byteLength!==before.byteLength||!Number.isSafeInteger(proof.decodedFrames)||proof.decodedFrames<=0||proof.videoScope!=='all-moving'||proof.audioChecked!==true||proof.complete!==true)throw Error('完整解码未返回本次文件/请求/有效帧/EOF证据');
  const after=await ports.readFingerprint(path,signal);guard();
  if(after.sha256!==before.sha256||after.byteLength!==before.byteLength)throw Error('完整解码期间视频文件已变化，旧检查不采用');
  return{proof,quality:{rule:'video-full-decode',passed:true,evidence:`全部实际视频轨（不含封面）完整解码 ${proof.decodedFrames} 帧并核音轨；SHA-256 ${proof.sha256}；仅工程解码，不证明内容质量`}};
 };
}
