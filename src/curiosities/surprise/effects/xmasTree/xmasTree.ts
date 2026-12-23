/**
 * Christmas tree engine factory. Randomly selects an implementation on initialization.
 *
 * Themes:
 * - sakura: Sakura pink theme, with heart particles converging into a spiral and growing into a pine tree.
 * - silver: Silver crystal tree with an aurora night sky.
 * Both implementations follow the same XmasTreeEngine lifecycle contract. Mounting and unmounting are managed by the component.
 */

import { XmasTreeSakuraEngine } from './xmasTreeSakura';
import { XmasTreeSilverEngine } from './xmasTreeSilver';
import { getSurpriseSnapshot } from '../../../surpriseStore';
import type { XmasTreeEngine, XmasTreeOptions, XmasTreeVariant } from './xmasTreeTypes';

export type { XmasTreeEngine, XmasTreeOptions, XmasTreeVariant } from './xmasTreeTypes';

/** 随机选择并创建圣诞树引擎 */
export function createXmasTreeEngine(
  canvas: HTMLCanvasElement,
  options: XmasTreeOptions = {},
): {
  engine: XmasTreeEngine;
  variant: XmasTreeVariant;
} {
  const forced = getSurpriseSnapshot().variant;
  const variant: XmasTreeVariant = forced ?? (Math.random() < 0.5 ? 'sakura' : 'silver');
  const engine =
    variant === 'sakura' ? new XmasTreeSakuraEngine(canvas, options) : new XmasTreeSilverEngine(canvas, options);
  return { engine, variant };
}
