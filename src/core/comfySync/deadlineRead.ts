/**
 * 带总时限的完整读取（响应头 + 正文共用一个 deadline）——「在 ComfyUI 中打开」的
 * 工作流库核验与同步桥探测共用。
 *
 * 为什么 xfetch 的 timeoutMs 不够：它只护到响应头——xfetch 返回 Response 时自身
 * timer 已在 finally 清掉，之后 200 + Content-Length 已到、正文流停住时 r.text()
 * 会无限等待（本机 ComfyUI /userdata 静态响应实测会挂起），按钮就一直忙。
 *
 * 实现：自管 AbortController，signal 传给底层 fetch（调用方应把 xfetch 的
 * timeoutMs 置 null 透传 signal）；到点 abort 掐断在途请求，两个阶段（等响应头、
 * 读正文）各自与 deadline 竞速兜底——即使底层实现没把 abort 传播到 body，
 * Promise 也保证按时 reject。超时错误含「超时」、不含「取消/abort」字样，
 * 不会被上层当成用户主动停止，也便于调用方按「超时」区分「在线但响应未完成」。
 */

/** 最小 fetch 形状：测试可注入「200 后正文永不结束」的假响应，不依赖真实 ComfyUI */
export type DeadlineFetch = (url: string, init?: RequestInit) => Promise<Response>;

export async function readUnderDeadline<T>(
  fetchImpl: DeadlineFetch,
  url: string,
  timeoutMs: number,
  read: (r: Response) => Promise<T>,
): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  // init.signal 只可能是本函数私有的 ctrl.signal（唯一 abort 源是上面的 timer）：
  // 这里见到 AbortError 必然是超时，不是用户取消，统一转成中文超时错误
  const timeoutErr = () =>
    new Error(
      `请求超时（总时限 ${Math.round(timeoutMs / 1000)} 秒，含响应头与正文读取）：${url.slice(0, 120)}。服务可能在线但响应未完成`,
    );
  const deadline = new Promise<never>((_, reject) => {
    ctrl.signal.addEventListener("abort", () => reject(timeoutErr()), { once: true });
  });
  try {
    const resp = await Promise.race([fetchImpl(url, { cache: "no-store", signal: ctrl.signal }), deadline]);
    // 响应头已到：deadline 继续护 r.text()——abort 一到先 reject，不再等正文
    return await Promise.race([read(resp), deadline]);
  } catch (e) {
    if (e instanceof Error && e.name === "AbortError") throw timeoutErr();
    throw e;
  } finally {
    clearTimeout(timer);
  }
}
