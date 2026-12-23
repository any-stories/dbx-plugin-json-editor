/**
 * JSON 文本读写工具
 *
 * 统一走 lossless-json: 解析时数字保留原始文本, 序列化时原样写回,
 * 避免原生 JSON.parse/stringify 截断超长整数或改写小数格式.
 * 重复键与 JSON.parse 一致取最后一个值 (lossless-json 默认会抛错).
 */

import { parse as parseLossless, stringify as stringifyLossless, type ParseOptions } from 'lossless-json';

const PARSE_OPTIONS: ParseOptions = {
  onDuplicateKey: (info) => info.newValue,
};

/** 解析 JSON 文本, 数字以 LosslessNumber 保留原始写法; 语法错误时抛出 */
export function parseJson(text: string): unknown {
  return parseLossless(text, null, PARSE_OPTIONS);
}

/** 序列化 JSON 值, 保留 LosslessNumber 的原始数字文本; 无法序列化时返回空串 */
export function stringifyJson(value: unknown, indentation?: number | '\t'): string {
  return stringifyLossless(value, null, indentation) ?? '';
}
