import { CHAR_DELIVERABLES } from "./charPresets.ts";

/** 预览只读取对应节点的媒体输出，不能把文本节点的 result 当图片。 */
export type NodePreviewMedia = {
  src: string;
  kind: "image" | "video";
  images?: string[];
  compareUpstream?: boolean;
};

const source = (value: unknown): string | undefined =>
  typeof value === "string" && value.trim() ? value : undefined;
const imageList = (value: unknown): string[] => Array.isArray(value)
  ? value.filter((item): item is string => !!source(item)) : [];

export function nodePreviewMedia(node: { type?: string; data: unknown }): NodePreviewMedia | null {
  if (!node.data || typeof node.data !== "object") return null;
  const d = node.data as Record<string, unknown>;
  const single = (value: unknown, kind: "image" | "video" = "image"): NodePreviewMedia | null => {
    const src = source(value);
    return src ? { src, kind } : null;
  };
  const results = (value: unknown = d.results, kind: "image" | "video" = "image"): NodePreviewMedia | null => {
    const images = imageList(value);
    // 旧数据 picked 越界或首项损坏时，仍允许查看实际保留的结果。
    const picked = Number.isInteger(d.picked) ? Number(d.picked) : 0;
    return single(Array.isArray(value) ? source(value[picked]) ?? images[0] : undefined, kind);
  };
  switch (node.type) {
    case "image": return single(d.src);
    case "video": return single(d.src, "video");
    case "videoGen":
    case "videoDub":
    case "videoEnhance": return single(d.resultUrl, "video");
    case "imageGen":
    case "imageEdit": return results() ?? single(d.result);
    case "comfy": return results() ?? results(d.videoResults, "video");
    case "relight":
    case "multiAngle": {
      const media = results();
      return media ? { ...media, compareUpstream: true } : null;
    }
    case "sceneComposite":
    case "enhanceLocal": return single(d.result);
    case "vectorize": return source(d.svg)
      ? single(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(String(d.svg))}`) : null;
    case "director": return single(d.outputUrl, "video") ?? single(d.cover);
    case "ecomImage": {
      if (source(d.result)) return single(d.result);
      const images = Array.isArray(d.slides)
        ? imageList(d.slides.map(slide => slide && typeof slide === "object" ? slide.img : undefined)) : [];
      return images.length ? { src: images[0], kind: "image", images } : null;
    }
    case "storyboard": {
      const images = Array.isArray(d.shots) ? imageList(d.shots.map(shot => shot?.img)) : [];
      return images.length ? { src: images[0], kind: "image", images } : null;
    }
    case "charCard": {
      const selected = Array.isArray(d.deliverables) ? d.deliverables : [];
      const resultMap = d.results && typeof d.results === "object" ? d.results as Record<string, unknown> : {};
      // 与角色卡显示顺序一致；取消勾选的产物不混入预览。
      const images = CHAR_DELIVERABLES.filter(item => selected.includes(item.value))
        .flatMap(item => imageList(resultMap[item.value]));
      return images.length ? { src: images[0], kind: "image", images } : null;
    }
    default: return null;
  }
}
