/** 输出背景独立于舞台衬底；只在用户明确填色时增加底板，绝不按 RGB 删除白色。 */
export function vectorOutputBackground(value: string | undefined): string | undefined {
  if (value === undefined || value === "preserve") return undefined;
  if (!/^#[0-9a-f]{6}$/i.test(value)) throw Error("输出背景颜色须为六位十六进制色值");
  return value;
}
export function fillVectorOutputBackground(svg: string, width: number, height: number, value?: string): string {
  const color = vectorOutputBackground(value);
  // 原生共享边文档保留透明面的拓扑，但发布 SVG 不需要零 Alpha 的填充路径。
  // 只依据明确的 Alpha=0 清理，白色或半透明图案一律保留。
  const inheritedStroke = /<(?:svg|g)\b[^>]*(?:\bstroke\s*=|\bstyle\s*=)/.test(svg);
  const clean = svg.replace(/<path\b[^>]*\/>/g, tag => {
    const attr = (key: string) => tag.match(new RegExp(`(?:^|\\s)${key}\\s*=\\s*["']([^"']*)["']`))?.[1];
    const opacity = attr('opacity'), fillOpacity = attr('fill-opacity'), stroke = attr('stroke');
    const invisible = opacity !== undefined && Number(opacity) === 0
      || fillOpacity !== undefined && Number(fillOpacity) === 0 && (stroke === 'none' || !stroke && !inheritedStroke);
    return invisible ? '' : tag;
  });
  return color ? clean.replace(/<svg\b[^>]*>/, tag => `${tag}<path id="output-background" fill="${color}" d="M0 0H${width}V${height}H0Z"/>`) : clean;
}
