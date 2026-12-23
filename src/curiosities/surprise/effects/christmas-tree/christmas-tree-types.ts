/** 圣诞树引擎配置 */
export interface ChristmasTreeOptions {
  onError?: (message: string) => void;
  onRecover?: () => void;
}

/** 圣诞树引擎生命周期接口 */
export interface ChristmasTreeEngine {
  start(): void;
  stop(): void;
  resize(): void;
  dispose(): void;
}

/** 圣诞树视觉主题 */
export type ChristmasTreeVariant = 'sakura' | 'silver';
