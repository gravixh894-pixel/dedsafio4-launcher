"""Genera el arte pixel del launcher (emblema y paisaje de fondo) como SVG.

Uso:  python3 tools/make_art.py
Escribe assets/emblem.svg y assets/landscape.svg. Cambia las paletas de
abajo para probar otros colores.
"""
import random
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ASSETS = ROOT / "assets"

# ---------------- Emblema ----------------
PAL = {
    "k": "#1a0a05",  # contorno
    "g": "#f4b93a",  # oro
    "d": "#9c5a14",  # oro oscuro
    "w": "#fff4d6",  # número
    "s": "#3a0f06",  # sombra del número
}
LAVA = ["#4a0c06", "#5e1007", "#761509", "#8f1d0b", "#a9280d", "#c3370f",
        "#d94a13", "#e76118", "#f07a1f", "#f79428", "#fbae33", "#ffc845"]

W = 22
# ancho de cada fila del escudo (centrado)
ROWS = [16, 20] + [22] * 13 + [22, 20, 18, 16, 14, 12, 10, 8, 6, 2]

FOUR = [
    "....###",
    "...####",
    "..##.##",
    ".##..##",
    "##...##",
    "#######",
    "#######",
    ".....##",
    ".....##",
    ".....##",
]


def shield_mask():
    mask = set()
    for y, width in enumerate(ROWS):
        start = (W - width) // 2
        for x in range(start, start + width):
            mask.add((x, y))
    return mask


def ring(mask):
    inner = set()
    for (x, y) in mask:
        if all((x + dx, y + dy) in mask for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))):
            inner.add((x, y))
    return mask - inner, inner


def emblem_svg():
    mask = shield_mask()
    outline, rest = ring(mask)
    gold, rest = ring(rest)
    dark, lava = ring(rest)
    px = {}
    for p in outline: px[p] = PAL["k"]
    for p in gold: px[p] = PAL["g"]
    for p in dark: px[p] = PAL["d"]
    h = len(ROWS)
    for (x, y) in lava:
        t = y / (h - 1)
        # Ondas sutiles para que la lava no sea un degradado plano
        jitter = 1 if (x * 7 + y * 3) % 11 == 0 else 0
        idx = min(len(LAVA) - 1, int(t * (len(LAVA) - 1)) + jitter)
        px[(x, y)] = LAVA[idx]
    # Número 4 con sombra
    ox, oy = (W - len(FOUR[0])) // 2, 5
    for y, row in enumerate(FOUR):
        for x, c in enumerate(row):
            if c == "#":
                shadow = (ox + x + 1, oy + y + 1)
                if shadow in lava:
                    px[shadow] = PAL["s"]
    for y, row in enumerate(FOUR):
        for x, c in enumerate(row):
            if c == "#":
                px[(ox + x, oy + y)] = PAL["w"]
    rects = "".join(f'<rect x="{x}" y="{y}" width="1" height="1" fill="{c}"/>' for (x, y), c in sorted(px.items()))
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {h}" '
            f'shape-rendering="crispEdges">{rects}</svg>')


# ---------------- Paisaje ----------------
def ridge(width, base, amp, step, seed):
    rnd = random.Random(seed)
    pts, y = [], base
    for x in range(0, width + step, step):
        y += rnd.choice([-2, -1, -1, 0, 1, 1, 2]) * rnd.randint(2, amp)
        y = max(base - amp * 5, min(base + amp * 2, y))
        pts.append((x, y))
    d = f"M0 {pts[0][1]}"
    for i, (x, y) in enumerate(pts):
        if i:
            d += f" H{x} V{y}"
    d += f" H{width} V400 H0 Z"
    return d


def landscape_svg():
    w = 1600
    layers = [
        (ridge(w, 175, 18, 48, 4), "#2c0e08"),
        (ridge(w, 240, 14, 32, 9), "#1d0805"),
        (ridge(w, 300, 10, 24, 17), "#120503"),
    ]
    paths = "".join(f'<path d="{d}" fill="{c}"/>' for d, c in layers)
    # Grietas de lava en la capa más cercana
    rnd = random.Random(3)
    cracks = ""
    for _ in range(26):
        x = rnd.randint(0, w // 8) * 8
        y = rnd.randint(330, 392) // 4 * 4
        cracks += f'<rect x="{x}" y="{y}" width="{rnd.choice([8, 16, 24, 32])}" height="4" fill="url(#lv)"/>'
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} 400" preserveAspectRatio="xMidYMax slice" '
            f'shape-rendering="crispEdges"><defs><linearGradient id="lv" x1="0" x2="1">'
            f'<stop offset="0" stop-color="#ff6a1a"/><stop offset="1" stop-color="#ffc845"/></linearGradient></defs>'
            f'{paths}{cracks}</svg>')


if __name__ == "__main__":
    ASSETS.mkdir(exist_ok=True)
    (ASSETS / "emblem.svg").write_text(emblem_svg())
    (ASSETS / "landscape.svg").write_text(landscape_svg())
    print("Listo: assets/emblem.svg, assets/landscape.svg")
