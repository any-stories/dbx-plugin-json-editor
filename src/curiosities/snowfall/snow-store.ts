/**
 * 飘雪特效控制器
 *
 * 提供 __crush.snow 调试入口, 支持特效开关、积雪调整及清雪.
 * 对外提供不可变状态快照, 通过 useSyncExternalStore 订阅状态变更.
 */

import { isChristmas, subscribeSurprise } from '../surprise-store';

/** 控制台可传入的调试项; enabled='auto' 恢复为按日期判定 */
export interface SnowConsoleOptions {
  enabled?: boolean | 'auto';
  level?: number;
  clear?: boolean;
  cap?: boolean;
}

export interface SnowStatus {
  enabled: boolean;
  source: 'date' | 'console';
  level: number;
  cap: boolean;
  christmas: boolean;
}

interface SnowState {
  /** null = 跟随日期; true/false = 控制台强制覆盖 */
  override: boolean | null;
  level: number;
  /** 递增即触发积雪平滑回落 */
  clearToken: number;
  /** 是否显示 panel 顶部积雪帽 */
  cap: boolean;
}

/** 组件消费的视图: enabled 决定挂载, level/clearToken 驱动引擎, cap 控制帽檐 */
export interface SnowView {
  enabled: boolean;
  level: number;
  clearToken: number;
  cap: boolean;
}

const DEFAULT_LEVEL = 0.55;
let state: SnowState = { override: null, level: DEFAULT_LEVEL, clearToken: 0, cap: true };
let view: SnowView = { enabled: false, level: DEFAULT_LEVEL, clearToken: 0, cap: true };
const listeners = new Set<() => void>();

function refreshView(): void {
  view = {
    enabled: state.override ?? isChristmas(),
    level: state.level,
    clearToken: state.clearToken,
    cap: state.cap,
  };
}
refreshView();

export function getSnowStatus(): SnowStatus {
  return {
    enabled: view.enabled,
    source: state.override === null ? 'date' : 'console',
    level: state.level,
    cap: state.cap,
    christmas: isChristmas(),
  };
}

function status(): SnowStatus {
  return getSnowStatus();
}

function commit(next: SnowState): SnowStatus {
  state = next;
  refreshView();
  for (const listener of listeners) {
    listener();
  }
  return status();
}

/** useSyncExternalStore 的订阅入口 */
export function subscribeSnow(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** 稳定的不可变快照: 仅在 commit 时替换对象, 满足 useSyncExternalStore 约定 */
export function getSnowSnapshot(): SnowView {
  return view;
}

/** 应用调试项并返回最新状态; 供统一入口 __crush.snow 复用 */
export function applySnowOptions(options?: SnowConsoleOptions): SnowStatus {
  if (options === undefined) {
    console.info(
      '[Crush] usage: __crush.snow({ enabled: true|false|"auto", level: 0..1, clear: true, cap: true|false })',
    );
    return status();
  }
  let next = state;
  if (options.enabled !== undefined) {
    next = { ...next, override: options.enabled === 'auto' ? null : options.enabled };
  }
  if (options.level !== undefined) {
    const level = Math.min(1, Math.max(0.1, options.level));
    next = { ...next, level };
  }
  if (options.clear === true) {
    next = { ...next, clearToken: next.clearToken + 1 };
  }
  if (options.cap !== undefined) {
    next = { ...next, cap: options.cap };
  }
  const result = commit(next);
  console.info('[Crush] snow:', result);
  return result;
}

/** 订阅日期覆盖变化: fakeDate/reset 后重新按日期决议, 无强制覆盖时联动飘雪开关 */
export function installSnowHolidaySync(): () => void {
  return subscribeSurprise(() => {
    refreshView();
    for (const listener of listeners) {
      listener();
    }
  });
}
