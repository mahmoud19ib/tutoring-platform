#!/usr/bin/env python3
"""Generate launcher icons + splash from the design mark (teal rounded square,
white graduation cap, amber base — same geometry as apps/web/public/icon.svg).
Run: python3 tools/make_icons.py   (requires Pillow)"""
from PIL import Image, ImageDraw
import os

ROOT = os.path.join(os.path.dirname(__file__), "..", "android", "app", "src", "main", "res")
TEAL = (15, 118, 110, 255)
WHITE = (255, 255, 255, 255)
AMBER = (251, 191, 36, 255)


def draw_mark(size: int, rounded_bg: bool = True) -> Image.Image:
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    if rounded_bg:
        r = int(size * 0.19)
        d.rounded_rectangle([0, 0, size, size], radius=r, fill=TEAL)
    s = size / 512.0
    def P(x, y): return (x * s, y * s)
    # graduation cap (mortarboard)
    d.polygon([P(256, 108), P(64, 208), P(256, 308), P(416, 225), P(416, 331), P(448, 331), P(448, 208)], fill=WHITE)
    # head/base in amber
    d.polygon([P(160, 268), P(256, 318), P(352, 268), P(352, 352), P(160, 352)], fill=AMBER)
    return img


DENSITIES = {"mdpi": 48, "hdpi": 72, "xhdpi": 96, "xxhdpi": 144, "xxxhdpi": 192}
for name, px in DENSITIES.items():
    folder = os.path.join(ROOT, f"mipmap-{name}")
    os.makedirs(folder, exist_ok=True)
    draw_mark(px).save(os.path.join(folder, "ic_launcher.png"))
    draw_mark(px).save(os.path.join(folder, "ic_launcher_round.png"))
    # adaptive icon foreground: transparent bg, mark scaled to safe zone
    fg_size = int(px * 108 / 48) if name != "mdpi" else 108
    fg = Image.new("RGBA", (fg_size, fg_size), (0, 0, 0, 0))
    inner = draw_mark(int(fg_size * 0.62), rounded_bg=False)
    fg.paste(inner, ((fg_size - inner.width) // 2, (fg_size - inner.height) // 2), inner)
    fg.save(os.path.join(folder, "ic_launcher_foreground.png"))

# splash (portrait, teal bg + centred mark)
for folder, (w, h) in {"drawable": (480, 800), "drawable-port-mdpi": (480, 800), "drawable-port-hdpi": (720, 1200), "drawable-port-xhdpi": (960, 1600), "drawable-port-xxhdpi": (1440, 2400), "drawable-port-xxxhdpi": (1920, 3200)}.items():
    path = os.path.join(ROOT, folder)
    os.makedirs(path, exist_ok=True)
    img = Image.new("RGB", (w, h), TEAL[:3])
    mark = draw_mark(w // 2, rounded_bg=False)
    img.paste(mark, ((w - mark.width) // 2, (h - mark.height) // 2), mark)
    img.save(os.path.join(path, "splash.png"))
print("icons + splash generated under", ROOT)
