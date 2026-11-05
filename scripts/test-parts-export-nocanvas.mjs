/** P11-W1：免画布导出与显式画布组装逐层像素、PSD顺序/隐藏语义，桌面只桩IPC。 */
import assert from 'node:assert/strict';
import {harness,report} from './p11-runtime-harness.mjs';
const result={checks:[],formats:{}};let h;
const check=(name,fn)=>{fn();result.checks.push(name);console.log('通过：'+name);};
try{
 h=await harness('export-nocanvas');const {page}=h;
 const initial=await page.evaluate(async()=>{const q=window.p11,j=q.job();q.patch({assembly:{...j.assembly,order:['part-2','part-0','part-9','part-1','part-8','part-3','part-7','part-4','part-6','part-5'],hidden:['part-0']}});const before=q.useBoard.getState().nodes.length,data=await q.assembly.partsExportData(q.job());q.before=data;return {before,after:q.useBoard.getState().nodes.length,group:q.job().assembly?.groupId,summary:await q.summary(data)};});result.before=initial;
 check('免画布取得完整导出数据且没有新增节点',()=>{assert.equal(initial.before,1);assert.equal(initial.after,1);assert.equal(initial.group,undefined);assert.equal(initial.summary.layers.length,12);});
 const expectedNames=['原总稿（参考）','底色','部件 3','部件 1','部件 10','部件 2','部件 9','部件 4','部件 8','部件 5','部件 7','部件 6'];
 check('导出层顺序与 hidden 使用配置',()=>{assert.deepEqual(initial.summary.layers.map(l=>l.name),expectedNames);assert.equal(initial.summary.layers[0].hidden,true);assert.equal(initial.summary.layers[3].hidden,true);});
 const comparison=await page.evaluate(async()=>{const q=window.p11,j=await q.assembly.assembleParts(q.job());q.after=await q.assembly.partsExportData(j);const direct=await q.layerGroupForExport(j.assembly.groupId),members=q.useBoard.getState().nodes.filter(n=>n.parentId===j.assembly.groupId);return {summary:await q.summary(q.after),direct:await q.summary(direct),members:members.map(n=>({name:n.data.name,hidden:n.hidden})),group:j.assembly.groupId,current:q.assembly.partsAssemblyCurrent(j)};});result.after=comparison;
 check('免画布与显式组装路径逐层像素/名称/顺序/合成一致',()=>{assert.equal(comparison.current,true);assert.deepEqual(comparison.summary,initial.summary);});
 check('通用画布组导出逐层可见像素、名称、顺序及合成与免画布相同',()=>{assert.deepEqual(comparison.direct.layers.filter(l=>!l.hidden),initial.summary.layers.filter(l=>!l.hidden));assert.deepEqual(comparison.direct.composite,initial.summary.composite);});
 result.mirror=await page.evaluate(async()=>{const q=window.p11,j=q.job(),member=q.useBoard.getState().nodes.find(n=>n.parentId===j.assembly.groupId&&n.data.partsSource?.itemId==='part-2'),oldName=member.data.name;
 q.useBoard.setState({nodes:q.useBoard.getState().nodes.map(n=>n.id===member.id?{...n,data:{...n.data,name:'画布人工改名'}}:n)});q.resetStats();const renamed=await q.assembly.partsExportData(q.job());
 const out={renamed:renamed.layers.find(l=>l.name==='画布人工改名')?.name,cachedComposes:q.stats.composes.length};q.useBoard.setState({nodes:q.useBoard.getState().nodes.map(n=>n.id===member.id?{...n,data:{...n.data,name:oldName}}:n)});
 // 旧稿按原数组序且无隐藏；使用现代组重新生成这一默认镜像后，再核对旧指纹兼容。
 const legacyBase={...j,assembly:{...j.assembly,hidden:[],order:undefined}};q.put(legacyBase);const assembled=await q.assembly.assembleParts(legacyBase),{keyedForFingerprint}=await import('/src/core/imageKey');
 const legacy={...assembled,assembly:{...assembled.assembly,fingerprint:JSON.stringify(keyedForFingerprint([assembled.sourceSrc,assembled.sourceSize,assembled.items.map(i=>[i.id,i.result.src,Object.fromEntries(Object.entries(i.placement).filter(([k])=>k!=='alpha'))]),assembled.assembly.outputScale,assembled.assembly.background,assembled.assembly.backgroundColor]))}};
 q.put(legacy);out.legacyCurrent=q.assembly.partsAssemblyCurrent(legacy);out.changedOrderCurrent=q.assembly.partsAssemblyCurrent({...legacy,assembly:{...legacy.assembly,order:legacy.items.map(i=>i.id).reverse()}});out.changedHiddenCurrent=q.assembly.partsAssemblyCurrent({...legacy,assembly:{...legacy.assembly,hidden:['part-2']}});
 // 恢复当前导出夹具的 order/hidden，防止后面的编码对照混入兼容检查状态。
 q.put(j);await q.assembly.assembleParts(j);return out;});
 check('一致镜像保留人工层名且命中导出缓存',()=>{assert.equal(result.mirror.renamed,'画布人工改名');assert.equal(result.mirror.cachedComposes,0);});
 check('旧默认层序指纹免迁移，改层序或隐藏后拒绝旧镜像',()=>{assert.equal(result.mirror.legacyCurrent,true);assert.equal(result.mirror.changedOrderCurrent,false);assert.equal(result.mirror.changedHiddenCurrent,false);});
 // 删掉组，只保留总稿，随后五种格式必须独立成功。
 await page.evaluate(()=>{const q=window.p11,j=q.job();q.put({...j,assembly:{...j.assembly,groupId:undefined}});q.useBoard.setState({nodes:q.useBoard.getState().nodes.filter(n=>n.id==='source')});});
 for(const format of ['psd','tiff','svg','pdf','zip','rgb','cmyk']){
  const output=await page.evaluate(async format=>{const q=window.p11,ipc=window.p11ipc;ipc.saved=[];const path=await q.assembly.exportParts(q.job(),format,300,{includeBitmaps:true,includeBackground:true});const bytes=ipc.files[path];return {path,bytes:bytes?.length,nodes:q.useBoard.getState().nodes.length,calls:ipc.calls.map(c=>c.cmd)};},format);result.formats[format]=output;
  check(format+' 免画布桌面导出完成',()=>{assert.equal(output.nodes,1);assert.ok(output.path);if(['psd','svg','zip'].includes(format))assert.ok(output.bytes>0);if(format==='tiff')assert.ok(output.calls.includes('layer_export_photoshop_tiff'));if(format==='pdf')assert.ok(output.calls.includes('parts_vector_pdf'));if(format==='rgb')assert.ok(output.calls.includes('layer_export_rgb_tiff'));if(format==='cmyk')assert.ok(output.calls.includes('production_run'));});
 }
 result.psd=await page.evaluate(async()=>{const q=window.p11,ipc=window.p11ipc,path=Object.keys(ipc.files).find(p=>p.endsWith('.psd')),bytes=ipc.files[path],p=q.readPsd(bytes);return {width:p.width,height:p.height,names:p.children.map(l=>l.name),hidden:p.children.map(l=>!!l.hidden),composite:await q.hash(p.canvas.toDataURL()),layers:await Promise.all(p.children.map(async l=>({name:l.name,left:l.left,top:l.top,pixels:await q.hash(l.canvas.toDataURL())}))),expectedPositioned:await Promise.all(q.before.layers.map(async l=>{const p=await q.layering.positionedLayer(l,q.before.width,q.before.height);return {name:p.name,left:p.left,top:p.top,pixels:await q.hash(p.canvas.toDataURL())};}))};});
 check('实际PSD编码回读保持底→顶顺序和隐藏标记',()=>{assert.deepEqual(result.psd.names,expectedNames);assert.deepEqual(result.psd.hidden,initial.summary.layers.map(l=>l.hidden));assert.equal(result.psd.width,3840);assert.equal(result.psd.height,2160);});
 check('PSD合成逐像素等于免画布合成，隐藏层不计入合成',()=>assert.deepEqual(result.psd.composite,initial.summary.composite));
 check('PSD实际回读逐层像素与原位缩放后的输入逐字节一致',()=>assert.deepEqual(result.psd.layers,result.psd.expectedPositioned));
 result.hiddenComposite=await page.evaluate(async()=>{const q=window.p11,d=q.before;const visible=d.layers.filter(l=>!l.hidden);const png=await q.layering.composePositionedLayers(visible,d.width,d.height);return q.hash(png);});
 check('独立可见层合成逐像素排除 hidden/参考层',()=>assert.deepEqual(result.hiddenComposite,initial.summary.composite));
 result.zip=await page.evaluate(async()=>{const q=window.p11,ipc=window.p11ipc,path=Object.keys(ipc.files).find(p=>p.endsWith('.zip')),z=await q.JSZip.loadAsync(ipc.files[path]);const manifest=JSON.parse(await z.file('素材信息.json').async('string'));return {files:Object.keys(z.files),items:manifest.items.map(i=>({name:i.name,hidden:i.hidden,placement:i.placement})),composite:await q.hash('data:image/png;base64,'+await z.file('组装合成图.png').async('base64'))};});
 check('实际ZIP可解析、排除隐藏件PNG且合成像素不变',()=>{assert.equal(result.zip.files.filter(p=>/^\d\d-.*\.png$/.test(p)).length,9);assert.deepEqual(result.zip.composite,initial.summary.composite);assert.ok(result.zip.files.includes('原总稿.png'));});
 result.svg=await page.evaluate(()=>{const ipc=window.p11ipc,path=Object.keys(ipc.files).find(p=>p.endsWith('.svg')),text=new TextDecoder().decode(ipc.files[path]),doc=new DOMParser().parseFromString(text,'image/svg+xml');return {parseErrors:doc.querySelectorAll('parsererror').length,images:doc.querySelectorAll('image').length,textLength:text.length};});
 check('实际SVG排除隐藏部件，完整解析',()=>{assert.equal(result.svg.parseErrors,0);assert.equal(result.svg.images,9);});
 check('没有浏览器异常或外网请求',()=>{assert.deepEqual(h.errors,[]);assert.deepEqual(h.blocked,[]);});
}catch(e){result.failure=e.stack;process.exitCode=1;}finally{if(h)await h.close();await report('export-nocanvas',result);}
