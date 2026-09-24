/** SSE/NDJSON 共用的有界流读取：停止立即释放连接，空闲超时不误判为用户取消。 */
export async function readStreamLines(resp: Response, onLine: (line: string) => boolean | void, signal?: AbortSignal) {
  if (!resp.body) throw new Error("模型未返回流式响应");
  signal?.throwIfAborted();
  const reader = resp.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopError: unknown;
  let rejectStop: (reason: unknown) => void = () => {};
  const stopped = new Promise<never>((_, reject) => { rejectStop = reject; });
  const stop = (reason: unknown) => {
    stopError = reason;
    rejectStop(reason);
    void reader.cancel().catch(() => {});
  };
  const abort = () => stop(signal?.reason ?? new DOMException("已取消", "AbortError"));
  signal?.addEventListener("abort", abort, { once: true });
  try {
    for (;;) {
      timer = setTimeout(() => stop(new Error("模型流式响应超时（90 秒没有新内容），请稍后重试")), 90_000);
      const { done, value } = await Promise.race([reader.read(), stopped]);
      clearTimeout(timer);
      if (stopError) throw stopError;
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      const lines = buf.split("\n");
      buf = lines.pop() ?? "";
      if (buf.length > 2_000_000) throw new Error("模型流式响应格式异常，单行内容过长");
      for (const line of lines) if (onLine(line) === true) return;
    }
    buf += decoder.decode();
    if (buf) onLine(buf);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
    void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

/** 语法噪声可略过，服务端显式错误必须报告，不能把已输出的半句当作成功。 */
export function streamPayload(line: string): any {
  let value;
  try { value = JSON.parse(line); } catch { return undefined; }
  if (value?.error) {
    const message = typeof value.error === "string" ? value.error : value.error.message;
    throw new Error(`模型流式响应失败：${String(message ?? "服务端返回错误").slice(0, 400)}`);
  }
  return value;
}
