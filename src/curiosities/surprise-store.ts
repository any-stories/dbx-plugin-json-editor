/**
 * 节日特效决议与状态快照
 *
 * 默认使用浏览器本地日期, 可通过 __crush 调试入口覆盖日期或强制类型.
 * 快照为不可变对象, 仅在 commit 时替换, 满足 useSyncExternalStore 约定.
 */

import type { ChristmasTreeVariant } from './surprise/effects/christmas-tree/christmas-tree-types';

/** 节日特效类型: 扩展新节日时在此追加判别项 */
export type SurpriseKind = 'default' | 'christmas';

/** 强制展示的类型; null = 按日期自动决议 */
export type ForcedSurprise = SurpriseKind | null;

/** 稳定的不可变快照: 仅 commit 时替换, 满足 useSyncExternalStore 约定 */
export interface SurpriseSnapshot {
  /** 覆盖的日期; null = 真实日期 */
  fakeDate: Date | null;
  /** 强制类型; null = 按日期 */
  forced: ForcedSurprise;
  /** 强制圣诞树变体; null = 随机 */
  variant: ChristmasTreeVariant | null;
}

let snapshot: SurpriseSnapshot = { fakeDate: null, forced: null, variant: null };
const listeners = new Set<() => void>();

function commit(next: SurpriseSnapshot): void {
  snapshot = next;
  for (const listener of listeners) {
    listener();
  }
}

/** useSyncExternalStore 订阅入口 */
export function subscribeSurprise(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** 当前生效快照 */
export function getSurpriseSnapshot(): SurpriseSnapshot {
  return snapshot;
}

/** 当前生效日期: 调试覆盖优先 */
export function currentDate(): Date {
  return snapshot.fakeDate ?? new Date();
}

/** 是否圣诞当日 (12/25) */
export function isChristmas(): boolean {
  const now = currentDate();
  return now.getMonth() === 11 && now.getDate() === 25;
}

/** 是否处于圣诞季 (12/18-12/26) */
export function isChristmasSeason(): boolean {
  const now = currentDate();
  return now.getMonth() === 11 && now.getDate() >= 18 && now.getDate() <= 26;
}

/** 特效类型决议: 优先使用强制配置, 否则根据日期判定 */
export function resolveSurprise(): SurpriseKind {
  return snapshot.forced ?? (isChristmasSeason() ? 'christmas' : 'default');
}

/** 覆盖日期; 传 null 恢复真实日期 */
export function setFakeDate(date: Date | null): void {
  commit({ ...snapshot, fakeDate: date });
}

/** 强制节日特效类型; 传 null 恢复按日期 */
export function setForcedSurprise(forced: ForcedSurprise): void {
  commit({ ...snapshot, forced });
}

/** 强制圣诞树变体; 传 null 恢复随机 */
export function setForcedVariant(variant: ChristmasTreeVariant | null): void {
  commit({ ...snapshot, variant });
}

/** 清除全部调试覆盖 */
export function resetSurprise(): void {
  commit({ fakeDate: null, forced: null, variant: null });
}
