import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { APP_ONLY_FIELD_NAMES, appFieldNames, appOnlyField, COMMENTS_COLUMN, VERIFIED_BY_COLUMN } from './app-fields.ts';
import { resultColumns } from './result-columns.ts';
import { fieldDisplayRows, orderColumns } from './field-visibility.ts';
import { emptyDraftFilter } from './field-filters.ts';
import { columnsFromFormData } from './schema.ts';
import { landSaleFromRow, landSaleToRow } from './db.ts';
import { mergeVisibleUpdate, sanitizeVisibleCreate } from './visible-record-input.ts';
import { csvHeaderError, importLandSaleRow, makeCsv, makeCsvTemplate, parseCsv, validateDataRows } from './csv.ts';
import { costarHeaderRow } from './costar-fields.ts';
import { mergeTagCatalog, mergeValuesFromColumns } from './merge-tags.ts';
import { replaceMergeTags } from './docx-xml.ts';
import { decodeFilters, encodeFilters } from './search-params.ts';
import { decodeSort } from './results-sort.ts';

describe('approved app fields', () => {
  for (const pathId of ['land', 'improved'] as const) {
    it(`${pathId}: defaults Verified By after Comments without duplicating saved placements`, () => {
      const columns = resultColumns({ pathId });
      const names = appFieldNames(pathId);
      assert.equal(names[names.indexOf(COMMENTS_COLUMN) + 1], VERIFIED_BY_COLUMN);
      const saved = ['Sale Date', COMMENTS_COLUMN, 'Property Name'];
      assert.deepEqual(orderColumns(columns, saved).slice(0, 4).map(c => c.key),
        ['Sale Date', COMMENTS_COLUMN, VERIFIED_BY_COLUMN, 'Property Name']);
      assert.deepEqual(fieldDisplayRows(columns, saved).slice(0, 4).map(row => row.id),
        ['Sale Date', COMMENTS_COLUMN, VERIFIED_BY_COLUMN, 'Property Name']);
      const explicit = [VERIFIED_BY_COLUMN, 'Property Name', COMMENTS_COLUMN];
      assert.deepEqual(orderColumns(columns, explicit).slice(0, 3).map(c => c.key), explicit);
      assert.equal(fieldDisplayRows(columns, explicit).filter(row => row.id === VERIFIED_BY_COLUMN).length, 1);
    });

    it(`${pathId}: round-trips Comments in the exact CSV contract and excludes app-only fields`, () => {
      const annotations = Object.fromEntries(APP_ONLY_FIELD_NAMES.map(key => [key, 'app-only sentinel']));
      const record = landSaleFromRow({ id: 'record', [COMMENTS_COLUMN]: 'Verified, with owner', ...annotations });
      assert.ok(record);
      const csv = makeCsv([record], pathId);
      const [headers, row] = parseCsv(csv);
      assert.equal(headers.join(','), costarHeaderRow(pathId));
      assert.equal(headers.includes('Comments'), false);
      assert.equal(parseCsv(makeCsvTemplate(pathId))[0].join(','), costarHeaderRow(pathId));
      assert.equal(csv.includes('app-only sentinel'), false);
      assert.equal(csvHeaderError(headers, pathId), undefined);
      const [imported] = validateDataRows([row], pathId);
      assert.ok(imported.ok);
      assert.equal(imported.data.columns[COMMENTS_COLUMN], record.columns[COMMENTS_COLUMN]);
      const payload = importLandSaleRow(imported);
      for (const key of APP_ONLY_FIELD_NAMES) {
        assert.equal(Object.hasOwn(payload, key), false, key);
      }
      assert.equal(makeCsv([{ id: 'reimported', ...imported.data }], pathId), csv);
    });
  }

  it('adds exactly 25 nullable fields with matching types to both sales tables', () => {
    const sql = readFileSync(new URL('../../supabase/migrations/20261204151501_add_sales_app_fields.sql', import.meta.url), 'utf8');
    assert.match(sql, /array\['land_sales', 'improved_sales'\]/);
    const columns = [...sql.matchAll(/add column if not exists (\w+) (\w+)[ \t]*,?\s*$/gm)]
      .map(([, name, type]) => [name, type]);
    const manualFields = APP_ONLY_FIELD_NAMES.filter(key => key !== VERIFIED_BY_COLUMN);
    assert.equal(manualFields.length, 25);
    assert.deepEqual(columns, manualFields.map(name => [name, appOnlyField(name)?.storageType]));
  });

  it('stores, displays, and clears typed manual fields while preserving omitted and hidden values', () => {
    const form = new FormData();
    form.set('_unit_types', '  Studio, 1 Bedroom ');
    form.set('_post_sale_adjustment', '-$12,500.75');
    form.set('_conditioned_area_pct', '62.5%');
    form.set('_number_of_buildings', '3');
    form.set('_verification_date', '12/04/2026');
    form.set('_listing_date', '2026-02-31');
    form.set('_topography', 'Flat');
    const hidden = new Set(['_topography']);
    const submitted = columnsFromFormData(form, hidden);
    const newRecord = landSaleToRow(sanitizeVisibleCreate(submitted, hidden));
    assert.equal(newRecord._unit_types, 'Studio, 1 Bedroom');
    assert.equal(newRecord._post_sale_adjustment, -12500.75);
    assert.equal(newRecord._conditioned_area_pct, 62.5);
    assert.equal(newRecord._number_of_buildings, 3);
    assert.equal(newRecord._verification_date, '2026-12-04');
    assert.equal(newRecord._listing_date, null);
    assert.equal(Object.hasOwn(newRecord, '_topography'), false);

    const existing = landSaleFromRow({ id: 'record', ...newRecord, _topography: 'Sloping', _access: 'Public road' });
    assert.ok(existing);
    form.set('_post_sale_adjustment', '');
    const updated = landSaleToRow(mergeVisibleUpdate(existing, columnsFromFormData(form, hidden), hidden));
    assert.equal(updated._post_sale_adjustment, null);
    assert.equal(updated._topography, 'Sloping');
    assert.equal(updated._access, 'Public road');
    const tags = mergeValuesFromColumns(existing.columns);
    assert.equal(tags.post_sale_adjustment, '-$12,500.75');
    assert.equal(tags.conditioned_area, '62.5%');
    assert.equal(tags.verification_date, '12/04/2026');
  });

  it('keeps the manual fields sortable and filters dates and amounts by type', () => {
    assert.equal(emptyDraftFilter('_adjusted_sale_price').kind, 'number');
    assert.equal(emptyDraftFilter('_contract_date').kind, 'date');
    const params = new URLSearchParams([
      ['ff', '_adjusted_sale_price|number|1000000:'],
      ['ff', '_contract_date|date|2026-01-01:2026-12-31'],
    ]);
    const filters = decodeFilters(params);
    assert.deepEqual(filters.fieldFilters, [
      { column: '_adjusted_sale_price', kind: 'number', min: 1000000 },
      { column: '_contract_date', kind: 'date', from: '2026-01-01', to: '2026-12-31' },
    ]);
    assert.deepEqual(decodeFilters(encodeFilters(filters)), filters);
    assert.deepEqual(decodeSort('_adjusted_sale_price', 'asc'), { column: '_adjusted_sale_price', dir: 'asc' });
  });

  it('persists custom text, permits clearing, and protects hidden values from crafted submissions', () => {
    const existing = landSaleFromRow({ id: 'record', [VERIFIED_BY_COLUMN]: 'Previous username' });
    assert.ok(existing);
    const form = new FormData();
    form.set(VERIFIED_BY_COLUMN, '  Outside appraiser  ');
    const submitted = columnsFromFormData(form, new Set());
    const update = mergeVisibleUpdate(existing, submitted, new Set());
    assert.equal(landSaleToRow(update)[VERIFIED_BY_COLUMN], 'Outside appraiser');
    assert.equal(landSaleToRow(sanitizeVisibleCreate(submitted, new Set()))[VERIFIED_BY_COLUMN], 'Outside appraiser');
    const hidden = new Set([VERIFIED_BY_COLUMN]);
    assert.equal(mergeVisibleUpdate(existing, submitted, hidden).columns[VERIFIED_BY_COLUMN], 'Previous username');
    assert.equal(Object.hasOwn(columnsFromFormData(form, hidden).columns, VERIFIED_BY_COLUMN), false);
    assert.equal(landSaleToRow(sanitizeVisibleCreate(submitted, hidden))[VERIFIED_BY_COLUMN], undefined);
    form.set(VERIFIED_BY_COLUMN, '');
    assert.equal(landSaleToRow(mergeVisibleUpdate(existing, columnsFromFormData(form, new Set()), new Set()))[VERIFIED_BY_COLUMN], null);
  });

  it('merges both new tags, including fragmented Word runs, without the retired tag alias', () => {
    const values = mergeValuesFromColumns({ [COMMENTS_COLUMN]: 'Owner & broker', [VERIFIED_BY_COLUMN]: 'Former username' });
    assert.equal(values.comments, 'Owner & broker');
    assert.equal(values.verified_by, 'Former username');
    assert.equal(Object.hasOwn(values, 'transaction_notes'), false);
    const catalog = mergeTagCatalog();
    assert.ok(catalog.some(tag => tag.header === 'Comments' && tag.name === 'comments'));
    assert.ok(catalog.some(tag => tag.header === 'Verified By' && tag.name === 'verified_by'));
    assert.equal(catalog.some(tag => tag.name === 'transaction_notes'), false);
    const xml = '<w:p><w:r><w:t>{{ com</w:t></w:r><w:r><w:t>ments }}</w:t></w:r><w:r><w:t> / {{ verified_</w:t></w:r><w:r><w:t>by }}</w:t></w:r></w:p>';
    const merged = replaceMergeTags(xml, values);
    assert.equal(merged.replace(/<[^>]+>/g, ''), 'Owner &amp; broker / Former username');
  });

  it('preserves Verified By filters in shareable URLs and permits sorting', () => {
    const filters = decodeFilters(new URLSearchParams(`ff=${encodeURIComponent(`${VERIFIED_BY_COLUMN}|text|Custom name`)}`));
    assert.deepEqual(filters.fieldFilters, [{ column: VERIFIED_BY_COLUMN, kind: 'text', contains: 'Custom name' }]);
    assert.deepEqual(decodeFilters(encodeFilters(filters)), filters);
    assert.deepEqual(decodeSort(VERIFIED_BY_COLUMN, 'desc'), { column: VERIFIED_BY_COLUMN, dir: 'desc' });
  });
});
