import { withDefaultVerifiedByOrder } from './app-fields';
import type { ResultColumn } from './result-columns';

export type DatabaseKey = 'sales' | 'improved-sales';
export const SALES_DATABASE_KEY: DatabaseKey = 'sales';
export const IMPROVED_SALES_DATABASE_KEY: DatabaseKey = 'improved-sales';
export const DATABASE_KEYS: readonly DatabaseKey[] = [SALES_DATABASE_KEY, IMPROVED_SALES_DATABASE_KEY];

export function isDatabaseKey(value: unknown): value is DatabaseKey {
  return value === SALES_DATABASE_KEY || value === IMPROVED_SALES_DATABASE_KEY;
}

export type HiddenFieldIds = ReadonlySet<string>;

export function fieldVisibilityId(column: ResultColumn): string {
  return column.key;
}

/** Stored arrangements used `extra:` before the prototype field model was
 * removed. Treat that prefix as the header itself so an Admin does not have to
 * re-save. Prototype `core:` ids name nothing in the catalog and are dropped. */
export function canonicalFieldId(id: string): string | null {
  if (isFieldDividerOrderId(id)) return id;
  if (id.startsWith('core:')) return null;
  if (id.startsWith('extra:')) return id.slice('extra:'.length);
  return id;
}

export function visibleField(header: string, hidden: HiddenFieldIds): boolean {
  return !hidden.has(header);
}

export function filterVisibleColumns(
  columns: ResultColumn[],
  hidden: HiddenFieldIds,
): ResultColumn[] {
  return columns.filter(column => !hidden.has(fieldVisibilityId(column)));
}

/** Admin-defined display order, as field-visibility identifiers. A saved order
 * lists every known field, but a CoStar column added since the last save will
 * be missing from it — those keep their catalog order and follow the rest. */
export type FieldOrder = readonly string[];

/** A break in the arrangement. Dividers hold no data of their own: each sits in
 * `FieldOrder` as a `<kind>:<id>` token and titles what follows it — a `page`
 * starts a new tab on the record screens, a `group` a section within one. */
export type FieldDividerKind = 'page' | 'group';
export type FieldDivider = { id: string; kind: FieldDividerKind; label: string; locked?: boolean };

export const FIELD_DIVIDER_PREFIXES: Record<FieldDividerKind, string> = {
  page: 'page:',
  group: 'group:',
};
export const DEFAULT_FIELD_DIVIDER_LABELS: Record<FieldDividerKind, string> = {
  page: 'Page',
  group: 'Field Group',
};
export const FIELD_DIVIDER_LABEL_MAX_LENGTH = 60;

export function fieldDividerOrderId(divider: Pick<FieldDivider, 'id' | 'kind'>): string {
  return `${FIELD_DIVIDER_PREFIXES[divider.kind]}${divider.id}`;
}

export function isFieldDividerOrderId(id: string): boolean {
  return Object.values(FIELD_DIVIDER_PREFIXES).some(prefix => id.startsWith(prefix));
}

/** One line of the Database Manager arrangement: a configurable field, or a
 * divider standing between fields. */
export type FieldDisplayRow =
  | { kind: 'divider'; id: string; divider: FieldDivider }
  | { kind: 'column'; id: string; column: ResultColumn };

/** A page owns everything through the next page. A group stops at either
 * divider. Locked ancestors take precedence over any nested group lock. */
export function fieldReorderBlocks(rows: FieldDisplayRow[], peerKind?: FieldDividerKind): string[][] {
  const blocks: string[][] = [];
  let section: FieldDividerKind | undefined;
  for (const row of rows) {
    if (row.kind === 'divider' && (row.divider.kind === 'page' || section !== 'page')) {
      section = undefined;
      if (row.divider.locked || row.divider.kind === peerKind) section = row.divider.kind;
      blocks.push([row.id]);
    } else if (section) {
      blocks.at(-1)?.push(row.id);
    } else {
      blocks.push([row.id]);
    }
  }
  return blocks;
}

/** Moving a locked divider crosses whole peer sections, even if the peer's
 * own handle is unlocked. Use the full order so hidden rows move with it. */
export function planFieldMove(
  rows: FieldDisplayRow[],
  sourceId: string,
  destination: string | -1 | 1,
): { order: string[]; target: string[]; edge: 'top' | 'bottom' } | null {
  const source = rows.find(row => row.id === sourceId);
  if (!source) return null;
  const blocks = fieldReorderBlocks(rows, source.kind === 'divider' && source.divider.locked ? source.divider.kind : undefined);
  const from = blocks.findIndex(block => block[0] === sourceId);
  if (from < 0) return null;
  const to = typeof destination === 'number'
    ? from + destination
    : blocks.findIndex(block => block.includes(destination));
  const target = blocks[to];
  if (!target || from === to) return null;
  const [moving] = blocks.splice(from, 1);
  blocks.splice(to, 0, moving);
  return { order: blocks.flat(), target, edge: to < from ? 'top' : 'bottom' };
}

function lookupColumn(columnsById: Map<string, ResultColumn>, rawId: string): ResultColumn | undefined {
  const id = canonicalFieldId(rawId);
  return id ? columnsById.get(id) : undefined;
}

/** Resolves the saved arrangement against the columns and dividers that still
 * exist. Tokens naming something gone are dropped, and columns the arrangement
 * never mentioned keep their catalog order at the end. */
export function fieldDisplayRows(
  columns: ResultColumn[],
  order: FieldOrder,
  dividers: readonly FieldDivider[] = [],
): FieldDisplayRow[] {
  const columnsById = new Map(columns.map(column => [fieldVisibilityId(column), column]));
  const dividersById = new Map(dividers.map(divider => [fieldDividerOrderId(divider), divider]));
  const placed = new Set<string>();
  const rows: FieldDisplayRow[] = [];

  for (const rawId of withDefaultVerifiedByOrder(order)) {
    const divider = dividersById.get(rawId);
    if (divider) {
      if (placed.has(rawId)) continue;
      placed.add(rawId);
      rows.push({ kind: 'divider', id: rawId, divider });
      continue;
    }
    const column = lookupColumn(columnsById, rawId);
    if (!column) continue;
    const id = fieldVisibilityId(column);
    if (placed.has(id)) continue;
    placed.add(id);
    rows.push({ kind: 'column', id, column });
  }

  for (const column of columns) {
    const id = fieldVisibilityId(column);
    if (!placed.has(id)) rows.push({ kind: 'column', id, column });
  }

  return rows;
}

export function orderColumns(columns: ResultColumn[], order: FieldOrder): ResultColumn[] {
  if (!order.length) return columns;
  const rank = new Map<string, number>();
  withDefaultVerifiedByOrder(order).forEach((rawId, index) => {
    const id = canonicalFieldId(rawId);
    if (id && !rank.has(id)) rank.set(id, index);
  });
  return columns
    .map((column, index) => ({ column, index, rank: rank.get(fieldVisibilityId(column)) }))
    .sort((a, b) => {
      if (a.rank === undefined || b.rank === undefined) {
        if (a.rank === b.rank) return a.index - b.index;
        return a.rank === undefined ? 1 : -1;
      }
      return a.rank - b.rank;
    })
    .map(entry => entry.column);
}

/** What a record page lays out, in order: a group heading, or one field. */
export type RecordDisplayItem =
  | { kind: 'group'; id: string; label: string }
  | { kind: 'field'; column: ResultColumn };

/** One tab of the record screens. `title` is null for the lead page — the
 * fields an admin left above the first page divider, which need no tab. */
export type RecordDisplayPage = {
  id: string;
  title: string | null;
  items: RecordDisplayItem[];
};

export const LEAD_RECORD_PAGE_ID = 'record-lead';

/** Lays the arrangement out as the record screens read it. A page divider opens
 * a tab and closes whatever group was open, so a group titles a section within
 * one page only. Hidden fields never reach a page, so a divider whose fields are
 * all hidden titles nothing, and a page left with no fields is dropped. */
export function buildRecordDisplayPages(
  rows: FieldDisplayRow[],
  hidden: HiddenFieldIds,
): RecordDisplayPage[] {
  const pages: RecordDisplayPage[] = [{ id: LEAD_RECORD_PAGE_ID, title: null, items: [] }];
  let current = pages[0];
  let pendingGroup: FieldDivider | null = null;
  let openGroupId: string | null = null;

  for (const row of rows) {
    if (row.kind === 'divider') {
      if (row.divider.kind === 'page') {
        current = { id: row.divider.id, title: row.divider.label, items: [] };
        pages.push(current);
        pendingGroup = null;
        openGroupId = null;
      } else {
        pendingGroup = row.divider;
      }
      continue;
    }

    if (hidden.has(row.id)) continue;

    if (pendingGroup && pendingGroup.id !== openGroupId) {
      current.items.push({ kind: 'group', id: pendingGroup.id, label: pendingGroup.label });
      openGroupId = pendingGroup.id;
    }
    current.items.push({ kind: 'field', column: row.column });
  }

  return pages.filter(page => page.items.some(item => item.kind === 'field'));
}

export type VisibleFieldValidation =
  | { ok: true; hiddenFieldIds: string[] }
  | { ok: false; message: string };

export function validateVisibleFieldIds(
  visibleFieldIds: string[],
  availableColumns: ResultColumn[],
): VisibleFieldValidation {
  const canonical: string[] = [];
  for (const raw of visibleFieldIds) {
    const id = canonicalFieldId(raw);
    if (!id) return { ok: false, message: 'The field selection contains an unknown field.' };
    canonical.push(id);
  }

  if (!canonical.length) {
    return { ok: false, message: 'At least one field must remain visible.' };
  }

  const visible = new Set(canonical);
  if (visible.size !== canonical.length) {
    return { ok: false, message: 'The field selection contains a duplicate field.' };
  }

  const availableIds = availableColumns.map(fieldVisibilityId);
  const available = new Set(availableIds);
  if (canonical.some(id => !available.has(id))) {
    return { ok: false, message: 'The field selection contains an unknown field.' };
  }

  return {
    ok: true,
    hiddenFieldIds: availableIds.filter(id => !visible.has(id)),
  };
}

export type FieldOrderValidation =
  | { ok: true; fieldOrder: string[] }
  | { ok: false; message: string };

/** An empty submission means the admin never reordered anything, which saves
 * the catalog order verbatim. Anything else must name known fields and dividers
 * once each; fields it omits are appended so the stored order stays complete. */
export function validateFieldOrder(
  fieldOrder: string[],
  availableColumns: ResultColumn[],
  dividers: readonly FieldDivider[] = [],
): FieldOrderValidation {
  const availableIds = availableColumns.map(fieldVisibilityId);
  if (!fieldOrder.length) return { ok: true, fieldOrder: availableIds };

  const canonical: string[] = [];
  for (const raw of fieldOrder) {
    if (isFieldDividerOrderId(raw)) {
      canonical.push(raw);
      continue;
    }
    const id = canonicalFieldId(raw);
    if (!id) return { ok: false, message: 'The field order contains an unknown field.' };
    canonical.push(id);
  }

  const ordered = new Set(canonical);
  if (ordered.size !== canonical.length) {
    return { ok: false, message: 'The field order contains a duplicate field.' };
  }

  const dividerIds = new Set(dividers.map(fieldDividerOrderId));
  if (canonical.some(id => isFieldDividerOrderId(id) && !dividerIds.has(id))) {
    return { ok: false, message: 'The field order contains an unknown page or field group.' };
  }

  const available = new Set(availableIds);
  if (canonical.some(id => !isFieldDividerOrderId(id) && !available.has(id))) {
    return { ok: false, message: 'The field order contains an unknown field.' };
  }

  return {
    ok: true,
    fieldOrder: [...canonical, ...availableIds.filter(id => !ordered.has(id))],
  };
}

export function canonicalizeStoredIds(ids: readonly string[] | null | undefined): string[] {
  if (!ids) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of ids) {
    const id = canonicalFieldId(raw);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}
