// 最后留下一个已验收的复杂海报供用户直接改字；不打开面板。
(function(){
 var root=new File($.fileName).parent.parent.parent,file=new File(root+'/.codex/poster-tripartite-20260926/01/photoshop-edited.psd');
 if(!file.exists)throw Error('咖啡测试PSD不存在');
 var old=app.displayDialogs;
 try{app.displayDialogs=DialogModes.NO;app.open(file);return '已打开咖啡测试PSD，含4个可编辑文字层';}
 finally{app.displayDialogs=old;}
})();
