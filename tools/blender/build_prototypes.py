# 鼓浪屿建筑原型库：在 Blender 里用脚本建模，导出 gulangyu/prototypes.glb + gulangyu/prototypes.json
# 用法: blender -b --factory-startup -P tools/blender/build_prototypes.py -- <repo_root> [preview.png]
# 坐标：Blender Z 向上，正面朝 -Y（导出到 glTF 后是 +Z），原点在占地中心、地面 z=0。
import bpy, bmesh, math, sys, json, os, random
from mathutils import Vector, Matrix
from mathutils.geometry import tessellate_polygon

ARGV = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else ["."]
ROOT = os.path.abspath(ARGV[0])
PREVIEW = ARGV[1] if len(ARGV) > 1 else None
TEX = os.path.join(ROOT, "tools", "tex")
bpy.ops.wm.read_factory_settings(use_empty=True)

# ---------------- 材质 ----------------
# 名字要和 gulangyu/main.js 里的贴图表一致：贴图在网页里另外加载，glb 里不带图片
MAT_DEF = {
    "plaster": ("white_plaster_rough_01", (0.93, 0.91, 0.86), 0.9),
    "trim": (None, (0.97, 0.96, 0.93), 0.75),
    "brick": ("red_brick_03", (1, 1, 1), 0.85),
    "roof": ("clay_roof_tiles_02", (1, 1, 1), 0.8),
    "granite": ("granite_wall", (1, 1, 1), 0.8),
    "paving": ("granite_tile_04", (1, 1, 1), 0.8),
    "wood": ("weathered_planks", (0.75, 0.55, 0.38), 0.7),
    "shutter": ("weathered_planks", (0.32, 0.5, 0.42), 0.6),
    "floor": ("terracotta_floor_tiles", (1, 1, 1), 0.7),
    "glass": (None, (0.16, 0.2, 0.22), 0.15),
    "metal": (None, (0.15, 0.15, 0.14), 0.5),
    "concrete": ("granite_tile_04", (0.9, 0.9, 0.88), 0.9),
    "leaf": (None, (0.32, 0.45, 0.22), 0.85),
    "trunk": (None, (0.42, 0.36, 0.3), 0.95),
}
MATS = {}
for name, (tex, col, rough) in MAT_DEF.items():
    m = bpy.data.materials.new(name)
    try: m.use_nodes = True
    except Exception: pass
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*col, 1)
    bsdf.inputs["Roughness"].default_value = rough
    if tex and PREVIEW:
        p = os.path.join(TEX, tex + "_diff.jpg")
        if os.path.exists(p):
            img = bpy.data.images.load(p, check_existing=True)
            n = m.node_tree.nodes.new("ShaderNodeTexImage"); n.image = img
            mix = m.node_tree.nodes.new("ShaderNodeMix"); mix.data_type = "RGBA"; mix.blend_type = "MULTIPLY"; mix.inputs[0].default_value = 1
            mix.inputs[6].default_value = (*col, 1)
            m.node_tree.links.new(n.outputs["Color"], mix.inputs[7])
            m.node_tree.links.new(mix.outputs[2], bsdf.inputs["Base Color"])
    MATS[name] = m
TEX_SIZE = {"plaster": 2.5, "trim": 2.5, "brick": 1.2, "roof": 1.6, "granite": 2.0, "paving": 2.4, "wood": 1.4, "shutter": 1.0, "floor": 1.6, "concrete": 3.0}

# ---------------- 几何收集器 ----------------
class Geo:
    def __init__(s): s.v = []; s.f = []; s.fm = []; s.fuv = []; s.fs = []
    def add(s, mat, pts, faces, uv=None, smooth=False):
        o = len(s.v); s.v += [Vector(p) for p in pts]
        for f in faces:
            s.f.append([o + i for i in f]); s.fm.append(mat); s.fuv.append(uv); s.fs.append(smooth)
    def faces_fix(s, pts, faces, want):
        """want(face_index, normal, center) -> 期望朝向；方向反了就翻转"""
        out = []
        for k, f in enumerate(faces):
            a, b, c = Vector(pts[f[0]]), Vector(pts[f[1]]), Vector(pts[f[2]])
            n = (b - a).cross(c - a)
            ctr = sum((Vector(pts[i]) for i in f), Vector()) / len(f)
            w = want(k, n, ctr)
            out.append(list(reversed(f)) if w is not None and n.dot(w) < 0 else list(f))
        return out

def basis(o=(0, 0, 0), ax=(1, 0, 0), ay=(0, 1, 0), az=(0, 0, 1)):
    return (Vector(o), Vector(ax), Vector(ay), Vector(az))
def tf(B, p): return B[0] + B[1] * p[0] + B[2] * p[1] + B[3] * p[2]
BOX_F = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
BOX_N = [(0, 0, -1), (0, 0, 1), (0, -1, 0), (1, 0, 0), (0, 1, 0), (-1, 0, 0)]
def box(g, mat, lo, hi, B=None, skip=()):
    """lo/hi: 局部坐标里的两个角；B: 基 (原点, x轴, y轴, z轴)"""
    B = B or basis()
    x0, y0, z0 = lo; x1, y1, z1 = hi
    L = [(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0), (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)]
    P = [tf(B, p) for p in L]
    faces = [f for i, f in enumerate(BOX_F) if i not in skip]
    norms = [B[1] * n[0] + B[2] * n[1] + B[3] * n[2] for i, n in enumerate(BOX_N) if i not in skip]
    g.add(mat, P, g.faces_fix(P, faces, lambda k, n, c: norms[k]))
def bx(g, mat, cx, cy, z0, sx, sy, sz):
    box(g, mat, (cx - sx / 2, cy - sy / 2, z0), (cx + sx / 2, cy + sy / 2, z0 + sz))

def lathe(g, mat, prof, cx, cy, n=10, smooth=True, B=None):
    """prof: [(r, z)...] 自下而上"""
    B = B or basis()
    P, F = [], []
    for (r, z) in prof:
        for i in range(n):
            a = 2 * math.pi * i / n; P.append(tf(B, (cx + r * math.cos(a), cy + r * math.sin(a), z)))
    for j in range(len(prof) - 1):
        for i in range(n):
            a, b = j * n + i, j * n + (i + 1) % n
            F.append((a, b, b + n, a + n))
    F.append(tuple(range((len(prof) - 1) * n, len(prof) * n)))
    ctr = tf(B, (cx, cy, 0)); axis = B[3]
    def want(k, nn, c):
        if k == len(F) - 1: return axis
        d = c - ctr; return d - axis * d.dot(axis)
    g.add(mat, P, g.faces_fix(P, F, want), smooth=smooth)

def seg(g, mat, p0, p1, r0, r1=None, n=6, smooth=True):
    r1 = r0 if r1 is None else r1
    p0, p1 = Vector(p0), Vector(p1); d = (p1 - p0)
    if d.length < 1e-6: return
    d.normalize(); a = Vector((0, 0, 1)) if abs(d.z) < 0.9 else Vector((1, 0, 0))
    u = d.cross(a).normalized(); v = d.cross(u)
    P = []
    for p, r in ((p0, r0), (p1, r1)):
        for i in range(n):
            t = 2 * math.pi * i / n; P.append(p + (u * math.cos(t) + v * math.sin(t)) * r)
    F = [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)]
    mid = (p0 + p1) / 2
    def want(k, nn, c): e = c - mid; return e - d * e.dot(d)
    g.add(mat, P, g.faces_fix(P, F, want), smooth=smooth)

def blob(g, mat, c, r, sq=0.75, subdiv=1, seed=0):
    rnd = random.Random(seed)
    bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=subdiv, radius=1)
    P = []
    for vtx in bm.verts:
        q = vtx.co.copy(); k = 1 + 0.18 * math.sin(q.x * 5 + seed) * math.cos(q.y * 4) + rnd.uniform(-0.08, 0.08)
        P.append(Vector((c[0] + q.x * r * k, c[1] + q.y * r * k, c[2] + q.z * r * sq * k)))
    F = [[v.index for v in f.verts] for f in bm.faces]; bm.free()
    cc = Vector(c)
    g.add(mat, P, g.faces_fix(P, F, lambda k, n, ce: ce - cc), smooth=True)

# ---------------- 带洞口的墙 ----------------
def arch_pts(x, z, w, h, kind="round", n=10):
    """洞口轮廓 (a, h)，逆时针。kind: rect / round / seg(弓形) / pointed(尖拱)"""
    if kind == "rect": return [(x - w / 2, z), (x + w / 2, z), (x + w / 2, z + h), (x - w / 2, z + h)]
    r = w / 2
    if kind == "round":
        s = z + h - r; pts = [(x - r, z), (x + r, z)]
        pts += [(x + r * math.cos(math.pi * i / n), s + r * math.sin(math.pi * i / n)) for i in range(n + 1)]
        return pts[:2] + pts[3:]
    if kind == "seg":
        rise = w * 0.18; s = z + h - rise; R = (r * r + rise * rise) / (2 * rise); cz = s + rise - R; t0 = math.asin(r / R)
        pts = [(x - r, z), (x + r, z)]
        pts += [(x + R * math.sin(t0 - 2 * t0 * i / n), cz + R * math.cos(t0 - 2 * t0 * i / n)) for i in range(n + 1)]
        return pts[:2] + pts[3:]
    if kind == "pointed":
        s = z + h - w * 0.85; pts = [(x - r, z), (x + r, z), (x + r, s)]
        for i in range(1, n): t = i / n * (math.pi / 3); pts.append((x - r + w * math.cos(t), s + w * math.sin(t)))
        pts.append((x, s + w * math.sin(math.pi / 3)))
        for i in range(n - 1, 0, -1): t = i / n * (math.pi / 3); pts.append((x + r - w * math.cos(t), s + w * math.sin(t)))
        pts.append((x - r, s)); return pts
def wall(g, mat, B, outer, holes, t0, t1, rmat=None):
    """outer/holes: (a,h) 多边形；沿局部 y 从 t0 挤到 t1（t1 为外表面）"""
    rmat = rmat or mat
    loops = [outer] + holes
    tris = tessellate_polygon([[Vector((a, h, 0)) for a, h in L] for L in loops])
    flat = [p for L in loops for p in L]
    P = [tf(B, (a, t1, h)) for a, h in flat] + [tf(B, (a, t0, h)) for a, h in flat]
    N = len(flat); out_n = B[2]
    g.add(mat, P, g.faces_fix(P, [tuple(t) for t in tris], lambda k, n, c: out_n))
    g.add(mat, P, g.faces_fix(P, [tuple(i + N for i in t) for t in tris], lambda k, n, c: -out_n))
    o = 0
    for li, L in enumerate(loops):
        cA = sum(a for a, h in L) / len(L); cH = sum(h for a, h in L) / len(L)
        F, W = [], []
        for i in range(len(L)):
            j = (i + 1) % len(L)
            F.append((o + i, o + j, o + j + N, o + i + N))
            ma, mh = (L[i][0] + L[j][0]) / 2, (L[i][1] + L[j][1]) / 2
            da, dh = L[j][0] - L[i][0], L[j][1] - L[i][1]
            nrm = (dh, -da)
            to_c = (cA - ma, cH - mh)
            inward = nrm[0] * to_c[0] + nrm[1] * to_c[1] > 0
            if (li == 0) == inward: nrm = (-nrm[0], -nrm[1])
            W.append(B[1] * nrm[0] + B[3] * nrm[1])
        g.add(rmat, P, g.faces_fix(P, F, lambda k, n, c: W[k]))
        o += len(L)

class Facade:
    """一面墙的坐标系：a 沿墙，t 指向墙外，h 向上"""
    def __init__(s, p0, p1, n):
        s.p0 = Vector((*p0, 0)); u = Vector((p1[0] - p0[0], p1[1] - p0[1], 0)); s.len = u.length; s.u = u.normalized()
        s.n = Vector((*n, 0)).normalized(); s.B = (s.p0, s.u, s.n, Vector((0, 0, 1)))
    def P(s, a, t, h): return tf(s.B, (a, t, h))

def window(g, F, x, z, w, h, kind, T, lod, shutters=None, surround=True, sill=True, keystone=False):
    """洞口已经开在墙上；这里补玻璃、窗框、窗台、百叶"""
    pts = arch_pts(x, z, w, h, kind, 8)
    tris = tessellate_polygon([[Vector((a, hh, 0)) for a, hh in pts]])
    P = [F.P(a, -T * 0.55, hh) for a, hh in pts]
    g.add("glass", P, g.faces_fix(P, [tuple(t) for t in tris], lambda k, n, c: F.n))
    if lod > 0: return
    # 窗棂
    box(g, "trim", (x - 0.03, -T * 0.6, z), (x + 0.03, -T * 0.5, z + h - (w / 2 if kind == "round" else 0.05)), F.B)
    box(g, "trim", (x - w / 2, -T * 0.6, z + h * 0.62 - 0.03), (x + w / 2, -T * 0.5, z + h * 0.62 + 0.03), F.B)
    if surround:
        s = 0.12
        box(g, "trim", (x - w / 2 - s, 0, z), (x - w / 2, 0.05, z + h - (w / 2 if kind in ("round", "seg") else 0)), F.B)
        box(g, "trim", (x + w / 2, 0, z), (x + w / 2 + s, 0.05, z + h - (w / 2 if kind in ("round", "seg") else 0)), F.B)
        if kind == "rect": box(g, "trim", (x - w / 2 - s, 0, z + h), (x + w / 2 + s, 0.08, z + h + 0.18), F.B)
        else:
            q = arch_pts(x, z, w + 2 * s, h + s, kind, 8)
            ring = [p for p in q if p[1] > z + 0.01]
            for i in range(len(ring) - 1):
                a0, h0 = ring[i]; a1, h1 = ring[i + 1]
                seg(g, "trim", F.P(a0, 0.04, h0), F.P(a1, 0.04, h1), 0.07, n=4, smooth=False)
        if keystone: box(g, "trim", (x - 0.12, 0, z + h - 0.05), (x + 0.12, 0.1, z + h + 0.3), F.B)
    if sill: box(g, "trim" if not sill == "granite" else "granite", (x - w / 2 - 0.15, 0, z - 0.1), (x + w / 2 + 0.15, 0.14, z), F.B)
    if shutters:
        sh = h - (w / 2 if kind == "round" else 0) - 0.05
        for sgn in (-1, 1):
            a0 = x + sgn * (w / 2 + 0.05); a1 = a0 + sgn * w / 2
            box(g, shutters, (min(a0, a1), 0.02, z + 0.02), (max(a0, a1), 0.07, z + sh), F.B)

def balustrade(g, F, a0, a1, h, t, lod, H=1.0, spacing=0.22, mat="trim"):
    """在立面坐标里，从 a0 到 a1 的宝瓶栏杆"""
    box(g, mat, (a0, t - 0.14, h + H - 0.1), (a1, t + 0.14, h + H), F.B)   # 扶手
    box(g, mat, (a0, t - 0.13, h), (a1, t + 0.13, h + 0.14), F.B)           # 底座
    if lod > 0:
        box(g, mat, (a0, t - 0.05, h + 0.14), (a1, t + 0.05, h + H - 0.1), F.B); return
    n = max(1, int((a1 - a0) / spacing))
    prof = [(0.05, 0), (0.06, 0.08), (0.04, 0.16), (0.075, 0.42), (0.04, 0.66), (0.055, 0.72), (0.05, 0.76)]
    s = (H - 0.24) / 0.76
    for i in range(n):
        a = a0 + (i + 0.5) * (a1 - a0) / n
        c = F.P(a, t, h + 0.14)
        lathe(g, mat, [(r, z * s) for r, z in prof], c.x, c.y, n=6, B=basis((0, 0, c.z)))

# ---------------- 屋顶 ----------------
def roof_uv(e, s): return ("roof", Vector(e).normalized(), Vector(s).normalized())
def hip_roof(g, W, D, ze, over=0.7, pitch=0.5, lod=0, mat="roof", hip=True):
    W2, D2 = W / 2 + over, D / 2 + over
    swap = D2 > W2
    if swap: W2, D2 = D2, W2
    rise = D2 * pitch; rl = (W2 - D2) if hip else W2
    def T(x, y, z): return Vector((y, x, z)) if swap else Vector((x, y, z))
    zt = ze + rise
    A, Bq, C, Dd = T(-W2, -D2, ze), T(W2, -D2, ze), T(W2, D2, ze), T(-W2, D2, ze)
    R0, R1 = T(-rl, 0, zt), T(rl, 0, zt)
    ex = T(1, 0, 0) - T(0, 0, 0); ey = T(0, 1, 0) - T(0, 0, 0)
    def face(pts, e, down):
        s = down.normalized()
        g.add(mat, pts, g.faces_fix(pts, [tuple(range(len(pts)))], lambda k, n, c: Vector((0, 0, 1))), uv=roof_uv(e, s))
    face([A, Bq, R1, R0], ex, Vector((0, 0, 0)) + (-ey * 1 + Vector((0, 0, -pitch))))
    face([C, Dd, R0, R1], ex, ey + Vector((0, 0, -pitch)))
    if hip:
        face([Bq, C, R1], ey, ex + Vector((0, 0, -pitch)))
        face([Dd, A, R0], ey, -ex + Vector((0, 0, -pitch)))
    else:
        for (p, q, r) in ((Bq, C, R1), (Dd, A, R0)):
            pts = [p, q, r]; out = (p + q) / 2 - Vector((0, 0, 0)); out.z = 0
            g.add("plaster", pts, g.faces_fix(pts, [(0, 1, 2)], lambda k, n, c: out))
    # 封檐板和檐底
    th = 0.22
    ring = [A, Bq, C, Dd]
    lo = [p - Vector((0, 0, th)) for p in ring]
    P = ring + lo
    F = [(0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
    cen = sum(ring, Vector()) / 4
    g.add("trim", P, g.faces_fix(P, F, lambda k, n, c: Vector((c.x - cen.x, c.y - cen.y, 0))))
    g.add("wood" if mat == "roof" else "trim", lo, g.faces_fix(lo, [(0, 1, 2, 3)], lambda k, n, c: Vector((0, 0, -1))))
    if lod == 0 and mat == "roof":
        seg(g, mat, R0 + Vector((0, 0, 0.06)), R1 + Vector((0, 0, 0.06)), 0.13, n=6)
        if hip:
            for a, r in ((A, R0), (Bq, R1), (C, R1), (Dd, R0)): seg(g, mat, a + Vector((0, 0, 0.05)), r + Vector((0, 0, 0.06)), 0.1, n=5)
    return zt

def minnan_roof(g, L, Dp, ze, lod=0, R=None, lift=0.55, swallow=True, mat="roof"):
    """闽南曲面屋顶：沿 x 为脊，横剖面下凹，脊两端起翘，燕尾分叉"""
    S = Dp / 2; R = R or S * 0.5
    nx, ny = (16, 14) if lod == 0 else (6, 6)
    def top(x, y): return ze + R * (1 - abs(y) / S) ** 1.25 + lift * (abs(x) / (L / 2)) ** 2 * (1 - abs(y) / S) ** 0.5
    P, F = [], []
    for i in range(nx + 1):
        x = -L / 2 + L * i / nx
        for j in range(ny + 1):
            y = -S + 2 * S * j / ny; P.append(Vector((x, y, top(x, y))))
    for i in range(nx):
        for j in range(ny):
            a = i * (ny + 1) + j; F.append((a, a + ny + 1, a + ny + 2, a + 1))
    g.add(mat, P, g.faces_fix(P, F, lambda k, n, c: Vector((0, 0, 1))), uv=("curved", Vector((1, 0, 0)), Vector((0, 1, 0))))
    # 檐底（柚木）与侧边
    th = 0.3
    Q = [p - Vector((0, 0, th)) for p in P]
    g.add("wood", Q, g.faces_fix(Q, F, lambda k, n, c: Vector((0, 0, -1))))
    edges = []
    for i in range(nx): edges.append((i * (ny + 1), (i + 1) * (ny + 1)))
    for i in range(nx): edges.append((i * (ny + 1) + ny, (i + 1) * (ny + 1) + ny))
    for j in range(ny): edges.append((j, j + 1))
    for j in range(ny): edges.append((nx * (ny + 1) + j, nx * (ny + 1) + j + 1))
    for a, b in edges:
        pts = [P[a], P[b], Q[b], Q[a]]; c = (P[a] + P[b]) / 2
        g.add("trim", pts, g.faces_fix(pts, [(0, 1, 2, 3)], lambda k, n, cc: Vector((cc.x * (abs(cc.x) > L / 2 - 1e-3), cc.y * (abs(cc.y) > S - 1e-3), 0))))
    # 屋脊
    rp = []
    for i in range(13):
        x = -L / 2 + L * i / 12; rp.append(Vector((x, 0, top(x, 0) + 0.25)))
    if swallow:
        k = L / 2
        rp = [Vector((-k - 0.9, 0, top(-k, 0) + 1.2)), Vector((-k - 0.3, 0, top(-k, 0) + 0.55))] + rp + [Vector((k + 0.3, 0, top(k, 0) + 0.55)), Vector((k + 0.9, 0, top(k, 0) + 1.2))]
    for i in range(len(rp) - 1): seg(g, "brick" if mat == "roof" else mat, rp[i], rp[i + 1], 0.24, n=6)
    if swallow and lod == 0:
        for sx in (-1, 1):
            base = rp[0] if sx < 0 else rp[-1]
            for sy in (-1, 1):
                seg(g, "brick", base, base + Vector((sx * 0.8, sy * 0.35, 0.75)), 0.12, 0.05, n=5)
    if lod == 0:  # 瓦垄
        for i in range(1, int(L / 0.45)):
            x = -L / 2 + i * 0.45
            if abs(x) > L / 2 - 0.2: continue
            for sgn in (-1, 1):
                pts = [Vector((x, sgn * S * t, top(x, sgn * S * t) + 0.05)) for t in (0.04, 0.35, 0.7, 1.0)]
                for q in range(3): seg(g, mat, pts[q], pts[q + 1], 0.06, n=4)
    return top

# ---------------- 原型 ----------------
PROTOS = []
def proto(name, kind, W, D, H, floors, build, **kw):
    PROTOS.append(dict(name=name, kind=kind, W=W, D=D, H=H, floors=floors, build=build, kw=kw))

def walls_with_windows(g, W, D, z0, floors, fh, lod, wmat="plaster", kind="rect", ww=1.1, wh=2.0, sill_h=0.9, spacing=2.6,
                       shutters="shutter", skip_front=False, T=0.35, front_door=True, keystone=False, top=None):
    top = top if top is not None else z0 + floors * fh
    sides = [((-W / 2, -D / 2), (W / 2, -D / 2), (0, -1), W), ((W / 2, -D / 2), (W / 2, D / 2), (1, 0), D),
             ((W / 2, D / 2), (-W / 2, D / 2), (0, 1), W), ((-W / 2, D / 2), (-W / 2, -D / 2), (-1, 0), D)]
    for si, (p0, p1, n, L) in enumerate(sides):
        F = Facade(p0, p1, n)
        holes, wins = [], []
        nwin = max(1, int(L / spacing))
        for f in range(floors):
            for i in range(nwin):
                x = L * (i + 0.5) / nwin
                if si == 0 and skip_front: continue
                if si == 0 and f == 0 and front_door and i == nwin // 2:
                    holes.append(arch_pts(x, z0 + 0.0, 1.4, 2.7, "rect")); wins.append((x, z0, 1.4, 2.7, "rect", True)); continue
                z = z0 + f * fh + sill_h
                holes.append(arch_pts(x, z, ww, wh, kind, 8)); wins.append((x, z, ww, wh, kind, False))
        wall(g, wmat, F.B, [(0, z0), (L, z0), (L, top), (0, top)], holes, -T, 0)
        for (x, z, w, h, k, door) in wins:
            if door:
                box(g, "wood", (x - w / 2, -T * 0.6, z), (x + w / 2, -T * 0.45, z + h), F.B)
                if lod == 0: box(g, "trim", (x - w / 2 - 0.15, 0, z + h), (x + w / 2 + 0.15, 0.1, z + h + 0.22), F.B)
            else:
                window(g, F, x, z, w, h, k, T, lod, shutters=shutters, keystone=keystone)
    # 底层和楼层线脚
    return sides

def cornice(g, W, D, z, h=0.3, out=0.18, mat="trim"):
    bx(g, mat, 0, 0, z, W + 2 * out, D + 2 * out, h)
    bx(g, mat, 0, 0, z - 0.12, W + out, D + out, 0.12)

def plinth(g, W, D, h=0.75, mat="granite"):
    bx(g, mat, 0, 0, -1.5, W + 0.3, D + 0.3, h + 1.5)

def build_villa(g, lod, W, D, floors=2, ver=("front",), bays=5, roof="hip", ped=True, arch="round", fh=3.9, wall_mat="plaster", vd=2.6):
    """外廊洋楼：核心体 + 一到三面拱券外廊 + 宝瓶栏杆 + 四坡红瓦或平顶女儿墙"""
    PH = 0.9; plinth(g, W, D, PH)
    cw = W - (2 * vd if ("left" in ver and "right" in ver) else vd if ("left" in ver or "right" in ver) else 0)
    cd = D - (vd if "front" in ver else 0) - (vd if "back" in ver else 0)
    cx = (vd / 2 if "left" in ver else 0) - (vd / 2 if "right" in ver else 0)
    cy = (vd / 2 if "front" in ver else 0) - (vd / 2 if "back" in ver else 0)
    top = PH + floors * fh
    # 核心体
    gg = Geo(); walls_with_windows(gg, cw, cd, PH, floors, fh, lod, wmat=wall_mat, kind="rect" if arch == "round" else "seg", spacing=2.4, keystone=True)
    for i, p in enumerate(gg.v): gg.v[i] = p + Vector((cx, cy, 0))
    merge(g, gg)
    # 楼板与外廊
    for f in range(floors + 1):
        z = PH + f * fh
        bx(g, "trim", 0, 0, z - 0.32, W + 0.06, D + 0.06, 0.32)
        if f < floors: bx(g, "floor", 0, 0, z, W - 0.02, D - 0.02, 0.02)
    runs = {"front": ((-W / 2, -D / 2), (W / 2, -D / 2), (0, -1), W), "back": ((W / 2, D / 2), (-W / 2, D / 2), (0, 1), W),
            "left": ((-W / 2, D / 2), (-W / 2, -D / 2), (-1, 0), D), "right": ((W / 2, -D / 2), (W / 2, D / 2), (1, 0), D)}
    for side in ver:
        p0, p1, n, L = runs[side]; F = Facade(p0, p1, n)
        nb = max(2, round(L / (W / bays))) if side != "front" else bays
        bw = L / nb; pier = 0.55 if arch == "round" else 0.45
        for f in range(floors):
            z = PH + f * fh; zt = z + fh - 0.32
            holes = []
            for i in range(nb):
                a = bw * (i + 0.5)
                holes.append(arch_pts(a, z, bw - pier, fh - 0.32 - 0.55, arch if arch != "flat" else "rect", 10))
            wall(g, "plaster" if wall_mat != "brick" else "trim", F.B, [(0, z), (L, z), (L, zt), (0, zt)], holes, -0.45, 0)
            if lod == 0:
                for i in range(nb + 1):  # 壁柱和柱头
                    a = bw * i
                    box(g, "trim", (a - pier / 2 - 0.06, 0, z), (a + pier / 2 + 0.06, 0.08, z + 0.35), F.B)
                    box(g, "trim", (a - pier / 2 - 0.08, 0, z + fh - 0.32 - 0.75), (a + pier / 2 + 0.08, 0.1, z + fh - 0.32 - 0.6), F.B)
            if f > 0 or PH > 0.5:
                for i in range(nb):
                    a = bw * (i + 0.5); half = (bw - pier) / 2
                    if f == 0 and i == nb // 2 and side == "front": continue
                    balustrade(g, F, a - half, a + half, z, -0.22, lod, H=0.95)
        # 外廊天花
    if "front" in ver and lod == 0:  # 门前台阶
        for k in range(4): bx(g, "granite", 0, -D / 2 - 0.35 - k * 0.32, 0, 3.0, 0.34, PH - k * PH / 4)
    if roof == "hip":
        hip_roof(g, W, D, top, over=0.75, pitch=0.48, lod=lod)
    else:
        cornice(g, W, D, top - 0.05)
        bx(g, "concrete", 0, 0, top, W - 0.4, D - 0.4, 0.15)
        F = Facade((-W / 2, -D / 2), (W / 2, -D / 2), (0, -1))
        for p0, p1, n, L in runs.values():
            FF = Facade(p0, p1, n); balustrade(g, FF, 0.3, L - 0.3, top + 0.25, -0.2, lod, H=0.9)
        if ped:  # 正中山花
            pw = W * 0.38; z = top + 0.25
            outer = [(W / 2 - pw / 2, z), (W / 2 + pw / 2, z), (W / 2 + pw / 2, z + 1.4), (W / 2, z + 2.6), (W / 2 - pw / 2, z + 1.4)]
            wall(g, "trim", F.B, outer, [arch_pts(W / 2, z + 1.0, 0.9, 1.2, "round", 8)] if lod == 0 else [], -0.4, 0.05)

def merge(g, gg):
    o = len(g.v); g.v += gg.v
    for f, m, uv, sm in zip(gg.f, gg.fm, gg.fuv, gg.fs): g.f.append([i + o for i in f]); g.fm.append(m); g.fuv.append(uv); g.fs.append(sm)

def build_minnan(g, lod, W, D, bays=3, wings=False, H=4.6):
    """红砖大厝：花岗岩台基、红砖墙、凹进的入口、白色山墙线、燕尾脊曲面屋顶"""
    PH = 0.6; plinth(g, W, D, PH)
    T = 0.4; z0 = PH; ze = z0 + H
    F = Facade((-W / 2, -D / 2), (W / 2, -D / 2), (0, -1))
    rec = W / bays * 1.0
    holes = []
    for i in range(bays):
        x = W * (i + 0.5) / bays
        if i == bays // 2: continue
        holes.append(arch_pts(x, z0 + 1.2, 1.0, 1.5, "rect"))
    outer = [(0, z0), (W / 2 - rec / 2, z0), (W / 2 - rec / 2, ze), (0, ze)]
    outer2 = [(W / 2 + rec / 2, z0), (W, z0), (W, ze), (W / 2 + rec / 2, ze)]
    wall(g, "brick", F.B, outer, [h for h in holes if h[0][0] < W / 2], -T, 0)
    wall(g, "brick", F.B, outer2, [h for h in holes if h[0][0] > W / 2], -T, 0)
    # 花岗岩裙堵
    box(g, "granite", (0, 0, z0), (W / 2 - rec / 2, 0.04, z0 + 1.0), F.B); box(g, "granite", (W / 2 + rec / 2, 0, z0), (W, 0.04, z0 + 1.0), F.B)
    # 凹寿入口
    d = 1.6
    Fr = Facade((-rec / 2, -D / 2 + d), (rec / 2, -D / 2 + d), (0, -1))
    wall(g, "granite", Fr.B, [(0, z0), (rec, z0), (rec, ze), (0, ze)], [arch_pts(rec / 2, z0, 1.6, 2.8, "rect")], -T, 0)
    box(g, "wood", (rec / 2 - 0.8, -T * 0.6, z0), (rec / 2 + 0.8, -T * 0.4, z0 + 2.8), Fr.B)
    for sx in (-1, 1):
        Fs = Facade((sx * rec / 2, -D / 2), (sx * rec / 2, -D / 2 + d), (-sx, 0)) if sx > 0 else Facade((sx * rec / 2, -D / 2 + d), (sx * rec / 2, -D / 2), (-sx, 0))
        wall(g, "granite", Fs.B, [(0, z0), (d, z0), (d, ze), (0, ze)], [], -T, 0)
    for i, (x, *_r) in enumerate([]): pass
    for h in holes:
        x = (h[0][0] + h[1][0]) / 2
        if lod == 0:
            box(g, "granite", (x - 0.65, 0, z0 + 1.05), (x + 0.65, 0.06, z0 + 2.85), F.B, skip=())
        box(g, "glass", (x - 0.5, -T * 0.5, z0 + 1.2), (x + 0.5, -T * 0.45, z0 + 2.7), F.B)
        if lod == 0:
            for k in range(5): box(g, "granite", (x - 0.4 + k * 0.2 - 0.03, 0.06, z0 + 1.2), (x - 0.4 + k * 0.2 + 0.03, 0.1, z0 + 2.7), F.B)
    # 其他三面
    for p0, p1, n, L in [((W / 2, -D / 2), (W / 2, D / 2), (1, 0), D), ((W / 2, D / 2), (-W / 2, D / 2), (0, 1), W), ((-W / 2, D / 2), (-W / 2, -D / 2), (-1, 0), D)]:
        FF = Facade(p0, p1, n)
        if n[0] != 0:  # 山墙：跟着屋面曲线
            S = D / 2 + 0.6; R = S * 0.5
            prof = [(a, ze + R * (1 - abs(a - L / 2) / S) ** 1.25 - 0.15) for a in [L * i / 12 for i in range(13)]]
            outer = [(0, z0), (L, z0)] + list(reversed(prof))
            wall(g, "brick", FF.B, outer, [arch_pts(L / 2, ze + 0.6, 0.7, 0.7, "round", 8)] if lod == 0 else [], -T, 0)
            if lod == 0:
                for i in range(12):
                    a0, h0 = prof[i]; a1, h1 = prof[i + 1]; seg(g, "trim", FF.P(a0, 0.06, h0 + 0.05), FF.P(a1, 0.06, h1 + 0.05), 0.09, n=4)
        else:
            wall(g, "brick", FF.B, [(0, z0), (L, z0), (L, ze), (0, ze)], [], -T, 0)
    minnan_roof(g, W + 0.6, D + 1.2, ze, lod=lod)
    if wings:
        for sx in (-1, 1):
            ww, wd = W * 0.2, D * 0.9
            cx = sx * (W / 2 + ww / 2)

def build_shophouse(g, lod, units=3, uw=4.6, D=14, floors=3, seed=0):
    """骑楼：底层拱廊、上层长窗百叶、壁柱分开间、山花女儿墙"""
    rnd = random.Random(seed)
    W = units * uw; g0 = 4.3; fh = 3.5; top = g0 + (floors - 1) * fh; ad = 2.8
    plinth(g, W, D, 0.15)
    F = Facade((-W / 2, -D / 2), (W / 2, -D / 2), (0, -1))
    holes = []; wins = []
    for u in range(units):
        x = uw * (u + 0.5)
        holes.append(arch_pts(x, 0.15, uw - 0.9, g0 - 0.6, rnd.choice(["round", "seg", "rect"]), 10))
        for f in range(1, floors):
            for k in (-1, 1):
                wx = x + k * uw * 0.22; z = g0 + (f - 1) * fh + 0.55
                kk = rnd.choice(["rect", "seg", "round"]) if f == floors - 1 else "rect"
                holes.append(arch_pts(wx, z, 1.0, 2.3, kk, 8)); wins.append((wx, z, 1.0, 2.3, kk))
    # 女儿墙和山花
    prof = [(0, top + 1.1)]
    for u in range(units):
        x0 = uw * u; x1 = uw * (u + 1); xm = (x0 + x1) / 2; t = rnd.choice(["tri", "arc", "step", "flat"])
        if t == "tri": prof += [(x0 + 0.6, top + 1.1), (xm, top + 2.4), (x1 - 0.6, top + 1.1)]
        elif t == "arc": prof += [(x0 + 0.6, top + 1.1)] + [(xm + (uw / 2 - 0.6) * math.cos(math.pi * (1 - i / 8)), top + 1.1 + 1.1 * math.sin(math.pi * i / 8)) for i in range(9)]
        elif t == "step": prof += [(x0 + 0.8, top + 1.1), (x0 + 0.8, top + 1.8), (xm - 0.5, top + 1.8), (xm - 0.5, top + 2.3), (xm + 0.5, top + 2.3), (xm + 0.5, top + 1.8), (x1 - 0.8, top + 1.8), (x1 - 0.8, top + 1.1)]
        prof.append((x1, top + 1.1))
    outer = [(0, 0.15), (W, 0.15)] + list(reversed(prof))
    wall(g, "plaster", F.B, outer, holes, -0.5, 0)
    for (wx, z, w, h, kk) in wins: window(g, F, wx, z, w, h, kk, 0.5, lod, shutters="shutter" if seed % 2 else "wood", keystone=kk != "rect")
    if lod == 0:
        for u in range(units + 1):  # 壁柱
            box(g, "trim", (uw * u - 0.25 if u else 0, 0, 0.15), (uw * u + 0.25 if u < units else W, 0.12, top + 1.0), F.B)
        for f in range(1, floors):  # 楼层线
            box(g, "trim", (0, 0, g0 + (f - 1) * fh - 0.1), (W, 0.16, g0 + (f - 1) * fh + 0.12), F.B)
        box(g, "trim", (0, 0, top + 0.2), (W, 0.22, top + 0.5), F.B)
        for u in range(units):  # 招牌
            box(g, "wood", (uw * (u + 0.5) - 1.0, 0, g0 - 0.25), (uw * (u + 0.5) + 1.0, 0.08, g0 + 0.25), F.B)
    # 拱廊内的店面墙、廊顶、地面
    Fi = Facade((-W / 2, -D / 2 + ad), (W / 2, -D / 2 + ad), (0, -1))
    sh = [arch_pts(uw * (u + 0.5), 0.15, uw - 1.6, 3.0, "rect") for u in range(units)]
    wall(g, "plaster", Fi.B, [(0, 0.15), (W, 0.15), (W, g0), (0, g0)], sh, -0.3, 0)
    for u in range(units): box(g, "wood" if u % 2 else "glass", (uw * (u + 0.5) - (uw - 1.6) / 2, -0.2, 0.15), (uw * (u + 0.5) + (uw - 1.6) / 2, -0.15, 3.15), Fi.B)
    bx(g, "plaster", 0, -D / 2 + ad / 2, g0 - 0.05, W, ad, 0.05)
    bx(g, "floor", 0, -D / 2 + ad / 2, 0.15, W, ad, 0.02)
    # 侧墙、后墙、屋面
    for p0, p1, n, L in [((W / 2, -D / 2), (W / 2, D / 2), (1, 0), D), ((W / 2, D / 2), (-W / 2, D / 2), (0, 1), W), ((-W / 2, D / 2), (-W / 2, -D / 2), (-1, 0), D)]:
        FF = Facade(p0, p1, n); wall(g, "plaster", FF.B, [(0, 0.15), (L, 0.15), (L, top + 0.9), (0, top + 0.9)], [], -0.3, 0)
    bx(g, "concrete", 0, 0, top, W - 0.6, D - 0.6, 0.2)
    if lod == 0:
        for u in range(units):
            if rnd.random() < 0.6: bx(g, "plaster", -W / 2 + uw * (u + 0.5), D / 2 - 3, top, 2.4, 3.0, 2.6); hip_roof(g, 2.4, 3.0, top + 2.6, over=0.3, pitch=0.5, lod=1)
    return W

def build_house(g, lod, W, D, floors=2, roof="hip", balcony=True, wall_mat="plaster", fh=3.4, arch="rect"):
    PH = 0.6; plinth(g, W, D, PH)
    walls_with_windows(g, W, D, PH, floors, fh, lod, wmat=wall_mat, kind=arch, spacing=2.5, keystone=arch != "rect")
    top = PH + floors * fh
    for f in range(1, floors): bx(g, "trim", 0, 0, PH + f * fh - 0.15, W + 0.12, D + 0.12, 0.2)
    if balcony and floors > 1:
        z = PH + fh
        bx(g, "trim", 0, -D / 2 - 0.7, z - 0.2, W * 0.5, 1.4, 0.2)
        F = Facade((-W * 0.25, -D / 2 - 1.4), (W * 0.25, -D / 2 - 1.4), (0, -1))
        balustrade(g, F, 0, W * 0.5, z, 0.1, lod, H=0.95)
        for sx in (-1, 1): bx(g, "trim", sx * (W * 0.25 - 0.15), -D / 2 - 1.25, PH, 0.3, 0.3, fh - 0.2)
    if roof == "hip": hip_roof(g, W, D, top, over=0.6, pitch=0.5, lod=lod)
    elif roof == "gable": hip_roof(g, W, D, top, over=0.6, pitch=0.55, lod=lod, hip=False)
    else:
        cornice(g, W, D, top - 0.05); bx(g, "concrete", 0, 0, top, W - 0.3, D - 0.3, 0.12)
        for p0, p1, n, L in [((-W / 2, -D / 2), (W / 2, -D / 2), (0, -1), W), ((W / 2, -D / 2), (W / 2, D / 2), (1, 0), D), ((W / 2, D / 2), (-W / 2, D / 2), (0, 1), W), ((-W / 2, D / 2), (-W / 2, -D / 2), (-1, 0), D)]:
            FF = Facade(p0, p1, n); balustrade(g, FF, 0.2, L - 0.2, top + 0.25, -0.15, lod, H=0.8)

def build_modern(g, lod, W, D, floors=4, seed=0):
    """八九十年代的混凝土住宅：平顶、横向窗带、阳台、屋顶水箱"""
    rnd = random.Random(seed); fh = 3.0
    plinth(g, W, D, 0.3)
    walls_with_windows(g, W, D, 0.3, floors, fh, lod, wmat="plaster", kind="rect", ww=1.6, wh=1.5, sill_h=0.9, spacing=3.0, shutters=None, T=0.3)
    top = 0.3 + floors * fh
    for f in range(1, floors + 1):
        bx(g, "trim", 0, 0, 0.3 + f * fh - 0.12, W + 0.1, D + 0.1, 0.14)
        if f < floors and rnd.random() < 0.8:
            z = 0.3 + f * fh
            bx(g, "concrete", -W * 0.15, -D / 2 - 0.6, z - 0.15, W * 0.45, 1.2, 0.15)
            F = Facade((-W * 0.375, -D / 2 - 1.2), (W * 0.075, -D / 2 - 1.2), (0, -1))
            box(g, "trim", (0, -0.05, z), (W * 0.45, 0.05, z + 1.0), F.B)
    bx(g, "concrete", 0, 0, top, W - 0.2, D - 0.2, 0.15)
    bx(g, "trim", 0, 0, top, W + 0.1, D + 0.1, 0.9) if False else None
    for p0, p1, n, L in [((-W / 2, -D / 2), (W / 2, -D / 2), (0, -1), W), ((W / 2, -D / 2), (W / 2, D / 2), (1, 0), D), ((W / 2, D / 2), (-W / 2, D / 2), (0, 1), W), ((-W / 2, D / 2), (-W / 2, -D / 2), (-1, 0), D)]:
        FF = Facade(p0, p1, n); box(g, "plaster", (0, -0.2, top), (L, 0, top + 1.0), FF.B)
    bx(g, "plaster", W * 0.2, D * 0.1, top, 3.0, 3.5, 2.8)
    if lod == 0:
        seg(g, "metal", (W * 0.2 - 0.6, D * 0.1 - 2.4, top + 2.8), (W * 0.2 + 0.6, D * 0.1 - 2.4, top + 2.8), 0.6, n=10)
        hip_roof(g, 3.0, 3.5, top + 2.8, over=0.3, pitch=0.5, lod=1)

def build_church(g, lod, W=12, D=26, gothic=True):
    PH = 0.9; plinth(g, W, D, PH); H = 10
    walls_with_windows(g, W, D, PH, 1, H, lod, wmat="plaster", kind="pointed" if gothic else "round", ww=1.4, wh=5.6, sill_h=2.4, spacing=3.4, shutters=None, front_door=True)
    hip_roof(g, W, D, PH + H, over=0.5, pitch=1.0 if gothic else 0.6, lod=lod, hip=False, mat="roof")
    # 正面塔楼
    tw = W * 0.42; tz = PH + H
    bx(g, "plaster", 0, -D / 2 - tw / 2 + 0.3, 0, tw, tw, tz + 7)
    for sx in (-1, 1):
        for sy in (-1, 1): bx(g, "trim", sx * tw / 2, -D / 2 - tw / 2 + 0.3 + sy * tw / 2, 0, 0.6, 0.6, tz + 7.6)
    F = Facade((-tw / 2, -D / 2 - tw + 0.3), (tw / 2, -D / 2 - tw + 0.3), (0, -1))
    box(g, "glass", (tw / 2 - 0.8, 0.02, tz + 2), (tw / 2 + 0.8, 0.05, tz + 5), F.B)
    box(g, "wood", (tw / 2 - 1.0, 0.02, PH), (tw / 2 + 1.0, 0.05, PH + 3.6), F.B)
    if gothic:
        P = [Vector((-tw / 2, -D / 2 - tw / 2 + 0.3 - tw / 2, tz + 7)), Vector((tw / 2, -D / 2 - tw + 0.3, tz + 7)), Vector((tw / 2, -D / 2 + 0.3, tz + 7)), Vector((-tw / 2, -D / 2 + 0.3, tz + 7)), Vector((0, -D / 2 - tw / 2 + 0.3, tz + 7 + tw * 1.8))]
        P[0] = Vector((-tw / 2, -D / 2 - tw + 0.3, tz + 7))
        c = Vector((0, -D / 2 - tw / 2 + 0.3, tz + 7))
        g.add("roof", P, g.faces_fix(P, [(0, 1, 4), (1, 2, 4), (2, 3, 4), (3, 0, 4)], lambda k, n, cc: cc - c), uv=None)
        seg(g, "metal", (0, c.y, tz + 7 + tw * 1.8), (0, c.y, tz + 7 + tw * 1.8 + 1.6), 0.05, n=4)
    else:
        lathe(g, "roof", [(tw * 0.48, 0), (tw * 0.45, tw * 0.3), (tw * 0.32, tw * 0.55), (0.1, tw * 0.7)], 0, -D / 2 - tw / 2 + 0.3, n=16, B=basis((0, 0, tz + 7)))

def build_shed(g, lod, W, D):
    plinth(g, W, D, 0.3)
    walls_with_windows(g, W, D, 0.3, 1, 3.2, lod, wmat="plaster", spacing=2.6, shutters="shutter")
    hip_roof(g, W, D, 3.5, over=0.5, pitch=0.5, lod=lod, hip=False)

# ---------------- 树 ----------------
def build_tree(g, lod, kind, seed):
    rnd = random.Random(seed)
    if kind == "palm":
        H = 9 + rnd.random() * 3; pts = [Vector((0, 0, 0))]
        for i in range(1, 7): pts.append(Vector((0.25 * math.sin(i * 0.5) * i / 6, 0.15 * i / 6, H * i / 6)))
        for i in range(6): seg(g, "trunk", pts[i], pts[i + 1], 0.26 - i * 0.02, 0.24 - i * 0.02, n=6)
        top = pts[-1]
        for k in range(12 if lod == 0 else 6):
            a = 2 * math.pi * k / (12 if lod == 0 else 6) + rnd.random() * 0.3; L = 3.6 + rnd.random()
            d = Vector((math.cos(a), math.sin(a), 0)); side = Vector((-d.y, d.x, 0))
            rib = [top + d * (L * t) + Vector((0, 0, 0.9 * t - 2.2 * t * t)) for t in (0, 0.25, 0.5, 0.75, 1)]
            P, F = [], []
            for i, p in enumerate(rib):
                w = 0.55 * math.sin(math.pi * min(1, i / 4 + 0.15)); P += [p - side * w + Vector((0, 0, -0.15 * w)), p, p + side * w + Vector((0, 0, -0.15 * w))]
            for i in range(len(rib) - 1):
                a0 = i * 3; F += [(a0, a0 + 3, a0 + 4, a0 + 1), (a0 + 1, a0 + 4, a0 + 5, a0 + 2)]
            g.add("leaf", P, g.faces_fix(P, F, lambda kk, n, c: Vector((0, 0, 1))), smooth=True)
            g.add("leaf", P, [list(reversed(f)) for f in g.faces_fix(P, F, lambda kk, n, c: Vector((0, 0, 1)))], smooth=True)
        return H
    if kind == "banyan":
        H = 7
        seg(g, "trunk", (0, 0, 0), (0, 0, 3.6), 1.3, 1.0, n=8)
        for k in range(5):
            a = 2 * math.pi * k / 5 + rnd.random(); d = Vector((math.cos(a), math.sin(a), 0))
            seg(g, "trunk", (0, 0, 3.2), d * 5 + Vector((0, 0, 5.5)), 0.6, 0.3, n=6)
        n = 26 if lod == 0 else 8
        for k in range(n):
            a = rnd.random() * 2 * math.pi; r = math.sqrt(rnd.random()) * 9
            blob(g, "leaf", (math.cos(a) * r, math.sin(a) * r, 7.5 + rnd.random() * 3 - r * 0.2), (3.2 if lod == 0 else 5) * (0.8 + rnd.random() * 0.4), 0.6, 1, seed + k)
        if lod == 0:
            for k in range(14):
                a = rnd.random() * 2 * math.pi; r = 2 + rnd.random() * 7
                seg(g, "trunk", (math.cos(a) * r, math.sin(a) * r, 7), (math.cos(a) * r, math.sin(a) * r, 0), 0.06, n=4)
        return 12
    # 阔叶树：樟树、凤凰木一类
    H = 4 + rnd.random() * 3; s = 1 + rnd.random() * 0.6
    seg(g, "trunk", (0, 0, 0), (0, 0, H * 0.6), 0.3 * s, 0.22 * s, n=6)
    for k in range(3):
        a = 2 * math.pi * k / 3 + rnd.random(); seg(g, "trunk", (0, 0, H * 0.5), (math.cos(a) * 1.8 * s, math.sin(a) * 1.8 * s, H * 0.85), 0.15 * s, 0.08 * s, n=5)
    n = 14 if lod == 0 else 4
    for k in range(n):
        a = rnd.random() * 2 * math.pi; r = rnd.random() * 2.2 * s
        blob(g, "leaf", (math.cos(a) * r, math.sin(a) * r, H + rnd.random() * 1.6 * s), (1.8 if lod == 0 else 3.0) * s * (0.75 + rnd.random() * 0.5), 0.7, 1, seed * 31 + k)
    return H + 3 * s

# ---------------- 原型清单 ----------------
V = []
def add(name, kind, W, D, floors, fn):
    V.append((name, kind, W, D, floors, fn))
# 外廊洋楼（十种）
add("villa_a", "villa", 16, 13, 2, lambda g, l: build_villa(g, l, 16, 13, 2, ("front",), 5, "hip", arch="round"))
add("villa_b", "villa", 18, 15, 2, lambda g, l: build_villa(g, l, 18, 15, 2, ("front", "left", "right"), 5, "hip", arch="round"))
add("villa_c", "villa", 15, 12, 2, lambda g, l: build_villa(g, l, 15, 12, 2, ("front",), 3, "flat", ped=True, arch="round"))
add("villa_d", "villa", 20, 14, 3, lambda g, l: build_villa(g, l, 20, 14, 3, ("front",), 7, "hip", arch="seg"))
add("villa_e", "villa", 14, 14, 2, lambda g, l: build_villa(g, l, 14, 14, 2, ("front", "left"), 3, "hip", arch="round", wall_mat="brick"))
add("villa_f", "villa", 22, 16, 2, lambda g, l: build_villa(g, l, 22, 16, 2, ("front", "back"), 7, "flat", ped=True, arch="round"))
add("villa_g", "villa", 12, 11, 2, lambda g, l: build_villa(g, l, 12, 11, 2, ("front",), 3, "hip", arch="flat"))
add("villa_h", "villa", 26, 18, 3, lambda g, l: build_villa(g, l, 26, 18, 3, ("front", "left", "right"), 7, "hip", arch="round"))
add("villa_i", "villa", 17, 12, 2, lambda g, l: build_villa(g, l, 17, 12, 2, ("front",), 5, "flat", ped=False, arch="seg", wall_mat="brick"))
add("villa_j", "villa", 34, 16, 3, lambda g, l: build_villa(g, l, 34, 16, 3, ("front",), 11, "hip", arch="round"))
# 红砖大厝（四种）
add("minnan_a", "minnan", 14, 10, 1, lambda g, l: build_minnan(g, l, 14, 10, 3))
add("minnan_b", "minnan", 20, 12, 1, lambda g, l: build_minnan(g, l, 20, 12, 5))
add("minnan_c", "minnan", 10, 8, 1, lambda g, l: build_minnan(g, l, 10, 8, 3, H=4.0))
add("minnan_d", "minnan", 26, 14, 1, lambda g, l: build_minnan(g, l, 26, 14, 5, H=5.2))
# 骑楼（四种）
add("shop_2", "shop", 9.2, 14, 3, lambda g, l: build_shophouse(g, l, 2, 4.6, 14, 3, 1))
add("shop_3", "shop", 13.8, 14, 3, lambda g, l: build_shophouse(g, l, 3, 4.6, 14, 3, 2))
add("shop_4", "shop", 18.4, 15, 3, lambda g, l: build_shophouse(g, l, 4, 4.6, 15, 3, 3))
add("shop_3b", "shop", 13.8, 12, 2, lambda g, l: build_shophouse(g, l, 3, 4.6, 12, 2, 4))
# 小洋楼（七种）
add("house_a", "house", 10, 9, 2, lambda g, l: build_house(g, l, 10, 9, 2, "hip", True))
add("house_b", "house", 8, 7, 2, lambda g, l: build_house(g, l, 8, 7, 2, "gable", False))
add("house_c", "house", 12, 9, 3, lambda g, l: build_house(g, l, 12, 9, 3, "flat", True, arch="seg"))
add("house_d", "house", 9, 8, 2, lambda g, l: build_house(g, l, 9, 8, 2, "hip", True, wall_mat="brick", arch="round"))
add("house_e", "house", 7, 6, 1, lambda g, l: build_house(g, l, 7, 6, 1, "hip", False))
add("house_f", "house", 11, 10, 2, lambda g, l: build_house(g, l, 11, 10, 2, "flat", True, arch="round"))
add("house_g", "house", 14, 10, 2, lambda g, l: build_house(g, l, 14, 10, 2, "gable", True, wall_mat="brick"))
# 现代住宅（四种）
add("modern_a", "modern", 14, 10, 4, lambda g, l: build_modern(g, l, 14, 10, 4, 1))
add("modern_b", "modern", 20, 12, 5, lambda g, l: build_modern(g, l, 20, 12, 5, 2))
add("modern_c", "modern", 10, 9, 3, lambda g, l: build_modern(g, l, 10, 9, 3, 3))
add("modern_d", "modern", 26, 13, 6, lambda g, l: build_modern(g, l, 26, 13, 6, 4))
# 教堂（两种）
add("church_g", "church", 12, 26, 1, lambda g, l: build_church(g, l, 12, 26, True))
add("church_r", "church", 14, 24, 1, lambda g, l: build_church(g, l, 14, 24, False))
# 小屋（两种）
add("shed_a", "shed", 6, 4, 1, lambda g, l: build_shed(g, l, 6, 4))
add("shed_b", "shed", 9, 5, 1, lambda g, l: build_shed(g, l, 9, 5))
# 树
TREES = [("tree_palm", "palm", 1), ("tree_palm2", "palm", 2), ("tree_banyan", "banyan", 3), ("tree_broad", "broad", 4), ("tree_broad2", "broad", 5), ("tree_broad3", "broad", 6)]

# ---------------- 生成 Blender 对象 ----------------
def to_object(name, g):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in g.v], [], [tuple(f) for f in g.f])
    order = list(MATS.keys()); used = sorted(set(g.fm), key=order.index)
    for m in used: me.materials.append(MATS[m])
    idx = {m: i for i, m in enumerate(used)}
    uvl = me.uv_layers.new(name="UVMap")
    for pi, poly in enumerate(me.polygons):
        poly.material_index = idx[g.fm[pi]]; poly.use_smooth = g.fs[pi]
        n = poly.normal; mode = g.fuv[pi]; ts = TEX_SIZE.get(g.fm[pi], 2.0)
        for li in poly.loop_indices:
            p = me.vertices[me.loops[li].vertex_index].co
            if mode and mode[0] == "roof": u, v = p.dot(mode[1]), p.dot(mode[2])
            elif mode and mode[0] == "curved": u, v = p.x, abs(p.y) * 1.08
            elif abs(n.z) > 0.7: u, v = p.x, p.y
            elif abs(n.x) > abs(n.y): u, v = p.y * (1 if n.x > 0 else -1), p.z
            else: u, v = p.x * (-1 if n.y > 0 else 1), p.z
            uvl.data[li].uv = (u / ts, v / ts)
    me.validate(); me.update()
    ob = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(ob)
    return ob

meta = {"prototypes": [], "trees": []}
x_cursor = 0
for name, kind, W, D, floors, fn in V:
    ent = {"name": name, "kind": kind, "W": W, "D": D, "floors": floors}
    for lod in (0, 1):
        g = Geo(); fn(g, lod)
        ob = to_object(f"{name}_L{lod}", g)
        zs = [v.z for v in g.v]; ent["H"] = round(max(zs), 2); ent[f"tris{lod}"] = sum(len(f) - 2 for f in g.f)
        ob.location = (x_cursor, 0 if lod == 0 else 40, 0)
    x_cursor += max(W, D) + 8
    meta["prototypes"].append(ent)
for name, kind, seed in TREES:
    ent = {"name": name, "kind": kind}
    for lod in (0, 1):
        g = Geo(); ent["H"] = build_tree(g, lod, kind, seed); ob = to_object(f"{name}_L{lod}", g)
        ent[f"tris{lod}"] = sum(len(f) - 2 for f in g.f); ob.location = (x_cursor, 0 if lod == 0 else 40, 0)
    x_cursor += 20
    meta["trees"].append(ent)

tot0 = sum(p["tris0"] for p in meta["prototypes"]); tot1 = sum(p["tris1"] for p in meta["prototypes"])
print("PROTOTYPES", len(meta["prototypes"]), "tris L0", tot0, "L1", tot1)
for p in meta["prototypes"] + meta["trees"]: print("  ", p["name"], p["tris0"], p["tris1"], p.get("H"))

if PREVIEW:
    # 预览：一排排摆开，用 Eevee 渲一张总览
    sc = bpy.context.scene
    try: sc.render.engine = "BLENDER_EEVEE_NEXT"
    except Exception: sc.render.engine = "BLENDER_EEVEE"
    sc.render.resolution_x, sc.render.resolution_y = 2000, 900
    world = bpy.data.worlds.new("w"); sc.world = world
    try: world.use_nodes = True
    except Exception: pass
    world.node_tree.nodes["Background"].inputs[0].default_value = (0.75, 0.82, 0.9, 1); world.node_tree.nodes["Background"].inputs[1].default_value = 0.8
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN")); sun.data.energy = 4; sun.rotation_euler = (0.85, 0.2, 0.9); sc.collection.objects.link(sun)
    gp = bpy.data.meshes.new("ground"); gp.from_pydata([(-20, -60, 0), (x_cursor, -60, 0), (x_cursor, 80, 0), (-20, 80, 0)], [], [(0, 1, 2, 3)])
    go = bpy.data.objects.new("ground", gp); sc.collection.objects.link(go)
    gm = bpy.data.materials.new("g"); gm.diffuse_color = (0.55, 0.6, 0.45, 1); gp.materials.append(gm)
    part = int(ARGV[2]) if len(ARGV) > 2 else 0
    span = x_cursor / 3
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam")); sc.collection.objects.link(cam); sc.camera = cam
    cx = span * (part + 0.5)
    cam.location = (cx, -95, 70); cam.data.lens = 50
    d = Vector((cx, 10, 4)) - cam.location; cam.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
    sc.render.filepath = PREVIEW
    bpy.ops.render.render(write_still=True)
else:
    out = os.path.join(ROOT, "gulangyu", "prototypes.glb")
    for ob in bpy.context.scene.objects: ob.location = (0, 0, 0)
    bpy.ops.export_scene.gltf(filepath=out, export_format="GLB", export_image_format="NONE", export_yup=True, export_apply=False,
                              export_texcoords=True, export_normals=True, export_materials="EXPORT", export_animations=False,
                              export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=7,
                              export_draco_position_quantization=14, export_draco_normal_quantization=8, export_draco_texcoord_quantization=11)
    json.dump(meta, open(os.path.join(ROOT, "gulangyu", "prototypes.json"), "w"), indent=1)
    print("WROTE", out, os.path.getsize(out))
