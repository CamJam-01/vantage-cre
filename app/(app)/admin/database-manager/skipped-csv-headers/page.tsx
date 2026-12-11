import Link from 'next/link';
import { redirect } from 'next/navigation';
import { SkippedHeaderReviewForm } from '@/components/admin/skipped-header-review-form';
import { Blueprint } from '@/components/ui/blueprint';
import {
  SKIPPED_CSV_HEADERS_PATH, SKIPPED_HEADER_REVIEW, type SkippedCsvHeader,
} from '@/lib/admin/skipped-csv-headers';
import { SALES_PATHS } from '@/lib/land-sales/sales-path';
import { createClient } from '@/lib/supabase/server';
import { getCurrentUserProfile } from '@/lib/users/roles';

const VIEWS = [
  { id: 'pending', label: 'Needs review', dispositions: ['pending'], empty: 'No skipped headers need review.' },
  { id: 'queued', label: 'Queued', dispositions: ['queued_costar', 'queued_dbms'], empty: 'No fields are queued.' },
  { id: 'ignored', label: 'Ignored', dispositions: ['ignored'], empty: 'No headers have been ignored.' },
] as const;

const PAGE_SIZE = 50;
const dateFormat = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium' });

type PageProps = { searchParams: Promise<{ view?: string; page?: string }> };

export default async function SkippedCsvHeadersPage({ searchParams }: PageProps) {
  const supabase = await createClient();
  const profile = await getCurrentUserProfile(supabase);
  if (!profile) redirect('/login');
  if (profile.is_suspended || profile.role !== 'Admin') redirect('/search');

  const params = await searchParams;
  const view = VIEWS.find(item => item.id === params.view) ?? VIEWS[0];
  const requestedPage = Number(params.page);
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 && requestedPage < 1_000_000
    ? requestedPage
    : 1;
  const offset = (page - 1) * PAGE_SIZE;
  const { data, error, count } = await supabase.from('sales_skipped_csv_headers')
    .select('header_key, header_name, path_ids, last_seen_at, disposition', { count: 'exact' })
    .in('disposition', view.dispositions)
    .order('last_seen_at', { ascending: false })
    .order('header_key')
    .range(offset, offset + PAGE_SIZE - 1)
    .overrideTypes<SkippedCsvHeader[], { merge: false }>();
  const rows = data ?? [];
  const href = (id: (typeof VIEWS)[number]['id'], number = 1) =>
    `${SKIPPED_CSV_HEADERS_PATH}?view=${id}&page=${number}`;

  return (
    <main style={{
      flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center',
      padding: 'var(--space-8) var(--space-6) calc(var(--space-8) * 3)',
      background: 'var(--color-accent-2-200)',
    }}>
      <div style={{ width: '100%', maxWidth: 900, display: 'grid', gap: 'var(--space-5)' }}>
        <header>
          <Link href="/admin/database-manager" className="btn btn-ghost" style={{ paddingInline: 0 }}>
            ← Back to Settings
          </Link>
          <h1 style={{ fontFamily: 'var(--font-heading)', fontSize: 32, lineHeight: 1.1, margin: 0 }}>
            Skipped CSV Headers
          </h1>
          <p style={{ marginBottom: 0, color: 'var(--color-neutral-700)' }}>
            Review headers skipped during sales imports. Add queues a field for review and deployment.
          </p>
        </header>

        <nav aria-label="Header review status" style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2)' }}>
          {VIEWS.map(item => (
            <Link
              key={item.id}
              href={href(item.id)}
              className={`btn ${view.id === item.id ? 'btn-primary' : 'btn-ghost'}`}
              aria-current={view.id === item.id ? 'page' : undefined}
            >
              {item.label}
            </Link>
          ))}
        </nav>

        <Blueprint elevation="sm" style={{ minWidth: 0, padding: 'var(--space-5)' }}>
          {error ? (
            <p role="alert" className="record-error">Could not load skipped CSV headers. Refresh to try again.</p>
          ) : rows.length === 0 ? (
            <p style={{ margin: 0 }}>{page === 1 ? view.empty : 'No headers on this page.'}</p>
          ) : (
            <ul aria-label="Skipped CSV headers" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
              {rows.map((row, index) => (
                <li key={row.header_key} style={{
                  display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                  flexWrap: 'wrap', gap: 'var(--space-3)', paddingBlock: 'var(--space-3)',
                  borderTop: index ? '1px solid var(--color-divider)' : undefined,
                }}>
                  <div style={{ flex: '1 1 15rem', minWidth: 0, overflowWrap: 'anywhere' }}>
                    <strong>{row.header_name}</strong>
                    <div style={{ fontSize: 13, color: 'var(--color-neutral-700)' }}>
                      {row.path_ids.map(id => SALES_PATHS[id].label).join(', ')}
                      {' · Last seen '}
                      <time dateTime={row.last_seen_at}>{dateFormat.format(new Date(row.last_seen_at))}</time>
                    </div>
                  </div>
                  {row.disposition === 'pending' ? (
                    <SkippedHeaderReviewForm headerKey={row.header_key} headerName={row.header_name} />
                  ) : (
                    <span className="tag tag-outline">{SKIPPED_HEADER_REVIEW[row.disposition]}</span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Blueprint>
        {(page > 1 || offset + rows.length < (count ?? 0)) && (
          <nav aria-label="Skipped header pages" style={{ display: 'flex', gap: 'var(--space-2)' }}>
            {page > 1 && <Link className="btn btn-secondary" href={href(view.id, page - 1)}>Previous page</Link>}
            {offset + rows.length < (count ?? 0) && (
              <Link className="btn btn-secondary" href={href(view.id, page + 1)}>Next page</Link>
            )}
          </nav>
        )}
      </div>
    </main>
  );
}
