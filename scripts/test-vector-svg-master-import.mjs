import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { browserBundle } from './test-vector-reference-redraw-editor-ui.mjs';
await assert.doesNotReject(fs.access('src/core/vectorRebuild/svgMasterImport.ts'), '本地安全 SVG 母版导入入口必须存在');
await browserBundle('import', `import * as api from './src/core/vectorRebuild/svgMasterImport'; window.api=api;`, async page => {
  const result=await page.evaluate(async()=>{
    const svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><g transform="translate(10 20)"><g transform="scale(2)"><path id="hole" d="M1 2L11 2L11 12L1 12Z M4 5L4.18 5L4.18 8L4 8Z" fill="#123456" fill-rule="evenodd" opacity="0.4"/><path d="M0 0Q3 6 6 0" fill="none" stroke="#000000"/></g></g></svg>';
    const a=await api.importSvgMaster(new TextEncoder().encode(svg));
    const b=await api.importSvgMaster(new TextEncoder().encode(svg.replace('<g ','\n<g ')));
    const bad=['<script/>','<use/>','<text>x</text>','<image/>','<circle r="2"/>','<ellipse rx="2"/>','<rect width="3" height="4" rx="1"/>','<style>.x{fill:red}</style>','<path class="x" d="M0 0L1 1"/>','<path d="M0 0A1 1 0 0 0 2 2"/>','<path d="M0 0L1"/>','<path d="M0 0L1 2 garbage"/>','<path d="M0 0L1e999 2"/>','<path d="M0 0L1 2" onclick="x()"/>','<path d="M0 0L1 2" fill="url(x)"/>','<g opacity=".5"><path d="M0 0L1 2"/></g>','<path d="M0 0L1 2" fill="red" stroke="blue" fill-opacity=".3" stroke-opacity=".8"/>','<svg/>'];
    bad.push(...['M,0 0L1 2','M0 0L1,,2','M0 0L1 2,','M0 0Z,'].map(d=>`<path d="${d}"/>`),'<path transform="translate(1,,2)" d="M0 0L1 2"/>','<path d="M0 0'+('L1 2'.repeat(9000))+'"/>');
    bad.push('<title><path d="M0 0L1 2"/></title>','<desc><path d="M0 0L1 2"/></desc>','<path d="M0 0L1 2"><path d="M0 0L2 3"/></path>','<rect width="5" height="5"><g><path d="M0 0L2 3"/></g></rect>');
    bad.push(...['currentColor','context-fill','CanvasText','rgba(0,0,0,.5)','#11223344','#1234','inherit','definitely-not-a-color'].map(fill=>`<path d="M0 0L1 2" fill="${fill}"/>`));
    const rejected=[];for(const x of bad){try{await api.importSvgMaster(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">'+x+'</svg>'));rejected.push(false);}catch{rejected.push(true);}}
    for(const x of ['<?xml version="1.0"?><svg/>','<!DOCTYPE svg><svg/>',' '.repeat(1048577)]){try{await api.importSvgMaster(new TextEncoder().encode(x));rejected.push(false);}catch{rejected.push(true);}}
    const primitives=await api.importSvgMaster(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="100px" height="100px"><g transform="matrix(-1 0 0 1 30 0)"><path d="m1 2 h4 v4 q2 2 4 0 t4 0 c1 0 2 1 3 0 s2 -1 3 0 z" fill="none" stroke="red" stroke-linecap="square" stroke-linejoin="bevel" opacity="0"/><rect width="5" height="8"/><line x1="0" y1="0" x2="3" y2="6"/><polyline points="1e1,0 20,10 30,0"/><polygon points="0,0 3,0 3,3"/></g></svg>'));
    const abort=new AbortController();abort.abort();let cancelled=false;try{await api.importSvgMaster(new TextEncoder().encode(svg),abort.signal);}catch{cancelled=true;}
    return{a,b,rejected,primitives,cancelled};
  });
  assert.equal(result.a.objects.length,2);
  const [hole,q]=result.a.objects;
  assert.equal(hole.geometry.contours.length,2);
  assert.ok(hole.geometry.contours.every(c=>c.closed));
  assert.deepEqual(hole.geometry.contours[0].segments[0][0],[12,24]);
  assert.deepEqual(hole.geometry.contours[0].segments[0][1],[12+20/3,24]);
  assert.equal(hole.style.fillRule,'evenodd');assert.equal(hole.style.opacity,.4);
  assert.equal(hole.master.shapeConfirmed,false);
  assert.deepEqual(q.geometry.contours[0].segments[0],[[10,20],[14,28],[18,28],[22,20]]);
  assert.equal(q.geometry.contours[0].closed,false);
  assert.notEqual(result.a.sourceSha256,result.b.sourceSha256);
  assert.equal(result.a.objects[0].master.sha256,result.b.objects[0].master.sha256);
  assert.ok(result.rejected.every(Boolean),'所有不支持/恶意/残缺/超限输入须整体拒绝');
  assert.equal(result.cancelled,true);assert.equal(result.primitives.objects.length,5);
  const [smooth,rect,line,polyline,polygon]=result.primitives.objects;
  assert.deepEqual(smooth.geometry.contours[0].segments[0][0],[29,2]);assert.equal(smooth.geometry.contours[0].segments.length,7);assert.equal(smooth.geometry.contours[0].closed,true);assert.equal(smooth.style.stroke,'#ff0000');assert.equal(smooth.style.opacity,0);assert.equal(smooth.style.linecap,'square');assert.equal(smooth.style.linejoin,'bevel');
  assert.equal(rect.geometry.contours[0].closed,true);assert.equal(line.geometry.contours[0].closed,false);assert.deepEqual(line.geometry.contours[0].segments[0],[[30,0],[29,2],[28,4],[27,6]]);assert.equal(polyline.geometry.contours[0].closed,false);assert.equal(polygon.geometry.contours[0].closed,true);
  console.log(`SVG master import: exact geometry / holes / transform / style / raw SHA / ${result.rejected.length} rejection controls PASS`);
});
