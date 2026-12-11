import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { COSTAR_HEADER_ROW, COSTAR_HEADERS, costarHeaders, SALE_DATE_RAW_COLUMN } from './costar-fields.ts';
import {
  makeCsv, makeCsvTemplate, prepareCsvImport,
  parseCsv, recordKey, RECORD_KEY_COLUMNS, splitFreshAndDuplicates,
} from './csv.ts';
import type { LandSale } from './schema.ts';
import { landSaleFromRow, projectVisibleLandSale } from './db.ts';

function record(columns: Record<string, unknown>, extras: Partial<LandSale> = {}): LandSale {
  return { id: extras.id ?? '1', columns, saleDateRaw: extras.saleDateRaw };
}

describe('makeCsvTemplate', () => {
  it('includes a blank data row so the template itself can import', () => {
    const rows = makeCsvTemplate().split('\r\n');
    assert.equal(rows[0], COSTAR_HEADER_ROW);
    assert.equal(rows[0], COSTAR_HEADERS.join(','));
    assert.equal(rows[1], COSTAR_HEADERS.map(() => '').join(','));
  });

  it('never lists a system column in the template header', () => {
    assert.equal(COSTAR_HEADERS.includes('id'), false);
    assert.equal(COSTAR_HEADERS.includes(SALE_DATE_RAW_COLUMN), false);
  });
});

describe('prepareCsvImport', () => {
  for (const pathId of ['land', 'improved'] as const) {
    it(`${pathId}: maps reordered headers without shifting values past skipped columns`, () => {
      const result = prepareCsvImport(
        '\ufeff Sale PRICE ,Custom Field,, Ceiling Height ,Property State,id,_verified_by,Comments,Property Address\r\n' +
        '"$1,000",ignored,ignored,18 ft,North Carolina,ignored,ignored,ignored,"123 Main St, Unit 2"\r\n' +
        '2000,ignored,,24 ft,NC,,,,9 Pine St',
        pathId,
      );
      assert.ok(result.ok);
      assert.deepEqual(result.rows, [
        { 'Sale Price': 1000, 'Clear Height': '18 ft', 'Property State': 'North Carolina', 'Property Address': '123 Main St, Unit 2', [SALE_DATE_RAW_COLUMN]: null },
        { 'Sale Price': 2000, 'Clear Height': '24 ft', 'Property State': 'NC', 'Property Address': '9 Pine St', [SALE_DATE_RAW_COLUMN]: null },
      ]);
      assert.deepEqual(result.warnings, [
        'Skipped CSV headers: “Custom Field”, column 3 (blank header), “id”, “_verified_by”, “Comments”.',
      ]);
      assert.deepEqual(result.skippedHeaders, ['Custom Field', 'id', '_verified_by', 'Comments']);
    });

    it(`${pathId}: rejects a file with zero CoStar matches and lists the headers`, () => {
      const result = prepareCsvImport('City,Unit Types,_unit_types\nRaleigh,Studio,Studio', pathId);
      assert.deepEqual(result, {
        ok: false,
        error: 'No CSV headers match the CoStar catalog. Unrecognized headers: “City”, “Unit Types”, “_unit_types”.',
      });
    });
  }

  it('reports one named header when skipped columns differ only in case or spacing', () => {
    const result = prepareCsvImport('Sale Price,Custom Field, custom field ,Ceiling Height\n1234,first,last,18 ft', 'land');
    assert.ok(result.ok);
    assert.deepEqual(result.skippedHeaders, ['Custom Field']);
    assert.deepEqual(result.warnings, ['Skipped CSV headers: “Custom Field”.']);
  });

  it('rejects an empty file, a file without data rows, and an alternate delimiter', () => {
    for (const [csv, message] of [
      ['', /CSV is empty/],
      ['Property Address,Property City\r\n', /no data rows/],
      ['Property Address;Sale Date\r\n123 Main St;8/13/2026', /instead of commas/],
    ] as const) {
      const result = prepareCsvImport(csv, 'land');
      assert.equal(result.ok, false);
      assert.match(result.error, message);
    }
  });

  it('accepts the blank Land template row', () => {
    const result = prepareCsvImport(makeCsvTemplate(), 'land');
    assert.ok(result.ok);
    assert.equal(result.rows.length, 1);
    assert.ok(Object.values(result.rows[0]).every(value => value === null));
  });

  it('maps both height labels to one field and warns when their values differ', () => {
    const result = prepareCsvImport('Ceiling Height,Clear Height,CEILING HEIGHT\n18 ft,21 ft,24 ft', 'land');
    assert.ok(result.ok);
    assert.equal(result.rows[0]['Clear Height'], '24 ft');
    assert.deepEqual(result.warnings, ['Row 2, Clear Height: duplicate CSV columns differ — the last value is kept.']);
  });

  it('coerces Excel dates and preserves unrecognized Sale Date text', () => {
    const result = prepareCsvImport('Sale Date\r\n8/13/2026 0:00\r\nsometime last spring', 'land');
    assert.ok(result.ok);
    assert.deepEqual(result.rows, [
      { 'Sale Date': '2026-08-13', [SALE_DATE_RAW_COLUMN]: null },
      { 'Sale Date': null, [SALE_DATE_RAW_COLUMN]: 'sometime last spring' },
    ]);
    assert.equal(result.warnings.length, 1);
    assert.match(result.warnings[0], /Row 3, Sale Date: "sometime last spring"/);
  });
});

describe('recordKey / splitFreshAndDuplicates', () => {
  it('keys on Parcel Number 1 (Min), Sale Date, and Property Address', () => {
    assert.equal(
      recordKey({
        'Parcel Number 1 (Min)': 'PIN-1',
        'Sale Date': '2026-07-31T00:00:00',
        'Property Address': '123 Main St',
      }),
      'pin-1|2026-07-31|123 main st',
    );
  });

  it('names three catalog headers and no others', () => {
    assert.equal(RECORD_KEY_COLUMNS.length, 3);
    for (const name of RECORD_KEY_COLUMNS) {
      assert.equal(COSTAR_HEADERS.includes(name), true, `${name} is not a catalog header`);
    }
    const onlyKey = {
      'Parcel Number 1 (Min)': 'PIN-1',
      'Sale Date': '2026-07-31',
      'Property Address': '123 Main St',
    };
    assert.equal(recordKey({ ...onlyKey, Zoning: 'RA' }), recordKey(onlyKey));
  });

  it('separates fresh rows from duplicates without inserting either', () => {
    const existing = new Set(['pin-1|2026-07-31|123 main st']);
    const { fresh, duplicates } = splitFreshAndDuplicates([
      { columns: { 'Parcel Number 1 (Min)': 'PIN-1', 'Sale Date': '2026-07-31', 'Property Address': '123 Main St' }, label: 'PIN-1' },
      { columns: { 'Parcel Number 1 (Min)': 'PIN-2', 'Sale Date': '2026-08-01', 'Property Address': '9 Pine' }, label: 'PIN-2' },
    ], existing);
    assert.deepEqual(duplicates, ['PIN-1']);
    assert.equal(fresh.length, 1);
    assert.equal(fresh[0]['Parcel Number 1 (Min)'], 'PIN-2');
  });

  it('does not flag a partial import as a duplicate when the key is empty', () => {
    const result = prepareCsvImport('Sale Price\n1234', 'land');
    assert.ok(result.ok);
    const existing = new Set([recordKey({ 'Property Address': ' ', 'Sale Date': null })]);
    assert.deepEqual(splitFreshAndDuplicates(
      [{ columns: result.rows[0], label: 'record' }],
      existing,
    ), { fresh: result.rows, duplicates: [] });
  });
});

describe('makeCsv', () => {
  it('writes the exact CoStar template header row', () => {
    const header = makeCsv([]).split('\r\n')[0];
    assert.equal(header, COSTAR_HEADER_ROW);
  });

  it('emits all 279 positions in canonical order regardless of which fields are populated', () => {
    const csv = makeCsv([record({ Zoning: 'RA' })]);
    const [headerRow, dataRow] = parseCsv(csv);
    assert.equal(headerRow.length, 279);
    assert.equal(headerRow.join(','), COSTAR_HEADER_ROW);
    assert.equal(dataRow.length, 279);
    const values = Object.fromEntries(headerRow.map((name, index) => [name, dataRow[index] ?? '']));
    assert.equal(values.Zoning, 'RA');
    assert.equal(values['Property Address'], '');
    assert.equal(headerRow.includes('id'), false);
    assert.equal(headerRow.includes(SALE_DATE_RAW_COLUMN), false);
  });

  it('re-emits unrecognized Sale Date text so the row round-trips', () => {
    const csv = makeCsv([record({ 'Sale Date': null }, { saleDateRaw: 'sometime last spring' })]);
    const [, dataRow] = parseCsv(csv);
    const dateIndex = COSTAR_HEADERS.indexOf('Sale Date');
    assert.equal(dataRow[dateIndex], 'sometime last spring');
  });

  it('writes populated catalog values into the matching header positions', () => {
    const csv = makeCsv([record({
      'Property Address': '1012 Poinsettia Ln',
      'Property City': 'Wendell',
      'Property State': 'NC',
      'Property Type': 'Land',
      'Land Area AC': 1.5,
      'Sale Price': 485000,
      'Sale Date': '2026-07-31',
      Zoning: 'RA',
      Market: 'Raleigh, NC',
      'Parcel Number 1 (Min)': 'PIN-1',
    })]);
    const [headerRow, dataRow] = parseCsv(csv);
    const values = Object.fromEntries(headerRow.map((name, index) => [name, dataRow[index] ?? '']));
    assert.equal(values['Property Address'], '1012 Poinsettia Ln');
    assert.equal(values['Property City'], 'Wendell');
    assert.equal(values['Land Area AC'], '1.5');
    assert.equal(values['Sale Date'], '2026-07-31');
    assert.equal(values.Zoning, 'RA');
  });

  it('round-trips a hidden catalog value: export still emits it and re-import restores it', () => {
    const original = record({
      'Property Address': '9 Hidden St',
      'Parcel Number 1 (Min)': 'PIN-H',
      'Sale Date': '2026-01-02',
      Zoning: 'RA',
    });
    const visible = projectVisibleLandSale(original, new Set(['Property Address', 'Sale Date']));
    assert.equal('Zoning' in visible.columns, false);
    const result = prepareCsvImport(makeCsv([original]), 'land');
    assert.ok(result.ok);
    const [imported] = result.rows;
    assert.equal(imported.Zoning, 'RA');
    assert.equal(imported['Property Address'], '9 Hidden St');
  });

  for (const pathId of ['land', 'improved'] as const) {
    it(`round-trips Sale Method and accepts older ${pathId} files without it`, () => {
      const imported = prepareCsvImport('Sale Method,Sale Condition\nStandard Sale,Arms Length', pathId);
      assert.ok(imported.ok);
      assert.deepEqual(imported.skippedHeaders, []);
      const record = landSaleFromRow({ id: '1', ...imported.rows[0] });
      const csv = makeCsv([record], pathId);
      const [headers, values] = parseCsv(csv);
      const methodIndex = headers.indexOf('Sale Method');
      assert.deepEqual(headers.slice(methodIndex - 1, methodIndex + 2), [
        'Sale Condition', 'Sale Method', 'Sale Price Comment',
      ]);
      assert.equal(values[methodIndex], 'Standard Sale');

      headers.splice(methodIndex, 1);
      values.splice(methodIndex, 1);
      const legacy = prepareCsvImport([headers.join(','), values.join(',')].join('\r\n'), pathId);
      assert.ok(legacy.ok);
      assert.deepEqual(legacy.warnings, []);
      assert.equal(legacy.rows[0]['Sale Condition'], 'Arms Length');
      assert.equal(Object.hasOwn(legacy.rows[0], 'Sale Method'), false);
    });

    it(`imports the ${pathId} legacy height label and re-imports the canonical export`, () => {
      const canonical = costarHeaders(pathId);
      const legacy = canonical.map(header => header === 'Clear Height' ? '  CEILING HEIGHT  ' : header);
      const values = canonical.map(header => {
        if (header === 'Clear Height') return '18 ft 6 in';
        if (header === 'Column Spacing') return '30 ft';
        return '';
      });
      const result = prepareCsvImport(`${legacy.join(',')}\r\n${values.join(',')}`, pathId);
      assert.ok(result.ok);
      assert.deepEqual(result.warnings, []);
      const [stored] = result.rows;
      assert.equal(stored['Clear Height'], '18 ft 6 in');
      assert.equal(stored['Column Spacing'], '30 ft');
      assert.equal(Object.hasOwn(stored, 'Ceiling Height'), false);

      const csv = makeCsv([landSaleFromRow({ id: '1', ...stored })], pathId);
      const [exportedHeaders] = parseCsv(csv);
      assert.deepEqual(exportedHeaders, canonical);
      const reimported = prepareCsvImport(csv, pathId);
      assert.ok(reimported.ok);
      assert.deepEqual(reimported.rows, result.rows);
    });
  }
});
