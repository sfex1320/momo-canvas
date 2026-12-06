export const messages = {
  QUOTA_EXCEEDED: '您的当前可用额度不足，无法继续生成。请查看个人额度或联系管理员调整。',
  CONTENT_SAFETY_BLOCKED: '您的提示词或参考图触发了安全审核（可能涉及暴力、色情、敏感或违规内容），请修改描述或更换素材后重试。',
  INVALID_PROMPT_OR_PARAMS: '请求参数不符合当前模型要求（如提示词过长、分辨率或时长不支持），请调整参数后重试。',
  MEDIA_INPUT_INVALID: '上传的参考图或媒体文件超出限制或格式不受支持，请压缩图片尺寸或更换格式后重试。',
  RATE_LIMITED: '当前生成人数较多，请稍等几秒后重试。',
  MODEL_TIMEOUT: '本次生成耗时较长已超时，结果可能仍在处理中，请稍后重试或适当降低分辨率/时长。',
  MODEL_UNAVAILABLE: '当前所选模型服务暂时繁忙或维护中，请稍后重试或切换其他模型。',
  ACCOUNT_DISABLED: '您的账号暂无权限使用该模型或登录已过期，请重新登录或联系管理员。',
  GENERATION_FAILED: '生成未能完成，请微调提示词或参数后重试（如多次出现请联系管理员排查）。',
}

export class GatewayError extends Error {
  constructor(code, status, detail = '') {
    super(messages[code])
    this.code = code
    this.status = status
    this.detail = detail
  }
}
export function invalid() { throw new GatewayError('INVALID_PROMPT_OR_PARAMS', 400) }
export function denied() { throw new GatewayError('ACCOUNT_DISABLED', 403) }
export function classify(status, raw) {
  let code = 'GENERATION_FAILED'
  if (/safety|policy|moderat|violen|nsfw|sensitive|content.filter|审核|违规|暴力|色情/i.test(raw)) code = 'CONTENT_SAFETY_BLOCKED'
  else if (/quota|insufficient.balance|额度|余额/i.test(raw) || status === 402) code = 'QUOTA_EXCEEDED'
  else if (status === 413 || /invalid.image|media.*invalid|unsupported.*format|image.*large/i.test(raw)) code = 'MEDIA_INPUT_INVALID'
  else if (status === 429) code = 'RATE_LIMITED'
  else if (status === 408 || /timeout|timed.out/i.test(raw)) code = 'MODEL_TIMEOUT'
  else if ([502, 503, 504].includes(status)) code = 'MODEL_UNAVAILABLE'
  else if ([401, 403].includes(status)) code = 'ACCOUNT_DISABLED'
  else if ([400, 422].includes(status)) code = 'INVALID_PROMPT_OR_PARAMS'
  return new GatewayError(code, status >= 400 && status < 600 ? status : 502, raw)
}
