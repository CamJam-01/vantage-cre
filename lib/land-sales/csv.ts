import type { SalesPathId } from './sales-path';
import { costarHeaderRow, costarHeaders, SALE_DATE_RAW_COLUMN } from './costar-fields';
import { costarTextValues, landSaleToRow } from './db';
import { coerceLandSaleInput, type LandSale, type LandSaleInput } from './schema';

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
    const columns = landSaleToRow(row);
    return headers.map(name => {
      if (name === 'Sale Date') return csvCell(saleDateExport(row));
      return csvCell(exportCellValue(columns[name]));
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
 * early: parseCsv would otherwise read the whole header line as one column,
 * and every row would then fail validation on nearly every field at once. */
export function looksLikeWrongDelimiter(headers: string[]): boolean {
  return headers.length === 1 && /[;\t]/.test(headers[0]);
}

/** Each template binds the legacy header to Clear Height at that path's
 * canonical position, which is also the position row validation reads. */
export function csvHeaderError(headers: string[], pathId: SalesPathId = 'land'): string | undefined {
  const expected = costarHeaders(pathId);
  if (headers.length === expected.length && headers.every((header, index) => {
    const actual = header.trim().toLowerCase();
    const canonical = expected[index].toLowerCase();
    return actual === canonical || (canonical === 'clear height' && actual === 'ceiling height');
  })) return undefined;

  return `CSV headers must match the import template (${expected.length} columns). The Clear Height column also accepts “Ceiling Height”.`;
}

export type ImportRowResult =
  | { row: number; ok: true; data: LandSaleInput; columns: Record<string, string | null>; warnings?: string[] }
  | { row: number; ok: false; errors: string[] };

/** Merge coerced typed values onto the CSV text columns for a land_sales insert.
 * `_sale_date_raw` is written only when Sale Date was unrecognized. */
export function importLandSaleRow(row: Extract<ImportRowResult, { ok: true }>): Record<string, unknown> {
  return {
    ...row.columns,
    ...row.data.columns,
    [SALE_DATE_RAW_COLUMN]: row.data.saleDateRaw ?? null,
  };
}

/** Validates template-ordered CoStar data rows. Unparseable cells become null
 * with a warning (Sale Date keeps its original text); the row is never rejected
 * for a value the type cannot understand. */
export function validateDataRows(rows: string[][], pathId: SalesPathId = 'land'): ImportRowResult[] {
  const headers = costarHeaders(pathId);
  return rows.map((values, index) => {
    const rowNumber = index + 2;
    const textColumns = costarTextValues(values, headers);
    const { input, warnings } = coerceLandSaleInput(textColumns, rowNumber);
    const seen = new Map<string, string>();
    const warned = new Set<string>();
    headers.forEach((header, position) => {
      const value = (values[position] ?? '').trim();
      if (seen.has(header) && seen.get(header) !== value && !warned.has(header)) {
        warnings.push(`Row ${rowNumber}, ${header}: duplicate CSV columns differ — the last value is kept.`);
        warned.add(header);
      }
      seen.set(header, value);
    });
    return {
      row: rowNumber,
      ok: true as const,
      data: input,
      columns: textColumns,
      warnings: warnings.length ? warnings : undefined,
    };
  });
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

export function recordKey(columns: Record<string, unknown>): string {
  return RECORD_KEY_COLUMNS.map(name => keyPart(columns[name])).join('|');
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
    if (existingKeys.has(recordKey(row.columns))) duplicates.push(row.label);
    else fresh.push(row.columns);
  }
  return { fresh, duplicates };
}
