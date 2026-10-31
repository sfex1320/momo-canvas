import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { useAssets } from '../stores/assetStore';
import { useBoard } from '../stores/boardStore';
import { assetUrl } from '../services/assetFiles';
import { isTauri } from '../utils';
import { toast } from '../stores/uiStore';
import { isPsAsset, type PsAssetEntry, type PsBridgeInfo } from './protocol';
import { readPhotoshopLinks, savePhotoshopLinks } from './versionLinks';
import { startPhotoshopModelWorker,stopPhotoshopModelWorker } from './modelTasks';

let startFlight:Promise<PsBridgeInfo|undefined>|undefined;
let unlisten:UnlistenFn|undefined;
let syncFlight:Promise<void>=Promise.resolve();
/** 插件明确发送的素材只落入既有资产库；画布落点由独立明确操作决定。 */
export function syncPhotoshopAssets():Promise<void>{
  const run=syncFlight.then(async()=>{
    await useAssets.getState().init();
    const entries=await invoke<PsAssetEntry[]>('photoshop_bridge_assets');
    const links=await readPhotoshopLinks();
    for(const entry of entries){
      if(!isPsAsset(entry.asset))throw Error('Photoshop 素材元数据无效');
      if(entry.asset.channels==='alpha')continue; // 蒙版是来源/候选附件，不作为普通图片自动落库。
      const old=links.find(l=>l.bridgeAssetId===entry.asset.assetId);
      if(old)continue; // 用户移除的资产不因后台恢复自动重导。
      const existing=useAssets.getState().items.find(a=>a.contentHash===entry.asset.sha256&&!a.deletedAt);
      let item=existing;
      if(!item){
        const bytes=new Uint8Array(await invoke<number[]>('photoshop_bridge_read_asset',{assetId:entry.asset.assetId}));
        const blob=URL.createObjectURL(new Blob([bytes],{type:entry.asset.mime}));
        try{item=await useAssets.getState().collect({src:blob,kind:'image',name:'Photoshop 发送素材',contentHash:entry.asset.sha256})??undefined;}finally{URL.revokeObjectURL(blob);}
        if(!item)throw Error('Photoshop 素材收录失败；原桥文件保留');
      }
      links.push({bridgeAssetId:entry.asset.assetId,momoAssetId:item.id,sourceDigest:entry.asset.sha256,owner:entry.owner});
      await savePhotoshopLinks(links);
    }
  });
  syncFlight=run.catch(()=>{});return run;
}
export function startPhotoshopBridge():Promise<PsBridgeInfo|undefined>{
  if(!isTauri)return Promise.resolve(undefined);
  return startFlight??=(async()=>{
    unlisten=await listen('photoshop-bridge-asset',()=>{void syncPhotoshopAssets().catch(()=>toast('Photoshop 素材未能导入，请检查桥连接','err'));});
    try{const info=await invoke<PsBridgeInfo>('photoshop_bridge_start');await syncPhotoshopAssets();startPhotoshopModelWorker(importPhotoshopAssetToCanvas);return info;}
    catch(error){unlisten?.();unlisten=undefined;startFlight=undefined;throw error;}
  })();
}
export async function stopPhotoshopBridge(){unlisten?.();unlisten=undefined;startFlight=undefined;if(isTauri){await stopPhotoshopModelWorker();await invoke('photoshop_bridge_stop');}}
/** 由明确「发送到当前画布」操作调用；切画布保护在最后 await 后同步核验。 */
export async function importPhotoshopAssetToCanvas(bridgeAssetId:string,boardId:string,position:{x:number;y:number}){
  await syncPhotoshopAssets();const links=await readPhotoshopLinks();const link=links.find(l=>l.bridgeAssetId===bridgeAssetId);
  if(!link)throw Error('Photoshop 素材尚未收录');
  const board=useBoard.getState();if(board.activeId!==boardId||!board.boards[boardId])throw Error('目标画布已改变');
  const previous=board.nodes.find(n=>n.id===link.nodeId);
  if(previous&&link.boardId===boardId)return previous.id;
  const asset=useAssets.getState().items.find(a=>a.id===link.momoAssetId&&!a.deletedAt);if(!asset)throw Error('桥关联素材已移除，请恢复资产');
  const nodeId=board.addNode('image',position,{src:assetUrl(asset.path),status:'done',name:'Photoshop 素材'});
  link.boardId=boardId;link.nodeId=nodeId;await savePhotoshopLinks(links);return nodeId;
}
