import type {CustomProtocol} from '../types';
import {assertRemotePreset} from './remoteSubmitGuard';
import {apimartFrameImages} from './apimartVideoInputs';
/** 请求局部适配；原内置模板、模型配置及旧凭证不写回。 */
export function presetVideoParameters(proto:CustomProtocol,vars:Record<string,string>):{proto:CustomProtocol;vars:Record<string,string>}{
 if(proto.id!=='preset-apimart-video')return{proto,vars};
 assertRemotePreset(proto,'custom:preset-apimart-video','video');
 const duration=vars.duration||'5';if(typeof duration!=='string'||!/^[1-9]\d{0,2}$/u.test(duration)||Number(duration)>600)throw Error('视频时长须为1–600的规范整数秒；模型支持范围仍须由原能力预检核对');
 const body=proto.submit.body;if(typeof body!=='string'||(body.match(/"duration":5(?=[,}])/gu)??[]).length!==1)throw Error('原APIMart时长入口已变化，请核对实际内置请求');
 const request=structuredClone(proto);request.submit.body=body.replace(/"duration":5(?=[,}])/u,'"duration":{{duration}}');
 // 仅显式双帧走当前官方角色合同；canonical/旧纯文、单首帧与已存旧模板均不写回。
 if(vars.image2){
  const images=apimartFrameImages({image:vars.image,lastFrame:vars.image2,refImages:JSON.parse(vars.images||'[]'),video:vars.video,refAudio:vars.refAudio});
  if(Number(duration)<5||Number(duration)>15)throw Error('APIMart首尾帧仅使用公开文档共同明确的5–15整数秒');
  if(vars.resolution&&!['480p','720p'].includes(vars.resolution))throw Error('APIMart首尾帧本轮仅核480p/720p；其他档位不自动降档');
  request.submit.body='{"model":"{{model}}","prompt":"{{prompt}}","image_with_roles":{{frameImages}},"resolution":"{{frameResolution}}","size":"16:9","duration":{{duration}},"generate_audio":{{frameAudio}}}';
  request.poll={...request.poll!,url:'{{baseUrl}}/v1/tasks/{{taskId}}',statusPath:'data.status',doneValue:'completed'};
  return {proto:request,vars:{...vars,duration,frameImages:JSON.stringify(images),frameResolution:vars.resolution||'720p',frameAudio:vars.audio||'false',apimartFramePair:'1'}};
 }
 return{proto:request,vars:{...vars,duration}};
}
