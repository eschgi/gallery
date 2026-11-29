"""Stand-in videos for the mock backend: a slow zoom or pan over one of the stand-in photos, VP9 in WebM, no sound.

Made from the photos of make_photos.py, so that they show nothing but what those draw. Needs ffmpeg with libvpx-vp9.

    python3 make_videos.py <photos dir> <out dir>
"""

import subprocess
import sys
from pathlib import Path

# name, photo, frames at 24 fps, output size, the zoom and pan of ffmpeg's zoompan filter
CLIPS = [
    ("alps", "hero-alps", 288, "960x640", "z='min(zoom+0.0007,1.2)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)'"),
    ("city", "city-04", 360, "640x360", "z='max(1.25-0.0007*on,1)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)'"),
    ("forest", "forest-06", 240, "640x360", "z='min(1+0.0006*on,1.2)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)'"),
    ("sea", "sea-03", 192, "640x360", "z='1.15':x='(iw-iw/zoom)*on/192':y='ih/2-(ih/zoom/2)'"),
    ("trip", "trip-06", 264, "640x360", "z='1.15':x='(iw-iw/zoom)*(1-on/264)':y='ih/2-(ih/zoom/2)'"),
]


def main():
    photos = Path(sys.argv[1])
    out = Path(sys.argv[2])
    out.mkdir(parents=True, exist_ok=True)
    for name, photo, frames, size, motion in CLIPS:
        width = 3200 if size == "960x640" else 2560
        subprocess.run(
            [
                "ffmpeg", "-hide_banner", "-loglevel", "error", "-y",
                "-loop", "1", "-i", str(photos / f"{photo}.jpg"),
                "-vf", f"scale={width}:-1,zoompan={motion}:d={frames}:s={size}:fps=24,format=yuv420p",
                "-frames:v", str(frames),
                "-c:v", "libvpx-vp9", "-b:v", "0", "-crf", "46", "-row-mt", "1", "-deadline", "good", "-cpu-used", "4",
                "-an", str(out / f"{name}.webm"),
            ],
            check=True,
        )
        print(out / f"{name}.webm")


if __name__ == "__main__":
    main()
