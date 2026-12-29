"""Make the HD Remaster's 1080-line movies play under Proton: python3 scripts/uncrop-movies.py <game folder>

H.264 codes 1080 lines as 1088 and crops 8. Proton's decoder says 1088 without the crop, which its colour converter can't
turn into 1080, so the movie never starts and the game waits on a black screen. This takes the crop off, without
re-encoding (needs ffmpeg). Each original is kept beside its movie as .bak; a movie that has one is left alone.
"""

import re
import struct
import subprocess
import sys
from pathlib import Path


def uncrop(movie: Path) -> str:
    backup = movie.with_name(movie.name + ".bak")
    if backup.exists():
        return "done before"
    new = movie.with_name(movie.name + ".new")
    copy = ["-map", "0", "-c", "copy", "-bsf:v", "h264_metadata=crop_bottom=0", "-f", "mp4"]
    try:
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", movie, *copy, new], check=True)
        # ffmpeg leaves the old height in the container, which has to match
        data = bytearray(new.read_bytes())
        entries = [m.start() + 16 for m in re.finditer(rb"stsd.{12}avc1", data, re.S)]
        if len(entries) != 1 or struct.unpack_from(">H", data, entries[0] + 30)[0] != 1080:
            return "not 1080 lines, left alone"
        struct.pack_into(">H", data, entries[0] + 30, 1088)
        new.write_bytes(data)
        movie.rename(backup)
        new.rename(movie)
        return "uncropped"
    finally:
        new.unlink(missing_ok=True)


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    movies = sorted((Path(sys.argv[1]) / "content/data/movies").rglob("*.mp4"))
    if not movies:
        sys.exit(f"No movies in {sys.argv[1]}/content/data/movies")
    for movie in movies:
        print(f"{movie.name}: {uncrop(movie)}")
