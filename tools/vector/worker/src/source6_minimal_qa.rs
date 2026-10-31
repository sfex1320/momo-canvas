use super::*;
use crate::{
    Fit,
    document::{Reference, SharedEdge},
};
use std::{cell::Cell, path::PathBuf, rc::Rc, time::Duration};
#[derive(Default)]
struct Parent {
    calls: Rc<Cell<u64>>,
    stop: u64,
}
impl Work for Parent {
    fn charge(&mut self, _: u64) -> Result<(), source7_ridge::gaussian::Error> {
        let n = self.calls.get() + 1;
        self.calls.set(n);
        if n == self.stop {
            Err(source7_ridge::gaussian::Error::Resource(
                "overlay exact parent",
            ))
        } else {
            Ok(())
        }
    }
}
fn p(x: f64, y: f64) -> Point {
    Point { x, y }
}
fn rect(
    id: usize,
    left: usize,
    right: Option<usize>,
    x: f64,
    y: f64,
    w: f64,
    h: f64,
    cubic: bool,
) -> SharedEdge {
    let src = vec![p(x, y), p(x + w, y), p(x + w, y + h), p(x, y + h), p(x, y)];
    let mut seg: Vec<_> = src.iter().skip(1).map(|&to| Segment::Line { to }).collect();
    if cubic {
        seg[0] = Segment::Cubic {
            control1: p(x + w / 3., y),
            control2: p(x + 2. * w / 3., y),
            to: src[1],
        };
    }
    let (m, pa, ss, cd) = crate::measure(&src, &seg, 0.5).unwrap();
    SharedEdge {
        id,
        left: Some(left),
        right,
        start_node: id as u32,
        end_node: id as u32,
        closed: true,
        source_points: src.clone(),
        fit: Fit {
            start: src[0],
            segments: seg,
            max_error: m,
            p95_error: pa,
            sampling_step: ss,
            convergence_delta: cd,
            tolerance: 0.5,
        },
    }
}
fn png(rgba: Vec<u8>) -> Vec<u8> {
    use std::io::Cursor;
    let mut c = Cursor::new(Vec::new());
    image::DynamicImage::ImageRgba8(image::RgbaImage::from_raw(32, 32, rgba).unwrap())
        .write_to(&mut c, image::ImageFormat::Png)
        .unwrap();
    c.into_inner()
}
fn fixture() -> (Document, Vec<u8>, Vec<u8>) {
    let mut rgba = vec![255; 32 * 32 * 4];
    let bg = [180, 25, 40];
    let fg = [240, 190, 80];
    for y in 0..32 {
        for x in 0..32 {
            let mut gold = 0;
            for j in 0..16 {
                for i in 0..16 {
                    let a = x as f64 + (i as f64 + 0.5) / 16.;
                    let b = y as f64 + (j as f64 + 0.5) / 16.;
                    let inside = |lo: f64, hi: f64| a >= lo && a < hi && b >= lo && b < hi;
                    if (inside(2.25, 29.75) && !inside(12.25, 14.75)) || inside(13., 14.) {
                        gold += 1;
                    }
                }
            }
            for c in 0..3 {
                rgba[(y * 32 + x) * 4 + c] =
                    ((bg[c] * (256 - gold) + fg[c] * gold + 128) / 256) as u8;
            }
        }
    }
    let bytes = png(rgba.clone());
    let mut e = vec![
        rect(0, 0, None, 0., 0., 32., 32., false),
        rect(1, 1, Some(0), 2.25, 2.25, 27.5, 27.5, false),
        rect(2, 2, Some(1), 12.25, 12.25, 2.5, 2.5, true),
        rect(3, 3, Some(2), 13., 13., 1., 1., false),
    ];
    e[0].source_points = vec![
        p(0., 0.),
        p(16., 0.),
        p(32., 0.),
        p(32., 16.),
        p(32., 32.),
        p(16., 32.),
        p(0., 32.),
        p(0., 16.),
        p(0., 0.),
    ];
    let (m, pa, ss, cd) = crate::measure(&e[0].source_points, &e[0].fit.segments, 0.5).unwrap();
    e[0].fit.max_error = m;
    e[0].fit.p95_error = pa;
    e[0].fit.sampling_step = ss;
    e[0].fit.convergence_delta = cd;
    let r = |edge, reverse| Reference { edge, reverse };
    let faces = vec![
        Face {
            id: 0,
            fill: "#b41928".into(),
            opacity: 1.,
            rings: vec![vec![r(0, false)], vec![r(1, true)]],
        },
        Face {
            id: 1,
            fill: "#f0be50".into(),
            opacity: 1.,
            rings: vec![vec![r(1, false)], vec![r(2, true)]],
        },
        Face {
            id: 2,
            fill: "#b41928".into(),
            opacity: 1.,
            rings: vec![vec![r(2, false)], vec![r(3, true)]],
        },
        Face {
            id: 3,
            fill: "#f0be50".into(),
            opacity: 1.,
            rings: vec![vec![r(3, false)]],
        },
    ];
    let d = Document {
        schema_version: 1,
        source_hash: Some(format!("{:x}", Sha256::digest(&bytes))),
        coordinate_version: 1,
        fallback_edges: vec![],
        source_boundary_fallback: None,
        flat_profile: None,
        width: 32,
        height: 32,
        generation: 37,
        edges: e,
        faces,
    };
    (d, bytes, rgba)
}
fn scope<'a>(p: &'a mut Parent, b: &[u8]) -> io::Scope<'a, Parent> {
    let mut s = io::Scope::new(p, Instant::now() + Duration::from_secs(110));
    s.reserve(2 * 1024 * 1024 + b.len() as u64).unwrap();
    s
}
fn refuse(name: &str, d: &Document, b: &[u8]) {
    let mut p = Parent::default();
    let mut s = scope(&mut p, b);
    assert!(create(d, b, &mut s).is_err(), "accepted {name}");
    println!("PASS refuse {name}");
}
fn genuine() -> (Document, Vec<u8>, Vec<u8>) {
    use std::io::Cursor;
    let mut im = image::RgbaImage::from_pixel(64, 64, image::Rgba([180, 25, 40, 255]));
    for y in 8..56 {
        for x in 8..56 {
            im.put_pixel(x, y, image::Rgba([240, 190, 80, 255]));
        }
    }
    for y in 24..40 {
        for x in 24..40 {
            im.put_pixel(x, y, image::Rgba([180, 25, 40, 255]));
        }
    }
    for y in 31..33 {
        for x in 31..33 {
            im.put_pixel(x, y, image::Rgba([240, 190, 80, 255]));
        }
    }
    let rgba = im.as_raw().clone();
    let mut c = Cursor::new(Vec::new());
    image::DynamicImage::ImageRgba8(im)
        .write_to(&mut c, image::ImageFormat::Png)
        .unwrap();
    let b = c.into_inner();
    let o = crate::document::Options {
        tolerance: 0.5,
        protect_details: true,
        protected_regions: vec![],
    };
    let mut d = crate::ridge_guided_source::create(&b, &o)
        .map_err(|e| match e {
            crate::ridge_guided_source::CreateError::Fatal(s)
            | crate::ridge_guided_source::CreateError::Unsupported(s) => s,
        })
        .expect("genuine mature Source6 create");
    assert_eq!(d.flat_profile.as_ref().unwrap().version, 6);
    let bg = d.faces[0].fill.clone();
    let mut changed = false;
    for i in 1..d.edges.len() {
        let parent = d.edges[i].right.unwrap();
        if d.faces[i].fill == bg && d.faces[parent].fill != bg {
            let e = &mut d.edges[i];
            let mut start = e.fit.start;
            for seg in &mut e.fit.segments {
                let to = end(seg);
                if let Segment::Line { .. } = seg {
                    if start.x == to.x || start.y == to.y {
                        *seg = Segment::Cubic {
                            control1: p(
                                start.x + (to.x - start.x) / 3.,
                                start.y + (to.y - start.y) / 3.,
                            ),
                            control2: p(
                                start.x + 2. * (to.x - start.x) / 3.,
                                start.y + 2. * (to.y - start.y) / 3.,
                            ),
                            to,
                        };
                        changed = true;
                        break;
                    }
                }
                start = to;
            }
            if changed {
                let (m, pa, ss, cd) =
                    crate::measure(&e.source_points, &e.fit.segments, e.fit.tolerance).unwrap();
                e.fit.max_error = m;
                e.fit.p95_error = pa;
                e.fit.sampling_step = ss;
                e.fit.convergence_delta = cd;
                break;
            }
        }
    }
    assert!(
        changed,
        "public Source6 hole needs collinear reverseCubic control"
    );
    crate::document::validate(&d).unwrap();
    crate::trace::verify_source(&d, &b).unwrap();
    (d, b, rgba)
}
#[test]
fn minimal_production_strict_source6_replays_and_preserves_all_original_paths() {
    let (d, b, _) = genuine();
    let original = serde_json::to_vec(&d).unwrap();
    let mut p = Parent::default();
    let mut s = scope(&mut p, &b);
    let before = s.retained_bytes();
    let mut token = create(&d, &b, &mut s).unwrap();
    token
        .with_scope(|v, _| {
            assert_eq!(v.original_faces.len(), d.faces.len());
            assert!(!v.source_approved && !v.quality_accepted && !v.product_approved);
            for f in &v.original_faces {
                assert_eq!(
                    f.original_d,
                    crate::document::face_path(&d, &d.faces[f.face]).unwrap()
                );
            }
            assert!(v.svg.contains("<path"));
            Ok(())
        })
        .unwrap();
    token.drop_after().unwrap();
    assert_eq!(s.retained_bytes(), before);
    assert_eq!(serde_json::to_vec(&d).unwrap(), original);
    let mut wrong = d.clone();
    wrong.faces[1].fill = "#123456".into();
    refuse("third material", &wrong, &b);
}

pub(super) fn run() {
    minimal_production_strict_source6_replays_and_preserves_all_original_paths();
}
