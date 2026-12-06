import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validateH3Segment, H3_VALIDATORS } from '../src/core/studio/validators/index.ts';
import { isOfficialH3Prompt } from '../src/core/studio/h3Official.ts';
import { validateZhAgainstEn } from '../src/core/studio/h3BilingualCore.ts';
const en = `subject_definitions:
<Subject 1> is the woman in <Picture 1>.
summary:
The woman opens the door.
retention_analysis:
<Subject 1>: fully preserved.
detailed_description:
Continuity mode: opening.
Spatial lock: Camera faces north; the door is on the right.
Continuity bridge in: The woman holds the key in her right hand.
From 00:00.000 to 00:03.000, <Subject 1> (S1) looks toward the door and says, <d>[Chinese]我们出发吧。</d>
From 00:03.000 to 00:06.000, <Subject 1> pushes the door open with her left hand.
Continuity bridge out: The woman remains inside with the door half open.
overall_soundscape:
Quiet room tone.
non_diegetic_music:
None.`;
const zh = en.replace('The woman opens the door.', '女人推门。');
const input = {executionEn:en,reviewZh:zh,durationSec:6,pictureCount:1,pictureCapacity:3};
const issues = (patch={}, options={}) => validateH3Segment({...input,...patch}, options);
const has = (id, patch) => issues(patch).some(p=>p.validatorId===id && p.severity==='error');
assert.deepEqual(issues(), []);
assert.equal(H3_VALIDATORS.length, 7);
const structureFunction=H3_VALIDATORS[0].validate; assert(structureFunction({...input,executionEn:'bad'}).some(p=>p.ruleId==='H3-STRUCTURE'));
assert.equal(isOfficialH3Prompt(en), true);
for (const bad of ['Purpose: private\n'+en, en.replace('summary:', 'summaries:'), en+'\nsummary:\nAgain.']) {
  assert.equal(isOfficialH3Prompt(bad), false);
  assert(has('h3-structure',{executionEn:bad}));
}
assert.deepEqual(issues({executionEn:'<<<PROMPT_START>>>\n'+en+'\n<<<PROMPT_END>>>'}), []);
assert(has('h3-structure',{executionEn:'<<<PROMPT_START>>>\n'+en}));
assert(has('h3-subjects',{executionEn:en.replaceAll('<Subject 1>','<Subject 2>')}));
assert(has('h3-subjects',{executionEn:en.replace('pushes the door','<Subject 3> pushes the door')}));
assert(has('h3-subjects',{executionEn:en.replace('(S1)','(S2)')}));
assert(has('h3-subjects',{executionEn:en.replace('summary:', '<Subject 1> repeated definition.\nsummary:')}));
assert(has('h3-pictures',{executionEn:en.replace('<Picture 1>','<Picture 2>')}));
assert(has('h3-pictures',{pictureCount:2}));
assert(has('h3-pictures',{pictureCapacity:0}));
assert(has('h3-pictures',{executionEn:en.replace('<Picture 1>','<Picture 10>')}));
assert(has('h3-timeline',{executionEn:en.replace('From 00:03.000','From 00:04.000')}));
assert(has('h3-timeline',{executionEn:en.replace('From 00:03.000','From 00:02.000')}));
assert(has('h3-timeline',{executionEn:en.replace('00:06.000','00:05.000')}));
assert(has('h3-timeline',{executionEn:en.replaceAll('00:00.000','0ms').replaceAll('00:03.000','3000ms').replaceAll('00:06.000','6000ms')}));
assert(has('h3-duration',{durationSec:15}));
assert(has('h3-duration',{durationSec:4}));
assert(has('h3-duration',{durationSec:6.5}));
assert(!has('h3-duration',{durationSec:6.5,supportsFractionalDuration:true}));
assert(has('h3-duration',{videoDurationSec:7}));
assert(has('h3-dialogue',{reviewZh:zh.replace('我们出发吧。','走吧。')}));
assert.equal(validateZhAgainstEn(zh,en).length, 0);
assert(has('h3-dialogue',{executionEn:en.replace('[Chinese]','[S1]')}));
assert(has('h3-dialogue',{executionEn:en.replace('(S1)','')}));
assert(has('h3-dialogue',{reviewZh:undefined,executionEn:en.replace('The woman opens the door.','<d>[Chinese]额外台词。</d> The woman opens the door.')}));
assert(has('h3-dialogue',{timeline:[{startMs:0,endMs:3000,dialogue:'S2: 我们出发吧。'},{startMs:3000,endMs:6000}]}));
assert(!has('h3-dialogue',{timeline:[{startMs:0,endMs:3000,dialogue:'S1: 我们出发吧。'},{startMs:3000,endMs:6000}]}));
assert(has('h3-language',{executionEn:en.replace('Quiet room tone.','房间安静。')}));
assert(has('h3-language',{executionEn:en.replace('Quiet room tone.','nodeId: agent_123')}));
assert(has('h3-language',{executionEn:en.replace('Quiet room tone.','quality=max, model=MiniMax H3')}));
assert(!has('h3-language',{executionEn:en.replace('Quiet room tone.','A sign displays the visible text "出口".')}));
const disabled = Object.fromEntries(H3_VALIDATORS.map(v=>[v.id,false]));
assert.deepEqual(issues({executionEn:'bad'},{enabled:disabled}), []);
assert(issues({executionEn:'bad'},{enabled:disabled,required:['h3-structure']}).some(p=>p.ruleId==='H3-STRUCTURE'));
assert(issues({}, {required:['unknown-plugin']}).some(p=>p.severity==='warning' && p.message.includes('unknown-plugin')));
assert(issues({executionEn:en.replace('Quiet room tone.','nodeId: n_123')}).every(p=>p.ruleId && p.message && p.line>0));
assert.equal(issues({executionEn:en.replace('Quiet room tone.','nodeId: n_123')}).find(p=>p.validatorId==='h3-language').line,en.split('\n').findIndex(l=>l==='Quiet room tone.')+1);
const official = readFileSync(new URL('./qa/fixtures/ux-h-validators/ref-en.txt',import.meta.url),'utf8');
const sample = official.match(/```text\s*\n(subject_definitions:[\s\S]*?)\n```/)[1];
const sampleIssues = validateH3Segment({executionEn:sample,durationSec:8,pictureCount:4,pictureCapacity:5},{enabled:{'h3-timeline':false}});
assert.deepEqual(sampleIssues, [], '官方完整 Ref2VA 示例通过除项目时间区间外的规则');
const baseEn='integrated_multimodal_description:\n00:00.000-00:06.000 A woman (S1) says, <d>[Chinese]出发。</d> She closes her lips.\noverall_soundscape:\nQuiet room tone.\nnon_diegetic_music:\nNone.';
const baseZh=baseEn.replace('A woman','一位女性');
assert.deepEqual(validateH3Segment({executionEn:baseEn,reviewZh:baseZh,durationSec:6,pictureCount:0,promptMode:'t2v'}),[],'有效T2VA三段稿不被Ref2VA结构与中文六段检查误拒');
const imageEn=baseEn.replace('A woman','The woman from <Picture 1>');
assert.deepEqual(validateH3Segment({executionEn:imageEn,reviewZh:imageEn,durationSec:6,pictureCount:1,pictureCapacity:1,promptMode:'i2v'}),[],'有效I2VA首帧Picture计入实际图片槽');
assert(validateH3Segment({executionEn:baseEn.replace('00:06.000','00:05.000'),durationSec:6,pictureCount:0,promptMode:'t2v'}).some(p=>p.ruleId==='H3-TIMELINE-END'));
assert(validateH3Segment({executionEn:baseEn,reviewZh:baseZh.replace('出发。','走。'),durationSec:6,pictureCount:0,promptMode:'t2v'}).some(p=>p.ruleId==='H3-DIALOGUE-BILINGUAL'));
assert(validateH3Segment({executionEn:'Purpose: private\n'+baseEn,durationSec:6,pictureCount:0,promptMode:'t2v'}).some(p=>p.ruleId==='H3-STRUCTURE'));
console.log('H3 validators: all seven rules, official example, switches, required declarations and compatibility passed.');







