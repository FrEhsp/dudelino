//! Opus for symphonia, which reads the containers (Ogg, WebM) but has no
//! decoder for it: voice messages from the phone are Opus. Decoding is the
//! crate ropus', in plain Rust, so it builds for Windows and Android
//! like the rest.

use ropus::OpusMSDecoder;
use std::sync::LazyLock;
use symphonia::core::audio::{AsAudioBufferRef, AudioBuffer, AudioBufferRef, Channels, Signal, SignalSpec};
use symphonia::core::codecs::{CodecDescriptor, CodecParameters, CodecRegistry, Decoder, DecoderOptions, FinalizeResult, CODEC_TYPE_OPUS};
use symphonia::core::errors::{decode_error, unsupported_error, Result};
use symphonia::core::formats::Packet;

/// Opus always decodes at 48 kHz here.
const RATE: i32 = 48_000;
/// The longest packet is 120 ms.
const MAX_FRAMES: usize = 5760;

/// symphonia's decoders and this one.
pub fn codecs() -> &'static CodecRegistry {
    static ALL: LazyLock<CodecRegistry> = LazyLock::new(|| {
        let mut r = CodecRegistry::new();
        symphonia::default::register_enabled_codecs(&mut r);
        r.register_all::<OpusDecoder>();
        r
    });
    &ALL
}

/// The start of an "OpusHead" (Ogg's first packet, WebM's CodecPrivate).
struct Head {
    channels: usize,
    pre_skip: usize,
    gain: f32,
    streams: i32,
    coupled: i32,
    mapping: Vec<u8>,
}

fn parse_head(b: &[u8]) -> Option<Head> {
    if b.len() < 19 || !b.starts_with(b"OpusHead") {
        return None;
    }
    let channels = usize::from(b[9]);
    // MP4 has the same fields with the high byte first; its version is 0, Ogg's and WebM's 1.
    let word = |at: usize| if b[8] == 0 { u16::from_be_bytes([b[at], b[at + 1]]) } else { u16::from_le_bytes([b[at], b[at + 1]]) };
    let gain_db = f32::from(word(16) as i16) / 256.0;
    let (streams, coupled, mapping) = match b[18] {
        0 if channels == 1 || channels == 2 => (1, channels as i32 - 1, (0..channels as u8).collect()),
        1 if (1..=8).contains(&channels) && b.len() >= 21 + channels => (i32::from(b[19]), i32::from(b[20]), b[21..21 + channels].to_vec()),
        _ => return None,
    };
    Some(Head { channels, pre_skip: usize::from(word(10)), gain: 10f32.powf(gain_db / 20.0), streams, coupled, mapping })
}

/// The samples an encoder puts in front, to be left out.
pub fn pre_skip(params: &CodecParameters) -> i64 {
    if params.codec != CODEC_TYPE_OPUS {
        return 0;
    }
    params.extra_data.as_deref().and_then(parse_head).map_or(0, |h| h.pre_skip as i64)
}

/// The channels in the order an Opus packet has them (that of Vorbis).
fn order(channels: usize) -> &'static [Channels] {
    const FL: Channels = Channels::FRONT_LEFT;
    const FR: Channels = Channels::FRONT_RIGHT;
    const FC: Channels = Channels::FRONT_CENTRE;
    const RL: Channels = Channels::REAR_LEFT;
    const RR: Channels = Channels::REAR_RIGHT;
    const RC: Channels = Channels::REAR_CENTRE;
    const SL: Channels = Channels::SIDE_LEFT;
    const SR: Channels = Channels::SIDE_RIGHT;
    const LFE: Channels = Channels::LFE1;
    match channels {
        1 => &[FL],
        2 => &[FL, FR],
        3 => &[FL, FC, FR],
        4 => &[FL, FR, RL, RR],
        5 => &[FL, FC, FR, RL, RR],
        6 => &[FL, FC, FR, RL, RR, LFE],
        7 => &[FL, FC, FR, SL, SR, RC, LFE],
        _ => &[FL, FC, FR, SL, SR, RL, RR, LFE],
    }
}

pub struct OpusDecoder {
    params: CodecParameters,
    head: Head,
    decoder: OpusMSDecoder,
    /// For each channel of a packet its place in `buf`.
    plane: Vec<usize>,
    pcm: Vec<i16>,
    buf: AudioBuffer<f32>,
    /// Samples still to leave out at the start.
    skip: usize,
}

impl Decoder for OpusDecoder {
    fn try_new(params: &CodecParameters, _: &DecoderOptions) -> Result<Self> {
        if params.codec != CODEC_TYPE_OPUS {
            return unsupported_error("opus: another codec");
        }
        let Some(head) = params.extra_data.as_deref().and_then(parse_head) else { return unsupported_error("opus: no or unknown header") };
        let Ok(decoder) = OpusMSDecoder::new(RATE, head.channels as i32, head.streams, head.coupled, &head.mapping) else {
            return unsupported_error("opus: unknown channel layout");
        };
        let flags = order(head.channels);
        let layout = flags.iter().fold(Channels::empty(), |a, &c| a | c);
        // symphonia keeps the channels in the order of their bits.
        let plane = flags.iter().map(|c| (layout.bits() & (c.bits() - 1)).count_ones() as usize).collect();
        let pcm = vec![0; MAX_FRAMES * head.channels];
        let buf = AudioBuffer::new(MAX_FRAMES as u64, SignalSpec::new(RATE as u32, layout));
        Ok(OpusDecoder { params: params.clone(), head, decoder, plane, pcm, buf, skip: 0 })
    }

    fn supported_codecs() -> &'static [CodecDescriptor] {
        &[symphonia::core::support_codec!(CODEC_TYPE_OPUS, "opus", "Opus")]
    }

    fn reset(&mut self) {
        self.decoder.reset();
        self.skip = 0;
    }

    fn codec_params(&self) -> &CodecParameters {
        &self.params
    }

    fn decode(&mut self, packet: &Packet) -> Result<AudioBufferRef<'_>> {
        self.buf.clear();
        if packet.ts() == 0 {
            self.skip = self.head.pre_skip;
        }
        // An empty packet would be taken for a lost one and filled in.
        if packet.data.is_empty() {
            return decode_error("opus: empty packet");
        }
        let Ok(frames) = self.decoder.decode(Some(&packet.data), packet.data.len() as i32, &mut self.pcm, MAX_FRAMES as i32, false) else {
            return decode_error("opus: damaged packet");
        };
        let frames = frames as usize;
        let channels = self.head.channels;
        let from = self.skip.min(frames);
        self.skip -= from;
        self.buf.render_reserved(Some(frames - from));
        for (c, &plane) in self.plane.iter().enumerate() {
            let out = self.buf.chan_mut(plane);
            for (o, f) in out.iter_mut().zip(self.pcm[..frames * channels].chunks_exact(channels).skip(from)) {
                *o = f32::from(f[c]) / 32768.0 * self.head.gain;
            }
        }
        self.buf.trim(0, packet.trim_end() as usize);
        Ok(self.buf.as_audio_buffer_ref())
    }

    fn finalize(&mut self) -> FinalizeResult {
        FinalizeResult::default()
    }

    fn last_decoded(&self) -> AudioBufferRef<'_> {
        self.buf.as_audio_buffer_ref()
    }
}
