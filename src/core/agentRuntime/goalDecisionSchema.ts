import type {GoalDeliveryEvidencePacket} from './goalDeliveryEvidence';
import type { AgentRuntimeRun } from '../types';
import { agentGoalReworkEligible } from './goalReworkEligibility';

type Schema = Record<string, unknown>;
const text = (maxLength: number): Schema => ({ type: 'string', minLength: 1, maxLength });
const idList = (values: string[], maxItems: number): Schema => ({ type: 'array', uniqueItems: true, maxItems: values.length ? maxItems : 0, items: values.length ? { type: 'string', enum: [...new Set(values)] } : { type: 'string' } });
const action = (name: string, properties: Schema = {}, required: string[] = []): Schema => ({ type: 'object', additionalProperties: false,
  required: ['action', 'summary', ...required], properties: { action: { const: name }, summary: text(2400), ...properties } });

/** 来源选项均为原目标逐字子串；超过任一上限整组回退，绝不截取前段丢掉末尾要求。 */
function sourceTextSchema(original: string): Schema {
  const source = { ...text(12000), description: '完整原始目标中逐字一致的非空子串；只追加缺失要求，保留全部既有清单。来源选项不是完整交付清单，仍须覆盖full-goal及全部原约束。' };
  const values = [...new Set([...original.split(/[，,。.;；\r\n]+|\\n/g).map(part => part.trim()).filter(Boolean), original.trim()])].filter(Boolean);
  if (!values.length || values.length > 64 || values.some(value => value.length > 12000) || values.reduce((count, value) => count + value.length, 0) > 6000) return source;
  return { ...source, enum: values };
}

/** 总控决定与首批规划分离；schema只收紧形状，来源、DAG、费用和权限仍由原本地入口核验。 */
export function agentGoalDecisionJsonSchema(run: AgentRuntimeRun, taskSchema: Schema, tools: ReadonlyArray<{ id: string }>, evidence?:GoalDeliveryEvidencePacket): Schema {
  const goal = run.goalSupervisor;
  if (!goal?.enabled) throw Error('原目标未启用总控，不能构造决定协议');
  const wait = action('wait', { question: { type: 'object', additionalProperties: false, required: ['id', 'text', 'options', 'requirementChange'], properties: {
    id: { type: 'string', pattern: '^[A-Za-z][A-Za-z0-9_-]{0,63}$' }, text: text(600), options: { type: 'array', minItems: 1, maxItems: 4, uniqueItems: true, items: text(600) }, requirementChange: { type: 'boolean' },
  } } }, ['question']);
  if (!goal.manifestFrozen) {
    // 新ID有界且不与既有清单冲突；逐ID唯一、原文子串和既有要求不可降级仍由freeze严检。
    const existing = new Set(goal.deliverables.map(d => d.id)), ids: string[] = [], capacity = Math.min(16, Math.max(0, 24 - existing.size));
    for (let index = 1; ids.length < capacity; index++) { const id = `req-extra-${index}`; if (!existing.has(id)) ids.push(id); }
    const decompose = action('decompose', { requirements: { type: 'array', minItems: 1, maxItems: capacity, uniqueItems: true, items: { type: 'object', additionalProperties: false,
      required: ['id', 'title', 'sourceText', 'kind', 'required', 'source'], properties: { id: { type: 'string', enum: ids }, title: text(600), sourceText: sourceTextSchema(goal.originalGoal),
        kind: { enum: ['text', 'image', 'video', 'audio', 'assets', 'layout', 'delivery', 'goal'] }, minCount: { type: 'integer', minimum: 1, maximum: 120 }, scope: { enum: ['board', 'task'] }, required: { const: true }, source: { const: 'original-goal' } },
    } } }, ['requirements']);
    return { type: 'object', anyOf: capacity ? [decompose, wait] : [wait] };
  }
  const originalTasks = (taskSchema.properties as Schema | undefined)?.tasks;
  if (!originalTasks || typeof originalTasks !== 'object' || Array.isArray(originalTasks) || (originalTasks as Schema).type !== 'array') throw Error('原规划任务schema缺失，未放宽追加任务协议');
  // 仅调整本轮追加数量；原任务种类、data、输入、Skill等字段约束完整复用且不改写原schema。
  const tasks = { ...structuredClone(originalTasks as Schema), minItems: 1, maxItems: 8 };
  const variants = [action('continue'), action('append', { tasks }, ['tasks'])];
  const toolIds = [...new Set(tools.map(t => t.id).filter(id => typeof id === 'string' && !!id && id.length <= 128))];
  if (toolIds.length) variants.push(action('tool', { tool: { type: 'string', enum: toolIds }, args: { type: 'object', description: '按目录能力schema传参；本字段不授予确认、费用或额外权限，执行入口另行核验。' } }, ['tool', 'args']));
  const reworkIds = run.tasks.filter(t => agentGoalReworkEligible(run, t.id)).map(t => t.id);
  if (reworkIds.length) variants.push(action('rework', { taskId: { type: 'string', enum: reworkIds }, instruction: text(2400), fixScope: { enum: ['local', 'recompose'] } }, ['taskId', 'instruction']));
  variants.push(wait);
  const deliverables = goal.deliverables.filter(d => d.required).map(d => d.id), taskIds = run.tasks.filter(t => t.status === 'succeeded').map(t => t.id), receiptIds = (goal.toolReceipts ?? []).filter(r => r.status === 'done' && r.result?.kind === 'done').map(r => r.id);
  if(evidence){
    if(evidence.schemaVersion!==1||evidence.runId!==run.id||evidence.boardId!==run.boardId||evidence.revision!==run.revision)throw Error('本次完整证据包归属无效');
    const assessments=Object.fromEntries(evidence.rows.map(row=>[row.id,{type:'object',additionalProperties:false,required:['candidateIds','verdict','reason'],properties:{candidateIds:{type:'array',uniqueItems:true,maxItems:row.candidateIds.length,items:row.candidateIds.length?{type:'string',enum:row.candidateIds}:{type:'string'}},verdict:{enum:['supported','unverified','ambiguous']},reason:text(1200)}}]));
    variants.push(action('complete',{evidenceSchemaVersion:{const:1},evidenceFingerprint:{const:evidence.sourceFingerprint},assessments:{type:'object',additionalProperties:false,required:[...evidence.requiredIds],properties:assessments}},['evidenceSchemaVersion','evidenceFingerprint','assessments']));
  }else{
  variants.push(action('complete', { coverage: { type: 'array', minItems: 1, maxItems: 24, uniqueItems: true, items: { type: 'object', additionalProperties: false, required: ['deliverableId', 'taskIds', 'evidence'], properties: {
    deliverableId: { type: 'string', enum: deliverables }, taskIds: idList(taskIds, 32), toolReceiptIds: idList(receiptIds, 16), evidence: text(1200),
  } } } }, ['coverage']));
  }
  return { type: 'object', anyOf: variants };
}
