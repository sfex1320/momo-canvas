import {layerRect} from './layerGeometry';

export type PixelBounds = {x: number; y: number; w: number; h: number};
type Box = [number, number, number, number];
export type SheetBackground = [number, number, number] | 'transparent' | null;
const validBox = (b?: Box): b is Box => !!b && b.every(Number.isFinite) && b[2] > 0 && b[3] > 0;
/** 整图框→可见像素框；旧稿不含 Alpha 时保持原框。 */
export function visibleBox(box: Box, alpha?: Box): Box {
  if (!validBox(alpha)) return [...box];
  return [box[0]+box[2]*alpha[0],box[1]+box[3]*alpha[1],box[2]*alpha[2],box[3]*alpha[3]];
}
/** 可见框→整图框，不取整；PSD/TIF 继续使用整图坐标。 */
export function placementFromVisible(box: Box, alpha?: Box): Box {
  if (!validBox(alpha)) return [...box];
  const w=box[2]/alpha[2],h=box[3]/alpha[3];
  return [box[0]-w*alpha[0],box[1]-h*alpha[1],w,h];
}
function validate(data: Uint8ClampedArray, w: number, h: number) {
  if (!Number.isInteger(w) || !Number.isInteger(h) || w < 1 || h < 1 || data.length !== w * h * 4)
    throw Error('部件像素或尺寸无效');
}
function scan(w: number, roi: PixelBounds, visible: (p: number) => boolean): PixelBounds | null {
  let left = Infinity, top = Infinity, right = -1, bottom = -1;
  for (let y = roi.y; y < roi.y + roi.h; y++) for (let x = roi.x; x < roi.x + roi.w; x++) {
    if (!visible((y * w + x) * 4)) continue;
    left = Math.min(left, x); top = Math.min(top, y); right = Math.max(right, x + 1); bottom = Math.max(bottom, y + 1);
  }
  return right < 0 ? null : {x: left, y: top, w: right - left, h: bottom - top};
}
/** Alpha边界为半开区间，阈值包含16，与拆件质量检查一致。 */
export function alphaBounds(data: Uint8ClampedArray, w: number, h: number, minAlpha = 16) {
  validate(data, w, h);
  return scan(w, {x: 0, y: 0, w, h}, p => data[p + 3] >= minAlpha);
}
/** 对位使用色差10：纳入色差12的浅描边，排除夹具及±6噪声；检测的32用于分离邻件。 */
export function sheetReferenceBounds(data: Uint8ClampedArray, w: number, h: number, box: Box, background: SheetBackground) {
  validate(data, w, h);
  if (background === null || !validBox(box)) return null;
  const x = Math.max(0, Math.floor(box[0] * w)), y = Math.max(0, Math.floor(box[1] * h));
  const right = Math.min(w, Math.ceil((box[0] + box[2]) * w)), bottom = Math.min(h, Math.ceil((box[1] + box[3]) * h));
  return scan(w, {x, y, w: right - x, h: bottom - y}, p => data[p + 3] >= 16 &&
    (background === 'transparent' || Math.max(...background.map((v, c) => Math.abs(v - data[p + c]))) > 10));
}
/** 不纯背景或无像素证据时，依次退回检测前景框和人工框；整数换算与导出同源。 */
export function referenceBoundsFor(data: Uint8ClampedArray, w: number, h: number, item: {box: Box; fgBox?: Box}, background: SheetBackground): PixelBounds {
  const found = sheetReferenceBounds(data, w, h, item.box, background);
  if (found) return found;
  const r = layerRect(validBox(item.fgBox) ? item.fgBox : item.box, w, h);
  return {x: r.left, y: r.top, w: r.width, h: r.height};
}
/** 对齐Alpha而不是图片画板，再反算整图位置；透明留白允许在总稿边缘外。 */
export function placementFor({hdSize, hdAlpha, ref, sheetSize, fit = 'contain'}: {
  hdSize: {width: number; height: number}; hdAlpha: PixelBounds | null; ref: PixelBounds;
  sheetSize: {width: number; height: number}; fit?: 'contain' | 'stretch';
}) {
  if (!hdAlpha) throw Error('高清件没有可对位的前景');
  if (![hdSize.width, hdSize.height, hdAlpha.w, hdAlpha.h, ref.w, ref.h, sheetSize.width, sheetSize.height].every(v => Number.isFinite(v) && v > 0))
    throw Error('对位尺寸无效');
  const deviation = Math.abs((hdAlpha.w / hdAlpha.h) / (ref.w / ref.h) - 1);
  const scale = Math.min(ref.w / hdAlpha.w, ref.h / hdAlpha.h);
  const sx = fit === 'stretch' ? ref.w / hdAlpha.w : scale, sy = fit === 'stretch' ? ref.h / hdAlpha.h : scale;
  const x = ref.x + (ref.w - hdAlpha.w * sx) / 2 - hdAlpha.x * sx;
  const y = ref.y + (ref.h - hdAlpha.h * sy) / 2 - hdAlpha.y * sy;
  return {box: [x / sheetSize.width, y / sheetSize.height, hdSize.width * sx / sheetSize.width, hdSize.height * sy / sheetSize.height] as Box, fit, deviation};
}
