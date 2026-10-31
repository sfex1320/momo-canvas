use super::*;
struct Meter {
    used: u64,
    limit: u64,
    retained: u64,
    peak: u64,
    poisoned: bool,
    cancel_at: u64,
    deadline: Instant,
}
impl Meter {
    fn new(a: &[u8], b: &[u8]) -> Self {
        Self {
            used: 0,
            limit: HARD_WORK,
            retained: (a.len() + b.len()) as u64,
            peak: (a.len() + b.len()) as u64,
            poisoned: false,
            cancel_at: u64::MAX,
            deadline: Instant::now() + Duration::from_secs(90),
        }
    }
}
impl Work for Meter {
    fn charge(&mut self, n: u64) -> Result<(), gaussian::Error> {
        self.used = self
            .used
            .checked_add(n)
            .ok_or(gaussian::Error::Resource("overflow"))?;
        if self.poisoned || self.used > self.limit {
            Err(gaussian::Error::Resource("test parent"))
        } else {
            Ok(())
        }
    }
}
impl Budget for Meter {
    fn absolute_deadline(&self) -> Instant {
        self.deadline
    }
    fn cancelled(&self) -> bool {
        self.used >= self.cancel_at
    }
    fn used_work(&self) -> u64 {
        self.used
    }
    fn retained_bytes(&self) -> u64 {
        self.retained
    }
    fn reserve_bytes(&mut self, n: u64) -> Result<(), gaussian::Error> {
        self.retained = self
            .retained
            .checked_add(n)
            .ok_or(gaussian::Error::Resource("retained overflow"))?;
        self.peak = self.peak.max(self.retained);
        Ok(())
    }
    fn release_bytes(&mut self, n: u64) -> Result<(), gaussian::Error> {
        self.retained = self
            .retained
            .checked_sub(n)
            .ok_or(gaussian::Error::Resource("release"))?;
        Ok(())
    }
    fn poison(&mut self) {
        self.poisoned = true;
    }
}
fn compare(a: &[u8], b: &[u8]) -> Result<Receipt, Fatal> {
    compare_complete_json(a, b, &mut Meter::new(a, b))
}
#[test]
fn complete_nested_reordered_escaped_unicode_and_hashes() {
    let a = br#"{"z":[true,null,{"x":"a\nb"}],"\u00e9":1}"#;
    let b = " { \"é\" : 1.0, \"z\" : [true,null,{\"x\":\"a\\nb\"}] } ";
    let b = b.replace("\\\"", "\"");
    let r = compare(a, b.as_bytes()).unwrap();
    assert_eq!(r.left_sha256, <[u8; 32]>::from(Sha256::digest(a)));
    assert!(!r.source_approved && !r.quality_accepted && !r.allocator_peak_proven);
}
#[test]
fn exact_integer_binary64_negative_zero_and_ulp() {
    for (a, b, ok) in [
        ("1", "1.0", true),
        ("1152921504606846976", "1.152921504606847e18", true),
        ("9007199254740993", "9007199254740992.0", false),
        ("18446744073709551615", "18446744073709551615", true),
        ("-0", "0", false),
        ("-0", "-0.0", true),
        ("0.1", "0.10000000000000002", false),
        ("18446744073709551616", "18446744073709551616", false),
    ] {
        assert_eq!(
            compare(a.as_bytes(), b.as_bytes()).is_ok(),
            ok,
            "{a} vs {b}"
        );
    }
}
#[test]
fn all_fields_array_order_and_empty_structures_matter() {
    for (a, b) in [
        (r#"{"a":{},"b":[]}"#, r#"{"a":{}}"#),
        (r#"[1,2]"#, r#"[2,1]"#),
        (r#"{"a":null}"#, r#"{"a":false}"#),
        (r#"{"a":1}"#, r#"{"a":1,"new":0}"#),
    ] {
        assert!(matches!(
            compare(a.as_bytes(), b.as_bytes()),
            Err(Fatal::NotEquivalent(_))
        ));
    }
}
#[test]
fn both_complete_preflights_precede_any_difference() {
    let a = br#"{"x":1,"late":{}}"#;
    let b = br#"{"x":2,"late":{"k":1,"\u006b":1}}"#;
    assert!(matches!(compare(a, b), Err(Fatal::Input(_))));
}
#[test]
fn depth_key_string_and_node_limits_are_real() {
    for (depth, ok) in [(64, true), (65, false)] {
        let a = format!("{}0{}", "[".repeat(depth), "]".repeat(depth));
        assert_eq!(compare(a.as_bytes(), a.as_bytes()).is_ok(), ok);
    }
    for (n, ok) in [(256, true), (257, false)] {
        let a = format!("{{\"{}\":0}}", "x".repeat(n));
        assert_eq!(compare(a.as_bytes(), a.as_bytes()).is_ok(), ok);
    }
    let a = format!("\"{}\"", "x".repeat(1024 * 1024 + 1));
    assert!(matches!(
        compare(a.as_bytes(), a.as_bytes()),
        Err(Fatal::Input(_))
    ));
    let a = format!("[{}0]", "0,".repeat(2_000_000));
    assert!(matches!(compare(a.as_bytes(), b"0"), Err(Fatal::Input(_))));
}
#[test]
fn last_parent_cancel_and_deadline_never_return_receipt() {
    let a = br#"{"a":[1,2,3]}"#;
    let mut base = Meter::new(a, a);
    compare_complete_json(a, a, &mut base).unwrap();
    let total = base.used;
    let mut b = Meter::new(a, a);
    b.limit = total - 1;
    assert!(matches!(
        compare_complete_json(a, a, &mut b),
        Err(Fatal::Parent(_))
    ));
    assert!(b.poisoned);
    let mut b = Meter::new(a, a);
    b.cancel_at = total;
    assert!(matches!(
        compare_complete_json(a, a, &mut b),
        Err(Fatal::Resource(_))
    ));
    let mut b = Meter::new(a, a);
    b.deadline = Instant::now() - Duration::from_secs(1);
    assert!(compare_complete_json(a, a, &mut b).is_err());
}
#[test]
fn complete_live_path_capacity_exact_and_plus_one() {
    let a = br#"[[{"a":[1,2,3]}]]"#;
    let mut base = Meter::new(a, a);
    compare_complete_json(a, a, &mut base).unwrap();
    let original = (a.len() * 2) as u64;
    assert_eq!(base.retained, original + RECEIPT_BYTES);
    let extra = CAP - base.peak;
    let mut exact = Meter::new(a, a);
    exact.retained += extra;
    exact.peak = exact.retained;
    compare_complete_json(a, a, &mut exact).unwrap();
    assert_eq!(exact.peak, CAP);
    let mut bad = Meter::new(a, a);
    bad.retained += extra + 1;
    assert!(matches!(
        compare_complete_json(a, a, &mut bad),
        Err(Fatal::Resource(_))
    ));
    assert!(bad.poisoned);
}
#[test]
fn fatal_is_sticky_and_inputs_are_borrowed() {
    let a = b"[1,2]";
    let b = b"[2,1]";
    let mut budget = Meter::new(a, b);
    assert!(compare_complete_json(a, b, &mut budget).is_err());
    assert!(budget.poisoned);
    assert!(compare_complete_json(a, a, &mut budget).is_err());
    assert_eq!(a, b"[1,2]");
}

#[test]
fn complete_object_key_counts_and_reference_layout() {
    assert!(std::mem::size_of::<&RawValue>() <= 16);
    assert!(std::mem::size_of::<(String, &RawValue)>() <= 40);
    for (n, ok) in [(256, true), (257, false)] {
        let entries = (0..n)
            .map(|i| format!("\"k{i}\":0"))
            .collect::<Vec<_>>()
            .join(",");
        let a = format!("{{{entries}}}");
        assert_eq!(compare(a.as_bytes(), a.as_bytes()).is_ok(), ok);
    }
}
