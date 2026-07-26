from pathlib import Path
from PIL import Image, ImageDraw

out = Path(__file__).resolve().parent / "frontend" / "public" / "icons"
out.mkdir(parents=True, exist_ok=True)
INK = (0, 55, 99, 255)
SIGNAL = (130, 188, 0, 255)
CYAN = (47, 156, 204, 255)


def draw_mark(size: int, maskable: bool = False) -> Image.Image:
    img = Image.new("RGBA", (size, size), INK if not maskable else (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    pad = int(size * 0.12) if maskable else 0
    if maskable:
        d.rounded_rectangle(
            [pad, pad, size - pad - 1, size - pad - 1],
            radius=size // 8,
            fill=INK,
        )
    inset = pad + int(size * 0.22)
    bar_w = max(3, int(size * 0.1))
    gap = int(size * 0.08)
    top = inset
    bot = size - pad - int(size * 0.28)
    d.rectangle([inset, top, inset + bar_w, bot], fill=SIGNAL)
    x2 = inset + bar_w + gap
    d.rectangle([x2, top, x2 + bar_w, bot], fill=SIGNAL)
    x3 = x2 + bar_w + gap
    mid = top + int((bot - top) * 0.62)
    d.rectangle([x3, top, x3 + bar_w, mid], fill=SIGNAL)
    yb = size - pad - int(size * 0.2)
    d.rectangle([inset, yb, size - pad - inset, yb + max(2, size // 36)], fill=CYAN)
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
