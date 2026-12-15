# ATLAS

An installable 3D driving prototype for Malaysia. React and TypeScript handle the controls, Three.js draws the driving scene, and MapLibre GL JS provides the minimap. The default configuration needs no account, subscription or paid API key.

[Phone preview](docs/mobile.png) · [Desktop preview](docs/desktop.png) · [Providers and location handling](ROUTING.md)

![ATLAS sample drive in Kuala Lumpur](docs/desktop.png)

## Run locally

Use Node.js 24 with npm. Open a terminal in the directory that contains `package.json`.

```sh
npm ci
npm run dev
```

Open the address printed by Vite. The app starts with a labelled Kuala Lumpur demonstration. Choose **Start demo** to drive the fictional 2.9 km Bukit Bintang to KLCC Park route without GPS. Tap **1×** to cycle through playback speeds up to 16×. You can pause, resume and stop.

To run a production build with offline support, use the following commands.

```sh
npm run typecheck
npm test
npm run build
npm run preview
```

Open the preview URL in a browser. Serve the files over HTTP on localhost or HTTPS on a host. Opening `index.html` directly from disk bypasses browser features that ATLAS needs.

## Plan a drive

1. Tap the magnifying glass or **Where to?**. Enter a destination, such as KL Sentral, press Search or Enter, then select a result. Decimal coordinates such as `3.1343, 101.6864` also work.
2. Tap **Use my location** to request GPS permission, or search for a starting point in **From**. You can swap the points and reopen recent destinations.
3. Choose **Preview route**. Tap the instruction card or trip estimate to see directions. Expand the minimap to fit the whole route or follow the vehicle.
4. Tap the play icon for **Simulate route** to explore the calculated path. For device location, choose **Start GPS** and grant permission. The header shows simulation, GPS accuracy or a status message. The square button ends the drive.

The blue ribbon follows the route. Lane arrows show the routing provider's recommendation in blue, other valid options in white and remaining lanes in grey. If the provider omits lane details, ATLAS shows **Lane information unavailable**. A missing speed reading is shown as a dash. The camera follows the matched path. GPS cannot establish the driver's exact lane.

## Personalize the drive

- **Themes** includes Realistic, Cinematic, Cyberpunk, Voxel and Low Poly with day and night previews. Theme changes preserve the route and progress.
- **Camera** gives you Follow, Overhead, pitch, distance, rotation and reset. **Vehicle** switches between the sport coupe and SUV with preset or custom paint.
- **Settings** includes navigation volume, voice preset, speed and distance units, GPS accuracy, minimap orientation and visibility, and preferences for highways and tolls. Plan a new route to apply cost preferences.
- **Settings → Voice studio** lets you upload, preview and trim a recording, choose one of 13 guidance events and assign the clip. Build, select, rename and delete presets. Use **Export** to back up a pack and **Import** to restore it. Unassigned events use browser speech when available.

Voice Studio accepts MP3, WAV and MP4 with browser-decodable audio. Clips must be between 0.05 seconds and 5 minutes, up to 24 MB per file. A pack can contain up to 40 MB of assigned audio before JSON encoding. **Exports contain the full original recordings plus trim points**, so review the whole recording before sharing.

Preferences, vehicle choices, the eight most recent destinations, recordings and presets live in this browser's IndexedDB. Browser storage can be cleared or evicted. Back up important voice packs. Search queries, route endpoints and viewed map areas go to the configured services. ATLAS keeps uploaded audio local. See [provider and privacy details](ROUTING.md).

## Install on a phone or desktop

Visit the deployed HTTPS URL with a trailing slash. Allow the first online load to finish.

- On iPhone, open in Safari, tap **Share → Add to Home Screen** and confirm.
- On Android or desktop, use **Settings → Install ATLAS** when the browser offers installation, or the install option in Chrome or Edge.

The production service worker stores the app, theme previews and the sample map locally. After activation the shell and demo work offline. Remote map tiles, online searches, routes and recalculation need connectivity. When tiles are unavailable the route can still be drawn as a simple outline. For an update, close all open ATLAS windows and reopen the app online.

## Deploy to GitHub Pages

1. Put the **contents** of this project at the root of a GitHub repository. Include `.github/workflows/pages.yml` and `package-lock.json`. Keep private files, dependency folders and archives out of the repository.
2. Under **Settings → Pages**, select **GitHub Actions** as the source. See [GitHub's Pages workflow guide](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages).
3. Configure public build variables under **Settings → Secrets and variables → Actions → Variables** if overriding providers. The workflow reads `VITE_VALHALLA_CLIENT_ID`, `VITE_VALHALLA_URL`, `VITE_PHOTON_URL` and `VITE_MAP_STYLE`. All Vite values are public in the deployed app.
4. GitHub Pages runs the Kuala Lumpur demo by default. Set `VITE_VALHALLA_URL` to enable live routing on Pages. Review [provider conditions](ROUTING.md) before public use. If using the FOSSGIS demo for an end-user app, identify your deployment and [notify the Valhalla maintainers](https://valhalla.github.io/valhalla/start/introduction/#public-demo-server) first.
5. Push to `main` or run **Actions → Publish ATLAS → Run workflow**. The workflow installs dependencies, tests, type-checks, builds and deploys `dist/`. Open the URL reported by the deployment, usually `https://<owner>.github.io/<repository>/`.

Vite emits relative paths and the manifest and service worker are scoped to the site directory. You can also serve the contents of `dist/` directly at a static HTTPS origin. Keep its directory structure and attribution files intact. Rebuild after provider changes.

## Browser checks

Run `npm run build`, then `python tests/serve.py` to serve the build locally under `/ATLAS/`. Leave it running. From another terminal, run the following with Python 3.12.

```sh
python -m pip install playwright
python -m playwright install chromium webkit
python tests/drive.py http://127.0.0.1:4174/ATLAS/
python tests/voice.py http://127.0.0.1:4174/ATLAS/
```

The drive test checks six viewport sizes, the smallest active header, controls, theme continuity, camera, vehicle persistence, the 2D map, subdirectory paths, installation assets, offline reload, failed offline search and simulated arrival. Voice tests cover trim timing, playback, presets, pack import and export, rejected files and the unavailable Web Audio state. The separate `npm test` suite uses deterministic fixtures for route decoding, lane flags, GPS, rerouting, throttling and cancellation.

## Scope and field checks

ATLAS is a prototype. The live route uses Valhalla geometry projected into local metres. Nearby roads and building footprints come from compatible map tiles as they load. Coverage varies by location and zoom. Turning off the map also limits new surroundings data. Widths, lane meshes, vertical separation and the placement of scenery are approximations. The renderer uses available bridge, tunnel and layer information. Complex junctions may have missing or ambiguous branches. The route estimate uses provider durations without a live traffic feed.

Keep the app in the foreground during GPS testing. Location accuracy, background suspension, device audio policy, MP4 decoding and WebGL performance vary by phone. Before relying on guidance, validate position matching and rerouting on parallel roads, elevated junctions and tunnel approaches, measure heat and battery use, and test installation, speech and audio on physical iOS and Android devices. Use a passenger or controlled test environment for road trials.

## Source guide and credits

| Path | Responsibility |
| --- | --- |
| `src/main.tsx`, `src/ui` | Home, planner, trip and maneuver panels, settings and controls |
| `src/navigation` | State machine, GPS, geographic calculations, provider clients and demo |
| `src/world` | Three.js meshes, road sampling, scenery, cameras, themes and vehicles |
| `src/map` | MapLibre, nearby geographic features and route-only fallback |
| `src/voice`, `src/storage.ts` | Audio processing, voice packs and IndexedDB |
| `public`, `src/sw.js`, `vite.config.ts` | Icons, map extract, manifest and versioned offline cache |
| `tests`, `.github/workflows` | Browser checks and Pages release workflow |

Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) via [OpenFreeMap](https://openfreemap.org/) and [OpenMapTiles](https://openmaptiles.org/). The local [GeoJSON extract](public/kl.json) is distributed under the Open Database License. See [map data notes](public/MAP-DATA.txt). The build includes `THIRD-PARTY.md` and license files for the locally served Inter and Manrope fonts.
