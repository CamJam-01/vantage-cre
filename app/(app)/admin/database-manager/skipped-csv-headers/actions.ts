'use server';

import { revalidatePath } from 'next/cache';
import { logAudit } from '@/lib/audit/log';
import {
  parseSkippedHeaderDecision, SKIPPED_CSV_HEADERS_PATH, SKIPPED_HEADER_REVIEW,
} from '@/lib/admin/skipped-csv-headers';
import { createClient } from '@/lib/supabase/server';
import { getCurrentUserProfile } from '@/lib/users/roles';

export type SkippedHeaderReviewState = { error: string } | null;

export async function reviewSkippedHeader(
  _previousState: SkippedHeaderReviewState,
  formData: FormData,
): Promise<SkippedHeaderReviewState> {
  const supabase = await createClient();
  const profile = await getCurrentUserProfile(supabase);
  if (!profile || profile.is_suspended || profile.role !== 'Admin') {
    return { error: 'Only active Admins can review skipped CSV headers.' };
  }

  const decision = parseSkippedHeaderDecision(formData);
  if (!decision) return { error: 'Choose CoStar or DBMS only to add a field.' };

  const { data, error } = await supabase.from('sales_skipped_csv_headers')
    .update({ disposition: decision.disposition })
    .eq('header_key', decision.key)
    .eq('disposition', 'pending')
    .select('header_name')
    .maybeSingle();
  if (error) return { error: 'Could not save the decision. Try again.' };
  if (!data) return { error: 'This header is no longer pending review. Refresh the list.' };

  await logAudit(supabase, 'Reviewed skipped CSV header',
    `${data.header_name} · ${SKIPPED_HEADER_REVIEW[decision.disposition]}`);
  revalidatePath(SKIPPED_CSV_HEADERS_PATH);
  return null;
}
