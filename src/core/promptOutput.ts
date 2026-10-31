/** 提示词工具的输出约束；最终正文用显式边界，避免模型把分析混在正文前面。 */
export const PROMPT_OUTPUT_RULE = `只返回可直接使用的最终正文，不要输出思考过程、分析、推理步骤、解释或 think 内容。将完整正文放在 <final_prompt> 与 </final_prompt> 之间；标签之外不输出任何内容。`;

/** 仅记录格式诊断；不保存、回显被过滤的思考正文。 */
export function hasThinkingOutput(raw: string): boolean {
  return /<\s*\/?\s*(?:think|thinking|reason|reasoning|reflection|analysis|思考|分析)(?:\s|>|$)|```(?:think|thinking|reasoning|analysis|思考|分析)|<\|(?:channel|im_sep)\|>\s*analysis|^(?:#{1,6}\s*)?(?:\*\*)?(?:思考过程|分析过程|推理过程|Thinking|Reasoning|Analysis)(?:\*\*)?\s*[:：]?\s*$/im.test(raw);
}

/** 仅用于提示词加工结果，不改变正常对话的思考展示。未闭合思考块全部丢弃。 */
export function cleanPromptOutput(raw: string): string {
  let text = raw.trim();
  text = text.replace(/```(?:think|thinking|reasoning|analysis|思考|分析)[^\S\n]*\n[\s\S]*?(?:```|$)/gi, "");
  // 流被截断时，残缺的开标签也不能成为提示词内容。
  text = text.replace(/<\s*\/?\s*(?:think|thinking|reason|reasoning|reflection|analysis|思考|分析)[^>]*$/gi, "");
  const tags = /<\s*(\/?)\s*(think|thinking|reason|reasoning|reflection|analysis|思考|分析)(?=[\s>])[^>]*>/gi;
  let depth = 0;
  let end = 0;
  let visible = "";
  for (const match of text.matchAll(tags)) {
    if (depth === 0) visible += text.slice(end, match.index);
    if (match[1]) {
      // 有些推理接口省略开标签，只输出闭标签：闭标签之前都属于思考。
      if (depth === 0) visible = "";
      else depth--;
    } else depth++;
    end = match.index! + match[0].length;
  }
  if (depth === 0) visible += text.slice(end);
  text = visible;
  const final = text.match(/<final_prompt\s*>([\s\S]*?)<\/final_prompt\s*>/i);
  if (final) text = final[1];
  else if (/<final_prompt\b/i.test(text)) text = ""; // 截断正文不替换用户原稿
  else {
    const channel = /<\|(?:channel|im_sep)\|>\s*final\s*<\|(?:message|im_sep)\|>/i.exec(text);
    if (channel) text = text.slice(channel.index + channel[0].length);
    else if (/<\|(?:channel|im_sep)\|>\s*analysis/i.test(text)) text = "";
    const answer = /^(?:#{1,6}\s*)?(?:\*\*)?(?:最终提示词|优化后的提示词|最终答案|Final (?:prompt|answer))(?:\*\*)?\s*[:：]?\s*$/im.exec(text);
    if (answer) text = text.slice(answer.index + answer[0].length);
    else if (/^(?:#{1,6}\s*)?(?:\*\*)?(?:思考过程|分析过程|推理过程|Thinking|Reasoning|Analysis)(?:\*\*)?\s*[:：]?\s*$/im.test(text)) text = "";
  }
  text = text.replace(/<\|(?:im_end|end|eot_id)\|>/g, "").trim();
  text = text.replace(/^```(?:text|markdown|prompt)?\s*\n([\s\S]*?)\n```$/i, "$1").trim();
  if (!text) throw new Error("模型未返回可用正文（可能只有思考内容），已保留原提示词，请重试或更换模型");
  return text;
}
