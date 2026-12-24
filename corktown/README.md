# Walk Corktown, Detroit

A walkable 3D model of Corktown built from open data. Open `index.html` in a browser; no server or install needed.

- `index.html` page and controls markup, `app.js` cameras, walking and UI, `world.js` builds the 3D scene, `scene.js` the packed map data (generated), `aerial.js` the aerial photo, `three.min.js` three.js r160.
- `tools/build_scene.py <work dir>` regenerates `scene.js`. `tools/read_lidar.py` and `tools/measure_roofs.py` turn the USGS lidar tiles into roof measurements and tree canopy, `tools/fetch_aerial.py` downloads the photo.

Map data © OpenStreetMap contributors (ODbL), via Overture Maps. Lidar and elevation: USGS 3DEP, Wayne County 2017. Aerial photo: USDA/USGS, The National Map.
