# -*- coding: utf-8 -*-
"""校内两处绿山：地面之上叠加真实起伏。

输入（全部是现有数据，不引入新的外部数据源）：
  src/campus/campusDtm.js      tools/build-campus-dtm.py 生成的校内真实地面（DTM）
  _ref/landscape-v2.json       树（判林地）、水体/田径场/球场（判平台）
  校园地图 _ref/refs/plan-map.jpg 上标注的两处「绿山」（人工读图后转成场景坐标的包围盒）

输出：src/campus/campusHills.js —— 网格与 DTM 同节点，值 = 绿山相对地面的抬升（分米，>=0）

做法：campusAt(x,z) = 平面(x,z) + hill(x,z)
  hill = max(0, DTM - 平面) * 掩膜
  掩膜 = 林地密度（树）∪ 平台（水体/田径场/球场，保持水平）∈ 两处绿山包围盒（边缘 50m 渐隐）

注意：运行时平面已按要求归零（TERRAIN_CAMPUS_PLANE = [0,0,0]，整片校园水平）。
本脚本仍按拟合平面算残差 —— 现有 campusHills.js 就是这样生成的，平面归零后
绿山形状与相对地面的高度不变。重新运行本脚本会得到同样的抬升场（相对拟合平面），
若要让脚本改用水平面，需同时重新确认绿山高度。
"""
import base64
import json
import os
import re
import sys

import numpy as np

sys.stdout.reconfigure(encoding='utf-8')
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# 平面坡面（第 3 步稳健拟合，与 src/campus/terrainData.js 的 TERRAIN_CAMPUS_PLANE 一致）：
#   h = c + ax*x + az*z
PLANE_C, PLANE_AX, PLANE_AZ = -8.004, 0.027340, 0.007151

# 两处绿山包围盒（场景坐标，米）。来源：校园地图标注 → 地图/场景仿射拟合（残差中位 23m）
#   绿山1：地图绿地区 x 288..573, z -56..180；含 DTM 实测山顶 (431,24) 与东侧球场平台（球场要保持水平）
#   绿山2：地图绿地区 x 125..361, z -335..-136；含 DTM 实测山脊 (314,-327)
# 两处之间是琴房/立美楼一带（地图上两块绿地在此分开），在 z=-181 处各自渐隐成谷，避免连成一条山脊
HILLS = [
    ('绿山1', 288.0, 600.0, -181.0, 200.0),
    ('绿山2', 120.0, 361.0, -390.0, -181.0),
]
EDGE = 50.0        # 包围盒边缘渐隐宽度
TREE_R = 35.0      # 林地密度统计半径
TREE_LO, TREE_HI = 3.0, 10.0   # 35m 内树棵数 → 掩膜 smoothstep
PLATFORM_FLAT = 24.0    # 平台形状外这么宽以内整块水平（要 >= 插值半径 22.3m）
PLATFORM_BLEND = 47.0   # 再往外这么宽过渡到周围地形（1.5 格，过渡带留在平台外）
PAD_MIN_LIFT = 3.0      # 地坪抬升超过这个值才算「建在山上」，才跟着山一起抬
PAD_BLEND = 110.0       # 楼坪向外过渡到周围地形的宽度：要够缓，否则地面三角面的插值误差会把路面盖住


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


def platform_distances(land, xs, zs):
    """每个平台（水体/田径场/球场）→ 网格点到该平台形状的距离（形状内为 0）。

    平台要整块水平：距离 <= PLATFORM_FLAT 内取同一标高，PLATFORM_FLAT~PLATFORM_BLEND
    过渡到周围地形（过渡带在平台外，平台的边角才不会被地面顶起来）。
    球场按多边形算距离；水体/田径场用外接圆（它们的抬升本来就接近 0）。
    """
    X, Z = np.meshgrid(xs, zs)
    out = []
    for pond in land.get('water', []):
        r = max(pond['width'], pond['depth']) / 2
        out.append(('水体', np.maximum(0.0, np.hypot(X - pond['x'], Z - pond['z']) - r)))
    for track in land.get('tracks', []):
        r = max(track['width'], track['depth']) / 2
        out.append(('田径场', np.maximum(0.0, np.hypot(X - track['x'], Z - track['z']) - r)))
    for court in land.get('courts', []):
        poly = np.array(court['polygon'], dtype=float)
        out.append((court['id'], distance_to_polygon(X, Z, poly)))
    return out


def hill_building_pads(xs, zs, dtm, plane):
    """建在山上的楼：轮廓中心落在绿山包围盒内、且地坪抬升 >= PAD_MIN_LIFT。

    林地掩膜在楼周围会归零（楼边没有树），山会被挖出一个坑：楼陷在坑里，
    上坡一侧的地面还会高过楼板。把这些楼的地坪按平台处理 —— 地坪整块水平、
    标高取 DTM 在地坪上的中位数，再过渡到周围地形，楼跟着山一起抬。
    返回 [(id, name, 距离场, 地坪标高)]。
    """
    X, Z = np.meshgrid(xs, zs)
    bld = json.load(open(os.path.join(ROOT, '_ref', 'buildings-v2.json'), encoding='utf-8'))['buildings']
    out = []
    for b in bld:
        bx, bz = b['x'], b['z']
        if not any(x0_ <= bx <= x1_ and z0_ <= bz <= z1_ for _, x0_, x1_, z0_, z1_ in HILLS):
            continue
        rings = [p[0] for p in b['parts']] if b.get('parts') else [b['polygon']]
        dist = np.full(X.shape, np.inf)
        for ring in rings:
            dist = np.minimum(dist, distance_to_polygon(X, Z, np.array(ring, dtype=float)))
        near = dist <= PLATFORM_FLAT
        if not near.any():
            continue
        level = float(np.median(dtm[near]))
        if float(np.median(np.maximum(0.0, level - plane[near]))) < PAD_MIN_LIFT:
            continue
        out.append((b['id'], b['name'], dist, level))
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
        dz = (bz - az) or 1e-9          # 水平边不会命中 cond，除零只是 numpy 的告警
        cross = (bx - ax) * (Z - az) / dz + ax
        inside ^= cond & (X < cross)
    return np.where(inside, 0.0, d)


def main():
    x0, z0, step, nx, nz, dtm = load_dtm()
    land = json.load(open(os.path.join(ROOT, '_ref', 'landscape-v2.json'), encoding='utf-8'))
    trees = np.array([[t[0], t[1]] for t in land['trees']], dtype=float)

    xs = x0 + np.arange(nx) * step
    zs = z0 + np.arange(nz) * step
    X, Z = np.meshgrid(xs, zs)
    plane = PLANE_C + PLANE_AX * X + PLANE_AZ * Z
    res = dtm - plane

    # 林地密度：每个节点 TREE_R 内的树棵数
    count = np.zeros((nz, nx))
    for j in range(nz):
        d = np.hypot(trees[:, 0][None, :] - xs[:, None], trees[:, 1][None, :] - zs[j])
        count[j] = (d <= TREE_R).sum(axis=1)
    tree_mask = smoothstep(TREE_LO, TREE_HI, count)

    bbox = np.zeros((nz, nx))
    for name, bx0, bx1, bz0, bz1 in HILLS:
        dx = np.minimum(X - bx0, bx1 - X)
        dz = np.minimum(Z - bz0, bz1 - Z)
        inside = np.minimum(dx, dz)
        bbox = np.maximum(bbox, smoothstep(0.0, EDGE, inside))

    # 建在山上的楼（立美楼、琴房）：楼周围没有树，林地掩膜会把山挖出一个坑。
    # 这些楼的地坪按平台处理（整块水平），并且周围一圈不再被掩膜压平、也不受包围盒渐隐约束 ——
    # 否则楼会变成一座孤立的台子，边缘陡到把路面盖住（12m 的地面三角面在陡坡上线性插值误差能到 1m）。
    pads = hill_building_pads(xs, zs, dtm, plane)
    pad_mask = np.zeros((nz, nx))
    for bid, bname, dist, level in pads:
        pad_mask = np.maximum(pad_mask, 1.0 - smoothstep(PLATFORM_FLAT, PAD_BLEND, dist))

    # 林地：真实起伏 × 林地掩膜 × 包围盒
    forest = np.maximum(0.0, res) * np.maximum(tree_mask, pad_mask) * np.maximum(bbox, pad_mask)

    # 3x3 二项式平滑，去掉掩膜在 31.5m 网格上的台阶
    k = np.array([1.0, 2.0, 1.0]) / 4.0
    pad = np.pad(forest, 1, mode='edge')
    blur = np.zeros_like(forest)
    for a in range(3):
        for b in range(3):
            blur += k[a] * k[b] * pad[a:a + nz, b:b + nx]
    forest = np.maximum(0.0, blur)

    # 平台：形状 + FLAT 内整块水平（绝对标高取 DTM 中位数），FLAT~BLEND 过渡到周围地形。
    # 平台不受包围盒约束——球场台地跨在两山之间的谷线上，砍掉一半会把球场压成斜的。
    weight = np.ones((nz, nx))      # 1 = 纯地形，0 = 纯平台标高
    terrace = np.zeros((nz, nx))
    for name, dist in platform_distances(land, xs, zs):
        near = dist <= PLATFORM_FLAT
        if not near.any():
            continue
        level = float(np.median(dtm[near]))
        lift = np.maximum(0.0, level - plane)
        w = smoothstep(PLATFORM_FLAT, PLATFORM_BLEND, dist)
        terrace = np.where(w < weight, lift, terrace)
        weight = np.minimum(weight, w)
        print('  平台 %-6s 平格 %3d  标高 %+6.1fm  平区抬升 %4.1f ~ %4.1fm'
              % (name, int(near.sum()), level, lift[near].min(), lift[near].max()))

    # 建在山上的楼：地坪跟着山一起抬（不受包围盒与林地掩膜约束）。
    # 楼坪必须整块水平、并且压过相邻平台台地：立美楼/琴房的轮廓东侧压在球场台地的斜坡上，
    # 楼板取轮廓内最高点、东侧地面又比楼板高，楼就半截埋在土里。
    # 做法：楼坪标高与平区内已有的台地标高取齐（取高者），平区内硬覆盖为同一标高。
    for bid, name, dist, level in pads:
        near = dist <= PLATFORM_FLAT
        if near.any():
            level = max(level, float((plane[near] + terrace[near]).max()))
        lift = np.maximum(0.0, level - plane)
        w = smoothstep(PLATFORM_FLAT, PAD_BLEND, dist)
        terrace = np.where(near, lift, np.where(w < weight, lift, terrace))
        weight = np.where(near, 0.0, np.minimum(weight, w))
        print('  楼坪 %-6s 平格 %3d  标高 %+6.1fm  平区抬升 %4.1f ~ %4.1fm'
              % (bid + ' ' + name, int(near.sum()), level, lift[near].min(), lift[near].max()))

    hill = forest * weight + terrace * (1.0 - weight)

    out = os.path.join(ROOT, 'src', 'campus', 'campusHills.js')
    b64 = base64.b64encode(np.round(hill * 10).astype('<i2').tobytes()).decode('ascii')
    with open(out, 'w', encoding='utf-8', newline='\n') as f:
        f.write('// 自动生成，勿手改。运行 python tools/build-campus-hills.py\n')
        f.write('// 校内两处绿山相对地面的抬升（米），网格与 campusDtm.js 同节点\n')
        f.write('// 注意：本文件是按「平面坡面 h = %.3f + %.6fx + %.6fz」算的残差生成的；\n' % (PLANE_C, PLANE_AX, PLANE_AZ))
        f.write('//       运行时平面已按要求归零（校内水平），绿山形状与相对地面的高度不变。\n')
        f.write('//       要重新生成请先确认是否仍用拟合平面，否则绿山形状会变。\n')
        f.write('export const CAMPUS_HILL_X0 = %.2f;\n' % x0)
        f.write('export const CAMPUS_HILL_Z0 = %.2f;\n' % z0)
        f.write('export const CAMPUS_HILL_STEP = %.5f;\n' % step)
        f.write('export const CAMPUS_HILL_NX = %d;\n' % nx)
        f.write('export const CAMPUS_HILL_NZ = %d;\n' % nz)
        f.write("export const CAMPUS_HILL_B64 = '%s';\n" % b64)

    # ── 报告 ────────────────────────────────────────────────────────────────
    print('网格 %dx%d  间距 %.2fm' % (nx, nz, step))
    print('抬升范围 0 .. %.1fm' % hill.max())
    for name, bx0, bx1, bz0, bz1 in HILLS:
        sel = (X >= bx0) & (X <= bx1) & (Z >= bz0) & (Z <= bz1)
        sub = hill * sel
        jj, ii = np.unravel_index(np.argmax(sub), sub.shape)
        print('  %s：包围盒内最大抬升 %.1fm  在 (%.0f, %.0f)  抬升>1m 的格 %d  面积约 %.0f m2'
              % (name, sub.max(), xs[ii], zs[jj], int((sub > 1).sum()), (sub > 1).sum() * step * step))
    print('  树密度：35m 内树棵数 中位 %.0f  最大 %.0f；林地掩膜占比 %.1f%%'
          % (np.median(count), count.max(), 100 * (tree_mask > 0.5).mean()))
    print('  平台格 %d' % int((weight < 0.5).sum()))

    print('\n== 抬升字符图（校内，北在上，x 向右，每格 40m；. <0.5m，1=2m … 9>=16m） ==')
    chars = '.123456789'
    for z in np.arange(-567, 655, 40.0):
        row = ''
        for x in np.arange(-446, 693, 40.0):
            fx = (x - x0) / step
            fz = (z - z0) / step
            i = int(np.clip(np.floor(fx), 0, nx - 2))
            j = int(np.clip(np.floor(fz), 0, nz - 2))
            u, v = fx - i, fz - j
            val = (hill[j, i] * (1 - u) * (1 - v) + hill[j, i + 1] * u * (1 - v)
                   + hill[j + 1, i] * (1 - u) * v + hill[j + 1, i + 1] * u * v)
            row += chars[int(np.clip(val / 2.0, 0, 9))]
        print('%5.0f |%s|' % (z, row))
    print('写出', out, '%.1f KB' % (os.path.getsize(out) / 1024))


if __name__ == '__main__':
    main()
