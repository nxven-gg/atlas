import { ChevronRight, Star, MapPin, X, Plus } from 'lucide-react'
import type { Place } from '../types'
import type { Screen } from './Panel'
import type { Settings } from '../storage'
import { shortcuts } from './Home'

export function same(a: Place, b: Place) {
  return a.lat === b.lat && a.lon === b.lon
}

export function SavedButton({
  place,
  saved,
  update,
}: {
  place: Place
  saved: Place[]
  update: (change: Partial<Settings>) => void
}) {
  const active = saved.some((p) => same(p, place))
  return (
    <button
      className="bare favorite"
      aria-pressed={active}
      aria-label={(active ? 'Unsave ' : 'Save ') + place.name}
      onClick={() => update({ saved: active ? saved.filter((p) => !same(p, place)) : [place, ...saved] })}
    >
      <Star size={21} fill={active ? 'currentColor' : 'none'} />
    </button>
  )
}

export function Saved({
  settings,
  update,
  open,
  plan,
}: {
  settings: Settings
  update: (change: Partial<Settings>) => void
  open: (name: Screen) => void
  plan: (place?: Place) => void
}) {
  return (
    <>
      {shortcuts.map(({ key, icon: Icon, panel, name }) => {
        const place = settings[key]
        return (
          <div key={key} className="place-result">
            <button className="row" onClick={() => (place ? plan(place) : open(panel))}>
              <Icon />
              <span>
                {name}
                <small>{place?.name || panel}</small>
              </span>
              {!place && <ChevronRight />}
            </button>
            {place && (
              <button
                className="bare"
                aria-label={'Clear ' + name}
                onClick={() => update({ [key]: undefined })}
              >
                <X size={18} />
              </button>
            )}
          </div>
        )
      })}
      <h3>Favourites</h3>
      {settings.saved.map((place, i) => (
        <div key={i} className="place-result">
          <button className="row" onClick={() => plan(place)}>
            <MapPin />
            <span>
              {place.name}
              <small>{place.detail}</small>
            </span>
          </button>
          <SavedButton place={place} saved={settings.saved} update={update} />
        </div>
      ))}
      <button className="row link" onClick={() => plan()}>
        <Plus />
        <span>
          Find a place<small>Tap the star beside a result to save it.</small>
        </span>
      </button>
    </>
  )
}
