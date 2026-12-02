#!/usr/bin/env python3
"""Turn studio product photos (img/raw) into:
  img/tex/<key>.jpg     - tight crop of the bottle, used as the 3D texture
  img/thumb/<key>.jpg   - 3:4 thumbnail on the studio background
  data/profiles.json    - silhouette radius per height, so the 3D bottle has the real shape
Usage: python3 tools/process_images.py
"""
import json
from pathlib import Path
from statistics import median

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
RAW, TEX, THUMB = ROOT / "img/raw", ROOT / "img/tex", ROOT / "img/thumb"
N = 120  # profile samples
WORK_W = 800
T = 40  # foreground threshold (sum of channel diffs)


def analyse(path):
    im = Image.open(path).convert("RGB")
    scale = WORK_W / im.width
    sm = im.resize((WORK_W, round(im.height * scale)), Image.LANCZOS)
    W, H = sm.size
    px = sm.load()
    rows = []
    x0, x1 = int(W * 0.22), int(W * 0.78)
    for y in range(H):
        span = [px[x, y] for x in range(x0, x1, 3)]
        bg = tuple(median(c[i] for c in span) for i in range(3))
        fg = [x for x in range(x0, x1) if sum(abs(px[x, y][i] - bg[i]) for i in range(3)) > T]
        rows.append(fg if len(fg) >= 4 else None)
    # bottle centre = median of row medians where many pixels are foreground
    gcx = median(median(r) for r in rows if r and len(r) > 20)

    def cluster(fg):
        segs, cur = [], [fg[0]]
        for x in fg[1:]:
            if x - cur[-1] > 30:
                segs.append(cur); cur = [x]
            else:
                cur.append(x)
        segs.append(cur)
        best = min(segs, key=lambda sg: 0 if sg[0] <= gcx <= sg[-1] else min(abs(sg[0] - gcx), abs(sg[-1] - gcx)))
        if not (best[0] - 40 <= gcx <= best[-1] + 40):
            return None
        return (best[0], best[-1])

    rows = [cluster(r) if r else None for r in rows]
    widths = [(r[1] - r[0]) if r else 0 for r in rows]
    ws = sorted(w for w in widths if w > 0)
    maxw = ws[int(len(ws) * 0.8)]
    top = next(y for y, w in enumerate(widths) if w > 6)
    # bottom: last row whose width is a real part of the bottle (reflections are faint/narrow)
    bottom = max(y for y, w in enumerate(widths) if maxw * 0.6 < w < maxw * 1.3)
    centers = [(r[0] + r[1]) / 2 for r in rows[top:bottom] if r]
    cx = median(centers)
    radii = []
    for y in range(top, bottom + 1):
        r = rows[y]
        radii.append(max(abs(r[0] - cx), abs(r[1] - cx)) if r else 0)
    # clamp outliers: no row can be wider than the bottle body (lower 55%)
    body = sorted(r for r in radii[int(len(radii) * 0.45):] if r > 0)
    cap = body[len(body) // 2] * 1.1
    radii = [min(r, cap) for r in radii]
    # median smoothing
    sm_r = [median(radii[max(0, i - 4):i + 5]) for i in range(len(radii))]
    maxr = max(sm_r)
    prof = []
    for k in range(N):  # bottom -> top
        y = round((len(sm_r) - 1) * (1 - k / (N - 1)))
        prof.append(round(sm_r[y] / maxr, 4))
    # Enforce a real bottle shape: straight body, then never wider going up (except a lip at the top).
    # Clear-glass photos are low contrast, so raw widths can dip or bulge.
    n = len(prof)
    raw = prof[:]
    last_wide = max([k for k in range(int(n * 0.85)) if raw[k] >= 0.85] or [int(n * 0.6)])
    topv = sorted(v for v in raw[int(n * 0.78):] if v > 0.15)
    neck = topv[len(topv) // 2] if topv else 0.33
    for k in range(n):
        if k <= last_wide:
            prof[k] = 1.0 if k > 1 else max(raw[k], 0.93)
        elif k < n - 4:
            prof[k] = min(max(raw[k], neck * 0.92), prof[k - 1])
        else:
            prof[k] = min(max(raw[k], neck * 0.92), neck * 1.12)
    prof = [round(max(p, 0.08), 4) for p in prof]
    hpx = bottom - top
    box = ((cx - maxr) / scale, top / scale, (cx + maxr) / scale, bottom / scale)
    return im, box, {"aspect": round(2 * maxr / hpx, 4), "r": prof}


def main():
    TEX.mkdir(parents=True, exist_ok=True)
    THUMB.mkdir(parents=True, exist_ok=True)
    profiles = {}
    for f in sorted(RAW.iterdir()):
        if f.suffix.lower() not in (".jpg", ".png") or f.stem == "maia_double_box":
            continue
        im, box, prof = analyse(f)
        profiles[f.stem] = prof
        tex = im.crop(tuple(round(v) for v in box))
        tex = tex.resize((max(8, round(1024 * tex.width / tex.height)), 1024), Image.LANCZOS)
        tex.save(TEX / f"{f.stem}.jpg", quality=88)
        # thumbnail: 3:4 around the bottle with breathing room
        l, t, r, b = box
        h = (b - t) * 1.16
        w = h * 0.75
        cx, cy = (l + r) / 2, (t + b) / 2
        th = im.crop((round(cx - w / 2), round(cy - h / 2), round(cx + w / 2), round(cy + h / 2)))
        th.resize((300, 400), Image.LANCZOS).save(THUMB / f"{f.stem}.jpg", quality=84)
        print(f.stem, "aspect", prof["aspect"])
    (ROOT / "data/profiles.json").write_text(json.dumps(profiles))


if __name__ == "__main__":
    main()
