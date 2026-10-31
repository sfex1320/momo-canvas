//! 研究CLI传输，不是产品/source模块；所有数字/证书完整保留。
use native_local_ridge_proposals::certified_cell::{
    Proof, StrictSignCertificate, UniquePiecewise, VertexCertificate,
};
use native_local_ridge_proposals::gaussian::{Budget, Work};
use native_local_ridge_proposals::{
    Batch, Consumption, RawPoint, Stats, UnknownContact, WindowProposal,
};
use std::io::{Read, Write};
use std::path::Path;
pub const MAX_INPUT: u64 = 64 * 1024 * 1024 + 33 * 1024;
pub const MAX_JSON: usize = 64 * 1024 * 1024;
pub struct Packet {
    pub width: usize,
    pub height: usize,
    pub targets: Vec<[usize; 2]>,
    pub gray: Vec<f64>,
}
fn pay<W: Work>(w: &mut W, n: u64) -> Result<(), String> {
    w.charge(n).map_err(|e| format!("{e:?}"))
}
pub fn read_packet<R: Read, W: Work>(r: &mut R, size: u64, w: &mut W) -> Result<Packet, String> {
    pay(w, 1)?;
    if !(20..=MAX_INPUT).contains(&size) {
        return Err("MRP2 byte size".into());
    }
    let mut h = [0u8; 20];
    pay(w, 20)?;
    r.read_exact(&mut h).map_err(|e| e.to_string())?;
    if &h[..8] != b"MRP2BIN1" {
        return Err("MRP2 magic".into());
    }
    let u = |i| u32::from_le_bytes(h[i..i + 4].try_into().unwrap()) as usize;
    let (width, height, n) = (u(8), u(12), u(16));
    let count = width.checked_mul(height).ok_or("dimension overflow")?;
    if width == 0 || height == 0 || width > 16384 || height > 16384 || count > 8_000_000 || n > 4096
    {
        return Err("16k/8MP/4096 header".into());
    }
    let expected = 20u64
        .checked_add((n as u64).checked_mul(8).ok_or("target length")?)
        .and_then(|v| v.checked_add((count as u64).checked_mul(8)?))
        .ok_or("length overflow")?;
    if size != expected {
        return Err("MRP2 exact length".into());
    }
    pay(w, n as u64 + count as u64)?;
    let mut targets = Vec::with_capacity(n);
    let mut gray = Vec::with_capacity(count);
    let mut b = [0u8; 8];
    for _ in 0..n {
        pay(w, 8)?;
        r.read_exact(&mut b).map_err(|e| e.to_string())?;
        let x = u32::from_le_bytes(b[..4].try_into().unwrap()) as usize;
        let y = u32::from_le_bytes(b[4..].try_into().unwrap()) as usize;
        if x >= width || y >= height {
            return Err("target outside full image".into());
        }
        targets.push([x, y]);
    }
    for _ in 0..count {
        pay(w, 8)?;
        r.read_exact(&mut b).map_err(|e| e.to_string())?;
        let v = f64::from_le_bytes(b);
        if !v.is_finite() || !(0.0..=1.0).contains(&v) {
            return Err("finite gray [0,1]".into());
        }
        gray.push(v);
    }
    pay(w, 1)?;
    let mut extra = [0u8; 1];
    if r.read(&mut extra).map_err(|e| e.to_string())? != 0 {
        return Err("trailing bytes".into());
    }
    pay(w, 1)?;
    Ok(Packet {
        width,
        height,
        targets,
        gray,
    })
}
pub struct Json<'a, W: Work> {
    buf: Vec<u8>,
    work: &'a mut W,
}
trait Value {
    fn json<W: Work>(&self, j: &mut Json<W>) -> Result<(), String>;
}
impl<'a, W: Work> Json<'a, W> {
    fn put(&mut self, b: &[u8]) -> Result<(), String> {
        let len = self
            .buf
            .len()
            .checked_add(b.len())
            .ok_or("JSON length overflow")?;
        if len > MAX_JSON {
            return Err("JSON <=64MiB".into());
        }
        pay(self.work, b.len() as u64 + 1)?;
        self.buf.extend_from_slice(b);
        Ok(())
    }
    fn field<T: Value + ?Sized>(
        &mut self,
        key: &str,
        v: &T,
        first: &mut bool,
    ) -> Result<(), String> {
        if !*first {
            self.put(b",")?
        }
        *first = false;
        key.json(self)?;
        self.put(b":")?;
        v.json(self)
    }
}
impl<T: Value + ?Sized> Value for &T {
    fn json<W: Work>(&self, j: &mut Json<W>) -> Result<(), String> {
        (*self).json(j)
    }
}
impl Value for str {
    fn json<W: Work>(&self, j: &mut Json<W>) -> Result<(), String> {
        j.put(b"\"")?;
        for &c in self.as_bytes() {
            pay(j.work, 1)?;
            match c {
                b'"' => j.put(b"\\\"")?,
                b'\\' => j.put(b"\\\\")?,
                0..=31 => {
                    let hex = b"0123456789abcdef";
                    j.put(&[
                        b'\\',
                        b'u',
                        b'0',
                        b'0',
                        hex[(c >> 4) as usize],
                        hex[(c & 15) as usize],
                    ])?
                }
                _ => j.put(&[c])?,
            }
        }
        j.put(b"\"")
    }
}
impl Value for String {
    fn json<W: Work>(&self, j: &mut Json<W>) -> Result<(), String> {
        self.as_str().json(j)
    }
}
impl Value for bool {
    fn json<W: Work>(&self, j: &mut Json<W>) -> Result<(), String> {
        j.put(if *self { b"true" } else { b"false" })
    }
}
macro_rules! integer{($($t:ty),*)=>{$(impl Value for $t{fn json<W:Work>(&self,j:&mut Json<W>)->Result<(),String>{pay(j.work,32)?;j.put(self.to_string().as_bytes())}})*}}
integer!(usize, u64, u32, i32, i8);
impl Value for f64 {
    fn json<W: Work>(&self, j: &mut Json<W>) -> Result<(), String> {
        pay(j.work, 64)?;
        if !self.is_finite() {
            return Err("nonfinite JSON number".into());
        }
        let mut s = self.to_string();
        if !s.contains(['.', 'e', 'E']) {
            s.push_str(".0")
        }
        j.put(s.as_bytes())
    }
}
impl<T: Value> Value for Option<T> {
    fn json<W: Work>(&self, j: &mut Json<W>) -> Result<(), String> {
        match self {
            Some(v) => v.json(j),
            None => j.put(b"null"),
        }
    }
}
fn array<T: Value, W: Work>(v: &[T], j: &mut Json<W>) -> Result<(), String> {
    j.put(b"[")?;
    for (i, x) in v.iter().enumerate() {
        pay(j.work, 1)?;
        if i > 0 {
            j.put(b",")?
        }
        x.json(j)?
    }
    j.put(b"]")
}
impl<T: Value> Value for Vec<T> {
    fn json<W: Work>(&self, j: &mut Json<W>) -> Result<(), String> {
        array(self, j)
    }
}
impl<T: Value, const N: usize> Value for [T; N] {
    fn json<W: Work>(&self, j: &mut Json<W>) -> Result<(), String> {
        array(self, j)
    }
}
macro_rules! object{($typ:ty;$($field:ident),+)=>{impl Value for $typ{fn json<W:Work>(&self,j:&mut Json<W>)->Result<(),String>{j.put(b"{")?;let mut first=true;$(j.field(stringify!($field),&self.$field,&mut first)?;)+j.put(b"}")}}}}
object!(Batch;version,raw,windows,guide_edges,stats);
object!(RawPoint;id,cell,point,normal,strength,taylor,root);
object!(WindowProposal;core,window,raw_ids,paths,edges,guide_edges,boundary_edges,consumption,short_pieces,unknown_contacts,unknown_original_paths,prior_paths,prior_edges);
object!(Stats;scanned_cells,taylor_points,certified_points,unsupported_roots,unknown_successor_sides,closed_inference);
object!(Consumption;at,eligible,chosen);
object!(UnknownContact;points,paths,positions,endpoint_roles,absolute_normal_dot);
object!(Proof;version,recipe,unique_piecewise,supported,status,coefficients,strict_monotone,signs,interval,world_box,owner,offset,directed,error_upper,iterations,maxbits,operations);
object!(UniquePiecewise;root_bearing_half,root_free_half,junction_value,root_free,bearing_slope_endpoints);
object!(StrictSignCertificate;interval,expected_sign,endpoint_values,vertex);
object!(VertexCertificate;position,value,kind);
pub fn encode<W: Work>(b: &Batch, w: &mut W) -> Result<Vec<u8>, String> {
    let mut j = Json {
        buf: Vec::new(),
        work: w,
    };
    b.json(&mut j)?;
    j.put(b"\n")?;
    pay(j.work, 1)?;
    Ok(j.buf)
}
pub fn write_new<W: Work>(path: &Path, bytes: &[u8], w: &mut W) -> Result<(), String> {
    if bytes.len() > MAX_JSON {
        return Err("JSON byte header".into());
    }
    pay(w, bytes.len() as u64 + 1)?;
    let mut f = std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(path)
        .map_err(|e| e.to_string())?;
    let result = f.write_all(bytes).and_then(|_| f.sync_all());
    drop(f);
    if let Err(e) = result {
        let cleanup = std::fs::remove_file(path);
        return Err(format!("output write failed: {e}; own cleanup={cleanup:?}"));
    }
    if let Err(e) = pay(w, 1) {
        let cleanup = std::fs::remove_file(path);
        return Err(format!(
            "output final work check: {e}; own cleanup={cleanup:?}"
        ));
    }
    Ok(())
}
pub fn run(input: &Path, output: &Path) -> Result<(), String> {
    let mut w = Budget::new(64_000_000, None).map_err(|e| format!("{e:?}"))?;
    let mut file = std::fs::File::open(input).map_err(|e| e.to_string())?;
    let size = file.metadata().map_err(|e| e.to_string())?.len();
    let packet = read_packet(&mut file, size, &mut w)?;
    let batch = native_local_ridge_proposals::produce(
        &packet.gray,
        packet.width,
        packet.height,
        &packet.targets,
        &mut w,
    )
    .map_err(|e| format!("{e:?}"))?;
    let bytes = encode(&batch, &mut w)?;
    write_new(output, &bytes, &mut w)?;
    eprintln!("MRP2 complete work={} jsonBytes={}", w.used(), bytes.len());
    Ok(())
}
#[cfg(test)]
mod tests;
