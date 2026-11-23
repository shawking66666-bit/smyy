"""Export one generated cover to both session artifact formats."""

import argparse
from io import BytesIO
from pathlib import Path

from PIL import Image, ImageOps


MAX_PNG_BYTES = 5 * 1024 * 1024
COVER_BACKGROUND = "#EDF1F0"


def export_cover(source: Path, destination: Path) -> None:
    with Image.open(source) as original:
        foreground = ImageOps.exif_transpose(original).convert("RGBA")
        cover = Image.new("RGBA", foreground.size, COVER_BACKGROUND)
        cover = Image.alpha_composite(cover, foreground).convert("RGB")
    if cover.width <= cover.height:
        raise ValueError("Expected a landscape cover")

    # The homepage uses a small card and the backend accepts at most 5 MiB.
    cover.thumbnail((1536, 1024), Image.Resampling.LANCZOS)
    webp = BytesIO()
    png = BytesIO()
    cover.save(webp, format="WEBP", quality=85, method=6)
    cover.save(png, format="PNG", optimize=True)
    if png.getbuffer().nbytes > MAX_PNG_BYTES:
        raise ValueError("case-cover.png exceeds 5 MiB")

    for data in (webp, png):
        data.seek(0)
        with Image.open(data) as exported:
            exported.load()

    destination.mkdir(parents=True, exist_ok=True)
    (destination / "Preview.webp").write_bytes(webp.getvalue())
    (destination / "case-cover.png").write_bytes(png.getvalue())


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("destination", type=Path)
    args = parser.parse_args()
    export_cover(args.source, args.destination)
