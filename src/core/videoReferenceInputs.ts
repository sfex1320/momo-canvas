/** 本地首尾帧/参考图沿原资产读取上传副本；不重采样、不修改节点或发送模型请求。 */
export async function prepareVideoReferenceImages(images:readonly string[],ports:{isLocal:(src:string)=>boolean;toDataUrl:(src:string)=>Promise<string>;signal?:AbortSignal;assertCurrent?:()=>void}):Promise<string[]>{
 const frozen=[...images],result:string[]=[],check=()=>{ports.signal?.throwIfAborted();ports.assertCurrent?.();};check();
 for(const src of frozen){
  if(typeof src!=='string'||!src.trim())throw Error('视频参考图为空或类型无效');check();
  if(!ports.isLocal(src)&&!src.startsWith('blob:')){result.push(src);continue;}
  const data=await ports.toDataUrl(src);check();if(typeof data!=='string'||!/^data:image\/[^,]+,.+/s.test(data))throw Error('本地视频参考图未读为有效图片内容，未提交生成');result.push(data);
 }
 check();return result;
}
