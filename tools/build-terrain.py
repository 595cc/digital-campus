# 生成 src/campus/terrainData.js：场景坐标系下的高程网格（相对原点的米数）
# 数据源：AWS Open Data「elevation-tiles-prod」Terrarium 瓦片（Copernicus/SRTM 30m DSM 上采样）
# 配准：_ref/georef.json（由 tools/solve-georef.py 用 osm_id 精确对应解出）
# 运行：python tools/build-terrain.py
import base64, io, json, math, urllib.request
from PIL import Image

ROOT = r'D:\vibe coding\数字校园'
M = 111320.0
SIZE = 4000.0      # 覆盖 4km x 4km
N = 128            # 128x128 -> 31.25m 间距，与 30m DEM 分辨率相当
Z = 14

geo = json.load(open(f'{ROOT}/_ref/georef.json', encoding='utf-8'))
LAT0, LON0 = geo['origin_lat'], geo['origin_lon']
K = M * math.cos(math.radians(LAT0))

def latlon(x, z):
    return LAT0 - z / M, LON0 + x / K

def tile_xy(lat, lon, z):
    n = 2 ** z
    return (lon + 180.0) / 360.0 * n, (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n

cache = {}
def tile(tx, ty):
    if (tx, ty) not in cache:
        url = f'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{Z}/{tx}/{ty}.png'
        req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0'})
        with urllib.request.urlopen(req, timeout=40) as r:
            cache[(tx, ty)] = Image.open(io.BytesIO(r.read())).convert('RGB')
    return cache[(tx, ty)]

def elev(x, z):
    lat, lon = latlon(x, z)
    fx, fy = tile_xy(lat, lon, Z)
    tx, ty = int(fx), int(fy)
    img = tile(tx, ty)
    px = min(255, max(0, int((fx - tx) * 256)))
    py = min(255, max(0, int((fy - ty) * 256)))
    r, g, b = img.getpixel((px, py))
    return r * 256 + g + b / 256 - 32768

datum = elev(0, 0)
print(f'原点海拔 {datum:.1f} m（作为场景 y=0）')

vals = []
for j in range(N):                 # j -> z（南向）
    z = -SIZE / 2 + SIZE * j / (N - 1)
    for i in range(N):             # i -> x（东向）
        x = -SIZE / 2 + SIZE * i / (N - 1)
        vals.append(elev(x, z) - datum)

print(f'相对高程 min {min(vals):.1f}  max {max(vals):.1f}  网格 {N}x{N}  瓦片 {len(cache)} 张')

# ── 校内地面：稳健平面拟合 ───────────────────────────────────────────────────
# 30m DSM 在校内被建筑/树严重污染（建筑鼓包中位 +6m、最大 +18m），直接用会把楼顶当地面。
# 做法：对校内采样点做非对称最小二乘（高于曲面的点降权），得到大尺度坡面；
#       再把常数项平移到「边界环上与 DSM 均值相等」，避免校园四周出现一圈土坡。
import numpy as np
bld = json.load(open(f'{ROOT}/_ref/buildings-v2.json', encoding='utf-8'))
poly = np.array(bld['meta']['boundary_m'], dtype=float)

def inside(x, z):
    n = len(poly); c = False; j = n - 1
    for i in range(n):
        xi, zi = poly[i]; xj, zj = poly[j]
        if (zi > z) != (zj > z) and x < (xj - xi) * (z - zi) / (zj - zi) + xi:
            c = not c
        j = i
    return c

def sample(x, z):
    fx = (x + SIZE / 2) / (SIZE / (N - 1)); fz = (z + SIZE / 2) / (SIZE / (N - 1))
    i = int(min(N - 2, max(0, fx))); j = int(min(N - 2, max(0, fz)))
    u = fx - i; v = fz - j
    k = j * N + i
    return ((vals[k] * (1 - u) + vals[k + 1] * u) * (1 - v) +
            (vals[k + N] * (1 - u) + vals[k + N + 1] * u) * v)

pts = []
for z in np.arange(poly[:, 1].min(), poly[:, 1].max(), 10.0):
    for x in np.arange(poly[:, 0].min(), poly[:, 0].max(), 10.0):
        if inside(x, z):
            pts.append((x, z, sample(x, z)))
P = np.array(pts)
A = np.column_stack([np.ones(len(P)), P[:, 0], P[:, 1]])
w = np.ones(len(P))
for _ in range(15):
    coef, *_ = np.linalg.lstsq(A * w[:, None], P[:, 2] * w, rcond=None)
    res = P[:, 2] - A @ coef
    w = np.where(res < 0, 1.0, 0.25)

# 边界环：沿多边形每 10m 取点
ring = []
for i in range(len(poly)):
    a, b = poly[i], poly[(i + 1) % len(poly)]
    seg = max(1, int(np.hypot(*(b - a)) / 10))
    for t in np.linspace(0, 1, seg, endpoint=False):
        ring.append(a + (b - a) * t)
ring = np.array(ring)
ring_dem = np.array([sample(p[0], p[1]) for p in ring])
ring_plane = coef[0] + coef[1] * ring[:, 0] + coef[2] * ring[:, 1]
offset = ring_dem.mean() - ring_plane.mean()
coef[0] += offset
print(f'校内平面: h = {coef[0]:.2f} + {coef[1]:.5f}*x + {coef[2]:.5f}*z  '
      f'(东西坡 {coef[1]*100:.2f}%  南北坡 {coef[2]*100:.2f}%  边界对齐平移 {offset:+.1f}m)')
print(f'  拟合残差: 中位 {np.median(P[:,2] - A @ coef):.1f}  90分位 {np.percentile(P[:,2] - A @ coef, 90):.1f}'
      f'  边界环与 DSM 差: 均方根 {np.sqrt(((ring_dem - (coef[0] + coef[1]*ring[:,0] + coef[2]*ring[:,1]))**2).mean()):.1f}m')

# 量化到 0.1m，Int16 + base64
q = [max(-32768, min(32767, int(round(v * 10)))) for v in vals]
raw = b''.join(int(v).to_bytes(2, 'little', signed=True) for v in q)
b64 = base64.b64encode(raw).decode('ascii')

out = f"""// 自动生成，勿手改。运行 python tools/build-terrain.py
// 场景坐标系高程网格：{SIZE:.0f}m x {SIZE:.0f}m，{N}x{N}，间距 {SIZE/(N-1):.2f}m
// 数据源：AWS elevation-tiles-prod Terrarium（Copernicus/SRTM 30m DSM），已减去原点海拔 {datum:.1f}m
// 配准：原点 WGS-84 ({LAT0:.6f}, {LON0:.6f})，正北朝上，1 单位 = 1m
export const TERRAIN_SIZE = {SIZE:.0f};
export const TERRAIN_N = {N};
export const TERRAIN_DATUM = {datum:.1f};
// 校内地面：已按要求取消坡度（整片校园水平），只保留两处绿山的抬升场。
// 原来的稳健平面拟合 h = {coef[0]:.3f} + {coef[1]:.6f}x + {coef[2]:.6f}z（东西坡 {coef[1]*100:.2f}%、南北 {coef[2]*100:.2f}%）仍留在
// tools/build-terrain.py 里备查；抬升场 campusHills.js 是按那个平面算的残差，
// 平面归零后绿山的形状与相对地面的高度不变，只是绝对标高整体下移。
export const TERRAIN_CAMPUS_PLANE = [0, 0, 0];
export const TERRAIN_B64 = '{b64}';
"""
open(f'{ROOT}/src/campus/terrainData.js', 'w', encoding='utf-8').write(out)
print('已写入 src/campus/terrainData.js', f'{len(out)/1024:.1f} KB')
