/**
 * 弹框宿主: Configuration / Transform / Document properties / JSON Schema / CSV Import / CSV Export
 *
 * 负责弹框的统一编排与条件渲染, 将弹框联动逻辑 (properties -> schema) 收敛在宿主内.
 * App 主控仅负责状态管理与动作处理.
 */

import type { ReactElement } from 'react';
import { stringifyJson } from '../core/json-text';
import { DEFAULT_QUERY_LANGUAGE_ID, QUERY_LANGUAGES } from '../core/query-languages';
import { NONE_SCHEMA, type SchemaConfig } from '../core/schema';
import type { JsonDocument } from '../core/document';
import type { PaneKey } from '../core/workspace';
import type { EditorConfig } from '../core/editor-config';
import type { CsvExportOptions, CsvImportOptions } from '../core/csv';
import type { Translator } from '../i18n';
import type { JSONParser } from 'vanilla-jsoneditor';
import { ConfigurationModal } from './configuration-modal';
import { TransformModal } from './transform-modal';
import { DocumentPropertiesModal } from './document-properties-modal';
import { JsonSchemaModal } from './json-schema-modal';
import { CsvExportModal, CsvImportModal } from './csv-modal';
import { ConfirmModal } from './confirm-modal';
interface TransformRequest {
  from: PaneKey;
  to: PaneKey;
  json: unknown;
  /** 解析源文档所用解析器 (查询语言按同一解析器序列化/转换数据) */
  parser: JSONParser;
}

interface CsvImportRequest {
  pane: PaneKey;
  fileName: string;
  text: string;
}

interface CsvExportRequest {
  fileName: string;
  jsonText: string;
}

/** 每个弹框的开关与回调聚成一组, 顶层只留跨弹框共享的配置与文案 */
export interface DialogHostProps {
  editorConfig: EditorConfig;
  dark: boolean;
  t: Translator;

  config: {
    open: boolean;
    onApply: (config: EditorConfig) => void;
    onApplyAndReload: (config: EditorConfig) => void;
    onClose: () => void;
  };
  transform: {
    request: TransformRequest | null;
    onApply: (pane: PaneKey, text: string) => void;
    onClose: () => void;
    onNotify: (message: string) => void;
  };
  properties: {
    pane: PaneKey | null;
    doc: JsonDocument | null;
    schemaError: string | null;
    onRename: (docId: string, name: string) => void;
    onOpenSchema: (pane: PaneKey) => void;
    onClose: () => void;
  };
  schema: {
    pane: PaneKey | null;
    doc: JsonDocument | null;
    otherPanelContent: string;
    otherPanelLabel: string;
    onApply: (docId: string, schema: SchemaConfig) => void;
    onClose: () => void;
  };
  newDocument: {
    pane: PaneKey | null;
    onConfirm: (pane: PaneKey) => void;
    onClose: () => void;
  };
  csvImport: {
    request: CsvImportRequest | null;
    options: CsvImportOptions;
    onOptions: (options: CsvImportOptions) => void;
    onImport: (jsonText: string, documentName: string) => boolean;
    onClose: () => void;
  };
  csvExport: {
    request: CsvExportRequest | null;
    options: CsvExportOptions;
    onOptions: (options: CsvExportOptions) => void;
    onExport: (fileName: string, csv: string) => void | Promise<void>;
    onNotify: (message: string) => void;
    onClose: () => void;
  };
}

export function DialogHost({
  editorConfig,
  dark,
  t,
  config,
  transform,
  properties,
  schema,
  newDocument,
  csvImport,
  csvExport,
}: DialogHostProps): ReactElement {
  // 回调闭包内不保留属性判空结果, 把参与判空的字段固化为局部常量
  const transformRequest = transform.request;
  const propertiesPane = properties.pane;
  const propertiesDoc = properties.doc;
  const schemaDoc = schema.doc;
  const newDocumentPane = newDocument.pane;

  return (
    <>
      {config.open ? (
        <ConfigurationModal
          config={editorConfig}
          dark={dark}
          onApply={config.onApply}
          onApplyAndReload={config.onApplyAndReload}
          onCancel={config.onClose}
        />
      ) : null}

      {transformRequest !== null ? (
        <TransformModal
          json={transformRequest.json}
          languages={QUERY_LANGUAGES}
          initialLanguageId={DEFAULT_QUERY_LANGUAGE_ID}
          parser={transformRequest.parser}
          indentation={editorConfig.indentation}
          onApply={(transformed) => {
            transform.onApply(transformRequest.to, stringifyJson(transformed, editorConfig.indentation));
          }}
          onClose={transform.onClose}
          onNotify={transform.onNotify}
        />
      ) : null}

      {propertiesPane !== null && propertiesDoc !== null ? (
        <DocumentPropertiesModal
          doc={propertiesDoc}
          schemaConfig={propertiesDoc.schema ?? NONE_SCHEMA}
          schemaError={properties.schemaError}
          onRename={(name) => properties.onRename(propertiesDoc.id, name)}
          onConfigureSchema={() => {
            properties.onOpenSchema(propertiesPane);
            properties.onClose();
          }}
          onClose={properties.onClose}
        />
      ) : null}

      {schema.pane !== null && schemaDoc !== null ? (
        <JsonSchemaModal
          pane={schema.pane}
          initialSchema={schemaDoc.schema ?? NONE_SCHEMA}
          otherPanelContent={schema.otherPanelContent}
          otherPanelLabel={schema.otherPanelLabel}
          config={editorConfig}
          dark={dark}
          onOk={(nextSchema: SchemaConfig) => schema.onApply(schemaDoc.id, nextSchema)}
          onClose={schema.onClose}
        />
      ) : null}

      {newDocumentPane !== null ? (
        <ConfirmModal
          title={t('confirm.newDocumentTitle')}
          message={t('message.newDocumentConfirm')}
          confirmLabel={t('confirm.newDocument')}
          onConfirm={() => newDocument.onConfirm(newDocumentPane)}
          onClose={newDocument.onClose}
        />
      ) : null}

      {csvImport.request !== null ? (
        <CsvImportModal
          fileName={csvImport.request.fileName}
          csvText={csvImport.request.text}
          options={csvImport.options}
          onOptionsChange={csvImport.onOptions}
          onImport={csvImport.onImport}
          config={editorConfig}
          dark={dark}
          onClose={csvImport.onClose}
        />
      ) : null}

      {csvExport.request !== null ? (
        <CsvExportModal
          fileName={csvExport.request.fileName}
          jsonText={csvExport.request.jsonText}
          options={csvExport.options}
          onOptionsChange={csvExport.onOptions}
          onSave={csvExport.onExport}
          onNotify={csvExport.onNotify}
          onClose={csvExport.onClose}
        />
      ) : null}
    </>
  );
}
