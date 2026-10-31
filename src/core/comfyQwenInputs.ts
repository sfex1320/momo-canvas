import type {ComfyWfNode} from './types';

type Workflow = Record<string, ComfyWfNode>;
const connection = (v: unknown): v is [string, number] => Array.isArray(v) && v.length === 2 && typeof v[1] === 'number';

/** 已安装的 Qwen 2.1 统一编码器声明十个可选参考槽。只改本次提交副本。 */
export function prepareQwenImageInputs(wf: Workflow): {id: string; label: string}[] {
  const entries: {id: string; label: string}[] = [];
  for (const [nid, node] of Object.entries(wf)) {
    if (node.class_type !== 'Qwen21UnifiedEncode') continue;
    const mode = node.inputs.mode;
    const pe = connection(mode) && mode[1] === 1 && wf[mode[0]]?.class_type === 'Qwen21PEWorkbench' ? wf[mode[0]] : undefined;
    for (let i = 1; i <= 10; i++) {
      const key = `image_${i}`;
      let link = node.inputs[key];
      if (link == null) {
        // 复用 PE 已有的同号参考入口；两个阶段必须看到相同的图片和编号。
        link = pe?.inputs[key];
        if (link == null) {
          let id = `momo_qwen_${nid}_${String(i).padStart(2, '0')}`;
          while (wf[id]) id += '_';
          wf[id] = {class_type:'LoadImage', inputs:{image:''}, _meta:{title:`参考图 ${i}`}};
          link = [id, 0];
        }
        node.inputs[key] = link;
      }
      if (pe) pe.inputs[key] = link;
      if (connection(link) && /^LoadImage$/i.test(wf[link[0]]?.class_type ?? '')) entries.push({id:link[0], label:`参考图 ${i}`});
      if (i === 1) {
        const width = node.inputs.width;
        const canvas = connection(width) && wf[width[0]]?.class_type === 'Qwen21Canvas' ? wf[width[0]] : undefined;
        if (canvas && canvas.inputs.image == null) canvas.inputs.image = link;
      }
    }
  }
  return entries.filter((entry,index) => entries.findIndex(x=>x.id===entry.id)===index);
}

/** 空槽已被旁路后再决定任务，断开全部参考图也会回到文生图。 */
export function syncQwenImageMode(wf: Workflow, manualTasks: Record<string, string | number | boolean> = {}): void {
  for (const [nid, node] of Object.entries(wf)) {
    if (node.class_type !== 'Qwen21UnifiedEncode') continue;
    const indices = Array.from({length:10},(_,i)=>i+1).filter(i=>connection(node.inputs[`image_${i}`]));
    if (indices.some((value,index)=>value!==index+1)) throw new Error('Qwen 2.1 参考图必须从图 1 连续映射，请检查输入映射中的无图空位');
    const task = indices.length > 1 ? '多图编辑' : indices.length ? '单图编辑' : '文生图';
    const mode = node.inputs.mode;
    if (connection(mode)) {
      const pe = wf[mode[0]];
      if (mode[1] !== 1 || pe?.class_type !== 'Qwen21PEWorkbench') throw new Error('Qwen 2.1 任务由其他节点控制，无法自动切换，请使用统一工作台的任务入口');
      const manual = manualTasks[`${mode[0]}.task`];
      if (typeof manual === 'string' && manual !== task) throw new Error(`手动任务「${manual}」与当前 ${indices.length} 张参考图不匹配，应选择「${task}」或改回自动`);
      pe.inputs.task = typeof manual === 'string' ? manual : task;
    } else {
      const manual = manualTasks[`${nid}.mode`];
      if (typeof manual === 'string' && manual !== task) throw new Error(`手动任务「${manual}」与当前 ${indices.length} 张参考图不匹配，应选择「${task}」或改回自动`);
      node.inputs.mode = typeof manual === 'string' ? manual : task;
    }
  }
}
