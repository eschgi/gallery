//! Videos' codecs: their names in the details, and their strings in RFC 6381's form, which the WebView is asked whether
//! it plays a file as it is.

use crate::bmff::{AudioTrack, VideoTrack};

/// A picture's codec.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
// Some are only told by Media Foundation, on Windows.
#[cfg_attr(not(windows), allow(dead_code))]
pub(crate) enum VideoCodec {
    H264 {
        /// `profile_idc`: 66 Baseline, 77 Main, 100 High, 110 High 10.
        profile: Option<u8>,
        /// `level_idc`: 40 for 4.0, 51 for 5.1.
        level: Option<u8>,
    },
    Hevc {
        /// Main 10, HDR's profile, rather than Main.
        ten_bits: bool,
    },
    Av1,
    Vp8,
    Vp9,
    /// MPEG-4 Part 2 (Xvid, DivX and most of the cameras before H.264).
    Mpeg4,
    /// Microsoft's MPEG-4 versions 1 to 3, DivX 3's.
    MicrosoftMpeg4,
    Mpeg2,
    Mpeg1,
    MotionJpeg,
    Dv,
    Wmv,
    Vc1,
    H263,
    ProRes,
    Theora,
    /// Its FourCC.
    Other([u8; 4]),
}

/// A sound's codec.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[cfg_attr(not(windows), allow(dead_code))]
pub(crate) enum AudioCodec {
    Aac {
        /// HE-AAC (version 1 or 2), rather than AAC-LC.
        high_efficiency: bool,
    },
    Mp3,
    /// MPEG-1 Layer 1 or 2.
    Mpeg,
    Pcm,
    AdPcm,
    G711,
    DolbyDigital,
    DolbyDigitalPlus,
    Dts,
    Wma,
    Opus,
    Vorbis,
    Flac,
    Alac,
    Amr,
    Other,
}

impl VideoCodec {
    /// Its sample entry's kind in an MP4 or MOV file, and for `mp4v` the stream's object type; `None` for a track
    /// without a sample description.
    pub(crate) fn of_track(track: &VideoTrack) -> Option<VideoCodec> {
        Some(match &track.entry? {
            b"avc1" | b"avc2" | b"avc3" | b"avc4" => VideoCodec::H264 {
                profile: None,
                level: None,
            },
            b"hvc1" | b"hev1" | b"dvh1" | b"dvhe" => VideoCodec::Hevc {
                ten_bits: track.bit_depth.is_some_and(|depth| depth > 8),
            },
            b"av01" => VideoCodec::Av1,
            b"vp08" => VideoCodec::Vp8,
            b"vp09" => VideoCodec::Vp9,
            b"mp4v" => match track.object_type {
                Some(0x60..=0x65) => VideoCodec::Mpeg2,
                Some(0x6A) => VideoCodec::Mpeg1,
                Some(0x6C) => VideoCodec::MotionJpeg,
                _ => VideoCodec::Mpeg4,
            },
            b"jpeg" | b"mjpa" | b"mjpb" | b"mjp2" => VideoCodec::MotionJpeg,
            b"apch" | b"apcn" | b"apcs" | b"apco" | b"ap4h" | b"ap4x" => VideoCodec::ProRes,
            b"dvc " | b"dvcp" | b"dvpp" | b"dv5n" | b"dv5p" | b"dvh2" | b"dvh3" | b"dvh5" | b"dvh6" | b"dvhp"
            | b"dvhq" => VideoCodec::Dv,
            b"s263" | b"h263" | b"H263" => VideoCodec::H263,
            b"m2v1" | b"xdv2" | b"xdv3" | b"xdv5" | b"xdva" | b"xdvb" | b"xdvc" | b"xdvd" | b"xdve" | b"xdvf"
            | b"mx5n" | b"mx5p" => VideoCodec::Mpeg2,
            b"m1v " | b"m1v1" => VideoCodec::Mpeg1,
            other => VideoCodec::Other(*other),
        })
    }

    /// A Video for Windows or Media Foundation FourCC, any case.
    #[cfg_attr(not(windows), allow(dead_code))]
    pub(crate) fn of_four_cc(code: [u8; 4]) -> VideoCodec {
        let upper = code.map(|byte| byte.to_ascii_uppercase());
        match &upper {
            b"H264" | b"AVC1" | b"X264" | b"AVC3" => VideoCodec::H264 {
                profile: None,
                level: None,
            },
            b"HEVC" | b"HVC1" | b"HEV1" | b"H265" | b"HEVS" => VideoCodec::Hevc { ten_bits: false },
            b"AV01" => VideoCodec::Av1,
            b"VP80" => VideoCodec::Vp8,
            b"VP90" => VideoCodec::Vp9,
            b"MP4V" | b"M4S2" | b"XVID" | b"DIVX" | b"DX50" | b"FMP4" | b"MP4S" | b"3IV2" => VideoCodec::Mpeg4,
            b"MP43" | b"MP42" | b"MPG4" | b"DIV3" | b"DIV4" => VideoCodec::MicrosoftMpeg4,
            b"MPG2" | b"MP2V" => VideoCodec::Mpeg2,
            b"MPG1" | b"MP1V" | b"MPEG" => VideoCodec::Mpeg1,
            b"MJPG" | b"JPEG" | b"AVRN" | b"MJPA" | b"DMB1" => VideoCodec::MotionJpeg,
            b"DVSD" | b"DV25" | b"DV50" | b"DVH1" | b"DVSL" | b"DVHD" | b"CDVC" => VideoCodec::Dv,
            b"WMV1" | b"WMV2" | b"WMV3" | b"WMVP" => VideoCodec::Wmv,
            b"WVC1" | b"WVP2" => VideoCodec::Vc1,
            b"H263" | b"S263" | b"M263" => VideoCodec::H263,
            b"APCH" | b"APCN" | b"APCS" | b"APCO" | b"AP4H" | b"AP4X" => VideoCodec::ProRes,
            b"THEO" => VideoCodec::Theora,
            _ => VideoCodec::Other(code),
        }
    }

    /// Its name, as the details show it.
    pub(crate) fn name(&self) -> String {
        let name = match self {
            VideoCodec::H264 { .. } => "H.264",
            VideoCodec::Hevc { .. } => "HEVC",
            VideoCodec::Av1 => "AV1",
            VideoCodec::Vp8 => "VP8",
            VideoCodec::Vp9 => "VP9",
            VideoCodec::Mpeg4 => "MPEG-4 Part 2",
            VideoCodec::MicrosoftMpeg4 => "Microsoft MPEG-4",
            VideoCodec::Mpeg2 => "MPEG-2",
            VideoCodec::Mpeg1 => "MPEG-1",
            VideoCodec::MotionJpeg => "Motion JPEG",
            VideoCodec::Dv => "DV",
            VideoCodec::Wmv => "Windows Media Video",
            VideoCodec::Vc1 => "VC-1",
            VideoCodec::H263 => "H.263",
            VideoCodec::ProRes => "Apple ProRes",
            VideoCodec::Theora => "Theora",
            VideoCodec::Other(code) => return four_cc_text(*code),
        };
        name.to_string()
    }

    /// Its string as RFC 6381 writes it, where the WebView might know it: a profile typical of the codec when the
    /// file's own configuration is not at hand. `None` where no WebView plays it.
    pub(crate) fn codec_string(&self, webm: bool) -> Option<String> {
        let text = match self {
            VideoCodec::H264 { profile, level } => {
                return Some(format!(
                    "avc1.{:02X}00{:02X}",
                    profile.unwrap_or(0x64),
                    level.unwrap_or(0x28)
                ));
            }
            VideoCodec::Hevc { ten_bits: true } => "hvc1.2.4.L153.B0",
            VideoCodec::Hevc { ten_bits: false } => "hvc1.1.6.L120.90",
            VideoCodec::Av1 => "av01.0.08M.08",
            VideoCodec::Vp8 => "vp8",
            VideoCodec::Vp9 if webm => "vp9",
            VideoCodec::Vp9 => "vp09.00.40.08",
            VideoCodec::Theora => "theora",
            _ => return None,
        };
        Some(text.to_string())
    }

    /// The extension from the Microsoft Store that lets Windows decode it, where there is one.
    pub(crate) fn store_extension(&self) -> Option<crate::model::MissingCodec> {
        use crate::model::MissingCodec;
        match self {
            VideoCodec::Hevc { .. } => Some(MissingCodec::Hevc),
            VideoCodec::Av1 => Some(MissingCodec::Av1),
            VideoCodec::Vp9 => Some(MissingCodec::Vp9),
            VideoCodec::Mpeg2 => Some(MissingCodec::Mpeg2),
            _ => None,
        }
    }
}

impl AudioCodec {
    /// Its sample entry's kind in an MP4 or MOV file, with the stream's object types for `mp4a`.
    pub(crate) fn of_track(track: &AudioTrack) -> AudioCodec {
        match &track.entry {
            b"mp4a" => match track.object_type {
                Some(0x69 | 0x6B) => AudioCodec::Mp3,
                Some(0xA5) => AudioCodec::DolbyDigital,
                Some(0xA6) => AudioCodec::DolbyDigitalPlus,
                Some(0xA9 | 0xAC) => AudioCodec::Dts,
                Some(0xDD) => AudioCodec::Vorbis,
                _ => AudioCodec::Aac {
                    high_efficiency: matches!(track.audio_object_type, Some(5 | 29)),
                },
            },
            b".mp3" | b"mp3 " | b"ms\0U" => AudioCodec::Mp3,
            b"ac-3" | b"sac3" => AudioCodec::DolbyDigital,
            b"ec-3" => AudioCodec::DolbyDigitalPlus,
            b"dtsc" | b"dtsh" | b"dtsl" | b"dtse" => AudioCodec::Dts,
            b"Opus" => AudioCodec::Opus,
            b"fLaC" => AudioCodec::Flac,
            b"alac" => AudioCodec::Alac,
            b"samr" | b"sawb" => AudioCodec::Amr,
            b"lpcm" | b"sowt" | b"twos" | b"in24" | b"in32" | b"fl32" | b"fl64" | b"raw " | b"NONE" | b"ipcm"
            | b"fpcm" => AudioCodec::Pcm,
            b"ima4" | b"ms\0\x11" | b"ms\0\x02" => AudioCodec::AdPcm,
            b"ulaw" | b"alaw" => AudioCodec::G711,
            _ => AudioCodec::Other,
        }
    }

    /// A `WAVEFORMATEX` format tag, as AVI, WMV and Media Foundation's audio subtypes carry it.
    #[cfg_attr(not(windows), allow(dead_code))]
    pub(crate) fn of_wave_format(tag: u16) -> AudioCodec {
        match tag {
            0x0001 | 0x0003 | 0xFFFE => AudioCodec::Pcm,
            0x0002 | 0x0011 | 0x0036 => AudioCodec::AdPcm,
            0x0006 | 0x0007 => AudioCodec::G711,
            0x0050 => AudioCodec::Mpeg,
            0x0055 => AudioCodec::Mp3,
            0x00FF | 0x1600 | 0x1602 | 0x1610 => AudioCodec::Aac { high_efficiency: false },
            0x0160..=0x0163 => AudioCodec::Wma,
            0x2000 => AudioCodec::DolbyDigital,
            0x2001 => AudioCodec::Dts,
            0x704F => AudioCodec::Opus,
            0xF1AC => AudioCodec::Flac,
            0x6C61 => AudioCodec::Alac,
            0x7361 | 0x7362 => AudioCodec::Amr,
            _ => AudioCodec::Other,
        }
    }

    pub(crate) fn name(&self) -> Option<&'static str> {
        Some(match self {
            AudioCodec::Aac { high_efficiency: true } => "HE-AAC",
            AudioCodec::Aac { .. } => "AAC",
            AudioCodec::Mp3 => "MP3",
            AudioCodec::Mpeg => "MPEG audio",
            AudioCodec::Pcm => "PCM",
            AudioCodec::AdPcm => "ADPCM",
            AudioCodec::G711 => "G.711",
            AudioCodec::DolbyDigital => "Dolby Digital",
            AudioCodec::DolbyDigitalPlus => "Dolby Digital Plus",
            AudioCodec::Dts => "DTS",
            AudioCodec::Wma => "Windows Media Audio",
            AudioCodec::Opus => "Opus",
            AudioCodec::Vorbis => "Vorbis",
            AudioCodec::Flac => "FLAC",
            AudioCodec::Alac => "Apple Lossless",
            AudioCodec::Amr => "AMR",
            AudioCodec::Other => return None,
        })
    }

    /// Its string as RFC 6381 writes it, where a WebView might play it; `None` where none does, or none is written
    /// (PCM): the WebView is then asked about the picture alone.
    pub(crate) fn codec_string(&self, webm: bool) -> Option<&'static str> {
        Some(match self {
            AudioCodec::Aac { high_efficiency: true } => "mp4a.40.5",
            AudioCodec::Aac { .. } => "mp4a.40.2",
            AudioCodec::Mp3 if webm => return None,
            AudioCodec::Mp3 => "mp4a.6B",
            AudioCodec::DolbyDigital => "ac-3",
            AudioCodec::DolbyDigitalPlus => "ec-3",
            AudioCodec::Opus => "opus",
            AudioCodec::Vorbis => "vorbis",
            AudioCodec::Flac => "flac",
            AudioCodec::Alac => "alac",
            _ => return None,
        })
    }
}

/// A FourCC as text, its padding and anything unprintable left out.
pub(crate) fn four_cc_text(code: [u8; 4]) -> String {
    code.iter()
        .filter(|byte| byte.is_ascii_graphic())
        .map(|byte| char::from(*byte))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_codecs_by_their_four_cc_in_any_case() {
        assert_eq!(VideoCodec::of_four_cc(*b"MJPG").name(), "Motion JPEG");
        assert_eq!(VideoCodec::of_four_cc(*b"xvid"), VideoCodec::Mpeg4);
        assert_eq!(VideoCodec::of_four_cc(*b"dvsd"), VideoCodec::Dv);
        assert_eq!(VideoCodec::of_four_cc(*b"WVC1").name(), "VC-1");
        assert_eq!(VideoCodec::of_four_cc(*b"ZZ9\0").name(), "ZZ9");
        assert_eq!(AudioCodec::of_wave_format(0x0001).name(), Some("PCM"));
        assert_eq!(AudioCodec::of_wave_format(0x2000).name(), Some("Dolby Digital"));
        assert_eq!(AudioCodec::of_wave_format(0x1234).name(), None);
    }

    #[test]
    fn writes_codec_strings_the_webview_knows() {
        let h264 = VideoCodec::H264 {
            profile: Some(77),
            level: Some(31),
        };
        assert_eq!(h264.codec_string(false).as_deref(), Some("avc1.4D001F"));
        assert_eq!(
            VideoCodec::Hevc { ten_bits: true }.codec_string(false).as_deref(),
            Some("hvc1.2.4.L153.B0")
        );
        assert_eq!(VideoCodec::Vp9.codec_string(true).as_deref(), Some("vp9"));
        assert_eq!(VideoCodec::MotionJpeg.codec_string(false), None);
        assert_eq!(AudioCodec::Mp3.codec_string(false), Some("mp4a.6B"));
        assert_eq!(AudioCodec::Pcm.codec_string(false), None);
        assert_eq!(
            VideoCodec::Hevc { ten_bits: false }.store_extension(),
            Some(crate::model::MissingCodec::Hevc)
        );
        assert_eq!(VideoCodec::MotionJpeg.store_extension(), None);
    }
}
