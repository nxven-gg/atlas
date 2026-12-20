"""Download a real KL road pack, reopen offline and test cached highway services."""
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
from junctions import fixture


def check(page, url):
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.set_default_timeout(30000)
    button = lambda name: page.get_by_role('button', name=name, exact=True)
    def shot(name):
        if len(sys.argv) > 2:
            page.wait_for_timeout(700)
            page.screenshot(path=Path(sys.argv[2]) / ('junction-' + name + '.png'))
    page.route('https://tiles.openfreemap.org/**', lambda r: r.abort())
    page.goto(url)
    page.wait_for_function('navigator.serviceWorker.controller != null', timeout=90000)
    button('Settings').click()
    button('Offline maps').click()
    page.get_by_label('Find map area').fill('Kuala Lumpur')
    area = page.locator('dialog button.row').filter(has_text='Kuala Lumpur').first
    expect(area).to_be_visible()
    shot('download')
    area.click()
    expect(area).to_contain_text('Downloaded', timeout=90000)
    button('Close').click()
    # Build a short route through a real petrol station in the saved area.
    lon, lat, _, name = page.evaluate("""async () => {
        const list = await (await fetch('./roads-261219/services.json')).json()
        return list.find(([x,y,type,name]) => type === 'Petrol' && name &&
            Math.abs(x-101.7)<0.035 && Math.abs(y-3.15)<0.035)
    }""")
    route = fixture(260, 'right')
    for point in route['points']:
        point['lat'] += lat - 3.15 - 0.001
        point['lon'] += lon - 101.7
    route['origin'].update(route['points'][0])
    route['destination'].update(route['points'][-1])
    page.context.set_geolocation(dict(latitude=route['origin']['lat'], longitude=lon, accuracy=4))
    page.evaluate("""route => new Promise((resolve, reject) => {
        const req = indexedDB.open('atlas-preferences')
        req.onsuccess = () => {
          const tx = req.result.transaction('app', 'readwrite')
          const id = 'drive-v1:services'
          tx.objectStore('app').put({id, route, saved:Date.now()}, id)
          tx.oncomplete = () => resolve()
          tx.onabort = () => reject(tx.error)
        }
    })""", route)
    page.reload()
    expect(page.locator('.home-map .map-failed')).to_have_text('Offline map', timeout=25000)
    page.context.set_offline(True)
    page.reload()
    expect(page.locator('.home-map .map-failed')).to_have_text('Offline map', timeout=20000)
    shot('offline')
    button('Saved').click()
    page.locator('.place-result .row').filter(has_text='From Start').click()
    button('Start GPS').click()
    expect(page.locator('.mini .map-failed')).to_have_text('Offline map', timeout=20000)
    expect(page.locator('.mapped-fork')).to_be_visible()
    shot('offline-drive')
    page.locator('.instruction').click()
    button('Highway services').click()
    button('Petrol').click()
    add = button('Add ' + name + ' as stop').first
    expect(add).to_be_visible()
    shot('services')
    add.click()
    expect(page.locator('.stop-row')).to_contain_text(name)
    button('Close').click()
    button('Settings').click()
    button('Offline maps').click()
    area.click()
    expect(area).to_contain_text('Tap again')
    area.click()
    expect(area).not_to_contain_text('Downloaded')
    expect(page.locator('.mini .map-failed')).to_have_text('Route only', timeout=15000)
    assert not errors, errors
    print('KL road pack, failed basemap, offline reload, junction, services, add stop and removal passed.')


if __name__ == '__main__':
    with sync_playwright() as pw:
        browser = pw.chromium.launch(args=['--enable-unsafe-swiftshader'])
        check(browser.new_page(viewport=dict(width=390, height=844), permissions=['geolocation'],
                               geolocation=dict(latitude=3.15, longitude=101.7, accuracy=4)), sys.argv[1])
        browser.close()
