"""Build ATLAS's optional name index from local Overture Places Parquet files.

Usage: python tools/build-shops.py 'folder/places/*.parquet' --out public/my-202611
Requires duckdb. Use the unmodified November 2026 Places schema or a column
projection that retains the fields below. Review source notices before updating.
"""
import argparse
import collections
import gzip
import json
import pathlib
import re
import unicodedata

import duckdb


def tokens(name):
    # Match shopWords and shardNumber in src/navigation/shops.ts.
    plain = unicodedata.normalize("NFKD", name.lower())
    plain = "".join(c for c in plain if not unicodedata.category(c).startswith("M") and c not in "'â€™")
    return re.findall(r"[^\W_]+", plain)


def shard(word):
    h = 0
    for char in word[:3]:
        h = (h * 31 + ord(char)) % 384
    return h


def build(source, destination):
    data = duckdb.connect()
    data.execute("set memory_limit='1GB'")
    rows = data.execute("""
        SELECT names.primary, addresses[1].locality, addresses[1].region,
               basic_category, round(bbox.ymin * 100000)::int, round(bbox.xmin * 100000)::int
        FROM read_parquet(?)
        WHERE addresses[1].country = 'MY' AND coalesce(operating_status, 'open') = 'open'
          AND confidence >= 0.50 AND names.primary IS NOT NULL
          AND bbox.ymin BETWEEN 0.85 AND 8.39 AND bbox.xmin BETWEEN 98.73 AND 119.47
          AND regexp_matches(basic_category,
          'store|shop|restaurant|food|coffee|cafe|eatery|market|vehicle|auto|beauty|wellness|laundry|drink|beverage|clinic|printing|pet_service|gym|fitness|hotel|bar$|wholesaler|fuel|gas_station|technical_service|telecommunications|supplier|rental_service|shipping_or_delivery')
        ORDER BY names.primary, 2, 3, 4, 5, 6
        """, [source])
    buckets = collections.defaultdict(list)
    counts = collections.Counter()
    pins = []
    previous = None
    while batch := rows.fetchmany(5000):
        for name, town, state, category, lat, lon in batch:
            name, town, state = (" ".join((s or "").split()) for s in (name, town, state))
            if (name, lat, lon) == previous or not 2 <= len(name) <= 120 or not any(c.isalpha() for c in name):
                continue
            previous = name, lat, lon
            numbers = {shard(word) for word in tokens(name)[:6] if len(word) >= 2 and word not in ('sdn', 'bhd')}
            if not numbers:
                continue
            counts[category] += 1
            record = f"{lat}\t{lon}\t{name}\t{town}\t{state}\t{category}\n".encode()
            pins.append((lat, lon, record))
            for number in numbers:
                buckets[number].append(record)
    destination.mkdir(parents=True, exist_ok=True)
    sizes = []
    for number in range(384):
        content = gzip.compress(b"".join(buckets[number]), compresslevel=6, mtime=0)
        (destination / f"{number}.gz").write_bytes(content)
        sizes.append(len(content))
    print(sum(counts.values()), "records,", sum(sizes), "bytes,", max(sizes), "max shard")
    print(counts.most_common(10))
    tiles = []
    # Median splits keep dense urban tiles small enough to load on a phone.
    def partition(part):
        bottom = min(p[0] for p in part)
        top = max(p[0] for p in part)
        left = min(p[1] for p in part)
        right = max(p[1] for p in part)
        if len(part) > 3500:
            part.sort(key=lambda p: p[1] if right - left > top - bottom else p[0])
            mid = len(part) // 2
            partition(part[:mid])
            partition(part[mid:])
            return
        tile = destination / f"area-{len(tiles)}.gz"
        tile.write_bytes(gzip.compress(b"".join(p[2] for p in sorted(part)), mtime=0))
        tiles.append([v / 100000 for v in (left,bottom,right,top)])
    partition(pins)
    (destination / 'tiles.json').write_text(json.dumps(tiles, separators=(',',':')))
    print(len(tiles),"area files")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("parquet")
    parser.add_argument("--out", type=pathlib.Path, required=True)
    args = parser.parse_args()
    build(args.parquet, args.out)
