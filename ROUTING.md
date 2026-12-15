# ATLAS routing and location

## Provider configuration

ATLAS reads public Vite variables at build time. Put overrides in `.env.local` for local use or set them in the build environment before running `npm run build`. Each URL points to the full API endpoint. Restart the development server or rebuild after changing it.

| Variable | Default | Purpose |
| --- | --- | --- |
| `VITE_VALHALLA_URL` | `https://valhalla1.openstreetmap.de/route` | POST a two-point driving route |
| `VITE_VALHALLA_CLIENT_ID` | `ATLAS` plus the host and app base path | Identify the client in the `X-Client-Id` header |
| `VITE_PHOTON_URL` | `https://photon.komoot.io/api/` | Search for place names using Photon |
| `VITE_MAP_STYLE` | `https://tiles.openfreemap.org/styles/dark` | MapLibre style and vector data |

Vite embeds these values in the client. Use endpoints intended for browser access. A replacement route service needs CORS support for POST, Content-Type and X-Client-Id. A replacement search service needs CORS support for GET. To integrate a different response format, update [the adapters](src/navigation/providers.ts) and the [Valhalla decoder](src/navigation/valhalla.ts).

## Fair use and privacy

The [Valhalla public demo](https://valhalla.github.io/valhalla/start/introduction/) is operated by FOSSGIS for light testing. Before publishing an end-user app using it, notify the maintainers through [GitHub Discussions](https://github.com/valhalla/valhalla/discussions) and set a recognizable client ID such as your public application domain and path. Keep the provider attribution and [Fix the map](https://www.openstreetmap.org/fixthemap) link visible. Follow the [FOSSGIS routing guidance](https://routing.openstreetmap.de/about.html) on traffic, identification and attribution.

[Photon's public server](https://github.com/komoot/photon#demo-server) permits reasonable usage and may throttle or block heavier usage. The map and routing data depend on [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). Retain the [OpenFreeMap and data credits](https://openfreemap.org/) when serving or adapting the map.

- Each browser tab serializes each provider's requests, spacing starts by at least 1.1 seconds. HTTP 429 and 503 pause requests to that service for at least one minute. Requests time out after 15 seconds.
- A tab holds up to 32 search results for ten minutes and four route responses for two minutes in memory. ATLAS keeps recent destinations locally. The service worker caches the application shell separately.
- A submitted place search sends the query and a location bias rounded to two decimals to Photon. The bias defaults to Kuala Lumpur. Entering a latitude and longitude pair such as `3.1343, 101.6864` resolves locally.
- A route request sends the chosen origin, destination and driving preferences to Valhalla. A recalculation uses the latest position and the current destination. GPS progress matching runs on the device. Map requests can reveal the viewed area. Public services may log requests.
- The browser cannot enforce traffic limits across a user population. Before expanding beyond a small test, use your own compatible instances or arrange suitable provider capacity. Public demo uptime and capacity vary.

## Behavior and coverage

The [Valhalla route API](https://valhalla.github.io/valhalla/api/route/api-reference/) supplies a six-decimal path, English instructions, signs and optional turn lanes. ATLAS computes cumulative distances along that path. It interpolates maneuver durations to estimate remaining time and falls back to the overall duration when step times are missing. Toll and highway preferences influence route cost. A route can still include either. Routes can begin and end at drivable access points near the selected places.

ATLAS reads the lane bitmasks supplied with a maneuver. The preferred lane uses the active bitmask and other usable lanes use the valid bitmask. An unspecified arrow stays unspecified. The visual length of an approach with lane data is approximate. GPS and road-centerline matching cannot establish which lane the driver occupies. Bridge, tunnel and neighboring road coverage depends on the map features available at the current zoom.

The browser location API needs a secure origin and permission. Live guidance ignores fixes with reported accuracy worse than 60 m. Three consecutive deviations outside the accuracy-dependent corridor, or a deviation above 150 m, trigger recalculation. Attempts are spaced by 30 seconds and capped at three per continuous deviation. Regaining the route, starting again or stopping ends that sequence. Arrival requires proximity to both the matched route end and the road endpoint with reported accuracy of 30 m or better. Test GPS behavior, tunnels, elevated roads and parallel roads on real phones before relying on guidance.

The Kuala Lumpur demo uses illustrative geometry and maneuvers. Its labels identify a sample drive. Simulation advances only when explicitly started and uses an average speed for playback. It can also preview a calculated route. The bundled demo runs offline. New place searches, fresh routes, recalculation and remote map tiles require connectivity.

Run `npm test -- src/navigation/navigation.test.ts` for synthetic tests covering lane decoding, GPS, cancellation, provider throttling and route progress.
