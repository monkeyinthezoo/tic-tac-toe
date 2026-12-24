# Walk Corktown, Detroit

A walkable 3D model of Corktown built from open data. Open `index.html` in a browser; no server or install needed.

- `index.html` page and controls markup, `app.js` cameras, walking and UI, `world.js` builds the 3D scene, `scene.js` the packed map data (generated), `three.min.js` three.js r160.
- `tools/build_scene.py <work dir>` regenerates `scene.js` from Overture Maps extracts, the USGS 1 m elevation model and the Meta/WRI canopy height map.

Map data © OpenStreetMap contributors (ODbL), via Overture Maps. Elevation: USGS 3DEP. Canopy: Meta and World Resources Institute.
