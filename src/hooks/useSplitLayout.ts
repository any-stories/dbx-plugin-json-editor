/**
 * 双面板分隔布局: 比例、拖拽跟手、收起/恢复阈值与菜单宽度测量
 *
 * 从 App 抽出后, 主控只消费结果与事件处理器, 不再持有布局细节状态.
 * 阈值以 PanelMenu 实测的两档自然宽度换算, 测量就绪前回退到固定常量.
 */

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from 'react';
import {
  MENU_CHROME_PX,
  MENU_NAME_MIN_PX,
  MENU_NAME_RESERVE_PX,
  MENU_RESTORE_SLACK_PX,
  SPLITTER_EDGE_RATIO,
  SPLITTER_RESTORE_RATIO,
} from '../config/constants';

interface MenuFit {
  full: number;
  compact: number;
}

// 拖拽起手的位移阈值: 低于此值视为点击抖动, 仍走"单击恢复"分支.
// 没有阈值时, 点击 icon 时混入的 1px pointermove 就会把单击误判成拖拽,
// 于是先 setResizing(true) 闪一下、再因 ratio 停在边缘而保持收起 (恢复失败).
const DRAG_THRESHOLD_PX = 4;

interface SplitLayoutOptions {
  ready: boolean;
  paneAreaRef: RefObject<HTMLDivElement | null>;
  splitterRef: RefObject<HTMLDivElement | null>;
}

export interface SplitLayout {
  splitRatio: number;
  resizing: boolean;
  edgeRatio: number;
  menuFitWidth: number | undefined;
  leftVisible: boolean;
  rightVisible: boolean;
  bothVisible: boolean;
  onMeasureMenu: (full: number, compact: number) => void;
  onDragStart: (event: ReactPointerEvent<HTMLDivElement>) => void;
}

// 松手后的落点比例: 越过阈值收到端点 (收起), 单击 splitter 未拖动则恢复到刚好排满菜单按钮的宽度
// 收起/展开的最后一段由 CSS 过渡补完, 松手时不直接跳变. 阈值与恢复尺寸均由菜单实际宽度动态换算
function settleRatio(ratio: number, dragged: boolean, opts: { edgeRatio: number; restoreRatio: number }): number {
  const { edgeRatio, restoreRatio } = opts;
  if (!dragged) {
    if (ratio < edgeRatio) {
      return restoreRatio;
    }
    if (ratio > 1 - edgeRatio) {
      return 1 - restoreRatio;
    }
    return ratio;
  }
  if (ratio < edgeRatio) {
    return 0;
  }
  if (ratio > 1 - edgeRatio) {
    return 1;
  }
  return ratio;
}

export function useSplitLayout({ ready, paneAreaRef, splitterRef }: SplitLayoutOptions): SplitLayout {
  const [splitRatio, setSplitRatio] = useState(0.5);
  const [resizing, setResizing] = useState(false);
  const [menuFit, setMenuFit] = useState<MenuFit | null>(null);
  const [areaWidth, setAreaWidth] = useState(0);

  const edgeRatio = useMemo(() => {
    if (menuFit === null || areaWidth <= 0) {
      return SPLITTER_EDGE_RATIO;
    }
    // 图标宽 + 最小文档名 + 内边距 都展示不下时才收起; 夹紧到 [0.12, 0.5] 避免过度限制
    const need = menuFit.compact + MENU_NAME_MIN_PX + MENU_CHROME_PX;
    return Math.min(0.5, Math.max(0.12, need / areaWidth));
  }, [menuFit, areaWidth]);

  const restoreRatio = useMemo(() => {
    if (menuFit === null || areaWidth <= 0) {
      return SPLITTER_RESTORE_RATIO;
    }
    // 松手恢复: 回到"按钮含文案 + 文档名预留 + 内边距 + 余量"都能放下的宽度,
    // 名称不再被截断且稳定退出 compact (余量抵消过渡/换算舍入); 不越过收起阈值或中点
    const need = menuFit.full + MENU_NAME_RESERVE_PX + MENU_CHROME_PX + MENU_RESTORE_SLACK_PX;
    return Math.min(0.5, Math.max(edgeRatio, need / areaWidth));
  }, [menuFit, areaWidth, edgeRatio]);

  // PanelMenu 的 compact 阈值: 面板宽度低于"按钮全宽 + 文档名预留 + 内边距"时提前退为图标,
  // 把空间让给文档名 (与 restoreRatio 同一把尺子, 避免恢复后立刻又退出 compact 抖动)
  const menuFitWidth = useMemo(() => {
    if (menuFit === null) {
      return undefined;
    }
    return menuFit.full + MENU_NAME_RESERVE_PX + MENU_CHROME_PX;
  }, [menuFit]);

  // 拖拽期间两侧恒为可见: 面板不中途卸载, 比例逐帧跟手, 是否收起留到松手时判定,
  // 因此拖动过程中不会出现面板突然消失 / 另一侧瞬间撑满的跳变
  const leftVisible = resizing || splitRatio >= edgeRatio;
  const rightVisible = resizing || splitRatio <= 1 - edgeRatio;

  // 保存本次拖拽的撤销函数供卸载 effect 调用; 监听经 AbortController 统一登记, abort 一次撤销
  const dragCleanupRef = useRef<(() => void) | null>(null);
  useEffect(() => () => dragCleanupRef.current?.(), []);

  // pointerup 闭包经 ref 读取最新比例; 比例变化统一走 applySplitRatio, 在事件回调内同步 ref, 不在 render 期间写入
  const ratioRef = useRef(splitRatio);
  const applySplitRatio = useCallback((ratio: number) => {
    const clamped = Math.min(1, Math.max(0, ratio));
    ratioRef.current = clamped;
    setSplitRatio(clamped);
  }, []);

  // PanelMenu 量取按钮排满 / 仅图标两种自然宽度后回传
  const onMeasureMenu = useCallback(
    (full: number, compact: number) => {
      setMenuFit({ full, compact });
      const area = paneAreaRef.current;
      if (area !== null) {
        // 扣除 splitter 宽度: splitRatio 换算面板实际宽度时用的是两块面板的可分宽度, 不含分隔条
        const splitterW = splitterRef.current?.getBoundingClientRect().width ?? 0;
        setAreaWidth(Math.max(1, area.getBoundingClientRect().width - splitterW));
      }
    },
    [paneAreaRef, splitterRef],
  );

  // 监听面板区域宽度变化 (窗口缩放 / 全屏等)
  // 依赖 ready: 组件在 ready 之前整体 return null, paneAreaRef 尚未挂载, 若用空依赖数组
  // 会在首次 (空) 提交后跑一次并提前 return, 之后再也不会重新挂载 observer. 加入 ready 后,
  // ready 翻转为 true 的那次提交已渲染出 contents-panel, effect 重新执行时 ref 才真正存在
  useEffect(() => {
    if (!ready) {
      return undefined;
    }
    const el = paneAreaRef.current;
    if (el === null) {
      return undefined;
    }
    const update = () => {
      const splitterW = splitterRef.current?.getBoundingClientRect().width ?? 0;
      setAreaWidth(Math.max(1, el.getBoundingClientRect().width - splitterW));
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [ready, paneAreaRef, splitterRef]);

  const onDragStart = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const area = paneAreaRef.current;
    const splitter = splitterRef.current;
    if (area === null || splitter === null) {
      return;
    }
    event.preventDefault();
    const target = event.currentTarget;
    const pointerId = event.pointerId;
    // 捕获指针: 拖拽期间指针移出窗口后 move/up/cancel 仍路由到 splitter,
    // 窗口外释放也能收到 pointerup, 避免拖拽态残留导致"松手后仍可拖动"
    target.setPointerCapture(pointerId);

    const areaRect = area.getBoundingClientRect();
    const splitterRect = splitter.getBoundingClientRect();
    // ratio 相对的是"两侧面板的可分宽度": 面板区宽度扣掉中间 splitter 与两侧各一份间距.
    // 漏扣间距会让分母偏大, 分隔条系统性落后指针.
    // 间距从容器 CSS 变量读, 不用子面板 computed margin —— 收起态 margin 被置 0,
    // 但拖拽一进入 resizing 两侧强制可见、间距会恢复, 用快照的 0 会失配跳格.
    const gap = parseFloat(getComputedStyle(area).getPropertyValue('--panel-gap')) || 0;
    const available = Math.max(1, areaRect.width - splitterRect.width - gap * 2);
    // ratio 的零点 = 左面板内容区左缘 (面板区左缘 + 一份间距):
    // splitter 左缘 = 该零点 + available * ratio, 两者一致才不会按下即跳一格
    const divisibleLeft = areaRect.left + gap;
    // 以 splitter 左缘为锚点; 只处理发起拖拽的指针, 忽略多指触控的其余指针
    const offsetX = splitterRect.left - event.clientX;
    const startX = event.clientX;
    let moved = false;
    const onMove = (moveEvent: PointerEvent) => {
      if (moveEvent.pointerId !== pointerId) {
        return;
      }
      moveEvent.preventDefault();
      if (!moved) {
        // 位移未过阈值: 视为点击抖动, 不进入拖拽态, 避免"点 icon 恢复"被误判成拖拽
        // (否则 setResizing(true) 让两侧强制可见闪一下, ratio 停在边缘又保持收起)
        if (Math.abs(moveEvent.clientX - startX) < DRAG_THRESHOLD_PX) {
          return;
        }
        // 首次越过阈值才进入拖拽态: 单击 splitter 不引起操作条/布局的任何跳动;
        // 关闭宽度过渡与改比例同帧生效, 拖拽跟手
        moved = true;
        setResizing(true);
      }
      const x = moveEvent.clientX + offsetX;
      // 比例不设下限, 面板随指针连续收窄到 0
      const ratio = available > 0 ? (x - divisibleLeft) / available : 0.5;
      applySplitRatio(ratio);
    };
    let settleFrame = 0;
    const cancelSettle = () => {
      if (settleFrame !== 0) {
        cancelAnimationFrame(settleFrame);
        settleFrame = 0;
      }
    };
    // AbortController 统一登记本次拖拽的监听, abort 一次撤销, 无需逐个 removeEventListener
    const controller = new AbortController();
    const { signal } = controller;
    let finished = false;
    const onUp = () => {
      if (finished) {
        return;
      }
      finished = true;
      controller.abort();
      if (target.hasPointerCapture(pointerId)) {
        target.releasePointerCapture(pointerId);
      }
      cancelSettle();
      const ratio = ratioRef.current;
      const next = settleRatio(ratio, moved, { edgeRatio, restoreRatio });
      // 先恢复过渡, 下一帧再改比例: 收起/展开的最后一段才会被动画补完
      setResizing(false);
      if (next === ratio) {
        dragCleanupRef.current = null;
        return;
      }
      settleFrame = requestAnimationFrame(() => {
        settleFrame = 0;
        dragCleanupRef.current = null;
        applySplitRatio(next);
      });
      dragCleanupRef.current = cancelSettle;
    };
    dragCleanupRef.current = () => {
      // 卸载清理: 静默撤销监听与捕获, 不再触发 settle
      if (!finished) {
        finished = true;
        controller.abort();
        if (target.hasPointerCapture(pointerId)) {
          target.releasePointerCapture(pointerId);
        }
        cancelSettle();
      }
    };
    target.addEventListener('pointermove', onMove, { signal });
    target.addEventListener('pointerup', onUp, { signal });
    target.addEventListener('pointercancel', onUp, { signal });
    // 捕获丢失(窗口失焦/系统接管指针)同样结束拖拽, 窗口外释放的边界
    target.addEventListener('lostpointercapture', onUp, { signal });
  };

  return {
    splitRatio,
    resizing,
    edgeRatio,
    menuFitWidth,
    leftVisible,
    rightVisible,
    bothVisible: leftVisible && rightVisible,
    onMeasureMenu,
    onDragStart,
  };
}
