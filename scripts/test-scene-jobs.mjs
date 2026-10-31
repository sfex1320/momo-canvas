import assert from 'node:assert/strict';
import {SceneJobGate} from '../src/core/sceneComposite/jobs.ts';

// 延迟任务完成时只允许原输入、原画布、当前代次写回。
const gate=new SceneJobGate();let fingerprint='board-a:input-a';
const first=gate.begin('node',fingerprint,()=>fingerprint);
assert.equal(first.current(),true);
fingerprint='board-a:input-b';assert.equal(first.current(),false,'改图后旧结果无权采用');
const second=gate.begin('node',fingerprint,()=>fingerprint);
assert.equal(first.signal.aborted,true,'新任务终止同节点旧任务');
first.finish();assert.equal(second.current(),true,'旧任务清理不能销毁新任务');
fingerprint='board-b:input-b';assert.equal(second.current(),false,'切画布不能写入');
fingerprint='board-a:input-b';const ctrl=new AbortController();
const third=gate.begin('node',fingerprint,()=>fingerprint,ctrl.signal);ctrl.abort();
assert.equal(third.current(),false);assert.equal(third.signal.aborted,true);
const fourth=gate.begin('node',fingerprint,()=>undefined);
assert.equal(fourth.current(),false,'已删除节点不得写回');fourth.finish();
const fifth=gate.begin('node',fingerprint,()=>fingerprint);gate.cancel('node');
assert.equal(fifth.current(),false);
console.log('通过：换图、换画布、重入、旧任务收尾、外部取消与节点删除的回调隔离。');
