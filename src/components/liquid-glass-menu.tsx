/**
 * LiquidGlassMenu
 *
 *   - DOM: .lg-menu-anchor > (GlassButton | 自定义 trigger) + .lg-menu-surface
 *          > .lg-glass.lg-menu[data-liquid-glass] + .lg-menu__content[role=menu] > button.lg-menu__item
 *   - 样式: 复用库 CSS 的 .lg-menu* 选择器与令牌, 不另造视觉
 *   - 动效: 同一组 springFrom 参数 (OPEN/CLOSE/FADE/FADE_OUT), 同一套 shape()/reveal() 形变与模糊
 *   - 交互: pointerdown/move/up 命中项、haptic、外部点击与 Esc 收起、触发器焦点回归
 *   - trigger / triggerClassName / triggerTitle: 用自定义按钮替代库 GlassButton (弹框选择器需要)
 *   - open / onOpenChange: 受控模式, 让 store 驱动的菜单无需伪造触发器点击
 *   - clampToViewport: 动画期间逐帧把浮层钳制在视口内, 供固定定位的上下文菜单使用
 */

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { GlassButton, createSpring, haptic, springFrom, usePress, type SpringConfig } from '@zakisheriff/liquid-glass';

const OPEN = springFrom(0.36, 0.74);
const CLOSE = springFrom(0.42, 0.66);
const FADE = springFrom(0.24, 1);
const FADE_OUT = springFrom(0.2, 1);

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** 与库内部 Tick 一致的勾选图标 */
function Tick(): ReactElement {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M3.5 8.5l3 3 6-7" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export interface LiquidGlassMenuItem {
  /** 稳定标识; 动态列表 (可用项/enum/上下文菜单) 传入可避免增删重排时错配状态 */
  id?: string;
  label: ReactNode;
  /** Leading icon. */
  icon?: ReactNode;
  /** 有值即成为 menuitemradio; true 显示对勾 */
  checked?: boolean;
  /** 不可撤销动作标红 */
  destructive?: boolean;
  disabled?: boolean;
  onSelect?: () => void;
}

export interface LiquidGlassMenuProps {
  /** 库 GlassButton 的图标; 提供 trigger 时忽略 */
  icon?: ReactNode;
  /** 自定义触发器内容; 提供后渲染普通 button 而非库 GlassButton */
  trigger?: ReactNode;
  triggerTitle?: string;
  triggerClassName?: string;
  items: LiquidGlassMenuItem[];
  /** 触发器与浮层的无障碍名称 */
  'aria-label': string;
  /** 浮层从触发器哪一侧展开, 默认 end (右) */
  align?: 'start' | 'end';
  size?: 'sm' | 'md' | 'lg';
  /** 浮层宽度, 默认 230 */
  width?: number;
  check?: ReactNode;
  className?: string;
  /** 受控开关; 不传则内部管理 (库行为) */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** 动画期间逐帧钳制浮层在视口内 (库不做边界修正) */
  clampToViewport?: boolean;
  /** 把浮层 portal 到 body (弹框 overflow:hidden 会裁掉原地浮层); 默认 false 保持库行为 */
  portalSurface?: boolean;
}

/** 菜单展开动画控制器: 库的 spring facade 外再包一层, 收起时同步淡出与 pointer-events */
interface MenuSpring {
  readonly value: number;
  readonly velocity: number;
  readonly target: number;
  tune(config: SpringConfig): void;
  set(target: number, instant?: boolean): void;
  impulse(velocity: number): void;
  stop(): void;
}

export function LiquidGlassMenu({
  icon,
  trigger,
  triggerTitle,
  triggerClassName,
  items,
  'aria-label': ariaLabel,
  align = 'end',
  size = 'md',
  width = 230,
  check,
  className,
  open: openProp,
  onOpenChange,
  clampToViewport = false,
  portalSurface = false,
}: LiquidGlassMenuProps): ReactElement {
  const [internalOpen, setInternalOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const isControlled = openProp !== undefined;
  const open = isControlled ? openProp : internalOpen;

  const anchorRef = useRef<HTMLSpanElement>(null);
  const portalHostRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const surfaceRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const springRef = useRef<MenuSpring | null>(null);

  const requestOpen = useCallback(
    (next: boolean): void => {
      if (isControlled) {
        onOpenChange?.(next);
      } else {
        setInternalOpen(next);
      }
    },
    [isControlled, onOpenChange],
  );

  usePress(surfaceRef, { grow: 0.035, lean: 6, stretch: 0.1, disabled: !mounted });

  useEffect(() => {
    if (!open) {
      if (springRef.current !== null) {
        springRef.current.tune(CLOSE);
        springRef.current.set(0);
      }
      return undefined;
    }
    // 延迟一帧挂载: React 19 lint 禁止在 effect 体内同步 setState; 首帧由 layout effect 建 spring 后直接展开
    const frame = requestAnimationFrame(() => {
      setMounted(true);
      if (springRef.current !== null) {
        springRef.current.tune(OPEN);
        springRef.current.set(1);
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [open]);

  // 展开/收起形变: 与库 GlassMenu 的 useLayoutEffect([mounted]) 完全一致
  useLayoutEffect(() => {
    if (!mounted) {
      return undefined;
    }
    const surface = surfaceRef.current;
    const panel = panelRef.current;
    const content = contentRef.current;
    const button = triggerRef.current;
    if (surface === null || panel === null || content === null || button === null) {
      return undefined;
    }

    const w = button.offsetWidth;
    const h = button.offsetHeight;
    if (portalSurface && portalHostRef.current !== null) {
      const rect = button.getBoundingClientRect();
      const host = portalHostRef.current;
      host.style.left = `${rect.left}px`;
      host.style.top = `${rect.top}px`;
      host.style.width = `${rect.width}px`;
      host.style.height = `${rect.height}px`;
    }
    const W = Math.max(w, Math.min(width, window.innerWidth - 24));
    content.style.width = `${W}px`;
    const H = Math.max(h, content.offsetHeight);
    surface.style.width = `${W}px`;
    surface.style.height = `${H}px`;

    const end = align === 'end';
    const box = { cw: w, ch: h, r: h / 2 };
    let scaleNow = 1;
    let closing = false;

    const clipContent = (): void => {
      const k = scaleNow;
      const right = Math.max(0, W - box.cw / k);
      const bottom = Math.max(0, H - box.ch / k);
      content.style.clipPath =
        box.cw >= W - 0.5 && box.ch >= H - 0.5 && k === 1
          ? ''
          : `inset(0 ${end ? 0 : right}px ${bottom}px ${end ? right : 0}px round ${box.r / k}px)`;
    };

    const shape = (p: number): void => {
      const cw = Math.max(1, w + (W - w) * p);
      const ch = Math.max(1, h + (H - h) * p);
      const sx = cw / W;
      const sy = ch / H;
      panel.style.transform = `scale(${sx}, ${sy})`;
      const land = clamp((p - 0.5) / 0.5, 0, 1);
      const r = (Math.min(cw, ch) / 2) * (1 - land) + 24 * land;
      panel.style.borderRadius = `${r / sx}px / ${r / sy}px`;
      box.cw = cw;
      box.ch = ch;
      box.r = r;
      clipContent();
      const k = clamp(p / (closing ? 0.7 : 0.35), 0, 1);
      panel.style.opacity = String(closing ? Math.min(1, k * 1.4) : k);
      button.style.opacity = String(1 - k);
      button.style.scale = closing && p < -5e-4 ? `${1 - p * 0.6} ${1 + p * 1.2}` : '';
    };

    const reveal = (q: number): void => {
      const t = clamp(q, 0, 1);
      const blur = 9 * (1 - t) ** 2.5;
      content.style.opacity = String(t);
      scaleNow = t < 0.999 ? 0.82 + 0.18 * t : 1;
      content.style.scale = scaleNow === 1 ? '' : String(scaleNow);
      clipContent();
      content.style.filter = blur > 0.05 ? `blur(${blur.toFixed(2)}px)` : 'none';
    };

    shape(0);
    reveal(0);
    const shapeSpring = createSpring(0, OPEN, (p, velocity) => {
      shape(p);
      if (springRef.current?.target === 0 && p === 0 && velocity === 0) {
        button.style.opacity = '';
        button.style.scale = '';
        setMounted(false);
      }
    });
    const fadeSpring = createSpring(0, FADE, reveal);
    const spring: MenuSpring = {
      get value() {
        return shapeSpring.value;
      },
      get velocity() {
        return shapeSpring.velocity;
      },
      get target() {
        return shapeSpring.target;
      },
      tune: (config) => shapeSpring.tune(config),
      impulse: (velocity) => shapeSpring.impulse(velocity),
      stop: () => {
        shapeSpring.stop();
        fadeSpring.stop();
      },
      set(target, instant) {
        closing = target === 0;
        surface.style.pointerEvents = closing ? 'none' : '';
        fadeSpring.tune(target !== 0 ? FADE : FADE_OUT);
        fadeSpring.set(target, instant);
        shapeSpring.set(target, instant);
      },
    };
    springRef.current = spring;
    spring.set(1);
    content.querySelector<HTMLElement>('[role^="menuitem"]:not([disabled])')?.focus({ preventScroll: true });

    return () => {
      spring.stop();
      springRef.current = null;
      button.style.opacity = '';
      button.style.scale = '';
    };
  }, [mounted, align, width, portalSurface]);

  // portal 模式下触发器滚动/窗口缩放时同步宿主位置 (浮层仍走库同款 spring)
  useEffect(() => {
    if (!mounted || !portalSurface) {
      return undefined;
    }
    const button = triggerRef.current;
    const host = portalHostRef.current;
    if (button === null || host === null) {
      return undefined;
    }
    const reposition = (): void => {
      const rect = button.getBoundingClientRect();
      host.style.left = `${rect.left}px`;
      host.style.top = `${rect.top}px`;
      host.style.width = `${rect.width}px`;
      host.style.height = `${rect.height}px`;
    };
    window.addEventListener('resize', reposition);
    window.addEventListener('scroll', reposition, true);
    return () => {
      window.removeEventListener('resize', reposition);
      window.removeEventListener('scroll', reposition, true);
    };
  }, [mounted, portalSurface]);

  // 视口钳制: 库只按锚点摆放, 贴边时可能出屏. 展开期间尺寸随 spring 变化, 逐帧按未平移基准重算
  useEffect(() => {
    if (!mounted || !clampToViewport) {
      return undefined;
    }
    const surface = surfaceRef.current;
    const content = contentRef.current;
    if (surface === null || content === null) {
      return undefined;
    }
    const applied = { dx: 0, dy: 0 };
    let frame = 0;
    const start = performance.now();
    const tick = (): void => {
      const box = content.getBoundingClientRect();
      if (box.width !== 0 && box.height !== 0) {
        const left = box.left - applied.dx;
        const right = box.right - applied.dx;
        const top = box.top - applied.dy;
        const bottom = box.bottom - applied.dy;
        const dx = right > window.innerWidth - 8 ? window.innerWidth - 8 - right : left < 8 ? 8 - left : 0;
        const dy = bottom > window.innerHeight - 8 ? window.innerHeight - 8 - bottom : top < 8 ? 8 - top : 0;
        applied.dx = dx;
        applied.dy = dy;
        // 只平移浮层, 不平移触发器 (usePress 写的是 scale/translate, 与 transform 不冲突)
        surface.style.transform = dx === 0 && dy === 0 ? '' : `translate(${Math.round(dx)}px, ${Math.round(dy)}px)`;
      }
      if (performance.now() - start < 1200) {
        frame = requestAnimationFrame(tick);
      }
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      surface.style.transform = '';
    };
  }, [mounted, clampToViewport]);

  // 指针命中与 haptic: 与库 GlassMenu 的 useLayoutEffect([mounted]) 一致
  useEffect(() => {
    if (!mounted) {
      return undefined;
    }
    const surface = surfaceRef.current;
    if (surface === null) {
      return undefined;
    }
    let held: number | null = null;
    let hot: HTMLElement | null = null;
    const itemAt = (x: number, y: number): HTMLElement | null =>
      document.elementFromPoint(x, y)?.closest<HTMLElement>('.lg-menu__item:not(:disabled)') ?? null;
    const light = (next: HTMLElement | null): void => {
      if (next === hot) {
        return;
      }
      hot?.removeAttribute('data-active');
      hot = next;
      if (hot !== null) {
        hot.setAttribute('data-active', '');
        haptic();
      }
    };
    const down = (event: PointerEvent): void => {
      if (!event.isPrimary || event.button !== 0) {
        return;
      }
      held = event.pointerId;
      hot = null;
      light(itemAt(event.clientX, event.clientY));
    };
    const move = (event: PointerEvent): void => {
      if (event.pointerId === held) {
        light(itemAt(event.clientX, event.clientY));
      }
    };
    const up = (event: PointerEvent): void => {
      if (event.pointerId !== held) {
        return;
      }
      held = null;
      const target = hot;
      light(null);
      const index = target === null ? -1 : Number(target.dataset.index);
      const item = items[index];
      if (item !== undefined && item.disabled !== true) {
        event.preventDefault();
        haptic();
        item.onSelect?.();
        requestOpen(false);
      }
    };
    const cancel = (event: PointerEvent): void => {
      if (event.pointerId !== held) {
        return;
      }
      held = null;
      light(null);
    };
    const hold = (event: TouchEvent): void => {
      if (held !== null && event.cancelable) {
        event.preventDefault();
      }
    };
    surface.addEventListener('pointerdown', down);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    surface.addEventListener('touchmove', hold, { passive: false });
    return () => {
      surface.removeEventListener('pointerdown', down);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      surface.removeEventListener('touchmove', hold);
    };
  }, [mounted, items, requestOpen]);

  // 外部点击 / Esc 收起, 与库一致
  useEffect(() => {
    if (!open) {
      return undefined;
    }
    const outside = (event: PointerEvent): void => {
      if (!(event.target instanceof Node)) {
        return;
      }
      if (anchorRef.current?.contains(event.target) !== true && surfaceRef.current?.contains(event.target) !== true) {
        requestOpen(false);
      }
    };
    const key = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        requestOpen(false);
        triggerRef.current?.focus({ preventScroll: true });
      }
    };
    document.addEventListener('pointerdown', outside, true);
    window.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      window.removeEventListener('keydown', key);
    };
  }, [open, requestOpen]);

  // 键盘导航
  const onContentKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
      return;
    }
    const buttons = Array.from(contentRef.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? []);
    if (buttons.length === 0) {
      return;
    }
    const current = document.activeElement instanceof HTMLButtonElement ? buttons.indexOf(document.activeElement) : -1;
    let next: number;
    if (event.key === 'Home') {
      next = 0;
    } else if (event.key === 'End') {
      next = buttons.length - 1;
    } else {
      const step = event.key === 'ArrowDown' ? 1 : -1;
      next = (current + step + buttons.length) % buttons.length;
    }
    event.preventDefault();
    buttons[next]?.focus({ preventScroll: true });
  };

  const select = (item: LiquidGlassMenuItem): void => {
    haptic();
    item.onSelect?.();
    requestOpen(false);
  };

  const triggerNode =
    trigger !== undefined ? (
      <button
        ref={triggerRef}
        type="button"
        className={`glass-menu-trigger ${triggerClassName ?? ''}`.trim()}
        title={triggerTitle}
        aria-label={ariaLabel}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => requestOpen(!open)}
      >
        {trigger}
      </button>
    ) : (
      <GlassButton
        ref={triggerRef}
        size={size}
        icon={icon}
        aria-label={ariaLabel}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => requestOpen(!open)}
      />
    );

  const surfaceNode = mounted ? (
    <div ref={surfaceRef} className="lg-menu-surface">
      <div ref={panelRef} className="lg-glass lg-menu" data-liquid-glass="" aria-hidden="true" />
      <div
        ref={contentRef}
        className="lg-menu__content"
        role="menu"
        aria-label={ariaLabel}
        onKeyDown={onContentKeyDown}
      >
        {items.map((item, index) => (
          <button
            key={item.id ?? index}
            type="button"
            role={item.checked === undefined ? 'menuitem' : 'menuitemradio'}
            aria-checked={item.checked}
            className="lg-menu__item"
            data-destructive={item.destructive ? '' : undefined}
            data-index={index}
            disabled={item.disabled}
            onClick={(event) => {
              if (event.detail === 0) {
                select(item);
              }
            }}
          >
            {item.icon != null ? <span className="lg-menu__icon">{item.icon}</span> : null}
            <span className="lg-menu__label">{item.label}</span>
            {item.checked === true ? <span className="lg-menu__check">{check ?? <Tick />}</span> : null}
          </button>
        ))}
      </div>
    </div>
  ) : null;

  if (portalSurface) {
    return (
      <>
        <span ref={anchorRef} className={['lg-menu-anchor', className].filter(Boolean).join(' ')} data-align={align}>
          {triggerNode}
        </span>
        {mounted
          ? createPortal(
              <div
                ref={portalHostRef}
                className="glass-menu-portal-host"
                data-align={align}
                style={{
                  position: 'fixed',
                  left: 0,
                  top: 0,
                  width: 0,
                  height: 0,
                  zIndex: 1200,
                  fontFamily: 'var(--main-font-family)',
                }}
              >
                {surfaceNode}
              </div>,
              document.body,
            )
          : null}
      </>
    );
  }

  return (
    <span ref={anchorRef} className={['lg-menu-anchor', className].filter(Boolean).join(' ')} data-align={align}>
      {triggerNode}
      {surfaceNode}
    </span>
  );
}
