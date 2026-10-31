/** 只在前端控制分组或展示说明的节点，不向 ComfyUI 后端提交。
 * 不可泛化为所有 rgthree 节点：其余节点可能确实需要后端插件。 */
export function isComfyDisplayOnlyNode(type: string): boolean {
  return /markdownnote|^note$|sticky/i.test(type) ||
    type === "Fast Groups Bypasser (rgthree)" || type === "Fast Groups Muter (rgthree)";
}
