import {trackRunCommand} from './runControl';
import { useAgent } from "./stores/agentStore";
import { useVoiceDraft } from "./stores/voiceDraftStore";
import { resolveModelCard } from "./stores/settingsStore";
import { chatStream } from "./services/llm";
import { cleanPromptOutput } from "./promptOutput";
import { appendVoiceText, normalizeVoiceText, simplifyVoiceText, voiceCorrectionIssue, VOICE_CORRECTION_SYSTEM } from "./voiceText";

let draftSequence = 0;

/** 使用当前选中的对话模型，独立请求，不污染持续对话上下文，也不切换后备服务商。 */
export async function correctVoiceText(raw: string, signal: AbortSignal): Promise<{ text: string; warning?: string }> {
  return trackRunCommand('语音整理',{scope:'global',editView:'assistant'},async()=>{
  const normalized = normalizeVoiceText(raw);
  signal.throwIfAborted();
  try {
    const agent = useAgent.getState();
    const result = await chatStream(resolveModelCard("chat", agent.modelId), [{ role: "user", text: normalized }], {
      system: VOICE_CORRECTION_SYSTEM,
      signal,
      disableThinking: !agent.thinkingOn,
      builtinSearch: false,
    });
    signal.throwIfAborted();
    const text = simplifyVoiceText(cleanPromptOutput(result.text));
    const warning = voiceCorrectionIssue(normalized, text);
    return { text: warning ? normalized : text, warning };
  } catch (error) {
    signal.throwIfAborted();
    // 原文仍在审阅卡；不在日志暴露识别内容或服务返回正文。
    return { text: normalized, warning: "AI 整理未完成，已保留识别原文；可使用简体稿或重试录音" };
  }

  });
}

/** 原文/整理稿互换只替换本轮自动写入的部分；人工编辑过的输入绝不覆写。 */
export function applyVoiceDraft(source: "raw" | "polished", automatic = false): boolean {
  const entry = useVoiceDraft.getState().draft;
  const agent = useAgent.getState();
  if (!entry || agent.conversationId !== entry.conversationId || agent.epoch !== entry.epoch) return false;
  const text = source === "raw" ? entry.raw : entry.polished ?? entry.normalized;
  const unchanged = agent.draft === (entry.appliedDraft ?? entry.baseline);
  if (automatic && !unchanged) return false;
  const baseline = unchanged ? entry.baseline : agent.draft;
  const next = appendVoiceText(baseline, text);
  agent.setDraft(next);
  useVoiceDraft.setState({ draft: { ...entry, appliedDraft: next, baseline } });
  return true;
}

export async function prepareVoiceDraft(raw: string, baseline: string, epoch: number, conversationId: string, signal: AbortSignal): Promise<void> {
  signal.throwIfAborted();
  const id = ++draftSequence;
  useVoiceDraft.setState({ draft: { id, raw, normalized: normalizeVoiceText(raw), status: "polishing", baseline, epoch, conversationId } });
  const result = await correctVoiceText(raw, signal);
  signal.throwIfAborted();
  const entry = useVoiceDraft.getState().draft;
  const agent = useAgent.getState();
  if (entry?.id !== id || agent.epoch !== epoch || agent.conversationId !== conversationId) return;
  useVoiceDraft.setState({ draft: { ...entry, polished: result.text, warning: result.warning, status: "ready" } });
  if (!applyVoiceDraft("polished", true)) {
    const current = useVoiceDraft.getState().draft;
    if (current) useVoiceDraft.setState({ draft: { ...current, warning: [current.warning, "输入框已编辑，整理稿保留在此，采用时追加到当前内容"].filter(Boolean).join("；") } });
  }
}

export function cancelVoiceDraftPolish(): void {
  const entry = useVoiceDraft.getState().draft;
  if (entry?.status === "polishing") useVoiceDraft.setState({ draft: { ...entry, status: "ready", warning: "已取消整理，识别原文仍可使用" } });
}

/** 连续通话遇到人工输入冲突时停止自动发送，把本轮语音留下供采用。 */
export function retainVoiceCallDraft(raw: string, polished: string): void {
  const agent = useAgent.getState();
  useVoiceDraft.setState({ draft: {
    id: ++draftSequence, raw, normalized: normalizeVoiceText(raw), polished, status: "ready",
    baseline: agent.draft, conversationId: agent.conversationId, epoch: agent.epoch,
    warning: "输入框已有人工内容，通话已停止；本轮语音保留在此，采用时追加",
  } });
}
