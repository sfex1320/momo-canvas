/** 按经典 xref 核验并逐字节比较对象；只忽略无语义的物理次序和 XObject/ExtGState 字典次序。 */
import assert from 'node:assert/strict';
export function canonicalPdfBytes(bytes){
 const text=Buffer.from(bytes).toString('latin1'),tail=/startxref\s+(\d+)\s+%%EOF\s*$/.exec(text);
 assert.ok(tail,'必须有经典 startxref');const at=Number(tail[1]);assert.equal(text.slice(at,at+5),'xref\n','xref 偏移必须有效');
 const header=/^xref\n0 (\d+)\n/.exec(text.slice(at));assert.ok(header,'只接受完整经典 xref 表');
 const count=Number(header[1]),entries=[],free=[];let pos=at+header[0].length;
 for(let id=0;id<count;id++){
  const row=/^(\d{10}) (\d{5}) ([nf])\r?\n/.exec(text.slice(pos));assert.ok(row,'xref 行格式');pos+=row[0].length;
  const entry={id,offset:Number(row[1]),generation:Number(row[2])};(row[3]==='n'?entries:free).push(entry);
 }
 assert.ok(entries.length,'PDF 不能没有对象');assert.equal(text.slice(pos,pos+8),'trailer\n','xref 必须接 trailer');
 const ordered=[...entries].sort((a,b)=>a.offset-b.offset),objects=[];
 for(let n=0;n<ordered.length;n++){
  const e=ordered[n],end=ordered[n+1]?.offset??at;assert.ok(e.offset>0&&end>e.offset&&end<=at,'对象偏移必须唯一且位于 xref 前');
  let body=text.slice(e.offset,end);assert.ok(body.startsWith(`${e.id} ${e.generation} obj\n`),'xref 必须指向对应 ID/代数');assert.match(body,/\nendobj\s*$/,'对象边界必须完整');
  body=body.replace(/(\/XObject <<\n)((?:[ \t]+\/xo\d+ \d+ \d+ R\n)+)([ \t]+>>)/g,(_,start,rows,end)=>start+rows.trimEnd().split('\n').sort().join('\n')+'\n'+end);
  body=body.replace(/(\/ExtGState <<\n)((?:[ \t]+\/gs\d+ \d+ \d+ R\n)+)([ \t]+>>)/g,(_,start,rows,end)=>start+rows.trimEnd().split('\n').sort().join('\n')+'\n'+end);
  objects.push({...e,offset:undefined,body});
 }
 return Buffer.from(JSON.stringify({header:text.slice(0,ordered[0].offset),free,objects:objects.sort((a,b)=>a.id-b.id),trailer:text.slice(pos,tail.index)}));
}
