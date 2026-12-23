/**
 * 圣诞飘雪物理引擎
 *
 * 雪花按三层景深下落, 并伴随左右摆动. 接触雪面后进入 merging 状态, 摊平并融入雪堆.
 * 落点通过加权沉积和拉普拉斯平滑更新高度场, 形成随降雪逐渐隆起的积雪效果.
 * 属于节日装饰特效, 与爱心粒子和字标保持一致, 不受 reduced-motion 影响.
 */

// 高度场采样点数 (沿画布宽度均分)
const SAMPLES = 72;
// 雪花总数 (全屏)
const FLAKE_COUNT = 54;

const SNOW = '#ffffff';
const SNOW_SOFT = '#f4f6fa';
const SNOW_SHADE = '#dde3ee';

type FlakeDepth = 'far' | 'mid' | 'near';

interface Flake {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  depth: FlakeDepth;
  phase: number;
  state: 'falling' | 'merging';
  mergeT: number;
  mergeDur: number;
  landX: number;
  landY: number;
}

/** 引擎配置快照: 外部每帧提供, level 控雪堆高度, isDark 控阴影/透明度, clearToken 递增触发清雪 */
export interface SnowOptions {
  level: number;
  isDark: boolean;
  clearToken: number;
}

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

/** 雪堆的自然起伏轮廓, 多个正弦/余弦叠加成连续的丘陵线 */
function baseNorm(u: number): number {
  return (
    0.56 +
    0.16 * Math.sin(u * Math.PI * 2.1 + 0.4) +
    0.1 * Math.cos(u * Math.PI * 4.3 - 0.8) +
    0.06 * Math.sin(u * Math.PI * 6.5)
  );
}

function baseAlphaFor(depth: FlakeDepth, isDark: boolean): number {
  if (isDark) {
    return depth === 'far' ? 0.52 : depth === 'mid' ? 0.8 : 0.96;
  }
  return depth === 'far' ? 0.68 : depth === 'mid' ? 0.86 : 0.98;
}

function makeFlake(width: number, height: number, spawnAbove: boolean): Flake {
  const roll = Math.random();
  const depth: FlakeDepth = roll < 0.36 ? 'far' : roll < 0.72 ? 'mid' : 'near';
  const vyBase = depth === 'far' ? 18 : depth === 'mid' ? 31 : 46;
  const rBase = depth === 'far' ? 1.05 : depth === 'mid' ? 1.55 : 2.2;
  const x = Math.random() * Math.max(1, width);
  const y = spawnAbove ? -8 - Math.random() * 120 : Math.random() * Math.max(1, height - 48);
  return {
    x,
    y,
    vx: (Math.random() - 0.5) * 6,
    vy: vyBase + Math.random() * 12,
    r: rBase + Math.random() * 0.45,
    depth,
    phase: Math.random() * Math.PI * 2,
    state: 'falling',
    mergeT: 0,
    mergeDur: 0.45 + Math.random() * 0.23,
    landX: x,
    landY: y,
  };
}

export class SnowfallEngine {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private width = 1;
  private height = 1;
  private dpr = 1;
  /** 每帧从 getter 读取最新配置, 避免配置变化重建引擎 */
  private readonly getOptions: () => SnowOptions;
  private appliedClearToken: number;

  private drift = new Float32Array(SAMPLES);
  private scratch = new Float32Array(SAMPLES);
  private flakes: Flake[] = [];
  private clearing = false;

  // 雪堆线性渐变缓存: 仅依赖几何(top/bottom), 复用避免每帧分配 CanvasGradient
  private bankGradient: CanvasGradient | null = null;
  private bankGradientTop = 0;
  private bankGradientBottom = 0;

  private rafId: number | null = null;
  private lastTime = 0;
  private elapsed = 0;

  constructor(canvas: HTMLCanvasElement, getOptions: () => SnowOptions) {
    const context = canvas.getContext('2d');
    if (context === null) {
      throw new Error('Unable to acquire 2D canvas context for Snowfall.');
    }
    this.canvas = canvas;
    this.ctx = context;
    this.getOptions = getOptions;
    this.appliedClearToken = getOptions().clearToken;
    this.resize();
    this.flakes = Array.from({ length: FLAKE_COUNT }, () => makeFlake(this.width, this.height, false));
    this.renderFrame();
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
    const nextW = Math.max(1, Math.round(rect.width));
    const nextH = Math.max(1, Math.round(rect.height));
    const nextDpr = Math.min(2, window.devicePixelRatio || 1);
    if (nextW === this.width && nextH === this.height && nextDpr === this.dpr && this.canvas.width > 0) {
      return;
    }
    this.width = nextW;
    this.height = nextH;
    this.dpr = nextDpr;
    this.canvas.width = Math.round(nextW * nextDpr);
    this.canvas.height = Math.round(nextH * nextDpr);
    this.ctx.setTransform(nextDpr, 0, 0, nextDpr, 0, 0);
  }

  private getMaxBankHeight(): number {
    return 18 + clamp(this.getOptions().level, 0.1, 1) * 10;
  }

  private getBaseHeightAtIndex(index: number): number {
    return this.getMaxBankHeight() * baseNorm(index / (SAMPLES - 1));
  }

  private getSurfaceY(x: number): number {
    const clampedX = clamp(x, 0, this.width);
    const t = (clampedX / Math.max(1, this.width)) * (SAMPLES - 1);
    const i0 = Math.floor(t);
    const i1 = Math.min(SAMPLES - 1, i0 + 1);
    const frac = t - i0;
    const h0 = this.getBaseHeightAtIndex(i0) + this.drift[i0];
    const h1 = this.getBaseHeightAtIndex(i1) + this.drift[i1];
    return this.height - (h0 + (h1 - h0) * frac);
  }

  /** 落点附近加权沉积, 再做一次拉普拉斯平滑让雪脊保持顺滑 */
  private depositSnow(x: number): void {
    const index = Math.round((clamp(x, 0, this.width) / Math.max(1, this.width)) * (SAMPLES - 1));
    const weights: ReadonlyArray<readonly [number, number]> = [
      [0, 0.55],
      [-1, 0.3],
      [1, 0.3],
      [-2, 0.12],
      [2, 0.12],
    ];
    const current = this.drift;
    for (const [offset, amount] of weights) {
      const k = index + offset;
      if (k >= 0 && k < SAMPLES) {
        current[k] = Math.min(12, current[k] + amount);
      }
    }
    const next = this.scratch;
    next[0] = current[0];
    next[SAMPLES - 1] = current[SAMPLES - 1];
    for (let i = 1; i < SAMPLES - 1; i += 1) {
      next[i] = 0.18 * current[i - 1] + 0.64 * current[i] + 0.18 * current[i + 1];
    }
    // 交换缓冲复用, 避免每帧分配
    this.drift = next;
    this.scratch = current;
  }

  private tick = (now: number): void => {
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
    this.lastTime = now;
    this.elapsed += dt;
    // clearToken 变化只在越过的那一帧触发回落, 引擎重建与关闭期间的 token 变化不会被误应用
    const clearToken = this.getOptions().clearToken;
    if (clearToken !== this.appliedClearToken) {
      this.appliedClearToken = clearToken;
      this.clearing = true;
    }
    this.stepSimulation(dt);
    this.renderFrame();
    this.rafId = window.requestAnimationFrame(this.tick);
  };

  private stepSimulation(dt: number): void {
    if (this.clearing) {
      let maxDrift = 0;
      for (let i = 0; i < SAMPLES; i += 1) {
        this.drift[i] *= 0.88;
        if (this.drift[i] < 0.05) {
          this.drift[i] = 0;
        }
        if (this.drift[i] > maxDrift) {
          maxDrift = this.drift[i];
        }
      }
      if (maxDrift === 0) {
        this.clearing = false;
      }
    }

    for (let i = 0; i < this.flakes.length; i += 1) {
      const flake = this.flakes[i];
      if (flake.state === 'merging') {
        flake.mergeT += dt / flake.mergeDur;
        if (flake.mergeT >= 1) {
          this.flakes[i] = makeFlake(this.width, this.height, true);
        }
        continue;
      }

      const swayFreq = flake.depth === 'far' ? 0.55 : flake.depth === 'mid' ? 0.85 : 1.1;
      const swayAmp = flake.depth === 'far' ? 7 : flake.depth === 'mid' ? 11 : 16;
      flake.x += (flake.vx + Math.sin(this.elapsed * swayFreq + flake.phase) * swayAmp) * dt;
      flake.y += flake.vy * dt;
      if (flake.x < -6) {
        flake.x = this.width + 4;
      }
      if (flake.x > this.width + 6) {
        flake.x = -4;
      }

      const surfaceY = this.getSurfaceY(flake.x);
      if (flake.y >= surfaceY) {
        flake.state = 'merging';
        flake.landX = flake.x;
        flake.landY = surfaceY;
        flake.mergeT = 0;
        this.depositSnow(flake.x);
      }
    }
  }

  private renderFrame(): void {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.width, this.height);
    this.drawFlakes(ctx);
    this.drawSnowBank(ctx);
  }

  private drawFlakes(ctx: CanvasRenderingContext2D): void {
    const { isDark } = this.getOptions();
    ctx.save();
    if (!isDark) {
      ctx.shadowColor = 'rgba(20, 23, 22, 0.24)';
      ctx.shadowBlur = 2;
      ctx.shadowOffsetY = 0.6;
    }
    for (const flake of this.flakes) {
      const alpha = baseAlphaFor(flake.depth, isDark);
      if (flake.state === 'falling') {
        ctx.globalAlpha = alpha;
        ctx.fillStyle = SNOW;
        ctx.beginPath();
        ctx.arc(flake.x, flake.y, flake.r, 0, Math.PI * 2);
        ctx.fill();
      } else {
        const t = flake.mergeT;
        const y = flake.landY + t * 1.6;
        ctx.save();
        ctx.translate(flake.landX, y);
        ctx.scale(1 + t * 0.7, Math.max(0.2, 1 - t * 0.58));
        ctx.globalAlpha = alpha * (1 - t);
        ctx.fillStyle = SNOW;
        ctx.beginPath();
        ctx.arc(0, 0, flake.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        // 落地瞬间的粉雪光晕
        ctx.save();
        ctx.shadowColor = 'transparent';
        ctx.globalAlpha = 0.22 * (1 - t);
        ctx.strokeStyle = SNOW;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(flake.landX, y, flake.r + t * 4.5, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }
    ctx.restore();
  }

  /** 雪堆渐变只随几何变化, 命中缓存则复用, 省去逐帧 createLinearGradient */
  private getBankGradient(ctx: CanvasRenderingContext2D): CanvasGradient {
    const top = this.height - this.getMaxBankHeight() - 12;
    const bottom = this.height;
    if (this.bankGradient === null || this.bankGradientTop !== top || this.bankGradientBottom !== bottom) {
      const grad = ctx.createLinearGradient(0, top, 0, bottom);
      grad.addColorStop(0, SNOW);
      grad.addColorStop(0.78, SNOW_SOFT);
      grad.addColorStop(1, SNOW_SHADE);
      this.bankGradient = grad;
      this.bankGradientTop = top;
      this.bankGradientBottom = bottom;
    }
    return this.bankGradient;
  }

  private drawSnowBank(ctx: CanvasRenderingContext2D): void {
    const grad = this.getBankGradient(ctx);

    ctx.save();
    ctx.shadowColor = this.getOptions().isDark ? 'rgba(0, 0, 0, 0.22)' : 'rgba(20, 23, 22, 0.13)';
    ctx.shadowBlur = 4;
    ctx.shadowOffsetY = -1;
    ctx.beginPath();
    ctx.moveTo(0, this.height + 4);
    ctx.lineTo(0, this.getSurfaceY(0));
    for (let i = 1; i < SAMPLES - 1; i += 1) {
      const x = (i / (SAMPLES - 1)) * this.width;
      const y = this.height - (this.getBaseHeightAtIndex(i) + this.drift[i]);
      const nextX = ((i + 1) / (SAMPLES - 1)) * this.width;
      const nextY = this.height - (this.getBaseHeightAtIndex(i + 1) + this.drift[i + 1]);
      ctx.quadraticCurveTo(x, y, (x + nextX) * 0.5, (y + nextY) * 0.5);
    }
    ctx.lineTo(this.width, this.getSurfaceY(this.width));
    ctx.lineTo(this.width, this.height + 4);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.restore();
  }
}
