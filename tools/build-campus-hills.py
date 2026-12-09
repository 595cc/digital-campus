# -*- coding: utf-8 -*-
"""校内两处绿山：平面坡面之上叠加真实起伏。

输入（全部是现有数据，不引入新的外部数据源）：
  src/campus/campusDtm.js      tools/build-campus-dtm.py 生成的校内真实地面（DTM）
  _ref/landscape-v2.json       树（判林地）、水体/田径场/球场（判平台）
  校园地图 _ref/refs/plan-map.jpg 上标注的两处「绿山」（人工读图后转成场景坐标的包围盒）

输出：src/campus/campusHills.js —— 网格与 DTM 同节点，值 = 绿山相对平面坡面的抬升（分米，>=0）

做法：campusAt(x,z) = 平面(x,z) + hill(x,z)
  hill = max(0, DTM - 平面) * 掩膜
  掩膜 = 林地密度（树）∪ 平台（水体/田径场/球场，保持水平）∈ 两处绿山包围盒（边缘 50m 渐隐）
其余校园范围仍是第 3 步的平面坡面，默认模式（校内平整）完全不受影响。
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
PLATFORM_MARGIN = 47.0         # 与 DTM 平台外扩（1.5 格）保持一致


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


def in_platform(x, z, land):
    """点是否落在水体/田径场/球场平台内（含外扩），平台要保持水平。"""
    for pond in land.get('water', []):
        r = max(pond['width'], pond['depth']) / 2 + PLATFORM_MARGIN
        if (x - pond['x']) ** 2 + (z - pond['z']) ** 2 <= r * r:
            return True
    for track in land.get('tracks', []):
        r = max(track['width'], track['depth']) / 2 + PLATFORM_MARGIN
        if (x - track['x']) ** 2 + (z - track['z']) ** 2 <= r * r:
            return True
    for court in land.get('courts', []):
        poly = np.array(court['polygon'], dtype=float)
        cx, cz = poly[:, 0].mean(), poly[:, 1].mean()
        r = np.max(np.hypot(poly[:, 0] - cx, poly[:, 1] - cz)) + PLATFORM_MARGIN
        if (x - cx) ** 2 + (z - cz) ** 2 <= r * r:
            return True
    return False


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

    platform = np.zeros((nz, nx), dtype=bool)
    for j in range(nz):
        for i in range(nx):
            platform[j, i] = in_platform(xs[i], zs[j], land)

    bbox = np.zeros((nz, nx))
    for name, bx0, bx1, bz0, bz1 in HILLS:
        dx = np.minimum(X - bx0, bx1 - X)
        dz = np.minimum(Z - bz0, bz1 - Z)
        inside = np.minimum(dx, dz)
        bbox = np.maximum(bbox, smoothstep(0.0, EDGE, inside))

    mask = np.maximum(tree_mask, platform.astype(float)) * bbox
    hill = np.maximum(0.0, res) * mask

    # 3x3 二项式平滑，去掉掩膜在 31.5m 网格上的台阶
    k = np.array([1.0, 2.0, 1.0]) / 4.0
    pad = np.pad(hill, 1, mode='edge')
    blur = np.zeros_like(hill)
    for a in range(3):
        for b in range(3):
            blur += k[a] * k[b] * pad[a:a + nz, b:b + nx]
    hill = np.maximum(0.0, blur)

    out = os.path.join(ROOT, 'src', 'campus', 'campusHills.js')
    b64 = base64.b64encode(np.round(hill * 10).astype('<i2').tobytes()).decode('ascii')
    with open(out, 'w', encoding='utf-8', newline='\n') as f:
        f.write('// 自动生成，勿手改。运行 python tools/build-campus-hills.py\n')
        f.write('// 校内两处绿山相对平面坡面的抬升（米），网格与 campusDtm.js 同节点\n')
        f.write('// campusAt(x,z) = -8.004 + 0.027340x + 0.007151z + 本网格双线性采样\n')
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
    print('  平台格 %d' % int(platform.sum()))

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
