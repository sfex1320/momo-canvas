import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
const require=createRequire(import.meta.url);
const {chromium}=require('C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const out=path.resolve('work/agent-runs/20261031-interaction-clipboard/qa',process.argv[2]??'sphere');await mkdir(out,{recursive:true});
const browser=await chromium.launch({headless:true}),page=await browser.newPage({viewport:{width:1280,height:1000}}),checks=[],errors=[];page.setDefaultTimeout(7000);
page.on('pageerror',e=>errors.push(e.message));
const check=(name,passed)=>checks.push({name,passed:!!passed});
const state=async id=>(await page.evaluate(()=>window.__sphereQA.state())).find(n=>n.id===id);
try{
 await page.goto(`http://[::1]:${process.env.MOMO_QA_PORT??'14431'}/scripts/qa/sphere-interaction.html`, { timeout: 120000 });await page.locator('.sphere-pad').first().waitFor();
 for(const id of ['light','camera']){
  const pad=page.locator(`[data-id="${id}"] .sphere-pad`),box=await pad.boundingBox(),old=await state(id),viewport=await page.locator('.react-flow__viewport').getAttribute('style');
  await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();
  const down=await state(id);
  check(`${id} 按下不跳变`,JSON.stringify(down.data)===JSON.stringify(old.data));
  await page.mouse.move(box.x+box.width/2+42,box.y+box.height/2+9,{steps:8});await page.mouse.up();
  const next=await state(id);
  check(`${id} 拖球不移动节点`,JSON.stringify(next.position)===JSON.stringify(old.position));
  check(`${id} 拖球改变角度`,id==='light'?next.data.azimuth!==old.data.azimuth:next.data.yaw!==old.data.yaw);
  check(`${id} 不拖动画布`,(await page.locator('.react-flow__viewport').getAttribute('style'))===viewport);
 }
 await page.locator('[data-id="camera"] .chips').getByRole('button',{name:'背面视角',exact:true}).click();
 check('背面预设同步球面和方向标签',(await state('camera')).data.yaw===180&&(await page.locator('[data-id="camera"] .sp-side').innerText()).includes('背面'));
 await page.evaluate(()=>window.__sphereQA.update('camera',{preset:'back',yaw:0,pitch:17}));await page.waitForFunction(()=>document.querySelector('[data-id="camera"] input[type="range"]').value==='180');
 check('旧稿背面预设也正确显示',await page.locator('[data-id="camera"] .sp-side').innerText()==='背面 · 拍摄背影');
 await page.locator('[data-id="camera"] input[type="range"]').nth(2).fill('3');check('预设转手调保留所见机位',(await state('camera')).data.yaw===180&&(await state('camera')).data.pitch===0);
 await page.evaluate(()=>window.__sphereQA.update('light',{azimuth:180,elevation:0}));
 const light=page.locator('[data-id="light"]');
 check('背面状态明确显示',await light.locator('.sp-side').innerText().catch(()=>'' )==='背面 · 逆光');
 check('背面光源保持可见',await light.locator('.sp-mark.back').evaluate(e=>{const children=[...e.parentElement.children];return children.indexOf(e)>children.findIndex(n=>n.getAttribute('class')==='sp-core-ring')}));
 const pad=light.locator('.sphere-pad'),b=await pad.boundingBox();
 await page.mouse.move(b.x+b.width/2,b.y+b.height/2);await page.mouse.down();await page.mouse.move(b.x+b.width/2+30,b.y+b.height/2,{steps:4});
 await pad.dispatchEvent('pointercancel',{pointerId:1});const cancelled=await state('light');await page.mouse.move(b.x+b.width/2+65,b.y+b.height/2);await page.mouse.up();
 check('取消后不继续改角度',(await state('light')).data.azimuth===cancelled.data.azimuth);
 await light.locator('.sp-hemispheres').getByRole('button',{name:'背面',exact:true}).click();
 await page.mouse.click(b.x+b.width/2+12,b.y+b.height/2);
 check('背面点击不会跳回前面',Math.abs((await state('light')).data.azimuth)>90);
 await light.locator('.sp-hemispheres').getByRole('button',{name:'前面',exact:true}).click();
 check('可显式切换前半球',Math.abs((await state('light')).data.azimuth)<90);
 const dragFromCenter=async fine=>{await page.evaluate(()=>window.__sphereQA.update('light',{azimuth:0,elevation:0}));if(fine)await page.keyboard.down('Shift');await page.mouse.move(b.x+b.width/2,b.y+b.height/2);await page.mouse.down();await page.mouse.move(b.x+b.width/2+30,b.y+b.height/2,{steps:5});await page.mouse.up();if(fine)await page.keyboard.up('Shift');return Math.abs((await state('light')).data.azimuth)};
 const coarse=await dragFromCenter(false),fine=await dragFromCenter(true);check(`Shift 精调降低灵敏度（普通${coarse}° / 精调${fine}°）`,fine>0&&fine<coarse*.4);
 const beforeSpace=await page.locator('.react-flow__viewport').getAttribute('style'),beforeSpacePos=(await state('light')).position;
 await page.keyboard.down('Space');await page.mouse.move(b.x+b.width/2,b.y+b.height/2);await page.mouse.down();await page.mouse.move(b.x+b.width/2+22,b.y+b.height/2,{steps:4});await page.mouse.up();await page.keyboard.up('Space');
 check('空格抓手不抢占球面拖动',beforeSpace===await page.locator('.react-flow__viewport').getAttribute('style')&&JSON.stringify(beforeSpacePos)===JSON.stringify((await state('light')).position));
 await page.mouse.move(b.x+b.width/2,b.y+b.height/2);await page.mouse.down();await page.mouse.move(b.x+b.width+40,b.y-20,{steps:5});await page.mouse.up();const outside=await state('light');await page.mouse.move(b.x,b.y);check('移出后松手能正确结束',(await state('light')).data.azimuth===outside.data.azimuth);
 await page.evaluate(()=>window.__sphereQA.update('light',{azimuth:0,elevation:0,brightness:25,color:'#FFD9A0'}));const p1=await page.evaluate(()=>window.__sphereQA.prompt());
 await light.locator('input[type=range]').first().fill('85');await light.locator('input[type=range]').first().dispatchEvent('input');const p2=await page.evaluate(()=>window.__sphereQA.prompt());
 check('亮度实际提示词变化',p1!==p2&&p2.includes('85%'));
 await light.locator('.swatch[title="#A8C8FF"]').click();const p3=await page.evaluate(()=>window.__sphereQA.prompt());check('光色实际提示词变化',p2!==p3&&p3.includes('#A8C8FF'));
 check('出图模式可见实时提示词',(await light.locator('.prompt-out textarea').inputValue().catch(()=>'' )).includes('#A8C8FF'));
 const nodeBefore=await state('camera'),header=await page.locator('[data-id="camera"] .mnode-head').boundingBox();
 if(header){const handle=await page.locator('[data-id="camera"] .gen-sum').boundingBox();await page.mouse.move(handle.x+80,handle.y+12);await page.mouse.down();await page.mouse.move(handle.x+105,handle.y+22,{steps:5});await page.mouse.up();check('节点说明空白仍可正常拖动',JSON.stringify((await state('camera')).position)!==JSON.stringify(nodeBefore.position));}
 const viewportBefore=await page.locator('.react-flow__viewport').getAttribute('style');await page.mouse.move(1040,800);await page.mouse.down();await page.mouse.move(1100,820,{steps:5});await page.mouse.up();check('画布空白仍可正常平移',(await page.locator('.react-flow__viewport').getAttribute('style'))!==viewportBefore);
 for(const theme of ['light','dark','black']){await page.evaluate(t=>window.__sphereQA.theme(t),theme);await page.screenshot({path:path.join(out,`${theme}.png`)});}
 check('无浏览器错误',errors.length===0);
}catch(e){checks.push({name:'脚本运行',passed:false,error:String(e)});}finally{await writeFile(path.join(out,'result.json'),JSON.stringify({checks,errors},null,2));await browser.close();}
console.log(JSON.stringify(checks,null,2));assert.ok(checks.length>=12&&checks.every(c=>c.passed),'球面交互验收未全通过');
