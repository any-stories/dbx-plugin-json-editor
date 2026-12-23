/**
 * 弹窗的遮罩拒绝反馈
 *
 * 点击遮罩但弹窗不允许关闭时, 让卡片抖一下, 避免用户以为点击没生效.
 * 纯 DOM 动画, 不依赖 React 状态, 可重复触发且不重挂载弹窗内容.
 */

const REJECT_ANIMATION_ID = 'dialog-backdrop-rejected';

const SHAKE_KEYFRAMES: Keyframe[] = [
  { transform: 'translateX(0)' },
  { transform: 'translateX(-7px)' },
  { transform: 'translateX(6px)' },
  { transform: 'translateX(-4px)' },
  { transform: 'translateX(2px)' },
  { transform: 'translateX(0)' },
];

// 减少动态效果时改用不位移的亮度脉冲, 保留"点不到"的反馈语义
const PULSE_KEYFRAMES: Keyframe[] = [{ opacity: 1 }, { opacity: 0.82 }, { opacity: 1 }];

/** 遮罩点击被拒绝时, 让目标卡片抖一下 (重复点击先取消上一段再重播) */
export function rejectBackdropClick(target: Element | null): void {
  if (target === null) return;

  target.getAnimations().forEach((animation) => {
    if (animation.id === REJECT_ANIMATION_ID) animation.cancel();
  });

  const reduced =
    typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
  target.animate(reduced ? PULSE_KEYFRAMES : SHAKE_KEYFRAMES, {
    id: REJECT_ANIMATION_ID,
    duration: reduced ? 220 : 360,
    easing: 'ease-in-out',
    // 位移叠加到元素现有 transform 上, 不覆盖 (NiceDay 卡片被拖拽过有 translate3d,
    // 直接写 transform 会让它跳回原点抖动、结束再跳回)
    composite: reduced ? 'replace' : 'add',
  });
}
