/**
 * 圣诞树展示层
 *
 * 12/25 入口, 以全屏 3D 圣诞树为主体, 底部展示艺术字 Merry Christmas.
 * 不使用居中玻璃卡片. 加载时随机选择樱花粉或银白水晶主题.
 * 拖拽旋转、双指缩放、上下展开和点击脉冲等交互由引擎绑定至 canvas.
 * 组件负责生命周期、焦点管理、淡出动画及关闭入口.
 * 手势说明通过右下角图标和弹出面板展示, 避免与画布手势冲突.
 * 与爱心粒子保持一致, 不处理 reduced-motion.
 */

import { useEffect, useRef, useState, type ReactElement } from 'react';
import { createPortal } from 'react-dom';
import { GlassButton, GlassCard } from '@zakisheriff/liquid-glass';
import { Icon, type IconName } from '../../../components/icon';
import { useT } from '../../../i18n/use-t';
import { useModalFade } from '../../../hooks/use-modal-fade';
import { useDialogFocus } from '../../../hooks/use-dialog-focus';
import { rejectBackdropClick } from '../../../core/dialog-feedback';
import { createChristmasTreeEngine, type ChristmasTreeEngine } from './christmas-tree/christmas-tree';

const GREETING = 'Merry Christmas';

const GESTURE_TITLE = 'Hand Gestures';
const GESTURE_ITEMS: ReadonlyArray<{ icon: IconName; action: string; effect: string }> = [
  { icon: 'gestureScatter', action: 'Open your hand', effect: 'Scatter the stars' },
  { icon: 'gestureGather', action: 'Close your hand', effect: 'Gather them back' },
  { icon: 'gestureRotate', action: 'Move sideways', effect: 'Rotate the tree' },
  { icon: 'gestureZoom', action: 'Move hands apart or together', effect: 'Zoom in or out' },
];

declare global {
  interface Window {
    __xmasVariant?: 'sakura' | 'silver';
  }
}

export function Christmas({ onClose }: { onClose: () => void }): ReactElement {
  const t = useT();
  const layerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const gestureWrapRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<ChristmasTreeEngine | null>(null);
  const [error, setError] = useState(false);
  const [gesturesOpen, setGesturesOpen] = useState(false);

  const { closing, beginClose } = useModalFade(layerRef, onClose);
  useDialogFocus(layerRef, !closing);

  // 引擎生命周期: 挂载即创建, 卸载完整 dispose
  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas === null) {
      return undefined;
    }
    let created: ReturnType<typeof createChristmasTreeEngine>;
    try {
      created = createChristmasTreeEngine(canvas, {
        onError: () => setError(true),
        onRecover: () => setError(false),
      });
    } catch (cause) {
      console.warn('[Christmas] Failed to create 3D engine:', cause);
      // 异步上报, 避免在 effect 主体内同步 setState (react-hooks/set-state-in-effect)
      queueMicrotask(() => setError(true));
      return undefined;
    }
    const { engine, variant } = created;
    engineRef.current = engine;
    window.__xmasVariant = variant;
    layerRef.current?.classList.add(`is-${variant}`);
    console.info(`[Christmas] variant: ${variant}`);
    engine.start();

    const observer = new ResizeObserver(() => engine.resize());
    observer.observe(canvas);

    return () => {
      observer.disconnect();
      engine.dispose();
      engineRef.current = null;
      delete window.__xmasVariant;
    };
  }, []);

  // ESC 优先关闭手势面板, 面板未打开时关闭浮层.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') {
        return;
      }
      event.stopPropagation();
      if (gesturesOpen) {
        setGesturesOpen(false);
      } else {
        beginClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [beginClose, gesturesOpen]);

  // 点击面板外关闭手势面板 (pointerdown 先于 canvas 手势, 不影响面板内的按钮)
  useEffect(() => {
    if (!gesturesOpen) {
      return undefined;
    }
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Node && gestureWrapRef.current?.contains(target)) {
        return;
      }
      setGesturesOpen(false);
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, [gesturesOpen]);

  return createPortal(
    <div ref={layerRef} className={`christmas-layer${closing ? ' is-closing' : ''}`}>
      <div
        className="christmas-backdrop"
        onMouseDown={(event) => event.preventDefault()}
        onDoubleClick={(event) => event.preventDefault()}
        onContextMenu={(event) => event.preventDefault()}
        onClick={() => rejectBackdropClick(cardRef.current)}
      />
      <canvas ref={canvasRef} className="christmas-canvas" aria-hidden="true" />

      <div ref={cardRef} className="christmas-ui" role="dialog" aria-modal="true" aria-label={GREETING} tabIndex={-1}>
        <div className="christmas-topbar">
          <GlassButton
            size="sm"
            variant="glass"
            className="christmas-close"
            icon={<Icon name="close" />}
            title={t('app.closeDialog')}
            aria-label={t('app.closeDialog')}
            onClick={beginClose}
          />
        </div>

        <div className="christmas-greeting">
          <p className="christmas-greeting-title">{GREETING}</p>
          {error ? <p className="christmas-greeting-error">{t('app.christmasUnavailable')}</p> : null}
        </div>

        <div ref={gestureWrapRef} className="christmas-gestures">
          <button
            type="button"
            className="christmas-gesture-toggle"
            aria-label={GESTURE_TITLE}
            aria-expanded={gesturesOpen}
            aria-haspopup="dialog"
            aria-controls="christmas-gesture-panel"
            title={GESTURE_TITLE}
            onClick={() => setGesturesOpen((open) => !open)}
          >
            <Icon name="gestureScatter" size={18} />
          </button>
          {gesturesOpen ? (
            <GlassCard
              id="christmas-gesture-panel"
              className="christmas-gesture-panel"
              padding="0"
              radius="var(--lg-radius-lg)"
              role="group"
              aria-label={GESTURE_TITLE}
              onContextMenu={(event) => event.preventDefault()}
            >
              <div className="christmas-gesture-panel-head">
                <span className="christmas-gesture-panel-title">{GESTURE_TITLE}</span>
                <button
                  type="button"
                  className="christmas-gesture-panel-close"
                  aria-label={t('app.closeDialog')}
                  onClick={() => setGesturesOpen(false)}
                >
                  <Icon name="close" size={14} />
                </button>
              </div>
              <ul className="christmas-gesture-list">
                {GESTURE_ITEMS.map((item) => (
                  <li key={item.action} className="christmas-gesture-row">
                    <span className="christmas-gesture-row-icon">
                      <Icon name={item.icon} size={16} />
                    </span>
                    <span className="christmas-gesture-row-action">{item.action}</span>
                    <span className="christmas-gesture-row-effect">{item.effect}</span>
                  </li>
                ))}
              </ul>
            </GlassCard>
          ) : null}
        </div>
      </div>
    </div>,
    document.body,
  );
}
