import type { ImageRequestTiming } from '../types';

/** Report the receive phase separately from reference preparation. The body may arrive long after the HTTP headers. */
export async function readImageResponseJson(response: Response, progress?: (message: string) => void, signal?: AbortSignal, timing?: ImageRequestTiming) {
  signal?.throwIfAborted();
  if ((!progress && !timing) || !response.body?.pipeThrough) return response.json();
  const total = response.headers.get('content-encoding') ? 0 : Number(response.headers.get('content-length')) || 0;
  const format = (bytes: number) => (bytes / 1048576).toFixed(1);
  let received = 0, lastByte = Date.now(), lastReport = 0;
  const started = performance.now();
  let previous = started, firstChunkMs = 0, maxGapMs = 0, finished = started, chunks = 0;
  const report = () => {
    const idle = Math.floor((Date.now() - lastByte) / 1000);
    const amount = total > 0 ? `${format(received)} / ${format(total)} MiB` : `${format(received)} MiB`;
    progress?.(`已收到服务商响应，正在接收结果 · ${amount}${idle >= 15 ? ` · ${idle} 秒未收到新数据` : ''}`);
    lastReport = Date.now();
  };
  report();
  const timer = progress ? setInterval(report, 5000) : undefined;
  try {
    const stream = response.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        const now = performance.now();
        if (chunks++ === 0) firstChunkMs = now - started;
        else maxGapMs = Math.max(maxGapMs, now - previous);
        previous = now;
        received += chunk.byteLength;
        lastByte = Date.now();
        if (lastByte - lastReport >= 500) report();
        controller.enqueue(chunk);
      },
      flush() { finished = performance.now(); },
    }), signal ? { signal } : undefined);
    const json = await new Response(stream).json();
    if (timing && received > (timing.largestBody?.bytes ?? 0)) {
      timing.largestBody = { bytes: received, chunks, firstChunkMs, maxGapMs, streamMs: finished - started, parseMs: performance.now() - finished };
    }
    progress?.('结果已接收，正在解析并保存图片');
    return json;
  } finally {
    clearInterval(timer);
  }
}
