/** 媒体只读取作品正文；展示标题与声音、资产声明另存，画布原文保持不变。 */
export type AgentMediaTextMetadata = { titles: string[]; environmentSounds: string[]; assetReferences: string[]; parameters?: string[] };

/** 只剥离明确的生成参数；引号中的画面文字及「4K电视」等实际物体保持原样。 */
function cleanMediaParameters(text: string): { body: string; parameters: string[] } {
  const quoted: string[] = [], parameters: string[] = [];
  let marker = '\uE000';
  while (text.includes(marker)) marker += '\uE000';
  const protectedText = text.replace(/“[^”\n]*”|‘[^’\n]*’|「[^」\n]*」|『[^』\n]*』|"(?:\\.|[^"\\\n])*"|(?<![\p{L}\p{N}])'(?:\\.|[^'\\\n])*'(?![\p{L}\p{N}])/gu, value => `${marker}${quoted.push(value) - 1}\uE001`);
  const model = '(?:gpt-image-[\\w.-]+|nano-banana(?:-[\\w.-]+)?|seedream[- ]?[\\d.]+|flux[-. ][\\w.-]+|qwen-image[- ]?[\\d.]+)';
  const quality = '(?:xhigh|medium|high|low|draft|auto|max|超高清|高清|超清|超高|草稿|标准|自动|低档|中档|高档|低|中|高)';
  const pixels = '(?:(?:16|[248])K|\\d{3,4}p|\\d{2,5}\\s*[×xX*]\\s*\\d{2,5}\\s*(?:px|像素)?)';
  const patterns = [
    `\\b(?:quality|size|resolution|aspect(?:_ratio)?|width|height|seed|steps|cfg|model)\\s*[:=]\\s*(?:${pixels}|${model}|[A-Za-z0-9_.:/-]+)`,
    `(?:画质|质量)(?:档位|等级)?\\s*(?:[:：=]|用|为|设为|设置为|采用|选择)?\\s*${quality}(?:档)?`,
    `(?:超高|高|中|低)(?:档)?(?:画质|质量)(?:档位|等级)?(?=\\s*(?:[，,。；;!?！？\\n]|$))`,
    `(?:(?:画面|输出|图片|视频|图像)?(?:分辨率|像素尺寸|尺寸))\\s*(?:[:：=]|为|用|设为|设置为|采用)?\\s*${pixels}`,
    `(?:模型(?:名|名称)?\\s*[:：=]\\s*|(?:使用|采用|选择)\\s*)${model}(?:模型)?`,
    `(?<![\\p{L}\\p{N}])${model}(?:模型)?(?![\\w-])`,
    `(?<![\\p{L}\\p{N}])(?:超高清|高清|超清|high[- ]definition|${pixels})(?:画质|质量)?(?=\\s*(?:[，,。；;!?！？\\n]|$))`,
  ];
  let body = protectedText;
  for (const pattern of patterns) body = body.replace(new RegExp(pattern, 'giu'), value => { parameters.push(value); return ''; });
  if (parameters.length) body = body
    .replace(/([，,；;])(?:[ \t]*[，,；;])+/gu, '$1')
    .replace(/[，,；;][ \t]*([。.!！?？])/gu, '$1')
    .replace(/^[ \t]*[，,；;][ \t]*/gmu, '')
    .replace(/[，,；;][ \t]*(?=$|\n)/gu, '')
    .trim();
  return { body: body.replace(new RegExp(`${marker}(\\d+)\\uE001`, 'gu'), (_value, index: string) => quoted[Number(index)]), parameters };
}
export function cleanAgentMediaText(text: string): { body: string; metadata: AgentMediaTextMetadata } {
  const metadata: AgentMediaTextMetadata = { titles: [], environmentSounds: [], assetReferences: [] }, lines: string[] = [];
  for (const line of text.replace(/\r\n/g, '\n').split('\n')) {
    const title = /^\s*#{1,6}\s+(.+?)\s*$/.exec(line);
    if (title) { metadata.titles.push(title[1]); continue; }
    const meta = /^\s*(?:环境音|环境音效|引用资产)\s*[：:]\s*(.*)$/.exec(line);
    if (meta) { (/引用资产/.test(line) ? metadata.assetReferences : metadata.environmentSounds).push(meta[1]); continue; }
    lines.push(line.replace(/^\s*(?:\d+[.、]\s*)?(?:起因|发展|交接|结果|空间布局|材质与光线|遮挡与纵深|角色|设定|时段|机位|空间|动作|连续性|视觉基调|色彩与光线|材质与质感|连续性约束|道具|外观与材质|数量与持有关系)\s*[：:]\s*/, ''));
  }
  const cleaned = cleanMediaParameters(lines.join('\n'));
  if (cleaned.parameters.length) metadata.parameters = cleaned.parameters;
  return { body: cleaned.body.replace(/\n{3,}/g, '\n\n').trim(), metadata };
}
/** 最新修改只保留一条；完整H3稿放入描述段，声音字段及固定顺序保持原样。 */
export function appendAgentMediaModification(prompt: string, modification: string): string {
  const edit = modification.trim();
  if (!edit) return prompt;
  let source = prompt.replace(/\r\n/g, '\n'), index = source.startsWith('修改：') ? 0 : source.indexOf('\n修改：');
  while (index >= 0) {
    const tail = /\n(?:subject_definitions|summary|retention_analysis|detailed_description|integrated_multimodal_description|overall_soundscape|non_diegetic_music):/.exec(source.slice(index + 1));
    source = source.slice(0, index) + (tail ? source.slice(index + 1 + tail.index) : '');
    index = source.startsWith('修改：') ? 0 : source.indexOf('\n修改：');
  }
  const fields = [...source.matchAll(/^(subject_definitions|summary|retention_analysis|detailed_description|integrated_multimodal_description|overall_soundscape|non_diegetic_music):[ \t]*/gm)];
  const expected = /^subject_definitions:/.test(source.trim())
    ? ['subject_definitions', 'summary', 'retention_analysis', 'detailed_description', 'overall_soundscape', 'non_diegetic_music']
    : ['integrated_multimodal_description', 'overall_soundscape', 'non_diegetic_music'];
  const complete = fields.length === expected.length && fields.every((field, i) => field[1] === expected[i] && !!source.slice(field.index! + field[0].length, fields[i + 1]?.index ?? source.length).trim());
  const description = fields.findIndex(field => field[1] === 'detailed_description' || field[1] === 'integrated_multimodal_description');
  if (complete && description >= 0) {
    const end = fields[description + 1].index!;
    return source.slice(0, end).trimEnd() + '\n修改：' + edit + '\n' + source.slice(end);
  }
  return [source, '修改：' + edit].filter(Boolean).join('\n');
}
/** 修改与完整提示词分开；提示词留空仍读取上游，图片编辑只发送本次修改原文。 */
export function agentMediaPrompt(data: { prompt?: unknown; promptModification?: unknown; imageOperation?: unknown }, texts: readonly string[], options: { cleanText?: boolean } = {}): string {
  const own = typeof data.prompt === 'string' ? data.prompt.trim() : '';
  if (data.imageOperation === 'edit') return own;
  const base = own || texts.map(text => options.cleanText ? cleanAgentMediaText(text).body : text).filter(Boolean).join('\n');
  const modification = typeof data.promptModification === 'string' ? data.promptModification.trim() : '';
  return appendAgentMediaModification(base, modification);
}
