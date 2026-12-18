// Only these two fixed Google redirect paths may be requested by the resolver.
// Discard tracking parameters and never forward arbitrary URLs or credentials.
export function mapsShortLink(url: URL) {
  if (url.protocol !== 'https:' || url.port || url.username || url.password) return
  if ((url.hostname === 'maps.app.goo.gl' && /^\/[\w-]{3,100}\/?$/.test(url.pathname)) ||
      (url.hostname === 'goo.gl' && /^\/maps\/[\w-]{3,100}\/?$/.test(url.pathname)))
    return url.origin + url.pathname
}

export function mapsDestination(url: URL) {
  return url.protocol === 'https:' && !url.username && !url.password && !url.port &&
    (/^maps\.google\.(com|com\.my)$/.test(url.hostname) ||
      (/^(www\.)?google\.(com|com\.my)$/.test(url.hostname) && /^\/maps(\/|$)/.test(url.pathname)))
}
