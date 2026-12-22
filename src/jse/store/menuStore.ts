/**
 * 菜单状态容器: 按 owner (编辑器实例) 隔离, 修复双面板并发时的全局串扰
 *
 * 旧实现把浮层状态、锚点预约、工具栏菜单项各存成一份模块级单例, 面板 A 预约的锚点
 * 可能被面板 B 的菜单消费. 这里改为 Map<owner, OwnerState>, 每个实例只读写自己的那份.
 *
 * 保留三项原有语义:
 *   - 锚点预约有 TTL, 没被消费就自然过期, 不会误伤后续菜单
 *   - nonce 全局自增, 换菜单时强制重挂载以重播形变动画
 *   - getSurface 返回稳定引用, 满足 useSyncExternalStore 快照要求
 */

import type { MenuAnchor, MenuRequest } from '../model/menu';

/** 预约的锚点: TTL 内下一次该 owner 的菜单渲染会被接管 */
export interface ArmedAnchor {
  anchor: MenuAnchor;
  expires: number;
}

interface OwnerState {
  surface: MenuRequest | null;
  armed: ArmedAnchor | null;
}

/** 约 250ms 内的下一次菜单渲染会被接管; 没被消费就自然过期 */
const ARM_TTL = 250;

const states = new Map<string, OwnerState>();
const listeners = new Map<string, Set<() => void>>();
let nonce = 0;

function stateOf(owner: string): OwnerState {
  const existing = states.get(owner);
  if (existing !== undefined) {
    return existing;
  }
  const created: OwnerState = { surface: null, armed: null };
  states.set(owner, created);
  return created;
}

function emit(owner: string): void {
  listeners.get(owner)?.forEach((listener) => listener());
}

/** 订阅某个 owner 的状态变化; 面板之间互不通告, 避免无谓重渲染 */
export function subscribeMenu(owner: string, listener: () => void): () => void {
  let set = listeners.get(owner);
  if (set === undefined) {
    set = new Set();
    listeners.set(owner, set);
  }
  set.add(listener);
  return () => {
    set.delete(listener);
  };
}

/** 当前浮层请求 (只由对应 owner 的宿主渲染) */
export function getSurface(owner: string): MenuRequest | null {
  return stateOf(owner).surface;
}

/** 打开一份菜单: nonce 由容器生成 */
export function openMenu(request: Omit<MenuRequest, 'nonce'>): void {
  nonce += 1;
  const next: MenuRequest = { ...request, nonce };
  stateOf(request.owner).surface = next;
  emit(request.owner);
}

/** 收起浮层 */
export function closeMenu(owner: string): void {
  const state = stateOf(owner);
  if (state.surface === null) {
    return;
  }
  state.surface = null;
  emit(owner);
}

/** 预约锚点: 该 owner 的下一次菜单渲染命中后接管 */
export function armAnchor(owner: string, anchor: MenuAnchor): void {
  stateOf(owner).armed = { anchor, expires: performance.now() + ARM_TTL };
}

/** 取走并清空预约; 过期返回 null, 调用方据此交还原生渲染 */
export function takeAnchor(owner: string): ArmedAnchor | null {
  const state = stateOf(owner);
  const armed = state.armed;
  state.armed = null;
  if (armed === null || performance.now() > armed.expires) {
    return null;
  }
  return armed;
}

/** 编辑器销毁时清理该 owner 的状态与订阅, 避免残留引用 */
export function disposeOwner(owner: string): void {
  states.delete(owner);
  listeners.delete(owner);
}
