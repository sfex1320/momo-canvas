use native_bright_island_band_generator::{
    WidthInput,
    background_lmeds::{self, Record},
};
use ridge::gaussian::Budget;
fn fixture(contaminate: bool) -> (Vec<u8>, WidthInput) {
    let mut rgba = vec![128u8; 11 * 11 * 4];
    for p in rgba.chunks_exact_mut(4) {
        p[3] = 255;
    }
    for y in -3i32..=3 {
        for x in -3i32..=3 {
            let mut rgb = [127 + 40 * x, 170 + x - 2 * y, 180 - x + y];
            if y == 0 {
                rgb = [255; 3];
            }
            if contaminate && [(-3, -3), (-2, -3), (-3, -2)].contains(&(x, y)) {
                rgb = [128; 3];
            }
            let pos = ((y + 5) as usize * 11 + (x + 5) as usize) * 4;
            for c in 0..3 {
                rgba[pos + c] = rgb[c] as u8;
            }
        }
    }
    let mut gray25 = [0.; 25];
    let mut pixel_ids = [0; 25];
    for y in 0..5 {
        for x in 0..5 {
            let id = (y + 3) * 11 + x + 3;
            let p = &rgba[id * 4..id * 4 + 4];
            pixel_ids[y * 5 + x] = id as u64;
            gray25[y * 5 + x] = ((p[0] as u32 + p[1] as u32 + p[2] as u32) as f64 / 3.) / 255.;
        }
    }
    (
        rgba,
        WidthInput {
            raw_id: 9,
            gray25,
            pixel_ids,
            origin: [-2., -2.],
            axis: [0., 0.],
            normal: [0., 1.],
            background: [159. / 255., 0., 0.],
        },
    )
}
#[test]
fn old_unconstrained_winner_still_unknown_new_constraint_is_explicit() {
    let (rgba, input) = fixture(true);
    let mut a = Budget::new(64_000_000, None).unwrap();
    let old =
        background_lmeds::measure(&rgba, 11, 11, [5, 5], &input, [127, 170, 180], &mut a).unwrap();
    assert!(matches!(old.record, Record::Unknown(_)));
    let mut b = Budget::new(64_000_000, None).unwrap();
    let new =
        background_lmeds::measure_feasible(&rgba, 11, 11, [5, 5], &input, [127, 170, 180], &mut b)
            .unwrap();
    let Record::Conditional(m) = new.record else {
        panic!("a legal constant128 candidate exists")
    };
    assert_eq!(m.recipe, background_lmeds::FEASIBLE_RECIPE);
    let proof = m.feasible_selection.unwrap();
    assert!(!proof.unconstrained_feasible);
    assert!(proof.feasible_models > 0);
    assert_eq!(
        proof.feasible_models + proof.infeasible_models,
        proof.unique_models
    );
}
#[test]
fn no_feasible_model_is_unknown_without_reinterpreting_domain_or_budget() {
    let (rgba, input) = fixture(false);
    let mut w = Budget::new(64_000_000, None).unwrap();
    let out =
        background_lmeds::measure_feasible(&rgba, 11, 11, [5, 5], &input, [127, 170, 180], &mut w)
            .unwrap();
    let Record::Unknown(u) = out.record else {
        panic!("unique true plane is outside four-corner domain")
    };
    let proof = u.feasible_selection.unwrap();
    assert_eq!(proof.feasible_models, 0);
    assert_eq!(proof.infeasible_models, proof.unique_models);
    let mut denied = Budget::new(1, None).unwrap();
    assert!(
        background_lmeds::measure_feasible(
            &rgba,
            11,
            11,
            [5, 5],
            &input,
            [127, 170, 180],
            &mut denied
        )
        .is_err()
    );
}

// 独立oracle：排列式行列式、独立模型规范化/全部三元/精确score，不调用生产选择器。
fn oracle(rgba: &[u8]) -> (u64, u64, [u8; 3], (i128, i128)) {
    use std::collections::BTreeMap;
    fn determinant(a: [[i128; 3]; 3]) -> i128 {
        let mut r = 0;
        for (p, s) in [
            ([0, 1, 2], 1),
            ([1, 2, 0], 1),
            ([2, 0, 1], 1),
            ([0, 2, 1], -1),
            ([2, 1, 0], -1),
            ([1, 0, 2], -1),
        ] {
            r += s * a[0][p[0]] * a[1][p[1]] * a[2][p[2]];
        }
        r
    }
    fn gcd(mut a: i128, mut b: i128) -> i128 {
        a = a.abs();
        b = b.abs();
        while b != 0 {
            let r = a % b;
            a = b;
            b = r;
        }
        a
    }
    let selected = (0..49u8)
        .filter(|i| ((*i as i128 / 7) - 3).abs() > 1)
        .collect::<Vec<_>>();
    let mut models = BTreeMap::<[i128; 10], [u8; 3]>::new();
    for a in 0..selected.len() - 2 {
        for b in a + 1..selected.len() - 1 {
            for c in b + 1..selected.len() {
                let triple = [selected[a], selected[b], selected[c]];
                let rows = triple.map(|i| [1, (i % 7) as i128 - 3, (i / 7) as i128 - 3]);
                let d = determinant(rows);
                if d == 0 {
                    continue;
                }
                let mut key = [0i128; 10];
                key[0] = d;
                for channel in 0..3 {
                    for column in 0..3 {
                        let mut matrix = rows;
                        for r in 0..3 {
                            let i = triple[r];
                            let x = (i % 7) as usize + 2;
                            let y = (i / 7) as usize + 2;
                            matrix[r][column] = rgba[(y * 11 + x) * 4 + channel] as i128;
                        }
                        key[1 + channel * 3 + column] = determinant(matrix);
                    }
                }
                if key[0] < 0 {
                    for x in &mut key {
                        *x = -*x;
                    }
                }
                let mut common = key[0];
                for &x in &key[1..] {
                    common = gcd(common, x);
                }
                for x in &mut key {
                    *x /= common;
                }
                models.entry(key).or_insert(triple);
            }
        }
    }
    let unique = models.len() as u64;
    let mut feasible = 0u64;
    let mut best: Option<([u8; 3], (i128, i128))> = None;
    for (key, triple) in models {
        let d = key[0];
        let legal = (0..3).all(|ch| {
            [-7i128, 7].into_iter().all(|x| {
                [-7i128, 7].into_iter().all(|y| {
                    let k = 1 + 3 * ch;
                    let n = 2 * key[k] + x * key[k + 1] + y * key[k + 2];
                    0 <= n && n <= 510 * d
                })
            })
        });
        if !legal {
            continue;
        }
        feasible += 1;
        let mut errors = Vec::new();
        for &i in &selected {
            let x = (i % 7) as i128 - 3;
            let y = (i / 7) as i128 - 3;
            let pos = (((i / 7) as usize + 2) * 11 + (i % 7) as usize + 2) * 4;
            let mut e = 0;
            for ch in 0..3 {
                let k = 1 + 3 * ch;
                let q = rgba[pos + ch] as i128 * d - (key[k] + key[k + 1] * x + key[k + 2] * y);
                e += q * q;
            }
            errors.push(e);
        }
        errors.sort();
        let n = errors.len();
        let mut score = (errors[n / 2 - 1] + errors[n / 2], 2 * 65025 * d * d);
        let g = gcd(score.0, score.1);
        score.0 /= g;
        score.1 /= g;
        let replace = best.as_ref().is_none_or(|(t, s)| {
            score.0 * s.1 < s.0 * score.1 || (score.0 * s.1 == s.0 * score.1 && triple < *t)
        });
        if replace {
            best = Some((triple, score));
        }
    }
    let (t, s) = best.unwrap();
    (unique, feasible, t, s)
}
#[test]
fn all_feasible_models_are_scored_and_selected_exactly_as_independent_oracle() {
    let (rgba, input) = fixture(true);
    let expected = oracle(&rgba);
    let mut w = Budget::new(64_000_000, None).unwrap();
    let out =
        background_lmeds::measure_feasible(&rgba, 11, 11, [5, 5], &input, [127, 170, 180], &mut w)
            .unwrap();
    let Record::Conditional(m) = out.record else {
        panic!()
    };
    let proof = m.feasible_selection.unwrap();
    let winner = proof.feasible_winner.unwrap();
    assert_eq!(proof.unique_models, expected.0);
    assert_eq!(proof.feasible_models, expected.1);
    assert_eq!(winner.winning_source_indices, expected.2);
    assert_eq!(winner.score_numerator, expected.3.0.to_string());
    assert_eq!(winner.score_denominator, expected.3.1.to_string());
    assert_eq!(
        proof.feasible_triples + proof.infeasible_triples,
        proof.noncollinear_triples
    );
    assert_eq!(proof.complete_model_feasibility_sha256.len(), 64);
}
