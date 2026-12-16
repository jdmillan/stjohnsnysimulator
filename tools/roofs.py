"""Extract roof faces from the NYC 3D Model (NYC Planning, from DOITT's 2014 survey) for the bake.

The model ships per community district as Rhino .3dm files:
https://www.nyc.gov/content/planning/pages/resources/datasets/nyc-3d-model  (the campus is in Queens CD 8)

    pip install rhino3dm
    python3 tools/roofs.py path/to/NYC_3DModel_QN08.3dm [more .3dm files]

Writes tools/cache/roofs.json: roof faces inside the bake's bounding box, as [[lat, lon, elevation_m], ...] polygons
(elevation above NAVD88). tools/bake.py picks it up if it exists; nothing else needs rhino3dm.
"""
import json, math, os, sys

import rhino3dm

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
S, W, N, E = 40.7125, -73.8055, 40.7305, -73.7840          # same box as tools/bake.py

# EPSG:2263, NAD83 / New York Long Island (US feet): Lambert conformal conic, two standard parallels, GRS80
FT = 1200 / 3937
A, F = 6378137.0, 1 / 298.257222101
EC = math.sqrt(2 * F - F * F)
P1, P2, P0, L0 = map(math.radians, (41 + 2 / 60, 40 + 40 / 60, 40 + 10 / 60, -74.0))
X0, Y0_ = 300000.0, 0.0
m_ = lambda p: math.cos(p) / math.sqrt(1 - (EC * math.sin(p)) ** 2)
t_ = lambda p: math.tan(math.pi / 4 - p / 2) / ((1 - EC * math.sin(p)) / (1 + EC * math.sin(p))) ** (EC / 2)
NN = (math.log(m_(P1)) - math.log(m_(P2))) / (math.log(t_(P1)) - math.log(t_(P2)))
FF = m_(P1) / (NN * t_(P1) ** NN)
R0 = A * FF * t_(P0) ** NN


def to_latlon(xft, yft):
    x, y = xft * FT - X0, R0 - (yft * FT - Y0_)
    r = math.copysign(math.hypot(x, y), NN)
    t = (r / (A * FF)) ** (1 / NN)
    th = math.atan2(x, y)
    lat = math.pi / 2 - 2 * math.atan(t)
    for _ in range(8):
        es = EC * math.sin(lat)
        lat = math.pi / 2 - 2 * math.atan(t * ((1 - es) / (1 + es)) ** (EC / 2))
    return math.degrees(lat), math.degrees(th / NN + L0)


def main(paths):
    faces = []
    for path in paths:
        model = rhino3dm.File3dm.Read(path)
        layer = {i: model.Layers[i].FullPath for i in range(len(model.Layers))}
        for o in model.Objects:
            if layer.get(o.Attributes.LayerIndex) != "Buildings::Building_RoofTop": continue
            pl = o.Geometry.ToPolyline() if hasattr(o.Geometry, "ToPolyline") else None
            if not pl or pl.Count < 4: continue
            pts = []
            for i in range(pl.Count - 1):            # closed polyline: last point repeats the first
                lat, lon = to_latlon(pl[i].X, pl[i].Y)
                pts.append([round(lat, 7), round(lon, 7), round(pl[i].Z * FT, 2)])
            if all(S <= p[0] <= N and W <= p[1] <= E for p in pts): faces.append(pts)
        print(f"{path}: {len(faces)} roof faces in the box so far")
    out = os.path.join(ROOT, "tools", "cache", "roofs.json")
    json.dump({"source": "NYC 3D Model by Community District (NYC DCP, DOITT 2014 survey)", "faces": faces},
              open(out, "w"), separators=(",", ":"))
    print("wrote", out)


if __name__ == "__main__":
    assert to_latlon(984250.0, 0)[1] == -74.0 or abs(to_latlon(984250.0, 0)[1] + 74) < 1e-9   # origin check
    main(sys.argv[1:])
