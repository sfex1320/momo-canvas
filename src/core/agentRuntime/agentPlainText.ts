/** 展示时替换内部术语；执行要求和诊断原文仍完整保存。 */
export function agentPlainText(text: string): string {
  return text.replace(/总控/g, '助手').replace(/账本|回执/g, '记录').replace(/候选/g, '备选结果')
    .replace(/封存/g, '归档').replace(/指纹/g, '来源标记').replace(/revision/gi, '版本')
    .replace(/maxCalls/gi, '调用次数').replace(/maxCost/gi, '费用上限').replace(/有界读取/g, '读取')
    .replace(/\b(?:ledger|receipt|fingerprint|unknown)\b/gi, '').trim();
}
