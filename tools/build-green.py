# -*- coding: utf-8 -*-
"""从配准卫星影像生成绿地数据。

输出：
  _ref/green-v2.json   草坪/林下地面多边形（outer + holes，世界坐标，米）
  _ref/landscape-v2.json 的 trees  校内（非山）树改为按树冠采样（原来是对全部植被做网格采样，
                        草坪上也会长树）；山上和校外的树保持不变
  _ref/refs/gs-green.jpg  核对图（绿地多边形 + 树）

数据源：tools/mark/satellite.png（配准见 _ref/campus-mark.json：x=(px-tc0)*mpp，z=(py-tc1)*mpp）
运行：python tools/build-green.py
"""
import json
import numpy as np
from PIL import Image, ImageDraw

Image.MAX_IMAGE_PIXELS = None
ROOT = r'D:\vibe coding\数字校园'

mark = json.load(open(ROOT + r'\_ref\campus-mark.json', encoding='utf-8'))
MPP, TC = mark['mpp'], mark['track_center']
land = json.load(open(ROOT + r'\_ref\landscape-v2.json', encoding='utf-8'))
bjson = json.load(open(ROOT + r'\_ref\buildings-v2.json', encoding='utf-8'))
blds = bjson['buildings']
BOUNDARY = bjson['meta']['boundary_m']
HILL_BOXES = [(288, 600, -181, 200), (120, 361, -390, -181)]

sat = Image.open(ROOT + r'\tools\mark\satellite.png').convert('RGB')
bp = mark['boundary_px']
X0 = int(min(p[0] for p in bp)) - 20
X1 = int(max(p[0] for p in bp)) + 20
Y0 = int(min(p[1] for p in bp)) - 20
Y1 = int(max(p[1] for p in bp)) + 20


def w2p(x, z):
    return (x / MPP + TC[0] - X0, z / MPP + TC[1] - Y0)


def p2w(px, py):
    return ((px + X0 - TC[0]) * MPP, (py + Y0 - TC[1]) * MPP)


crop = np.asarray(sat.crop((X0, Y0, X1, Y1)), dtype=np.float32) / 255.0
H, W, _ = crop.shape
r, g, b = crop[..., 0], crop[..., 1], crop[..., 2]
mx = crop.max(axis=2)
mn = crop.min(axis=2)
satv = np.where(mx > 0, (mx - mn) / np.maximum(mx, 1e-6), 0)
green = (g > r * 1.06) & (g > b * 1.06) & (satv > 0.10) & (mx > 0.08)

# 纹理：7x7 窗口（约 3.6m）亮度标准差。树冠粗糙，草坪平滑。
gray = crop.mean(axis=2)
k = 3
pad = np.pad(gray, k, mode='edge')
win = np.stack([pad[i:i + H, j:j + W] for i in range(2 * k + 1) for j in range(2 * k + 1)], axis=0)
std = win.std(axis=0)
TEX = float(np.percentile(std[green], 50))


def box_sum(a, k):
    a = np.pad(a.astype(np.int32), k, mode='constant')
    c = np.pad(a, ((1, 0), (1, 0)), mode='constant').cumsum(0).cumsum(1)
    n = 2 * k + 1
    return c[n:, n:] - c[:-n, n:] - c[n:, :-n] + c[:-n, :-n]


def dilate(a, k):
    return box_sum(a, k) > 0


def erode(a, k):
    return box_sum(a, k) == (2 * k + 1) ** 2


def raster(fn):
    im = Image.new('L', (W, H), 0)
    fn(ImageDraw.Draw(im))
    return np.asarray(im) > 0


def poly(d, pts, fill=255):
    d.polygon([w2p(x, z) for x, z in pts], fill=fill)


def stadium(t, grow=0.0):
    """与 Landscape.stadiumShape 一致的体育场形（长轴沿局部 z），再按 track.rotation 旋转。"""
    w, dp = t['width'] + grow, t['depth'] + grow
    rad, straight = w / 2, max(dp - w, 0) / 2
    pts = []
    for i in range(25):
        a = np.pi * i / 24
        pts.append((rad * np.cos(a), straight + rad * np.sin(a)))
    for i in range(25):
        a = np.pi + np.pi * i / 24
        pts.append((rad * np.cos(a), -straight + rad * np.sin(a)))
    th = np.deg2rad(t.get('rotation') or 0)
    c, s = np.cos(th), np.sin(th)
    return [(t['x'] + x * c - z * s, t['z'] + x * s + z * c) for x, z in pts]


def ellipse(x, z, w, d, n=40):
    return [(x + w / 2 * np.cos(2 * np.pi * i / n), z + d / 2 * np.sin(2 * np.pi * i / n)) for i in range(n)]


def rect(x, z, length, depth, rot, n=4):
    th = np.deg2rad(rot or 0)
    c, s = np.cos(th), np.sin(th)
    pts = [(-length / 2, -depth / 2), (length / 2, -depth / 2), (length / 2, depth / 2), (-length / 2, depth / 2)]
    return [(x + px * c - pz * s, z + px * s + pz * c) for px, pz in pts]


inside = raster(lambda d: poly(d, BOUNDARY))


def draw_roads(d, grow):
    for road in land['roads']:
        pts = [w2p(x, z) for x, z in road['points']]
        d.line(pts, fill=255, width=max(1, int(round((road['width'] + grow) / MPP))), joint='curve')


ex_road = raster(lambda d: draw_roads(d, 1.0))
ex_road_tree = raster(lambda d: draw_roads(d, 1.5))
ex_bld = raster(lambda d: [poly(d, bd['polygon']) for bd in blds])
ex_bld = dilate(ex_bld, 1)


def draw_grounds(d):
    for c in land['courts']:
        poly(d, c['polygon'])
    for t in land['tracks']:
        poly(d, stadium(t, 8.0))
    for wt in land['water']:
        poly(d, ellipse(wt['x'], wt['z'], wt['width'], wt['depth']))
    gs = land.get('grandstand')
    if gs:
        poly(d, rect(gs['x'], gs['z'], gs['length'], gs['depth'], gs.get('rotation')))


ex_ground = dilate(raster(draw_grounds), 1)

# ---------- 绿地掩膜 ----------
lawn = green & inside & ~ex_road & ~ex_bld & ~ex_ground
lawn = dilate(erode(lawn, 1), 1)      # 开运算去碎斑
lawn = erode(dilate(lawn, 2), 2)      # 闭运算补小洞

# ---------- 矢量化（2x2 下采样到约 1.04m 格子） ----------
ds = lawn[: H // 2 * 2, : W // 2 * 2].reshape(H // 2, 2, W // 2, 2).mean(axis=(1, 3)) > 0.5
h2, w2 = ds.shape


def trace(mask):
    m = np.pad(mask, 1, mode='constant')
    up, dn = ~m[:-2, 1:-1], ~m[2:, 1:-1]
    lf, rt = ~m[1:-1, :-2], ~m[1:-1, 2:]
    nxt = {}
    for cond, (ox, oy), (dx, dy) in (
        (mask & up, (0, 0), (1, 0)),
        (mask & rt, (1, 0), (1, 1)),
        (mask & dn, (1, 1), (0, 1)),
        (mask & lf, (0, 1), (0, 0)),
    ):
        ys, xs = np.nonzero(cond)
        for i, j in zip(ys.tolist(), xs.tolist()):
            nxt.setdefault((j + ox, i + oy), []).append((j + dx, i + dy))
    loops = []
    while nxt:
        start = next(iter(nxt))
        cur, loop = start, [start]
        while True:
            outs = nxt.get(cur)
            if not outs:
                break
            nx = outs.pop()
            if not outs:
                del nxt[cur]
            cur = nx
            if cur == start:
                break
            loop.append(cur)
        if len(loop) >= 4:
            a = np.asarray(loop, dtype=np.float64)
            x, y = a[:, 0], a[:, 1]
            loops.append((loop, 0.5 * float(np.sum(x * np.roll(y, -1) - np.roll(x, -1) * y))))
    return loops


def simplify(pts, tol):
    a = np.asarray(pts, dtype=np.float64)
    n = len(a)
    if n <= 6:
        return a
    a2 = np.vstack([a, a[:1]])
    d = np.hypot(a[:, 0] - a[0, 0], a[:, 1] - a[0, 1])
    kk = int(np.argmax(d))
    keep = np.zeros(n + 1, bool)
    keep[0] = keep[kk] = keep[n] = True
    stack = [(0, kk), (kk, n)]
    while stack:
        s, e = stack.pop()
        if e - s < 2:
            continue
        p, q = a2[s], a2[e]
        v = q - p
        L = float(np.hypot(*v))
        seg = a2[s + 1:e]
        if L < 1e-9:
            dist = np.hypot(seg[:, 0] - p[0], seg[:, 1] - p[1])
        else:
            dist = np.abs(v[0] * (seg[:, 1] - p[1]) - v[1] * (seg[:, 0] - p[0])) / L
        i = int(np.argmax(dist))
        if dist[i] > tol:
            m = s + 1 + i
            keep[m] = True
            stack += [(s, m), (m, e)]
    return a2[:-1][keep[:-1]]


def pip(pt, poly_pts):
    x, y = pt
    c = False
    n = len(poly_pts)
    for i in range(n):
        x1, y1 = poly_pts[i]
        x2, y2 = poly_pts[(i + 1) % n]
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
            c = not c
    return c


def smooth(pts, n=2):
    a = np.asarray(pts, dtype=np.float64)
    for _ in range(n):
        a = (np.roll(a, 1, axis=0) + 2 * a + np.roll(a, -1, axis=0)) / 4
    return a


CELL = MPP * 2
MIN_AREA = 60.0


def vectorize(mask):
    ds = mask[: H // 2 * 2, : W // 2 * 2].reshape(H // 2, 2, W // 2, 2).mean(axis=(1, 3)) > 0.5
    loops = trace(ds)
    outers = [(lp, ar) for lp, ar in loops if ar > 0]
    holes = [(lp, ar) for lp, ar in loops if ar < 0]
    out = []
    for lp, ar in outers:
        if ar * CELL * CELL < MIN_AREA:
            continue
        outer = simplify([p2w(2 * x, 2 * y) for x, y in smooth(lp)], 1.5)
        if len(outer) < 3:
            continue
        hs = []
        for hlp, har in holes:
            if abs(har) * CELL * CELL < 12.0:
                continue
            if pip(hlp[0], lp):
                hpts = simplify([p2w(2 * x, 2 * y) for x, y in smooth(hlp)], 1.5)
                if len(hpts) >= 3:
                    hs.append([[round(float(x), 2), round(float(z), 2)] for x, z in hpts])
        out.append({
            'area': round(ar * CELL * CELL, 1),
            'outer': [[round(float(x), 2), round(float(z), 2)] for x, z in outer],
            'holes': hs,
        })
    out.sort(key=lambda p: -p['area'])
    return out


# 两处绿山范围（与 tools/build-campus-hills.py 的 HILLS 一致）
hill = np.zeros((H, W), bool)
for x0, x1, z0, z1 in HILL_BOXES:
    (ax, ay), (bx, by) = w2p(x0, z0), w2p(x1, z1)
    hill[max(int(ay), 0):int(by), max(int(ax), 0):int(bx)] = True

# lawns：全部绿地（默认模式用，山上是平的林下地面）
# lawnsFlat：只含山外的平地绿地（坡面模式用，山上由地形 hillGrass 着色，平面草坪会被山体盖住）
lawns = vectorize(lawn)
lawns_flat = vectorize(lawn & ~hill)

# ---------- 校内树：按树冠（粗糙植被）采样 ----------
canopy = green & (std >= TEX) & inside & ~ex_road_tree & ~ex_bld & ~ex_ground
canopy &= ~hill

def in_campus(x, z):
    c = False
    n = len(BOUNDARY)
    for i in range(n):
        x1, z1 = BOUNDARY[i]
        x2, z2 = BOUNDARY[(i + 1) % n]
        if (z1 > z) != (z2 > z) and x < (x2 - x1) * (z - z1) / (z2 - z1) + x1:
            c = not c
    return c


def on_hill(x, z):
    return any(x0 <= x <= x1 and z0 <= z <= z1 for x0, x1, z0, z1 in HILL_BOXES)


GRID = 8.0
R_WIN = 4.0
new_trees = []
xs = np.arange(-200, 700, GRID)
zs = np.arange(-570, 545, GRID)
for gx in xs:
    for gz in zs:
        # 用精确的点在多边形内判定（栅格掩膜在边界上会差一两个像素，重复运行会产生重复树）
        if not in_campus(gx, gz) or on_hill(gx, gz):
            continue
        px, py = w2p(gx, gz)
        i0, i1 = int(py - R_WIN / MPP), int(py + R_WIN / MPP) + 1
        j0, j1 = int(px - R_WIN / MPP), int(px + R_WIN / MPP) + 1
        if i0 < 0 or j0 < 0 or i1 > H or j1 > W:
            continue
        frac = float(canopy[i0:i1, j0:j1].mean())
        if frac > 0.4:
            new_trees.append([round(float(gx), 1), round(float(gz), 1), round(6.0 + 3.0 * frac, 1)])


old = land['trees']
kept = [t for t in old if not (in_campus(t[0], t[1]) and not on_hill(t[0], t[1]))]
removed = len(old) - len(kept)
land['trees'] = kept + new_trees
json.dump(land, open(ROOT + r'\_ref\landscape-v2.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
json.dump({
    'meta': {
        'source': 'tools/mark/satellite.png',
        'mpp': MPP,
        'note': '绿地多边形：卫星植被掩膜（绿度+纹理平滑）∩ 校园边界 − 楼/路/球场/田径场/水体；世界坐标 [x,z] 米',
        'tex_threshold': round(TEX, 4),
    },
    'lawns': lawns,
    'lawnsFlat': lawns_flat,
}, open(ROOT + r'\_ref\green-v2.json', 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))

# ---------- 核对图 ----------
scale = 0.42
vis = Image.fromarray((crop * 255).astype(np.uint8)).resize((int(W * scale), int(H * scale)), Image.LANCZOS)
d = ImageDraw.Draw(vis)
for p in lawns:
    o = [(w2p(x, z)[0] * scale, w2p(x, z)[1] * scale) for x, z in p['outer']]
    d.line(o + o[:1], fill=(255, 255, 0), width=1)
    for hl in p['holes']:
        hp = [(w2p(x, z)[0] * scale, w2p(x, z)[1] * scale) for x, z in hl]
        d.line(hp + hp[:1], fill=(255, 120, 0), width=1)
for x, z, rad in new_trees:
    px, py = w2p(x, z)
    rr = 3.4 * (rad / 7.0) / MPP * scale
    d.ellipse([px * scale - rr, py * scale - rr, px * scale + rr, py * scale + rr], outline=(255, 0, 255))
for x, z, rad in kept:
    px, py = w2p(x, z)
    rr = 3.4 * (rad / 7.0) / MPP * scale
    d.ellipse([px * scale - rr, py * scale - rr, px * scale + rr, py * scale + rr], outline=(0, 255, 255))
vis.save(ROOT + r'\_ref\refs\gs-green.jpg', quality=82)

total = sum(p['area'] for p in lawns)
verts = sum(len(p['outer']) + sum(len(hh) for hh in p['holes']) for p in lawns)
print('纹理阈值 %.4f' % TEX)
print('绿地多边形 %d 块，总面积 %.0f m²，顶点 %d，洞 %d' % (len(lawns), total, verts, sum(len(p['holes']) for p in lawns)))
print('其中平地绿地 %d 块 %.0f m²（坡面模式用）' % (len(lawns_flat), sum(p['area'] for p in lawns_flat)))
print('树：保留 %d（原 %d，删校内非山 %d）+ 新增校内树冠 %d = %d' % (len(kept), len(old), removed, len(new_trees), len(land['trees'])))
