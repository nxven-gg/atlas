"""Run python tests/voice.py http://localhost:5173/ with Playwright installed."""
import json
import math
import struct
import sys
import tempfile
import wave
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


def make_tone(path):
    with wave.open(str(path), 'wb') as track:
        track.setparams((1, 2, 22050, 0, 'NONE', ''))
        frames = [int(1500 * math.sin(i * 2 * math.pi * 330 / 22050)) for i in range(22050)]
        track.writeframes(struct.pack('<22050h', *frames))


def studio(page):
    page.get_by_role('button', name='Settings', exact=True).click()
    page.get_by_role('button', name='Voice studio', exact=True).click()
    expect(page.locator('.vs')).to_be_visible()


def check(page, url, folder):
    page.set_default_timeout(10000)
    page.add_init_script("""
      window.voicePlayback = [];
      if (window.AudioBufferSourceNode) {
        const originalStart = AudioBufferSourceNode.prototype.start;
        AudioBufferSourceNode.prototype.start = function(...args) {
          window.voicePlayback.push(args);
          return originalStart.apply(this, args)
        };
      }
    """)
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.goto(url, wait_until='domcontentloaded')
    studio(page)
    ui = page.locator('.vs')
    preset = ui.locator('#vs-preset')
    audio = ui.get_by_label('Choose audio file', exact=True)
    tone = folder / 'tone.wav'
    make_tone(tone)
    assert ui.locator('#vs-event option').count() == 13
    ui.get_by_role('button', name='New preset').click()
    ui.get_by_label('Preset name').fill('Morning drive')
    ui.get_by_text('Save', exact=True).click()
    expect(preset.locator('option:checked')).to_have_text('Morning drive')
    audio.set_input_files(tone)
    if not page.evaluate('!!window.AudioContext'):
        expect(ui.locator('.vs-error')).to_contain_text('cannot edit audio')
        assert not errors, errors
        return 'Web Audio unavailable, unsupported browser handling passed'
    expect(ui.locator('#vs-library')).to_be_visible()
    ui.get_by_label('Start (s)').fill('0.15')
    ui.get_by_label('End (s)').fill('0.8')
    ui.get_by_label('End (s)').press('Tab')
    expect(ui.locator('output')).to_have_text('0.65 s')
    ui.get_by_role('button', name='Play selection').click()
    page.wait_for_function('voicePlayback.length > 0')
    args = page.evaluate('voicePlayback.at(-1)')
    assert abs(args[1] - 0.15) < 0.001 and abs(args[2] - 0.65) < 0.001, args
    ui.get_by_role('button', name='Assign to Turn left').click()
    expect(ui.get_by_text('1 / 13 custom')).to_be_visible()
    ui.get_by_role('button', name='Rename preset').click()
    ui.get_by_label('Preset name').fill('Weekend')
    ui.get_by_text('Save', exact=True).click()
    expect(preset.locator('option:checked')).to_have_text('Weekend')
    with page.expect_download() as download:
        ui.get_by_role('button', name='Export pack').click()
    pack = folder / 'weekend.atlas-voice.json'
    download.value.save_as(pack)
    data = json.loads(pack.read_text())
    assert data['cues']['left'] == {'clip': 0, 'start': .15, 'end': .8}
    assert len(data['clips']) == 1
    page.reload(wait_until='domcontentloaded')
    studio(page)
    expect(preset.locator('option:checked')).to_have_text('Weekend')
    expect(ui.locator('output')).to_have_text('0.65 s')
    ui.get_by_role('button', name='Play saved prompt').click()
    page.wait_for_function('voicePlayback.length > 0')
    assert page.evaluate('voicePlayback.at(-1)') == args
    audio.set_input_files({'name': 'bad.mp4', 'mimeType': 'video/mp4', 'buffer': b'unsupported'})
    expect(ui.locator('.vs-error')).to_contain_text('MP4')
    data['cues']['left']['start'] = 2.0
    ui.get_by_label('Choose voice pack').set_input_files({
        'name': 'invalid.json', 'mimeType': 'application/json', 'buffer': json.dumps(data).encode()
    })
    expect(ui.locator('.vs-error')).to_contain_text('Invalid voice pack')
    expect(preset.locator('option')).to_have_count(2)
    expect(ui.locator('#vs-library option')).to_have_count(2)
    ui.get_by_label('Choose voice pack').set_input_files(pack)
    expect(preset.locator('option:checked')).to_have_text('Weekend (2)')
    expect(ui.locator('output')).to_have_text('0.65 s')
    ui.get_by_role('button', name='Use speech').click()
    expect(ui.get_by_text('0 / 13 custom')).to_be_visible()
    ui.get_by_role('button', name='Delete preset').click()
    ui.get_by_text('Delete', exact=True).click()
    expect(preset.locator('option:checked')).to_have_text('System voice')
    expect(preset.locator('option')).to_have_count(2)
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    assert not errors, errors
    return 'voice studio passed'


if __name__ == '__main__':
    address = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:5173/'
    with tempfile.TemporaryDirectory() as temp, sync_playwright() as pw:
        for engine in (pw.chromium, pw.webkit):
            browser = engine.launch()
            try:
                test_page = browser.new_page(viewport={'width': 390, 'height': 844},
                                             has_touch=True, is_mobile=True, service_workers='block')
                result = check(test_page, address, Path(temp))
                print(engine.name, result)
            finally:
                browser.close()
