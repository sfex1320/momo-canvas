// 仅处理项目夹具；不保存或关闭用户打开的文档。通过 Photoshop COM DoJavaScriptFile 执行。
(function () {
  var root = new File($.fileName).parent.parent.parent;
  var dir = new Folder(root + '/docs/qa/poster-rebuild/artifacts');
  var previous = app.documents.length ? app.activeDocument : null;
  var oldDialogs = app.displayDialogs, oldUnits = app.preferences.rulerUnits;
  var rows = ['Photoshop\t' + app.version, 'dialogs\tsuppressed-for-fixtures'];
  var owned = null;
  function check(ok, message) { if (!ok) throw new Error(message); }
  function pixels(value) { return value.as('px'); }
  function bounds(layer) { var b=layer.bounds, values=[]; for(var k=0;k<b.length;k++) values.push(pixels(b[k]).toFixed(2)); return values.join(','); }
  try {
    app.displayDialogs = DialogModes.NO;
    app.preferences.rulerUnits = Units.PIXELS;
    for (var i = 0; i < 2; i++) {
      var dpi = i ? 300 : 72;
      owned = app.open(new File(dir + '/fixture-' + dpi + '.psd'));
      check(pixels(owned.width) === 2048 && pixels(owned.height) === 2048, '画布像素不符');
      var title = owned.artLayers.getByName('主标题');
      var body = owned.artLayers.getByName('正文');
      check(owned.layers[0].name==='正文' && owned.layers[owned.layers.length-1].name==='背景','背景覆盖文字，层序错误');
      check(title.kind === LayerKind.TEXT && body.kind === LayerKind.TEXT, '并非原生文字层');
      check(title.textItem.contents === '秋日设计展', '中文标题不一致');
      check(body.textItem.contents.replace(/\r/g, '\n') === '价格 ¥99.00\n2026.09.25', '正文不一致');
      rows.push(dpi + '\tbefore\t' + title.textItem.size.as('px') + '\t' + bounds(title) + '\t' + title.textItem.font);
      // 先保存原样副本，触发Photoshop重建文字缓存并比较像素布局。
      var png = new PNGSaveOptions();
      owned.saveAs(new File(dir + '/photoshop-' + dpi + '-before.png'), png, true, Extension.LOWERCASE);
      title.textItem.contents = '秋日设计展'; body.textItem.contents = '价格 ¥99.00\r2026.09.25';
      rows.push(dpi + '\tregenerated\t' + title.textItem.size.as('px') + '\t' + bounds(title));
      owned.saveAs(new File(dir + '/photoshop-' + dpi + '-regenerated.png'), png, true, Extension.LOWERCASE);
      title.textItem.contents = '秋日创意展';
      body.textItem.contents = '价格 ¥129.00\r2026.09.25';
      var color = new SolidColor(); color.rgb.hexValue = 'C03040'; title.textItem.color = color;
      var psd = new PhotoshopSaveOptions(); psd.layers = true;
      owned.saveAs(new File(dir + '/roundtrip-' + dpi + '.psd'), psd, true, Extension.LOWERCASE);
      owned.close(SaveOptions.DONOTSAVECHANGES); owned = null;
      owned = app.open(new File(dir + '/roundtrip-' + dpi + '.psd'));
      title = owned.artLayers.getByName('主标题'); body = owned.artLayers.getByName('正文');
      check(title.kind === LayerKind.TEXT && body.kind === LayerKind.TEXT, '保存后文字被栅格化');
      check(title.textItem.contents === '秋日创意展', '改字没有保存');
      check(body.textItem.contents.replace(/\r/g, '\n') === '价格 ¥129.00\n2026.09.25', '改价没有保存');
      check(title.textItem.color.rgb.hexValue.toUpperCase() === 'C03040', '颜色没有保存');
      rows.push(dpi + '\tafter\t' + title.textItem.size.as('px') + '\t' + bounds(title) + '\tTEXT\t' + title.textItem.contents + '\t' + title.textItem.color.rgb.hexValue);
      owned.saveAs(new File(dir + '/photoshop-' + dpi + '-after.png'), png, true, Extension.LOWERCASE);
      owned.close(SaveOptions.DONOTSAVECHANGES); owned = null;
    }
    rows.push('result\tPASS');
  } catch (e) { rows.push('result\tFAIL\t' + e.message); }
  finally {
    if (owned) owned.close(SaveOptions.DONOTSAVECHANGES);
    app.displayDialogs = oldDialogs; app.preferences.rulerUnits = oldUnits;
    if (previous) app.activeDocument = previous;
    var report = new File(dir + '/photoshop-roundtrip.tsv'); report.encoding = 'UTF8'; report.open('w'); report.write(rows.join('\n')); report.close();
  }
  return rows.join('\n');
}());
