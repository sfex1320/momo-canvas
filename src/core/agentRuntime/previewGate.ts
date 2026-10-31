/** 只管理当前组件的一次预览资格，不保存业务状态，不授予采用/生成权限。 */
export function createAgentPreviewGate<T>(){
 let epoch=0,controller:AbortController|undefined,selected:T|undefined;
 const invalidate=()=>{epoch++;controller?.abort();controller=undefined;selected=undefined;};
 return {invalidate,begin(){invalidate();const mine=epoch,c=new AbortController();controller=c;let published=false;const current=()=>epoch===mine&&controller===c&&!c.signal.aborted;return {signal:c.signal,current,cancel:()=>{if(current())invalidate()},publish(value:T){if(!current()||published)return false;published=true;selected=value;return true;}};},take(value:T){if(value!==selected||!controller||controller.signal.aborted)return undefined;const result=selected;invalidate();return result;}};
}
