import { redirect } from 'next/navigation';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';
import { getCurrentUserProfile, listUserProfiles } from '@/lib/users/roles';
import { DatabaseManagerTabs, type AuditRow } from '@/components/admin/database-manager-tabs';
import { SKIPPED_CSV_HEADERS_PATH } from '@/lib/admin/skipped-csv-headers';

const timestampFormat = new Intl.DateTimeFormat('en-US', {
  month: '2-digit', day: '2-digit', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true,
});

export default async function DatabaseManagerPage() {
  const supabase = await createClient();
  const profile = await getCurrentUserProfile(supabase);
  if (!profile) redirect('/login');
  if (profile.role !== 'Admin') redirect('/search');

  const [{ count: salesCount }, { count: improvedCount }, { data: auditRows }, users] = await Promise.all([
    supabase.from('land_sales').select('"Comp ID"', { count: 'exact', head: true }),
    supabase.from('improved_sales').select('"Comp ID"', { count: 'exact', head: true }),
    supabase.from('audit_log').select('actor_name, action, detail, created_at').order('created_at', { ascending: false }).limit(25),
    listUserProfiles(supabase),
  ]);

  const auditLog: AuditRow[] = (auditRows ?? []).map(a => ({
    timestamp: timestampFormat.format(new Date(a.created_at)),
    user: a.actor_name,
    action: a.action,
    detail: a.detail,
  }));

  return (
    <main style={{
      flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center',
      padding: 'var(--space-8) var(--space-6) calc(var(--space-8) * 3)', boxSizing: 'border-box',
      background: 'var(--color-accent-2-200)',
    }}>
      <div style={{ width: '100%', maxWidth: 1100, display: 'flex', flexDirection: 'column', gap: 'var(--space-6)' }}>
        <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', flexWrap: 'wrap', gap: 'var(--space-3)' }}>
          <h1 style={{ fontFamily: 'var(--font-heading)', fontSize: 32, fontWeight: 600, letterSpacing: '0.01em', color: 'var(--color-text)', margin: 0 }}>
            Settings
          </h1>
          <Link className="btn btn-secondary" href={SKIPPED_CSV_HEADERS_PATH}>Skipped CSV Headers</Link>
        </div>

        <DatabaseManagerTabs
          recordCounts={{ sales: salesCount ?? 0, 'improved-sales': improvedCount ?? 0 }}
          auditLog={auditLog}
          users={users}
          currentUserId={profile.id}
        />
      </div>
    </main>
  );
}
