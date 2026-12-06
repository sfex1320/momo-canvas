import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {join} from 'node:path';
import {mkdir,writeFile} from 'node:fs/promises';

const require=createRequire(import.meta.url);
const runtime=process.env.MOMO_QA_NODE_MODULES??'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules';
const {chromium}=require(join(runtime,'playwright'));
const output=process.env.MOMO_QA_EVIDENCE??'docs/qa/poster-rebuild/manual-flow-20260928';
const origin=`http://[::1]:${process.env.MOMO_QA_PORT??1430}`;
await mkdir(output,{recursive:true});
const browser=await chromium.launch({headless:true});
const cases=[],failures=[],errors=[],remote=[],checks=[];
const page=await browser.newPage({viewport:{width:1440,height:1000}});
page.on('pageerror',e=>errors.push(e.message));
// 字节安全解码的同源 Blob 仍属本地，外部服务必须继续报错并阻断。
page.on('request',r=>{const url=new URL(r.url());if(url.origin!==origin&&url.protocol!=='data:')remote.push(r.url());});
await page.route('**/*',r=>{const url=new URL(r.request().url());return url.origin===origin||url.protocol==='data:'?r.continue():r.abort();});
const verify=(name,actual,expected)=>{
 checks.push(name);
 try{assert.deepEqual(actual,expected,name);}catch(e){failures.push({name,actual,expected});}
};
const close=(name,actual,expected,tolerance=1)=>verify(name,Math.abs(actual-expected)<=tolerance,true);
const step=index=>page.locator('.poster-step-heading').nth(index-1);
const pixelLabels=['元素 X（px）','元素 Y（px）','元素宽（px）','元素高（px）'];
const readPixels=async()=>Promise.all(pixelLabels.map(label=>page.locator('.poster-plan[open]').getByRole('spinbutton',{name:label,exact:true}).inputValue().then(Number)));
const confirmPlan=async()=>{
 const review=page.getByRole('checkbox',{name:'已核对元素范围与归属',exact:true});
 if(await review.count())await review.check();
};
const drag=async(from,to)=>{
 await page.mouse.move(from.x,from.y);
 await page.mouse.down();
 await page.mouse.move(to.x,to.y,{steps:8});
 await page.mouse.up();
};
const checkPixelsAgainstFrame=async(name,frame)=>{
 const pixels=await readPixels(),normal=await frame.evaluate(el=>['left','top','width','height'].map(key=>parseFloat(el.style[key])/100));
 pixels.forEach((value,index)=>close(`${name}：原图范围与第 ${index+1} 个像素字段同步`,value,normal[index]*2048));
 return pixels;
};
const openManual=async()=>{
 const button=page.getByRole('button',{name:/手动建立计划|手动规划|手动调整计划/}).first();
 if(!await button.isVisible())await page.getByText('拆分设置与手动规划',{exact:true}).click();
 await button.click();
};
try{
 for(const variant of ['empty','failed','existing','with-text','failed-existing']){
  await page.goto(`${origin}/scripts/qa/poster-flow.html?case=${variant}`, { timeout: 120000 });
  // 独立夹具只验证既有交互；在线状态由本地桩提供，不探活或启动 ComfyUI。
  await page.waitForFunction(()=>window.__posterFlowQA);
  await page.evaluate(()=>window.__posterFlowQA.useComfy.setState({online:'ok'}));
  await step(1).waitFor();
  if(await step(2).getAttribute('aria-expanded')!=='true')await step(2).click();
  const beforeNames=await page.locator('.poster-plan input.input').evaluateAll(els=>els.map(e=>e.value).filter(Boolean));
  await openManual();
  const snapshot=await page.evaluate(()=>({
   count:document.querySelectorAll('.poster-plan').length,
   open:document.querySelectorAll('.poster-plan[open]').length,
   visibleEditable:Array.from(document.querySelectorAll('.poster-plan input.input')).some(e=>e.getClientRects().length),
   names:Array.from(document.querySelectorAll('.poster-plan input.input')).map(e=>e.value).filter(Boolean),
   overlay:document.querySelectorAll('.poster-plan-box,[data-poster-plan-box]').length,
   text:document.querySelector('.poster-controls')?.innerText??'',
  }));
  verify(`${variant}：点击后立即展开可编辑人工计划`,snapshot.open>0,true);
  verify(`${variant}：原图显示可调整的元素范围`,snapshot.overlay>0,true);
  verify(`${variant}：最简默认计划图层数`,snapshot.count,variant==='with-text'?3:2);
  const frame=page.locator('.poster-plan-box[aria-pressed="true"]');
  verify(`${variant}：背景没有可误拖动的框`,await page.getByRole('button',{name:/编辑元素范围：.*背景/}).count(),0);
  if(variant.endsWith('existing')){
   verify(`${variant}：已有手工计划被保留`,snapshot.names.includes('手工产品 A'),true);
   const pixels=await checkPixelsAgainstFrame(`${variant}：保留已有范围`,frame);
   [.15,.2,.45,.55].forEach((value,index)=>close(`${variant}：旧范围第 ${index+1} 项保持原值`,pixels[index],value*2048));
  }
  if(variant.startsWith('failed'))verify(`${variant}：未人工核对时保持拆分门槛`,await page.getByRole('button',{name:'开始拆分',exact:true}).isDisabled(),true);
  await confirmPlan();
  verify(`${variant}：确认人工计划后允许开始拆分`,await page.getByRole('button',{name:'开始拆分',exact:true}).isEnabled(),true);
  if(variant==='existing'||variant==='failed-existing'){
   const original=await readPixels(),stage=await page.locator('.poster-stage').boundingBox(),rect=await frame.boundingBox();
   assert.ok(stage&&rect,'已有范围及原图已布局');
   await drag({x:rect.x+rect.width/2,y:rect.y+rect.height/2},{x:rect.x+rect.width/2+stage.width*.1,y:rect.y+rect.height/2+stage.height*.05});
   const moved=await checkPixelsAgainstFrame(`${variant}：移动后`,frame);
   close(`${variant}：横向移动使用原图像素`,moved[0]-original[0],204.8,2);
   close(`${variant}：纵向移动使用原图像素`,moved[1]-original[1],102.4,2);
   close(`${variant}：移动保持宽度`,moved[2],original[2]);
   close(`${variant}：移动保持高度`,moved[3],original[3]);
   if(variant==='failed-existing'){
    const review=page.getByRole('checkbox',{name:'已核对元素范围与归属',exact:true});
    verify('移动范围使人工核对失效',await review.isChecked(),false);
    verify('变更后需要复核才能拆分',await page.getByRole('button',{name:'开始拆分',exact:true}).isDisabled(),true);
    await confirmPlan();
   }
   const handle=await frame.locator('[data-resize="se"]').boundingBox();
   assert.ok(handle,'右下角缩放手柄已显示');
   await drag({x:handle.x+handle.width/2,y:handle.y+handle.height/2},{x:handle.x+handle.width/2+stage.width*.05,y:handle.y+handle.height/2+stage.height*.04});
   const resized=await checkPixelsAgainstFrame(`${variant}：右下角缩放后`,frame);
   close(`${variant}：右下角调整保持 X`,resized[0],moved[0]);
   close(`${variant}：右下角调整保持 Y`,resized[1],moved[1]);
   close(`${variant}：调整宽度使用源图像素`,resized[2]-moved[2],102.4,2);
   close(`${variant}：调整高度使用源图像素`,resized[3]-moved[3],81.92,2);
   await frame.click();
   await page.keyboard.press('ArrowRight');
   await page.keyboard.press('Shift+ArrowDown');
   const keyed=await checkPixelsAgainstFrame(`${variant}：键盘移动后`,frame);
   close(`${variant}：鼠标选中后方向键右移一源图像素`,keyed[0]-resized[0],1,.02);
   close(`${variant}：Shift 与方向键下移十源图像素`,keyed[1]-resized[1],10,.02);
   close(`${variant}：键盘移动保持宽度`,keyed[2],resized[2]);
   close(`${variant}：键盘移动保持高度`,keyed[3],resized[3]);
   // 拖出原图时约束范围，避免数字和图框进入画外。
   const boundary=await frame.boundingBox();
   await drag({x:boundary.x+boundary.width/2,y:boundary.y+boundary.height/2},{x:stage.x+stage.width+180,y:stage.y+stage.height+180});
   const clamped=await checkPixelsAgainstFrame(`${variant}：画外拖动后`,frame);
   close(`${variant}：右边界仍在原图内`,clamped[0]+clamped[2],2048,2);
   close(`${variant}：下边界仍在原图内`,clamped[1]+clamped[3],2048,2);
   const x=page.locator('.poster-plan[open]').getByRole('spinbutton',{name:pixelLabels[0],exact:true});
   await x.fill('32');await x.press('Enter');
   const exact=await checkPixelsAgainstFrame(`${variant}：数值调整后`,frame);
   close(`${variant}：可精确输入源图位置`,exact[0],32,0);
   await confirmPlan();
   verify(`${variant}：调整后复核可继续拆分`,await page.getByRole('button',{name:'开始拆分',exact:true}).isEnabled(),true);
   cases.push({variant,geometry:{original,moved,resized,keyed,clamped,exact}});
  }
  await page.screenshot({path:`${output}/after-${variant}.png`});
  cases.push({variant,beforeNames,snapshot});
 }
 await page.goto(origin+'/scripts/qa/poster-rebuild.html', { timeout: 120000 });
 await page.evaluate(async()=>{const {useComfy}=await import('/src/core/stores/comfyStore.ts');useComfy.setState({online:'ok'});});
 await page.getByRole('button',{name:'连续补齐示例',exact:true}).click();
 verify('连续补齐草稿恢复到第3步',await step(3).getAttribute('aria-expanded'),'true');
 await page.getByRole('button',{name:'连续补齐测试',exact:true}).click();
 await page.getByText('补齐或修改此层',{exact:true}).click();
 await page.waitForFunction(()=>document.querySelector('.poster-mask')?.width===128);
 await page.getByRole('button',{name:'精修前景蒙版',exact:true}).click();
 const mask=page.getByRole('dialog',{name:'精细蒙版',exact:true});
 await mask.waitFor();
 verify('所选图层可以进入蒙版精修',await mask.isVisible(),true);
 verify('保留/删除画笔均可操作',await mask.getByRole('button',{name:'保留笔',exact:true}).isEnabled()&&await mask.getByRole('button',{name:'删除笔',exact:true}).isEnabled(),true);
 await mask.getByRole('button',{name:'直接手绘',exact:true}).click();
 const alpha=mask.locator('canvas[aria-label="手绘透明蒙版预览"]');
 await alpha.waitFor({state:'visible'});
 const checker=await alpha.evaluate(canvas=>getComputedStyle(canvas.parentElement).backgroundImage);
 verify('透明预览使用有效主题棋盘底纹',checker!=='none'&&checker.includes('gradient'),true);
 const baseline=await alpha.evaluate(canvas=>canvas.toDataURL());
 const painting=mask.locator('canvas:not([aria-label])'),paintRect=await painting.boundingBox();
 assert.ok(paintRect,'本地手绘画布已经布局');
 const strokeFrom={x:paintRect.x+paintRect.width*.4,y:paintRect.y+paintRect.height*.5},strokeTo={x:paintRect.x+paintRect.width*.6,y:paintRect.y+paintRect.height*.5};
 const midpoint=canvas=>Array.from(canvas.getContext('2d').getImageData(Math.floor(canvas.width/2),Math.floor(canvas.height/2),1,1).data);
 const before=await alpha.evaluate(midpoint);
 await mask.getByRole('button',{name:'删除笔',exact:true}).click();
 await drag(strokeFrom,strokeTo);
 const erased=await alpha.evaluate(midpoint);
 verify('直接手绘删除使局部透明',erased[3],0);
 verify('删除手绘前中心像素为实体',before[3]>0,true);
 await page.screenshot({path:`${output}/manual-alpha-erased.png`});
 await mask.getByRole('button',{name:'保留笔',exact:true}).click();
 await drag(strokeFrom,strokeTo);
 verify('保留笔恢复原图颜色和透明度',await alpha.evaluate(midpoint),before);
 verify('相同手绘范围恢复后像素与基底一致',await alpha.evaluate(canvas=>canvas.toDataURL()),baseline);
 verify('直接手绘不要求自动蒙版环境',await mask.getByRole('button',{name:'按标记精修',exact:true}).count(),0);
 await mask.getByRole('button',{name:'应用蒙版',exact:true}).click();
 verify('手绘应用后返回图层面板',await mask.count(),0);
 verify('隔离应用不会写用户数据',await page.getByRole('status').filter({hasText:'这是示例状态，不调用模型、不写入画布或文件'}).count(),1);
 cases.push({variant:'manual-alpha',before,erased,restored:true,boundary:'应用回调由 Panel fixture 隔离，实际落库由服务回归覆盖。'});
 const choose=async(label,option)=>{
  await page.locator('label').filter({hasText:label}).filter({has:page.locator('.pop-trigger')}).first().locator('.pop-trigger').first().click();
  await page.getByText(option,{exact:true}).last().click();
 };
 await choose('编辑基底','最初拆分图层');
 await page.waitForFunction(()=>document.querySelector('.poster-mask')?.width===64);
 verify('切换原层后局部蒙版尺寸跟随基底',await page.locator('.poster-mask').getAttribute('width'),'64');
 await choose('编辑基底','当前候选 · 继续修改');
 await page.waitForFunction(()=>document.querySelector('.poster-mask')?.width===128);
 verify('继续修改候选时蒙版尺寸跟随候选',await page.locator('.poster-mask').getAttribute('width'),'128');
 await choose('操作范围','重新设计元素（生成新候选）');
 await page.getByPlaceholder('例如：补齐纸张边缘和阴影，保持产品外形').fill('将测试产品改为白色陶罐');
 verify('连续候选可修改要求再生成',await page.getByRole('button',{name:'生成新元素候选',exact:true}).isEnabled(),true);
 await page.getByRole('button',{name:'确认采用修补',exact:true}).click();
 verify('采用后候选不再重复展示',await page.getByRole('button',{name:'确认采用修补',exact:true}).count(),0);
 await page.getByRole('button',{name:'撤销调整',exact:true}).click();
 verify('撤销恢复候选',await page.getByRole('button',{name:'确认采用修补',exact:true}).count(),1);
 await page.getByRole('button',{name:'收起候选（保留历史）',exact:true}).click();
 await page.waitForFunction(()=>document.querySelector('.poster-mask')?.width===64);
 await choose('历史版本','候选 1 · 测试模型');
 await page.waitForFunction(()=>document.querySelector('.poster-mask')?.width===128);
 verify('历史候选仍可恢复继续编辑',await page.getByRole('button',{name:'确认采用修补',exact:true}).isEnabled(),true);
 await page.screenshot({path:`${output}/continuous-candidate.png`});
 verify('隔离页面无运行错误',errors,[]);
 verify('夹具不调用模型或外部服务',remote,[]);
 const report={cases,checks,failures,errors,remote,boundary:'真实 PosterRebuildPanel 的隔离夹具：不调用模型、不写用户数据。'};
 await writeFile(`${output}/manual-ui-result.json`,JSON.stringify(report,null,2));
 if(failures.length){console.log(`失败 ${failures.length} 项：`);for(const item of failures)console.log(`${item.name}；实际 ${JSON.stringify(item.actual)}，预期 ${JSON.stringify(item.expected)}`);process.exitCode=1;}
 else console.log(`通过 ${checks.length} 项：空计划、识别全失败、旧计划、有文字、原图范围鼠标/键盘移动、缩放、像素输入、边界、复核，以及本地手绘蒙版和连续候选入口。未调用模型或写用户数据。`);
}finally{await browser.close();}
