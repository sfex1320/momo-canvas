/** 人工结构校对只修改部件归属与推断范围，不修改原图或主色。 */
import type { Face, Part, PartRef, PartState, StructureCorrection } from './types';

export type ResolvedCorrection =
  | { kind: 'ownershipLine'; source: string; partA: Part; partB: Part; line: [[number, number], [number, number]]; sideA: 'left' | 'right' }
  | { kind: 'laceRegion'; source: string; shoe: Part; box: [number, number, number, number] };

export function validateStructureCorrections(corrections: StructureCorrection[], w: number, h: number): void {
  if (!Array.isArray(corrections)) throw Error('人工校对必须为数组');
  const point = (p: unknown): p is [number, number] => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite) && p[0] >= 0 && p[0] <= w && p[1] >= 0 && p[1] <= h;
  const ref = (r: PartRef) => r && typeof r.part === 'string' && r.part.trim().length > 0 && point(r.near);
  for (const c of corrections) {
    if (!c || typeof c.source !== 'string' || !c.source.trim()) throw Error('人工校对必须填写来源说明 source');
    if (c.kind === 'ownershipLine') {
      if (!ref(c.partA) || !ref(c.partB)) throw Error('人工校对部件引用无效或坐标越界');
      if (!Array.isArray(c.line) || c.line.length !== 2 || !c.line.every(point) || c.line[0].every((v,i)=>v===c.line[1][i]) || !['left','right'].includes(c.sideA)) throw Error('人工校对直线无效、重合或坐标越界');
    } else if (c.kind === 'laceRegion') {
      if (!ref(c.shoe) || c.shoe.part !== '鞋') throw Error('人工校对鞋带必须引用鞋且坐标不能越界');
      if (!Array.isArray(c.box) || c.box.length !== 4 || !point(c.box.slice(0,2)) || !point(c.box.slice(2,4)) || c.box[0] >= c.box[2] || c.box[1] >= c.box[3]) throw Error('人工校对鞋带区域无效或坐标越界');
    } else throw Error('人工校对类型不支持');
  }
}

/** 先校验并解析全部引用，避免后续错误留下部分修改。 */
export function resolveStructureCorrections(state: PartState, corrections: StructureCorrection[], w: number, h: number): ResolvedCorrection[] {
  validateStructureCorrections(corrections,w,h);
  const resolve = (ref: PartRef): Part => {
    let best: Part | undefined, distance = Infinity;
    for (const part of state.parts) if (part.part === ref.part && part.detection) {
      const box = part.detection.box, d = Math.hypot((box[0]+box[2])/2-ref.near[0],(box[1]+box[3])/2-ref.near[1]);
      if (d < distance) { best=part; distance=d; }
    }
    if (!best) throw Error(`人工校对找不到有检测框的「${ref.part}」部件（邻近 ${ref.near.join(',')}）`);
    return best;
  };
  const result: ResolvedCorrection[] = corrections.map(c=>{
    if (c.kind === 'laceRegion') return {...c,shoe:resolve(c.shoe)};
    const partA=resolve(c.partA), partB=resolve(c.partB);
    if (partA === partB) throw Error('人工校对归属直线不能引用同一部件');
    return {...c,partA,partB};
  });
  const shoes=new Set<Part>();
  for(const c of result)if(c.kind==='laceRegion'){
    if(shoes.has(c.shoe))throw Error('人工校对同一鞋只能指定一个鞋带区域');
    shoes.add(c.shoe);
  }
  for (const c of result) if (c.kind === 'laceRegion') c.shoe.semanticNotes.push(laceCorrectionNote(c));
  return result;
}

export function laceCorrectionNote(c: Extract<ResolvedCorrection,{kind:'laceRegion'}>): string {
  return `人工校对：鞋带推断限定区域 [${c.box.join(',')}]；来源：${c.source}`;
}

export function applyOwnershipLines(state: PartState, corrections: ResolvedCorrection[], w: number, h: number): void {
  let applied=false;
  for (const c of corrections) if (c.kind === 'ownershipLine') {
    const [[x0,y0],[x1,y1]]=c.line, dx=x1-x0, dy=y1-y0; let changed=0;
    for (let i=0;i<w*h;i++) if (state.owners[i]===c.partA.index || state.owners[i]===c.partB.index) {
      const cross=dx*(Math.floor(i/w)+.5-y0)-dy*(i%w+.5-x0);
      const owner=(c.sideA==='left'?cross>=0:cross<=0)?c.partA.index:c.partB.index;
      if (owner!==state.owners[i]) changed++;
      state.owners[i]=owner;
    }
    const note=`人工校对：按直线 [${c.line.map(p=>p.join(',')).join(' → ')}] 重新归属 ${changed} 像素的部件身份，颜色不变；来源：${c.source}`;
    c.partA.semanticNotes.push(note);c.partB.semanticNotes.push(note);applied=true;
  }
  if (!applied) return;
  const faces: Face[]=[];
  for (const f of state.faces) {
    const byOwner=new Map<number,number[]>();
    for (const i of f.pixels) { const o=state.owners[i]; if(!byOwner.has(o))byOwner.set(o,[]);byOwner.get(o)!.push(i); }
    for (const [owner,pixels] of byOwner) faces.push({...f,owner,pixels});
  }
  state.faces=faces;
}
