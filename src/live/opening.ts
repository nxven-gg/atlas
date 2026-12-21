// Search only the side selected by the route. A continuous band of pavement
// can suggest where a side road opens, but cannot identify a lane or exit.
export function openingHeight({ width, height, data }: ImageData, side: 'left' | 'right') {
  const sign = side === 'right' ? 1 : -1
  const row = (fraction: number) => {
    const y = Math.round(height * fraction)
    let light = 0, count = 0
    let reachesSide = false
    for (let patch = 0; patch < 8; patch++) {
      const x = Math.round(width * (0.5 + sign * patch * 0.058))
      let sum = 0, samples = 0
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -4; dx <= 4; dx++) {
          const i = ((y + dy) * width + x + dx) * 4
          const r = data[i], g = data[i + 1], b = data[i + 2]
          const value = (r + 2 * g + b) / 4
          // Exclude glare, vegetation, lamps and very dark background.
          if (value < 24 || value > 218 || Math.max(r, g, b) - Math.min(r, g, b) > 16 + value * 0.22) continue
          sum += value
          samples++
        }
      }
      if (samples < 31) continue
      light += sum / samples
      count++
      if (patch === 7) reachesSide = true
    }
    return { wide: reachesSide && count >= 7, light: light / Math.max(1, count) }
  }

  // Require both a far boundary and depth. A thin stripe across the frame
  // (a stop line or a speed bump) is insufficient.
  let above = row(0.52)
  let current = row(0.53)
  for (let i = 54; i <= 62; i++) {
    const below = row(i / 100)
    const edge = !above.wide || Math.abs(current.light - above.light) > Math.max(14, current.light * 0.24)
    if (edge && current.wide && below.wide &&
        Math.abs(current.light - below.light) < current.light * 0.38 &&
        row((i + 1) / 100).wide) return i / 100
    above = current
    current = below
  }
}
