/**
 * 圣诞树特效引擎
 *
 * 入场动画: 粒子爱心从底部绽放, 沿 6.5 圈螺旋轨迹上升, 在顶点绽放为星芒.
 * 星尘拖尾绘制螺旋彩带, 随后由 42000 个粒子沿飞星轨迹汇聚成松树.
 * SVG 挂饰依次弹出并摇曳, 同时触发地面涟漪和环境降雪增强.
 * 全程启用 UnrealBloom 辉光和 ACES 色调映射.
 *
 * 交互: 拖拽旋转 (带缓动)、滚轮缩放、双指缩放、点击脉冲.
 *
 * 生命周期: 构造时渲染首帧, 通过 start/stop 控制动画.
 * 页面隐藏时暂停, WebGL 上下文丢失后支持恢复.
 * dispose 时释放几何体、材质、纹理及后处理资源. 属于节日装饰特效, 不受 reduced-motion 影响.
 */

import {
  ACESFilmicToneMapping,
  AdditiveBlending,
  AmbientLight,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  DirectionalLight,
  Group,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  PerspectiveCamera,
  PlaneGeometry,
  PointLight,
  Points,
  PointsMaterial,
  Scene,
  ShaderMaterial,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  Vector2,
  Vector3,
  WebGLRenderer,
  type IUniform,
} from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { CHARM_SVGS } from './christmas-charms';
import type { ChristmasTreeEngine, ChristmasTreeOptions } from './christmas-tree-types';

const TAU = Math.PI * 2;
const UP = new Vector3(0, 1, 0);

// #region 场景常量
const TREE_HEIGHT = 5.45;
const TREE_BASE_Y = 0.24;
const TREE_BASE_R = 2.52;
const SPIRAL_TURNS = 6.5;
const HEART_Y = TREE_BASE_Y + TREE_HEIGHT + 0.34;
const SPIRAL_START = 1.0;
const SPIRAL_DURATION = 3.8;
// #endregion

// #region Nice Day 爱心配色
// #FDBCDA 柔粉主色
const COLOR_HEART_PRIMARY = 0xfd_bc_da;
// #FFCDD2 浅珊瑚粉次色
const COLOR_HEART_SECONDARY = 0xff_cd_d2;
// rgb(234 129 176) 爱心描边, 作树芯深色
const COLOR_HEART_EDGE = 0xea_81_b0;
// 近白高光 (树尖/雪)
const COLOR_TIP = 0xff_f6_fb;
// #endregion

const clamp = (v: number, lo = 0, hi = 1): number => Math.min(hi, Math.max(lo, v));
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
// 与 THREE.MathUtils.smoothstep 同签名 (x, min, max); GLSL 版在 shader 字符串内不受此影响
const smoothstep = (x: number, min: number, max: number): number => {
  const t = clamp((x - min) / (max - min));
  return t * t * (3 - 2 * t);
};
const easeOutCubic = (x: number): number => 1 - Math.pow(1 - x, 3);
const easeOutBack = (x: number): number => {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
};

/** mulberry32: 确定性伪随机, 保证同一 seed 树形可复现 */
function random(seed: number): () => number {
  let x = seed >>> 0;
  return () => {
    x = (x + 0x6d2b79f5) >>> 0;
    let b = Math.imul(x ^ (x >>> 15), 1 | x);
    b = (b + Math.imul(b ^ (b >>> 7), 61 | b)) ^ b;
    return ((b ^ (b >>> 14)) >>> 0) / 4294967296;
  };
}

/** 螺旋轨迹: 6.5 圈, 半径随高度衰减 */
function spiral(u: number, out: Vector3): Vector3 {
  const angle = u * SPIRAL_TURNS * TAU;
  const r = TREE_BASE_R * Math.pow(1 - u, 0.94);
  return out.set(Math.cos(angle) * r, TREE_BASE_Y + u * TREE_HEIGHT, Math.sin(angle) * r);
}

// #region 程序化纹理
function starburstTexture(): CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx === null) {
    throw new Error('Unable to acquire 2D context for starburst texture.');
  }
  const c = size / 2;
  const rg = ctx.createRadialGradient(c, c, 0, c, c, size * 0.48);
  rg.addColorStop(0, 'rgba(255,255,255,1)');
  rg.addColorStop(0.14, 'rgba(255,255,255,0.92)');
  rg.addColorStop(0.38, 'rgba(255,255,255,0.28)');
  rg.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = rg;
  ctx.fillRect(0, 0, size, size);

  [0, Math.PI / 2, Math.PI / 4, -Math.PI / 4].forEach((ang, idx) => {
    ctx.save();
    ctx.translate(c, c);
    ctx.rotate(ang);
    const len = idx < 2 ? size * 0.49 : size * 0.34;
    const wid = idx < 2 ? 4.8 : 2.6;
    const g = ctx.createLinearGradient(-len, 0, len, 0);
    g.addColorStop(0, 'rgba(255,255,255,0)');
    g.addColorStop(0.45, 'rgba(255,255,255,0.75)');
    g.addColorStop(0.5, 'rgba(255,255,255,1)');
    g.addColorStop(0.55, 'rgba(255,255,255,0.75)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(-len, 0);
    ctx.quadraticCurveTo(0, -wid, len, 0);
    ctx.quadraticCurveTo(0, wid, -len, 0);
    ctx.fill();
    ctx.restore();
  });
  return new CanvasTexture(canvas);
}

function softDotTexture(): CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx === null) {
    throw new Error('Unable to acquire 2D context for soft dot texture.');
  }
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.36, 'rgba(255,255,255,0.62)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return new CanvasTexture(canvas);
}
// #endregion

// #region 着色器
const HEART_VERT = /* glsl */ `
  attribute float aSize;
  attribute float aRim;
  attribute float aSeed;
  uniform float uBloom;
  uniform float uTime;
  uniform float uPixelRatio;
  varying float vAlpha;
  varying float vRim;
  void main() {
    float p = smoothstep(0.0, 1.0, clamp((uBloom - aSeed * 0.22) / 0.78, 0.0, 1.0));
    float easeOut = 1.0 - pow(1.0 - p, 3.0);
    vec3 pos = position * easeOut;
    float beat = 1.0 + 0.045 * sin(uTime * 3.4) * easeOut;
    pos *= beat;
    vec4 mv = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = aSize * (21.5 / -mv.z) * uPixelRatio * easeOut;
    vAlpha = easeOut * (0.74 + 0.26 * sin(uTime * 4.5 + position.x * 12.0));
    vRim = aRim;
  }
`;
const HEART_FRAG = /* glsl */ `
  uniform vec3 uColHeart;
  uniform vec3 uColTip;
  varying float vAlpha;
  varying float vRim;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    if (d > 0.5) discard;
    float a = exp(-d * d * 24.0) * vAlpha * mix(0.22, 0.54, vRim);
    vec3 col = mix(uColHeart, uColTip, vRim * 0.62);
    gl_FragColor = vec4(col * 1.24, a);
  }
`;

const RIBBON_VERT = /* glsl */ `
  attribute float aProgress;
  attribute float aSize;
  attribute float aSeed;
  attribute float aCore;
  uniform float uProgress;
  uniform float uTime;
  uniform float uPixelRatio;
  varying float vAlpha;
  varying float vHead;
  varying float vCore;
  void main() {
    float isStarted = step(0.0005, uProgress);
    float vis = smoothstep(aProgress, aProgress + 0.022, uProgress) * isStarted;
    vec3 pos = position;
    pos.y += sin(uTime * 2.4 + aSeed * 3.0) * 0.012;
    vec4 mv = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mv;
    vHead = exp(-max(0.0, uProgress - aProgress) * 18.0) * isStarted;
    float twinkle = 0.65 + 0.35 * sin(uTime * 4.8 + aSeed * 5.0 + aProgress * 36.0);
    gl_PointSize = aSize * (1.0 + 0.55 * vHead) * (22.0 / -mv.z) * uPixelRatio * vis;
    vAlpha = vis * twinkle * aCore;
    vCore = aCore;
  }
`;
const RIBBON_FRAG = /* glsl */ `
  uniform vec3 uColRibbon;
  uniform vec3 uColTip;
  varying float vAlpha;
  varying float vHead;
  varying float vCore;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    if (d > 0.5) discard;
    float spark = exp(-d * d * 24.0);
    float halo = smoothstep(0.5, 0.0, d) * 0.25;
    vec3 col = mix(uColRibbon, uColTip, 0.42 + 0.35 * vCore + 0.45 * vHead);
    gl_FragColor = vec4(col * 1.25, (spark + halo) * vAlpha * 0.62);
  }
`;

const TREE_VERT = /* glsl */ `
  attribute vec3 aOrigin;
  attribute float aColorMix;
  attribute float aSize;
  attribute float aReveal;
  attribute float aPhase;
  uniform float uProgress;
  uniform float uTime;
  uniform float uPulsePos;
  uniform float uPixelRatio;
  uniform vec3 uColCore;
  uniform vec3 uColMid;
  uniform vec3 uColTip;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    float isStarted = step(0.0005, uProgress);
    float born = smoothstep(aReveal, aReveal + 0.025, uProgress) * isStarted;
    float settle = smoothstep(aReveal, aReveal + 0.16, uProgress) * isStarted;
    float easeSettle = 1.0 - pow(1.0 - settle, 3.0);
    vec3 pos = mix(aOrigin, position, easeSettle);
    float wakeBurst = (1.0 - easeSettle) * born;
    pos.y += sin(wakeBurst * 3.14159) * 0.14;
    pos.y += sin(uTime * 1.5 + aPhase) * 0.014 * easeSettle;
    float clickWave = 0.0;
    if (uPulsePos >= -0.2 && uPulsePos <= 1.35) {
      clickWave = exp(-pow((uPulsePos - aReveal) * 7.2, 2.0)) * easeSettle;
      pos.xz *= (1.0 + clickWave * 0.075);
    }
    vec4 mv = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mv;
    float twinkle = 0.68 + 0.32 * sin(uTime * 3.6 + aPhase * 3.0);
    gl_PointSize = aSize * (21.5 / -mv.z) * uPixelRatio * (0.45 + 0.55 * born + wakeBurst * 0.45 + clickWave * 0.5);
    vec3 baseCol = aColorMix < 0.5
      ? mix(uColCore, uColMid, aColorMix * 2.0)
      : mix(uColMid, uColTip, (aColorMix - 0.5) * 2.0);
    vec3 finalCol = baseCol * (1.04 + wakeBurst * 0.65);
    finalCol += uColTip * (wakeBurst * 0.55 + clickWave * 0.72);
    vColor = finalCol;
    vAlpha = born * twinkle * (1.0 + wakeBurst * 0.45 + clickWave * 0.5);
  }
`;
const TREE_FRAG = /* glsl */ `
  uniform float uOpacityScale;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vec2 p = gl_PointCoord - 0.5;
    float d = length(p);
    if (d > 0.5) discard;
    float core = exp(-d * d * 24.0);
    float glow = smoothstep(0.5, 0.0, d) * 0.28;
    gl_FragColor = vec4(vColor, (core + glow) * vAlpha * uOpacityScale * 0.34);
  }
`;

const RING_VERT = /* glsl */ `
  attribute float aPhase;
  attribute float aRad;
  uniform float uTime;
  uniform float uAppear;
  uniform float uPixelRatio;
  varying float vAlpha;
  varying float vInner;
  void main() {
    float expand = 0.52 + 0.48 * uAppear;
    float ang = aPhase + uTime * (0.20 / max(1.0, aRad * 0.4));
    vec3 pos = vec3(cos(ang) * aRad * expand, 0.03, sin(ang) * aRad * expand);
    vec4 mv = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = (22.0 / -mv.z) * uPixelRatio * uAppear;
    float wave = 0.48 + 0.52 * sin(aPhase * 3.0 - uTime * 1.8);
    vAlpha = uAppear * wave * (1.0 - (aRad - 2.4) * 0.22);
    vInner = smoothstep(4.6, 2.5, aRad);
  }
`;
const RING_FRAG = /* glsl */ `
  uniform vec3 uColMid;
  uniform vec3 uColTip;
  varying float vAlpha;
  varying float vInner;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    if (d > 0.5) discard;
    float a = exp(-d * d * 18.0) * vAlpha * 0.62;
    vec3 col = mix(uColMid, uColTip, vInner * 0.55);
    gl_FragColor = vec4(col, a);
  }
`;

const FLOOR_VERT = /* glsl */ `
  varying vec3 vWp;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWp = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;
const FLOOR_FRAG = /* glsl */ `
  uniform float uGlow;
  uniform vec3 uColMid;
  uniform vec3 uColCore;
  varying vec3 vWp;
  void main() {
    float d = length(vWp.xz);
    float pool = exp(-d * d * 0.11) * uGlow;
    vec3 col = mix(uColCore, uColMid, exp(-d * 0.45));
    gl_FragColor = vec4(col * 0.55, pool * 0.55);
  }
`;
// #endregion

interface Ornament {
  holder: Group;
  spriteMat: SpriteMaterial;
  haloMat: SpriteMaterial;
  delay: number;
  baseScale: number;
  swayPhase: number;
  swaySpeed: number;
  swayAmp: number;
}

interface Uniforms {
  heart: Record<string, IUniform>;
  ribbon: Record<string, IUniform>;
  tree: Record<string, IUniform>;
  reflect: Record<string, IUniform>;
  ring: Record<string, IUniform>;
  floor: Record<string, IUniform>;
}

/** 樱花粉圣诞树 WebGL 引擎: 构造即渲染首帧, start/stop 控制动画, dispose 释放全部资源 */
export class ChristmasTreeSakuraEngine implements ChristmasTreeEngine {
  private readonly canvas: HTMLCanvasElement;
  private readonly renderer: WebGLRenderer;
  private readonly composer: EffectComposer;
  private readonly scene = new Scene();
  private readonly camera: PerspectiveCamera;
  private readonly treeGroup = new Group();
  private readonly options: ChristmasTreeOptions;
  private readonly uniforms: Uniforms;

  private readonly flyingStar: Group;
  private readonly starFlareMat: SpriteMaterial;
  private readonly starFlare: Sprite;
  private readonly mirrorStarMat: SpriteMaterial;
  private readonly ribbonPoints: Points;
  private readonly treePoints: Points;
  private readonly treeReflect: Points;
  private readonly floorRings: Points;
  private readonly snowGeo: BufferGeometry;
  private readonly snowMat: PointsMaterial;
  private readonly snowVel: Float32Array;
  private readonly ornaments: Ornament[] = [];
  private readonly disposables: Array<{ dispose(): void }> = [];
  private readonly charmUrls: string[] = [];

  private readonly abort = new AbortController();
  private rafId: number | null = null;
  private lastTime = 0;
  private elapsed = 0;
  private lost = false;

  private userYaw = 0;
  private currentYaw = 0;
  private userPitch = 0.04;
  private currentPitch = 0.04;
  private userZoom: number;
  private currentZoom: number;
  private dragging = false;
  private pointerDown = { x: 0, y: 0 };
  private lastPointer = { x: 0, y: 0 };
  private pinchStartDist = 0;
  private pinchStartZoom = 1;
  private readonly touches = new Map<number, { x: number; y: number }>();
  private pulseProgress = -1;
  private apexPulseFired = false;

  private readonly tmpStar = new Vector3();
  private readonly tmpWorld = new Vector3();
  private readonly camDir = new Vector3();

  constructor(canvas: HTMLCanvasElement, options: ChristmasTreeOptions = {}) {
    this.canvas = canvas;
    this.options = options;
    this.userZoom = this.defaultZoom();
    this.currentZoom = this.userZoom;

    const renderer = new WebGLRenderer({ canvas, alpha: false, antialias: true, powerPreference: 'high-performance' });
    renderer.toneMapping = ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
    this.renderer = renderer;
    this.scene.background = new Color(0x030107);
    this.camera = new PerspectiveCamera(42, 1, 0.1, 160);
    this.camera.position.set(0, 2.75, 11.6);
    this.camera.lookAt(0, 2.65, 0);

    const ambient = new AmbientLight(COLOR_HEART_PRIMARY, 0.95);
    const key = new DirectionalLight(0xffffff, 2.2);
    key.position.set(4, 9, 6);
    const rim = new PointLight(COLOR_HEART_SECONDARY, 2.6, 26);
    rim.position.set(-5, 6, 4);
    this.scene.add(ambient, key, rim);

    const pixelRatio = Math.min(2, window.devicePixelRatio || 1);
    const starburst = starburstTexture();
    const softDot = softDotTexture();
    this.disposables.push(starburst, softDot);

    this.composer = new EffectComposer(renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.composer.addPass(new UnrealBloomPass(new Vector2(1, 1), 0.56, 0.46, 0.34));

    this.scene.add(this.treeGroup);

    /* 地面光池 */
    const floorUniforms: Record<string, IUniform> = {
      uGlow: { value: 0.25 },
      uColMid: { value: new Color(COLOR_HEART_PRIMARY) },
      uColCore: { value: new Color(COLOR_HEART_EDGE) },
    };
    const floorGeo = new PlaneGeometry(36, 36);
    const floorMat = new ShaderMaterial({
      uniforms: floorUniforms,
      transparent: true,
      depthWrite: false,
      vertexShader: FLOOR_VERT,
      fragmentShader: FLOOR_FRAG,
    });
    const floor = new Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    this.scene.add(floor);
    this.disposables.push(floorGeo, floorMat);

    /* 粒子爱心 + 飞星 */
    const heartUniforms: Record<string, IUniform> = {
      uBloom: { value: 0 },
      uTime: { value: 0 },
      uColHeart: { value: new Color(COLOR_HEART_PRIMARY) },
      uColTip: { value: new Color(COLOR_TIP) },
      uPixelRatio: { value: pixelRatio },
    };
    this.flyingStar = new Group();
    this.flyingStar.add(this.buildHeart(heartUniforms));
    this.starFlareMat = new SpriteMaterial({
      map: starburst,
      color: COLOR_HEART_PRIMARY,
      transparent: true,
      opacity: 0.28,
      blending: AdditiveBlending,
      depthWrite: false,
    });
    this.starFlare = new Sprite(this.starFlareMat);
    this.starFlare.scale.set(1.5, 1.5, 1);
    this.flyingStar.add(this.starFlare);
    this.flyingStar.position.set(0, 1.05, 0);
    this.scene.add(this.flyingStar);
    this.disposables.push(this.starFlareMat);

    const mirrorStarMat = new SpriteMaterial({
      map: softDot,
      color: COLOR_HEART_PRIMARY,
      transparent: true,
      opacity: 0.45,
      blending: AdditiveBlending,
      depthWrite: false,
    });
    this.mirrorStarMat = mirrorStarMat;
    const mirrorStar = new Sprite(mirrorStarMat);
    mirrorStar.scale.set(1.5, 0.65, 1);
    mirrorStar.position.set(0, -0.25, 0);
    this.scene.add(mirrorStar);
    this.disposables.push(mirrorStarMat);

    /* 星尘螺旋彩带 */
    const ribbonUniforms: Record<string, IUniform> = {
      uProgress: { value: 0 },
      uTime: { value: 0 },
      uColRibbon: { value: new Color(COLOR_HEART_SECONDARY) },
      uColTip: { value: new Color(COLOR_TIP) },
      uPixelRatio: { value: pixelRatio },
    };
    this.ribbonPoints = this.buildRibbon(ribbonUniforms);
    this.treeGroup.add(this.ribbonPoints);

    /* 松树 + 倒影 */
    const treeUniforms: Record<string, IUniform> = {
      uProgress: { value: 0 },
      uTime: { value: 0 },
      uPulsePos: { value: -1 },
      uColCore: { value: new Color(COLOR_HEART_EDGE) },
      uColMid: { value: new Color(COLOR_HEART_PRIMARY) },
      uColTip: { value: new Color(COLOR_TIP) },
      uPixelRatio: { value: pixelRatio },
      uOpacityScale: { value: 1 },
    };
    const reflectUniforms: Record<string, IUniform> = { ...treeUniforms, uOpacityScale: { value: 0.38 } };
    this.uniforms = {
      heart: heartUniforms,
      ribbon: ribbonUniforms,
      tree: treeUniforms,
      reflect: reflectUniforms,
      ring: {},
      floor: floorUniforms,
    };
    const treeData = this.buildTree();
    this.treePoints = this.makeTreePoints(treeData, treeUniforms);
    this.treeReflect = this.makeTreePoints(treeData, reflectUniforms);
    this.treeReflect.scale.set(1, -0.48, 1);
    this.treeReflect.position.y = 0.02;
    this.treeGroup.add(this.treePoints, this.treeReflect);

    /* 地面涟漪 */
    const ringUniforms: Record<string, IUniform> = {
      uTime: { value: 0 },
      uAppear: { value: 0 },
      uColMid: { value: new Color(COLOR_HEART_PRIMARY) },
      uColTip: { value: new Color(COLOR_TIP) },
      uPixelRatio: { value: pixelRatio },
    };
    this.uniforms.ring = ringUniforms;
    this.floorRings = this.buildRings(ringUniforms);
    this.scene.add(this.floorRings);

    /* SVG 挂饰 */
    this.buildOrnaments(softDot);

    /* 环境雪 */
    const snow = this.buildSnow(softDot);
    this.snowGeo = snow.geometry;
    this.snowMat = snow.material;
    this.snowVel = snow.vel;
    this.scene.add(snow.points);

    this.resize();
    this.bindGestures();
    this.updateScene(0, 0);
    this.composer.render();
  }

  private defaultZoom(): number {
    const aspect = window.innerWidth / Math.max(window.innerHeight, 1);
    const portrait = window.innerWidth <= 768 || aspect < 0.85;
    return portrait ? clamp(7.4 / Math.max(aspect, 0.42), 14, 19.2) : 11.6;
  }

  private isPortrait(): boolean {
    const aspect = window.innerWidth / Math.max(window.innerHeight, 1);
    return window.innerWidth <= 768 || aspect < 0.85;
  }

  private density(): number {
    const compact = window.innerWidth < 720 || (navigator.hardwareConcurrency ?? 8) <= 4;
    return compact ? 0.45 : 1;
  }

  private buildHeart(uniforms: Record<string, IUniform>): Points {
    const count = 2200;
    const rand = random(12252026);
    const position = new Float32Array(count * 3);
    const size = new Float32Array(count);
    const rim = new Float32Array(count);
    const seed = new Float32Array(count);
    for (let i = 0; i < count; i += 1) {
      const t = rand() * TAU;
      const hx = 16 * Math.pow(Math.sin(t), 3);
      const hy = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
      const isRim = rand() < 0.78;
      const fill = isRim ? 0.9 + rand() * 0.12 : Math.pow(rand(), 0.55) * 0.86;
      const scale = 0.0295;
      position[i * 3] = hx * scale * fill;
      position[i * 3 + 1] = hy * scale * fill;
      position[i * 3 + 2] = (rand() - 0.5) * 0.18 * (1 - fill * 0.5);
      size[i] = isRim ? 1.15 + rand() * 1.15 : 0.72 + rand() * 0.9;
      rim[i] = isRim ? 1 : 0.45;
      seed[i] = rand();
    }
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(position, 3));
    geo.setAttribute('aSize', new BufferAttribute(size, 1));
    geo.setAttribute('aRim', new BufferAttribute(rim, 1));
    geo.setAttribute('aSeed', new BufferAttribute(seed, 1));
    const mat = new ShaderMaterial({
      uniforms,
      transparent: true,
      blending: AdditiveBlending,
      depthWrite: false,
      vertexShader: HEART_VERT,
      fragmentShader: HEART_FRAG,
    });
    this.disposables.push(geo, mat);
    return new Points(geo, mat);
  }

  private buildRibbon(uniforms: Record<string, IUniform>): Points {
    const count = Math.round(6800 * this.density());
    const rand = random(19981225);
    const pos = new Float32Array(count * 3);
    const prog = new Float32Array(count);
    const size = new Float32Array(count);
    const seed = new Float32Array(count);
    const core = new Float32Array(count);
    const pt = new Vector3();
    for (let i = 0; i < count; i += 1) {
      const u = 1 - Math.pow(rand(), 0.72);
      spiral(u, pt);
      const isCore = rand() < 0.7;
      const spread = (isCore ? 0.036 : 0.105) * (1 - u * 0.35);
      const a = rand() * TAU;
      const r = Math.pow(rand(), 0.6) * spread;
      pos[i * 3] = pt.x + Math.cos(a) * r;
      pos[i * 3 + 1] = pt.y + (rand() - 0.5) * spread * 1.15;
      pos[i * 3 + 2] = pt.z + Math.sin(a) * r;
      prog[i] = u;
      size[i] = isCore ? 0.85 + rand() * 1.35 : 0.55 + rand() * 1.15;
      seed[i] = rand() * Math.PI * 2;
      core[i] = isCore ? 1 : 0.42;
    }
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(pos, 3));
    geo.setAttribute('aProgress', new BufferAttribute(prog, 1));
    geo.setAttribute('aSize', new BufferAttribute(size, 1));
    geo.setAttribute('aSeed', new BufferAttribute(seed, 1));
    geo.setAttribute('aCore', new BufferAttribute(core, 1));
    const mat = new ShaderMaterial({
      uniforms,
      transparent: true,
      blending: AdditiveBlending,
      depthWrite: false,
      vertexShader: RIBBON_VERT,
      fragmentShader: RIBBON_FRAG,
    });
    this.disposables.push(geo, mat);
    return new Points(geo, mat);
  }

  private buildTree(): BufferGeometry {
    const count = Math.round(42000 * this.density());
    const rand = random(19981225);
    const pos = new Float32Array(count * 3);
    const origin = new Float32Array(count * 3);
    const colorMix = new Float32Array(count);
    const size = new Float32Array(count);
    const reveal = new Float32Array(count);
    const phase = new Float32Array(count);
    const pt = new Vector3();
    for (let i = 0; i < count; i += 1) {
      const i3 = i * 3;
      const u = 1 - Math.pow(rand(), 0.75);
      const maxR = TREE_BASE_R * Math.pow(1 - u, 0.92);
      const tierPos = u * 14;
      const tierFrac = tierPos - Math.floor(tierPos);
      const tierFlare = 0.7 + 0.38 * Math.pow(1 - tierFrac, 0.78);
      const angle = rand() * TAU;
      const branchCount = Math.max(5, Math.round(10 * (1 - u * 0.6)));
      const branchLobe =
        0.85 + 0.2 * Math.pow(Math.sin(angle * branchCount + Math.floor(tierPos) * 1.7) * 0.5 + 0.5, 0.8);
      const radialMix = rand() < 0.76 ? 0.5 + 0.5 * Math.pow(rand(), 0.52) : Math.pow(rand(), 0.72) * 0.58;
      const r = maxR * tierFlare * branchLobe * radialMix;
      const droop = -0.22 * Math.pow(radialMix, 1.75) * (1 - u * 0.72) * (1 - tierFrac * 0.6);
      const y = TREE_BASE_Y + u * TREE_HEIGHT + droop + (rand() - 0.5) * 0.085;
      pos[i3] = Math.cos(angle) * r;
      pos[i3 + 1] = Math.max(0.1, y);
      pos[i3 + 2] = Math.sin(angle) * r;
      spiral(u, pt);
      origin[i3] = pt.x;
      origin[i3 + 1] = pt.y;
      origin[i3 + 2] = pt.z;
      if (radialMix > 0.82 && rand() < 0.74) {
        colorMix[i] = 0.76 + rand() * 0.24;
      } else if (radialMix > 0.5) {
        colorMix[i] = 0.42 + rand() * 0.36;
      } else {
        colorMix[i] = rand() * 0.42;
      }
      size[i] = (0.52 + Math.pow(rand(), 2.2) * 2.25) * (1 - u * 0.2);
      reveal[i] = clamp(u + (rand() - 0.5) * 0.025);
      phase[i] = rand() * TAU;
    }
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(pos, 3));
    geo.setAttribute('aOrigin', new BufferAttribute(origin, 3));
    geo.setAttribute('aColorMix', new BufferAttribute(colorMix, 1));
    geo.setAttribute('aSize', new BufferAttribute(size, 1));
    geo.setAttribute('aReveal', new BufferAttribute(reveal, 1));
    geo.setAttribute('aPhase', new BufferAttribute(phase, 1));
    this.disposables.push(geo);
    return geo;
  }

  private makeTreePoints(geo: BufferGeometry, uniforms: Record<string, IUniform>): Points {
    const mat = new ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      vertexShader: TREE_VERT,
      fragmentShader: TREE_FRAG,
    });
    this.disposables.push(mat);
    const points = new Points(geo, mat);
    points.frustumCulled = false;
    return points;
  }

  private buildRings(uniforms: Record<string, IUniform>): Points {
    const count = 3800;
    const rand = random(1225);
    const pos = new Float32Array(count * 3);
    const phase = new Float32Array(count);
    const rad = new Float32Array(count);
    for (let i = 0; i < count; i += 1) {
      const ringIdx = i % 4;
      const r = 2.55 + ringIdx * 0.62 + (rand() - 0.5) * 0.14;
      const ang = rand() * TAU;
      pos[i * 3] = Math.cos(ang) * r;
      pos[i * 3 + 1] = 0.03;
      pos[i * 3 + 2] = Math.sin(ang) * r;
      phase[i] = ang;
      rad[i] = r;
    }
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(pos, 3));
    geo.setAttribute('aPhase', new BufferAttribute(phase, 1));
    geo.setAttribute('aRad', new BufferAttribute(rad, 1));
    const mat = new ShaderMaterial({
      uniforms,
      transparent: true,
      blending: AdditiveBlending,
      depthWrite: false,
      vertexShader: RING_VERT,
      fragmentShader: RING_FRAG,
    });
    this.disposables.push(geo, mat);
    const points = new Points(geo, mat);
    points.frustumCulled = false;
    return points;
  }

  private charmTexture(markup: string): CanvasTexture {
    const size = 384;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (ctx === null) {
      throw new Error('Unable to acquire 2D context for charm texture.');
    }
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    texture.minFilter = LinearMipmapLinearFilter;
    texture.magFilter = LinearFilter;
    const blob = new Blob([markup], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    this.charmUrls.push(url);
    const img = new Image();
    img.onload = () => {
      ctx.clearRect(0, 0, size, size);
      ctx.save();
      ctx.shadowColor = 'rgba(255, 225, 240, 0.42)';
      ctx.shadowBlur = 12;
      ctx.drawImage(img, 18, 18, size - 36, size - 36);
      ctx.restore();
      texture.needsUpdate = true;
    };
    img.src = url;
    this.disposables.push(texture);
    return texture;
  }

  private buildOrnaments(softDot: CanvasTexture): void {
    const textures = CHARM_SVGS.map((svg) => this.charmTexture(svg));
    const haloBase = new SpriteMaterial({
      map: softDot,
      color: COLOR_HEART_PRIMARY,
      transparent: true,
      opacity: 0.34,
      blending: AdditiveBlending,
      depthWrite: false,
    });
    this.disposables.push(haloBase);
    const order = [0, 1, 2, 3, 2, 0, 1, 3, 2, 1, 0, 3, 2, 1, 0, 2, 3, 1];
    const count = order.length;
    const rand = random(4242);
    for (let i = 0; i < count; i += 1) {
      const u = 0.13 + (i / (count - 1)) * 0.72;
      const ang = i * 2.39996 + 0.45;
      const r = TREE_BASE_R * Math.pow(1 - u, 0.92) * (0.86 + (i % 3) * 0.055);
      const y = TREE_BASE_Y + u * TREE_HEIGHT + 0.08;
      const typeIdx = order[i];
      const holder = new Group();
      holder.position.set(Math.cos(ang) * r, y, Math.sin(ang) * r);

      const haloMat = haloBase.clone();
      const halo = new Sprite(haloMat);
      halo.position.set(0, -0.18, 0);
      halo.scale.setScalar(0.68);
      holder.add(halo);

      const spriteMat = new SpriteMaterial({
        map: textures[typeIdx],
        color: new Color(0xffffff),
        transparent: true,
        opacity: 0.96,
        depthWrite: false,
        toneMapped: false,
      });
      const sprite = new Sprite(spriteMat);
      sprite.center.set(0.5, 0.88);
      holder.add(sprite);
      holder.scale.setScalar(0.0001);
      this.treeGroup.add(holder);
      this.disposables.push(haloMat, spriteMat);

      const typeSize = typeIdx === 0 ? 1.18 : typeIdx === 3 ? 1.06 : 0.96;
      const tierSize = mix(0.64, 0.44, u);
      this.ornaments.push({
        holder,
        spriteMat,
        haloMat,
        delay: 4.9 + (i / count) * 1.1,
        baseScale: typeSize * tierSize,
        swayPhase: rand() * TAU,
        swaySpeed: 1.35 + rand() * 0.65,
        swayAmp: 0.065 + rand() * 0.04,
      });
    }
  }

  private buildSnow(map: CanvasTexture): {
    geometry: BufferGeometry;
    material: PointsMaterial;
    vel: Float32Array;
    points: Points;
  } {
    const count = 1500;
    const rand = random(777);
    const pos = new Float32Array(count * 3);
    const vel = new Float32Array(count);
    for (let i = 0; i < count; i += 1) {
      pos[i * 3] = (rand() - 0.5) * 24;
      pos[i * 3 + 1] = rand() * 12 - 1;
      pos[i * 3 + 2] = (rand() - 0.5) * 18 - 2;
      vel[i] = 0.16 + rand() * 0.36;
    }
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(pos, 3));
    const mat = new PointsMaterial({
      map,
      color: 0xffeef8,
      size: 0.11,
      transparent: true,
      opacity: 0.32,
      blending: AdditiveBlending,
      depthWrite: false,
    });
    this.disposables.push(geo, mat);
    return { geometry: geo, material: mat, vel, points: new Points(geo, mat) };
  }

  public start(): void {
    if (this.rafId !== null) {
      return;
    }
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
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(width, height, false);
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(width, height);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.userZoom = this.defaultZoom();
  }

  private tick = (now: number): void => {
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
    this.lastTime = now;
    if (!this.lost) {
      this.elapsed += dt;
      this.updateScene(this.elapsed, dt);
      this.composer.render();
    }
    this.rafId = window.requestAnimationFrame(this.tick);
  };

  private triggerPulse(): void {
    this.pulseProgress = -0.15;
  }

  private updateScene(t: number, dt: number): void {
    const { heart, ribbon, tree, reflect, ring, floor } = this.uniforms;
    heart.uTime.value = t;
    ribbon.uTime.value = t;
    tree.uTime.value = t;
    reflect.uTime.value = t;
    ring.uTime.value = t;

    if (this.pulseProgress >= -0.2) {
      this.pulseProgress += dt * 1.35;
      if (this.pulseProgress > 1.35) {
        this.pulseProgress = -1;
      }
    }
    tree.uPulsePos.value = this.pulseProgress;
    reflect.uPulsePos.value = this.pulseProgress;

    const raw = clamp((t - SPIRAL_START) / SPIRAL_DURATION);
    const smoothStart = raw * raw * (3 - 2 * raw);
    const progress = 0.74 * raw + 0.26 * smoothStart;
    const started = progress > 0.0005;
    this.ribbonPoints.visible = started;
    this.treePoints.visible = started;
    this.treeReflect.visible = started;
    ribbon.uProgress.value = progress;
    tree.uProgress.value = progress;
    reflect.uProgress.value = progress;
    floor.uGlow.value = 0.28 + 0.72 * smoothstep(progress, 0.05, 0.85);

    ring.uAppear.value = easeOutCubic(clamp((t - 3) / 1.8));
    this.treeGroup.rotation.y = Math.max(0, t - 4.2) * 0.16;
    heart.uBloom.value = easeOutCubic(clamp(t / 0.55));

    // 飞星三阶段: 悬停滑向螺旋起点 → 沿螺旋滑翔 → 顶点爆开为树冠心
    if (t < SPIRAL_START) {
      const blend = smoothstep(t, 0.68, SPIRAL_START);
      spiral(0, this.tmpStar);
      this.flyingStar.visible = true;
      this.flyingStar.position.set(
        mix(0, this.tmpStar.x, blend),
        mix(1.05 + Math.sin(t * 2.4) * 0.05, this.tmpStar.y + 0.12, blend),
        mix(0, this.tmpStar.z, blend),
      );
      this.flyingStar.scale.setScalar(mix(1.12, 0.86, blend));
      this.flyingStar.rotation.y = Math.sin(t * 1.8) * 0.32 * (1 - blend);
      this.flyingStar.rotation.z = 0;
      this.starFlare.scale.setScalar(1.4 + 0.16 * Math.sin(t * 3.6));
      this.starFlareMat.opacity = 0.28;
      this.mirrorStarMat.opacity = 0.42 * (1 - blend);
    } else if (raw < 1) {
      spiral(progress, this.tmpStar);
      this.tmpStar.applyAxisAngle(UP, this.treeGroup.rotation.y);
      this.flyingStar.visible = true;
      this.flyingStar.position.copy(this.tmpStar);
      this.flyingStar.position.y += 0.14;
      this.flyingStar.scale.setScalar(mix(0.84, 0.96, progress));
      this.flyingStar.rotation.y = t * 1.25;
      this.flyingStar.rotation.z = Math.sin(t * 2.2) * 0.1;
      this.starFlare.scale.setScalar(1.45);
      this.starFlareMat.opacity = 0.34;
      this.mirrorStarMat.opacity = 0;
    } else {
      if (!this.apexPulseFired) {
        this.apexPulseFired = true;
        this.triggerPulse();
      }
      const apexT = t - (SPIRAL_START + SPIRAL_DURATION);
      const settle = easeOutCubic(clamp(apexT / 0.75));
      this.flyingStar.visible = true;
      this.flyingStar.position.set(0, mix(TREE_BASE_Y + TREE_HEIGHT + 0.14, HEART_Y, settle), 0);
      this.flyingStar.scale.setScalar(mix(0.96, 1.02, settle));
      this.flyingStar.rotation.y = this.treeGroup.rotation.y;
      this.flyingStar.rotation.z = 0;
      const flash = Math.sin(Math.min(1, apexT / 0.85) * Math.PI);
      this.starFlare.scale.setScalar(1.2 + flash * 1.35);
      this.starFlareMat.opacity = 0.16 + flash * 0.55;
      this.mirrorStarMat.opacity = 0;
    }

    // 挂饰: 弹出(easeOutBack) + 顶部枢轴钟摆 + 3D 深度明暗
    this.camera.getWorldDirection(this.camDir);
    for (const item of this.ornaments) {
      const p = clamp((t - item.delay) / 0.85);
      if (p > 0) {
        item.holder.scale.setScalar(item.baseScale * easeOutBack(p));
        item.spriteMat.rotation = Math.sin(t * item.swaySpeed + item.swayPhase) * item.swayAmp;
        item.holder.getWorldPosition(this.tmpWorld);
        const depth = -(this.tmpWorld.x * this.camDir.x + this.tmpWorld.z * this.camDir.z);
        const front = clamp((depth + 2.2) / 4.4);
        const shade = mix(0.46, 0.96, front);
        item.spriteMat.color.setRGB(shade, shade * 0.98, shade);
        item.spriteMat.opacity = mix(0.62, 0.98, front) * Math.min(1, p * 1.4);
        item.haloMat.opacity = mix(0.1, 0.32, front) * Math.min(1, p * 1.4);
      } else {
        item.holder.scale.setScalar(0.0001);
      }
    }

    // 环境雪加深 + 下落
    const boost = clamp((t - 2) / 4.5);
    this.snowMat.opacity = mix(0.28, 0.78, boost);
    const snowArr = this.snowGeo.attributes.position.array as Float32Array;
    for (let i = 0; i < this.snowVel.length; i += 1) {
      const idx = i * 3;
      snowArr[idx + 1] -= this.snowVel[i] * dt;
      snowArr[idx] += Math.sin(t * 0.5 + i) * 0.0018;
      if (snowArr[idx + 1] < -0.5) {
        snowArr[idx + 1] = 10.5;
        snowArr[idx] = (Math.random() - 0.5) * 24;
      }
    }
    this.snowGeo.attributes.position.needsUpdate = true;

    // 相机: 球坐标平滑跟随
    this.currentYaw += (this.userYaw - this.currentYaw) * 0.08;
    this.currentPitch += (this.userPitch - this.currentPitch) * 0.08;
    this.currentZoom += (this.userZoom - this.currentZoom) * 0.08;
    const portrait = this.isPortrait();
    const lookY = portrait ? 1.45 : 2.75;
    const baseY = portrait ? 2.25 : 2.65;
    const sway = Math.sin(t * 0.16) * 0.03;
    const horiz = Math.cos(this.currentPitch) * this.currentZoom;
    this.camera.position.x = Math.sin(this.currentYaw + sway) * horiz;
    this.camera.position.z = Math.cos(this.currentYaw + sway) * horiz;
    this.camera.position.y = baseY + Math.sin(this.currentPitch) * this.currentZoom * 0.72;
    this.camera.lookAt(0, lookY, 0);
  }

  private distance(): number {
    const pts = [...this.touches.values()];
    if (pts.length < 2) {
      return 0;
    }
    return Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
  }

  private bindGestures(): void {
    const signal = this.abort.signal;

    const down = (event: PointerEvent): void => {
      if (event.button !== 0) {
        return;
      }
      this.touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
      this.dragging = true;
      this.pointerDown = { x: event.clientX, y: event.clientY };
      this.lastPointer = { x: event.clientX, y: event.clientY };
      if (this.touches.size === 2) {
        this.dragging = false;
        this.pinchStartDist = this.distance();
        this.pinchStartZoom = this.userZoom;
      }
    };

    const move = (event: PointerEvent): void => {
      if (!this.touches.has(event.pointerId)) {
        return;
      }
      this.touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (this.touches.size === 2) {
        if (this.pinchStartDist > 0) {
          this.userZoom = clamp(this.pinchStartZoom * (this.pinchStartDist / Math.max(this.distance(), 10)), 8.2, 22);
        }
        return;
      }
      if (!this.dragging) {
        return;
      }
      const dx = event.clientX - this.lastPointer.x;
      const dy = event.clientY - this.lastPointer.y;
      this.lastPointer = { x: event.clientX, y: event.clientY };
      this.userYaw += dx * 0.0055;
      this.userPitch = clamp(this.userPitch + dy * 0.0038, -0.32, 0.45);
    };

    const up = (event: PointerEvent): void => {
      if (!this.touches.has(event.pointerId)) {
        return;
      }
      this.touches.delete(event.pointerId);
      if (this.touches.size < 2) {
        this.pinchStartDist = 0;
      }
      if (!this.dragging) {
        return;
      }
      this.dragging = false;
      const moved = Math.hypot(event.clientX - this.pointerDown.x, event.clientY - this.pointerDown.y);
      if (moved < 6 && event.target === this.canvas) {
        this.triggerPulse();
      }
    };

    const wheel = (event: WheelEvent): void => {
      event.preventDefault();
      this.userZoom = clamp(this.userZoom + event.deltaY * 0.006, 7.6, 22);
    };

    const contextLost = (event: Event): void => {
      event.preventDefault();
      this.lost = true;
      this.options.onError?.('WebGL context lost.');
    };
    const contextRestored = (): void => {
      this.lost = false;
      this.options.onRecover?.();
      this.resize();
      this.updateScene(this.elapsed, 0);
      this.composer.render();
    };
    const visibility = (): void => {
      if (document.hidden) {
        this.stop();
      } else {
        this.start();
      }
    };

    this.canvas.addEventListener('pointerdown', down, { signal });
    window.addEventListener('pointermove', move, { signal });
    window.addEventListener('pointerup', up, { signal });
    this.canvas.addEventListener('wheel', wheel, { signal, passive: false });
    this.canvas.addEventListener('webglcontextlost', contextLost, { signal });
    this.canvas.addEventListener('webglcontextrestored', contextRestored, { signal });
    document.addEventListener('visibilitychange', visibility, { signal });
  }

  public dispose(): void {
    this.stop();
    this.abort.abort();
    for (const item of this.disposables) {
      item.dispose();
    }
    for (const url of this.charmUrls) {
      URL.revokeObjectURL(url);
    }
    this.composer.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}
