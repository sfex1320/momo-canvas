/** 静态图片入库入口：不加载 Agent 计划、运行账本和工具注册。 */
import {useBoard} from '../stores/boardStore';
import type {AppNode,AssetItem} from '../types';
import {semanticSignature} from '../canvasTask/plan';
import {useAssets,confirmCollectedAssetPersisted,type CollectInput,type AssetCollectGuard} from '../stores/assetStore';
import {uid} from '../utils';

// BEGIN_STATIC_ASSET_REGISTRATION
export const AGENT_CANVAS_ASSET_REGISTRATION_SCHEMA={type:'object',additionalProperties:false,required:['schemaVersion','operation','requestId','boardId','nodeId','inputRevision','sourceSignature'],properties:{schemaVersion:{const:1},operation:{const:'registerAsset'},requestId:{type:'string',minLength:1,maxLength:128},boardId:{type:'string',minLength:1,maxLength:128},nodeId:{type:'string',minLength:1,maxLength:256},inputRevision:{type:'integer',minimum:0},sourceSignature:{type:'string',minLength:1,maxLength:256}}} as const;
type AssetRegistrationRequest={schemaVersion:1;operation:'registerAsset';requestId:string;boardId:string;nodeId:string;inputRevision:number;sourceSignature:string};
/** 仅登记用户明确点击的原静态图片；复用原图库，不创建生成记录或新执行权限。 */
export function createAgentCanvasAssetCommands(p:{getBoard:()=>{loaded?:boolean;activeId:string;nodes:AppNode[];edges:{source:string;target:string}[]};getAssets:()=>{loaded:boolean;items:AssetItem[];trash?:AssetItem[]};collect:(input:CollectInput,guard:AssetCollectGuard)=>Promise<AssetItem|null>;confirmPersisted?:(item:AssetItem,guard:AssetCollectGuard)=>Promise<void>}){
 const requests=new Map<string,{payload:string;failed:boolean;promise:Promise<AssetItem>}>();
 function validate(value:unknown):AssetRegistrationRequest{
  if(!value||typeof value!=='object'||Array.isArray(value)||![Object.prototype,null].includes(Object.getPrototypeOf(value)))throw Error('图库登记命令须为普通结构对象');const v=value as Record<string,unknown>;
  if(Object.keys(v).some(k=>!Object.prototype.hasOwnProperty.call(AGENT_CANVAS_ASSET_REGISTRATION_SCHEMA.properties,k))||v.schemaVersion!==1||v.operation!=='registerAsset'||!Number.isSafeInteger(v.inputRevision)||Number(v.inputRevision)<0)throw Error('图库登记命令字段或输入版本无效');
  for(const k of ['requestId','boardId','nodeId']){const s=v[k];if(typeof s!=='string'||!(/^[A-Za-z0-9_-]+$/u.test(s))||s.length>(k==='nodeId'?256:128)||['__proto__','prototype','constructor'].includes(s))throw Error('图库登记请求或节点标识无效');}
  if(typeof v.sourceSignature!=='string'||!v.sourceSignature||v.sourceSignature.length>256||/[\u0000-\u001f]/u.test(v.sourceSignature))throw Error('图库登记来源快照无效');return structuredClone(v) as AssetRegistrationRequest;
 }
 const registeredMedia = (asset: AssetItem) => asset.kind === 'image' || (asset.kind === 'vector' && asset.mime === 'image/svg+xml');
 function current(q:AssetRegistrationRequest){const b=p.getBoard(),n=b.nodes.find(n=>n.id===q.nodeId);if(b.loaded===false||b.activeId!==q.boardId||!n||n.type!=='image'||n.data.status==='running'||typeof n.data.src!=='string'||!n.data.src.trim()||(n.data.rev??0)!==q.inputRevision||semanticSignature(n,b.edges)!==q.sourceSignature)throw Error('原图片、输入版本或当前画布已变化，请重新点击保存');return n;}
 return {
  prepare(nodeId:string,requestId:string):AssetRegistrationRequest{const b=p.getBoard(),n=b.nodes.find(n=>n.id===nodeId);if(!n)throw Error('原图片节点不存在');const q=validate({schemaVersion:1,operation:'registerAsset',requestId,boardId:b.activeId,nodeId,inputRevision:n.data.rev??0,sourceSignature:semanticSignature(n,b.edges)});current(q);return q;},
  async apply(value:unknown,signal?:AbortSignal):Promise<AssetItem>{const q=validate(value),payload=JSON.stringify([q.schemaVersion,q.operation,q.boardId,q.nodeId,q.inputRevision,q.sourceSignature]),prior=requests.get(q.requestId);
   if(prior){if(prior.payload!==payload)throw Error('同一requestId不能登记不同的图片请求');if(prior.failed)throw Error('此登记请求已失败或取消，请重新点击产生新请求');signal?.throwIfAborted();current(q);const item=await prior.promise;signal?.throwIfAborted();current(q);if(!p.getAssets().items.some(a=>a.id===item.id&&a.path===item.path&&a.nodeId===q.nodeId&&a.boardId===q.boardId&&!a.deletedAt))throw Error('原登记资产已变化，请重新核对');if(!p.confirmPersisted)throw Error('重复登记缺真实落盘确认端口');await p.confirmPersisted(item,{assetId:item.id,assertCurrent:()=>{signal?.throwIfAborted();current(q);}});signal?.throwIfAborted();current(q);return structuredClone(item);}
   const entry={payload,failed:false,promise:undefined as unknown as Promise<AssetItem>};
   entry.promise=(async()=>{try{let src:string|undefined;const check=()=>{signal?.throwIfAborted();const n=current(q);if(!p.getAssets().loaded||src!==undefined&&n.data.src!==src)throw Error('原图库未就绪或图片来源已变化');return n;};const n=check();src=n.data.src as string;
    // 稳定键写原AssetItem.id，不新建收录账本；这里的摘要是请求键，不是文件SHA证明。
    const digest=async(text:string)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text)))).map(n=>n.toString(16).padStart(2,'0')).join('').slice(0,32);
    const prefix='canvasreg_'+await digest(q.requestId)+'_';check();const assetId=prefix+await digest(payload+'\n'+src);check();
    const assets=p.getAssets(),existing=[...assets.items,...(assets.trash??[])].find(a=>a.id.startsWith(prefix));if(existing){if(existing.id!==assetId||!registeredMedia(existing)||existing.boardId!==q.boardId||existing.nodeId!==q.nodeId)throw Error('同一requestId已有不同的图片请求');if(existing.deletedAt||(assets.trash??[]).some(a=>a.id===existing.id))throw Error('原登记资产已移入回收站，旧请求不会重新收录');if(!existing.path)throw Error('原登记资产已变化，请重新核对');if(!p.confirmPersisted)throw Error('重复登记缺真实落盘确认端口');await p.confirmPersisted(existing,{assetId,assertCurrent:()=>{check();}});check();return structuredClone(existing);}
    const item=await p.collect({src,kind:'image',name:String(n.data.name??''),boardId:q.boardId,nodeId:q.nodeId},{assetId,assertCurrent:()=>{check();}});check();if(!item||!registeredMedia(item)||item.boardId!==q.boardId||item.nodeId!==q.nodeId||!item.path)throw Error('原图片图库保存未完成');return structuredClone(item);
   }catch(e){entry.failed=true;throw e;}})();requests.set(q.requestId,entry);return structuredClone(await entry.promise);
  }
 };
}
// END_STATIC_ASSET_REGISTRATION
const assetCommands=createAgentCanvasAssetCommands({getBoard:()=>useBoard.getState(),getAssets:()=>useAssets.getState(),collect:(input,guard)=>useAssets.getState().collect(input,guard),confirmPersisted:confirmCollectedAssetPersisted});
export const prepareAgentCanvasAssetRegistration=(nodeId:string)=>assetCommands.prepare(nodeId,uid());
export const registerAgentCanvasAsset=assetCommands.apply;
