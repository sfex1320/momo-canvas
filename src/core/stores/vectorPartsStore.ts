/** 本地安装任务跨设置开关保留；只有 install 动作会请求下载。 */
import { create } from 'zustand';
import { pushError, useUi } from './uiStore';
import { useSettings } from './settingsStore';
import { errMsg, uid } from '../utils';
import {beginTask,endTask,updateTask} from '../runControl';
import { invalidatePartDetectionStatus, partDetectionStatus, partsHost, type PartsHost, type VectorPartsProgress, type VectorPartsStatus } from '../vectorRebuild/structured/partDetection';

type State = {
  status: VectorPartsStatus; taskId?: string; progress?: VectorPartsProgress; error?: string;
  canceling: boolean; busy: boolean; verifying: boolean; focusRequested: boolean;
  refresh: (force?:boolean)=>Promise<void>; verify: ()=>Promise<void>; install: (source:'official'|'mirror')=>Promise<void>; cancel: ()=>Promise<void>; uninstall: ()=>Promise<void>;
};
/** 单独工厂便于用假宿主验证状态机；生产仅创建一个共享 store。 */
export function createVectorPartsStore(host: PartsHost = partsHost) {
  let refreshing: Promise<void> | undefined;
  let revision = 0;
  return create<State>((set,get)=>({
    status:{state:'checking'}, canceling:false,busy:false,verifying:false,focusRequested:false,
    refresh:(force=false)=>{
      if (get().taskId || get().busy) return Promise.resolve();
      if (refreshing) return refreshing;
      const current = revision;
      set({status:{...get().status,state:'checking'},error:undefined});
      refreshing=(async()=>{try {
        const status=await partDetectionStatus(host,force);
        if (current===revision && !get().taskId && !get().busy) set({status});
      }catch(e){if(current===revision){set({error:errMsg(e)});pushError('部件识别状态',errMsg(e));}}})();
      return refreshing.finally(()=>{refreshing=undefined;});
    },
    verify:async()=>{
      if (!host.desktop || get().busy || get().taskId) return;
      revision++; invalidatePartDetectionStatus(host);
      const taskId=`parts_verify_${uid(16)}`;let unlisten:(()=>void)|undefined;
      const signal=beginTask(taskId,'部件模型校验',{scope:'global',editView:'vectorParts',reopen:openVectorPartsSettings}),stop=()=>{void get().cancel();};signal.addEventListener('abort',stop,{once:true});
      const previousStatus=get().status;
      set({taskId,busy:true,verifying:true,canceling:false,error:undefined,progress:undefined,status:{...get().status,state:'checking'}});
      try {
        unlisten=await host.listen('vector-parts-progress',event=>{if(event.payload.taskId===taskId && get().taskId===taskId){set({progress:event.payload});updateTask(taskId,{progress:event.payload.stage},signal);}});
        if (!get().canceling) set({status:await host.invoke<VectorPartsStatus>('vector_parts_status',{full:true,taskId})});
      } catch(e) {
        if (!get().canceling) {set({error:errMsg(e)});pushError('部件识别完整校验',errMsg(e));}
      } finally {
        invalidatePartDetectionStatus(host);
        // 取消只停止本次校验，不立即启动可能包含旧清单迁移的第二次检查。
        if (get().status.state==='checking') set({status:previousStatus});
        unlisten?.();signal.removeEventListener('abort',stop);endTask(taskId,signal,{error:get().error,cancelled:get().canceling});set({taskId:undefined,busy:false,verifying:false,canceling:false,progress:undefined});
      }
    },
    install:async(source)=>{
      if (!host.desktop || get().busy || get().taskId) return;
      revision++; invalidatePartDetectionStatus(host);
      const taskId=`parts_install_${uid(16)}`;let unlisten:(()=>void)|undefined;
      const signal=beginTask(taskId,'部件模型安装',{scope:'global',editView:'vectorParts',reopen:openVectorPartsSettings}),stop=()=>{void get().cancel();};signal.addEventListener('abort',stop,{once:true});
      set({taskId,busy:true,canceling:false,error:undefined,progress:undefined,status:{...get().status,state:'installing'}});
      try {
        unlisten=await host.listen('vector-parts-progress',event=>{if(event.payload.taskId===taskId && get().taskId===taskId){set({progress:event.payload});updateTask(taskId,{progress:event.payload.stage,percent:event.payload.total?Math.round(100*event.payload.received/event.payload.total):undefined},signal);}});
        if (get().canceling) { set({status:await partDetectionStatus(host)}); return; }
        const status=await host.invoke<VectorPartsStatus>('vector_parts_install',{taskId,source,directAll:useSettings.getState().settings.network.directAll});
        set({status});
      } catch(e) {
        if (!get().canceling) {set({error:errMsg(e)});pushError('部件识别安装',errMsg(e));}
        try {set({status:await partDetectionStatus(host)});}catch {set({status:{state:'checking'}});}
      } finally {unlisten?.();signal.removeEventListener('abort',stop);endTask(taskId,signal,{error:get().error,cancelled:get().canceling});set({taskId:undefined,busy:false,canceling:false,progress:undefined});}
    },
    cancel:async()=>{const taskId=get().taskId;if(!taskId)return;set({canceling:true});try{await host.invoke('vector_parts_cancel',{taskId});}catch(e){set({error:errMsg(e),canceling:false});pushError('部件识别取消',errMsg(e));}},
    uninstall:async()=>{
      if(!host.desktop||get().busy||get().taskId)return;revision++;invalidatePartDetectionStatus(host);set({busy:true,error:undefined});
      try{set({status:await host.invoke<VectorPartsStatus>('vector_parts_uninstall')});}
      catch(e){set({error:errMsg(e)});pushError('部件识别卸载',errMsg(e));}
      finally{set({busy:false});}
    },
  }));
}
export const useVectorParts = createVectorPartsStore();
// 模块随应用入口加载，后台预取只查状态，不启动安装或模型。
if (partsHost.desktop) void useVectorParts.getState().refresh();
export function openVectorPartsSettings() { useVectorParts.setState({focusRequested:true}); useUi.getState().openSettings('vectorParts'); }
