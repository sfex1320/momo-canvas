/** PSD v1 的 Layer info 原始大端数据，不含长度字段；返回独立副本。 */
export type PsdLayerInfo = { layerInfo: Uint8Array; globalLayerMaskInfo: Uint8Array };

export function extractPsdLayerInfo(bytes: Uint8Array): PsdLayerInfo {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const requireRange = (offset: number, length: number, end: number, name: string) => {
    if (offset > end || length > end - offset) throw new Error(`PSD ${name}越界或数据不完整`);
  };
  requireRange(0, 26, bytes.length, '文件头');
  if (view.getUint32(0) !== 0x38425053) throw new Error('PSD 文件签名无效');
  if (view.getUint16(4) !== 1) throw new Error('仅支持 PSD v1，不支持 PSB');
  if (bytes.subarray(6, 12).some(value => value !== 0)) throw new Error('PSD 文件头保留字段无效');
  const channels = view.getUint16(12), height = view.getUint32(14), width = view.getUint32(18);
  if (channels < 1 || channels > 56 || !width || !height || width > 30000 || height > 30000
    || ![1, 8, 16, 32].includes(view.getUint16(22))) throw new Error('PSD 文件头尺寸、通道或位深无效');
  let cursor = 26;
  const section = (end: number, name: string) => {
    requireRange(cursor, 4, end, `${name}长度`);
    const length = view.getUint32(cursor); cursor += 4;
    requireRange(cursor, length, end, name);
    const start = cursor; cursor += length;
    return { start, length, end: cursor };
  };
  section(bytes.length, '颜色模式数据');
  section(bytes.length, '图像资源');
  const outer = section(bytes.length, '图层与蒙版信息');
  if (!outer.length) return { layerInfo: new Uint8Array(), globalLayerMaskInfo: new Uint8Array() };
  cursor = outer.start;
  const layers = section(outer.end, '图层信息');
  if (layers.length && (layers.length < 2 || layers.length % 2)) throw new Error('PSD 图层信息长度无效');
  const mask = section(outer.end, '全局图层蒙版');
  if (mask.length && mask.length < 13) throw new Error('PSD 全局图层蒙版长度无效');
  return { layerInfo: new Uint8Array(bytes.subarray(layers.start, layers.end)), globalLayerMaskInfo: new Uint8Array(bytes.subarray(mask.start, mask.end)) };
}
