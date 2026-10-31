//! 标准CLI输出的后置接管。原trace已发生，不声称trace期间由此Scope预付。
use crate::{
    document::Document, measured_document_retained as observer, measured_pipeline_io as io,
    measured_two_material_overlay as strict,
};
use source7_ridge::gaussian::{self, Work};
use std::{path::Path, time::Instant};
#[doc(hidden)]
pub struct Parent {
    _private: (),
}
impl Work for Parent {
    fn charge(&mut self, _: u64) -> Result<(), gaussian::Error> {
        Ok(())
    }
}
struct Bridge<'a, 'b, W: Work> {
    s: &'a mut io::Scope<'b, W>,
    first: Option<io::Fatal>,
}
impl<W: Work> Work for Bridge<'_, '_, W> {
    fn charge(&mut self, n: u64) -> Result<(), gaussian::Error> {
        match self.s.tick(n) {
            Ok(()) => Ok(()),
            Err(e) => {
                if self.first.is_none() {
                    self.first = Some(e);
                }
                Err(gaussian::Error::Resource(
                    "CLI output observer Scope refused",
                ))
            }
        }
    }
}
/// extra_existing是标准CLI对象/请求/质量/参数的已核真实容量配方，不授来源权限。
/// 此处观察Document与encoded的真实Vec容量；外部数据持续借用存活，本适配器不退其账。
pub fn publish<T>(
    encoded: &Vec<u8>,
    doc: &Document,
    extra_existing: u64,
    deadline: Instant,
    output: &Path,
    write_staged: impl FnOnce(&str, &mut io::Scope<'_, Parent>, &Path, &Path) -> Result<T, io::Fatal>,
) -> Result<T, io::Fatal> {
    if output.as_os_str().len() > 4096 || output.exists() {
        return Err(io::Fatal::Input("Source6 requires bounded new output path"));
    }
    let mut parent = Parent { _private: () };
    let mut s = io::Scope::new(&mut parent, deadline);
    s.reserve(65536)?;
    let observation = {
        let mut bridge = Bridge {
            s: &mut s,
            first: None,
        };
        let r = observer::observe(doc, &mut bridge, deadline, None);
        if let Some(e) = bridge.first {
            return Err(e);
        }
        r.map_err(|e| io::Fatal::Json(format!("post-trace Doc observation refused: {e:?}")))?
    };
    let external = observation
        .logical_bytes
        .checked_add(encoded.capacity() as u64 + 64)
        .and_then(|n| n.checked_add(extra_existing))
        .and_then(|n| n.checked_add(16 * 1024 * 1024))
        .ok_or(io::Fatal::Resource("CLI existing owner capacity overflow"))?;
    drop(observation);
    s.reserve(external)?;
    let mut token = strict::create(doc, encoded, &mut s)?;
    let part = output.with_extension("json.source6.partial");
    let staged = output.with_extension("json.source6.staged");
    let result = token.with_scope(|r, s| write_staged(&r.svg, s, &part, &staged));
    let dropped = token.drop_after();
    let value = match result {
        Err(first) => {
            let _ = dropped;
            return Err(first);
        }
        Ok(v) => {
            dropped?;
            v
        }
    };
    s.tick(1)?; // token payload真drop及所有typed poll结束后，才发布唯一最终名称。
    std::fs::hard_link(&staged, output).map_err(io::Fatal::Io)?;
    if let Err(e) = std::fs::remove_file(&staged) {
        eprintln!("来源6最终输出已原子发布，临时stage清理失败：{e}");
    }
    Ok(value)
}
