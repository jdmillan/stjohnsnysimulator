#!/bin/sh
# Copy only what the site needs into stjohnsnysimulator/ (the Vercel project folder). Fails if dev files leak in.
set -e
cd "$(dirname "$0")/.."
OUT=stjohnsnysimulator
rm -rf "$OUT/src" "$OUT/data" "$OUT/index.html"
mkdir -p "$OUT/src" "$OUT/data"
cp index.html README.md "$OUT/"
cp src/*.js "$OUT/src/"
cp data/world.json data/height.bin data/cover.bin "$OUT/data/"
# facade photos: list them, then copy each one scaled to at most 2048 px (sips ships with macOS)
python3 tools/photos.py
cp data/photos.json "$OUT/data/"
rm -rf "$OUT/photos"
if [ -d photos ]; then
  python3 -c "import json;[print(p) for s in json.load(open('data/photos.json')).values() for p in s.values()]" | while read -r f; do
    mkdir -p "$OUT/$(dirname "$f")"
    if command -v sips >/dev/null; then sips -Z 2048 "$f" --out "$OUT/$f" >/dev/null; else cp "$f" "$OUT/$f"; fi
  done
fi
cat > "$OUT/vercel.json" <<'J'
{ "headers": [ { "source": "/data/(.*)", "headers": [ { "key": "Cache-Control", "value": "public, max-age=0, must-revalidate" } ] } ] }
J
if find "$OUT" -path '*tools*' -o -name '*.py' -o -name 'DESIGN.md' -o -path '*cache*' | grep -q .; then echo "dev files leaked into $OUT" >&2; exit 1; fi
du -sh "$OUT"
