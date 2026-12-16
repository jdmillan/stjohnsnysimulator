"""Bake OpenStreetMap + terrain for the St. John's campus into data/world.json and data/height.bin.

Run: python3 -I tools/bake.py   (network once; raw downloads cached in tools/cache/, never shipped)
"""
import json, math, os, struct, sys, urllib.error, urllib.parse, urllib.request, zlib
from array import array

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE = os.path.join(ROOT, "tools", "cache")
OUT = os.path.join(ROOT, "data")
UA = {"User-Agent": "campus-sim-bake/0.1 (one-time offline bake)"}

LAT0, LON0 = 40.72160, -73.79460
S, W, N, E = 40.7125, -73.8055, 40.7305, -73.7840   # outer bounds
KX = 111320 * math.cos(math.radians(LAT0))
KZ = 110574
STEP = 5.0  # terrain grid, metres


def proj(lat, lon):
    return ((lon - LON0) * KX, -(lat - LAT0) * KZ)


def fetch(url, name, data=None):
    path = os.path.join(CACHE, name)
    if not os.path.exists(path):
        os.makedirs(CACHE, exist_ok=True)
        req = urllib.request.Request(url, data=data, headers=UA)
        with urllib.request.urlopen(req, timeout=240) as r, open(path, "wb") as f:
            f.write(r.read())
    with open(path, "rb") as f:
        return f.read()


# ---------- terrain: USGS 3DEP bare-earth DEM (1 m lidar here), float32 TIFF read without libraries ----------
def tiff_raw(buf):
    """Uncompressed (tiled or striped, chunky) TIFF -> (w, h, bytes per pixel, sample format, raw bytes)."""
    bo = "<" if buf[:2] == b"II" else ">"
    off = struct.unpack(bo + "I", buf[4:8])[0]
    n, tags = struct.unpack(bo + "H", buf[off:off + 2])[0], {}
    for k in range(n):
        e = off + 2 + k * 12
        tag, typ, cnt = struct.unpack(bo + "HHI", buf[e:e + 8])
        fmt = {3: "H", 4: "I", 16: "Q"}.get(typ)
        if not fmt: continue
        size = struct.calcsize(fmt) * cnt
        data = buf[e + 8:e + 12] if size <= 4 else buf[struct.unpack(bo + "I", buf[e + 8:e + 12])[0]:][:size]
        tags[tag] = struct.unpack(bo + fmt * cnt, data[:size])
    w, h = tags[256][0], tags[257][0]
    assert tags.get(259, (1,))[0] == 1 and tags.get(284, (1,))[0] == 1, "need uncompressed, interleaved TIFF"
    bpp = sum(tags[258]) // 8
    if 322 in tags:   # tiled
        tw, th, across = tags[322][0], tags[323][0], (w + tags[322][0] - 1) // tags[322][0]
        rows = [bytearray(w * bpp) for _ in range(h)]
        for t, o in enumerate(tags[324]):
            tx, ty = t % across, t // across
            for r in range(th):
                y = ty * th + r
                if y >= h: break
                cw = min(tw, w - tx * tw)
                rows[y][tx * tw * bpp:(tx * tw + cw) * bpp] = buf[o + r * tw * bpp:o + (r * tw + cw) * bpp]
        raw = b"".join(rows)
    else:
        raw = b"".join(buf[o:o + c] for o, c in zip(tags[273], tags[279]))
    return w, h, bpp, bo, raw


def tiff_f32(buf):
    w, h, bpp, bo, raw = tiff_raw(buf)
    assert bpp == 4, "need float32"
    return w, h, array("f", raw) if bo == "<" and sys.byteorder == "little" else struct.unpack(bo + "%df" % (w * h), raw)


def png_rgba(buf):
    """8-bit PNG (grey, RGB, palette or RGBA) -> (w, h, list of (r, g, b, a))."""
    pos, idat, plte, trns = 8, b"", None, b""
    while pos < len(buf):
        n, typ = struct.unpack(">I4s", buf[pos:pos + 8]); d = buf[pos + 8:pos + 8 + n]; pos += 12 + n
        if typ == b"IHDR": w, h, depth, ct = struct.unpack(">IIBB", d[:10])
        elif typ == b"PLTE": plte = d
        elif typ == b"tRNS": trns = d
        elif typ == b"IDAT": idat += d
    assert depth == 8, "need 8-bit PNG"
    ch = {0: 1, 2: 3, 3: 1, 4: 2, 6: 4}[ct]
    raw, stride, prev, out = zlib.decompress(idat), w * ch, bytearray(w * ch), []
    for y in range(h):
        f, line = raw[y * (stride + 1)], bytearray(raw[y * (stride + 1) + 1:(y + 1) * (stride + 1)])
        for i in range(stride):
            a = line[i - ch] if i >= ch else 0; b = prev[i]; c = prev[i - ch] if i >= ch else 0
            if f == 1: line[i] = (line[i] + a) & 255
            elif f == 2: line[i] = (line[i] + b) & 255
            elif f == 3: line[i] = (line[i] + (a + b) // 2) & 255
            elif f == 4:
                pa, pb, pc = abs(b - c), abs(a - c), abs(a + b - 2 * c)
                line[i] = (line[i] + (a if pa <= pb and pa <= pc else b if pb <= pc else c)) & 255
        prev = line
        for x in range(w):
            if ct == 3:
                k = line[x]; out.append((plte[k * 3], plte[k * 3 + 1], plte[k * 3 + 2], trns[k] if k < len(trns) else 255))
            elif ct == 6: out.append(tuple(line[x * 4:x * 4 + 4]))
            elif ct == 2: out.append((line[x * 3], line[x * 3 + 1], line[x * 3 + 2], 255))
            else: out.append((line[x * ch],) * 3 + (line[x * ch + 1] if ch == 2 else 255,))
    return w, h, out


DEM_URL = "https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage?"
_lw, _lh = round((E - W) * KX), round((N - S) * KZ)          # ~1 m pixels
meta = json.loads(fetch(DEM_URL + urllib.parse.urlencode({
    "bbox": f"{W},{S},{E},{N}", "bboxSR": 4326, "imageSR": 4326, "size": f"{_lw},{_lh}", "format": "tiff",
    "pixelType": "F32", "interpolation": "RSP_BilinearInterpolation", "compression": "None", "noData": "-9999",
    "f": "json"}), "dem_3dep.json"))
DW, DH, DEM = tiff_f32(fetch(meta["href"], "dem_3dep.tif"))
DX0, DX1, DY0, DY1 = meta["extent"]["xmin"], meta["extent"]["xmax"], meta["extent"]["ymin"], meta["extent"]["ymax"]
print(f"DEM {DW}x{DH} px, {min(DEM):.1f}..{max(DEM):.1f} m (NAVD88)")


def dem(lat, lon):
    """Bilinear sample of the 1 m DEM (metres above NAVD88)."""
    px = (lon - DX0) / (DX1 - DX0) * DW - 0.5
    py = (DY1 - lat) / (DY1 - DY0) * DH - 0.5
    i, j = max(0, min(DW - 2, int(px))), max(0, min(DH - 2, int(py)))
    tx, ty = min(1, max(0, px - i)), min(1, max(0, py - j))
    a, b, c, d = DEM[j * DW + i], DEM[j * DW + i + 1], DEM[(j + 1) * DW + i], DEM[(j + 1) * DW + i + 1]
    return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty


x0, z0 = proj(N, W)   # north-west corner: min x, min z
x1, z1 = proj(S, E)
NX, NZ = int((x1 - x0) / STEP) + 1, int((z1 - z0) / STEP) + 1
Y0 = dem(LAT0, LON0)
grid = [0.0] * (NX * NZ)
for j in range(NZ):          # each 5 m cell = mean of the 1 m samples around it (no aliasing of curbs and walls)
    for i in range(NX):
        x, z = x0 + i * STEP, z0 + j * STEP
        acc = 0.0
        for a in (-2, -1, 0, 1, 2):
            for b in (-2, -1, 0, 1, 2):
                acc += dem(LAT0 - (z + b) / KZ, LON0 + (x + a) / KX)
        grid[j * NX + i] = acc / 25 - Y0


def ground(x, z):
    fx, fz = (x - x0) / STEP, (z - z0) / STEP
    i, j = max(0, min(NX - 2, int(fx))), max(0, min(NZ - 2, int(fz)))
    tx, tz = min(1, max(0, fx - i)), min(1, max(0, fz - j))
    g = grid
    return ((g[j * NX + i] * (1 - tx) + g[j * NX + i + 1] * tx) * (1 - tz)
            + (g[(j + 1) * NX + i] * (1 - tx) + g[(j + 1) * NX + i + 1] * tx) * tz)


# ---------- OSM ----------
bb = f"{S},{W},{N},{E}"
Q = f"""[out:json][timeout:180];
(
  way["building"]({bb}); relation["building"]({bb}); way["building:part"]({bb}); relation["building:part"]({bb});
  way["highway"]({bb});
  way["landuse"~"grass|meadow|forest|recreation_ground|village_green|cemetery"]({bb});
  way["leisure"~"park|garden|pitch|track|stadium|playground|sports_centre"]({bb});
  relation["leisure"~"park|garden|stadium|pitch|track"]({bb});
  way["natural"~"wood|scrub|water|grassland"]({bb}); relation["natural"~"wood|water"]({bb});
  way["amenity"~"parking|university|college"]({bb});
  node["natural"="tree"]({bb}); way["natural"="tree_row"]({bb});
  node["amenity"~"bench|fountain"]({bb}); node["leisure"="picnic_table"]({bb});
);
out body; >; out skel qt;"""
for _i, _url in enumerate(["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter",
                           "https://overpass.private.coffee/api/interpreter"] * 2):
    try:
        osm = json.loads(fetch(_url, "osm.json", urllib.parse.urlencode({"data": Q}).encode())); break
    except urllib.error.HTTPError as e:   # Overpass servers are often busy: try the next mirror
        print(f"Overpass {_url}: {e.code}, trying another server"); import time; time.sleep(5 + 10 * _i)
else: sys.exit("Overpass unavailable, try again later")
nodes, ways, rels = {}, {}, []
for e in osm["elements"]:
    if e["type"] == "node": nodes[e["id"]] = e
    elif e["type"] == "way": ways[e["id"]] = e
    else: rels.append(e)


def pts(nids):
    return [proj(nodes[n]["lat"], nodes[n]["lon"]) for n in nids if n in nodes]


def dp(p, eps):
    if len(p) < 3: return p
    a, b = p[0], p[-1]
    dx, dz = b[0] - a[0], b[1] - a[1]
    L = math.hypot(dx, dz) or 1e-9
    best, k = -1, 0
    for i in range(1, len(p) - 1):
        d = abs((p[i][0] - a[0]) * dz - (p[i][1] - a[1]) * dx) / L if L > 1e-6 else math.hypot(p[i][0]-a[0], p[i][1]-a[1])
        if d > best: best, k = d, i
    if best <= eps: return [a, b]
    return dp(p[:k + 1], eps)[:-1] + dp(p[k:], eps)


def ring(p, eps):
    if len(p) > 1 and p[0] == p[-1]: p = p[:-1]
    if len(p) < 3: return None
    # split the closed ring at its far point so DP keeps the shape
    k = max(range(len(p)), key=lambda i: (p[i][0] - p[0][0]) ** 2 + (p[i][1] - p[0][1]) ** 2)
    r = dp(p[:k + 1], eps)[:-1] + dp(p[k:] + [p[0]], eps)[:-1]
    return r if len(r) >= 3 else None


def area(r):
    return 0.5 * sum(r[i][0] * r[i - 1][1] - r[i - 1][0] * r[i][1] for i in range(len(r)))


def stitch(rel, roles=("outer", "")):
    """Member ways of a multipolygon with the given roles joined into closed rings."""
    segs = [list(ways[m["ref"]]["nodes"]) for m in rel["members"]
            if m["type"] == "way" and m.get("role", "outer") in roles and m["ref"] in ways]
    rings = []
    while segs:
        cur = segs.pop(0)
        changed = True
        while cur[0] != cur[-1] and changed:
            changed = False
            for s in segs:
                if s[0] == cur[-1]: cur += s[1:]
                elif s[-1] == cur[-1]: cur += s[::-1][1:]
                elif s[-1] == cur[0]: cur = s[:-1] + cur
                elif s[0] == cur[0]: cur = s[::-1][:-1] + cur
                else: continue
                segs.remove(s); changed = True; break
        if cur[0] == cur[-1]: rings.append(cur)
    return rings


def num(v):
    try: return float(str(v).split()[0].replace(",", ".").rstrip("m"))
    except Exception: return None


def dm(r):
    return [v for x, z in r for v in (round(x * 10), round(z * 10))]


buildings, areas, roads = [], [], []
HOUSE = {"house", "residential", "detached", "semidetached_house", "terrace", "apartments", "garage", "garages", "shed"}

def add_building(tags, r, oid):
    a = abs(area(r))
    if a < 12 or tags.get("building") in ("roof", "construction"): return
    h = num(tags.get("height"))
    lv = num(tags.get("building:levels"))
    if h is None and lv: h = lv * 3.6 + 1.5
    if h is None:
        b = tags.get("building")
        h = 3.5 if b in ("shed", "garage", "garages") else 8 if b in HOUSE else min(9 + math.sqrt(a) / 6, 19)
    if area(r) < 0: r = r[::-1]    # counter-clockwise in x/z (consistent winding for the extruder)
    rec = {"id": oid, "p": dm(r), "h": round(h * 10), "src": "osm" if num(tags.get("height")) or lv else "guess"}
    if tags.get("name"): rec["n"] = tags["name"]
    rec["t"] = tags.get("building")
    if tags.get("nycdoitt:bin"): rec["bin"] = tags["nycdoitt:bin"]
    buildings.append(rec)


parts = []
def add_part(tags, r, oid):
    """building:part (OSM Simple 3D Buildings): a block from min_height to height above the parent's ground."""
    if abs(area(r)) < 2: return
    h, mh = num(tags.get("height")), num(tags.get("min_height"))
    lv, ml = num(tags.get("building:levels")), num(tags.get("building:min_level"))
    if h is None and lv: h = lv * 3.6 + (ml or 0) * 3.6
    if mh is None and ml: mh = ml * 3.6
    if area(r) < 0: r = r[::-1]
    parts.append({"id": oid, "p": dm(r), "h": round((h or 8) * 10), "mh": round((mh or 0) * 10)})

def area_kind(t):
    lu, le, na, am = t.get("landuse"), t.get("leisure"), t.get("natural"), t.get("amenity")
    if na == "water": return "water"
    if le == "track": return "track"
    if le == "pitch": return "pitch:" + t.get("sport", "")
    if le == "stadium": return "stadium"
    if am == "parking": return "parking"
    if na in ("wood", "scrub") or lu == "forest": return "wood"
    if am in ("university", "college"): return "campus"
    if lu or le or na: return "grass"
    return None

for w in ways.values():
    t = w.get("tags", {})
    if not t: continue
    p = pts(w["nodes"])
    closed = w["nodes"][0] == w["nodes"][-1]
    if "building:part" in t and closed:
        r = ring(p, 0.3)
        if r: add_part(t, r, w["id"])
    elif "building" in t and closed:
        r = ring(p, 0.5)
        if r: add_building(t, r, w["id"])
    elif "highway" in t and t["highway"] not in ("platform", "elevator", "corridor", "proposed", "construction"):
        if t.get("area") == "yes" and closed:
            r = ring(p, 1.0)
            if r: areas.append({"p": dm(r), "k": "plaza"})
            continue
        hw = t["highway"]
        wd = num(t.get("width")) or {"motorway": 20, "motorway_link": 7, "trunk": 14, "primary": 14, "secondary": 12,
            "tertiary": 10, "residential": 8, "unclassified": 7, "service": 5, "pedestrian": 6, "footway": 3,
            "path": 2.5, "cycleway": 2.5, "steps": 3, "track": 3, "living_street": 6}.get(hw, 4)
        kind = "road" if hw in ("motorway", "motorway_link", "trunk", "trunk_link", "primary", "secondary", "tertiary",
                                "residential", "unclassified", "service", "living_street", "primary_link",
                                "secondary_link", "tertiary_link") else "steps" if hw == "steps" else "path"
        if t.get("service") in ("parking_aisle", "driveway"): wd = min(wd, 5)
        q = dp(p, 0.4)
        if len(q) >= 2:
            rec = {"p": dm(q), "w": round(wd * 10), "k": kind}
            if t.get("name"): rec["n"] = t["name"]
            tn = t.get("tunnel")
            if tn == "building_passage" or (t.get("covered") == "yes" and kind != "road"): rec["pass"] = 1
            elif tn == "yes" or t.get("layer", "0").startswith("-"): rec["u"] = 1
            rec["id"] = w["id"]
            if t.get("bridge") == "yes": rec["br"] = 1
            if t.get("service") == "parking_aisle": rec["pa"] = 1
            roads.append(rec)
    elif closed:
        k = area_kind(t)
        if k:
            r = ring(p, 1.0)
            if r and abs(area(r)) > 20:
                rec = {"p": dm(r), "k": k}
                if t.get("name"): rec["n"] = t["name"]
                areas.append(rec)

for rel in rels:
    t = rel.get("tags", {})
    for nids in stitch(rel):
        r = ring(pts(nids), 0.5 if ("building" in t or "building:part" in t) else 1.0)
        if not r: continue
        if "building:part" in t: add_part(t, r, -rel["id"])
        elif "building" in t: add_building(t, r, -rel["id"])
        else:
            k = area_kind(t)
            if k:
                rec = {"p": dm(r), "k": k}
                if t.get("name"): rec["n"] = t["name"]
                areas.append(rec)
    if "building" not in t and "building:part" not in t and area_kind(t) in ("track", "stadium", "parking"):
        for nids in stitch(rel, ("inner",)):   # holes, e.g. the grass infield inside a running track
            r = ring(pts(nids), 1.0)
            if r: areas.append({"p": dm(r), "k": "hole"})

# ---------- measured heights: NYC Building Footprints (height_roof and ground_elevation, feet NAVD88) ----------
# Matched to OSM by BIN where OSM has nycdoitt:bin, otherwise by location: the NYC footprint that contains most of
# the OSM building's sample points (centroid + points 30% in from each vertex).
nyc = json.loads(fetch("https://data.cityofnewyork.us/resource/5zhs-2jue.json?" + urllib.parse.urlencode(
    {"$where": f"within_box(the_geom, {N}, {W}, {S}, {E})", "$limit": 50000,
     "$select": "the_geom,height_roof,ground_elevation,bin,construction_year"}), "nyc_footprints_v2.json"))
FT = 0.3048
CELL = 20
nyc_grid, nyc_polys, nyc_bin = {}, [], {}
for f in nyc:
    try: hr, ge = float(f.get("height_roof") or 0) * FT, float(f.get("ground_elevation") or "nan") * FT
    except ValueError: continue
    if hr <= 1: continue
    for poly in f["the_geom"]["coordinates"]:
        ring_ = [proj(lat, lon) for lon, lat in poly[0]]
        xs, zs = [q[0] for q in ring_], [q[1] for q in ring_]
        idx = len(nyc_polys)
        nyc_polys.append((ring_, hr, ge, f.get("bin")))
        nyc_bin.setdefault(f.get("bin"), idx)
        for i in range(int(min(xs) // CELL), int(max(xs) // CELL) + 1):
            for j in range(int(min(zs) // CELL), int(max(zs) // CELL) + 1):
                nyc_grid.setdefault((i, j), []).append(idx)


def inside(x, z, r):
    c = False
    for i in range(len(r)):
        (xi, zi), (xj, zj) = r[i], r[i - 1]
        if (zi > z) != (zj > z) and x < (xj - xi) * (z - zi) / (zj - zi) + xi: c = not c
    return c


def xz(rec):
    p = rec["p"]; return [(p[i] / 10, p[i + 1] / 10) for i in range(0, len(p), 2)]


def lowest_ground(r):
    """Lowest terrain point along the footprint outline (sampled every metre)."""
    lo = 1e9
    for (ax, az), (bx, bz) in zip(r, r[1:] + r[:1]):
        n = max(1, int(math.hypot(bx - ax, bz - az)))
        for k in range(n):
            lo = min(lo, ground(ax + (bx - ax) * k / n, az + (bz - az) * k / n))
    return lo


by_bin = by_loc = 0
for b in buildings:
    r = xz(b)
    cx = sum(q[0] for q in r) / len(r); cz = sum(q[1] for q in r) / len(r)
    k = nyc_bin.get(b.get("bin"))
    if k is not None: by_bin += 1
    else:
        votes = {}
        for x, z in [(cx, cz)] + [(x + (cx - x) * 0.3, z + (cz - z) * 0.3) for x, z in r]:
            for c in nyc_grid.get((int(x // CELL), int(z // CELL)), []):
                if inside(x, z, nyc_polys[c][0]): votes[c] = votes.get(c, 0) + 1; break
        if votes:
            k = max(votes, key=votes.get)
            if votes[k] * 2 < len(r) + 1: k = None     # under half the samples: not the same building
        if k is not None: by_loc += 1
    base = lowest_ground(r)
    if k is not None:
        _, hr, ge, bn = nyc_polys[k]
        top = (ge + hr - Y0) if ge == ge else base + hr       # roof elevation, if NYC gives a ground level
        b["h"] = round(max(2.5, top - base) * 10); b["src"] = "nyc"; b["bin"] = bn
        if ge == ge: b["g"] = round((ge - Y0) * 10)          # NYC ground elevation (local), for reference
    b["b"] = round(base * 10)
print(f"NYC heights matched {by_bin} by BIN + {by_loc} by location of {len(buildings)} OSM buildings")

# ---------- roof shapes: NYC 3D Model (DOITT 2014), extracted by tools/roofs.py (optional) ----------
# Each roof face is a 3D polygon. Faces are matched to the OSM building whose outline contains the face's centre.
# Buildings with a pitched or multi-level roof keep the faces ("rf"); the game builds walls up to each face.
roofs_path = os.path.join(CACHE, "roofs.json")
if os.path.exists(roofs_path):
    bgrid = {}
    for b in buildings:
        r = xz(b); xs, zs = [q[0] for q in r], [q[1] for q in r]
        for i in range(int(min(xs) // CELL), int(max(xs) // CELL) + 1):
            for j in range(int(min(zs) // CELL), int(max(zs) // CELL) + 1):
                bgrid.setdefault((i, j), []).append(b)
    per, unmatched = {}, 0
    for fc in json.load(open(roofs_path))["faces"]:
        pts = [(*proj(lat, lon), el - Y0) for lat, lon, el in fc]
        cx = sum(q[0] for q in pts) / len(pts); cz = sum(q[1] for q in pts) / len(pts)
        b = next((b for b in bgrid.get((int(cx // CELL), int(cz // CELL)), []) if inside(cx, cz, xz(b))), None)
        if b is None: unmatched += 1; continue
        per.setdefault(b["id"], (b, []))[1].append(pts)
    shaped = 0
    for b, faces in per.values():
        cover_ = sum(abs(area([(q[0], q[1]) for q in f])) for f in faces) / max(1, abs(area(xz(b))))
        if not 0.8 <= cover_ <= 1.25: continue    # faces must cover the outline (no holes, no extras); else keep NYC height
        main = max(faces, key=lambda f: abs(area([(q[0], q[1]) for q in f])))   # main roof, not a penthouse
        top = max(q[2] for q in main) - b["b"] / 10
        if top > 1.5 and b["src"] != "nyc": b["h"] = round(top * 10); b["src"] = "nyc3d"   # NYC heights are the same survey
        sloped = any(max(q[2] for q in f) - min(q[2] for q in f) > 0.4 for f in faces)
        if len(faces) > 1 or sloped:
            b["rf"] = [[v for q in f for v in (round(q[0] * 10), round(q[1] * 10), round(q[2] * 10))] for f in faces]
            shaped += 1
    print(f"roofs: {sum(len(f) for _, f in per.values())} faces on {len(per)} buildings ({shaped} with several roof levels), "
          f"{unmatched} faces with no OSM building")

# parts sit on their parent's ground
for pt in parts:
    r = xz(pt); cx = sum(q[0] for q in r) / len(r); cz = sum(q[1] for q in r) / len(r)
    parent = next((b for b in buildings if inside(cx, cz, xz(b))), None)
    pt["b"] = parent["b"] if parent else round(lowest_ground(r) * 10)
    if parent: pt["parent"] = parent["id"]; parent["parts"] = 1
print(f"building:part blocks {len(parts)} ({sum(1 for q in parts if q['mh'] > 0)} with min_height)")

# ---------- manual fixes: data/overrides.json ----------
ov_path = os.path.join(OUT, "overrides.json")
ov = json.load(open(ov_path)) if os.path.exists(ov_path) else {}
byid = {b["id"]: b for b in buildings}
for sid, o in (ov.get("buildings") or {}).items():
    b = byid.get(int(sid))
    if not b: print(f"overrides: no building {sid}"); continue
    if o.get("hide"): buildings.remove(b); continue
    if "ground_offset" in o: b["b"] = round(b["b"] + o["ground_offset"] * 10)
    if "height" in o: b["h"] = round(o["height"] * 10); b["src"] = "override"
    if "min_height" in o: b["mh"] = round(o["min_height"] * 10)
    for k_, k2 in (("name", "n"), ("color", "color"), ("roof", "roof")):
        if k_ in o: b[k2] = o[k_]
for i, a in enumerate(ov.get("add") or []):
    r = [proj(lat, lon) for lat, lon in a["latlon"]]
    if area(r) < 0: r = r[::-1]
    rec = {"id": -(9000000 + i), "p": dm(r), "h": round(a.get("height", 10) * 10), "b": round(lowest_ground(r) * 10), "src": "override"}
    for k_, k2 in (("name", "n"), ("color", "color"), ("roof", "roof")):
        if k_ in a: rec[k2] = a[k_]
    buildings.append(rec)

# ---------- passages through buildings (archways): OSM building_passage/covered ways, tunnel footways that run
# inside a building, and "passages" in overrides.json. The game opens them up to 'h' metres. ----------
passages = []
def building_at(x, z):
    return next((b for b in buildings if inside(x, z, xz(b))), None)
for rd in roads:
    if rd.get("pass") or (rd.get("u") and rd["k"] != "road"):
        q = rd["p"]; mx, mz = (q[0] + q[-2]) / 20, (q[1] + q[-1]) / 20
        b = building_at(mx, mz)
        if not b: rd.pop("pass", None); continue
        rd.pop("u", None); rd["pass"] = 1
        passages.append({"bid": b["id"], "p": [q[0], q[1], q[-2], q[-1]], "w": max(30, rd["w"] + 15), "h": 46, "src": "osm"})
for a in ov.get("passages") or []:
    (ax, az), (bx, bz) = proj(*a["from"]), proj(*a["to"])
    b = byid.get(int(a["building"])) or building_at((ax + bx) / 2, (az + bz) / 2)
    if not b: print("overrides: passage not inside a building", a); continue
    passages.append({"bid": b["id"], "p": [round(ax * 10), round(az * 10), round(bx * 10), round(bz * 10)],
                     "w": round(a.get("width", 4.5) * 10), "h": round(a.get("height", 4.6) * 10), "src": "override",
                     **({"door": a["door_left"]} if a.get("door_left") else {})})
    roads.append({"p": [round(ax * 10), round(az * 10), round(bx * 10), round(bz * 10)], "w": round(a.get("width", 4.5) * 8), "k": "path", "pass": 1})
print(f"passages {len(passages)}")

# ---------- land cover: grass vs paving, and tree crowns ----------
# Vegetation: USGS NAIP aerial imagery (summer, red + near-infrared bands), NDVI = (NIR - R) / (NIR + R).
# Tree canopy: NYC Tree Canopy 2017 (from the 2017 lidar land cover), tiles at ~4.8 m. Vegetation inside the
# canopy is trees; vegetation outside it is grass. Street trees: NYC 2015 Street Tree Census (exact spots, trunk size).
NAIP_URL = "https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPPlus/ImageServer/exportImage?"
_nw, _nh = round((E - W) * KX), round((N - S) * KZ)
nmeta = json.loads(fetch(NAIP_URL + urllib.parse.urlencode({
    "bbox": f"{W},{S},{E},{N}", "bboxSR": 4326, "imageSR": 4326, "size": f"{_nw},{_nh}", "format": "tiff",
    "pixelType": "U8", "compression": "None", "interpolation": "RSP_BilinearInterpolation", "f": "json"}), "naip.json"))
NW_, NH_, nbpp, _, NAIP = tiff_raw(fetch(nmeta["href"], "naip.tif"))
assert nbpp == 4, "NAIP should have 4 bands (R, G, B, NIR)"
NX0, NX1, NY0, NY1 = nmeta["extent"]["xmin"], nmeta["extent"]["xmax"], nmeta["extent"]["ymin"], nmeta["extent"]["ymax"]
print(f"NAIP {NW_}x{NH_} px")

CANOPY = "https://tiles.arcgis.com/tiles/8cuieNI8NbqQZQVJ/arcgis/rest/services/NYC_TreeCanopyChange_2010_2017/MapServer"
legend = json.loads(fetch(CANOPY + "/legend?f=json", "canopy_legend.json"))
lg = {e["label"]: e for l in legend["layers"] for e in l["legend"]}
def swatch(label):   # colour of a legend entry (base64 PNG swatch, centre pixel)
    import base64
    w_, h_, px = png_rgba(base64.b64decode(lg[label]["imageData"]))
    return px[(h_ // 2) * w_ + w_ // 2][:3]
CAN_COLS = [swatch("No Change"), swatch("Gain")]          # 2017 canopy = unchanged + gained
CZ = 15
def tile_xy(lat, lon, z):
    n = 2 ** z
    return ((lon + 180) / 360 * n, (1 - math.log(math.tan(math.radians(lat)) + 1 / math.cos(math.radians(lat))) / math.pi) / 2 * n)
tx0, ty0 = tile_xy(N, W, CZ); tx1, ty1 = tile_xy(S, E, CZ)
can_tiles = {}
for ty in range(int(ty0), int(ty1) + 1):
    for tx in range(int(tx0), int(tx1) + 1):
        try: can_tiles[(tx, ty)] = png_rgba(fetch(f"{CANOPY}/tile/{CZ}/{ty}/{tx}", f"canopy_{CZ}_{ty}_{tx}.png"))
        except urllib.error.HTTPError: can_tiles[(tx, ty)] = None
def canopy_at(lat, lon):
    fx, fy = tile_xy(lat, lon, CZ); t = can_tiles.get((int(fx), int(fy)))
    if not t: return False
    w_, h_, px = t; c = px[min(h_ - 1, int((fy % 1) * h_)) * w_ + min(w_ - 1, int((fx % 1) * w_))]
    return c[3] > 0 and any(sum(abs(c[i] - k[i]) for i in range(3)) < 40 for k in CAN_COLS)

COVER_STEP = 2
CNX, CNZ = int((x1 - x0) / COVER_STEP) + 1, int((z1 - z0) / COVER_STEP) + 1
def naip_px(x, z):
    lat, lon = LAT0 - z / KZ, LON0 + x / KX
    i = int((lon - NX0) / (NX1 - NX0) * NW_); j = int((NY1 - lat) / (NY1 - NY0) * NH_)
    if not (0 <= i < NW_ and 0 <= j < NH_): return None
    k = (j * NW_ + i) * 4
    return NAIP[k], NAIP[k + 1], NAIP[k + 2], NAIP[k + 3]
cover = bytearray(CNX * CNZ)      # 0 paved/bare, 1 grass, 2 tree canopy
veg_canopy = bytearray(CNX * CNZ)
for j in range(CNZ):
    for i in range(CNX):
        x, z = x0 + i * COVER_STEP, z0 + j * COVER_STEP
        v = 0
        for dx, dz in ((-0.5, -0.5), (0.5, -0.5), (-0.5, 0.5), (0.5, 0.5)):   # four 1 m samples per 2 m cell
            q = naip_px(x + dx, z + dz)
            if q and q[3] + q[0] > 0 and (q[3] - q[0]) / (q[3] + q[0]) > 0.18 and q[3] > 40: v += 1
        if v >= 2:
            c = 2 if canopy_at(LAT0 - z / KZ, LON0 + x / KX) else 1
            cover[j * CNX + i] = c
print(f"land cover {CNX}x{CNZ} @ {COVER_STEP} m: grass {cover.count(1) * 4 / 1e4:.1f} ha, canopy {cover.count(2) * 4 / 1e4:.1f} ha")

# street trees: exact positions and trunk size
census = json.loads(fetch("https://data.cityofnewyork.us/resource/uvpi-gqnh.json?" + urllib.parse.urlencode(
    {"$where": f"latitude between {S} and {N} AND longitude between {W} and {E} AND status='Alive'", "$limit": 50000,
     "$select": "latitude,longitude,tree_dbh,spc_common"}), "street_trees_2015.json"))
CONIFER = ("pine", "spruce", "fir", "cedar", "hemlock", "juniper", "cypress", "arborvitae", "yew")
canopy_trees = []    # [x dm, z dm, crown radius dm, conifer 0/1]
taken = {}
def free(x, z, r):
    gx_, gz_ = int(x // 6), int(z // 6)
    for a in (-1, 0, 1):
        for b in (-1, 0, 1):
            for (ox, oz, orr) in taken.get((gx_ + a, gz_ + b), ()):
                if math.hypot(ox - x, oz - z) < 0.6 * (r + orr): return False
    return True
def plant(x, z, r, con):
    taken.setdefault((int(x // 6), int(z // 6)), []).append((x, z, r))
    canopy_trees.extend([round(x * 10), round(z * 10), round(r * 10), con])
for t in census:
    x, z = proj(float(t["latitude"]), float(t["longitude"]))
    dbh = float(t.get("tree_dbh") or 8)                       # trunk diameter, inches
    r = max(1.5, min(9, 1.2 + dbh * 0.22))                     # crown radius from trunk size (rough urban fit)
    plant(x, z, r, int(any(k in (t.get("spc_common") or "").lower() for k in CONIFER)))
n_street = len(canopy_trees) // 4
# crowns in the canopy: strongest canopy cells first, one crown per ~radius, sized by how much canopy is around
import random
rng = random.Random(4)
cells = [(i, j) for j in range(CNZ) for i in range(CNX) if cover[j * CNX + i] == 2]
rng.shuffle(cells)
def frac(i, j, rad):
    n = c = 0
    for b in range(-rad, rad + 1):
        for a in range(-rad, rad + 1):
            if a * a + b * b > rad * rad: continue
            ii, jj = i + a, j + b
            if 0 <= ii < CNX and 0 <= jj < CNZ: n += 1; c += cover[jj * CNX + ii] == 2
    return c / max(1, n)
for i, j in cells:
    x, z = x0 + i * COVER_STEP + rng.uniform(-0.8, 0.8), z0 + j * COVER_STEP + rng.uniform(-0.8, 0.8)
    f = frac(i, j, 2)
    if f < 0.55: continue
    r = 2.5 + 3.5 * frac(i, j, 4)                              # 2.5 m (lone) to 6 m (inside a big crown mass)
    if free(x, z, r): plant(x, z, r, 1 if rng.random() < 0.08 else 0)
print(f"trees: {n_street} street trees (census) + {len(canopy_trees) // 4 - n_street} from canopy")
with open(os.path.join(OUT, "cover.bin"), "wb") as f:
    f.write(bytes(cover))

trees, benches = [], []
for n in nodes.values():
    t = n.get("tags", {})
    x, z = proj(n["lat"], n["lon"])
    if t.get("natural") == "tree": trees += [round(x * 10), round(z * 10)]
    elif t.get("amenity") == "bench" or t.get("leisure") == "picnic_table": benches += [round(x * 10), round(z * 10)]
for w in ways.values():
    if w.get("tags", {}).get("natural") == "tree_row":
        p = pts(w["nodes"])
        for a, b in zip(p, p[1:]):
            L = math.hypot(b[0] - a[0], b[1] - a[1])
            for s in range(int(L // 8) + 1):
                f = s * 8 / L if L else 0
                trees += [round((a[0] + (b[0] - a[0]) * f) * 10), round((a[1] + (b[1] - a[1]) * f) * 10)]

os.makedirs(OUT, exist_ok=True)
hb = array("h", [max(-32768, min(32767, round(g * 100))) for g in grid])
if sys.byteorder != "little": hb.byteswap()
with open(os.path.join(OUT, "height.bin"), "wb") as f:
    hb.tofile(f)
# ---------- what changed: buildings whose height moved more than 3 m since the last bake ----------
# baseline: tools/cache/world.prev.json (the map before the lidar/NYC rebuild) if present, else the last bake
prev_path = os.path.join(CACHE, "world.prev.json")
if not os.path.exists(prev_path): prev_path = os.path.join(OUT, "world.json")
prev = {}
if os.path.exists(prev_path):
    for b in json.load(open(prev_path))["buildings"]: prev[b["id"]] = b
campus_ring = next((xz(a) for a in areas if a["k"] == "campus" and "John" in a.get("n", "")), None)
rows = []
for b in buildings:
    o = prev.get(b["id"])
    if not o: continue
    dh = (b["h"] - o["h"]) / 10
    if abs(dh) > 3:
        r = xz(b); cx = sum(q[0] for q in r) / len(r); cz = sum(q[1] for q in r) / len(r)
        rows.append((abs(dh), b["id"], b.get("n", ""), o["h"] / 10, b["h"] / 10, dh, (o.get("b", 0) - b["b"]) / 10, b["src"],
                     "campus" if campus_ring and inside(cx, cz, campus_ring) else ""))
rows.sort(reverse=True)
with open(os.path.join(ROOT, "tools", "height_changes.csv"), "w") as f:
    f.write("osm_id,name,old_height_m,new_height_m,change_m,base_lowered_m,source,where\n")
    for _, i, n, a, b_, d, bl, src, wh in rows:
        f.write(f"{i},\"{n}\",{a:.1f},{b_:.1f},{d:+.1f},{bl:+.1f},{src},{wh}\n")
print(f"height changes > 3 m: {len(rows)} buildings ({sum(1 for r in rows if r[-1])} on campus) -> tools/height_changes.csv")

for b in buildings: b.pop("bin", None); b.pop("g", None)
world = {"origin": [LAT0, LON0], "height": {"x0": round(x0, 2), "z0": round(z0, 2), "step": STEP, "nx": NX, "nz": NZ},
         "buildings": buildings, "parts": parts, "passages": passages, "areas": areas, "roads": roads,
         "trees": trees, "benches": benches, "canopy": canopy_trees,
         "cover": {"x0": round(x0, 2), "z0": round(z0, 2), "step": COVER_STEP, "nx": CNX, "nz": CNZ}}
with open(os.path.join(OUT, "world.json"), "w") as f:
    json.dump(world, f, separators=(",", ":"))

named = sorted({b["n"] for b in buildings if "n" in b})
print(f"grid {NX}x{NZ}, relief {min(grid):.1f}..{max(grid):.1f} m; buildings {len(buildings)} ({len(named)} named); "
      f"areas {len(areas)}; roads {len(roads)}; trees {len(trees)//2}; benches {len(benches)//2}")
print("named:", "; ".join(named))
print("named areas:", "; ".join(sorted({a['n'] for a in areas if 'n' in a})))
print("world.json", os.path.getsize(os.path.join(OUT, "world.json")) // 1024, "KB")
