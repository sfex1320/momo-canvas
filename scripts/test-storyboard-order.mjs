import assert from "node:assert/strict";
import { test } from "node:test";
import { reorderStoryboard } from "../src/core/storyboardOrder.ts";

const shots = [
  { time: "0-3秒", prompt: "开门", line: "你好" },
  { time: "3-7秒", prompt: "街景" },
  { time: "7-9秒", prompt: "近景" },
];
const edges = [
  { id: "first", source: "board-story", target: "generate-1", sourceHandle: "shot-0" },
  { id: "middle", source: "board-story", target: "generate-2", sourceHandle: "shot-1" },
  { id: "other", source: "other-story", target: "generate-3", sourceHandle: "shot-0" },
  { id: "default", source: "board-story", target: "generate-4", sourceHandle: null },
];

test("故事板移动镜头后，画布连接仍引用原镜头", () => {
  const reordered = reorderStoryboard("board-story", shots, edges, 0, 2);
  assert.ok(reordered);
  assert.deepEqual(reordered.shots.map(shot => shot.prompt), ["街景", "近景", "开门"]);
  assert.equal(reordered.shots[2].line, "你好");
  assert.deepEqual(reordered.shots.map(shot => shot.time), shots.map(shot => shot.time));
  assert.deepEqual(reordered.edges.map(edge => edge.sourceHandle), ["shot-2", "shot-0", "shot-0", null]);
  assert.equal(reordered.edges[2], edges[2]);
  assert.equal(reordered.edges[3], edges[3]);
  assert.equal(edges[0].sourceHandle, "shot-0");
});

test("同位置与无效位置没有画布改动", () => {
  assert.equal(reorderStoryboard("board-story", shots, edges, 0, 0), undefined);
  assert.equal(reorderStoryboard("board-story", shots, edges, 0, 3), undefined);
  assert.equal(reorderStoryboard("board-story", shots, edges, -1, 0), undefined);
  assert.equal(reorderStoryboard("board-story", shots, edges, 1.5, 0), undefined);
});
