export const CREATIVE_CATEGORIES = ["风格", "配色", "构图", "节奏", "机位"] as const;
export type CreativeCategory = typeof CREATIVE_CATEGORIES[number];
export type CreativePreset = { id: string; category: CreativeCategory; name: string; instruction: string; colors?: string[]; diagram?: string; previewAssetId?: string };
export type CreativeContextData = { presets?: CreativePreset[]; filmGuide?: boolean };

export const CREATIVE_PRESETS: CreativePreset[] = [
  { id: "poster-cut", category: "风格", name: "纸面拼贴", diagram: "collage", instruction: "纸雕拼贴风格，有清楚的色块边界、细腻的纸张纤维和轻微重叠阴影。" },
  { id: "clean-studio", category: "风格", name: "自然棚拍", diagram: "studio", instruction: "自然的棚拍质感，柔光铺开高光，保留产品本身的材料纹理。" },
  { id: "ink-print", category: "风格", name: "双色印刷", diagram: "print", instruction: "双色版画质感，保留细颗粒和清楚的图形轮廓，避免大面积复杂纹理。" },
  { id: "coastal", category: "配色", name: "海盐青", colors: ["#143c41", "#267073", "#a2cbc5", "#ecf0de"], instruction: "主色海盐青 #267073，深青 #143c41 用于对比，浅青 #A2CBC5 与米白 #ECF0DE 作背景。" },
  { id: "terracotta", category: "配色", name: "陶土暖色", colors: ["#663525", "#b6583c", "#db9d6d", "#f6e8ce"], instruction: "陶土红 #B6583C 为主色，暖橙 #DB9D6D 为辅色，深棕 #663525 压暗部，浅米 #F6E8CE 留白。" },
  { id: "midnight", category: "配色", name: "夜雾蓝", colors: ["#182034", "#314767", "#718a9d", "#dce5e7"], instruction: "夜雾蓝配色，明暗层级分明，以 #182034、#314767、#718A9D、#DCE5E7 依次组织。" },
  { id: "thirds", category: "构图", name: "三分构图", diagram: "thirds", instruction: "主体放在右侧三分交点，左侧为标题或视线留出空间，地平线靠下三分线。" },
  { id: "center", category: "构图", name: "中心对称", diagram: "center", instruction: "主体位于中轴线上，左右结构对称，轮廓与背景之间保持清晰留白。" },
  { id: "diagonal", category: "构图", name: "对角引导", diagram: "diagonal", instruction: "利用从左下到右上的对角线引导视线，主要视觉重量置于线的中上部。" },
  { id: "frame", category: "构图", name: "框架构图", diagram: "frame", instruction: "以窗沿或门洞形成前景框架，保留画面四周的安全边距。" },
  { id: "slow", category: "节奏", name: "缓起缓收", diagram: "slow", instruction: "起始短暂停顿，运动平稳加速，中段保持明确方向，最后减速停稳。" },
  { id: "hold", category: "节奏", name: "定格收尾", diagram: "hold", instruction: "主要动作完成后停稳，片尾保留稳定画面，方便接下一镜。" },
  { id: "eye-level", category: "机位", name: "人眼平视", diagram: "center", instruction: "相机与主体眼睛等高，保持水平线稳定。" },
  { id: "high-angle", category: "机位", name: "轻俯拍", diagram: "diagonal", instruction: "相机在主体斜上方轻微俯视，保留空间关系和主体完整轮廓。" },
];

export const STARTER_PROMPTS = [
  { name: "品牌海报层级", text: "以单一主视觉建立焦点，标题与展览信息分层排版，四周保留安全边距。" },
  { name: "商品主图", text: "让商品外观、比例和材质清晰可读，背景干净，保留卖点或价格标签的位置。" },
  { name: "角色一致性", text: "记录角色的五官、体型、服饰和配件。多角度仍保持同一身份与颜色，背景使用中性浅灰。" },
  { name: "动作与镜头", text: "明确初始站位、动作方向、视线与镜头运动，结束时留出可接续的动作状态。" },
  { name: "空间建立镜头", text: "从全景交代入口、主体和背景的距离，缓慢推进，保留方向感及主要光源位置。" },
];

export function creativeInstructions(context: CreativeContextData | undefined, video: boolean): string[] {
  const presets = Array.isArray(context?.presets) ? context.presets : [];
  const notes = CREATIVE_CATEGORIES.flatMap(category => {
    if (!video && (category === "节奏" || category === "机位")) return [];
    const preset = presets.find(item => item?.category === category);
    return typeof preset?.instruction === "string" && preset.instruction.trim() ? [preset.instruction.trim()] : [];
  });
  if (context?.filmGuide) notes.push(video
    ? "保持人物、场景和光向的连续性，使用明确的镜头位置与连贯的运动方向。"
    : "以电影镜头组织空间层次，统一视线和光向，保持清楚的主体与背景关系。");
  return notes;
}
