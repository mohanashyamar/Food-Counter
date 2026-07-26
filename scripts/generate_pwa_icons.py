"""Generate PWA icons from the real Excelacom arrow mark (the chevron glyph
between the E and X of the wordmark), not an invented shape."""
from pathlib import Path
from PIL import Image, ImageDraw

out = Path(__file__).resolve().parent.parent / "frontend" / "public" / "icons"
out.mkdir(parents=True, exist_ok=True)

INK = (0, 55, 99, 255)      # Excelacom Blue #003763
SIGNAL = (130, 188, 0, 255)  # Excelacom Green #82BC00

# Arrow-mark geometry lifted directly from excelacom.svg's two chevron
# polygons (viewBox 0 0 310.7 22), normalized to a 0..1 box so it can be
# scaled to any icon size. The mark is two facing chevrons forming the
# brand's signature ">|<"-style motif.
_VB_W, _VB_H = 310.7, 22.0
_GREEN_CHEVRON = [(31.9, 0), (42.6, 11), (31.9, 22), (38.2, 22), (48.9, 11), (38.2, 0)]
_NAVY_CHEVRON = [(59.5, 0), (48.9, 11), (59.5, 22), (65.9, 22), (55.2, 11), (65.9, 0)]
# Crop to just the mark's own bounding box (both chevrons together).
_MARK_X0, _MARK_X1 = 31.9, 65.9
_MARK_Y0, _MARK_Y1 = 0.0, 22.0
_MARK_W = _MARK_X1 - _MARK_X0
_MARK_H = _MARK_Y1 - _MARK_Y0


def _scaled(points, size, scale, offset_x, offset_y):
    return [
        (offset_x + (x - _MARK_X0) * scale, offset_y + (y - _MARK_Y0) * scale)
        for x, y in points
    ]


def draw_mark(size: int, maskable: bool = False) -> Image.Image:
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)

    pad = int(size * 0.16) if maskable else int(size * 0.08)
    bg_box = [pad, pad, size - pad - 1, size - pad - 1]
    radius = size // 6 if maskable else size // 5
    d.rounded_rectangle(bg_box, radius=radius, fill=INK)

    # Fit the mark (wider than tall) into the inner square with its own margin.
    inner_pad = pad + int(size * 0.16)
    inner_w = size - 2 * inner_pad
    inner_h = size - 2 * inner_pad
    scale = min(inner_w / _MARK_W, inner_h / _MARK_H)
    mark_w = _MARK_W * scale
    mark_h = _MARK_H * scale
    offset_x = (size - mark_w) / 2
    offset_y = (size - mark_h) / 2

    d.polygon(_scaled(_GREEN_CHEVRON, size, scale, offset_x, offset_y), fill=SIGNAL)
    d.polygon(_scaled(_NAVY_CHEVRON, size, scale, offset_x, offset_y), fill=(255, 255, 255, 255))
    return img


for name, size, maskable in [
    ("icon-192.png", 192, False),
    ("icon-512.png", 512, False),
    ("icon-512-maskable.png", 512, True),
    ("apple-touch-icon.png", 180, False),
]:
    path = out / name
    draw_mark(size, maskable).save(path, "PNG")
    im = Image.open(path)
    print(name, im.size, im.getpixel((size // 2, size // 2)), path.stat().st_size)
