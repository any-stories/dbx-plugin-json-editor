/**
 * 差异计算
 *
 * changes 遍历 + JSON Pointer 映射 (diffLeft/diffRight), 供编辑器 onClassName 输出
 * diff-create / diff-update / diff-delete / diff-child-update 高亮类
 * 数组差异: diff-sequences 包 (Myers 算法), 对象差异按键集并集遍历
 */

// diff-sequences 包 (Myers 线性空间 LCS)
import diffSequences from 'diff-sequences';
import { compareLosslessNumber, isLosslessNumber } from 'lossless-json';
import { isRecord } from './guards';

export type JSONPath = Array<string | number>;
export type DiffChangeType = 'create' | 'update' | 'delete';

export interface DiffChange {
  change: DiffChangeType;
  pathLeft?: JSONPath;
  pathRight?: JSONPath;
  valueLeft?: unknown;
  valueRight?: unknown;
}

// svelte-jsoneditor diff 高亮所消费的内容差异结构
export interface ContentDiff {
  diffLeft: Record<string, DiffChangeType | 'child-update'>;
  diffRight: Record<string, DiffChangeType | 'child-update'>;
  changes: DiffChange[];
}

// 基础值等值语义: 同一对象引用或原始值全等; LosslessNumber 按数值比较 (1 与 1.0 视为相等)
function valuesEqual(a: unknown, b: unknown): boolean {
  if (a === b) {
    return true;
  }
  if (isLosslessNumber(a) && isLosslessNumber(b)) {
    return compareLosslessNumber(a, b) === 0;
  }
  return false;
}

function isDeepEqual(a: unknown, b: unknown): boolean {
  if (valuesEqual(a, b)) {
    return true;
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, index) => isDeepEqual(item, b[index]));
  }
  if (isRecord(a) && isRecord(b)) {
    const keysA = Object.keys(a);
    return (
      keysA.length === Object.keys(b).length &&
      keysA.every((key) => Object.prototype.hasOwnProperty.call(b, key) && isDeepEqual(a[key], b[key]))
    );
  }
  return false;
}

// 数组差异: 借助 diff-sequences 求最长公共子序列, 缝隙间两两配对为 update
function diffArrays(
  left: unknown[],
  right: unknown[],
  emit: (change: DiffChangeType, indexLeft: number, indexRight: number) => void,
): void {
  let indexLeft = 0;
  let indexRight = 0;
  const isCommon = (aIndex: number, bIndex: number) => isDeepEqual(left[aIndex], right[bIndex]);

  function onGap(aEnd: number, bEnd: number): void {
    const paired = Math.min(aEnd - indexLeft, bEnd - indexRight);
    for (let index = 0; index < paired; index += 1) {
      emit('update', indexLeft, indexRight);
      indexLeft += 1;
      indexRight += 1;
    }
    while (indexLeft < aEnd) {
      emit('delete', indexLeft, indexRight);
      indexLeft += 1;
    }
    while (indexRight < bEnd) {
      emit('create', indexLeft, indexRight);
      indexRight += 1;
    }
  }

  diffSequences(left.length, right.length, isCommon, (nCommon, aCommon, bCommon) => {
    onGap(aCommon, bCommon);
    indexLeft += nCommon;
    indexRight += nCommon;
  });
  onGap(left.length, right.length);
}

// changes 遍历
function collectChanges(
  left: unknown,
  right: unknown,
  pathLeft: JSONPath,
  pathRight: JSONPath,
  changes: DiffChange[],
): void {
  if (Array.isArray(left) && Array.isArray(right)) {
    diffArrays(left, right, (change, indexLeft, indexRight) => {
      const subPathLeft = pathLeft.concat([indexLeft]);
      const subPathRight = pathRight.concat([indexRight]);
      if (change === 'create') {
        changes.push({ change, pathRight: subPathRight, valueRight: right[indexRight] });
      } else if (change === 'update') {
        collectChanges(left[indexLeft], right[indexRight], subPathLeft, subPathRight, changes);
      } else {
        changes.push({ change, pathLeft: subPathLeft, valueLeft: left[indexLeft] });
      }
    });
    return;
  }
  if (isRecord(left) && isRecord(right)) {
    new Set(Object.keys(left).concat(Object.keys(right))).forEach((key) => {
      collectChanges(left[key], right[key], pathLeft.concat([key]), pathRight.concat([key]), changes);
    });
    return;
  }
  // 基础值按等值语义比较, 容器类型不一致时按删除 + 新建处理
  if (!valuesEqual(left, right)) {
    const involvesContainer = Array.isArray(left) || isRecord(left) || Array.isArray(right) || isRecord(right);
    if (left !== undefined && right !== undefined && !involvesContainer) {
      changes.push({ change: 'update', pathLeft, pathRight, valueLeft: left, valueRight: right });
    } else {
      if (left !== undefined) {
        changes.push({ change: 'delete', pathLeft, valueLeft: left });
      }
      if (right !== undefined) {
        changes.push({ change: 'create', pathRight, valueRight: right });
      }
    }
  }
}

// 父路径依次回调
function forEachParentPath(path: JSONPath, callback: (parentPath: JSONPath) => void): void {
  for (let index = path.length - 1; index >= 0; index -= 1) {
    callback(path.slice(0, index));
  }
}

// 子树遍历
function forEachDeepPath(value: unknown, path: JSONPath, callback: (item: unknown, itemPath: JSONPath) => void): void {
  callback(value, path);
  if (Array.isArray(value)) {
    value.forEach((item, index) => forEachDeepPath(item, path.concat([index]), callback));
  } else if (isRecord(value)) {
    Object.keys(value).forEach((key) => forEachDeepPath(value[key], path.concat([key]), callback));
  }
}

// JSON Pointer; onClassName 的路径映射也使用它
export function toPointer(path: JSONPath): string {
  return path.map((segment) => `/${String(segment).replace(/~/g, '~0').replace(/\//g, '~1')}`).join('');
}

function buildDiffLeft(changes: DiffChange[]): ContentDiff['diffLeft'] {
  const diffLeft: ContentDiff['diffLeft'] = {};
  for (const change of changes) {
    if (change.change === 'delete' || change.change === 'update') {
      const pathLeft = change.pathLeft ?? [];
      diffLeft[toPointer(pathLeft)] = change.change;
      forEachParentPath(pathLeft, (parentPath) => {
        const pointer = toPointer(parentPath);
        if (diffLeft[pointer] === undefined) {
          diffLeft[pointer] = 'child-update';
        }
      });
      // 被删除容器的整个子树标记为 delete
      if (change.change === 'delete' && (Array.isArray(change.valueLeft) || isRecord(change.valueLeft))) {
        forEachDeepPath(change.valueLeft, pathLeft, (_item, itemPath) => {
          diffLeft[toPointer(itemPath)] = change.change;
        });
      }
    }
  }
  return diffLeft;
}

function buildDiffRight(changes: DiffChange[]): ContentDiff['diffRight'] {
  const diffRight: ContentDiff['diffRight'] = {};
  for (const change of changes) {
    if (change.change === 'create' || change.change === 'update') {
      const pathRight = change.pathRight ?? [];
      diffRight[toPointer(pathRight)] = change.change;
      forEachParentPath(pathRight, (parentPath) => {
        const pointer = toPointer(parentPath);
        if (diffRight[pointer] === undefined) {
          diffRight[pointer] = 'child-update';
        }
      });
      // 新建容器的整个子树标记为 create
      if (change.change === 'create' && (Array.isArray(change.valueRight) || isRecord(change.valueRight))) {
        forEachDeepPath(change.valueRight, pathRight, (_item, itemPath) => {
          diffRight[toPointer(itemPath)] = change.change;
        });
      }
    }
  }
  return diffRight;
}

export function calculateDiff(left: unknown, right: unknown): ContentDiff {
  const changes: DiffChange[] = [];
  collectChanges(left, right, [], [], changes);
  return {
    diffLeft: buildDiffLeft(changes),
    diffRight: buildDiffRight(changes),
    changes,
  };
}
