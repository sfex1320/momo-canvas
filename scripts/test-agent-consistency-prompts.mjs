import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const system = path => {
  const source = readFileSync(new URL(path, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
  const match = source.match(/const SYSTEM = `([\s\S]*?)`;/);
  assert.ok(match, `${path} 缺少 SYSTEM`);
  return match[1];
};
const planning = system('../src/core/agentRuntime/runtime.ts');
const supervisor = system('../src/core/agentRuntime/goalSupervisor.ts');
const checks = [
  [planning, '多个任务涉及同一人物、场景、道具或世界设定时，后写任务必须 dependsOn 先确立该设定的任务，或同时依赖一个共同的设定任务，沿用同一姓名、性别、身份与关键设定；只有不共享设定的任务才互相独立并行。'],
  [supervisor, 'complete前核对各实际产物的一致性，包括同一人物的姓名、性别、身份、关键设定及插画与剧本场景；发现不一致不得complete，须用rework指定与先确立设定不一致的项，instruction引用先确立产物中的事实作为统一依据；文字内容无法判断时先用goal.read_output读取全文，媒体则查看证据中的尺寸、文件和检查结果。'],
  [supervisor, '图片、矢量、视频和音频没有文字正文，不要对这些任务调用goal.read_output。'],
  [supervisor, 'MOMO_GOAL_DECISION_PROTOCOL:2\n'],
  [planning, '任务依赖即实际连线，不能漏边。'],
  [planning, 'prompt/note无输入，note无输出，不能作为依赖。'],
  [supervisor, '不得把首批小样或全部task成功当作原目标完成。'],
  [supervisor, '未知结果不能重发；重复或无进展决定会被本地停止。'],
];
for (const [text, expected] of checks) assert.ok(text.includes(expected), `缺少提示词：${expected}`);
assert.ok(supervisor.startsWith('MOMO_GOAL_DECISION_PROTOCOL:2\n'), '协议头必须位于开头');
console.log(`通过 ${checks.length + 1}/${checks.length + 1} 项提示词断言`);
