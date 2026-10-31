use momo_island_band_proposal::*;
use serde_json::{Value,json};
use std::cell::Cell;
fn edge(id:usize,left:usize,right:Option<usize>,p:&[[f64;2]])->Value {
 json!({"id":id,"left":left,"right":right,"startNode":id,"endNode":id,"closed":true,"sourcePoints":p.iter().map(|p|json!({"x":p[0],"y":p[1]})).collect::<Vec<_>>(),"fit":{"start":{"x":p[0][0],"y":p[0][1]},"segments":p.iter().skip(1).map(|p|json!({"kind":"line","to":{"x":p[0],"y":p[1]}})).collect::<Vec<_>>(),"tolerance":0.5,"maxError":0.,"p95Error":0.,"samplingStep":0.01,"convergenceDelta":0.}})
}
fn fixture()->Value {
 let outer=[[0.125,0.25],[15.75,0.25],[15.75,11.5],[0.125,11.5],[0.125,0.25]];
 let a=[[2.,3.],[4.,3.],[4.,5.],[2.,5.],[2.,3.]];let b=[[7.,3.],[9.,3.],[9.,5.],[7.,5.],[7.,3.]];
 let untouched=[[11.1,7.2],[12.3,7.2],[12.3,8.4],[11.1,8.4],[11.1,7.2]];
 json!({"schemaVersion":1,"coordinateVersion":1,"width":16,"height":12,"generation":9,"sourceHash":"synthetic-not-authority","flatProfile":{"version":4},"edges":[edge(0,0,None,&outer),edge(1,1,Some(0),&a),edge(2,2,Some(0),&b),edge(3,3,Some(0),&untouched)],"faces":[{"id":0,"fill":"#c5a351","opacity":1.,"rings":[[{"edge":0,"reverse":false}],[{"edge":1,"reverse":true}],[{"edge":2,"reverse":true}],[{"edge":3,"reverse":true}]]},{"id":1,"fill":"#ffffff","opacity":1.,"rings":[[{"edge":1,"reverse":false}]]},{"id":2,"fill":"#ffffff","opacity":1.,"rings":[[{"edge":2,"reverse":false}]]},{"id":3,"fill":"#172b41","opacity":1.,"rings":[[{"edge":3,"reverse":false}]]}]})
}
fn band()->Vec<[f64;2]>{vec![[3.,3.5],[8.,3.5],[8.,4.5],[3.,4.5]]}
fn parse(v:&Value,w:&mut Work<'_>)->FrozenParentDoc {FrozenParentDoc::parse(&serde_json::to_vec(v).unwrap(),w).unwrap()}
fn add_island(v:&mut Value,color:&str,p:&[[f64;2]]) {
 let id=v["edges"].as_array().unwrap().len();let face=v["faces"].as_array().unwrap().len();
 v["edges"].as_array_mut().unwrap().push(edge(id,face,Some(0),p));
 v["faces"][0]["rings"].as_array_mut().unwrap().push(json!([{"edge":id,"reverse":true}]));
 v["faces"].as_array_mut().unwrap().push(json!({"id":face,"fill":color,"opacity":1.,"rings":[[{"edge":id,"reverse":false}]]}));
}

#[test]
fn geometry_true_hole_third_material_nonq_and_post_quantization_protection() {
 let v=fixture();let mut w=Work::default();let p=parse(&v,&mut w);let raw=serde_json::to_vec(p.value()).unwrap();
 let q=propose(&p,0,&[1,2],&band(),&[],&mut w).unwrap();
 let id=q.old_edge_to_new[3].unwrap();assert_eq!(q.graph["edges"][id]["sourcePoints"],v["edges"][3]["sourcePoints"]);assert_eq!(q.graph["edges"][id]["fit"],v["edges"][3]["fit"]);
 assert_eq!(q.graph["edges"][id]["sourcePoints"][0]["x"].as_f64().unwrap().to_bits(),11.1f64.to_bits());
 assert_eq!(q.graph["faces"][q.old_face_to_new[3]]["fill"],v["faces"][3]["fill"]);
 assert_eq!(raw,serde_json::to_vec(p.value()).unwrap());assert!(!q.source_approved && q.untrusted);
 assert!(q.graph.get("schemaVersion").is_none()&&q.graph.get("flatProfile").is_none());
 let new_id=q.lineage["newEdge"].as_u64().unwrap() as usize;
 assert_eq!(q.graph["edges"][new_id]["fit"],Value::Null);
 assert_eq!(q.graph["faces"][q.old_face_to_new[1]]["rings"][0],json!([{"edge":new_id,"reverse":false}]));
 assert_eq!(q.graph["faces"][q.old_face_to_new[0]]["rings"].as_array().unwrap().last().unwrap(),&json!([{"edge":new_id,"reverse":true}]));
 for color in ["#000000","#ff0033"] {
  let mut bad=fixture();add_island(&mut bad,color,&[[5.2,3.8],[5.6,3.8],[5.6,4.2],[5.2,4.2],[5.2,3.8]]);
  let p=parse(&bad,&mut Work::default());assert!(propose(&p,0,&[1,2],&band(),&[],&mut Work::default()).is_err());
 }
 let mut bad=fixture();bad["edges"][0]=edge(0,0,None,&[[10.,9.],[14.,9.],[14.,11.],[10.,11.],[10.,9.]]);
 assert!(propose(&parse(&bad,&mut Work::default()),0,&[1,2],&band(),&[],&mut Work::default()).is_err());
 // Old White left boundary is strictly right of protection. Nearest Q rounding moves it left into protection.
 let mut near=fixture();let x=2.+0.4/Q;
 near["edges"][1]=edge(1,1,Some(0),&[[x,3.],[4.,3.],[4.,5.],[x,5.],[x,3.]]);
 let protect=Rect{x:2.-0.1/Q,y:3.25,width:0.2/Q,height:0.5};
 assert!(x>protect.x+protect.width);
 let p=parse(&near,&mut Work::default());let out=propose(&p,0,&[1,2],&band(),&[protect],&mut Work::default());
 if let Ok(ref q)=out {
  let e=q.lineage["newEdge"].as_u64().unwrap() as usize;
  let pts=q.graph["edges"][e]["sourcePoints"].as_array().unwrap();
  let crossing=pts.windows(2).any(|a|{let x=a[0]["x"].as_f64().unwrap();let xx=a[1]["x"].as_f64().unwrap();let y=a[0]["y"].as_f64().unwrap();let yy=a[1]["y"].as_f64().unwrap();x==2. && xx==2. && y.min(yy)<=protect.y+protect.height && y.max(yy)>=protect.y});
  println!("RED-EVIDENCE accepted={} protected_crossing={} old_left={:.17} protected=[{:.17},{:.17}] new_min_x={}",true,crossing,x,protect.x,protect.x+protect.width,pts.iter().map(|p|p["x"].as_f64().unwrap()).fold(f64::INFINITY,f64::min));
  assert!(crossing,"counter premise must actually cross protection");
 }
 assert!(out.is_err(),"quantized output entering user protection must be rejected");
}

#[test]
fn shared_parent_final_tick_and_cancel_are_atomic() {
 let v=fixture();let mut base=Work::default();let p=parse(&v,&mut base);propose(&p,0,&[1,2],&band(),&[],&mut base).unwrap();let total=base.used;
 let mut exact=Work::default();exact.limit=total;let p=parse(&v,&mut exact);let before=p.value().clone();let q=propose(&p,0,&[1,2],&band(),&[],&mut exact).unwrap();assert_eq!(q.work_used,total);assert_eq!(p.value(),&before);
 let mut short=Work::default();short.limit=total-1;let p=parse(&v,&mut short);let err=propose(&p,0,&[1,2],&band(),&[],&mut short).unwrap_err();assert!(err.starts_with("fatal budget"));assert_eq!(short.used,total);assert_eq!(p.value(),&v);
 let canceled=Cell::new(false);let cancel=||canceled.get();let mut w=Work::default();w.cancel=Some(&cancel);let p=parse(&v,&mut w);let used=w.used;canceled.set(true);assert!(propose(&p,0,&[1,2],&band(),&[],&mut w).unwrap_err().starts_with("fatal budget"));assert_eq!(w.used,used+1);
 println!("METRICS shared parse+proposal={} final_tick_err=true cancel_next_tick=true",total);
}

#[test]
fn parent_header_counts_and_original_byte_hash() {
 let v=fixture();let bytes=serde_json::to_vec_pretty(&v).unwrap();let p=FrozenParentDoc::parse(&bytes,&mut Work::default()).unwrap();let q=propose(&p,0,&[1,2],&band(),&[],&mut Work::default()).unwrap();
 use sha2::{Digest,Sha256};assert_eq!(q.parent_sha256,format!("{:x}",Sha256::digest(&bytes)));assert_ne!(q.parent_sha256,format!("{:x}",Sha256::digest(serde_json::to_vec(&v).unwrap())));
 let mut many=v.clone();many["edges"]=Value::Array(vec![Value::Null;40001]);let p=parse(&many,&mut Work::default());let mut w=Work::default();assert_eq!(propose(&p,0,&[1,2],&band(),&[],&mut w).unwrap_err(),"parent count before candidate allocation");assert_eq!(w.used,2);
 let mut bad=v.clone();bad["edges"][0]["fit"]["segments"][0]["kind"]=json!(42);assert!(propose(&parse(&bad,&mut Work::default()),0,&[1,2],&band(),&[],&mut Work::default()).is_err());
 let p=FrozenParentDoc::parse(b"42",&mut Work::default()).unwrap();assert!(propose(&p,0,&[1,2],&band(),&[],&mut Work::default()).is_err());
 println!("METRICS parent_40001_edges_rejected_at_tick={} original_pretty_bytes_hash_preserved=true",w.used);
}
