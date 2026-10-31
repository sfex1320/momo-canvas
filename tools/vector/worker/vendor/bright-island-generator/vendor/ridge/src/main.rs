mod cli_transport;
fn main() {
    let a: Vec<_> = std::env::args_os().collect();
    if a.len() != 3 {
        eprintln!("usage: native-local-ridge-proposals INPUT.mrp2 OUTPUT.json");
        std::process::exit(2)
    }
    if let Err(e) = cli_transport::run(std::path::Path::new(&a[1]), std::path::Path::new(&a[2])) {
        eprintln!("MRP2 refused: {e}");
        std::process::exit(1)
    }
}
