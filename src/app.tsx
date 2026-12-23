/**
 * 工作区主控
 *
 * 顶栏 (品牌 + 汉堡菜单 + Settings) + 双面板 (各自 panel-menu: 名称/New/Open/Save/Copy/全屏)
 * 面板之间: panel-actions (左右互拷 + Transform + Compare) + draggable-splitter
 * splitter: 拖拽期间两侧面板常驻并随指针连续收窄 (不跟手的跳变交给 CSS 过渡补完),
 * 是否收起在松手时按 0.15/0.85 阈值判定; 点击 splitter 无拖动则按 at=0.2 恢复被收起的一侧
 * text|tree|table 模式为 per-pane 独立状态 (两面板互不联动), 不随文档存储
 * diff 高亮 onClassName (diff-create/update/delete/child-update), 全屏为 CSS class 方案
 * 弹框链路: Configuration / Document properties / JSON schema / CSV Import / CSV Export
 * 文件拖放语义: .csv 后缀进入 CSV Import 弹框, 其余文件按 JSON 文档载入
 * 所有宿主访问均经由 src/host/dbx-adapter.ts, 本文件不直接触碰 window.dbxPlugin
 * 状态分层: 本组件持有全局工作区状态; 持久化为服务端状态, 由 core/workspace.ts 统一读写
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { dbx } from './host/dbx-adapter';
import { createTranslator, normalizeLocale, type Locale } from './i18n';
import {
  createDocument,
  formatJson,
  minifyJson,
  newDocumentName,
  smartFormatJson,
  type JsonDocument,
} from './core/document';
import { parseJson } from './core/json-text';
import { calculateDiff, toPointer, type ContentDiff, type JSONPath } from './core/diff';
import type { CsvExportOptions, CsvImportOptions } from './core/csv';
import { getParser } from './core/parser';
import type { JSONParser } from 'vanilla-jsoneditor';
import { installContextMenuGuard } from './jse/adapters/context-menu-adapter';
import { MenuRendererContext, glassRenderer } from './jse/renderers/renderer-context';
import { installJseTooltipBounds } from './core/jse-tooltip-bounds';
import { installSnowHolidaySync } from './curiosities/snowfall/snow-store';
import { installCrushConsole } from './curiosities/dev-console';
import { DEFAULT_QUERY_LANGUAGE_ID, QUERY_LANGUAGES } from './core/query-languages';
import { resolveSchema } from './core/schema';
import { downloadTextFile } from './core/download';
import type { EditorConfig } from './core/editor-config';
import { I18nProvider } from './i18n/provider';
import {
  forgetDocumentChunk,
  loadWorkspace,
  persistWorkspace,
  type AppearanceMode,
  type Notice,
  type PaneKey,
  type PaneModes,
} from './core/workspace';
import {
  AUTOSAVE_DELAY_MS,
  CSV_FILE_EXTENSION,
  CSV_MIME_TYPE,
  DEFAULT_DOCUMENT_NAME,
  DIFF_BLINK_MS,
  JSON_MIME_TYPE,
  MAX_DOCUMENTS,
  MESSAGE_ACTION_CLOSE_MS,
  MESSAGE_AUTO_CLOSE_MS,
} from './config/constants';
import { ApplicationMenu } from './components/application-menu';
import { JsonEditor, type JsonEditorHandle } from './components/json-editor';
import { EditorToolbar } from './components/editor-toolbar';
import { Panel } from './components/panel';
import { PanelMenu, type CopyVariant } from './components/panel-menu';
import { PanelActions } from './components/panel-actions';
import { Splitter } from './components/splitter';
import { Toast } from './components/toast';
import { DialogHost } from './components/dialog-host';
import { Snowfall } from './curiosities/snowfall/snowfall';
import { SnowCap } from './curiosities/snowfall/snow-cap';
import { Surprise } from './curiosities/surprise/surprise';
import { useSplitLayout } from './hooks/use-split-layout';
import { useAppShortcuts, type TransformAction } from './hooks/use-app-shortcuts';
import { useWorkspacePersistence } from './hooks/use-workspace-persistence';

export default function App() {
  // locale 状态: 默认 en, dbx.init 后与上下文变更时取宿主值
  const [locale, setLocale] = useState<Locale>('en');
  const [ready, setReady] = useState(false);
  // 外观三态: auto = 跟随宿主
  const [appearanceMode, setAppearanceMode] = useState<AppearanceMode>('auto');
  const [hostAppearance, setHostAppearance] = useState<'light' | 'dark'>('light');
  // Configuration 弹框配置, 持久化在工作区快照内
  const [editorConfig, setEditorConfig] = useState<EditorConfig | null>(null);
  const [configOpen, setConfigOpen] = useState(false);
  // 打开时才挂载整层 (含内置爱心粒子 canvas), 关闭即从 DOM 移除
  const [festiveOpen, setFestiveOpen] = useState(false);
  // 供 __crush 读取当前开关状态: 调试入口只安装一次, 用 ref 避免闭包捕获初始值
  const festiveOpenRef = useRef(festiveOpen);
  useEffect(() => {
    festiveOpenRef.current = festiveOpen;
  }, [festiveOpen]);
  // Document properties / JSON schema 弹框所属面板
  const [propertiesPane, setPropertiesPane] = useState<PaneKey | null>(null);
  const [schemaPane, setSchemaPane] = useState<PaneKey | null>(null);
  // New 确认弹框: 当前文档有内容时先确认, 避免关闭文档时内容被静默丢弃
  const [newDocumentPane, setNewDocumentPane] = useState<PaneKey | null>(null);
  // CSV 通道弹框状态: 导入弹框持有源文本, 导出弹框持有源 JSON 文本与文件名
  const [csvImport, setCsvImport] = useState<{ pane: PaneKey; fileName: string; text: string } | null>(null);
  const [csvExport, setCsvExport] = useState<{ fileName: string; jsonText: string } | null>(null);
  // CSV 弹框选项 (localStorage 键 csvExportOptions / csvImportOptions 同语义)
  const [csvExportOptions, setCsvExportOptions] = useState<CsvExportOptions | null>(null);
  const [csvImportOptions, setCsvImportOptions] = useState<CsvImportOptions | null>(null);
  // 模式 per-pane: 默认左 text / 右 tree (两面板不联动)
  const [paneModes, setPaneModes] = useState<PaneModes>({ left: 'text', right: 'tree' });
  const [focusedPane, setFocusedPane] = useState<PaneKey>('left');
  const [showDiff, setShowDiff] = useState(false);
  // 差异导航索引: 内容变化后由 boundedDiffIndex 自动钳制
  const [diffIndex, setDiffIndex] = useState(-1);
  // 全屏: CSS class 方案 (panel-contents.full-screen), 同一时间至多一个面板全屏
  const [fullscreenPane, setFullscreenPane] = useState<PaneKey | null>(null);
  // Transform 弹框: from 为源面板 (取 JSON), to 为目标面板 (写回); from === to 即就地转换
  // parser 与源文档解析时使用的一致, 供查询语言按同一体系转换数据
  const [transformRequest, setTransformRequest] = useState<{
    from: PaneKey;
    to: PaneKey;
    json: unknown;
    parser: JSONParser;
  } | null>(null);
  // file-drop 拖拽悬停: file-drop-dragging-over-frame/target 遮罩
  const [dragPane, setDragPane] = useState<PaneKey | null>(null);
  const [message, setMessage] = useState<Notice | null>(null);

  const paneAreaRef = useRef<HTMLDivElement>(null);
  const splitterRef = useRef<HTMLDivElement>(null);
  const editorRefs = useRef<Partial<Record<PaneKey, JsonEditorHandle | null>>>({});
  const blinkTimersRef = useRef<Set<number>>(new Set());

  const {
    splitRatio,
    resizing,
    edgeRatio,
    menuFitWidth,
    leftVisible,
    rightVisible,
    bothVisible,
    onMeasureMenu,
    onDragStart,
  } = useSplitLayout({ ready, paneAreaRef, splitterRef });

  const appearance = appearanceMode === 'auto' ? hostAppearance : appearanceMode;
  const dark = appearance === 'dark';
  const t = useMemo(() => createTranslator(locale), [locale]);

  // #region 通知条 (notification: 自动关闭, 带动作时延长)

  const flashMessage = useCallback((text: string, action?: Notice['action']) => {
    setMessage({ text, action });
  }, []);

  const {
    documents,
    setDocuments,
    leftId,
    setLeftId,
    rightId,
    setRightId,
    nameSequence,
    setNameSequence,
    hydrate,
    persist,
  } = useWorkspacePersistence({
    paneModes,
    appearanceMode,
    editorConfig,
    csvExportOptions,
    csvImportOptions,
    focusedPane,
    flashMessage,
    t,
  });

  const leftDoc = documents.find((doc) => doc.id === leftId) ?? null;
  const rightDoc = documents.find((doc) => doc.id === rightId) ?? null;
  // 面板方位到文档/标识的只读映射: 集中 left/right 选择, 避免在各文档操作里重复展开三元
  const docOf = useCallback(
    (pane: PaneKey | null): JsonDocument | null => (pane === 'left' ? leftDoc : pane === 'right' ? rightDoc : null),
    [leftDoc, rightDoc],
  );
  const idOf = useCallback((pane: PaneKey): string | null => (pane === 'left' ? leftId : rightId), [leftId, rightId]);
  const activeDoc = docOf(focusedPane);

  // 飘雪随日期覆盖联动: fakeDate/reset 后重新决议开关
  useEffect(() => installSnowHolidaySync(), []);

  // 统一调试入口 __crush
  useEffect(
    () =>
      installCrushConsole({
        // 同步更新 ref: 同一 tick 内连续调用 openXmas/silver 时 guard 需立即生效, 不能等 effect
        openFestive: () => {
          festiveOpenRef.current = true;
          setFestiveOpen(true);
        },
        closeFestive: () => {
          festiveOpenRef.current = false;
          setFestiveOpen(false);
        },
        isOpen: () => festiveOpenRef.current,
      }),
    [],
  );

  // 行内上下文菜单的原生交互: 触发按钮走右键定位链路, 菜单打开时先关闭再放行点击
  useEffect(() => installContextMenuGuard(), []);

  // jse tooltip 只按 viewport 定位, 长文案 (timestamp) 会被顶出 panel 并被 overflow 裁掉, 插入后钳回面板内
  useEffect(() => installJseTooltipBounds(), []);

  // 差异闪烁定时器: 卸载时一并清理, 不对已移除的节点回写 class
  useEffect(
    () => () => {
      blinkTimersRef.current.forEach((timer) => window.clearTimeout(timer));
      blinkTimersRef.current.clear();
    },
    [],
  );

  // 通知自动关闭: 新通知替换旧通知并重置定时 (计时由 effect 管理, 回调内不触碰 timer)
  useEffect(() => {
    if (message === null) {
      return undefined;
    }
    const delay = message.action ? MESSAGE_ACTION_CLOSE_MS : MESSAGE_AUTO_CLOSE_MS;
    const timer = window.setTimeout(() => setMessage(null), delay);
    return () => window.clearTimeout(timer);
  }, [message]);

  const updateDocument = useCallback(
    (docId: string, patch: Partial<JsonDocument>) => {
      setDocuments((prev) => prev.map((doc) => (doc.id === docId ? { ...doc, ...patch, updatedAt: Date.now() } : doc)));
    },
    [setDocuments],
  );
  // #endregion

  // #region 初始化与宿主环境跟随

  const didInitRef = useRef(false);
  useEffect(() => {
    if (didInitRef.current) {
      return;
    }
    didInitRef.current = true;
    void (async () => {
      await dbx.init();
      setLocale(normalizeLocale(dbx.locale()));
      setHostAppearance(dbx.appearance());
      const state = await loadWorkspace();
      hydrate(state);
      setPaneModes(state.paneModes);
      setAppearanceMode(state.appearanceMode);
      setEditorConfig(state.editorConfig);
      setCsvExportOptions(state.csvExportOptions);
      setCsvImportOptions(state.csvImportOptions);
      setReady(true);
    })().catch((cause: unknown) => {
      // 宿主桥接或快照读取失败时不能卡在空白页: 记录原因、给出本地化提示并放行渲染
      console.error('Failed to initialize workspace', cause);
      flashMessage(t('message.persistFailed'));
      setReady(true);
    });
  }, [hydrate, flashMessage, t]);

  useEffect(() => {
    const unsubscribe = dbx.onContextChange(() => {
      setLocale(normalizeLocale(dbx.locale()));
      setHostAppearance(dbx.appearance());
    });
    return () => {
      unsubscribe();
    };
  }, []);

  // body class: jse-theme-light|dark
  // data-theme 同步给液态玻璃库: 库的令牌默认跟 prefers-color-scheme, 插件外观是独立状态必须强制
  useEffect(() => {
    if (ready) {
      document.body.classList.toggle('jse-theme-light', appearance === 'light');
      document.body.classList.toggle('jse-theme-dark', appearance === 'dark');
      document.body.dataset.theme = appearance;
    }
  }, [appearance, ready]);

  // 自动保存: 编辑后延迟写入
  useEffect(() => {
    if (!ready) {
      return undefined;
    }
    const timer = window.setTimeout(() => void persist(), AUTOSAVE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [ready, persist]);
  // #endregion

  // #region 差异计算: ot 记忆化同构 (纯计算, 渲染期间派生, 输入变化自动重算)

  const diff = useMemo<{ content: ContentDiff | null; error: string | null }>(() => {
    if (!showDiff || leftDoc === null || rightDoc === null) {
      return { content: null, error: null };
    }
    try {
      const left = parseJson(leftDoc.content);
      const right = parseJson(rightDoc.content);
      return { content: calculateDiff(left, right), error: null };
    } catch (cause) {
      // 不要求两侧均为合法 JSON: 解析失败走 diff-error 展示
      return { content: null, error: cause instanceof Error ? cause.message : String(cause) };
    }
  }, [showDiff, leftDoc, rightDoc]);

  // onClassName: 按路径查 diffLeft/diffRight 映射返回 diff-* 类名
  // 回调必须随 diff 内容换新引用: jse 只在 onClassName 这个 prop 变化时才重算节点类名,
  // 稳定引用会让开关比较后已渲染的行仍保留旧类名 (高亮不出现 / 关掉后残留)
  const diffClassNames = useMemo(() => {
    const make = (map: ContentDiff['diffLeft'] | undefined) => {
      if (map === undefined) {
        return undefined;
      }
      return (path: JSONPath) => {
        const type = map[toPointer(path)];
        return type === undefined ? undefined : `diff-${type}`;
      };
    };
    return {
      left: make(diff.content?.diffLeft),
      right: make(diff.content?.diffRight),
    };
  }, [diff.content]);

  // 差异导航: scrollTo 定位 + findElement 加 blink-diff-value 类闪烁
  const blinkAt = (pane: PaneKey, path: JSONPath) => {
    const handle = editorRefs.current[pane];
    if (handle == null) {
      return;
    }
    void handle.scrollTo(path).then(() => {
      const element = handle.findElement(path);
      if (element !== undefined) {
        element.classList.add('blink-diff-value');
        const timer = window.setTimeout(() => {
          blinkTimersRef.current.delete(timer);
          element.classList.remove('blink-diff-value');
        }, DIFF_BLINK_MS);
        blinkTimersRef.current.add(timer);
      }
    });
  };

  const goToDiff = (step: number) => {
    const changes = diff.content?.changes ?? [];
    if (changes.length === 0) {
      return;
    }
    const bounded = Math.max(0, Math.min(changes.length - 1, boundedDiffIndex + step));
    setDiffIndex(bounded);
    const change = changes[bounded];
    if (change.change !== 'create' && change.pathLeft !== undefined) {
      blinkAt('left', change.pathLeft);
    }
    if (change.change !== 'delete' && change.pathRight !== undefined) {
      blinkAt('right', change.pathRight);
    }
  };
  // #endregion

  // #region 文档操作

  const transformDoc = (doc: JsonDocument | null, action: TransformAction, transform: (content: string) => string) => {
    if (doc === null) {
      flashMessage(t('message.noDocFocused'));
      return;
    }
    try {
      const next = transform(doc.content);
      updateDocument(doc.id, { content: next, isDirty: true });
      flashMessage(t(`message.${action}`));
    } catch (cause) {
      const detail = cause instanceof Error ? cause.message : String(cause);
      flashMessage(t('message.transformFailed', { action: t(`message.${action}`), detail }));
    }
  };

  // 快捷键作用于焦点面板; 工具栏按钮作用于所属面板
  const applyTransform = (action: TransformAction, transform: (content: string) => string) =>
    transformDoc(activeDoc, action, transform);
  const applyTransformToPane = (pane: PaneKey, action: TransformAction, transform: (content: string) => string) =>
    transformDoc(docOf(pane), action, transform);

  /** 净增 (目标面板为空或原文档被两侧共用) 且达上限时提示并拒绝; 替换总数不变则放行 */
  const checkDocLimit = (pane: PaneKey): boolean => {
    const currentId = idOf(pane);
    const otherId = pane === 'left' ? rightId : leftId;
    if ((currentId === null || currentId === otherId) && documents.length >= MAX_DOCUMENTS) {
      flashMessage(t('message.docLimit', { limit: MAX_DOCUMENTS }));
      return false;
    }
    return true;
  };

  /** 新文档落位到面板: 不再被任何面板引用的旧文档连同分片一起移除 */
  const placeDocumentInPane = (pane: PaneKey, doc: JsonDocument) => {
    const currentId = idOf(pane);
    const otherId = pane === 'left' ? rightId : leftId;
    setDocuments((prev) => [...prev.filter((item) => item.id !== currentId || item.id === otherId), doc]);
    if (pane === 'left') {
      setLeftId(doc.id);
    } else {
      setRightId(doc.id);
    }
    setFocusedPane(pane);
    if (currentId !== null && currentId !== otherId) {
      void forgetDocumentChunk(currentId);
    }
  };

  // 守卫通过后执行, 即关闭当前文档回到空文档状态; 名称由保存流程生成 "New document N".
  // 插件无本地文档库重开通道, 关闭文档即丢弃内容, 故当前文档有内容时必须先确认,
  // 确认后立即分配 "New document N" 并渲染名称按钮;
  // 空文档无内容可丢弃, 重复点击保持幂等, 不产生无意义的编号增量.
  const newDocumentFor = (pane: PaneKey) => {
    const current = docOf(pane);
    if (current === null) {
      return;
    }
    // 空文档 (含已命名但无内容) 无内容可丢弃: 直接返回, 重复点击不新增文档
    if (current.content.trim() === '') {
      return;
    }
    if (!checkDocLimit(pane)) {
      return;
    }
    // 有内容时经确认弹框 (守卫仅覆盖未保存变更, 插件关闭文档即丢弃内容)
    setNewDocumentPane(pane);
  };

  // 确认后执行: 替换本面板文档并立即命名, 不再被任何面板引用的旧文档连同分片一起移除
  const createNewDocument = (pane: PaneKey) => {
    const current = docOf(pane);
    if (current === null) {
      return;
    }
    placeDocumentInPane(pane, createDocument(newDocumentName(nameSequence), ''));
    setNameSequence(nameSequence + 1);
  };

  const importFile = async (file: File, pane: PaneKey) => {
    // FileDrop 语义: .csv 后缀进入 CSV Import 弹框
    if (file.name.toLowerCase().endsWith(CSV_FILE_EXTENSION)) {
      await importCsvFile(file, pane);
      return;
    }
    if (!checkDocLimit(pane)) {
      return;
    }
    let content: string;
    try {
      content = await file.text();
    } catch (cause) {
      console.error('Failed to read file', cause);
      flashMessage(t('message.readFailed', { name: file.name }));
      return;
    }
    placeDocumentInPane(pane, createDocument(file.name, content));
    flashMessage(t('message.imported', { name: file.name }));
  };

  /**
   * 统一落盘处理: 宿主原生保存 / 浏览器下载成功各自提示; 用户取消静默返回;
   * 通道不可用则降级到剪贴板 (走宿主桥接, 沙箱内 navigator.clipboard 不可用).
   * @returns 是否真正完成 (取消/失败返回 false, 供 CSV 弹框决定是否关闭)
   */
  const finishDownload = async (
    content: string,
    fileName: string,
    successKey: 'message.exported' | 'message.csvExported',
  ): Promise<boolean> => {
    const outcome = await downloadTextFile(
      fileName,
      content,
      fileName.endsWith('.csv') ? CSV_MIME_TYPE : JSON_MIME_TYPE,
    );
    if (outcome === 'host' || outcome === 'browser') {
      flashMessage(t(successKey, { name: fileName }));
      return true;
    }
    if (outcome === 'canceled') {
      // 用户在原生保存对话框点了取消, 不提示、不关闭弹框
      return false;
    }
    // unavailable: 降级剪贴板
    if (await dbx.copyText(content)) {
      flashMessage(t('message.downloadBlocked'));
    } else {
      flashMessage(t('message.exportFailed'));
    }
    return false;
  };

  // 导出: 宿主原生保存优先, 通道不可用时降级为剪贴板复制
  const saveToDisk = (pane: PaneKey) => {
    const doc = docOf(pane);
    if (doc === null) {
      flashMessage(t('message.noDocFocused'));
      return;
    }
    // 保存弹框 value: document?.name ?? "New document"
    const baseName = doc.name ?? DEFAULT_DOCUMENT_NAME;
    const fileName = baseName.endsWith('.json') ? baseName : `${baseName}.json`;
    void finishDownload(doc.content, fileName, 'message.exported');
  };

  // Import CSV: 读取 CSV 文件后进入导入弹框, 预览确认后转成 JSON 文档
  const importCsvFile = async (file: File, pane: PaneKey) => {
    let text: string;
    try {
      text = await file.text();
    } catch (cause) {
      console.error('Failed to read CSV file', cause);
      flashMessage(t('message.readFailed', { name: file.name }));
      return;
    }
    setCsvImport({ pane, fileName: file.name, text });
  };

  /** @returns 是否真正导入 (上限拦截时返回 false, 供 CSV 弹框决定是否关闭) */
  const confirmCsvImport = (jsonText: string, documentName: string): boolean => {
    const pending = csvImport;
    if (pending === null) {
      return false;
    }
    if (!checkDocLimit(pending.pane)) {
      return false;
    }
    placeDocumentInPane(pending.pane, createDocument(documentName, jsonText));
    // 导入确认回调先切 table 模式再写入文档; 弹框由自身淡出后再卸载
    setPaneModes((prev) => ({ ...prev, [pending.pane]: 'table' }));
    flashMessage(t('message.csvImported', { name: pending.fileName }));
    return true;
  };

  // Export to CSV: 当前文档进入导出弹框, 预览确认后保存到磁盘
  const exportCsv = (pane: PaneKey) => {
    const doc = docOf(pane);
    if (doc === null) {
      flashMessage(t('message.noDocFocused'));
      return;
    }
    setCsvExport({ fileName: doc.name ?? DEFAULT_DOCUMENT_NAME, jsonText: doc.content });
  };

  const confirmCsvExport = async (fileName: string, csv: string) => {
    // 仅在真正完成(宿主保存/浏览器下载)时关闭弹框; 取消或降级失败保持弹框
    if (await finishDownload(csv, fileName, 'message.csvExported')) {
      setCsvExport(null);
    }
  };

  // Configuration 弹框: 应用后即时作用于两侧编辑器
  const applyEditorConfig = (config: EditorConfig) => {
    setEditorConfig(config);
  };

  // "Save config and reload now": 先持久化新配置再重载页面
  // 重载会丢弃尚未防抖写入的状态, 故此处以新配置构建完整状态同步落盘
  // CSV 选项由调用点(render guard 之后, 类型已收窄为非空)传入
  const applyEditorConfigAndReload = (
    config: EditorConfig,
    csvOptions: { export: CsvExportOptions; import: CsvImportOptions },
  ) => {
    setEditorConfig(config);
    setConfigOpen(false);
    void (async () => {
      await persistWorkspace({
        documents,
        leftId,
        rightId,
        paneModes,
        appearanceMode,
        editorConfig: config,
        csvExportOptions: csvOptions.export,
        csvImportOptions: csvOptions.import,
        nameSequence,
      });
      window.location.reload();
    })();
  };

  // Copy 变体: formatted / smart / compacted / escaped / as-is
  // formatted 与 smart 的缩进与行宽取当前 Configuration 配置
  const copyVariant = async (pane: PaneKey, variant: CopyVariant) => {
    const doc = docOf(pane);
    if (doc === null || editorConfig === null) {
      flashMessage(t('message.noDocFocused'));
      return;
    }
    let text: string;
    try {
      if (variant === 'formatted') {
        text = formatJson(doc.content, editorConfig.indentation);
      } else if (variant === 'smart') {
        text = smartFormatJson(doc.content, editorConfig.maxLineLength, editorConfig.indentation);
      } else if (variant === 'compacted') {
        text = minifyJson(doc.content);
      } else if (variant === 'escaped') {
        text = JSON.stringify(doc.content);
      } else {
        text = doc.content;
      }
    } catch {
      flashMessage(t('message.copyInvalid'));
      return;
    }
    if (await dbx.copyText(text)) {
      flashMessage(t('message.copied'));
    } else {
      flashMessage(t('message.exportFailed'));
    }
  };

  // 共享写入: 目标面板无文档时创建未命名文档 (保存时命名)
  // 返回是否真的写入 (文档数量达上限时中止, 由调用方决定是否再给提示)
  const writeIntoPane = (pane: PaneKey, text: string): boolean => {
    const targetId = idOf(pane);
    if (targetId !== null) {
      updateDocument(targetId, { content: text, isDirty: true });
      return true;
    }
    if (documents.length >= MAX_DOCUMENTS) {
      flashMessage(t('message.docLimit', { limit: MAX_DOCUMENTS }));
      return false;
    }
    // 空面板首次写入同样视为已变更, 由保存流程分配 "New document N"
    const doc = { ...createDocument(null, text), isDirty: true };
    setDocuments((prev) => [...prev, doc]);
    if (pane === 'left') {
      setLeftId(doc.id);
    } else {
      setRightId(doc.id);
    }
    return true;
  };

  // Copy 组: 按箭头方向整篇搬运源面板内容
  const copyBetween = (from: PaneKey, to: PaneKey) => {
    const source = docOf(from);
    if (source === null) {
      flashMessage(t('message.noDocFocused'));
      return;
    }
    if (!writeIntoPane(to, source.content)) {
      return;
    }
    // 复制完成无其他视觉反馈 (两侧内容相同时尤为明显),
    // 补一条轻提示确认内容已写入目标面板
    flashMessage(t('message.copiedTo', { pane: t(to === 'left' ? 'message.paneLeft' : 'message.paneRight') }));
  };

  // Transform 组: 以源面板文档为输入打开本插件的 Transform 弹框,
  // Apply 后将结果写入目标面板; 源文档不是合法 JSON 时给出通知并中止
  const openTransform = (from: PaneKey, to: PaneKey) => {
    const source = docOf(from);
    if (source === null) {
      flashMessage(t('message.noDocFocused'));
      return;
    }
    let json: unknown;
    const parser = getParser(editorConfig?.parserId ?? 'auto', source.content.length);
    try {
      // 与编辑器解析口径一致 (lossless 保留长数字, native 快速解析)
      json = parser.parse(source.content);
    } catch {
      flashMessage(t('message.transformInvalid'));
      return;
    }
    setTransformRequest({ from, to, json, parser });
  };

  // Compare, 开启时不强制 tree 模式而是给出可切换 tree 的通知
  const toggleDifferences = () => {
    if (showDiff) {
      setShowDiff(false);
      setDiffIndex(-1);
      return;
    }
    setShowDiff(true);
    setDiffIndex(-1);
    if (paneModes.left !== 'tree' || paneModes.right !== 'tree') {
      flashMessage(t('message.diffNeedsTree'), {
        label: t('message.switchToTree'),
        onClick: () => {
          setPaneModes({ left: 'tree', right: 'tree' });
        },
      });
    }
  };

  const saveNow = () => {
    void persist();
  };

  const toggleFullScreen = (pane: PaneKey) => {
    setFullscreenPane((prev) => (prev === pane ? null : pane));
  };
  // #endregion

  useAppShortcuts({
    newDocumentFor,
    applyTransform,
    saveNow,
    focusedPane,
    indentation: editorConfig?.indentation ?? 2,
    maxLineLength: editorConfig?.maxLineLength ?? 80,
    modalOpen:
      configOpen ||
      propertiesPane !== null ||
      schemaPane !== null ||
      newDocumentPane !== null ||
      csvImport !== null ||
      csvExport !== null ||
      transformRequest !== null ||
      festiveOpen,
    onExitFullscreen: () => setFullscreenPane(null),
  });

  // #region Schema 解析: 每面板按 Document properties 配置解析为编辑器 Schema
  // 结果按 "文档 schema 配置 + 对面面板内容" 缓存: panel 类型实时跟随对面, 本面板输入
  // 不触发重算, 避免每次按键都重建编辑器校验器 (schema 对象引用变化会重跑校验器 effect)

  const leftSchema = useMemo(
    () => resolveSchema(leftDoc?.schema, rightDoc?.content ?? ''),
    [leftDoc?.schema, rightDoc?.content],
  );
  const rightSchema = useMemo(
    () => resolveSchema(rightDoc?.schema, leftDoc?.content ?? ''),
    [rightDoc?.schema, leftDoc?.content],
  );
  // #endregion

  // #region 渲染

  if (!ready || editorConfig === null || csvExportOptions === null || csvImportOptions === null) {
    return null;
  }

  const propertiesDoc = docOf(propertiesPane);
  const schemaDoc = docOf(schemaPane);

  // 空面板首次产生内容时创建未命名文档 (编辑器内容变更触发 changed + 防抖保存, 文档在保存时命名)
  const ensurePaneDocument = (pane: PaneKey, content: string) => {
    if (documents.length >= MAX_DOCUMENTS) {
      flashMessage(t('message.docLimit', { limit: MAX_DOCUMENTS }));
      return;
    }
    // 空面板首次输入即视为已变更, 由保存流程分配 "New document N"
    const doc = { ...createDocument(null, content), isDirty: true };
    setDocuments((prev) => [...prev, doc]);
    if (pane === 'left') {
      setLeftId(doc.id);
    } else {
      setRightId(doc.id);
    }
    setFocusedPane(pane);
  };

  const renderPanel = (pane: PaneKey) => {
    const doc = docOf(pane);
    // 本面板的 Schema 解析结果: 校验器与面板菜单入口共用同一份缓存结果
    const paneSchema = pane === 'left' ? leftSchema : rightSchema;
    const focused = focusedPane === pane;
    const isFullScreen = fullscreenPane === pane;
    // 面板宽度恒由比例表达 (一侧收起时该侧比例为 0, 另一侧为 1 撑满):
    // 收起/展开的几何变化交给 CSS 过渡, 面板不再卸载, 编辑器实例与滚动位置因此得以保留
    // 窄视口 (<=980px) 下由 CSS 的 flex: unset !important 覆盖为固定 600px 高度
    const ratio = pane === 'left' ? splitRatio : 1 - splitRatio;
    const flex = `${ratio} 1 0%`;
    // 比例逼近端点时淡出: 极窄面板不留被压扁的菜单条, 收起过程呈现为一次完整的让位动画
    const opacity = Math.min(1, ratio / edgeRatio);
    // 无文档面板仍渲染编辑器 (空内容, tree 模式显示内置欢迎屏), 名称按钮不渲染
    const editorContent = doc?.content ?? '';
    return (
      <Panel
        pane={pane}
        flex={flex}
        opacity={opacity}
        collapsed={pane === 'left' ? !leftVisible : !rightVisible}
        focused={focused}
        dragging={dragPane === pane}
        resizing={resizing}
        cap={<SnowCap pane={pane} />}
        onFocusPane={() => setFocusedPane(pane)}
        onDragEnter={() => setDragPane(pane)}
        onDragLeave={() => setDragPane((prev) => (prev === pane ? null : prev))}
        onDropFile={(file) => {
          setDragPane(null);
          void importFile(file, pane);
        }}
        menu={
          <PanelMenu
            side={pane}
            doc={doc}
            schemaStatus={{
              active: doc?.schema !== undefined && doc.schema.type !== 'none',
              error: paneSchema.error,
            }}
            onOpenSchema={() => setSchemaPane(pane)}
            onOpenProperties={() => {
              if (doc !== null && doc.name !== null) {
                setPropertiesPane(pane);
              }
            }}
            onNew={
              // New 仅经 onClick 事件回调执行
              () => newDocumentFor(pane)
            }
            onImportFile={(file) => void importFile(file, pane)}
            onImportCsv={(file) => void importCsvFile(file, pane)}
            onSaveDisk={() => saveToDisk(pane)}
            onExportCsv={() => exportCsv(pane)}
            onCopy={(variant) => void copyVariant(pane, variant)}
            onSaveNow={saveNow}
            onToggleFullScreen={() => toggleFullScreen(pane)}
            fitWidth={menuFitWidth}
            onMeasureMenu={onMeasureMenu}
          />
        }
      >
        <div className={`panel-contents${isFullScreen ? ' full-screen' : ''}`}>
          <EditorToolbar
            mode={paneModes[pane]}
            onMode={(mode) => {
              // 模式 per-pane 独立: 切换只影响本面板 (两面板不联动)
              setPaneModes((prev) => ({ ...prev, [pane]: mode }));
            }}
            onAction={(action, anchor) => {
              // 上下文菜单: 取 "当前选中内容" 的菜单项给工具栏该常驻 GlassMenu
              if (action === 'context-menu') {
                if (editorRefs.current[pane]?.openContextMenu(anchor) !== true) {
                  flashMessage(t('message.noSelection'));
                  return false;
                }
                return true;
              }
              // 格式化类走应用级通道: 与快捷键同一套实现, 且智能格式化没有对应的 JSE 原生按钮
              if (action === 'format' || action === 'format-smart' || action === 'compact') {
                const indent = editorConfig?.indentation ?? 2;
                const lineLength = editorConfig?.maxLineLength ?? 80;
                if (action === 'format') {
                  applyTransformToPane(pane, 'formatted', (content) => formatJson(content, indent));
                } else if (action === 'format-smart') {
                  applyTransformToPane(pane, 'smartFormatted', (content) =>
                    smartFormatJson(content, lineLength, indent),
                  );
                } else {
                  applyTransformToPane(pane, 'minified', (content) => minifyJson(content));
                }
                return true;
              }
              // 其余动作委托编辑器原生菜单按钮 (搜索 / 撤销 / 重做 ...), 行为与原生菜单一致
              return editorRefs.current[pane]?.runMenuAction(action) ?? false;
            }}
            onTransform={() => openTransform(pane, pane)}
            fullScreen={isFullScreen}
            onExitFullScreen={() => setFullscreenPane(null)}
          />
          <JsonEditor
            ref={(handle) => {
              editorRefs.current[pane] = handle;
            }}
            content={editorContent}
            mode={paneModes[pane]}
            dark={dark}
            config={editorConfig}
            parser={getParser(editorConfig.parserId, editorContent.length)}
            schema={paneSchema.schema}
            queryLanguages={QUERY_LANGUAGES}
            queryLanguageId={DEFAULT_QUERY_LANGUAGE_ID}
            onClassName={diffClassNames[pane]}
            owner={pane}
            onChange={(content) => {
              if (doc !== null) {
                updateDocument(doc.id, { content, isDirty: true });
              } else {
                ensurePaneDocument(pane, content);
              }
            }}
            onModeChange={(mode) => {
              // 模式 per-pane 独立: 切换只影响本面板 (两面板不联动)
              setPaneModes((prev) => ({ ...prev, [pane]: mode }));
            }}
          />
        </div>
      </Panel>
    );
  };

  // 差异导航索引: 内容变化后 diff 重算, 索引自动钳制到新范围
  const diffCount = diff.content?.changes.length ?? 0;
  const boundedDiffIndex = Math.min(diffIndex, diffCount - 1);

  return (
    <I18nProvider locale={locale}>
      <MenuRendererContext.Provider value={glassRenderer}>
        <div className="app">
          <Snowfall isDark={dark} />

          <ApplicationMenu
            appearanceMode={appearanceMode}
            onAppearanceMode={setAppearanceMode}
            onOpenConfiguration={() => setConfigOpen(true)}
            onOpenFestive={() => setFestiveOpen(true)}
          />

          <div className="body">
            <div ref={paneAreaRef} className={`contents-panel${resizing ? ' is-resizing' : ''}`}>
              {renderPanel('left')}

              <div className="center-panel">
                {/* center-panel 的 actions 仅在两侧均可见时渲染 */}
                {bothVisible ? (
                  <>
                    <div className="empty-space-top" />
                    <PanelActions
                      hasLeftDoc={leftDoc !== null}
                      hasRightDoc={rightDoc !== null}
                      showDiff={showDiff}
                      diffError={diff.error}
                      diffIndex={boundedDiffIndex}
                      diffCount={diffCount}
                      onCopyLeft={() => copyBetween('right', 'left')}
                      onCopyRight={() => copyBetween('left', 'right')}
                      onTransformLeft={() => openTransform('right', 'left')}
                      onTransformRight={() => openTransform('left', 'right')}
                      onToggleDiff={toggleDifferences}
                      onPrevDiff={() => goToDiff(-1)}
                      onNextDiff={() => goToDiff(1)}
                    />
                  </>
                ) : null}

                <Splitter
                  innerRef={splitterRef}
                  bothVisible={bothVisible}
                  leftVisible={leftVisible}
                  onDragStart={onDragStart}
                />
              </div>

              {renderPanel('right')}
            </div>
          </div>

          <Toast message={message} />

          <DialogHost
            editorConfig={editorConfig}
            dark={dark}
            t={t}
            config={{
              open: configOpen,
              onApply: applyEditorConfig,
              onApplyAndReload: (config) =>
                applyEditorConfigAndReload(config, { export: csvExportOptions, import: csvImportOptions }),
              onClose: () => setConfigOpen(false),
            }}
            transform={{
              request: transformRequest,
              onApply: writeIntoPane,
              onClose: () => setTransformRequest(null),
              onNotify: flashMessage,
            }}
            properties={{
              pane: propertiesPane,
              doc: propertiesDoc,
              schemaError: propertiesPane === 'left' ? leftSchema.error : rightSchema.error,
              onRename: (docId, name) => updateDocument(docId, { name }),
              onOpenSchema: setSchemaPane,
              onClose: () => setPropertiesPane(null),
            }}
            schema={{
              pane: schemaPane,
              doc: schemaDoc,
              otherPanelContent: (schemaPane === 'left' ? rightDoc : leftDoc)?.content ?? '{}',
              otherPanelLabel: t(schemaPane === 'left' ? 'schema.rightPanel' : 'schema.leftPanel'),
              onApply: (docId, schema) => updateDocument(docId, { schema }),
              onClose: () => setSchemaPane(null),
            }}
            newDocument={{
              pane: newDocumentPane,
              onConfirm: createNewDocument,
              onClose: () => setNewDocumentPane(null),
            }}
            csvImport={{
              request: csvImport,
              options: csvImportOptions,
              onOptions: setCsvImportOptions,
              onImport: confirmCsvImport,
              onClose: () => setCsvImport(null),
            }}
            csvExport={{
              request: csvExport,
              options: csvExportOptions,
              onOptions: setCsvExportOptions,
              onExport: confirmCsvExport,
              onNotify: flashMessage,
              onClose: () => setCsvExport(null),
            }}
          />
          <Surprise open={festiveOpen} onClose={() => setFestiveOpen(false)} />
        </div>
      </MenuRendererContext.Provider>
    </I18nProvider>
  );
}
// #endregion
