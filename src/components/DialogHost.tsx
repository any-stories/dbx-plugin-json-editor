/**
 * 弹框宿主: Configuration / Transform / Document properties / JSON Schema / CSV Import / CSV Export / Nice day
 *
 * 从 App 抽出编排与条件渲染; 主控只负责状态与动作, 弹框之间的联动 (properties -> schema) 也留在宿主内.
 */

import type { ReactElement } from 'react';
import { getParser } from '../core/parser';
import { DEFAULT_QUERY_LANGUAGE_ID, QUERY_LANGUAGES } from '../core/queryLanguages';
import { NONE_SCHEMA, type SchemaConfig } from '../core/schema';
import type { JsonDocument } from '../core/document';
import type { PaneKey } from '../core/workspace';
import type { EditorConfig } from '../core/editorConfig';
import type { CsvExportOptions, CsvImportOptions } from '../core/csv';
import type { Translator } from '../i18n';
import { ConfigurationModal } from './ConfigurationModal';
import { TransformModal } from './TransformModal';
import { DocumentPropertiesModal } from './DocumentPropertiesModal';
import { JsonSchemaModal } from './JsonSchemaModal';
import { CsvExportModal, CsvImportModal } from './CsvModal';
import { ConfirmModal } from './ConfirmModal';
import { NiceDayCard } from './NiceDayCard';

interface TransformRequest {
  from: PaneKey;
  to: PaneKey;
  json: unknown;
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
  niceDay: {
    open: boolean;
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
  niceDay,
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
          parser={getParser(editorConfig.parserId, JSON.stringify(transformRequest.json).length)}
          onApply={(transformed) => {
            const text = JSON.stringify(transformed, null, 2) ?? '';
            transform.onApply(transformRequest.to, text);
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

      {niceDay.open ? <NiceDayCard onClose={niceDay.onClose} /> : null}
    </>
  );
}
