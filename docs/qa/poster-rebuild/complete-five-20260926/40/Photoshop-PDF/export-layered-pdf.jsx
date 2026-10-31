/* 仅处理同目录固定 PSD 副本；不操作面板，也不修改用户打开的文档。 */
(function(){
 var folder=File($.fileName).parent,source=File(folder+'/input.psd');
 if(!source.exists)throw Error('缺少同目录 input.psd');
 var dialogs=app.displayDialogs,previous=app.documents.length?app.activeDocument:null,doc=null;
 try {
  app.displayDialogs=DialogModes.NO;
  doc=app.open(source);
  var options=new PDFSaveOptions();options.preserveEditing=true;options.layers=true;
  options.embedColorProfile=true;options.encoding=PDFEncoding.PDFZIP;
  options.downSample=PDFResample.NONE;options.view=false;
  doc.saveAs(File(folder+'/MOMO可编辑海报.pdf'),options,true,Extension.LOWERCASE);
  doc.close(SaveOptions.DONOTSAVECHANGES);doc=null;
  var receipt=File(folder+'/photoshop-pdf-result.txt');receipt.encoding='UTF8';receipt.open('w');
  receipt.write('已输出 Photoshop PDF，保留 Photoshop 图层与文字编辑数据。通用 PDF 阅读器显示合成外观；此格式不承诺 Acrobat 可编辑文字或 OCG 图层。Photoshop '+app.version);receipt.close();
 }finally{if(doc)doc.close(SaveOptions.DONOTSAVECHANGES);if(previous)try{app.activeDocument=previous;}catch(e){}app.displayDialogs=dialogs;}
})();
