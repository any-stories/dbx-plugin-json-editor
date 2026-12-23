/**
 * 可延后执行且自动清理的回调
 *
 * 重复调用会重置上一次的等待; 组件卸载时清掉挂起的定时器, 不回调已卸载的组件.
 * 供菜单浮层关闭延时等场景使用, 避免在各组件里重复写 timer + cleanup.
 */

import { useCallback, useEffect, useRef } from 'react';

export function useTimeoutCallback(callback: () => void, defaultDelay: number): (delay?: number) => void {
  const callbackRef = useRef(callback);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    callbackRef.current = callback;
  }, [callback]);

  useEffect(
    () => () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    },
    [],
  );

  return useCallback(
    (delay = defaultDelay) => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        callbackRef.current();
      }, delay);
    },
    [defaultDelay],
  );
}
