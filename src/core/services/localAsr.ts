import { invoke } from "@tauri-apps/api/core";
import type { AsrReq } from "./asr";
import { prepareAsrWav } from "./asrWav";

export async function transcribeLocal(modelId: string, req: AsrReq): Promise<string> {
  req.signal?.throwIfAborted();
  const wav = await prepareAsrWav(req.audio);
  req.signal?.throwIfAborted();
  const taskId = crypto.randomUUID();
  const cancel = () => { void invoke("local_asr_cancel", { taskId }).catch(() => {}); };
  req.signal?.addEventListener("abort", cancel, { once: true });
  try {
    const text = await invoke<string>("local_asr_transcribe", {
      taskId, modelId, wav: Array.from(wav), language: req.lang || "auto", hint: req.hint,
    });
    req.signal?.throwIfAborted();
    return text;
  } finally { req.signal?.removeEventListener("abort", cancel); }
}
