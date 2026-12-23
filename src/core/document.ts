/**
 * JSON 文档模型
 *
 * 原始文本是唯一权威来源, 解析与错误定位由编辑器/调用方按需进行
 * 解析失败时保留原始输入, 保证非法 JSON 不会丢失
 * Document properties > Schema 配置 (JSON Schema 校验)
 */

import naturalCompare from 'natural-compare-lite';
import { isLosslessNumber } from 'lossless-json';
import { isRecord } from './guards';
import { parseJson, stringifyJson } from './json-text';
import type { SchemaConfig } from './schema';

export type ViewMode = 'tree' | 'table' | 'text';

export interface JsonDocument {
  id: string;
  // null = 未命名 (文档在首次保存时才创建并命名, 名称按钮仅对已命名文档渲染)
  name: string | null;
  content: string;
  isDirty: boolean;
  schema?: SchemaConfig;
  createdAt: number;
  updatedAt: number;
}

let idSeed = 0;

function nextId(): string {
  idSeed += 1;
  return `doc-${Date.now().toString(36)}-${idSeed}`;
}

// 新建文档内容为空串 (tree 模式渲染内置欢迎屏)
export function createDocument(name: string | null, content = ''): JsonDocument {
  const now = Date.now();
  return {
    id: nextId(),
    name,
    content,
    isDirty: false,
    createdAt: now,
    updatedAt: now,
  };
}

// 缩进取值: 正整数空格数或制表符 (Configuration > Indentation)
export type IndentValue = number | '\t';

// 键排序比较器: 与 JSE 原生 Sort 的 caseInsensitiveNaturalCompare 同语义
// (大小写不敏感 + 自然排序, item2 排在 item10 前), 浅层与深度排序共用
function compareKeys(a: string, b: string): number {
  return naturalCompare(a.toLowerCase(), b.toLowerCase());
}

// 格式化与压缩统一走 lossless 解析/序列化, 保留长数字与数字原始写法, 失败时抛出由调用方定位
export function formatJson(content: string, indent: IndentValue = 2): string {
  return stringifyJson(parseJson(content), indent);
}

export function minifyJson(content: string): string {
  return stringifyJson(parseJson(content));
}

// 按 key 升序排序根对象, 数组与非对象原样保留 (与 JSE 原生 Sort 弹框语义一致)
export function sortJsonKeys(content: string, indent: IndentValue = 2): string {
  const value = parseJson(content);
  const source = isRecord(value) ? value : null;
  if (source === null) {
    return stringifyJson(value, indent);
  }
  const sorted = Object.fromEntries(
    Object.keys(source)
      .sort(compareKeys)
      .map((key): [string, unknown] => [key, source[key]]),
  );
  return stringifyJson(sorted, indent);
}

// 递归按 key 升序排序 (数组保序), 与浅层排序的区别是会深入嵌套对象
export function sortKeysDeep(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => sortKeysDeep(item));
  }
  if (isRecord(value)) {
    return Object.fromEntries(
      Object.keys(value)
        .sort(compareKeys)
        .map((key): [string, unknown] => [key, sortKeysDeep(value[key])]),
    );
  }
  return value;
}

export function sortJsonKeysDeep(content: string, indent: IndentValue = 2): string {
  return stringifyJson(sortKeysDeep(parseJson(content)), indent);
}

// Smart format: 容器内条目全为基础值时保持单行 (不超过 maxLineLength), 其余展开缩进
export const SMART_FORMAT_DEFAULT_MAX_LINE_LENGTH = 80;

// LosslessNumber 在 typeof 上是 object, 但语义属于基础值
function isPrimitive(value: unknown): boolean {
  return value === null || typeof value !== 'object' || isLosslessNumber(value);
}

// 缩进单位: 制表符或空格; 与 JSON.stringify 一致, 空格数上限为 10
function indentationUnit(indentation: IndentValue): string {
  return indentation === '\t' ? '\t' : ' '.repeat(Math.max(0, Math.min(indentation, 10)));
}

function withinLineLength(text: string, maxLineLength: number): string | null {
  return text.length <= maxLineLength ? text : null;
}

function stringifySmart(value: unknown, depth: number, maxLineLength: number, unit: string): string {
  const pad = unit.repeat(depth);
  const padIn = unit.repeat(depth + 1);
  if (isPrimitive(value)) {
    return stringifyJson(value);
  }
  if (Array.isArray(value)) {
    if (value.length === 0) {
      return '[]';
    }
    if (value.every(isPrimitive)) {
      const single = withinLineLength(stringifyJson(value), maxLineLength);
      if (single !== null) {
        return single;
      }
    }
    const items = value.map((item) => padIn + stringifySmart(item, depth + 1, maxLineLength, unit));
    return `[\n${items.join(',\n')}\n${pad}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.length === 0) {
    return '{}';
  }
  if (entries.every(([, item]) => isPrimitive(item))) {
    const lines = entries.map(([key, item]) => `${JSON.stringify(key)}: ${stringifyJson(item)}`);
    const single = withinLineLength(`{${lines.join(',')}}`, maxLineLength);
    if (single !== null) {
      return single;
    }
  }
  const items = entries.map(
    ([key, item]) => `${padIn}${JSON.stringify(key)}: ${stringifySmart(item, depth + 1, maxLineLength, unit)}`,
  );
  return `{\n${items.join(',\n')}\n${pad}}`;
}

export function smartFormatJson(
  content: string,
  maxLineLength = SMART_FORMAT_DEFAULT_MAX_LINE_LENGTH,
  indentation: IndentValue = 2,
): string {
  return stringifySmart(parseJson(content), 0, maxLineLength, indentationUnit(indentation));
}

// 自动命名: "New document N"
// 基于本地库文档列表取号; 插件无文档重开通道, New 会移除不再被引用的文档,
// 故以持久化的名称序列 (nameSequence) 取号, 保证移除文档后编号不回退
const NEW_DOCUMENT_NAME_PATTERN = /^New document (\d+)$/;

// 按序列生成下一个自动名称: sequence 为已分配的最大编号
export function newDocumentName(sequence: number): string {
  return `New document ${sequence + 1}`;
}

// 由现有文档名称推导名称序列初值 (旧快照缺少 nameSequence 字段时使用)
export function maxNewDocumentNumber(names: Array<string | null>): number {
  let max = 0;
  for (const name of names) {
    if (name === null) {
      continue;
    }
    const match = NEW_DOCUMENT_NAME_PATTERN.exec(name);
    if (match !== null) {
      const number = Number(match[1]);
      if (number > max) {
        max = number;
      }
    }
  }
  return max;
}
