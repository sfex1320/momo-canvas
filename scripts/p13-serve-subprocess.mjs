/** 真实 Python 回归：常驻任务查询 stdin 句柄并启动子进程，父端始终保持 stdin 打开。 */
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';

const args=process.argv.slice(2),index=args.indexOf('--python');
const python=index<0?process.env.MOMO_POSTER_PYTHON:args[index+1];
assert.ok(python&&!python.startsWith('--'),'需显式提供 --python <python.exe>；沙箱无法运行时交由沙箱外执行');
const worker=resolve('tools/poster/worker.py'),source=await readFile(worker,'utf8');
const serve=source.slice(source.indexOf('def serve():'),source.indexOf('\ndef main():'));
// Windows 的后台 stdin 读取会使 Paddle/PaddleX 的句柄查询死锁；禁止重新引入。
assert.doesNotMatch(serve,/\b(?:queue|threading|POSTER_IDLE_SECS)\b/,'serve 必须在主线程读取 stdin，空闲回收由 Rust 负责');
const root=resolve('work/build-cache/p13-speed',`serve-subprocess-${Date.now()}`);
await mkdir(root,{recursive:true});
const wrapper=join(root,'serve-fixture.py');
await writeFile(wrapper,`import ctypes
import importlib.util
import json
from pathlib import Path
import subprocess
import sys

worker_path = Path(sys.argv[1])
spec = importlib.util.spec_from_file_location('p13_worker', worker_path)
worker = importlib.util.module_from_spec(spec)
spec.loader.exec_module(worker)

def execute(root):
    request = json.loads((root / 'request.json').read_text(encoding='utf-8'))
    if request.get('fail'):
        raise RuntimeError('预期任务异常')
    stdin_type = None
    if sys.platform == 'win32':
        import msvcrt
        from ctypes import wintypes
        get_file_type = ctypes.WinDLL('kernel32', use_last_error=True).GetFileType
        get_file_type.argtypes = [wintypes.HANDLE]
        get_file_type.restype = wintypes.DWORD
        stdin_type = get_file_type(msvcrt.get_osfhandle(sys.stdin.fileno()))
        assert stdin_type == 3, 'stdin 必须保留为父端打开的管道'
    child = subprocess.run([sys.executable, '-B', '-c', "import os; print('p13-child-ok'); print(os.getpid())"],
        capture_output=True, text=True, check=True, timeout=5)
    lines = child.stdout.splitlines()
    assert lines[0] == 'p13-child-ok'
    (root / 'result.json').write_text(json.dumps({'childPid': int(lines[1]), 'stdinType': stdin_type}), encoding='utf-8')

# 只替换重模型任务；执行真实 worker 的 --serve 入口与协议，不新增产品测试操作。
worker.execute = execute
sys.argv = [str(worker_path), '--serve']
worker.main()
`);
const env={...process.env,TEMP:root,TMP:root,TMPDIR:root,PYTHONUTF8:'1',PYTHONUNBUFFERED:'1',PYTHONDONTWRITEBYTECODE:'1',MOMO_POSTER_TASKS:root,POSTER_IDLE_SECS:'1'};
const child=spawn(python,['-B',wrapper,worker,'--serve'],{cwd:root,env,windowsHide:true,stdio:['pipe','pipe','pipe']});
const reader=createInterface({input:child.stdout}),replies=[],waiting=[];
let stderr='',ended=false,failure;
child.stderr.on('data',b=>{stderr=(stderr+b.toString()).slice(-16000);});
function rejectWaiting(error){failure=error;for(const waiter of waiting.splice(0)){clearTimeout(waiter.timer);waiter.reject(error);}}
reader.on('line',line=>{
 try{
  const value=JSON.parse(line),waiter=waiting.shift();
  if(waiter){clearTimeout(waiter.timer);waiter.resolve(value);}else replies.push(value);
 }catch(error){rejectWaiting(error);}
});
const closed=new Promise(resolve=>{
 child.once('error',error=>{rejectWaiting(error);resolve({error:error.message});});
 child.once('close',(code,signal)=>{ended=true;rejectWaiting(Error(`worker 提前退出 ${code}/${signal} ${stderr}`));resolve({code,signal});});
});
function message(){
 if(replies.length)return Promise.resolve(replies.shift());
 if(failure)return Promise.reject(failure);
 return new Promise((resolve,reject)=>{
  const waiter={resolve,reject};
  waiter.timer=setTimeout(()=>{rejectWaiting(Error('常驻任务超时：可能发生 stdin 句柄死锁'));child.kill();},15000);
  waiting.push(waiter);
 });
}
async function exitAfterEof(){
 const timer=setTimeout(()=>{child.kill();},5000);
 try{return await closed;}finally{clearTimeout(timer);}
}
const results=[];
try{
 assert.deepEqual(await message(),{ready:true});
 for(const [name,fail]of [['first',false],['failure',true],['after-error',false]]){
  const task=join(root,name);await mkdir(task);await writeFile(join(task,'request.json'),JSON.stringify({fail}));
  const reply=message();child.stdin.write(JSON.stringify(task)+'\n');
  const value=await reply;assert.equal(resolve(value.task),task);assert.equal(value.ok,!fail);
  if(fail)assert.match(value.error,/预期任务异常/);
  else{
   const result=JSON.parse(await readFile(join(task,'result.json'),'utf8'));
   assert.ok(result.childPid>0&&result.childPid!==child.pid);
   results.push({name,...result});
  }
  if(name==='first'){
   // 旧 Python 超时设置不应再导致自退；后续任务继续复用同一进程。
   await delay(1250);assert.equal(ended,false,'Python 不得自行空闲退出');
  }
 }
 child.stdin.end();
 const exit=await exitAfterEof();assert.equal(exit.code,0,`stdin EOF 应正常退出：${JSON.stringify(exit)} ${stderr}`);
 await writeFile(join(root,'results.json'),JSON.stringify({exitCode:0,workerPid:child.pid,results,checks:['stdin 句柄查询','真实子进程','无 Python 空闲自退','任务异常回执及后续复用','stdin EOF 正常退出']},null,2));
 console.log(`常驻 worker 真实 Python 子进程、异常恢复及 EOF 退出通过：${root}`);
}finally{
 if(!ended){child.stdin.destroy();child.kill();await exitAfterEof();}
 reader.close();await writeFile(join(root,'stderr.log'),stderr);
}
