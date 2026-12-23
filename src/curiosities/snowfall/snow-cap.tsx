/**
 * 面板顶部积雪帽
 *
 */

import { useSyncExternalStore, type ReactElement } from 'react';
import { getSnowSnapshot, subscribeSnow } from './snow-store';

/** 有机雪脊, 两端收细落在 18.4/26 一带 */
const CAP_PATH =
  'M2,18.4 Q6,10.2 14,7.1 Q21.5,6.1 29,8 Q36.0,6.3 43,5.6 Q50.5,5.5 58.1,5.5 ' +
  'Q62.2,4.9 66.2,7 Q73.1,6.1 79.9,7.2 Q83.7,6.0 87.5,7.4 Q94.7,7.2 101.8,7.7 ' +
  'Q106.3,6.7 110.7,8.8 Q118.0,8.4 125.3,9.1 Q130.2,9.1 135.1,9.1 Q142.4,7.5 149.7,7.7 ' +
  'Q157.1,7.7 164.4,8.8 Q170.5,6.2 176.6,5 Q184.9,3.8 193.2,3.7 Q199.0,4.1 204.8,5.1 ' +
  'Q210.3,3.6 215.7,3.6 Q220.4,3.3 225.1,5.2 Q230.6,5.6 236.1,6.4 Q240.6,5.5 245,6.4 ' +
  'Q250.9,5.4 256.8,6 Q263.9,5.0 270.9,6.7 Q275.8,5.3 280.6,6 Q288.0,4.6 295.3,5.1 ' +
  'Q299.6,3.8 303.9,3.3 Q310.6,4.9 317.4,6.8 Q323.6,4.0 329.8,4.3 Q336.9,4.9 344,6.9 ' +
  'Q350.0,6.2 356,7.3 Q360.8,6.7 365.6,8.3 Q372.1,7.5 378.7,9.4 Q382.9,8.6 387.2,9.9 ' +
  'Q391.1,8.8 395.1,8.5 Q401.8,7.5 408.4,9 Q413.5,9.3 418.7,10.6 Q422.5,8.8 426.4,10 ' +
  'Q430.1,8.2 433.8,8.8 Q440.1,7.2 446.3,8.7 Q449.9,7.5 453.4,9.4 Q461.1,6.8 468.8,5.8 ' +
  'Q475.1,6.6 481.5,8 Q489.7,6.3 497.9,5.7 Q501.8,4.9 505.7,6.9 Q512.6,6.0 519.6,7.3 ' +
  'Q527.5,6.7 535.3,6.5 Q541.0,4.6 546.7,4.8 Q550.4,4.6 554.1,7.2 Q559.4,6.1 564.7,5.9 ' +
  'Q572.8,5.4 580.9,5 Q583.5,5.7 586,8.6 Q594,10.8 598,18.4 ' +
  'C580,19 560,18.4 544,18.6 C534,18.7 530,24.2 522,24.2 C514,24.2 510,18.6 499,18.6 ' +
  'C460,18.6 424,18.4 392,18.6 C380,18.7 375,26.2 366,26.2 C357,26.2 352,18.7 339,18.6 ' +
  'C296,18.4 254,18.5 218,18.6 C207,18.7 203,24.8 194,24.8 C185,24.8 181,18.7 170,18.6 ' +
  'C130,18.4 92,18.5 66,18.6 C57,18.7 53,23.6 46,23.6 C39,23.6 35,18.7 25,18.6 ' +
  'C16,18.5 7,19 2,18.4 Z';

export interface SnowCapProps {
  pane: 'left' | 'right';
}

/** 按 pane 生成唯一渐变 id, 避免两个实例冲突 */
function CapGradient({ id }: { id: string }): ReactElement {
  return (
    <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stopColor="#ffffff" stopOpacity="1" />
      <stop offset="76%" stopColor="#ffffff" stopOpacity="0.98" />
      <stop offset="100%" stopColor="#dde3ee" stopOpacity="0.94" />
    </linearGradient>
  );
}

export function SnowCap({ pane }: SnowCapProps): ReactElement | null {
  const view = useSyncExternalStore(subscribeSnow, getSnowSnapshot, getSnowSnapshot);
  if (!view.enabled || !view.cap) {
    return null;
  }
  const clamped = Math.min(1, Math.max(0.12, view.level));
  // 厚度随 level 变化: 0.55 -> 1.0, origin 靠下让雪脊向上生长
  const scaleY = 0.55 + clamped * 0.45;
  const gradientId = `snow-cap-${pane}`;
  return (
    <div className="snow-cap" aria-hidden="true">
      <div className="snow-cap__inner" style={{ transform: `scaleY(${scaleY})` }}>
        <svg viewBox="0 0 600 28" preserveAspectRatio="none" className="snow-cap__svg">
          <defs>
            <CapGradient id={gradientId} />
          </defs>
          <path d={CAP_PATH} fill={`url(#${gradientId})`} />
        </svg>
      </div>
    </div>
  );
}
