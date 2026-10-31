// 无网络、无模型的原任务查询替身；真实桥进程调用日志用于证明没有重新提交。
use std::io::{self,BufRead,Write};
fn field(s:&str,k:&str)->String{s.split(&format!("\"{k}\":\"")).nth(1).unwrap_or("").split('"').next().unwrap_or("").into()}
fn main(){for line in io::stdin().lock().lines().map_while(Result::ok){let id=line.split("\"id\":").nth(1).unwrap_or("0").split(|c:char|!c.is_ascii_digit()).next().unwrap_or("0");let method=field(&line,"method");if let Ok(path)=std::env::var("MOMO_CODEX_RECOVERY_FAKE_LOG"){let mut f=std::fs::OpenOptions::new().create(true).append(true).open(path).unwrap();writeln!(f,"{method}").unwrap();}
 let early=std::env::var("MOMO_CODEX_RECOVERY_FAKE_EARLY").is_ok();
 let result=match method.as_str(){"initialize"=>"{}".to_owned(),"initialized"=>continue,"account/read" if early=>r#"{"account":{"type":"chatgpt"}}"#.into(),"account/rateLimits/read" if early=>"{}".into(),"thread/start" if early=>r#"{"thread":{"id":"thread-original"}}"#.into(),"turn/start" if early=>{
  let image=std::env::var("MOMO_CODEX_RECOVERY_FAKE_PNG").unwrap();
  for turn in ["foreign-turn","turn-original"]{
   println!(r#"{{"method":"item/completed","params":{{"threadId":"thread-original","turnId":"{turn}","item":{{"id":"image-{turn}","type":"imageGeneration","status":"completed","result":"{image}"}}}}}}"#);
   println!(r#"{{"method":"turn/completed","params":{{"threadId":"thread-original","turn":{{"id":"{turn}","status":"completed"}}}}}}"#);
  }
  r#"{"turn":{"id":"turn-original"}}"#.into()
 },"thread/read"=>r#"{"thread":{"id":"thread-original"}}"#.into(),"thread/turns/list"=>r#"{"data":[{"id":"turn-other","status":"completed"},{"id":"turn-original","status":"completed"}],"nextCursor":null}"#.into(),"thread/items/list"=>{let image=std::env::var("MOMO_CODEX_RECOVERY_FAKE_PNG").unwrap();format!(r#"{{"data":[{{"turnId":"turn-original","item":{{"id":"image-original","type":"imageGeneration","status":"completed","result":"{image}"}}}}],"nextCursor":null}}"#)},_=>{println!(r#"{{"id":{id},"error":{{"message":"禁止生成或未知方法"}}}}"#);continue;}};println!(r#"{{"id":{id},"result":{result}}}"#);io::stdout().flush().unwrap();}}
