import * as T from 'three'
import type { Theme } from '../types'

const environments = {
  realistic: {
    sky: ['#050e20', '#112a52', '#31588d'],
    daytime: ['#2a8ef7', '#7ac7ff', '#e4f3ff'],
    ground: '#121e30',
    leaves: ['#17353d', '#325455', '#143540'],
    asphalt: '#2a3447',
    edge: '#a6b7ca',
    markings: '#f2f6ff',
    shoulder: '#f2c166',
    rail: '#6d7e95',
    ribbon: '#0c7cff',
    glow: '#6ae4ff',
    window: '#ffd899',
    signal: '#ffe8be',
    towers: ['#26374e', '#344964', '#1d2b40', '#3d5471'],
    fog: 680,
    sun: '#ffe3cc',
  },
  voxel: {
    sky: ['#0c1a40', '#2d4d8f', '#897ec7'],
    daytime: ['#1f6ee5', '#68b2ff', '#dfeeff'],
    ground: '#4a8458',
    leaves: ['#629941', '#89b446', '#3d8240'],
    asphalt: '#484d5e',
    edge: '#f4f6f0',
    markings: '#fffef2',
    shoulder: '#ffd45e',
    rail: '#9cb3c9',
    ribbon: '#0068ff',
    glow: '#7cfaff',
    window: '#fff394',
    signal: '#ffec85',
    towers: ['#557d9d', '#6d8cac', '#2d5382', '#7e99ab'],
    fog: 520,
    sun: '#ffe99c',
  },
  cyberpunk: {
    sky: ['#06041c', '#1c0b4d', '#a6267d'],
    daytime: ['#161144', '#4e2788', '#d4689c'],
    ground: '#140c24',
    leaves: ['#743380', '#253d82', '#b13472'],
    asphalt: '#1c1430',
    edge: '#ff2ad4',
    markings: '#8ef0ff',
    shoulder: '#ff3cc2',
    rail: '#472a7d',
    ribbon: '#0062ff',
    glow: '#00fbff',
    window: '#ff64e8',
    signal: '#48fff4',
    towers: ['#1c103a', '#29124a', '#131942', '#301d57'],
    fog: 640,
    sun: '#f486ff',
  },
  cinematic: {
    sky: ['#0f1c2e', '#3d3352', '#e8875a'],
    daytime: ['#243d63', '#8c5d6d', '#ffc594'],
    ground: '#263138',
    leaves: ['#37534b', '#324842', '#476050'],
    asphalt: '#323645',
    edge: '#cac4c4',
    markings: '#f5efe2',
    shoulder: '#ffb44a',
    rail: '#8d7a77',
    ribbon: '#0070ff',
    glow: '#54e0ff',
    window: '#ffcf8c',
    signal: '#ffc278',
    towers: ['#293545', '#3a3b52', '#262436', '#4c5463'],
    fog: 650,
    sun: '#ff944d',
  },
  'low-poly': {
    sky: ['#0d2b54', '#31598f', '#f29f9b'],
    daytime: ['#3298cc', '#78ccf0', '#f7f3dd'],
    ground: '#cddce3',
    leaves: ['#3da273', '#91b767', '#1a7975'],
    asphalt: '#4a5870',
    edge: '#f0f7fa',
    markings: '#ffffff',
    shoulder: '#ffc163',
    rail: '#a8c2cd',
    ribbon: '#1264ff',
    glow: '#76fff6',
    window: '#ffedc7',
    signal: '#ffefcf',
    towers: ['#5485a7', '#6c9ec0', '#44749a', '#87adc9'],
    fog: 500,
    sun: '#ffc999',
  },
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
    const daylight = id === 'realistic' && !night
    return {
      ...base,
      ...(daylight && {
        ground: '#d9e5ed',
        leaves: ['#64c779', '#92d558', '#43be92'],
        towers: ['#f5f9fd', '#e9eff7', '#e0eaf5', '#f2f5fa', '#e5eff4'],
        asphalt: '#4a5a70',
        markings: '#ffffff',
        rail: '#a5b8ca',
        edge: '#f4faff',
        sun: '#fffaf0',
        ribbon: '#0084ff',
        glow: '#6cf4ff',
        fog: 460,
      }),
      ...(id === 'low-poly' && night && { ground: '#1c2b3a', towers: ['#2b4560', '#355372', '#233b52', '#426487'] }),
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
      uniform vec3 topSky,midSky,baseSky;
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
