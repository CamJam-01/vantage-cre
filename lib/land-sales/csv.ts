import type { SalesPathId } from './sales-path';
import { costarHeaderRow, costarHeaders, SALE_DATE_RAW_COLUMN } from './costar-fields';
import { coerceLandSaleInput, type LandSale } from './schema';

export type ImportOutcome = {
  headerError?: string;
  rowErrors?: string[];
  warnings?: string[];
  duplicates?: string[];
  inserted?: number;
  awaitingConfirmation?: boolean;
  freshCount?: number;
};

export function csvCell(value: string | number | null | undefined): string {
  const text = String(value ?? '');
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function exportCellValue(value: unknown): string {
  if (value == null) return '';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  const text = String(value);
  if (/^\d{4}-\d{2}-\d{2}/.test(text)) return text.slice(0, 10);
  return text;
}

function saleDateExport(record: LandSale): string {
  const typed = record.columns['Sale Date'];
  if (typed != null && typed !== '') return exportCellValue(typed);
  return record.saleDateRaw ?? '';
}

/** Always emits the selected path's exact CoStar sequence, including duplicate
 * positions; display configuration cannot change the file. */
export function makeCsv(rows: LandSale[], pathId: SalesPathId = 'land'): string {
  const headers = costarHeaders(pathId);
  const body = rows.map(row => {
    return headers.map(name => {
      if (name === 'Sale Date') return csvCell(saleDateExport(row));
      return csvCell(exportCellValue(row.columns[name]));
    }).join(',');
  });
  return [costarHeaderRow(pathId), ...body].join('\r\n');
}

export function downloadCsv(filename: string, content: string) {
  const blob = new Blob([content], { type: 'text/csv' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/** Import template: header row plus one blank data row so an unmodified
 * template uploads as a single empty record. */
export function makeCsvTemplate(pathId: SalesPathId = 'land'): string {
  return [costarHeaderRow(pathId), costarHeaders(pathId).map(() => '').join(',')].join('\r\n');
}

/** RFC4180-ish CSV tokenizer: handles quoted fields with embedded commas,
 * newlines, and escaped ("") quotes. Shared by client-side pre-validation
 * and the server action's re-validation of the same file. */
export function parseCsv(text: string): string[][] {
  // Strip a leading UTF-8 BOM — common on CSVs exported from Excel — so it
  // doesn't get glued onto the first header's name and break matching.
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  let i = 0;
  while (i < text.length) {
    const char = text[i];
    if (quoted) {
      if (char === '"') {
        if (text[i + 1] === '"') { cell += '"'; i += 2; continue; }
        quoted = false; i += 1; continue;
      }
      cell += char; i += 1; continue;
    }
    if (char === '"') { quoted = true; i += 1; continue; }
    if (char === ',') { row.push(cell); cell = ''; i += 1; continue; }
    if (char === '\r') { i += 1; continue; }
    if (char === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; i += 1; continue; }
    cell += char; i += 1;
  }
  if (cell.length > 0 || row.length > 0) { row.push(cell); rows.push(row); }
  return rows.filter(r => !(r.length === 1 && r[0].trim() === ''));
}

/** Catches the classic "exported with semicolons/tabs instead of commas" case
 * early, before the whole header line is reported as one unrecognized column. */
function looksLikeWrongDelimiter(headers: string[]): boolean {
  return headers.length === 1 && /[;\t]/.test(headers[0]);
}

type CsvImport =
  | { ok: false; error: string }
  | { ok: true; rows: Record<string, unknown>[]; warnings: string[]; skippedHeaders: string[] };

/** The preview and server share the same provider allowlist and column mapping.
 * A header's position selects its source cell, even when other headers are skipped. */
export function prepareCsvImport(text: string, pathId: SalesPathId): CsvImport {
  const [headers, ...data] = parseCsv(text);
  if (!headers) return { ok: false, error: 'The CSV is empty. Download the CSV template for valid headers.' };
  if (looksLikeWrongDelimiter(headers)) {
    return { ok: false, error: 'This file appears to use semicolons or tabs instead of commas. Re-export it as a comma-separated CSV and try again.' };
  }

  const catalog = new Map(costarHeaders(pathId).map(header => [header.toLowerCase(), header]));
  const skipped = new Map<string | number, string>();
  const positions: Array<{ column: string; index: number }> = [];
  headers.forEach((header, index) => {
    const label = header.trim();
    const normalized = label.toLowerCase();
    const column = catalog.get(normalized === 'ceiling height' ? 'clear height' : normalized);
    if (column) positions.push({ column, index });
    else {
      const key = label ? normalized : index;
      if (!skipped.has(key)) skipped.set(key, label);
    }
  });

  const skippedLabels = [...skipped].map(([key, label]) =>
    typeof key === 'number' ? `column ${key + 1} (blank header)` : `“${label}”`,
  );
  if (!positions.length) {
    return { ok: false, error: `No CSV headers match the CoStar catalog. Unrecognized headers: ${skippedLabels.join(', ')}.` };
  }
  if (!data.length) return { ok: false, error: 'The CSV contains a header row but no data rows.' };

  const warnings = skippedLabels.length ? [`Skipped CSV headers: ${skippedLabels.join(', ')}.`] : [];
  const columns = [...new Set(positions.map(position => position.column))];
  const rows = data.map((values, index) => {
    const rowNumber = index + 2;
    const raw: Record<string, string> = {};
    const warned = new Set<string>();
    for (const { column, index } of positions) {
      const value = (values[index] ?? '').trim();
      if (Object.hasOwn(raw, column) && raw[column] !== value && !warned.has(column)) {
        warnings.push(`Row ${rowNumber}, ${column}: duplicate CSV columns differ — the last value is kept.`);
        warned.add(column);
      }
      raw[column] = value;
    }
    const { input, warnings: rowWarnings } = coerceLandSaleInput(raw, rowNumber, columns);
    warnings.push(...rowWarnings);
    return {
      ...input.columns,
      [SALE_DATE_RAW_COLUMN]: input.saleDateRaw ?? null,
    };
  });
  return { ok: true, rows, warnings, skippedHeaders: [...skipped.values()].filter(Boolean) };
}

function keyPart(value: unknown): string {
  if (value == null) return '';
  const text = String(value).trim().toLowerCase();
  if (/^\d{4}-\d{2}-\d{2}/.test(text)) return text.slice(0, 10);
  return text;
}

/** Dedupe fingerprint — Parcel Number 1 (Min), Sale Date, Property Address.
 * Likely duplicates are reported, never silently skipped or merged. */
export const RECORD_KEY_COLUMNS = [
  'Parcel Number 1 (Min)',
  'Sale Date',
  'Property Address',
] as const;

/** An empty fingerprint gives no evidence that two records are duplicates. */
export function recordKey(columns: Record<string, unknown>): string {
  const parts = RECORD_KEY_COLUMNS.map(name => keyPart(columns[name]));
  return parts.some(Boolean) ? parts.join('|') : '';
}

export function duplicateLabel(columns: Record<string, unknown>): string {
  return keyPart(columns['Parcel Number 1 (Min)'])
    || keyPart(columns['Property Address'])
    || 'record';
}

export function splitFreshAndDuplicates(
  rows: Array<{ columns: Record<string, unknown>; label: string }>,
  existingKeys: Set<string>,
): { fresh: Record<string, unknown>[]; duplicates: string[] } {
  const duplicates: string[] = [];
  const fresh: Record<string, unknown>[] = [];
  for (const row of rows) {
    const key = recordKey(row.columns);
    if (key && existingKeys.has(key)) duplicates.push(row.label);
    else fresh.push(row.columns);
  }
  return { fresh, duplicates };
}
