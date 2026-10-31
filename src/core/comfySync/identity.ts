/**
 * Comfy 工作流同步 · 纯逻辑：路径规范化与身份对账（规格 FR-006 / FR-007）
 *
 * 改名/移动识别不做任何 IO：engine 扫描后把「消失的记录」和「新出现的文件」的
 * 身份信号（graphId / semanticHash / structureFingerprint）喂进来，本模块做一对一配对。
 * 有歧义（多个候选同分）不强行配对，交给上层按「新发现」处理，绝不猜错导致重复模板。
 */

/** 规范化相对路径：`\`→`/`、去开头 `./`、整体小写（Windows 大小写不敏感，规格 §12.1） */
export function normRel(rel: string): string {
  return rel.replace(/\\/g, "/").replace(/^\.\//, "").toLowerCase();
}

/** 规范化绝对路径（比较用；存储保留原样） */
export function normAbs(p: string): string {
  return p.replace(/\\/g, "/").toLowerCase();
}

export type IdentitySignals = {
  graphId?: string;
  semanticHash?: string;
  structureFingerprint?: string;
};

/**
 * 把源文件绝对路径映射为 ComfyUI userdata 工作流库相对路径（workflows/…）的候选：
 *  - 标准 ComfyUI 布局 `…/user/<用户名>/workflows/<库内路径>`（离文件最近的优先，兼容库内再嵌 workflows 目录）
 *  - 来源根目录本身即 workflows 库 / user 目录（relativePath 直接补 `workflows/` 前缀或原样使用）
 * 候选只是结构性推断，必须再经 ComfyUI HTTP `/userdata/<整体编码路径>` 验证存在且内容与源文件
 * 一致才可当库文件使用——绝不把任意同名文件当库文件；嵌套目录与中文路径原样保留。
 */
export function userdataWorkflowRelCandidates(absPath: string, relPath: string): string[] {
  const clean = (segs: string[]) => segs.length > 0 && segs.every((s) => s && s !== "." && s !== "..");
  const out: string[] = [];
  const segs = absPath.replace(/\\/g, "/").split("/").filter((s) => s.length > 0);
  for (let i = segs.length - 2; i >= 2; i--) {
    if (segs[i].toLowerCase() === "workflows" && segs[i - 2].toLowerCase() === "user") {
      const rel = segs.slice(i + 1);
      if (clean(rel)) out.push(`workflows/${rel.join("/")}`);
    }
  }
  const rel = relPath.replace(/\\/g, "/").replace(/^\/+/, "");
  const relSegs = rel.split("/");
  if (clean(relSegs) && !/^[a-z]:$/i.test(relSegs[0])) {
    out.push(rel.toLowerCase().startsWith("workflows/") ? rel : `workflows/${rel}`);
  }
  const seen = new Set<string>();
  return out.filter((p) => {
    const k = p.toLowerCase(); // Windows 大小写不敏感，去重用
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

export type GoneRecord = IdentitySignals & { workflowId: string };

export type NewFileRecord = IdentitySignals & { rel: string };

export type RenameMatch = {
  workflowId: string;
  rel: string;
  /** 命中的信号级别（弱命中建议 UI 提示用户确认，规格 FR-006 第 6 级） */
  level: "graphId" | "semantic" | "structure";
};

/**
 * 消失记录 × 新文件 一对一配对。优先级（规格 FR-006）：
 * graphId（UI Workflow 自带 id）> semanticHash（内容完全一致）> structureFingerprint（结构一致，弱）。
 * 同一候选出现多对一/一对多时该候选整体放弃（宁可让用户确认，不可猜错）。
 */
export function matchRenames(gone: GoneRecord[], fresh: NewFileRecord[]): RenameMatch[] {
  const out: RenameMatch[] = [];
  const usedRel = new Set<string>();
  const usedId = new Set<string>();
  const tryLevel = (
    level: RenameMatch["level"],
    keyOf: (s: IdentitySignals) => string | undefined,
  ) => {
    for (const g of gone) {
      if (usedId.has(g.workflowId)) continue;
      const key = keyOf(g);
      if (!key) continue;
      const hits = fresh.filter((f) => !usedRel.has(f.rel) && keyOf(f) === key);
      if (hits.length !== 1) continue; // 0 或歧义：本级不配
      usedId.add(g.workflowId);
      usedRel.add(hits[0].rel);
      out.push({ workflowId: g.workflowId, rel: hits[0].rel, level });
    }
  };
  tryLevel("graphId", (s) => s.graphId);
  tryLevel("semantic", (s) => s.semanticHash);
  tryLevel("structure", (s) => s.structureFingerprint);
  return out;
}
