/* Encode sampled scene frames at their timeline timestamps, independent of rendering speed. */
window.JJPrevisExport = {
  async encode({ width, height, fps, duration, renderFrame, onProgress, signal }) {
    if (!window.VideoEncoder) throw Error('此运行环境缺少视频编码器，请使用新版 WebView2 或 Chrome。');
    const common = { width, height, framerate: fps, bitrate: 4_000_000, latencyMode: 'realtime' };
    const macroblocks=Math.ceil(width/16)*Math.ceil(height/16);
    const avcLevel=macroblocks>8192?'32':macroblocks>3600?'2a':'1f';
    const candidates = [
      { format: 'avc', config: { ...common, codec: 'avc1.4200'+avcLevel, avc: { format: 'avc' } } },
      { format: 'vp9', config: { ...common, codec: 'vp09.00.10.08' } },
    ];
    let choice;
    for (const candidate of candidates) {
      if ((await VideoEncoder.isConfigSupported(candidate.config)).supported) { choice = candidate; break; }
    }
    if (!choice) throw Error('当前系统没有可用的 H.264 或 VP9 视频编码器。');
    signal?.throwIfAborted();
    const target = new Mp4Muxer.ArrayBufferTarget();
    const muxer = new Mp4Muxer.Muxer({ target, fastStart: 'in-memory', video: { codec: choice.format, width, height, frameRate: fps } });
    let error;
    const encoder = new VideoEncoder({
      output(chunk, metadata) { try { muxer.addVideoChunk(chunk, metadata); } catch (e) { error = e; } },
      error(e) { error = e; },
    });
    const canvas = document.createElement('canvas');
    canvas.width = width; canvas.height = height;
    const frames = Math.max(1, Math.round(duration * fps));
    const close = () => { if (encoder.state !== 'closed') encoder.close(); };
    signal?.addEventListener('abort', close, { once: true });
    try {
      encoder.configure(choice.config);
      for (let i = 0; i < frames; i++) {
        signal?.throwIfAborted();
        if (error) throw error;
        renderFrame(i / fps, canvas);
        const timestamp = Math.round(i * 1e6 / fps);
        const frame = new VideoFrame(canvas, { timestamp, duration: Math.round((i + 1) * 1e6 / fps) - timestamp });
        try { encoder.encode(frame, { keyFrame: i % fps === 0 }); } finally { frame.close(); }
        if (encoder.encodeQueueSize > 4 || i % 8 === 0) {
          await encoder.flush();
          onProgress?.((i + 1) / frames, choice.format);
          await new Promise(resolve => setTimeout(resolve, 0));
        }
      }
      await encoder.flush();
      if (error) throw error;
      muxer.finalize();
      return new Blob([target.buffer], { type: 'video/mp4' });
    } finally {
      signal?.removeEventListener('abort', close); close(); canvas.width = canvas.height = 0;
    }
  }
};
