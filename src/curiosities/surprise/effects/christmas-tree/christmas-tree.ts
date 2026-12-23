/**
 * Christmas tree engine factory. Randomly selects an implementation on initialization.
 *
 * Themes:
 * - sakura: Sakura pink theme, with heart particles converging into a spiral and growing into a pine tree.
 * - silver: Silver crystal tree with an aurora night sky.
 * Both implementations follow the same ChristmasTreeEngine lifecycle contract. Mounting and unmounting are managed by the component.
 */

import { ChristmasTreeSakuraEngine } from './christmas-tree-sakura';
import { ChristmasTreeSilverEngine } from './christmas-tree-silver';
import { getSurpriseSnapshot } from '../../../surprise-store';
import type { ChristmasTreeEngine, ChristmasTreeOptions, ChristmasTreeVariant } from './christmas-tree-types';

export type { ChristmasTreeEngine, ChristmasTreeOptions, ChristmasTreeVariant } from './christmas-tree-types';

/** 随机选择并创建圣诞树引擎 */
export function createChristmasTreeEngine(
  canvas: HTMLCanvasElement,
  options: ChristmasTreeOptions = {},
): {
  engine: ChristmasTreeEngine;
  variant: ChristmasTreeVariant;
} {
  const forced = getSurpriseSnapshot().variant;
  const variant: ChristmasTreeVariant = forced ?? (Math.random() < 0.5 ? 'sakura' : 'silver');
  const engine =
    variant === 'sakura'
      ? new ChristmasTreeSakuraEngine(canvas, options)
      : new ChristmasTreeSilverEngine(canvas, options);
  return { engine, variant };
}
