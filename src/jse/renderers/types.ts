/**
 * Renderer 接口: 消费中立菜单模型, 产出具体 UI
 *
 * 实现方 (glass / native / 其它组件库) 只需提供浮层组件, 且只接收中立模型 props:
 *   - 不读取 store (订阅由上层宿主组件负责)
 *   - 不接触 vanilla-jsoneditor 类型 (条目转换在实现内部完成)
 * 因此换一套 UI 只需替换注入的 MenuRenderer, 上层调用点不动.
 */

import type { ComponentType } from 'react';
import type { MenuRequest } from '../model/menu';

/** 独立浮层的 props: 请求已由宿主按 owner 过滤, Renderer 只管展示 */
export interface MenuSurfaceProps {
  request: MenuRequest;
  /** 无障碍名称 (i18n 文案由调用方传入, 模型不硬编码文案) */
  label: string;
  /** 请求收起; 由宿主校验 nonce 后关闭, Renderer 不直接读写 store */
  onClose: () => void;
}

/** 一套完整的菜单渲染实现 */
export interface MenuRenderer {
  Surface: ComponentType<MenuSurfaceProps>;
}
