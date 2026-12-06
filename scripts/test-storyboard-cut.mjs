import assert from "node:assert/strict";
import { test } from "node:test";
import { handoffStoryboardCuts } from "../src/core/storyboardCut.ts";

const shot = (id, prompt, video) => ({ id, prompt, durationSec: 5, line: "原对白", ...(video ? { video } : {}) });
const ids = () => { let i = 0; return () => `id-${++i}`; };

test("按分镜顺序交出草稿，选片使用实测片长，未选片保留为空", () => {
  const result = handoffStoryboardCuts([], "scene-1", [shot("a", "开门", { id: "video-a", durationSec: 3.25 }), shot("b", "街景")], ids(), 10);
  const [first, second] = result.scenes[0].segments;
  assert.deepEqual([first.storyboardShotId, second.storyboardShotId], ["a", "b"]);
  assert.equal(first.summary, "开门");
  assert.equal(first.durationSec, 3.25);
  assert.equal(first.takes[0].assetId, "video-a");
  assert.equal(first.approvedTakeId, first.takes[0].id);
  assert.deepEqual(first.dialogue, ["原对白"]);
  assert.equal(second.durationSec, 5);
  assert.equal(second.approvedTakeId, undefined);
});

test("补交新镜头和未选片时保留编辑决定，重复同步不会复制素材或替换原采用版本", () => {
  const nextId = ids();
  const first = handoffStoryboardCuts([], "scene", [shot("a", "开门", { id: "video-a", durationSec: 3 }), shot("b", "街景")], nextId, 10);
  const scene = first.scenes[0];
  const edited = { ...scene.segments[0], summary: "剪辑师改的标题" };
  const source = [{ ...scene, segments: [scene.segments[1], edited] }];
  const incoming = [shot("a", "不自动改的标题", { id: "changed-video", durationSec: 9 }), shot("b", "街景", { id: "video-b", durationSec: 4 }), shot("c", "特写")];
  const updated = handoffStoryboardCuts(source, "scene", incoming, nextId, 20);
  assert.equal(updated.scenes[0].segments[1], edited);
  assert.equal(updated.scenes[0].segments[0].takes[0].assetId, "video-b");
  assert.deepEqual(updated.scenes[0].segments.map(segment => segment.storyboardShotId), ["b", "a", "c"]);
  assert.equal(updated.keptVersions, 1);
  assert.equal(handoffStoryboardCuts(updated.scenes, "scene", incoming, nextId, 30).scenes, updated.scenes);
});

test("无效媒体时长不会生成假片段或部分写回", () => {
  assert.throws(() => handoffStoryboardCuts([], "scene", [shot("a", "无效", { id: "video", durationSec: NaN })], ids(), 10), /片长/);
});
