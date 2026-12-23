/**
 * 节日特效对外入口
 *
 * 由 App 控制开关, 打开时挂载 SurpriseHost 并按决议渲染对应特效.
 * 关闭即卸载整层 (含 canvas / rAF / 引擎资源), 由各特效组件负责完整清理.
 */

import type { ReactElement } from 'react';
import { SurpriseHost } from './surprise-host';

export interface SurpriseProps {
  open: boolean;
  onClose: () => void;
}

export function Surprise({ open, onClose }: SurpriseProps): ReactElement | null {
  if (!open) {
    return null;
  }
  return <SurpriseHost onClose={onClose} />;
}
