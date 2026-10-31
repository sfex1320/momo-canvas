//! 只读完整解码门：复用已安装 FFmpeg，不生成媒体，不修改源文件。
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::{collections::{HashMap,VecDeque},fs::{File,OpenOptions},io::{Read,Seek,SeekFrom},path::Path,process::{Command,Stdio},sync::{Arc,Mutex,OnceLock,atomic::{AtomicBool,Ordering}},time::{Duration,Instant}};

#[derive(Debug,Clone,Serialize)]
#[serde(rename_all="camelCase")]
pub struct VideoDecodeProof {pub schema_version:u8,pub request_id:String,pub sha256:String,pub byte_length:u64,pub decoded_frames:u64,pub video_scope:String,pub audio_checked:bool,pub complete:bool}

#[cfg(test)]
mod tests {
 use super::*;
 fn fixture()->(String,String){let path=std::env::var("MOMO_VIDEO_DECODE_FIXTURE").expect("显式本地验收素材");let bytes=std::fs::read(&path).unwrap();(path,format!("{:x}",Sha256::digest(bytes)))}
 #[test] #[ignore="需要显式本地视频与FFmpeg"] fn real_file_complete(){let(path,sha)=fixture();let proof=decode(&path,&sha,None,&AtomicBool::new(false),Duration::from_secs(120)).unwrap();assert!(proof.complete&&proof.decoded_frames>1);assert_eq!(proof.sha256,sha);}
 #[test] #[ignore="需要显式本地视频与FFmpeg"] fn sha_and_cancel_never_pass(){let(path,sha)=fixture();assert!(decode(&path,&"0".repeat(64),None,&AtomicBool::new(false),Duration::from_secs(120)).is_err());assert!(decode(&path,&sha,None,&AtomicBool::new(true),Duration::from_secs(120)).is_err());}
 #[test] #[ignore="需要显式本地视频与FFmpeg"] fn late_corruption_rejected(){let path=std::env::var("MOMO_VIDEO_DECODE_DAMAGED").expect("显式后段损坏素材");let sha=format!("{:x}",Sha256::digest(std::fs::read(&path).unwrap()));assert!(decode(&path,&sha,None,&AtomicBool::new(false),Duration::from_secs(120)).is_err());}
 #[test] #[ignore="需要显式封面与后段损坏视频"] fn covered_late_corruption_rejected(){let path=std::env::var("MOMO_VIDEO_DECODE_COVERED").expect("显式封面损坏素材");let sha=format!("{:x}",Sha256::digest(std::fs::read(&path).unwrap()));assert!(decode(&path,&sha,None,&AtomicBool::new(false),Duration::from_secs(120)).is_err());}
 #[test] #[ignore="需要当前已配置imageio FFmpeg"] fn configured_versioned_decoder(){let(path,sha)=fixture();let exe=std::env::var("MOMO_VIDEO_DECODE_CONFIGURED_FFMPEG").expect("实际既有配置");assert!(decode(&path,&sha,Some(exe),&AtomicBool::new(false),Duration::from_secs(120)).unwrap().complete);}
 #[test] fn task_registry_isolated(){let (a,af)=register("unit_video_a").unwrap();let (b,bf)=register("unit_video_b").unwrap();assert!(register("unit_video_a").is_err());assert!(register("unit_video_c").is_err());media_video_decode_cancel("unit_video_a".into()).unwrap();assert!(af.load(Ordering::SeqCst));assert!(!bf.load(Ordering::SeqCst));drop(a);drop(b);media_video_decode_cancel("unit_video_early".into()).unwrap();assert!(register("unit_video_early").is_err());let (guard,_)=register("unit_video_a").unwrap();drop(guard);}
 #[test] #[ignore="需要显式本地视频与FFmpeg"] fn running_cancel_and_read_lock(){let(path,sha)=fixture();let copy=std::env::temp_dir().join(format!("momo-video-lock-{}.mp4",std::process::id()));assert!(!copy.exists());std::fs::copy(&path,&copy).unwrap();let (guard,flag)=register("unit_video_running").unwrap();let mut pid=0;let result=decode_started(copy.to_str().unwrap(),&sha,None,&flag,Duration::from_secs(120),|id|{pid=id;assert!(OpenOptions::new().write(true).open(&copy).is_err());assert!(std::fs::rename(&copy,copy.with_extension("renamed.mp4")).is_err());media_video_decode_cancel("unit_video_running".into()).unwrap();});assert!(pid>0);assert!(result.unwrap_err().contains("取消"));drop(guard);assert!(OpenOptions::new().write(true).open(&copy).is_ok());assert_eq!(format!("{:x}",Sha256::digest(std::fs::read(&copy).unwrap())),sha);std::fs::remove_file(&copy).unwrap();}
 #[test] #[ignore="需要显式本地视频与FFmpeg"] fn spawned_timeout_reaped(){let(path,sha)=fixture();let result=decode_started(&path,&sha,None,&AtomicBool::new(false),Duration::from_secs(2),|_|std::thread::sleep(Duration::from_secs(3)));assert!(result.unwrap_err().contains("时限"));assert!(locked_file(Path::new(&path)).is_ok());}
}

#[derive(Default)]
struct Tasks {active:HashMap<String,Arc<AtomicBool>>,early:VecDeque<(String,Instant)>}
fn tasks()->&'static Mutex<Tasks>{static TASKS:OnceLock<Mutex<Tasks>>=OnceLock::new();TASKS.get_or_init(||Mutex::new(Tasks::default()))}
fn valid_id(id:&str)->bool{!id.is_empty()&&id.len()<=128&&id.bytes().all(|b|b.is_ascii_alphanumeric()||b==b'_'||b==b'-')}
struct TaskGuard(String);
impl Drop for TaskGuard {fn drop(&mut self){if let Ok(mut tasks)=tasks().lock(){tasks.active.remove(&self.0);}}}
fn register(id:&str)->Result<(TaskGuard,Arc<AtomicBool>),String>{
 if !valid_id(id){return Err("视频检查任务ID无效".into());}
 let mut t=tasks().lock().map_err(|_|"视频检查任务锁不可用")?;
 t.early.retain(|(_,at)|at.elapsed()<Duration::from_secs(60));
 if t.active.contains_key(id){return Err("原视频检查任务仍在执行，不复用ID".into());}
 if let Some(index)=t.early.iter().position(|(key,_)|key==id){t.early.remove(index);return Err("视频检查已取消".into());}
 if t.active.len()>=2{return Err("已有两项完整解码检查，请稍后重试".into());}
 let flag=Arc::new(AtomicBool::new(false));t.active.insert(id.into(),flag.clone());Ok((TaskGuard(id.into()),flag))
}
#[tauri::command]
pub fn media_video_decode_cancel(request_id:String)->Result<(),String>{
 if !valid_id(&request_id){return Err("视频检查任务ID无效".into());}
 let mut t=tasks().lock().map_err(|_|"视频检查任务锁不可用")?;
 if let Some(flag)=t.active.get(&request_id){flag.store(true,Ordering::SeqCst);}else{
  t.early.retain(|(key,at)|key!=&request_id&&at.elapsed()<Duration::from_secs(60));
  while t.early.len()>=64{t.early.pop_front();}t.early.push_back((request_id,Instant::now()));
 }Ok(())
}
#[tauri::command]
pub async fn media_video_decode(input:String,expected_sha256:String,request_id:String,ffmpeg_path:Option<String>)->Result<VideoDecodeProof,String>{
 let (guard,flag)=register(&request_id)?;
 tauri::async_runtime::spawn_blocking(move||{let _guard=guard;let mut proof=decode(&input,&expected_sha256,ffmpeg_path,&flag,Duration::from_secs(120))?;proof.request_id=request_id;Ok(proof)}).await.map_err(|e|format!("视频检查执行失败：{e}"))?
}
fn check(cancel:&AtomicBool,start:Instant,timeout:Duration)->Result<(),String>{
 if cancel.load(Ordering::SeqCst){return Err("视频完整解码已取消".into());}
 if start.elapsed()>=timeout{return Err("视频完整解码超过时限，未通过".into());}Ok(())
}
fn locked_file(path:&Path)->Result<File,String>{
 let mut options=OpenOptions::new();options.read(true);
 #[cfg(windows)]{use std::os::windows::fs::OpenOptionsExt;options.share_mode(1);}
 options.open(path).map_err(|e|format!("无法只读锁定视频文件：{e}"))
}
fn file_hash(file:&mut File,cancel:&AtomicBool,start:Instant,timeout:Duration)->Result<String,String>{
 file.seek(SeekFrom::Start(0)).map_err(|e|e.to_string())?;let mut hash=Sha256::new();let mut buf=[0u8;65536];
 loop{check(cancel,start,timeout)?;let count=file.read(&mut buf).map_err(|e|e.to_string())?;if count==0{break;}hash.update(&buf[..count]);}Ok(format!("{:x}",hash.finalize()))
}
fn decoder_path(custom:Option<String>)->Result<std::path::PathBuf,String>{
 if let Some(path)=custom.filter(|p|!p.trim().is_empty()){
  let p=std::path::PathBuf::from(path);if p.is_absolute()&&p.is_file()&&p.file_name().is_some_and(|n|{let name=n.to_string_lossy().to_ascii_lowercase();name=="ffmpeg"||name=="ffmpeg.exe"||name.starts_with("ffmpeg-")&&(!cfg!(windows)||name.ends_with(".exe"))}){return Ok(p);}return Err("所选FFmpeg不可用，不自动更换配置".into());
 }
 let mut dirs=std::env::split_paths(&std::env::var_os("PATH").unwrap_or_default()).collect::<Vec<_>>();
 dirs.extend(["C:/ffmpeg/bin","C:/Program Files/ffmpeg/bin","C:/Program Files (x86)/ffmpeg/bin"].map(std::path::PathBuf::from));
 for dir in dirs{let p=dir.join(if cfg!(windows){"ffmpeg.exe"}else{"ffmpeg"});if p.is_file(){return Ok(p);}}
 Err("未找到已有FFmpeg，完整解码尚未通过；不会自动安装或转云端".into())
}
fn drain(mut stream:impl Read)->(Vec<u8>,bool){
 let mut tail=Vec::new();let mut bytes=[0u8;4096];let mut seen=false;
 loop{match stream.read(&mut bytes){Ok(0)|Err(_)=>break,Ok(n)=>{seen=true;tail.extend_from_slice(&bytes[..n]);if tail.len()>16384{tail.drain(..tail.len()-16384);}}}}(tail,seen)
}
fn decode(input:&str,expected:&str,ffmpeg:Option<String>,cancel:&AtomicBool,timeout:Duration)->Result<VideoDecodeProof,String>{
 decode_started(input,expected,ffmpeg,cancel,timeout,|_|{})
}
fn decode_started(input:&str,expected:&str,ffmpeg:Option<String>,cancel:&AtomicBool,timeout:Duration,on_started:impl FnOnce(u32))->Result<VideoDecodeProof,String>{
 let start=Instant::now();check(cancel,start,timeout)?;
 if expected.len()!=64||!expected.bytes().all(|b|b.is_ascii_digit()||(b'a'..=b'f').contains(&b)){return Err("视频缺少真实SHA-256凭证".into());}
 let path=Path::new(input);if !path.is_absolute()||input.starts_with("\\\\")||input.contains("://"){return Err("完整解码仅接本地绝对视频路径".into());}
 let path=path.canonicalize().map_err(|e|format!("原视频文件不可读：{e}"))?;
 if path.to_string_lossy().starts_with("\\\\?\\UNC\\"){return Err("完整解码不读取网络共享视频".into());}
 let mut file=locked_file(&path)?;let before=file.metadata().map_err(|e|e.to_string())?;
 if !before.is_file()||before.len()==0||before.len()>256*1024*1024{return Err("视频为空或超过256MiB完整检查上限".into());}
 if file_hash(&mut file,cancel,start,timeout)?!=expected{return Err("视频字节与原SHA凭证不符".into());}
 let exe=decoder_path(ffmpeg)?;check(cancel,start,timeout)?;
 let mut command=Command::new(exe);
 command.args(["-hide_banner","-nostdin","-v","error","-xerror","-err_detect","explode","-threads","2","-max_alloc","268435456","-protocol_whitelist","file","-format_whitelist","mov,matroska,webm,avi,mpegts","-i"]).arg(&path)
  .args(["-map","0:V","-map","0:a?","-progress","pipe:1","-stats_period","0.5","-f","null","-"])
  .stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
 #[cfg(windows)]{use std::os::windows::process::CommandExt;command.creation_flags(0x08000000);}
 let mut child=command.spawn().map_err(|e|format!("FFmpeg检查启动失败：{e}"))?;
 let stdout=child.stdout.take().expect("已配置检查进度管道");let stderr=child.stderr.take().expect("已配置检查诊断管道");
 let out_reader=std::thread::spawn(move||drain(stdout));let err_reader=std::thread::spawn(move||drain(stderr));
 on_started(child.id());
 let exit=loop{if let Err(error)=check(cancel,start,timeout){break Err(error);}match child.try_wait(){Ok(Some(exit))=>break Ok(exit),Ok(None)=>std::thread::sleep(Duration::from_millis(30)),Err(e)=>break Err(format!("等待FFmpeg失败：{e}"))}};
 if exit.is_err(){let _=child.kill();}let _=child.wait();
 let output=out_reader.join().map_err(|_|"完整解码进度读取失败")?;let diagnostic=err_reader.join().map_err(|_|"完整解码诊断读取失败")?;
 let exit=exit?;check(cancel,start,timeout)?;
 if !exit.success()||diagnostic.1{return Err(format!("视频完整解码失败：{}",String::from_utf8_lossy(&diagnostic.0).chars().take(1200).collect::<String>()));}
 let progress=String::from_utf8_lossy(&output.0);let frames=progress.lines().filter_map(|l|l.strip_prefix("frame=").and_then(|v|v.trim().parse::<u64>().ok())).max().unwrap_or(0);
 if frames==0||!progress.lines().any(|l|l.trim()=="progress=end"){return Err("未收到完整EOF与有效视频帧，检查未通过".into());}
 if file_hash(&mut file,cancel,start,timeout)?!=expected||file.metadata().map_err(|e|e.to_string())?.len()!=before.len(){return Err("解码期间原视频字节发生变化".into());}
 Ok(VideoDecodeProof{schema_version:1,request_id:String::new(),sha256:expected.into(),byte_length:before.len(),decoded_frames:frames,video_scope:"all-moving".into(),audio_checked:true,complete:true})
}
