/**
 * 菜单宿主: 连接 store 与 Renderer
 *
 * store 订阅与 nonce 校验留在这里, Renderer 只接收中立模型 props:
 *   - MenuSurfaceHost: 订阅本 owner 的浮层请求, 交给 Renderer.Surface; 只有持有菜单的 owner 渲染
 *
 * nonce 校验: 关闭延时期间若换了另一份菜单, 不能把新菜单关掉.
 */

import { useCallback, useSyncExternalStore } from 'react';
import type { ReactElement } from 'react';
import { closeMenu, getSurface, subscribeMenu } from '../store/menu-store';
import { useMenuRenderer } from './renderer-context';
import { useT } from '../../i18n/use-t';

/** 浮层宿主: 每面板各挂一份, 只有打开菜单的那个实例渲染浮层 */
export function MenuSurfaceHost({ owner }: { owner: string }): ReactElement {
  const t = useT();
  const renderer = useMenuRenderer();
  const subscribe = useCallback((listener: () => void) => subscribeMenu(owner, listener), [owner]);
  const request = useSyncExternalStore(subscribe, () => getSurface(owner));

  // 延时关闭期间若该 owner 换了新菜单 (nonce 变了), 不关掉新菜单
  const onClose = useCallback(() => {
    if (request !== null && getSurface(owner)?.nonce === request.nonce) {
      closeMenu(owner);
    }
  }, [owner, request]);

  const Surface = renderer.Surface;
  if (request === null) {
    return <></>;
  }
  return <Surface key={request.nonce} request={request} label={t('editor.contextMenu')} onClose={onClose} />;
}
