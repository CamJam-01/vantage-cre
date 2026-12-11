import { appFieldNames, appOnlyField } from './app-fields';
import {
  RECORD_IMAGES_COLUMN,
  SALE_DATE_RAW_COLUMN,
} from './costar-fields';
import { readRecordImagesFromRow } from './record-image';
import type { LandSale, LandSaleInput } from './schema';
import type { SalesPathId } from './sales-path';

function asString(value: unknown): string {
  if (value == null) return '';
  return String(value).trim();
}

/** Map a land_sales row onto the app record. Fail closed when the uuid `id` is
 * missing — Comp ID is not unique and must never stand in for row identity. */
export function landSaleFromRow(row: Record<string, unknown>, pathId: SalesPathId = 'land'): LandSale | null {
  const id = asString(row.id);
  if (!id) return null;

  const columns: Record<string, unknown> = {};
  for (const name of appFieldNames(pathId)) {
    columns[name] = row[name] ?? null;
  }
  const raw = row[SALE_DATE_RAW_COLUMN];
  return {
    id,
    columns,
    saleDateRaw: typeof raw === 'string' && raw.trim() ? raw.trim() : undefined,
    recordImages: readRecordImagesFromRow(row),
  };
}

/** Results-table projection: keep identity and system stores, drop catalog
 * values the Admin has hidden. Export re-fetches the full row; this must never
 * be the export path. */
export function projectVisibleLandSale(record: LandSale, visible: ReadonlySet<string>): LandSale {
  const columns: Record<string, unknown> = {};
  for (const name of visible) {
    columns[name] = record.columns[name] ?? null;
  }
  return {
    id: record.id,
    columns,
    saleDateRaw: record.saleDateRaw,
    recordImages: record.recordImages,
  };
}

/** Write a record back onto sales columns, including the raw-date store and
 * image captions. Image *paths* are updated by their own Server Actions so a
 * catalog Save cannot clear attached photos. */
export function landSaleToRow(input: LandSaleInput, pathId: SalesPathId = 'land'): Record<string, unknown> {
  const columns: Record<string, unknown> = {};
  for (const name of appFieldNames(pathId)) {
    if (appOnlyField(name) && !Object.hasOwn(input.columns, name)) continue;
    columns[name] = input.columns[name] ?? null;
  }
  columns[SALE_DATE_RAW_COLUMN] = input.saleDateRaw ?? null;
  if (input.recordImages) {
    columns[RECORD_IMAGES_COLUMN] = input.recordImages;
  }
  return columns;
}
