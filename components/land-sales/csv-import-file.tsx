'use client';

import { useId, useRef, useState, type ChangeEvent } from 'react';
import { importLandSales } from '@/app/(app)/land-sales/actions';
import { downloadCsv, makeCsvTemplate, prepareCsvImport, type ImportOutcome } from '@/lib/land-sales/csv';
import type { SalesPath } from '@/lib/land-sales/sales-path';

type Upload =
  | { status: 'reading'; name: string }
  | { status: 'error'; error: string }
  | { status: 'ready'; text: string; count: number; warnings: string[] };

export function useCsvImport(path: SalesPath) {
  const [upload, setUpload] = useState<Upload | null>(null);
  const [outcome, setOutcome] = useState<ImportOutcome | null>(null);
  const [importing, setImporting] = useState(false);
  const inFlight = useRef(false);
  const fileInput = useRef<HTMLInputElement>(null);

  async function chooseFile(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    setOutcome(null);
    setUpload(file ? { status: 'reading', name: file.name } : null);
    if (!file) return;
    try {
      const text = await file.text();
      if (input.files?.[0] !== file) return;
      const result = prepareCsvImport(text, path.id);
      setUpload(result.ok
        ? { status: 'ready', text, count: result.rows.length, warnings: result.warnings }
        : { status: 'error', error: result.error });
    } catch {
      if (input.files?.[0] === file) setUpload({ status: 'error', error: 'The CSV file could not be read.' });
    }
  }

  const ready = upload?.status === 'ready' ? upload : null;

  async function runImport(importNonDuplicates = false) {
    if (!ready || inFlight.current || (outcome && !outcome.awaitingConfirmation)) return null;
    inFlight.current = true;
    setImporting(true);
    try {
      const result = await importLandSales(path.id, ready.text, importNonDuplicates ? { importNonDuplicates: true } : undefined);
      setOutcome(result);
      return result;
    } catch {
      const result = { rowErrors: ['The import could not finish. Check the results before retrying.'] };
      setOutcome(result);
      return result;
    } finally {
      inFlight.current = false;
      setImporting(false);
    }
  }

  function clearFile() {
    const input = fileInput.current;
    if (input) {
      input.value = '';
      input.focus();
    }
    setUpload(null);
    setOutcome(null);
  }

  return { upload, ready, outcome, importing, fileInput, chooseFile, clearFile, runImport };
}

export function CsvImportFile({
  csv, label, disabled = false,
}: {
  csv: ReturnType<typeof useCsvImport>;
  label: string;
  disabled?: boolean;
}) {
  const inputId = useId();
  const { fileInput, chooseFile, upload, ready, outcome, importing } = csv;
  return (
    <div className="field">
      <label htmlFor={inputId}>{label}</label>
      <input ref={fileInput} id={inputId} type="file" accept=".csv,text/csv"
        className="input" disabled={disabled || importing} onChange={chooseFile} />
      <CsvImportFeedback upload={upload} ready={ready} outcome={outcome} />
    </div>
  );
}

export function CsvTemplateButton({ path }: { path: SalesPath }) {
  return (
    <button type="button" className="btn btn-ghost" style={{ paddingInline: 0 }}
      onClick={() => downloadCsv(path.importTemplateFilename, makeCsvTemplate(path.id))}>
      Download CSV template
    </button>
  );
}

function CsvImportFeedback({ upload, ready, outcome }: {
  upload: Upload | null;
  ready: Extract<Upload, { status: 'ready' }> | null;
  outcome: ImportOutcome | null;
}) {
  const warnings = outcome?.warnings ?? ready?.warnings ?? [];
  return (
    <>
      {upload?.status === 'reading' && <p role="status">Reading {upload.name}…</p>}
      {upload?.status === 'error' && <p role="alert" className="record-error">{upload.error}</p>}
      {outcome?.headerError && <p role="alert" className="record-error">{outcome.headerError}</p>}
      {!!outcome?.rowErrors?.length && (
        <ul className="record-error" role="alert">
          {outcome.rowErrors.map((error, index) => <li key={index}>{error}</li>)}
        </ul>
      )}
      {warnings.length > 0 && (
        <ul role="status" style={{ paddingLeft: 'var(--space-5)', color: 'var(--color-warning-700)', overflowWrap: 'anywhere' }}>
          {warnings.map((warning, index) => <li key={index}>{warning}</li>)}
        </ul>
      )}
      {ready && !outcome && <p role="status">{ready.count} record{ready.count === 1 ? '' : 's'} ready to import.</p>}
      {outcome?.awaitingConfirmation && (
        <div role="status">
          <p>Likely duplicates: {outcome.duplicates?.join(', ')}. No records have been imported.</p>
          <p>{outcome.freshCount ? `${outcome.freshCount} new records can be imported.` : 'Every row looks like a duplicate.'}</p>
        </div>
      )}
      {typeof outcome?.inserted === 'number' && (
        <p role="status">Imported {outcome.inserted} record{outcome.inserted === 1 ? '' : 's'}.</p>
      )}
    </>
  );
}
