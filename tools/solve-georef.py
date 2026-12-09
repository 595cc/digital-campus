# 解算场景坐标 <-> WGS-84 配准：用 campus-v2.json 的 osm_id 与 osm-campus.json 精确对应
# 运行：python tools/solve-georef.py   ->  写入 _ref/georef.json
import json, math

ROOT = r'D:\vibe coding\数字校园'
M = 111320.0

osm = json.load(open(f'{ROOT}/_ref/osm-campus.json', encoding='utf-8'))
v2 = json.load(open(f'{ROOT}/_ref/campus-v2.json', encoding='utf-8'))

ways = {}
for el in osm['elements']:
    if el['type'] == 'way' and el.get('geometry'):
        g = el['geometry']
        n = len(g)
        ways[el['id']] = (sum(p['lat'] for p in g) / n, sum(p['lon'] for p in g) / n)

pairs = []
for b in v2['buildings']:
    oid = b.get('osm_id')
    if oid is None or int(oid) not in ways:
        continue
    lat, lon = ways[int(oid)]
    pairs.append((b['x'], -b['z'], lat, lon, b['id']))

lat0 = sum(p[2] for p in pairs) / len(pairs)
lon0 = sum(p[3] for p in pairs) / len(pairs)
k = M * math.cos(math.radians(lat0))

S = [(p[0], p[1]) for p in pairs]
O = [((p[3] - lon0) * k, (p[2] - lat0) * M) for p in pairs]
n = len(pairs)
msx = sum(s[0] for s in S) / n; msy = sum(s[1] for s in S) / n
mox = sum(o[0] for o in O) / n; moy = sum(o[1] for o in O) / n
nc = ns = den = 0.0
for (sx, sy), (ox, oy) in zip(S, O):
    ax, ay = sx - msx, sy - msy
    bx, by = ox - mox, oy - moy
    nc += ax * bx + ay * by
    ns += ax * by - ay * bx
    den += ax * ax + ay * ay
theta = math.atan2(ns, nc)
scale = math.hypot(nc, ns) / den
c, s = math.cos(theta), math.sin(theta)
dx = mox - scale * (c * msx - s * msy)
dy = moy - scale * (s * msx + c * msy)

res = []
for (sx, sy, lat, lon, bid) in pairs:
    ox, oy = (lon - lon0) * k, (lat - lat0) * M
    tx = scale * (c * sx - s * sy) + dx
    ty = scale * (s * sx + c * sy) + dy
    res.append(math.hypot(ox - tx, oy - ty))
res.sort()

origin_lat = lat0 + dy / M
origin_lon = lon0 + dx / k

out = {
    'note': '场景原点（旧绿色田径场中心）的 WGS-84 坐标；场景 +X 东、+Z 南，正北朝上，1 单位 = 1m',
    'origin_lat': round(origin_lat, 6),
    'origin_lon': round(origin_lon, 6),
    'meters_per_degree_lat': M,
    'meters_per_degree_lon': round(M * math.cos(math.radians(origin_lat)), 1),
    'fit': {
        'pairs': n,
        'rotation_deg': round(math.degrees(theta), 3),
        'scale': round(scale, 4),
        'residual_median_m': round(res[n // 2], 1),
        'residual_p90_m': round(res[int(n * 0.9)], 1),
        'residual_max_m': round(res[-1], 1),
    },
}
json.dump(out, open(f'{ROOT}/_ref/georef.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print(json.dumps(out, ensure_ascii=False, indent=1))
