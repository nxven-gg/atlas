import type { Maneuver } from '../types'

export function splitPreview(step: Maneuver, remaining: number) {
  if (!step.side || step.roundabout || remaining < 0) return
  const exit = step.event === 'exit-highway'
  const ramp = step.event === 'enter-highway'
  const keep = step.event.startsWith('keep-') && (step.fork || step.exit)
  if (!(exit || ramp || keep)) return
  if (remaining > (exit || step.exit ? 1500 : 800)) return
  const action = exit ? 'Exit' : ramp ? 'Ramp' : 'Keep'
  return { side: step.side, label: action + ' ' + step.side }
}
