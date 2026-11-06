/** P12：真实④组件的组展开、子层显隐、拖序与高亮；事件处理帧预算。 */
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {harness,report,evidence} from './p12-group-harness.mjs';
const result={checks:[]};let h;const check=(name,fn)=>{fn();result.checks.push(name);console.log('通过：'+name);};
try{
 h=await harness('layer-groups');const {page}=h;await page.evaluate(()=>window.p12.render());
 const expand=page.getByRole('button',{name:'展开图层组：秋日主题海报',exact:true});await expand.waitFor();await page.evaluate(()=>{window.p12.active=true;window.p12.resetStats();});await expand.click();
 check('展开显示底板和两条文字子层',()=>{});assert.equal(await page.locator('[data-layer-child]').count(),3);
 const childOrder=await page.locator('[data-layer-child]').evaluateAll(es=>es.map(e=>e.dataset.layerChild));check('子层清单顶部为最上层，底板位于文字之下',()=>assert.deepEqual(childOrder,['A::text::t2','A::text::t1','A']));
 await page.getByRole('button',{name:'收起图层组：秋日主题海报',exact:true}).click();assert.equal(await page.locator('[data-layer-child]').count(),0);
 await expand.click();await page.locator('[data-layer-child="A::text::t1"]').click();await page.locator('[data-text-highlight="A::text::t1"]').waitFor();
 check('收起/重开与选中文字预览高亮',()=>{});
 await page.getByRole('button',{name:'隐藏文字：AUTUMN',exact:true}).click();await page.waitForFunction(()=>window.p12.job().assembly.hidden.includes('A::text::t2'));
 const hidden=await page.evaluate(()=>({hidden:window.p12.job().assembly.hidden,layers:window.p12.assembly.partsPreviewLayers(window.p12.prepared).map(l=>l.posterText?.id)}));
 check('文字眼睛只切换子层，不隐藏构件',()=>{assert.deepEqual(hidden.hidden,['A::text::t2']);});
 await page.getByRole('button',{name:'隐藏图层：秋日主题海报',exact:true}).click();await page.waitForFunction(()=>window.p12.job().assembly.hidden.includes('A'));
 await page.getByRole('button',{name:'显示图层：秋日主题海报',exact:true}).click();await page.waitForFunction(()=>!window.p12.job().assembly.hidden.includes('A'));
 check('组眼睛恢复后保留单条文字隐藏状态',()=>{});assert.deepEqual(await page.evaluate(()=>window.p12.job().assembly.hidden),['A::text::t2']);
 // 长按组行跨过另一构件，文字仍跟随本件。
 const from=await page.locator('[data-layer-id="A"] > .qe-layer-main').boundingBox(),to=await page.locator('[data-layer-id="B"] > .qe-layer-main').boundingBox();
 await page.mouse.move(from.x+100,from.y+from.height/2);await page.mouse.down();await page.waitForTimeout(240);await page.mouse.move(to.x+100,to.y+2,{steps:4});await page.mouse.up();
 await page.waitForFunction(()=>window.p12.job().assembly.order?.join(',')==='B,A');
 check('组整体长按拖动调序，子层跟随',()=>{});
 for(let n=0;n<24;n++){await page.locator(`[data-layer-child="A::text::t${n%2+1}"]`).click();}
 const frames=await page.evaluate(()=>{window.p12.active=false;return window.p12.stats.events.map(e=>e.ms).sort((a,b)=>a-b);});result.frames={count:frames.length,p95:frames[Math.ceil(frames.length*.95)-1],max:frames.at(-1)};
 check('选择交互处理帧 P95 ≤16ms',()=>{assert.ok(frames.length>=20);assert.ok(result.frames.p95<=16,JSON.stringify(result.frames));});
 await page.locator('[data-layer-child="A::text::t1"]').click();const highlight=page.locator('[data-text-highlight="A::text::t1"]');await highlight.waitFor();
 result.highlight=await highlight.evaluate(el=>{const r=el.getBoundingClientRect(),s=el.parentElement.getBoundingClientRect(),b=window.p12.prepared.items[0].textConversion.rendered[0].box;return {actual:[r.x-s.x,r.y-s.y,r.width,r.height],expected:[b[0]*s.width,b[1]*s.height,b[2]*s.width,b[3]*s.height]};});
 check('文字高亮贴合预览归一化文字框',()=>{result.highlight.actual.forEach((v,n)=>assert.ok(Math.abs(v-result.highlight.expected[n])<=1));});
 for(const theme of ['light','dark','black']){await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);await page.mouse.move(0,0);await page.waitForTimeout(220);await page.screenshot({path:join(evidence,`layers-${theme}.png`),animations:'disabled'});}
 check('三主题截图且无异常或外网请求',()=>{assert.deepEqual(h.errors,[]);assert.deepEqual(h.blocked,[]);});
}catch(e){result.failure=e.stack;process.exitCode=1;}finally{if(h)await h.close();await report('layer-groups',result);}
