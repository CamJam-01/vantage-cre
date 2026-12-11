/** Drift guard for the CoStar header contract (README §3A, Appendix A).
 *
 * README Appendix A is the contract; `COSTAR_HEADER_ROW` is its executable
 * copy. Four representations must agree — the README, this constant, the
 * creating migration, and the live `land_sales` / `improved_sales` field names/types — and nothing else
 * enforces it. These tests cover the two that live in the repository.
 *
 * The live database is checked out-of-band, since a unit test has no
 * credentials. Run this and expect the same set of 278 catalog names plus
 * the system and app-only carve-outs documented in README §3A on both sales
 * tables:
 *
 *   select json_agg(column_name order by ordinal_position)
 *   from information_schema.columns
 *   where table_schema = 'public' and table_name in ('land_sales', 'improved_sales')
 *   group by table_name;
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  COSTAR_HEADER_ROW,
  COSTAR_HEADERS,
  RECORD_IMAGE_CAPTION_COLUMN,
  RECORD_IMAGE_COLUMN,
  RECORD_IMAGES_COLUMN,
  SALE_DATE_RAW_COLUMN,
  costarColumnNames,
} from './costar-fields.ts';
import { costarColumnType, type CostarColumnType } from './costar-column-types.ts';

const README = readFileSync(fileURLToPath(new URL('../../README.md', import.meta.url)), 'utf8')
  .replace(/\r\n/g, '\n');

/** The fenced header row under "Appendix A", not merely the first fence in the
 * file — a later edit could add another one above it. */
function appendixHeaderRow(): string {
  const appendix = README.slice(README.indexOf('## Appendix A'));
  assert.notEqual(appendix, '', 'README is missing Appendix A');
  const fence = appendix.match(/```text\n([^\n]*)\n```/);
  assert.ok(fence, 'Appendix A is missing its fenced header row');
  return fence[1].trim();
}

/** Appendix A's typed-column bullets, e.g. `- **numeric** (22) — A, B, C`.
 * Bullets wrap across lines, so whitespace is collapsed before splitting. */
function appendixTypedColumns(label: string): string[] {
  const appendix = README.slice(README.indexOf('## Appendix A'));
  const bullet = appendix.match(new RegExp(`- \\*\\*${label}\\*\\*[^—]*—([\\s\\S]*?)(?=\\n- \\*\\*|\\n\\n)`));
  assert.ok(bullet, `Appendix A is missing the ${label} column list`);
  return bullet[1].replace(/\s+/g, ' ').trim().split(', ').filter(Boolean);
}

describe('CoStar header contract', () => {
  it('keeps COSTAR_HEADER_ROW byte-identical to README Appendix A', () => {
    assert.equal(
      COSTAR_HEADER_ROW,
      appendixHeaderRow(),
      'COSTAR_HEADER_ROW and README Appendix A have diverged. Appendix A is the contract — ' +
      'changing the catalog requires a decision under README §5, then migration + constant + Appendix A together.',
    );
  });

  it('holds 279 header positions and 278 distinct names', () => {
    assert.equal(COSTAR_HEADERS.length, 279);
    assert.equal(new Set(COSTAR_HEADERS).size, 278);
    assert.deepEqual(COSTAR_HEADERS.slice(221, 224), ['Sale Condition', 'Sale Method', 'Sale Price Comment']);
  });

  it('keeps Clear Height at CoStar CSV column DA (position 105)', () => {
    assert.equal(COSTAR_HEADERS[104], 'Clear Height');
    assert.equal(COSTAR_HEADERS.includes('Ceiling Height'), false);
  });

  it('carries the Sprinklers duplicate at the two documented positions', () => {
    const positions = COSTAR_HEADERS.flatMap((h, i) => (h === 'Sprinklers' ? [i + 1] : []));
    assert.deepEqual(positions, [260, 261], 'Sprinklers must stay at positions 260 and 261 (README Appendix A)');
  });

  it('contains no app-invented identifier', () => {
    const invented = COSTAR_HEADERS.filter(h => /^[a-z][a-z0-9]*(_[a-z0-9]+)+$/.test(h));
    assert.deepEqual(invented, [], 'Catalog headers must be CoStar header strings, never bespoke identifiers');
  });

  it('keeps system stores out of the catalog', () => {
    assert.equal(COSTAR_HEADERS.includes('id'), false, 'id drifted into COSTAR_HEADER_ROW');
    assert.equal(COSTAR_HEADERS.includes(SALE_DATE_RAW_COLUMN), false, `${SALE_DATE_RAW_COLUMN} drifted into COSTAR_HEADER_ROW`);
    assert.equal(costarColumnNames().includes('id'), false);
    assert.equal(costarColumnNames().includes(SALE_DATE_RAW_COLUMN), false);
  });
});

describe('CoStar column types', () => {
  const expected = new Map<string, CostarColumnType>([
    ...appendixTypedColumns('numeric').map(c => [c, 'number'] as const),
    ...appendixTypedColumns('bigint').map(c => [c, 'number'] as const),
    ...appendixTypedColumns('timestamp').map(c => [c, 'date'] as const),
    ...appendixTypedColumns('boolean').map(c => [c, 'boolean'] as const),
  ]);

  it('lists only real catalog headers as typed', () => {
    const known = new Set<string>(COSTAR_HEADERS);
    const unknown = [...expected.keys()].filter(c => !known.has(c));
    assert.deepEqual(unknown, [], 'Appendix A types a column that is not in the header row');
  });

  it('classifies every documented typed column the same way README does', () => {
    const wrong = [...expected].flatMap(([column, kind]) => {
      const actual = costarColumnType(column);
      return actual === kind ? [] : [`${column}: README says ${kind}, code says ${actual}`];
    });
    assert.deepEqual(wrong, [], 'costar-column-types.ts disagrees with README Appendix A');
  });

  it('treats every other header as text', () => {
    const wrong = COSTAR_HEADERS.filter(h => !expected.has(h) && costarColumnType(h) !== 'text');
    assert.deepEqual(wrong, [], 'A column is typed in code but not documented in README Appendix A');
  });
});

describe('creating migration vs catalog', () => {
  const sql = readFileSync(
    fileURLToPath(new URL('../../supabase/migrations/20260823220450_create_land_sales.sql', import.meta.url)),
    'utf8',
  );

  function migrationColumns(): Array<{ name: string; pg: string }> {
    const start = sql.indexOf('create table public.land_sales');
    assert.notEqual(start, -1, 'creating migration is missing create table public.land_sales');
    const table = sql.slice(start);
    const end = table.indexOf('\n);');
    const body = table.slice(table.indexOf('\n') + 1, end);
    return body.split('\n').flatMap(line => {
      const match = line.trim().match(/^"([^"]+)"\s+(\w+)/);
      return match ? [{ name: match[1], pg: match[2] }] : [];
    });
  }

  function pgToCostar(pg: string): CostarColumnType {
    switch (pg) {
      case 'numeric':
      case 'bigint':
        return 'number';
      case 'timestamp':
        return 'date';
      case 'boolean':
        return 'boolean';
      case 'text':
        return 'text';
      default:
        throw new Error(`Unexpected Postgres type in creating migration: ${pg}`);
    }
  }

  it('lists the original catalog names in order, and no system stores', () => {
    const names = migrationColumns().map(c => c.name);
    assert.deepEqual(names, costarColumnNames().filter(name => name !== 'Sale Method'));
    assert.equal(names.includes('id'), false, 'id drifted into the creating migration as a catalog column');
    assert.equal(names.includes(SALE_DATE_RAW_COLUMN), false, `${SALE_DATE_RAW_COLUMN} drifted into the creating migration as a catalog column`);
  });

  it('adds Sale Method as nullable text to both sales tables', () => {
    const migration = readFileSync(
      new URL('../../supabase/migrations/20261211142653_add_costar_sale_method.sql', import.meta.url),
      'utf8',
    );
    for (const table of ['land_sales', 'improved_sales']) {
      assert.ok(migration.includes(`alter table public.${table} add column if not exists "Sale Method" text;`));
    }
    assert.equal(costarColumnType('Sale Method'), 'text');
  });

  it('matches costar-column-types.ts for every creating-migration column', () => {
    const wrong = migrationColumns().flatMap(column => {
      const expected = pgToCostar(column.pg);
      const actual = costarColumnType(column.name);
      return actual === expected ? [] : [`${column.name}: migration ${column.pg} → ${expected}, code says ${actual}`];
    });
    assert.deepEqual(wrong, [], 'costar-column-types.ts disagrees with the creating migration');
  });
});

describe('system-column carve-out migrations', () => {
  it('adds the uuid id primary key outside the catalog', () => {
    const sql = readFileSync(
      fileURLToPath(new URL('../../supabase/migrations/20260825134243_add_land_sales_row_id.sql', import.meta.url)),
      'utf8',
    );
    assert.match(sql, /add column if not exists id uuid/);
    assert.equal(sql.includes(SALE_DATE_RAW_COLUMN), false);
  });

  it('adds _sale_date_raw as a system store, not a catalog header', () => {
    const sql = readFileSync(
      fileURLToPath(new URL('../../supabase/migrations/20260827180100_add_sale_date_raw.sql', import.meta.url)),
      'utf8',
    );
    assert.match(sql, new RegExp(`add column if not exists ${SALE_DATE_RAW_COLUMN} text`));
    assert.equal(COSTAR_HEADERS.includes(SALE_DATE_RAW_COLUMN), false);
  });

  it('adds _record_image_path as a system store, not a catalog header', () => {
    const sql = readFileSync(
      fileURLToPath(new URL('../../supabase/migrations/20261020180000_add_record_image.sql', import.meta.url)),
      'utf8',
    );
    assert.match(sql, new RegExp(`add column if not exists ${RECORD_IMAGE_COLUMN} text`));
    assert.match(sql, /comp-images/);
    assert.equal(COSTAR_HEADERS.includes(RECORD_IMAGE_COLUMN), false);
    assert.equal(costarColumnNames().includes(RECORD_IMAGE_COLUMN), false);
  });

  it('adds _record_image_caption as a system store, not a catalog header', () => {
    const sql = readFileSync(
      fileURLToPath(new URL('../../supabase/migrations/20261020190000_add_record_image_caption.sql', import.meta.url)),
      'utf8',
    );
    assert.match(sql, new RegExp(`add column if not exists ${RECORD_IMAGE_CAPTION_COLUMN} text`));
    assert.equal(COSTAR_HEADERS.includes(RECORD_IMAGE_CAPTION_COLUMN), false);
    assert.equal(costarColumnNames().includes(RECORD_IMAGE_CAPTION_COLUMN), false);
  });

  it('adds _record_images as a system store, not a catalog header', () => {
    const sql = readFileSync(
      fileURLToPath(new URL('../../supabase/migrations/20261020210000_add_record_images_array.sql', import.meta.url)),
      'utf8',
    );
    assert.match(sql, new RegExp(`add column if not exists ${RECORD_IMAGES_COLUMN} jsonb`));
    assert.equal(COSTAR_HEADERS.includes(RECORD_IMAGES_COLUMN), false);
    assert.equal(costarColumnNames().includes(RECORD_IMAGES_COLUMN), false);
  });
});

describe('improved_sales clone', () => {
  it('creates improved_sales from land_sales without copying colliding index names', () => {
    const sql = readFileSync(
      fileURLToPath(new URL('../../supabase/migrations/20260920120000_create_improved_sales.sql', import.meta.url)),
      'utf8',
    );
    assert.match(sql, /create table public\.improved_sales/);
    assert.match(sql, /like public\.land_sales including defaults including generated/);
    assert.match(sql, /improved_sales_id_pkey/);
    assert.match(sql, /improved_sales_sale_date_idx/);
    assert.equal(sql.includes('including all'), false);
  });
});
