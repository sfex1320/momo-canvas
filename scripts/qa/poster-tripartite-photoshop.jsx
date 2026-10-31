// 静默验证真实海报：固定路径读数据；只关闭本脚本打开的文档，不操作面板。
(function(){
 function parseJSON(text){
  var at=0;
  function ws(){while(/\s/.test(text.charAt(at))&&at<text.length)at++;}
  function value(){ws();var c=text.charAt(at),out,key;
   if(c==='"'){at++;out='';while(at<text.length){c=text.charAt(at++);if(c==='"')return out;if(c==='\\'){c=text.charAt(at++);if(c==='u'){out+=String.fromCharCode(parseInt(text.substr(at,4),16));at+=4;}else{var e={'"':'"','\\':'\\','/':'/','b':'\b','f':'\f','n':'\n','r':'\r','t':'\t'};if(e[c]===undefined)throw Error('JSON转义无效');out+=e[c];}}else out+=c;}throw Error('JSON字符串未闭合');}
   if(c==='['){at++;out=[];ws();if(text.charAt(at)===']'){at++;return out;}while(true){out.push(value());ws();c=text.charAt(at++);if(c===']')return out;if(c!==',')throw Error('JSON数组无效');}}
   if(c==='{'){at++;out={};ws();if(text.charAt(at)==='}'){at++;return out;}while(true){key=value();if(typeof key!=='string'||key==='__proto__')throw Error('JSON键无效');ws();if(text.charAt(at++)!==':')throw Error('JSON对象无效');out[key]=value();ws();c=text.charAt(at++);if(c==='}')return out;if(c!==',')throw Error('JSON对象未闭合');}}
   var m=text.substr(at).match(/^(true|false|null|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/);if(!m)throw Error('JSON值无效');var token=String(m[0]);at+=token.length;if(token=='true')return true;if(token=='false')return false;if(token=='null')return null;return Number(token);
  }
  var result=value();ws();if(at!==text.length)throw Error('JSON尾部无效');return result;
 }
 function json(v){if(v===null)return 'null';if(typeof v==='string')return '"'+v.replace(/\\/g,'\\\\').replace(/"/g,'\\"').replace(/\r/g,'\\r').replace(/\n/g,'\\n').replace(/\t/g,'\\t')+'"';if(typeof v!=='object')return String(v);var a=[],k;if(v instanceof Array){for(k=0;k<v.length;k++)a.push(json(v[k]));return '['+a.join(',')+']';}for(k in v)if(v.hasOwnProperty(k))a.push(json(k)+':'+json(v[k]));return '{'+a.join(',')+'}';}
 function read(file){file.encoding='UTF8';if(!file.exists||!file.open('r'))throw Error('文件不存在：'+file.fsName);var s=file.read();file.close();return parseJSON(s.replace(/^\uFEFF/,''));}
 function write(file,data){file.encoding='UTF8';if(!file.open('w'))throw Error('报告无法写入');file.write(json(data));file.close();}
 function check(ok,message){if(!ok)throw Error(message);}
 function png(doc,path){doc.saveAs(new File(path),new PNGSaveOptions(),true,Extension.LOWERCASE);}
 var root=new File($.fileName).parent.parent.parent,base=new Folder(root+'/.codex/poster-tripartite-20260926');
 var cases=read(new File(base+'/cases.json')),previous=app.documents.length?app.activeDocument:null,oldDialogs=app.displayDialogs,oldUnits=app.preferences.rulerUnits,doc=null,rows=[];
 var titleEdits={'5':'形与影','10':'理想的居所','12':'一起享受生活','13':'周末分享会','19':'跑遍这座城'};
 try{
  app.displayDialogs=DialogModes.NO;app.preferences.rulerUnits=Units.PIXELS;
  for(var c=0;c<cases.length;c++){
   var sample=cases[c],dir=new Folder(base+'/'+('0'+sample.id).slice(-2)),source=new File(dir+'/momo.psd');
   if(!source.exists)continue;
   var momo=read(new File(dir+'/momo-receipt.json'));if(!momo.ok)continue;
   var stamp=source.modified.getTime()+'|'+source.length,editVersion=titleEdits[String(sample.id)]?2:1;
   var existing=new File(dir+'/photoshop-receipt.json');if(existing.exists){var prior=read(existing);if(prior.ok&&prior.sourceStamp===stamp&&(prior.editVersion||1)===editVersion){rows.push(prior);continue;}}
   var report={id:sample.id,sourceStamp:stamp,editVersion:editVersion,momoVariant:momo.variant||'baseline',photoshopVersion:app.version,dialogs:'NO',ok:false,layers:[]};
   try{
    var job=read(new File(dir+'/momo-job.json'));doc=app.open(source);
    check(Math.abs(doc.width.as('px')-job.outputSize.width)<.1&&Math.abs(doc.height.as('px')-job.outputSize.height)<.1,'尺寸不符');
    var expected=[],price=null,visibility=[];
    for(var l=0;l<doc.artLayers.length;l++)visibility.push({id:doc.artLayers[l].id,visible:doc.artLayers[l].visible});
    for(var t=0;t<job.texts.length;t++)if(job.texts[t].mode==='editable'){
     var text=job.texts[t],layer=doc.artLayers.getByName('可编辑文字-'+text.id),ti=layer.textItem;
     check(layer.kind===LayerKind.TEXT&&layer.visible,'文字不是可见的原生层：'+text.id);
     check(ti.contents.replace(/\r/g,'\n')===text.confirmedText,'文字内容不符：'+text.id);
     check(ti.font===text.fontPostScriptName,'字体不符：'+text.id);
     check(Math.abs(ti.size.as('px')-text.fontSizePx)<.15,'字号/DPI不符：'+text.id);
     ti.contents=ti.contents;expected.push({layer:layer,text:text});
     if(!price&&/[¥￥]/.test(text.confirmedText))price=expected[expected.length-1];
     var b=layer.bounds;report.layers.push({id:text.id,font:ti.font,sizePx:ti.size.as('px'),bounds:[b[0].as('px'),b[1].as('px'),b[2].as('px'),b[3].as('px')]});
    }
    check(expected.length===(sample.rasterTitle?3:4),'可编辑文字层数量错误');
    for(l=0;l<doc.artLayers.length;l++)for(var v=0;v<visibility.length;v++)if(doc.artLayers[l].id===visibility[v].id)doc.artLayers[l].visible=visibility[v].visible;
    png(doc,dir+'/photoshop-before.png');
    // 隔离输出每条实际重绘的文字，后续比对字框，避免只验证文件结构。
    for(l=0;l<doc.artLayers.length;l++)doc.artLayers[l].visible=false;
    for(t=0;t<expected.length;t++){expected[t].layer.visible=true;png(doc,dir+'/photoshop-'+expected[t].text.id+'.png');expected[t].layer.visible=false;}
    for(l=0;l<doc.artLayers.length;l++)for(v=0;v<visibility.length;v++)if(doc.artLayers[l].id===visibility[v].id)doc.artLayers[l].visible=visibility[v].visible;
    var target=price||expected[0],changed=price?target.text.confirmedText.replace(/([¥￥]\s*)(\d+(?:\.\d+)?)/,function(all,p,n){return p+(Number(n)+10);}):(titleEdits[String(sample.id)]||target.text.confirmedText+' · 已校对');
    check(changed!==target.text.confirmedText,'测试编辑没有改变内容');
    target.layer.textItem.contents=changed;var color=new SolidColor();color.rgb.hexValue='C03040';target.layer.textItem.color=color;
    report.edited={id:target.text.id,before:target.text.confirmedText,after:changed,color:'C03040'};
    var output=new File(dir+'/photoshop-edited.psd'),options=new PhotoshopSaveOptions();options.layers=true;options.embedColorProfile=true;
    doc.saveAs(output,options,true,Extension.LOWERCASE);doc.close(SaveOptions.DONOTSAVECHANGES);doc=null;
    check(output.exists,'保存PSD不存在');doc=app.open(output);var reopened=doc.artLayers.getByName('可编辑文字-'+target.text.id);
    check(reopened.kind===LayerKind.TEXT&&reopened.textItem.contents.replace(/\r/g,'\n')===changed,'保存回开文字丢失');
    check(reopened.textItem.color.rgb.hexValue.toUpperCase()==='C03040','颜色回开不符');
    for(t=0;t<job.texts.length;t++)if(job.texts[t].mode==='editable')check(doc.artLayers.getByName('可编辑文字-'+job.texts[t].id).kind===LayerKind.TEXT,'回开原生层丢失');
    png(doc,dir+'/photoshop-after.png');report.ok=true;report.textCount=expected.length;
   }catch(error){report.error=String(error.message||error);}
   finally{if(doc){doc.close(SaveOptions.DONOTSAVECHANGES);doc=null;}}
   write(new File(dir+'/photoshop-receipt.json'),report);rows.push(report);write(new File(base+'/photoshop-batch.json'),rows);
  }
 }finally{if(doc)doc.close(SaveOptions.DONOTSAVECHANGES);app.displayDialogs=DialogModes.NO;app.preferences.rulerUnits=oldUnits;app.displayDialogs=oldDialogs;if(previous)try{app.activeDocument=previous;}catch(error){}}
 return 'Photoshop批次完成：'+rows.length+'张';
})();
