//! PTY echo-roundtrip latency micro-benchmark.
//!
//! Measures the lower bound of the interactive path the app depends on: a byte
//! written to the pty master, echoed by the kernel line discipline via the
//! spawned shell, read back on the master. This is the Rust/PTY sub-layer only.
//! The running app adds Tauri IPC (JS <-> Rust) and xterm.js rendering on top,
//! so real key-to-glyph latency is higher than these numbers — treat this as a
//! floor, not the full budget.
//!
//! Run: cargo run --example pty_latency --release [iterations]

use std::io::{Read, Write};
use std::sync::mpsc;
use std::thread;
use std::time::{Duration, Instant};

use portable_pty::{native_pty_system, CommandBuilder, PtySize};

fn main() {
    let iterations: usize = std::env::args()
        .nth(1)
        .and_then(|s| s.parse().ok())
        .unwrap_or(200);

    let pair = native_pty_system()
        .openpty(PtySize {
            rows: 24,
            cols: 80,
            pixel_width: 0,
            pixel_height: 0,
        })
        .expect("openpty");

    // A plain /bin/sh keeps prompt-redraw noise minimal; we want the kernel echo
    // path, not a themed interactive shell.
    let cmd = CommandBuilder::new("/bin/sh");
    let mut child = pair.slave.spawn_command(cmd).expect("spawn");
    drop(pair.slave);

    let mut reader = pair.master.try_clone_reader().expect("reader");
    let mut writer = pair.master.take_writer().expect("writer");

    let (tx, rx) = mpsc::channel::<u8>();
    thread::spawn(move || {
        let mut buf = [0u8; 4096];
        loop {
            match reader.read(&mut buf) {
                Ok(0) => break,
                Ok(n) => {
                    for &b in &buf[..n] {
                        if tx.send(b).is_err() {
                            return;
                        }
                    }
                }
                Err(_) => break,
            }
        }
    });

    // Warm up: let the shell start and its output go quiet.
    drain_until_quiet(&rx, Duration::from_millis(300));

    let marker = b'x';
    let mut samples = Vec::with_capacity(iterations);
    for _ in 0..iterations {
        // Discard anything pending (e.g. a prompt redraw) before timing.
        while rx.try_recv().is_ok() {}
        let t0 = Instant::now();
        writer.write_all(&[marker]).expect("write");
        writer.flush().expect("flush");
        loop {
            match rx.recv_timeout(Duration::from_secs(1)) {
                Ok(b) if b == marker => break,
                Ok(_) => continue,
                Err(_) => {
                    eprintln!("timeout waiting for echo");
                    break;
                }
            }
        }
        samples.push(t0.elapsed());
    }

    // Tidy up the accumulated line (Ctrl-U) and exit the shell.
    let _ = writer.write_all(b"\x15exit\n");
    let _ = writer.flush();
    let _ = child.wait();

    report(&mut samples);
}

fn drain_until_quiet(rx: &mpsc::Receiver<u8>, quiet: Duration) {
    while rx.recv_timeout(quiet).is_ok() {}
}

fn report(samples: &mut [Duration]) {
    samples.sort_unstable();
    let n = samples.len();
    if n == 0 {
        println!("no samples");
        return;
    }
    let ms = |d: Duration| d.as_secs_f64() * 1000.0;
    let pct = |p: f64| ms(samples[((n as f64 * p) as usize).min(n - 1)]);
    let mean = samples.iter().map(|d| ms(*d)).sum::<f64>() / n as f64;
    println!("PTY echo roundtrip over {n} samples (ms):");
    println!(
        "  p50 {:.3}  p95 {:.3}  p99 {:.3}  max {:.3}  mean {:.3}",
        pct(0.50),
        pct(0.95),
        pct(0.99),
        ms(samples[n - 1]),
        mean
    );
}
