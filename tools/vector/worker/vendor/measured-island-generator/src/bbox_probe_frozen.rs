#[cfg(test)]
mod independent_review {
    use super::*;
    #[test]
    fn large_span_small_endpoint_reference_equivalence() {
        let x=4.0000000000006f64;
        let ring=vec![[x,10.],[16000.,10.],[16000.,11.],[x,11.]];
        let island=Island{face:1,parent:0,source_segments:4,bbox:bbox(&ring),ring,source_edges:vec![],fill:[255;3],parent_fill:[128;3],parent_hole:1};
        let p=[3.0000000000001f64,11.];
        let mut w=gaussian::Budget::new(64_000_000,None).unwrap();
        let reference=near_reference(p,&island,&mut w).unwrap();
        let optimized=near(p,&island,&mut w).unwrap();
        let foot=16000.+(x-16000.);
        let lo=(x.next_down().next_down()-1.).next_down().next_down();
        println!("BBOX-EVIDENCE reference={} optimized={} p={:.17} bbox_min={:.17} guard_lo={:.17} represented_endpoint={:.17} old_distance={:.17}",reference,optimized,p[0],x,lo,foot,(p[0]-foot).abs());
        assert!(p[0]<lo && reference,"counter must actually exercise early rejection and old acceptance");
        assert_eq!(optimized,reference,"broad phase claimed equivalent must preserve original f64 reference predicate");
    }
}
