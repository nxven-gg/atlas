"""Local GPS and routing fixtures exercise the multi-leg drive lifecycle."""
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright, expect


def encode(points):
    prev = [0, 0]
    result = ''
    for pair in points:
        for i, coord in enumerate(pair):
            value = round(coord * 1e6)
            n = value - prev[i]
            prev[i] = value
            n = (n << 1) ^ (n >> 31)
            while n >= 32:
                result += chr((n & 31) + 95)
                n >>= 5
            result += chr(n + 63)
    return result


def drive(page, url):
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.set_default_timeout(12000)
    points = [(3.1500, 101.7), (3.1515, 101.7), (3.1530, 101.7)]
    sent = []
    def route(req):
        i = len(sent)
        sent.append(i)
        req.fulfill(json={'trip': {'summary': {'time': 70}, 'legs': [{
            'shape': encode(points[i:i+2]),
            'maneuvers': [
                dict(type=1, instruction='Depart.', begin_shape_index=0, end_shape_index=1, time=70),
                dict(type=5, instruction='Arrived.', begin_shape_index=1, end_shape_index=1, time=0),
            ]
        }]}})
    page.route('https://valhalla1.openstreetmap.de/route', route)
    page.route('https://tiles.openfreemap.org/**', lambda r: r.fulfill(json={
        'version': 8, 'sources': {}, 'layers': [{'id': 'background', 'type': 'background'}]}))
    page.goto(url)
    button = lambda name: page.get_by_role('button', name=name, exact=True)
    def select(label, pair):
        field = page.get_by_label(label, exact=True)
        field.fill('%f, %f' % pair)
        field.press('Enter')
        page.locator('.results .row').first.click()
    def locate(pair):
        page.context.set_geolocation(dict(latitude=pair[0], longitude=pair[1], accuracy=4))
    def shot(name):
        if len(sys.argv) > 2:
            page.wait_for_timeout(450)
            page.screenshot(path=Path(sys.argv[2]) / ('junction-' + name + '.png'))
    button('Plan a drive').click()
    select('From', points[0])
    select('To', points[2])
    button('+ Add stop').click()
    select('Stop', points[1])
    expect(page.locator('.stop-row')).to_have_count(1)
    shot('planner')
    button('Show routes & tolls').click()
    expect(page.locator('.route-heading')).to_contain_text('3 min')
    expect(page.locator('.stop-count')).to_contain_text('1 stop')
    expect(page.locator('.map-stop')).to_have_text('1')
    assert len(sent) == 2
    button('Save offline').click()
    expect(button('Saved offline')).to_be_visible()
    button('Back to map').click()
    button('Saved').click()
    page.locator('.place-result .row').filter(has_text='From 3.15').click()
    page.context.grant_permissions(['geolocation'])
    locate(points[0])
    button('Start GPS').click()
    expect(page.locator('.cue-head')).to_contain_text('On your right')
    button('Driving HUD').click()
    expect(page.locator('.dashboard .speed')).to_be_visible()
    shot('hud')
    page.set_viewport_size(dict(width=812, height=375))
    shot('wide')
    button('Show map').click()
    page.set_viewport_size(dict(width=390, height=844))
    locate(points[1])
    button('Next stop').click()
    expect(page.locator('.badge.live')).to_be_visible()
    locate(points[2])
    button('Done').click()
    button('Settings').click()
    button('Trip history').click()
    expect(page.locator('.history-row')).to_have_count(1)
    expect(page.locator('.history-row')).to_contain_text('334 m')
    button('Clear history').click()
    button('Delete all trips').click()
    expect(page.locator('.history-row')).to_have_count(0)
    assert not errors, errors
    print('Multi-stop planning, offline save/reopen, side of arrival, HUD, continuation and trip history passed.')


if __name__ == '__main__':
    with sync_playwright() as pw:
        browser = pw.chromium.launch(args=['--enable-unsafe-swiftshader'])
        drive(browser.new_page(viewport=dict(width=390, height=844)), sys.argv[1])
        browser.close()
