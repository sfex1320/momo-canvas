//! 原图片任务的持久回执与只读恢复。恢复端口没有 prepare/commit/turn/start 能力。
use super::*;
use std::{
    collections::HashSet,
    fs::{self, OpenOptions},
    io::Read,
};
static JOURNAL_LOCK: Mutex<()> = Mutex::new(());
const MAX_RECORD: usize = 128 * 1024;
const MAX_PAGES: usize = 32;
const MAX_REPLY: usize = 96 * 1024 * 1024;
#[derive(Clone, Serialize, Deserialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Scope {
    pub board_id: String,
    pub node_id: String,
    pub input_signature: String,
    pub run_id: Option<String>,
    pub task_id: Option<String>,
    pub attempt_id: Option<String>,
}
#[derive(Clone, Serialize, Deserialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Output {
    pub item_id: String,
    pub sha256: String,
    pub pixel_sha256: String,
    pub width: u32,
    pub height: u32,
    pub bytes: usize,
}
#[derive(Clone, Serialize, Deserialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Record {
    pub schema_version: u8,
    pub id: String,
    pub revision: u64,
    pub previous: String,
    pub created_at: u64,
    pub updated_at: u64,
    pub request_sha256: String,
    pub executable: String,
    pub executable_sha256: String,
    pub prompt: String,
    pub scope: Option<Scope>,
    pub state: String,
    pub thread_id: Option<String>,
    pub turn_id: Option<String>,
    pub dispatch_sha256: Option<String>,
    pub outputs: Vec<Output>,
}
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Envelope {
    record: Record,
    sha256: String,
}
pub struct Journal {
    dir: PathBuf,
    pub record: Record,
    checksum: String,
}
fn now() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}
fn hash(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
}
fn key(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 160
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}
fn sha(id: &str) -> bool {
    id.len() == 64
        && id
            .bytes()
            .all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase())
}
fn fail<T>(message: &str) -> R<T> {
    Err(format!("Codex原任务恢复拒绝：{message}"))
}
// load已校验完整摘要链且禁止删除既有身份/输出；仅本地派发前状态可证明未提交。
fn confirmed_not_dispatched(r: &Record) -> bool {
    matches!(r.state.as_str(), "prepared" | "failed")
        && r.thread_id.is_none() && r.turn_id.is_none()
        && r.dispatch_sha256.is_none() && r.outputs.is_empty()
}
fn safe_file(path: &Path, max: usize) -> R<Vec<u8>> {
    let meta = fs::symlink_metadata(path).map_err(|e| format!("原任务文件不可读：{e}"))?;
    if !meta.is_file() || meta.file_type().is_symlink() || meta.len() > max as u64 {
        return fail("文件类型或大小异常");
    }
    let mut file = fs::File::open(path).map_err(|e| e.to_string())?;
    let mut bytes = Vec::new();
    Read::by_ref(&mut file)
        .take(max as u64 + 1)
        .read_to_end(&mut bytes)
        .map_err(|e| e.to_string())?;
    if bytes.len() > max || bytes.len() as u64 != meta.len() {
        return fail("读取期间文件长度变化");
    };
    Ok(bytes)
}
fn executable_digest(path:&Path)->R<String>{
    let before=fs::symlink_metadata(path).map_err(|e|e.to_string())?;
    if !before.is_file()||before.file_type().is_symlink()||before.len()>512*1024*1024{return fail("原Codex程序类型或大小异常")}
    let mut file=fs::File::open(path).map_err(|e|e.to_string())?;let mut digest=Sha256::new();let mut buffer=[0u8;65536];let mut total=0u64;
    loop{let count=file.read(&mut buffer).map_err(|e|e.to_string())?;if count==0{break};total+=count as u64;if total>512*1024*1024{return fail("原Codex程序超限")};digest.update(&buffer[..count]);}
    let after=fs::symlink_metadata(path).map_err(|e|e.to_string())?;if total!=before.len()||after.len()!=before.len()||after.modified().ok()!=before.modified().ok(){return fail("读取期间原Codex程序已变化")};Ok(format!("{:x}",digest.finalize()))
}
fn directory(path: &Path) -> R<()> {
    let m = fs::symlink_metadata(path).map_err(|e| e.to_string())?;
    if !m.is_dir() || m.file_type().is_symlink() {
        return fail("目录类型异常");
    };
    Ok(())
}
fn atomic_new(path: &Path, bytes: &[u8]) -> R<()> {
    let tmp = path.with_extension(format!("tmp-{}-{}", std::process::id(), now()));
    let mut f = OpenOptions::new()
        .create_new(true)
        .write(true)
        .open(&tmp)
        .map_err(|e| e.to_string())?;
    f.write_all(bytes)
        .and_then(|_| f.sync_all())
        .map_err(|e| e.to_string())?;
    drop(f);
    // 同目录硬链接保证目标不可覆盖，崩溃时只会留下可忽略的自有tmp，不出现半份正式JSON。
    fs::hard_link(&tmp, path).map_err(|e| format!("原任务原子保存失败：{e}"))?;
    fs::remove_file(tmp).map_err(|e| e.to_string())?;
    Ok(())
}
fn validate(r: &Record) -> R<()> {
    if r.schema_version != 1
        || !key(&r.id)
        || !sha(&r.request_sha256)
        || !sha(&r.executable_sha256)
        || r.revision > 4096
        || r.prompt.len() > 32768
        || r.outputs.len() > 16
        || !matches!(
            r.state.as_str(),
            "prepared" | "dispatched" | "provider-known" | "complete" | "failed"
        )
    {
        return fail("记录结构无效");
    }
    if let Some(s) = &r.scope {
        if !key(&s.board_id)
            || !key(&s.node_id)
            || !sha(&s.input_signature)
            || [&s.run_id, &s.task_id, &s.attempt_id]
                .into_iter()
                .flatten()
                .any(|s| !key(s))
            || [
                s.run_id.is_some(),
                s.task_id.is_some(),
                s.attempt_id.is_some(),
            ]
            .iter()
            .any(|p| *p != s.run_id.is_some())
        {
            return fail("原画布/任务作用域无效");
        }
    }
    if r.thread_id.as_ref().is_some_and(|s| !key(s))
        || r.turn_id.as_ref().is_some_and(|s| !key(s))
        || r.dispatch_sha256.as_ref().is_some_and(|s| !sha(s))
    {
        return fail("原提交身份无效");
    }
    if r.turn_id.is_some() && (r.thread_id.is_none() || r.dispatch_sha256.is_none()) {
        return fail("原turn缺提交证明");
    }
    let mut ids = HashSet::new();
    let mut total = 0usize;
    for o in &r.outputs {
        total = total.checked_add(o.bytes).ok_or("输出字节数溢出")?;
        if !key(&o.item_id)
            || !ids.insert(&o.item_id)
            || !sha(&o.sha256)
            || !sha(&o.pixel_sha256)
            || o.bytes == 0
            || total > 64 * 1024 * 1024
            || o.width == 0
            || o.height == 0
            || o.width as u64 * o.height as u64 > 64_000_000
        {
            return fail("输出凭证无效");
        }
    }
    if r.state == "complete" && (r.turn_id.is_none() || r.outputs.is_empty()) {
        return fail("完成态缺原turn或真实图片");
    };
    Ok(())
}
impl Journal {
    fn base(root: &Path) -> PathBuf {
        root.join("original-image-tasks")
    }
    pub fn create(root: &Path, id: &str, exe: &str, request: &ImageRequest) -> R<Self> {
        if !key(id) {
            return fail("任务编号无效");
        };
        let _lock = JOURNAL_LOCK.lock().map_err(|_| "原任务锁不可用")?;
        if request.prompt.trim().is_empty() || request.prompt.len() > 32768 || request.refs.len() > 8 {
            return fail("原请求为空或超过边界");
        }
        let executable = locate(exe)?;
        let executable_sha256 = executable_digest(&executable)?;
        let refs = request
            .refs
            .iter()
            .map(|s| decode_image(s).map(|b| hash(&b)))
            .collect::<R<Vec<_>>>()?;
        let prompt = image_prompt::build(
            request.operation.as_deref(),
            &request.prompt,
            !request.refs.is_empty(),
            request.size.as_deref(),
            request.background.as_deref(),
        )?;
        let request_sha256=hash(serde_json::to_string(&json!({"prompt":prompt,"operation":request.operation,"refs":refs,"size":request.size,"background":request.background,"newConversation":request.new_conversation,"scope":request.recovery_scope})).map_err(|e|e.to_string())?.as_bytes());
        let r = Record {
            schema_version: 1,
            id: id.into(),
            revision: 0,
            previous: String::new(),
            created_at: now(),
            updated_at: now(),
            request_sha256,
            executable: executable.to_string_lossy().into_owned(),
            executable_sha256,
            prompt: request.prompt.clone(),
            scope: request.recovery_scope.clone(),
            state: "prepared".into(),
            thread_id: None,
            turn_id: None,
            dispatch_sha256: None,
            outputs: vec![],
        };
        validate(&r)?;
        let base = Self::base(root);
        fs::create_dir_all(&base).map_err(|e| e.to_string())?;
        directory(&base)?;
        let dir = base.join(id);
        fs::create_dir(&dir).map_err(|e| format!("原任务编号已占用或无法创建，不重投：{e}"))?;
        let mut j = Self {
            dir,
            record: r,
            checksum: String::new(),
        };
        j.write()?;
        Ok(j)
    }
    pub fn load(root: &Path, id: &str) -> R<Self> {
        if !key(id) {
            return fail("任务编号无效");
        };
        let base = Self::base(root);
        directory(&base)?;
        let dir = base.join(id);
        directory(&dir)?;
        let mut seq = fs::read_dir(&dir)
            .map_err(|e| e.to_string())?
            .filter_map(Result::ok)
            .filter_map(|e| {
                e.file_name()
                    .to_str()
                    .and_then(|n| n.strip_suffix(".json"))
                    .and_then(|n| n.parse::<u64>().ok())
            })
            .collect::<Vec<_>>();
        seq.sort_unstable();
        if seq.is_empty() || seq.len() > 4097 {
            return fail("缺少有界原记录");
        };
        let mut prior: Option<Record> = None;
        let mut checksum = String::new();
        for (i, n) in seq.iter().enumerate() {
            if *n != i as u64 {
                return fail("记录序列缺失");
            };
            let e: Envelope =
                serde_json::from_slice(&safe_file(&dir.join(format!("{n:08}.json")), MAX_RECORD)?)
                    .map_err(|e| format!("原记录损坏：{e}"))?;
            validate(&e.record)?;
            let bytes = serde_json::to_vec(&e.record).map_err(|e| e.to_string())?;
            if hash(&bytes) != e.sha256
                || e.record.id != id
                || e.record.revision != *n
                || e.record.previous != checksum
            {
                return fail("原记录摘要/链/身份不一致");
            }
            if let Some(p) = &prior {
                let r = &e.record;
                if (
                    r.id.as_str(),
                    r.request_sha256.as_str(),
                    r.executable.as_str(),
                    r.executable_sha256.as_str(),
                    &r.scope,
                    r.created_at,
                ) != (
                    p.id.as_str(),
                    p.request_sha256.as_str(),
                    p.executable.as_str(),
                    p.executable_sha256.as_str(),
                    &p.scope,
                    p.created_at,
                ) || r.prompt != p.prompt
                    || r.updated_at < p.updated_at
                    || p.thread_id.is_some() && r.thread_id != p.thread_id
                    || p.turn_id.is_some() && r.turn_id != p.turn_id
                    || p.dispatch_sha256.is_some() && r.dispatch_sha256 != p.dispatch_sha256
                    || p.outputs.iter().any(|o| !r.outputs.contains(o))
                    || !confirmed_not_dispatched(p) && confirmed_not_dispatched(r)
                {
                    return fail("原任务身份或输出被改写");
                }
            }
            checksum = e.sha256;
            prior = Some(e.record);
        }
        Ok(Self {
            dir,
            record: prior.unwrap(),
            checksum,
        })
    }
    fn write(&mut self) -> R<()> {
        validate(&self.record)?;
        let sha256 = hash(&serde_json::to_vec(&self.record).map_err(|e| e.to_string())?);
        let bytes = serde_json::to_vec(&Envelope {
            record: self.record.clone(),
            sha256: sha256.clone(),
        })
        .map_err(|e| e.to_string())?;
        if bytes.len() > MAX_RECORD {
            return fail("原记录超过上限");
        };
        atomic_new(
            &self.dir.join(format!("{:08}.json", self.record.revision)),
            &bytes,
        )?;
        self.checksum = sha256;
        Ok(())
    }
    fn save(&mut self, change: impl FnOnce(&mut Record)) -> R<()> {
        let _lock = JOURNAL_LOCK.lock().map_err(|_| "原任务锁不可用")?;
        let root = self
            .dir
            .parent()
            .and_then(Path::parent)
            .ok_or("原任务目录错误")?;
        let latest = Self::load(root, &self.record.id)?;
        if latest.record != self.record || latest.checksum != self.checksum {
            return fail("原记录版本已变化");
        }
        let old = self.record.clone();
        change(&mut self.record);
        self.record.previous = self.checksum.clone();
        self.record.revision += 1;
        self.record.updated_at = now().max(old.updated_at);
        if let Err(e) = self.write() {
            self.record = old;
            return Err(e);
        };
        Ok(())
    }
    pub fn dispatch(&mut self, thread: &str, wire: &Value) -> R<()> {
        if self.record.state != "prepared" || !key(thread) {
            return fail("原任务已提交，不允许重投");
        };
        let digest = hash(wire.to_string().as_bytes());
        self.save(|r| {
            r.thread_id = Some(thread.into());
            r.dispatch_sha256 = Some(digest);
            r.state = "dispatched".into()
        })
    }
    pub fn provider(&mut self, turn: &str) -> R<()> {
        if !key(turn)
            || self.record.thread_id.is_none()
            || self.record.dispatch_sha256.is_none()
            || self.record.turn_id.as_ref().is_some_and(|t| t != turn)
        {
            return fail("回执不是原提交的turn");
        };
        if self.record.turn_id.as_deref() == Some(turn) {
            return Ok(());
        };
        self.save(|r| {
            r.turn_id = Some(turn.into());
            r.state = "provider-known".into()
        })
    }
    pub fn image(&mut self, item: &Value) -> R<()> {
        if item["type"]!="imageGeneration"||item["status"]!="completed" {return fail("原图片item尚未确认完成");}
        if self.record.turn_id.is_none() {
            return fail("原turn未知，不采用图片");
        };
        let id = item["id"]
            .as_str()
            .filter(|s| key(s))
            .ok_or("缺少原图片item ID")?;
        let raw = item["result"].as_str().ok_or("原图片未提供可验证内容")?;
        let png = decode_image(raw)?;
        if png.len() > 64 * 1024 * 1024 {
            return fail("原图片超限");
        };
        let image = image::load_from_memory(&png).map_err(|e| e.to_string())?;
        let output = Output {
            item_id: id.into(),
            sha256: hash(&png),
            pixel_sha256: fingerprint(&png)?,
            width: image.width(),
            height: image.height(),
            bytes: png.len(),
        };
        if let Some(old) = self.record.outputs.iter().find(|o| o.item_id == id) {
            return if old == &output {
                Ok(())
            } else {
                fail("同一原item回传不同图片")
            };
        }
        let objects = self.dir.join("objects");
        fs::create_dir_all(&objects).map_err(|e| e.to_string())?;
        directory(&objects)?;
        let file = objects.join(format!("{}.png", output.sha256));
        if file.exists() {
            if safe_file(&file, 64 * 1024 * 1024)? != png {
                return fail("已有原结果文件变化");
            }
        } else {
            atomic_new(&file, &png)?
        };
        self.save(|r| r.outputs.push(output))
    }
    pub fn complete(&mut self, status: &str) -> R<()> {
        if self.record.state == "complete" {
            return Ok(());
        };
        if status == "completed" && !self.record.outputs.is_empty() {
            self.save(|r| r.state = "complete".into())
        } else if ["failed", "interrupted"].contains(&status) {
            self.save(|r| r.state = "failed".into())
        } else {
            Ok(())
        }
    }
    pub fn images(&self) -> R<Vec<String>> {
        directory(&self.dir.join("objects"))?;
        let mut rows = vec![];
        for o in &self.record.outputs {
            let b = safe_file(
                &self.dir.join("objects").join(format!("{}.png", o.sha256)),
                64 * 1024 * 1024,
            )?;
            let im = image::load_from_memory(&b).map_err(|e| e.to_string())?;
            if hash(&b) != o.sha256
                || fingerprint(&b)? != o.pixel_sha256
                || b.len() != o.bytes
                || im.width() != o.width
                || im.height() != o.height
            {
                return fail("原输出文件SHA/尺寸变化");
            };
            rows.push(format!("data:image/png;base64,{}", STANDARD.encode(b)))
        }
        Ok(rows)
    }
}
// 只接受这三个查询方法。此封装不向恢复流程提供可计费的写入方法。
fn readonly_call(server: &mut Server, method: &str, params: Value) -> R<Value> {
    if !["thread/read", "thread/turns/list", "thread/items/list"].contains(&method) {
        return fail("非只读原任务查询");
    };
    server.call(method, params)
}
fn page(
    server: &mut Server,
    method: &str,
    params: Value,
    calls: &mut usize,
    bytes: &mut usize,
) -> R<Value> {
    *calls += 1;
    if *calls > MAX_PAGES {
        return fail("原任务查询页数超过上限");
    };
    let v = readonly_call(server, method, params)?;
    *bytes += v.to_string().len();
    if *bytes > MAX_REPLY {
        return fail("原任务查询内容超过上限");
    };
    Ok(v)
}
fn rows(v: &Value) -> R<&Vec<Value>> {
    let a = v["data"].as_array().ok_or("原查询封装未识别")?;
    if a.len() > 50 {
        return fail("原查询页面超限");
    };
    Ok(a)
}
fn cursor(v: &Value, seen: &mut HashSet<String>) -> R<Option<String>> {
    match v.get("nextCursor") {
        None => Ok(None), // 本机官方schema将Optional nextCursor允许省略，省略即末页。
        Some(Value::Null) => Ok(None),
        Some(Value::String(s)) if !s.is_empty() && s.len() <= 2048 && seen.insert(s.clone()) => {
            Ok(Some(s.clone()))
        }
        _ => fail("原查询分页游标缺失/重复"),
    }
}
pub fn query_with(j: &mut Journal, mut call: impl FnMut(&str, Value) -> R<Value>) -> R<String> {
    if confirmed_not_dispatched(&j.record) {
        if j.record.state != "failed" { j.complete("failed")?; }
        return Ok("not-dispatched".into());
    }
    let mut count = 0usize;
    let mut total = 0usize;
    let mut bounded = |method: &str, params: Value| -> R<Value> {
        count += 1;
        if count > MAX_PAGES { return fail("原查询页数超过上限"); }
        let value = call(method, params)?;
        total += value.to_string().len();
        if total > MAX_REPLY { return fail("原查询内容超过上限"); }
        Ok(value)
    };
    let thread = j
        .record
        .thread_id
        .clone()
        .ok_or("原thread未知，不建立新会话")?;
    let turn = j.record.turn_id.clone().ok_or("原turn未知，不猜最近任务")?;
    let metadata = bounded(
        "thread/read",
        json!({"threadId":thread,"includeTurns":false}),
    )?;
    if metadata["thread"]["id"] != thread {
        return fail("查询不是原thread");
    };
    let mut next = None;
    let mut cursors = HashSet::new();
    let mut ids = HashSet::new();
    let status;
    loop {
        let mut params =
            json!({"threadId":thread,"limit":50,"sortDirection":"asc","itemsView":"notLoaded"});
        if let Some(c) = &next {
            params["cursor"] = json!(c)
        }
        let v = bounded("thread/turns/list", params)?;
        let mut found = None;
        for t in rows(&v)? {
            let id = t["id"]
                .as_str()
                .filter(|s| key(s))
                .ok_or("原turn列表结构错误")?;
            if !ids.insert(id.to_owned()) || t.get("threadId").is_some_and(|x| x != &thread) {
                return fail("原turn列表身份重复/错误");
            };
            if id == turn {
                found = Some(t["status"].as_str().ok_or("原turn缺状态")?.to_owned())
            }
        }
        next = cursor(&v, &mut cursors)?;
        if let Some(s) = found {
            status = s;
            break;
        }
        if next.is_none() {
            return fail("有界历史中未找到原turn，不选择最近turn");
        }
    }
    if !["completed", "inProgress", "failed", "interrupted"].contains(&status.as_str()) {
        return fail("原turn状态未知");
    };
    if status != "completed" {
        return Ok(status);
    }
    next = None;
    cursors.clear();
    ids.clear();
    let mut items = vec![];
    loop {
        let mut params = json!({"threadId":thread,"turnId":turn,"limit":50,"sortDirection":"asc"});
        if let Some(c) = &next {
            params["cursor"] = json!(c)
        }
        let v = bounded("thread/items/list", params)?;
        for row in rows(&v)? {
            if row["turnId"] != turn || row.get("threadId").is_some_and(|x| x != &thread) {
                return fail("图片查询条目不是原thread/turn");
            };
            let item = row
                .get("item")
                .filter(|i| i.is_object())
                .ok_or("原item结构未知")?;
            let id = item["id"]
                .as_str()
                .filter(|s| key(s))
                .ok_or("原item编号无效")?;
            if !ids.insert(id.to_owned()) {
                return fail("原item重复");
            };
            if item["type"] == "imageGeneration" {
                items.push(item.clone());
                if items.len() > 16 {
                    return fail("原图片数量超过上限");
                }
            }
        }
        next = cursor(&v, &mut cursors)?;
        if next.is_none() {
            break;
        }
    }
    if items.is_empty() {
        return fail("原turn完成但没有可验证图片，不制造成功");
    };
    // 全部分页和身份确认后才保存结果，不能把不完整列表先标完成。
    for item in &items {
        j.image(item)?
    }
    j.complete("completed")?;
    Ok(status)
}
pub fn list(root: &Path) -> R<Value> {
    let base = Journal::base(root);
    if !base.exists() {
        return Ok(json!({"records":[],"errors":[]}));
    };
    directory(&base)?;
    let mut all = vec![];
    let mut errors=vec![];
    for entry in fs::read_dir(base).map_err(|e| e.to_string())? {
        let e = entry.map_err(|e| e.to_string())?;
        let id = e.file_name().to_string_lossy().into_owned();
        if !key(&id) {errors.push(json!({"id":"invalid-directory","message":"原任务目录编号无效，已保留"}));continue;}
        match Journal::load(root,&id){Ok(j)=>all.push(j.record),Err(e)=>errors.push(json!({"id":id,"message":e.chars().take(240).collect::<String>()}))};
        if all.len()+errors.len() > 1000 {
            return fail("原任务列表超过上限，请保留记录并人工归档");
        }
    }
    all.sort_by_key(|r| std::cmp::Reverse(r.created_at));
    Ok(json!({"records":all,"errors":errors}))
}
pub fn recover(
    root: &Path,
    id: &str,
    request_sha: &str,
    remote: bool,
    flag: Arc<AtomicBool>,
) -> R<Value> {
    let mut j = Journal::load(root, id)?;
    if !sha(request_sha) || j.record.request_sha256 != request_sha {
        return fail("原请求指纹不一致");
    };
    if tasks().lock().map_err(|_| "任务锁不可用")?.contains_key(id) {
        return fail("原任务仍在本机运行，不并发恢复");
    }
    let not_dispatched = confirmed_not_dispatched(&j.record);
    if not_dispatched && j.record.state != "failed" { j.complete("failed")?; }
    let mut status = if not_dispatched {
        "not-dispatched".to_owned()
    } else if j.record.state == "complete" {
        "completed".to_owned()
    } else {
        j.record.state.clone()
    };
    if remote && !not_dispatched && j.record.state != "complete" {
        let exe = PathBuf::from(&j.record.executable);
        if executable_digest(&exe)? != j.record.executable_sha256 {
            return fail("原Codex程序已变化，不能用另一程序认领原任务");
        }
        // turn未知在启动子进程前即拒绝；不读取/更换账号，也不调用额度或生成接口。
        if j.record.turn_id.is_none() {
            return fail("原turn回执未保存，保留未知状态，不猜ID或重新提交");
        }
        let mut server = Server::start(&j.record.executable, root, flag, 45)?;
        let mut calls = 0;
        let mut bytes = 0;
        status = query_with(&mut j, |method, params| {
            page(&mut server, method, params, &mut calls, &mut bytes)
        })?;
    }
    let images = if j.record.state == "complete" {
        j.images()?
    } else {
        vec![]
    };
    Ok(json!({"record":j.record,"images":images,"status":status,"newGenerationCalls":0}))
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn credits_precheck_no_dispatch_predicate() {
        let (_, j) = fixture();
        let mut record = j.record;
        record.state = "prepared".into();record.thread_id = None;record.turn_id = None;record.dispatch_sha256 = None;
        assert!(confirmed_not_dispatched(&record));
        record.state = "failed".into();assert!(confirmed_not_dispatched(&record));
        for state in ["dispatched", "provider-known", "complete"] {
            let mut r=record.clone();r.state=state.into();assert!(!confirmed_not_dispatched(&r));
        }
        let mut r=record.clone();r.thread_id=Some("thread-original".into());assert!(!confirmed_not_dispatched(&r));
        let mut r=record.clone();r.turn_id=Some("turn-original".into());assert!(!confirmed_not_dispatched(&r));
        let mut r=record.clone();r.dispatch_sha256=Some("a".repeat(64));assert!(!confirmed_not_dispatched(&r));
        let mut r=record;r.outputs.push(Output{item_id:"image".into(),sha256:"a".repeat(64),pixel_sha256:"b".repeat(64),width:1,height:1,bytes:1});assert!(!confirmed_not_dispatched(&r));
    }
    #[test]
    fn credits_precheck_no_dispatch_recovery() {
        let (root, original) = fixture();
        let request: ImageRequest=serde_json::from_value(json!({"prompt":"派发前拒绝"})).unwrap();
        let mut j=Journal::create(&root,"never-dispatched",&original.record.executable,&request).unwrap();
        assert_eq!(query_with(&mut j,|_,_|panic!("未派发不能查询provider")).unwrap(),"not-dispatched");
        assert_eq!(j.record.state,"failed");
        let result=recover(&root,&j.record.id,&j.record.request_sha256,true,Arc::new(AtomicBool::new(false))).unwrap();
        assert_eq!(result["status"],"not-dispatched");assert_eq!(result["newGenerationCalls"],0);
        assert!(result["images"].as_array().unwrap().is_empty());
        let revision=j.record.revision;
        assert_eq!(query_with(&mut j,|_,_|panic!("不可重发")).unwrap(),"not-dispatched");assert_eq!(j.record.revision,revision);
        let mut dispatched=Journal::load(&root,&original.record.id).unwrap();
        let mut calls=0;
        assert!(query_with(&mut dispatched,|method,_|{calls+=1;assert_eq!(method,"thread/read");Err("原查询仍启用".into())}).unwrap_err().contains("原查询仍启用"));
        assert_eq!(calls,1);
        dispatched.record.turn_id=None;
        assert!(query_with(&mut dispatched,|_,_|panic!("缺原turn不可猜测")).unwrap_err().contains("原turn未知"));
    }
    #[test]
    fn credits_precheck_dispatch_state_history_cannot_be_erased() {
        let (root, original)=fixture();
        let request: ImageRequest=serde_json::from_value(json!({"prompt":"历史派发证据不可清除"})).unwrap();
        let mut j=Journal::create(&root,"state-history",&original.record.executable,&request).unwrap();
        // 即便旧记录只留下派发状态，后续无身份failed也不能充当未派发证明。
        j.save(|r|r.state="dispatched".into()).unwrap();
        j.save(|r|r.state="failed".into()).unwrap();
        assert!(Journal::load(&root,"state-history").err().unwrap().contains("被改写"));
    }
    static NEXT_TEST:std::sync::atomic::AtomicU64=std::sync::atomic::AtomicU64::new(0);
    fn fixture() -> (PathBuf, Journal) {
        let root = std::env::temp_dir().join(format!(
            "momo-recovery-test-{}-{}-{}",
            std::process::id(),
            now(), NEXT_TEST.fetch_add(1,Ordering::SeqCst)
        ));
        fs::create_dir_all(&root).unwrap();
        let exe = std::env::current_exe().unwrap();
        let request: ImageRequest = serde_json::from_value(
            json!({"prompt":"确定性协议测试，非模型产物","newConversation":true}),
        )
        .unwrap();
        let mut j =
            Journal::create(&root, "fixture-original", exe.to_str().unwrap(), &request).unwrap();
        j.dispatch(
            "thread-original",
            &json!({"method":"turn/start","id":7,"params":{"threadId":"thread-original"}}),
        )
        .unwrap();
        j.provider("turn-original").unwrap();
        (root, j)
    }
    fn png() -> String {
        let mut out = std::io::Cursor::new(vec![]);
        image::RgbaImage::from_pixel(2, 2, image::Rgba([10, 40, 80, 255]))
            .write_to(&mut out, image::ImageFormat::Png)
            .unwrap();
        STANDARD.encode(out.into_inner())
    }
    fn answer(method: &str, p: Value, image: String) -> R<Value> {
        match method {
            "thread/read" => Ok(json!({"thread":{"id":p["threadId"]}})),
            "thread/turns/list" => Ok(
                json!({"data":[{"id":"turn-foreign","status":"completed"},{"id":"turn-original","status":"completed"}],"nextCursor":null}),
            ),
            "thread/items/list" => Ok(
                    json!({"data":[{"turnId":"turn-original","item":{"id":"original-image","type":"imageGeneration","status":"completed","result":image}}],"nextCursor":null}),
            ),
            _ => panic!("禁止生成方法 {method}"),
        }
    }
    #[test]
    fn cold_original_only_and_idempotent() {
        let (root, mut j) = fixture();
        let original = j.record.clone();
        let mut calls = vec![];
        assert_eq!(
            query_with(&mut j, |m, p| {
                calls.push(m.to_owned());
                answer(m, p, png())
            })
            .unwrap(),
            "completed"
        );
        assert_eq!(
            calls,
            vec!["thread/read", "thread/turns/list", "thread/items/list"]
        );
        drop(j);
        let loaded = Journal::load(&root, &original.id).unwrap();
        assert_eq!(loaded.record.request_sha256, original.request_sha256);
        assert_eq!(loaded.images().unwrap().len(), 1);
        let result = recover(
            &root,
            &original.id,
            &original.request_sha256,
            false,
            Arc::new(AtomicBool::new(false)),
        )
        .unwrap();
        assert_eq!(result["newGenerationCalls"], 0);
        assert_eq!(
            Journal::load(&root, &original.id).unwrap().record,
            loaded.record
        );
    }
    #[test]
    fn foreign_turn_and_corrupt_bytes_rejected() {
        let (root, mut j) = fixture();
        let before = j.record.clone();
        let bad = query_with(&mut j, |m, p| {
            if m == "thread/items/list" {
                Ok(
                    json!({"data":[{"turnId":"turn-foreign","item":{"id":"x","type":"imageGeneration","result":png()}}],"nextCursor":null}),
                )
            } else {
                answer(m, p, png())
            }
        });
        assert!(bad.is_err());
        assert_eq!(j.record, before);
        query_with(&mut j, |m, p| answer(m, p, png())).unwrap();
        fs::write(
            j.dir
                .join("objects")
                .join(format!("{}.png", j.record.outputs[0].sha256)),
            b"changed",
        )
        .unwrap();
        assert!(recover(
            &root,
            &j.record.id,
            &j.record.request_sha256,
            false,
            Arc::new(AtomicBool::new(false))
        )
        .is_err());
    }
    #[test]
    fn missing_turn_and_duplicate_id_do_not_spawn_or_resubmit() {
        let (root, j) = fixture();
        assert!(Journal::create(
            &root,
            &j.record.id,
            &j.record.executable,
            &serde_json::from_value(json!({"prompt":"new"})).unwrap()
        )
        .is_err());
        let request: ImageRequest =
            serde_json::from_value(json!({"prompt":"no provider receipt"})).unwrap();
        let early = Journal::create(&root, "missing-turn", &j.record.executable, &request).unwrap();
        let recovered = recover(
            &root,
            &early.record.id,
            &early.record.request_sha256,
            true,
            Arc::new(AtomicBool::new(false))
        )
        .unwrap();
        assert_eq!(recovered["status"], "not-dispatched");
        assert_eq!(recovered["newGenerationCalls"], 0);
        assert_eq!(recovered["images"], json!([]));
    }
    #[test]
    fn journal_tampering_and_stale_writer_rejected() {
        let (root, mut a) = fixture();
        let mut b = Journal::load(&root, &a.record.id).unwrap();
        a.image(&json!({"id":"new-image","type":"imageGeneration","status":"completed","result":png()})).unwrap();
        assert!(b.complete("failed").is_err());
        let file = a.dir.join("00000000.json");
        let mut v: Value = serde_json::from_slice(&fs::read(&file).unwrap()).unwrap();
        v["record"]["prompt"] = json!("changed");
        fs::write(file, v.to_string()).unwrap();
        assert!(Journal::load(&root, &a.record.id).is_err());
    }
    #[test]
    fn pending_turn_and_unbounded_unique_pages_preserve_unknown(){
        let (_root,mut j)=fixture();let before=j.record.clone();
        let pending=query_with(&mut j,|m,p|if m=="thread/turns/list"{Ok(json!({"data":[{"id":"turn-original","status":"inProgress"}],"nextCursor":null}))}else{answer(m,p,png())}).unwrap();
        assert_eq!(pending,"inProgress");assert_eq!(j.record,before);
        let mut n=0;let error=query_with(&mut j,|m,p|{if m=="thread/turns/list"{n+=1;Ok(json!({"data":[{"id":format!("foreign-{n}"),"status":"completed"}],"nextCursor":format!("cursor-{n}")}))}else{answer(m,p,png())}}).unwrap_err();
        assert!(error.contains("页数"));assert_eq!(n,31);assert_eq!(j.record,before);
    }
    #[test]
    fn official_optional_cursor_and_incomplete_image_are_checked(){
        let (_root,mut j)=fixture();let before=j.record.clone();
        let error=query_with(&mut j,|m,p|if m=="thread/items/list"{Ok(json!({"data":[{"turnId":"turn-original","item":{"id":"incomplete","type":"imageGeneration","status":"inProgress","result":png()}}]}))}else{answer(m,p,png())}).unwrap_err();
        assert!(error.contains("完成"));assert_eq!(j.record,before);
        query_with(&mut j,|m,p|{let mut value=answer(m,p,png())?;value.as_object_mut().unwrap().remove("nextCursor");Ok(value)}).unwrap();assert_eq!(j.record.state,"complete");
    }
    #[test]
    #[ignore="需先编译scripts/qa/fake-codex-recovery-server.rs并设置MOMO_CODEX_RECOVERY_FAKE_EXE；无真实模型"]
    fn fake_process_readonly_cold_recovery(){
        let exe=std::env::var("MOMO_CODEX_RECOVERY_FAKE_EXE").unwrap();
        let root=std::env::temp_dir().join(format!("momo-recovery-process-{}-{}",std::process::id(),now()));fs::create_dir_all(&root).unwrap();let log=root.join("methods.log");
        std::env::set_var("MOMO_CODEX_RECOVERY_FAKE_LOG",&log);std::env::set_var("MOMO_CODEX_RECOVERY_FAKE_PNG",png());
        let request:ImageRequest=serde_json::from_value(json!({"prompt":"无模型协议测试，不冒充真实生成","newConversation":true})).unwrap();
        let mut j=Journal::create(&root,"original-process",&exe,&request).unwrap();j.dispatch("thread-original",&json!({"method":"turn/start","id":7})).unwrap();j.provider("turn-original").unwrap();let record=j.record.clone();drop(j);
        let result=recover(&root,&record.id,&record.request_sha256,true,Arc::new(AtomicBool::new(false))).unwrap();assert_eq!(result["newGenerationCalls"],0);assert_eq!(result["images"].as_array().unwrap().len(),1);
        let methods=fs::read_to_string(&log).unwrap();assert_eq!(methods.lines().collect::<Vec<_>>(),vec!["initialize","initialized","thread/read","thread/turns/list","thread/items/list"]);
        let after=Journal::load(&root,&record.id).unwrap().record;
        let repeat=recover(&root,&record.id,&record.request_sha256,true,Arc::new(AtomicBool::new(false))).unwrap();assert_eq!(repeat["images"],result["images"]);assert_eq!(Journal::load(&root,&record.id).unwrap().record,after);assert_eq!(fs::read_to_string(log).unwrap(),methods);
        std::env::remove_var("MOMO_CODEX_RECOVERY_FAKE_LOG");std::env::remove_var("MOMO_CODEX_RECOVERY_FAKE_PNG");
    }
    #[test]
    #[ignore="同一无网络替身验证早到通知，不调用真实模型；需MOMO_CODEX_RECOVERY_FAKE_EXE"]
    fn early_notifications_require_original_start_receipt(){
        let exe=std::env::var("MOMO_CODEX_RECOVERY_FAKE_EXE").unwrap();
        let root=std::env::temp_dir().join(format!("momo-early-notification-{}-{}",std::process::id(),now()));fs::create_dir_all(&root).unwrap();
        std::env::set_var("MOMO_CODEX_RECOVERY_FAKE_EARLY","1");std::env::set_var("MOMO_CODEX_RECOVERY_FAKE_PNG",png());
        let request:ImageRequest=serde_json::from_value(json!({"prompt":"无模型早到通知反例","newConversation":true})).unwrap();
        let j=Journal::create(&root,"early-original",&exe,&request).unwrap();
        let result=generate_tracked(&root,&exe,request,Arc::new(AtomicBool::new(false)),|_|{},Some(j)).unwrap();
        std::env::remove_var("MOMO_CODEX_RECOVERY_FAKE_EARLY");std::env::remove_var("MOMO_CODEX_RECOVERY_FAKE_PNG");
        let cold=Journal::load(&root,"early-original").unwrap();
        assert_eq!(cold.record.turn_id.as_deref(),Some("turn-original"));assert_eq!(cold.record.state,"complete");
        assert_eq!(cold.record.outputs.len(),1);assert_eq!(cold.record.outputs[0].item_id,"image-turn-original");assert_eq!(result["images"].as_array().unwrap().len(),1);assert_eq!(cold.images().unwrap().len(),1);
    }
}
