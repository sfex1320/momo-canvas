/** 在有界画布上采样 Alpha 小于阈值的像素；默认保留旧语义，生成诊断用 250 排除近不透明像素。 */
export function imageAlpha(src: string, threshold = 255): Promise<{ hasAlpha: boolean; transparentFraction: number } | null> {
  if (typeof document === "undefined" || typeof Image === "undefined") return Promise.resolve(null);
  return new Promise(resolve => {
    const img = new Image();
    const finish = (result: { hasAlpha: boolean; transparentFraction: number } | null) => {
      clearTimeout(timer);
      img.onload = img.onerror = null;
      resolve(result);
    };
    const timer = setTimeout(() => finish(null), 8000);
    img.onerror = () => finish(null);
    img.onload = () => {
      try {
        if (!img.naturalWidth || !img.naturalHeight) return finish(null);
        const scale = Math.min(1, 512 / Math.max(img.naturalWidth, img.naturalHeight));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) return finish(null);
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        let transparent = 0;
        for (let i = 3; i < pixels.length; i += 4) if (pixels[i] < threshold) transparent++;
        finish({ hasAlpha: transparent > 0, transparentFraction: transparent / (pixels.length / 4) });
      } catch { finish(null); }
    };
    if (/^https?:/i.test(src)) img.crossOrigin = "anonymous";
    img.src = src;
  });
}
