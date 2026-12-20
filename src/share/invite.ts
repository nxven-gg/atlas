export const lifetime = 8 * 60 * 60 * 1000

export function randomId(length = 12) {
  return Array.from(crypto.getRandomValues(new Uint8Array(length)), n => n.toString(16).padStart(2, '0')).join('')
}

export function createInvite() {
  const secret = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))
    .replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
  return randomId(16) + '.' + secret + '.' + (Date.now() + lifetime)
}

export function driveUrl(invite: string) {
  return location.origin + location.pathname + '#drive=' + invite
}

export function readInvite(text: string, base = location.href) {
  try {
    const url = new URL(text.trim())
    const site = new URL(base)
    if (url.origin !== site.origin || url.pathname !== site.pathname || url.search || url.username || url.password) return
    const value = /^#drive=([a-f0-9]{32}\.[A-Za-z0-9_-]{43}\.(\d{13}))$/.exec(url.hash)
    if (value && +value[2] > Date.now() && +value[2] <= Date.now() + lifetime + 120000) return value[1]
  } catch { /* Other QR codes are never opened or followed. */ }
}

// The public relay receives a random room ID and opaque packets. The key
// stays in the QR / URL fragment and is never used in an HTTP or MQTT path.
export async function roomCipher(invite: string) {
  const [room, secret] = invite.split('.')
  const raw = Uint8Array.from(atob(secret.replaceAll('-', '+').replaceAll('_', '/') + '='), c => c.charCodeAt(0))
  const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt','decrypt'])
  const additionalData = new TextEncoder().encode('atlas-drive-v1/' + room)
  return {
    async seal(data: Uint8Array<ArrayBuffer>) {
      const iv = crypto.getRandomValues(new Uint8Array(12))
      const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData }, key, data)
      const bytes = new Uint8Array(12 + sealed.byteLength)
      bytes.set(iv)
      bytes.set(new Uint8Array(sealed), 12)
      return bytes
    },
    async open(packet: Uint8Array) {
      const iv = new Uint8Array(packet.subarray(0,12))
      const data = new Uint8Array(packet.subarray(12))
      return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData }, key, data))
    },
  }
}
