/**
 * 应用级快捷键分发
 *
 * 键位定义与动作 id 统一在 core/shortcuts.ts (用 KeyboardEvent.code, 兼容 Mac Option 死键,
 * 平台化文案由同一张表派生); 这里只做"查表 → 分发", 不再有第二份键位描述.
 *
 * 监听器只注册一次, 每次渲染把最新动作写进 ref, 避免闭包捕获旧状态.
 * 弹框打开时 ESC 交还弹框自身处理, 不退出全屏.
 */

import { useEffect, useRef } from 'react';
import { formatJson, minifyJson, smartFormatJson, sortJsonKeys, sortJsonKeysDeep } from '../core/document';
import { matchManagedShortcut, type TransformAction } from '../core/shortcuts';
import type { PaneKey } from '../core/workspace';

export type { TransformAction } from '../core/shortcuts';

interface ShortcutHandlers {
  newDocumentFor: (pane: PaneKey) => void;
  applyTransform: (action: TransformAction, transform: (content: string) => string) => void;
  saveNow: () => void;
  focusedPane: PaneKey;
  indentation: number | '\t';
  maxLineLength: number;
  modalOpen: boolean;
  onExitFullscreen: () => void;
}

export function useAppShortcuts(handlers: ShortcutHandlers): void {
  const handlersRef = useRef(handlers);
  // ref 写入仅在 effect 中进行 (render 期间禁止触碰 ref)
  useEffect(() => {
    handlersRef.current = handlers;
  });

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        if (handlersRef.current.modalOpen) {
          return;
        }
        handlersRef.current.onExitFullscreen();
        return;
      }

      const id = matchManagedShortcut(event);
      if (id === null) {
        return;
      }
      event.preventDefault();
      const current = handlersRef.current;

      switch (id) {
        case 'save':
          current.saveNow();
          break;
        case 'new':
          current.newDocumentFor(current.focusedPane);
          break;
        case 'formatted':
          current.applyTransform(id, (content) => formatJson(content, current.indentation));
          break;
        case 'smartFormatted':
          current.applyTransform(id, (content) => smartFormatJson(content, current.maxLineLength, current.indentation));
          break;
        case 'minified':
          current.applyTransform(id, (content) => minifyJson(content));
          break;
        case 'keysSorted':
          current.applyTransform(id, (content) => sortJsonKeys(content, current.indentation));
          break;
        case 'keysSortedDeep':
          current.applyTransform(id, (content) => sortJsonKeysDeep(content, current.indentation));
          break;
      }
    };
    // 捕获阶段: 编辑器 (CodeMirror / JSE) 会在冒泡阶段 stopPropagation 部分组合键,
    // 若挂在冒泡阶段, 焦点在编辑器内时收不到事件. 捕获阶段在它们之前拦截.
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, []);
}
