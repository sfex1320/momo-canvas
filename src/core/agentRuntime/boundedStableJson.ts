/** 原stable的UTF-8展开成本：别名每次计费，子树仅遍历一次；不先构造JSON或编码副本。 */
export function boundedStableJsonBytes(value: unknown, maxBytes: number, subject: string, oversizeMessage = `${subject}超过有限边界，未截断或执行。`): number | undefined {
  const fail = (message: string): never => { throw Error(message); };
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1) fail('JSON计量上限无效。');
  const cached = new WeakMap<object, number>(), active = new WeakSet<object>();
  const over = (): never => fail(oversizeMessage);
  const add = (a: number, b: number) => { const n = a + b; if (n > maxBytes) over(); return n; };
  const stringBytes = (text: string) => {
    if (text.length > maxBytes - 2) over();
    let bytes = 2;
    for (let i = 0; i < text.length; i++) {
      const n = text.charCodeAt(i);
      if (n === 34 || n === 92 || n === 8 || n === 9 || n === 10 || n === 12 || n === 13) bytes = add(bytes, 2);
      else if (n < 32) bytes = add(bytes, 6);
      else if (n < 128) bytes = add(bytes, 1);
      else if (n < 2048) bytes = add(bytes, 2);
      else if (n >= 0xd800 && n <= 0xdbff && i + 1 < text.length && text.charCodeAt(i + 1) >= 0xdc00 && text.charCodeAt(i + 1) <= 0xdfff) { bytes = add(bytes, 4); i++; }
      else bytes = add(bytes, n >= 0xd800 && n <= 0xdfff ? 6 : 3);
    }
    return bytes;
  };
  // 不执行getter或自定义toJSON；否则预检与随后原stable可能读取不同值。
  const property = (o: object, key: PropertyKey): unknown => {
    for (let at: object | null = o; at; at = Object.getPrototypeOf(at)) {
      const d = Object.getOwnPropertyDescriptor(at, key); if (!d) continue;
      if (!('value' in d)) fail(subject + '含访问器，无法安全计量；未序列化或执行。');
      return d.value;
    }
  };
  const cost = (v: unknown): number | undefined => {
    if (v === null) return 4;
    if (typeof v === 'string') return stringBytes(v);
    if (typeof v === 'boolean') return v ? 4 : 5;
    if (typeof v === 'number') return Number.isFinite(v) ? String(v).length : 4;
    if (typeof v === 'bigint') fail(subject + '含JSON不支持的BigInt，未序列化或执行。');
    if (typeof v !== 'object' && typeof v !== 'function') return;
    if (active.has(v)) fail(subject + '含循环引用，未序列化或执行。');
    const known = cached.get(v); if (known !== undefined) return known;
    const toJSON = property(v, 'toJSON');
    if (typeof toJSON === 'function') {
      if (!(v instanceof Date) || Object.getPrototypeOf(v) !== Date.prototype || toJSON !== Date.prototype.toJSON || property(v, 'valueOf') !== Date.prototype.valueOf || property(v, 'toISOString') !== Date.prototype.toISOString || property(v, Symbol.toPrimitive) !== Date.prototype[Symbol.toPrimitive]) fail(subject + '含自定义toJSON，无法安全计量；未序列化或执行。');
      const bytes = Number.isFinite(Date.prototype.getTime.call(v)) ? stringBytes(Date.prototype.toISOString.call(v)) : 4; cached.set(v, bytes); return bytes;
    }
    if (typeof v === 'function') return;
    active.add(v); let bytes = 2, count = 0;
    if (Array.isArray(v)) {
      if (v.length > (maxBytes - 1) / 2) over();
      for (let i = 0; i < v.length; i++) { if (i) bytes = add(bytes, 1); bytes = add(bytes, cost(property(v, String(i))) ?? 4); }
    } else {
      for (const key of Object.keys(v)) {
        const d = Object.getOwnPropertyDescriptor(v, key)!; if (!('value' in d)) fail(subject + '含访问器，无法安全计量；未序列化或执行。');
        const child = cost(d.value); if (child === undefined) continue;
        if (count++) bytes = add(bytes, 1); bytes = add(add(add(bytes, stringBytes(key)), 1), child);
      }
    }
    active.delete(v); cached.set(v, bytes); return bytes;
  };
  const bytes = cost(value);
  if (bytes !== undefined && bytes > maxBytes) over();
  return bytes;
}
