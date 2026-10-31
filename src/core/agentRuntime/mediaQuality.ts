import type {AgentQualityCheck,VideoFileMetadata} from '../types';
/** 只核工程事实；不推断人物、动作、音轨内容或美学通过。请求来自本次原节点，不取过期规划字段。 */
export function agentVideoTechnicalChecks(meta:VideoFileMetadata,request:{duration?:unknown;aspect?:unknown}):AgentQualityCheck[]{
 const valid=Number.isFinite(meta?.durationSec)&&meta.durationSec>0&&Number.isSafeInteger(meta.width)&&meta.width>0&&Number.isSafeInteger(meta.height)&&meta.height>0;
 const checks:AgentQualityCheck[]=[{rule:'video-decode',passed:valid,evidence:valid?`实际 ${meta.width} × ${meta.height} 像素，首帧可读，时长 ${meta.durationSec.toFixed(2)} 秒`:'缺少实际可解码的视频画面/时长'}];if(!valid)return checks;
 const requested=Number(request.duration);if(Number.isFinite(requested)&&requested>0)checks.push({rule:'video-duration',passed:Math.abs(meta.durationSec-requested)<Math.max(.5,requested*.05),evidence:`请求 ${requested} 秒，实际 ${meta.durationSec.toFixed(2)} 秒`});
 const aspect=String(request.aspect??''),match=aspect.match(/^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/u);if(match){const w=Number(match[1]),h=Number(match[2]);if(Number.isFinite(w/h)&&w>0&&h>0)checks.push({rule:'video-aspect',passed:Math.abs(meta.width/meta.height/(w/h)-1)<.025,evidence:`请求 ${aspect}，实际 ${meta.width}:${meta.height}`});}
 return checks;
}
