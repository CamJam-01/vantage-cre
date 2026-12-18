'use client';

import { fieldLabel } from '@/lib/land-sales/app-fields';

import { useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft, Check, Search } from 'lucide-react';
import {
  compactDraftFilters,
  emptyDraftFilter,
  type DraftFieldFilter,
} from '@/lib/land-sales/field-filters';
import type { RecordDisplayPage } from '@/lib/land-sales/field-visibility';
import { encodeFilters, type LandSaleFilters } from '@/lib/land-sales/search-params';
import {
  draftsFromSearchFilters,
  filtersFromSearchSheet,
  isSearchSuggestionColumn,
  reconcileDependentDrafts,
  searchSheetColumns,
  suggestionOptionsForColumn,
  suggestionParentValues,
  type SearchSuggestionDependencies,
  type SearchSuggestions,
} from '@/lib/land-sales/search-sheet';
import type { SalesPath } from '@/lib/land-sales/sales-path';
import { SearchSuggestCombobox } from '@/components/ui/search-suggest-combobox';
import { Button } from '@/components/ui/button';
import { CsvImportFile, CsvTemplateButton, useCsvImport } from '@/components/land-sales/csv-import-file';
import { searchAfterCsvImport } from '@/lib/land-sales/search-csv-import';

function filterControlId(column: string, suffix?: string): string {
  const base = `search-${column.replaceAll(/[^a-zA-Z0-9]+/g, '-')}`;
  return suffix ? `${base}-${suffix}` : base;
}

function optionsForColumn(
  column: string,
  drafts: DraftFieldFilter[],
  suggestions: SearchSuggestions,
  dependencies: SearchSuggestionDependencies,
): string[] {
  return suggestionOptionsForColumn(
    column,
    suggestions,
    dependencies,
    suggestionParentValues(drafts),
  );
}

function SearchSheetField({
  label,
  item,
  options,
  onChange,
}: {
  label: string;
  item: DraftFieldFilter;
  options: string[];
  onChange: (next: DraftFieldFilter) => void;
}) {
  const [alternateYear, setAlternateYear] = useState<DraftFieldFilter>();
  const canToggleRange = item.column === 'Year Built' && (item.kind === 'text' || item.kind === 'number');
  const labelFor = item.kind === 'number' || item.kind === 'date'
    ? undefined
    : filterControlId(item.column);

  function toggleYearRange() {
    if (item.kind !== 'text' && item.kind !== 'number') return;
    const next = item.kind === 'text'
      ? { column: item.column, kind: 'number' as const, min: item.contains, max: item.contains }
      : { column: item.column, kind: 'text' as const, contains: item.min === item.max ? item.min : '' };
    setAlternateYear(item);
    onChange(alternateYear ?? next);
  }

  return (
    <div className="record-field record-span-4 search-sheet-field">
      <label htmlFor={labelFor}>{item.column === 'Clear Height' && item.kind === 'number' ? `${label} (ft)` : label}</label>
      {canToggleRange && (
        <button type="button" className="btn btn-ghost search-range-toggle"
          aria-label="Year Built range" aria-pressed={item.kind === 'number'} onClick={toggleYearRange}>
          Range
        </button>
      )}
      <SearchFieldControl item={item} options={options} onChange={onChange} />
    </div>
  );
}

function SearchFieldControl({
  item,
  options,
  onChange,
}: {
  item: DraftFieldFilter;
  options: string[];
  onChange: (next: DraftFieldFilter) => void;
}) {
  switch (item.kind) {
    case 'text':
      if (isSearchSuggestionColumn(item.column)) {
        return (
          <SearchSuggestCombobox
            id={filterControlId(item.column)}
            value={item.contains}
            options={options}
            ariaLabel={`${fieldLabel(item.column)} contains`}
            onChange={contains => onChange({ ...item, contains })}
          />
        );
      }
      return (
        <input
          id={filterControlId(item.column)}
          className="input"
          type="text"
          value={item.contains}
          onChange={e => onChange({ ...item, contains: e.target.value })}
          aria-label={`${fieldLabel(item.column)} contains`}
        />
      );
    case 'number':
      return (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--space-3)' }}>
          <input
            id={filterControlId(item.column, 'min')}
            className="input"
            type="text"
            inputMode="decimal"
            placeholder="Min"
            value={item.min}
            onChange={e => onChange({ ...item, min: e.target.value })}
            aria-label={`${fieldLabel(item.column)} minimum`}
          />
          <input
            id={filterControlId(item.column, 'max')}
            className="input"
            type="text"
            inputMode="decimal"
            placeholder="Max"
            value={item.max}
            onChange={e => onChange({ ...item, max: e.target.value })}
            aria-label={`${fieldLabel(item.column)} maximum`}
          />
        </div>
      );
    case 'date':
      return (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--space-3)' }}>
          <input
            id={filterControlId(item.column, 'from')}
            className="input"
            type="date"
            value={item.from}
            onChange={e => onChange({ ...item, from: e.target.value })}
            aria-label={`${fieldLabel(item.column)} from`}
          />
          <input
            id={filterControlId(item.column, 'to')}
            className="input"
            type="date"
            value={item.to}
            onChange={e => onChange({ ...item, to: e.target.value })}
            aria-label={`${fieldLabel(item.column)} to`}
          />
        </div>
      );
    case 'boolean':
      return (
        <select
          id={filterControlId(item.column)}
          className="input"
          value={item.value}
          onChange={e => {
            const value = e.target.value;
            onChange({
              ...item,
              value: value === 'true' || value === 'false' ? value : '',
            });
          }}
          aria-label={`${fieldLabel(item.column)} is`}
          style={{ cursor: 'pointer' }}
        >
          <option value="">Any</option>
          <option value="true">Yes</option>
          <option value="false">No</option>
        </select>
      );
    default: {
      const _exhaustive: never = item;
      return _exhaustive;
    }
  }
}

export function LandSalesSearchSheetClient({
  path,
  canImportCsv,
  pages,
  initial,
  suggestions,
  suggestionDependencies,
}: {
  path: SalesPath;
  canImportCsv: boolean;
  pages: RecordDisplayPage[];
  initial: LandSaleFilters;
  suggestions: SearchSuggestions;
  suggestionDependencies: SearchSuggestionDependencies;
}) {
  const router = useRouter();
  const csv = useCsvImport(path);
  const csvDialog = useRef<HTMLDialogElement>(null);
  const [navigating, startNavigation] = useTransition();
  const busy = csv.importing || navigating;
  const awaiting = Boolean(csv.outcome?.awaitingConfirmation);
  const columns = searchSheetColumns(pages);
  const tabbedPages = pages.filter(page => page.title !== null);
  const [activePage, setActivePage] = useState(tabbedPages[0]?.id ?? pages[0]?.id ?? '');
  const [drafts, setDrafts] = useState<DraftFieldFilter[]>(() =>
    reconcileDependentDrafts(
      draftsFromSearchFilters(initial, columns),
      suggestions,
      suggestionDependencies,
    ),
  );

  const draftByColumn = new Map(drafts.map(draft => [draft.column, draft]));

  function replaceDraft(next: DraftFieldFilter) {
    setDrafts(prev => {
      const replaced = prev.map(item => (item.column === next.column ? next : item));
      return reconcileDependentDrafts(replaced, suggestions, suggestionDependencies);
    });
  }

  async function handleSearch(options?: { skipCsv?: boolean; importNonDuplicates?: boolean }) {
    if (busy) return;
    const filters = { ...filtersFromSearchSheet(compactDraftFilters(drafts)), keywords: initial.keywords };
    const params = encodeFilters(filters).toString();
    const href = params ? `${path.basePath}?${params}` : path.basePath;
    if (!options?.skipCsv && csv.upload) {
      if (!csv.ready || (awaiting && !options?.importNonDuplicates)) {
        csvDialog.current?.showModal();
        return;
      }
      if (!csv.outcome || awaiting) {
        const result = await csv.runImport(options?.importNonDuplicates);
        if (!result || !searchAfterCsvImport(result, csv.ready.warnings)) {
          csvDialog.current?.showModal();
          return;
        }
      }
    }
    startNavigation(() => router.push(href));
  }

  return (
    <>
      <div className="record-bar">
        <Link href="/search/sales" className="record-bar-back">
          <ArrowLeft size={14} strokeWidth={1.5} />
          Back
        </Link>
        <div className="search-sheet-actions">
          {canImportCsv && (
            <Button type="button" aria-haspopup="dialog" disabled={busy}
              onClick={() => csvDialog.current?.showModal()}>
              {csv.ready && <Check size={14} strokeWidth={1.5} aria-hidden />}
              Import CSV
            </Button>
          )}
          <button type="button" className="search-sheet-action" disabled={busy} onClick={() => void handleSearch()}>
            <span>{csv.importing ? 'IMPORTING…' : navigating ? 'SEARCHING…' : 'SEARCH'}</span>
            <Search size={16} strokeWidth={1.5} />
          </button>
        </div>
      </div>

      <main className="record-page">
        <div className="record-col">
          <div className="record-head">
            <h1>{path.label} Search</h1>
            <p className="sub">{columns.length ? 'Refine your search using the criteria below.' : 'No search filters are displayed for this table. Search to view all records.'}</p>
          </div>

          {tabbedPages.length > 0 && (
            <div className="record-tabs" role="tablist" aria-label="Search pages">
              {tabbedPages.map(page => (
                <button
                  key={page.id}
                  type="button"
                  role="tab"
                  id={`search-tab-${page.id}`}
                  aria-selected={page.id === activePage}
                  aria-controls={`search-sheet-${page.id}`}
                  className="record-tab"
                  onClick={() => setActivePage(page.id)}
                >
                  {page.title}
                </button>
              ))}
            </div>
          )}

          {pages.length === 0 ? (
            <section className="record-panel">
              <p style={{ margin: 0, color: 'var(--color-neutral-700)' }}>
                No visible fields are arranged for this path yet. Search will return all records.
              </p>
            </section>
          ) : (
            pages.map(page => (
              <section
                key={page.id}
                id={`search-sheet-${page.id}`}
                role={page.title === null ? undefined : 'tabpanel'}
                aria-labelledby={page.title === null ? undefined : `search-tab-${page.id}`}
                className="record-panel"
                hidden={page.title !== null && page.id !== activePage}
              >
                {page.title !== null && (
                  <div className="record-panel-title">
                    <h2>{page.title}</h2>
                  </div>
                )}

                <div className="record-grid">
                  {page.items.map(item => (
                    item.kind === 'group' ? (
                      <div key={`group-${item.id}`} className="record-field record-field-group record-span-12">
                        {item.label}
                      </div>
                    ) : (
                      <SearchSheetField
                        key={item.column.key}
                        label={item.column.label}
                        item={draftByColumn.get(item.column.key) ?? emptyDraftFilter(item.column.key)}
                        options={optionsForColumn(
                          item.column.key,
                          drafts,
                          suggestions,
                          suggestionDependencies,
                        )}
                        onChange={replaceDraft}
                      />
                    )
                  ))}
                </div>
              </section>
            ))
          )}

        </div>
      </main>

      {canImportCsv && (
        <dialog ref={csvDialog} className="dialog search-csv-dialog" aria-labelledby="search-csv-title"
          onCancel={event => { if (busy) event.preventDefault(); }}>
          <h2 id="search-csv-title" className="dialog-title">Import CSV</h2>
          <div className="dialog-body">
            <CsvImportFile csv={csv} label="CSV file" disabled={busy} />
            <CsvTemplateButton path={path} />
          </div>
          <div className="dialog-actions">
            {csv.upload && (
              <Button type="button" variant="ghost" disabled={busy} onClick={csv.clearFile}>Remove CSV</Button>
            )}
            <Button type="button" disabled={busy} onClick={() => csvDialog.current?.close()}>Done</Button>
            {awaiting ? (
              <>
                <Button type="button" disabled={busy} onClick={() => void handleSearch({ skipCsv: true })}>
                  Search without importing
                </Button>
                {!!csv.outcome?.freshCount && (
                  <Button type="button" variant="primary" disabled={busy}
                    onClick={() => void handleSearch({ importNonDuplicates: true })}>
                    Import {csv.outcome.freshCount} new {csv.outcome.freshCount === 1 ? 'record' : 'records'} and search
                  </Button>
                )}
              </>
            ) : csv.ready && (
              <Button type="button" variant="primary" disabled={busy} onClick={() => void handleSearch()}>
                {csv.importing ? 'Importing…' : navigating ? 'Searching…' : csv.outcome ? 'Search' : 'Import and search'}
              </Button>
            )}
          </div>
        </dialog>
      )}
    </>
  );
}
