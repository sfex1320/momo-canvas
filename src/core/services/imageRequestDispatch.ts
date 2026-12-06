import type { AgentImageRequestHooks, AgentImageRequestReceipt } from '../types';
import type { RemoteDispatchGuard } from './remoteSubmitGuard';
import { agentImageSentParameters } from './imageRequestOptions';
import { isDefiniteImageRequestRejection } from '../imageRequestOutcome';

/** 保存实际提交内容的SHA；安全参数另按固定白名单记录，正文、图片及凭据不保存。 */
async function sha(bytes: string | ArrayBuffer): Promise<string> {
  const buffer = typeof bytes === 'string' ? new TextEncoder().encode(bytes) : bytes;
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', buffer)), b => b.toString(16).padStart(2, '0')).join('');
}
async function requestFingerprint(url: string, init: RequestInit): Promise<string> {
  const body = init.body;let payload: unknown;
  if (body === null || body === undefined || typeof body === 'string') payload = body ?? '';
  else if (body instanceof FormData) {
    const fields: unknown[] = [];
    for (const [key, value] of body.entries()) fields.push(typeof value === 'string' ? [key, value] : [key, { name: value.name, mime: value.type, size: value.size, sha256: await sha(await value.arrayBuffer()) }]);
    payload = fields;
  } else throw Error('图片请求账本尚不支持此提交载荷，未发送');
  return sha(JSON.stringify({ url, method: init.method ?? 'POST', payload }));
}
/** 原图库受控登记键：同一实际请求的同一输出稳定，跨请求绝不按图片内容合并。 */
export async function agentImageRequestAssetId(requestId: string, index: number): Promise<string> {
  if (!Number.isSafeInteger(index) || index < 0 || index > 255) throw Error('图片输出序号无效');
  return 'canvasreg_' + (await sha('agent-image-request:' + requestId)).slice(0, 32) + '_' + (await sha('output:' + index)).slice(0, 32);
}
export type AgentImageDispatch = {
  guard: RemoteDispatchGuard;
  complete: (images: string[]) => Promise<void>;
  partial: (images: string[], complete: boolean) => Promise<void>;
  accepted: (ids: string[]) => Promise<void>;
  fail: (code: NonNullable<AgentImageRequestReceipt['errorCode']>, error?: unknown) => Promise<void>;
};
/** 一笔POST一个私有对象；GET轮询、下载以及导演台单Take守卫均不消费它。 */
export async function agentImageDispatch(hooks: AgentImageRequestHooks, protocol: string, requestedImages: number, url: string, init: RequestInit, onImages: (requestId: string, images: string[], offset?: number) => Promise<void>): Promise<AgentImageDispatch> {
  let used = false, dispatched = false, complete = false, requestId: string | undefined;
  const requestSha256 = await requestFingerprint(url, init), sentParameters = agentImageSentParameters(init.body);
  let outputCount = 0, responseStarted = false, responseObserved = false, providerAccepted = false;
  const receive = async (images: string[], final: boolean) => {
    if (!requestId || !dispatched || complete) throw Error('图片响应缺本笔派发或重复写回');
    responseObserved = true;
    const next = outputCount + images.length;
    if (!responseStarted && final) await hooks.received(requestId, next);else await hooks.progress(requestId, next, final);
    responseStarted = true;
    await onImages(requestId, images, outputCount);outputCount = next;
    if (final) complete = true;
  };
  return {
    guard: {
      beforeDispatch: async () => {
        if (used) throw Error('原图片请求守卫已消费，禁止重复提交');used = true;hooks.assertCurrent();
        requestId = await hooks.beforeRequest({ protocol, requestSha256, requestedImages, ...(sentParameters ? { sentParameters } : {}) });
      },
      assertDispatch: () => { if (!requestId || dispatched) throw Error('图片提交缺原持久意图或已经派发');hooks.assertCurrent(); },
      onDispatch: () => { dispatched = true; },
    },
    complete: images => receive(images, true),
    partial: (images, final) => receive(images, final),
    accepted: async ids => { if (!requestId || !dispatched || complete) throw Error('原任务集合缺本笔派发');providerAccepted = true;await hooks.accepted(requestId, ids); },
    fail: async (code, error) => {
      if (requestId && !complete) {
        const rejected = code === 'provider-rejected' && dispatched && !providerAccepted && !responseObserved && isDefiniteImageRequestRejection(error);
        await hooks.failed(requestId, code === 'provider-rejected' && !rejected ? 'request-error' : code, error);
      }
    },
  };
}
