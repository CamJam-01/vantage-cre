import { APP_ONLY_FIELD_NAMES, appColumnType, appFieldNames, appOnlyField } from './app-fields';
import type { SalesPathId } from './sales-path';
import {
  costarColumnNames,
  RECORD_IMAGE_CAPTION_COLUMN,
  RECORD_IMAGE_COLUMN,
  RECORD_IMAGES_COLUMN,
  SALE_DATE_RAW_COLUMN,
} from './costar-fields';
import { parseFlexibleDate } from './dates';
import {
  parseRecordImageCaptionUpdates,
  type RecordImageEntry,
} from './record-image';

/** Records keep exact provider keys plus approved app fields in `columns`;
 * identity, raw import dates, and images retain their separate system stores. */
export type LandSaleInput = {
  columns: Record<string, unknown>;
  saleDateRaw?: string;
  recordImages?: RecordImageEntry[];
  /** Caption edits submitted with Save; applied onto existing paths in merge. */
  recordImageCaptionUpdates?: Array<{ path: string; caption: string }>;
};

export type LandSale = LandSaleInput & {
  id: string;
};

export function emptyLandSale(): LandSale {
  return {
    id: '',
    columns: {},
    saleDateRaw: undefined,
    recordImages: [],
  };
}

function asIsoDate(value: unknown): string | null {
  if (value == null || value === '') return null;
  const text = String(value).trim();
  if (!text) return null;
  if (/^\d{4}-\d{2}-\d{2}/.test(text)) return text.slice(0, 10);
  return parseFlexibleDate(text);
}

/** Per-column coercion driven by the field's type. An unparseable
 * value becomes null rather than an error, so ingest captures the row. */
export function coerceColumnValue(header: string, value: unknown): unknown {
  if (value == null) return null;
  if (typeof value === 'string' && value.trim() === '') return null;

  const kind = appColumnType(header);
  const appField = appOnlyField(header);
  switch (kind) {
    case 'text':
      return String(value).trim() || null;
    case 'number': {
      let text = String(value).replace(/[$,\s]/g, '');
      if (appField?.format === 'percent') text = text.replace(/%$/, '');
      const n = typeof value === 'number' ? value : Number(text);
      if (!Number.isFinite(n) || (appField && !text)) return null;
      if (appField?.storageType === 'integer' && (!Number.isInteger(n) || n < 0 || n > 2_147_483_647)) return null;
      if (appField?.format === 'percent' && (n < 0 || n > 100)) return null;
      return n;
    }
    case 'date':
      return appField ? parseFlexibleDate(String(value)) : asIsoDate(value);
    case 'boolean': {
      if (typeof value === 'boolean') return value;
      const s = String(value).trim().toLowerCase();
      if (/^(true|yes)$/.test(s)) return true;
      if (/^(false|no)$/.test(s)) return false;
      return null;
    }
    default: {
      const _exhaustive: never = kind;
      return _exhaustive;
    }
  }
}

/** Coerce a header-keyed bag of raw cells. Unrecognized Sale Date text is
 * preserved on `saleDateRaw` and warned; every other unparseable value is
 * dropped as null. The row itself is never rejected. */
export function coerceLandSaleInput(
  raw: Record<string, unknown>,
  rowNumber?: number,
  headers: readonly string[] = costarColumnNames(),
): { input: LandSaleInput; warnings: string[] } {
  const columns: Record<string, unknown> = {};
  const warnings: string[] = [];
  let saleDateRaw: string | undefined;

  for (const header of headers) {
    const value = raw[header];
    if (header === 'Sale Date') {
      const text = value == null ? '' : String(value).trim();
      const parsed = coerceColumnValue(header, value);
      if (text && parsed == null) {
        saleDateRaw = text;
        columns[header] = null;
        const where = rowNumber != null ? `Row ${rowNumber}, ` : '';
        warnings.push(
          `${where}Sale Date: "${text}" wasn't recognized as a date — imported without a Sale Date and flagged for review.`,
        );
      } else {
        columns[header] = parsed;
      }
      continue;
    }
    columns[header] = coerceColumnValue(header, value);
  }

  return { input: { columns, saleDateRaw }, warnings };
}

export function columnsFromFormData(formData: FormData, hidden: ReadonlySet<string>, pathId: SalesPathId = 'land'): LandSaleInput {
  const raw: Record<string, unknown> = {};
  for (const header of appFieldNames(pathId)) {
    if (hidden.has(header)) continue;
    const value = formData.get(header);
    if (typeof value === 'string') raw[header] = value;
  }
  const { input } = coerceLandSaleInput(raw);
  for (const header of APP_ONLY_FIELD_NAMES) {
    if (Object.hasOwn(raw, header)) input.columns[header] = coerceColumnValue(header, raw[header]);
  }
  // coerce fills every catalog column; drop hidden keys so they are absent,
  // not null — merge/create must not treat them as submitted values.
  for (const header of hidden) {
    delete input.columns[header];
  }
  return {
    ...input,
    recordImageCaptionUpdates: parseRecordImageCaptionUpdates(formData),
  };
}

/** The original text of a `Sale Date` that ingest could not parse, or undefined
 * when the typed column holds a date. Every surface that shows a Sale Date must
 * flag this rather than render an empty value — the raw text is the only record
 * of what the source file said. */
export function flaggedSaleDateRaw(record: LandSale): string | undefined {
  const typed = record.columns['Sale Date'];
  if (typed != null && typed !== '') return undefined;
  return record.saleDateRaw || undefined;
}

export function columnInputValue(record: LandSale, header: string): string {
  if (header === 'Sale Date') {
    const typed = record.columns['Sale Date'];
    if (typed != null && typed !== '') return toInputString(typed);
    return record.saleDateRaw ?? '';
  }
  return toInputString(record.columns[header]);
}

export function toInputString(value: unknown): string {
  if (value == null) return '';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  const text = String(value);
  if (/^\d{4}-\d{2}-\d{2}/.test(text)) return text.slice(0, 10);
  return text;
}

export function fieldInputId(header: string): string {
  return `field-${header.replaceAll(/[^a-zA-Z0-9]+/g, '-')}`;
}

export function isSystemColumn(name: string): boolean {
  return (
    name === 'id'
    || name === SALE_DATE_RAW_COLUMN
    || name === RECORD_IMAGES_COLUMN
    || name === RECORD_IMAGE_COLUMN
    || name === RECORD_IMAGE_CAPTION_COLUMN
  );
}
