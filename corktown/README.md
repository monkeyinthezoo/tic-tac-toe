# Walk Corktown, Detroit

A walkable 3D model of Corktown built from open data. Open `index.html` in a browser; no server or install needed.

- `index.html` page and controls markup, `app.js` cameras, walking and UI, `world.js` builds the 3D scene, `scene.js` the packed map data (generated), `aerial.js` the aerial photo, `three.min.js` three.js r160.
- `data.js` the roof data layer: filters, color scale, lead ranking, what-if storms, CSV import, drone scans (`.glb`), saving. New inputs go through `field(id, label, unit, values, source)`. `gltf.js` is three.js r160's GLTFLoader wrapped as a plain script.
- `tools/build_scene.py <work dir>` regenerates `scene.js`. `tools/read_lidar.py` and `tools/measure_roofs.py` turn the USGS lidar tiles into roof measurements and tree canopy, `tools/fetch_aerial.py` downloads the photo.

Map data © OpenStreetMap contributors (ODbL), via Overture Maps. Lidar and elevation: USGS 3DEP, Wayne County 2017. Aerial photo: USDA/USGS, The National Map.


## Roof data

Each building has a stable Overture ID (`id`), which is what imports and exports match on; latitude and longitude also work. Roof size and pitch are model estimates, good for comparing houses and not for ordering material. Street addresses, roof age, permits, damage and storm history are not in the open data used here and have to be imported.

On claude.ai, notes, statuses and imported inputs use the page's database. Opened as a local file, they stay in the browser. Drone scans always stay in the browser that loaded them.
