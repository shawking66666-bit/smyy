"""Regenerate browser icons from public/brand/mms-symbol.png (requires Pillow)."""
from pathlib import Path
from PIL import Image

public = Path(__file__).resolve().parents[1] / "public"
with Image.open(public / "brand/mms-symbol.png") as source:
    image = source.convert("RGBA")
    for size in (16, 32):
        image.resize((size, size), Image.Resampling.LANCZOS).save(public / f"favicon-{size}.png")
    image.save(public / "favicon.ico", sizes=[(16, 16), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
