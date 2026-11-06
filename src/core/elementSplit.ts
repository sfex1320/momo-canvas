import {trackRunCommand} from './runControl';
import { useBoard } from "./stores/boardStore";
import { toast } from "./stores/uiStore";
import { loadImg } from "./maskCanvas";
import { composePositionedLayers, type ExportLayer } from "./layering";
import { layerOutputSize } from "./layerGeometry";
import { stackLayers } from "./stitchCanvas";
import { nodeMainImage } from "./nodeEdit";
import type { ElementRole, GroupData, ImageData } from "./types";

export type ElementItem = {
  /** 用户核对的原像素透明裁片；边界框改变后失效。 */
  cutout?: string;
  id: string;
  /** 元素外观描述（识别时要求描述性——它同时是重绘档的提示词） */
  name: string;
  role: ElementRole;
  /** 归一化 x/y/w/h */
  box: [number, number, number, number];
  /** role=text 时：图上文字的原文（改字弹卡展示） */
  text?: string;
};

export const ELEMENT_ROLE_LABEL: Record<ElementRole, string> = {
  text: "文字",
  subject: "主体",
  logo: "Logo",
  decoration: "装饰",
};

/** 图层组合成（组头「合成图层」按钮）：成员带 elemMeta.box 时按原图位置拼回（画布=背景层尺寸，数组序=层序）；
 *  老图层组没有 box 则回退 y 序居中堆叠。产物放组右侧 */
export async function composeLayerGroup(groupId: string): Promise<void> {
  return trackRunCommand('合成图层',{nodeId:groupId,boardId:useBoard.getState().activeId},async()=>{
  const s = useBoard.getState();
  const group = s.nodes.find((n) => n.id === groupId);
  if (!group) return;
  // 数组序 = 创建序 = 层序（背景最先创建 = 最底层；原位模式下 y 序不再可靠）
  const members = s.nodes.filter((n) => n.parentId === groupId);
  const srcs = members.map((n) => nodeMainImage(n)).filter((v): v is string => !!v);
  if (srcs.length < 2) {
    toast("图层组里至少需要 2 张图才能合成", "err");
    return;
  }
  const gx = group.position.x + (group.measured?.width ?? 640) + 160;
  try {
    const result = await layerGroupForExport(groupId);
    if (!result || useBoard.getState().activeId !== s.activeId) return;
    useBoard.getState().addNode("image", { x: gx, y: group.position.y }, { src: result.composite, name: "海报合成", status: "done" });
    toast(`已合成 ${result.layers.length} 层 · ${result.width}×${result.height}px`, "ok");
  } catch (e) {
    throw e;
  }

  }).catch(()=>{});
}

/** 图层组导出准备：成员按层序读成图层数组（box 供 PSD 原位放置）+ 本地合成预览（PSD 需要 composite 底图） */
export async function layerGroupForExport(
  groupId: string,
  ): Promise<{ layers: ExportLayer[]; composite: string; width: number; height: number; posterJob?:import('./types').PosterJob; posterRenderer?:import('./poster/export').PosterRenderer } | null> {
    const s = useBoard.getState();
    const partsJob=s.nodes.map(n=>(n.data as ImageData).quickElementJob).find(j=>j?.assembly?.groupId===groupId);
    if(partsJob){
      const {partsAssemblyExportable,partsExportData}=await import('./partsAssembly');
      if(partsAssemblyExportable(partsJob)){const data=await partsExportData(partsJob);if(partsAssemblyExportable(partsJob))return data;}
      toast('画布成员已改动，按画布内容导出，文字为位图');
    }
    const posterJob=(s.nodes.find(n=>n.id===groupId)?.data as GroupData|undefined)?.posterJob;
    if(posterJob){
      const {verifyAdoptedPoster}=await import('./poster/adopted');
      verifyAdoptedPoster(posterJob,groupId,s.nodes);
      const {posterFonts}=await import('./services/posterLocal');
      const {fontRenderer}=await import('./poster/textLayout');
      const {renderPosterComposite}=await import('./poster/export');
      const posterRenderer=fontRenderer(await posterFonts());
      const canvas=await renderPosterComposite(posterJob,posterRenderer);
      return {layers:[...posterJob.layers].filter(l=>l.visible).sort((a,b)=>a.zIndex-b.zIndex).map(l=>({name:l.name,src:l.src,box:l.box})),composite:canvas.toDataURL('image/png'),...posterJob.outputSize,posterJob,posterRenderer};
    }
  const members = s.nodes.filter((n) => n.parentId === groupId);
  type LayerEntry = { name: string; src: string; box?: [number, number, number, number] };
  const layers = members
    .map((n): LayerEntry | null => {
      const src = nodeMainImage(n);
      const name = String((n.data as Record<string, unknown>).name ?? "图层");
      const box = (n.data as ImageData).elemMeta?.box;
      return src ? { name, src, box } : null;
    })
    .filter((v): v is LayerEntry => !!v);
  if (!layers.length) return null;
  if (layers.every(l => l.box)) {
    const bg = await loadImg(layers[0].src);
    const group = s.nodes.find(n => n.id === groupId);
    const data = group?.data as GroupData | undefined;
    const size = layerOutputSize(data?.layerCanvasSize?.width ?? bg.naturalWidth, data?.layerCanvasSize?.height ?? bg.naturalHeight, data?.layerOutputScale);
    const composite = await composePositionedLayers(layers, size.width, size.height);
    return { layers, composite, ...size };
  }
  const out = await stackLayers(layers.map((l) => l.src));
  // 旧图层组按 stackLayers 的居中适配规则补位置，使 PSD 与旧预览一致。
  const positioned = [];
  for (const layer of layers) {
    const img = await loadImg(layer.src);
    const fit = Math.min(out.w / img.naturalWidth, out.h / img.naturalHeight, 1);
    const rawW = img.naturalWidth * fit, rawH = img.naturalHeight * fit;
    const w = Math.round(rawW), h = Math.round(rawH);
    positioned.push({ ...layer, box: [Math.round((out.w - rawW) / 2) / out.w, Math.round((out.h - rawH) / 2) / out.h, w / out.w, h / out.h] as [number, number, number, number] });
  }
  return { layers: positioned, composite: out.dataUrl, width: out.w, height: out.h };
}
