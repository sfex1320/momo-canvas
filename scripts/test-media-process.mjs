// 实际生产模块的私有进程验收；不连接App、模型或用户数据。
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';

assert.equal(process.platform, 'win32', '本项验证Windows Job归属');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.resolve(process.env.MOMO_QA_EVIDENCE ?? process.env.MOMO_MEDIA_PROCESS_EVIDENCE ?? path.join(root, 'work/build-cache/qa/media-process-' + Date.now()));
await fs.mkdir(out, { recursive: true });
const lock = await fs.open(path.join(out, 'started.json'), 'wx');
await lock.writeFile(JSON.stringify({ at: new Date().toISOString(), root }));
await lock.close();
const project = path.join(out, 'host');
await fs.mkdir(path.join(project, 'src'), { recursive: true });
const buildTarget=path.resolve(process.env.MOMO_MEDIA_PROCESS_TARGET??path.join(project,'target'));
const targetRelative=path.relative(root,buildTarget);assert.ok(/^G:[\\/]/i.test(buildTarget)&&targetRelative&&!targetRelative.startsWith('..')&&!path.isAbsolute(targetRelative),'原生夹具 target 必须在当前 G 盘工作区');
const cargoTemp=['TEMP','TMP','TMPDIR'].flatMap(key=>['--config','env.'+key+'.value='+JSON.stringify(out.replaceAll('\\','/'))]);
const source = path.join(root, 'src-tauri/src/media_process.rs').replaceAll('\\', '/');
const cargo = `[package]\nname = "momo-media-process-qa"\nversion = "0.0.0"\nedition = "2021"\n[dependencies]\nserde_json = "1"\nwindows = { version = "=0.61.3", features = ["Win32_Foundation", "Win32_Security", "Win32_Storage_FileSystem", "Win32_System_JobObjects", "Win32_System_Threading", "Win32_System_Pipes"] }\n`;
await fs.writeFile(path.join(project, 'Cargo.toml'), cargo);
await fs.writeFile(path.join(project, 'src/main.rs'), `#[path = ${JSON.stringify(source)}] mod media_process;\n` + String.raw`
use media_process::{spawn_media, MediaPipes};
use std::{io::Read, time::Duration};
fn main() {
 let a:Vec<String>=std::env::args().collect();
 match a.get(1).map(String::as_str) {
  Some("--echo") => { let mut stdin=Vec::new(); std::io::stdin().read_to_end(&mut stdin).unwrap(); println!("{}",serde_json::json!({"args":&a[2..],"stdinBytes":stdin.len()})); eprint!("真实诊断：空格与引号"); std::process::exit(7); }
  Some("--sleep") => std::thread::sleep(Duration::from_secs(15)),
  Some("--child") => { let grand=std::process::Command::new(std::env::current_exe().unwrap()).arg("--sleep").spawn().unwrap(); std::fs::write(&a[2],serde_json::to_vec(&serde_json::json!({"child":std::process::id(),"grandchild":grand.id()})).unwrap()).unwrap(); std::thread::sleep(Duration::from_secs(15)); }
  Some("--owner") => { let child=spawn_media(&std::env::current_exe().unwrap().to_string_lossy(),&["--child".into(),a[2].clone()],MediaPipes::Both).unwrap(); println!("{}",child.id()); std::thread::sleep(Duration::from_secs(15)); drop(child); }
  Some("--run") => {
   let pipes=match a[2].as_str(){"both"=>MediaPipes::Both,"stdout"=>MediaPipes::Stdout,_=>MediaPipes::Stderr};
   let mut args=vec!["--echo".into()]; args.extend_from_slice(&a[3..]);
   let mut child=spawn_media(&std::env::current_exe().unwrap().to_string_lossy(),&args,pipes).unwrap();
   let mut stdout=String::new();let mut stderr=String::new();
   if let Some(mut p)=child.stdout.take(){p.read_to_string(&mut stdout).unwrap();}if let Some(mut p)=child.stderr.take(){p.read_to_string(&mut stderr).unwrap();}
   let status=child.wait().unwrap();let again=child.try_wait().unwrap().unwrap();
   println!("{}",serde_json::json!({"stdout":stdout,"stderr":stderr,"exit":status.code(),"repeatExit":again.code()}));
  }
  Some("--failures") => {
   use windows::Win32::System::Threading::{GetCurrentProcess,GetProcessHandleCount};
   let count=||{let mut n=0;unsafe{GetProcessHandleCount(GetCurrentProcess(),&mut n).unwrap();}n};let cold=count();
   let absent=std::env::current_exe().unwrap().with_file_name("does-not-exist.exe");assert!(!absent.exists());
   assert_eq!(spawn_media(&absent.to_string_lossy(),&[],MediaPipes::Both).unwrap_err_kind(),std::io::ErrorKind::NotFound);let before=count();let mut rejected=0;
   for _ in 0..32 {if spawn_media(&absent.to_string_lossy(),&[],MediaPipes::Both).unwrap_err_kind()==std::io::ErrorKind::NotFound {rejected+=1;}}
   let invalid=spawn_media(&std::env::current_exe().unwrap().to_string_lossy(),&["\0".into()],MediaPipes::Both).err().unwrap();
   println!("{}",serde_json::json!({"cold":cold,"before":before,"after":count(),"rejected":rejected,"nulRejected":invalid.kind()==std::io::ErrorKind::InvalidInput}));
  }
  _=>panic!("未知私有测试参数")
 }
}
trait ErrorKind {fn unwrap_err_kind(self)->std::io::ErrorKind;}
impl<T> ErrorKind for std::io::Result<T>{fn unwrap_err_kind(self)->std::io::ErrorKind{match self{Err(e)=>e.kind(),Ok(_)=>panic!("未拒绝不存在的程序")}}}
`);
const commands = [], checks = [];
function command(exe, args, label, options = {}) {
  const r = spawnSync(exe, args, { encoding: 'utf8', windowsHide: true, timeout: 120000, ...options });
  commands.push({ label, exit: r.status, error: r.error?.message, stdout: r.stdout, stderr: r.stderr });
  assert.equal(r.status, 0, label + '\n' + r.stdout + '\n' + r.stderr);
  return r.stdout;
}
async function check(name, run) {
  try { checks.push({ name, passed: true, ...await run() }); }
  catch (e) { checks.push({ name, passed: false, error: String(e) }); }
}
let owner, control;
try {
  command('cargo', ['build', '--offline', '--target-dir', buildTarget,...cargoTemp, '--manifest-path', path.join(project, 'Cargo.toml')], '离线编译真实模块');
  const binDir = path.join(out, '中文 空格'), bin = path.join(binDir, '媒体 进程.exe');
  await fs.mkdir(binDir);
  await fs.copyFile(path.join(buildTarget, 'debug/momo-media-process-qa.exe'), bin);
  const args = ['', '中文 路径', 'a"b', '尾部\\', '双\\\\"引号', 'tab\t空格', '&$();`不经shell'];
  for (const pipes of ['both', 'stdout', 'stderr']) await check('真实参数与管道-' + pipes, async () => {
    const r = JSON.parse(command(bin, ['--run', pipes, ...args], pipes));
    assert.equal(r.exit, 7); assert.equal(r.repeatExit, 7);
    if (pipes !== 'stderr') { const echo = JSON.parse(r.stdout); assert.deepEqual(echo.args, args); assert.equal(echo.stdinBytes, 0); }
    else assert.equal(r.stdout, '');
    assert.equal(r.stderr, pipes === 'stdout' ? '' : '真实诊断：空格与引号');
    return { exit: r.exit, arguments: args.length };
  });
  await check('启动失败句柄回收', async () => {
    const r = JSON.parse(command(bin, ['--failures'], '失败回收'));
    assert.equal(r.rejected, 32); assert(r.nulRejected); assert(r.after <= r.before + 1);
    return r;
  });
  await check('宿主强退只回收自有child及后代', async () => {
    const marker = path.join(out, 'child-marker.json');
    control = spawn(bin, ['--sleep'], { windowsHide: true, stdio: 'ignore' });
    owner = spawn(bin, ['--owner', marker], { windowsHide: true, stdio: 'ignore' });
    const deadline = Date.now() + 5000;
    let owned;
    while (Date.now() < deadline) { try { owned = JSON.parse(await fs.readFile(marker, 'utf8')); break; } catch {} await new Promise(r => setTimeout(r, 20)); }
    assert(owned, '实际child未启动');
    const alive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };
    assert(alive(owned.child)); assert(alive(owned.grandchild)); assert(alive(control.pid));
    const ownerPid = owner.pid, controlPid = control.pid;
    assert(owner.kill());
    const exitDeadline = Date.now() + 2000;
    while (Date.now() < exitDeadline && (alive(owned.child) || alive(owned.grandchild))) await new Promise(r => setTimeout(r, 20));
    assert(!alive(ownerPid)); assert(!alive(owned.child)); assert(!alive(owned.grandchild)); assert(alive(controlPid));
    return { ownerPid, ...owned, controlPid, ownedGone: true, controlPreserved: true, manualChildCleanup: 0 };
  });
} catch (e) { checks.push({ name: '编译或夹具', passed: false, error: String(e) }); }
finally { if (owner?.exitCode === null) owner.kill(); if (control?.exitCode === null) control.kill(); }
const data = await fs.readFile(source);
const result = { status: checks.every(c => c.passed) && checks.length === 5 ? 'PASS_LIMITED_REAL_PROCESS_JOB_OWNERSHIP' : 'FAIL', checks, source: { path: source, sha256: createHash('sha256').update(data).digest('hex') }, newModelCalls: 0, AppConnections: 0, userAssets: 0, windowsDeps: path.join(buildTarget, 'debug/deps') };
await fs.writeFile(path.join(out, 'commands.json'), JSON.stringify(commands, null, 2));
await fs.writeFile(path.join(out, 'result.json'), JSON.stringify(result, null, 2));
console.log(JSON.stringify(result));
process.exitCode = result.status.startsWith('PASS') ? 0 : 1;
