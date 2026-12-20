# ATLAS

[Plan a drive](https://nxven-gg.github.io/atlas/?directions) between two places in Malaysia. Search, enter coordinates or choose a point on the map. The installable web app provides directions without GPS and live guidance with location access. React and TypeScript handle the controls, Three.js draws the driving scene, and MapLibre GL JS provides the minimap. The default configuration needs no account, subscription or paid API key.

[Route map](docs/route.png) | [3D preview from a parked start](docs/parked-start.png) · [Phone preview](docs/mobile.png) · [Traffic lights](docs/traffic-lights.png) · [Desktop preview](docs/desktop.png) · [Providers and location handling](ROUTING.md)

<img src="docs/fork-day.png" width="300" alt="Daytime fork with a gray left road and the right branch highlighted in blue"> <img src="docs/fork-night.png" width="300" alt="The same right fork at night">

The fork previews use a simulated junction and GPS position. The linked Kuala Lumpur previews above show an earlier build.

## Run locally

Use Node.js 24 with npm. Open a terminal in the directory that contains `package.json`.

```sh
npm ci
npm run dev
```

Open the address printed by Vite. The starting map shows central Kuala Lumpur until you grant location access. The map recenters on your position when a fix is available.

To run a production build with offline support, use the following commands.

```sh
npm run typecheck
npm test
npm run build
npm run preview
```

Open the preview URL in a browser. Serve the files over HTTP on localhost or HTTPS on a host. Opening `index.html` directly from disk bypasses browser features that ATLAS needs.

## Find a destination in Malaysia

Type the house number, street and five-digit postcode, or paste the whole address. ATLAS recognizes common abbreviations such as **Jln**, **Lrg** and **Tmn**. Address matches take priority over distance. **Check house number** means the listing did not confirm that number. Check the entrance before driving.

The free address index includes 527,752 Malaysian Overture place records with street or postcode information. These overlap with the business index and do not cover every home. ATLAS loads compressed files by street prefix or postcode as needed.

Type a name or a category such as **petrol**, **farmasi** or **coffee**. Atlas combines Photon with a November 2026 [Overture Places](https://docs.overturemaps.org/guides/places/) index of 368,002 Malaysian listings. For nearby searches, suggestions are sorted by straight-line distance from GPS, then by the selected start or map centre when GPS is unavailable. Choose **Nearest to me** to get a fresh location. Tap the search icon or press Enter to include extra OpenStreetMap listings and their recorded opening hours when available.

**Search Google Maps** opens your search in Google Maps without an API key. After selecting a business, use **Photos & hours on Google Maps** to look up the branch by name and area. Check the address before setting off.

For optional in-app Google listings, enable billing, Maps JavaScript API and [Places UI Kit](https://developers.google.com/maps/documentation/javascript/places-ui-kit/get-started) in Google Cloud. Restrict a browser key to the website and those services. Under **Settings → Google Maps places**, paste the key or select **Import JSON** and choose a private file containing only `{"googleApiKey":"YOUR_BROWSER_KEY"}`. Keep it outside the public website. Google may charge for requests. Select **Google Maps** in search, choose a result to view its photos and hours when available, then choose **Use this place** to route to its pin. Atlas uses your query as the label.

For unlisted businesses, choose **Drop a pin for this place** and tap the entrance. Coordinates, full map links with a pin and shared names also work. Check the selected location before driving.

## Bring a place over from Google Maps

- On Android, install ATLAS from Chrome. Open a place in Google Maps, tap **Share** and choose **ATLAS** if it appears in the [system share sheet](https://developer.chrome.com/docs/capabilities/web-apis/web-share-target).
- On iPhone or any device without that option, copy the address or a full Google Maps link. Open ATLAS and tap **Paste** beside Home and Work. If clipboard access is blocked, press and hold **To** and paste there.
- Exact Malaysian pins fill **To**. Shared names and addresses bring up matches to choose from. Check the destination and tap **Route from my location** or select a start. These steps need no Google API key.
- A short link such as `maps.app.goo.gl/…` may contain only a code. If Atlas asks for the address, copy the street address from the place card instead of using **Copy link**. For automatic expansion see [short-link setup](ROUTING.md#google-maps-shares).

For a reusable [iPhone share shortcut](https://support.apple.com/en-asia/guide/shortcuts/apd163eb9f95/10.0/ios/27), create a shortcut that accepts URLs from the share sheet. Pass the input through **Expand URL** and **URL Encode**. In **Open URLs**, use `https://nxven-gg.github.io/atlas/?share_url=` followed by the encoded result. Replace the base URL if hosting Atlas elsewhere.

The [Malaysia boundary](docs/MALAYSIA.md) applies to both stops and the road between them. Cross-border routes, including routes via Brunei, are unavailable. GPS guidance pauses outside the service area.

## Plan a drive

1. Open **From** to choose your starting point, or tap **Use my location**. Choosing a starting point manually works without GPS. Select a search result for each field, enter a coordinate pair like `3.1343, 101.6864`, or tap **Choose start on map** or **Choose destination on map**. Use the arrows to swap places.
2. Select **Show routes & tolls** to see the full route, travel time and distance. **Directions** lists every turn. **Edit** keeps both endpoints available for changes.
3. **Start GPS** uses the device position. If you are away from your chosen start, the route stays fixed until you join the road at A. **Start from my location** explicitly replaces A with your current position and recalculates to B.
4. Active GPS navigation shows 3D guidance, requests a screen wake lock on supported devices and recalculates after departures from the route. Tap the turn card for directions or expand the minimap to fit the route. **End** returns to the home map.

When parked beside a mapped road, the starting point **A** can be a short distance away. The **3D preview** shows the car at A. The minimap shows your GPS position and the start together. You can switch to 2D or change the camera before driving. Turn guidance starts automatically when GPS matches the road. After a missed turn, Atlas shows the map while it recalculates using a fresh GPS position and a connection. **Retry** requests another calculation if needed.

At motorway speeds the follow camera pulls back and the minimap shows more road ahead. Near a turn the camera lowers to keep the junction visually close. The distance is measured along the route to the mapped maneuver, which can be beyond a stop line.

When the route provides a side, the turn card previews the next motorway exit from up to 1.5 km away and other mapped forks from up to 800 m. The blue branch shows which side to take. The diagram is schematic. Follow posted road signs and markings.

ATLAS cuts away nearby overhead roads in 3D to keep the vehicle and route visible under bridges. During sustained slow driving, an orange line marks the stretch already travelled slowly on the minimap and 2D map. The **Slow traffic** timer compares elapsed GPS time with the planned time for that stretch. Tap it for the estimated time lost across the trip. The estimate runs on this device without an account, including offline. It cannot report queues ahead or predict when one will clear. Delays already incurred are excluded from the remaining travel time.

The blue line and white chevrons follow the selected road through forks and exits. Other mapped roads remain visible in grey. The display does not indicate lane count or your lane position. Atlas shows mapped traffic lights without live signal phases. A dash indicates missing speed readings. A red-ringed number shows the mapped speed limit where supplied.

## Share your drive

1. While parked, tap **Share → Show QR**. Choose a saved route or plan a new one and select the route to share. From an existing route use **Share drive** in the preview or **Share your drive** under Route details.
2. On the other phone choose **Share → Scan QR**. Scan the screen, choose a screenshot or paste the invitation link. The phone camera can also open the link. The host must be connected. Check the route before starting.
3. Tap **Start & share** on each phone. Sharing an already active drive starts sending positions immediately. A teal car marks each driver on the minimap and full map. A nearby car on the same road also appears in 3D where visible. A dashed edge marker points towards a driver beyond the map. Tap the car distance to see the group and stop sharing.

The invite grants access to the route and shared positions. Send it only to people you trust. Keep both phones online with ATLAS in the foreground. Sharing expires after eight hours and can be stopped independently of navigation. Each driver follows their own GPS after receiving the selected route. Later reroutes are local. Location, road matching and relative distances are approximate. The [community relay](https://test.mosquitto.org/) can be slow or unavailable. [Sharing and privacy details](ROUTING.md#shared-drives).

## Stops and driving tools

- Choose **+ Add stop** after entering a destination. Move stops up or remove them before planning. The preview totals all legs. During navigation the bottom bar counts down to the next stop. Tap **Next stop** on arrival to continue.
- **Route details → Highway services** lists nearby rest areas, petrol stations and tolls ahead on the current leg. Add a service as a stop to calculate access. Nearby facilities can be on a different carriageway or require a detour.
- Signed exits get a directional preview from 1.5 km. At 800 m the preview can show mapped roads. It zooms in from 300 m to 100 m. It falls back to a diagram when road data is missing. The blue line marks the route and does not specify individual lanes.
- **Driving HUD** hides the map during guidance. Choose **Show map** to return. Speed warnings use available mapped limits and respect mute. Arrival side appears when supplied by routing or when the destination lies clearly to one side.
- **Settings → Trip history** keeps up to 100 summaries on this device. The toll amount is the planned estimate. You can turn off saving or clear existing trips.

## Save a route for offline use

1. Open the production build online and let the service worker finish installing. Preview a route and choose **Save offline**. You can also save from **Route details** while navigating.
2. Open **Saved → Offline routes**, select the trip and tap **Start GPS**. Manually planned starts still wait for you to join the road near A. The route line, 3D road, turns, mapped signals and available junction headings use data stored on this device.
3. Use the trash button and confirm **Delete** to remove a drive. Browser storage can be evicted. Recheck your trip online after road changes.

To also see nearby roads, open **Offline maps** from **Route details** or **Settings** while online. Download each area along the drive. Each area covers roughly 55 km by 55 km. The road view follows the map centre and has less detail than the online map. Outside saved coverage the minimap shows a route outline. New routes, recalculation, remote map tiles and live place searches need internet. Speech availability depends on installed voices. Keep Atlas in the foreground.

## Personalize the drive

- **Themes** includes Realistic, Cinematic, Cyberpunk, Voxel and Clean Minimal with day and night previews. The clock and arrival time use Malaysia time. **Auto** follows local sunrise and sunset, using Kuala Lumpur until GPS is available. **Day** and **Night** persist as manual overrides. Theme changes preserve the route and progress.
- **Camera** gives you Follow, Overhead, pitch, distance, rotation and reset. **Vehicle** switches between the sport coupe and SUV with preset or custom paint.
- **Settings** includes navigation volume, voice preset, speed and distance units, GPS accuracy, minimap orientation and visibility, and preferences for highways and tolls. Plan a new route to apply cost preferences.
- **Settings → Voice studio** lets you upload, preview and trim a recording, choose one of 13 guidance events and assign the clip. Build, select, rename and delete presets. Use **Export** to back up a pack and **Import** to restore it. Unassigned events use browser speech when available.

Voice Studio accepts MP3, WAV and MP4 with browser-decodable audio. Clips must be between 0.05 seconds and 5 minutes, up to 24 MB per file. A pack can contain up to 40 MB of assigned audio before JSON encoding. **Exports contain the full original recordings plus trim points**, so review the whole recording before sharing.

Preferences, vehicle choices, favourites, Home, Work, the eight most recent destinations, recordings and presets live in this browser's IndexedDB. Browser storage can be cleared or evicted. Back up important voice packs. Search queries, route endpoints and viewed map areas go to the configured services. ATLAS keeps uploaded audio local. See [provider and privacy details](ROUTING.md).

## Install on a phone or desktop

Visit the deployed HTTPS URL with a trailing slash. Allow the first online load to finish.

- On iPhone, open in Safari, tap **Share → Add to Home Screen** and confirm.
- On Android or desktop, use **Settings → Install ATLAS** when the browser offers installation, or the install option in Chrome or Edge.

ATLAS caches the app shell and theme previews. Save a trip before disconnecting to reopen it offline. The [direct planner link](https://nxven-gg.github.io/atlas/?directions) also checks for updates on older installations.

## Deploy to GitHub Pages

1. Put the **contents** of this project at the root of a GitHub repository. Include `.github/workflows/pages.yml` and `package-lock.json`. Keep private files, dependency folders and archives out of the repository.
2. Under **Settings → Pages**, select **GitHub Actions** as the source. See [GitHub's Pages workflow guide](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages).
3. Configure public build variables under **Settings → Secrets and variables → Actions → Variables** if overriding providers. The workflow reads `VITE_VALHALLA_CLIENT_ID`, `VITE_VALHALLA_URL`, `VITE_PHOTON_URL`, `VITE_MAP_STYLE` and `VITE_MAPS_RESOLVER`. All Vite values are public in the deployed app.
4. Routing uses the same defaults on Pages and localhost. Review [provider conditions](ROUTING.md) before wider use. The ATLAS deployment identifies itself in its routing requests and has a [public testing notice](https://github.com/valhalla/valhalla/discussions/6610). Identify a separate deployment with its own client ID and notice.
5. Push to `main` or run **Actions → Publish ATLAS → Run workflow**. The workflow installs dependencies, tests, type-checks, builds and deploys `dist/`. Open the URL reported by the deployment, usually `https://<owner>.github.io/<repository>/`.

Vite emits relative paths and the manifest and service worker are scoped to the site directory. You can also serve the contents of `dist/` directly at a static HTTPS origin. Keep its directory structure and attribution files intact. Rebuild after provider changes.

## Browser checks

Run `npm run build`, then `python tests/serve.py` to serve the build locally under `/ATLAS/`. Leave it running. From another terminal, run the following with Python 3.12.

```sh
python -m pip install playwright
python -m playwright install chromium webkit
python tests/drive.py http://127.0.0.1:4174/ATLAS/
python tests/junctions.py http://127.0.0.1:4174/ATLAS/
python tests/voice.py http://127.0.0.1:4174/ATLAS/
python tests/places.py http://127.0.0.1:4174/ATLAS/
```

Run `python tests/itinerary.py <url>`, `python tests/junctions.py <url>` and `python tests/regions.py <url>` against a served production build for simulated driving and downloaded road coverage. The regions check downloads the Kuala Lumpur area in an isolated browser.

The drive test checks six viewport sizes, the smallest active header, place saving, manual endpoints, controls, theme continuity, camera, vehicle persistence, the 2D map, subdirectory paths, installation assets, offline reload, failed offline search and simulated arrival. Voice tests cover trim timing, playback, presets, pack import and export, rejected files and the unavailable Web Audio state. The separate `npm test` suite uses deterministic fixtures for route decoding, lane flags, GPS, rerouting, throttling and cancellation.

Run `python tests/share.py <url>` against a production build to test the QR image flow. Add `--camera` to feed the same generated QR into a simulated video stream. These checks use two temporary Chromium profiles, synthetic GPS positions and the configured sharing relay.

## Scope and field checks

The live route uses Valhalla geometry projected into local metres. Nearby roads come from compatible map tiles as they load. The driving scene and 2D views omit buildings. Coverage varies by location and zoom. Widths, junction shapes, vertical separation and the placement of scenery are approximations. The renderer uses available bridge, tunnel and layer information. Complex junctions may have missing or ambiguous branches. The route estimate uses provider durations without a live traffic feed.

Keep the app in the foreground during GPS testing. Location accuracy, background suspension, device audio policy, MP4 decoding and WebGL performance vary by phone. Before relying on guidance, validate position matching and rerouting on parallel roads, elevated junctions and tunnel approaches, measure heat and battery use, and test installation, speech and audio on physical iOS and Android devices. Use a passenger or controlled test environment for road trials.

## Source guide and credits

| Path | Responsibility |
| --- | --- |
| `src/main.tsx`, `src/ui` | Home, planner, trip and maneuver panels, settings and controls |
| `src/navigation` | State machine, GPS, geographic calculations, provider clients and route matching |
| `src/world` | Three.js meshes, road sampling, scenery, cameras, themes and vehicles |
| `src/map` | MapLibre, nearby geographic features and route-only fallback |
| `src/voice`, `src/storage.ts` | Audio processing, voice packs and IndexedDB |
| `public`, `src/sw.js`, `vite.config.ts` | Icons, manifest and versioned offline cache |
| `tests`, `.github/workflows` | Browser checks and Pages release workflow |

See [business data credits and licences](public/PLACES-LICENSES.txt) and the [address index builder](tools/build-addresses.py). Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) via [OpenFreeMap](https://openfreemap.org/) and [OpenMapTiles](https://openmaptiles.org/). The build includes `THIRD-PARTY.md` and license files for the locally served Inter and Manrope fonts.
