# St. John's University (unofficial campus simulator)

An unofficial, walkable 1:1 model of the St. John's University Queens campus in the browser (three.js, no build step).
**An unofficial student project. Not affiliated with or endorsed by St. John's University.**

- Play locally: `python3 tools/serve.py` then open http://localhost:8765
- Rebuild map data: `python3 -I tools/bake.py` (writes `data/world.json`, `data/height.bin`)
- Deploy bundle: `sh tools/build.sh` (writes `stjohnsnysimulator/`), then `npx vercel deploy --prod --yes` inside it

## Fixing a building that looks wrong

1. In the game, walk up to it and press **O**: it shows the building's name, OSM id and height.
2. Open `data/overrides.json` and add an entry under `buildings`, keyed by that id, for example
   `"248317410": { "height": 24, "color": "#9b5a3e", "roof": "hip", "name": "Newman Hall" }`, or `{ "hide": true }`.
   Also: `min_height` (lifts the whole block, e.g. a bridge), `ground_offset` (moves its base up or down).
   A missing building goes under `add` with its corner points as `[lat, lon]`.
   An archway goes under `passages`: `{ "building": id, "from": [lat, lon], "to": [lat, lon], "width": 4.5, "height": 4.6 }`.
3. Run `python3 -I tools/bake.py`, then reload the page. To publish, run `sh tools/build.sh` and deploy again.

How the bake decides heights: terrain is the USGS 3DEP 1 m lidar bare-earth DEM. Each building sits at the lowest
ground point along its outline. Roof height comes from NYC Building Footprints (roof elevation = ground_elevation +
height_roof), matched by BIN or else by location; OSM `height`/`building:levels` is the fallback. OSM
`building:part` (with `min_height`) and `tunnel=building_passage` / covered footways inside buildings are honoured.
Roof levels: `tools/roofs.py` reads NYC Planning's 3D model (Rhino .3dm per community district; the campus is Queens
CD 8, `pip install rhino3dm`) and writes `tools/cache/roofs.json`; the bake uses it when present. That model has flat
roof faces only, so it adds stepped roofs (wings, towers, upper storeys); houses keep pitched roofs.
Each bake writes `tools/height_changes.csv`: buildings whose height moved more than 3 m since the last bake.

The lasting fix is to correct the building on openstreetmap.org (free account, edits are public), then delete
`tools/cache/osm.json` and run the bake again. Campus styles (colour, windows, roof) live in `CAMPUS` in
`src/landmarks.js`.

Controls: WASD walk, Shift run, B bike, E sit (bench or ground), I about this place, O what is this building, M map (or click the minimap; scroll to zoom, drag to move, click a spot or place name to go there), Esc menu.

## Adding real photos to a building

Put a photo of each side in `photos/<building>/<side>.jpg`, then run `sh tools/build.sh`. The game wraps it onto
that side of the building, from the ground to the roof line.

- `<building>` is a landmark key (`marillac`, `church`, `augustine`, `stjohn`, `dangelo`, `sullivan`, `yeh`) or a
  building's OSM id (stand in front of it in the game and press O).
- `<side>` is `north`, `south`, `east` or `west`: roughly the direction the wall faces. Campus buildings sit at an
  angle, so pick the closest; the long main front wins a tie. `all.jpg` covers every side without its own photo.
- Shoot straight on from the middle of the wall, phone level, the whole wall edge to edge. Crop to the wall: the
  bottom of the photo is the ground, the top is the roof line, the left and right edges are the building's corners.
- Overcast light, no people or cars (the photos are published with the site). The build scales them to 2048 px.

## Credits and licences

- Map data © OpenStreetMap contributors, https://www.openstreetmap.org/copyright. `data/world.json` is a derived
  database and is available under the Open Database License (ODbL).
- Building heights and ground elevations: NYC Open Data, Building Footprints, City of New York.
- Terrain: USGS 3D Elevation Program (3DEP) 1 m lidar DEM (public domain).
- Roof levels: NYC 3D Model by Community District (NYC Department of City Planning, DOITT 2014 survey).
- Grass vs paving: USDA/USGS NAIP aerial imagery (public domain), vegetation index from the near-infrared band.
- Trees: NYC 2015 Street Tree Census and NYC Tree Canopy 2010–2017 (2017 lidar land cover), NYC Open Data / OTI.
- three.js (MIT), Fraunces font (SIL Open Font License) via Google Fonts.
- Landmark models are hand-built from reference photos; no photos or third-party models are shipped.

## Visitor counts

The page loads Vercel Web Analytics (`/_vercel/insights/script.js`), which counts visitors and page views without
cookies. See the numbers in the Vercel dashboard: project `stjohnsnysimulator`, Analytics tab. Analytics must be
enabled there once. The script only exists on Vercel, so it returns 404 locally, which is harmless.
