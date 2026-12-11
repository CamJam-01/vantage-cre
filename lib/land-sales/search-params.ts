import { appFieldNames } from './app-fields';
import { decodeFieldFilter, encodeFieldFilter, type FieldFilter } from './field-filters';

export type TimeFilter =
  | { mode: 'last'; duration: number; unit: 'months' | 'years' }
  | { mode: 'range'; from?: string; to?: string };

export type LandSaleFilters = {
  keywords?: string;
  state?: string;
  market?: string;
  county?: string;
  city?: string;
  types: string[];
  proposedUses: string[];
  sfMin?: number;
  sfMax?: number;
  acMin?: number;
  acMax?: number;
  buildingSfMin?: number;
  buildingSfMax?: number;
  time?: TimeFilter;
  fieldFilters?: FieldFilter[];
};

export const emptyFilters: LandSaleFilters = { types: [], proposedUses: [], fieldFilters: [] };

export const RESULTS_KEYWORD_LIMIT = 200;

export function normalizeResultsKeywords(value: string | null | undefined): string | undefined {
  const keywords = value?.replace(/[\s\u0000]+/g, ' ').trim().slice(0, RESULTS_KEYWORD_LIMIT).trim();
  return keywords && /[\p{L}\p{N}]/u.test(keywords) ? keywords : undefined;
}

export function encodeFilters(filters: LandSaleFilters): URLSearchParams {
  const params = new URLSearchParams();
  const keywords = normalizeResultsKeywords(filters.keywords);
  if (keywords) params.set('q', keywords);
  if (filters.state) params.set('state', filters.state);
  if (filters.market) params.set('market', filters.market);
  if (filters.county) params.set('county', filters.county);
  if (filters.city) params.set('city', filters.city);
  for (const t of filters.types) params.append('type', t);
  for (const use of filters.proposedUses) params.append('proposedUse', use);
  if (filters.sfMin != null) params.set('sfMin', String(filters.sfMin));
  if (filters.sfMax != null) params.set('sfMax', String(filters.sfMax));
  if (filters.acMin != null) params.set('acMin', String(filters.acMin));
  if (filters.acMax != null) params.set('acMax', String(filters.acMax));
  if (filters.buildingSfMin != null) params.set('buildingSfMin', String(filters.buildingSfMin));
  if (filters.buildingSfMax != null) params.set('buildingSfMax', String(filters.buildingSfMax));
  if (filters.time?.mode === 'last') {
    params.set('lastDuration', String(filters.time.duration));
    params.set('lastUnit', filters.time.unit);
  } else if (filters.time?.mode === 'range') {
    if (filters.time.from) params.set('dateFrom', filters.time.from);
    if (filters.time.to) params.set('dateTo', filters.time.to);
  }
  for (const filter of filters.fieldFilters ?? []) {
    params.append('ff', encodeFieldFilter(filter));
  }
  return params;
}

type SearchParamsInput = URLSearchParams | Record<string, string | string[] | undefined>;

function toURLSearchParams(input: SearchParamsInput): URLSearchParams {
  if (input instanceof URLSearchParams) return input;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(input)) {
    if (value == null) continue;
    if (Array.isArray(value)) value.forEach(v => params.append(key, v));
    else params.set(key, value);
  }
  return params;
}

export function decodeFilters(input: SearchParamsInput): LandSaleFilters {
  const params = toURLSearchParams(input);

  const types = [...new Set(
    params.getAll('type')
      .map(t => t.trim())
      .filter(Boolean)
  )];
  const proposedUses = [...new Set(
    params.getAll('proposedUse')
      .map(use => use.trim())
      .filter(Boolean)
  )];

  const num = (key: string): number | undefined => {
    const v = params.get(key);
    if (!v) return undefined;
    const n = Number(v);
    return Number.isFinite(n) ? n : undefined;
  };

  let time: TimeFilter | undefined;
  const lastDuration = num('lastDuration');
  const lastUnit = params.get('lastUnit');
  const dateFrom = params.get('dateFrom') ?? undefined;
  const dateTo = params.get('dateTo') ?? undefined;
  if (lastDuration != null && (lastUnit === 'months' || lastUnit === 'years')) {
    time = { mode: 'last', duration: lastDuration, unit: lastUnit };
  } else if (dateFrom || dateTo) {
    time = { mode: 'range', from: dateFrom, to: dateTo };
  }

  const knownColumns = new Set(appFieldNames('improved'));
  const fieldByColumn = new Map<string, FieldFilter>();
  for (const raw of params.getAll('ff')) {
    const filter = decodeFieldFilter(raw, knownColumns);
    if (filter) fieldByColumn.set(filter.column, filter);
  }

  return {
    keywords: normalizeResultsKeywords(params.get('q')),
    state: params.get('state') ?? undefined,
    market: params.get('market') ?? undefined,
    county: params.get('county') ?? undefined,
    city: params.get('city') ?? undefined,
    types,
    proposedUses,
    sfMin: num('sfMin'),
    sfMax: num('sfMax'),
    acMin: num('acMin'),
    acMax: num('acMax'),
    buildingSfMin: num('buildingSfMin'),
    buildingSfMax: num('buildingSfMax'),
    time,
    fieldFilters: [...fieldByColumn.values()],
  };
}

export function hasAnyFilter(filters: LandSaleFilters): boolean {
  return Boolean(
    filters.keywords || filters.state || filters.market || filters.county || filters.city ||
    filters.types.length || filters.proposedUses.length ||
    filters.sfMin != null || filters.sfMax != null ||
    filters.acMin != null || filters.acMax != null || filters.time ||
    filters.buildingSfMin != null || filters.buildingSfMax != null ||
    (filters.fieldFilters ?? []).length
  );
}

export function appliedFilterCount(filters: LandSaleFilters): number {
  return [
    !!filters.state,
    !!filters.market,
    !!filters.county,
    !!filters.city,
    filters.types.length > 0,
    filters.proposedUses.length > 0,
    filters.sfMin != null || filters.sfMax != null || filters.acMin != null || filters.acMax != null,
    filters.buildingSfMin != null || filters.buildingSfMax != null,
    !!filters.time,
  ].filter(Boolean).length + (filters.fieldFilters ?? []).length;
}
