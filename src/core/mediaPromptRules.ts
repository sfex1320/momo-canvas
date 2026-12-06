/** 媒体提示词的共同规则；只描述作品，不读取设置或参与执行。 */
export const MEDIA_PROMPT_RULES = '生图和视频提示词只写主体、动作、场景、构图、光线与风格；单张或视频不超过600字，整套模板不超过1200字。画质/质量档位、分辨率、尺寸、模型名以及高清、4K等参数放在任务字段；预算、次数、重试、时间、内部编号也不写进画面描述。画面约束可写无文字、无水印；流程约束不要写入。计划使用本地配字时，模型只画无字画面，文字交给本地添加。';

export type MediaPromptOptions = { kind?: 'image' | 'video' | 'template'; localCaption?: boolean; modelNames?: readonly string[] };

/** 给原规划纠正回路返回具体问题，不删词、不截断，也不替模型改写作品。 */
export function validateMediaPrompt(prompt: unknown, options: MediaPromptOptions = {}): string[] {
  if (prompt === undefined || prompt === null) return [];
  if (typeof prompt !== 'string') return ['提示词应为文字，不能填写对象、编号或数字。'];
  const text = prompt.trim();
  if (!text) return [];
  const issues: string[] = [], limit = options.kind === 'template' ? 1200 : 600, length = Array.from(text).length;
  if (length > limit) issues.push(`画面提示词共${length}字，超过${limit}字；请保留关键画面并把执行说明移到任务字段。`);
  if (/(?:预算|费用|花费|成本)(?:\s*(?:[:：=≤<>]|\d)|不(?:得)?(?:超|多)|上限|限制|控制|以内|有限|不足|剩余|约|为|最多|最高|可用|估算|$|[，,。；;\n])|(?:总|单次|本轮|任务)(?:预算|费用)|\b(?:maxCost|costLimit)\s*[:=]/iu.test(text)) issues.push('包含预算或费用限制；请移到任务设置，提示词只描述画面。');
  if (/请求(?:次数|上限)|调用(?:次数|上限)|(?:最多|不得超过|不超过)\s*\d+\s*次(?:请求|调用)|\b(?:maxCalls|requestCount|callLimit)\s*[:=]/iu.test(text)) issues.push('包含请求次数或调用上限；请移到任务设置。');
  if (/重试|\bretr(?:y|ies)\b|\bmaxRetries\b/iu.test(text)) issues.push('包含重试要求；请移到任务设置。');
  if (/超时|毫秒|\btimeout(?:Ms)?\b|\b\d+\s*ms\b/iu.test(text)) issues.push('包含超时、毫秒或等待时间；请移到任务设置。');
  if (/\b(?:runId|assetId|modelId|nodeId)\b|节点\s*ID|(?:^|[^\w])(?:n_|agent_)[\w-]+/iu.test(text)) issues.push('包含内部编号或标识；请用主体外观和动作描述画面。');
  const parameter = /\b(?:quality|size|resolution|aspect|width|height|seed|steps|cfg|model)\s*[=:]/iu.test(text);
  const namedModel = /\b(?:gpt-image-[\w.-]+|nano-banana(?:-[\w.-]+)?|seedream[- ]?[\d.]+|flux[- ][\w.-]+|qwen-image[- ]?[\d.]+)\b/iu.test(text)
    || (options.modelNames ?? []).some(name => name.trim() && text.toLowerCase().includes(name.trim().toLowerCase()));
  if (parameter || namedModel) issues.push('包含模型名称或模型参数（如quality、size）；请填写到对应任务字段。');
  if (/\bAgent\b|总控|本节点模型|规划(?:器|正文|内容|任务|阶段|输入|输出|步骤|计划|结果|说明|要求)|(?:先|重新|请|进行|开始)规划|(?:^|[，,。；;\n：:])规划(?:$|[，,。；;\n：:])/iu.test(text)) issues.push('包含Agent、总控或规划等内部执行用语；请只保留作品画面。');
  if (/(?:不得|禁止|严禁|不允许|务必|必须)[^。；\n]{0,50}(?:请求|调用|重试|超时|费用|预算|收费|换模型|更换模型|用户确认|授权|上游|节点|原始需求|硬性约束|声称|核验|读取|查看)|尚待(?:读取|核验|查看)|已确认的补充要求|补充执行要点/iu.test(text)) issues.push('包含读取、核验、授权或不得执行等流程约束；请保留在任务说明中。');
  if (options.localCaption && requiresPaintedText(text)) issues.push('本计划使用本地配字，画面提示词却要求模型生成文字；请改为无字画面，把文案放到配字字段。');
  return issues;
}

function requiresPaintedText(text: string): boolean {
  // 无文字是画面要求；只检查剩余的正向画字要求，避免把否定要求反过来判错。
  const positive = text
    .replace(/(?:不要|不用|无需|无须|禁止|不得|没有|不带|无|避免)(?:画|添加|生成|任何|出现|带有|加上|绘制|写|的|[、和或以及]){0,8}(?:文字|字样|字幕|标题|文案|配字|汉字|中文|水印)(?:[、和或及]*(?:文字|字样|字幕|标题|文案|配字|汉字|中文|水印))*/gu, '')
    .replace(/\b(?:no|without|avoid)\s+(?:any\s+)?(?:text|captions?|lettering|words|letters|typography)(?:\s*(?:or|and)\s*(?:text|captions?|lettering|words|letters|typography))*/giu, '')
    .replace(/\btext[- ]free\b/giu, '');
  return /(?:写|画|印|绘制|生成|添加|配上|配有|附上|标注|显示|呈现|带有|加上)[^，,。；;\n]{0,16}(?:文字|字样|字幕|标题|标语|配字|汉字|中文)|(?:文字|字样|字幕|标题|标语|文案|配字|汉字|中文)[^，,。；;\n]{0,8}[:：]|(?:含|带|有|附|配)[^，,。；;\n]{0,3}(?:中文|汉字|字幕|短句|短字)|\b(?:draw|write|render|paint|print|add|include|display|show|with)\b[^.;\n]{0,60}\b(?:text|caption|lettering|words|letters|typography|slogan)\b|\b(?:caption|text|slogan|lettering|title)\s*[:=]/iu.test(positive);
}
