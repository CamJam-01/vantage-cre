import { APP_ONLY_FIELD_NAMES, appFieldNames } from './app-fields.ts';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  IMPROVED_COSTAR_HEADERS, IMPROVED_COSTAR_HEADER_ROW,
  costarColumnNames, costarHeaders, SALE_DATE_RAW_COLUMN,
} from './costar-fields.ts';
import { costarColumnType } from './costar-column-types.ts';
import { csvCell, makeCsv, makeCsvTemplate, parseCsv, prepareCsvImport } from './csv.ts';
import { landSaleFromRow } from './db.ts';
import { resultColumns } from './result-columns.ts';
import { orderColumns } from './field-visibility.ts';

const supplied = readFileSync(new URL('./fixtures/costar-improved-sales-template.csv', import.meta.url), 'utf8').trim();

describe('Improved CoStar sequence', () => {
  it('extends the supplied template with Sale Method and matches README Appendix B exactly', () => {
    const methodIndex = IMPROVED_COSTAR_HEADERS.indexOf('Sale Method');
    assert.deepEqual(IMPROVED_COSTAR_HEADERS.slice(methodIndex - 1, methodIndex + 2),
      ['Sale Condition', 'Sale Method', 'Sale Price Comment']);
    assert.equal(IMPROVED_COSTAR_HEADERS.filter(header => header !== 'Sale Method').join(','), supplied);
    const readme = readFileSync(new URL('../../README.md', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
    const appendix = readme.slice(readme.indexOf('## Appendix B'));
    assert.equal(appendix.match(/```text\n([^\n]*)\n```/)?.[1], IMPROVED_COSTAR_HEADER_ROW);
    assert.equal(IMPROVED_COSTAR_HEADERS.length, 280);
    assert.equal(new Set(IMPROVED_COSTAR_HEADERS).size, 278);
    assert.deepEqual([...new Set(IMPROVED_COSTAR_HEADERS)].sort(), costarColumnNames().sort());
    const duplicates = IMPROVED_COSTAR_HEADERS.filter((header, i, headers) => headers.indexOf(header) !== i);
    assert.deepEqual(duplicates, ['Average Rental Rate Per kW', 'Sprinklers']);
  });

  it('uses unique Improved headers for default display while honoring saved arrangements', () => {
    const columns = resultColumns({ pathId: 'improved' });
    assert.deepEqual(columns.map(column => column.key), appFieldNames('improved'));
    assert.equal(columns[4].key, 'Building SF');
    assert.equal(columns.length, 278 + APP_ONLY_FIELD_NAMES.length);
    assert.equal(columns.filter(column => column.key === 'Average Rental Rate Per kW').length, 1);
    assert.equal(orderColumns(columns, ['Sale Date', 'Property Name'])[0].key, 'Sale Date');
  });

  it('downloads a 280-position template that re-imports as an empty record', () => {
    const csv = makeCsvTemplate('improved');
    const [headers, data] = parseCsv(csv);
    assert.equal(headers.join(','), IMPROVED_COSTAR_HEADER_ROW);
    assert.equal(data.length, 280);
    const result = prepareCsvImport(csv, 'improved');
    assert.ok(result.ok);
    assert.equal(result.rows.length, 1);
    assert.ok(Object.values(result.rows[0]).every(value => value === null));
  });

  it('preserves every catalog field through import, database mapping, export, and re-import in both paths', () => {
    for (const pathId of ['land', 'improved'] as const) {
      const headers = costarHeaders(pathId);
      const values = headers.map(header => {
        const kind = costarColumnType(header);
        switch (kind) {
          case 'number': return '123';
          case 'date': return '08/20/2026';
          case 'boolean': return 'Yes';
          case 'text': return `${header}, "quoted"\nsecond line`;
          default: {
            const _exhaustive: never = kind;
            return _exhaustive;
          }
        }
      });
      const csv = '\ufeff' + [headers.join(','), values.map(csvCell).join(',')].join('\r\n');
      const imported = prepareCsvImport(csv, pathId);
      assert.ok(imported.ok);
      assert.deepEqual(imported.warnings, []);
      assert.equal(Object.keys(imported.rows[0]).length, 279);
      const record = landSaleFromRow({ id: 'fixture-id', ...imported.rows[0] });
      assert.ok(record);
      const exported = makeCsv([record], pathId);
      const [exportedHeaders, exportedData] = parseCsv(exported);
      assert.deepEqual(exportedHeaders, headers);
      assert.equal(exportedData.length, headers.length);
      assert.deepEqual(prepareCsvImport(exported, pathId), imported);
    }
  });

  it('warns on differing repeated values and repeats the last stored value on export', () => {
    const values = IMPROVED_COSTAR_HEADERS.map(header => header === 'Sale Date' ? '08/20/2026' : '');
    for (const header of ['Average Rental Rate Per kW', 'Sprinklers']) {
      const positions = IMPROVED_COSTAR_HEADERS.flatMap((name, i) => name === header ? [i] : []);
      values[positions[0]] = 'first';
      values[positions[1]] = 'last';
    }
    const imported = prepareCsvImport([IMPROVED_COSTAR_HEADER_ROW, values.join(',')].join('\r\n'), 'improved');
    assert.ok(imported.ok);
    assert.equal(imported.warnings.length, 2);
    assert.ok(imported.warnings.every(warning => warning.includes('duplicate CSV columns differ')));
    const [row] = imported.rows;
    assert.equal(row['Sale Date'], '2026-08-20');
    assert.equal(row[SALE_DATE_RAW_COLUMN], null);
    const record = landSaleFromRow({ id: 'fixture-id', ...row });
    assert.ok(record);
    const [, exported] = parseCsv(makeCsv([record], 'improved'));
    for (const header of ['Average Rental Rate Per kW', 'Sprinklers']) {
      assert.equal(row[header], 'last');
      IMPROVED_COSTAR_HEADERS.forEach((name, i) => {
        if (name === header) assert.equal(exported[i], 'last');
      });
    }
  });

  it('round-trips an unrecognized Improved Sale Date without losing its source text', () => {
    const imported = prepareCsvImport('Sale Date\r\nsometime last spring', 'improved');
    assert.ok(imported.ok);
    assert.equal(imported.rows[0][SALE_DATE_RAW_COLUMN], 'sometime last spring');
    const record = landSaleFromRow({ id: 'fixture-id', ...imported.rows[0] });
    assert.ok(record);
    const reimported = prepareCsvImport(makeCsv([record], 'improved'), 'improved');
    assert.ok(reimported.ok);
    assert.equal(reimported.rows[0][SALE_DATE_RAW_COLUMN], 'sometime last spring');
    assert.equal(reimported.rows[0]['Sale Date'], null);
  });
});
