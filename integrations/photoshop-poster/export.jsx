/* Photoshop 原生文字交付；只读取固定 manifest 数据，不执行用户文本。 */
(function () {
    function parseJSON(text) {
        var at=0;
        function ws(){while(/\s/.test(text.charAt(at))&&at<text.length)at++;}
        function value(){ws();var c=text.charAt(at),out,key;if(c==='"'){at++;out='';while(at<text.length){c=text.charAt(at++);if(c==='"')return out;if(c==='\\'){c=text.charAt(at++);if(c==='u'){out+=String.fromCharCode(parseInt(text.substr(at,4),16));at+=4;}else{var escapes={'"':'"','\\':'\\','/':'/','b':'\b','f':'\f','n':'\n','r':'\r','t':'\t'};if(escapes[c]===undefined)throw Error('JSON转义无效');out+=escapes[c];}}else out+=c;}throw Error('JSON字符串未闭合');}
            if(c==='['){at++;out=[];ws();if(text.charAt(at)===']'){at++;return out;}while(true){out.push(value());ws();c=text.charAt(at++);if(c===']')return out;if(c!==',')throw Error('JSON数组无效');}}
            if(c==='{'){at++;out={};ws();if(text.charAt(at)==='}'){at++;return out;}while(true){key=value();if(typeof key!=='string'||key==='__proto__')throw Error('JSON键无效');ws();if(text.charAt(at++)!==':')throw Error('JSON对象无效');out[key]=value();ws();c=text.charAt(at++);if(c==='}')return out;if(c!==',')throw Error('JSON对象未闭合');}}
            var m=text.substr(at).match(/^(true|false|null|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/);if(!m)throw Error('JSON值无效');var token=String(m[0]);at+=token.length;if(token=='true')return true;if(token=='false')return false;if(token=='null')return null;var numeric=Number(token);if(!isFinite(numeric))throw Error('JSON数字无效：'+token);return numeric;
        }
        var result=value();ws();if(at!==text.length)throw Error('JSON尾部无效');return result;
    }
    var folder=File($.fileName).parent, manifest=File(folder+'/manifest.json');
    manifest.encoding='UTF8';if(!manifest.open('r'))throw Error('找不到 manifest.json');var raw=manifest.read();manifest.close();var data=parseJSON(raw.replace(/^\uFEFF/,''));
    if(data.version!==1||!data.width||!data.height)throw Error('海报清单版本不符');
    var oldUnits=app.preferences.rulerUnits,oldType=app.preferences.typeUnits,oldDialogs=app.displayDialogs,original=app.documents.length?app.activeDocument:null,doc=null;
    try {
        app.displayDialogs=DialogModes.NO;app.preferences.rulerUnits=Units.PIXELS;app.preferences.typeUnits=TypeUnits.PIXELS;
        doc=app.documents.add(data.width,data.height,data.dpi,'MOMO 可编辑海报',NewDocumentMode.RGB,DocumentFill.TRANSPARENT);
        var empty=doc.activeLayer,created=[];
        for(var i=0;i<data.layers.length;i++){
            var item=data.layers[i],layer;if(typeof item.visible!=='boolean')throw Error('图层可见性必须为布尔值');
            if(item.text){
                var t=item.text,found=false;for(var f=0;f<app.fonts.length;f++)if(app.fonts[f].postScriptName===t.fontPostScriptName){found=true;break;}
                if(!found)throw Error('缺少字体：'+t.fontPostScriptName);
                layer=doc.artLayers.add();layer.kind=LayerKind.TEXT;layer.name=item.name;var ti=layer.textItem;
                ti.contents=t.confirmedText.replace(/\n/g,'\r');ti.font=t.fontPostScriptName;ti.size=UnitValue(t.fontSizePx*72/data.dpi,'pt');ti.useAutoLeading=false;ti.leading=UnitValue(t.lineHeightPx*72/data.dpi,'pt');ti.tracking=t.letterSpacingPx/t.fontSizePx*1000;ti.antiAliasMethod=AntiAlias.SMOOTH;
                ti.justification=t.align==='center'?Justification.CENTER:t.align==='right'?Justification.RIGHT:Justification.LEFT;
                var color=new SolidColor();color.rgb.hexValue=t.color.substr(1);ti.color=color;
                ti.position=[UnitValue(t.transform[4],'px'),UnitValue(t.transform[5]+t.baselinePx,'px')];
                // 此原生路径仅承诺无斜切水平文字；不静默近似变换。
                if(t.rotationDeg!==0||t.transform[0]!==1||t.transform[1]!==0||t.transform[2]!==0||t.transform[3]!==1)throw Error('原生脚本暂不支持旋转/缩放矩阵，请使用常规PSD导出');
            }else{
                if(!/^layer-\d+\.png$/.test(item.file))throw Error('素材路径无效');
                var image=app.open(File(folder+'/'+item.file));layer=image.activeLayer.duplicate(doc,ElementPlacement.PLACEATBEGINNING);image.close(SaveOptions.DONOTSAVECHANGES);app.activeDocument=doc;doc.activeLayer=layer;layer.name=item.name;
            }
            layer.visible=item.visible;
            created.push({id:layer.id,visible:item.visible,layer:layer,linkGroup:item.linkGroup});
        }
        // 链接保持原层序，产品两侧的投影、光晕与附属品仍可单独编辑。
        for(var a=0;a<created.length;a++)if(created[a].linkGroup){
            for(var b=0;b<a;b++)if(created[b].linkGroup===created[a].linkGroup){created[a].layer.link(created[b].layer);break;}
        }
        var opts=new PhotoshopSaveOptions();opts.layers=true;opts.embedColorProfile=true;
        empty.remove();
        // Photoshop 在建层/切换活动层时可能改变已有层可见性，最终按稳定 id 恢复清单。
        for(var c=0;c<created.length;c++)for(var n=0;n<doc.artLayers.length;n++)if(doc.artLayers[n].id===created[c].id)doc.artLayers[n].visible=created[c].visible;
        doc.saveAs(File(folder+'/MOMO原生文字.psd'),opts,true,Extension.LOWERCASE);
        doc.close(SaveOptions.DONOTSAVECHANGES);doc=null;
        var receipt=File(folder+'/photoshop-result.txt');receipt.encoding='UTF8';receipt.open('w');receipt.write('原生文字 PSD 已保存。Photoshop '+app.version);receipt.close();
    }finally{if(doc)doc.close(SaveOptions.DONOTSAVECHANGES);app.preferences.rulerUnits=oldUnits;app.preferences.typeUnits=oldType;app.displayDialogs=oldDialogs;if(original)try{app.activeDocument=original;}catch(e){}}
})();
