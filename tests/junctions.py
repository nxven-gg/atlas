"""Exercise a stop line and signed motorway splits using local route fixtures."""
import base64
import math
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright, expect


def fixture(at, side):
    def point(x, y):
        return dict(lon=101.7 + x/111025, lat=3.15 + y/111195)

    def street(*pairs):
        return dict(points=[point(*p) for p in pairs])

    turn = at == 24
    dx = -100 if side == 'left' else 100
    dy = 0 if turn else 300
    points = [point(0, 0), point(0, at), point(dx, at + dy)]
    total = at + math.hypot(dx, dy)
    roads = [street((0, at), (0, at+500))]
    if at == 1250:
        # Two decks passing between the chase camera and the vehicle.
        roads.extend([dict(street((-120, 12), (120, 12)), bridge=True),
                      dict(street((-8, -140), (8, 140)), bridge=True)])
    if turn:
        roads += [street((-180, 16), (0, 16), (140, 16)), street((-180, 24), (0, 24)),
                  street((-15, -30), (-15, 0), (-16, 7), (-21, 12), (-29, 16)),
                  street((-12, -20), (-12, 60)), street((28, 16), (40, 60))]
    maneuver = dict(at=at, event='right' if turn else 'exit-highway', side=side,
                    instruction='Turn right.' if turn else 'Take exit 508 on the ' + side + '.')
    if not turn:
        maneuver.update(exit='508', road='Shah Alam')
    return dict(points=points, roads=roads, distances=[0, at, total], meters=total, seconds=90,
                origin=dict(name='Start', **points[0]), destination=dict(name='Finish', **points[-1]),
                segments=[dict(start=0, end=total, speedLimit=80)] if at == 1250 else [],
                signals=[16] if turn else [], maneuvers=[maneuver,
                    dict(at=total, event='arrived', instruction='Arrived.')])


def check(page, url, at, side):
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.set_default_timeout(12000)
    page.route('https://tiles.openfreemap.org/**', lambda r: r.fulfill(json={
        'version': 8, 'sources': {}, 'layers': [{'id': 'background', 'type': 'background'}]}))
    page.add_init_script("""{
      const speed = """ + ('0' if at == 24 else '28') + """
      const watch = navigator.geolocation.watchPosition.bind(navigator.geolocation)
      navigator.geolocation.watchPosition = (ok, fail, options) => {
        const base = Date.now()
        window.driveFix = (meters, seconds, speed) => {
          Date.now = () => base + seconds * 1000
          ok({timestamp: Date.now(), coords: {latitude: 3.15 + meters/111195, longitude: 101.7,
                                             accuracy: 4, heading: 0, speed}})
        }
        return watch(pos => ok({
          timestamp: pos.timestamp,
          coords: {latitude: pos.coords.latitude, longitude: pos.coords.longitude,
                   accuracy: pos.coords.accuracy, heading: 0, speed}
        }), fail, options)
      }
    }""")
    page.goto(url)
    button = lambda name: page.get_by_role('button', name=name, exact=True)
    expect(button('Saved')).to_be_visible()
    page.evaluate("""route => new Promise((resolve, reject) => {
      const req = indexedDB.open('atlas-preferences')
      req.onsuccess = () => {
        const tx = req.result.transaction('app', 'readwrite')
        const id = 'drive-v1:junction'
        tx.objectStore('app').put({id, route, saved:Date.now()}, id)
        tx.objectStore('app').put({night:true, autoLight:false, muted:true, appearanceVersion:2}, 'settings')
        tx.oncomplete = () => resolve()
        tx.onabort = () => reject(tx.error)
      }
    })""", fixture(at, side))
    page.reload()
    button('Saved').click()
    page.locator('.place-result .row').filter(has_text='From Start').click()
    button('Start GPS').click()
    expect(page.locator('.badge.live')).to_be_visible()
    expect(page.locator('.driving-scene')).to_be_visible()
    if at == 24:
        expect(page.locator('.numbers')).to_have_text('24 m')
        expect(page.locator('.then-step')).to_contain_text('16 m')
        expect(page.locator('.split-diagram')).to_have_count(0)
    else:
        expect(page.locator('.speed b')).to_have_text('101')
        expect(page.locator('.split-diagram')).to_be_visible()
        expect(page.locator('.cue-head')).to_contain_text('Exit ' + side)
        expect(page.locator('.instruction-text')).to_contain_text('Exit 508')
        if at <= 800:
            expect(page.locator('.mapped-fork')).to_be_visible()
            assert len(page.locator('.mapped-fork path').first.get_attribute('d')) > 100
            selected = page.locator('.mapped-fork polyline').last.get_attribute('points')
            assert (float(selected.split()[-1].split(',')[0]) < 0) == (side == 'left')
        else:
            mirrored = page.locator('.split-diagram g').get_attribute('transform')
            assert bool(mirrored) == (side == 'left')
    if at == 1250:
        expect(page.locator('.speed.excessive')).to_contain_text('Over limit')
        # Check the actual rendered vehicle and blue ribbon under the deck.
        page.wait_for_timeout(1400)
        encoded = base64.b64encode(page.screenshot()).decode()
        counts = page.evaluate("""async data => {
          const img = new Image()
          img.src = 'data:image/png;base64,' + data
          await img.decode()
          const canvas = document.createElement('canvas')
          canvas.width = img.width
          canvas.height = img.height
          const ctx = canvas.getContext('2d')
          ctx.drawImage(img, 0, 0)
          const pixels = ctx.getImageData(163, 340, 64, 185).data
          let car = 0, route = 0
          for (let i = 0; i < pixels.length; i += 4) {
            const [r, g, b] = pixels.subarray(i, i+3)
            if (r > 160 && g > 80 && b < 100) car++
            if (b > 190 && r < 85 && g > 70) route++
          }
          return [car, route]
        }""", encoded)
        assert counts[0] > 160 and counts[1] > 1000, counts
    if len(sys.argv) > 2:
        page.wait_for_timeout(1300)
        page.screenshot(path=Path(sys.argv[2]) / f'junction-{at}.png')
    for width, height in [(320, 650), (390, 844), (812, 375)]:
        page.set_viewport_size(dict(width=width, height=height))
        assert page.locator('.instruction').evaluate('e => e.scrollWidth <= e.clientWidth + 1')
    if at == 1250:
        page.set_viewport_size(dict(width=390, height=844))
        page.evaluate("""() => {
          for (let t = 0; t <= 70; t += 10) driveFix(100 + t*2, 10+t, 2)
        }""")
        expect(page.locator('.speed.excessive')).to_have_count(0)
        expect(page.locator('.slow-traffic')).to_contain_text('Slow traffic · 1m 10s')
        expect(page.locator('.slow-traffic')).to_contain_text('~1m 2s lost')
        for width, height in [(320, 650), (812, 375), (390, 844)]:
            page.set_viewport_size(dict(width=width, height=height))
            assert page.locator('.slow-traffic').evaluate("""e => {
              const rect = e.getBoundingClientRect()
              return rect.right <= innerWidth && rect.bottom < innerHeight && e.scrollWidth <= e.clientWidth+1
            }""")
        if len(sys.argv) > 2:
            page.wait_for_timeout(1200)
            page.screenshot(path=Path(sys.argv[2]) / 'junction-queue.png')
        page.context.set_offline(True)
        expect(page.locator('.mini .sketch')).to_be_visible()
        # A vertical SVG line has zero bounding-box width. Check path length.
        trace = page.locator('.mini .sketch polyline[stroke="#ff532c"]')
        assert abs(trace.evaluate("el => el.getTotalLength()") - 140) < 0.1
        page.context.set_offline(False)
        page.evaluate("driveFix(350, 90, 15)")
        page.evaluate("driveFix(500, 100, 15)")
        expect(page.locator('.slow-traffic')).to_have_count(0)
        page.locator('.instruction').click()
        expect(page.get_by_text('Slowdowns · ~1m 2s lost this trip')).to_be_visible()
    assert not errors, errors
    page.close()


if __name__ == '__main__':
    with sync_playwright() as pw:
        browser = pw.chromium.launch(args=['--enable-unsafe-swiftshader'])
        for meters, side in [(24, 'right'), (1250, 'left'), (260, 'right'), (105, 'left')]:
            page = browser.new_page(viewport=dict(width=390, height=844),
                                    geolocation=dict(latitude=3.15, longitude=101.7, accuracy=4),
                                    permissions=['geolocation'])
            check(page, sys.argv[1], meters, side)
        browser.close()
        print('Bridges, GPS slowdown, stop line, highway split previews and mobile layouts passed.')
