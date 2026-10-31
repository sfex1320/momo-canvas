use super::*;
use std::{
    sync::atomic::{AtomicBool, Ordering},
    time::Duration,
};
#[derive(Default)]
struct Parent {
    used: u64,
    calls: u64,
    fail: u64,
}
impl Work for Parent {
    fn charge(&mut self, n: u64) -> Result<(), gaussian::Error> {
        self.used += n;
        self.calls += 1;
        if self.calls == self.fail {
            Err(gaussian::Error::Resource("codec original Parent"))
        } else {
            Ok(())
        }
    }
}
#[test]
fn codec_prepaid_payload_true_drop_split_and_refund() {
    let mut p = Parent::default();
    let mut s = Scope::new(&mut p, Instant::now() + Duration::from_secs(90));
    s.reserve(137).unwrap();
    let l = s.reserve_owner(OwnerKind::Codec, 1024).unwrap();
    let payload = vec![7u8; 1024];
    assert_eq!(s.retained_bytes(), 1161);
    let (a, b) = l.split(600).unwrap();
    drop(payload);
    s.release_owner(a).unwrap();
    assert_eq!(s.retained_bytes(), 561);
    s.release_owner(b).unwrap();
    assert_eq!(s.retained_bytes(), 137);
    assert_eq!(s.peak_bytes(), 1161);
}
#[test]
fn codec_cross_scope_lender_and_release_sticky_rejected() {
    let mut a = Parent::default();
    let mut b = Parent::default();
    let mut sa = Scope::new(&mut a, Instant::now() + Duration::from_secs(90));
    let mut sb = Scope::new(&mut b, Instant::now() + Duration::from_secs(90));
    let lease = sa.reserve_owner(OwnerKind::Codec, 300000).unwrap();
    sb.reserve(300000).unwrap();
    assert!(super::super::png_text_metadata::check_lender(&mut sb, &lease).is_err());
    assert!(sb.tick(1).is_err());
    assert_eq!(sb.retained_bytes(), 300000);
    assert_eq!(sa.retained_bytes(), 300000);
    sa.release_owner(lease).unwrap();
    assert_eq!(sa.retained_bytes(), 0);
}
#[test]
fn codec_split_zero_all_and_parent_refusal_do_not_refund() {
    for n in [0, 100] {
        let mut p = Parent::default();
        let mut s = Scope::new(&mut p, Instant::now() + Duration::from_secs(90));
        let l = s.reserve_owner(OwnerKind::Codec, 100).unwrap();
        assert!(l.split(n).is_err());
        assert_eq!(s.retained_bytes(), 100);
    }
    let mut p = Parent {
        fail: 1,
        ..Default::default()
    };
    let mut s = Scope::new(&mut p, Instant::now() + Duration::from_secs(90));
    assert!(matches!(
        s.reserve_owner(OwnerKind::Codec, 128),
        Err(Fatal::Parent(gaussian::Error::Resource(
            "codec original Parent"
        )))
    ));
    assert_eq!(s.retained_bytes(), 0);
    assert!(s.tick(1).is_err());
}
static CANCEL: AtomicBool = AtomicBool::new(false);
fn cancelled() -> bool {
    CANCEL.load(Ordering::SeqCst)
}
#[test]
fn codec_sticky_cancel_cannot_release_live_lease() {
    let mut p = Parent::default();
    let mut s = Scope::new(&mut p, Instant::now() + Duration::from_secs(90));
    s.cancel = Some(cancelled);
    let l = s.reserve_owner(OwnerKind::Codec, 4096).unwrap();
    CANCEL.store(true, Ordering::SeqCst);
    assert!(s.release_owner(l).is_err());
    CANCEL.store(false, Ordering::SeqCst);
    assert_eq!(s.retained_bytes(), 4096);
    assert!(s.tick(1).is_err());
}

// 只在QA编译的冻结原Core033前缀；不进入产品路径，不创建第二套运行时预算。
#[path = "source6_core033_compat_baseline.rs"]
mod core033;
#[test]
fn codec_no_text_preflight_core033_fees_and_values_exact() {
    let image = image::RgbaImage::from_pixel(4, 3, image::Rgba([12, 34, 56, 255]));
    let mut cursor = std::io::Cursor::new(Vec::new());
    image::DynamicImage::ImageRgba8(image)
        .write_to(&mut cursor, image::ImageFormat::Png)
        .unwrap();
    let raw = cursor.into_inner();
    let mut p = Parent::default();
    let mut q = Parent::default();
    let deadline = Instant::now() + Duration::from_secs(90);
    let mut old = core033::Scope::new(&mut p, deadline);
    let mut new = Scope::new(&mut q, deadline);
    old.reserve(137).unwrap();
    new.reserve(137).unwrap();
    let a = core033::preflight_png(&raw, &mut old).unwrap();
    let b = super::super::preflight_png(&raw, &mut new).unwrap();
    assert_eq!(
        (a.width, a.height, a.scratch_recipe),
        (b.width, b.height, b.scratch_recipe)
    );
    assert_eq!(
        (old.used(), old.retained_bytes(), old.peak_bytes()),
        (new.used(), new.retained_bytes(), new.peak_bytes())
    );
    println!(
        "CORE033_NO_TEXT fees={} live={} peak={}",
        new.used(),
        new.retained_bytes(),
        new.peak_bytes()
    );
}
