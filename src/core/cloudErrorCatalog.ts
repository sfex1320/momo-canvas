const catalog = {
  QUOTA_EXCEEDED: ["额度不足", "您的当前可用额度不足，无法继续生成。请查看个人额度或联系管理员调整。", false],
  CONTENT_SAFETY_BLOCKED: ["内容安全审核未通过", "您的提示词或参考图触发了安全审核（可能涉及暴力、色情、敏感或违规内容），请修改描述或更换素材后重试。", false],
  INVALID_PROMPT_OR_PARAMS: ["提示词或参数不符合要求", "请求参数不符合当前模型要求（如提示词过长、分辨率或时长不支持），请调整参数后重试。", false],
  MEDIA_INPUT_INVALID: ["参考素材超限或格式不支持", "上传的参考图或媒体文件超出限制或格式不受支持，请压缩图片尺寸或更换格式后重试。", false],
  RATE_LIMITED: ["请求过于频繁", "当前生成人数较多，请稍等几秒后重试。", true],
  MODEL_TIMEOUT: ["生成超时", "本次生成耗时较长已超时，结果可能仍在处理中，请稍后重试或适当降低分辨率或时长。", true],
  MODEL_UNAVAILABLE: ["模型服务暂不可用", "当前所选模型服务暂时繁忙或维护中，请稍后重试或切换其他模型。", true],
  ACCOUNT_DISABLED: ["账号权限不足或登录失效", "您的账号暂无权限使用该模型或登录已过期，请重新登录或联系管理员。", false],
  GENERATION_FAILED: ["生成失败", "生成未能完成，请微调提示词或参数后重试。如多次出现，请联系管理员排查。", true],
} as const;

export type CloudErrorCode = keyof typeof catalog;
type CloudErrorInput = { status?: number; code?: string; message?: string; rawBody?: string; traceId?: string };

function classify({ status, code, message, rawBody }: CloudErrorInput): CloudErrorCode {
  const standard = code?.trim().toUpperCase();
  if (standard && Object.prototype.hasOwnProperty.call(catalog, standard)) return standard as CloudErrorCode;

  const text = [code, message, rawBody].join(" ").replace(/[_-]/g, " ");
  if (status === 402 || /额度不足|余额不足|积分不足|配额|[日月]上限|充值|欠费|insufficient\s+(quota|credits?|balance|funds)|quota.{0,24}(exceeded|exhausted)|(?:credit|balance).{0,16}(?:insufficient|exhausted|too low)|(?:daily|monthly) (?:limit|quota)|billing hard limit|payment required/i.test(text)) return "QUOTA_EXCEEDED";
  if (/安全审核|内容审核|暴力|色情|血腥|政治|敏感|违规|\b(?:safety|moderation|nsfw|violent|violence|gore|sensitive|content filter|content policy|policy violation|policy block|policy)\b/i.test(text)) return "CONTENT_SAFETY_BLOCKED";
  if (status === 413 || /(?:图片|参考图|视频|音频|媒体|素材|文件).{0,20}(?:过大|太大|超限|损坏|无效|不支持|超出)|格式不支持|(?:invalid|corrupt|unsupported) (?:image|media|video|audio|file|mime|file format)|(?:image|media|video|audio|file|payload|request body).{0,35}(?:too large|too big|size limit|exceeds|invalid format|unsupported|too many pixels)|unsupported format/i.test(text)) return "MEDIA_INPUT_INVALID";
  if (status === 408 || status === 524 || /超时|\b(?:time\s?out|timed out|etimedout|deadline exceeded)\b/i.test(text)) return "MODEL_TIMEOUT";
  if (status === 429 || /限流|并发过多|请求过于频繁|rate limit|too many requests|queue (?:full|overload)/i.test(text)) return "RATE_LIMITED";
  if (status === 401 || status === 403 || /账号.{0,10}停用|无权限|未授权|登录.{0,10}过期|unauthorized|forbidden|access denied|(?:account|session|token).{0,16}(?:disabled|expired)|permission denied/i.test(text)) return "ACCOUNT_DISABLED";
  if ([502, 503, 504].includes(status ?? 0) || /维护|服务不可用|maintenance|service unavailable|model unavailable|bad gateway/i.test(text)) return "MODEL_UNAVAILABLE";
  if (status === 400 || status === 422 || /提示词.{0,10}(?:过长|太长)|参数.{0,10}(?:不支持|无效|缺失)|(?:prompt|context).{0,20}(?:too long|length exceeded)|(?:invalid|unknown|missing|unsupported) (?:prompt|parameter|argument)|(?:resolution|duration|aspect ratio).{0,15}(?:unsupported|not supported)/i.test(text)) return "INVALID_PROMPT_OR_PARAMS";
  return "GENERATION_FAILED";
}

export function classifyAndSanitizeCloudError(input: CloudErrorInput): {
  code: CloudErrorCode;
  title: string;
  userMessage: string;
  retryable: boolean;
  detailHint?: string;
} {
  const code = classify(input);
  const [title, userMessage, retryable] = catalog[code];
  // 上游文本只参与匹配，任何输入字段均不原样回显。
  return { code, title, userMessage, retryable };
}
