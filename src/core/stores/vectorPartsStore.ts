/** 本地安装任务跨设置开关保留；只有 install 动作会请求下载。 */
import { create } from 'zustand';
import { pushError, useUi } from './uiStore';
import { useSettings } from './settingsStore';
import { errMsg, uid } from '../utils';
import { partDetectionStatus, partsHost, type PartsHost, type VectorPartsProgress, type VectorPartsStatus } from '../vectorRebuild/structured/partDetection';

type State = {
  status: VectorPartsStatus; taskId?: string; progress?: VectorPartsProgress; error?: string;
  canceling: boolean; busy: boolean; focusRequested: boolean;
  refresh: ()=>Promise<void>; install: (source:'official'|'mirror')=>Promise<void>; cancel: ()=>Promise<void>; uninstall: ()=>Promise<void>;
};
/** 单独工厂便于用假宿主验证状态机；生产仅创建一个共享 store。 */
export function createVectorPartsStore(host: PartsHost = partsHost) {
  return create<State>((set,get)=>({
    status:{state:'notInstalled'}, canceling:false,busy:false,focusRequested:false,
    refresh:async()=>{try {const status=await partDetectionStatus(host); if (!get().taskId && !get().busy) set({status});}catch(e){set({error:errMsg(e)});pushError('部件识别状态',errMsg(e));}},
    install:async(source)=>{
      if (!host.desktop || get().busy || get().taskId) return;
      const taskId=`parts_install_${uid(16)}`;let unlisten:(()=>void)|undefined;
      set({taskId,busy:true,canceling:false,error:undefined,progress:undefined,status:{...get().status,state:'installing'}});
      try {
        unlisten=await host.listen('vector-parts-progress',event=>{if(event.payload.taskId===taskId && get().taskId===taskId)set({progress:event.payload});});
        if (get().canceling) { set({status:await partDetectionStatus(host)}); return; }
        const status=await host.invoke<VectorPartsStatus>('vector_parts_install',{taskId,source,directAll:useSettings.getState().settings.network.directAll});
        set({status});
      } catch(e) {
        if (!get().canceling) {set({error:errMsg(e)});pushError('部件识别安装',errMsg(e));}
        try {set({status:await partDetectionStatus(host)});}catch {set({status:{state:'notInstalled'}});}
      } finally {unlisten?.();set({taskId:undefined,busy:false,canceling:false,progress:undefined});}
    },
    cancel:async()=>{const taskId=get().taskId;if(!taskId)return;set({canceling:true});try{await host.invoke('vector_parts_cancel',{taskId});}catch(e){set({error:errMsg(e),canceling:false});pushError('部件识别取消',errMsg(e));}},
    uninstall:async()=>{
      if(!host.desktop||get().busy||get().taskId)return;set({busy:true,error:undefined});
      try{set({status:await host.invoke<VectorPartsStatus>('vector_parts_uninstall')});}
      catch(e){set({error:errMsg(e)});pushError('部件识别卸载',errMsg(e));}
      finally{set({busy:false});}
    },
  }));
}
export const useVectorParts = createVectorPartsStore();
export function openVectorPartsSettings() { useVectorParts.setState({focusRequested:true}); useUi.getState().openSettings('models'); }
