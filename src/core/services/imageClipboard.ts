/** 系统图片剪贴板：始终交付原图 PNG 二进制，不写路径、URL 或文本。 */
import { assetToBlob, fetchBytes, localAssetPath } from "./assetFiles";
import { isTauri } from "../utils";

/** 读取图片原始字节；桌面的远程图走既有 HTTP 适配层，避免 WebView 跨域限制。 */
export async function imageSourceBlob(src: string, mime?: string): Promise<Blob> {
  if (!src.trim()) throw new Error("图片地址为空");
  try {
    const local = localAssetPath(src);
    if (isTauri && !local && /^https?:/i.test(src)) {
      const { bytes, mime: detected } = await fetchBytes(src);
      return new Blob([new Uint8Array(bytes)], { type: mime || detected });
    }
    return await assetToBlob(local ?? src, mime);
  } catch {
    throw new Error("图片读取失败");
  }
}

function isPng(bytes: Uint8Array): boolean {
  const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  return signature.every((byte, index) => bytes[index] === byte);
}

/** PNG 保留原始字节；其它格式按原尺寸解码重编码，画布不清底以保留 Alpha。 */
export async function imageToPngBlob(src: string, mime?: string): Promise<Blob> {
  const source = await imageSourceBlob(src, mime);
  const bytes = new Uint8Array(await source.arrayBuffer());
  if (isPng(bytes)) return new Blob([bytes], { type: "image/png" });

  const url = URL.createObjectURL(new Blob([bytes], { type: source.type || mime || "application/octet-stream" }));
  let image: HTMLImageElement | null = null;
  try {
    image = new Image();
    await new Promise<void>((resolve, reject) => {
      image!.onload = () => resolve();
      image!.onerror = () => reject(new Error("图片解码失败"));
      image!.src = url;
    });
    const width = image.naturalWidth;
    const height = image.naturalHeight;
    if (!width || !height) throw new Error("图片尺寸无效");
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("PNG 转换失败");
    context.drawImage(image, 0, 0, width, height);
    const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!png) throw new Error("PNG 转换失败");
    return png;
  } finally {
    if (image) image.src = "";
    URL.revokeObjectURL(url);
  }
}

/**
 * 在点击调用栈内创建 ClipboardItem，异步 PNG 准备由 Promise 交给剪贴板消费，
 * 避免先 await 读图/转码后丢失用户手势。只有系统写入完成后调用方才提示成功。
 */
export async function copyImageToClipboard(src: string, mime?: string): Promise<void> {
  if (typeof ClipboardItem === "undefined" || !navigator.clipboard?.write) {
    throw new Error("复制图片失败：当前环境不支持图片剪贴板");
  }
  const prepared = imageToPngBlob(src, mime);
  // 构造失败也要给准备 Promise 挂拒绝处理，避免资源错误变成未处理拒绝。
  void prepared.catch(() => {});
  try {
    const item = new ClipboardItem({ "image/png": prepared });
    await navigator.clipboard.write([item]);
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (["图片读取失败", "图片解码失败", "图片尺寸无效", "PNG 转换失败", "图片地址为空"].includes(message)) {
      throw new Error(`复制图片失败：${message}`);
    }
    if (error instanceof DOMException && (error.name === "NotAllowedError" || error.name === "SecurityError")) {
      throw new Error("复制图片失败：剪贴板权限被拒绝");
    }
    throw new Error("复制图片失败：无法写入 PNG 剪贴板");
  }
}
