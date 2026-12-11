import type { SalesPathId } from '../land-sales/sales-path';

export const SKIPPED_CSV_HEADERS_PATH = '/admin/database-manager/skipped-csv-headers';

export const SKIPPED_HEADER_REVIEW = {
  ignored: 'Ignored',
  queued_costar: 'Queued · CoStar',
  queued_dbms: 'Queued · DBMS only',
} as const;

export type SkippedHeaderDecision = keyof typeof SKIPPED_HEADER_REVIEW;

export type SkippedCsvHeader = {
  header_key: string;
  header_name: string;
  path_ids: SalesPathId[];
  last_seen_at: string;
  disposition: 'pending' | SkippedHeaderDecision;
};

/** Accept only the three review decisions a pending entry can move to. */
export function parseSkippedHeaderDecision(formData: FormData) {
  const key = formData.get('header_key');
  const action = formData.get('review');
  if (typeof key !== 'string' || !/^[0-9a-f]{64}$/.test(key)) return null;
  if (action === 'ignore') return { key, disposition: 'ignored' } as const;
  if (action !== 'add') return null;

  const destination = formData.get('destination');
  if (destination === 'costar') return { key, disposition: 'queued_costar' } as const;
  if (destination === 'dbms') return { key, disposition: 'queued_dbms' } as const;
  return null;
}
