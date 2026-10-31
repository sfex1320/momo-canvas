/* 指定目录静默回开真实海报的 PSD / Photoshop PDF；只关闭测试文档。 */
(function(){
 var root=File($.fileName).parent.parent.parent,base=Folder(root+'/.codex/poster-repair-20260926');
 var previous=app.documents.length?app.activeDocument:null,dialogs=app.displayDialogs,doc=null;
 function texts(container,result){for(var i=0;i<container.layers.length;i++){var l=container.layers[i];if(l.typename==='LayerSet')texts(l,result);else if(l.kind===LayerKind.TEXT)result.push(l);}return result;}
 function write(file,s){file.encoding='UTF8';file.open('w');file.write(s);file.close();}
 try{
  app.displayDialogs=DialogModes.NO;
  for(var n=1;n<=20;n++){
   var dir=Folder(base+'/'+('0'+n).slice(-2)),source=File(dir+'/input.psd'),receipt=File(dir+'/photoshop-check.txt');
   if(!source.exists)continue;
   var stamp=source.modified.getTime()+'|'+source.length+'|regenerate-v2';
   if(receipt.exists){receipt.open('r');var prior=receipt.read();receipt.close();if(prior.indexOf('PASS '+stamp)===0)continue;}
   try {
    doc=app.open(source);var before=texts(doc,[]),count=before.length;
    for(var ti=0;ti<before.length;ti++)before[ti].textItem.contents=before[ti].textItem.contents;
    if(count<1)throw Error('没有原生文字可验证');
    var png=new PNGSaveOptions();doc.saveAs(File(dir+'/photoshop-before.png'),png,true,Extension.LOWERCASE);
    var pdf=new PDFSaveOptions();pdf.preserveEditing=true;pdf.layers=true;pdf.embedColorProfile=true;pdf.encoding=PDFEncoding.PDFZIP;pdf.downSample=PDFResample.NONE;pdf.view=false;
    doc.saveAs(File(dir+'/MOMO可编辑海报.pdf'),pdf,true,Extension.LOWERCASE);doc.close(SaveOptions.DONOTSAVECHANGES);doc=null;
    doc=app.open(File(dir+'/MOMO可编辑海报.pdf'));var after=texts(doc,[]);
    if(after.length!==count)throw Error('PDF 回开文字层数量不符：'+after.length+'/'+count);
    var expected=after[0].textItem.contents+' · QA';after[0].textItem.contents=expected;
    var psd=new PhotoshopSaveOptions();psd.layers=true;doc.saveAs(File(dir+'/edited-from-pdf.psd'),psd,true,Extension.LOWERCASE);
    doc.close(SaveOptions.DONOTSAVECHANGES);doc=null;doc=app.open(File(dir+'/edited-from-pdf.psd'));
    if(texts(doc,[])[0].textItem.contents!==expected)throw Error('文字编辑保存失败');
    doc.close(SaveOptions.DONOTSAVECHANGES);doc=null;
    write(receipt,'PASS '+stamp+'\nNative text layers: '+count+'\nPSD → Photoshop PDF → edit text → PSD reopen\nPhotoshop '+app.version+'\nVisual acceptance is separate.');
   }catch(e){if(doc){doc.close(SaveOptions.DONOTSAVECHANGES);doc=null;}write(receipt,'FAIL '+stamp+'\n'+String(e));}
  }
 }finally{if(doc)doc.close(SaveOptions.DONOTSAVECHANGES);if(previous)try{app.activeDocument=previous;}catch(e){}app.displayDialogs=dialogs;}
})();
