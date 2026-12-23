/**
 * Silver 冷色水晶圣诞树引擎
 * PRNG 生成 58000 根针叶、39500 片霜晶、银香槟彩带及 48 颗玻璃球.
 * 结合极光夜景、五层 Bloom 金字塔、玻璃球实例化着色与树顶星芒.
 * 入场约 9.6s: 星降 → 树冠收缩 → 飞星螺旋上升 → 树体生长 → 点亮.
 * 交互: 拖拽旋转(惯性)/上滑展开星尘/双指或滚轮缩放/点击脉冲.
 * 生命周期: 构造时渲染首帧, start/stop 控制动画, 页面隐藏时暂停,
 * WebGL 上下文丢失后恢复, dispose 完整释放 GPU 资源.
 * 忽略 prefers-reduced-motion.
 */

import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  OrthographicCamera,
  PerspectiveCamera,
  PlaneGeometry,
  Points,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  CylinderGeometry,
  BoxGeometry,
  Vector2,
  Vector3,
  WebGLRenderTarget,
  WebGLRenderer,
  type IUniform,
} from 'three';
import type { ChristmasTreeEngine, ChristmasTreeOptions } from './christmas-tree-types';

const { cos, sin, sqrt, pow, exp, abs, PI } = Math;
const TAU = PI * 2;
const STAR_Y = 6.32;
const CAMERA = 16.5;
const CENTER = 3.04;
const SHOW_SECONDS = 9.6;

const clamp = (x: number, lo = 0, hi = 1): number => Math.min(hi, Math.max(lo, x));
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
const damp = (from: number, to: number, rate: number, dt: number): number => mix(from, to, 1 - exp(-rate * dt));
const smooth = (a: number, b: number, x: number): number => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** 确定性 PRNG */
function random(seed = 25): () => number {
  let x = seed >>> 0;
  return () => {
    x = (x + 0x6d2b79f5) >>> 0;
    let b = Math.imul(x ^ (x >>> 15), 1 | x);
    b = (b + Math.imul(b ^ (b >>> 7), 61 | b)) ^ b;
    return ((b ^ (b >>> 14)) >>> 0) / 4294967296;
  };
}

/** 等面积球面方向 + Fibonacci 球上的羽流, 用于星尘散开的目标位置 */
function nebulaPosition(rand: () => number): [number, number, number] {
  const component = rand();
  const r = rand();
  const a = rand();
  const b = rand();
  const j = rand();
  const k = rand();
  const l = rand();
  const plume = component < 0.723;
  const radius = 0.097 + 9.63 * pow(r, plume ? 1.089 : 0.57);
  let y = 2 * a - 1;
  let theta = TAU * b;
  if (plume) {
    const lane = Math.floor(l * 38);
    const scatter = 0.026 + 0.189 * j * j;
    const tilt = Math.acos(1 - (2 * (lane + 0.5)) / 38) + scatter * (a + b - 1);
    y = cos(tilt);
    theta = lane * 2.39996323 + ((k - 0.5) * scatter * 1.91) / Math.max(0.29, sin(tilt)) + 0.088 * r;
  }
  const planar = radius * sqrt(Math.max(0, 1 - y * y));
  return [planar * cos(theta), radius * y, planar * sin(theta)];
}

type RGB = readonly [number, number, number];

/** 粒子云累加器: 每个粒子带位置/颜色/尺寸/种类/进度与散开目标 */
interface Cloud {
  add(x: number, y: number, z: number, col: RGB, size: number, kind: number, extra?: number): void;
  finish(): CloudData;
}

interface CloudData {
  position: Float32Array;
  ink: Float32Array;
  trait: Float32Array;
  nova: Float32Array;
}

function cloud(rand: () => number): Cloud {
  const pos: number[] = [];
  const colors: number[] = [];
  const data: number[] = [];
  const nova: number[] = [];
  return {
    add(x, y, z, col, size, kind, extra = rand()) {
      pos.push(x, y, z);
      colors.push(...col);
      data.push(size, rand(), kind, extra);
      nova.push(...nebulaPosition(rand));
    },
    finish() {
      return {
        position: Float32Array.from(pos),
        ink: Float32Array.from(colors),
        trait: Float32Array.from(data),
        nova: Float32Array.from(nova),
      };
    },
  };
}

interface Bauble {
  pos: [number, number, number];
  color: RGB;
  size: number;
  nova: [number, number, number];
  phase: number;
}

interface TreeData {
  needles: CloudData;
  dust: CloudData;
  bulbs: CloudData;
  ribbon: CloudData;
  baubles: Bauble[];
}

const snow: RGB = [0.91, 0.961, 1];
const champagne: RGB = [1, 0.81, 0.54];
const pearl: RGB = [1, 0.931, 0.836];
const glacial: RGB = [0.43, 0.715, 1];
const moon: RGB = [0.675, 0.832, 1];
const rose: RGB = [1, 0.711, 0.74];

const shade = (a: RGB, b: RGB, t: number, gain = 1): RGB => [
  mix(a[0], b[0], t) * gain,
  mix(a[1], b[1], t) * gain,
  mix(a[2], b[2], t) * gain,
];
const profile = (h: number): number => 0.014 + 2.23 * pow(1 - clamp(h), 0.94);
const height = (h: number): number => 0.34 + h * 5.62;

function colorAt(h: number, t: number): RGB {
  const cool = shade(glacial, snow, 0.17 + t * 0.68);
  return shade(cool, shade(pearl, champagne, t * 0.68), smooth(0.53, 0.99, h) * 0.89);
}

/** 银白水晶树全部粒子数据 */
function crystalTree(seed = 19981225): TreeData {
  const r = random(seed);
  const needles = cloud(r);
  const dust = cloud(r);
  const bulbs = cloud(r);
  const ribbon = cloud(r);
  const baubles: Bauble[] = [];

  for (let i = 0; i < 58000; i++) {
    const h = pow(r(), 1.52);
    const a = TAU * r();
    const band = TAU * (17.8 * h + 0.083 * sin(a * 2 + 0.46 * h) + 0.066 * sin(6.6 * h)) + a;
    const fold = 0.5 + 0.5 * cos(band);
    const size = profile(h);
    const rad = size * (0.59 + 0.4 * sqrt(r()) + 0.114 * (fold - 0.5)) * (0.994 + 0.042 * sin(4 * a + h * 18));
    const y = height(h) + (0.026 + 0.081 * (1 - h)) * (r() - 0.55);
    const light = (0.15 + 0.6 * fold ** 2 + 0.28 * r()) * (0.85 + 0.21 * h);
    const c = shade(glacial, colorAt(h, r()), 0.17 + 0.74 * r(), light);
    needles.add(rad * cos(a), y, rad * sin(a), c, 0.48 + 1.12 * r() ** 2, 0);
  }

  for (let i = 0; i < 39500; i++) {
    const t = r() ** 1.47;
    const a = TAU * (0.36 - 17.8 * t);
    const drift = r() + r() + r() - 1.5;
    const h = clamp(t + 0.013 * drift - 0.0046 * sin(a * 2 + 0.46 * t) - 0.0037 * sin(6.6 * t));
    const radius = profile(h);
    const fill = r();
    const surface = 0.956 + 0.042 * sin(4 * a + t * 18) + 0.025 * sin(1.62 * a);
    const rad = radius * (surface + (fill < 0.45 ? 0.089 * drift : 0.159 * (r() + r() - 1) - 0.17 * r() ** 2));
    const y = height(h) + (r() + r() - 1) * (0.026 + 0.037 * (1 - t));
    const p = r();
    const color = p < 0.041 ? rose : p < 0.166 ? champagne : colorAt(h, r());
    const gain = fill < 0.26 ? 0.63 + 0.48 * r() : 0.34 + 0.51 * r();
    dust.add(
      rad * cos(a),
      y,
      rad * sin(a),
      [color[0] * gain, color[1] * gain, color[2] * gain],
      0.61 + 1.54 * r() ** 2.9,
      p < 0.166 ? 2 : 1,
    );
  }

  for (let i = 0; i < 9900; i++) {
    const h = r() ** 1.36;
    const a = TAU * r();
    const radius = profile(h);
    const halo = r() > 0.69;
    const rad = halo ? radius * (0.9 + 0.51 * r() ** 3) + 0.21 * r() ** 2 : radius * sqrt(r());
    const y = height(h) + (0.052 + 0.23 * (1 - h)) * (r() - 0.5);
    const color = r() < 0.18 ? (r() < 0.47 ? rose : champagne) : colorAt(h, r());
    const s = 0.58 + r() ** 2.9 * 1.72;
    dust.add(rad * cos(a), y, rad * sin(a), color, s, halo ? 1 : 2);
    if (i % 26 === 0) {
      bulbs.add(rad * cos(a), y, rad * sin(a), color, 1.46 + 2.32 * r() ** 2, halo ? 6 : 3);
    }
  }

  // 一条银色主彩带 + 一条香槟细线
  for (let strand = 0; strand < 2; strand++) {
    const count = strand ? 6390 : 9380;
    for (let i = 0; i < count; i++) {
      const u = i / (count - 1);
      const a = TAU * (u * (strand ? 6.63 : 7.24) + (strand ? 0.19 : 0.67));
      const h = 1 - 0.991 * u;
      const long = strand ? 0.985 : 1.134;
      const rad =
        profile(h) * (long + 0.045 * sin(2.24 * a - 0.96)) + (0.047 + 0.116 * u) * (0.67 + 0.38 * cos(0.924 * a));
      const x = rad * cos(a);
      const z = rad * sin(a);
      const y = height(h) + 0.141 - 0.079 * u + (0.031 + u * 0.091) * sin(2.04 * a - 0.67 * u);
      const col = strand ? shade(champagne, pearl, 0.56) : shade(moon, snow, 0.81);
      ribbon.add(x, y, z, col, strand ? 0.9 : 1.19, strand ? 5 : 4, u);
      if (strand && i % 3 === 0) {
        const offset = (r() + r() - 1) * (0.031 + 0.19 * u);
        dust.add(x + offset, y + offset * 0.48, z - offset, shade(champagne, snow, r()), 0.71 + 1.3 * r() ** 2, 2);
      }
      if (strand && i % 99 === 0) bulbs.add(x, y, z, col, 1.9 + r() ** 2 * 1.08, 3, u);
    }
  }

  // 玻璃球: 保持物理间距
  for (let i = 0; i < 1000 && baubles.length < 48; i++) {
    const h = 0.054 + 0.834 * r() ** 1.31;
    const a = r() * TAU;
    const rad = profile(h) * (1.02 + 0.108 * r());
    const size = (0.052 + 0.065 * r() ** 1.6) * (1 - 0.4 * h);
    const pos: [number, number, number] = [rad * cos(a), height(h), rad * sin(a)];
    if (baubles.some((b) => Math.hypot(...pos.map((x, i) => x - b.pos[i])) < 2.17 * (size + b.size))) continue;
    const color = [champagne, moon, rose, snow, glacial, pearl, champagne][baubles.length % 7];
    const angle = r() * TAU;
    const vertical = 2 * r() - 1;
    const d = 2.61 + 6.64 * r();
    const planar = d * sqrt(1 - vertical * vertical);
    const nova: [number, number, number] = [planar * cos(angle), d * vertical, planar * sin(angle)];
    baubles.push({ pos, color, size, nova, phase: r() });
  }

  // 地面轨道尘 + 倒影冠层
  for (let i = 0; i < 6750; i++) {
    const ring = i < 2800 ? 0 : i < 4700 ? 1 : 2;
    const a = r() * TAU;
    const y = 0.014 + 0.025 * r();
    const rad = [2.59, 2.84, 3.37][ring] + (r() + r() - 1) * [0.028, 0.097, 0.11][ring];
    const col = shade(moon, pearl, r(), [0.74, 0.39, 0.36][ring]);
    dust.add(rad * cos(a), y, rad * sin(a), col, 0.64 + 1.14 * r() ** 2, 7);
  }
  for (let i = 0; i < 8100; i++) {
    const t = r() ** 1.55;
    const a = r() * TAU;
    const rad = profile(t * 0.31) * sqrt(r()) * (0.94 + 0.145 * sin(40 * t + a));
    const col = shade(glacial, snow, r(), (0.28 + 0.28 * r()) * (1 - t) ** 1.4);
    const x = rad * cos(a) + 0.087 * sin(t * 116 + a);
    dust.add(x, -0.043 - 1.26 * t, rad * sin(a), col, 0.73 + 1.06 * r(), 7);
  }

  return { needles: needles.finish(), dust: dust.finish(), bulbs: bulbs.finish(), ribbon: ribbon.finish(), baubles };
}

// #region Shader 源码

const GLOBALS = `
  uniform float clock,wind,grow,shrink,spread,warmth,flash,pixel,rise,beat,angle,silver;
  uniform vec3 starPosition;
  uniform vec2 screen;
  mat2 spin(float a) { float s=sin(a),c=cos(a);return mat2(c,s,-s,c); }
  float sat(float a){return clamp(a,0.,1.);}
`;

const DISPERSAL = `
  float germinate(vec3 p,float seed){
    float layer=clamp(p.y*.167,0.,1.);
    return smoothstep(0.,1.,(grow-layer*.974-.105*seed)*4.8);
  }
  vec3 body(vec3 p,vec3 cosmic,float seed,float flower){
    if(flower<1.){
      float f=pow(flower,.69);
      p.xz=spin((1.-f)*(3.1+seed*1.5))*p.xz;
      p=mix(starPosition,p,f);
      p.y+=sin(flower*3.14159)*(.1+.27*seed);
    }
    if(spread>.0001){
      float travel=spread+(.93*seed-.465)*spread*(1.-spread);
      float arch=4.*travel*(1.-travel);
      float r=length(cosmic);
      vec3 gas=cosmic;
      gas.xz=spin(-wind*.041+.052*sin(.49*wind+.21*r)+.027*sin(71.*seed))*gas.xz;
      gas.xy=spin(.043*sin(.19*wind+.31*r))*gas.xy;
      gas+=vec3(sin(33.*seed+wind*.52),sin(seed*31.41+wind*.63),cos(seed*29.+wind*.47))*.054;
      gas.y+=3.19;
      p.xz=spin(arch*(.19+seed*.77))*p.xz;
      p.y+=arch*(seed-.5)*.47;
      p=mix(p,gas,travel);
    }
    return p;
  }
`;

const PINE_VERTEX =
  GLOBALS +
  DISPERSAL +
  `
  attribute vec3 ink, nova;
  attribute vec4 trait;
  varying vec3 vInk;
  varying float vAlpha;
  varying float vTwinkle;
  varying float vKind;
  varying float vBokeh;
  void main(){
    float phase=trait.y*6.283185,u=trait.w,kind=trait.z;
    float f=germinate(position,trait.y);
    vec3 p=body(position,nova,trait.y,f);
    if(kind==6.||(kind==7.&&silver<.5)) {
      p.y+=sin(wind*.69+phase)*.075*f;
      p.xz=spin(.03*sin(wind*.41+phase))*p.xz;
    }
    if(kind==7.&&silver>.5&&position.y<0.){
      p.x+=.063*sin(31.*position.y+wind*.72+position.z)*(1.-spread);
    }
    vec4 mv=modelViewMatrix*vec4(p,1.);
    gl_Position=projectionMatrix*mv;
    float depth=16.5/max(4.6,-mv.z);
    float nearSide=smoothstep(-2.1,1.8,16.5+mv.z);
    float freq=1.38+u*2.39;
    float pulse=.5+.5*sin(wind*freq+phase*4.+sin(wind*1.9+phase)*1.2);
    float tw=pow(pulse,7.);
    float size=trait.x*pixel*depth;
    float a=smoothstep(.085,.67,f);
    vec3 c=ink;
    float shimmer=(1.-f)*a;
    c=mix(c,mix(vec3(1.,.8,.44),vec3(1.,.93,.83),silver),shimmer*1.63);
    float back=mix(.22,1.,nearSide);
    vBokeh=0.;
    #ifdef CRYSTAL
    if(kind<.5){
      a*=(.183+.21*tw+.171*pulse)*(.32+.68*nearSide);
      c*=vec3(.81,.936,1.24);
      size*=1.06+.38*tw;
    }else if(kind<2.5||kind==7.){
      a*=(.412+.88*tw+.19*pulse)*(.31+.69*back);
      c*=mix(vec3(.817,.956,1.13),vec3(1.),smoothstep(.3,5.03,position.y));
      size*=1.+.52*tw;
      if(kind==7.)a*=.85;
    }else if(kind==3.||kind==6.){
      a*=(.45+.44*tw+.29*beat)*(.27+.73*nearSide);
      if(kind==6.)a*=.37+1.62*tw;
      size*=7.46+5.7*tw;
    }else{
      float runner=fract(u+wind*.069);
      float wave=exp(-pow(abs(runner-.5)*18.,2.));
      a*=(kind==4.?.56:.33)*(.52+.48*nearSide)*(.32+.73*sqrt(u));
      size*=1.13+.29*wave;
      c*=1.+wave*.76;
    }
    float tip=smoothstep(3.55,6.03,position.y);
    if(kind<2.5)a*=1.-.92*tip*tip;
    else a*=1.-.51*tip;
    float resolution=clamp(min(screen.y/810.,screen.x/432.)/pixel,.42,1.);
    a*=pow(resolution,1.58);
    #endif
    if(spread>0.){
      float transition=smoothstep(0.,.82,spread);
      float distanceToEye=-mv.z;
      float front=smoothstep(-7.,6.9,16.5+mv.z);
      float radius=length(nova);
      float edge=smoothstep(.1,3.25,radius);
      float mobile=smoothstep(.94,1.65,screen.y/screen.x);
      float lit=.28+.72*front;
      float scatterLight=(.41+.83*tw+.21*pulse)*lit;
      float baseSize=(.83+1.31*trait.y*trait.y)*(.97+.58*tw);
      vec3 farIce=mix(vec3(.54,.77,1.),vec3(.932,.957,1.),front);
      vec3 sun=mix(vec3(1.,.709,.348),vec3(1.,.811,.634),silver);
      vec3 roseD=vec3(1.,.492,.698);
      float tint=fract(trait.y*133.419);
      vec3 dust=tint<.16?roseD:tint<.36?sun:farIce;
      dust=mix(mix(sun,vec3(1.),.19),dust,smoothstep(.99,3.91,radius));
      if(kind==3.||kind==6.){
        baseSize=(18.+24.*trait.y)*(1.+tw*.6);
        scatterLight=(.65+1.14*tw+.24*pulse)*lit;
        dust=mix(dust,vec3(1.),.41);
      } else if(kind<.5){
        scatterLight*=.42;
        baseSize*=.84;
      }
      scatterLight*=mix(.145,1.22,edge)*mix(1.,.73,mobile);
      float outer=smoothstep(3.,9.4,radius);
      scatterLight*=1.-.56*outer;
      float close=smoothstep(3.8,8.8,16.5+mv.z);
      float lens=step(.93,fract(trait.y*58.217))*(1.-step(2.5,kind));
      float outOfFocus=close*lens;
      vBokeh=outOfFocus*transition;
      baseSize+=outOfFocus*(3.2+2.72*pulse);
      scatterLight*=1.-.64*outOfFocus;
      scatterLight*=smoothstep(3.9,7.,distanceToEye);
      a=mix(a,scatterLight,transition);
      c=mix(c,dust,transition);
      size=mix(size,pixel*baseSize*pow(depth,1.34),transition);
    }
    vAlpha=a*min(1.,size*size)*(1.+.19*flash);
    vInk=c;
    vTwinkle=tw;
    vKind=kind;
    gl_PointSize=clamp(size,1.,pixel*122.);
    if(a<.003) gl_Position=vec4(3.,3.,3.,1.);
  }
`;

const PINE_FRAGMENT = `
  varying vec3 vInk;
  varying float vAlpha,vTwinkle,vKind,vBokeh;
  void main(){
    vec2 uv=gl_PointCoord*2.-1.;
    float d=dot(uv,uv);
    if(d>1.)discard;
    if(vBokeh>.02){
      float disc=(.39+.17*smoothstep(.16,.6,d))*(1.-smoothstep(.58,1.,d));
      float sharp=1.-smoothstep(.06,.9,d);
      gl_FragColor=vec4(vInk,vAlpha*mix(sharp,disc,sqrt(vBokeh)));
      return;
    }
    #ifdef BULBS
      float r=sqrt(d);
      vec2 axis=abs(uv);
      float rays=pow(max(0.,1.-min(axis.x,axis.y)*95.),1.3)*pow(1.-r,2.);
      float halo=exp(-5.3*r)*.46+exp(-14.*r)*.8;
      float hot=1.-smoothstep(.025,.125,r);
      float glint=rays*(.13+vTwinkle*1.32);
      vec3 col=vInk*(halo+glint+hot*.68)+vec3(1.,.921,.76)*hot*.59;
      gl_FragColor=vec4(col,vAlpha);
    #else
      gl_FragColor=vec4(vInk,vAlpha*(1.-smoothstep(.05,.96,d)));
    #endif
  }
`;

const V_ATMOSPHERE =
  GLOBALS +
  `
  attribute vec4 trait;
  varying float glow,ray,softness;
  varying vec3 hue;
  void main(){
    float seed=trait.x;
    float depth=trait.y;
    float phase=trait.z;
    float size=trait.w;
    vec2 p=position.xy;
    vec2 aspect=vec2(screen.y/screen.x,1.);
    #ifdef FLAKES
      float speed=.025+.116*depth*depth;
      float t=wind*(.52+.48*seed);
      p.y=fract(p.y-t*speed);
      p.x=fract(p.x+(.023*sin(.69*t+phase)+.03*sin(.73*p.y+phase+t*.46)+t*.012)*aspect.x);
      p=p*1.084-.042;
      float focus=1.-smoothstep(.69,.994,depth);
      float a=.48+.5*focus;
      glow=(.47+.42*sin(t*1.24+phase)*sin(t*1.24+phase))*a*(.53+.47*seed);
      softness=.39+.61*(1.-focus);
      hue=mix(vec3(.63,.794,.99),vec3(1.),seed);
      ray=0.;
      gl_PointSize=max(1.,pixel*(1.48+depth*depth*5.+(1.-focus)*10.)*(.65+.8*size));
    #else
      float tw=.5+.5*sin(wind*(.8+phase*.23)+phase*3.);
      glow=(.28+.51*tw)*(.49+seed*.75);
      hue=mix(vec3(.514,.743,1.),vec3(1.,.886,.648),depth*depth);
      ray=step(.94,size);
      softness=.1;
      gl_PointSize=max(1.,pixel*(1.28+size*size*2.65+ray*(8.+tw*9.)));
    #endif
    gl_Position=vec4(p*2.-1.,.93,1.);
  }
`;

const F_ATMOSPHERE = `
  varying float glow,ray,softness;
  varying vec3 hue;
  void main(){
    vec2 p=abs(gl_PointCoord*2.-1.);
    float d=dot(p,p);
    if(d>1.)discard;
    float a=1.-smoothstep(.14*(1.-softness),1.-.22*softness,d);
    if(ray>.5){
      a=exp(-d*94.)+pow(1.-smoothstep(0.,.086,min(p.x,p.y)),2.)*pow(1.-sqrt(d),1.45)+exp(-d*7.)*.22;
    }
    if(softness>.35) a=mix(a,exp(-d*3.4),.83);
    gl_FragColor=vec4(hue,glow*a);
  }
`;

const SCREEN_VERTEX = `
  varying vec2 vUv;
  void main(){
    vUv=uv;
    gl_Position=vec4(position.xy,0.,1.);
  }
`;

const SKY_FRAGMENT =
  GLOBALS +
  `
  varying vec2 vUv;
  uniform float portrait, intensity;
  uniform vec2 floorPoint;
  // 程序化极光夜空, 替代原 polar-night.png 图集: 深蓝夜幕 + 绿紫极光帘幕 + 星点.
  // night.g>night.r 保留 polarLight 里 shimmer 对极光绿的驱动语义.
  vec3 nightSky(vec2 p,vec2 tc){
    float t=wind*.16;
    vec3 sky=mix(vec3(.006,.011,.029),vec3(.019,.031,.068),sat(tc.y));
    // 天顶冷蓝渐深, 地平线附近微亮
    sky+=vec3(.010,.019,.041)*exp(-abs(tc.y-.30)*7.);
    // 极光帘幕: 与 polarLight 同款曲线, 绿主紫辅
    float curve=.816+.08*sin(4.4*tc.x+t*.8)+.047*sin(8.3*tc.x-t*.58)+.025*cos(16.2*tc.x+t);
    float u=tc.x+.036*sin(tc.x*19.+t*.6)+.028*sin(t+7.1*tc.x)+tc.y*.079;
    float ray=sin(530.*u+t)+.68*sin(261.*u+t*1.9)+.92*cos(125.*u-t);
    float f=tc.y-curve;
    float curtain=smoothstep(-.055,.02,f)*exp(-abs(f)*10.5);
    curtain*=.62+.28*ray+.18*sin(73.*u+t);
    vec3 aurora=mix(vec3(.02,.15,.12),vec3(.11,.055,.19),smoothstep(.0,.14,f));
    sky+=aurora*curtain*.30;
    // 星点: 网格 hash + 亚像素圆形衰减, 仅上半夜幕, 细弱不抢树体
    vec2 grid=tc*vec2(170.,105.);
    vec2 cell=floor(grid);
    float h=fract(sin(dot(cell,vec2(127.1,311.7)))*43758.5453);
    float d=length(fract(grid)-.5);
    float star=step(.9915,h)*exp(-d*d*46.)*(.35+.5*fract(h*91.7));
    sky+=vec3(.46,.55,.72)*star*smoothstep(.2,.55,tc.y);
    return sky;
  }
  vec3 polarLight(vec2 p,vec3 night){
    float x=p.x;
    float t=wind*.16;
    float mask=smoothstep(.55,.96,p.y);
    float curve=.816+.08*sin(4.4*x+t*.8)+.047*sin(8.3*x-t*.58)+.025*cos(16.2*x+t);
    float u=x+.036*sin(x*19.+t*.6)+.028*sin(t+7.1*x)+p.y*.079;
    float ray=sin(530.*u+t)+.68*sin(261.*u+t*1.9)+.92*cos(125.*u-t);
    float f=p.y-curve;
    float arc=smoothstep(-.047,.018,f)*exp(-abs(f)*12.5);
    float sheet=arc*(.67+.102*ray+.15*sin(73.*u+t));
    float shimmer=clamp((night.g-night.r)*2.,0.,1.);
    vec3 band=mix(vec3(.025,.39,.335),vec3(.19,.13,.46),smoothstep(.03,.16,f));
    return (night*(1.+(.16*sin(u*31.+t*2.2)+.077*ray)*shimmer*mask)
      +band*sheet*.42*mask);
  }
  void main(){
    vec2 p=vUv;
    vec2 tc=p;
    float aspect=screen.x/screen.y;
    // Silver 冷色调: 极光夜景 + 雪地反光
    float ref=portrait>.5?.52:1.78;
    tc.x=.5+(tc.x-.5)*clamp(aspect/ref,.82,1.);
    float horizon=portrait>.5?.348:.26;
    tc.y=p.y<floorPoint.y?p.y*horizon/floorPoint.y:
      horizon+(p.y-floorPoint.y)*(1.-horizon)/(1.-floorPoint.y);
    vec3 landscape=nightSky(p,tc);
    vec3 baseColor=polarLight(p,landscape)*vec3(.46,.63,.69);
    baseColor*=.58+.42*smoothstep(0.,.45,p.y);
    baseColor*=1.-.26*exp(-7.*abs(p.x-.5));
    baseColor+=vec3(.004,.013,.032);
    vec2 groundUV=(p-floorPoint)*vec2(aspect,1.);
    float d=length(groundUV*vec2(1.,5.35));
    vec2 axis=groundUV-vec2(0.,.29);
    float light=smoothstep(.02,.53,grow)*(1.-spread);
    vec3 pool=vec3(.56,.74,1.)*(.18*exp(-d*7.)+.035*exp(-abs(d-.19)*21.));
    vec3 haze=vec3(.069,.083,.15)*exp(-5.3*length(axis*vec2(1.36,.69)));
    baseColor+=(pool+haze)*light;
    baseColor+=vec3(.17,.24,.39)*exp(-d*9.)*(rise+flash);
    baseColor+=vec3(.11,.085,.14)*spread*exp(-6.1*length(axis));
    gl_FragColor=vec4(baseColor,1.);
  }
`;

const GLOW_REDUCE = `
  varying vec2 vUv;
  uniform sampler2D source;
  uniform vec2 texel;
  uniform float threshold;
  vec3 fetchGlow(vec2 p){
    vec3 c=texture2D(source,p).rgb;
    float b=dot(c,vec3(.276,.55,.174));
    return c*smoothstep(threshold-.08,threshold+.24,b);
  }
  void main(){
    vec2 xy=texel*.726;
    vec3 sum=fetchGlow(vUv+xy)+fetchGlow(vUv-xy)
      +fetchGlow(vUv+vec2(xy.x,-xy.y))+fetchGlow(vUv+vec2(-xy.x,xy.y));
    gl_FragColor=vec4(sum*.25,1.);
  }
`;

const GLOW_FINISH = `
  varying vec2 vUv;
  uniform sampler2D source,l1,l2,l3,l4,l5;
  uniform float strength;
  void main(){
    vec3 base=texture2D(source,vUv).rgb;
    vec3 g=texture2D(l1,vUv).rgb*.22+texture2D(l2,vUv).rgb*.34+
      texture2D(l3,vUv).rgb*.54+texture2D(l4,vUv).rgb*.56+texture2D(l5,vUv).rgb*.57;
    vec3 color=base+g*strength*(1.-base*.71);
    color+=(fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.005837))))-.5)*.004;
    gl_FragColor=vec4(color,1.);
  }
`;

const PLUME_VERTEX =
  GLOBALS +
  `
  varying float light;
  void main(){
    float t=fract(clock*(.55+.59*position.x)+position.y);
    float a=clock*4.3-t*7.2+position.z*3.7;
    float rad=.08+position.z*.25+t*.72;
    vec3 offset=vec3(rad*cos(a),-t*t*1.5+.088*sin(a),rad*sin(a));
    vec3 p=starPosition+offset;
    gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
    gl_PointSize=max(1.,pixel*(1.-.6*t)*(1.+position.z*4.));
    light=(1.-t)*rise*(.256+position.x*.76);
  }
`;

const PLUME_FRAGMENT =
  GLOBALS +
  `
  varying float light;
  void main(){
    vec2 q=gl_PointCoord*2.-1.;
    gl_FragColor=vec4(mix(vec3(1.,.74,.325),vec3(.86,.925,1.),silver),light*exp(-3.9*dot(q,q)));
  }
`;

const JEWEL_VERTEX =
  GLOBALS +
  DISPERSAL +
  `
  attribute vec3 offset,glass,nova;
  attribute vec2 measure;
  varying vec3 vNormal,vView,vColor;
  varying float phase;
  void main(){
    float grown=germinate(offset,measure.y);
    vec3 mid=body(offset,nova,measure.y,grown);
    float scale=measure.x*(1.-spread*.24)*smoothstep(.44,1.,grown);
    scale*=smoothstep(3.9,6.4,-(modelViewMatrix*vec4(mid,1.)).z);
    vec3 local=position;
    vColor=glass;
    vec4 mv=modelViewMatrix*vec4(mid+local*scale,1.);
    gl_Position=projectionMatrix*mv;
    vNormal=normalize(normalMatrix*normal);
    vView=-mv.xyz;
    phase=measure.y;
  }
`;

const JEWEL_FRAGMENT =
  GLOBALS +
  `
  varying vec3 vNormal,vView,vColor;
  varying float phase;
  float glint(vec3 n, vec3 h, float p){
    return pow(max(0.,dot(n,normalize(h))),p);
  }
  void main(){
    vec3 n=normalize(vNormal);
    vec3 v=normalize(vView);
    vec3 r=reflect(-v,n);
    vec3 top=vec3(.39,.69,1.);
    vec3 bottom=vec3(.39,.27,.2);
    float fresnel=pow(1.-clamp(dot(v,n),0.,1.),2.6);
    float rim=pow(1.-abs(dot(v,n)),1.17);
    float side=glint(n,vec3(-.49,.68,.32),1.65);
    vec3 albedo=vColor*(.21+.36*n.y+.43*side+.48*pow(1.-abs(n.y),2.));
    albedo+=vColor*glint(n,vec3(.19,-.6,.72),4.)*.72;
    float strip=exp(-abs(r.y+.39)*6.7);
    vec3 tint=albedo+mix(bottom,top,smoothstep(-.5,.5,r.y))*(.16*strip+.43*fresnel);
    tint+=rim*(vec3(.29,.22,.128)+.35*vColor);
    tint+=vec3(1.,.96,.84)*(1.76*glint(n,vec3(-.36,.52,1.),65.)+
      .81*glint(n,vec3(.6,.34,.84),110.)+.4*glint(n,vec3(-.36,.52,1.),11.));
    tint+=vec3(.45,.78,.99)*glint(n,vec3(.69,-.221,.34),23.)*.74;
    float reflection=sin(phase*115.+atan(r.x,r.z)*11.+wind*.38);
    tint+=vec3(1.,.71,.29)*pow(abs(reflection),21.)*exp(-abs(r.y+.09)*17.);
    tint=mix(tint,tint*.72+vec3(.045,.057,.087)*fresnel,silver);
    gl_FragColor=vec4(tint,1.);
  }
`;

const STAR_VERTEX = `
  varying float brightness;
  attribute float shade;
  void main(){
    vec3 n=normalize(normalMatrix*normal);
    brightness=shade*(.66+.41*abs(dot(n,normalize(vec3(-.31,.5,.76)))));
    gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
  }
`;

const STAR_FRAGMENT =
  GLOBALS +
  `
  varying float brightness;
  void main(){
    vec3 color=mix(vec3(.94,.379,.041),vec3(1.,.94,.69),smoothstep(.52,1.31,brightness));
    color=mix(color,vec3(.98,.983,1.)*(.76+.29*brightness),silver);
    gl_FragColor=vec4(color+vec3(flash*.22),1.);
  }
`;

const CORONA_VERTEX =
  GLOBALS +
  `
  varying vec2 vP;
  void main(){
    vec4 mv=modelViewMatrix*vec4(0.,0.,0.,1.);
    mv.xy+=position.xy*(1.69+flash*.98+silver*.24);
    gl_Position=projectionMatrix*mv;
    vP=position.xy;
  }
`;

const CORONA_FRAGMENT =
  GLOBALS +
  `
  varying vec2 vP;
  float crossStar(vec2 p,float sharp){
    p=abs(p);
    float ray=min(p.x,p.y);
    return exp(-ray*sharp)*exp(-length(p)*5.8);
  }
  void main(){
    float d=length(vP);
    // Silver 冷色星芒
    vec2 q=spin(.36*sin(wind*.85)+rise*wind*.57)*vP;
    float halo=.295*exp(-d*4.9)+.51*exp(-d*13.)+1.2*exp(-d*d*198.);
    float star=crossStar(q,131.)*2.72+crossStar(spin(.78)*q,236.)*.58;
    float line=exp(-abs(vP.y)*283.)*exp(-abs(vP.x)*2.1);
    float a=(halo+star+line*.57)*(.89+.11*sin(wind*2.84)+flash*.9+.19*rise);
    gl_FragColor=vec4(mix(vec3(.726,.814,1.),vec3(1.,.97,.886),exp(-d*5.)),
      a*(1.-smoothstep(.69,1.,d))*(1.-.72*spread));
  }
`;

const GIFT_VERTEX =
  GLOBALS +
  `
  attribute vec3 ink,anchor;
  attribute float silk;
  varying vec3 surface,normalV,pos;
  varying float satin;
  void main(){
    float k=smoothstep(1.017,1.218,grow+(abs(anchor.x)-1.94)*.165);
    k*=1.-smoothstep(.01,.46,spread);
    vec3 p=anchor+(position-anchor)*k;
    vec4 mv=modelViewMatrix*vec4(p,1.);
    gl_Position=projectionMatrix*mv;
    if(k<.005) gl_Position=vec4(3.,3.,3.,1.);
    vec3 wrap=ink.g<.1?vec3(.85,.54,.63):ink.r<.1?vec3(.45,.62,.77):vec3(.92,.773,.583);
    vec3 winter=mix(wrap,vec3(.984,.896,.772),silk);
    surface=mix(ink,winter*.79,silver);
    normalV=normalMatrix*normal;
    pos=-mv.xyz;
    satin=silk;
  }
`;

const GIFT_FRAGMENT =
  GLOBALS +
  `
  varying vec3 surface,normalV,pos;
  varying float satin;
  void main(){
    vec3 n=normalize(normalV)*(gl_FrontFacing?1.:-1.);
    vec3 view=normalize(pos);
    vec3 key=normalize(vec3(.59*sign(pos.x),.63,.46));
    float lit=.55+.48*max(dot(n,key),0.)+.17*n.y;
    float edge=pow(1.-abs(dot(n,view)),3.);
    float glint=pow(max(0.,dot(n,normalize(view+key))),13.);
    float fabric=.95+.05*sin(313.*pos.x+pos.y*287.);
    vec3 c=surface*lit*fabric;
    c+=vec3(.15,.196,.27)*edge+vec3(.052,.041,.08);
    c+=satin*(surface*.08+vec3(1.,.901,.62)*(.064+.46*glint));
    c=c*.906+vec3(.067,.049,.043)*max(n.y,0.)+vec3(1.,.77,.4)*(.041*beat+.038*flash);
    gl_FragColor=vec4(c*(1.-.13*silver),1.);
  }
`;

const GIFT_SHADOW_FRAGMENT =
  GLOBALS +
  `
  varying vec2 p;
  void main(){
    float a=(1.-smoothstep(.16,1.,dot(p,p)))*smoothstep(1.04,1.24,grow);
    gl_FragColor=vec4(.018,.031,.053,.72*a*(1.-smoothstep(.01,.47,spread)));
  }
`;

// #endregion

// #region 阶段机

interface Pose {
  grow: number;
  shrink: number;
  star: [number, number, number];
  spin: number;
  turn: number;
  flash: number;
  rising: number;
  warmth: number;
}

function choreography(t: number | null): Pose {
  if (t === null || t >= SHOW_SECONDS) {
    return {
      grow: 1.32,
      star: [0, STAR_Y, 0],
      spin: 0,
      turn: 0,
      flash: 0,
      rising: 0,
      warmth: t === null ? 0.43 : 1,
      shrink: 0,
    };
  }
  const fall = smooth(0, 1.32, t);
  const rise = smooth(1.9, 8.86, t);
  const glow = smooth(1.15, 1.74, t) - smooth(1.86, 2.6, t);
  const sweep = sin(PI * rise);
  const theta = 2 * PI * (2.6 * rise - 0.15);
  const orbit = 0.52 * sweep * (1 - 0.45 * rise);
  const sy = mix(STAR_Y, 0.68, fall) + rise * (STAR_Y - 0.68);
  const grow = t < 1.65 ? 1.32 * (1 - fall) : 1.32 * smooth(2.18, 9.32, t);
  const flash = smooth(8.43, 8.97, t) - smooth(8.97, 9.6, t);
  return {
    grow,
    shrink: t < 1.65 ? fall : 0,
    star: [cos(theta) * orbit, sy, sin(theta) * orbit],
    spin: TAU * (smooth(0, 1.8, t) + 2 * smooth(1.55, 9.35, t)),
    turn: TAU * (0.36 * fall + 0.64 * smooth(1.35, 9.46, t)),
    flash: flash + 0.55 * glow,
    rising: smooth(0.4, 1.37, t) * (1 - smooth(8.38, 9.5, t)),
    warmth: 0.43 + 0.57 * fall,
  };
}

/** 取景: 依据画布宽高算出相机中心与视野 */
function framing(width: number, height: number) {
  const aspect = width / height;
  const phone = aspect < 0.83;
  const small = height < 560;
  const base = small ? 0.67 : phone ? 0.665 : 0.706;
  const top = small ? 0.125 : phone ? 0.146 : 0.112;
  const viewHeight = Math.max(STAR_Y / (base - top), 5.46 / aspect);
  const cy = (base - 0.5) * viewHeight;
  return {
    aspect,
    phone,
    base,
    cy,
    fov: (Math.atan(viewHeight / (CAMERA * 2)) * 360) / PI,
  };
}
type Framing = ReturnType<typeof framing>;

// #endregion

// #region 五层 bloom 金字塔

class Glow {
  private readonly renderer: WebGLRenderer;
  private readonly main: WebGLRenderTarget;
  private readonly mips: WebGLRenderTarget[];
  private readonly camera: OrthographicCamera;
  private readonly screen: Scene;
  private readonly pass: ShaderMaterial;
  private readonly composite: ShaderMaterial;
  private readonly plane: Mesh;

  constructor(renderer: WebGLRenderer) {
    this.renderer = renderer;
    this.main = new WebGLRenderTarget(4, 4, { depthBuffer: true });
    this.mips = Array.from({ length: 5 }, () => new WebGLRenderTarget(2, 2, { depthBuffer: false }));
    this.camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.screen = new Scene();
    const opts = { vertexShader: SCREEN_VERTEX, depthTest: false, depthWrite: false };
    this.pass = new ShaderMaterial({
      ...opts,
      fragmentShader: GLOW_REDUCE,
      uniforms: {
        source: { value: null },
        threshold: { value: 0 },
        texel: { value: new Vector2() },
      },
    });
    this.composite = new ShaderMaterial({
      ...opts,
      fragmentShader: GLOW_FINISH,
      uniforms: {
        source: { value: this.main.texture },
        strength: { value: 1 },
        ...Object.fromEntries(this.mips.map((m, i) => [`l${i + 1}`, { value: m.texture }])),
      },
    });
    this.plane = new Mesh(new PlaneGeometry(2, 2), this.pass);
    this.plane.frustumCulled = false;
    this.screen.add(this.plane);
  }

  resize(w: number, h: number): void {
    this.main.setSize(w, h);
    this.mips.forEach((m, i) =>
      m.setSize(Math.max(1, Math.round(w / 2 ** (i + 1))), Math.max(1, Math.round(h / 2 ** (i + 1)))),
    );
  }

  draw(scene: Scene, camera: PerspectiveCamera, strength: number): void {
    const gpu = this.renderer;
    gpu.setRenderTarget(this.main);
    gpu.render(scene, camera);
    this.plane.material = this.pass;
    let src = this.main;
    const u = this.pass.uniforms;
    for (let i = 0; i < this.mips.length; i++) {
      u.source.value = src.texture;
      u.texel.value.set(1 / src.width, 1 / src.height);
      u.threshold.value = i === 0 ? 0.56 : -0.3;
      const target = this.mips[i];
      gpu.setRenderTarget(target);
      gpu.render(this.screen, this.camera);
      src = target;
    }
    this.composite.uniforms.strength.value = strength;
    this.plane.material = this.composite;
    gpu.setRenderTarget(null);
    gpu.render(this.screen, this.camera);
  }

  dispose(): void {
    this.main.dispose();
    this.mips.forEach((m) => m.dispose());
    this.pass.dispose();
    this.composite.dispose();
    this.plane.geometry.dispose();
  }
}

// #endregion

// #region Silver 引擎主类

interface UniformMap {
  [key: string]: IUniform;
}

export class ChristmasTreeSilverEngine implements ChristmasTreeEngine {
  private readonly canvas: HTMLCanvasElement;
  private readonly renderer: WebGLRenderer;
  private readonly glow: Glow;
  private readonly scene = new Scene();
  private readonly camera: PerspectiveCamera;
  private readonly trees = new Group();
  private readonly uniforms: UniformMap;
  private readonly options: ChristmasTreeOptions;
  private readonly disposables: Array<{ dispose(): void }> = [];
  private readonly abort = new AbortController();
  private doubleTapTimer: ReturnType<typeof setTimeout> | null = null;

  private view: Framing;
  private quality = 1;
  private lost = false;
  private rafId: number | null = null;
  private lastTime = 0;
  private time = 0;
  private wind = 0;
  private elapsed: number | null = null;
  private mode: 'preview' | 'rise' | 'tree' | 'stars' = 'preview';
  private auto = true;
  private engaged = false;

  // 手势状态
  private turn = 0;
  private targetTurn = 0;
  private velocity = 0;
  private zoom = 1;
  private targetZoom = 1;
  private spread = 0;
  private targetSpread = 0;
  private spreadDirect = true;
  private orbitOrigin: number | null = null;
  private scatter = false;
  private idle = 0;

  // 星尘/背景/礼物更新回调
  private readonly atmosphereUpdate: (phone: boolean) => void;
  private readonly giftUpdate: (angle: number) => void;
  private readonly starUpdate: (pose: Pose, spin: number) => void;
  private readonly plume: Points;
  private readonly fps = { frames: 0, ms: 0, fps: 0, bad: 0, good: 0 };

  constructor(canvas: HTMLCanvasElement, options: ChristmasTreeOptions = {}) {
    this.canvas = canvas;
    this.options = options;
    this.view = framing(1, 1);

    const renderer = new WebGLRenderer({ canvas, alpha: false, antialias: false, powerPreference: 'high-performance' });
    this.renderer = renderer;
    this.glow = new Glow(renderer);

    this.camera = new PerspectiveCamera(36, 1, 0.1, 90);
    this.scene.add(this.trees);

    // 共享 uniforms (silver=1 恒定)
    const u: UniformMap = {
      clock: { value: 0 },
      wind: { value: 0 },
      grow: { value: 1.3 },
      shrink: { value: 0 },
      rise: { value: 0 },
      spread: { value: 0 },
      angle: { value: 0 },
      flash: { value: 0 },
      warmth: { value: 0.44 },
      pixel: { value: 1 },
      beat: { value: 0 },
      intensity: { value: 1 },
      silver: { value: 1 },
      portrait: { value: 0 },
      starPosition: { value: new Vector3() },
      screen: { value: new Vector2() },
      floorPoint: { value: new Vector2() },
    };
    this.uniforms = u;

    // 背景: 全屏夜景 plane, 夜空由 SKY_FRAGMENT 的 nightSky() 程序化生成, 不依赖图片资源.
    const skyGeo = new PlaneGeometry(2, 2);
    const skyMat = new ShaderMaterial({
      uniforms: u,
      vertexShader: SCREEN_VERTEX,
      fragmentShader: SKY_FRAGMENT,
      depthTest: false,
      depthWrite: false,
    });
    const sky = new Mesh(skyGeo, skyMat);
    sky.frustumCulled = false;
    sky.renderOrder = -100;
    this.scene.add(sky);
    this.disposables.push(skyGeo, skyMat);

    // 环境星尘/雪花
    this.atmosphereUpdate = this.buildAtmosphere(u);

    // 树
    const tree = crystalTree();
    this.buildTreeClouds(tree, u);

    // 玻璃球
    this.buildBaubles(tree.baubles, u);

    // 树顶星
    this.starUpdate = this.buildPolaris(u);

    // 礼物
    this.giftUpdate = this.buildGifts(u);

    // 飞星尾迹
    this.plume = this.buildPlume(u);

    const signal = this.abort.signal;
    canvas.addEventListener(
      'webglcontextlost',
      (event) => {
        event.preventDefault();
        this.lost = true;
        this.options.onError?.('WebGL context lost.');
      },
      { signal },
    );
    canvas.addEventListener(
      'webglcontextrestored',
      () => {
        this.lost = false;
        this.resize();
      },
      { signal },
    );
    document.addEventListener(
      'visibilitychange',
      () => {
        if (document.hidden) this.stop();
        else this.start();
      },
      { signal },
    );
    this.bindGestures(signal);

    this.resize();
    this.play();
    this.renderFrame(0);
  }

  /** 环境层: 星点 + 雪花, 屏幕空间 Points */
  private buildAtmosphere(u: UniformMap): (phone: boolean) => void {
    const rand = random(1994);
    const layers: Array<{ geo: BufferGeometry; count: number }> = [];
    for (const snow of [false, true]) {
      const position: number[] = [];
      const trait: number[] = [];
      const count = snow ? 720 : 860;
      for (let i = 0; i < count; i++) {
        position.push(rand(), snow ? rand() : 0.38 + 0.62 * rand(), rand());
        trait.push(rand(), rand() ** 2, rand() * TAU, rand());
      }
      const geo = new BufferGeometry();
      geo.setAttribute('position', new BufferAttribute(Float32Array.from(position), 3));
      geo.setAttribute('trait', new BufferAttribute(Float32Array.from(trait), 4));
      const mat = new ShaderMaterial({
        defines: snow ? { FLAKES: 1 } : {},
        vertexShader: V_ATMOSPHERE,
        fragmentShader: F_ATMOSPHERE,
        uniforms: u,
        transparent: true,
        depthTest: false,
        depthWrite: false,
        blending: AdditiveBlending,
      });
      const stars = new Points(geo, mat);
      stars.frustumCulled = false;
      stars.renderOrder = snow ? 12 : -20;
      this.scene.add(stars);
      this.disposables.push(geo, mat);
      layers.push({ geo, count });
    }
    return (phone) => layers.forEach(({ geo, count }) => geo.setDrawRange(0, phone ? Math.floor(count * 0.56) : count));
  }

  /** 树点云: needles / dust / ribbon / bulbs 四层 Points, 全部 CRYSTAL 着色 */
  private buildTreeClouds(tree: TreeData, u: UniformMap): void {
    const layers: Array<[keyof TreeData, number, boolean]> = [
      ['needles', 2, false],
      ['dust', 3, false],
      ['ribbon', 4, false],
      ['bulbs', 6, true],
    ];
    for (const [name, order, isBulbs] of layers) {
      const data = tree[name] as CloudData;
      const geo = new BufferGeometry();
      geo.setAttribute('position', new BufferAttribute(data.position, 3));
      geo.setAttribute('ink', new BufferAttribute(data.ink, 3));
      geo.setAttribute('trait', new BufferAttribute(data.trait, 4));
      geo.setAttribute('nova', new BufferAttribute(data.nova, 3));
      const mat = new ShaderMaterial({
        uniforms: u,
        vertexShader: PINE_VERTEX,
        fragmentShader: PINE_FRAGMENT,
        defines: { CRYSTAL: 1, ...(isBulbs ? { BULBS: 1 } : {}) },
        transparent: true,
        depthWrite: false,
        depthTest: true,
        blending: AdditiveBlending,
      });
      const points = new Points(geo, mat);
      points.renderOrder = order;
      points.frustumCulled = false;
      this.trees.add(points);
      this.disposables.push(geo, mat);
    }
  }

  /** 玻璃球: 球体 + 顶盖, 用 InstancedBufferGeometry 实例化 */
  private buildBaubles(baubles: Bauble[], u: UniformMap): void {
    const models: Array<[BufferGeometry, boolean]> = [
      [new SphereGeometry(1, 18, 13), false],
      [new CylinderGeometry(0.76, 1, 1, 11), true],
    ];
    for (const [model, isCap] of models) {
      const geo = new InstancedBufferGeometry();
      geo.index = model.index;
      geo.setAttribute('position', model.attributes.position);
      geo.setAttribute('normal', model.attributes.normal);
      const entries: Array<[string, keyof Bauble | null, number]> = [
        ['offset', 'pos', 3],
        ['glass', 'color', 3],
        ['nova', 'nova', 3],
        ['measure', null, 2],
      ];
      for (const [key, attr, size] of entries) {
        const buffer = Float32Array.from(baubles.flatMap((o) => (attr ? (o[attr] as number[]) : [o.size, o.phase])));
        geo.setAttribute(key, new InstancedBufferAttribute(buffer, size));
      }
      geo.instanceCount = baubles.length;
      const mat = new ShaderMaterial({
        uniforms: u,
        vertexShader: JEWEL_VERTEX,
        fragmentShader: JEWEL_FRAGMENT,
        defines: isCap ? { CAP: 1 } : {},
      });
      const mesh = new Mesh(geo, mat);
      mesh.frustumCulled = false;
      this.trees.add(mesh);
      this.disposables.push(model, geo, mat);
    }
  }

  /** 树顶星: 手工三角星几何 + 冷色星芒 corona */
  private buildPolaris(u: UniformMap): (pose: Pose, spin: number) => void {
    const verts: number[] = [];
    const shades: number[] = [];
    const add = (a: number[], b: number[], c: number[], shade: number) => {
      verts.push(...a, ...b, ...c);
      shades.push(shade, shade, shade);
    };
    const ring = (i: number, s: number, z: number): number[] => {
      const a = PI * 0.5 + (i / 10) * TAU;
      const radius = i % 2 ? 0.434 : 1;
      return [cos(a) * radius * s, sin(a) * radius * s, z];
    };
    for (let i = 0; i < 10; i++) {
      const j = i + 1;
      for (const sign of [-1, 1]) {
        const a = ring(i, 0.82, 0.072 * sign);
        const b = ring(j, 0.82, 0.072 * sign);
        const edge0 = ring(i, 1, 0);
        const edge1 = ring(j, 1, 0);
        const tip = [0, 0, 0.39 * sign];
        const ridge = ring(i + (i % 2 ? 1 : 0), 0.54, 0.24 * sign);
        add(a, b, ridge, i % 2 ? 0.76 : 1.12);
        add(i % 2 ? a : b, tip, ridge, i % 2 ? 0.95 : 1.18);
        add(a, b, edge0, 1.23);
        add(b, edge0, edge1, i % 2 ? 1.32 : 1.04);
      }
    }
    const starGeo = new BufferGeometry();
    starGeo.setAttribute('position', new BufferAttribute(Float32Array.from(verts), 3));
    starGeo.setAttribute('shade', new BufferAttribute(Float32Array.from(shades), 1));
    starGeo.computeVertexNormals();
    const starMat = new ShaderMaterial({
      uniforms: u,
      side: DoubleSide,
      vertexShader: STAR_VERTEX,
      fragmentShader: STAR_FRAGMENT,
    });
    const star = new Mesh(starGeo, starMat);
    this.trees.add(star);
    this.disposables.push(starGeo, starMat);

    const coronaGeo = new PlaneGeometry(2, 2);
    const coronaMat = new ShaderMaterial({
      uniforms: u,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: AdditiveBlending,
      vertexShader: CORONA_VERTEX,
      fragmentShader: CORONA_FRAGMENT,
    });
    const corona = new Mesh(coronaGeo, coronaMat);
    corona.renderOrder = 10;
    corona.frustumCulled = false;
    this.trees.add(corona);
    this.disposables.push(coronaGeo, coronaMat);

    return (pose, spin) => {
      star.position.copy(u.starPosition.value as Vector3);
      corona.position.copy(star.position);
      const scale = (0.352 + 0.125 * pose.rising + 0.082 * pose.flash) * (1 - this.spread * 0.51);
      star.scale.setScalar(scale * 0.47);
      star.rotation.set(
        0.044 * cos(this.wind),
        spin - this.trees.rotation.y + 0.35 * sin(this.wind * 0.86),
        0.041 * sin(this.wind * 1.08),
      );
    };
  }

  /** 礼物盒: 合并的索引网格 + 地面阴影 */
  private buildGifts(u: UniformMap): (angle: number) => void {
    const scarlet = [0.69, 0.044, 0.11] as const;
    const green = [0.023, 0.319, 0.253] as const;
    const ivory = [0.937, 0.748, 0.497] as const;
    const gold = [1, 0.643, 0.206] as const;
    const claret = [0.436, 0.021, 0.077] as const;
    const copper = [0.933, 0.333, 0.131] as const;
    const packages: Array<
      [number, number, number, number, number, number, readonly number[], readonly number[], number?]
    > = [
      [-1.87, 0.35, 0.64, 0.49, 0.51, -0.19, scarlet, gold],
      [-2.31, 0.74, 0.42, 0.295, 0.37, 0.23, green, ivory],
      [-1.49, 0.97, 0.46, 0.294, 0.395, 0.24, ivory, claret],
      [-1.91, 0.34, 0.376, 0.245, 0.352, 0.27, green, gold, 0.506],
      [1.94, 0.213, 0.556, 0.588, 0.521, 0.31, green, gold],
      [1.55, 0.739, 0.609, 0.376, 0.431, -0.13, claret, gold],
      [2.23, 0.767, 0.453, 0.309, 0.425, -0.256, scarlet, ivory],
      [1.978, 1.15, 0.266, 0.205, 0.306, 0.27, ivory, copper],
    ];
    const pos: number[] = [];
    const ink: number[] = [];
    const anchor: number[] = [];
    const silk: number[] = [];
    const index: number[] = [];
    const cube = new BoxGeometry(1, 1, 1);
    const placements = new Group();
    this.trees.add(placements);
    for (const [x, z, w, h, d, yaw, wrap, ribbon, bottom = 0] of packages) {
      const y = 0.056 + z * 0.135 + bottom;
      const c = cos(yaw);
      const s = sin(yaw);
      const add = (lx: number, ly: number, lz: number, color: readonly number[], reflect: number) => {
        pos.push(x + lx * c + lz * s, ly + y, z + lz * c - lx * s);
        ink.push(...color);
        anchor.push(x, y - bottom, z);
        silk.push(reflect);
      };
      const box = (
        a: number,
        b: number,
        f: number,
        dx: number,
        dy: number,
        dz: number,
        col: readonly number[],
        gloss = 0,
      ) => {
        const offset = pos.length / 3;
        const p = cube.attributes.position;
        for (let i = 0; i < p.count; i++) add(a + dx * p.getX(i), b + dy * p.getY(i), f + dz * p.getZ(i), col, gloss);
        for (const id of cube.index!.array) index.push(id + offset);
      };
      const lip = h * 0.164;
      box(0, h * 0.5, 0, w, h, d, wrap);
      box(
        0,
        h - lip,
        0,
        w * 1.033,
        0.024,
        d * 1.041,
        wrap.map((v) => v * 0.52),
      );
      box(0, h - 0.46 * lip, 0, w * 1.05, lip, d * 1.065, wrap);
      const band = w * 0.141;
      box(0, h * 0.5, 0, band, h + 0.022, d * 1.095, ribbon, 1);
      box(0, h * 0.5, 0, w * 1.075, h + 0.017, band, ribbon, 1);
      for (const side of [-1, 1]) {
        const curve = {
          at: (t: number): [number, number, number] => {
            const mt = 1 - t;
            return [
              mt ** 3 * 0 + 3 * mt * mt * t * side * 0.44 + 3 * mt * t * t * side * 0.59 + t ** 3 * 0,
              mt ** 3 * 0.04 + 3 * mt * mt * t * 0.438 + 3 * mt * t * t * 0.036 + t ** 3 * 0.05,
              mt ** 3 * 0 + 3 * mt * mt * t * -0.083 + 3 * mt * t * t * 0.168 + t ** 3 * 0,
            ];
          },
        };
        for (let i = 0; i <= 24; i++) {
          const p = curve.at(i / 24);
          const q = (i / 24) * PI * 0.76;
          const first = pos.length / 3;
          for (const r of [-1, 1]) {
            add(w * p[0], h + w * (p[1] + r * 0.071 * sin(q)), w * (p[2] + r * 0.082 * cos(q)), ribbon, 0.94);
          }
          if (i > 0) index.push(first - 2, first - 1, first, first, first - 1, first + 1);
        }
      }
      box(0, h + 0.062 * w, 0, 0.166 * w, 0.147 * w, 0.173 * w, ribbon, 0.89);
    }
    cube.dispose();
    const geo = new BufferGeometry();
    geo.setIndex(index);
    geo.setAttribute('position', new BufferAttribute(Float32Array.from(pos), 3));
    geo.setAttribute('ink', new BufferAttribute(Float32Array.from(ink), 3));
    geo.setAttribute('anchor', new BufferAttribute(Float32Array.from(anchor), 3));
    geo.setAttribute('silk', new BufferAttribute(Float32Array.from(silk), 1));
    geo.computeVertexNormals();
    const mat = new ShaderMaterial({
      uniforms: u,
      vertexShader: GIFT_VERTEX,
      fragmentShader: GIFT_FRAGMENT,
      side: DoubleSide,
    });
    const boxes = new Mesh(geo, mat);
    boxes.frustumCulled = false;
    placements.add(boxes);
    this.disposables.push(geo, mat);

    const shadeMat = new ShaderMaterial({
      uniforms: u,
      transparent: true,
      depthWrite: false,
      vertexShader:
        GLOBALS +
        `
        varying vec2 p;
        void main(){
          p=position.xy;
          gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        }
      `,
      fragmentShader: GIFT_SHADOW_FRAGMENT,
    });
    const shape = new PlaneGeometry(2, 2);
    for (const sign of [-1, 1]) {
      const shadow = new Mesh(shape, shadeMat);
      shadow.position.set(sign * 1.91, 0.08, 0.37);
      shadow.scale.set(0.994, 0.131, 1);
      shadow.renderOrder = -3;
      placements.add(shadow);
    }
    this.disposables.push(shape, shadeMat);

    return (angle) => {
      placements.rotation.y = -angle + 0.069 * sin(angle);
      placements.scale.setScalar(0.81);
    };
  }

  /** 飞星尾迹 */
  private buildPlume(u: UniformMap): Points {
    const rand = random(63);
    const attr: number[] = [];
    for (let i = 0; i < 1050; i++) attr.push(rand(), rand(), rand());
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(Float32Array.from(attr), 3));
    const mat = new ShaderMaterial({
      uniforms: u,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      vertexShader: PLUME_VERTEX,
      fragmentShader: PLUME_FRAGMENT,
    });
    const obj = new Points(geo, mat);
    obj.renderOrder = 9;
    obj.frustumCulled = false;
    this.trees.add(obj);
    this.disposables.push(geo, mat);
    return obj;
  }

  /** 阶段推进: 惯性旋转/自动旋转/缩放/展开的阻尼收敛 */
  private advance(dt: number, frozen: boolean): Pose {
    this.time += dt;
    this.wind += dt;
    if (this.mode === 'rise' && this.elapsed !== null) {
      this.elapsed += dt;
      if (this.elapsed >= SHOW_SECONDS) this.finish();
    }
    if (!frozen && !this.engaged) {
      this.idle += dt;
      this.targetTurn += this.velocity * dt;
      this.velocity *= exp(-4.6 * dt);
      if (this.auto && this.mode !== 'rise') {
        this.targetTurn += smooth(1.2, 3.7, this.idle) * dt * (this.scatter ? 0.043 : 0.068);
      }
    }
    this.turn = damp(this.turn, this.targetTurn, 9.8, dt);
    this.zoom = damp(this.zoom, this.targetZoom, 7.7, dt);
    if (dt > 0) {
      const rate = this.spreadDirect ? 17 : 2.25;
      this.spread = damp(this.spread, this.targetSpread, rate, dt);
      if (abs(this.spread - this.targetSpread) < 0.001) this.spread = this.targetSpread;
      if (this.spread === 0) {
        this.orbitOrigin = null;
      } else if (this.orbitOrigin !== null) {
        const delta = this.turn - this.orbitOrigin;
        if (this.spread >= 0.94 || this.spread <= 0.34) {
          this.orbitOrigin += TAU * Math.round(delta / TAU);
        } else if (abs(delta) > PI) {
          this.orbitOrigin = this.turn - Math.sign(delta) * PI;
        }
      }
    }
    return choreography(this.elapsed);
  }

  /** 更新单帧场景 */
  private renderFrame(dt: number): void {
    if (this.lost) return;
    const pose = this.advance(dt, false);
    const u = this.uniforms;
    const scale = this.zoom * mix(1, this.view.phone ? 0.665 : 0.91, this.spread);
    const turn = this.turn + pose.turn;

    this.trees.rotation.y = turn;
    this.giftUpdate(turn);
    this.trees.scale.setScalar(scale);
    this.trees.position.y = CENTER * (1 - scale);
    this.trees.updateMatrixWorld();

    u.clock.value = this.time;
    u.wind.value = this.wind;
    u.grow.value = pose.grow;
    u.shrink.value = pose.shrink;
    u.warmth.value = pose.warmth;
    u.flash.value = pose.flash;
    u.rise.value = pose.rising;
    u.spread.value = this.spread;
    u.angle.value = turn;
    u.starPosition.value.set(pose.star[0], pose.star[1], pose.star[2]);
    u.starPosition.value.y = mix(u.starPosition.value.y, 3.19, this.spread);

    this.plume.visible = pose.rising > 0.005;
    this.starUpdate(pose, pose.spin);

    const base = 0.5;
    this.glow.draw(this.scene, this.camera, base + 0.16 * u.flash.value);

    // 自适应分辨率: 持续低帧才降, 不把后台标签当慢 GPU
    if (dt > 0.22 || dt <= 0 || document.hidden) return;
    const s = this.fps;
    s.ms += dt;
    if (++s.frames < 47) return;
    s.fps = Math.round(s.frames / s.ms);
    s.bad = s.fps < 34 ? s.bad + 1 : 0;
    s.good = s.fps > 54 ? s.good + 1 : 0;
    const next = clamp(this.quality + (s.bad >= 2 ? -0.14 : s.good >= 8 ? 0.07 : 0), 0.65, 1);
    if (next !== this.quality) {
      this.quality = next;
      this.resize();
      s.bad = s.good = 0;
    }
    s.frames = s.ms = 0;
  }

  private tick = (now: number): void => {
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
    this.lastTime = now;
    this.renderFrame(dt);
    this.rafId = window.requestAnimationFrame(this.tick);
  };

  public start(): void {
    if (this.rafId !== null) return;
    this.lastTime = performance.now();
    this.rafId = window.requestAnimationFrame(this.tick);
  }

  public stop(): void {
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  public resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    const width = Math.max(1, Math.round(rect.width));
    const height = Math.max(1, Math.round(rect.height));
    this.view = framing(width, height);
    const { camera, uniforms: u } = this;
    camera.aspect = this.view.aspect;
    camera.fov = this.view.fov;
    camera.position.set(0, this.view.cy, CAMERA);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();

    this.atmosphereUpdate(this.view.phone);
    u.floorPoint.value.set(0.5, 1 - this.view.base);
    u.portrait.value = this.view.phone ? 1 : 0;

    const { phone } = this.view;
    const max = phone ? 2.35 : 1.65;
    const scale = Math.max(
      0.68,
      Math.min(max, Math.max(1, window.devicePixelRatio || 1), sqrt(2350000 / (width * height))) * this.quality,
    );
    const w = Math.round(width * scale);
    const h = Math.round(height * scale);
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(w, h, false);
    u.screen.value.set(w, h);
    this.glow.resize(w, h);
    u.pixel.value = Math.max(scale * 0.67, Math.min(h / 810, w / 432));

    // setSize 改变 canvas 尺寸会清空 WebGL drawing buffer; 补绘当前帧避免空窗闪烁.
    // 用 dt=0: advance 不推进动画, 且 renderFrame 在 dt<=0 时跳过自适应检测, 不会递归 resize.
    if (this.rafId !== null) this.renderFrame(0);
  }

  /** 手势: 拖拽旋转/上滑展开/双指缩放/点击脉冲/滚轮缩放 */
  private bindGestures(signal: AbortSignal): void {
    const canvas = this.canvas;
    const touches = new Map<number, { x: number; y: number }>();
    const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);
    const pointer = (e: PointerEvent) => ({ x: e.clientX, y: e.clientY });
    const between = () => {
      const values = [...touches.values()];
      return dist(values[0], values[1]);
    };
    let start: { x: number; y: number } | null = null;
    let last: { x: number; y: number } | null = null;
    let prev = 0;
    let velocity = 0;
    let pairScale = 0;
    let drag = false;
    let axis = '';
    let initialSpread = 0;
    let double: { x: number; y: number; time: number; timer: ReturnType<typeof setTimeout> } | null = null;

    const release = () => {
      touches.clear();
      start = null;
      this.engaged = false;
    };
    const tap = () => {
      this.act();
    };

    const onDown = (e: PointerEvent) => {
      if (this.mode === 'rise' || e.button !== 0) return;
      canvas.setPointerCapture(e.pointerId);
      const p = pointer(e);
      if (touches.size >= 2) return;
      touches.set(e.pointerId, p);
      this.velocity = 0;
      this.engaged = true;
      if (touches.size === 1) {
        start = p;
        last = p;
        prev = e.timeStamp;
        velocity = 0;
        drag = false;
        axis = '';
        initialSpread = this.spread;
      } else {
        drag = true;
        axis = 'zoom';
        velocity = 0;
        pairScale = this.targetZoom / Math.max(between(), 2);
      }
    };
    const onMove = (e: PointerEvent) => {
      if (!touches.has(e.pointerId)) return;
      const p = pointer(e);
      touches.set(e.pointerId, p);
      if (touches.size === 2) {
        this.magnify(pairScale * between());
        return;
      }
      if (!start || (!drag && dist(start, p) < 5)) return;
      drag = true;
      if (!axis) axis = abs(p.y - start.y) > abs(p.x - start.x) * 1.16 ? 'spread' : 'rotate';
      if (axis === 'spread') {
        this.expand(initialSpread + (start.y - p.y) / Math.max(140, window.innerHeight * 0.42));
        return;
      }
      if (axis === 'zoom') return;
      const delta = ((p.x - (last?.x ?? p.x)) * 6.2) / Math.max(320, Math.min(window.innerWidth, 1050));
      const dtm = Math.max(e.timeStamp - prev, 9);
      velocity = velocity * 0.47 + (0.53 * delta * 1000) / dtm;
      this.rotate(delta);
      last = p;
      prev = e.timeStamp;
    };
    const onUp = (e: PointerEvent) => {
      if (!touches.has(e.pointerId)) return;
      const p = pointer(e);
      touches.delete(e.pointerId);
      if (touches.size > 0) {
        last = [...touches.values()][0];
        prev = e.timeStamp;
        velocity = 0;
        return;
      }
      if (!drag && start) {
        const now = performance.now();
        if (double && now - double.time < 290 && dist(p, double) < 32) {
          clearTimeout(double.timer);
          this.doubleTapTimer = null;
          double = null;
          this.reset();
        } else if (this.mode === 'preview') {
          tap();
        } else {
          const timer = setTimeout(() => {
            if (double?.timer === timer) double = null;
            if (this.doubleTapTimer === timer) this.doubleTapTimer = null;
            tap();
          }, 290);
          double = { ...p, time: now, timer };
          this.doubleTapTimer = timer;
        }
      } else if (axis === 'rotate' && e.timeStamp - prev < 80) {
        this.rotate(0, velocity * 0.71);
      }
      release();
    };
    const onWheel = (e: WheelEvent) => {
      if (this.mode === 'rise') return;
      e.preventDefault();
      this.magnify(this.targetZoom * exp(-e.deltaY * (e.deltaMode ? 0.045 : 0.00127)));
    };

    canvas.addEventListener('pointerdown', onDown, { signal });
    canvas.addEventListener('pointermove', onMove, { signal });
    canvas.addEventListener('pointerup', onUp, { signal });
    canvas.addEventListener('pointercancel', release, { signal });
    canvas.addEventListener(
      'lostpointercapture',
      (e) => {
        if (touches.has(e.pointerId)) release();
      },
      { signal },
    );
    canvas.addEventListener('wheel', onWheel, { passive: false, signal });
    window.addEventListener('blur', release, { signal });
  }

  private rotate(delta: number, velocity = 0): void {
    this.targetTurn += delta;
    this.velocity = clamp(velocity, -5, 5);
    this.idle = 0;
  }

  private magnify(value: number): void {
    this.targetZoom = clamp(value, 0.68, 1.74);
    this.idle = 0;
  }

  private expand(value: number, direct = true): void {
    if (this.mode === 'rise') return;
    const target = clamp(value);
    if (this.orbitOrigin === null && target > 0) this.orbitOrigin = this.turn;
    if (abs(target - this.targetSpread) > 0.004) this.idle = 0;
    this.targetSpread = target;
    this.spreadDirect = direct;
    this.scatter = this.scatter ? target > 0.035 : target > 0.09;
    this.mode = this.scatter ? 'stars' : this.elapsed === null ? 'preview' : 'tree';
  }

  /** 启动 9.6s 出场动画: 星降→树冠收缩→飞星螺旋上升→树生长→点亮 */
  private play(): void {
    this.reset();
    this.mode = 'rise';
    this.elapsed = 0;
  }

  /** 单击动作: preview 启动演出, tree/stars 切换星尘散开/收拢 */
  private act(): void {
    if (this.mode === 'preview') {
      this.play();
    } else if (this.mode !== 'rise') {
      this.expand(this.scatter ? 0 : 1, false);
    }
  }

  private reset(): void {
    const loops = Math.round(this.turn / TAU) * TAU;
    this.turn -= loops;
    if (this.orbitOrigin !== null) this.orbitOrigin -= loops;
    this.targetTurn = 0;
    this.targetZoom = 1;
    this.scatter = false;
    this.targetSpread = 0;
    this.spreadDirect = true;
    if (!this.spread) this.orbitOrigin = null;
    this.velocity = 0;
    this.idle = 0;
    this.mode = this.elapsed === null ? 'preview' : 'tree';
  }

  private finish(): void {
    this.elapsed = SHOW_SECONDS;
    this.mode = 'tree';
    this.reset();
  }

  public dispose(): void {
    this.stop();
    this.abort.abort();
    if (this.doubleTapTimer !== null) {
      clearTimeout(this.doubleTapTimer);
      this.doubleTapTimer = null;
    }
    for (const item of this.disposables) item.dispose();
    this.glow.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}
// #endregion
