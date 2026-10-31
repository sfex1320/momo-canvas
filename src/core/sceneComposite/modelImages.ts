import { fetchBytes, sniffExt, mimeFromExt } from '../services/assetFiles';

/** 本地资产协议只在桌面可见；所有模型入口统一传实际图片字节。 */
export async function sceneModelImage(src: string, signal: AbortSignal): Promise<string> {
  signal.throwIfAborted();
  if (/^data:image\//i.test(src)) return src;
  const { bytes, mime } = await new Promise<Awaited<ReturnType<typeof fetchBytes>>>((resolve, reject) => {
    const stop = () => reject(new DOMException('已取消图片读取', 'AbortError'));
    signal.addEventListener('abort', stop, { once: true });
    fetchBytes(src).then(resolve, reject).finally(() => signal.removeEventListener('abort', stop));
  });
  signal.throwIfAborted();
  const extension = sniffExt(bytes);
  const imageMime = extension ? mimeFromExt(extension) : mime;
  if (!imageMime.startsWith('image/')) throw new Error('模型参考图不是可识别的图片格式');
  if (!bytes.length || bytes.length > 100 * 1024 * 1024) throw new Error('模型参考图为空或超过 100MB');
  const chunks: string[] = [];
  for (let offset = 0; offset < bytes.length; offset += 24576) chunks.push(btoa(String.fromCharCode(...bytes.subarray(offset, offset + 24576))));
  signal.throwIfAborted();
  return `data:${imageMime};base64,${chunks.join('')}`;
}

/** 验证真实适配器会发送全部背景，禁止截掉后仍缓存为完整融合。 */
export function assertSceneImageCapacity(protocol: string, count: number, template?: string) {
  let limit = protocol === 'gemini' ? 14 : protocol === 'codex' ? Infinity : 16;
  if (protocol.startsWith('custom:')) limit = template?.includes('{{images}}') ? Infinity
    : template?.includes('{{image}}') ? (template.includes('{{image2}}') ? 2 : 1) : 0;
  if (count > limit) throw new Error(`当前绘图通道最多能完整发送 ${limit} 张背景，本次有 ${count} 张；请减少背景或切换支持更多参考图的模型`);
}
