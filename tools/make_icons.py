"""Erzeugt die App-Icons (Globus mit Gabel) für die PWA."""
import sys
from PIL import Image, ImageDraw

OUT = sys.argv[1]
BG = (13, 10, 11)
CREAM = (243, 239, 245)
DARK = (69, 73, 85)
LIME = (114, 176, 29)

def draw(size, maskable=False):
    s = 4  # Supersampling
    S = size * s
    img = Image.new("RGBA", (S, S), BG + (255,))
    d = ImageDraw.Draw(img)
    pad = 0.24 if maskable else 0.16
    r = S * (0.5 - pad)
    cx, cy = S * 0.46, S * 0.5
    lw = int(S * 0.028)
    # Globus
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=CREAM)
    d.ellipse([cx - r * 0.45, cy - r, cx + r * 0.45, cy + r], outline=DARK, width=lw)
    d.line([cx, cy - r, cx, cy + r], fill=DARK, width=lw)
    d.line([cx - r, cy, cx + r, cy], fill=DARK, width=lw)
    for f in (0.5,):
        y1, y2 = cy - r * f, cy + r * f
        half = r * (1 - f * f) ** 0.5
        d.line([cx - half, y1, cx + half, y1], fill=DARK, width=lw)
        d.line([cx - half, y2, cx + half, y2], fill=DARK, width=lw)
    d.ellipse([cx - r, cy - r, cx + r, cy + r], outline=DARK, width=lw)
    # Gabel rechts
    fx = cx + r * 1.08
    top, bot = cy - r * 0.95, cy + r * 1.0
    w = r * 0.42
    tw = w / 7
    for i in range(4):
        x = fx - w / 2 + i * (w - tw) / 3
        d.rounded_rectangle([x, top, x + tw, top + r * 0.5], radius=tw / 2, fill=LIME)
    d.rounded_rectangle([fx - w / 2, top + r * 0.38, fx + w / 2, top + r * 0.58], radius=tw, fill=LIME)
    d.rounded_rectangle([fx - tw * 0.8, top + r * 0.5, fx + tw * 0.8, bot], radius=tw * 0.8, fill=LIME)
    return img.resize((size, size), Image.LANCZOS)

draw(192).save(f"{OUT}/icon-192.png")
draw(512).save(f"{OUT}/icon-512.png")
draw(512, maskable=True).save(f"{OUT}/icon-maskable-512.png")
draw(180).convert("RGB").save(f"{OUT}/apple-touch-icon.png")
print("ok")
