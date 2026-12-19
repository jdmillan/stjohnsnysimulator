# Autumn on Utopia — design

An unofficial, walkable 1:1 model of St. John's University, Queens campus, in the browser.

## Answers (from the user)

1. **Campus:** St. John's University, Queens, NY. OSM way 248317417.
2. **Landmarks, most important first:** Marillac Hall, St. Thomas More Church, the College of Professional Studies,
   St. John Hall, D'Angelo Center, Sullivan Hall, Yeh Art Gallery, and the fields.
3. **Look and feel, verbatim:** "Make it look fall themed." Follow-up: "around afternoon with the sun out and some
   shadows."
4. **What the player does, verbatim:** "The player can look can explore the school, walk around campus, sit down and
   see the sights."
5. **Only-here tradition:** none given.
6. **Phones:** "no phones for now." Desktop only (keyboard and mouse).
7. **Host:** "make a free domain page", then "deploy it with the domain name stjohnsnysimulator on vercel".
   Vercel project `stjohnsnysimulator` → https://stjohnsnysimulator.vercel.app (static, no build step). Afterwards submit to
   https://stanfordsimulator.com/world with the user's go-ahead.

## Bounds

- Campus outline (OSM): S 40.71764, W -73.79881, N 40.72559, E -73.79045 (about 880 m x 880 m).
  Union Turnpike (N), Utopia Parkway (E), Grand Central Parkway (S), 168th Street (W).
- Origin `LAT0, LON0 = 40.72160, -73.79460` (centre of campus, by the Great Lawn). +x east, +z south, metres.
- Outer bounds for horizon buildings and terrain: S 40.7125, W -73.8055, N 40.7305, E -73.7840.

## Landmarks and where they are

| Name on the user's list | Building | Map no. |
|---|---|---|
| Marillac Hall | St. Louise de Marillac Hall | 8 |
| St. Thomas More Church | St. Thomas More Church | 26 |
| College of Professional Studies | St. Augustine Hall (Collins College of Professional Studies, library) | 18 |
| St. John Hall | St. John Hall | 20 |
| D'Angelo Center | D'Angelo Center | 12 |
| Sullivan Hall | Sullivan Hall | 16 |
| Yeh Art Gallery | Sun Yat Sen Memorial Hall (Dr. M.T. Geoffrey Yeh Art Gallery) | 17 |
| The fields | DaSilva Memorial Field and track, Jack Kaiser Stadium, Belson Stadium, Red Storm Field, tennis courts | 11, 10, 3, 35, 4 |

## Reading of the art direction

Fall, mid-afternoon (about 3:30 pm in late October), clear sky, sun out, readable cast shadows. Warm amber light,
cool blue-grey shade that keeps each surface's hue, light grey-blue haze at distance.

| Use | Hex |
|---|---|
| Red brick walls | `#9a4b37`, darker base `#7a3a2b` |
| White trim, columns, cupolas | `#efe7da` |
| Slate / dark roofs | `#4b5058` |
| Copper-green roof accents | `#6a9a86` |
| Glass | `#3a4148` |
| Lawn (late-season) | `#7f9a4e`, dry patches `#a39a55` |
| Paths / concrete | `#c9c1b2` |
| Asphalt | `#5d5f63` |
| Foliage | maple red `#b8402a`, orange `#d9792b`, gold `#e0ad3a`, rust `#8f4a26`, late green `#6d7d3a` |
| Fallen leaves | `#c46a2c`, `#d8a03a`, `#9d3f24` |
| Accent (Red Storm red, UI and character) | `#c8102e` |
| Sky top / horizon | `#5d8fc9` / `#cfdbe2`, toward sun `#f3dcb4` |
| Sun tint | `#fff0d6` |

## Start options (user, later message, verbatim)

"include options at the beginning, autumn or winter, time of day, level of detail"
- Season: Autumn (default, palette above) or Winter (snow on ground and roofs, bare trees plus evergreens,
  cold blue shade, pale cyan horizon, warm windows).
- Time of day: a slider on the title screen, default 3:30 pm; sun position from the real latitude and date.
- Level of detail: Low / Medium / High (resolution, shadow map size, tree and leaf counts, view distance).

## Mechanic

Explore, walk, sit down and see the sights:
- Walk/sprint around the full campus; buildings collide.
- `E` sits: on the nearest bench if one is close, otherwise on the ground. While sitting the mouse looks around
  freely; `E` again stands up.
- "Sights": entering a landmark area shows its name banner and ticks it off a sights list on the map (`M`).

Later requests (user, verbatim):
- "make it so a pop-up of certain landmarks gives a brief description of the place and its history" — a card pops
  up the first time the player reaches each landmark; `I` reopens it nearby; the full map lists them too.
- "include being able to ride a bicycle through the campus to speed the walking." — `B` gets on/off a bike
  (about 3x walking speed, camera pulls back).

## UI

One font (Fraunces), one text colour (warm off-white, hierarchy by opacity), one panel style (dark translucent
brown with a thin red rule). Title: "Autumn on Utopia" over a flyover of the landmarks. Credit
"(c) OpenStreetMap contributors" visible.

## Data sources

OpenStreetMap via Overpass (ODbL). Terrain: AWS Terrain Tiles (Terrarium; USGS 3DEP/NED in the US).

## Round 2 requests (user, verbatim)

- "can we increase the graphic quality, also some buildings are incorrect how can i fix some of the inconsistencies"
- "i want the buildings to look as accurate as they can to real life" / "no generic buildings, able to run on lower
  level laptops as well" — every campus building has its own entry (`CAMPUS` in src/landmarks.js); heights are NYC
  Open Data measured roof heights; off-campus houses stay simple scenery. Low preset + auto resolution for weak GPUs;
  Ultra adds ambient occlusion and a vignette.
- "also include that its an unoffical student project and not affilated with st.johns university"
- "include the stadiums and the roads, also start the simulation from the st john's logo, can we also have a
  floaitng text above ach building showing what it is" / "if a building is too high for floating text put it over
  the door" — the player starts at the main gate sign (lettering only, no official seal artwork).

## Round 3: user's photos (user, verbatim where quoted)

- "i want to pull building footprints from openstreetmap, its not laid out correctly" — footprints already come
  from OSM; overlay check shows them exact. Fixed what differed: DeSilva running track (OSM multipolygon relation,
  grass infield from its inner ring) was missing.
- Photos: gate = "Utopia Parkway gate"; seal tower = "St. Augustine Hall"; fountain = "Between D'Angelo and
  Marillac"; steps photo = "going from an archway that goes down those steps to the fountain, marillac is on the
  right, the sun yat sen hall is just to the left of it up ahead and at the end of the pathway is dangelo center".
- "i want the buildings to have the small details like in this pictures" / "i want them to look like the pictures":
  gate rebuilt (piers, lanterns, iron arch + medallion, open gates, planters, low wall with dark letters, fence,
  flower bed, pavers); fountain with jets, paver circle, lamps, stair railings; Augustine grey tower, limestone
  bays, US flag, umbrellas, planter walls; D'Angelo brick tower, limestone belfry lit at night, arched glass bays,
  metal cornice; doors + canopies on every campus building; ~160 twin-lantern lamp posts lit at night.
- "to the right of st augustine hall where theres a path on the map their should be an archway and that leads to the
  steps that go down to the fountain" — OSM maps it as footway tunnel=yes (way 840205833) under the south corner of
  Council Hall. Covered campus footways now open a 4.6 m passage through the building: arcade of stone arches on the
  open side, arches at both ends, walkable (collision ignores solids whose base is above head height).
- "there should be steps going down to the fountain" — elevation model shows only 0.2 m drop there; fountain plaza
  sunk 1.4 m (smooth, 10–30 m radius) and campus 'steps' ways dropping ≥ 0.5 m are built as real stairs: flights of
  ≤ 5 risers with landings, pale nosings, cheek walls; player walks on the treads (world.stairY).

## Round 4: real terrain and measured heights (2026-12-14)

- Terrain: USGS 3DEP 1 m lidar bare-earth DEM (exportImage, float32 TIFF parsed in bake.py), averaged into the
  5 m game grid. Replaces the Terrarium tiles. The fountain-plaza dip hack is gone: the lidar shows the real drop,
  about 4.4 m from the north side of Council Hall down to the fountain.
- Buildings sit at the lowest ground point along their outline. Roof elevation = NYC ground_elevation + height_roof
  (BIN match, else location match); OSM height/levels as fallback. Hand-built landmarks design around the median
  ground and extend walls down to the lowest point, keeping the measured roof elevation.
- OSM building:part (height/min_height), building min_height, tunnel=building_passage and covered footways inside
  buildings become open archways. Archway floors are level; stairs that meet an archway start at its floor.
- data/overrides.json replaces data/fixes.json and is applied at bake time. It holds the second archway at the top of
  the fountain steps, into the wing beside Marillac, ending at doors marked St. Louise de Marillac Hall.
- tools/height_changes.csv: buildings whose height moved more than 3 m versus tools/cache/world.prev.json.

## Round 5: gate, parking, land cover (2026-12-14)

- Utopia Parkway gate: two lettered walls flare out from the piers in a V toward the street (from the user).
  The game starts in the opening of the V, facing the gate.
- Parking aisles (OSM service=parking_aisle) get asphalt, stall lines and parked cars (campus lots only). The lot on
  the left just inside the gate is mapped only as aisles. A Public Safety booth with a barrier arm stands on University
  Road at x=290, after the lot entrances (from the user; exact spot estimated).
- Land cover (data/cover.bin, 2 m): grass where NAIP NDVI > 0.18, tree canopy where the NYC 2017 canopy map agrees,
  otherwise paving. It replaces the OSM grass/parking/campus fills. Trees: 4,549 exact street trees from the 2015
  census plus crowns placed inside the canopy (sized by how much canopy is around). Procedural groves are off.

## Round 6: roof levels from the NYC 3D Model (2026-12-14)

- tools/roofs.py (needs rhino3dm) converts Queens CD 8's .3dm roof outlines from EPSG:2263 to lat/lon into
  tools/cache/roofs.json. The bake matches faces to OSM buildings by centre point; a building keeps them only if they
  cover 80 to 125% of its outline. 1,723 buildings get several roof levels; walls rise to each face.
- The CD 8 model is LOD 1.5: every roof face is flat, so no pitched roofs come from it. Houses keep procedural
  pitched roofs, hand-built landmarks keep their own shapes, and building heights stay on NYC Building Footprints
  (same 2014 survey).

## Round 7: travel map and facade photos

- Big map (M or click the minimap): zoom about the cursor, drag to pan, click a spot or label to travel. The landing
  spot searches outward in rings for a point outside every solid.
- Facade photos: `tools/photos.py` lists `photos/<building>/<side>.jpg` into `data/photos.json`; `src/photos.js`
  groups each footprint's edges into four sides by the building's own axis, gives each named photo the side that best
  matches its compass direction weighted by sqrt(side length), and maps u along the side (left to right seen from
  outside) and v from ground to roof. One mesh per photo, drawn 6 cm proud of the wall with polygon offset.
- D'Angelo Center rebuilt from the user's photo of the lawn (east) side: NYC 3D massing (roofFaces), three two-storey
  arches, an angled corner arch, recessed entrance with arched window over glass doors, limestone pylons on the south
  wing, and the bell tower on the model's tallest face with an open belfry and two pylons. Facade details sit on the
  outermost of the OSM and NYC walls. Fixed the half-disc arch helper, which built the lower half (hidden), so
  St. Augustine's tower bays are arched now too.

## Round 8: photo set of the arena side of campus (2026-12-18)

- The user sent 20 photos. They show people, cars and licence plates, so they are modelling reference only and are not
  in the repo or on the site.
- `src/photospots.js` builds what they show: Carnesecca Arena and ticket office, Bent Hall with the Tobin entrance,
  the Marillac campus store and terrace, Lourdes Hall with its walkable upper gallery, Newman Hall's awning, the
  shield plaza with gates and string lights, Belson Stadium's plaza wall and banners, Taffner's fieldstone front.
  Outlines and roof levels stay measured; signs, windows, planters and furniture are placed by eye.
- Facade kinds 9 to 15 in `patchMat` centre a whole number of window bays on each wall and count floors down from the
  roof. Kind is stored as `kind + bays / 256`.
- Paving is draped over the terrain on a 2.5 m grid, one mesh per material.
- Marillac ignored its measured roof levels, so its one-storey wing stood five storeys tall. Fixed.
- Photo 20 is the Newman (left) / St. John Hall (right) quad, confirmed by the user. Sizes and angles of the two halls in
  the photo put the camera at about (27, -86), just east of Lourdes Hall's archway; the patio, stone wall, pergola and
  chairs are placed relative to that point. St. John Hall uses its measured roofs (wings 12 m, tower 20.2 m); the old
  hand-set wings were 7.5 m too tall.
- Feet, bike and benches rest on the paving that is drawn (`pavedIndex` in `world.js`), not on the terrain under it.
  Check: `node tools/test_paved.mjs`.

## Round 9: the university's drone tour (2026-12-19)

- Source: the public "Drone Tour of St. John's University Campus" on the university's own YouTube channel (8 years old),
  viewed in the player as modelling reference. No frames or audio are in the repo or on the site. A second drone video
  was left out because the user said it is not this campus.
- Rebuilt in `src/photospots.js`: St. Augustine Hall (fieldstone front, limestone portico, oval patio), St. Thomas More
  Church (white octagon, lantern, curved entrance), the Little Theatre, Montgoris Dining Hall's glass end and entrance.
- Facade kind 16: Residence Village halls, tan brick with grey bands under pale metal roofs; Donovan Hall is redder.
- By eye, not measured: the Little Theatre's 6 m height (its NYC height belongs to the taller buildings beside it), the
  church's octagon and round hall, the patio's size.
