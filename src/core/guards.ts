/**
 * 通用类型守卫
 *
 * 集中 JSON 值的运行时类型判定, 供各核心模块复用, 避免同一判定在多处重复定义.
 */

import { isLosslessNumber } from 'lossless-json';

/** 判定是否为普通对象 (排除 null、数组与 LosslessNumber), 收窄为字符串键记录 */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value) && !isLosslessNumber(value);
}
