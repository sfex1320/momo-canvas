use super::*;
use crate::{
    Fit, Point, Segment,
    document::{Face, Reference, SharedEdge},
};
use std::{mem::size_of, time::Duration};
#[derive(Default)]
struct Meter {
    used: u64,
    limit: u64,
}
impl Work for Meter {
    fn charge(&mut self, n: u64) -> Result<(), source7_ridge::gaussian::Error> {
        self.used = self.used.checked_add(n).unwrap();
        if self.limit != 0 && self.used > self.limit {
            Err(source7_ridge::gaussian::Error::Resource(
                "independent parent",
            ))
        } else {
            Ok(())
        }
    }
}
fn empty() -> Document {
    Document {
        schema_version: 1,
        source_hash: None,
        coordinate_version: 1,
        fallback_edges: vec![],
        source_boundary_fallback: None,
        flat_profile: None,
        width: 10,
        height: 10,
        generation: 0,
        edges: vec![],
        faces: vec![],
    }
}
fn run(d: &Document) -> Observation {
    observe(
        d,
        &mut Meter::default(),
        Instant::now() + Duration::from_secs(60),
        None,
    )
    .unwrap()
}
#[test]
fn empty_document_counts_inline_once_and_zero_allocations() {
    let d = empty();
    let r = run(&d);
    assert_eq!(r.payload_bytes, size_of::<Document>() as u64);
    assert_eq!(r.allocation_count, 0);
    assert_eq!(r.metadata_bytes, 0);
    assert_eq!(r.logical_bytes, r.payload_bytes);
    assert!(!r.allocator_peak_proven && !r.source_approved && !r.quality_accepted);
}
#[test]
fn real_capacities_not_lengths_and_empty_strings_are_retained() {
    let mut d = empty();
    d.source_hash = Some(String::with_capacity(64));
    d.source_boundary_fallback = Some(String::with_capacity(17));
    d.fallback_edges = Vec::with_capacity(20);
    d.edges = Vec::with_capacity(4);
    d.faces = Vec::with_capacity(8);
    let mut points = Vec::with_capacity(40);
    points.extend([Point { x: 0., y: 0. }, Point { x: 1., y: 0. }]);
    let mut segments = Vec::with_capacity(60);
    segments.push(Segment::Line { to: points[1] });
    d.edges.push(SharedEdge {
        id: 0,
        left: Some(0),
        right: None,
        start_node: 1,
        end_node: 2,
        closed: false,
        source_points: points,
        fit: Fit {
            start: Point { x: 0., y: 0. },
            segments,
            max_error: 0.,
            p95_error: 0.,
            sampling_step: 0.01,
            convergence_delta: 0.,
            tolerance: 0.5,
        },
    });
    let mut ring = Vec::with_capacity(33);
    ring.push(Reference {
        edge: 0,
        reverse: false,
    });
    let mut rings = Vec::with_capacity(12);
    rings.push(ring);
    d.faces.push(Face {
        id: 0,
        fill: String::with_capacity(128),
        opacity: 1.,
        rings,
    });
    let expected = size_of::<Document>()
        + d.edges.capacity() * size_of::<SharedEdge>()
        + d.faces.capacity() * size_of::<Face>()
        + d.fallback_edges.capacity() * size_of::<usize>()
        + d.source_hash.as_ref().unwrap().capacity()
        + d.source_boundary_fallback.as_ref().unwrap().capacity()
        + d.edges[0].source_points.capacity() * size_of::<Point>()
        + d.edges[0].fit.segments.capacity() * size_of::<Segment>()
        + d.faces[0].fill.capacity()
        + d.faces[0].rings.capacity() * size_of::<Vec<Reference>>()
        + d.faces[0].rings[0].capacity() * size_of::<Reference>();
    let r = run(&d);
    assert_eq!(r.payload_bytes, expected as u64);
    assert_eq!(r.allocation_count, 10);
    assert_eq!(r.metadata_bytes, 640);
    assert_eq!(r.logical_bytes, r.payload_bytes + 640);
}
#[test]
fn source_repairs_and_optional_profile_heap_are_not_lost() {
    let mut d = empty();
    let mut profile = crate::flat_logo::FlatProfile::new(2).unwrap();
    profile.source_repairs = Vec::with_capacity(3);
    profile.source_repairs.push(crate::flat_logo::SourceRepair {
        edge: 0,
        original_points: Vec::with_capacity(88),
        max_shift: 0.,
    });
    profile.source_measurement = Some(crate::guarded_source::SourceMeasurement {
        version: 2,
        recipe: String::with_capacity(79),
        protected_regions: Vec::with_capacity(9),
    });
    let expected = size_of::<Document>()
        + profile.source_repairs.capacity() * size_of::<crate::flat_logo::SourceRepair>()
        + profile.source_repairs[0].original_points.capacity() * size_of::<Point>()
        + profile
            .source_measurement
            .as_ref()
            .unwrap()
            .recipe
            .capacity()
        + profile
            .source_measurement
            .as_ref()
            .unwrap()
            .protected_regions
            .capacity()
            * size_of::<[f64; 4]>();
    d.flat_profile = Some(profile);
    let r = run(&d);
    assert_eq!(r.payload_bytes, expected as u64);
    assert_eq!(r.allocation_count, 4);
    assert_eq!(r.metadata_bytes, 256);
}

#[test]
fn exact_last_commit_parent_error_and_callback_cancel_return_no_receipt() {
    let d = empty();
    let mut base = Meter::default();
    let out = observe(
        &d,
        &mut base,
        Instant::now() + Duration::from_secs(60),
        None,
    )
    .unwrap();
    assert_eq!(out.work_used, base.used);
    let mut fail = Meter {
        used: 0,
        limit: base.used - 1,
    };
    assert!(matches!(
        observe(
            &d,
            &mut fail,
            Instant::now() + Duration::from_secs(60),
            None
        ),
        Err(Fatal::Parent(_))
    ));
    assert_eq!(fail.used, base.used);
    let flag = std::cell::Cell::new(false);
    struct Last<'a> {
        used: u64,
        target: u64,
        flag: &'a std::cell::Cell<bool>,
    }
    impl Work for Last<'_> {
        fn charge(&mut self, n: u64) -> Result<(), source7_ridge::gaussian::Error> {
            self.used += n;
            if self.used == self.target {
                self.flag.set(true)
            }
            Ok(())
        }
    }
    let mut cancel = Last {
        used: 0,
        target: base.used,
        flag: &flag,
    };
    let check = || flag.get();
    assert!(matches!(
        observe(
            &d,
            &mut cancel,
            Instant::now() + Duration::from_secs(60),
            Some(&check)
        ),
        Err(Fatal::Resource(_))
    ));
    assert_eq!(cancel.used, base.used);
    let mut expired = Meter::default();
    assert!(
        observe(
            &d,
            &mut expired,
            Instant::now() - Duration::from_secs(1),
            None
        )
        .is_err()
    );
    assert_eq!(expired.used, 1);
    let mut existing = Meter {
        used: 8_192_000_000,
        limit: 8_192_000_000,
    };
    assert!(matches!(
        observe(
            &d,
            &mut existing,
            Instant::now() + Duration::from_secs(60),
            None
        ),
        Err(Fatal::Parent(_))
    ));
    assert_eq!(existing.used, 8_192_000_001);
}
#[test]
fn checked_capacity_metadata_last_byte_overflow_and_zst() {
    let mut p = Meter::default();
    let mut c = Counter {
        parent: &mut p,
        deadline: Instant::now() + Duration::from_secs(60),
        cancel: None,
        payload: CAP - 65,
        allocations: 0,
        values: 0,
        work: 0,
    };
    c.allocation(1, 1).unwrap();
    assert_eq!(c.payload + c.allocations * ALLOCATION_METADATA, CAP);
    assert!(c.allocation(1, 1).is_err());
    let mut p = Meter::default();
    let mut c = Counter {
        parent: &mut p,
        deadline: Instant::now() + Duration::from_secs(60),
        cancel: None,
        payload: 0,
        allocations: 0,
        values: 0,
        work: 0,
    };
    assert!(c.allocation(usize::MAX, 2).is_err());
    assert_eq!(c.payload, 0);
    assert_eq!(c.allocations, 0);
    let z: Vec<()> = Vec::new();
    assert_eq!(z.capacity(), usize::MAX);
    z.extra(&mut c, 0).unwrap();
    assert_eq!(c.payload, 0);
    assert_eq!(c.allocations, 0);
    assert!(c.node(MAX_DEPTH + 1).is_err());
    c.values = MAX_VALUES;
    assert!(c.node(0).is_err());
}
