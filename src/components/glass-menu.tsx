/**
 * GlassMenu (弹框内的选择器)
 *
 * 只保留原有 API (trigger / entries / minWidth), 渲染统一交给 LiquidGlassMenu.
 * 分组标题与分隔线映射为禁用的普通项, 由 CSS (:has) 还原成非交互行.
 */

import { useMemo, type ReactElement, type ReactNode } from 'react';
import { LiquidGlassMenu, type LiquidGlassMenuItem } from './liquid-glass-menu';

export interface GlassMenuItem {
  type?: 'item';
  key: string;
  label: string;
  icon?: ReactNode;
  title?: string;
  /** 有值即占据勾选列: true 显示对勾, false 留空位 */
  checked?: boolean;
  disabled?: boolean;
  onSelect: () => void;
}

export interface GlassMenuGroup {
  type: 'group';
  key: string;
  header: string;
  items: GlassMenuItem[];
}

export interface GlassMenuSeparator {
  type: 'separator';
  key: string;
}

export type GlassMenuEntry = GlassMenuItem | GlassMenuGroup | GlassMenuSeparator;

interface GlassMenuProps {
  /** 触发器内容 (图标 / 文案由调用方组合) */
  trigger: ReactNode;
  triggerTitle?: string;
  triggerClassName?: string;
  entries: GlassMenuEntry[];
  /** end: 菜单右边与触发器右边对齐; start: 左边对齐 */
  align?: 'start' | 'end';
  minWidth?: number;
  ariaLabel?: string;
  /** 打开时回调 (面板工具栏用它按模式重算可用项) */
  onOpen?: () => void;
}

function isGroup(entry: GlassMenuEntry): entry is GlassMenuGroup {
  return entry.type === 'group';
}

export function GlassMenu({
  trigger,
  triggerTitle,
  triggerClassName = '',
  entries,
  align = 'end',
  minWidth = 220,
  ariaLabel = '',
  onOpen,
}: GlassMenuProps): ReactElement {
  const items = useMemo<LiquidGlassMenuItem[]>(() => {
    const flat: Array<GlassMenuItem | { key: string; header: string } | { key: string; separator: true }> = [];
    for (const entry of entries) {
      if (isGroup(entry)) {
        flat.push({ key: entry.key, header: entry.header });
        flat.push(...entry.items);
        continue;
      }
      if (entry.type === 'separator') {
        flat.push({ key: entry.key, separator: true });
        continue;
      }
      flat.push(entry);
    }
    const hasChecks = flat.some((entry) => 'onSelect' in entry && entry.checked !== undefined);
    return flat.map((entry): LiquidGlassMenuItem => {
      if ('header' in entry) {
        return { id: entry.key, label: <div className="glass-menu-header">{entry.header}</div>, disabled: true };
      }
      if ('separator' in entry) {
        return { id: entry.key, label: <div className="glass-menu-separator" />, disabled: true };
      }
      const label = entry.title === undefined ? entry.label : <span title={entry.title}>{entry.label}</span>;
      return {
        id: entry.key,
        label,
        icon: entry.icon,
        // 有勾选项时给每项都赋 checked, 文字保持对齐
        checked: hasChecks ? entry.checked === true : undefined,
        disabled: entry.disabled,
        onSelect: entry.onSelect,
      };
    });
  }, [entries]);

  return (
    <LiquidGlassMenu
      trigger={trigger}
      triggerTitle={triggerTitle}
      triggerClassName={triggerClassName}
      items={items}
      aria-label={ariaLabel}
      align={align}
      width={minWidth}
      clampToViewport
      portalSurface
      onOpenChange={(next) => {
        if (next) {
          onOpen?.();
        }
      }}
    />
  );
}
