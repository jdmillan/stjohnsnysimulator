"""List facade photos for the game: python3 tools/photos.py  (tools/build.sh runs it too)

Put photos in photos/<building>/<side>.jpg, where <building> is a landmark key (marillac, church, augustine, stjohn,
dangelo, sullivan, yeh), an OSM building id (press O in the game), and <side> is north, south, east, west, or all.
Writes data/photos.json, which the game reads to wrap each photo onto that side of the building.
"""
import json, os, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SIDES = ("north", "south", "east", "west", "all")
EXT = (".jpg", ".jpeg", ".png", ".webp")


def scan(root=ROOT):
    out, problems = {}, []
    base = os.path.join(root, "photos")
    for key in sorted(os.listdir(base)) if os.path.isdir(base) else []:
        d = os.path.join(base, key)
        if not os.path.isdir(d): continue
        for f in sorted(os.listdir(d)):
            side, ext = os.path.splitext(f)
            if ext.lower() not in EXT: continue
            if side.lower() not in SIDES:
                problems.append(f"photos/{key}/{f}: name it north, south, east, west or all"); continue
            out.setdefault(key, {})[side.lower()] = f"photos/{key}/{f}"
    return out, problems


if __name__ == "__main__":
    photos, problems = scan()
    for p in problems: print("skipped", p, file=sys.stderr)
    os.makedirs(os.path.join(ROOT, "data"), exist_ok=True)
    json.dump(photos, open(os.path.join(ROOT, "data", "photos.json"), "w"), indent=1)
    print(f"photos: {sum(len(v) for v in photos.values())} on {len(photos)} buildings -> data/photos.json")
