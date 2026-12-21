// All coordinates are in the sampled camera image, including its centre crop.
type Sample = { x: number; y: number }
type Line = { slope: number; offset: number; top: number; bottom: number; support: number }
export type Markings = {
  width: number
  height: number
  lines: Line[]
  centerLane: number
  horizon: number
}

export function xAt(line: Line, y: number) {
  return line.offset + line.slope * y
}

// Find narrow white or yellow stripes with darker pavement on both sides.
// Ignore very busy scanlines (e.g. grilles, fences and text).
function stripes(data: Uint8ClampedArray, y: number, width: number) {
  const hits: Sample[] = []
  const start = y * width * 4
  function light(x: number) {
    const i = start + x * 4
    return (data[i] + 2 * data[i + 1] + data[i + 2]) / 4
  }
  for (let x = 4; x < width - 4; x++) {
    const base = Math.min(light(x - 2), light(x - 4))
    if (light(x) < Math.max(105, base + 36)) continue
    const left = x
    let peak = x
    while (x < width - 2 && light(x) > base + 20) {
      if (light(x) > light(peak)) peak = x
      x++
    }
    if (x - left > width * 0.07 || light(peak) < light(x + 1) + 32) continue
    const i = start + peak * 4
    const [red, green, blue] = [data[i], data[i + 1], data[i + 2]]
    if (Math.abs(red - green) > 60 || blue > green + 48 || green < 96) continue
    hits.push({ x: (x + left - 1) / 2, y })
    if (hits.length > 8) return []
  }
  return hits
}

// Fit a line to inliers from separate rows. A pair of bright spots alone
// cannot establish a lane edge, and a gap between dashes is acceptable.
function fit(rows: Sample[][], slope: number, offset: number, height: number, minY = 0): Line | undefined {
  let count = 0, sumX = 0, sumY = 0, sumXY = 0, sumYY = 0
  let top = height, bottom = 0
  const tolerance = 1.9 + Math.abs(slope) * 0.45
  for (const row of rows) {
    for (const { x, y } of row) {
      if (y < minY || Math.abs(x - (slope * y + offset)) > tolerance) continue
      top = Math.min(top, y)
      bottom = y
      count++
      sumX += x
      sumY += y
      sumYY += y * y
      sumXY += x * y
      break
    }
  }
  if (count < 6 || bottom - top < Math.min(height * 0.08, 18)) return
  const gradient = (count * sumXY - sumX * sumY) / (count * sumYY - sumY * sumY)
  return { slope: gradient, offset: (sumX - gradient * sumY) / count, top, bottom, support: count }
}

function candidates(rows: Sample[][], width: number, height: number) {
  const lines: Line[] = []
  for (let i = 0; i < rows.length; i += 2) {
    for (let j = i + 6; j < rows.length; j += 3) {
      for (const a of rows[i]) for (const b of rows[j]) {
        const slope = (b.x - a.x) / (b.y - a.y)
        if (Math.abs(slope) < 0.35 || Math.abs(slope) > 8) continue
        const offset = a.x - slope * a.y
        const intercept = (width / 2 - offset) / slope
        if (intercept < height * 0.18 || intercept > height * 0.67) continue
        const line = fit(rows, slope, offset, height)
        if (!line) continue
        const same = lines.findIndex(other => Math.abs(line.slope - other.slope) < 0.35 &&
          Math.abs(xAt(other, line.top) - xAt(line, line.top)) < 8)
        if (same < 0) lines.push(line)
        else if (lines[same].support < line.support) lines[same] = line
        if (lines.length > 60) return []
      }
    }
  }
  return lines
}

export function detectMarkings({ data, width, height }: ImageData, allLanes: boolean): Markings | undefined {
  const rows: Sample[][] = []
  // On a tall screen the outer stripes leave the frame much sooner.
  const stride = Math.max(2, Math.round(Math.min(height, width) / 140))
  for (let y = Math.round(height * 0.4); y < height * 0.91; y += stride) {
    rows.push(stripes(data, y, width))
  }
  // First establish the two best supported edges around the camera. Signs,
  // barriers and marks in the sky must not contribute to the road layout.
  const edges = candidates(rows, width, height)
    .filter(line => line.support * stride >= (line.bottom - line.top) * 0.26)
    .sort((a, b) => b.support - a.support)
  const first = edges.find(line => line.slope < 0 && line.slope > -2.9)
  const second = edges.find(line => line.slope > 0 && line.slope < 2.9)
  if (!first || !second) return
  const minY = (first.offset - second.offset) / (second.slope - first.slope)
  const left = fit(rows, first.slope, first.offset, height, minY)
  const right = fit(rows, second.slope, second.offset, height, minY)
  if (!left || !right || Math.min(left.bottom, right.bottom) < minY + Math.min(height, width) * 0.12) return
  const spread = right.slope - left.slope
  const horizon = (left.offset - right.offset) / spread
  const vanishingX = xAt(left, horizon)
  // Lane width / mount height determines the separation of the two slopes.
  // Reject implausible mounts, crossing lines and unrelated parallel roads.
  if (spread < 1.55 || spread > 4.1 || horizon < height * 0.25 || horizon > height * 0.61 ||
      Math.abs(vanishingX - width / 2) > width * 0.15) return
  const lines = [left, right]
  if (!allLanes) return { width, height, lines, centerLane: 0, horizon }
  for (const edge of edges) {
    if (Math.abs(xAt(edge, horizon) - vanishingX) > width * 0.05) continue
    if (lines.some(line => Math.abs(line.slope - edge.slope) < spread * 0.18)) continue
    const refined = fit(rows, edge.slope, edge.offset, height, horizon)
    if (refined && refined.support * stride >= (refined.bottom - refined.top) * 0.32) lines.push(refined)
  }
  lines.sort((a, b) => a.slope - b.slope)
  const centerLane = lines.indexOf(left)
  for (const [i, line] of lines.entries()) {
    if (i === 0) continue
    const previous = lines[i - 1]
    const ratio = (line.slope - previous.slope) / spread
    const overlap = Math.min(line.bottom, previous.bottom) - Math.max(line.top, previous.top)
    if (ratio < 0.72 || ratio > 1.28 || overlap < Math.min(height * 0.07, 18)) return
  }
  return { width, height, lines, centerLane, horizon }
}

// Require agreement across successive camera frames. Drop the estimate
// immediately on a missed detection, rotation or sudden change of geometry.
export function stabilize(previous: Markings | undefined, next: Markings) {
  if (!previous || previous.width !== next.width || previous.height !== next.height ||
      previous.centerLane !== next.centerLane || previous.lines.length !== next.lines.length) return
  const lines: Line[] = []
  for (const [i, line] of next.lines.entries()) {
    const old = previous.lines[i]
    if ([line.top, line.bottom].some(y => Math.abs(xAt(old, y) - xAt(line, y)) > next.width * 0.04)) return
    lines.push({
      ...line,
      top: old.top * 0.65 + line.top * 0.35,
      bottom: old.bottom * 0.65 + line.bottom * 0.35,
      slope: old.slope * 0.45 + line.slope * 0.55,
      offset: old.offset * 0.45 + line.offset * 0.55,
    })
  }
  return { ...next, lines }
}
