"""Renders the app icons (PNG) without third-party libraries.

Usage: python3 scripts/make-icons.py
Writes icon-192.png, icon-512.png and icon-maskable-512.png into public/assets/icons.
The design mirrors icon.svg: a stopwatch ring with hands on a dark rounded square.
"""
import math
import struct
import zlib
from pathlib import Path

BG = (15, 17, 21)
ACCENT = (110, 168, 254)
INK = (241, 243, 245)
SUPERSAMPLE = 3


def dist_to_segment(px, py, ax, ay, bx, by):
    dx, dy = bx - ax, by - ay
    t = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)))
    return math.hypot(px - (ax + t * dx), py - (ay + t * dy))


def in_rounded_rect(px, py, x, y, w, h, r):
    cx = min(max(px, x + r), x + w - r)
    cy = min(max(py, y + r), y + h - r)
    return math.hypot(px - cx, py - cy) <= r and x <= px <= x + w and y <= py <= y + h


def shade(u, v, maskable):
    """Colour at design coordinates (0-512), or None when transparent."""
    if not maskable and not in_rounded_rect(u, v, 0, 0, 512, 512, 112):
        return None
    # Maskable icons keep important content inside the central 80% safe zone.
    if maskable:
        u, v = 256 + (u - 256) / 0.8, 256 + (v - 256) / 0.8
    colour = BG
    ring = abs(math.hypot(u - 256, v - 268) - 160)
    if ring <= 16:
        colour = ACCENT
    if in_rounded_rect(u, v, 232, 64, 48, 36, 10):
        colour = ACCENT
    if dist_to_segment(u, v, 256, 268, 256, 172) <= 14 or dist_to_segment(u, v, 256, 268, 320, 308) <= 14:
        colour = INK
    if math.hypot(u - 256, v - 268) <= 18:
        colour = INK
    return colour


def render(size, maskable):
    rows = []
    scale = 512 / (size * SUPERSAMPLE)
    for y in range(size):
        row = bytearray([0])
        for x in range(size):
            acc = [0, 0, 0, 0]
            for sy in range(SUPERSAMPLE):
                for sx in range(SUPERSAMPLE):
                    colour = shade((x * SUPERSAMPLE + sx + 0.5) * scale, (y * SUPERSAMPLE + sy + 0.5) * scale, maskable)
                    if colour is not None:
                        acc[0] += colour[0]
                        acc[1] += colour[1]
                        acc[2] += colour[2]
                        acc[3] += 255
            n = SUPERSAMPLE * SUPERSAMPLE
            alpha = acc[3] // n
            covered = max(1, acc[3] // 255)
            row += bytes([acc[0] // covered, acc[1] // covered, acc[2] // covered, alpha])
        rows.append(bytes(row))
    raw = b"".join(rows)

    def chunk(kind, data):
        body = kind + data
        return struct.pack(">I", len(data)) + body + struct.pack(">I", zlib.crc32(body) & 0xFFFFFFFF)

    header = struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header) + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b"")


def main():
    out = Path(__file__).resolve().parent.parent / "public" / "assets" / "icons"
    out.mkdir(parents=True, exist_ok=True)
    for name, size, maskable in [("icon-192.png", 192, False), ("icon-512.png", 512, False), ("icon-maskable-512.png", 512, True)]:
        (out / name).write_bytes(render(size, maskable))
        print("wrote", out / name)


if __name__ == "__main__":
    main()
