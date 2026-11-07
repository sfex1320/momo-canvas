/** 效果图 → 单张平面部件总稿；抠图、SVG 描摹为明确的后续步骤。 */
import { useBoard } from "./stores/boardStore";
import { useAssets } from "./stores/assetStore";
import { resolveModelCard } from "./stores/settingsStore";
import { useUsage } from "./stores/usageStore";
import { nodeMainImage } from "./nodeEdit";
import { generateImage } from "./imageGeneration";
import { budgetGate } from "./capability/budget";
import { estimateCost } from "./pricing";
import { beginTask, endTask, acquireSlot, abortNode } from "./runControl";
import type { ModelCard } from './types';
import { gptSize, grsaiGptRoute, imageFamily, nearestAspect, normalizeGptImageSize, normalizeImageSize, BANANA_SIZES } from "./modelMeta";

export {PLANAR_SHEET_RULES} from "./planarSheetPrompt";

const running=new Set<string>();
export type PlanarSheetSizeMemory = {multiple?: number; resolution?: string; ratio?: string; aspect?: string};
export type PlanarSheetOptions = PlanarSheetSizeMemory;
export type PlanarSheetQuote = Readonly<{card: Readonly<ModelCard>; width: number; height: number; size?: string;
  aspect?: string; resolution?: string; sizeLabel: string; cost: number; needsConfirmation: boolean}>;
// 报价身份只留在会话内，不把原图和服务商凭据写到界面、节点或日志。
const quoteInputs = new WeakMap<PlanarSheetQuote, string>();

export function quotePlanarSheet(nodeId:string,prompt:string,modelId:string|undefined,width:number,height:number,options:PlanarSheetOptions={}):PlanarSheetQuote {
  if(!prompt.trim())throw Error("请填写平面总稿要求");
  const board=useBoard.getState(),node=board.nodes.find(n=>n.id===nodeId),src=nodeMainImage(node);
  if(!node||!src)throw Error("效果图已不存在");
  const card=Object.freeze({...grsaiGptRoute(resolveModelCard("image",modelId))}),family=imageFamily(card),cost=estimateCost(card.model,{images:1});
  const gate=budgetGate(cost,"生成平面总稿",{billing:card.protocol==="codex"?"subscription":undefined});if(gate.block)throw Error(gate.block);
  if(![width,height].every(v=>Number.isInteger(v)&&v>0))throw Error("生成尺寸的宽高必须为正整数");
  let w=width,h=height,size:string|undefined,aspect:string|undefined,resolution:string|undefined;
  if(family==='gpt')({w,h}=options.multiple ? normalizeImageSize(width,height,{multiple:options.multiple,family}) : normalizeGptImageSize(width,height));
  else if(![width,height].every(v=>v>=256&&v<=4096)||width*height>(family==='banana'?4096*4096:16_000_000))throw Error("生成尺寸为 256–4096 像素，总量不超过 1600 万像素");
  if(family==='banana'){
    aspect=options.aspect??nearestAspect(width/height);resolution=options.resolution??'2K';
    if(!BANANA_SIZES.includes(resolution))throw Error('请选择 1K、2K 或 4K 档位');
    // OpenAI 兼容 Banana 与适配器使用同一换算；原生 Gemini 只声明比例和档位。
    if(card.protocol==='openai'){
      const dims=gptSize(aspect==='auto'?`${width}:${height}`:aspect,resolution);
      if(!dims)throw Error('当前通道不支持这个比例，请调整宽高');
      ({w,h}=options.multiple ? normalizeImageSize(dims.w,dims.h,{multiple:options.multiple,family:'gpt'}) : dims);size=`${w}x${h}`;
    }
  }else size=`${w}x${h}`;
  const quote:PlanarSheetQuote=Object.freeze({card,width:w,height:h,size,aspect,resolution,
    sizeLabel:size?`${w}×${h}`:`${aspect==='auto'?'自动比例':aspect} · ${resolution}`,cost,needsConfirmation:card.protocol!=='codex'});
  quoteInputs.set(quote,JSON.stringify([board.activeId,nodeId,src,prompt,modelId,width,height,options.aspect,options.resolution,options.multiple,options.ratio,card,cost]));
  return quote;
}

/** 只消费本会话按相同输入产生的报价；由面板承担付费确认。 */
export async function generatePlanarSheet(nodeId:string,prompt:string,modelId:string|undefined,width:number,height:number,approvedQuote:PlanarSheetQuote,ownerId=nodeId,options:PlanarSheetOptions={}):Promise<string|null>{
  if(running.has(nodeId))throw Error("这张效果图正在生成平面总稿");
  const quote=quotePlanarSheet(nodeId,prompt,modelId,width,height,options);
  if(!approvedQuote||!quoteInputs.has(approvedQuote)||quoteInputs.get(approvedQuote)!==quoteInputs.get(quote))throw Error('参数或原图已变化，请重新获取报价并确认生成');
  quoteInputs.delete(approvedQuote);
  const board=useBoard.getState(),node=board.nodes.find(n=>n.id===nodeId)!,src=nodeMainImage(node)!;
  const origin=board.activeId,card=quote.card;
  running.add(nodeId);
  const taskId=`planar-sheet:${nodeId}`,signal=beginTask(taskId,"生成平面总稿",{nodeId:ownerId,boardId:origin,editor:"quick"});
  const current=()=>{const s=useBoard.getState(),n=(s.activeId===origin?s.nodes:s.boards[origin]?.nodes)?.find(n=>n.id===nodeId);return n&&nodeMainImage(n)===src;};
  const unsubscribe=useBoard.subscribe(()=>{if(!current())abortNode(taskId);});
  let failure:string|undefined;
  try{
    signal.throwIfAborted();
    if(!current())throw Error("源图已变化");
    const release=await acquireSlot(signal),start=Date.now();let billed=false;
    try{
      let sentWidth=quote.width,sentHeight=quote.height;
      const results=await generateImage(card,{prompt,refImages:[src],n:1,signal,size:quote.size,aspect:quote.aspect,resolution:quote.resolution,
        onRequestSpec:spec=>{const dims=spec.requestedSize?.match(/^(\d+)x(\d+)$/);if(dims){sentWidth=+dims[1];sentHeight=+dims[2];}}});
      if(!results[0])throw Error("模型没有返回平面总稿");
      useUsage.getState().record(card,{ok:true,images:results.length,durMs:Date.now()-start});billed=true;
      const asset=await useAssets.getState().collect({src:results[0],kind:"image",name:"平面部件总稿",prompt,model:card.model});
      if(!asset)throw Error("平面总稿未能保存到资产库");
      signal.throwIfAborted();if(!current())return null;
      const parent=node.parentId?board.nodes.find(n=>n.id===node.parentId):undefined;
      const id=useBoard.getState().addNode("image",{x:node.position.x+(parent?.position.x??0)+(node.measured?.width??320)+100,y:node.position.y+(parent?.position.y??0)},
        {src:results[0],name:"平面部件总稿",status:"done",planarSheet:{sourceNodeId:nodeId,prompt,modelId,width:sentWidth,height:sentHeight,...{multiple:options.multiple,resolution:options.resolution,ratio:options.ratio,aspect:options.aspect}}},origin);
      useBoard.getState().repairPlanarSheetLinks(origin);
      return id;
    }catch(e){if(!billed)useUsage.getState().record(card,{ok:false,durMs:Date.now()-start});throw e;}finally{release();}
  }catch(error){failure=error instanceof Error?error.message:String(error);throw error;}
  finally{unsubscribe();endTask(taskId,signal,{error:failure});running.delete(nodeId);}
}
