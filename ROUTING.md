# ATLAS routing and location

## Provider configuration

ATLAS reads public Vite variables at build time. Put overrides in `.env.local` for local use or set them in the build environment before running `npm run build`. Each URL points to the full API endpoint. Restart the development server or rebuild after changing it.

| Variable | Default | Purpose |
| --- | --- | --- |
| `VITE_VALHALLA_URL` | `https://valhalla1.openstreetmap.de/route` | POST a two-point driving route |
| `VITE_VALHALLA_CLIENT_ID` | `ATLAS` plus the host and app base path | Identify the client in the `X-Client-Id` header |
| `VITE_PHOTON_URL` | `https://photon.komoot.io/api/` | Search for place names using Photon |
| `VITE_MAP_STYLE` | [Liberty](https://tiles.openfreemap.org/styles/liberty) by day and [Dark](https://tiles.openfreemap.org/styles/dark) at night | Override both MapLibre styles |

The same defaults apply locally and on GitHub Pages. Vite embeds the values in the client. Use endpoints intended for browser access. A replacement route service needs CORS support for POST, Content-Type and X-Client-Id. A replacement search service needs CORS support for GET. To integrate a different response format, update [the adapters](src/navigation/providers.ts) and the [Valhalla decoder](src/navigation/valhalla.ts).

## Google Maps shares

ATLAS accepts share titles, text and URLs through the [manifest](public/manifest.webmanifest). The share target uses a GET request. The hosting service may log these parameters before Atlas removes them from the address bar. Clipboard access requires tapping Paste. Shared coordinates are checked locally. Shared names and addresses use the normal search providers. A map camera centre can bias a search but cannot set a pin.

A bare Google short URL needs a redirect lookup. The Vite development server includes `/api/maps-link`. A static production build works with names, addresses and full links by default. To enable bare short links on GitHub Pages, deploy the optional [redirect service](tools/maps-link.ts) as a separate [Cloudflare Worker](https://developers.cloudflare.com/workers/wrangler/commands/workers/). For the example Pages origin, run the following from the project directory with a Cloudflare account.

```sh
npx wrangler deploy tools/maps-link.ts --name atlas-maps-link --compatibility-date 2026-01-01 --var ATLAS_ORIGIN:https://nxven-gg.github.io
```

Use your site's exact origin without the project path or trailing slash. Set the GitHub Actions repository variable `VITE_MAPS_RESOLVER` to the resulting HTTPS Worker URL and rebuild the site. The endpoint receives only the short URL without tracking parameters. It contacts Google once and accepts a direct Google Maps redirect. Expired links, consent pages and unsupported redirects fall back to copying the address. The configured origin limits browser access. Apply appropriate rate limits before public rollout.

## Fair use and privacy

The [Valhalla public demo](https://valhalla.github.io/valhalla/start/introduction/) is operated by FOSSGIS for light testing. Before publishing an end-user app using it, notify the maintainers through [GitHub Discussions](https://github.com/valhalla/valhalla/discussions) and set a recognizable client ID such as your public application domain and path. Keep the provider attribution and [Fix the map](https://www.openstreetmap.org/fixthemap) link visible. Follow the [FOSSGIS routing guidance](https://routing.openstreetmap.de/about.html) on traffic, identification and attribution.

[Photon's public server](https://github.com/komoot/photon#demo-server) permits reasonable usage and may throttle or block heavier usage. The map and routing data depend on [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). Retain the [OpenFreeMap and data credits](https://openfreemap.org/) when serving or adapting the map.

- Each browser tab serializes requests per provider. Photon and Nominatim requests start at least 1.1 seconds apart per service. HTTP 429 and 503 pause requests to that service for at least one minute. Requests time out after 15 seconds.
- The app stores up to 32 Photon and 24 Nominatim result sets for ten minutes and eight route responses for two minutes in memory. **Save offline** separately writes a chosen route to IndexedDB, including endpoints, geometry, maneuvers, road attributes and times. The service worker caches the app shell. **Offline maps** stores separate road files from this site on demand. ATLAS does not bulk download the online map provider's tiles. See [road data and rebuild instructions](public/roads-261219/LICENSE.txt). A junction preview can request local road files for the approaching junction while online. New directions and rerouting require a connection.
- Suggestions send the query and a bias rounded to two decimals to Photon. GPS takes precedence over the chosen origin and map centre. The app requests compressed [business directory](docs/BUSINESSES.md) shards by name prefix, visible area, nearby category, street prefix or postcode. A postcode takes precedence over the GPS bias in provider requests. Explicit searches also query [Nominatim](https://operations.osmfoundation.org/policies/nominatim/) for addresses and opening hours. Coordinates resolve locally.
- Slowdown detection uses GPS timestamps and matched route distances on this device. It requires good fixes, movement and at least 60 seconds of slow progress, or 150 seconds near a mapped signal. A standstill after driving on a fast road requires at least 90 seconds. A gap over 15 seconds breaks the observation. The timer compares elapsed time with the route's original time estimate. Time lost is an estimate and may include other stops. There is no third-party traffic feed. Trip history stores summary statistics and endpoint names locally, without a GPS trace. Turn off recording or delete summaries from Settings.
- The optional Google Maps tab uses [Places UI Kit](https://developers.google.com/maps/documentation/javascript/places-ui-kit/overview) for search and details. The user-supplied browser key is stored locally and sent to Google. Restrict it to your website and the required services. Google receives the search text and approximate bias when available. The widget displays media, hours and attributions. Atlas checks the selected location against Malaysia and uses the user's query for the label. Offline saves use the router's road access points. Review the [Google service terms](https://cloud.google.com/maps-platform/terms/maps-service-terms) before rollout.
- ATLAS rejects endpoints outside Malaysia before contacting the router. It checks the returned country codes, crossing flags and sampled route geometry for foreign sections. A route request sends the chosen origin, destination and driving preferences to Valhalla. A recalculation uses the latest position and the current destination. GPS progress matching runs on the device. Map requests can reveal the viewed area. Public services may log requests.
- The browser cannot enforce traffic limits across a user population. Before expanding beyond a small test, use your own compatible instances or arrange suitable provider capacity. Public demo uptime and capacity vary.

## Behavior and coverage

The [Valhalla route API](https://valhalla.github.io/valhalla/api/route/api-reference/) supplies a six-decimal path, English instructions, signs and optional turn lanes. ATLAS computes cumulative distances along that path. It interpolates maneuver durations to estimate remaining time and falls back to the overall duration when step times are missing. Toll and highway preferences influence route cost. A route can still include either. Routes can begin and end at drivable access points near the selected places.

The default endpoint returns the road graph and directions in a single [Protocol Buffers request](src/navigation/valhallaPbf.ts). ATLAS reads road names, lane counts, bridge and tunnel tags, turn markings and speed limits along the route using the [Valhalla message definitions](https://github.com/valhalla/valhalla/tree/master/proto/descriptors). A displayed speed limit comes from the edge's explicit `speed_limit` field. Unknown and unlimited values are omitted. Check posted signs for temporary or conditional limits.

If the server rejects the format or the road data cannot be decoded, ATLAS makes one throttled JSON fallback request to the same service. Custom endpoints use Valhalla JSON by default. Both formats highlight the selected route in blue. The renderer uses nearby transportation features from vector tiles, including ramps, service roads and links. When tile geometry is missing, the default binary response can supply other road headings at each junction. Atlas draws a short, approximate branch for each missing heading. These headings are saved with new offline trips. Older saves and JSON routes may lack them. Roads shown in grey can include incoming one-way streets. Traffic signal markers come from flagged graph nodes. No live signal phase is available. MapLibre supplies nearby roads at suitable zoom levels. No building geometry is collected.

The browser location API needs a secure origin and permission. Live guidance ignores fixes older than 20 seconds or with reported accuracy worse than 60 m. A shared display estimate uses the GPS timestamp and speed, limited to 1.25 seconds, 30 m and the next maneuver. Only measured fixes can confirm a turn or arrival. A reliable moving heading helps distinguish overlapping roads. Forward candidates must avoid a U-turn in the first 180 m. Atlas asks for up to two alternatives in one recalculation and prefers the shortest qualifying route. A clear departure can trigger a request on the first deviating fix. Less certain departures need a second fix. Failed requests back off, up to 30 seconds between attempts, subject to provider cooldown. No route is invented if the service cannot find a forward option.

Arrival requires proximity to both the matched route end and the road endpoint with reported accuracy of 30 m or better. Test tunnels, elevated roads, intersections and parallel roads on real phones. The clock uses Asia/Kuala_Lumpur. Automatic lighting calculates sunrise and sunset on-device using [NOAA's solar position equations](https://gml.noaa.gov/grad/solcalc/solareqns.PDF).

The planner needs no GPS permission for two user-selected endpoints. Manual trips wait for a reliable position on the first road within 100 m of the selected route start. GPS elsewhere cannot change a manually planned route until the user chooses **Start from my location**. The engine has no automatic playback. Fresh routes, recalculation, online place searches and map tiles require connectivity.

Run `npm test -- src/navigation/navigation.test.ts` for synthetic tests covering lane decoding, GPS, cancellation, provider throttling and route progress.
