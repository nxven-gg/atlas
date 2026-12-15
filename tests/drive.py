"""Run with Playwright against the built app served below a directory."""
import re
import sys
from playwright.sync_api import sync_playwright, expect


def check_drive(page, url):
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.set_default_timeout(16000)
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
    page.get_by_label("To",exact=True).fill("3.1579, 101.7117")
    page.get_by_label("To",exact=True).press("Enter")
    page.locator(".results .row").first.click()
    button("Home").click()
    expect(page.get_by_label("To",exact=True)).to_have_value("3.1579, 101.7117")
    page.get_by_label("From", exact=True).fill("3.1343, 101.6864")
    page.get_by_label("From", exact=True).press("Enter")
    page.locator(".results .row").first.click()
    expect(button("Preview route")).to_be_enabled()
    button("Swap places").click()
    expect(page.get_by_label("To",exact=True)).to_have_value("3.1343, 101.6864")
    button("Save 3.1343, 101.6864").click()
    button("Close").click()
    page.context.set_offline(True)
    button("Settings").click()
    button("Practice drive").click()
    expect(page.locator(".driving-scene")).to_be_visible()
    page.wait_for_selector(".map-car")
    for w, h in [(320, 650), (390, 844), (430, 932), (768, 1024), (812, 375), (1366, 820)]:
        page.set_viewport_size(dict(width=w, height=h))
        assert page.evaluate("""() => {
          return ['.hud','.trip','.modes','.junction','.mini','.next'].every(name=>{
            const element=document.querySelector(name), box=element.getBoundingClientRect()
            return box.left>=-1 && box.right<=innerWidth+1 && box.top>=0 && box.bottom<=innerHeight+1 &&
              element.scrollWidth<=element.clientWidth+1
          })
        }"""), (w, h)
    page.set_viewport_size(dict(width=390, height=844))
    button("Practice").click()
    page.wait_for_function("document.querySelector('.speed b').innerText !== '0'")
    page.set_viewport_size(dict(width=320, height=650))
    for selector in (".hud", ".trip"):
        assert page.locator(selector).evaluate("e => e.scrollWidth <= e.clientWidth + 1"), selector
    assert button("Settings").evaluate("e => e.getBoundingClientRect().right <= innerWidth")
    page.set_viewport_size(dict(width=390, height=844))
    page.wait_for_timeout(750)
    button("Pause").click()
    before = page.locator(".numbers").inner_text()
    assert before != "177 m"
    button("Themes").click()
    assert page.locator(".themes img").evaluate_all("imgs=>Promise.all(imgs.map(i=>i.decode())).then(()=>imgs.length)") == 5
    for theme in ("Cyberpunk", "Voxel", "Low Poly", "Cinematic", "Realistic"):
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
    button("Red").click()
    button("Close").click()
    button("Expand map").click()
    button("Fit whole route").click()
    button("Follow location").click()
    button("3D driving view").click()
    button("Simulation speed").click()
    button("Resume").click()
    page.wait_for_function("document.querySelector('.speed b').innerText !== '0'")
    button("Stop navigation").click()
    expect(button("Practice")).to_be_visible()
    page.reload()
    button("Saved").click()
    expect(button("Clear Home")).to_be_visible()
    expect(button("Unsave 3.1343, 101.6864")).to_be_visible()
    button("Close").click()
    button("Settings").click()
    button("Practice drive").click()
    page.wait_for_selector(".map-car")
    button("Vehicle").click()
    expect(button("SUV")).to_have_attribute("aria-pressed","true")
    expect(button("Red")).to_have_attribute("aria-pressed","true")
    button("Close").click()
    assert page.locator(".drive.night").count() == 1
    button("Plan a drive").click()
    page.get_by_label("To",exact=True).fill("KL Sentral")
    page.get_by_label("To",exact=True).press("Enter")
    expect(page.locator(".warning")).to_contain_text(re.compile("internet|connection"))
    button("Close").click()
    button("Practice").click()
    for _ in range(4):
        button("Simulation speed").click()
    page.wait_for_selector(".badge.arrived", timeout=55000)
    expect(button("Done")).to_be_visible()
    button("Done").click()
    assert not errors, errors
    print("Drive, layouts, five themes, camera, 2D, saved settings, subpath, offline demo arrival passed.")


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(args=["--enable-unsafe-swiftshader"])
        try:
            check_drive(browser.new_page(has_touch=True), sys.argv[1])
        finally:
            browser.close()
