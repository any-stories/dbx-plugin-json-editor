/**
 * 上下文菜单 Adapter: vanilla-jsoneditor 官方结构 <-> 中立菜单模型
 *
 * 职责 (只做 JSE 侧的适配, 不碰 UI):
 *   1) 数据结构转换: ContextMenuItem[] -> MenuEntry[] (展平二级子菜单、图标归一化、动作封成回调)
 *   2) 事件适配: document 捕获阶段识别行内三点 / 右键 / Ctrl+Q, 预约锚点
 *   3) 触发归一化: 工具栏、插入菜单自动弹出等入口统一走 store 的锚点预约
 *
 * owner 解析: JSE 宿主容器带 data-jse-owner 属性 (JsonEditor 渲染时写入), guard 从事件目标
 * 向上找到宿主, 读出 owner 再预约, 因此两个面板的锚点互不串扰.
 */

import type { ContextMenuItem, MenuButton } from 'vanilla-jsoneditor';
import type { MenuAnchor, MenuEntry, MenuIconData } from '../model/menu';
import { armAnchor, openMenu, takeAnchor } from '../store/menu-store';

/** JSE 宿主容器上的 owner 属性名; JsonEditor 渲染宿主时写入 */
export const JSE_OWNER_ATTRIBUTE = 'data-jse-owner';

const JSE_HOST_SELECTOR = '.jse-host';
const POINTER_SELECTOR = '.jse-context-menu-pointer';
const NATIVE_MENU_SELECTOR = '.jse-contextmenu[role="menu"]';
const ROW_SELECTOR =
  '.jse-json-node > .jse-contents-outer, .jse-json-node > .jse-header-outer, .jse-json-node > .jse-footer-outer';

/** 从事件目标向上找 JSE 宿主, 读它的 owner */
function ownerFromTarget(target: EventTarget | null): string | null {
  if (!(target instanceof Element)) {
    return null;
  }
  const host = target.closest<HTMLElement>(JSE_HOST_SELECTOR);
  return host?.dataset.jseOwner ?? null;
}

// #region 数据结构转换

/** JSE 的 FontAwesome 图标元组 -> 中立图标数据; 字符串图标与 undefined 不产图标 */
function toMenuIcon(icon: MenuButton['icon']): MenuIconData | undefined {
  if (icon === undefined || typeof icon.icon === 'string') {
    return undefined;
  }
  const [width, height, , , data] = icon.icon;
  const path = Array.isArray(data) ? data.join(' ') : data;
  return { viewBox: `0 0 ${width} ${height}`, path };
}

/**
 * JSE 的菜单条目在 row / column / dropdown 各层结构不同且类型互斥, 递归时需要一份宽松结构;
 * 与旧 flatten 实现同一套做法, 只用于判类型, 具体字段读取仍由各分支保证.
 */
interface LooseEntry {
  type?: string;
  items?: LooseEntry[];
  main?: MenuButton;
  text?: string;
  title?: string;
  disabled?: boolean;
  onClick?: (event: MouseEvent) => void;
  icon?: MenuButton['icon'];
}

/**
 * JSE 菜单项 -> 中立菜单条目
 *
 * JSE 顶层是 row / separator, 行内是 button / dropdown-button / column, 列内还有 label 与 separator.
 * 这里全部展平为一级; dropdown 子项里与主项同一动作的 (Cut formatted / Copy formatted 等) 去掉避免重复.
 * 动作封成 onSelect 闭包, Renderer 不接触 JSE 的事件对象.
 */
export function toMenuEntries(items: ContextMenuItem[]): MenuEntry[] {
  const out: MenuEntry[] = [];

  const pushButton = (button: MenuButton): void => {
    out.push({
      kind: 'item',
      key: `item-${out.length}`,
      label: button.text ?? button.title ?? '',
      icon: toMenuIcon(button.icon),
      disabled: button.disabled,
      // Remove 是唯一不可撤销的动作, 由 Renderer 标红
      destructive: button.text === 'Remove',
      onSelect: () => button.onClick(new MouseEvent('click')),
    });
  };

  const pushEntry = (entry: LooseEntry): void => {
    if (entry.type === 'separator') {
      out.push({ kind: 'separator', key: `sep-${out.length}` });
      return;
    }
    if (entry.type === 'row' || entry.type === 'column') {
      entry.items?.forEach(pushEntry);
      return;
    }
    if (entry.type === 'label') {
      out.push({ kind: 'header', key: `header-${out.length}`, label: entry.text ?? '' });
      return;
    }
    if (entry.type === 'dropdown-button') {
      if (entry.main !== undefined) {
        pushButton(entry.main);
      }
      for (const child of entry.items ?? []) {
        if (
          child.type === 'button' &&
          child.text !== undefined &&
          !child.text.startsWith(entry.main?.text ?? '\u0000')
        ) {
          pushButton(child as MenuButton);
        }
      }
      return;
    }
    // 无 type 或 type==="button": 普通按钮
    pushButton(entry as MenuButton);
  };

  items.forEach((item) => pushEntry(item as LooseEntry));
  return out;
}
// #endregion

// #region DOM 探测

/** 从任意节点向上找到它所属的行容器 (jse 的节点是嵌套的, 必须停在最近一层) */
function rowOf(node: EventTarget | null): HTMLElement | null {
  if (!(node instanceof Element)) {
    return null;
  }
  return node.closest<HTMLElement>(ROW_SELECTOR);
}

/** 当前选中行: 先找选中行上的三点, 再退回 jse 打在节点上的 jse-selected */
function findSelectedRow(root: HTMLElement): HTMLElement | null {
  const pointer = root.querySelector<HTMLElement>('.jse-context-menu-pointer.jse-selected:not(.jse-insert)');
  const row = pointer === null ? null : rowOf(pointer);
  if (row !== null) {
    return row;
  }
  const node = root.querySelector<HTMLElement>('.jse-json-node.jse-selected');
  return node === null ? null : (node.querySelector<HTMLElement>(':scope > .jse-contents-outer') ?? node);
}

/** 当前选中的插入位 (点插入线后 jse 给 .jse-insert-area 打上 jse-selected) */
function findSelectedInsertPointer(root: HTMLElement): HTMLElement | null {
  return root.querySelector<HTMLElement>('.jse-insert-area.jse-selected .jse-context-menu-pointer');
}

/**
 * 插入菜单的回退锚点 (tree 模式点 "Insert before/after" 后自动弹出的菜单)
 *
 * 这类菜单由 jse 在插入模式里自动弹出, 不经过任何真实点击/右键, guard 无从预约; 但插入 pointer
 * 在菜单弹出前就已渲染并选中 (实测 DOM 时序: pointer 先于菜单出现), 故可用它的矩形作锚点接管.
 * 查不到时返回 null, 调用方交还原生渲染, 不影响其它菜单.
 */
function findInsertMenuAnchor(root: HTMLElement | null): MenuAnchor | null {
  const pointer = root === null ? null : findSelectedInsertPointer(root);
  if (pointer === null) {
    return null;
  }
  return rectOf(pointer);
}

/** table 模式的选中项: 表格里没有 .jse-json-node, 选中态是 .jse-value-outer 内的三点按钮 */
function findSelectedTablePointer(root: HTMLElement): HTMLElement | null {
  return root.querySelector<HTMLElement>('.jse-table-mode .jse-context-menu-pointer.jse-selected:not(.jse-insert)');
}

function rectOf(element: Element): MenuAnchor {
  const box = element.getBoundingClientRect();
  return { left: box.left, top: box.top, width: box.width, height: box.height };
}

/** 在行上派发一次 contextmenu: jse 据此按该行的选中内容生成菜单项 */
function dispatchRowContextMenu(row: Element, anchor: MenuAnchor): void {
  const contents = row.querySelector<HTMLElement>('.jse-contents') ?? row;
  contents.dispatchEvent(
    new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      button: 2,
      clientX: anchor.left + anchor.width / 2,
      clientY: anchor.top + anchor.height / 2,
    }),
  );
}
// #endregion

// #region 触发归一化

/** openSelectionContextMenu 与 guard 共用: 以元素的矩形预约锚点 */
function armFromElement(owner: string, element: Element): void {
  armAnchor(owner, rectOf(element));
}

/**
 * 工具栏入口: 取当前选中内容的菜单项, 以 surface 浮层呈现 (与右键等入口同一套 glass 菜单).
 * tree 选中行 -> 行菜单; table 选中单元格 -> 单元格菜单; 点过插入线 -> 插入菜单; 都没有 -> false.
 * anchor 为工具栏按钮矩形, 浮层从按钮下方展开.
 */
export function openSelectionContextMenu(owner: string, root: HTMLElement | null, anchor: MenuAnchor | null): boolean {
  if (root === null) {
    return false;
  }
  const row = findSelectedRow(root);
  if (row !== null) {
    const target = anchor ?? rectOf(row);
    armAnchor(owner, target);
    dispatchRowContextMenu(row, target);
    return true;
  }
  // table 与插入位靠点击各自的原生三点按钮让 jse 生成菜单; 程序派发的 click 的 isTrusted=false,
  // 不会被 guard 的 "真实点击" 过滤覆盖已预约的工具栏锚点
  const tablePointer = findSelectedTablePointer(root);
  if (tablePointer !== null) {
    armAnchor(owner, anchor ?? rectOf(tablePointer));
    tablePointer.click();
    return true;
  }
  const insertPointer = findSelectedInsertPointer(root);
  if (insertPointer === null) {
    return false;
  }
  armAnchor(owner, anchor ?? rectOf(insertPointer));
  insertPointer.click();
  return true;
}

/**
 * onRenderContextMenu 的核心: 消费该 owner 的预约锚点, 产出中立请求并写 store.
 * 命中预约 -> 接管返回 false; 无预约时降级识别插入菜单; 仍无锚点 -> 返回 undefined 交还原生.
 */
export function handleRenderContextMenu(
  owner: string,
  container: HTMLElement | null,
  items: ContextMenuItem[],
): false | undefined {
  const armed = takeAnchor(owner);
  if (armed === null) {
    const anchor = findInsertMenuAnchor(container);
    if (anchor === null) {
      return undefined;
    }
    openMenu({
      owner,
      anchor,
      entries: toMenuEntries(items),
    });
    return false;
  }
  openMenu({
    owner,
    anchor: armed.anchor,
    entries: toMenuEntries(items),
  });
  return false;
}
// #endregion

// #region 原生菜单与入口接管

/**
 * document 捕获阶段的三件:
 *   1) 真实点击行内三点 / 插入线按钮: 以该按钮为锚点预约 (浮层从按钮里长出来)
 *   2) 右键: 记下鼠标位置作锚点
 *   3) 仍由 jse 原生渲染的菜单打开时, 点菜单外只收起菜单, 不让底层行同时响应
 * Ctrl+Q 的锚点预约也在这里 (jse 自带快捷键, 打开当前选中内容的菜单)
 */
export function installContextMenuGuard(): () => void {
  const onClick = (event: MouseEvent): void => {
    // 只认真实点击: openSelectionContextMenu 里 insertPointer.click() 是程序派发 (isTrusted=false),
    // 它已预约工具栏锚点, 不能被这里的 "按钮矩形锚点" 覆盖
    if (!event.isTrusted) {
      return;
    }
    const target = event.target;
    if (!(target instanceof Element)) {
      return;
    }
    const pointer = target.closest<HTMLElement>(POINTER_SELECTOR);
    if (pointer === null || pointer.closest(JSE_HOST_SELECTOR) === null) {
      return;
    }
    const owner = ownerFromTarget(pointer);
    if (owner !== null) {
      armFromElement(owner, pointer);
    }
  };

  const onPointerDown = (event: PointerEvent): void => {
    const target = event.target;
    if (!(target instanceof Element)) {
      return;
    }
    const menu = document.querySelector<HTMLElement>(NATIVE_MENU_SELECTOR);
    if (menu === null || menu.contains(target)) {
      return;
    }
    // 只收起菜单, 本次按下不再传给底下的行 / 按钮 (关闭用菜单自己的 Escape 处理, 不冒泡到应用层)
    event.preventDefault();
    event.stopImmediatePropagation();
    menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: false }));
  };

  const onContextMenu = (event: MouseEvent): void => {
    // 工具栏 openSelectionContextMenu 会派发合成 contextmenu 让 jse 生成菜单项, 它已预约工具栏锚点;
    // 这里若再按鼠标位置预约会覆盖它, 导致浮层弹到鼠标处而非工具栏按钮下方. 真实右键才改锚点.
    if (!event.isTrusted) {
      return;
    }
    const target = event.target;
    if (!(target instanceof Element) || target.closest(JSE_HOST_SELECTOR) === null) {
      return;
    }
    const owner = ownerFromTarget(target);
    if (owner !== null) {
      armAnchor(owner, { left: event.clientX, top: event.clientY, width: 0, height: 0 });
    }
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'q' || event.altKey) {
      return;
    }
    const target = event.target;
    const host =
      target instanceof Element
        ? target.closest<HTMLElement>(JSE_HOST_SELECTOR)
        : document.querySelector<HTMLElement>(JSE_HOST_SELECTOR);
    const owner = host?.dataset.jseOwner ?? null;
    if (host === null || owner === null) {
      return;
    }
    const insertPointer = findSelectedInsertPointer(host);
    if (insertPointer !== null) {
      armFromElement(owner, insertPointer);
      return;
    }
    const tablePointer = findSelectedTablePointer(host);
    if (tablePointer !== null) {
      armFromElement(owner, tablePointer);
      return;
    }
    const row = findSelectedRow(host);
    if (row !== null) {
      const pointer = row.querySelector<HTMLElement>(POINTER_SELECTOR);
      if (pointer !== null) {
        armFromElement(owner, pointer);
      } else {
        const box = row.getBoundingClientRect();
        armAnchor(owner, { left: box.right, top: box.top, width: 0, height: 0 });
      }
      return;
    }
    // tree 模式折叠 root 后, jse 清掉了 DOM 上的 .jse-selected, 但内部 selection 仍指向 root,
    // Ctrl+Q 会对 root 弹菜单. 此时没有选中行可预约, 以 root 的 header 位置作为回退锚点, 让这类菜单同样走玻璃浮层.
    // 锚点用零尺寸的点 (而非 header 矩形): 库 GlassMenu 从触发器向上展开, 给带高度的矩形会让菜单顶出视口;
    // 零尺寸点落在 header 左上角, 菜单向右下展开, 与 jse 原生菜单弹出位置一致. 非 tree 模式无 root, 不触发.
    const rootHeader = host.querySelector<HTMLElement>('.jse-json-node.jse-root > .jse-header-outer');
    if (rootHeader !== null) {
      const box = rootHeader.getBoundingClientRect();
      armAnchor(owner, { left: box.left, top: box.bottom, width: 0, height: 0 });
    }
  };

  document.addEventListener('click', onClick, true);
  document.addEventListener('pointerdown', onPointerDown, true);
  document.addEventListener('contextmenu', onContextMenu, true);
  document.addEventListener('keydown', onKeyDown, true);
  return () => {
    document.removeEventListener('click', onClick, true);
    document.removeEventListener('pointerdown', onPointerDown, true);
    document.removeEventListener('contextmenu', onContextMenu, true);
    document.removeEventListener('keydown', onKeyDown, true);
  };
}
// #endregion
