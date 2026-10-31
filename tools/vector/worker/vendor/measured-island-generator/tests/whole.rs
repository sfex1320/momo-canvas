use native_bright_island_band_generator::*;
use native_bright_island_band_generator::{merge, whole};
use ridge::gaussian::{Budget, Error as GError, Work};
use serde_json::{Value, json};
fn edge(id: usize, left: usize, right: Option<usize>, p: &[[f64; 2]]) -> Value {
    json!({"id":id,"left":left,"right":right,"startNode":id,"endNode":id,"closed":true,"sourcePoints":p.iter().map(|p|json!({"x":p[0],"y":p[1]})).collect::<Vec<_>>(),"fit":{"start":{"x":p[0][0],"y":p[0][1]},"segments":p.iter().skip(1).map(|p|json!({"kind":"line","to":{"x":p[0],"y":p[1]}})).collect::<Vec<_>>(),"maxError":0.,"p95Error":0.,"samplingStep":0.01,"convergenceDelta":0.,"tolerance":0.5}})
}
fn fixture_at(end: usize) -> (Vec<u8>, Vec<u8>) {
    let mut rgba = vec![128u8; 64 * 64 * 4];
    for p in rgba.chunks_exact_mut(4) {
        p[3] = 255
    }
    for x in 10..=end + 2 {
        for c in 0..3 {
            rgba[(32 * 64 + x) * 4 + c] = 190;
        }
    }
    for x in [12, end] {
        for c in 0..3 {
            rgba[(32 * 64 + x) * 4 + c] = 255;
        }
    }
    let outer = [[0., 0.], [64., 0.], [64., 64.], [0., 64.], [0., 0.]];
    let a = [[12., 32.], [13., 32.], [13., 33.], [12., 33.], [12., 32.]];
    let b = [
        [end as f64, 32.],
        [end as f64 + 1., 32.],
        [end as f64 + 1., 33.],
        [end as f64, 33.],
        [end as f64, 32.],
    ];
    let d = json!({"schemaVersion":1,"coordinateVersion":1,"flatProfile":{"version":4},"sourceHash":"a".repeat(64),"width":64,"height":64,"generation":0,"edges":[edge(0,0,None,&outer),edge(1,1,Some(0),&a),edge(2,2,Some(0),&b)],"faces":[{"id":0,"fill":"#808080","opacity":1.,"rings":[[{"edge":0,"reverse":false}],[{"edge":1,"reverse":true}],[{"edge":2,"reverse":true}]]},{"id":1,"fill":"#ffffff","opacity":1.,"rings":[[{"edge":1,"reverse":false}]]},{"id":2,"fill":"#ffffff","opacity":1.,"rings":[[{"edge":2,"reverse":false}]]}]});
    (rgba, serde_json::to_vec(&d).unwrap())
}

struct Wide {
    used: u64,
    limit: u64,
    validation: usize,
    stop_second: bool,
}
impl Wide {
    fn new() -> Self {
        Self {
            used: 0,
            limit: whole::HARD_MAX,
            validation: 0,
            stop_second: false,
        }
    }
}
impl Work for Wide {
    fn charge(&mut self, n: u64) -> Result<(), GError> {
        self.used = self
            .used
            .checked_add(n)
            .ok_or(GError::Resource("overflow"))?;
        if n == 3 * 528 {
            self.validation += 1;
        }
        if self.used > self.limit || (self.stop_second && self.validation >= 2) {
            Err(GError::Resource("parent limit/cancel"))
        } else {
            Ok(())
        }
    }
}
fn empty() -> ridge::Batch {
    ridge::Batch {
        version: ridge::VERSION,
        raw: vec![],
        windows: vec![],
        guide_edges: vec![],
        stats: ridge::Stats {
            closed_inference: "NOT_ADDED_OPEN_WALK",
            ..Default::default()
        },
    }
}
#[test]
fn all_targets_fixed32_and_legacy16_policy_unchanged() {
    for n in [33usize, 257, 4096] {
        let targets: Vec<_> = (0..n).map(|i| [(i % 64) * 16, (i / 64) * 16]).collect();
        let groups = whole::canonical_groups(1024, 1024, &targets, &mut Wide::new()).unwrap();
        assert_eq!(groups.len(), (n + 31) / 32);
        assert_eq!(
            groups.iter().flatten().copied().collect::<Vec<_>>(),
            targets
        );
        assert!(groups.iter().all(|g| g.len() <= 32));
    }
    let b: Vec<_> = (0..17).map(|_| empty()).collect();
    assert!(merge::merge_batches(&b, &mut Wide::new()).is_err());
    assert!(merge::merge_whole_batches(&b, &mut Wide::new()).is_ok());
    let b: Vec<_> = (0..129).map(|_| empty()).collect();
    assert!(merge::merge_whole_batches(&b, &mut Wide::new()).is_err());
    assert!(whole::canonical_groups(1, 1, &[[0, 0], [0, 0]], &mut Wide::new()).is_err());
}
#[test]
fn old_small_and_whole_complete_data_identical_plan_deterministic() {
    let (rgba, doc) = fixture_at(28);
    let options = Options {
        protected: &[],
        protect_details: true,
    };
    let mut a = Budget::new(64_000_000, None).unwrap();
    let mut old = generate(&rgba, 64, 64, &doc, &options, &mut a).unwrap();
    let mut parent = Wide::new();
    let result = whole::generate_whole(&rgba, 64, 64, &doc, &options, &mut parent).unwrap();
    assert!(!result.generated.proposals.is_empty());
    assert_eq!(result.work_used, parent.used);
    assert!(
        result.plan.preparation_work_before_plan > 0
            && result.plan.preparation_work_before_plan < result.work_used
    );
    assert_eq!(result.plan.groups, result.generated.native_group_targets);
    old.version = whole::VERSION;
    old.batch.as_mut().unwrap().version = whole::MERGED_VERSION;
    assert_eq!(format!("{old:?}"), format!("{:?}", result.generated));
    let r2 = whole::generate_whole(&rgba, 64, 64, &doc, &options, &mut Wide::new()).unwrap();
    assert_eq!(r2.plan_sha256, result.plan_sha256);
    assert_eq!(r2.work_used, result.work_used);
    let mut last = Wide::new();
    last.limit = result.work_used - 1;
    assert!(whole::generate_whole(&rgba, 64, 64, &doc, &options, &mut last).is_err());
    println!(
        "oldWork={} wholeWork={} prepare={} capacity={} plan={}",
        a.used(),
        result.work_used,
        result.plan.preparation_work_before_plan,
        result.plan.capacity,
        result.plan_sha256
    );
}
#[test]
fn second_group_cancel_no_prefix_and_kernel_local_still64m() {
    let targets: Vec<_> = (0..33).map(|x| [x * 16, 0]).collect();
    let mut p = Wide::new();
    p.stop_second = true;
    let err = merge::produce_whole_grouped(&vec![0.; 528], 528, 1, &targets, &mut p);
    assert!(err.is_err());
    assert_eq!(p.validation, 2);
    assert!(p.used > 0 && p.used < whole::HARD_MAX);
    // 整图父账没有满，但旧kernel局部64M必须独立拒绝。
    let mut parent = Wide::new();
    let mut local = Budget::new(64_000_000, None).unwrap();
    struct Adapter<'a> {
        p: &'a mut Wide,
        l: &'a mut Budget,
    }
    impl Work for Adapter<'_> {
        fn charge(&mut self, n: u64) -> Result<(), GError> {
            self.p.charge(n)?;
            self.l.charge(n)
        }
    }
    let mut k = Adapter {
        p: &mut parent,
        l: &mut local,
    };
    assert!(k.charge(64_000_001).is_err());
    assert!(parent.used < whole::HARD_MAX);
}
#[test]
fn capacity_headers_observation_caps_and_single_parent_monotonic() {
    let c = whole::Counts {
        pixels: 1,
        rgba_bytes: 4,
        parent_bytes: 100,
        edges: 1,
        faces: 1,
        source_and_fit_points: 10,
        targets: 4096,
        groups: 128,
    };
    assert!(whole::capacity(&c).unwrap() <= whole::HARD_MAX);
    let mut c = c.clone();
    c.pixels = u64::MAX;
    assert!(whole::capacity(&c).is_err());
    c.pixels = 1;
    c.groups = 129;
    assert!(whole::capacity(&c).is_err());
    let mut t = whole::ObservationTotals::default();
    t.add(whole::MAX_NATIVE_RECORDS, 0, 0).unwrap();
    let before = t.raw_records;
    assert!(t.add(1, 0, 0).is_err());
    assert_eq!(t.raw_records, before);
    assert!(
        whole::ObservationTotals::default()
            .add(0, whole::MAX_OBSERVATION_UNITS + 1, 0)
            .is_err()
    );
    assert!(
        whole::ObservationTotals::default()
            .add(0, 0, whole::MAX_OBSERVATION_BYTES + 1)
            .is_err()
    );
    let mut p = Wide::new();
    {
        let mut w = whole::WholeWork::new(&mut p, None);
        w.charge(7).unwrap();
        w.charge(11).unwrap();
        assert_eq!(w.used(), 18);
        assert!(w.charge(whole::HARD_MAX).is_err());
        assert_eq!(w.used(), 18); // parent先拒，该次未进入Whole消费。
    }
    assert!(p.used > whole::HARD_MAX);
    let mut p = Wide::new();
    assert!(
        whole::WholeWork::new(&mut p, Some(|| true))
            .charge(1)
            .is_err()
    );
    assert_eq!(p.used, 1);
}
#[test]
fn global_raw_and_guide_overflow_no_accepted_merge() {
    let mut b = empty();
    b.raw = (0..100001)
        .map(|i| ridge::RawPoint {
            id: i,
            cell: [i % 1000, i / 1000],
            point: None,
            normal: [1., 0.],
            strength: 0.1,
            taylor: [0., 0.],
            root: None,
        })
        .collect();
    assert!(merge::merge_whole_batches(&[b], &mut Wide::new()).is_err());
    let mut b = empty();
    b.guide_edges = vec![[0, 1]; 400001];
    assert!(merge::merge_whole_batches(&[b], &mut Wide::new()).is_err());
}

#[test]
fn actual_33_core_groups_preserve_complete_merged_observations() {
    let (w, h) = (528usize, 17usize);
    let mut gray = vec![0.2; w * h];
    for x in 0..w {
        gray[8 * w + x] = 0.8;
    }
    let targets: Vec<_> = (0..33).map(|x| [x * 16, 0]).collect();
    let (_, _, mut old) = merge::produce_grouped(&gray, w, h, &targets, &mut Wide::new()).unwrap();
    let (batches, groups, new) =
        merge::produce_whole_grouped(&gray, w, h, &targets, &mut Wide::new()).unwrap();
    assert_eq!(groups.iter().map(Vec::len).collect::<Vec<_>>(), vec![32, 1]);
    assert_eq!(batches.len(), 2);
    assert!(new.duplicates > 0);
    assert_eq!(new.local_to_global.len(), 2);
    old.batch.version = whole::MERGED_VERSION;
    old.batch.stats = new.batch.stats.clone();
    assert_eq!(format!("{:?}", old.batch), format!("{:?}", new.batch));
    println!(
        "33cores complete groups {:?}, raw={}, duplicate={}",
        groups.iter().map(Vec::len).collect::<Vec<_>>(),
        new.batch.raw.len(),
        new.duplicates
    );
}
#[test]
fn actual_native_local64_rejects_before_whole_parent() {
    let (w, h) = (4096usize, 24usize);
    let data = vec![0.; w * h];
    let targets: Vec<_> = (0..256).map(|i| [i * 16, 0]).collect();
    let mut parent = Wide::new();
    assert!(matches!(
        ridge::produce(&data, w, h, &targets, &mut parent),
        Err(ridge::ProposalError::Work(GError::Resource(_)))
    ));
    assert!(parent.used >= 64_000_000 && parent.used < whole::HARD_MAX);
    println!("actual local kernel rejected; parentUsed={}", parent.used);
}

#[test]
fn whole_own_hard_cap_applies_even_when_parent_allows_more() {
    let mut p = Wide::new();
    p.limit = u64::MAX;
    let mut w = whole::WholeWork::new(&mut p, None);
    w.charge(1).unwrap();
    assert!(w.charge(whole::HARD_MAX).is_err());
    assert_eq!(w.used(), whole::HARD_MAX + 1);
}

#[test]
fn global_union_raw100001_is_rejected_even_each_batch_is_legal() {
    fn points(start: usize, n: usize) -> Vec<ridge::RawPoint> {
        (0..n)
            .map(|i| {
                let g = start + i;
                ridge::RawPoint {
                    id: i,
                    cell: [g % 1000, g / 1000],
                    point: None,
                    normal: [1., 0.],
                    strength: 0.1,
                    taylor: [0., 0.],
                    root: None,
                }
            })
            .collect()
    }
    let mut a = empty();
    a.raw = points(0, 50000);
    let mut b = empty();
    b.raw = points(50000, 50001);
    assert!(matches!(
        merge::merge_whole_batches(&[a, b], &mut Wide::new()),
        Err(Error::Header("merged raw100k"))
    ));
}
