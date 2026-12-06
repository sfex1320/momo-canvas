import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {join} from 'node:path';
import {mkdir,writeFile} from 'node:fs/promises';

const require=createRequire(import.meta.url),runtime=process.env.MOMO_QA_NODE_MODULES??'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules';
const {chromium}=require(join(runtime,'playwright'));
const output='docs/qa/comfy-branches-20260928',red=process.argv.includes('--red'),feedbackRed=process.argv.includes('--feedback-red');
const prefix=feedbackRed?'feedback-red':red?'red':'after';
await mkdir(output,{recursive:true});
const browser=await chromium.launch({headless:true});
const checks=[],failures=[],errors=[],remote=[];
const verify=(name,actual,expected)=>{checks.push(name);try{assert.deepEqual(actual,expected,name);}catch{failures.push({name,actual,expected});}};
try{
 for(const opened of [false,true])for(const variant of ['empty','invalid','unselected']){
  const name=`${opened?'已打开映射':'未打开映射'} → ${variant}`;
  const page=await browser.newPage({viewport:{width:1440,height:1000}}),caseErrors=[];
  page.on('pageerror',error=>{caseErrors.push(error.message);errors.push({name,error:error.message});});
  page.on('request',request=>{if(!['[::1]','localhost'].includes(new URL(request.url()).hostname))remote.push(request.url());});
  await page.route('**/__qa_comfy/object_info',route=>route.fulfill({contentType:'application/json',body:'{}'}));
  await page.goto('http://[::1]:1430/scripts/qa/comfy-branches.html', { timeout: 120000 });
  await page.getByRole('button',{name:'返回列表',exact:true}).click();
  await page.getByRole('button',{name:'关闭',exact:true}).click();
  await page.getByRole('button',{name:'进入画布参数',exact:true}).click();
  await page.evaluate(()=>window.__comfyBranches.enableUpstream());
  const button=page.getByRole('button',{name:'输入映射',exact:true});
  await button.waitFor();
  if(opened){await button.click();await page.locator('.gd-slot-row').waitFor();verify(`${name}：有效分支映射识别共享图入口`,await page.locator('.gd-slot-row').count(),1);}
  await page.evaluate(kind=>window.__comfyBranches.setMappingCase(kind),variant);
  verify(`${name}：输入映射入口禁用`,await button.count()===1?await button.isDisabled():false,true);
  verify(`${name}：不渲染失效映射区域`,await page.locator('.gd-slot-row').count(),0);
  verify(`${name}：画布参数面板保留`,await page.locator('.comfy-config-panel').count(),1);
  const expectedIssue=variant==='empty'?'此分支尚未指定输出节点':'请选择子工作流分支';
  verify(`${name}：参数区直接显示不可运行原因`,await page.locator('.comfy-config-panel .gp-hint').allTextContents(),[expectedIssue]);
  verify(`${name}：问题分支不显示剩余参数`,await page.locator('.comfy-config-panel .cf-param-field').count(),0);
  verify(`${name}：不再显示即可运行的旧说明`,(await page.locator('.comfy-config-panel').textContent()??'').includes('直接点右侧圆钮即可运行'),false);
  verify(`${name}：无渲染异常`,caseErrors,[]);
  await page.screenshot({path:`${output}/${prefix}-mapping-${opened?'open':'closed'}-${variant}.png`});
  await page.close();
 }
 verify('映射回归不调用外部服务',remote,[]);
 await writeFile(`${output}/${feedbackRed?'feedback-red-':red?'red-':''}mapping-result.json`,JSON.stringify({checks,failures,errors,remote,boundary:'真实 ComfyConfigPanel + 共享 LoadImage + 一张本地画布上游图；内存夹具，不上传素材、不运行模型、不读写用户数据。'},null,2));
 if(failures.length){console.log(`失败 ${failures.length} 项：`);for(const item of failures)console.log(`${item.name}；实际 ${JSON.stringify(item.actual)}，预期 ${JSON.stringify(item.expected)}`);process.exitCode=1;}else console.log(`${checks.length} 项输入映射分支边界检查通过；未上传素材或调用模型。`);
}finally{await browser.close();}
