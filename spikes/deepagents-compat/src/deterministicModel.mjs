import { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { AIMessage, ToolMessage } from "@langchain/core/messages";

export const DETERMINISTIC_MODEL_SPEC = "momo:deterministic";

/**
 * 只按消息中是否已有 ToolMessage 决定下一步的本地模型。
 * 它不发请求、不读取密钥，也不代表真实 LLM 能力。
 */
export class DeterministicToolModel extends BaseChatModel {
  constructor(observation) {
    super({});
    this.observation = observation;
    // Deep Agents 用该标识查找本 spike 注册的受限 harness profile。
    this.modelName = DETERMINISTIC_MODEL_SPEC;
  }

  _llmType() {
    return "momo-deterministic-no-network";
  }

  _combineLLMOutput() {
    return [];
  }

  bindTools(tools) {
    this.observation.boundToolNames = tools.map((entry) => entry.name);
    this.observation.bindCount += 1;
    return this;
  }

  async _generate(messages) {
    this.observation.modelCalls += 1;
    const hasToolResult = messages.some((message) =>
      ToolMessage.isInstance(message) || message.getType?.() === "tool",
    );
    const message = hasToolResult
      ? new AIMessage({ content: "固定画布读取完成（确定性模型）", id: "final-message" })
      : new AIMessage({
          content: "准备读取固定画布（确定性模型）",
          id: "tool-call-message",
          tool_calls: [{
            name: "inspectCanvas",
            args: {},
            id: "inspect-call-1",
            type: "tool_call",
          }],
        });
    return {
      generations: [{ text: message.text, message }],
      llmOutput: { deterministic: true, network: false },
    };
  }
}
