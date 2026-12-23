/**
 * 工作区持久化: 文档列表与面板指向的本地状态 + 快照签名去重写入
 *
 * 元数据进工作区快照, 文档内容按 doc:<id> 分片. 保存时给未命名的变更文档分配名称,
 * 异步写库期间的内容推进不会被引擎快照回滚 (见 persist 内的合并注释).
 */

import { useCallback, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { newDocumentName, type JsonDocument } from '../core/document';
import {
  persistWorkspace,
  snapshotSignature,
  type AppearanceMode,
  type PaneKey,
  type PaneModes,
  type WorkspaceState,
} from '../core/workspace';
import type { EditorConfig } from '../core/editor-config';
import type { CsvExportOptions, CsvImportOptions } from '../core/csv';
import type { Translator } from '../i18n';
import { dbx } from '../host/dbx-adapter';

interface PersistenceOptions {
  paneModes: PaneModes;
  appearanceMode: AppearanceMode;
  editorConfig: EditorConfig | null;
  csvExportOptions: CsvExportOptions | null;
  csvImportOptions: CsvImportOptions | null;
  focusedPane: PaneKey;
  flashMessage: (text: string) => void;
  t: Translator;
}

function assignNamesOnSave(
  docs: JsonDocument[],
  sequence: number,
): { documents: JsonDocument[]; nameSequence: number } {
  let next = sequence;
  let changed = false;
  const result = docs.map((doc) => {
    if (doc.name !== null || !doc.isDirty) {
      return doc;
    }
    next += 1;
    changed = true;
    return { ...doc, name: newDocumentName(next - 1), updatedAt: Date.now() };
  });
  return changed ? { documents: result, nameSequence: next } : { documents: docs, nameSequence: sequence };
}

export interface WorkspacePersistence {
  documents: JsonDocument[];
  setDocuments: Dispatch<SetStateAction<JsonDocument[]>>;
  leftId: string | null;
  setLeftId: Dispatch<SetStateAction<string | null>>;
  rightId: string | null;
  setRightId: Dispatch<SetStateAction<string | null>>;
  nameSequence: number;
  setNameSequence: Dispatch<SetStateAction<number>>;
  hydrate: (state: WorkspaceState) => void;
  persist: () => Promise<boolean>;
}

export function useWorkspacePersistence(options: PersistenceOptions): WorkspacePersistence {
  const { paneModes, appearanceMode, editorConfig, csvExportOptions, csvImportOptions, focusedPane, flashMessage, t } =
    options;
  const [documents, setDocuments] = useState<JsonDocument[]>([]);
  const [leftId, setLeftId] = useState<string | null>(null);
  const [rightId, setRightId] = useState<string | null>(null);
  const [nameSequence, setNameSequence] = useState(0);
  const lastSignatureRef = useRef('');
  // 保存序号: 并发 persist 时只允许最新一次完成写入后的收尾 (签名/命名/清除脏标记)
  const persistSeqRef = useRef(0);

  const hydrate = useCallback((state: WorkspaceState) => {
    setDocuments(state.documents);
    setLeftId(state.leftId);
    setRightId(state.rightId);
    setNameSequence(state.nameSequence);
  }, []);

  // 返回是否写入成功 (New 的 $() 守卫依赖保存结果决定是否经 confirm 确认)
  const persist = useCallback(async (): Promise<boolean> => {
    if (editorConfig === null || csvExportOptions === null || csvImportOptions === null) {
      return true;
    }
    const saved = assignNamesOnSave(documents, nameSequence);
    const state = {
      documents: saved.documents,
      nameSequence: saved.nameSequence,
      leftId,
      rightId,
      paneModes,
      appearanceMode,
      editorConfig,
      csvExportOptions,
      csvImportOptions,
    };
    const signature = snapshotSignature(state);
    if (signature === lastSignatureRef.current) {
      return true;
    }
    const seq = persistSeqRef.current + 1;
    persistSeqRef.current = seq;
    const ok = await persistWorkspace(state);
    // 写库期间已有更新一次保存发起: 本次结果已过期, 不覆盖更新的收尾状态
    if (seq !== persistSeqRef.current) {
      return ok;
    }
    if (!ok) {
      flashMessage(t('message.persistFailed'));
      return false;
    }
    lastSignatureRef.current = signature;
    // 命名与清除变更标记合并为一次状态提交 (保存后清除 changed 指示)
    // persist 是异步流程: await 写库期间编辑器可能又回传了新内容 (经 updateDocument 写入 prev),
    // saved.documents 是保存时刻的快照, content 一律保留 prev 最新值, 只合并保存流程拥有的
    // 字段 (name/isDirty); 否则快照里的旧 content 会滚回状态, 并经 content prop 触发编辑器
    // set() 全文替换, 覆盖保存窗口内的输入 (表现为"快速键入的内容偶发丢失/回滚")
    setDocuments((prev) =>
      prev.map((doc) => {
        const target = saved.documents.find((item) => item.id === doc.id);
        if (target === undefined) {
          return doc;
        }
        // 内容相对快照有推进 (保存期间仍在输入) 时保持 isDirty, 由下一次自动保存补写
        const changedSinceSave = doc.content !== target.content;
        if (doc.name === target.name && (!doc.isDirty || changedSinceSave)) {
          return doc;
        }
        return { ...doc, name: target.name, isDirty: changedSinceSave };
      }),
    );
    setNameSequence(saved.nameSequence);
    const active = saved.documents.find((doc) => doc.id === (focusedPane === 'left' ? leftId : rightId));
    void dbx.setTitle(`${active?.name ?? 'JSON'} - JSON Editor`);
    return true;
  }, [
    documents,
    nameSequence,
    leftId,
    rightId,
    paneModes,
    appearanceMode,
    editorConfig,
    csvExportOptions,
    csvImportOptions,
    focusedPane,
    flashMessage,
    t,
  ]);

  return {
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
  };
}
