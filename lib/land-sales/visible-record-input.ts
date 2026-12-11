import { appFieldNames } from './app-fields';
import type { HiddenFieldIds } from './field-visibility';
import { applyRecordImageCaptionUpdates } from './record-image';
import type { LandSale, LandSaleInput } from './schema';
import type { SalesPathId } from './sales-path';

export function mergeVisibleUpdate(
  existing: LandSale,
  submitted: LandSaleInput,
  hidden: HiddenFieldIds,
  pathId: SalesPathId = 'land',
): LandSaleInput {
  const columns: Record<string, unknown> = { ...existing.columns };
  for (const header of appFieldNames(pathId)) {
    if (hidden.has(header)) continue;
    if (Object.prototype.hasOwnProperty.call(submitted.columns, header)) {
      columns[header] = submitted.columns[header];
    }
  }
  return {
    columns,
    saleDateRaw: hidden.has('Sale Date') ? existing.saleDateRaw : submitted.saleDateRaw,
    // Captions ride the catalog Save; paths stay on their own actions.
    recordImages: applyRecordImageCaptionUpdates(
      existing.recordImages ?? [],
      submitted.recordImageCaptionUpdates ?? [],
    ),
  };
}

export function sanitizeVisibleCreate(
  submitted: LandSaleInput,
  hidden: HiddenFieldIds,
  pathId: SalesPathId = 'land',
): LandSaleInput {
  const columns: Record<string, unknown> = {};
  for (const header of appFieldNames(pathId)) {
    if (hidden.has(header)) continue;
    columns[header] = submitted.columns[header] ?? null;
  }
  return {
    columns,
    saleDateRaw: hidden.has('Sale Date') ? undefined : submitted.saleDateRaw,
    recordImages: [],
  };
}
