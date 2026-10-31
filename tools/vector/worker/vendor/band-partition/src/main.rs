use momo_island_band_proposal::{FrozenParentDoc, Rect, Work, propose};
use serde::Deserialize;
use std::io::{self, Read};
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Input {
    parent: serde_json::Value,
    target_gold_face: usize,
    target_white_faces: Vec<usize>,
    band: Vec<[f64; 2]>,
    protected_regions: Vec<Rect>,
}
fn main() -> Result<(), Box<dyn std::error::Error>> {
    let mut w = Work::default();
    w.tick(1)?;
    let mut bytes = Vec::new();
    io::stdin().take(64_000_001).read_to_end(&mut bytes)?;
    if bytes.len() > 64_000_000 {
        return Err("input byte limit".into());
    }
    w.tick(bytes.len())?;
    let input: Input = serde_json::from_slice(&bytes)?;
    let p = FrozenParentDoc::parse(&serde_json::to_vec(&input.parent)?, &mut w)?;
    let out = propose(
        &p,
        input.target_gold_face,
        &input.target_white_faces,
        &input.band,
        &input.protected_regions,
        &mut w,
    )?;
    let encoded = serde_json::to_string(&out)?;
    w.tick(encoded.len() + 1)?;
    println!("{}", encoded);
    Ok(())
}
