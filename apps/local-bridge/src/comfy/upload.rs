use bytes::{Buf, BytesMut};
use std::{collections::HashSet, io};
use tokio::io::{AsyncRead, AsyncReadExt, AsyncSeekExt, AsyncWrite, AsyncWriteExt};

fn invalid() -> io::Error {
    io::Error::new(
        io::ErrorKind::InvalidData,
        "素材表单包含无效字段、路径或文件名",
    )
}

pub(super) fn boundary(content_type: &str) -> Option<&str> {
    let (kind, field) = content_type.split_once(';')?;
    if !kind.trim().eq_ignore_ascii_case("multipart/form-data") {
        return None;
    }
    let (key, raw) = field.trim().split_once('=')?;
    let value = raw
        .strip_prefix('"')
        .and_then(|v| v.strip_suffix('"'))
        .unwrap_or(raw);
    (key.eq_ignore_ascii_case("boundary")
        && !value.is_empty()
        && value.len() <= 70
        && value
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.')))
    .then_some(value)
}

struct Parts<R> {
    reader: R,
    pending: BytesMut,
}

impl<R: AsyncRead + Unpin> Parts<R> {
    async fn fill(&mut self) -> io::Result<usize> {
        let mut chunk = [0u8; 16384];
        let n = self.reader.read(&mut chunk).await?;
        self.pending.extend_from_slice(&chunk[..n]);
        Ok(n)
    }

    async fn line(&mut self) -> io::Result<String> {
        loop {
            if let Some(end) = self.pending.iter().position(|b| *b == b'\n') {
                if end > 4096 {
                    return Err(invalid());
                }
                let line = self.pending.split_to(end + 1);
                return std::str::from_utf8(&line)
                    .ok()
                    .and_then(|v| v.strip_suffix("\r\n"))
                    .map(str::to_owned)
                    .ok_or_else(invalid);
            }
            if self.pending.len() > 4096 {
                return Err(invalid());
            }
            // 部分浏览器的结束标记后没有换行。
            if self.fill().await? == 0 {
                return if self.pending.as_ref() == b"--" {
                    self.pending.clear();
                    Ok("--".into())
                } else {
                    Err(invalid())
                };
            }
        }
    }

    async fn copy_part(
        &mut self,
        marker: &[u8],
        out: &mut (impl AsyncWrite + Unpin),
        limit: u64,
    ) -> io::Result<()> {
        let mut written = 0;
        loop {
            let end = self
                .pending
                .windows(marker.len())
                .position(|bytes| bytes == marker);
            let n = end.unwrap_or_else(|| self.pending.len().saturating_sub(marker.len() - 1));
            written += n as u64;
            if written > limit {
                return Err(invalid());
            }
            out.write_all(&self.pending.split_to(n)).await?;
            if end.is_some() {
                self.pending.advance(marker.len());
                return Ok(());
            }
            if self.fill().await? == 0 {
                return Err(invalid());
            }
        }
    }
}

fn disposition(value: &str) -> io::Result<(String, Option<String>)> {
    let mut parts = value.split(';').map(str::trim);
    if parts.next() != Some("form-data") {
        return Err(invalid());
    }
    let (mut name, mut filename) = (None, None);
    for part in parts {
        let (key, raw) = part.split_once('=').ok_or_else(invalid)?;
        let text = raw
            .strip_prefix('"')
            .and_then(|v| v.strip_suffix('"'))
            .ok_or_else(invalid)?;
        match key {
            "name" if name.is_none() => name = Some(text.to_owned()),
            "filename" if filename.is_none() => filename = Some(text.to_owned()),
            _ => return Err(invalid()),
        }
    }
    Ok((name.ok_or_else(invalid)?, filename))
}

fn media_name(filename: &str) -> bool {
    !filename.contains('/')
        && super::proxy::relative(filename)
        && filename.rsplit_once('.').is_some_and(|(_, ext)| {
            matches!(
                ext.to_ascii_lowercase().as_str(),
                "png"
                    | "gif"
                    | "jpg"
                    | "jpeg"
                    | "webp"
                    | "avif"
                    | "bmp"
                    | "tif"
                    | "tiff"
                    | "mp4"
                    | "webm"
                    | "mov"
                    | "mkv"
                    | "avi"
                    | "wav"
                    | "mp3"
                    | "m4a"
                    | "ogg"
                    | "flac"
                    | "aac"
                    | "opus"
            )
        })
}

// 先按白名单解析并重建表单到自动删除的文件，然后再发送，拒绝重复字段与有歧义的头。
pub(super) async fn validated(
    reader: impl AsyncRead + Unpin,
    boundary: &str,
) -> io::Result<(tokio::fs::File, u64)> {
    let mut parts = Parts {
        reader,
        pending: BytesMut::new(),
    };
    let marker = format!("\r\n--{boundary}");
    if parts.line().await? != format!("--{boundary}") {
        return Err(invalid());
    }
    let mut output = tokio::fs::File::from_std(tempfile::tempfile()?);
    let mut fields = HashSet::new();
    loop {
        let mut field = None;
        let mut content_type = false;
        loop {
            let header = parts.line().await?;
            if header.is_empty() {
                break;
            }
            let (key, value) = header.split_once(':').ok_or_else(invalid)?;
            if key.eq_ignore_ascii_case("Content-Disposition") && field.is_none() {
                field = Some(disposition(value.trim())?);
            } else if key.eq_ignore_ascii_case("Content-Type") && !content_type {
                content_type = true;
            } else {
                return Err(invalid());
            }
        }
        let (name, filename) = field.ok_or_else(invalid)?;
        if !fields.insert(name.clone()) {
            return Err(invalid());
        }
        let prefix = format!("--{boundary}\r\nContent-Disposition: form-data; name=\"{name}\"");
        if name == "image" {
            let filename = filename.filter(|v| media_name(v)).ok_or_else(invalid)?;
            output.write_all(format!("{prefix}; filename=\"{filename}\"\r\nContent-Type: application/octet-stream\r\n\r\n").as_bytes()).await?;
            parts
                .copy_part(marker.as_bytes(), &mut output, 2 * 1024 * 1024 * 1024)
                .await?;
        } else {
            if filename.is_some() || !matches!(name.as_str(), "type" | "overwrite" | "subfolder") {
                return Err(invalid());
            }
            let mut scalar = Vec::new();
            parts
                .copy_part(marker.as_bytes(), &mut scalar, 1024)
                .await?;
            let value = std::str::from_utf8(&scalar).map_err(|_| invalid())?;
            let ok = match name.as_str() {
                "type" => value == "input",
                "overwrite" => matches!(value, "true" | "false" | "1" | "0"),
                "subfolder" => value.is_empty() || super::proxy::relative(value),
                _ => false,
            };
            if !ok {
                return Err(invalid());
            }
            output
                .write_all(format!("{prefix}\r\n\r\n{value}").as_bytes())
                .await?;
        }
        output.write_all(b"\r\n").await?;
        match parts.line().await?.as_str() {
            "" => continue,
            "--" if fields.contains("image") => break,
            _ => return Err(invalid()),
        }
    }
    output
        .write_all(format!("--{boundary}--\r\n").as_bytes())
        .await?;
    let size = output.stream_position().await?;
    output.rewind().await?;
    Ok((output, size))
}

#[cfg(test)]
mod tests {
    use super::*;
    fn form(file: &str, subdir: &str) -> String {
        format!("--test\r\nContent-Disposition: form-data; name=\"subfolder\"\r\n\r\n{subdir}\r\n--test\r\nContent-Disposition: form-data; name=\"type\"\r\n\r\ninput\r\n--test\r\nContent-Disposition: form-data; name=\"overwrite\"\r\n\r\ntrue\r\n--test\r\nContent-Disposition: form-data; name=\"image\"; filename=\"{file}\"\r\nContent-Type: image/png\r\n\r\n{}\r\n--test--","x".repeat(17000))
    }
    #[tokio::test]
    async fn rebuild_and_bound_paths() {
        let input = form("test.png", "本机/预览");
        let (mut f, n) = validated(input.as_bytes(), "test").await.unwrap();
        let mut bytes = Vec::new();
        f.read_to_end(&mut bytes).await.unwrap();
        assert_eq!(n, bytes.len() as u64);
        assert!(bytes.windows(17000).any(|b| b.iter().all(|ch| *ch == b'x')));
        for (file, path) in [
            ("../escape.png", ""),
            ("a.png", "../bad"),
            ("run.py", ""),
            ("CON.png", ""),
        ] {
            assert!(validated(form(file, path).as_bytes(), "test")
                .await
                .is_err());
        }
    }
}
