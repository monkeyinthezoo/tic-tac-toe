"""Packs open map data for Corktown, Detroit into ../scene.js (run: python build_scene.py <work dir>).

Work dir holds ov/*.geojson (Overture Maps extracts), work/dem.npy (USGS 1 m DEM at 2 m,
local metres), work/canopy.npy (canopy height, 1 m) and, when available, work/meas.json
(per-building roof measurements from measure_roofs.py). Output units: decimetres, x east, y north, origin 42.33,-83.069.
"""
import base64, json, math, os, sys, warnings
import numpy as np
import shapely
from pyproj import Transformer
from scipy import ndimage
from shapely.geometry import LineString, Point, Polygon, shape
from shapely.strtree import STRtree
warnings.filterwarnings('ignore')
W = sys.argv[1]
X0, X1, Y0, Y1, BASE = -1150, 1240, -680, 720, 180.0
tr = Transformer.from_crs(4326, '+proj=tmerc +lat_0=42.33 +lon_0=-83.069 +k=1 +x_0=0 +y_0=0 +datum=NAD83 +units=m', always_xy=True)

def load(n):
    out = []
    for f in json.load(open(f'{W}/ov/{n}.geojson'))['features']:
        g = shapely.transform(shape(f['geometry']), lambda a: np.c_[tr.transform(a[:, 0], a[:, 1])])
        out.append((f['properties'], g))
    return out
name = lambda p: (p.get('names') or {}).get('primary')
dm = lambda pts: [int(round(v * 10)) for p in pts for v in p[:2]]
polys = lambda g: [q for q in ([g] if g.geom_type == 'Polygon' else getattr(g, 'geoms', [])) if q.geom_type == 'Polygon' and not q.is_empty]
lines = lambda g: [q for q in ([g] if g.geom_type == 'LineString' else getattr(g, 'geoms', [])) if q.geom_type == 'LineString' and not q.is_empty]
frame = shapely.box(X0 + 6, Y0 + 6, X1 - 6, Y1 - 6)

# ---------- terrain
dem = np.load(f'{W}/work/dem.npy')
H, WW = dem.shape
# the 2017 survey caught the ballpark mid-construction: level the finished field
_f = next(g for p, g in load('land_use') if p['class'] == 'stadium' and frame.intersects(g))
_yy, _xx = np.mgrid[0:H, 0:WW]; _in = shapely.contains_xy(_f.buffer(6), X0 + 2*_xx + 1, Y1 - 2*_yy - 1)
_w = ndimage.gaussian_filter(_in.astype(float), 2); _w = np.where(_in, np.maximum(_w, .5)*2 - 1, 0).clip(0, 1); _w = np.where(shapely.contains_xy(_f.buffer(-2), X0 + 2*_xx + 1, Y1 - 2*_yy - 1), 1, _w)
dem = dem*(1 - _w) + np.percentile(dem[_in], 25)*_w
def ground(x, y):
    c = min(max((x - X0) / 2 - .5, 0), WW - 1.001); r = min(max((Y1 - y) / 2 - .5, 0), H - 1.001)
    i, j = int(r), int(c); a, b = r - i, c - j
    return float((dem[i, j]*(1-b)+dem[i, j+1]*b)*(1-a)+(dem[i+1, j]*(1-b)+dem[i+1, j+1]*b)*a) - BASE
NX, NY = (X1 - X0)//4 + 1, (Y1 - Y0)//4 + 1
grid = np.array([[ground(X0 + 4*i, Y1 - 4*j) for i in range(NX)] for j in range(NY)])
terrain = dict(nx=NX, ny=NY, x0=X0, y1=Y1, s=4, d=base64.b64encode(np.round(grid*100).astype('<i2').tobytes()).decode())

# ---------- streets
WIDTH = dict(primary=22, secondary=13, tertiary=11, residential=8.6, unclassified=9, service=5.2, motorway=13, unknown=6, living_street=7, pedestrian=6, track=3)
roads, walks, cross, rails, decks, named = [], [], [], [], [], []
spans = {}
def deck(ln, rules, w, rail=False, key=''):
    for fl in rules or []:
        if 'is_bridge' not in (fl.get('values') or []): continue
        a, b = fl.get('between') or [0, 1]
        s = shapely.ops.substring(ln, a*ln.length, b*ln.length)
        if s.length > .5: spans.setdefault((key, w, rail), []).append(s)
def reach(end, d):
    """extend a bridge end along its heading until the bank is reached; returns (metres, elevation)"""
    e = [ground(end[0]+d[0]*t, end[1]+d[1]*t) for t in range(0, 17)]; m = max(e)
    t = next(i for i, v in enumerate(e) if v > m - .35); return t + 1, e[min(t+1, 16)]
def build_decks():
    for (key, w, rail), ss in spans.items():
        g = shapely.ops.linemerge(ss) if len(ss) > 1 else ss[0]
        for q in lines(g):
            c = [np.array(v[:2]) for v in q.coords]
            if q.length < 3 or not q.intersects(frame): continue
            d0 = c[0]-c[1]; d0 = d0/np.hypot(*d0); d1 = c[-1]-c[-2]; d1 = d1/np.hypot(*d1)
            t0, z0 = reach(c[0], d0); t1, z1 = reach(c[-1], d1)
            decks.append(dict(p=dm([c[0]+d0*t0, *c, c[-1]+d1*t1]), w=w, a=round(z0, 2), b=round(z1, 2), r=int(rail)))
import shapely.ops
for p, g in load('segment'):
    if p['subtype'] == 'rail':
        for q in lines(g.intersection(frame)):
            rails.append(dm(q.simplify(.2).coords)); 
        for q in lines(g): deck(q, p.get('rail_flags'), 4.4, True, p['id'])
        continue
    c, sub = p['class'], p.get('subclass')
    for q in lines(g):
        if not q.intersects(frame): continue
        if c in ('footway', 'path', 'steps', 'cycleway'):
            L = q.length
            rules = p.get('subclass_rules') or [dict(value=sub, between=[0, 1])]
            xs = [r['between'] or [0, 1] for r in rules if r['value'] in ('crosswalk', 'cycle_crossing')]
            deck(q, p.get('road_flags'), 2.6, False, 'walk')
            for a, b in xs:
                s = shapely.ops.substring(q, a*L, b*L)
                if s.length > 3: cross.append(dm(s.coords))
            cur = 0
            for a, b in sorted(xs) + [[1, 1]]:
                if a > cur + 1e-6:
                    s = shapely.ops.substring(q, cur*L, a*L)
                    for z in lines(s.intersection(frame)): walks.append(dm(z.simplify(.15).coords) )
                cur = max(cur, b)
            continue
        w = WIDTH.get(c, 7)
        if sub == 'alley': w = 4.2
        if sub == 'parking_aisle': w = 6
        if sub == 'driveway': w = 3.4
        if sub == 'link': w = 6.5
        deck(q, p.get('road_flags'), w, False, (name(p) or '') + c)
        n = name(p)
        for z in lines(q.intersection(frame)):
            z = z.simplify(.15)
            roads.append([c if sub not in ('alley', 'driveway', 'parking_aisle', 'link') else sub, w, n or '', dm(z.coords)])
            if n and c not in ('motorway', 'service', 'footway') and sub != 'link': named.append((n, z, w))
build_decks()
ntree = STRtree([z for _, z, _ in named])

# ---------- buildings
OVERRIDE = {'The Godfrey Detroit': (26, 7), 'The Corner': (15.5, 4), 'Michigan Central Station': (20, 3)}
FRAME = [0xe9e4d8, 0xd9cfb4, 0xb9c4b1, 0x8fa3ad, 0x5f7a86, 0xa8584a, 0x7b8a6a, 0xd8b56a, 0x8d9094, 0xf1eee6, 0x56616b, 0xc9b9a0, 0x6d4a44, 0x9db7bd]
BRICK = [0x9a7262, 0xa87d6b, 0x8c6658, 0xb18a75, 0x967465]
lid = json.load(open(f'{W}/work/meas.json')) if os.path.exists(f'{W}/work/meas.json') else {}
parts = {}
for p, g in load('building_part'): parts.setdefault(p['building_id'], []).append((p, g))
shops = [(p, g) for p, g in load('place') if (p.get('operating_status') or 'open') == 'open' and p.get('confidence', 0) >= .7]
blds, bpoly = [], []
def h32(s): 
    v = 2166136261
    for ch in s: v = ((v ^ ord(ch)) * 16777619) & 0xffffffff
    return v
def front(poly):
    best = None; c = list(poly.exterior.coords)
    for i in range(len(c) - 1):
        (ax, ay), (bx, by) = c[i][:2], c[i+1][:2]; L = math.hypot(bx-ax, by-ay)
        if L < 3: continue
        nx, ny = (by-ay)/L, -(bx-ax)/L          # outward for CCW
        mx, my = (ax+bx)/2, (ay+by)/2
        ray = LineString([(mx+nx*.3, my+ny*.3), (mx+nx*45, my+ny*45)])
        for k in ntree.query(ray, predicate='intersects'):
            pt = ray.intersection(named[k][1]); d = pt.distance(Point(mx, my)) - named[k][2]/2
            sc = d - min(L, 12)*.35 - (8 if named[k][0].startswith('Michigan') else 0)
            if best is None or sc < best[0]: best = (sc, i, named[k][0], d)
    return best
def gable(poly, eave, rise, along):
    """split footprint on its ridge; returns planes as (poly, a, b, c): z = a*x + b*y + c, plus ridge line"""
    r = poly.minimum_rotated_rectangle; c = np.array(r.exterior.coords)[:4]
    u = c[1]-c[0]; v = c[2]-c[1]
    if np.hypot(*u) < np.hypot(*v): u, v = v, u
    if along == 1: u, v = v, u
    u = u/np.hypot(*u); n = np.array([-u[1], u[0]]); m = c.mean(0); half = abs((c - m) @ n).max()
    out = []
    ov = poly.buffer(.38, join_style='mitre', mitre_limit=2.5).simplify(.05)
    for s in (1, -1):
        hp = Polygon([m+u*200, m-u*200, m-u*200+n*s*200, m+u*200+n*s*200])
        k = -rise/half; N = n*s*k                       # z = eave+rise + k*dist
        for q in polys(ov.intersection(hp)):
            if q.area > .3: out.append([dm(shapely.geometry.polygon.orient(q).exterior.coords[:-1]), round(N[0], 4), round(N[1], 4), round(eave + rise - float(N @ m), 3)])
    return out, [round(float(v), 4) for v in (*m, *u, half)]
for p, g in load('building'):
    for g in polys(g)[:1]:
        c = g.centroid
        if not frame.contains(c): continue
        g = shapely.geometry.polygon.orient(Polygon(g.exterior).simplify(.12)); A = g.area
        if A < 9: continue
        n = name(p); cls, sub = p.get('class'), p.get('subtype'); L = lid.get(p['id'], {})
        roof = L.get('roof')
        if roof == 'gable' and L['rise'] > 7: roof = 'complex'; L = {**L, 'rise': None}
        # a tower or an overhanging tree must not raise the whole roof: fall back to the median height
        h = (L['med'] if roof == 'flat' or (roof and (A > 300 or L['h'] > 1.9*L['med'])) else L['h'] if roof else None) or p.get('height') or (3.2 * p['num_floors'] if p.get('num_floors') else (3.2 if A < 60 else 5))
        fl = p.get('num_floors')
        if n in OVERRIDE: h, fl = OVERRIDE[n]
        h = max(h, 2.6); f = front(g); st = f[2] if f else ''; onmich = st.startswith('Michigan') and f[3] < 14
        if cls in ('garage', 'garages', 'shed', 'carport') or (A < 42): k = 'g'
        elif cls in ('house', 'semidetached_house', 'terrace', 'detached') or (sub == 'residential' and A < 190): k = 'h'
        elif cls == 'roof': k = 'c'
        elif h > 34: k = 't'
        elif onmich or cls in ('retail',): k = 's'
        elif sub is None and A < 230 and h < 11 and not onmich: k = 'h'
        else: k = 'b'
        q = h32(p['id']); b = dict(k=k, h=round(h, 1), p=dm(g.exterior.coords[:-1]), z=round(min(ground(x, y) for x, y in g.exterior.coords), 2), s=q % 9973)
        if f: b['f'] = f[1]; b['st'] = st
        if n: b['n'] = n
        if fl: b['fl'] = fl
        if n in ('Michigan Central Station', 'Most Holy Trinity Church', "St. Peter's Episcopal Church", 'Roosevelt Warehouse', 'Bagley Mobility Hub', 'The Godfrey Detroit', 'The Corner', 'Fort Street Presbyterian Church'): b['lm'] = n
        r = g.minimum_rotated_rectangle.exterior.coords
        sh = sorted([math.dist(r[0], r[1]), math.dist(r[1], r[2])])[0]
        if k in 'hg' and sh < 15 and roof != 'flat':
            rise = L.get('rise') or min(sh*.5*(.95 if k == 'h' else .55), h*.45); top = L['eave'] + rise if roof == 'gable' else h if roof else h*1.08
            eave = max(top - rise, 2.3 if k == 'g' else 2.9)
            b['r'], b['g'] = gable(g, eave, rise, L.get('along', 0)); b['e'] = round(eave, 2); b['ri'] = round(rise, 2)
        b['c'] = L.get('wall') or (BRICK[q//7 % 5] if (k in 'sb' and q % 10 < 7) or (k == 'h' and q % 100 < 26) else FRAME[q//11 % len(FRAME)])
        b['m'] = 'b' if b['c'] in BRICK else 'w'
        if L.get('rc') and L.get('green', 1) < .5: b['rc'] = sum(min(255, int(v*1.12)) << s for v, s in zip(L['rc'], (16, 8, 0)))
        if roof: b['ms'] = 1
        b['id'] = p['id']                       # Overture GERS id, stable between map releases
        if 'r' in b: b['ps'] = 1 if roof == 'gable' and L.get('rise') else 0   # 1 = pitch fitted to laser points, 0 = typical pitch
        if p['id'] in parts and b.get('lm') == 'Michigan Central Station':
            b['pt'] = [dict(h=t.get('height'), fl=t.get('num_floors'), mf=t.get('min_floor'), p=dm(shapely.geometry.polygon.orient(gg).exterior.coords[:-1])) for t, gg in parts[p['id']]]
        blds.append(b); bpoly.append(g)
for ps in list(parts.values()):          # mapped towers that rise from a lower block
    for p, g in ps:
        g = polys(g)[0]; i = next((i for i, q in enumerate(bpoly) if q.contains(g.representative_point())), None)
        if i is None or blds[i].get('lm') or (p.get('height') or 0) < max(30, blds[i]['h'] + 10): continue
        b = dict(k='t', h=p['height'], p=dm(shapely.geometry.polygon.orient(Polygon(g.exterior)).exterior.coords[:-1]), z=blds[i]['z'], s=h32(p['id']) % 9973, c=0, m='w'); blds.append(b); bpoly.append(g)
btree = STRtree(bpoly)
import re
for t, pt in sorted(shops, key=lambda a: -a[0]['confidence']):      # one sign, on the building the business sits in
    n = name(t)
    if not n or len(n) > 28 or re.search(r"\b(llc|llp|inc|atm|parade|realty|attorney|law|foundation|consult\w*|rescue|studio @.*)\b", n, re.I): continue
    i = btree.nearest(pt); b = blds[i]
    if b['k'] not in 'sb' or bpoly[i].distance(pt) > 8: continue
    sg = b.setdefault('sg', [])
    if len(sg) < 4 and not any(n.lower()[:6] == z.lower()[:6] for z in sg): sg.append(n)

# ---------- areas
KEEP = {'park': 'park', 'grass': 'grass', 'dog_park': 'park', 'pitch': 'pitch', 'stadium': 'grass', 'playground': 'play', 'garden': 'garden', 'flowerbed': 'garden', 'allotments': 'garden', 'construction': 'dirt', 'brownfield': 'dirt', 'pedestrian': 'plaza', 'meadow': 'grass', 'track': 'plaza', 'farmland': 'garden'}
areas, construct = [], []
for p, g in load('land_use'):
    if p['class'] in KEEP:
        for q in polys(g.intersection(frame)):
            areas.append([KEEP[p['class']], name(p) or '', dm(q.exterior.coords)])
infra = load('infrastructure'); pts, fences, power = {}, [], []
PT = dict(street_lamp='lamp', traffic_signals='sig', fire_hydrant='hyd', bus_stop='bus', bench='bench', utility_pole='pole', power_pole='pole', waste_basket='bin', stop='stop', bicycle_rental='bike')
for p, g in infra:
    c = p['class']
    if c in PT and g.geom_type == 'Point' and frame.contains(g): pts.setdefault(PT[c], []).extend(dm([(g.x, g.y)]))
    if c in ('fence', 'hedge', 'wall', 'retaining_wall'):
        for q in (lines(g) or [LineString(z.exterior) for z in polys(g)]):
            if q.intersects(frame): fences.append([c[0] if c != 'retaining_wall' else 'w', dm(q.intersection(frame).simplify(.1).coords) if q.within(frame) else []])
    if c == 'parking':
        for q in polys(g.intersection(frame)): areas.append(['lot', '', dm(q.exterior.coords)])
fences = [f for f in fences if f[1]]

# ---------- trees from measured canopy
_c = f'{W}/work/canopy_lidar.npy'; can = np.load(_c if os.path.exists(_c) else f'{W}/work/canopy.npy'); sm = ndimage.gaussian_filter(can, 1.1)
pk = (sm == ndimage.maximum_filter(sm, size=7)) & (sm > 2.4)
rtree = STRtree([z.buffer(w/2 - .4) for _, z, w in named]); trees = []
for r, c in zip(*np.nonzero(pk)):
    x, y = X0 + c + .5, Y1 - r - .5; P = Point(x, y); hgt = float(can[max(r-1, 0):r+2, max(c-1, 0):c+2].max())
    if not frame.contains(P): continue
    for i in btree.query(P.buffer(1.2), predicate='intersects'):
        b = bpoly[i]; q = b.exterior.interpolate(b.exterior.project(P)); d = b.exterior.distance(P)
        if d > 3 and b.contains(P): P = None; break
        s = -1 if b.contains(P) else 1; v = np.array([P.x-q.x, P.y-q.y])*s; v = v/(np.hypot(*v) or 1); P = Point(q.x+v[0]*1.6, q.y+v[1]*1.6)
    if P is None or btree.query(P, predicate='within').size: continue
    for i in rtree.query(P, predicate='within'):
        q = rtree.geometries[i].exterior; P = q.interpolate(q.project(P))
    trees += [*dm([(P.x, P.y)]), int(round(hgt*10*1.08))]
osm = 0; have = STRtree([Point(trees[i]/10, trees[i+1]/10) for i in range(0, len(trees), 3)])
for p, g in load('land'):
    if p['class'] == 'tree' and g.geom_type == 'Point' and frame.contains(g) and not have.query(g.buffer(3), predicate='intersects').size and not btree.query(g, predicate='within').size:
        trees += [*dm([(g.x, g.y)]), 48 + h32(p['id']) % 25]; osm += 1

# ---------- downtown skyline beyond the frame
sky = []
def far(p, g, h, mh=0):
    for q in polys(g)[:1]:
        c = q.centroid
        if c.x > X1 - 6 and h > 22: sky.append([round(h, 1), mh, int(p['facade_color'][1:], 16) if p.get('facade_color') else 0, name(p) or '', dm(shapely.geometry.polygon.orient(Polygon(q.exterior).simplify(1)).exterior.coords[:-1])])
dp = load('dt_part'); hasp = {p['building_id'] for p, _ in dp if (p.get('height') or 0) > 30}
for p, g in load('dt'):
    if p['id'] not in hasp and p.get('height'): far(p, g, p['height'])
    elif p.get('height') and p['id'] in hasp and not [1 for q, _ in dp if q['building_id'] == p['id'] and (q.get('height') or 0) > p['height']*.8]: far(p, g, p['height'])
for p, g in dp:
    if p.get('height'): far(p, g, p['height'], p.get('min_height') or 0)

S = dict(terrain=terrain, roads=roads, walks=walks, cross=cross, rails=rails, decks=decks, b=blds, areas=areas, pts=pts, fences=fences, trees=trees, sky=sky)
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'scene.js')
rec = lambda v: '[\n' + ',\n'.join(json.dumps(i, separators=(',', ':')) for i in v) + ']' if isinstance(v, list) and v and not isinstance(v[0], (int, float)) else json.dumps(v, separators=(',', ':'))
open(out, 'w').write('window.SCENE={\n' + ',\n'.join(f'"{k}":{rec(v)}' for k, v in S.items()) + '\n};\n')
from collections import Counter
print('bytes', os.path.getsize(out), {k: len(v) for k, v in S.items()}, Counter(b['k'] for b in blds), 'trees', len(trees)//3, 'mapped-only', osm, 'measured roofs', sum('ms' in b for b in blds), 'signs', sum('sg' in b for b in blds), {k: len(v)//2 for k, v in pts.items()})
print('mich', [(b['k'], b['h'], b.get('sg')) for b in blds if b.get('st', '').startswith('Michigan')][:60])
