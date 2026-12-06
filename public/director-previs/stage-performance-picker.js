/* Pick a performance for the current take without modifying the draft until applied. */
(function(scope){
  function open(root,{actors,selected,shot,customCamera,presets,apply}){
    const dialog=document.createElement('dialog');
    dialog.className='stage-performance-picker';
    dialog.setAttribute('aria-labelledby','stage-performance-title');
    dialog.innerHTML=`<header><strong id="stage-performance-title">动作套装</strong><button type="button" data-close aria-label="关闭动作套装">×</button></header>
      <form method="dialog"><div class="performance-filters"><label>演员<select data-performer></select></label>
      <label>主题<select data-theme></select></label></div>
      <fieldset class="performance-choices"><legend>选择动作与机位</legend></fieldset>
      <label class="performance-camera"><input type="checkbox" data-camera>采用推荐机位</label>
      <small data-camera-note></small><p role="status" hidden></p>
      <footer><button type="submit" class="performance-submit">应用并预演</button></footer></form>`;
    const $=s=>dialog.querySelector(s),actor=$('[data-performer]'),options=$('fieldset'),camera=$('[data-camera]');
    for(const a of actors)actor.add(new Option(a.name,a.id,false,a.id===selected));
    camera.checked=!customCamera;
    const themeSelect=$('[data-theme]');
    function theme(name){
      themeSelect.value=name;
      options.querySelectorAll('label').forEach(el=>el.remove());
      const list=presets.filter(p=>p.theme===name);
      list.forEach((p,i)=>{
        const label=document.createElement('label'),radio=document.createElement('input'),title=document.createElement('span'),lens=document.createElement('small');
        radio.type='radio';radio.name='performance';radio.value=p.id;radio.checked=i===0;
        const preview=document.createElement('img');
        preview.src='assets/performances/'+p.id+'.webp';preview.alt='';preview.width=88;preview.height=50;
        const caption=document.createElement('span');caption.className='performance-caption';
        title.textContent=p.name;lens.textContent=p.shotLabel;caption.append(title,lens);
        label.append(radio,preview,caption);options.append(label);
      });
    }
    for(const name of new Set(presets.map(p=>p.theme))){
      themeSelect.add(new Option(name,name));
    }
    themeSelect.onchange=()=>theme(themeSelect.value);
    function currentPerformance(){
      const id=shot.block?.cast?.[actor.value]?.performance;
      const current=presets.find(p=>p.id===id);
      theme((current??presets[0]).theme);
      if(current)for(const r of options.querySelectorAll('input'))r.checked=r.value===current.id;
    }
    actor.onchange=currentPerformance;currentPerformance();
    function note(){
      $('[data-camera-note]').textContent=customCamera&&camera.checked?'将替换本镜已有运镜，可撤销。':'当前镜头 · '+shot.name;
    }
    camera.onchange=note;note();
    $('form').onsubmit=e=>{
      e.preventDefault();
      const result=apply(actor.value,$('input[name=performance]:checked').value,camera.checked);
      if(result.ok){dialog.close();return;}
      const msg=$('[role=status]');msg.hidden=false;msg.textContent=result.message;
    };
    $('[data-close]').onclick=()=>dialog.close();
    dialog.addEventListener('close',()=>dialog.remove(),{once:true});
    root.append(dialog);dialog.showModal();
  }
  scope.MomoPerformancePicker={open};
})(globalThis);
