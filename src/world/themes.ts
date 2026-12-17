import * as T from 'three'
import type { Theme } from '../types'

const environments = {
  realistic: {
    sky: ['#050e20', '#112a52', '#31588d'],
    daytime: ['#2a8ef7', '#7ac7ff', '#e4f3ff'],
    asphalt: '#2a3447',
    edge: '#a6b7ca',
    markings: '#f2f6ff',
    shoulder: '#f2c166',
    rail: '#6d7e95',
    signal: '#ffe8be',
    fog: 680,
    sun: '#ffe3cc',
  },
  voxel: {
    sky: ['#0c1a40', '#2d4d8f', '#897ec7'],
    daytime: ['#1f6ee5', '#68b2ff', '#dfeeff'],
    asphalt: '#484d5e',
    edge: '#f4f6f0',
    markings: '#fffef2',
    shoulder: '#ffd45e',
    rail: '#9cb3c9',
    signal: '#ffec85',
    fog: 520,
    sun: '#ffe99c',
  },
  cyberpunk: {
    sky: ['#06041c', '#1c0b4d', '#a6267d'],
    daytime: ['#161144', '#4e2788', '#d4689c'],
    asphalt: '#1c1430',
    edge: '#ff2ad4',
    markings: '#8ef0ff',
    shoulder: '#ff3cc2',
    rail: '#472a7d',
    signal: '#48fff4',
    fog: 640,
    sun: '#f486ff',
  },
  cinematic: {
    sky: ['#0f1c2e', '#3d3352', '#e8875a'],
    daytime: ['#243d63', '#8c5d6d', '#ffc594'],
    asphalt: '#323645',
    edge: '#cac4c4',
    markings: '#f5efe2',
    shoulder: '#ffb44a',
    rail: '#8d7a77',
    signal: '#ffc278',
    fog: 650,
    sun: '#ff944d',
  },
  'low-poly': {
    sky: ['#0d2b54', '#31598f', '#f29f9b'],
    daytime: ['#3298cc', '#78ccf0', '#f7f3dd'],
    asphalt: '#4a5870',
    edge: '#f0f7fa',
    markings: '#ffffff',
    shoulder: '#ffc163',
    rail: '#a8c2cd',
    signal: '#ffefcf',
    fog: 500,
    sun: '#ffc999',
  },
}

// Ground, ground detail, ribbon, ribbon centre and luminous rim.
const prints = {
  realistic: [
    ['#cee7e5','#68a8a7','#095eea','#079bff','#a1f6ff'],
    ['#101f34','#457390','#144dda','#078aff','#70edff'],
  ],
  cinematic: [
    ['#f4d7b7','#cc8051','#2041bb','#227cff','#ffde93'],
    ['#292038','#94617b','#4142c4','#8474ff','#ffbc7c'],
  ],
  cyberpunk: [
    ['#241346','#db51ff','#5b13e8','#007dff','#0efffb'],
    ['#100d28','#9545e6','#6317fb','#0368e1','#09ffeb'],
  ],
  'low-poly': [
    ['#eaf4ff','#56b4be','#00738f','#00a3b6','#92fff4'],
    ['#162e37','#6bb4ba','#007c8e','#00ad9d','#bcffe5'],
  ],
  voxel: [
    ['#96cf87','#338452','#3936da','#2267ff','#a9ff83'],
    ['#152d39','#499274','#3920d1','#824dff','#bbff78'],
  ],
}

export class ThemeManager {
  static readonly list: { id: Theme; name: string }[] = [
    { id: 'realistic', name: 'Realistic' },
    { id: 'cinematic', name: 'Cinematic' },
    { id: 'cyberpunk', name: 'Cyberpunk' },
    { id: 'low-poly', name: 'Clean Minimal' },
    { id: 'voxel', name: 'Voxel' },
  ]

  static resolve(id: Theme, night: boolean) {
    const base = environments[id]
    const [ground, ink, ribbon, core, glow] = prints[id][night ? 1 : 0]
    const daylight = id === 'realistic' && !night
    return {
      ...base,
      ...(daylight && {
        asphalt: '#4a5a70',
        markings: '#ffffff',
        rail: '#a5b8ca',
        edge: '#f4faff',
        sun: '#fffaf0',
        fog: 460,
      }),
      ground, ink, ribbon, core, glow,
      daylight,
      id,
      night,
      sky: night ? base.sky : base.daytime,
      voxel: id === 'voxel',
      low: id === 'low-poly',
      neon: id === 'cyberpunk',
      detailed: id === 'realistic' || id === 'cinematic',
    }
  }
}

export type Look = ReturnType<typeof ThemeManager.resolve>

export function createSky(scene: T.Scene, theme: Look) {
  const [top, mid, base] = theme.sky.map((color) => new T.Color(color))
  const sky = new T.Mesh(
    new T.SphereGeometry(720, 36, 24),
    new T.ShaderMaterial({
      side: T.BackSide,
      depthWrite: false,
      uniforms: {
        topSky: { value: top },
        midSky: { value: mid },
        baseSky: { value: base },
        stars: { value: theme.night ? 1 : 0 },
        sunlight: { value: new T.Color(theme.night ? '#c5ebff' : theme.sun) },
        cloud: { value: theme.detailed ? 0.2 : 0 },
      },
      vertexShader: `
      varying vec3 direction;
      void main() {
        direction=position;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }
    `,
      fragmentShader: `
      varying vec3 direction;
      uniform vec3 topSky,midSky,baseSky,sunlight;
      uniform float stars,cloud;
      float hash(vec2 p) {
        vec3 p3=fract(p.xyx*.1031);
        p3+=dot(p3,p3.yzx+33.33);
        return fract((p3.x+p3.y)*p3.z);
      }
      float noise(vec2 p) {
        vec2 s=floor(p),f=fract(p);
        f=f*f*(3.-2.*f);
        return mix(mix(hash(s),hash(s+vec2(1,0)),f.x),
                   mix(hash(s+vec2(0,1)),hash(s+1.),f.x),f.y);
      }
      void main() {
        vec3 d=normalize(direction);
        float h=max(0.,d.y);
        vec3 color=mix(baseSky,midSky,smoothstep(-.01,.16,h));
        color=mix(color,topSky,smoothstep(.08,.42,h));
        vec2 uv=d.xz/(h+.035);
        if(cloud>0. && h>.015) {
          vec2 p=uv*vec2(.81,1.6);
          float v=noise(p)*.52+noise(p*2.1)*.26+noise(p*4.15)*.14+noise(p*8.)*.08;
          color=mix(color,baseSky,cloud*smoothstep(.42,.92,v)*smoothstep(0.,.09,h)*(1.-smoothstep(.09,.45,h)));
        }
        vec2 grid=vec2(atan(d.x,d.z),d.y)*370.;
        float star=step(.9968,hash(floor(grid)))*(1.-smoothstep(.0,.48,length(fract(grid)-.5)));
        color+=stars*star*.55*smoothstep(.06,.42,h);
        float disk=distance(d,normalize(vec3(.38,.13,-1.)));
        color=mix(color,sunlight,.38*exp(-disk*6.)+.58*(1.-smoothstep(.046,.051,disk)));
        gl_FragColor=vec4(color,1.);
        #include <colorspace_fragment>
      }
    `,
    }),
  )
  sky.renderOrder = -5
  scene.add(sky)
  scene.background = base
  scene.fog = new T.Fog(theme.night ? mid : base, theme.daylight ? 95 : theme.night ? 68 : 115, theme.fog)
  const hemi = new T.HemisphereLight(
    theme.night ? '#cce0ff' : '#eef7ff',
    theme.night ? '#5a6282' : '#aab6c2',
    theme.night ? 1.75 : 2.35,
  )
  const sun = new T.DirectionalLight(theme.sun, theme.night ? 1.75 : 2.45)
  sun.position.set(-28, 40, -18)
  const fill = new T.DirectionalLight(theme.neon ? '#ff2da6' : '#8bc8ff', theme.night ? 1.45 : 0.95)
  fill.position.set(24, 16, 28)
  scene.add(hemi, sun, fill)
  return sky
}
