/**
 * 上下文菜单的中立模型
 *
 * 这一层不依赖 vanilla-jsoneditor、React 或任何 UI 组件库, 只描述"要展示什么菜单、在哪里展示、点选后做什么":
 *   - Adapter 负责把 JSE 的 ContextMenuItem[] 转成 MenuEntry[], 并决定锚点与呈现方式
 *   - Renderer 负责把 MenuEntry[] 画成具体 UI (玻璃浮层 / 原生风格 / 其它组件库)
 *
 * 图标用纯数据 (viewBox + path) 而非 ReactNode: 这样模型可以被任意 UI 框架消费,
 * Renderer 自行决定渲染成 svg、img 或组件库图标.
 */

/** 菜单从哪个视口矩形长出来 (与具体框架无关) */
export interface MenuAnchor {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** 菜单图标的纯数据描述 (由 Adapter 从 JSE 的 FontAwesome 元组归一化而来) */
export interface MenuIconData {
  viewBox: string;
  path: string;
}

/** 一条普通菜单项: onSelect 是 Adapter 封好的动作, Renderer 只管调用, 不接触 JSE 事件对象 */
export interface MenuItemEntry {
  kind: 'item';
  key: string;
  label: string;
  icon?: MenuIconData;
  disabled?: boolean;
  /** 不可撤销的动作 (如 Remove) 标红, 由 Adapter 判定 */
  destructive?: boolean;
  onSelect: () => void;
}

/** 分组标题: 对应 JSE 的 label 条目 */
export interface MenuHeaderEntry {
  kind: 'header';
  key: string;
  label: string;
}

/** 分隔线 */
export interface MenuSeparatorEntry {
  kind: 'separator';
  key: string;
}

/** 菜单条目: 判别联合, Renderer 按 kind 分支渲染 */
export type MenuEntry = MenuItemEntry | MenuHeaderEntry | MenuSeparatorEntry;

/** 一次菜单请求: Adapter 产出, store 持有, Renderer 消费 (统一以独立浮层呈现) */
export interface MenuRequest {
  /** 打开这份菜单的编辑器实例, 只有它自己的宿主会渲染浮层 */
  owner: string;
  /** 每次打开自增: 换菜单时强制重挂载, 让形变动画从头播 */
  nonce: number;
  anchor: MenuAnchor;
  entries: MenuEntry[];
}
