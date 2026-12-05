//! Windows' Media Foundation, for the videos the WebView does not play as they are: what a video holds and whether
//! Windows decodes it (`probe`), and a copy of it in H.264 and AAC in an MP4 file, which the WebView plays (`convert`),
//! made with Windows' own codecs, those the Microsoft Store's extensions add among them. Shoebox ships no codec.
//!
//! The DLLs are loaded when first needed rather than linked: a Windows N without its Media Feature Pack has none, and
//! Shoebox starts there all the same and says what Windows lacks.

use std::ffi::c_void;
use std::io;
use std::os::windows::ffi::OsStrExt;
use std::path::Path;
use std::ptr::null_mut;
use std::sync::OnceLock;
use std::sync::atomic::{AtomicBool, Ordering};

use windows::Win32::Foundation::HMODULE;
use windows::Win32::Media::MediaFoundation::{
    IMFAttributes, IMFMediaBuffer, IMFMediaType, IMFSample, IMFSinkWriter, IMFSourceReader, MF_E_INVALIDMEDIATYPE,
    MF_E_TOPO_CODEC_NOT_FOUND, MF_E_UNSUPPORTED_BYTESTREAM_TYPE, MF_MT_AUDIO_AVG_BYTES_PER_SECOND,
    MF_MT_AUDIO_BITS_PER_SAMPLE, MF_MT_AUDIO_BLOCK_ALIGNMENT, MF_MT_AUDIO_NUM_CHANNELS, MF_MT_AUDIO_SAMPLES_PER_SECOND,
    MF_MT_AVG_BITRATE, MF_MT_FRAME_RATE, MF_MT_FRAME_SIZE, MF_MT_INTERLACE_MODE, MF_MT_MAJOR_TYPE, MF_MT_MPEG2_LEVEL,
    MF_MT_MPEG2_PROFILE, MF_MT_PIXEL_ASPECT_RATIO, MF_MT_SUBTYPE, MF_MT_TRANSFER_FUNCTION, MF_MT_VIDEO_ROTATION,
    MF_PD_DURATION, MF_READWRITE_ENABLE_HARDWARE_TRANSFORMS, MF_SINK_WRITER_DISABLE_THROTTLING,
    MF_SOURCE_READER_ALL_STREAMS, MF_SOURCE_READER_ANY_STREAM, MF_SOURCE_READER_ENABLE_ADVANCED_VIDEO_PROCESSING,
    MF_SOURCE_READER_MEDIASOURCE, MF_SOURCE_READERF_ENDOFSTREAM, MF_SOURCE_READERF_ERROR, MF_SOURCE_READERF_STREAMTICK,
    MF_TRANSCODE_CONTAINERTYPE, MF_VERSION, MFAudioFormat_AAC, MFAudioFormat_Dolby_AC3, MFAudioFormat_Dolby_DDPlus,
    MFAudioFormat_PCM, MFAudioFormat_Vorbis, MFMediaType_Audio, MFMediaType_Video, MFSTARTUP_LITE,
    MFTranscodeContainerType_MPEG4, MFVideoFormat_H264, MFVideoFormat_MPEG2, MFVideoFormat_NV12,
    MFVideoInterlace_Progressive, MFVideoTransFunc_2084, MFVideoTransFunc_HLG, eAVEncH264VProfile_High,
    eAVEncH265VProfile_Main_420_10,
};
use windows::Win32::System::Com::StructuredStorage::PropVariantClear;
use windows::Win32::System::Com::{COINIT_MULTITHREADED, CoInitializeEx};
use windows::Win32::System::LibraryLoader::{GetProcAddress, LOAD_LIBRARY_SEARCH_SYSTEM32, LoadLibraryExW};
use windows::Win32::System::Variant::VT_UI8;
use windows::core::{GUID, HRESULT, Interface, PCSTR, PCWSTR, s, w};

use crate::video::{AudioCodec, SystemProbe, SystemVideo, VideoCodec};

type Startup = unsafe extern "system" fn(u32, u32) -> HRESULT;
type CreateMediaType = unsafe extern "system" fn(*mut *mut c_void) -> HRESULT;
type CreateAttributes = unsafe extern "system" fn(*mut *mut c_void, u32) -> HRESULT;
type CreateSample = unsafe extern "system" fn(*mut *mut c_void) -> HRESULT;
type CreateMemoryBuffer = unsafe extern "system" fn(u32, *mut *mut c_void) -> HRESULT;
type CreateSourceReader = unsafe extern "system" fn(PCWSTR, *mut c_void, *mut *mut c_void) -> HRESULT;
type CreateSinkWriter = unsafe extern "system" fn(PCWSTR, *mut c_void, *mut c_void, *mut *mut c_void) -> HRESULT;

/// Media Foundation's functions Shoebox calls, from `mfplat.dll` and `mfreadwrite.dll`.
struct Api {
    create_media_type: CreateMediaType,
    create_attributes: CreateAttributes,
    create_sample: CreateSample,
    create_memory_buffer: CreateMemoryBuffer,
    create_source_reader: CreateSourceReader,
    create_sink_writer: CreateSinkWriter,
}

/// Media Foundation, loaded and started once; `None` where Windows has none.
fn api() -> Option<&'static Api> {
    static API: OnceLock<Option<Api>> = OnceLock::new();
    // SAFETY: the DLLs are Windows' own, from System32, and each function is taken by its documented name and given
    // its documented signature.
    API.get_or_init(|| unsafe { load() }).as_ref()
}

unsafe fn load() -> Option<Api> {
    unsafe {
        let platform = LoadLibraryExW(w!("mfplat.dll"), None, LOAD_LIBRARY_SEARCH_SYSTEM32).ok()?;
        let read_write = LoadLibraryExW(w!("mfreadwrite.dll"), None, LOAD_LIBRARY_SEARCH_SYSTEM32).ok()?;
        let startup: Startup = function(platform, s!("MFStartup"))?;
        let api = Api {
            create_media_type: function(platform, s!("MFCreateMediaType"))?,
            create_attributes: function(platform, s!("MFCreateAttributes"))?,
            create_sample: function(platform, s!("MFCreateSample"))?,
            create_memory_buffer: function(platform, s!("MFCreateMemoryBuffer"))?,
            create_source_reader: function(read_write, s!("MFCreateSourceReaderFromURL"))?,
            create_sink_writer: function(read_write, s!("MFCreateSinkWriterFromURL"))?,
        };
        // Started once for the program and never shut down: it ends with it.
        startup(MF_VERSION, MFSTARTUP_LITE).ok().ok()?;
        Some(api)
    }
}

/// A function of a DLL, as the function pointer type `T`.
unsafe fn function<T: Copy>(module: HMODULE, name: PCSTR) -> Option<T> {
    // SAFETY: `T` is the function's own signature as a function pointer, which has a pointer's size.
    unsafe {
        let found = GetProcAddress(module, name)?;
        debug_assert_eq!(size_of::<T>(), size_of::<unsafe extern "system" fn() -> isize>());
        Some(std::mem::transmute_copy::<unsafe extern "system" fn() -> isize, T>(
            &found,
        ))
    }
}

impl Api {
    fn media_type(&self) -> windows::core::Result<IMFMediaType> {
        let mut raw = null_mut();
        // SAFETY: on success MFCreateMediaType hands over a new object, which `from_raw` takes over.
        unsafe {
            (self.create_media_type)(&mut raw).ok()?;
            Ok(IMFMediaType::from_raw(raw))
        }
    }

    fn attributes(&self) -> windows::core::Result<IMFAttributes> {
        let mut raw = null_mut();
        // SAFETY: as above.
        unsafe {
            (self.create_attributes)(&mut raw, 4).ok()?;
            Ok(IMFAttributes::from_raw(raw))
        }
    }

    fn sample(&self) -> windows::core::Result<IMFSample> {
        let mut raw = null_mut();
        // SAFETY: as above.
        unsafe {
            (self.create_sample)(&mut raw).ok()?;
            Ok(IMFSample::from_raw(raw))
        }
    }

    fn memory_buffer(&self, length: u32) -> windows::core::Result<IMFMediaBuffer> {
        let mut raw = null_mut();
        // SAFETY: as above.
        unsafe {
            (self.create_memory_buffer)(length, &mut raw).ok()?;
            Ok(IMFMediaBuffer::from_raw(raw))
        }
    }

    fn source_reader(&self, path: &[u16], attributes: &IMFAttributes) -> windows::core::Result<IMFSourceReader> {
        let mut raw = null_mut();
        // SAFETY: the path is NUL-terminated and outlives the call; as above.
        unsafe {
            (self.create_source_reader)(PCWSTR(path.as_ptr()), attributes.as_raw(), &mut raw).ok()?;
            Ok(IMFSourceReader::from_raw(raw))
        }
    }

    fn sink_writer(&self, path: &[u16], attributes: &IMFAttributes) -> windows::core::Result<IMFSinkWriter> {
        let mut raw = null_mut();
        // SAFETY: as above; no byte stream: the writer makes the file at the path.
        unsafe {
            (self.create_sink_writer)(PCWSTR(path.as_ptr()), null_mut(), attributes.as_raw(), &mut raw).ok()?;
            Ok(IMFSinkWriter::from_raw(raw))
        }
    }
}

/// Media Foundation wants COM, multithreaded as it likes it best. A thread that has COM already
/// (`RPC_E_CHANGED_MODE`) goes on with it.
fn com() {
    // SAFETY: a plain call, balanced by the thread's end.
    let _ = unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) };
}

fn wide(path: &Path) -> Vec<u16> {
    path.as_os_str().encode_wide().chain(std::iter::once(0)).collect()
}

/// What Windows reads of a video, and whether it decodes its picture and its sound.
pub(crate) fn probe(path: &Path) -> SystemProbe {
    com();
    let Some(api) = api() else {
        return SystemProbe::Unavailable { missing_features: true };
    };
    // SAFETY: Media Foundation's calls on objects it made.
    match unsafe { probe_file(api, path) } {
        Ok(video) => SystemProbe::Read(video),
        Err(error) => {
            log::debug!("Media Foundation cannot read {}: {error}", path.display());
            SystemProbe::Unreadable
        }
    }
}

unsafe fn probe_file(api: &Api, path: &Path) -> windows::core::Result<SystemVideo> {
    let reader = open(api, path)?;
    // SAFETY: calls on the reader and the types it gives.
    unsafe {
        let Some((video_index, native)) = first_stream(&reader, &MFMediaType_Video) else {
            return Err(MF_E_INVALIDMEDIATYPE.into());
        };
        let picture = Picture::of(&native);
        let (width, height) = picture.displayed();
        let mut probed = SystemVideo {
            duration_ms: duration(&reader).map(|units| units / 10_000),
            width: Some(width).filter(|width| *width > 0),
            height: Some(height).filter(|height| *height > 0),
            frame_rate: picture.frames_per_second(),
            video: Some(video_codec(&native)),
            hdr: matches!(
                native.GetUINT32(&MF_MT_TRANSFER_FUNCTION),
                Ok(function) if function == MFVideoTransFunc_2084.0 as u32 || function == MFVideoTransFunc_HLG.0 as u32
            ),
            video_decodable: decode_to(api, &reader, video_index, &MFMediaType_Video, &MFVideoFormat_NV12).is_ok(),
            ..SystemVideo::default()
        };
        if let Some((audio_index, native)) = first_stream(&reader, &MFMediaType_Audio) {
            probed.audio = Some(audio_codec(&native));
            probed.audio_channels = native.GetUINT32(&MF_MT_AUDIO_NUM_CHANNELS).ok();
            probed.audio_sample_rate = native.GetUINT32(&MF_MT_AUDIO_SAMPLES_PER_SECOND).ok();
            probed.audio_decodable =
                decode_to(api, &reader, audio_index, &MFMediaType_Audio, &MFAudioFormat_PCM).is_ok();
        }
        Ok(probed)
    }
}

/// A Source Reader on the file that converts the decoded frames to what is asked of it: another format, size or rate,
/// and progressive frames from interlaced ones.
fn open(api: &Api, path: &Path) -> windows::core::Result<IMFSourceReader> {
    let attributes = api.attributes()?;
    // SAFETY: a call on attributes just made.
    unsafe { attributes.SetUINT32(&MF_SOURCE_READER_ENABLE_ADVANCED_VIDEO_PROCESSING, 1)? };
    api.source_reader(&wide(path), &attributes)
}

/// The first stream of a kind: its number, and its type as the file has it.
unsafe fn first_stream(reader: &IMFSourceReader, major: &GUID) -> Option<(u32, IMFMediaType)> {
    for index in 0..64 {
        // SAFETY: a call on the reader; past its last stream it fails.
        let native = unsafe { reader.GetNativeMediaType(index, 0) }.ok()?;
        // SAFETY: as above.
        if unsafe { native.GetGUID(&MF_MT_MAJOR_TYPE) }.ok().as_ref() == Some(major) {
            return Some((index, native));
        }
    }
    None
}

/// Asks the reader to decode a stream to the given format: it fails where Windows has no decoder for it.
unsafe fn decode_to(
    api: &Api,
    reader: &IMFSourceReader,
    index: u32,
    major: &GUID,
    subtype: &GUID,
) -> windows::core::Result<()> {
    let wanted = api.media_type()?;
    // SAFETY: calls on the type just made, and on the reader.
    unsafe {
        wanted.SetGUID(&MF_MT_MAJOR_TYPE, major)?;
        wanted.SetGUID(&MF_MT_SUBTYPE, subtype)?;
        reader.SetCurrentMediaType(index, None, &wanted)
    }
}

/// The file's length, in units of 100 ns.
unsafe fn duration(reader: &IMFSourceReader) -> Option<u64> {
    // SAFETY: the value is read as the kind it says it is, and cleared after.
    unsafe {
        let mut value = reader
            .GetPresentationAttribute(MF_SOURCE_READER_MEDIASOURCE.0 as u32, &MF_PD_DURATION)
            .ok()?;
        let inner = &value.Anonymous.Anonymous;
        let duration = (inner.vt == VT_UI8).then(|| inner.Anonymous.uhVal);
        let _ = PropVariantClear(&mut value);
        duration
    }
}

/// The FourCC of a subtype made from one (`XXXXXXXX-0000-0010-8000-00AA00389B71`), for audio its format tag.
fn four_cc(subtype: &GUID) -> Option<u32> {
    (subtype.data2 == 0 && subtype.data3 == 0x0010 && subtype.data4 == [0x80, 0x00, 0x00, 0xAA, 0x00, 0x38, 0x9B, 0x71])
        .then_some(subtype.data1)
}

unsafe fn video_codec(native: &IMFMediaType) -> VideoCodec {
    // SAFETY: calls on the type.
    unsafe {
        let Ok(subtype) = native.GetGUID(&MF_MT_SUBTYPE) else {
            return VideoCodec::Other(*b"????");
        };
        if subtype == MFVideoFormat_MPEG2 {
            return VideoCodec::Mpeg2;
        }
        let Some(code) = four_cc(&subtype) else {
            return VideoCodec::Other(subtype.data1.to_le_bytes());
        };
        let profile = native.GetUINT32(&MF_MT_MPEG2_PROFILE).ok();
        match VideoCodec::of_four_cc(code.to_le_bytes()) {
            VideoCodec::H264 { .. } => VideoCodec::H264 {
                profile: profile.and_then(|profile| u8::try_from(profile).ok()),
                level: native
                    .GetUINT32(&MF_MT_MPEG2_LEVEL)
                    .ok()
                    .and_then(|level| u8::try_from(level).ok()),
            },
            VideoCodec::Hevc { .. } => VideoCodec::Hevc {
                ten_bits: profile == Some(eAVEncH265VProfile_Main_420_10.0 as u32),
            },
            other => other,
        }
    }
}

unsafe fn audio_codec(native: &IMFMediaType) -> AudioCodec {
    // SAFETY: a call on the type.
    let Ok(subtype) = (unsafe { native.GetGUID(&MF_MT_SUBTYPE) }) else {
        return AudioCodec::Other;
    };
    if subtype == MFAudioFormat_Dolby_AC3 {
        AudioCodec::DolbyDigital
    } else if subtype == MFAudioFormat_Dolby_DDPlus {
        AudioCodec::DolbyDigitalPlus
    } else if subtype == MFAudioFormat_Vorbis {
        AudioCodec::Vorbis
    } else {
        four_cc(&subtype)
            .and_then(|tag| u16::try_from(tag).ok())
            .map_or(AudioCodec::Other, AudioCodec::of_wave_format)
    }
}

/// Two numbers of 32 bits in one of 64, as Media Foundation keeps a size or a ratio.
fn pack(high: u32, low: u32) -> u64 {
    (u64::from(high) << 32) | u64::from(low)
}

fn unpack(value: u64) -> (u32, u32) {
    ((value >> 32) as u32, value as u32)
}

/// A video's picture as its file has it.
struct Picture {
    width: u32,
    height: u32,
    /// Frames a second, as a ratio.
    rate: (u32, u32),
    /// The pixels' shape: DV's and MPEG-2's are not square.
    aspect: (u32, u32),
    /// Degrees clockwise, as phones keep a picture taken upright.
    rotation: u32,
}

impl Picture {
    unsafe fn of(native: &IMFMediaType) -> Picture {
        // SAFETY: calls on the type.
        unsafe {
            let (width, height) = native.GetUINT64(&MF_MT_FRAME_SIZE).map(unpack).unwrap_or((0, 0));
            let rate = native
                .GetUINT64(&MF_MT_FRAME_RATE)
                .map(unpack)
                .ok()
                .filter(|(numerator, denominator)| *numerator > 0 && *denominator > 0)
                .unwrap_or((30, 1));
            let aspect = native
                .GetUINT64(&MF_MT_PIXEL_ASPECT_RATIO)
                .map(unpack)
                .ok()
                .filter(|(numerator, denominator)| *numerator > 0 && *denominator > 0)
                .unwrap_or((1, 1));
            let rotation = native.GetUINT32(&MF_MT_VIDEO_ROTATION).unwrap_or(0) % 360;
            Picture {
                width,
                height,
                rate,
                aspect,
                rotation,
            }
        }
    }

    fn displayed(&self) -> (u32, u32) {
        if self.rotation == 90 || self.rotation == 270 {
            (self.height, self.width)
        } else {
            (self.width, self.height)
        }
    }

    fn frames_per_second(&self) -> Option<f64> {
        let (numerator, denominator) = self.rate;
        (self.width > 0).then(|| (f64::from(numerator) / f64::from(denominator) * 1000.0).round() / 1000.0)
    }

    /// The size it is encoded at: as it is, within what Windows' H.264 encoder takes (H.264 level 5.2's frame of
    /// 4096 × 2304 pixels, neither side over 4096), and even.
    fn encoded_size(&self) -> (u32, u32) {
        let width = f64::from(self.width.max(2));
        let height = f64::from(self.height.max(2));
        let scale = (4096.0 * 2304.0 / (width * height))
            .sqrt()
            .min(4096.0 / width.max(height))
            .min(1.0);
        let even = |side: f64| ((side * scale) as u32 & !1).max(2);
        (even(width), even(height))
    }

    /// The bits a second the copy takes: about 0.12 bits a pixel a frame, within 1 and 40 Mbit/s.
    fn bit_rate(&self, width: u32, height: u32) -> u32 {
        let (numerator, denominator) = self.rate;
        let frames = f64::from(numerator) / f64::from(denominator);
        (f64::from(width) * f64::from(height) * frames * 0.12).clamp(1_000_000.0, 40_000_000.0) as u32
    }
}

/// The sound as it is decoded, and as the AAC encoder takes it.
#[derive(Debug, Clone, Copy)]
struct Sound {
    channels: u32,
    rate: u32,
}

impl Sound {
    /// AAC takes 44.1 and 48 kHz; any other rate is made 48 kHz.
    fn encoded_rate(&self) -> u32 {
        if self.rate == 44_100 || self.rate == 48_000 {
            self.rate
        } else {
            48_000
        }
    }

    /// One channel or two: more are mixed down to two.
    fn encoded_channels(&self) -> u32 {
        self.channels.min(2)
    }
}

/// Converts a video into an MP4 file of H.264 and AAC.
pub(crate) fn convert(
    source: &Path,
    destination: &Path,
    cancel: &AtomicBool,
    progress: &mut dyn FnMut(f32),
) -> io::Result<()> {
    com();
    let api = api().ok_or_else(|| io::Error::new(io::ErrorKind::Unsupported, "Windows has no Media Foundation"))?;
    // SAFETY: Media Foundation's calls on objects it made.
    unsafe { transcode(api, source, destination, cancel, progress) }
}

unsafe fn transcode(
    api: &Api,
    source: &Path,
    destination: &Path,
    cancel: &AtomicBool,
    progress: &mut dyn FnMut(f32),
) -> io::Result<()> {
    // SAFETY: calls on the reader, the writer and the types and samples they give and take.
    unsafe {
        let reader = open(api, source).map_err(codec_error)?;
        let length = duration(&reader).unwrap_or(0);
        reader
            .SetStreamSelection(MF_SOURCE_READER_ALL_STREAMS.0 as u32, false)
            .map_err(codec_error)?;

        let (video_index, native) = first_stream(&reader, &MFMediaType_Video)
            .ok_or_else(|| io::Error::new(io::ErrorKind::Unsupported, "the file has no picture"))?;
        let picture = Picture::of(&native);
        let (width, height) = picture.encoded_size();
        // The decoded frames as the encoder takes them: NV12, progressive, at the size it encodes.
        let frames = api.media_type().map_err(codec_error)?;
        frames
            .SetGUID(&MF_MT_MAJOR_TYPE, &MFMediaType_Video)
            .map_err(codec_error)?;
        frames
            .SetGUID(&MF_MT_SUBTYPE, &MFVideoFormat_NV12)
            .map_err(codec_error)?;
        frames
            .SetUINT64(&MF_MT_FRAME_SIZE, pack(width, height))
            .map_err(codec_error)?;
        frames
            .SetUINT64(&MF_MT_FRAME_RATE, pack(picture.rate.0, picture.rate.1))
            .map_err(codec_error)?;
        frames
            .SetUINT32(&MF_MT_INTERLACE_MODE, MFVideoInterlace_Progressive.0 as u32)
            .map_err(codec_error)?;
        reader
            .SetCurrentMediaType(video_index, None, &frames)
            .map_err(codec_error)?;
        reader.SetStreamSelection(video_index, true).map_err(codec_error)?;
        let decoded = reader.GetCurrentMediaType(video_index).map_err(codec_error)?;

        // The sound where Windows decodes it, as 16-bit PCM; a video whose sound it cannot decode plays silent.
        let sound = first_stream(&reader, &MFMediaType_Audio).and_then(|(index, _)| {
            let wanted = api.media_type().ok()?;
            wanted.SetGUID(&MF_MT_MAJOR_TYPE, &MFMediaType_Audio).ok()?;
            wanted.SetGUID(&MF_MT_SUBTYPE, &MFAudioFormat_PCM).ok()?;
            wanted.SetUINT32(&MF_MT_AUDIO_BITS_PER_SAMPLE, 16).ok()?;
            reader.SetCurrentMediaType(index, None, &wanted).ok()?;
            let current = reader.GetCurrentMediaType(index).ok()?;
            let sound = Sound {
                channels: current.GetUINT32(&MF_MT_AUDIO_NUM_CHANNELS).ok()?,
                rate: current.GetUINT32(&MF_MT_AUDIO_SAMPLES_PER_SECOND).ok()?,
            };
            let bits = current.GetUINT32(&MF_MT_AUDIO_BITS_PER_SAMPLE).ok()?;
            if bits != 16 || sound.channels == 0 || sound.rate == 0 {
                return None;
            }
            reader.SetStreamSelection(index, true).ok()?;
            Some(sound)
        });

        // On the graphics card's encoder where there is one, else on Windows' own.
        let (writer, video_out, audio_out) =
            match writer(api, destination, &picture, (width, height), &decoded, sound, true) {
                Ok(made) => made,
                Err(error) => {
                    log::info!("converting without the graphics card's encoder: {error}");
                    let _ = std::fs::remove_file(destination);
                    writer(api, destination, &picture, (width, height), &decoded, sound, false).map_err(codec_error)?
                }
            };

        let mut resampler = sound.map(Resampler::new);
        let mut base: Option<i64> = None;
        let mut sound_start: Option<i64> = None;
        let mut sound_frames: u64 = 0;
        let mut video_ended = false;
        let mut sound_ended = sound.is_none();
        while !(video_ended && sound_ended) {
            if cancel.load(Ordering::SeqCst) {
                return Err(io::Error::new(io::ErrorKind::Interrupted, "stopped"));
            }
            let mut stream = 0u32;
            let mut flags = 0u32;
            let mut time = 0i64;
            let mut sample: Option<IMFSample> = None;
            reader
                .ReadSample(
                    MF_SOURCE_READER_ANY_STREAM.0 as u32,
                    0,
                    Some(&raw mut stream),
                    Some(&raw mut flags),
                    Some(&raw mut time),
                    Some(&raw mut sample),
                )
                .map_err(codec_error)?;
            if flags & MF_SOURCE_READERF_ERROR.0 as u32 != 0 {
                return Err(io::Error::new(
                    io::ErrorKind::InvalidData,
                    "a stream of the file failed",
                ));
            }
            let is_video = stream == video_index;
            if flags & MF_SOURCE_READERF_ENDOFSTREAM.0 as u32 != 0 {
                if is_video {
                    video_ended = true;
                } else {
                    sound_ended = true;
                }
                continue;
            }
            let start = *base.get_or_insert(time);
            let at = (time - start).max(0);
            if flags & MF_SOURCE_READERF_STREAMTICK.0 as u32 != 0 {
                let out = if is_video { Some(video_out) } else { audio_out };
                if let Some(out) = out {
                    writer.SendStreamTick(out, at).map_err(codec_error)?;
                }
            }
            let Some(sample) = sample else {
                continue;
            };
            if is_video {
                sample.SetSampleTime(at).map_err(codec_error)?;
                writer.WriteSample(video_out, &sample).map_err(codec_error)?;
                if length > 0 {
                    progress((at as f64 / length as f64).clamp(0.0, 1.0) as f32);
                }
            } else if let (Some(audio_out), Some(resampler)) = (audio_out, resampler.as_mut()) {
                let first = *sound_start.get_or_insert(at);
                let pcm = read_pcm(&sample).map_err(codec_error)?;
                let made = resampler.push(&pcm);
                let frames = (made.len() / resampler.out_channels) as u64;
                if frames > 0 {
                    let rate = u64::from(resampler.out_rate);
                    let when = first + i64::try_from(sound_frames * 10_000_000 / rate).unwrap_or(i64::MAX);
                    let span = i64::try_from(frames * 10_000_000 / rate).unwrap_or(0);
                    let out = pcm_sample(api, &made, when, span).map_err(codec_error)?;
                    writer.WriteSample(audio_out, &out).map_err(codec_error)?;
                    sound_frames += frames;
                }
            }
        }
        writer.Finalize().map_err(codec_error)?;
        progress(1.0);
        Ok(())
    }
}

/// A Sink Writer of an MP4 file with an H.264 stream and, where there is sound, an AAC one.
#[allow(clippy::too_many_arguments)]
unsafe fn writer(
    api: &Api,
    destination: &Path,
    picture: &Picture,
    (width, height): (u32, u32),
    decoded: &IMFMediaType,
    sound: Option<Sound>,
    hardware: bool,
) -> windows::core::Result<(IMFSinkWriter, u32, Option<u32>)> {
    // SAFETY: calls on the objects just made.
    unsafe {
        let attributes = api.attributes()?;
        attributes.SetGUID(&MF_TRANSCODE_CONTAINERTYPE, &MFTranscodeContainerType_MPEG4)?;
        attributes.SetUINT32(&MF_READWRITE_ENABLE_HARDWARE_TRANSFORMS, u32::from(hardware))?;
        attributes.SetUINT32(&MF_SINK_WRITER_DISABLE_THROTTLING, 1)?;
        let writer = api.sink_writer(&wide(destination), &attributes)?;

        let encoded = api.media_type()?;
        encoded.SetGUID(&MF_MT_MAJOR_TYPE, &MFMediaType_Video)?;
        encoded.SetGUID(&MF_MT_SUBTYPE, &MFVideoFormat_H264)?;
        encoded.SetUINT32(&MF_MT_AVG_BITRATE, picture.bit_rate(width, height))?;
        encoded.SetUINT64(&MF_MT_FRAME_SIZE, pack(width, height))?;
        encoded.SetUINT64(&MF_MT_FRAME_RATE, pack(picture.rate.0, picture.rate.1))?;
        encoded.SetUINT64(&MF_MT_PIXEL_ASPECT_RATIO, pack(picture.aspect.0, picture.aspect.1))?;
        encoded.SetUINT32(&MF_MT_INTERLACE_MODE, MFVideoInterlace_Progressive.0 as u32)?;
        encoded.SetUINT32(&MF_MT_MPEG2_PROFILE, eAVEncH264VProfile_High.0 as u32)?;
        if picture.rotation != 0 {
            encoded.SetUINT32(&MF_MT_VIDEO_ROTATION, picture.rotation)?;
        }
        let video = writer.AddStream(&encoded)?;
        writer.SetInputMediaType(video, decoded, None::<&IMFAttributes>)?;

        let audio = match sound {
            Some(sound) => {
                let rate = sound.encoded_rate();
                let channels = sound.encoded_channels();
                let encoded = api.media_type()?;
                encoded.SetGUID(&MF_MT_MAJOR_TYPE, &MFMediaType_Audio)?;
                encoded.SetGUID(&MF_MT_SUBTYPE, &MFAudioFormat_AAC)?;
                encoded.SetUINT32(&MF_MT_AUDIO_BITS_PER_SAMPLE, 16)?;
                encoded.SetUINT32(&MF_MT_AUDIO_SAMPLES_PER_SECOND, rate)?;
                encoded.SetUINT32(&MF_MT_AUDIO_NUM_CHANNELS, channels)?;
                // 192 kbit/s for two channels, 128 for one: of the rates the encoder takes.
                encoded.SetUINT32(
                    &MF_MT_AUDIO_AVG_BYTES_PER_SECOND,
                    if channels == 2 { 24_000 } else { 16_000 },
                )?;
                let index = writer.AddStream(&encoded)?;
                let input = api.media_type()?;
                input.SetGUID(&MF_MT_MAJOR_TYPE, &MFMediaType_Audio)?;
                input.SetGUID(&MF_MT_SUBTYPE, &MFAudioFormat_PCM)?;
                input.SetUINT32(&MF_MT_AUDIO_BITS_PER_SAMPLE, 16)?;
                input.SetUINT32(&MF_MT_AUDIO_SAMPLES_PER_SECOND, rate)?;
                input.SetUINT32(&MF_MT_AUDIO_NUM_CHANNELS, channels)?;
                input.SetUINT32(&MF_MT_AUDIO_BLOCK_ALIGNMENT, channels * 2)?;
                input.SetUINT32(&MF_MT_AUDIO_AVG_BYTES_PER_SECOND, rate * channels * 2)?;
                writer.SetInputMediaType(index, &input, None::<&IMFAttributes>)?;
                Some(index)
            }
            None => None,
        };
        writer.BeginWriting()?;
        Ok((writer, video, audio))
    }
}

/// A decoded sample's 16-bit PCM.
unsafe fn read_pcm(sample: &IMFSample) -> windows::core::Result<Vec<i16>> {
    // SAFETY: the buffer is read within its current length while it is locked.
    unsafe {
        let buffer = sample.ConvertToContiguousBuffer()?;
        let mut data = null_mut();
        let mut length = 0u32;
        buffer.Lock(&mut data, None, Some(&raw mut length))?;
        let bytes = std::slice::from_raw_parts(data, length as usize);
        let (pairs, _) = bytes.as_chunks::<2>();
        let pcm = pairs.iter().map(|pair| i16::from_le_bytes(*pair)).collect();
        buffer.Unlock()?;
        Ok(pcm)
    }
}

/// A sample of 16-bit PCM for the writer.
unsafe fn pcm_sample(api: &Api, pcm: &[i16], time: i64, span: i64) -> windows::core::Result<IMFSample> {
    let length = u32::try_from(pcm.len() * 2).unwrap_or(u32::MAX);
    let buffer = api.memory_buffer(length)?;
    // SAFETY: the buffer holds `length` bytes, written while it is locked.
    unsafe {
        let mut data = null_mut();
        buffer.Lock(&mut data, None, None)?;
        let target = std::slice::from_raw_parts_mut(data, length as usize);
        for (pair, value) in target.as_chunks_mut::<2>().0.iter_mut().zip(pcm) {
            *pair = value.to_le_bytes();
        }
        buffer.Unlock()?;
        buffer.SetCurrentLength(length)?;
        let sample = api.sample()?;
        sample.AddBuffer(&buffer)?;
        sample.SetSampleTime(time)?;
        sample.SetSampleDuration(span)?;
        Ok(sample)
    }
}

/// Turns the decoded sound into what the AAC encoder takes: two channels at most, mixed down from more, and, at a
/// rate other than 44.1 or 48 kHz, 48 kHz, by linear interpolation, good enough for an old camera's sound.
struct Resampler {
    in_channels: usize,
    out_channels: usize,
    out_rate: u32,
    /// Input frames for one output frame: 1 where the rate is kept.
    step: f64,
    /// Where the next output frame falls, counted in input frames from `previous`.
    position: f64,
    /// The last input frame of the buffer before.
    previous: Option<[f32; 2]>,
}

impl Resampler {
    fn new(sound: Sound) -> Resampler {
        let out_rate = sound.encoded_rate();
        Resampler {
            in_channels: sound.channels as usize,
            out_channels: sound.encoded_channels() as usize,
            out_rate,
            step: f64::from(sound.rate) / f64::from(out_rate),
            position: 0.0,
            previous: None,
        }
    }

    /// One input frame mixed down to the output's channels. 5.1 is mixed as ITU-R BS.775 has it, scaled so as not
    /// to clip.
    fn mix(&self, frame: &[i16]) -> [f32; 2] {
        let channel = |index: usize| frame.get(index).map_or(0.0, |value| f32::from(*value));
        match self.in_channels {
            1 => [channel(0), 0.0],
            6 => {
                let centre = 0.707 * channel(2);
                [
                    (channel(0) + centre + 0.707 * channel(4)) * 0.4142,
                    (channel(1) + centre + 0.707 * channel(5)) * 0.4142,
                ]
            }
            _ => [channel(0), channel(1)],
        }
    }

    fn push(&mut self, input: &[i16]) -> Vec<i16> {
        let in_channels = self.in_channels.max(1);
        let out_channels = self.out_channels.max(1);
        let to_pcm = |value: f32| value.round().clamp(-32_768.0, 32_767.0) as i16;
        if (self.step - 1.0).abs() < f64::EPSILON {
            let mut out = Vec::with_capacity(input.len() / in_channels * out_channels);
            for frame in input.chunks_exact(in_channels) {
                let mixed = self.mix(frame);
                out.extend(mixed[..out_channels].iter().map(|value| to_pcm(*value)));
            }
            return out;
        }
        let mut frames: Vec<[f32; 2]> = Vec::with_capacity(input.len() / in_channels + 1);
        frames.extend(self.previous);
        frames.extend(input.chunks_exact(in_channels).map(|frame| self.mix(frame)));
        let mut out = Vec::new();
        while self.position + 1.0 < frames.len() as f64 {
            let index = self.position as usize;
            let fraction = (self.position - index as f64) as f32;
            let (from, to) = (frames[index], frames[index + 1]);
            for channel in 0..out_channels {
                out.push(to_pcm(from[channel] + (to[channel] - from[channel]) * fraction));
            }
            self.position += self.step;
        }
        if let Some(last) = frames.last() {
            self.position -= (frames.len() - 1) as f64;
            self.previous = Some(*last);
        }
        out
    }
}

/// A Media Foundation failure as an I/O error: a decoder or reader Windows lacks is `Unsupported`, any other
/// failure of the codecs `InvalidData`.
fn codec_error(error: windows::core::Error) -> io::Error {
    let missing = [
        MF_E_TOPO_CODEC_NOT_FOUND,
        MF_E_INVALIDMEDIATYPE,
        MF_E_UNSUPPORTED_BYTESTREAM_TYPE,
    ];
    let kind = if missing.contains(&error.code()) {
        io::ErrorKind::Unsupported
    } else {
        io::ErrorKind::InvalidData
    };
    io::Error::new(kind, error)
}

#[cfg(test)]
mod tests {
    use std::fs;

    use super::*;

    #[test]
    fn mixes_down_and_makes_48_khz() {
        let sound = |channels, rate| Sound { channels, rate };
        // 48 kHz stereo passes as it is.
        let mut kept = Resampler::new(sound(2, 48_000));
        assert_eq!(kept.push(&[1, 2, 3, 4]), vec![1, 2, 3, 4]);
        // 5.1 becomes two channels.
        let mut surround = Resampler::new(sound(6, 48_000));
        assert_eq!(surround.push(&[1000, 0, 0, 0, 0, 0]).len(), 2);
        // 24 kHz mono gives twice as many frames at 48 kHz, its values in between.
        let mut low = Resampler::new(sound(1, 24_000));
        let mut out = low.push(&[0, 100, 200, 300]);
        out.extend(low.push(&[400, 500]));
        assert_eq!(&out[..9], &[0, 50, 100, 150, 200, 250, 300, 350, 400]);
    }

    #[test]
    fn keeps_a_picture_within_what_the_encoder_takes() {
        let picture = |width, height| Picture {
            width,
            height,
            rate: (30, 1),
            aspect: (1, 1),
            rotation: 0,
        };
        assert_eq!(picture(1920, 1080).encoded_size(), (1920, 1080));
        assert_eq!(picture(1081, 721).encoded_size(), (1080, 720));
        let (width, height) = picture(5760, 2880).encoded_size();
        assert!(width <= 4096 && width * height <= 4096 * 2304 && width % 2 == 0 && height % 2 == 0);
        assert_eq!(picture(640, 480).bit_rate(640, 480), 1_105_920);
        assert_eq!(picture(7680, 4320).bit_rate(7680, 4320), 40_000_000);
    }

    /// An AVI file as cameras made them before H.264: Motion JPEG pictures, 16-bit PCM sound, an index.
    pub(crate) fn motion_jpeg_avi(width: u32, height: u32, fps: u32, frames: u32, sound_rate: u32) -> Vec<u8> {
        fn chunk(kind: &[u8; 4], body: &[u8]) -> Vec<u8> {
            let mut out = kind.to_vec();
            out.extend_from_slice(&u32::try_from(body.len()).unwrap().to_le_bytes());
            out.extend_from_slice(body);
            if body.len() % 2 == 1 {
                out.push(0);
            }
            out
        }
        fn list(kind: &[u8; 4], body: &[u8]) -> Vec<u8> {
            let mut inner = kind.to_vec();
            inner.extend_from_slice(body);
            chunk(b"LIST", &inner)
        }
        fn le(values: &[u32]) -> Vec<u8> {
            values.iter().flat_map(|value| value.to_le_bytes()).collect()
        }
        let pictures: Vec<Vec<u8>> = (0..frames)
            .map(|frame| {
                let shade = u8::try_from(frame * 255 / frames.max(1)).unwrap();
                let image = image::RgbImage::from_fn(width, height, |x, y| {
                    image::Rgb([shade, u8::try_from(x % 256).unwrap(), u8::try_from(y % 256).unwrap()])
                });
                let mut jpeg = Vec::new();
                image::codecs::jpeg::JpegEncoder::new_with_quality(&mut jpeg, 80)
                    .encode_image(&image)
                    .unwrap();
                jpeg
            })
            .collect();
        let sound_per_frame = sound_rate / fps;
        let sound: Vec<Vec<u8>> = (0..frames)
            .map(|frame| {
                (0..sound_per_frame)
                    .flat_map(|index| {
                        let t = f64::from(frame * sound_per_frame + index) / f64::from(sound_rate);
                        (((t * 440.0 * std::f64::consts::TAU).sin() * 8000.0) as i16).to_le_bytes()
                    })
                    .collect()
            })
            .collect();
        let largest = pictures.iter().map(Vec::len).max().unwrap_or(0) as u32;

        let avih = le(&[
            1_000_000 / fps,
            0,
            0,
            0x10,
            frames,
            0,
            2,
            largest,
            width,
            height,
            0,
            0,
            0,
            0,
        ]);
        let mut video_header = b"vidsMJPG".to_vec();
        video_header.extend(le(&[0, 0, 0, 1, fps, 0, frames, largest, 0xFFFF_FFFF, 0]));
        video_header.extend(le(&[0, (height << 16) | width]));
        let video_format = le(&[40, width, height, 1 | (24 << 16)])
            .into_iter()
            .chain(*b"MJPG")
            .chain(le(&[width * height * 3, 0, 0, 0, 0]))
            .collect::<Vec<u8>>();
        let mut sound_header = b"auds".to_vec();
        sound_header.extend(le(&[
            0,
            0,
            0,
            0,
            2,
            sound_rate * 2,
            0,
            frames * sound_per_frame,
            sound_per_frame * 2,
            0xFFFF_FFFF,
            2,
        ]));
        sound_header.extend(le(&[0, 0]));
        let mut sound_format = vec![1, 0, 1, 0];
        sound_format.extend(le(&[sound_rate, sound_rate * 2]));
        sound_format.extend_from_slice(&[2, 0, 16, 0, 0, 0]);
        let header = list(
            b"hdrl",
            &[
                chunk(b"avih", &avih),
                list(
                    b"strl",
                    &[chunk(b"strh", &video_header), chunk(b"strf", &video_format)].concat(),
                ),
                list(
                    b"strl",
                    &[chunk(b"strh", &sound_header), chunk(b"strf", &sound_format)].concat(),
                ),
            ]
            .concat(),
        );

        let mut movie = Vec::new();
        let mut index = Vec::new();
        for (picture, sound) in pictures.iter().zip(&sound) {
            for (kind, body) in [(b"00dc", picture), (b"01wb", sound)] {
                // Offsets from the `movi` list's kind.
                index.extend_from_slice(kind);
                index.extend(le(&[
                    0x10,
                    u32::try_from(movie.len() + 4).unwrap(),
                    u32::try_from(body.len()).unwrap(),
                ]));
                movie.extend(chunk(kind, body));
            }
        }
        let body = [header, list(b"movi", &movie), chunk(b"idx1", &index)].concat();
        let mut riff = b"AVI ".to_vec();
        riff.extend(body);
        chunk(b"RIFF", &riff)
    }

    fn read(path: &Path) -> SystemVideo {
        match probe(path) {
            SystemProbe::Read(video) => video,
            SystemProbe::Unavailable { .. } => panic!("this Windows has no Media Foundation"),
            SystemProbe::Unreadable => panic!("Media Foundation cannot read {}", path.display()),
        }
    }

    #[test]
    fn reads_and_converts_an_old_cameras_avi() {
        let dir = tempfile::tempdir().unwrap();
        let avi = dir.path().join("MVI_0001.AVI");
        fs::write(&avi, motion_jpeg_avi(320, 240, 10, 20, 22_050)).unwrap();
        let read_avi = read(&avi);
        assert_eq!(read_avi.video, Some(VideoCodec::MotionJpeg));
        assert_eq!((read_avi.width, read_avi.height), (Some(320), Some(240)));
        assert_eq!(read_avi.frame_rate, Some(10.0));
        assert_eq!(read_avi.audio, Some(AudioCodec::Pcm));
        assert_eq!(
            (read_avi.audio_channels, read_avi.audio_sample_rate),
            (Some(1), Some(22_050))
        );
        assert!(read_avi.video_decodable && read_avi.audio_decodable);
        assert!(
            (1900..=2100).contains(&read_avi.duration_ms.unwrap()),
            "{:?}",
            read_avi.duration_ms
        );

        let mp4 = dir.path().join("converted.mp4");
        let mut steps = Vec::new();
        convert(&avi, &mp4, &AtomicBool::new(false), &mut |step| steps.push(step)).unwrap();
        assert_eq!(steps.last(), Some(&1.0));
        assert!(steps.windows(2).all(|pair| pair[0] <= pair[1]));

        let converted = read(&mp4);
        assert!(
            matches!(converted.video, Some(VideoCodec::H264 { .. })),
            "{:?}",
            converted.video
        );
        assert!(
            matches!(converted.audio, Some(AudioCodec::Aac { .. })),
            "{:?}",
            converted.audio
        );
        assert_eq!((converted.width, converted.height), (Some(320), Some(240)));
        assert!(
            (1800..=2200).contains(&converted.duration_ms.unwrap()),
            "{:?}",
            converted.duration_ms
        );
        // As the WebView reads the copy: H.264 High and AAC, the sound made 48 kHz.
        let tracks = crate::bmff::read_tracks(&mut fs::File::open(&mp4).unwrap())
            .unwrap()
            .unwrap();
        let video = tracks.video.unwrap();
        assert!(
            video.codec_string.as_deref().unwrap().starts_with("avc1.64"),
            "{video:?}"
        );
        let audio = tracks.audio.unwrap();
        assert_eq!(
            (audio.object_type, audio.sample_rate, audio.channels),
            (Some(0x40), Some(48_000), Some(1))
        );
    }

    #[test]
    fn stops_when_asked_and_cannot_read_what_is_no_video() {
        let dir = tempfile::tempdir().unwrap();
        let avi = dir.path().join("MVI_0002.AVI");
        fs::write(&avi, motion_jpeg_avi(160, 120, 10, 10, 8_000)).unwrap();
        let error = convert(
            &avi,
            &dir.path().join("stopped.mp4"),
            &AtomicBool::new(true),
            &mut |_| {},
        )
        .unwrap_err();
        assert_eq!(error.kind(), io::ErrorKind::Interrupted);

        let broken = dir.path().join("broken.avi");
        fs::write(&broken, b"RIFF\x04\0\0\0AVI not a video at all").unwrap();
        assert_eq!(probe(&broken), SystemProbe::Unreadable);
    }
}
