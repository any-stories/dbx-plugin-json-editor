/**
 * Transform 弹框
 *
 * 取代 vanilla-jsoneditor 自带 transform 弹框: 原生弹框是 svelte 内部 modal, 无法套用本插件的窗口样式
 * 查询执行仍复用编辑器的 QueryLanguage 实现 (JSON Query / JMESPath / JSONPath / JavaScript),
 * 语义与原生弹框一致; 左侧写查询, 右侧实时预览结果, 应用后由调用方写回目标面板
 */

import {
  createElement,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import { GlassButton } from '@zakisheriff/liquid-glass';
import { Icon } from './icon';
import { Modal } from './modal';
import { GlassMenu, type GlassMenuEntry } from './glass-menu';
import { useT } from '../i18n/use-t';
import { dbx } from '../host/dbx-adapter';
import { stringifyJson } from '../core/json-text';
import type { IndentValue } from '../core/document';
import type { JSONParser, QueryLanguage } from 'vanilla-jsoneditor';

interface TransformModalProps {
  /** 源面板文档的 JSON 值 */
  json: unknown;
  languages: QueryLanguage[];
  initialLanguageId: string;
  /** 与编辑器一致的 JSON 解析器 (查询结果序列化用) */
  parser: JSONParser;
  /** 预览与写回使用的缩进 */
  indentation: IndentValue;
  onApply: (transformed: unknown) => void;
  onClose: () => void;
  /** 通知条反馈 (复制链接的结果提示) */
  onNotify: (message: string) => void;
}

/** 按语言生成默认查询; 内容不适合该语言时退化为空查询 */
function createDefaultQuery(language: QueryLanguage, json: unknown): string {
  try {
    return language.createQuery(json, {});
  } catch {
    return '';
  }
}

function stringifyResult(value: unknown, indentation: IndentValue): string {
  if (value === undefined) {
    return '';
  }
  const text = stringifyJson(value, indentation);
  return text === '' ? String(value) : text;
}

// 语言的 description 是带 <p> / <a> / <code> 的 HTML 片段; 这里用 DOMParser 解析后
// 只把白名单标签映射成 React 元素, 不走 dangerouslySetInnerHTML; 非法 href 降级为纯文本
const DESCRIPTION_TAGS = new Set(['p', 'code', 'em', 'strong', 'br', 'ul', 'ol', 'li']);

function parseDescription(html: string): Document {
  return new DOMParser().parseFromString(html, 'text/html');
}

/** 菜单 title 只能放纯文本; 走 DOM 文本节点而不是正则剥标签 */
function plainText(html: string): string {
  return (parseDescription(html).body.textContent ?? '').replace(/\s+/g, ' ').trim();
}

/** 安全 href: 仅允许 http/https 绝对地址, 其余降级为不带链接的文本 */
function safeHref(value: string | null): string | null {
  if (value === null) {
    return null;
  }
  try {
    const url = new URL(value, window.location.href);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}

function renderDescriptionNode(node: Node, key: string, inHost: boolean, linkTitle: string | null): ReactNode {
  if (node.nodeType === Node.TEXT_NODE) {
    return node.textContent ?? '';
  }
  if (node.nodeType !== Node.ELEMENT_NODE) {
    return null;
  }
  const element = node as Element;
  const tag = element.tagName.toLowerCase();
  const children = Array.from(element.childNodes).map((child, index) =>
    renderDescriptionNode(child, `${key}-${index}`, inHost, linkTitle),
  );
  if (tag === 'a') {
    const href = safeHref(element.getAttribute('href'));
    if (href === null) {
      return <>{children}</>;
    }
    return (
      <a
        key={key}
        href={href}
        title={linkTitle ?? element.getAttribute('title') ?? undefined}
        target={inHost ? undefined : '_blank'}
        rel={inHost ? undefined : 'noopener noreferrer'}
      >
        {children}
      </a>
    );
  }
  if (DESCRIPTION_TAGS.has(tag)) {
    return createElement(tag, { key }, children);
  }
  // 未知标签只展开子节点, 不把它的属性带进 React 树
  return <>{children}</>;
}

export function TransformModal({
  json,
  languages,
  initialLanguageId,
  parser,
  indentation,
  onApply,
  onClose,
  onNotify,
}: TransformModalProps): ReactElement {
  const t = useT();
  const [languageId, setLanguageId] = useState(initialLanguageId);
  const language = useMemo(
    () => languages.find((entry) => entry.id === languageId) ?? languages[0],
    [languages, languageId],
  );
  const [query, setQuery] = useState(() => createDefaultQuery(language, json));
  const [result, setResult] = useState('');
  const [error, setError] = useState<string | null>(null);
  // 语言切换时重置查询, 但初次挂载不覆盖用户可能已输入的默认查询
  const mountedRef = useRef(false);

  useEffect(() => {
    if (!mountedRef.current) {
      mountedRef.current = true;
      return;
    }
    setQuery(createDefaultQuery(language, json));
  }, [language, json]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      // 空查询即恒等变换 (JSON Query 的默认查询就是空串), 预览直接呈现源文档
      if (query.trim() === '') {
        setResult(stringifyResult(json, indentation));
        setError(null);
        return;
      }
      try {
        const transformed = language.executeQuery(json, query, parser);
        setResult(stringifyResult(transformed, indentation));
        setError(null);
      } catch (err) {
        setResult('');
        setError(err instanceof Error ? err.message : String(err));
      }
    }, 160);
    return () => window.clearTimeout(timer);
  }, [query, language, json, parser, indentation]);

  const languageItems: GlassMenuEntry[] = languages.map((entry) => ({
    key: entry.id,
    icon: <Icon name="code" />,
    label: entry.name,
    // 悬浮提示用纯文本简介 (去掉 description 里的 HTML 标签)
    title: plainText(entry.description),
    checked: entry.id === language.id,
    onSelect: () => setLanguageId(entry.id),
  }));

  const apply = (beginClose: () => void) => {
    try {
      onApply(language.executeQuery(json, query, parser));
      beginClose();
    } catch {
      // 错误已在预览中呈现, 应用按钮此时为禁用态
    }
  };

  // 说明里的链接按环境渲染: 插件内悬浮提示"点击复制链接", 插件外新标签打开
  const inHost = dbx.inHost();
  const descriptionNodes = useMemo(
    () =>
      Array.from(parseDescription(language.description).body.childNodes).map((node, index) =>
        renderDescriptionNode(node, `desc-${index}`, inHost, inHost ? t('transform.copyLinkTitle') : null),
      ),
    [language, inHost, t],
  );

  // 插件内: 点击外链不导航 (沙箱内也打不开), 复制链接地址到剪贴板, 由通知条反馈结果;
  // 沙箱无 navigator.clipboard, dbx.copyText 优先走宿主剪贴板桥接.
  // 插件外 (独立浏览器): 不拦截, 走默认跳转 (target=_blank 新标签打开)
  const onDescriptionClick = (event: MouseEvent<HTMLDivElement>) => {
    if (!inHost || !(event.target instanceof Element)) {
      return;
    }
    const anchor = event.target.closest('a');
    if (anchor === null) {
      return;
    }
    event.preventDefault();
    const url = anchor.getAttribute('href') ?? '';
    dbx
      .copyText(url)
      .then((copied) => {
        onNotify(t(copied ? 'transform.linkCopied' : 'transform.linkCopyFailed'));
      })
      .catch(() => {
        onNotify(t('transform.linkCopyFailed'));
      });
  };

  return (
    <Modal title={t('transform.title')} variant="transform" onClose={onClose}>
      {(beginClose) => (
        <>
          <div className="transform-toolbar">
            <span className="transform-toolbar-label">{t('transform.language')}</span>
            <GlassMenu
              trigger={
                <>
                  <Icon name="code" /> {language.name} <Icon name="caretDown" />
                </>
              }
              triggerClassName="modal-select"
              triggerTitle={t('transform.languageTitle')}
              entries={languageItems}
              align="start"
              minWidth={220}
            />
            <div className="transform-toolbar-space" />
            <GlassButton
              size="sm"
              variant="glass"
              title={t('transform.resetTitle')}
              onClick={() => setQuery(createDefaultQuery(language, json))}
            >
              {t('transform.reset')}
            </GlassButton>
          </div>
          {/* 当前查询语言的用法说明 (换语言即时跟随); 插件内点击外链复制链接, 插件外新标签打开 */}
          <div className="transform-description" onClick={onDescriptionClick}>
            {descriptionNodes}
          </div>
          <div className="transform-columns">
            <div className="transform-pane">
              <div className="transform-pane-header">{t('transform.query')}</div>
              <textarea
                className="transform-query"
                value={query}
                spellCheck={false}
                aria-label={t('transform.query')}
                placeholder={t('transform.queryPlaceholder')}
                onChange={(event) => setQuery(event.target.value)}
              />
            </div>
            <div className="transform-pane">
              <div className="transform-pane-header">{t('transform.result')}</div>
              {error === null ? (
                <pre className="transform-result">
                  {result === '' ? <span className="transform-empty">{t('transform.noResult')}</span> : result}
                </pre>
              ) : (
                <pre className="transform-result error">{t('transform.errorPrefix', { message: error })}</pre>
              )}
            </div>
          </div>
          <div className="modal-action-menu">
            <GlassButton size="sm" variant="glass" onClick={beginClose}>
              {t('transform.cancel')}
            </GlassButton>
            <GlassButton size="sm" variant="filled" disabled={error !== null} onClick={() => apply(beginClose)}>
              {t('transform.apply')}
            </GlassButton>
          </div>
        </>
      )}
    </Modal>
  );
}
