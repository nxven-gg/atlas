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
    button("Plan a drive").click()
    page.get_by_label("To", exact=True).fill("Sample Test")
    external = page.get_by_role("link",name="Search Google Maps")
    expect(external).to_have_attribute('href','https://www.google.com/maps/search/?api=1&query=Sample+Test+Malaysia')
    page.get_by_label("To", exact=True).press("Enter")
    page.locator(".results .row").filter(has_text="09:00").first.click()
    expect(page.locator(".selected-hours")).to_contain_text("09:00-18:00")
    expect(page.get_by_role('link',name='Photos & hours on Google Maps')).to_be_visible()
    expect(page.locator('script[src*="maps.googleapis.com"]')).to_have_count(0)
    button("Close").click()
    button("Settings").click()
    key = page.get_by_label("Google Places API key")
    key.fill("local-fixture")
    def choose_file(content):
        with page.expect_file_chooser() as chooser:
            button("Import JSON").click()
        chooser.value.set_files(dict(name="atlas-google.json",mimeType="application/json",buffer=content))
    choose_file(b'{"googleApiKey":""}')
    expect(page.get_by_text("Choose atlas-google.json",exact=False)).to_be_visible()
    expect(key).to_have_value("local-fixture")
    choose_file(b'{"googleApiKey":"test-browser-key-for-fixture"}')
    expect(key).to_have_value("test-browser-key-for-fixture")
    expect(page.get_by_text("Key imported on this device.",exact=False)).to_be_visible()
    expect(page.locator('script[src*="maps.googleapis.com"]')).to_have_count(0)
    page.reload()
    explicit.clear()
    button("Settings").click()
    expect(key).to_have_value("test-browser-key-for-fixture")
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
    page.evaluate("window.gm_authFailure()")
    expect(page.get_by_text("Google Maps rejected the key.",exact=False)).to_be_visible()
    page.get_by_role('button',name='Use this place').click()
    expect(page.get_by_label("To",exact=True)).to_have_value('Sample Test')
    # A real street address can be found without a geocoder match or a Google request.
    page.goto(url + '?directions')
    destination = page.get_by_label('To', exact=True)
    destination.fill('168 Jln Bukit Bintang 55100')
    expect(page.locator('.results .row').first).to_contain_text('Pavilion Kuala Lumpur')
    expect(page.locator('.results .row').first).to_contain_text('168 Jalan Bukit Bintang')
    expect(page.locator('.results .row').first).to_contain_text('55100')
    destination.fill('2 Jalan USJ4/1N 47600')
    expect(page.locator('.results .row').first).to_contain_text('2 Jalan USJ 4/1N')
    page.locator('.results .row').first.click()
    expect(page.locator('.chosen-stop')).to_contain_text('47600')
    # Home clipboard shortcut, Android share fields and a missing short-link resolver.
    page.goto(url)
    page.evaluate("""Object.defineProperty(navigator, 'clipboard', {configurable:true,
      value:{readText:async ()=>'https://www.google.com/maps/place/Suria+KLCC/data=!3d3.1579!4d101.7117'}})""")
    button('Paste destination from Google Maps').click()
    expect(page.get_by_label('To', exact=True)).to_have_value('Suria KLCC')
    expect(page.locator('.chosen-stop')).to_contain_text('3.15790, 101.71170')
    page.goto(url + '?share_title=Sample+Test&share_text=Sample+Test%0Ahttps%3A%2F%2Fmaps.app.goo.gl%2Fabc')
    expect(page.get_by_label('To', exact=True)).to_have_value('Sample Test')
    expect(page.locator('.results .row').first).to_be_visible()
    assert page.url == url
    page.goto(url + '?share_title=Google+Maps&share_url=https%3A%2F%2Fmaps.app.goo.gl%2Fabc')
    expect(page.locator('.warning')).to_contain_text('address')
    expect(page.get_by_label('To', exact=True)).to_have_value('')
    expect(button('Paste from Google Maps')).to_be_visible()
    page.goto(url + '?share_text=geo%3A3.1579%2C101.7117%3Fq%3DSuria%2BKLCC')
    expect(page.get_by_label('To', exact=True)).to_have_value('Suria KLCC')
    assert not errors, errors
    print('Automatic light, clock, GPS ordering, OSM hours, JSON key import and Google widget selection passed.')


if __name__ == '__main__':
    with sync_playwright() as pw:
        browser = pw.chromium.launch(args=['--enable-unsafe-swiftshader'])
        try:
            test_planner(browser.new_page(viewport={'width':390,'height':844}),sys.argv[1])
        finally:
            browser.close()
