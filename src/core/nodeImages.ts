import type { AppNode } from "./types";
import { isSceneOutputFresh } from "./sceneComposite/bindings";
import { nodePreviewMedia } from "./nodePreview";

/** 所有图片入口共用当前选中的结果，源图读取 src。 */
export function nodeMainImage(node: AppNode | undefined, nodes?: AppNode[], edges?: Array<{ source: string; target: string }>): string | undefined {
  if (!node) return undefined;
  if (node.type === "sceneComposite" && !isSceneOutputFresh(node, nodes, edges)) return undefined;
  const media = nodePreviewMedia(node);
  return media?.kind === "image" ? media.src : undefined;
}

/** 画布选集送入助手：组按画布阅读顺序展开，多选父子节点不重复附图。 */
export function canvasReferenceImages(nodes: AppNode[], targets: AppNode[], edges?: Array<{ source: string; target: string }>): string[] {
  const seen = new Set<string>();
  const images: string[] = [];
  const visit = (node: AppNode) => {
    if (seen.has(node.id)) return;
    seen.add(node.id);
    if (node.type === "group") {
      nodes.filter(n => n.parentId === node.id)
        .sort((a,b) => a.position.y - b.position.y || a.position.x - b.position.x).forEach(visit);
    } else {
      const src = nodeMainImage(node, nodes, edges);
      if (src && !images.includes(src)) images.push(src);
    }
  };
  targets.forEach(visit);
  return images;
}
