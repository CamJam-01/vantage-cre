import { redirect } from 'next/navigation';
import { effectiveSearchFilters, searchFilterColumns } from '@/lib/land-sales/filter-visibility';
import { createClient } from '@/lib/supabase/server';
import { canEdit, getCurrentUserProfile } from '@/lib/users/roles';
import { loadDisplaySettings } from '@/lib/land-sales/display-settings';
import {
  buildRecordDisplayPages,
  fieldDisplayRows,
} from '@/lib/land-sales/field-visibility';
import {
  loadSearchSuggestionDependencies,
  loadSearchSuggestions,
} from '@/lib/land-sales/query';
import { resultColumns } from '@/lib/land-sales/result-columns';
import { decodeFilters } from '@/lib/land-sales/search-params';
import type { SalesPath } from '@/lib/land-sales/sales-path';
import { LandSalesSearchSheetClient } from './land/search-sheet-client';

type SalesSearchSheetProps = {
  path: SalesPath;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function SalesSearchSheet({ path, searchParams }: SalesSearchSheetProps) {
  const supabase = await createClient();
  const profile = await getCurrentUserProfile(supabase);
  if (!profile) redirect('/login?account=unavailable');
  if (profile.is_suspended) return null;

  const params = await searchParams;
  const [display, suggestions, suggestionDependencies] = await Promise.all([
    loadDisplaySettings(supabase, path.databaseKey),
    loadSearchSuggestions(supabase, path.table),
    loadSearchSuggestionDependencies(supabase, path.table),
  ]);
  const rows = fieldDisplayRows(
    resultColumns({ pathId: path.id }),
    display.fieldOrder,
    display.fieldDividers,
  );
  const filterColumns = searchFilterColumns(
    rows.flatMap(row => row.kind === 'column' ? [row.column] : []),
    display.hidden,
    display.hiddenFilters,
  );
  const pages = buildRecordDisplayPages(rows, new Set([...display.hidden, ...display.hiddenFilters]));
  const filters = effectiveSearchFilters(decodeFilters(params), filterColumns);

  return (
    <LandSalesSearchSheetClient
      key={JSON.stringify([filterColumns.map(column => column.key), display.fieldDividers])}
      path={path}
      canImportCsv={canEdit(profile.role)}
      pages={pages}
      initial={filters}
      suggestions={suggestions}
      suggestionDependencies={suggestionDependencies}
    />
  );
}
