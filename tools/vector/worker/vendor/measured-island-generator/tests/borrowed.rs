include!("feasible_whole.rs");
use std::time::{Instant,Duration};
#[test]
fn borrowed_retained_real_synthetic_path_and_old_entry_bytes_ticks_stable(){
 let (rgba,parent)=fixture_at(28); let options=Options{protected:&[],protect_details:true};
 let mut before=Meter{used:0,limit:whole::HARD_MAX};
 let old=generate_measured_candidates_whole(&rgba,64,64,&parent,&options,&mut before).unwrap();
 let old_bytes=format!("{:?}",old);
 let mut w=Meter{used:0,limit:whole::HARD_MAX};
 let borrowed=measured_candidates::generate_measured_candidates_whole_borrowed(&rgba,64,64,&parent,&options,&mut w,(rgba.len()+parent.len()) as u64,Instant::now()+Duration::from_secs(90),None).unwrap();
 assert_eq!(borrowed.retained.native_batch_cores,1);assert_eq!(borrowed.retained.logical_group_cores,32);
 assert!(!borrowed.retained.allocator_peak_proven); assert!(borrowed.retained.peak_recipe_bytes<=whole::MAX_OBSERVATION_BYTES);
 assert!(!borrowed.generated.source_approved);assert_eq!(borrowed.generated.calibrated.plan.version,4);
 assert!(!borrowed.generated.calibrated.generated.native_batches.is_empty());
 assert!(borrowed.generated.calibrated.generated.native_batches.iter().all(|b|b.version==borrowed_retained::BATCH_VERSION));
 let mut after=Meter{used:0,limit:whole::HARD_MAX};
 let again=generate_measured_candidates_whole(&rgba,64,64,&parent,&options,&mut after).unwrap();
 assert_eq!(old_bytes,format!("{:?}",again));assert_eq!(before.used,after.used);
}
#[test]
fn borrowed_baseline_capacity_and_absolute_deadline_fail_no_output(){
 let (rgba,parent)=fixture_at(28);let options=Options{protected:&[],protect_details:true};
 for external in [0,whole::MAX_OBSERVATION_BYTES,u64::MAX]{
  let mut w=Meter{used:0,limit:whole::HARD_MAX};
  assert!(measured_candidates::generate_measured_candidates_whole_borrowed(&rgba,64,64,&parent,&options,&mut w,external,Instant::now()+Duration::from_secs(90),None).is_err());
 }
 let mut w=Meter{used:0,limit:whole::HARD_MAX};
 assert!(measured_candidates::generate_measured_candidates_whole_borrowed(&rgba,64,64,&parent,&options,&mut w,(rgba.len()+parent.len()) as u64,Instant::now(),None).is_err());
}
