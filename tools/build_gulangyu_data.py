"""把 Overpass 原始数据整理成 gulangyu/data.json（只跑一次，页面只读静态 JSON）。
用法: python3 tools/build_gulangyu_data.py raw.json raw2.json
数据 © OpenStreetMap contributors, ODbL.
"""
import json, sys, math, base64, hashlib
import numpy as np
from matplotlib.path import Path
from scipy.ndimage import distance_transform_edt, gaussian_filter

LAT0, LON0 = 24.447, 118.0625
KX = 111320 * math.cos(math.radians(LAT0)); KZ = 110574
def P(lat, lon): return (round((lon - LON0) * KX, 1), round(-(lat - LAT0) * KZ, 1))

els = json.load(open(sys.argv[1]))['elements'] + json.load(open(sys.argv[2]))['elements']
ways = {}
for e in els:
    if e['type'] == 'way': ways[e['id']] = e

def chain(ids):
    segs = [[(p['lat'], p['lon']) for p in ways[i]['geometry']] for i in ids]
    out = segs.pop(0)
    while segs:
        for k, s in enumerate(segs):
            if s[0] == out[-1]: out += s[1:]; segs.pop(k); break
            if s[-1] == out[0]: out = s + out[1:]; segs.pop(k); break
        else: raise SystemExit('cannot chain %s' % ids)
    return out

# ---------- 鼓浪屿海岸线 ----------
isl = chain([164669117, 993673314]); assert isl[0] == isl[-1]
island = [P(*q) for q in isl[:-1]]
islets = []
for i in [150720452, 164669090, 1010020698, 1010020699, 1010020700, 1010020701, 1010020702]:
    g = ways[i]['geometry']; islets.append([P(p['lat'], p['lon']) for p in g[:-1]])

# ---------- 对岸海岸：开放的 coastline 链，裁到一个框里，沿框逆时针闭合（陆地在左） ----------
BOX = (-4200, -4800, 4600, 4400)  # xmin zmin xmax zmax（米）
def box_t(x, z):
    x0, z0, x1, z1 = BOX  # 以“北=上”的平面看逆时针：下边(南,z大) 左→右，右边 下→上，上边 右→左，左边 上→下
    if abs(z - z1) < 1e-6: return (x - x0) / (x1 - x0)
    if abs(x - x1) < 1e-6: return 1 + (z1 - z) / (z1 - z0)
    if abs(z - z0) < 1e-6: return 2 + (x1 - x) / (x1 - x0)
    return 3 + (z - z0) / (z1 - z0)
CORNERS = [(1, (BOX[2], BOX[3])), (2, (BOX[2], BOX[1])), (3, (BOX[0], BOX[1])), (4, (BOX[0], BOX[3]))]
def inside(p): return BOX[0] < p[0] < BOX[2] and BOX[1] < p[1] < BOX[3]
def cross(a, b):
    best = None
    for t in np.linspace(0, 1, 400):
        q = (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)
        if not inside(q): best = t; break
    t = best; q = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
    q[0] = min(max(q[0], BOX[0]), BOX[2]); q[1] = min(max(q[1], BOX[1]), BOX[3])
    # 吸附到最近的边
    dists = [abs(q[0] - BOX[0]), abs(q[1] - BOX[1]), abs(q[0] - BOX[2]), abs(q[1] - BOX[3])]
    k = int(np.argmin(dists)); q[[0, 1, 0, 1][k]] = BOX[k]
    return tuple(q)
def close_open(pts):
    polys, cur = [], None
    for i, p in enumerate(pts):
        if inside(p):
            if cur is None:
                cur = [cross(p, pts[i - 1])] if i > 0 else None
                if cur is None: cur = []
            cur.append(p)
        elif cur is not None:
            cur.append(cross(pts[i - 1], p)); polys.append(cur); cur = None
    if cur: polys.append(cur)
    res = []
    for c in polys:
        if len(c) < 3: continue
        tb, ta = box_t(*c[-1]), box_t(*c[0])
        if ta <= tb: ta += 4
        ring = list(c)
        for base in (0, 4):
            for t, xy in CORNERS:
                if tb < t + base < ta: ring.append(xy)
        res.append([(round(x, 1), round(z, 1)) for x, z in ring])
    return res
shores = []
pool = [[(q['lat'], q['lon']) for q in ways[i]['geometry']] for i in [993673311, 334467999, 334467977, 240390729, 737703656, 790630786, 1071033871, 1071033870, 133432651, 611566192]]
merged = True
while merged:
    merged = False
    for i in range(len(pool)):
        for j in range(len(pool)):
            if i != j and pool[i][-1] == pool[j][0]:
                pool[i] = pool[i] + pool[j][1:]; pool.pop(j); merged = True; break
        if merged: break
for c in pool:
    pts = [P(*q) for q in c]
    print('chain', len(pts), 'start in box', inside(pts[0]), 'end in box', inside(pts[-1]))
    shores += [pts] if inside(pts[0]) and inside(pts[-1]) else close_open(pts)
for i in [9209049, 790628542, 790628544, 790628545, 790628546, 790628547, 1186150859]:
    g = ways[i]['geometry']; shores.append([P(p['lat'], p['lon']) for p in g[:-1]])

# ---------- 建筑 ----------
def obb(pts):
    a = np.array(pts); best = None
    hull = a
    for i in range(len(a)):
        e = a[(i + 1) % len(a)] - a[i]; L = np.hypot(*e)
        if L < 0.5: continue
        u = e / L; v = np.array([-u[1], u[0]])
        pu, pv = a @ u, a @ v
        w, d = pu.max() - pu.min(), pv.max() - pv.min()
        if best is None or w * d < best[0]:
            c = u * (pu.max() + pu.min()) / 2 + v * (pv.max() + pv.min()) / 2
            best = (w * d, c, w, d, math.atan2(u[1], u[0]))
    _, c, w, d, ang = best
    if d > w: w, d, ang = d, w, ang + math.pi / 2
    return [round(c[0], 1), round(c[1], 1), round(w, 1), round(d, 1), round(ang, 3)]
def area(pts):
    return 0.5 * abs(sum(pts[i][0] * pts[i - 1][1] - pts[i - 1][0] * pts[i][1] for i in range(len(pts))))
TYPES = {'yes': 0, 'house': 1, 'retail': 2, 'school': 3, 'hotel': 4, 'hospital': 5, 'college': 3, 'church': 6, 'roof': 7}
buildings = []
def add_building(rings, t, eid):
    outer = rings[0]
    if len(outer) < 3 or area(outer) < 6: return
    b = {'id': eid, 'p': [c for xy in outer for c in xy], 'o': obb(outer), 't': TYPES.get(t.get('building'), 0)}
    if t.get('amenity') == 'place_of_worship': b['t'] = 6
    if 'building:levels' in t:
        try: b['l'] = int(float(t['building:levels']))
        except ValueError: pass
    if t.get('name'): b['n'] = t['name']
    buildings.append(b)
for e in els:
    t = e.get('tags', {})
    if 'building' not in t: continue
    if e['type'] == 'way':
        g = e['geometry']; add_building([[P(p['lat'], p['lon']) for p in g[:-1]]], t, e['id'])
    elif e['type'] == 'relation' and 'members' in e:
        for m in e['members']:
            if m['role'] == 'outer' and m.get('geometry'):
                g = m['geometry']; add_building([[P(p['lat'], p['lon']) for p in g[:-1]]], t, e['id'])
seen = set(); bl = []
for b in buildings:
    k = tuple(b['p'][:4])
    if k in seen: continue
    seen.add(k); bl.append(b)
buildings = bl

# ---------- 道路、面、码头 ----------
roads, areas, piers = [], [], []
AREA_KIND = {('natural', 'wood'): 'wood', ('natural', 'water'): 'water', ('natural', 'beach'): 'beach', ('natural', 'scrub'): 'wood',
             ('leisure', 'park'): 'park', ('leisure', 'garden'): 'garden', ('leisure', 'pitch'): 'pitch', ('landuse', 'grass'): 'grass', ('leisure', 'track'): 'pitch'}
for e in els:
    t = e.get('tags', {})
    if e['type'] != 'way' or 'geometry' not in e: continue
    pts = [P(p['lat'], p['lon']) for p in e['geometry']]
    if 'highway' in t:
        if not any(Path(island).contains_point(xy) for xy in pts): continue
        roads.append({'k': t['highway'], 'p': [c for xy in pts for c in xy], **({'n': t['name']} if t.get('name') else {})})
    elif t.get('man_made') == 'pier':
        piers.append({'a': pts[0] == pts[-1], 'p': [c for xy in pts for c in xy]})
    else:
        for (k, v), kind in AREA_KIND.items():
            if t.get(k) == v and pts[0] == pts[-1]:
                areas.append({'k': kind, 'p': [c for xy in pts[:-1] for c in xy], **({'n': t['name']} if t.get('name') else {})}); break
for e in els:
    if e['type'] == 'relation' and e.get('tags', {}).get('natural') in ('wood', 'water') and 'members' in e:
        for m in e['members']:
            if m['role'] == 'outer' and m.get('geometry'):
                areas.append({'k': e['tags']['natural'], 'p': [c for p in m['geometry'][:-1] for c in P(p['lat'], p['lon'])]})

# ---------- 地形：按岛形 + 山头手工塑形（没有可用 DEM） ----------
G, X0, Z0, N = 4.0, -1100.0, -1100.0, 550
xs = X0 + G * np.arange(N); zs = Z0 + G * np.arange(N)
XX, ZZ = np.meshgrid(xs, zs)
mask = Path(island).contains_points(np.c_[XX.ravel(), ZZ.ravel()]).reshape(N, N)
for il in islets: mask |= Path(il).contains_points(np.c_[XX.ravel(), ZZ.ravel()]).reshape(N, N)
dist = distance_transform_edt(mask) * G
HILLS = [  # 名称, 纬度, 经度, 高度(m), 半径(m)
    ('日光岩', 24.44463, 118.06224, 80, 120), ('笔架山', 24.45024, 118.06056, 52, 170), ('燕尾山', 24.45479, 118.06079, 40, 130),
    ('兆和山', 24.45346, 118.05653, 34, 140), ('浪荡山', 24.44629, 118.05594, 38, 160), ('英雄山', 24.44339, 118.05905, 42, 140),
    ('鸡母山', 24.4475, 118.0585, 34, 150), ('岛中部丘陵', 24.4485, 118.0640, 16, 260)]
ramp = lambda d, L: np.clip(d / L, 0, 1) ** 2 * (3 - 2 * np.clip(d / L, 0, 1))
h = 1.4 + ramp(dist, 220) * 9
rng = np.random.default_rng(7)
noise = gaussian_filter(rng.standard_normal((N, N)), 12) * 60
for name, la, lo, H, R in HILLS:
    hx, hz = P(la, lo)
    r = np.hypot(XX - hx, ZZ - hz)
    k = 2.2 if name == '日光岩' else 1.0
    h += (H - 10) * (0.55 * np.exp(-(r / R) ** 2 * k) + 0.45 * np.exp(-(r / (R * 2.2)) ** 2)) * ramp(dist, 160)
h += noise * ramp(dist, 120) * 0.12
h = np.where(mask, np.maximum(h, 1.2), 0)
q = np.clip(np.round(h / 0.4), 0, 255).astype(np.uint8)
height = {'x0': X0, 'z0': Z0, 'g': G, 'n': N, 'scale': 0.4, 'b64': base64.b64encode(q.tobytes()).decode()}
peaks = [{'n': n, 'x': P(la, lo)[0], 'z': P(la, lo)[1], 'h': H} for n, la, lo, H, R in HILLS[:6]]

landmarks = {}
for b in buildings:
    if b.get('n'): landmarks.setdefault(b['n'], b['o'][:2])
out = {'attribution': '© OpenStreetMap contributors (ODbL)', 'origin': [LAT0, LON0], 'island': [c for xy in island for c in xy],
       'islets': [[c for xy in il for c in xy] for il in islets], 'shores': [[c for xy in s for c in xy] for s in shores],
       'buildings': buildings, 'roads': roads, 'areas': areas, 'piers': piers, 'height': height, 'peaks': peaks}
json.dump(out, open('gulangyu/data.json', 'w'), ensure_ascii=False, separators=(',', ':'))
print('buildings', len(buildings), 'roads', len(roads), 'areas', len(areas), 'piers', len(piers), 'shores', len(shores), 'max h', h.max())
