import type { SupabaseClient } from '@supabase/supabase-js';
import type { SalesPathId } from '@/lib/land-sales/sales-path';

/** Reports observations without granting importers read access to the queue. */
export async function recordSkippedCsvHeaders(
  supabase: SupabaseClient,
  pathId: SalesPathId,
  headers: string[],
): Promise<boolean> {
  try {
    const { error } = await supabase.rpc('record_sales_skipped_csv_headers', {
      p_path_id: pathId,
      // PostgreSQL text cannot contain a NUL.
      p_headers: headers.map(header => header.replaceAll('\0', '\uFFFD')),
    });
    return !error;
  } catch {
    return false;
  }
}
