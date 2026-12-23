/**
 * 圣诞飘雪层
 *
 * 使用全屏固定 canvas 覆盖视口, 雪花在底部堆积; 根据 snowEgg store 控制挂载.
 * 由单个 effect 管理引擎生命周期, enabled 变化时重建引擎, 其他配置通过 getter 在每帧读取.
 * level/clearToken 变化无需重建引擎, 避免多个 effect 之间的时序耦合.
 */

import { useEffect, useRef, useSyncExternalStore, type ReactElement } from 'react';
import { SnowfallEngine } from './snowfall-engine';
import { getSnowSnapshot, subscribeSnow } from './snow-store';

export interface SnowfallProps {
  isDark: boolean;
}

export function Snowfall({ isDark }: SnowfallProps): ReactElement | null {
  const view = useSyncExternalStore(subscribeSnow, getSnowSnapshot, getSnowSnapshot);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const isDarkRef = useRef(isDark);

  // isDark 是 prop 而非 store 状态, 用 latest-ref 供引擎 getter 读取, 避免为此重建引擎
  useEffect(() => {
    isDarkRef.current = isDark;
  }, [isDark]);

  // 仅在 enabled 切换时创建/销毁引擎; 配置由 getter 每帧读取, 无需同步 effect
  useEffect(() => {
    if (!view.enabled) {
      return undefined;
    }
    const canvas = canvasRef.current;
    if (canvas === null) {
      return undefined;
    }
    const engine = new SnowfallEngine(canvas, () => {
      const snapshot = getSnowSnapshot();
      return { level: snapshot.level, isDark: isDarkRef.current, clearToken: snapshot.clearToken };
    });
    engine.start();

    const observer = new ResizeObserver(() => engine.resize());
    observer.observe(canvas);

    return () => {
      observer.disconnect();
      engine.stop();
    };
  }, [view.enabled]);

  if (!view.enabled) {
    return null;
  }
  return <canvas ref={canvasRef} className="snowfall" aria-hidden="true" />;
}
