//! Videos: their facts for the viewer, whether the WebView may play one as it is, and a copy converted with the
//! system's codecs for one it does not play (`docs/architecture.md`, *Videos*).
//!
//! The core knows what a file holds; only the WebView knows what it plays (HEVC, for one, only where the graphics card
//! decodes it). So the core gives the file's type with its codecs, which the UI asks the WebView about, and whether the
//! system can decode the picture: then Gallery converts the video once, into a copy the WebView plays, kept in the data
//! folder. The file itself is only read.

mod cache;
mod codecs;
mod preparation;

use std::fs::File;
use std::io::BufReader;
use std::path::Path;

pub(crate) use cache::VideoCache;
pub(crate) use codecs::{AudioCodec, VideoCodec};
pub(crate) use preparation::{Preparations, Tell};

use crate::bmff::{self, Tracks};
use crate::files;
use crate::model::{MissingCodec, VideoInfo};

/// What the system's media framework reads of a video: Media Foundation on Windows.
#[derive(Debug, Clone, Default, PartialEq)]
pub(crate) struct SystemVideo {
    pub duration_ms: Option<u64>,
    /// As displayed, its rotation applied.
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub frame_rate: Option<f64>,
    pub video: Option<VideoCodec>,
    pub hdr: bool,
    pub audio: Option<AudioCodec>,
    pub audio_channels: Option<u32>,
    pub audio_sample_rate: Option<u32>,
    /// Whether the system has a decoder for the picture.
    pub video_decodable: bool,
    /// Whether it has one for the sound.
    pub audio_decodable: bool,
}

/// What the system's media framework made of a video.
#[derive(Debug, Clone, PartialEq)]
// Only Windows reads videos so far.
#[cfg_attr(not(windows), allow(dead_code))]
pub(crate) enum SystemProbe {
    /// There is none: on macOS and Linux for now, or on a Windows without its media features (`missing_features`).
    Unavailable {
        missing_features: bool,
    },
    /// It cannot read the file: a container it has no reader for, or a damaged file.
    Unreadable,
    Read(SystemVideo),
}

/// A video's facts, and what the viewer needs to play it: its tracks' formats from its boxes where it is an MP4 or MOV
/// file, and what the system reads of it and can decode.
pub(crate) fn info(path: &Path, format: &str, size_bytes: u64) -> VideoInfo {
    let tracks = if files::is_iso_video(format) {
        File::open(path)
            .ok()
            .and_then(|file| bmff::read_tracks(&mut BufReader::new(file)).ok().flatten())
    } else {
        None
    };
    let system = crate::platform::probe_video(path);
    build(format, size_bytes, tracks.as_ref(), &system)
}

/// The WebView's type for a container it may read: MP4 and QuickTime files as one, as ISO media files; WebM; and
/// Matroska, which WebView2 plays through its demuxer without saying so.
fn container_type(format: &str) -> Option<&'static str> {
    match format {
        "MP4" | "MOV" | "M4V" | "3GP" => Some("video/mp4"),
        "WebM" => Some("video/webm"),
        "MKV" => Some("video/x-matroska"),
        _ => None,
    }
}

fn build(format: &str, size_bytes: u64, tracks: Option<&Tracks>, system: &SystemProbe) -> VideoInfo {
    let read = match system {
        SystemProbe::Read(video) => Some(video),
        _ => None,
    };
    let video_track = tracks.and_then(|tracks| tracks.video.as_ref());
    let audio_track = tracks.and_then(|tracks| tracks.audio.as_ref());
    let video_codec = video_track
        .and_then(VideoCodec::of_track)
        .or_else(|| read.and_then(|read| read.video));
    let audio_codec = audio_track
        .map(AudioCodec::of_track)
        .or_else(|| read.and_then(|read| read.audio));
    let duration_ms = tracks
        .and_then(|tracks| tracks.duration_ms)
        .map(u64::from)
        .or_else(|| read.and_then(|read| read.duration_ms));

    let container = container_type(format);
    let webm = container == Some("video/webm");
    let mime_type = container.map(|container| {
        // A picture whose string no WebView knows is named by its FourCC all the same: left out, the WebView would
        // answer for the sound alone.
        let picture = video_track
            .and_then(|track| track.codec_string.clone())
            .or_else(|| video_codec.and_then(|codec| codec.codec_string(webm)))
            .or_else(|| {
                video_track
                    .and_then(|track| track.entry)
                    .map(|entry| codecs::four_cc_text(entry).to_ascii_lowercase())
            })
            .or_else(|| video_codec.map(|codec| codec.name().to_ascii_lowercase().replace(' ', "-")));
        let sound = audio_codec.and_then(|codec| match codec {
            AudioCodec::Pcm => None,
            AudioCodec::Other => audio_track.map(|track| codecs::four_cc_text(track.entry).to_ascii_lowercase()),
            known => known
                .codec_string(webm)
                .map(str::to_string)
                .or_else(|| known.name().map(str::to_ascii_lowercase)),
        });
        let codecs: Vec<String> = picture.into_iter().chain(sound).collect();
        if codecs.is_empty() {
            container.to_string()
        } else {
            format!("{container}; codecs=\"{}\"", codecs.join(", "))
        }
    });

    let (convertible, audio_convertible, missing) = match system {
        SystemProbe::Read(read) => (
            read.video_decodable,
            read.audio_decodable || audio_codec.is_none(),
            if read.video_decodable {
                None
            } else {
                video_codec.and_then(|codec| codec.store_extension())
            },
        ),
        SystemProbe::Unavailable { missing_features: true } => (false, false, Some(MissingCodec::MediaFeaturePack)),
        _ => (false, false, None),
    };

    VideoInfo {
        duration_ms,
        width: video_track
            .and_then(|track| track.width)
            .or_else(|| read.and_then(|read| read.width)),
        height: video_track
            .and_then(|track| track.height)
            .or_else(|| read.and_then(|read| read.height)),
        frame_rate: video_track
            .and_then(|track| track.frame_rate)
            .or_else(|| read.and_then(|read| read.frame_rate)),
        video_codec: video_codec.map(|codec| codec.name()),
        hdr: video_track.is_some_and(|track| track.hdr) || read.is_some_and(|read| read.hdr),
        bit_rate: duration_ms
            .filter(|duration| *duration > 0)
            .map(|duration| size_bytes.saturating_mul(8000) / duration),
        audio_codec: audio_codec.and_then(|codec| codec.name()).map(str::to_string),
        audio_channels: audio_track
            .and_then(|track| track.channels)
            .map(u32::from)
            .or_else(|| read.and_then(|read| read.audio_channels)),
        audio_sample_rate: audio_track
            .and_then(|track| track.sample_rate)
            .or_else(|| read.and_then(|read| read.audio_sample_rate)),
        mime_type,
        convertible,
        audio_convertible,
        missing,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::bmff::{AudioTrack, VideoTrack};

    fn iphone_hevc() -> Tracks {
        Tracks {
            duration_ms: Some(42_000),
            video: Some(VideoTrack {
                entry: Some(*b"hvc1"),
                width: Some(2160),
                height: Some(3840),
                frame_rate: Some(59.94),
                codec_string: Some("hvc1.2.4.L153.B0".into()),
                bit_depth: Some(10),
                hdr: true,
                ..VideoTrack::default()
            }),
            audio: Some(AudioTrack {
                entry: *b"mp4a",
                object_type: Some(0x40),
                audio_object_type: Some(2),
                channels: Some(2),
                sample_rate: Some(48_000),
            }),
        }
    }

    #[test]
    fn an_hevc_video_on_a_pc_without_its_decoder() {
        let system = SystemProbe::Read(SystemVideo {
            video_decodable: false,
            audio_decodable: true,
            ..SystemVideo::default()
        });
        let info = build("MOV", 147_000_000, Some(&iphone_hevc()), &system);
        assert_eq!(
            info.mime_type.as_deref(),
            Some("video/mp4; codecs=\"hvc1.2.4.L153.B0, mp4a.40.2\"")
        );
        assert_eq!(info.video_codec.as_deref(), Some("HEVC"));
        assert_eq!(info.audio_codec.as_deref(), Some("AAC"));
        assert_eq!(
            (info.width, info.height, info.frame_rate),
            (Some(2160), Some(3840), Some(59.94))
        );
        assert!(info.hdr);
        assert_eq!(info.bit_rate, Some(28_000_000));
        assert!(!info.convertible);
        assert_eq!(info.missing, Some(MissingCodec::Hevc));
    }

    #[test]
    fn an_old_cameras_avi_windows_converts() {
        let system = SystemProbe::Read(SystemVideo {
            duration_ms: Some(77_000),
            width: Some(640),
            height: Some(480),
            frame_rate: Some(30.0),
            video: Some(VideoCodec::MotionJpeg),
            audio: Some(AudioCodec::Pcm),
            audio_channels: Some(1),
            audio_sample_rate: Some(11_025),
            video_decodable: true,
            audio_decodable: true,
            ..SystemVideo::default()
        });
        let info = build("AVI", 154_000_000, None, &system);
        assert_eq!(info.mime_type, None);
        assert_eq!(info.video_codec.as_deref(), Some("Motion JPEG"));
        assert_eq!(info.audio_codec.as_deref(), Some("PCM"));
        assert_eq!((info.audio_channels, info.audio_sample_rate), (Some(1), Some(11_025)));
        assert!(info.convertible && info.audio_convertible);
        assert_eq!(info.missing, None);
    }

    #[test]
    fn a_quicktime_motion_jpeg_is_named_by_its_four_cc_for_the_webview() {
        let tracks = Tracks {
            duration_ms: Some(5_000),
            video: Some(VideoTrack {
                entry: Some(*b"jpeg"),
                ..VideoTrack::default()
            }),
            audio: Some(AudioTrack {
                entry: *b"sowt",
                ..AudioTrack::default()
            }),
        };
        let info = build(
            "MOV",
            10_000_000,
            Some(&tracks),
            &SystemProbe::Unavailable {
                missing_features: false,
            },
        );
        // The WebView answers that it does not play `jpeg`; the PCM sound is not asked about.
        assert_eq!(info.mime_type.as_deref(), Some("video/mp4; codecs=\"jpeg\""));
        assert_eq!(info.audio_codec.as_deref(), Some("PCM"));
        assert!(!info.convertible);
        assert_eq!(info.missing, None);
    }

    #[test]
    fn a_windows_without_its_media_features_says_so() {
        let info = build(
            "MP4",
            1_000_000,
            Some(&iphone_hevc()),
            &SystemProbe::Unavailable { missing_features: true },
        );
        assert!(!info.convertible);
        assert_eq!(info.missing, Some(MissingCodec::MediaFeaturePack));
    }

    #[test]
    fn a_webm_and_a_matroska_file_by_what_the_system_read() {
        let read = |video, audio| {
            SystemProbe::Read(SystemVideo {
                video: Some(video),
                audio: Some(audio),
                video_decodable: true,
                audio_decodable: true,
                ..SystemVideo::default()
            })
        };
        let webm = build("WebM", 1, None, &read(VideoCodec::Vp9, AudioCodec::Opus));
        assert_eq!(webm.mime_type.as_deref(), Some("video/webm; codecs=\"vp9, opus\""));
        let h264 = VideoCodec::H264 {
            profile: Some(100),
            level: Some(41),
        };
        let mkv = build("MKV", 1, None, &read(h264, AudioCodec::DolbyDigital));
        assert_eq!(
            mkv.mime_type.as_deref(),
            Some("video/x-matroska; codecs=\"avc1.640029, ac-3\"")
        );
        // Without a duration, no bit rate.
        assert_eq!(mkv.bit_rate, None);
    }
}
