/** 矢量直绘的短说明合同；完整原文先检查，再按原顺序压缩，不读取配置或执行模型。 */
export const SVG_DRAW_BRIEF_LIMIT = 400;

export function normalizeSvgDrawBrief(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) throw Error('请用简短文字说明要绘制或修改的矢量图');
  if (/[\u0000-\u001f\u007f-\u009f]|data:|<svg\b/iu.test(value)) throw Error('绘制要求只能用普通文字，不能包含媒体编码、SVG代码或控制字符');
  const text = value.trim();
  if (Array.from(text).length <= SVG_DRAW_BRIEF_LIMIT) return text;
  // 长说明只去掉重复句段；独立要求保持原序，容量仍不足时按字符收束，避免截断表情字符。
  const seen = new Set<string>();
  const compact = (text.match(/[^。；;！？!?]+[。；;！？!?]?/gu) ?? []).filter(clause => {
    const key = clause.replace(/[。；;！？!?]$/u, '').trim();
    if (!key || seen.has(key)) return false;
    seen.add(key); return true;
  }).join('');
  return Array.from(compact || text).slice(0, SVG_DRAW_BRIEF_LIMIT).join('').trim();
}
