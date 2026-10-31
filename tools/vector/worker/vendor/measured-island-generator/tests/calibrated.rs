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

fn sample(kind: &str) -> (Vec<u8>, WidthInput) {
    let mut rgba = vec![128; 11 * 11 * 4];
    for p in rgba.chunks_exact_mut(4) {
        p[3] = 255;
    }
    for y in -3i32..=3 {
        for x in -3i32..=3 {
            let mut rgb = [160 + 2 * x + 3 * y, 170 + x - 2 * y, 180 - x + y];
            if y == 0 {
                rgb = [255; 3];
            }
            if kind == "corner" && x == 3 && y == 3 {
                rgb = [255; 3];
            }
            if kind == "neighbor" && y == 2 {
                rgb = [255; 3];
            }
            if kind == "annulus" {
                rgb = if y.abs() > 1 {
                    [190; 3]
                } else if y == 0 {
                    [255; 3]
                } else {
                    [180; 3]
                };
            }
            let pos = ((y + 5) as usize * 11 + (x + 5) as usize) * 4;
            for c in 0..3 {
                rgba[pos + c] = rgb[c] as u8;
            }
        }
    }
    let mut gray = [0.; 25];
    let mut ids = [0; 25];
    for y in 0..5 {
        for x in 0..5 {
            let id = (y + 3) * 11 + x + 3;
            let p = &rgba[id * 4..id * 4 + 4];
            ids[y * 5 + x] = id as u64;
            gray[y * 5 + x] = ((p[0] as u32 + p[1] as u32 + p[2] as u32) as f64 / 3.) / 255.;
        }
    }
    (
        rgba,
        WidthInput {
            raw_id: 7,
            gray25: gray,
            pixel_ids: ids,
            origin: [-2., -2.],
            axis: [0., 0.],
            normal: [0., 1.],
            background: [170. / 255., 0., 0.],
        },
    )
}
#[test]
fn exact_lmeds_four_models_preserve_contamination_counterexamples() {
    use native_bright_island_band_generator::background_lmeds::{self, Record};
    for (kind, unique) in [
        ("clean", 1),
        ("corner", 228),
        ("neighbor", 933),
        ("annulus", 1),
    ] {
        let (rgba, input) = sample(kind);
        let mut w = Budget::new(64_000_000, None).unwrap();
        let measured =
            background_lmeds::measure(&rgba, 11, 11, [5, 5], &input, [160, 170, 180], &mut w)
                .unwrap();
        let Record::Conditional(m) = measured.record else {
            panic!("{kind} unexpectedly unknown")
        };
        assert_eq!(m.all_triples, 3276);
        assert_eq!(m.noncollinear_triples, 3096);
        assert_eq!(m.unique_models, unique);
        assert_eq!(m.winning_source_indices, [0, 1, 7]);
        assert_eq!(m.score_numerator, "0");
        assert_eq!(m.score_denominator, "1");
        assert_eq!(m.complete_triple_ledger_sha256.len(), 64);
        assert_eq!(m.input49_sha256.len(), 64);
        assert!(
            !m.source_approved
                && !m.physical_width_approved
                && !m.quality_accepted
                && !m.design_endpoints_approved
        );
        let width = m.lmeds.width.unwrap();
        if kind == "clean" || kind == "corner" {
            assert_eq!(width.to_bits(), 1.0000000596046448f64.to_bits());
        }
        if kind == "neighbor" {
            assert!(width > 1.98);
            assert!(m.lmeds.max_rgb_residual.into_iter().fold(0f64, f64::max) > 0.36);
        }
        if kind == "annulus" {
            assert!(width < 0.7);
            assert!(m.lmeds.max_rgb_residual.into_iter().fold(0f64, f64::max) > 0.078);
        }
    }
}
struct Wide {
    used: u64,
    limit: u64,
}
impl Work for Wide {
    fn charge(&mut self, n: u64) -> Result<(), GError> {
        self.used = self
            .used
            .checked_add(n)
            .ok_or(GError::Resource("overflow"))?;
        if self.used > self.limit {
            Err(GError::Resource("last tick/cancel"))
        } else {
            Ok(())
        }
    }
}
#[test]
fn calibrated_whole_is_complete_explicit_and_retains_plan_and_records() {
    let (rgba, parent) = fixture_at(28);
    let mut w = Wide {
        used: 0,
        limit: whole::HARD_MAX,
    };
    let options = Options {
        protected: &[],
        protect_details: true,
    };
    let out = calibrated_whole::generate_calibrated_whole(&rgba, 64, 64, &parent, &options, &mut w)
        .unwrap();
    assert_eq!(out.work_used, w.used);
    assert_eq!(out.generated.version, calibrated_whole::VERSION);
    assert_eq!(out.plan.measurement_recipe, background_lmeds::RECIPE);
    assert_eq!(out.plan.base_plan.groups.concat(), out.generated.targets);
    assert_eq!(out.plan_sha256.len(), 64);
    assert!(!out.measurements.is_empty());
    assert!(
        out.measurement_bytes + out.native_observations.estimated_bytes
            <= whole::MAX_OBSERVATION_BYTES
    );
    assert!(!out.source_approved && !out.quality_accepted);
    let mut final_tick = Wide {
        used: 0,
        limit: w.used - 1,
    };
    assert!(
        calibrated_whole::generate_calibrated_whole(
            &rgba,
            64,
            64,
            &parent,
            &options,
            &mut final_tick
        )
        .is_err()
    );
    assert_eq!(
        final_tick.used, w.used,
        "last failed tick must not return an accepted prefix"
    );
    for p in &out.generated.proposals {
        assert_eq!(p.chain_raw_ids.len(), p.width_inputs.len());
        assert_eq!(p.chain_raw_ids.len(), p.observations.len());
        assert_eq!(p.band_raw.artificial_caps, [true, true]);
    }
    let mut stopped = Wide { used: 0, limit: 1 };
    assert!(
        calibrated_whole::generate_calibrated_whole(&rgba, 64, 64, &parent, &options, &mut stopped)
            .is_err()
    );
}
#[test]
fn measurement_cancellation_and_domain_unknown_do_not_return_prefix_success() {
    let (rgba, input) = sample("clean");
    let mut stop = Wide { used: 0, limit: 1 };
    assert!(
        background_lmeds::measure(&rgba, 11, 11, [5, 5], &input, [160, 170, 180], &mut stop)
            .is_err()
    );
    let mut w = Budget::new(64_000_000, None).unwrap();
    let out =
        background_lmeds::measure(&rgba, 11, 11, [2, 5], &input, [160, 170, 180], &mut w).unwrap();
    assert!(matches!(out.record, background_lmeds::Record::Unknown(_)));
    assert!(out.background.is_none());
}
