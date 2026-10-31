import { useEffect, useState } from "react";
import { useAgent } from "../../core/stores/agentStore";
import { useVoiceDraft } from "../../core/stores/voiceDraftStore";
import { applyVoiceDraft } from "../../core/voiceDraft";
import { finishVoiceInput, stopVoiceCall, subscribeVoice, voiceState } from "../../core/voiceChat";
import "./voiceDraft.css";

/** 听写自动整理后的可恢复审阅；不会发送消息或启动生成。 */
export function VoiceDraftReview() {
  const [voice, setVoice] = useState(voiceState);
  useEffect(() => subscribeVoice(setVoice), []);
  const draft = useVoiceDraft(s => s.draft);
  const conversationId = useAgent(s => s.conversationId);
  const epoch = useAgent(s => s.epoch);
  const running = useAgent(s => s.running);
  const busy = voice.mode === "dictation" && voice.phase !== "idle";
  const entry = draft?.conversationId === conversationId && draft.epoch === epoch ? draft : null;
  if (!busy && !entry) return null;
  const seconds = Math.floor((voice.elapsedMs ?? 0) / 1000);
  return <section className="ag-voice-draft" aria-label="语音听写审阅">
    {busy && <div className="ag-voice-draft-progress" role="status">
      <strong>{voice.phase === "listening" ? `正在听写 ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}` : voice.phase === "recognizing" ? "正在识别语音…" : "正在校对并整理…"}</strong>
      <span>{voice.phase === "listening" ? "停顿不会结束，最长约 3 分钟；说完请点结束。" : "原文会保留，整理完成后填入输入框，由你发送。"}</span>
      <div className="ag-voice-draft-actions">
        {voice.phase === "listening" && <button className="btn primary sm" onClick={finishVoiceInput}>结束听写</button>}
        <button className="btn sm" onClick={stopVoiceCall}>{voice.phase === "polishing" ? "取消整理" : "取消听写"}</button>
      </div>
    </div>}
    {entry && (!busy || voice.phase === "polishing") && <>
      <div className="ag-voice-draft-heading"><strong>语音听写</strong>
        {!busy && <button className="btn ghost sm" onClick={() => useVoiceDraft.setState({ draft: null })} aria-label="关闭听写审阅">关闭</button>}
      </div>
      {entry.warning && <p className="ag-voice-draft-warning" role="status">{entry.warning}</p>}
      <details><summary>识别原文</summary><div className="ag-voice-draft-text">{entry.raw}</div></details>
      <details open><summary>{entry.polished && !entry.warning ? "整理稿" : "简体稿"}</summary><div className="ag-voice-draft-text">{entry.polished ?? entry.normalized}</div></details>
      <div className="ag-voice-draft-actions">
        <button className="btn sm" disabled={busy || running} onClick={() => applyVoiceDraft("polished")}>采用整理稿</button>
        <button className="btn ghost sm" disabled={busy || running} onClick={() => applyVoiceDraft("raw")}>恢复识别原文</button>
      </div>
      {!busy && <p className="ag-voice-draft-note">请核对专有名称；已编辑的输入会保留，采用时追加。恢复仅限当前听写。</p>}
    </>}
  </section>;
}
