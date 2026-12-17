"""Run with Playwright against the built app served below a directory."""
import re
import sys
from playwright.sync_api import sync_playwright, expect


def check_drive(page, url):
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.set_default_timeout(16000)
    # Test-only recorded API shape. No external routing, map tiles or GPS needed.
    requests = []
    def respond(request):
        requests.append(request.request.url)
        if len(requests) == 2:
            request.fulfill(status=500, body='Temporary outage')
            return
        request.fulfill(json={"trip": {"summary":{"time": 120}, "legs":[{
            "shape":"gfg_Eyma_aE}CcJbAgCbAkC",
            "maneuvers":[
                dict(type=1, instruction="Depart.", begin_shape_index=0, end_shape_index=1, time=20),
                dict(type=10, instruction="Turn right.", begin_shape_index=1, end_shape_index=3, time=100),
                dict(type=4, instruction="Arrived.", begin_shape_index=3, end_shape_index=3, time=0)
            ]
        }]}})
    page.route("https://valhalla1.openstreetmap.de/route", respond)
    page.route("https://tiles.openfreemap.org/**", lambda r: r.fulfill(json={
        "version":8, "sources":{}, "layers":[{"id":"background","type":"background"}]}))
    page.goto(url)
    button = lambda name: page.get_by_role("button", name=name, exact=True)
    expect(button("Plan a drive")).to_be_visible()
    expect(page.locator(".home-map")).to_be_visible()
    expect(page.locator(".driving-scene")).to_have_count(0)
    page.wait_for_function('navigator.serviceWorker.controller !== null')
    assert page.evaluate("navigator.serviceWorker.ready.then(r=>r.scope)") == url
    assert page.evaluate("""async () => {
      const response = await fetch(document.querySelector('link[rel=manifest]').href)
      const manifest = await response.json()
      return manifest.icons.length>=2 && new URL(manifest.start_url,response.url).href===location.href
    }""")
    assert page.evaluate("""async () => {
      const cache=await caches.open((await caches.keys()).find(key=>key.startsWith('atlas-')))
      return (await cache.keys()).every(item=>item.url.startsWith(location.href))
    }""")
    page.set_viewport_size(dict(width=390, height=844))
    button("Home").click()
    page.get_by_label("To",exact=True).fill("3.14994, 101.713133")
    page.get_by_label("To",exact=True).press("Enter")
    page.locator(".results .row").first.click()
    button("Home").click()
    expect(page.get_by_label("To",exact=True)).to_have_value("3.14994, 101.713133")
    page.get_by_label("From", exact=True).fill("3.149951, 101.713449")
    page.get_by_label("From", exact=True).press("Enter")
    page.locator(".results .row").first.click()
    expect(button("Show routes & tolls")).to_be_enabled()
    button("Swap places").click()
    expect(page.get_by_label("To",exact=True)).to_have_value("3.149951, 101.713449")
    button("Save 3.149951, 101.713449").click()
    button("Show routes & tolls").click()
    expect(page.locator(".route-sheet")).to_contain_text("3.14994, 101.713133")
    expect(page.locator(".route-sheet")).to_contain_text("3.149951, 101.713449")
    expect(page.locator(".map-endpoint")).to_have_count(2)
    button("Save offline").click()
    expect(button("Saved offline")).to_be_visible()
    button("Directions").click()
    expect(page.locator(".step")).to_have_count(2)
    button("Close").click()
    button("Edit").click()
    expect(page.get_by_label("From", exact=True)).to_have_value("3.14994, 101.713133")
    button("Close").click()
    page.context.set_geolocation(dict(latitude=4.60,longitude=101.08,accuracy=7))
    page.context.grant_permissions(["geolocation"])
    button("Start GPS").click()
    expect(button("Start from my location")).to_be_visible()
    assert len(requests) == 1
    # Parked beside the route start, as on an unmapped driveway.
    page.context.set_geolocation(dict(latitude=3.14994,longitude=101.712944,accuracy=4))
    expect(page.locator(".recovery")).to_contain_text("21 m to start")
    expect(page.locator(".recovery")).to_contain_text("3D preview")
    expect(page.locator(".driving-scene")).to_be_visible()
    expect(page.locator(".mini .map-start")).to_have_text("A")
    expect(page.locator(".mini .map-car.parked")).to_be_visible()
    expect(button("Camera")).to_be_visible()
    expect(button("Vehicle")).to_be_visible()
    button("2D map").click()
    expect(page.locator(".map-full .map-start")).to_be_visible()
    expect(page.locator(".driving-scene")).to_have_count(0)
    button("3D driving view").click()
    expect(page.locator(".driving-scene")).to_be_visible()
    page.wait_for_function("""() => {
        const map = document.querySelector('.mini')?.getBoundingClientRect()
        const car = document.querySelector('.mini .map-car')?.getBoundingClientRect()
        const pin = document.querySelector('.mini .map-start')?.getBoundingClientRect()
        return map && car && pin && [car,pin].every(b =>
            b.left >= map.left && b.right <= map.right && b.top >= map.top && b.bottom <= map.bottom
        ) && Math.hypot(car.x-pin.x, car.y-pin.y) > 24
    }""")
    preview = page.locator(".driving-scene").element_handle()
    expect(page.locator(".stats")).not_to_contain_text("–")
    assert len(requests) == 1
    # Some browsers briefly report no position between GPS fixes.
    page.context.set_geolocation(None)
    expect(page.locator(".recovery")).to_contain_text("Waiting for GPS")
    expect(page.locator(".mini .map-car")).to_be_hidden()
    expect(page.locator(".driving-scene")).to_be_visible()
    page.context.set_geolocation(dict(latitude=3.14994,longitude=101.713133,accuracy=7))
    expect(page.locator(".recovery")).to_have_count(0)
    expect(page.locator(".map-start")).to_have_count(0)
    assert preview.evaluate("canvas => canvas === document.querySelector('.driving-scene')")
    page.wait_for_selector(".badge.live")
    expect(page.locator(".driving-scene")).to_be_visible()
    page.wait_for_selector(".map-car")
    for w, h in [(320, 650), (390, 844), (430, 932), (768, 1024), (812, 375), (1366, 820)]:
        page.set_viewport_size(dict(width=w, height=h))
        assert page.evaluate("""() => {
          return ['.hud','.trip','.modes','.atlas-time','.mini','.next'].every(name=>{
            const element=document.querySelector(name), box=element.getBoundingClientRect()
            return box.left>=-1 && box.right<=innerWidth+1 && box.top>=0 && box.bottom<=innerHeight+1 &&
              element.scrollWidth<=element.clientWidth+1
          })
        }"""), (w, h)
    page.set_viewport_size(dict(width=390, height=844))
    assert page.locator('.mini').bounding_box()['width'] > 350
    expect(page.locator('.atlas-time')).to_have_text(re.compile(r'\d\d:\d\d'))
    expect(page.locator(".badge.live")).to_contain_text("GPS")
    page.set_viewport_size(dict(width=320, height=650))
    for selector in (".hud", ".trip"):
        assert page.locator(selector).evaluate("e => e.scrollWidth <= e.clientWidth + 1"), selector
    assert button("Settings").evaluate("e => e.getBoundingClientRect().right <= innerWidth")
    page.set_viewport_size(dict(width=390, height=844))
    page.wait_for_timeout(750)
    before = page.locator(".numbers").inner_text()
    assert page.locator(".trip-progress i").evaluate("e => e.style.width") == "0%"
    button("Themes").click()
    assert page.locator(".themes img").evaluate_all("imgs=>Promise.all(imgs.map(i=>i.decode())).then(()=>imgs.length)") == 5
    expect(button("Auto")).to_have_attribute("aria-pressed","true")
    for theme in ("Cyberpunk", "Voxel", "Clean Minimal", "Cinematic", "Realistic"):
        button(theme).click()
        expect(button(theme)).to_have_attribute("aria-pressed", "true")
    button("Night").click()
    button("Close").click()
    assert before == page.locator(".numbers").inner_text()
    button("Camera").click()
    button("Overhead").click()
    button("Reset camera").click()
    expect(button("Follow")).to_have_attribute("aria-pressed", "true")
    button("Close").click()
    button("Vehicle").click()
    page.wait_for_function("document.querySelector('.driving-scene').getBoundingClientRect().height < innerHeight")
    button("SUV").click()
    button("Crimson").click()
    button("Close").click()
    button("Expand map").click()
    button("Fit whole route").click()
    button("Follow location").click()
    button("3D driving view").click()
    # A missed road triggers recovery even when the browser sends just one fix.
    page.context.set_geolocation(dict(latitude=3.14994,longitude=101.712593,accuracy=3))
    expect(page.locator(".recovery")).to_contain_text("Guidance paused")
    button("Retry").click()
    expect(page.locator(".recovery")).to_contain_text("3D preview")
    expect(page.locator(".driving-scene")).to_be_visible()
    assert len(requests) == 3
    online_requests = len(requests)
    page.context.set_geolocation(dict(latitude=3.14994,longitude=101.713133,accuracy=3))
    expect(page.locator(".recovery")).to_have_count(0)
    expect(page.locator(".driving-scene")).to_be_visible()
    page.context.set_geolocation(dict(latitude=3.149951, longitude=101.713449, accuracy=8))
    button("Done").click()
    expect(button("Plan a drive")).to_be_visible()
    # Mocked routes still fulfil requests when Playwright emulates offline.
    # Remove them before testing that the installed app works without a network.
    page.unroute_all(behavior='wait')
    page.context.set_offline(True)
    page.reload()
    assert not page.evaluate("fetch('./offline-probe', {cache:'no-store'}).then(()=>true,()=>false)")
    button("Saved").click()
    expect(button("Clear Home")).to_be_visible()
    expect(button("Unsave 3.149951, 101.713449")).to_be_visible()
    page.locator('.place-result .row').filter(has_text='From 3.14994').click()
    expect(button('Saved offline')).to_be_visible()
    expect(page.locator('.outline')).to_be_visible()
    page.context.set_geolocation(dict(latitude=3.14994,longitude=101.712944,accuracy=4))
    button('Start GPS').click()
    expect(page.locator('.recovery')).to_contain_text('3D preview')
    expect(page.locator('.mini .sketch text')).to_have_text('A')
    expect(page.locator('.driving-scene')).to_be_visible()
    page.context.set_geolocation(dict(latitude=3.14994,longitude=101.713133,accuracy=6))
    expect(page.locator('.recovery')).to_have_count(0)
    expect(page.locator('.driving-scene')).to_be_visible()
    expect(page.locator('.mini .sketch')).to_be_visible()
    assert len(requests) == online_requests
    page.context.set_geolocation(dict(latitude=3.149951, longitude=101.713449, accuracy=8))
    button("Done").click()
    button("Saved").click()
    button('Remove offline route to 3.149951, 101.713449').click()
    button('Delete').click()
    expect(page.locator('.offline-save')).to_have_count(0)
    expect(page.locator('.place-result .row').filter(has_text='From 3.14994')).to_have_count(0)
    button("Close").click()
    button("Settings").click()
    button("Vehicle").click()
    expect(button("SUV")).to_have_attribute("aria-pressed","true")
    expect(button("Crimson")).to_have_attribute("aria-pressed","true")
    button("Close").click()
    assert page.locator(".drive.night").count() == 1
    button("Plan a drive").click()
    page.get_by_label("To",exact=True).fill("KL Sentral")
    page.get_by_label("To",exact=True).press("Enter")
    expect(page.locator(".warning")).to_contain_text(re.compile("internet|connection"))
    button("Close").click()
    assert not errors, errors
    print("Directions, manual start, GPS, layouts, themes, camera, map, offline and settings passed.")


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(args=["--enable-unsafe-swiftshader"])
        try:
            check_drive(browser.new_page(has_touch=True), sys.argv[1])
        finally:
            browser.close()
