# Malaysia coverage

ATLAS checks places against the Malaysian administrative boundary. The bounding box narrows map and search requests. The polygon check then excludes other countries inside that box, including Singapore and both parts of Brunei.

The boundary includes territorial waters. This keeps islands, coastal roads, bridges and jetties in scope. A point inside the boundary may still have no public road access. The routing service checks connectivity separately. Coordinates very close to a border can be affected by the source geometry, simplification or GPS uncertainty.

## Data and license

The [adapted boundary data](../src/navigation/malaysia.geojson) is © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) and distributed under the [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/).

The source is [Malaysia, OpenStreetMap relation 2108121](https://www.openstreetmap.org/relation/2108121), retrieved on 16 December 2026 from the [OpenStreetMap France polygon service](https://polygons.openstreetmap.fr/get_geojson.py?id=2108121&params=0). The SHA-256 of the downloaded file was `305b735d39408fde007972f89b0b620bf9863d55ad03c9feccb8428406caf02b`.

ATLAS simplified each original ring with the Douglas–Peucker algorithm at a tolerance of 0.00015 degrees, approximately 17 metres. Coordinates were rounded to five decimal places and exterior rings oriented counterclockwise. The three disjoint polygons contain 13,840 vertices including their closing points.

## Verification

After refreshing the data, check that rings close without crossing themselves or each other. Keep the bounds in [malaysia.ts](../src/navigation/malaysia.ts) large enough to contain every point. Run `npm test -- src/navigation/malaysia.test.ts` to verify the bounds, islands, bridges, border towns and neighbouring countries.
