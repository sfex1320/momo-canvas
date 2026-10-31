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
struct Meter {
    used: u64,
    limit: u64,
}
impl Work for Meter {
    fn charge(&mut self, n: u64) -> Result<(), GError> {
        self.used = self
            .used
            .checked_add(n)
            .ok_or(GError::Resource("overflow"))?;
        if self.used > self.limit {
            Err(GError::Resource("final tick/cancel"))
        } else {
            Ok(())
        }
    }
}
#[test]
fn feasible_whole_has_new_identity_complete_records_and_same_finite_resource_contract() {
    let (rgba, parent) = fixture_at(28);
    let options = Options {
        protected: &[],
        protect_details: true,
    };
    let mut a = Meter {
        used: 0,
        limit: whole::HARD_MAX,
    };
    let mut b = Meter {
        used: 0,
        limit: whole::HARD_MAX,
    };
    let old = calibrated_whole::generate_calibrated_whole(&rgba, 64, 64, &parent, &options, &mut a)
        .unwrap();
    let new = calibrated_whole::generate_feasible_whole(&rgba, 64, 64, &parent, &options, &mut b)
        .unwrap();
    assert_eq!(old.plan.version, 1);
    assert_eq!(new.plan.version, 2);
    assert_eq!(new.generated.version, calibrated_whole::FEASIBLE_VERSION);
    assert_eq!(
        new.plan.measurement_recipe,
        background_lmeds::FEASIBLE_RECIPE
    );
    assert_ne!(old.plan_sha256, new.plan_sha256);
    assert_eq!(old.plan.base_plan.capacity, new.plan.base_plan.capacity);
    assert_eq!(new.work_used, b.used);
    assert_eq!(new.generated.targets, new.plan.base_plan.groups.concat());
    assert!(!new.measurements.is_empty());
    assert!(
        new.measurement_bytes + new.native_observations.estimated_bytes
            <= whole::MAX_OBSERVATION_BYTES
    );
    for p in &new.generated.proposals {
        assert_eq!(p.chain_raw_ids.len(), p.width_inputs.len());
        assert_eq!(p.chain_raw_ids.len(), p.observations.len());
        assert_eq!(p.band_raw.artificial_caps, [true, true]);
    }
    let mut last = Meter {
        used: 0,
        limit: b.used - 1,
    };
    assert!(
        calibrated_whole::generate_feasible_whole(&rgba, 64, 64, &parent, &options, &mut last)
            .is_err()
    );
    assert_eq!(last.used, b.used);
    assert!(
        !new.source_approved
            && !new.physical_width_approved
            && !new.design_endpoints_approved
            && !new.quality_accepted
    );
}
