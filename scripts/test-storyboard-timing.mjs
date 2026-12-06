import assert from "node:assert/strict";
import { test } from "node:test";
import { storyboardDuration, timeStoryboardShots } from "../src/core/storyboardTiming.ts";
import { removeStoryboardShot, reorderStoryboard } from "../src/core/storyboardOrder.ts";

test("旧分镜从时间范围恢复各镜时长，空值采用项目默认", () => {
  assert.equal(storyboardDuration({ time: "0-2.5秒" }, 5), 2.5);
  assert.equal(storyboardDuration({ time: "2.5–9秒" }, 5), 6.5);
  assert.equal(storyboardDuration({ time: "无时间", durationSec: 3 }, 5), 3);
  assert.equal(storyboardDuration({ time: "4-2秒", durationSec: Infinity }, 5), 5);
  assert.equal(storyboardDuration({ time: "无时间" }, NaN), 5);
});

test("调整镜头顺序保留各镜时长、素材和身份，并连续计算时间码", () => {
  const source = [{ id: "b", assetId: "second", time: "2.25-9秒" }, { id: "a", time: "0-2.25秒" }];
  const timed = timeStoryboardShots(source, 5);
  assert.deepEqual(timed, [
    { id: "b", assetId: "second", time: "0-6.75秒", durationSec: 6.75 },
    { id: "a", time: "6.75-9秒", durationSec: 2.25 },
  ]);
  assert.equal(source[0].time, "2.25-9秒");
  assert.deepEqual(timeStoryboardShots(timed, 5), timed);
});

test("混合旧分镜调序后保留不同的时长，删除只移除该镜对应的出线", () => {
  const shots = [{ prompt: "a", time: "0-2.5秒" }, { prompt: "b", time: "2.5-10秒", durationSec: 6 }];
  const edges = [
    { source: "story", sourceHandle: "shot-0", target: "shot-a" },
    { source: "story", sourceHandle: "shot-1", target: "shot-b" },
    { source: "story", sourceHandle: "out", target: "all" },
    { source: "other", sourceHandle: "shot-0", target: "other" },
  ];
  const moved = reorderStoryboard("story", timeStoryboardShots(shots, 5), edges, 0, 1);
  const timed = timeStoryboardShots(moved.shots, 5);
  assert.deepEqual(timed.map(({ prompt, time }) => [prompt, time]), [["b", "0-6秒"], ["a", "6-8.5秒"]]);
  assert.deepEqual(moved.edges.slice(0, 2).map(edge => edge.sourceHandle), ["shot-1", "shot-0"]);
  const removed = removeStoryboardShot("story", timed, moved.edges, 0);
  assert.deepEqual(removed.edges.map(edge => [edge.target, edge.sourceHandle]), [["shot-a", "shot-0"], ["all", "out"], ["other", "shot-0"]]);
  assert.equal(timeStoryboardShots(removed.shots, 5)[0].time, "0-2.5秒");
});
