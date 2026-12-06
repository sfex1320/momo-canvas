use serde::{Deserialize, Serialize};
use std::{
    fs, io,
    path::PathBuf,
    time::{Duration, Instant},
};
use subtle::ConstantTimeEq;

const WINDOW: Duration = Duration::from_secs(300);

#[derive(Serialize, Deserialize)]
struct Credential {
    origin: String,
    token: String,
}

pub struct Pairing {
    code: Option<([u8; 6], Instant)>,
    failures: u8,
    locked_until: Option<Instant>,
    credential: Option<Credential>,
    file: PathBuf,
}

impl Pairing {
    pub fn open(file: PathBuf) -> io::Result<Self> {
        let credential = match fs::read(&file) {
            Ok(data) => {
                let c: Credential = serde_json::from_slice(&data)?;
                if c.token.len() != 64 || !c.token.bytes().all(|b| b.is_ascii_hexdigit()) {
                    return Err(io::Error::other("本地配对凭证损坏"));
                }
                Some(c)
            }
            Err(e) if e.kind() == io::ErrorKind::NotFound => None,
            Err(e) => return Err(e),
        };
        Ok(Self {
            code: None,
            failures: 0,
            locked_until: None,
            credential,
            file,
        })
    }

    pub fn refresh(&mut self) -> io::Result<String> {
        // 拒绝采样，保证六位码等概率。
        let number = loop {
            let n = getrandom::u32().map_err(|_| io::Error::other("系统随机数不可用"))?;
            if n < 4_294_000_000 {
                break n % 1_000_000;
            }
        };
        let code = format!("{number:06}");
        self.code = Some((code.as_bytes().try_into().unwrap(), Instant::now() + WINDOW));
        Ok(code)
    }

    pub fn paired_with(&self, origin: &str) -> bool {
        self.credential.as_ref().is_some_and(|c| c.origin == origin)
    }

    pub fn authorized(&self, origin: &str, token: &str) -> bool {
        self.credential.as_ref().is_some_and(|c| {
            c.origin == origin && bool::from(c.token.as_bytes().ct_eq(token.as_bytes()))
        })
    }

    pub fn pair(&mut self, origin: &str, input: &str) -> Result<String, (u16, &'static str)> {
        let now = Instant::now();
        if self.locked_until.is_some_and(|end| now < end) {
            return Err((429, "配对错误次数过多，请稍后重试"));
        }
        if !self.code.is_some_and(|(code, end)| {
            now < end && bool::from(code.as_slice().ct_eq(input.as_bytes()))
        }) {
            self.failures += 1;
            if self.failures >= 5 {
                self.failures = 0;
                self.locked_until = Some(now + WINDOW);
            }
            return Err((401, "配对码错误、已使用或过期"));
        }
        let mut key = [0u8; 32];
        getrandom::fill(&mut key).map_err(|_| (500, "系统随机数不可用"))?;
        let token = hex::encode(key);
        let c = Credential {
            origin: origin.to_owned(),
            token: token.clone(),
        };
        // 临时文件与凭证在同一用户目录，写盘成功后再消费配对码。
        (|| -> io::Result<()> {
            let mut tmp = tempfile::NamedTempFile::new_in(self.file.parent().unwrap())?;
            serde_json::to_writer(&mut tmp, &c)?;
            tmp.as_file().sync_all()?;
            tmp.persist(&self.file)?;
            Ok(())
        })()
        .map_err(|_| (500, "无法保存配对凭证"))?;
        self.credential = Some(c);
        self.code = None;
        self.failures = 0;
        Ok(token)
    }
}
