/**
 * 弹窗键盘焦点管理 (WAI-ARIA Modal Dialog Pattern)
 *
 * 打开时: 焦点移入 dialog、背景整体 inert (键盘/指针/无障碍树一并隔离);
 * 持续期: Tab / Shift+Tab 在 dialog 内循环, 不逃逸到遮罩底下的编辑器;
 * 关闭时: 移除 inert, 焦点归还触发元素 (触发元素已不存在则退回 body).
 *
 * 传入的 ref 指向弹窗最外层容器 (遮罩 + 卡片), inert 边界即该容器:
 * 容器内部 (含遮罩点击反馈) 照常可交互, 容器之外整体隔离.
 * 模块级注册表让多个弹窗并存时互不把对方当成背景.
 *
 * enabled 为 false 时 (关闭动画开始) 提前解除管理, 不等 DOM 卸载,
 * 让背景在淡出期间就恢复可交互. 捕获与移入只在挂载时做一次,
 * enabled 变化只触发幂等的 release, 不会二次抢焦点.
 */

import { useCallback, useLayoutEffect, useRef, type RefObject } from 'react';

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]), [contenteditable="true"]';

/** 当前挂载的弹窗最外层容器 */
const activeLayers = new Set<Node>();
/** inert 记录: 还原时恢复原值, 不无条件清零 (避免误清业务代码设置的 inert) */
let inertedElements: Array<{ element: HTMLElement; previous: boolean }> = [];

/** 按当前弹窗集合重算背景 inert: 只保留各弹窗容器自身及其祖先链可交互 */
function recomputeInert(): void {
  inertedElements.forEach(({ element, previous }) => {
    element.inert = previous;
  });
  inertedElements = [];

  if (activeLayers.size === 0) {
    return;
  }

  // 祖先链上的节点 (含弹窗容器) 都不可 inert, 否则其子树里的弹窗会被一起隔离
  const pathNodes = new Set<Node>();
  for (const layer of activeLayers) {
    for (let node: Node | null = layer; node !== null && node !== document.documentElement; node = node.parentNode) {
      pathNodes.add(node);
    }
  }

  for (const ancestor of pathNodes) {
    if (activeLayers.has(ancestor)) {
      continue;
    }
    for (const child of Array.from(ancestor.childNodes)) {
      if (child instanceof HTMLElement && !pathNodes.has(child) && !child.inert) {
        inertedElements.push({ element: child, previous: false });
        child.inert = true;
      }
    }
  }
}

/** 取 dialog 内可见且可聚焦的元素, 按 DOM 顺序 */
function focusableIn(dialog: HTMLElement): HTMLElement[] {
  return Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (element) => element.getClientRects().length > 0 && getComputedStyle(element).visibility !== 'hidden',
  );
}

interface FocusState {
  layer: HTMLElement;
  dialog: HTMLElement;
  returnTarget: HTMLElement | null;
  onKeyDown: (event: KeyboardEvent) => void;
  released: boolean;
}

/**
 * 把一个弹窗接入焦点管理
 * layerRef 应指向 role="dialog" 的最外层容器 (含遮罩);
 * 焦点目标是容器内的 [role="dialog"], 没有则退回容器本身
 * enabled=false 时提前解除管理 (供关闭动画开始时解除锁定)
 */
export function useDialogFocus(layerRef: RefObject<HTMLElement | null>, enabled = true): void {
  const stateRef = useRef<FocusState | null>(null);

  // 幂等解除: 首次调用归还焦点, 之后跳过
  const release = useCallback(() => {
    const state = stateRef.current;
    if (state === null || state.released) {
      return;
    }
    state.released = true;
    state.layer.removeEventListener('keydown', state.onKeyDown);
    activeLayers.delete(state.layer);
    recomputeInert();
    // 焦点归还: 触发元素仍在则回到它, 否则退回 body, 不留空窗
    if (state.returnTarget !== null && state.returnTarget.isConnected) {
      state.returnTarget.focus({ preventScroll: true });
    } else {
      document.body.focus({ preventScroll: true });
    }
  }, []);

  // 挂载: 捕获触发焦点、移入 dialog、注册 Tab 陷阱与 inert
  useLayoutEffect(() => {
    const layer = layerRef.current;
    if (layer === null) {
      return undefined;
    }
    const dialog = layer.querySelector<HTMLElement>('[role="dialog"]') ?? layer;
    const active = document.activeElement;
    const returnTarget = active instanceof HTMLElement ? active : null;

    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Tab' || event.isComposing) {
        return;
      }
      const items = focusableIn(dialog);
      if (items.length === 0) {
        event.preventDefault();
        dialog.focus({ preventScroll: true });
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const current = document.activeElement;
      if (event.shiftKey && (current === first || !dialog.contains(current))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (current === last || !dialog.contains(current))) {
        event.preventDefault();
        first.focus();
      }
    };

    stateRef.current = { layer, dialog, returnTarget, onKeyDown, released: false };
    activeLayers.add(layer);
    recomputeInert();
    (focusableIn(dialog)[0] ?? dialog).focus({ preventScroll: true });
    layer.addEventListener('keydown', onKeyDown);

    return () => {
      release();
      stateRef.current = null;
    };
  }, [layerRef, release]);

  // 关闭动画开始: 提前解除, 不等 DOM 卸载
  useLayoutEffect(() => {
    if (!enabled) {
      release();
    }
  }, [enabled, release]);
}
