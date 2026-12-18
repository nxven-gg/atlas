"""Build the free Malaysian address lookup alongside the existing Places index.

python tools/build-addresses.py "folder/places/*.parquet" --out public/my-202611
Uses DuckDB and the full November 2026 Overture Places address fields.
"""
import argparse
import collections
import gzip
import pathlib
import re
import unicodedata

import duckdb


# Keep the street prefix rules in sync with src/navigation/addresses.ts.
street = re.compile(
    r"\b(?:jalan|jln|lorong|lrg|persiaran|psrn|lebuhraya|lebuh|laluan|lintang|"
    r"solok|susuran|lengkok|medan|hala|bulatan|leboh|taman|tmn|kampung|kg|"
    r"kampong|bandar|bdr|seksyen|sek|pangsapuri|kondominium|apartment)\b[\s.,:-]+(\w+)"
)


def bucket(word):
    value = 0
    for char in word[:3]:
        value = (value * 31 + ord(char)) % 384
    return value


def clean(value):
    value = re.sub(r"(?:https?://|www\.)\S+", "", value or "", flags=re.I)
    return " ".join(value.split()).strip(", ")


def build(source, destination):
    data = duckdb.connect()
    data.execute("set memory_limit='1GB'")
    places = data.execute("""
        SELECT names.primary, addresses[1].freeform, addresses[1].locality,
               addresses[1].postcode, round(bbox.ymin * 100000)::int,
               round(bbox.xmin * 100000)::int, basic_category
        FROM read_parquet(?)
        WHERE addresses[1].country = 'MY' AND coalesce(operating_status, 'open') = 'open'
          AND confidence >= 0.50 AND names.primary IS NOT NULL
          AND addresses[1].freeform IS NOT NULL
          AND bbox.ymin BETWEEN 0.85 AND 8.39 AND bbox.xmin BETWEEN 98.73 AND 119.47
        ORDER BY 2, 3, 4, 1, 5, 6, 7
        """, [source])
    buckets = collections.defaultdict(list)
    records = 0
    previous = None
    while batch := places.fetchmany(5000):
        for name, address, town, postcode, lat, lon, category in batch:
            name, address, town, postcode = map(clean, (name, address, town, postcode))
            if not 2 <= len(name) <= 120 or not 4 <= len(address) <= 240:
                continue
            if not re.fullmatch(r"[0-9]{5}", postcode) or postcode == "00000":
                postcode = ""
            plain = unicodedata.normalize("NFKD", address.lower())
            plain = "".join(c for c in plain if not unicodedata.combining(c) and c not in "'’")
            plain = re.sub(r"\b(ss|usj|pju|pj|u|bk|pjs|puj|tpp|bdr|ks|psn)(?=\d)", r"\1 ", plain)
            plain = re.sub(r"\bbkt\b", "bukit", plain)
            plain = re.sub(r"\bsg\b", "sungai", plain)
            word = street.search(plain)
            keys = set()
            if word:
                keys.add(bucket(word[1]))
            if postcode:
                keys.add(bucket(postcode))
            if not keys:
                continue
            building = category in {"shopping_mall", "condominium", "apartment", "campus_building"}
            row = f"{lat}\t{lon}\t{name}\t{address}\t{postcode}\t{town}\t{int(building)}\n".encode()
            if row == previous:
                continue
            previous = row
            records += 1
            for key in keys:
                buckets[key].append(row)
    destination.mkdir(parents=True, exist_ok=True)
    sizes = []
    for key in range(384):
        compressed = gzip.compress(b"".join(buckets[key]), compresslevel=6, mtime=0)
        (destination / f"address-{key}.gz").write_bytes(compressed)
        sizes.append(len(compressed))
    print(records, "places with address data,", sum(sizes), "bytes, largest file", max(sizes))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("parquet")
    parser.add_argument("--out", type=pathlib.Path, required=True)
    args = parser.parse_args()
    build(args.parquet, args.out)
