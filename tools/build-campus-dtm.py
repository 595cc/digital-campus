# 生成 src/campus/campusDtm.js：校内地面高程网格（DTM，挖掉建筑、扣除树冠）
# 输入：src/campus/terrainData.js（30m DSM 网格）、_ref/buildings-v2.json（楼轮廓 + 边界）、
#       _ref/landscape-v2.json（水体 / 田径场 / 球场 / 树）、tools/mark/satellite.png（0.52m 正射，量植被覆盖）
#       可选：N29E115.hgt.gz（Skadi 1arcsec SRTM，第二独立 DSM）
# 运行：python tools/build-campus-dtm.py
import base64, gzip, json, math, os, re
import numpy as np
from PIL import Image, ImageDraw

ROOT = r'D:\vibe coding\数字校园'
WS = r'C:\Users\luo\AppData\Local\Doubao\User Data\Default\.doubao\agent_mode\workspace\.sessions\38459096510994946\agents\m_0cwGYCq0fqn'
MPP, CX, CY = 0.5189588587438995, 852, 1512      # tools/mark/satellite.png 的配准
BUF = 15.0                                        # 楼轮廓外扩（DSM 30m 会把楼高抹到邻格）
CANOPY_FLOOR = 0.5                                # 植被覆盖低于此比例按裸地算

# ── 1. 读 DSM 网格 ──────────────────────────────────────────────────────────
src = open(f'{ROOT}/src/campus/terrainData.js', encoding='utf-8').read()
SIZE = float(re.search(r'TERRAIN_SIZE = ([\d.]+)', src).group(1))
N = int(re.search(r'TERRAIN_N = (\d+)', src).group(1))
DATUM = float(re.search(r'TERRAIN_DATUM = ([\d.]+)', src).group(1))
b64 = re.search(r"TERRAIN_B64 = '([^']+)'", src).group(1)
raw = base64.b64decode(b64)
G = np.frombuffer(raw, dtype='<i2').astype(np.float64).reshape(N, N) / 10.0
STEP = SIZE / (N - 1)
X0G, Z0G = -SIZE / 2, -SIZE / 2
print(f'DSM 网格 {N}x{N}  间距 {STEP:.2f}m  相对高程 {G.min():.1f} ~ {G.max():.1f}')

def cell_x(i): return X0G + STEP * i
def cell_z(j): return Z0G + STEP * j

# ── 2. 可选：第二数据源 SRTM（Skadi 1arcsec） ───────────────────────────────
SRTM = os.path.join(WS, 'N29E115.hgt.gz')
src2 = None
if os.path.exists(SRTM) and os.path.getsize(SRTM) > 1_000_000:
    try:
        geo = json.load(open(f'{ROOT}/_ref/georef.json', encoding='utf-8'))
        LAT0, LON0 = geo['origin_lat'], geo['origin_lon']
        M = 111320.0
        K = M * math.cos(math.radians(LAT0))
        hgt = np.frombuffer(gzip.open(SRTM).read(), dtype='>i2').astype(np.float64).reshape(3601, 3601)
        lat_tl, lon_tl = 30.0, 115.0                   # N29E115 左上角
        S = np.zeros_like(G)
        for j in range(N):
            for i in range(N):
                lat = LAT0 - cell_z(j) / M
                lon = LON0 + cell_x(i) / K
                r = int(round((lat_tl - lat) * 3600)); c = int(round((lon - lon_tl) * 3600))
                S[j, i] = hgt[min(3600, max(0, r)), min(3600, max(0, c))]
        off = float((S - G).mean())
        S -= off
        diff = S - G
        print(f'第二数据源 SRTM 已载入：整体偏移 {off:+.2f}m，与 Copernicus 差 均方根 {np.sqrt((diff**2).mean()):.1f}m')
        src2 = S
    except Exception as e:
        print(f'第二数据源 SRTM 读取失败（{type(e).__name__}: {e}），仅用 Copernicus')
else:
    print('第二数据源 SRTM 不可用（文件不存在或未下载完），仅用 Copernicus')

# ── 3. 掩膜：楼轮廓 + 卫星图植被 ────────────────────────────────────────────
bld = json.load(open(f'{ROOT}/_ref/buildings-v2.json', encoding='utf-8'))
land = json.load(open(f'{ROOT}/_ref/landscape-v2.json', encoding='utf-8'))
boundary = np.array(bld['meta']['boundary_m'], dtype=float)

def rings_of(b):
    if b.get('parts'):
        return [p[0] for p in b['parts']]
    return [b['polygon']]

def point_in_poly(x, z, pts):
    c = False; n = len(pts); j = n - 1
    for i in range(n):
        xi, zi = pts[i]; xj, zj = pts[j]
        if (zi > z) != (zj > z) and x < (xj - xi) * (z - zi) / (zj - zi) + xi:
            c = not c
        j = i
    return c

def near_poly(x, z, pts, r):
    for i in range(len(pts)):
        ax, az = pts[i]; bx, bz = pts[(i + 1) % len(pts)]
        dx, dz = bx - ax, bz - az
        t = max(0.0, min(1.0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz or 1)))
        if math.hypot(x - (ax + t * dx), z - (az + t * dz)) <= r:
            return True
    return False

# 楼覆盖：每格 8x8 子采样
SS = 8
cover = np.zeros((N, N))
for b in bld['buildings']:
    for ring in rings_of(b):
        pts = [(float(p[0]), float(p[1])) for p in ring]
        xs = [p[0] for p in pts]; zs = [p[1] for p in pts]
        i0 = int(max(0, math.floor((min(xs) - BUF - X0G) / STEP)))
        i1 = int(min(N - 1, math.ceil((max(xs) + BUF - X0G) / STEP)))
        j0 = int(max(0, math.floor((min(zs) - BUF - Z0G) / STEP)))
        j1 = int(min(N - 1, math.ceil((max(zs) + BUF - Z0G) / STEP)))
        for j in range(j0, j1 + 1):
            for i in range(i0, i1 + 1):
                hit = 0
                for sj in range(SS):
                    for si in range(SS):
                        x = cell_x(i) + (si + 0.5) / SS * STEP - STEP / 2
                        z = cell_z(j) + (sj + 0.5) / SS * STEP - STEP / 2
                        if point_in_poly(x, z, pts) or near_poly(x, z, pts, BUF):
                            hit += 1
                cover[j, i] = max(cover[j, i], hit / (SS * SS))
print(f'楼覆盖（含 {BUF:.0f}m 外扩）：{int((cover > 0.05).sum())} 格受影响')

# 植被覆盖：卫星图超绿指数
sat = np.asarray(Image.open(f'{ROOT}/tools/mark/satellite.png').convert('RGB')).astype(np.float64)
H, W, _ = sat.shape
exg = 2 * sat[:, :, 1] - sat[:, :, 0] - sat[:, :, 2]
# 影像偏暖：裸地/道路的超绿指数也有 10~25，植被在 40 以上，取 78 分位当阈值
thr = np.percentile(exg, 78)
veg_px = exg > thr
print(f'卫星图 {W}x{H}  超绿阈值 {thr:.1f}  植被像素占比 {veg_px.mean()*100:.1f}%')
# 每格取 5x5 子采样
V = np.zeros((N, N))
for j in range(N):
    for i in range(N):
        cx = CX + cell_x(i) / MPP; cy = CY + cell_z(j) / MPP
        acc = 0; tot = 0
        for dy in (-2, -1, 0, 1, 2):
            for dx in (-2, -1, 0, 1, 2):
                px = int(cx + dx * STEP / MPP / 5); py = int(cy + dy * STEP / MPP / 5)
                if 0 <= px < W and 0 <= py < H:
                    tot += 1; acc += veg_px[py, px]
        V[j, i] = acc / tot if tot else 0

canopy_h = float(np.mean([t[2] for t in land['trees'] if len(t) > 2]))
print(f'树高均值（模型数据）{canopy_h:.1f}m')

# ── 4. 地面估计：裸地直用、植被扣树冠、楼格插值 ─────────────────────────────
D0 = G if src2 is None else 0.5 * (G + src2)
ok = cover <= 0.05
print(f'可用格（无楼）{int(ok.sum())} / {N*N}')

def fill(values, mask, sigma=1.6, iters=6):
    """归一化卷积：用可靠格填充不可靠格（高斯核，迭代逼近）。返回（结果，权重和）"""
    out = values.copy(); m = mask.astype(np.float64)
    r = int(3 * sigma)
    k = np.array([math.exp(-d * d / (2 * sigma * sigma)) for d in range(-r, r + 1)])
    den = np.zeros_like(out)
    for _ in range(iters):
        num = np.zeros_like(out); den = np.zeros_like(out)
        for dj in range(-r, r + 1):
            for di in range(-r, r + 1):
                w = k[dj + r] * k[di + r]
                num += w * np.roll(np.roll(out * m, dj, 0), di, 1)
                den += w * np.roll(np.roll(m, dj, 0), di, 1)
        filled = np.where(den > 1e-6, num / np.maximum(den, 1e-6), out)
        out = np.where(m > 0, out, filled)
    return out, den

# 树冠偏差：用「裸地格插值出的地面」当基准，量植被格的 DSM 高出多少。
# 只取被裸地包围的植被格（权重和够大），避开整片山体（那里插值会把山削平）。
bare = ok & (V < 0.2)
base, den = fill(D0, bare, sigma=2.0)
sel = ok & (V > 0.8) & (den > 0.5)
if sel.sum() >= 20:
    bias = float(np.median(D0[sel] - base[sel]))
    print(f'树冠偏差实测：{sel.sum()} 个被裸地包围的植被格，DSM 高出地面中位 {bias:+.1f}m（模型树高均值 {canopy_h:.1f}m）')
else:
    bias = canopy_h * 0.6
    print(f'树冠偏差样本不足（{sel.sum()} 格），回退到 树高x0.6 = {bias:.1f}m')
bias = max(0.0, min(bias, canopy_h * 1.2))
# 稀疏植被用实测偏差；郁闭林地（覆盖 > 0.8）按树高比例放大，DSM 在林子里接近树冠顶
ramp = np.clip((V - 0.2) / 0.6, 0.0, 1.0)
dense = np.clip((V - 0.8) / 0.2, 0.0, 1.0)
bias_dense = canopy_h * 0.8
ground = D0 - (bias * ramp + (bias_dense - bias) * dense)
print(f'树冠扣除：稀疏 {bias:.1f}m → 郁闭林地 {bias_dense:.1f}m')

D, _ = fill(ground, ok)

def gauss(a, sigma):
    r = int(3 * sigma)
    k = np.array([math.exp(-d * d / (2 * sigma * sigma)) for d in range(-r, r + 1)]); k /= k.sum()
    tmp = np.zeros_like(a)
    for d in range(-r, r + 1):
        tmp += k[d + r] * np.roll(a, d, 1)
    out = np.zeros_like(a)
    for d in range(-r, r + 1):
        out += k[d + r] * np.roll(tmp, d, 0)
    return out

D = gauss(D, 0.75)

# ── 5. 平台：水体 / 田径场 / 球场压平 ───────────────────────────────────────
def rect_poly(x, z, w, d, rot_deg):
    a = math.radians(rot_deg); c, s = math.cos(a), math.sin(a)
    pts = []
    for dx, dz in ((-w / 2, -d / 2), (w / 2, -d / 2), (w / 2, d / 2), (-w / 2, d / 2)):
        pts.append((x + dx * c - dz * s, z + dx * s + dz * c))
    return pts

platforms = []
for w in land.get('water', []):
    platforms.append(('水体', rect_poly(w['x'], w['z'], w['width'], w['depth'], w.get('rotation', 0))))
for t in land.get('tracks', []):
    platforms.append(('田径场', rect_poly(t['x'], t['z'], t['width'], t['depth'], t.get('rotation', 0))))
for c in land.get('courts', []):
    platforms.append(('球场', [(float(p[0]), float(p[1])) for p in c['polygon']]))

# 相邻平台的 1.5 格外扩范围会重叠（田径场与南侧水面只隔 10m）：重叠的平台共用一个标高，
# 否则后一个平台会在前一个平台内部踩出台阶，地面就会盖住场地
groups = []   # 每组：{'cells': set(), 'names': [...]}
for name, pts in platforms:
    cells = set()
    for j in range(N):
        for i in range(N):
            # 外扩 1.5 格：让平台边缘的坡落在场地轮廓之外，否则地面会盖住跑道/水面边缘
            if point_in_poly(cell_x(i), cell_z(j), pts) or near_poly(cell_x(i), cell_z(j), pts, STEP * 1.5):
                cells.add((j, i))
    if not cells:
        print(f'  {name} 没有落在网格节点上，跳过'); continue
    hit = [g for g in groups if g['cells'] & cells]
    if hit:
        base_g = hit[0]
        for g in hit[1:]:
            base_g['cells'] |= g['cells']; base_g['names'] += g['names']
            groups.remove(g)
        base_g['cells'] |= cells; base_g['names'].append(name)
    else:
        groups.append({'cells': cells, 'names': [name]})

for g in groups:
    val = float(np.mean([D[j, i] for j, i in g['cells']]))
    for j, i in g['cells']:
        D[j, i] = val
    print(f'  平台组 {"+".join(g["names"])} 压平 {len(g["cells"])} 格 → {val:.1f}m')
# 注意：压平后不再做平滑，否则平台内部会被拉出起伏，地面会盖住水面/跑道

# ── 5b. 楼栋地坪：每栋楼外围 10m 压成一块平地（真实山坡上的楼都是切坡+填坡） ──
# 不压的话楼只能整体抬到最高点，低的一侧会露出十几米高的勒脚
PAD = 22.0   # 一格左右：楼轮廓上任意点的双线性插值基本落在压平的格子里，又不至于把整片校园压成几块大台地
pads = []   # 每组：{'cells': set(), 'names': [...]}
for b in bld['buildings']:
    ring = rings_of(b)[0]
    pts = [(float(p[0]), float(p[1])) for p in ring]
    cells = set()
    for j in range(N):
        for i in range(N):
            if point_in_poly(cell_x(i), cell_z(j), pts) or near_poly(cell_x(i), cell_z(j), pts, PAD):
                cells.add((j, i))
    if not cells:
        continue
    hit = [g for g in pads if g['cells'] & cells]
    if hit:
        base_g = hit[0]
        for g in hit[1:]:
            base_g['cells'] |= g['cells']; base_g['names'] += g['names']
            pads.remove(g)
        base_g['cells'] |= cells; base_g['names'].append(b['id'])
    else:
        pads.append({'cells': cells, 'names': [b['id']]})

# 校门也算一块地坪
gate = [(-17 + 42, -2 - 482), (17 + 42, -2 - 482), (17 + 42, 2 - 482), (-17 + 42, 2 - 482)]
gcells = set()
for j in range(N):
    for i in range(N):
        if point_in_poly(cell_x(i), cell_z(j), gate) or near_poly(cell_x(i), cell_z(j), gate, PAD):
            gcells.add((j, i))
if gcells:
    pads.append({'cells': gcells, 'names': ['校门']})

for g in pads:
    val = float(np.mean([D[j, i] for j, i in g['cells']]))
    for j, i in g['cells']:
        D[j, i] = val
print(f'  楼栋地坪 {len(pads)} 块（覆盖 {sum(len(g["cells"]) for g in pads)} 格），最大一组 {max(len(g["names"]) for g in pads)} 栋')

# ── 6. 边界衔接：外圈 DSM 与校内 DTM 的差 ───────────────────────────────────
ring = []
for i in range(len(boundary)):
    a, b = boundary[i], boundary[(i + 1) % len(boundary)]
    seg = max(1, int(np.hypot(*(b - a)) / 10))
    for t in np.linspace(0, 1, seg, endpoint=False):
        ring.append(a + (b - a) * t)
ring = np.array(ring)
def samp(a, x, z):
    fx = (x - X0G) / STEP; fz = (z - Z0G) / STEP
    i = int(min(N - 2, max(0, fx))); j = int(min(N - 2, max(0, fz)))
    u = fx - i; v = fz - j
    return (a[j, i] * (1 - u) + a[j, i + 1] * u) * (1 - v) + (a[j + 1, i] * (1 - u) + a[j + 1, i + 1] * u) * v
ring_d = np.array([samp(D, p[0], p[1]) for p in ring])
ring_g = np.array([samp(D0, p[0], p[1]) for p in ring])
gap = ring_g - ring_d
print(f'边界环：DSM − DTM 均值 {gap.mean():+.1f}m  均方根 {np.sqrt((gap**2).mean()):.1f}m')

# ── 7. 输出校内网格（校园外扩 300m，与地形网格同节点） ───────────────────────
MARGIN = 300.0
i0 = int(math.floor((boundary[:, 0].min() - MARGIN - X0G) / STEP))
i1 = int(math.ceil((boundary[:, 0].max() + MARGIN - X0G) / STEP))
j0 = int(math.floor((boundary[:, 1].min() - MARGIN - Z0G) / STEP))
j1 = int(math.ceil((boundary[:, 1].max() + MARGIN - Z0G) / STEP))
sub = D[j0:j1 + 1, i0:i1 + 1]
NX, NZ = sub.shape[1], sub.shape[0]
print(f'校内 DTM 网格 {NX}x{NZ}  原点 ({cell_x(i0):.2f}, {cell_z(j0):.2f})  高程 {sub.min():.1f} ~ {sub.max():.1f}')

q = np.clip(np.round(sub * 10), -32768, 32767).astype('<i2')
out = f"""// 自动生成，勿手改。运行 python tools/build-campus-dtm.py
// 校内地面高程（DTM）：DSM 挖掉建筑、扣除树冠、压平水体/田径场/球场后的地面
// 数据源：AWS Terrarium（Copernicus 30m DSM）{' + Skadi SRTM 1arcsec' if src2 is not None else ''}，树冠高度取模型树高均值 {canopy_h:.1f}m
// 网格原点（场景坐标）与间距：与地形网格同节点，可直接双线性采样
export const CAMPUS_DTM_X0 = {cell_x(i0):.2f};
export const CAMPUS_DTM_Z0 = {cell_z(j0):.2f};
export const CAMPUS_DTM_STEP = {STEP:.5f};
export const CAMPUS_DTM_NX = {NX};
export const CAMPUS_DTM_NZ = {NZ};
export const CAMPUS_DTM_B64 = '{base64.b64encode(q.tobytes()).decode('ascii')}';
"""
open(f'{ROOT}/src/campus/campusDtm.js', 'w', encoding='utf-8').write(out)
print(f'已写入 src/campus/campusDtm.js  {len(out)/1024:.1f} KB')

# ── 8. 验证图：DTM 热力图 / 卫星图 / 植被掩膜 ───────────────────────────────
def to_px(x, z): return CX + x / MPP, CY + z / MPP
bx0, bz0 = to_px(boundary[:, 0].min() - 60, boundary[:, 1].min() - 60)
bx1, bz1 = to_px(boundary[:, 0].max() + 60, boundary[:, 1].max() + 60)
bx0, bz0, bx1, bz1 = int(max(0, bx0)), int(max(0, bz0)), int(min(W, bx1)), int(min(H, bz1))
crop = sat[bz0:bz1, bx0:bx1].astype(np.uint8)
ch, cw, _ = crop.shape
# DTM 渲染到同一像素范围（先按 1/4 分辨率算，再放大）
lo, hi = float(sub.min()), float(sub.max())
Q = 4
img = Image.new('RGB', (cw // Q, ch // Q))
px = img.load()
for py in range(ch // Q):
    for pxx in range(cw // Q):
        x = (pxx * Q + bx0 - CX) * MPP; z = (py * Q + bz0 - CY) * MPP
        v = samp(D, x, z)
        t = (v - lo) / max(1e-6, hi - lo)
        px[pxx, py] = (int(40 + 215 * t), int(90 + 120 * (1 - abs(t - 0.5) * 2)), int(230 - 200 * t))
img = img.resize((cw, ch), Image.BILINEAR)
dr = ImageDraw.Draw(img)
for b in bld['buildings']:
    for ring_ in rings_of(b):
        dr.line([to_px(p[0], p[1]) for p in ring_] + [to_px(*ring_[0])], fill=(255, 255, 255), width=2)
dr.line([to_px(p[0], p[1]) for p in boundary] + [to_px(*boundary[0])], fill=(255, 220, 0), width=3)
veg = Image.fromarray((veg_px[bz0:bz1, bx0:bx1] * 255).astype(np.uint8)).convert('RGB')
panel = Image.new('RGB', (cw * 3 + 20, ch), (20, 24, 30))
panel.paste(Image.fromarray(crop), (0, 0))
panel.paste(img, (cw + 10, 0))
panel.paste(veg, (cw * 2 + 20, 0))
panel = panel.resize((1800, int(panel.height * 1800 / panel.width)), Image.LANCZOS)
panel.save(f'{WS}/dtm-check.png')
print('验证图 dtm-check.png（左卫星图 / 中 DTM+楼轮廓 / 右植被掩膜）')
print(f'DTM 高程范围 {lo:.1f} ~ {hi:.1f} m（相对原点）')
