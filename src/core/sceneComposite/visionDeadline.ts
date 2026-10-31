/** 心跳流不能无限占住识别任务；超时与用户停止分别报告。 */
export async function withSceneVisionDeadline<T>(signal:AbortSignal,run:(signal:AbortSignal)=>Promise<T>,timeoutMs=360_000):Promise<T>{
  signal.throwIfAborted();
  const controller=new AbortController();
  let rejectStop:(error:unknown)=>void=()=>{};
  const stopped=new Promise<never>((_,reject)=>{rejectStop=reject;});
  const stop=(error:unknown)=>{controller.abort(error);rejectStop(error);};
  const abort=()=>stop(signal.reason??new DOMException('已取消识别','AbortError'));
  signal.addEventListener('abort',abort,{once:true});
  const timer=setTimeout(()=>stop(new Error('场景视觉请求超时，模型未在 6 分钟内完成。请重试或切换服务商。')),timeoutMs);
  try{return await Promise.race([run(controller.signal),stopped]);}
  finally{clearTimeout(timer);signal.removeEventListener('abort',abort);}
}
