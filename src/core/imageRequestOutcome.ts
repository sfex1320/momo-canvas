/** 仅同步初始生图POST的非2xx响应可创建此证据；轮询、下载和成功回包解析不得调用。 */
export type ImageRequestRejection = Readonly<{
  status: 400 | 401 | 403 | 404 | 413 | 415 | 422;
  reason: string;
  code?: string;
  parameter?: string;
}>;

// 只认请求边界创建的原Error，任意字符串、同名属性或JSON副本不能证明未受理。
const rejections = new WeakMap<Error, ImageRequestRejection>();
const rejectionStatuses = new Set([400, 401, 403, 404, 413, 415, 422]);
const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const token = (value: unknown) => typeof value === 'string' && /^[A-Za-z0-9_.\[\]-]{1,120}$/u.test(value) ? value : undefined;

/** message可沿用适配器现有中文诊断；原始错误体只用于本次解析，不进入持久账本。 */
export function createImageRequestError(status: number, rawBody: string, message?: string): Error {
  let body: unknown;
  try { body = JSON.parse(rawBody); } catch { /* HTML、空响应和不可解析正文均不证明未受理。 */ }
  const detail = object(body) && object(body.error) ? body.error : undefined;
  const serverMessage = detail && typeof detail.message === 'string' ? detail.message.trim() : '';
  const error = Error(message ?? `生图请求失败（${status}）：${serverMessage || '服务商未提供可解析的错误说明'}`);
  if (!rejectionStatuses.has(status) || !detail || !serverMessage || !object(body)) return error;
  // 即使HTTP状态异常，只要正文已给远端任务身份或结果，仍不能推断未受理。
  if (['task_id', 'taskId', 'job_id', 'id', 'status_url', 'statusUrl', 'data', 'images', 'result', 'output'].some(key => [body, detail].some(value => value[key] !== undefined && value[key] !== null))) return error;
  const code = token(detail.code), parameter = token(detail.param), type = token(detail.type);
  const policy = /content[_ -]?policy|moderation|safety|responsible[_ -]?ai|审核|安全策略/i.test([code, type, serverMessage].filter(Boolean).join(' '));
  const reason = policy ? '生图请求未通过服务商内容审核，本次请求未被受理'
    : code === 'unknown_parameter' && parameter ? `服务商不支持生图参数「${parameter}」，本次请求未被受理`
    : (type === 'invalid_request_error' || code?.startsWith('invalid_')) && parameter ? `生图参数「${parameter}」无效，本次请求未被受理`
    : status === 401 ? '生图身份验证失败，服务商未受理本次请求'
    : status === 403 ? '服务商拒绝了本次生图请求，请检查账号权限'
    : status === 413 ? '生图请求内容超过服务商允许的大小，本次请求未被受理'
    : status === 415 ? '生图请求的媒体格式不受服务商支持，本次请求未被受理'
    : '服务商明确拒绝了本次生图请求';
  rejections.set(error, Object.freeze({ status: status as ImageRequestRejection['status'], reason: `${reason}（${status}）。${error.message}`.slice(0, 1200), ...(code ? { code } : {}), ...(parameter ? { parameter } : {}) }));
  return error;
}

export function getImageRequestRejection(error: unknown): ImageRequestRejection | undefined {
  return error instanceof Error ? rejections.get(error) : undefined;
}
export function isDefiniteImageRequestRejection(error: unknown): boolean {
  return getImageRequestRejection(error) !== undefined;
}
