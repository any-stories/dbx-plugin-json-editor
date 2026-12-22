/**
 * 应用快捷键的单一数据源
 *
 * 用 KeyboardEvent.code 描述物理键位 (如 KeyL), 不依赖 event.key:
 * Mac 上 Option+字母会产生死键合成字符 (⌥L → "¬"), 用 key 匹配会失效.
 * 修饰键语义: mod = Ctrl(Win) / Cmd(Mac) 按平台二选一, alt = Alt(Win) / Option(Mac).
 *
 * 这张表同时驱动: hook 的按键分发、工具栏 tooltip 文案 (经 formatShortcut),
 * id 即 TransformAction, 从结构上消除"文案写一套、实现另一套"的漂移.
 */

interface ShortcutSpec {
  id: string;
  code: string;
  alt: boolean;
  shift: boolean;
  managed: boolean;
}

const SHORTCUTS = [
  { id: 'save', code: 'KeyS', alt: false, shift: false, managed: true },
  { id: 'new', code: 'KeyN', alt: false, shift: false, managed: true },
  { id: 'formatted', code: 'KeyL', alt: true, shift: false, managed: true },
  { id: 'smartFormatted', code: 'KeyL', alt: true, shift: true, managed: true },
  { id: 'minified', code: 'KeyM', alt: true, shift: false, managed: true },
  { id: 'keysSorted', code: 'KeyK', alt: true, shift: false, managed: true },
  { id: 'keysSortedDeep', code: 'KeyK', alt: true, shift: true, managed: true },
  { id: 'search', code: 'KeyF', alt: false, shift: false, managed: false },
  { id: 'undo', code: 'KeyZ', alt: false, shift: false, managed: false },
  { id: 'redo', code: 'KeyZ', alt: false, shift: true, managed: false },
] as const satisfies readonly ShortcutSpec[];

type ShortcutEntry = (typeof SHORTCUTS)[number];
type ManagedEntry = Extract<ShortcutEntry, { managed: true }>;

export type ShortcutId = ShortcutEntry['id'];
export type ManagedShortcutId = ManagedEntry['id'];
/** 转换动作 = 受管快捷键中除文档操作 (save/new) 外的部分 */
export type TransformAction = Exclude<ManagedShortcutId, 'save' | 'new'>;

const IS_MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/.test(navigator.userAgent);
const MOD_LABEL = IS_MAC ? '⌘' : 'Ctrl';
const ALT_LABEL = IS_MAC ? '⌥' : 'Alt';
const SHIFT_LABEL = IS_MAC ? '⇧' : 'Shift';
const SEPARATOR = IS_MAC ? '' : '+';

/** 匹配由应用接管的快捷键; 未命中返回 null (交还原生) */
export function matchManagedShortcut(event: KeyboardEvent): ManagedShortcutId | null {
  // IME 组词期间的 keydown 不触发, 交还输入法 (对齐 VS Code 的 isComposing 防护)
  if (event.isComposing) {
    return null;
  }
  // 主修饰键按平台二选一: Mac 只认 Cmd, 其它平台只认 Ctrl, 避免跨平台误触发
  const mod = IS_MAC ? event.metaKey : event.ctrlKey;
  if (!mod) {
    return null;
  }
  const entry = SHORTCUTS.find(
    (spec): spec is ManagedEntry =>
      spec.managed && spec.code === event.code && spec.alt === event.altKey && spec.shift === event.shiftKey,
  );
  return entry?.id ?? null;
}

/** 生成平台化的快捷键显示串: Win "Ctrl+Shift+Alt+L" / Mac "⌘⇧⌥L" */
export function formatShortcut(id: ShortcutId): string {
  const spec = SHORTCUTS.find((entry) => entry.id === id);
  if (spec === undefined) {
    // id 来自 ShortcutId 联合, 必在表内; 此守卫仅为类型收窄, 也防 any 传入时静默出错
    throw new Error(`Unknown shortcut id: ${id}`);
  }
  const parts = [MOD_LABEL];
  if (spec.shift) {
    parts.push(SHIFT_LABEL);
  }
  if (spec.alt) {
    parts.push(ALT_LABEL);
  }
  parts.push(spec.code.replace(/^Key/, ''));
  return parts.join(SEPARATOR);
}

/** 把 {占位符名: 快捷键 id} 转成可直接传给 t() 的参数 */
export function shortcutParams(map: Record<string, ShortcutId>): Record<string, string> {
  return Object.fromEntries(Object.entries(map).map(([name, id]) => [name, formatShortcut(id)]));
}
