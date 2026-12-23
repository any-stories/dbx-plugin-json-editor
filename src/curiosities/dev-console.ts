/**
 * 开发调试入口: window.__crush
 *
 * - fakeDate(date)
 * - snow(options)
 * - openFestive/openXmas/openNiceDay
 * - variant(name)
 * - status()/reset()
 *
 */

import {
  currentDate,
  getSurpriseSnapshot,
  isChristmas,
  isChristmasSeason,
  resetSurprise,
  resolveSurprise,
  setFakeDate,
  setForcedSurprise,
  setForcedVariant,
  type ForcedSurprise,
  type SurpriseKind,
} from './surprise-store';
import { applySnowOptions, getSnowStatus, type SnowConsoleOptions, type SnowStatus } from './snowfall/snow-store';
import type { ChristmasTreeVariant } from './surprise/effects/christmas-tree/christmas-tree-types';

/** 开关回调, 由 App 注入以复用现有 festiveOpen 状态 */
export interface CrushControllers {
  openFestive: () => void;
  closeFestive: () => void;
  isOpen: () => boolean;
}

export interface CrushStatus {
  /** 当前生效日期 (覆盖后为覆盖值) */
  date: string;
  fakeDate: boolean;
  /** 圣诞正日 (12/25), 控制飘雪 */
  christmas: boolean;
  /** 圣诞季 (12/18-12/26), 控制圣诞树 */
  christmasSeason: boolean;
  /** 当前生效的类型 */
  festive: SurpriseKind;
  forcedFestive: ForcedSurprise;
  /** 强制变体; null = 随机 */
  variant: ChristmasTreeVariant | null;
  /** 当前已挂载的变体 (从 __xmasVariant 读取) */
  activeVariant: ChristmasTreeVariant | null;
  snow: SnowStatus;
}

export interface CrushConsole {
  fakeDate(date?: Date | null): CrushStatus;
  snow(options?: SnowConsoleOptions): SnowStatus;
  openFestive(): CrushStatus;
  openXmas(variant?: ChristmasTreeVariant): CrushStatus;
  openNiceDay(): CrushStatus;
  closeFestive(): CrushStatus;
  variant(name?: ChristmasTreeVariant | null): CrushStatus;
  date(): CrushStatus;
  status(): CrushStatus;
  reset(): CrushStatus;
}

declare global {
  interface Window {
    __crush?: CrushConsole;
  }
}

function status(): CrushStatus {
  const snapshot = getSurpriseSnapshot();
  return {
    date: currentDate().toISOString(),
    fakeDate: snapshot.fakeDate !== null,
    christmas: isChristmas(),
    christmasSeason: isChristmasSeason(),
    festive: resolveSurprise(),
    forcedFestive: snapshot.forced,
    variant: snapshot.variant,
    activeVariant: window.__xmasVariant ?? null,
    snow: getSnowStatus(),
  };
}

function report(action: string, result: CrushStatus): CrushStatus {
  console.info(`[Crush] ${action}:`, result);
  return result;
}

/** 已打开时拒绝重复打开, 避免变体切换触发引擎重建 */
function guardClosed(controllers: CrushControllers): boolean {
  if (!controllers.isOpen()) {
    return true;
  }
  console.warn('[Crush] A Christmas tree is already open. Please close it first.');
  return false;
}

/** 安装统一调试入口, 返回卸载时恢复原值的函数 */
export function installCrushConsole(controllers: CrushControllers): () => void {
  const previous = window.__crush;
  const api: CrushConsole = {
    fakeDate(date) {
      setFakeDate(date ?? null);
      return report('fakeDate', status());
    },
    snow(options) {
      return applySnowOptions(options);
    },
    openFestive() {
      if (!guardClosed(controllers)) {
        return status();
      }
      setForcedSurprise(null);
      controllers.openFestive();
      return report('openFestive', status());
    },
    openXmas(variant) {
      if (!guardClosed(controllers)) {
        return status();
      }
      setForcedSurprise('christmas');
      if (variant !== undefined) {
        setForcedVariant(variant);
      }
      controllers.openFestive();
      return report('openXmas', status());
    },
    openNiceDay() {
      if (!guardClosed(controllers)) {
        return status();
      }
      setForcedSurprise('default');
      controllers.openFestive();
      return report('openNiceDay', status());
    },
    closeFestive() {
      controllers.closeFestive();
      return report('closeFestive', status());
    },
    variant(name) {
      setForcedVariant(name ?? null);
      return report('variant', status());
    },
    date() {
      return report('date', status());
    },
    status() {
      console.info(
        '[Crush] usage: __crush.fakeDate(new Date(2025,11,25,12)) | .snow({enabled:true}) | .openFestive() | .openXmas("sakura"|"silver") | .openNiceDay() | .variant("sakura"|"silver"|null) | .closeFestive() | .reset()',
      );
      return status();
    },
    reset() {
      resetSurprise();
      applySnowOptions({ enabled: 'auto' });
      controllers.closeFestive();
      return report('reset', status());
    },
  };
  window.__crush = api;
  return () => {
    window.__crush = previous;
  };
}
