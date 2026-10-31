// 只打开已验证存在的独立测试文件；绝不调用打开文件选择框。
(function(){
 var root=new File($.fileName).parent.parent.parent;
 var dir=new Folder(root+'/docs/qa/poster-rebuild/artifacts/native');
 var source=new File(dir+'/MOMO原生文字.psd');
 var log=new File(dir+'/native-roundtrip.txt');log.encoding='UTF8';log.open('w');
 var previous=app.documents.length?app.activeDocument:null,oldDialogs=app.displayDialogs,oldUnits=app.preferences.rulerUnits,doc=null;
 function check(ok,message){if(!ok)throw Error(message);}
 try{
  check(source.exists,'测试文件不存在：'+source.fsName);
  log.writeln('source\t'+source.fsName+'\t'+source.length);log.close();
  app.displayDialogs=DialogModes.NO;app.preferences.rulerUnits=Units.PIXELS;
  doc=app.open(source);
  var title=doc.artLayers.getByName('主标题'),body=doc.artLayers.getByName('正文');
  check(title.kind===LayerKind.TEXT&&body.kind===LayerKind.TEXT,'原生文字缺失');
  check(title.visible&&body.visible&&doc.artLayers.getByName('背景').visible,'存在不应隐藏的图层');
  check(title.textItem.contents==='秋日设计展','标题原文不符');
  check(Math.abs(title.textItem.size.as('px')-96)<.1,'DPI 字号错误');
  doc.saveAs(new File(dir+'/native-preview.png'),new PNGSaveOptions(),true,Extension.LOWERCASE);
  title.textItem.contents='秋日创意展';body.textItem.contents='价格 ¥129.00\r2026.09.25';
  var color=new SolidColor();color.rgb.hexValue='C03040';title.textItem.color=color;
  var options=new PhotoshopSaveOptions();options.layers=true;options.embedColorProfile=true;
  var output=new File(dir+'/native-edited.psd');doc.saveAs(output,options,true,Extension.LOWERCASE);doc.close(SaveOptions.DONOTSAVECHANGES);doc=null;
  check(output.exists,'保存文件不存在');doc=app.open(output);title=doc.artLayers.getByName('主标题');body=doc.artLayers.getByName('正文');
  check(title.kind===LayerKind.TEXT&&title.textItem.contents==='秋日创意展'&&body.textItem.contents==='价格 ¥129.00\r2026.09.25','修改后回开不一致');
  check(title.textItem.color.rgb.hexValue.toUpperCase()==='C03040','颜色未保存');
  log.open('a');log.writeln('result\tPASS\tPhotoshop '+app.version+'\tdialogs=NO\t2048px\t96px\tTEXT');log.close();
 }catch(e){log.open('a');log.writeln('result\tFAIL\t'+e.message);log.close();throw e;}
 finally{if(doc)doc.close(SaveOptions.DONOTSAVECHANGES);app.displayDialogs=DialogModes.NO;app.preferences.rulerUnits=oldUnits;app.displayDialogs=oldDialogs;if(previous)try{app.activeDocument=previous;}catch(e){}}
})();
