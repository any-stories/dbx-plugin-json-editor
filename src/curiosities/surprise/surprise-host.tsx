/**
 * 节日特效宿主
 *
 * 通过注册表将决议类型分发到对应特效组件.
 * 扩展新节日只需: 在 resolveSurprise 追加判别项, 新增 effects 组件, 在此注册一项.
 */

import { useSyncExternalStore, type ComponentType, type ReactElement } from 'react';
import { getSurpriseSnapshot, resolveSurprise, subscribeSurprise, type SurpriseKind } from '../surprise-store';
import { Default } from './effects/default';
import { Christmas } from './effects/christmas';

export interface EffectProps {
  onClose: () => void;
}

const EFFECTS: Record<SurpriseKind, ComponentType<EffectProps>> = {
  default: Default,
  christmas: Christmas,
};

export function SurpriseHost({ onClose }: EffectProps): ReactElement {
  // 随日期覆盖与强制配置变化重渲染, 确保决议与 console 覆盖一致
  useSyncExternalStore(subscribeSurprise, getSurpriseSnapshot, getSurpriseSnapshot);
  const Effect = EFFECTS[resolveSurprise()];
  return <Effect onClose={onClose} />;
}
