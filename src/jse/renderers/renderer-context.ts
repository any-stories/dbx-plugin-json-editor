/**
 * Renderer 注入点: 调用点只依赖 MenuRenderer 接口, 具体风格由 Provider 决定
 *
 * 默认注入 Liquid Glass 实现; 要换原生风格或其它组件库, 只需在顶层 Provider 传另一个
 * MenuRenderer, 宿主组件与 Adapter 都不用改.
 */

import { createContext, useContext } from 'react';
import type { MenuRenderer } from './types';
import { Surface } from './glass-renderer';

/** 当前唯一的渲染实现; 换风格时在 Provider 传另一个 MenuRenderer 即可 */
export const glassRenderer: MenuRenderer = {
  Surface,
};

export const MenuRendererContext = createContext<MenuRenderer>(glassRenderer);

/** 取当前菜单渲染实现; 未包 Provider 时回退到 Liquid Glass */
export function useMenuRenderer(): MenuRenderer {
  return useContext(MenuRendererContext);
}
