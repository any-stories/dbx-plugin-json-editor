/**
 * 通用弹框外壳
 *
 * 全局弹窗淡入淡出 (hooks/use-modal-fade.ts): 入场是 app.css 里的纯 CSS 动画
 * (遮罩淡入 + 卡片上浮回弹), 出场是 WAAPI 整层淡出, 播完才真正卸载;
 * ESC / 关闭按钮 / 遮罩点击统一走 beginClose; 不允许遮罩关闭时改为卡片抖动反馈
 */

import { useEffect, useId, useRef, type ReactElement, type ReactNode } from 'react';
import { GlassCard } from '@zakisheriff/liquid-glass';
import { Icon } from './icon';
import { useT } from '../i18n/use-t';
import { useModalFade } from '../hooks/use-modal-fade';
import { useDialogFocus } from '../hooks/use-dialog-focus';
import { rejectBackdropClick } from '../core/dialog-feedback';

export interface ModalProps {
  /** 弹框标题 */
  title: string;
  /** 标题前置图标 */
  icon?: ReactNode;
  /** 变体名: 同时用于 modal-foreground 与 modal 的类名 (如 configuration / csv-import) */
  variant: string;
  /** 点击遮罩 (弹框外的暗色区域) 是否关闭: 有草稿的弹框保持 false, 只读弹框传 true */
  closeOnBackdrop?: boolean;
  onClose: () => void;
  /** 弹框内容; 函数形式可拿到走淡出的关闭入口 (底部按钮用) */
  children: ReactNode | ((beginClose: () => void) => ReactNode);
}

export function Modal({ title, icon, variant, closeOnBackdrop = false, onClose, children }: ModalProps): ReactElement {
  const t = useT();
  const titleId = useId();
  // 弹框窗口直接用库的 GlassCard: 内部即 .lg-glass + useRefraction(surface),
  // 与面板 / 菜单 / 按钮同一套材质, 不再手写一层等价的玻璃根节点
  // 关闭淡出走全局机制: 根元素整层淡出, 播完才调 onClose 卸载
  const rootRef = useRef<HTMLDivElement>(null);
  const { closing, beginClose } = useModalFade(rootRef, onClose);
  useDialogFocus(rootRef, !closing);
  // ESC 关闭: 监听器仅注册一次, 统一入口 beginClose 内部取最新回调
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        beginClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [beginClose]);

  const content = typeof children === 'function' ? children(beginClose) : children;
  return (
    <div
      ref={rootRef}
      className={`modal-background${closing ? ' is-closing' : ''}`}
      onClick={(event) => {
        // 遮罩 = 弹框窗口本身以外的区域; 弹框内的点击不冒泡处理
        if (closing || event.target !== event.currentTarget) return;
        if (closeOnBackdrop) {
          beginClose();
          return;
        }
        // 不允许点遮罩关闭时也要给出反馈, 否则用户会以为点击没生效
        rejectBackdropClick(rootRef.current?.querySelector('.modal-foreground') ?? null);
      }}
    >
      <GlassCard
        className={`modal-foreground ${variant}`}
        padding="0"
        radius="var(--lg-radius-lg)"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        <div className="modal-titlebar">
          <span className="modal-titlebar-space" aria-hidden="true" />
          <h1 className="modal-title" id={titleId}>
            {icon === undefined ? (
              title
            ) : (
              <>
                {icon} {title}
              </>
            )}
          </h1>
          <button
            type="button"
            className="modal-close"
            aria-label={t('app.closeDialog')}
            title={t('app.closeDialog')}
            onClick={beginClose}
          >
            <Icon name="close" />
          </button>
        </div>
        <div className={`modal modal-${variant}`}>{content}</div>
      </GlassCard>
    </div>
  );
}
