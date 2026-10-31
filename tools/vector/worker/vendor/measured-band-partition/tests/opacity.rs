include!("independent.rs");
#[test]
fn opaque_local_must_reject_transparent_parent_materials() {
 let mut accepted=Vec::new();
 for (gold_alpha,white_alpha) in [(0.5,1.0),(1.0,0.5),(0.5,0.5)] {
  let mut v=fixture();v["faces"][0]["opacity"]=json!(gold_alpha);v["faces"][1]["opacity"]=json!(white_alpha);v["faces"][2]["opacity"]=json!(white_alpha);
  let p=parse(&v,&mut Work::default());
  let outcome=propose(&p,0,&[1,2],&band(),&[],&mut Work::default());
  println!("OPAQUE-RED gold_alpha={} white_alpha={} accepted={}",gold_alpha,white_alpha,outcome.is_ok());
  accepted.push(outcome.is_ok());
 }
 assert_eq!(accepted,vec![false,false,false],"opaque local scope must not silently accept transparency");
}
