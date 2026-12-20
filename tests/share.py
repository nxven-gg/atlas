"""Two isolated phones share a synthetic trip through ATLAS's configured drive relay."""
import sys
import base64
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
from junctions import fixture


def button(page, label):
    return page.get_by_role('button', name=label, exact=True)


def shot(page, name):
    if len(sys.argv) > 2 and not sys.argv[2].startswith('--'):
        page.wait_for_timeout(480)
        page.screenshot(path=Path(sys.argv[2]) / ('junction-' + name + '.png'))


def gps(meters):
    return dict(latitude=3.15 + meters/111195, longitude=101.7, accuracy=4)


def test(browser, url):
    errors = []
    def phone(at):
        page = browser.new_page(viewport=dict(width=390, height=844), geolocation=gps(at),
                                permissions=['geolocation'])
        page.set_default_timeout(20000)
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.route('https://tiles.openfreemap.org/**', lambda r: r.fulfill(json={
            'version': 8, 'sources': {}, 'layers': [{'id': 'background', 'type': 'background'}]}))
        page.route('**/route', lambda r: (errors.append('Unexpected route calculation'), r.abort()))
        page.add_init_script("""{
          const watch = navigator.geolocation.watchPosition.bind(navigator.geolocation)
          const clear = navigator.geolocation.clearWatch.bind(navigator.geolocation)
          const timers = new Map()
          navigator.geolocation.watchPosition = (ok, fail, opts) => {
            let point
            const emit = () => { if (point) ok({timestamp: Date.now(), coords: point.coords}) }
            const key = watch(p => { point = p; emit() }, fail, opts)
            timers.set(key, setInterval(emit, 1400))
            return key
          }
          navigator.geolocation.clearWatch = key => { clearInterval(timers.get(key)); clear(key) }
        }""")
        page.goto(url)
        expect(button(page, 'Share your drive')).to_be_visible()
        return page

    host, guest = phone(0), phone(36)
    route = fixture(1250, 'left')
    route['destination']['name'] = 'Shared test exit'
    host.evaluate("""route => new Promise((resolve, reject) => {
        const request = indexedDB.open('atlas-preferences')
        request.onsuccess = () => {
          const tx = request.result.transaction('app', 'readwrite')
          const id = 'drive-v1:qrtest'
          tx.objectStore('app').put({id, route, saved: Date.now()}, id)
          tx.oncomplete = () => resolve()
          tx.onabort = () => reject(tx.error)
        }
    })""", route)
    shot(host, 'share-home')
    button(host, 'Share your drive').click()
    button(host, 'Show QR').click()
    saved = host.locator('.share-panel .row').filter(has_text='Shared test exit')
    expect(saved).to_be_visible()
    shot(host, 'share-choose')
    saved.click()
    expect(host.locator('.share-status')).to_contain_text('Connected', timeout=50000)
    shot(host, 'share-qr')
    image = host.locator('.drive-qr > svg').screenshot()
    camera = '--camera' in sys.argv
    if camera:
        guest.evaluate("""async data => {
          const canvas = document.createElement('canvas')
          const image = new Image()
          image.src = 'data:image/png;base64,' + data
          await image.decode()
          canvas.width = 640
          canvas.height = 480
          const ctx = canvas.getContext('2d')
          ctx.fillStyle = 'white'
          ctx.fillRect(0, 0, 640, 480)
          ctx.drawImage(image, 140, 60, 360, 360)
          navigator.mediaDevices.getUserMedia = async () => {
            const stream = canvas.captureStream(4)
            window.testCamera = stream.getVideoTracks()[0]
            const loop = setInterval(() => {
              ctx.drawImage(image, 140, 60, 360, 360)
              if (testCamera.readyState === 'ended') clearInterval(loop)
            }, 250)
            return stream
          }
        }""", base64.b64encode(image).decode())
    button(guest, 'Share your drive').click()
    button(guest, 'Scan QR').click()
    shot(guest, 'share-scan')
    if not camera:
        guest.get_by_label('Choose QR image').set_input_files(
            dict(name='test.png', mimeType='image/png', buffer=image))
    expect(guest.locator('.route-sheet')).to_contain_text('Shared test exit', timeout=66000)
    if camera:
        assert guest.evaluate("testCamera.readyState === 'ended'")
    for width, height in [(320,640), (812,375), (390,844)]:
        guest.set_viewport_size(dict(width=width, height=height))
        assert guest.locator('.route-sheet').evaluate('e => e.scrollWidth <= e.clientWidth+1')
    shot(guest, 'share-preview')
    button(host, 'View route').click()
    host.context.set_geolocation(gps(0))
    button(host, 'Start & share').click()
    expect(host.locator('.drive-peers')).to_contain_text('Waiting for cars')
    guest.context.set_geolocation(gps(36))
    button(guest, 'Start & share').click()
    expect(host.locator('.drive-peers')).to_contain_text('ahead', timeout=15000)
    expect(guest.locator('.drive-peers')).to_contain_text('behind', timeout=15000)
    expect(host.locator('.mini .peer-marker')).to_be_visible()
    expect(guest.locator('.mini .peer-marker')).to_be_visible()
    expect(guest.locator('.cue-head')).to_contain_text('Exit left')
    shot(host, 'ahead')
    shot(guest, 'behind')
    button(guest, 'Expand map').click()
    expect(guest.locator('.map-full .peer-marker')).to_be_visible()
    shot(guest, 'group-map')
    host.context.set_geolocation(gps(74))
    expect(guest.locator('.drive-peers')).to_contain_text('ahead', timeout=14000)
    expect(host.locator('.drive-peers')).to_contain_text('behind')
    button(host, 'Shared drive details').click()
    button(host, 'Stop sharing').click()
    expect(guest.locator('.peer-marker')).to_have_count(0, timeout=12000)
    expect(guest.locator('.drive-peers')).to_have_count(0, timeout=12000)
    expect(button(guest, 'Stop navigation')).to_be_visible()
    assert not errors, errors
    print('QR transfer, unchanged route, reciprocal GPS, overtaking, full and mini maps and stop sharing passed.')


if __name__ == '__main__':
    with sync_playwright() as pw:
        browser = pw.chromium.launch(args=['--enable-unsafe-swiftshader'])
        test(browser, sys.argv[1])
        browser.close()
