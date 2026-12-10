# -*- coding: utf-8 -*-
"""校内两处绿山：在水平底子（校内 y=0）上叠加真实起伏。

输入（全部是现有数据，不引入新的外部数据源）：
  src/campus/campusDtm.js      tools/build-campus-dtm.py 生成的校内真实地面（DTM，31.5m 粗网格）
  _ref/buildings-v2.json       楼栋轮廓（哪些楼必须压在平地上、哪三栋建在山上）
  _ref/landscape-v2.json       树（判林地）、水体/田径场/球场
  校园地图 _ref/refs/plan-map.jpg 上标注的两处「绿山」（人工读图后转成场景坐标的包围盒）

输出：src/campus/campusHills.js —— 抬升场（分米，>=0），网格比 DTM 细 4 倍（≈7.87m）

做法：
  1. 山体 = max(0, DTM - 拟合平面) × 林地掩膜 × 包围盒 —— 在 31.5m 粗网格上算好再双三次放大，
     形状/走向/山顶高度与旧版一致（旧版只是把同一张粗网格在运行时双线性抹开）。
  2. 楼坪组：U02/U03/U04（本来就建在山上）+ 紧挨着它们的球场（TN17/BK18 离琴房只有 17m，
     不可能一边在山上一边在平地上）合成一组，整组一个水平标高（轮廓内抬升中位数），
     轮廓外 PAD_FLAT 内整块水平，再过渡回周围山体。楼坪周围把被林地掩膜/包围盒压掉的
     自然山体还原回来（还原圈 PAD_RESTORE），否则楼坪会变成一座孤台。
  3. 咬平：其余所有楼 + 不在山上的球场/田径场/水体，轮廓外 FLAT_R 内强制 0，
     再用 FLAT_BLEND 过渡回山体 —— 这些东西本来就在平地上，不许被山抬起来。
     咬平在楼坪之后生效，楼坪永远压不过它。
  4. 不再有台地（球场/田径场/水体不再被抬成 DTM 中位数的平台），不再有 110m 的还原圈。

注意：运行时平面已按要求归零（TERRAIN_CAMPUS_PLANE = [0,0,0]，整片校园水平）。
本脚本仍按拟合平面算残差 —— 与旧版一致，绿山相对地面的高度不变。
"""
import base64
import json
import os
import re
import sys

import numpy as np

sys.stdout.reconfigure(encoding='utf-8')
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# 平面坡面（第 3 步稳健拟合，与旧版一致，只用来算残差）：
#   h = c + ax*x + az*z
PLANE_C, PLANE_AX, PLANE_AZ = -8.004, 0.027340, 0.007151

# 两处绿山包围盒（场景坐标，米）。来源：校园地图标注 → 地图/场景仿射拟合（残差中位 23m）
#   绿山1：地图绿地区 x 288..573, z -56..180；含 DTM 实测山顶 (431,24) 与东侧球场
#   绿山2：地图绿地区 x 125..361, z -335..-136；含 DTM 实测山脊 (314,-327)
HILLS = [
    ('绿山1', 288.0, 600.0, -181.0, 200.0),
    ('绿山2', 120.0, 361.0, -390.0, -181.0),
]
EDGE = 50.0        # 包围盒边缘渐隐宽度
TREE_R = 35.0      # 林地密度统计半径
TREE_LO, TREE_HI = 3.0, 10.0   # 35m 内树棵数 → 掩膜 smoothstep

FINE = 4           # 粗网格每格细分份数：31.5m → 7.87m
FLAT_R = 20.0      # 楼/球场轮廓外这么宽强制压到 0（= 8m 外圈 + 一格余量，保证双线性插值后仍是 0）
FLAT_BLEND = 20.0  # 再往外这么宽过渡回山体
PAD_FLAT = 20.0    # 楼坪：轮廓外这么宽整块水平（同样覆盖 8m 外圈）
PAD_BLEND = 50.0   # 楼坪向外过渡到周围山体（要够缓：太陡地面三角面会比 heightAt 高几十厘米，把路面顶穿）
PAD_RESTORE = 70.0 # 楼坪周围还原自然山体的宽度（防止楼坪变成孤台）
COURT_FLAT = 8.0   # 跟着楼坪走的球场：轮廓外这么宽整块水平
COURT_BLEND = 20.0
GROUP_DIST = 45.0  # 离楼坪这么近的球场并入楼坪组
PAD_IDS = ('U02', 'U03', 'U04')   # 本来就建在山上的三栋


def load_dtm():
    txt = open(os.path.join(ROOT, 'src', 'campus', 'campusDtm.js'), encoding='utf-8').read()

    def num(name):
        return float(re.search(name + r'\s*=\s*(-?[\d.]+)', txt).group(1))

    x0, z0 = num('CAMPUS_DTM_X0'), num('CAMPUS_DTM_Z0')
    step, nx, nz = num('CAMPUS_DTM_STEP'), int(num('CAMPUS_DTM_NX')), int(num('CAMPUS_DTM_NZ'))
    b64 = re.search(r"CAMPUS_DTM_B64\s*=\s*'([^']+)'", txt).group(1)
    h = np.frombuffer(base64.b64decode(b64), dtype='<i2').astype(float).reshape(nz, nx) / 10.0
    return x0, z0, step, nx, nz, h


def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0.0, 1.0)
    return t * t * (3 - 2 * t)


def upsample_cubic(a, f):
    """Catmull-Rom 放大 f 倍（节点值原样保留），并夹在相邻两节点之间防止过冲。"""
    def axis(arr):
        n = arr.shape[0]
        out = np.zeros(((n - 1) * f + 1, arr.shape[1]))
        for i in range((n - 1) * f + 1):
            p = i / f
            i0 = min(int(np.floor(p)), n - 2)
            t = p - i0
            idx = [max(0, i0 - 1), i0, i0 + 1, min(n - 1, i0 + 2)]
            w = [-0.5 * t ** 3 + t ** 2 - 0.5 * t,
                 1.5 * t ** 3 - 2.5 * t ** 2 + 1.0,
                 -1.5 * t ** 3 + 2.0 * t ** 2 + 0.5 * t,
                 0.5 * t ** 3 - 0.5 * t ** 2]
            v = sum(w[k] * arr[idx[k]] for k in range(4))
            lo = np.minimum(arr[i0], arr[i0 + 1])
            hi = np.maximum(arr[i0], arr[i0 + 1])
            out[i] = np.clip(v, lo, hi)
        return out

    return axis(axis(a).T).T


def blur3(a):
    k = np.array([1.0, 2.0, 1.0]) / 4.0
    pad = np.pad(a, 1, mode='edge')
    out = np.zeros_like(a)
    nz, nx = a.shape
    for i in range(3):
        for j in range(3):
            out += k[i] * k[j] * pad[i:i + nz, j:j + nx]
    return out


def distance_to_polygon(X, Z, poly):
    """网格点到多边形的距离（内部为 0）。"""
    d = np.full(X.shape, np.inf)
    n = len(poly)
    for i in range(n):
        ax, az = poly[i]
        bx, bz = poly[(i + 1) % n]
        dx, dz = bx - ax, bz - az
        t = np.clip(((X - ax) * dx + (Z - az) * dz) / (dx * dx + dz * dz or 1.0), 0.0, 1.0)
        d = np.minimum(d, np.hypot(X - (ax + t * dx), Z - (az + t * dz)))
    inside = np.zeros(X.shape, dtype=bool)
    for i in range(n):
        ax, az = poly[i]
        bx, bz = poly[(i + 1) % n]
        cond = (az > Z) != (bz > Z)
        dz = (bz - az) or 1e-9
        cross = (bx - ax) * (Z - az) / dz + ax
        inside ^= cond & (X < cross)
    return np.where(inside, 0.0, d)


def building_rings(b):
    return [p[0] for p in b['parts']] if b.get('parts') else [b['polygon']]


def ring_distance(X, Z, rings):
    dist = np.full(X.shape, np.inf)
    for ring in rings:
        dist = np.minimum(dist, distance_to_polygon(X, Z, np.array(ring, dtype=float)))
    return dist


def stadium_polygon(width, depth, segments=24):
    """与 Landscape.js 的 stadiumShape 一致：长轴沿局部 z，两端半圆。返回局部 (x, z) 点。"""
    r = width / 2
    straight = max(depth / 2 - r, 0.0)
    pts = [(r, -straight)]
    for i in range(1, segments + 1):
        a = -np.pi * (i / segments)
        pts.append((r * np.cos(a), -straight + r * np.sin(a)))
    for i in range(segments + 1):
        a = np.pi - np.pi * (i / segments)
        pts.append((r * np.cos(a), straight + r * np.sin(a)))
    return [(x, -y) for x, y in pts]      # shape 的 y 经 rotateX(-π/2) 后变成 -z


def ellipse_polygon(width, depth, segments=48):
    return [(width / 2 * np.cos(2 * np.pi * i / segments), depth / 2 * np.sin(2 * np.pi * i / segments))
            for i in range(segments)]


def to_world(local, x, z, theta):
    """局部 (lx, lz) 绕 y 轴转 theta 后平移到 (x, z) —— 与 three.js 的 rotation.y 一致。"""
    c, s = np.cos(theta), np.sin(theta)
    return [(x + lx * c + lz * s, z - lx * s + lz * c) for lx, lz in local]


def landscape_shapes(land):
    """球场 / 田径场（含缓冲带）/ 水体 的世界坐标多边形。"""
    out = []
    for court in land.get('courts', []):
        out.append((court['id'], np.array(court['polygon'], dtype=float)))
    for track in land.get('tracks', []):
        theta = -np.deg2rad(track.get('rotation') or 0.0)
        local = stadium_polygon(track['width'] + 8, track['depth'] + 8)
        out.append(('田径场', np.array(to_world(local, track['x'], track['z'], theta), dtype=float)))
    for i, pond in enumerate(land.get('water', [])):
        theta = -np.deg2rad(pond.get('rotation') or 0.0)
        local = ellipse_polygon(pond['width'], pond['depth'])
        out.append(('水体%d' % (i + 1), np.array(to_world(local, pond['x'], pond['z'], theta), dtype=float)))
    return out


def boundary_points(poly, step=4.0):
    pts = []
    n = len(poly)
    for i in range(n):
        ax, az = poly[i]
        bx, bz = poly[(i + 1) % n]
        k = max(1, int(np.hypot(bx - ax, bz - az) / step))
        for j in range(k):
            t = j / k
            pts.append((ax + (bx - ax) * t, az + (bz - az) * t))
    return np.array(pts)


def point_to_poly_distance(p, poly):
    px, pz = p
    best = np.inf
    n = len(poly)
    for i in range(n):
        ax, az = poly[i]
        bx, bz = poly[(i + 1) % n]
        dx, dz = bx - ax, bz - az
        t = min(1.0, max(0.0, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz or 1.0)))
        best = min(best, float(np.hypot(px - (ax + t * dx), pz - (az + t * dz))))
    return best


def shape_distance(a, b):
    """两个多边形之间的最小距离（互相采样边界）。"""
    best = np.inf
    for p in boundary_points(a):
        best = min(best, point_to_poly_distance(p, b))
    for p in boundary_points(b):
        best = min(best, point_to_poly_distance(p, a))
    return best


def bilinear(grid, nx, nz, x0, z0, step, x, z):
    fx = min(nx - 1.0001, max(0.0, (x - x0) / step))
    fz = min(nz - 1.0001, max(0.0, (z - z0) / step))
    i = int(np.floor(fx))
    j = int(np.floor(fz))
    u, v = fx - i, fz - j
    return ((grid[j, i] * (1 - u) + grid[j, i + 1] * u) * (1 - v)
            + (grid[j + 1, i] * (1 - u) + grid[j + 1, i + 1] * u) * v)


def point_in_ring(x, z, ring):
    inside = False
    n = len(ring)
    for i in range(n):
        xi, zi = ring[i]
        xj, zj = ring[i - 1]
        if (zi > z) != (zj > z) and x < (xj - xi) * (z - zi) / ((zj - zi) or 1e-9) + xi:
            inside = not inside
    return inside


def distance_to_ring(x, z, ring):
    best = np.inf
    n = len(ring)
    for i in range(n):
        ax, az = ring[i - 1]
        bx, bz = ring[i]
        dx, dz = bx - ax, bz - az
        t = min(1.0, max(0.0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz or 1.0)))
        best = min(best, float(np.hypot(x - (ax + t * dx), z - (az + t * dz))))
    return best


def predict_lift(grid, nx, nz, x0, z0, step, rings, ring_max=8.0, inner=6.0):
    """照 Terrain.js 的 footprintRange 算一栋楼的地坪高度（运行时的抬升量）。"""
    hi = -np.inf
    lo = np.inf
    for ring in rings:
        xs = [p[0] for p in ring]
        zs = [p[1] for p in ring]
        for px, pz in ring:
            h = bilinear(grid, nx, nz, x0, z0, step, px, pz)
            hi, lo = max(hi, h), min(lo, h)
        z = min(zs) - ring_max
        while z <= max(zs) + ring_max:
            x = min(xs) - ring_max
            while x <= max(xs) + ring_max:
                if point_in_ring(x, z, ring):
                    h = bilinear(grid, nx, nz, x0, z0, step, x, z)
                    hi, lo = max(hi, h), min(lo, h)
                elif distance_to_ring(x, z, ring) <= ring_max:
                    hi = max(hi, bilinear(grid, nx, nz, x0, z0, step, x, z))
                x += inner
            z += inner
    return (0.0, 0.0) if not np.isfinite(hi) else (lo, hi)


def main():
    x0, z0, step, nx, nz, dtm = load_dtm()
    land = json.load(open(os.path.join(ROOT, '_ref', 'landscape-v2.json'), encoding='utf-8'))
    bld = json.load(open(os.path.join(ROOT, '_ref', 'buildings-v2.json'), encoding='utf-8'))['buildings']
    trees = np.array([[t[0], t[1]] for t in land['trees']], dtype=float)

    # ── 1. 粗网格上的山体（与旧版同一套掩膜，保证形状/走向/山顶不变） ──────────
    xs = x0 + np.arange(nx) * step
    zs = z0 + np.arange(nz) * step
    X, Z = np.meshgrid(xs, zs)
    res = dtm - (PLANE_C + PLANE_AX * X + PLANE_AZ * Z)

    count = np.zeros((nz, nx))
    for j in range(nz):
        d = np.hypot(trees[:, 0][None, :] - xs[:, None], trees[:, 1][None, :] - zs[j])
        count[j] = (d <= TREE_R).sum(axis=1)
    tree_mask = smoothstep(TREE_LO, TREE_HI, count)

    bbox = np.zeros((nz, nx))
    for name, bx0, bx1, bz0, bz1 in HILLS:
        inside = np.minimum(np.minimum(X - bx0, bx1 - X), np.minimum(Z - bz0, bz1 - Z))
        bbox = np.maximum(bbox, smoothstep(0.0, EDGE, inside))

    coarse = blur3(np.maximum(0.0, res) * tree_mask * bbox)   # 旧版去掉台地/楼坪后的山体

    # ── 2. 放大到细网格 ────────────────────────────────────────────────────
    step_f = step / FINE
    nx_f, nz_f = (nx - 1) * FINE + 1, (nz - 1) * FINE + 1
    xs_f = x0 + np.arange(nx_f) * step_f
    zs_f = z0 + np.arange(nz_f) * step_f
    Xf, Zf = np.meshgrid(xs_f, zs_f)
    hill = np.maximum(0.0, upsample_cubic(coarse, FINE))
    res_f = np.maximum(0.0, upsample_cubic(res, FINE))

    # ── 3. 楼坪组：U02/U03/U04 + 紧挨着的球场 ──────────────────────────────
    members = []
    for b in bld:
        if b['id'] in PAD_IDS:
            rings = building_rings(b)
            members.append({
                'kind': 'pad', 'id': b['id'], 'name': b['name'],
                'poly': np.array(rings[0], dtype=float), 'polys': [np.array(r, dtype=float) for r in rings],
                'flat': PAD_FLAT, 'blend': PAD_BLEND,
            })
    for name, poly in landscape_shapes(land):
        members.append({
            'kind': 'land', 'id': name, 'name': '',
            'poly': poly, 'polys': [poly],
            'flat': COURT_FLAT, 'blend': COURT_BLEND,
        })

    # 单链聚类：轮廓间距 <= GROUP_DIST 的并成一组（楼坪之间、楼坪与球场之间）
    parent = list(range(len(members)))

    def find(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    for i in range(len(members)):
        for j in range(i + 1, len(members)):
            if shape_distance(members[i]['poly'], members[j]['poly']) <= GROUP_DIST:
                parent[find(i)] = find(j)

    groups = {}
    for i, m in enumerate(members):
        groups.setdefault(find(i), []).append(m)

    pad_groups = []      # 含楼坪的组：整组水平标高
    flat_members = []    # 不在山上的球场/田径场/水体：压平到 0
    for g in groups.values():
        if any(m['kind'] == 'pad' for m in g):
            pad_groups.append(g)
        else:
            flat_members.extend(g)

    for g in pad_groups:
        d = np.full(Xf.shape, np.inf)
        w_level = np.zeros(Xf.shape)
        w_restore = np.zeros(Xf.shape)
        foot = np.zeros(Xf.shape, dtype=bool)
        for m in g:
            dm = ring_distance(Xf, Zf, [p for p in m['polys']])
            d = np.minimum(d, dm)
            foot |= dm <= 0.0
            w_level = np.maximum(w_level, 1.0 - smoothstep(m['flat'], m['flat'] + m['blend'], dm))
            w_restore = np.maximum(w_restore, 1.0 - smoothstep(m['flat'], m['flat'] + PAD_RESTORE, dm))
            m['dist'] = dm
        g_level = float(np.median(res_f[foot]))
        g.append({'level': g_level, 'w_level': w_level, 'w_restore': w_restore, 'foot': foot})
        print('  楼坪组 %s  标高 %5.1fm'
              % ('+'.join(m['id'] for m in g if 'id' in m), g_level))

    # ── 4. 咬平：其余楼 + 不在山上的球场/田径场/水体 ───────────────────────
    flat_dist = np.full(Xf.shape, np.inf)
    flat_names = []
    for b in bld:
        if b['id'] in PAD_IDS:
            continue
        d = ring_distance(Xf, Zf, building_rings(b))
        if d.min() <= FLAT_R + FLAT_BLEND:
            flat_names.append(b['id'])
        flat_dist = np.minimum(flat_dist, d)
    for m in flat_members:
        d = distance_to_polygon(Xf, Zf, m['poly'])
        if d.min() <= FLAT_R + FLAT_BLEND:
            flat_names.append(m['id'])
        flat_dist = np.minimum(flat_dist, d)
    flat_w = 1.0 - smoothstep(FLAT_R, FLAT_R + FLAT_BLEND, flat_dist)   # 1 = 压平，0 = 不管

    # ── 5. 合成 ────────────────────────────────────────────────────────────
    # 楼坪周围还原自然山体（被林地掩膜/包围盒压掉的部分），否则楼坪会变成孤台
    for g in pad_groups:
        hill = np.maximum(hill, res_f * g[-1]['w_restore'])
    # 咬平优先于楼坪：楼坪的权重在压平区里被压掉
    hill = hill * (1.0 - flat_w)
    for g in pad_groups:
        info = g[-1]
        w = info['w_level'] * (1.0 - flat_w)
        hill = hill * (1.0 - w) + info['level'] * w
    hill = np.maximum(0.0, hill)

    # ── 6. 裁掉全 0 的边，减小体积（边缘必须是 0：运行时双线性在网格外取边值） ──
    nz_idx, nx_idx = np.nonzero(hill > 0.005)
    j0, j1 = max(0, nz_idx.min() - 2), min(nz_f - 1, nz_idx.max() + 2)
    i0, i1 = max(0, nx_idx.min() - 2), min(nx_f - 1, nx_idx.max() + 2)
    sub = hill[j0:j1 + 1, i0:i1 + 1]
    ox, oz = x0 + i0 * step_f, z0 + j0 * step_f
    snx, snz = sub.shape[1], sub.shape[0]

    out = os.path.join(ROOT, 'src', 'campus', 'campusHills.js')
    b64 = base64.b64encode(np.round(sub * 10).astype('<i2').tobytes()).decode('ascii')
    with open(out, 'w', encoding='utf-8', newline='\n') as f:
        f.write('// 自动生成，勿手改。运行 python tools/build-campus-hills.py\n')
        f.write('// 校内两处绿山相对地面的抬升（米）；校内底面水平（TERRAIN_CAMPUS_PLANE = [0,0,0]）\n')
        f.write('// 网格 = campusDtm.js 的 31.5m 网格细分 %d 倍（≈%.2fm），值域 0..%.1fm\n'
                % (FINE, step_f, sub.max()))
        f.write('// 残差按拟合平面 h = %.3f + %.6fx + %.6fz 计算（与旧版一致，绿山高度不变）\n'
                % (PLANE_C, PLANE_AX, PLANE_AZ))
        f.write('// 除 U02/U03/U04（及紧挨着的球场）外的楼与球场/田径场/水体周围已压平到 0\n')
        f.write('export const CAMPUS_HILL_X0 = %.5f;\n' % ox)
        f.write('export const CAMPUS_HILL_Z0 = %.5f;\n' % oz)
        f.write('export const CAMPUS_HILL_STEP = %.6f;\n' % step_f)
        f.write('export const CAMPUS_HILL_NX = %d;\n' % snx)
        f.write('export const CAMPUS_HILL_NZ = %d;\n' % snz)
        f.write("export const CAMPUS_HILL_B64 = '%s';\n" % b64)

    # ── 报告 ────────────────────────────────────────────────────────────────
    print('网格 %dx%d  间距 %.2fm（粗网格 %dx%d / %.2fm）' % (snx, snz, step_f, nx, nz, step))
    print('抬升范围 0 .. %.1fm' % sub.max())
    for name, bx0, bx1, bz0, bz1 in HILLS:
        sel = (Xf >= bx0) & (Xf <= bx1) & (Zf >= bz0) & (Zf <= bz1)
        m = np.where(sel, hill, -1.0)
        jj, ii = np.unravel_index(np.argmax(m), m.shape)
        print('  %s：包围盒内最大抬升 %.1fm  在 (%.0f, %.0f)  抬升>1m 的格 %d  面积约 %.0f m2'
              % (name, m.max(), xs_f[ii], zs_f[jj], int((hill[sel] > 1).sum()),
                 (hill[sel] > 1).sum() * step_f * step_f))
    print('  咬平区内的对象 %d 个：%s' % (len(flat_names), ' '.join(flat_names)))
    print('  压平到 0 的球场/田径场/水体：%s' % ' '.join(m['id'] for m in flat_members))

    print('\n== 离线预测的楼栋抬升（照 footprintRange：轮廓 + 8m 外圈取最大） ==')
    bad = []
    for b in bld:
        lo, hi = predict_lift(sub, snx, snz, ox, oz, step_f, building_rings(b))
        tag = ''
        if b['id'] in PAD_IDS:
            tag = '（楼坪，预期）'
        elif hi >= 0.05:
            tag = '  <-- 不该抬！'
            bad.append(b['id'])
        if hi >= 0.05 or b['id'] in PAD_IDS:
            print('  %-4s %-10s lift %6.2f  bottom %6.2f  勒脚 %5.2f%s'
                  % (b['id'], b['name'], hi, lo, hi - lo, tag))
    print('  抬升 >= 0.05m 的非楼坪楼：%d 栋 %s' % (len(bad), bad))

    print('\n== 抬升字符图（校内，北在上，x 向右，每格 40m；. <0.5m，1=2m … 9>=16m） ==')
    chars = '.123456789'
    for z in np.arange(-567, 655, 40.0):
        row = ''
        for x in np.arange(-446, 693, 40.0):
            v = bilinear(sub, snx, snz, ox, oz, step_f, x, z)
            row += chars[int(np.clip(v / 2.0, 0, 9))]
        print('%5.0f |%s|' % (z, row))
    print('写出', out, '%.1f KB' % (os.path.getsize(out) / 1024))


if __name__ == '__main__':
    main()
