/**
 * 可拖拽分隔条
 *
 * 图标随状态切换: 两侧可见 ellipsis-vertical; 一侧收起后箭头指向"点击后分隔条会移动的方向"(屏幕内侧),
 * 即左侧收起 chevron-right (点后向右推开恢复左栏), 右侧收起 chevron-left (点后向左推开恢复右栏)
 * 拖拽逻辑由 useSplitLayout 的 onDragStart 回调注入, 本组件只负责展示
 */

import type { PointerEvent, Ref, ReactElement } from 'react';
import { Icon } from './icon';
import { useT } from '../i18n/use-t';

interface SplitterProps {
  bothVisible: boolean;
  leftVisible: boolean;
  /** App 侧量取 splitter 位置用于拖拽锚点 */
  innerRef?: Ref<HTMLDivElement>;
  onDragStart: (event: PointerEvent<HTMLDivElement>) => void;
}

export function Splitter({ bothVisible, leftVisible, innerRef, onDragStart }: SplitterProps): ReactElement {
  const t = useT();
  const icon = bothVisible ? 'moreVertical' : leftVisible ? 'chevronLeft' : 'chevronRight';
  return (
    <div
      ref={innerRef}
      className="draggable-splitter"
      onPointerDown={onDragStart}
      role="separator"
      aria-orientation="vertical"
      title={t('actions.splitter')}
    >
      <div className="draggable-splitter-icon">
        <Icon name={icon} />
      </div>
    </div>
  );
}
