/**
 * 液态玻璃菜单的共享片段
 *
 * 库 GlassMenu 没有 separator / 分组标题类型, 也没有 title 字段;
 * 这里用禁用空项承载分隔线, 悬浮说明挂到文案元素上. 供顶栏与面板菜单复用.
 * 用 createElement 而非 JSX, 使本模块保持 .ts (无组件导出), 不触发 fast-refresh 警告.
 */

import { createElement, type ReactNode } from 'react';
import type { LiquidGlassMenuItem } from './liquid-glass-menu';

/** 禁用空项承载的分隔线 (CSS 去掉按钮外观) */
export const separator: LiquidGlassMenuItem = {
  label: createElement('span', { className: 'ctx-menu-sep' }),
  disabled: true,
};

/** 库的菜单项没有 title 字段, 悬浮说明挂在文案元素上 */
export function labeled(label: string, title: string): ReactNode {
  return createElement('span', { title }, label);
}
