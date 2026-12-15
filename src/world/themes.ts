import * as T from 'three'
import type { Theme } from '../types'

const environments = {
  realistic: {
    sky: ['#071b3b', '#245290', '#a4b6d1'],
    daytime: ['#60c5ff', '#9ce2ff', '#e8f7ff'],
    ground: '#18283c',
    leaves: ['#17353d', '#325455', '#143540'],
    asphalt: '#3a4559',
    edge: '#99a6b4',
    markings: '#e6e8dd',
    shoulder: '#e4bb72',
    rail: '#707d8e',
    ribbon: '#097bff',
    glow: '#78e1ff',
    window: '#ffdda3',
    signal: '#ffe6bb',
    towers: ['#384d65', '#4c6279', '#2b3c51', '#536881'],
    fog: 625,
    sun: '#ffdfc9',
  },
  voxel: {
    sky: ['#0f214e', '#4164a3', '#b49dda'],
    daytime: ['#3275cc', '#7db6fd', '#e3f0ff'],
    ground: '#57934a',
    leaves: ['#629941', '#89b446', '#3d8240'],
    asphalt: '#60626d',
    edge: '#f0f0ea',
    markings: '#fffded',
    shoulder: '#fed268',
    rail: '#a1b5c8',
    ribbon: '#0066ff',
    glow: '#83faff',
    window: '#fff595',
    signal: '#ffeb83',
    towers: ['#6789a4', '#7c93ae', '#305482', '#899ca4'],
    fog: 400,
    sun: '#ffe99a',
  },
  cyberpunk: {
    sky: ['#0a072b', '#21105b', '#b73987'],
    daytime: ['#1e1955', '#643895', '#e589ad'],
    ground: '#291938',
    leaves: ['#743380', '#253d82', '#b13472'],
    asphalt: '#261b3a',
    edge: '#ff28d1',
    markings: '#99eaff',
    shoulder: '#ff35be',
    rail: '#472f76',
    ribbon: '#0459ff',
    glow: '#00f9ff',
    window: '#fc5fe4',
    signal: '#53fdf1',
    towers: ['#241345', '#30134f', '#171d48', '#342359'],
    fog: 580,
    sun: '#f284ff',
  },
  cinematic: {
    sky: ['#182a40', '#554763', '#f2996d'],
    daytime: ['#354b69', '#b47570', '#fdd1a5'],
    ground: '#394746',
    leaves: ['#37534b', '#324842', '#476050'],
    asphalt: '#43434f',
    edge: '#bdbabc',
    markings: '#eee7d8',
    shoulder: '#f9b44e',
    rail: '#937e79',
    ribbon: '#0065ff',
    glow: '#50d8ff',
    window: '#ffd094',
    signal: '#ffc47d',
    towers: ['#334151', '#454559', '#322f41', '#58606b'],
    fog: 585,
    sun: '#ff934c',
  },
  'low-poly': {
    sky: ['#123969', '#426da1', '#ffaaa4'],
    daytime: ['#48a7cd', '#81cced', '#fff0c0'],
    ground: '#5e9673',
    leaves: ['#3da273', '#91b767', '#1a7975'],
    asphalt: '#536078',
    edge: '#ecf6f7',
    markings: '#fff4d5',
    shoulder: '#ffbf69',
    rail: '#adc4cb',
    ribbon: '#1660fd',
    glow: '#79fff6',
    window: '#ffebc2',
    signal: '#ffefcf',
    towers: ['#5485a7', '#6a99bb', '#44749a', '#84a8c7'],
    fog: 375,
    sun: '#ffc495',
  },
}

export class ThemeManager {
  static readonly list: { id: Theme; name: string }[] = [
    { id: 'realistic', name: 'Realistic' },
    { id: 'voxel', name: 'Voxel' },
    { id: 'cyberpunk', name: 'Cyberpunk' },
    { id: 'cinematic', name: 'Cinematic' },
    { id: 'low-poly', name: 'Low Poly' },
  ]

  static resolve(id: Theme, night: boolean) {
    const base = environments[id]
    const daylight = id === 'realistic' && !night
    return {
      ...base,
      ...(daylight && {
        ground: '#c1e5c6',
        leaves: ['#64c779', '#92d558', '#43be92'],
        towers: ['#f7fcff', '#edeaff', '#dff0ff', '#fff5de', '#e4f5f4'],
        asphalt: '#65768e',
        markings: '#ffffff',
        rail: '#acbfd0',
        edge: '#f5fbff',
        sun: '#fffae5',
        ribbon: '#009cff',
        glow: '#7cfaff',
        fog: 255,
      }),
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
    new T.SphereGeometry(650, 36, 24),
    new T.ShaderMaterial({
      side: T.BackSide,
      depthWrite: false,
      uniforms: {
        topSky: { value: top },
        midSky: { value: mid },
        baseSky: { value: base },
        stars: { value: theme.night ? 1 : 0 },
        cloud: { value: theme.detailed ? 0.18 : 0 },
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
        vec3 color=mix(baseSky,midSky,smoothstep(-.02,.145,h));
        color=mix(color,topSky,smoothstep(.063,.358,h));
        vec2 uv=d.xz/(h+.035);
        if(cloud>0. && h>.015) {
          vec2 p=uv*vec2(.81,1.6);
          float v=noise(p)*.52+noise(p*2.1)*.26+noise(p*4.15)*.14+noise(p*8.)*.08;
          color=mix(color,baseSky,cloud*smoothstep(.4,.92,v)*smoothstep(0.,.09,h)*(1.-smoothstep(.09,.45,h)));
        }
        vec2 grid=vec2(atan(d.x,d.z),d.y)*370.;
        float star=step(.997,hash(floor(grid)))*(1.-smoothstep(.0,.48,length(fract(grid)-.5)));
        color+=stars*star*.45*smoothstep(.05,.42,h);
        gl_FragColor=vec4(color,1.);
        #include <colorspace_fragment>
      }
    `,
    }),
  )
  sky.renderOrder = -5
  scene.add(sky)
  scene.background = base
  scene.fog = new T.Fog(theme.night ? mid : base, theme.daylight ? 20 : theme.night ? 42 : 95, theme.fog)
  const hemi = new T.HemisphereLight(
    theme.night ? '#cadcff' : '#e6f4ff',
    theme.night ? '#6d6887' : '#bcc0a1',
    theme.night ? 1.65 : 2.2,
  )
  const sun = new T.DirectionalLight(theme.sun, theme.night ? 1.6 : 2.3)
  sun.position.set(-32, 36, -14)
  const fill = new T.DirectionalLight(theme.neon ? '#ff3197' : '#9bcdff', theme.night ? 1.3 : 0.75)
  fill.position.set(22, 14, 25)
  scene.add(hemi, sun, fill)
  return sky
}
