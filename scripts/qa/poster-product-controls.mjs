import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {join} from 'node:path';
import {mkdir} from 'node:fs/promises';
const require=createRequire(import.meta.url),{chromium}=require(join(process.env.MOMO_QA_NODE_MODULES,'playwright'));
const browser=await chromium.launch({channel:'msedge',headless:true});
try{
 const page=await browser.newPage({viewport:{width:1440,height:1100}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('http://[::1]:1430/scripts/qa/poster-rebuild.html', { timeout: 120000 });await page.getByRole('button',{name:'产品联动示例',exact:true}).click();
 await page.getByRole('button',{name:'香水产品',exact:true}).click();
 const x=page.getByRole('spinbutton',{name:'联动位置 X',exact:true});await x.fill('120');await x.press('Tab');
 await page.getByRole('button',{name:'产品彩带',exact:true}).click();assert.equal(Number(await x.inputValue()),120);
 await page.getByRole('button',{name:'产品阴影',exact:true}).click();assert.equal(Number(await x.inputValue()),120);
 await page.locator('.poster-tools').getByText('随 香水产品 移动',{exact:true}).click();await page.getByText('独立元素',{exact:true}).click();
 await x.fill('30');await x.press('Tab');
 await page.getByRole('button',{name:'香水产品',exact:true}).click();assert.equal(Number(await x.inputValue()),120,'解除关联后移动阴影不得带动主体');
 await page.getByRole('button',{name:'背景',exact:true}).first().click();assert.equal(Number(await x.inputValue()),0);
 await page.getByRole('button',{name:'产品彩带',exact:true}).click();
 await mkdir('docs/qa/poster-rebuild/product-links',{recursive:true});await page.screenshot({path:'docs/qa/poster-rebuild/product-links/controls.png',fullPage:true});
 // 独立无桌面桥的浏览器上下文：测试真实画布 store，不触碰用户桌面画布或 AppData。
 const storeResult=await page.evaluate(async()=>{
  if(window.__TAURI_INTERNALS__)throw Error('此测试只能在独立浏览器中运行');
  const {useBoard}=await import('/src/core/stores/boardStore.ts');
  const nodes=[{id:'g',type:'group',position:{x:0,y:0},style:{width:800,height:800},data:{posterJob:{},layerGroup:true}},
   ...['product','ribbon','shadow','bg'].map((id,i)=>({id,type:'image',parentId:'g',position:{x:50+i*100,y:80},data:{posterProductId:id==='bg'?undefined:'product'}}))];
  useBoard.setState({activeId:'isolated-product-qa',nodes,edges:[],boards:{}});useBoard.getState().snapshot();
  useBoard.getState().onNodesChange([{id:'product',type:'position',position:{x:-500,y:100},dragging:true}]);
  useBoard.getState().onNodesChange([{id:'product',type:'position',position:{x:-500,y:100},dragging:false}]);
  const moved=structuredClone(useBoard.getState().nodes);useBoard.getState().undo();
  return {moved,restored:useBoard.getState().nodes};
 });
 assert.deepEqual(storeResult.moved.find(n=>n.id==='ribbon').position,{x:-400,y:100});
 assert.deepEqual(storeResult.moved.find(n=>n.id==='shadow').position,{x:-300,y:100});
 assert.deepEqual(storeResult.moved.find(n=>n.id==='bg').position,{x:350,y:80});
 assert.equal(storeResult.moved.find(n=>n.id==='ribbon').parentId,'g','越界不得拆散产品关联');
 assert.deepEqual(storeResult.restored.find(n=>n.id==='ribbon').position,{x:150,y:80});
 assert.deepEqual(errors,[]);
 console.log('通过：真实面板及画布 store 的产品/彩带/阴影联动、解除关联、背景不变、越界不拆组及整体撤销');
}finally{await browser.close();}
