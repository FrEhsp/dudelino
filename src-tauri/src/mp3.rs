//! Converts a file to MP3 without its sound leaving this program part:
//! decode, resample to 44.1 kHz, mix, gain, limiter and LAME. The app gets
//! only the finished frames and writes them into files (src/core/audio/encode.ts,
//! which does the same with LAME as WebAssembly where there is no such part).
//!
//! One file uses every core nobody else needs: stretches of it are encoded at
//! the same time and joined between two frames, where both encoders agree.
//! How and why that fits is told in src/core/audio/mp3seam.ts; `join_frames`
//! here is the same rule.

use crate::access::Access;
use crate::audio::PcmStream;
use crate::error::{blocking, CmdError, CmdResult};
use crate::framing::frame;
use crate::SharedState;
use mp3lame_sys as lame;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, VecDeque};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::mpsc::{sync_channel, Receiver, SyncSender};
use std::sync::{Arc, Condvar, Mutex, MutexGuard};
use std::time::Duration;
use tauri::ipc::Response;
use tauri::State;

pub const RATE: u32 = 44_100;
/// Samples of a frame.
const FRAME: usize = 1152;
/// After so many frames the padding of 44.1 kHz frames repeats: an encoder that starts there makes frames of the same lengths.
const PERIOD: usize = 49;
/// One block of sound handed to the encoders (1.3 s).
const BLOCK: usize = PERIOD * FRAME;
/// Shortest stretch one encoder makes (20 s), in blocks.
const STRETCH: usize = 16;
/// It runs on beside the next one for so many blocks (3.8 s).
const OVERLAP: usize = 3;
/// Frames at the start of a stretch that are not used: encoder and limiter have not settled.
const SETTLE: usize = 30;
/// Frames at the end of a stretch that miss what follows.
const TAIL: usize = 6;
/// Finished frames that wait for the app at most, before the work pauses.
const MAX_WAITING: usize = 16 << 20;
/// A read answers with at most about this much.
const READ_BYTES: usize = 1 << 20;
/// A read answers after this long even without frames, so the app can show how far it is.
const READ_WAIT: Duration = Duration::from_millis(200);

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|p| p.into_inner())
}

/* ------------------------------------------------------------ limiter */

const TP_HALF: usize = 6;
const TP_TAPS: usize = 2 * TP_HALF;
/// -1.5 dBTP, LIMITER_CEILING_DB in src/core/audio/loudness.ts.
const CEILING_DB: f64 = -1.5;

/// The three points between two samples (4 times oversampling), Hann-windowed sinc; each sums to 1.
fn true_peak_filter() -> [[f64; TP_TAPS]; 3] {
    let mut f = [[0.0; TP_TAPS]; 3];
    for (p, h) in f.iter_mut().enumerate() {
        let t = (p + 1) as f64 / 4.0;
        for (k, v) in h.iter_mut().enumerate() {
            let d = std::f64::consts::PI * (t - (k as f64 - (TP_HALF as f64 - 1.0)));
            *v = d.sin() / d * (0.5 + 0.5 * (d / TP_HALF as f64).cos());
        }
        let sum: f64 = h.iter().sum();
        h.iter_mut().for_each(|v| *v /= sum);
    }
    f
}

/// Look-ahead limiter for the true peak: PeakLimiter in src/core/audio/mp3encoder.ts, step by step the same.
struct Limiter {
    threshold: f64,
    /// Samples below this leave everything between them under the ceiling.
    quiet: f64,
    look: usize,
    release: f64,
    filter: [[f64; TP_TAPS]; 3],
    /// Input: the samples waiting for their gain, from `base` on, per channel.
    held_back: Vec<Vec<f32>>,
    /// Needed gains over the window: (index, gain), rising.
    window: VecDeque<(i64, f64)>,
    index: i64,
    held: f64,
    /// Released gains of the last `look` samples.
    ring: Vec<f64>,
    ring_pos: usize,
    sum: f64,
    turned_down: usize,
    /// The last loud sample's index, per all channels.
    loud: i64,
}

impl Limiter {
    fn new(channels: usize) -> Self {
        let filter = true_peak_filter();
        let reach = filter.iter().map(|h| h.iter().map(|v| v.abs()).sum::<f64>()).fold(1.0, f64::max);
        let threshold = 10f64.powf(CEILING_DB / 20.0);
        let look = (0.005 * f64::from(RATE)).round() as usize;
        Limiter {
            threshold,
            quiet: threshold / reach,
            look,
            release: 1.0 - (-1.0 / (0.15 * f64::from(RATE))).exp(),
            filter,
            held_back: vec![vec![0.0; look + TP_HALF - 1 + TP_TAPS]; channels],
            window: VecDeque::new(),
            index: 0,
            held: 1.0,
            ring: vec![1.0; look],
            ring_pos: 0,
            sum: look as f64,
            turned_down: 0,
            loud: i64::MIN / 2,
        }
    }

    /// Samples the output is behind the input.
    fn delay(&self) -> usize {
        self.look + TP_HALF - 1
    }

    /// Limits `input` in place of itself: gives as many samples, `delay()` late.
    fn process(&mut self, input: &[Vec<f32>]) -> Vec<Vec<f32>> {
        let n = input[0].len();
        // [ TP_TAPS + delay old samples ][ input ]
        for (h, x) in self.held_back.iter_mut().zip(input) {
            h.extend_from_slice(x);
        }
        let old = TP_TAPS + self.delay();
        let mut out: Vec<Vec<f32>> = self.held_back.iter().map(|h| h[TP_TAPS..TP_TAPS + n].to_vec()).collect();
        let mut i = 0;
        while i < n {
            // Quiet and nothing turned down: passes as it is.
            if self.turned_down == 0 && self.held == 1.0 && self.index - self.loud >= TP_TAPS as i64 {
                let limit = self.quiet as f32;
                let calm = input.iter().map(|x| x[i..].iter().position(|v| v.abs() >= limit).unwrap_or(n - i)).min().unwrap_or(0);
                if calm > 0 {
                    self.index += calm as i64;
                    self.window.clear();
                    self.window.push_back((self.index - 1, 1.0));
                    self.ring_pos = (self.ring_pos + calm) % self.look;
                    i += calm;
                    if i == n {
                        break;
                    }
                }
            }
            if input.iter().any(|x| f64::from(x[i].abs()) >= self.quiet) {
                self.loud = self.index;
            }
            let mut peak = 0f64;
            if self.index - self.loud < TP_TAPS as i64 {
                for h in &self.held_back {
                    // The last TP_TAPS samples, the newest one included.
                    let w = &h[old + i + 1 - TP_TAPS..old + i + 1];
                    peak = peak.max(f64::from(w[TP_HALF - 1].abs()));
                    for f in &self.filter {
                        let y: f64 = f.iter().zip(w).map(|(a, b)| a * f64::from(*b)).sum();
                        peak = peak.max(y.abs());
                    }
                }
            }
            let need = if peak > self.threshold { self.threshold / peak } else { 1.0 };
            while self.window.back().is_some_and(|(_, v)| *v >= need) {
                self.window.pop_back();
            }
            self.window.push_back((self.index, need));
            while self.window.front().is_some_and(|(k, _)| *k <= self.index - self.look as i64) {
                self.window.pop_front();
            }
            let min = self.window.front().map_or(1.0, |(_, v)| *v);
            let rel = self.held + self.release * (1.0 - self.held);
            self.held = if min < rel {
                min
            } else if rel >= 0.999_999_9 && min == 1.0 {
                1.0
            } else {
                rel
            };
            let before = std::mem::replace(&mut self.ring[self.ring_pos], self.held);
            self.ring_pos = (self.ring_pos + 1) % self.look;
            if before != 1.0 {
                self.turned_down -= 1;
            }
            if self.held != 1.0 {
                self.turned_down += 1;
            }
            self.sum = if self.turned_down == 0 { self.look as f64 } else { self.sum + self.held - before };
            let gain = (self.sum / self.look as f64).min(1.0);
            if gain != 1.0 {
                for o in &mut out {
                    o[i] = (f64::from(o[i]) * gain) as f32;
                }
            }
            self.index += 1;
            i += 1;
        }
        for h in &mut self.held_back {
            h.drain(..n);
        }
        out
    }
}

/* ------------------------------------------------------------ encoder */

struct Lame(*mut lame::lame_global_flags);

// One thread at a time uses it.
unsafe impl Send for Lame {}

impl Lame {
    fn new(channels: usize, kbps: u32) -> CmdResult<Self> {
        // SAFETY: a fresh handle, set up before its first use and closed by Drop.
        unsafe {
            let g = lame::lame_init();
            if g.is_null() {
                return Err(CmdError::other("LAME: no memory"));
            }
            let enc = Lame(g);
            lame::lame_set_in_samplerate(g, RATE as i32);
            lame::lame_set_out_samplerate(g, RATE as i32);
            lame::lame_set_num_channels(g, channels as i32);
            lame::lame_set_brate(g, kbps as i32);
            lame::lame_set_bWriteVbrTag(g, 0);
            if lame::lame_init_params(g) < 0 {
                return Err(CmdError::other("LAME refused the settings"));
            }
            Ok(enc)
        }
    }

    fn call(&mut self, room: usize, out: &mut Vec<u8>, f: impl FnOnce(*mut lame::lame_global_flags, *mut u8, i32) -> i32) -> CmdResult<()> {
        let start = out.len();
        out.resize(start + room, 0);
        let n = f(self.0, out[start..].as_mut_ptr(), room as i32);
        out.truncate(start + n.max(0) as usize);
        if n < 0 {
            return Err(CmdError::other(format!("LAME failed ({n})")));
        }
        Ok(())
    }

    fn encode(&mut self, pcm: &[&[f32]], out: &mut Vec<u8>) -> CmdResult<()> {
        let n = pcm[0].len();
        let (l, r) = (pcm[0].as_ptr(), pcm[pcm.len() - 1].as_ptr());
        // SAFETY: both channels hold n samples, `out` as much room as LAME asks for (1.25 n + 7200).
        self.call(n * 5 / 4 + 7200, out, |g, p, room| unsafe { lame::lame_encode_buffer_ieee_float(g, l, r, n as i32, p, room) })
    }

    fn flush(&mut self, out: &mut Vec<u8>) -> CmdResult<()> {
        // SAFETY: LAME needs at most 7200 bytes here.
        self.call(7200, out, |g, p, room| unsafe { lame::lame_encode_flush(g, p, room) })
    }
}

impl Drop for Lame {
    fn drop(&mut self) {
        // SAFETY: made by lame_init, closed once.
        unsafe { lame::lame_close(self.0) };
    }
}

/// Limiter and LAME for one stretch.
struct StretchEncoder {
    lame: Lame,
    limiter: Limiter,
    /// Samples of the limiter's delay still to drop.
    lead: usize,
}

impl StretchEncoder {
    fn new(channels: usize, kbps: u32) -> CmdResult<Self> {
        let limiter = Limiter::new(channels);
        Ok(StretchEncoder { lame: Lame::new(channels, kbps)?, lead: limiter.delay(), limiter })
    }

    fn push(&mut self, pcm: &[Vec<f32>], out: &mut Vec<u8>) -> CmdResult<()> {
        let limited = self.limiter.process(pcm);
        let drop = self.lead.min(limited[0].len());
        self.lead -= drop;
        for from in (drop..limited[0].len()).step_by(16 * FRAME) {
            let to = (from + 16 * FRAME).min(limited[0].len());
            let part: Vec<&[f32]> = limited.iter().map(|c| &c[from..to]).collect();
            self.lame.encode(&part, out)?;
        }
        Ok(())
    }

    fn finish(&mut self, out: &mut Vec<u8>) -> CmdResult<()> {
        let rest = vec![vec![0f32; self.limiter.delay()]; self.limiter.held_back.len()];
        self.push(&rest, out)?;
        self.lame.flush(out)
    }
}

/* --------------------------------------------------------------- seams */

/// Length of a frame LAME makes here (MPEG-1 Layer III, 44.1 kHz, no checksum).
fn frame_len(b: &[u8]) -> Option<usize> {
    const KBPS: [usize; 16] = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0];
    if b.len() < 4 || b[0] != 0xff || b[1] != 0xfb || (b[2] >> 2) & 3 != 0 {
        return None;
    }
    let kbps = KBPS[usize::from(b[2] >> 4)];
    (kbps > 0).then(|| 144_000 * kbps / RATE as usize + usize::from((b[2] >> 1) & 1))
}

struct Side {
    reservoir: usize,
    shapes: u32,
    data: usize,
}

fn side_of(f: &[u8]) -> Side {
    let channels = if f[3] >> 6 == 3 { 1 } else { 2 };
    let bits = |at: usize, n: usize| (at..at + n).fold(0u32, |v, p| (v << 1) | u32::from((f[4 + (p >> 3)] >> (7 - (p & 7))) & 1));
    // main_data_begin (9), private bits (5 or 3), scfsi (4 per channel), then 59 bits per granule and channel.
    let first = 9 + if channels == 1 { 5 } else { 3 } + 4 * channels;
    let shapes = (0..2 * channels).fold(0, |s, g| {
        // Window switching flag, block type and mixed block flag come after 33 bits.
        let at = first + 59 * g + 33;
        (s << 4) | if bits(at, 1) == 1 { 8 | bits(at + 1, 3) } else { 0 }
    });
    Side { reservoir: bits(0, 9) as usize, shapes, data: 4 + if channels == 1 { 17 } else { 32 } }
}

/// Where `next` takes over from `before` (the same frames of the file from their starts on): how many frames of
/// `before` stay, with the takeover's data moved into the last of them. None when nothing fits.
fn join_frames(before: &mut [Vec<u8>], next: &[Vec<u8>]) -> Option<usize> {
    let end = before.len().min(next.len()).checked_sub(TAIL)?;
    let same = (SETTLE..end).find(|&k| before[k..k + 3] == next[k..k + 3]);
    let fits = |more: bool| {
        (SETTLE..end).find(|&k| {
            let (a0, b0, a, b) = (side_of(&before[k - 1]), side_of(&next[k - 1]), side_of(&before[k]), side_of(&next[k]));
            a0.shapes == b0.shapes && a.shapes == b.shapes && if more { a.reservoir >= b.reservoir } else { a.reservoir == b.reservoir }
        })
    };
    let at = same.or_else(|| fits(false)).or_else(|| fits(true))?;
    let side = side_of(&next[at]);
    let mut left = side.reservoir;
    for k in (0..at).rev() {
        if left == 0 {
            break;
        }
        if before[k].len() != next[k].len() {
            return None;
        }
        let n = left.min(next[k].len() - side.data);
        let from = next[k].len() - n;
        before[k][from..].copy_from_slice(&next[k][from..]);
        left -= n;
    }
    Some(at)
}

/* ---------------------------------------------------------------- work */

/// Encoders at work, over all files.
static BUSY: Mutex<usize> = Mutex::new(0);

fn max_busy() -> usize {
    std::thread::available_parallelism().map_or(2, |n| n.get()).clamp(2, 8)
}

struct Slot;

impl Slot {
    /// `own`: this file has no encoder at work and gets one in any case.
    fn take(own: bool) -> Option<Slot> {
        let mut busy = lock(&BUSY);
        (own || *busy < max_busy()).then(|| {
            *busy += 1;
            Slot
        })
    }
}

impl Drop for Slot {
    fn drop(&mut self) {
        *lock(&BUSY) -= 1;
    }
}

/// The window comes first: the encoders take what it leaves.
fn step_back() {
    #[cfg(target_os = "linux")]
    // SAFETY: only this thread's own priority; an error leaves it as it is.
    unsafe {
        libc::setpriority(libc::PRIO_PROCESS, 0, 5);
    }
    #[cfg(windows)]
    // SAFETY: as above.
    unsafe {
        use windows_sys::Win32::System::Threading::{GetCurrentThread, SetThreadPriority, THREAD_PRIORITY_BELOW_NORMAL};
        SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_BELOW_NORMAL);
    }
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Mp3Options {
    /// Sample positions (44.1 kHz) where the next file begins, rising.
    pub cuts: Vec<u64>,
    /// Bitrates for a source with one channel and with more; both valid for 44.1 kHz.
    pub mono_kbps: u32,
    pub stereo_kbps: u32,
    /// Mix down to one channel.
    pub mono: bool,
    pub gain_db: f64,
}

type Pcm = Arc<Vec<Vec<f32>>>;

/// One encoder's stretch of a part.
struct Stretch {
    no: u64,
    part: usize,
    /// Its first frame in the part.
    start: usize,
    /// Frames made and not handed out; the first is frame `from` of the stretch.
    frames: Vec<Vec<u8>>,
    from: usize,
    /// Blocks on their way.
    in_flight: usize,
    done: bool,
}

/// Finished frames of one part.
struct Piece {
    part: usize,
    bytes: Vec<u8>,
    /// Set on the part's last piece: how many samples it has.
    samples: Option<u64>,
}

#[derive(Default)]
struct Progress {
    stretches: VecDeque<Stretch>,
    ready: VecDeque<Piece>,
    waiting: usize,
    /// Length of every part read to its end.
    lengths: HashMap<usize, u64>,
    /// Samples encoded so far.
    encoded: u64,
    error: Option<CmdError>,
    /// Everything is in `ready`.
    ended: bool,
    closed: bool,
}

impl Progress {
    fn hand_out(&mut self, part: usize, frames: Vec<Vec<u8>>, samples: Option<u64>) {
        if frames.is_empty() && samples.is_none() {
            return;
        }
        let bytes = frames.concat();
        self.waiting += bytes.len();
        self.ready.push_back(Piece { part, bytes, samples });
    }

    /// Moves what is certain to `ready`.
    fn advance(&mut self) -> CmdResult<()> {
        while let Some(s) = self.stretches.front_mut() {
            let part = s.part;
            let next = self.stretches.get(1).filter(|n| n.part == part).map(|n| (n.start, n.done || n.frames.len() >= OVERLAP * PERIOD));
            let s = &mut self.stretches[0];
            let Some((next_start, next_ready)) = next else {
                let frames = std::mem::take(&mut s.frames);
                s.from += frames.len();
                // Its part ends here once its length is known and nothing of it is left.
                let end = if s.done { self.lengths.get(&part).copied() } else { None };
                self.hand_out(part, frames, end);
                if end.is_none() {
                    return Ok(());
                }
                self.stretches.pop_front();
                continue;
            };
            let seam = next_start - s.start;
            let certain = seam.saturating_sub(s.from).min(s.frames.len());
            let frames: Vec<_> = s.frames.drain(..certain).collect();
            s.from += certain;
            let ready = s.done && next_ready;
            let whole = s.from == seam;
            self.hand_out(part, frames, None);
            if !ready {
                return Ok(());
            }
            let mut before = std::mem::take(&mut self.stretches[0].frames);
            let kept = if whole { join_frames(&mut before, &self.stretches[1].frames) } else { None };
            let Some(kept) = kept else {
                return Err(CmdError::new("seam", "the stretches do not fit together"));
            };
            before.truncate(kept);
            self.hand_out(part, before, None);
            self.stretches.pop_front();
            let n = &mut self.stretches[0];
            n.frames.drain(..kept);
            n.from = kept;
        }
        Ok(())
    }
}

#[derive(Default)]
struct Shared {
    progress: Mutex<Progress>,
    changed: Condvar,
}

impl Shared {
    fn fail(&self, e: CmdError) {
        let mut p = lock(&self.progress);
        p.error.get_or_insert(e);
        p.stretches.clear();
        self.changed.notify_all();
    }

    /// Waits a moment for something to change; an error when the work is over.
    fn wait<'a>(&'a self, p: MutexGuard<'a, Progress>) -> CmdResult<MutexGuard<'a, Progress>> {
        let (p, _) = self.changed.wait_timeout(p, Duration::from_millis(50)).unwrap_or_else(|e| e.into_inner());
        self.check(&p)?;
        Ok(p)
    }

    fn check(&self, p: &Progress) -> CmdResult<()> {
        if p.closed || p.error.is_some() {
            return Err(CmdError::new("cancelled", "converting stopped"));
        }
        Ok(())
    }
}

/// The thread of one stretch: encodes what comes until the sender is gone.
fn encode_stretch(shared: &Shared, no: u64, slot: Slot, blocks: &Receiver<(Pcm, bool)>, channels: usize, kbps: u32) {
    step_back();
    let work = || -> CmdResult<()> {
        let mut enc = StretchEncoder::new(channels, kbps)?;
        let mut rest: Vec<u8> = Vec::new();
        loop {
            let block = blocks.recv().ok();
            let mut counted = 0;
            match &block {
                Some((pcm, counts)) => {
                    enc.push(pcm, &mut rest)?;
                    counted = if *counts { pcm[0].len() } else { 0 };
                }
                None => enc.finish(&mut rest)?,
            }
            let mut frames = Vec::new();
            let mut at = 0;
            while rest.len() - at >= 4 {
                let n = frame_len(&rest[at..]).ok_or_else(|| CmdError::other("LAME made no valid frame"))?;
                if at + n > rest.len() {
                    break;
                }
                frames.push(rest[at..at + n].to_vec());
                at += n;
            }
            rest.drain(..at);
            let mut p = lock(&shared.progress);
            shared.check(&p)?;
            p.encoded += counted as u64;
            if let Some(s) = p.stretches.iter_mut().find(|s| s.no == no) {
                s.frames.append(&mut frames);
                s.in_flight -= usize::from(block.is_some());
                s.done = block.is_none();
            }
            p.advance()?;
            shared.changed.notify_all();
            if block.is_none() {
                return Ok(());
            }
        }
    };
    let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(work)).unwrap_or_else(|_| Err(CmdError::other("the encoder failed")));
    drop(slot);
    if let Err(e) = result {
        shared.fail(e);
    }
    shared.changed.notify_all();
}

/// Mixes interleaved samples to one or two channels and changes their volume; the same mix as downmix() in src/core/audio/pcm.ts.
fn mix(samples: &[f32], channels: usize, target: usize, gain: f32) -> Vec<Vec<f32>> {
    let k = std::f32::consts::FRAC_1_SQRT_2;
    let frames = samples.chunks_exact(channels);
    let pair = |f: &[f32]| match channels {
        1 => (f[0], f[0]),
        2 => (f[0], f[1]),
        3 => (f[0] + k * f[2], f[1] + k * f[2]),
        4 => (f[0] + k * f[2], f[1] + k * f[3]),
        5 => (f[0] + k * f[2] + k * f[3], f[1] + k * f[2] + k * f[4]),
        _ => (f[0] + k * f[2] + k * f[4], f[1] + k * f[2] + k * f[5]),
    };
    if target == 1 {
        return vec![if channels == 1 { samples.iter().map(|x| x * gain).collect() } else { frames.map(|f| pair(f)).map(|(l, r)| (l * 0.5 + r * 0.5) * gain).collect() }];
    }
    let mut out = vec![Vec::with_capacity(samples.len() / channels), Vec::with_capacity(samples.len() / channels)];
    for f in frames {
        let (l, r) = pair(f);
        out[0].push(l * gain);
        out[1].push(r * gain);
    }
    out
}

/// A stretch that still gets sound.
struct Feeding {
    no: u64,
    to: SyncSender<(Pcm, bool)>,
}

/// Reads the file and hands its sound to the encoders.
struct Feeder {
    shared: Arc<Shared>,
    channels: usize,
    kbps: u32,
    next_no: u64,
}

impl Feeder {
    fn open(&mut self, slot: Slot, part: usize, start: usize) -> Feeding {
        let no = self.next_no;
        self.next_no += 1;
        lock(&self.shared.progress).stretches.push_back(Stretch { no, part, start, frames: Vec::new(), from: 0, in_flight: 0, done: false });
        // Room for every block it may be ahead (see `ahead` in run).
        let (to, blocks) = sync_channel(STRETCH + OVERLAP + 4);
        let (shared, channels, kbps) = (self.shared.clone(), self.channels, self.kbps);
        std::thread::spawn(move || encode_stretch(&shared, no, slot, &blocks, channels, kbps));
        Feeding { no, to }
    }

    fn push(&self, f: &Feeding, pcm: &Pcm, counts: bool) -> CmdResult<()> {
        {
            let mut p = lock(&self.shared.progress);
            self.shared.check(&p)?;
            if let Some(s) = p.stretches.iter_mut().find(|s| s.no == f.no) {
                s.in_flight += 1;
            }
        }
        f.to.send((pcm.clone(), counts)).map_err(|_| CmdError::new("cancelled", "converting stopped"))
    }

    /// Waits until encoder `no` has few blocks left, or (with `next`) until another one could go on after it.
    fn wait_for(&self, no: u64, next: bool) -> CmdResult<()> {
        let mut p = lock(&self.shared.progress);
        self.shared.check(&p)?;
        loop {
            let few = p.stretches.iter().find(|s| s.no == no).is_none_or(|s| s.in_flight <= 2);
            if p.waiting < MAX_WAITING && (few || (next && *lock(&BUSY) < max_busy())) {
                return Ok(());
            }
            p = self.shared.wait(p)?;
        }
    }

    /// A place for the first encoder of a part: a free one, or this file's own once it has nothing else at work.
    fn first_slot(&self) -> CmdResult<Slot> {
        let mut p = lock(&self.shared.progress);
        self.shared.check(&p)?;
        loop {
            let own = p.stretches.iter().all(|s| s.done);
            if p.waiting < MAX_WAITING {
                if let Some(slot) = Slot::take(own) {
                    return Ok(slot);
                }
            }
            p = self.shared.wait(p)?;
        }
    }

    fn run(&mut self, pcm: &mut PcmStream, options: &Mp3Options, total: u64) -> CmdResult<()> {
        let gain = 10f64.powf(options.gain_db / 20.0) as f32;
        let mut pos = 0u64;
        for part in 0..=options.cuts.len() {
            let begin = pos;
            let end = options.cuts.get(part).copied().unwrap_or(u64::MAX);
            let expected = end.min(total.max(1));
            let mut current: Option<Feeding> = None;
            let mut before: Option<Feeding> = None;
            // Blocks since the part and since the current stretch began.
            let (mut block, mut since) = (0usize, 0usize);
            while pos < end {
                let samples = pcm.read(BLOCK.min((end - pos).min(BLOCK as u64) as usize))?;
                let n = samples.len() / pcm.channels();
                if n == 0 {
                    break;
                }
                let sound: Pcm = Arc::new(mix(&samples, pcm.channels(), self.channels, gain));
                drop(samples);
                if since >= OVERLAP {
                    before = None;
                }
                // The next stretch has to be longer than the overlap: not for the last bit of a part.
                let worth = pos + (STRETCH * BLOCK / 2) as u64 <= expected;
                if current.is_some() && before.is_none() && since >= STRETCH && worth {
                    if let Some(slot) = Slot::take(false) {
                        before = current.take();
                        current = Some(self.open(slot, part, block * PERIOD));
                        since = 0;
                    }
                }
                if current.is_none() {
                    let slot = self.first_slot()?;
                    current = Some(self.open(slot, part, 0));
                }
                if let Some(b) = &before {
                    self.push(b, &sound, false)?;
                }
                if let Some(c) = &current {
                    // Ahead of its encoder only while another one could go on after it.
                    self.wait_for(c.no, since < STRETCH && worth)?;
                    self.push(c, &sound, true)?;
                }
                pos += n as u64;
                block += 1;
                since += 1;
            }
            if pos == begin {
                // The file ended before this part.
                break;
            }
            let mut p = lock(&self.shared.progress);
            p.lengths.insert(part, pos - begin);
        }
        if pos == 0 {
            return Err(CmdError::new("no-audio", "no audio data"));
        }
        let mut p = lock(&self.shared.progress);
        self.shared.check(&p)?;
        while !p.stretches.is_empty() {
            p = self.shared.wait(p)?;
        }
        p.ended = true;
        self.shared.changed.notify_all();
        Ok(())
    }
}

/// A file on its way to MP3.
pub struct Mp3Stream {
    path: PathBuf,
    shared: Arc<Shared>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Mp3Chunk {
    /// The file (between two cuts) these frames belong to.
    pub part: usize,
    /// Set with its last frames: its length in samples.
    pub samples: Option<u64>,
    /// Samples encoded so far, over all parts.
    pub encoded: u64,
    /// Nothing comes any more.
    pub ended: bool,
}

impl Mp3Stream {
    pub fn open(path: &Path, options: Mp3Options) -> CmdResult<(Mp3Stream, usize, f64)> {
        if options.cuts.windows(2).any(|w| w[0] >= w[1]) || options.cuts.first() == Some(&0) {
            return Err(CmdError::invalid("cuts must rise".to_string()));
        }
        let mut pcm = PcmStream::open(path, Some(RATE))?;
        let (source_channels, duration) = (pcm.channels(), pcm.duration_estimate());
        let channels = if options.mono || source_channels == 1 { 1 } else { 2 };
        let kbps = if channels == 1 { options.mono_kbps } else { options.stereo_kbps };
        let shared = Arc::new(Shared::default());
        let mut feeder = Feeder { shared: shared.clone(), channels, kbps, next_no: 0 };
        std::thread::spawn(move || {
            step_back();
            let total = (duration * f64::from(RATE)) as u64;
            let ran = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| feeder.run(&mut pcm, &options, total)));
            if let Err(e) = ran.unwrap_or_else(|_| Err(CmdError::new("decode-failed", "the decoder failed"))) {
                feeder.shared.fail(e);
            }
        });
        Ok((Mp3Stream { path: path.to_path_buf(), shared }, source_channels, duration))
    }

    /// The next frames of one part; none when nothing was ready for a moment.
    pub fn read(&self) -> CmdResult<(Mp3Chunk, Vec<u8>)> {
        let mut p = lock(&self.shared.progress);
        if p.ready.is_empty() && !p.ended && p.error.is_none() && !p.closed {
            p = self.shared.changed.wait_timeout_while(p, READ_WAIT, |p| p.ready.is_empty() && !p.ended && p.error.is_none() && !p.closed).unwrap_or_else(|e| e.into_inner()).0;
        }
        if let Some(e) = &p.error {
            return Err(e.clone());
        }
        if p.closed {
            return Err(CmdError::new("closed", "converting stopped"));
        }
        let mut chunk = Mp3Chunk { part: p.ready.front().map_or(0, |x| x.part), samples: None, encoded: p.encoded, ended: false };
        let mut bytes = Vec::new();
        while bytes.len() < READ_BYTES && chunk.samples.is_none() && p.ready.front().is_some_and(|x| x.part == chunk.part) {
            if let Some(x) = p.ready.pop_front() {
                bytes.extend_from_slice(&x.bytes);
                chunk.samples = x.samples;
            }
        }
        p.waiting -= bytes.len();
        chunk.ended = p.ended && p.ready.is_empty();
        self.shared.changed.notify_all();
        Ok((chunk, bytes))
    }
}

impl Drop for Mp3Stream {
    fn drop(&mut self) {
        let mut p = lock(&self.shared.progress);
        p.closed = true;
        p.stretches.clear();
        p.ready.clear();
        self.shared.changed.notify_all();
    }
}

/* ------------------------------------------------------------ commands */

pub struct Mp3State {
    next: AtomicU32,
    open: Mutex<HashMap<u32, Arc<Mp3Stream>>>,
}

impl Default for Mp3State {
    fn default() -> Self {
        Mp3State { next: AtomicU32::new(crate::util::first_handle()), open: Mutex::default() }
    }
}

impl Mp3State {
    /// Lets go of the files below `root` (before ejecting a card).
    pub fn close_under(&self, root: &Path) {
        let root = std::fs::canonicalize(root).unwrap_or_else(|_| root.to_path_buf());
        lock(&self.open).retain(|_, s| !s.path.starts_with(&root));
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Mp3Opened {
    pub handle: u32,
    pub channels: usize,
    pub duration_sec: f64,
}

/// Starts converting a file; its frames come with `audio_mp3_read`.
#[tauri::command]
pub async fn audio_mp3_open(state: State<'_, SharedState>, path: String, options: Mp3Options) -> CmdResult<Mp3Opened> {
    let st = state.inner().clone();
    blocking(move || {
        let p = st.access.check(&path, Access::Read)?;
        let (stream, channels, duration_sec) = Mp3Stream::open(&p, options)?;
        let handle = st.mp3.next.fetch_add(1, Ordering::Relaxed);
        lock(&st.mp3.open).insert(handle, Arc::new(stream));
        Ok(Mp3Opened { handle, channels, duration_sec })
    })
    .await
}

/// A TSB1 frame: JSON `Mp3Chunk` + MP3 frames (maybe none, see `encoded`).
#[tauri::command]
pub async fn audio_mp3_read(state: State<'_, SharedState>, handle: u32) -> CmdResult<Response> {
    let st = state.inner().clone();
    blocking(move || {
        let stream = lock(&st.mp3.open).get(&handle).cloned().ok_or_else(|| CmdError::new("closed", format!("mp3 handle {handle} is not open")))?;
        let (chunk, bytes) = stream.read()?;
        Ok(Response::new(frame(&chunk, &bytes)))
    })
    .await
}

#[tauri::command]
pub async fn audio_mp3_close(state: State<'_, SharedState>, handle: u32) -> CmdResult<()> {
    let st = state.inner().clone();
    blocking(move || {
        let removed = lock(&st.mp3.open).remove(&handle);
        drop(removed);
        Ok(())
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Something like music: beats, a chord that changes, noise. Interleaved stereo.
    fn music(seconds: usize) -> Vec<f32> {
        let mut seed = 7u32;
        let mut out = Vec::with_capacity(seconds * RATE as usize * 2);
        for i in 0..seconds * RATE as usize {
            let t = i as f64 / f64::from(RATE);
            seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            let noise = f64::from(seed) / 4_294_967_296.0 - 0.5;
            let beat = (-(t % 0.5) * 18.0).exp();
            let root = [220.0, 261.6, 196.0, 174.6][(t / 2.0) as usize % 4];
            let tau = std::f64::consts::TAU;
            let chord: f64 = (1..9).map(|k| (tau * root * f64::from(k) * t).sin() / f64::from(k)).sum();
            let l = 0.25 * chord + 0.5 * beat * (tau * 55.0 * t).sin() + 0.3 * beat * noise + 0.02 * noise;
            let r = 0.2 * chord + 0.5 * beat * (tau * 55.0 * t).sin() - 0.25 * beat * noise + 0.02 * noise;
            out.push(l as f32);
            out.push(r as f32);
        }
        out
    }

    fn wav(name: &str, samples: &[f32], rate: u32) -> PathBuf {
        let path = std::env::temp_dir().join(format!("dudelino-mp3-{}-{name}.wav", std::process::id()));
        let data = crate::audio::f32_le_bytes(samples);
        let mut b = Vec::from(*b"RIFF");
        b.extend((36 + data.len() as u32).to_le_bytes());
        b.extend(b"WAVEfmt ");
        b.extend(16u32.to_le_bytes());
        b.extend(3u16.to_le_bytes());
        b.extend(2u16.to_le_bytes());
        b.extend(rate.to_le_bytes());
        b.extend((rate * 8).to_le_bytes());
        b.extend(8u16.to_le_bytes());
        b.extend(32u16.to_le_bytes());
        b.extend(b"data");
        b.extend((data.len() as u32).to_le_bytes());
        b.extend(data);
        std::fs::write(&path, b).unwrap();
        path
    }

    fn options(cuts: &[u64], mono: bool, gain_db: f64) -> Mp3Options {
        Mp3Options { cuts: cuts.to_vec(), mono_kbps: 64, stereo_kbps: 128, mono, gain_db }
    }

    /// Every part's frames and length.
    fn convert(path: &Path, o: Mp3Options) -> Vec<(Vec<u8>, u64)> {
        let (s, _, _) = Mp3Stream::open(path, o).unwrap();
        let mut out: Vec<(Vec<u8>, u64)> = Vec::new();
        loop {
            let (c, bytes) = s.read().unwrap();
            if !bytes.is_empty() || c.samples.is_some() {
                out.resize(out.len().max(c.part + 1), (Vec::new(), 0));
                out[c.part].0.extend(bytes);
                out[c.part].1 = c.samples.unwrap_or(0);
            }
            if c.ended {
                return out;
            }
        }
    }

    fn frames_of(mut b: &[u8]) -> Vec<&[u8]> {
        let mut out = Vec::new();
        while !b.is_empty() {
            let (f, rest) = b.split_at(frame_len(b).unwrap());
            out.push(f);
            b = rest;
        }
        out
    }

    fn one_piece(samples: &[f32], channels: usize, kbps: u32, gain: f32) -> Vec<u8> {
        let mut enc = StretchEncoder::new(channels, kbps).unwrap();
        let mut out = Vec::new();
        for c in samples.chunks(2 * BLOCK) {
            enc.push(&mix(c, 2, channels, gain), &mut out).unwrap();
        }
        enc.finish(&mut out).unwrap();
        out
    }

    /// The sound of MP3 frames, interleaved, without the delay of encoder and decoder.
    fn decoded(name: &str, mp3: &[u8]) -> (Vec<f32>, usize) {
        let path = std::env::temp_dir().join(format!("dudelino-mp3-{}-{name}.mp3", std::process::id()));
        std::fs::write(&path, mp3).unwrap();
        let mut pcm = PcmStream::open(&path, None).unwrap();
        let mut out = Vec::new();
        loop {
            let b = pcm.read(1 << 16).unwrap();
            if b.is_empty() {
                break;
            }
            out.extend(b);
        }
        std::fs::remove_file(path).unwrap();
        (out.split_off(1105 * pcm.channels()), pcm.channels())
    }

    #[test]
    fn stretches_sound_like_one_encoder() {
        let samples = music(60);
        let path = wav("strecken", &samples, RATE);
        for (name, mono, gain_db) in [("stereo", false, 0.0), ("mono", true, -6.0)] {
            let gain = 10f64.powf(gain_db / 20.0) as f32;
            let parts = convert(&path, options(&[], mono, gain_db));
            assert_eq!(parts.len(), 1);
            assert_eq!(parts[0].1, 60 * 44100);
            let whole = one_piece(&samples, if mono { 1 } else { 2 }, if mono { 64 } else { 128 }, gain);
            let (a, b) = (frames_of(&parts[0].0), frames_of(&whole));
            assert_eq!(a.iter().map(|f| f.len()).collect::<Vec<_>>(), b.iter().map(|f| f.len()).collect::<Vec<_>>());
            // What the encoder adds to the sound, every fifth of a second: at the seams no more than elsewhere.
            let (x, channels) = decoded(name, &parts[0].0);
            let (y, _) = decoded(name, &whole);
            assert_eq!(x.len(), y.len());
            let original = mix(&samples, 2, channels, gain);
            let noise = |z: &[f32], from: usize| (from..from + 8820).map(|i| (0..channels).map(|c| f64::from(z[i * channels + c] - original[c][i]).powi(2)).sum::<f64>()).sum::<f64>();
            for from in (0..59 * 44100).step_by(8820) {
                let (n, m) = (noise(&x, from), noise(&y, from));
                assert!(n < m * 2.0 + 1e-3, "{name}: noise {n} instead of {m} at {} s", from / 44100);
            }
        }
        std::fs::remove_file(path).unwrap();
    }

    #[test]
    fn cuts_make_files_of_exact_length() {
        let samples = music(50);
        let path = wav("teile", &samples, RATE);
        let parts = convert(&path, options(&[44100, 1_300_001], false, 0.0));
        assert_eq!(parts.iter().map(|p| p.1).collect::<Vec<_>>(), [44100, 1_255_901, 905_000 - 1]);
        for (bytes, n) in &parts {
            let frames = frames_of(bytes).len() as u64 * FRAME as u64;
            assert!(frames >= n + 576 && frames < n + 576 + 4096);
            // The first frame of a file has nothing before it to lean on.
            assert_eq!(side_of(frames_of(bytes)[0]).reservoir, 0);
        }
        // Cuts past the end give no files.
        assert_eq!(convert(&path, options(&[44100, 9_000_000], true, 0.0)).len(), 2);
        std::fs::remove_file(path).unwrap();
    }

    #[test]
    fn stops_when_it_is_closed() {
        let path = wav("zu", &music(60), 48000);
        let (s, channels, sec) = Mp3Stream::open(&path, options(&[], false, 0.0)).unwrap();
        assert_eq!((channels, sec.round()), (2, 55.0));
        let shared = s.shared.clone();
        s.read().unwrap();
        drop(s);
        // Every thread lets go of what they share.
        for _ in 0..200 {
            if Arc::strong_count(&shared) == 1 {
                break;
            }
            std::thread::sleep(Duration::from_millis(50));
        }
        assert_eq!(Arc::strong_count(&shared), 1);
        std::fs::remove_file(path).unwrap();
    }

    #[test]
    fn limiter_keeps_length_and_ceiling_and_leaves_quiet_sound_alone() {
        let quiet: Vec<Vec<f32>> = vec![(0..30_000).map(|i| (i as f32 * 0.05).sin() * 0.3).collect()];
        let mut l = Limiter::new(1);
        let d = l.delay();
        let mut out = l.process(&quiet)[0].clone();
        out.extend(&l.process(&[vec![0.0; d]])[0]);
        assert_eq!(out[d..], quiet[0]);
        let loud: Vec<Vec<f32>> = vec![quiet[0].iter().enumerate().map(|(i, v)| if i % 9000 > 6000 { v * 6.0 } else { *v }).collect()];
        let mut whole = Limiter::new(1);
        let a = whole.process(&loud)[0].clone();
        let ceiling = 10f32.powf(-1.5 / 20.0) * 1.001;
        assert!(a.iter().all(|v| v.abs() <= ceiling));
        assert!(a.iter().any(|v| v.abs() > ceiling * 0.95));
        // Blocks of any size give the same.
        let mut parts = Limiter::new(1);
        let b: Vec<f32> = loud[0].chunks(777).flat_map(|c| parts.process(&[c.to_vec()])[0].clone()).collect();
        assert_eq!(a, b);
    }
}
