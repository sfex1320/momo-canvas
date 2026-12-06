/** 原话是目标真源，补充只接收缺少的素材事实，不接收模型编写的操作方案。 */
export function cleanAgentWorkflowSupplement(original: string, supplement?: string): string | undefined {
  const extra = supplement?.trim();
  if (!extra || extra === original.trim() || extra.length > 600) return undefined;
  // 一旦混入过程字段就丢弃整段，避免干净句子掩护工具指令或标识符进入画布。
  const process = /\b(?:canvas|director|comfy|workflow|goal|agent)\.[A-Za-z_]+|\b(?:runId|nodeId|assetId|modelId|taskId|questionId|revision|candidateId|attemptId|contextHandle|providerId)\b|(?:agent__|asset_|node_|run_|n_)[A-Za-z0-9_-]{3,}|[A-Za-z0-9_-]+::[A-Za-z0-9_.\/-]+|Agent补充执行要点|本节点模型规划内容|总控|账本|回执|封存|指纹|节点\s*(?:ID|标识)|资产\s*(?:ID|标识)|模型\s*(?:ID|标识)|预算|超时|重试|请求上限|调用工具|执行通道/iu;
  if (process.test(extra)) return undefined;
  const compact = (value: string) => value.replace(/[\s，,。；;：:、]/gu, '').toLowerCase();
  const known = compact(original);
  const facts = extra.split(/[。；;\n]+/u).map(value => value.trim()).filter(Boolean);
  if (!facts.length || facts.some(fact => !/^(?:素材事实[：:]|本轮(?:附件|附图)|附件(?:中|里|为|是|有)|(?:图|照片|图片|参考图)(?:中|里|是|为|的主体)|已提供(?:的)?素材|原素材)/u.test(fact)
    || /必须|务必|请|生成|执行|调用|使用|改为|换成|配字|排版|拆分|字号|保存|绘制/u.test(fact))) return undefined;
  const missing = facts.filter(fact => !known.includes(compact(fact)));
  return missing.length ? missing.join('；') : undefined;
}
