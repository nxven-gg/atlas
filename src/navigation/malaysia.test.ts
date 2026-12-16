import { describe, expect, it } from 'vitest'
import { inMalaysia, malaysiaBounds, malaysiaGeoJSON } from './malaysia'

describe('Malaysia service area', () => {
  it.each([
    ['Kuala Lumpur', 3.1579, 101.7117],
    ['Johor Bahru', 1.4637, 103.7641],
    ['George Town', 5.415, 100.3354],
    ['Penang Bridge', 5.354, 100.355],
    ['Langkawi', 6.316, 99.85],
    ['Tioman', 2.819, 104.16],
    ['Labuan', 5.276, 115.245],
    ['Kuching', 1.55, 110.35],
    ['Miri', 4.399, 113.99],
    ['Limbang', 4.751, 115.007],
    ['Kota Kinabalu', 5.98, 116.074],
    ['Tawau', 4.245, 117.89],
    ['Padang Besar MY', 6.663, 100.32],
    ['Rantau Panjang', 6.022, 101.977],
  ] as const)('includes %s', (_, lat, lon) => {
    expect(inMalaysia({ lat, lon })).toBe(true)
  })

  it.each([
    ['Singapore', 1.29, 103.85],
    ['Woodlands', 1.438, 103.786],
    ['Bandar Seri Begawan', 4.89, 114.94],
    ['Bangar, Brunei', 4.71, 115.073],
    ['Batam, Indonesia', 1.136, 104.03],
    ['Nunukan, Indonesia', 4.14, 117.66],
    ['Hat Yai, Thailand', 7.006, 100.47],
    ['Padang Besar TH', 6.685, 100.325],
    ['Su-ngai Kolok, Thailand', 6.025, 101.962],
    ['South China Sea between the regions', 4, 107],
    ['Invalid latitude', NaN, 103.8],
    ['Invalid longitude', 4, Infinity],
  ] as const)('excludes %s', (_, lat, lon) => {
    expect(inMalaysia({ lat, lon })).toBe(false)
  })

  it('contains all ring vertices in the map bounds and includes the boundary itself', () => {
    const [west, south, east, north] = malaysiaBounds
    for (const polygon of malaysiaGeoJSON.coordinates) {
      for (const ring of polygon) {
        expect(ring[0]).toEqual(ring.at(-1))
        expect(ring.every(([lon, lat]) => lon >= west && lon <= east && lat >= south && lat <= north)).toBe(
          true,
        )
        expect(ring.every(([lon, lat]) => inMalaysia({ lon, lat }))).toBe(true)
      }
    }
  })
})
