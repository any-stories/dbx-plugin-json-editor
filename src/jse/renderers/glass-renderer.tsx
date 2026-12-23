/**
 * Liquid Glass 风格的菜单 Renderer
 *
 * 只消费中立 MenuEntry[] / MenuRequest, 不读 store、不接触 JSE 类型:
 *   - 中立条目 -> LiquidGlassMenu 的 items 转换在本文件内部完成
 *   - 关闭经 onClose 回调上交给宿主 (nonce 校验留在宿主侧)
 *
 * 浮层使用 store 的受控模式: 挂载即 open, 请求关闭时先让库同款 spring 收拢动画播完,
 * 再延时卸载宿主. 视口钳制交给组件的 clampToViewport, 不再逐帧操纵宿主 DOM.
 */

import { useLayoutEffect, useState, type CSSProperties, type ReactElement, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { LiquidGlassMenu, type LiquidGlassMenuItem } from '../../components/liquid-glass-menu';
import type { MenuEntry, MenuIconData } from '../model/menu';
import type { MenuSurfaceProps } from './types';
import { Icon } from '../../components/icon';
import { useTimeoutCallback } from '../../hooks/use-timeout-callback';

/** 菜单宽度: 与原生菜单 (255px) 接近, 但玻璃浮层的内边距更大, 收窄一点更平衡 */
const MENU_WIDTH = 232;
/** 关闭延时: 让 spring 收拢动画播完再卸载宿主 */
const CLOSE_DELAY = 220;

/** 中立图标数据 -> 内联 svg; 分隔线 / 分组标题用 span 承载, 由 CSS (:has) 认出去掉按钮外观 */
function renderIcon(icon: MenuIconData | undefined): ReactNode {
  if (icon === undefined) {
    return undefined;
  }
  return (
    <svg viewBox={icon.viewBox} width={13} height={13} aria-hidden="true" focusable="false">
      <path d={icon.path} fill="currentColor" />
    </svg>
  );
}

const separatorLabel = <span className="ctx-menu-sep" />;
const headerLabel = (text: string): ReactNode => <span className="ctx-menu-header">{text}</span>;

/** 中立条目 -> 菜单项; onSelect 已由 Adapter 封好, 这里只加收起 */
function toGlassItems(entries: MenuEntry[], onSelect: (entry: MenuEntry) => void): LiquidGlassMenuItem[] {
  return entries.map((entry) => {
    if (entry.kind === 'separator') {
      return { id: entry.key, label: separatorLabel, disabled: true };
    }
    if (entry.kind === 'header') {
      return { id: entry.key, label: headerLabel(entry.label), disabled: true };
    }
    return {
      id: entry.key,
      label: entry.label,
      icon: renderIcon(entry.icon),
      disabled: entry.disabled,
      destructive: entry.destructive,
      onSelect: () => onSelect(entry),
    };
  });
}

/** 浮层: 独立子组件, 每次打开都是新实例, 形变动画从头播 */
export function Surface({ request, label, onClose }: MenuSurfaceProps): ReactElement {
  const [open, setOpen] = useState(true);
  const closeSoon = useTimeoutCallback(onClose, CLOSE_DELAY);

  // 库同款外部点击 / Esc 会先请求关闭, 这里立即让 spring 收拢, 延时再卸载宿主
  const onOpenChange = (next: boolean): void => {
    if (!next && open) {
      setOpen(false);
      closeSoon();
    }
  };

  const items = toGlassItems(request.entries, (entry) => {
    if (entry.kind === 'item') {
      entry.onSelect();
    }
    setOpen(false);
    closeSoon();
  });

  const align = request.anchor.left + MENU_WIDTH + 16 <= window.innerWidth ? 'start' : 'end';

  // 展开期间隐藏锚点处的原生按钮: 浮层是半透明玻璃, 若原生按钮仍在, 会从菜单底下透出来,
  // 看起来像"按钮没变成菜单". 用锚点矩形精确匹配该按钮, 不影响其它实例.
  // 依赖 open: 请求关闭的瞬间就恢复按钮, 让它在收拢动画期间渐变回来, 与库触发钮的淡入同步;
  // 若等到浮层卸载(关闭 220ms 后)才恢复, 库触发钮已消失而按钮才从 0 淡入, 会闪一下.
  useLayoutEffect(() => {
    const { left, top, width, height } = request.anchor;
    if (!open || width <= 0 || height <= 0) {
      return undefined;
    }
    const source = Array.from(document.querySelectorAll<HTMLElement>('.jse-context-menu-pointer')).find((button) => {
      const box = button.getBoundingClientRect();
      return (
        Math.abs(box.left - left) < 2 &&
        Math.abs(box.top - top) < 2 &&
        Math.abs(box.width - width) < 2 &&
        Math.abs(box.height - height) < 2
      );
    });
    if (source === undefined) {
      return undefined;
    }
    source.classList.add('ctx-menu-origin-hidden');
    return () => source.classList.remove('ctx-menu-origin-hidden');
  }, [request.anchor, open]);

  // 锚点带尺寸时(行内圆钮/工具栏按钮/插入线), 让库的隐藏触发钮按锚点矩形定位并显形,
  // 于是 morph 从该真实按钮的形状长成菜单 (圆钮->菜单). 零尺寸锚点(右键/Ctrl+Q)用默认小钮.
  const { width: anchorW, height: anchorH } = request.anchor;
  const fromButton = anchorW > 0 && anchorH > 0;
  const hostStyle = {
    left: request.anchor.left,
    top: request.anchor.top,
    '--morph-w': `${anchorW}px`,
    '--morph-h': `${anchorH}px`,
  } as CSSProperties;

  return createPortal(
    <div className={`ctx-menu-host ctx-menu-surface${fromButton ? ' ctx-menu-from-button' : ''}`} style={hostStyle}>
      <LiquidGlassMenu
        icon={<Icon name="more" />}
        items={items}
        aria-label={label}
        align={align}
        size="sm"
        width={MENU_WIDTH}
        open={open}
        onOpenChange={onOpenChange}
        clampToViewport
      />
    </div>,
    document.body,
  );
}
