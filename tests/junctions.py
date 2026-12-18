"""Exercise a stop line and signed motorway splits using local route fixtures."""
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
      navigator.geolocation.watchPosition = (ok, fail, options) => watch(pos => ok({
        timestamp: pos.timestamp,
        coords: {latitude: pos.coords.latitude, longitude: pos.coords.longitude,
                 accuracy: pos.coords.accuracy, heading: 0, speed}
      }), fail, options)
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
        mirrored = page.locator('.split-diagram g').get_attribute('transform')
        assert bool(mirrored) == (side == 'left')
    if len(sys.argv) > 2:
        page.wait_for_timeout(1300)
        page.screenshot(path=Path(sys.argv[2]) / f'junction-{at}.png')
    for width, height in [(320, 650), (390, 844), (812, 375)]:
        page.set_viewport_size(dict(width=width, height=height))
        assert page.locator('.instruction').evaluate('e => e.scrollWidth <= e.clientWidth + 1')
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
        print('Stop line, distance, highway split previews and mobile layouts passed.')
