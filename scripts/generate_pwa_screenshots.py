"""Generate PWA install screenshots for Chrome richer install UI.

Creates branded product-preview frames (not abstract gradients) that meet
Chrome constraints: PNG, 320–3840px, max/min ratio ≤ 2.3, matching aspect
ratios within each form_factor.
"""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

OUT = Path(__file__).resolve().parent.parent / "frontend" / "public" / "screenshots"
OUT.mkdir(parents=True, exist_ok=True)

INK = (0, 55, 99, 255)
SIGNAL = (130, 188, 0, 255)
WASH = (234, 234, 234, 255)
CARD = (255, 255, 255, 255)
MUTED = (74, 74, 74, 255)


def _font(size: int):
    try:
        return ImageFont.truetype("arial.ttf", size)
    except OSError:
        return ImageFont.load_default()


def _draw_shell(img: Image.Image, *, title: str, subtitle: str, panels: list[tuple[str, str]]):
    d = ImageDraw.Draw(img)
    w, h = img.size
    d.rectangle([0, 0, w, h], fill=WASH)

    header_h = int(h * 0.12)
    d.rectangle([0, 0, w, header_h], fill=INK)
    d.text((int(w * 0.06), int(header_h * 0.28)), "Meal Register", fill=WASH, font=_font(max(22, w // 28)))
    d.text((int(w * 0.06), int(header_h * 0.62)), subtitle, fill=(180, 200, 220, 255), font=_font(max(14, w // 48)))

    mark_x = w - int(w * 0.12)
    mark_y = int(header_h * 0.28)
    mark = int(min(w, h) * 0.045)
    d.rounded_rectangle([mark_x, mark_y, mark_x + mark * 2, mark_y + mark * 2], radius=mark // 3, fill=SIGNAL)

    y = header_h + int(h * 0.04)
    d.text((int(w * 0.06), y), title, fill=INK, font=_font(max(26, w // 24)))
    y += int(h * 0.06)

    gap = int(h * 0.025)
    panel_h = int((h - y - int(h * 0.08) - gap * (len(panels) - 1)) / max(len(panels), 1))
    for label, body in panels:
        d.rounded_rectangle(
            [int(w * 0.05), y, w - int(w * 0.05), y + panel_h],
            radius=int(min(w, h) * 0.02),
            fill=CARD,
            outline=(0, 55, 99, 40),
        )
        d.text((int(w * 0.08), y + int(panel_h * 0.22)), label, fill=INK, font=_font(max(18, w // 36)))
        d.text((int(w * 0.08), y + int(panel_h * 0.52)), body, fill=MUTED, font=_font(max(14, w // 42)))
        y += panel_h + gap


def write_screenshot(name: str, size: tuple[int, int], title: str, subtitle: str, panels: list[tuple[str, str]]):
    img = Image.new("RGBA", size, WASH)
    _draw_shell(img, title=title, subtitle=subtitle, panels=panels)
    path = OUT / name
    img.convert("RGB").save(path, "PNG", optimize=True)
    print(name, size, path.stat().st_size)


# narrow 9:16 (1080x1920) — ratio 1.78
write_screenshot(
    "narrow-today.png",
    (1080, 1920),
    "Today",
    "Employee · meal registration",
    [
        ("Breakfast", "Register before cutoff"),
        ("Lunch", "You’re in · collect at counter"),
        ("Snacks", "Not registered"),
    ],
)

# wide 16:9 (1920x1080) — ratio 1.78
write_screenshot(
    "wide-counter.png",
    (1920, 1080),
    "Counter",
    "Kiosk · live collection",
    [
        ("Scan or search", "Confirm meal collection in one tap"),
        ("Recent collections", "Live feed for this meal window"),
    ],
)
