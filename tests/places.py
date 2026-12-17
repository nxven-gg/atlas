"""Exercise the built planner with offline fixtures. No API key or paid requests."""
import sys
from datetime import datetime
from playwright.sync_api import expect, sync_playwright


def test_planner(page, url):
    errors = []
    explicit = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.set_default_timeout(9000)
    page.clock.set_fixed_time(datetime.fromisoformat("2026-06-15T04:30:00+00:00"))
    page.route("https://tiles.openfreemap.org/**", lambda r: r.fulfill(json={
        "version": 8, "sources": {}, "layers": [{"id":"background","type":"background"}]}))
    def feature(name, lon):
        return {"geometry":{"coordinates":[lon,3.15]},"properties":{"name":name,"countrycode":"MY"}}
    page.route("https://photon.komoot.io/**", lambda r: r.fulfill(json={
        "features":[feature("Sample Test",101.95),feature("Sample Test Cafe",101.71)]}))
    def nominatim(route):
        explicit.append(route.request.url)
        route.fulfill(json=[{"name":"Sample Test Corner","lat":"3.15","lon":"101.705",
                            "extratags":{"opening_hours":"Mo-Fr 09:00-18:00"}}])
    page.route("https://nominatim.openstreetmap.org/**", nominatim)
    page.route("https://maps.googleapis.com/**", lambda r: r.fulfill(content_type="application/javascript",body="""
      customElements.define('gmp-place-search',class extends HTMLElement {
        connectedCallback(){
          setTimeout(()=>{
            const b = document.createElement('button')
            b.textContent='Choose sample business'
            b.onclick=()=>{
              const e=new Event('gmp-select')
              e.place={id:'sample-id',location:{lat:()=>3.15,lng:()=>101.705}}
              this.dispatchEvent(e)
            }
            this.append(b)
            this.dispatchEvent(new Event('gmp-load'))
          },25)
        }
      })
      customElements.define('gmp-place-details',class extends HTMLElement {
        connectedCallback(){ setTimeout(()=>this.dispatchEvent(new Event('gmp-load')),10) }
      })
    """))
    page.goto(url)
    button = lambda name: page.get_by_role("button", name=name, exact=True)
    expect(page.locator('time')).to_have_text("12:30")
    expect(page.locator('.drive.day')).to_be_visible()
    page.clock.set_fixed_time(datetime.fromisoformat("2026-06-15T13:42:00+00:00"))
    page.evaluate("document.dispatchEvent(new Event('visibilitychange'))")
    expect(page.locator('time')).to_have_text("21:42")
    expect(page.locator('.drive.night')).to_be_visible()
    button("Settings").click()
    page.get_by_label("Google Places API key").fill("local-fixture")
    button("Close").click()
    button("Plan a drive").click()
    page.get_by_label("To", exact=True).fill("Sample Test")
    page.context.grant_permissions(['geolocation'])
    page.context.set_geolocation(dict(latitude=3.15,longitude=101.7,accuracy=4))
    button('Nearest to me').click()
    first = page.locator('.results .row').first
    expect(first).to_contain_text("Sample Test Cafe")
    expect(first.locator('.source-tag')).to_contain_text('1.1 km')
    assert not explicit
    button('Search places').click()
    expect(first).to_contain_text('Mo-Fr 09:00-18:00')
    assert len(explicit)==1 and 'extratags=1' in explicit[0]
    button("Google Maps").click()
    request = page.locator("gmp-place-text-search-request")
    expect(request).to_have_attribute('rank-preference','distance')
    expect(request).to_have_attribute('location-bias','25000@3.150,101.700')
    button("Choose sample business").click()
    expect(page.locator('gmp-place-details-place-request')).to_have_attribute('place','sample-id')
    expect(page.locator('gmp-place-details gmp-place-all-content')).to_have_count(1)
    page.get_by_role('button',name='Use this place').click()
    expect(page.get_by_label("To",exact=True)).to_have_value('Sample Test')
    assert not errors, errors
    print('Automatic light, clock, GPS ordering, OSM hours and Google widget selection passed.')


if __name__ == '__main__':
    with sync_playwright() as pw:
        browser = pw.chromium.launch(args=['--enable-unsafe-swiftshader'])
        try:
            test_planner(browser.new_page(viewport={'width':390,'height':844}),sys.argv[1])
        finally:
            browser.close()
