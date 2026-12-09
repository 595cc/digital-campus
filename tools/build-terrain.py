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
export const TERRAIN_B64 = '{b64}';
"""
open(f'{ROOT}/src/campus/terrainData.js', 'w', encoding='utf-8').write(out)
print('已写入 src/campus/terrainData.js', f'{len(out)/1024:.1f} KB')
