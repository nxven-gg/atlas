"""Run against tests/serve.py. Synthetic camera and GPS, with an offline motorway exit."""
from pathlib import Path
import sys
from playwright.sync_api import expect, sync_playwright
from itinerary import encode
from junctions import fixture

SIMULATION = """
  window.speed = 0
  window.requests = 0
  window.markings = true
  navigator.geolocation.watchPosition = ok => {
    window.fix = () => ok({timestamp: Date.now(), coords: {
      latitude: 3.15 + (window.north || 0) / 111195, longitude: window.lon || 101.7,
      accuracy: window.accuracy || 4, heading: 0, speed
    }})
    fix()
    return setInterval(() => { if (!window.lost) fix() }, 500)
  }
  navigator.geolocation.clearWatch = id => clearInterval(id)
  // The Windows WebKit test runner ships without a media backend. Supply
  // frames at the video boundary there. Chromium uses an actual MediaStream.
  if (!HTMLCanvasElement.prototype.captureStream) {
    HTMLCanvasElement.prototype.captureStream = function() {
      const track = Object.assign(new EventTarget(), {
        readyState: 'live', getSettings: () => ({facingMode: 'environment'}),
        stop() { this.readyState = 'ended' }
      })
      return {canvas: this, getTracks: () => [track], getVideoTracks: () => [track]}
    }
    const proto = Object.getPrototypeOf(document.createElement('video'))
    Object.defineProperties(proto, {
      currentTime: {get: () => performance.now()/1000}, paused: {value:false},
      videoWidth: {value:960}, videoHeight: {value:540}, readyState: {value:4},
      play: {value:async () => {}}, srcObject: {writable:true}
    })
    const draw = CanvasRenderingContext2D.prototype.drawImage
    CanvasRenderingContext2D.prototype.drawImage = function(image, ...args) {
      draw.call(this, image.srcObject?.canvas ?? image, ...args)
    }
  }
  Object.defineProperty(navigator, 'mediaDevices', {value: {
    getUserMedia: async options => {
      requests++
      window.options = options
      if (window.deny) throw new DOMException('Denied', 'NotAllowedError')
      const canvas = document.createElement('canvas')
      canvas.width = 960
      canvas.height = 540
      const ctx = canvas.getContext('2d')
      function draw() {
        ctx.fillStyle = '#aacca1'
        ctx.fillRect(0,0,960,540)
        ctx.fillStyle = '#a9d9ff'
        ctx.fillRect(0,0,960,230)
        ctx.fillStyle = '#555960'
        ctx.beginPath()
        ctx.moveTo(480,230)
        ctx.lineTo(-930,540)
        ctx.lineTo(1010,540)
        ctx.fill()
        if (!markings) {
          ctx.fillStyle = '#080e15'
          ctx.fillRect(0,0,960,540)
          ctx.fillStyle = '#495255'
          ctx.fillRect(460,295,window.blocked ? 40 : 500,90)
          return
        }
        ctx.fillStyle = 'white'
        for (const slope of [-3.6,-1.2,1.2]) {
          ctx.beginPath()
          ctx.moveTo(480,230)
          ctx.lineTo(480+310*(slope-.045),540)
          ctx.lineTo(480+310*(slope+.045),540)
          ctx.fill()
        }
      }
      draw()
      const stream = canvas.captureStream(20)
      const track = stream.getVideoTracks()[0]
      window.track = track
      const timer = setInterval(() => track.readyState === 'ended' ? clearInterval(timer) : draw(), 50)
      if (window.delay) await new Promise(r => window.releaseCamera = r)
      return stream
    }
  }})
"""


def check(page, url):
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.set_default_timeout(10000)
    page.route('https://tiles.openfreemap.org/**', lambda r: r.fulfill(json={
        'version': 8, 'sources': {}, 'layers': [{'id': 'background', 'type': 'background'}]}))
    page.add_init_script(SIMULATION)
    page.goto(url)
    button = lambda name: page.get_by_role('button', name=name, exact=True)
    expect(button('Saved')).to_be_visible()
    route = fixture(105, 'left')
    route['maneuvers'][0].update(laneStart=0, lanes=[
        dict(directions=['left'], valid=True, recommended=True),
        dict(directions=['straight'], valid=False, recommended=False)])
    route['segments'] = [dict(start=0, end=105, lanes=2)]
    page.evaluate("""route => new Promise(resolve => {
      const request = indexedDB.open('atlas-preferences')
      request.onsuccess = () => {
        const tx = request.result.transaction('app','readwrite')
        const id = 'drive-v1:camera'
        tx.objectStore('app').put({id, route, saved:Date.now()}, id)
        tx.objectStore('app').put({muted:true,appearanceVersion:2}, 'settings')
        tx.oncomplete = resolve
      }
    })""", route)
    page.reload()
    button('Saved').click()
    page.locator('.place-result .row').filter(has_text='From Start').click()
    button('Start GPS').click()
    entry = button('Open Live Road')
    start = button('Start camera')
    back = button('Close Live Road')
    expect(entry).to_be_visible()

    def screenshot(name):
        if len(sys.argv) > 2 and page.context.browser.browser_type.name == 'chromium':
            page.screenshot(path=Path(sys.argv[2]) / ('road-' + name + '.png'))

    screenshot('entry')
    entry.click()
    expect(page.get_by_text('Set up while parked')).to_be_visible()
    assert page.evaluate('requests') == 0
    screenshot('safety')
    page.evaluate('speed=9; fix()')
    expect(start).to_be_disabled()
    page.evaluate('speed=0; fix()')
    start.click()
    expect(back).to_be_visible()
    expect(page.locator('.road-video')).to_be_visible()
    expect(page.locator('.instruction')).to_contain_text('Exit 508')
    expect(page.locator('.road-lanes .selected')).to_have_count(1)
    assert page.evaluate("options.audio === false && options.video.facingMode.exact === 'environment'")
    expect(page.locator('.lane-highlight')).to_be_visible()
    screenshot('portrait')
    page.set_viewport_size(dict(width=812, height=375))
    page.wait_for_function("document.querySelector('.road-paint')?.viewBox.baseVal.height === 148")
    expect(page.locator('.lane-highlight')).to_be_visible()
    screenshot('landscape')
    page.evaluate('markings=false')
    expect(page.locator('.road-paint')).to_have_count(0)
    expect(page.locator('.route-preview')).to_be_visible()
    expect(page.locator('.route-preview')).to_have_text('')
    expect(page.locator('.instruction .numbers')).to_have_text('105 m')
    page.evaluate('window.accuracy=80; fix()')
    expect(page.locator('.route-preview')).to_have_count(0)
    expect(back).to_be_visible()
    page.evaluate('window.accuracy=4; fix()')
    expect(page.locator('.route-preview')).to_be_visible()
    page.evaluate('markings=true')
    expect(page.locator('.lane-highlight')).to_be_visible()
    expect(page.locator('.route-preview')).to_have_count(0)
    page.evaluate('window.lost=true')
    expect(page.get_by_text('Checking GPS', exact=False)).to_be_visible()
    expect(page.locator('.road-paint')).to_have_count(0)
    expect(page.locator('.route-preview')).to_have_count(0)
    page.evaluate('window.lost=false; fix()')
    expect(page.locator('.lane-highlight')).to_be_visible()
    back.click()
    page.wait_for_function("track.readyState==='ended'")
    page.evaluate('window.deny=true')
    entry.click()
    start.click()
    expect(page.get_by_role('alert')).to_contain_text('Allow camera')
    button('Back to navigation').click()
    page.evaluate('window.deny=false; window.delay=true')
    entry.click()
    start.click()
    page.wait_for_function("!!window.releaseCamera")
    back.click()
    page.evaluate('releaseCamera(); window.delay=false')
    page.wait_for_function("track.readyState==='ended'")
    entry.click()
    start.click()
    expect(page.locator('.lane-highlight')).to_be_visible()
    page.evaluate("track.dispatchEvent(new Event('ended'))")
    expect(page.get_by_role('alert')).to_contain_text('camera stopped')
    button('Back to navigation').click()
    entry.click()
    start.click()
    expect(page.locator('.lane-highlight')).to_be_visible()
    page.evaluate("dispatchEvent(new Event('pagehide'))")
    expect(entry).to_be_visible()
    page.wait_for_function("track.readyState==='ended'")
    entry.click()
    start.click()
    expect(page.locator('.lane-highlight')).to_be_visible()
    # Deviate from the original road, then approach a roundabout without
    # painted lanes. Keep the same mounted camera across the new route.
    page.set_viewport_size(dict(width=384, height=739))
    page.evaluate("""() => {
      const original = window.fetch
      window.fetch = (url, init) => {
        if (init?.method !== 'POST') return original(url, init)
        return new Promise(resolve => {
          window.finishReroute = data => resolve(Response.json(data))
        })
      }
      window.before = track
      window.lon = 101.701
      window.speed = 6
      fix()
    }""")
    page.wait_for_function('!!window.finishReroute')
    expect(page.locator('.recovery')).to_contain_text('Finding a new route')
    expect(page.locator('.road-video')).to_be_visible()
    expect(page.locator('.lane-highlight, .route-preview')).to_have_count(0)
    page.evaluate('markings=false')
    destination = route['destination']
    page.evaluate('data => finishReroute(data)', {'trip': {'summary': {'time': 60}, 'legs': [{
        'shape': encode([(3.15, 101.701), (3.150675, 101.701), (3.150989, 101.701),
                         (3.150989, 101.702), (destination['lat'], destination['lon'])]),
        'maneuvers': [
            dict(type=1, instruction='Depart.', begin_shape_index=0, end_shape_index=1, time=20),
            dict(type=26, instruction='Take the third exit.', roundabout_exit_count=3,
                 begin_shape_index=1, end_shape_index=2, time=10),
            dict(type=10, instruction='Turn right.', begin_shape_index=2, end_shape_index=4, time=30),
            dict(type=4, instruction='Arrived.', begin_shape_index=4, end_shape_index=4, time=0),
        ]
    }]}})
    expect(page.locator('.instruction')).to_contain_text('Exit 3')
    page.evaluate('window.north=70; window.speed=0; fix()')
    expect(page.locator('.numbers')).to_have_text('5 m')
    expect(page.locator('.instruction')).to_contain_text('Exit 3')
    expect(page.locator('.route-preview')).to_have_text('')
    expect(page.locator('.route-preview[data-turn]')).to_have_count(0)
    page.evaluate('window.north=105; fix()')
    bend = page.locator('.route-preview[data-turn="right"]')
    expect(bend).to_be_visible()
    expect(page.locator('.instruction .numbers')).to_have_text('5 m')
    expect(page.get_by_text('5 m', exact=True)).to_have_count(1)
    expect(bend).to_have_text('')
    page.wait_for_function("document.querySelector('.route-preview polyline')?.points[0].x > 300")
    screenshot('right-turn')
    # Limit the extension when the road no longer opens to the right.
    page.evaluate('window.blocked=true')
    page.wait_for_function("document.querySelector('.route-preview[data-turn=right] polyline')?.points[0].x < 270")
    page.set_viewport_size(dict(width=812, height=375))
    page.evaluate('window.blocked=false')
    page.wait_for_function("document.querySelector('.route-preview polyline')?.points[0].x > 300")
    screenshot('right-landscape')
    assert page.evaluate("track === before && track.readyState === 'live'")
    button('Stop navigation').click()
    page.wait_for_function("track.readyState==='ended'")
    expect(button('Saved')).to_be_visible()
    assert not errors, errors


if __name__ == '__main__':
    with sync_playwright() as pw:
        for engine in [pw.chromium, pw.webkit]:
            browser = engine.launch(args=['--enable-unsafe-swiftshader'] if engine == pw.chromium else [])
            page = browser.new_page(viewport=dict(width=390, height=844), has_touch=True)
            try:
                check(page, sys.argv[1])
                print(engine.name, 'Live Road passed', flush=True)
            except Exception:
                print(engine.name, page.locator('body').inner_text()[:700])
                raise
            finally:
                browser.close()
