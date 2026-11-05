import { tool } from "langchain";
import { z } from "zod";

/** 固定、只读的画布快照；本 spike 不读取 Momo 文件或真实画布。 */
export const FIXED_CANVAS_SNAPSHOT = Object.freeze({
  boardId: "spike-board-fixed",
  revision: 1,
  nodes: Object.freeze([
    Object.freeze({ id: "image-1", kind: "image", status: "succeeded" }),
    Object.freeze({ id: "prompt-1", kind: "prompt", status: "ready" }),
  ]),
});

/**
 * 受控 Momo 工具端口的 spike 替身。
 * 只有一个无参数只读方法，返回值始终来自上面的固定快照。
 */
export function createControlledMomoToolPort() {
  const calls = [];
  const port = Object.freeze({
    inspectCanvas: async () => ({
      boardId: FIXED_CANVAS_SNAPSHOT.boardId,
      revision: FIXED_CANVAS_SNAPSHOT.revision,
      nodeCount: FIXED_CANVAS_SNAPSHOT.nodes.length,
      nodes: FIXED_CANVAS_SNAPSHOT.nodes.map((node) => ({ ...node })),
    }),
  });

  const inspectCanvas = tool(
    async () => {
      const result = await port.inspectCanvas();
      calls.push({ tool: "inspectCanvas", boardId: result.boardId, revision: result.revision });
      return JSON.stringify(result);
    },
    {
      name: "inspectCanvas",
      description: "只读查看固定画布快照；不访问文件系统、命令、网络、子 Agent 或生成模型。",
      schema: z.object({}).strict(),
    },
  );

  return { port, inspectCanvas, calls };
}
