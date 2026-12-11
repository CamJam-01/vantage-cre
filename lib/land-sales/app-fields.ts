import { costarColumnNames, costarHeaders } from './costar-fields';
import { costarColumnType, type CostarColumnType } from './costar-column-types';
import type { SalesPathId } from './sales-path';

export const COMMENTS_COLUMN = 'Transaction Notes';
export const VERIFIED_BY_COLUMN = '_verified_by';

const PROVIDER_FIELD_LABELS = new Map([
  [COMMENTS_COLUMN, 'Comments'],
  ['Buyer (True) Company', 'Grantee'],
  ['Seller (True) Company', 'Grantor'],
]);

type AppField = {
  label: string;
  storageType: 'text' | 'numeric' | 'integer' | 'date';
  format?: 'currency' | 'percent';
  pathId?: SalesPathId;
};

/** Optional appraisal annotations outside the shared CoStar CSV catalog. */
const APP_FIELDS: Readonly<Record<string, AppField>> = {
  [VERIFIED_BY_COLUMN]: { label: 'Verified By', storageType: 'text' },
  _unit_types: { label: 'Unit Types', storageType: 'text' },
  _land_to_building_ratio: { label: 'Land-to-Building Ratio', storageType: 'numeric' },
  _post_sale_adjustment: { label: 'Post Sale Adjustment', storageType: 'numeric', format: 'currency' },
  _adjusted_sale_price: { label: 'Adjusted Sale Price', storageType: 'numeric', format: 'currency' },
  _property_rights: { label: 'Property Rights', storageType: 'text' },
  _average_size_sf_studio_units: { label: 'Average Size (SF) Studio Units', storageType: 'numeric' },
  _average_size_sf_1_bedroom_units: { label: 'Average Size (SF) 1 Bedroom Units', storageType: 'numeric' },
  _average_size_sf_2_bedroom_units: { label: 'Average Size (SF) 2 Bedroom Units', storageType: 'numeric' },
  _average_size_sf_3_bedroom_units: { label: 'Average Size (SF) 3 Bedroom Units', storageType: 'numeric' },
  _asking_price_per_month_studio_units: { label: 'Asking Price Per Month Studio Units', storageType: 'numeric', format: 'currency' },
  _asking_price_per_month_1_bedroom_units: { label: 'Asking Price Per Month 1 Bedroom Units', storageType: 'numeric', format: 'currency' },
  _asking_price_per_month_2_bedroom_units: { label: 'Asking Price Per Month 2 Bedroom Units', storageType: 'numeric', format: 'currency' },
  _asking_price_per_month_3_bedroom_units: { label: 'Asking Price Per Month 3 Bedroom Units', storageType: 'numeric', format: 'currency' },
  _number_of_buildings: { label: 'Number of Buildings', storageType: 'integer' },
  _net_building_area_sf: { label: 'Net Building Area (SF)', storageType: 'numeric' },
  _verification_date: { label: 'Verification Date', storageType: 'date' },
  _conditioned_area_pct: { label: 'Conditioned Area (%)', storageType: 'numeric', format: 'percent' },
  _net_land_area_ac: { label: 'Net Land Area (Ac)', storageType: 'numeric' },
  _topography: { label: 'Topography', storageType: 'text' },
  _access: { label: 'Access', storageType: 'text' },
  _visibility: { label: 'Visibility', storageType: 'text' },
  _available_utilities: { label: 'Available Utilities', storageType: 'text' },
  _reason_for_adjustment: { label: 'Reason For Adjustment', storageType: 'text' },
  _listing_date: { label: 'Listing Date', storageType: 'date' },
  _contract_date: { label: 'Contract Date', storageType: 'date' },
  _financing: { label: 'Financing', storageType: 'text' },
  _net_rental_area: { label: 'Net Rental Area (NRA)', storageType: 'numeric', pathId: 'improved' },
};

export const APP_ONLY_FIELD_NAMES: readonly string[] = Object.keys(APP_FIELDS);
const OTHER_APP_FIELDS = APP_ONLY_FIELD_NAMES.filter(column => column !== VERIFIED_BY_COLUMN);

export function appOnlyField(column: string): AppField | undefined {
  return Object.hasOwn(APP_FIELDS, column) ? APP_FIELDS[column] : undefined;
}

export function appColumnType(column: string): CostarColumnType {
  const field = appOnlyField(column);
  if (!field) return costarColumnType(column);
  const { storageType } = field;
  return storageType === 'integer' || storageType === 'numeric' ? 'number' : storageType;
}

/** These approved presentation exceptions never change the provider's CSV headers. */
export function fieldLabel(column: string): string {
  return PROVIDER_FIELD_LABELS.get(column) ?? appOnlyField(column)?.label ?? column;
}

/** Keep Verified By beside Comments and let saved arrangements place new fields. */
export function appFieldNames(pathId: SalesPathId = 'land'): string[] {
  const providerFields = costarColumnNames(costarHeaders(pathId));
  const annotations = OTHER_APP_FIELDS.filter(column => !APP_FIELDS[column].pathId || APP_FIELDS[column].pathId === pathId);
  return [...withDefaultVerifiedByOrder(providerFields), ...annotations];
}

/** Seed existing arrangements once; an explicit Admin placement always wins. */
export function withDefaultVerifiedByOrder(order: readonly string[]): string[] {
  if (order.includes(VERIFIED_BY_COLUMN)) return [...order];
  return order.flatMap(column =>
    column === COMMENTS_COLUMN ? [column, VERIFIED_BY_COLUMN] : [column],
  );
}
