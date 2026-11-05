type Box = [number, number, number, number];
export type PartsDetectOptions = {mergeRadius?: number; padding?: number};
export type SheetPart = {box: Box; fgBox: Box; area: number};
type Component = {pixels: number[]; left: number; top: number; right: number; bottom: number};

/** 紧框重叠80%视为内部碎片；三件以上且有裁片框超过60%时交AI重判。 */
export function partsDetectionSuspicious(parts: ReadonlyArray<{box: Box; fgBox?: Box}>): boolean {
  if (parts.length >= 3 && parts.some(p => p.box[2] * p.box[3] > .6)) return true;
  return parts.some((part, i) => {
    const a = part.fgBox ?? part.box;
    return parts.some((other, j) => {
      if (i === j) return false;
      const b = other.fgBox ?? other.box;
      const overlap = Math.max(0, Math.min(a[0] + a[2], b[0] + b[2]) - Math.max(a[0], b[0])) *
        Math.max(0, Math.min(a[1] + a[3], b[1] + b[3]) - Math.max(a[1], b[1]));
      return overlap + 1e-12 >= a[2] * a[3] * .8;
    });
  });
}

/** 可分离膨胀后做8连通，成员只保存原掩码像素，拆分时不会把膨胀面积当作前景。 */
function connect(mask: Uint8Array, w: number, h: number, radius: number): Component[] {
  const horizontal = new Uint8Array(mask.length), expanded = new Uint8Array(mask.length);
  for (let y = 0; y < h; y++) {
    let sum = 0;
    for (let x = 0; x < Math.min(w, radius); x++) sum += mask[y * w + x];
    for (let x = 0; x < w; x++) {
      if (x + radius < w) sum += mask[y * w + x + radius];
      if (x - radius - 1 >= 0) sum -= mask[y * w + x - radius - 1];
      horizontal[y * w + x] = sum > 0 ? 1 : 0;
    }
  }
  for (let x = 0; x < w; x++) {
    let sum = 0;
    for (let y = 0; y < Math.min(h, radius); y++) sum += horizontal[y * w + x];
    for (let y = 0; y < h; y++) {
      if (y + radius < h) sum += horizontal[(y + radius) * w + x];
      if (y - radius - 1 >= 0) sum -= horizontal[(y - radius - 1) * w + x];
      expanded[y * w + x] = sum > 0 ? 1 : 0;
    }
  }
  const queue = new Int32Array(mask.length), components: Component[] = [];
  for (let p = 0; p < mask.length; p++) {
    if (!expanded[p]) continue;
    const c: Component = {pixels: [], left: w, top: h, right: 0, bottom: 0};
    let head = 0, tail = 1; queue[0] = p; expanded[p] = 0;
    while (head < tail) {
      const v = queue[head++], x = v % w, y = Math.floor(v / w);
      if (mask[v]) {c.pixels.push(v); c.left = Math.min(c.left, x); c.top = Math.min(c.top, y); c.right = Math.max(c.right, x + 1); c.bottom = Math.max(c.bottom, y + 1);}
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy, next = ny * w + nx;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h || !expanded[next]) continue;
        expanded[next] = 0; queue[tail++] = next;
      }
    }
    if (c.pixels.length) components.push(c);
  }
  return components;
}

/** 相接的大面板：填闭孔后求最大实心矩形；外部仅一个完整邻件才拆，多个突出部保留叠合体。 */
function splitAttachedPanel(c: Component, w: number, h: number): Component[] {
  const cw = c.right - c.left, ch = c.bottom - c.top;
  if (cw * ch < w * h * .3) return [c];
  const mask = new Uint8Array(cw * ch), outside = new Uint8Array(mask.length), queue = new Int32Array(mask.length);
  for (const p of c.pixels) mask[(Math.floor(p / w) - c.top) * cw + p % w - c.left] = 1;
  let head = 0, tail = 0;
  const push = (x: number, y: number) => {const p = y * cw + x; if (!mask[p] && !outside[p]) {outside[p] = 1; queue[tail++] = p;}};
  for (let x = 0; x < cw; x++) {push(x, 0); push(x, ch - 1);}
  for (let y = 0; y < ch; y++) {push(0, y); push(cw - 1, y);}
  while (head < tail) {
    const p = queue[head++], x = p % cw, y = Math.floor(p / cw);
    if (x) push(x - 1, y); if (x + 1 < cw) push(x + 1, y);
    if (y) push(x, y - 1); if (y + 1 < ch) push(x, y + 1);
  }
  const heights = new Int32Array(cw), stack: number[] = [];
  let rect = {x: 0, y: 0, w: 0, h: 0}, best = 0;
  for (let y = 0; y < ch; y++) {
    for (let x = 0; x < cw; x++) heights[x] = outside[y * cw + x] ? 0 : heights[x] + 1;
    stack.length = 0;
    for (let x = 0; x <= cw; x++) {
      const value = x === cw ? 0 : heights[x];
      while (stack.length && heights[stack[stack.length - 1]] > value) {
        const i = stack.pop()!, left = stack.length ? stack[stack.length - 1] + 1 : 0, area = heights[i] * (x - left);
        if (area > best) {best = area; rect = {x: left, y: y - heights[i] + 1, w: x - left, h: heights[i]};}
      }
      stack.push(x);
    }
  }
  if (best < c.pixels.length * .5 || rect.w < w * .2 || rect.h < h * .2) return [c];
  // 收回最大池化留下的1–2格薄边，防止边框绕行把邻件重新包成整图。
  const right = Math.min(cw, rect.x + rect.w + 2), bottom = Math.min(ch, rect.y + rect.h + 2);
  rect.x = Math.max(0, rect.x - 2); rect.y = Math.max(0, rect.y - 2); rect.w = right - rect.x; rect.h = bottom - rect.y;
  const remainder = mask.slice();
  for (let y = rect.y; y < rect.y + rect.h; y++) remainder.fill(0, y * cw + rect.x, y * cw + rect.x + rect.w);
  if (connect(remainder, cw, ch, 1).filter(p => p.pixels.length > w * h * .0005).length !== 1) return [c];
  const parts: Component[] = [0, 1].map(() => ({pixels: [], left: w, top: h, right: 0, bottom: 0}));
  for (const p of c.pixels) {
    const x = p % w, y = Math.floor(p / w);
    const inside = x - c.left >= rect.x && x - c.left < rect.x + rect.w && y - c.top >= rect.y && y - c.top < rect.y + rect.h;
    const part = parts[inside ? 0 : 1]; part.pixels.push(p);
    part.left = Math.min(part.left, x); part.top = Math.min(part.top, y); part.right = Math.max(part.right, x + 1); part.bottom = Math.max(part.bottom, y + 1);
  }
  return parts;
}

/** 纯像素检测；半径和边距按原图长边比例配置，面积为原始前景占整图的比例。 */
export function detectSheetParts(data: Uint8ClampedArray, width: number, height: number, opts: PartsDetectOptions = {}) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || data.length !== width * height * 4)
    throw Error('总稿像素或尺寸无效');
  const longest = Math.max(width, height), scale = Math.min(1, 1600 / longest);
  const w = Math.max(1, Math.round(width * scale)), h = Math.max(1, Math.round(height * scale));
  const band = Math.max(1, Math.round(longest * .006)), edge: number[] = [];
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++)
    if (x < band || y < band || x >= width - band || y >= height - band) edge.push((y * width + x) * 4);
  const quantile = (values: number[], fraction: number) => values.sort((a, b) => a - b)[Math.floor((values.length - 1) * fraction)] ?? 0;
  const transparentFraction = edge.filter(p => data[p + 3] < 16).length / edge.length;
  const background: [number, number, number] | 'transparent' = transparentFraction > .6 ? 'transparent' :
    [0, 1, 2].map(c => quantile(edge.filter(p => data[p + 3] >= 16).map(p => data[p + c]), .5)) as [number, number, number];
  const distance = (p: number) => background === 'transparent' ? 0 :
    Math.max(Math.abs(background[0] - data[p]), Math.abs(background[1] - data[p + 1]), Math.abs(background[2] - data[p + 2]));
  const distances = edge.filter(p => data[p + 3] >= 16).map(distance);
  // 70分位避开边缘少量碰边物件；噪声不能无限抬高阈值，把渐变伪装成纯色底。
  const noise = background === 'transparent' ? 0 : quantile([...distances], .7);
  // 范围阈值保留浅色细边；连接阈值忽略浅灰外轮廓与阴影，避免膨胀后桥接邻件。
  const threshold = Math.max(10, Math.min(32, noise * 2 + 8));
  const connectionThreshold = Math.max(20, threshold + 8);
  const matchFraction = background === 'transparent' ? transparentFraction :
    edge.filter(p => data[p + 3] >= 16 && distance(p) <= threshold).length / edge.length;
  const radius = Math.max(0, Math.round(Math.max(w, h) * (Number.isFinite(opts.mergeRadius) ? Math.max(0, Math.min(.03, opts.mergeRadius!)) : .006)));
  const fineRadius = Math.min(radius, Math.max(1, Math.round(Math.max(w, h) * .002)));
  const padding = longest * (Number.isFinite(opts.padding) ? Math.max(0, Math.min(.05, opts.padding!)) : .012);
  const diagnostics = {width: w, height: h, noise, threshold, connectionThreshold, matchFraction, transparentFraction, radius, fineRadius,
    split: 0, discarded: 0, merged: 0, truncated: 0, warnings: [] as string[]};
  if ((background !== 'transparent' && noise > 28) || matchFraction < .78)
    return {uniform: false, reason: '总稿边缘底色不均匀，可能存在渐变或杂乱背景', background, parts: [] as SheetPart[], diagnostics};
  const foreground = (p: number) => data[p + 3] >= 16 && (background === 'transparent' || distance(p) > threshold);
  const mask = new Uint8Array(w * h), range = new Uint8Array(w * h);
  // 最大池化而非点采样，避免降采样漏掉细线；最终边界和面积仍从原始像素取。
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++)
    if (foreground((y * width + x) * 4)) {
      const p = (y * width + x) * 4, cell = Math.floor(y * h / height) * w + Math.floor(x * w / width);
      range[cell] = 1;
      const dr = background === 'transparent' ? 0 : data[p] - background[0], dg = background === 'transparent' ? 0 : data[p + 1] - background[1], db = background === 'transparent' ? 0 : data[p + 2] - background[2];
      const chroma = Math.max(dr, dg, db) - Math.min(dr, dg, db);
      if (background === 'transparent' || (distance(p) > connectionThreshold && (chroma > noise + 6 || distance(p) > connectionThreshold * 3))) mask[cell] = 1;
    }
  const split = (c: Component, r: number): Component[] => {
    const cw = c.right - c.left, ch = c.bottom - c.top, area = cw * ch;
    if (r <= fineRadius) return [c];
    const local = new Uint8Array(area), nextRadius = Math.max(fineRadius, Math.floor(r / 2));
    for (const p of c.pixels) local[(Math.floor(p / w) - c.top) * cw + p % w - c.left] = 1;
    const children = connect(local, cw, ch, nextRadius).map(child => ({
      pixels: child.pixels.map(p => (Math.floor(p / cw) + c.top) * w + p % cw + c.left),
      left: child.left + c.left, top: child.top + c.top, right: child.right + c.left, bottom: child.bottom + c.top,
    }));
    if (children.length > 1) diagnostics.split++;
    return children.flatMap(child => split(child, nextRadius));
  };
  const groups = connect(mask, w, h, radius).flatMap(c => split(c, radius)).flatMap(c => {
    const parts = splitAttachedPanel(c, w, h); if (parts.length > 1) diagnostics.split++; return parts;
  });
  const labels = new Int32Array(mask.length), queue = new Int32Array(mask.length), steps = new Uint16Array(mask.length);
  let head = 0, tail = 0;
  groups.forEach((c, i) => {for (const p of c.pixels) {labels[p] = i + 1; queue[tail++] = p;}});
  // 多源等距扩展只归属浅边，不会重新连接已拆开的组。
  while (head < tail) {
    const p = queue[head++], x = p % w, y = Math.floor(p / w);
    if (steps[p] >= fineRadius + 1) continue;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const nx = x + dx, ny = y + dy, q = ny * w + nx;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h || labels[q]) continue;
      labels[q] = labels[p]; steps[q] = steps[p] + 1; queue[tail++] = q;
    }
  }
  // 小半径补回断续浅边；有效多件保持独立，完整浅面板与微小深色岛另行校验。
  for (const c of connect(range, w, h, fineRadius)) {
    const owners = new Set(c.pixels.map(p => labels[p]).filter(Boolean));
    if (owners.size > 1) {
      const ranked = [...owners].sort((a, b) => groups[b - 1].pixels.length - groups[a - 1].pixels.length);
      const minor = ranked.slice(1).reduce((sum, id) => sum + groups[id - 1].pixels.length, 0);
      let solidPanel = false;
      const cw = c.right - c.left, ch = c.bottom - c.top;
      if (c.pixels.length > cw * ch * .94) {
        const columns = new Uint32Array(cw), rows = new Uint32Array(ch);
        for (const p of c.pixels) {columns[p % w - c.left]++; rows[Math.floor(p / w) - c.top]++;}
        // 完整浅色矩形可包含多个深色岛；逐行/列检查排除薄桥连接的两个实心件。
        solidPanel = columns.every(n => n >= ch * .9) && rows.every(n => n >= cw * .9);
      }
      // 缩放产生的微小深色岛不能否决整条浅边；两个有效大件仍保持独立归属。
      if (solidPanel || (minor < w * h * .0005 && groups[ranked[0] - 1].pixels.length > minor * 8)) {
        owners.clear(); owners.add(ranked[0]);
      }
    }
    if (owners.size > 1) continue;
    let owner = owners.values().next().value;
    if (!owner) {groups.push(c); owner = groups.length;}
    for (const p of c.pixels) labels[p] = owner;
  }
  const components = groups.map((_, i) => ({id: i + 1, left: width, top: height, right: 0, bottom: 0, count: 0}));
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (foreground((y * width + x) * 4)) {
    const c = components[labels[Math.floor(y * h / height) * w + Math.floor(x * w / width)] - 1];
    if (!c) continue;
    c.left = Math.min(c.left, x); c.top = Math.min(c.top, y);
    c.right = Math.max(c.right, x + 1); c.bottom = Math.max(c.bottom, y + 1); c.count++;
  }
  const padded = (b: Box): Box => {
    const x = Math.max(0, b[0] - padding / width), y = Math.max(0, b[1] - padding / height);
    return [x, y, Math.min(1, b[0] + b[2] + padding / width) - x, Math.min(1, b[1] + b[3] + padding / height) - y];
  };
  const minimum = width * height * .0005;
  const candidates: Array<SheetPart & {ids: Set<number>; count: number}> = [];
  for (const c of components) {
    if (!c.count) continue;
    const fgBox: Box = [c.left / width, c.top / height, (c.right - c.left) / width, (c.bottom - c.top) / height];
    if (c.count < minimum && (fgBox[2] * fgBox[3] < .004 || c.count < 8)) {diagnostics.discarded++; continue;}
    candidates.push({fgBox, box: padded(fgBox), area: c.count / (width * height), ids: new Set([c.id]), count: c.count});
  }
  const surrounds = (outer: typeof candidates[number], inner: SheetPart) => {
    const b = outer.fgBox, a = inner.fgBox;
    if (a[0] < b[0] || a[1] < b[1] || a[0] + a[2] > b[0] + b[2] + 1e-9 || a[1] + a[3] > b[1] + b[3] + 1e-9) return false;
    const cx = (a[0] + a[2] / 2) * w, cy = (a[1] + a[3] / 2) * h, quadrants = new Set<number>();
    let hits = 0;
    // 沿外扩环的32个方向查外件前景：至少半圈且四象限都有包围证据，外接框包含本身不算。
    for (let i = 0; i < 32; i++) {
      const angle = (i + .5) * Math.PI / 16, dx = Math.cos(angle), dy = Math.sin(angle);
      for (let step = 1; step <= Math.max(w, h); step++) {
        const x = Math.floor(cx + dx * step), y = Math.floor(cy + dy * step);
        if (x < 0 || y < 0 || x >= w || y >= h || x / w < b[0] || y / h < b[1] || x / w > b[0] + b[2] || y / h > b[1] + b[3]) break;
        const p = y * w + x;
        if (range[p] && outer.ids.has(labels[p])) {hits++; quadrants.add(Math.floor(i / 8)); break;}
      }
    }
    return hits >= 16 && quadrants.size === 4;
  };
  // 小片按真实前景距离归到最近的大件；仅框重叠不算邻近，开放L形内部的独立件不会被吞。
  const edges = groups.map(c => c.pixels.filter(p => {
    const x = p % w, y = Math.floor(p / w), owner = labels[p];
    return !x || !y || x + 1 === w || y + 1 === h || !mask[p - 1] || !mask[p + 1] || !mask[p - w] || !mask[p + w] ||
      labels[p - 1] !== owner || labels[p + 1] !== owner || labels[p - w] !== owner || labels[p + w] !== owner;
  }));
  const edgePoints = (part: typeof candidates[number]) => [...part.ids].flatMap(id => edges[id - 1]);
  candidates.sort((a, b) => a.count - b.count);
  for (const part of [...candidates]) {
    if (!candidates.includes(part) || part.area > .004) continue;
    const pw = part.fgBox[2] * width, ph = part.fgBox[3] * height;
    const limit = Math.min(longest * .012, Math.max(Math.min(pw, ph) * .4, Math.max(pw, ph) * .08));
    let nearest: typeof part | undefined, best = (limit * scale) ** 2;
    const points = edgePoints(part);
    for (const other of candidates) {
      if (other === part || other.count < part.count) continue;
      const a = part.fgBox, b = other.fgBox;
      const dx = Math.max(0, b[0] - a[0] - a[2], a[0] - b[0] - b[2]) * width;
      const dy = Math.max(0, b[1] - a[1] - a[3], a[1] - b[1] - b[3]) * height;
      if (dx * dx + dy * dy > limit * limit) continue;
      const target = edgePoints(other);
      for (const p of points) for (const q of target) {
        const x = p % w - q % w, y = Math.floor(p / w) - Math.floor(q / w), distance = x * x + y * y;
        if (distance <= best) {best = distance; nearest = other;}
      }
    }
    if (!nearest) continue;
    const a = part.fgBox, b = nearest.fgBox, x = Math.min(a[0], b[0]), y = Math.min(a[1], b[1]);
    nearest.fgBox = [x, y, Math.max(a[0] + a[2], b[0] + b[2]) - x, Math.max(a[1] + a[3], b[1] + b[3]) - y];
    nearest.box = padded(nearest.fgBox); nearest.area += part.area; nearest.count += part.count;
    for (const id of part.ids) nearest.ids.add(id);
    candidates.splice(candidates.indexOf(part), 1); diagnostics.merged++;
  }
  candidates.sort((a, b) => b.fgBox[2] * b.fgBox[3] - a.fgBox[2] * a.fgBox[3]);
  const merged: typeof candidates = [];
  for (const part of candidates) {
    const outer = merged.find(o => surrounds(o, part));
    if (outer) {outer.area += part.area; outer.count += part.count; for (const id of part.ids) outer.ids.add(id); diagnostics.merged++;} else merged.push(part);
  }
  const parts: SheetPart[] = merged.flatMap(({box, fgBox, area, count}) => {
    if (count < minimum) {diagnostics.discarded++; return [];}
    return [{box, fgBox, area}];
  });
  // 行首锚定、按部件高度容差归行，兼容同排高矮错落，避免比较器容差造成非传递排序。
  parts.sort((a, b) => a.fgBox[1] - b.fgBox[1]);
  const rows: Array<{top: number; height: number; items: SheetPart[]}> = [];
  for (const part of parts) {
    const row = rows.find(r => Math.abs(part.fgBox[1] - r.top) <= Math.max(r.height, part.fgBox[3]) * .5);
    if (row) row.items.push(part); else rows.push({top: part.fgBox[1], height: part.fgBox[3], items: [part]});
  }
  const ordered = rows.flatMap(r => r.items.sort((a, b) => a.fgBox[0] - b.fgBox[0]));
  diagnostics.truncated = Math.max(0, ordered.length - 48);
  if (diagnostics.truncated) diagnostics.warnings.push(`检测到${ordered.length}件，超过48件上限，已省略${diagnostics.truncated}件，请手动检查`);
  return {uniform: true, background, parts: ordered.slice(0, 48), diagnostics};
}
