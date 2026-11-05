import { useBoard } from "../../core/stores/boardStore";
import {useBoardInputVersion} from '../../core/stores/boardSelectors';
import { useAssets } from "../../core/stores/assetStore";
import { useDesign } from "../../core/stores/designStore";
import { collectImageRefsFor, imagePromptInput } from "../../core/runner";
import { resolveModelCard } from "../../core/stores/settingsStore";
import { assetUrl } from "../../core/services/assetFiles";
import { Thumb } from "../../ui/Thumb";
import { pushError } from "../../core/stores/uiStore";
import type { ImageGenData } from "../../core/types";
import { useImageDims } from "../../core/imageInfo";
import { imageFamily } from "../../core/modelMeta";
import { IcImage, IcPlus } from "../../ui/icons";
import { ImageResultNotice } from "../../ui/ImageResultNotice";

/** 画布连线即参考来源：建议只在用户点选后转成真实素材节点与连线。 */
export function CanvasInputReview({nodeId}:{nodeId:string}){
  useBoardInputVersion(useBoard,nodeId);
  const boardId=useBoard(s=>s.activeId),assets=useAssets(s=>s.items),brands=useDesign(s=>s.brands);
  useBoard(s=>s.edges);
  const node=useBoard.getState().nodes.find(n=>n.id===nodeId),d=node?.data as ImageGenData|undefined;
  const dims=useImageDims(d?.results?.[d.picked??0]);
  if(!node||!d)return null;
  const refs=collectImageRefsFor(nodeId),prompt=imagePromptInput(nodeId),brand=brands[boardId];
  let model="尚未配置模型", isGpt=false;try{const c=resolveModelCard("image",d.modelId);model=`${c.name} · ${c.model}`;isGpt=imageFamily(c)==="gpt";}catch{ /* 空态在此显示 */ }
  const sizeLabel=d.width&&d.height?`${d.width} × ${d.height} 像素`:isGpt?"自动尺寸":d.resolution??"自动尺寸";
  const candidates=assets.filter(a=>a.kind==="image"&&!refs.some(r=>r.src===assetUrl(a.path))).filter(a=>(brand?.enabled&&brand.logoAssetIds.includes(a.id))||(a.name.length>=2&&prompt.includes(a.name))).slice(0,6);
  return <div className="canvas-input-review">
    <header className="input-review-header"><div className="input-review-heading"><IcImage size={15}/>生成输入</div><div className="input-review-model">{model}</div></header>
    <dl className="input-review-specs"><div><dt>生成设置</dt><dd>{d.count??1} 张 · {d.aspect&&d.aspect!=="auto"?d.aspect:d.width&&d.height?"自定义画幅":"自动画幅"}</dd></div><div><dt>尺寸设置</dt><dd>{sizeLabel}</dd></div>
      {dims&&<div><dt>当前结果</dt><dd>{dims.w} × {dims.h} 像素</dd></div>}
    </dl>
    <ImageResultNotice report={d.resultDiagnostics?.[d.picked ?? 0]} />
    <section className="input-review-section"><div className="input-review-heading">提示词</div><div className="input-review-prompt">{prompt||"未填写提示词"}</div>{d.lang==="en"&&<small>运行时翻译为英文。</small>}
    {d.negative&&<small className="input-review-negative">负向提示词：{d.negative}</small>}</section>
    <section className="input-review-section"><div className="input-review-heading">参考图 <span>{refs.length} 张 · 按发送顺序</span></div>{refs.length>0?<div className="input-review-refs">{refs.map((r,i)=><figure key={`${i}:${r.src}`}><Thumb src={r.src} className="input-review-thumb" alt={r.label}/><figcaption title={r.label}>图{i+1} · {r.label}</figcaption></figure>)}</div>:<small>未添加参考图</small>}</section>
    {candidates.length>0&&<section className="input-review-section"><div className="input-review-heading">建议参考<span>点击添加到画布并连接</span></div><div className="input-review-suggestions">{candidates.map(a=><button key={a.id} className="input-review-suggestion" title={a.name} onClick={()=>{try{
      const state=useBoard.getState(),node=state.nodes.find(n=>n.id===nodeId);if(!node)return;const parent=node.parentId?state.nodes.find(n=>n.id===node.parentId):undefined;
      const id=state.addNode("image",{x:node.position.x+(parent?.position.x??0)-400,y:node.position.y+(parent?.position.y??0)+refs.length*100},{src:assetUrl(a.path),name:a.name,status:"done"});
      state.onConnect({source:id,target:nodeId,sourceHandle:"out",targetHandle:"in"});
      useBoard.getState().onNodesChange(useBoard.getState().nodes.map(n=>({type:"select" as const,id:n.id,selected:n.id===nodeId})));
    }catch(e){pushError("参考图建议",String(e));}}}><IcPlus size={13}/><span>{a.name}</span></button>)}</div></section>}
  </div>;
}
