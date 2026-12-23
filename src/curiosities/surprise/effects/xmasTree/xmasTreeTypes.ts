/** 圣诞树引擎配置 */
export interface XmasTreeOptions {
  onError?: (message: string) => void;
}

/** 圣诞树引擎生命周期接口 */
export interface XmasTreeEngine {
  start(): void;
  stop(): void;
  resize(): void;
  dispose(): void;
}

/** 圣诞树视觉主题 */
export type XmasTreeVariant = 'sakura' | 'silver';
