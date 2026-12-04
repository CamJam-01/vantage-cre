'use client';

import { useActionState, useEffect, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import {
  deleteLandSale,
  landSaleIdAtResultPositionAction,
  updateLandSale,
  type CreateFormState,
} from '@/app/(app)/land-sales/actions';
import {
  fieldInputId,
  flaggedSaleDateRaw,
  toInputString,
  type LandSale,
} from '@/lib/land-sales/schema';
import { appColumnType, appOnlyField, fieldLabel, VERIFIED_BY_COLUMN } from '@/lib/land-sales/app-fields';
import { SearchSuggestCombobox } from '@/components/ui/search-suggest-combobox';
import { resultColumns } from '@/lib/land-sales/result-columns';
import {
  buildRecordDisplayPages,
  fieldDisplayRows,
  visibleField,
  type FieldDivider,
} from '@/lib/land-sales/field-visibility';
import { formatCatalogValue } from '@/lib/land-sales/format';
import type { SalesPath, SalesPathId } from '@/lib/land-sales/sales-path';
import { RecordImageField } from '@/components/land-sales/record-image-field';
import {
  DEFAULT_RECORD_IMAGE_PLACEMENT,
  RECORD_PHOTOS_PAGE_ID,
  RECORD_PHOTOS_PAGE_TITLE,
  type RecordImagePlacement,
} from '@/lib/land-sales/display-settings';

const initialState: CreateFormState = null;

function RecordResultPositionInput({
  pathId,
  from,
  position,
  total,
  onNavigate,
  recordHref,
}: {
  pathId: SalesPathId;
  from?: string;
  position: number;
  total: number;
  onNavigate: (href: string) => void;
  recordHref: (id: string) => string;
}) {
  const [draft, setDraft] = useState(String(position));
  const [pending, setPending] = useState(false);

  useEffect(() => {
    setDraft(String(position));
  }, [position]);

  async function goToDraft() {
    const parsed = Number.parseInt(draft, 10);
    if (!Number.isFinite(parsed)) {
      setDraft(String(position));
      return;
    }
    const next = Math.min(total, Math.max(1, Math.trunc(parsed)));
    setDraft(String(next));
    if (next === position || pending) return;
    setPending(true);
    try {
      const result = await landSaleIdAtResultPositionAction(pathId, from, next);
      if ('error' in result) {
        setDraft(String(position));
        return;
      }
      onNavigate(recordHref(result.id));
    } finally {
      setPending(false);
    }
  }

  return (
    <label className="record-bar-nav-position" aria-live="polite">
      <input
        type="number"
        className="input record-bar-nav-position-input"
        inputMode="numeric"
        min={1}
        max={total}
        value={draft}
        disabled={pending}
        aria-label={`Result position, ${position} of ${total}`}
        onChange={event => setDraft(event.target.value)}
        onBlur={() => setDraft(String(position))}
        onKeyDown={event => {
          if (event.key === 'Enter') {
            event.preventDefault();
            void goToDraft();
          }
        }}
      />
      <span>/ {total}</span>
    </label>
  );
}

/** The Save controls live in the sticky action bar, outside the form, so
 * the form needs a stable id for their `form=` association. */
const FORM_ID = 'record-form';

/** Font Awesome Classic Solid paths (free). */
function FaArrowLeftIcon() {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="12" height="12" fill="currentColor" aria-hidden="true" focusable="false">
      {/* Font Awesome Free v7.3.1 by @fontawesome - https://fontawesome.com License - https://fontawesome.com/license/free Copyright 2026 Fonticons, Inc. */}
      <path d="M9.4 233.4c-12.5 12.5-12.5 32.8 0 45.3l160 160c12.5 12.5 32.8 12.5 45.3 0s12.5-32.8 0-45.3L109.3 288 480 288c17.7 0 32-14.3 32-32s-14.3-32-32-32l-370.7 0 105.4-105.4c12.5-12.5 12.5-32.8 0-45.3s-32.8-12.5-45.3 0l-160 160z" />
    </svg>
  );
}

function FaChevronLeftIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 320 512" width="11" height="11" fill="currentColor" focusable="false">
      <path d="M41.4 233.4c-12.5 12.5-12.5 32.8 0 45.3l160 160c12.5 12.5 32.8 12.5 45.3 0s12.5-32.8 0-45.3L109.3 256 246.6 118.6c12.5-12.5 12.5-32.8 0-45.3s-32.8-12.5-45.3 0l-160 160z" />
    </svg>
  );
}

function FaAngleRightIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 320 512" width="11" height="11" fill="currentColor" focusable="false">
      <path d="M278.6 233.4c12.5 12.5 12.5 32.8 0 45.3l-160 160c-12.5 12.5-32.8 12.5-45.3 0s-12.5-32.8 0-45.3L210.7 256 73.4 118.6c-12.5-12.5-12.5-32.8 0-45.3s32.8-12.5 45.3 0l160 160z" />
    </svg>
  );
}

function recordDetailsHref(path: SalesPath, id: string, from?: string) {
  return from ? `${path.basePath}/${id}?from=${encodeURIComponent(from)}` : `${path.basePath}/${id}`;
}

function OptionalForm({
  action,
  nextHref,
  onDirty,
  children,
}: {
  action?: (formData: FormData) => void;
  nextHref?: string | null;
  onDirty?: () => void;
  children: ReactNode;
}) {
  if (!action) return children;
  return (
    <form id={FORM_ID} action={action} onInput={onDirty} onChange={onDirty}>
      {nextHref ? <input type="hidden" name="next" value={nextHref} /> : null}
      {children}
    </form>
  );
}

export function RecordDetails({
  path,
  record,
  from,
  canEdit,
  canDelete = false,
  prevId = null,
  nextId = null,
  resultPosition = null,
  resultTotal = 0,
  hiddenFieldIds = [],
  fieldOrder = [],
  fieldDividers = [],
  recordImagePlacement = DEFAULT_RECORD_IMAGE_PLACEMENT,
  imageSignedUrls = {},
  usernameSuggestions = [],
}: {
  path: SalesPath;
  record: LandSale;
  from?: string;
  canEdit: boolean;
  canDelete?: boolean;
  prevId?: string | null;
  nextId?: string | null;
  resultPosition?: number | null;
  resultTotal?: number;
  hiddenFieldIds?: string[];
  fieldOrder?: string[];
  fieldDividers?: FieldDivider[];
  recordImagePlacement?: RecordImagePlacement;
  imageSignedUrls?: Record<string, string>;
  usernameSuggestions?: string[];
}) {
  if (!canEdit) {
    return (
      <RecordDetailsForm
        path={path}
        record={record}
        from={from}
        canEdit={false}
        canDelete={canDelete}
        prevId={prevId}
        nextId={nextId}
        resultPosition={resultPosition}
        resultTotal={resultTotal}
        hiddenFieldIds={hiddenFieldIds}
        fieldOrder={fieldOrder}
        fieldDividers={fieldDividers}
        recordImagePlacement={recordImagePlacement}
        imageSignedUrls={imageSignedUrls}
        usernameSuggestions={usernameSuggestions}
      />
    );
  }
  return (
    <BoundRecordDetailsForm
      key={record.id}
      path={path}
      record={record}
      from={from}
      canDelete={canDelete}
      prevId={prevId}
      nextId={nextId}
      resultPosition={resultPosition}
      resultTotal={resultTotal}
      hiddenFieldIds={hiddenFieldIds}
      fieldOrder={fieldOrder}
      fieldDividers={fieldDividers}
      recordImagePlacement={recordImagePlacement}
      imageSignedUrls={imageSignedUrls}
      usernameSuggestions={usernameSuggestions}
    />
  );
}

function BoundRecordDetailsForm({
  path,
  record,
  from,
  canDelete,
  prevId,
  nextId,
  resultPosition,
  resultTotal,
  hiddenFieldIds,
  fieldOrder,
  fieldDividers,
  recordImagePlacement,
  imageSignedUrls,
  usernameSuggestions,
}: {
  path: SalesPath;
  record: LandSale;
  from?: string;
  canDelete: boolean;
  prevId: string | null;
  nextId: string | null;
  resultPosition: number | null;
  resultTotal: number;
  hiddenFieldIds: string[];
  fieldOrder: string[];
  fieldDividers: FieldDivider[];
  recordImagePlacement: RecordImagePlacement;
  imageSignedUrls: Record<string, string>;
  usernameSuggestions: string[];
}) {
  const [state, formAction, pending] = useActionState(updateLandSale.bind(null, path.id, record.id), initialState);
  return (
    <RecordDetailsForm
      path={path}
      record={record}
      from={from}
      canEdit
      canDelete={canDelete}
      prevId={prevId}
      nextId={nextId}
      resultPosition={resultPosition}
      resultTotal={resultTotal}
      state={state}
      formAction={formAction}
      pending={pending}
      hiddenFieldIds={hiddenFieldIds}
      fieldOrder={fieldOrder}
      fieldDividers={fieldDividers}
      recordImagePlacement={recordImagePlacement}
      imageSignedUrls={imageSignedUrls}
      usernameSuggestions={usernameSuggestions}
    />
  );
}

function VerifiedByControl({ initialValue, options }: { initialValue: string; options: string[] }) {
  const [value, setValue] = useState(initialValue);
  return (
    <>
      <input type="hidden" name={VERIFIED_BY_COLUMN} value={value} />
      <SearchSuggestCombobox
        id={fieldInputId(VERIFIED_BY_COLUMN)}
        value={value}
        options={options}
        ariaLabel="Verified By"
        onChange={setValue}
      />
    </>
  );
}

function FieldControl({
  header,
  record,
  editing,
  usernameSuggestions,
}: {
  header: string;
  record: LandSale;
  editing: boolean;
  usernameSuggestions: string[];
}) {
  const id = fieldInputId(header);
  const kind = appColumnType(header);
  const flagged = header === 'Sale Date' ? flaggedSaleDateRaw(record) : undefined;
  const displayValue = flagged
    ?? (() => {
      const formatted = formatCatalogValue(header, record.columns[header]);
      return formatted === '—' ? '' : formatted;
    })();

  if (!editing) {
    return (
      <>
        <input
          className="input"
          readOnly
          tabIndex={-1}
          value={displayValue || '—'}
        />
        {flagged && (
          <span className="record-flag" title={`Unrecognized date from import: "${flagged}". Flagged for review.`}>
            <TriangleAlert size={14} strokeWidth={1.5} />
            Unrecognized date from import
          </span>
        )}
      </>
    );
  }
  if (header === VERIFIED_BY_COLUMN) {
    return <VerifiedByControl initialValue={displayValue} options={usernameSuggestions} />;
  }
  if (kind === 'boolean') {
    const current = record.columns[header];
    const selected = current === true ? 'Yes' : current === false ? 'No' : '';
    return (
      <select id={id} name={header} className="input" defaultValue={selected} style={{ cursor: 'pointer' }}>
        <option value=""></option>
        <option value="Yes">Yes</option>
        <option value="No">No</option>
      </select>
    );
  }
  return (
    <input
      id={id}
      name={header}
      type="text"
      className="input"
      defaultValue={kind === 'number' && appOnlyField(header) ? String(record.columns[header] ?? '') : displayValue}
      inputMode={kind === 'number' ? 'decimal' : undefined}
      placeholder={kind === 'date' ? 'MM/DD/YYYY' : undefined}
      aria-label={kind === 'date' ? `${fieldLabel(header)} (MM/DD/YYYY)` : undefined}
    />
  );
}

function samePagePath(href: string): boolean {
  try {
    const url = new URL(href, window.location.origin);
    const next = url.pathname + url.search + url.hash;
    const current = window.location.pathname + window.location.search + window.location.hash;
    return next === current;
  } catch {
    return true;
  }
}

export function RecordDetailsForm({
  path,
  record,
  from,
  canEdit,
  canDelete = false,
  createMode = false,
  prevId = null,
  nextId = null,
  resultPosition = null,
  resultTotal = 0,
  state = null,
  formAction,
  pending = false,
  hiddenFieldIds = [],
  fieldOrder = [],
  fieldDividers = [],
  recordImagePlacement = DEFAULT_RECORD_IMAGE_PLACEMENT,
  imageSignedUrls = {},
  usernameSuggestions = [],
}: {
  path: SalesPath;
  record: LandSale;
  from?: string;
  canEdit: boolean;
  canDelete?: boolean;
  createMode?: boolean;
  prevId?: string | null;
  nextId?: string | null;
  resultPosition?: number | null;
  resultTotal?: number;
  state?: CreateFormState;
  formAction?: (formData: FormData) => void;
  pending?: boolean;
  hiddenFieldIds?: string[];
  fieldOrder?: string[];
  fieldDividers?: FieldDivider[];
  recordImagePlacement?: RecordImagePlacement;
  imageSignedUrls?: Record<string, string>;
  usernameSuggestions?: string[];
}) {
  const router = useRouter();
  const hidden = new Set(hiddenFieldIds);
  const rows = fieldDisplayRows(resultColumns({ pathId: path.id }), fieldOrder, fieldDividers);
  const pages = buildRecordDisplayPages(rows, hidden);
  const tabbedPages = pages.filter(page => page.title !== null);
  const imageInTab = recordImagePlacement === 'tab';
  const navTabs = [
    ...tabbedPages.map(page => ({ id: page.id, title: page.title as string })),
    ...(imageInTab
      ? [{ id: RECORD_PHOTOS_PAGE_ID, title: RECORD_PHOTOS_PAGE_TITLE }]
      : []),
  ];
  const editing = canEdit || createMode;
  const [activePage, setActivePage] = useState(navTabs[0]?.id ?? '');

  const imageField = (
    <RecordImageField
      pathId={path.id}
      recordId={record.id}
      initialImages={record.recordImages ?? []}
      imageSignedUrls={imageSignedUrls}
      canEdit={editing}
    />
  );
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [leavePrompt, setLeavePrompt] = useState<string | null>(null);
  const [nextHref, setNextHref] = useState<string | null>(null);
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  const backToSearchHref = from ? `${path.basePath}?${from}` : path.basePath;

  const address = visibleField('Property Address', hidden)
    ? toInputString(record.columns['Property Address'])
    : '';
  const city = visibleField('Property City', hidden)
    ? toInputString(record.columns['Property City'])
    : '';
  const stateName = visibleField('Property State', hidden)
    ? toInputString(record.columns['Property State'])
    : '';
  const county = visibleField('Property County', hidden)
    ? toInputString(record.columns['Property County'])
    : '';
  const location = [city, stateName].filter(Boolean).join(', ');
  const subtitle = [county ? `${county} County` : '', location]
    .filter(Boolean)
    .join(' · ');

  useEffect(() => {
    if (!editing) return;

    function onBeforeUnload(event: BeforeUnloadEvent) {
      if (!dirtyRef.current) return;
      event.preventDefault();
      event.returnValue = '';
    }

    function onDocumentClick(event: MouseEvent) {
      if (!dirtyRef.current) return;
      if (event.defaultPrevented) return;
      if (event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;

      const target = event.target;
      if (!(target instanceof Element)) return;
      const anchor = target.closest('a[href]');
      if (!(anchor instanceof HTMLAnchorElement)) return;
      if (anchor.target === '_blank' || anchor.hasAttribute('download')) return;

      const href = anchor.getAttribute('href');
      if (!href || href.startsWith('#')) return;

      let url: URL;
      try {
        url = new URL(href, window.location.origin);
      } catch {
        return;
      }
      if (url.origin !== window.location.origin) return;

      const next = url.pathname + url.search + url.hash;
      if (samePagePath(next)) return;

      event.preventDefault();
      event.stopPropagation();
      setLeavePrompt(next);
    }

    window.addEventListener('beforeunload', onBeforeUnload);
    document.addEventListener('click', onDocumentClick, true);
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      document.removeEventListener('click', onDocumentClick, true);
    };
  }, [editing]);

  function attemptLeave(href: string) {
    if (!editing || !dirty) {
      router.push(href);
      return;
    }
    setLeavePrompt(href);
  }

  function handleLeaveDiscard() {
    const href = leavePrompt;
    setLeavePrompt(null);
    setDirty(false);
    if (href) router.push(href);
  }

  function handleLeaveSave() {
    if (!leavePrompt || !formAction) return;
    flushSync(() => {
      setNextHref(leavePrompt);
      setLeavePrompt(null);
    });
    const form = document.getElementById(FORM_ID);
    if (form instanceof HTMLFormElement) form.requestSubmit();
  }

  async function handleDelete() {
    setDeleting(true);
    setDeleteError(null);
    const result = await deleteLandSale(path.id, record.id);
    setDeleting(false);
    if (result?.error) {
      setDeleteError(result.error);
      return;
    }
  }

  return (
    <>
      <div className="record-bar">
        {editing ? (
          <button type="button" className="record-bar-back" onClick={() => attemptLeave(backToSearchHref)}>
            <FaArrowLeftIcon />
            {path.label}
          </button>
        ) : (
          <Link href={backToSearchHref} className="record-bar-back">
            <FaArrowLeftIcon />
            {path.label}
          </Link>
        )}
        <div className="record-bar-nav" role="navigation" aria-label="Adjacent records">
          {!createMode && (
            <>
              <button
                type="button"
                className="record-bar-nav-btn"
                disabled={!prevId}
                onClick={() => prevId && attemptLeave(recordDetailsHref(path, prevId, from))}
              >
                <FaChevronLeftIcon />
                Previous
              </button>
              {resultPosition != null && resultTotal > 0 && (
                <RecordResultPositionInput
                  pathId={path.id}
                  from={from}
                  position={resultPosition}
                  total={resultTotal}
                  onNavigate={href => attemptLeave(href)}
                  recordHref={id => recordDetailsHref(path, id, from)}
                />
              )}
              <button
                type="button"
                className="record-bar-nav-btn"
                disabled={!nextId}
                onClick={() => nextId && attemptLeave(recordDetailsHref(path, nextId, from))}
              >
                Next
                <FaAngleRightIcon />
              </button>
            </>
          )}
        </div>
        <div className="record-bar-actions">
          {editing && (
            <>
              {createMode && (
                <Button type="button" variant="secondary" onClick={() => attemptLeave(path.basePath)} disabled={pending}>
                  Cancel
                </Button>
              )}
              <Button
                type="submit"
                variant="primary"
                form={FORM_ID}
                disabled={!dirty || pending}
                onClick={() => setNextHref(null)}
              >
                {pending ? 'Saving…' : 'Save'}
              </Button>
            </>
          )}
        </div>
      </div>

      <main className="record-page">
        <div className="record-col">
          <OptionalForm
            action={formAction}
            nextHref={nextHref}
            onDirty={editing ? () => setDirty(true) : undefined}
          >
            {from && <input type="hidden" name="from" value={from} />}

            <div className="record-head">
              {createMode ? (
                <>
                  <h1>Add {path.label} Record</h1>
                  <p className="sub">Manually enter a comp not covered by CSV import.</p>
                </>
              ) : (
                <>
                  <h1>{address || location || `${path.label} Record`}</h1>
                  {subtitle && <p className="sub">{subtitle}</p>}
                </>
              )}
            </div>

            {!imageInTab && imageField}

            {navTabs.length > 0 && (
              <div className="record-tabs" role="tablist" aria-label="Record pages">
                {navTabs.map(page => (
                  <button
                    key={page.id}
                    type="button"
                    role="tab"
                    id={`record-tab-${page.id}`}
                    aria-selected={page.id === activePage}
                    aria-controls={`record-sheet-${page.id}`}
                    className="record-tab"
                    onClick={() => setActivePage(page.id)}
                  >
                    {page.title}
                  </button>
                ))}
              </div>
            )}

            {pages.map(page => (
              <section
                key={page.id}
                id={`record-sheet-${page.id}`}
                role={page.title === null ? undefined : 'tabpanel'}
                aria-labelledby={page.title === null ? undefined : `record-tab-${page.id}`}
                className="record-panel"
                hidden={page.title !== null && page.id !== activePage}
                onInvalidCapture={() => {
                  if (page.title !== null && page.id !== activePage) {
                    flushSync(() => setActivePage(page.id));
                  }
                }}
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
                      <div key={item.column.key} className="record-field record-span-4">
                        <label htmlFor={editing ? fieldInputId(item.column.key) : undefined}>{item.column.label}</label>
                        <FieldControl header={item.column.key} record={record} editing={editing} usernameSuggestions={usernameSuggestions} />
                      </div>
                    )
                  ))}
                </div>

              </section>
            ))}

            {imageInTab && (
              <section
                id={`record-sheet-${RECORD_PHOTOS_PAGE_ID}`}
                role="tabpanel"
                aria-labelledby={`record-tab-${RECORD_PHOTOS_PAGE_ID}`}
                className="record-panel"
                hidden={activePage !== RECORD_PHOTOS_PAGE_ID}
                onInvalidCapture={() => {
                  if (activePage !== RECORD_PHOTOS_PAGE_ID) {
                    flushSync(() => setActivePage(RECORD_PHOTOS_PAGE_ID));
                  }
                }}
              >
                <div className="record-panel-title">
                  <h2>{RECORD_PHOTOS_PAGE_TITLE}</h2>
                </div>
                {imageField}
              </section>
            )}

            {editing && state?.message && (
              <div className="record-error" style={{ marginBottom: 'var(--space-4)' }}>{state.message}</div>
            )}
            {deleteError && (
              <div className="record-error" style={{ marginBottom: 'var(--space-4)' }}>{deleteError}</div>
            )}

          </OptionalForm>
          {canDelete && !createMode && (
            <button type="button" className="record-delete" onClick={() => setConfirmDelete(true)}>
              Delete Record
            </button>
          )}
        </div>
      </main>

      <Dialog
        open={leavePrompt !== null}
        onClose={() => setLeavePrompt(null)}
        title="Unsaved changes"
        actions={
          <>
            <button type="button" className="btn btn-ghost" onClick={handleLeaveDiscard} disabled={pending}>
              Discard
            </button>
            <Button variant="primary" onClick={handleLeaveSave} disabled={pending}>
              {pending ? 'Saving…' : 'Save'}
            </Button>
          </>
        }
      >
        <p style={{ fontSize: 14, color: 'var(--color-text)', margin: 0 }}>
          You have unsaved changes. Would you like to save them?
        </p>
      </Dialog>

      <Dialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title="Delete this record?"
        actions={
          <>
            <button type="button" className="btn btn-ghost" onClick={() => setConfirmDelete(false)} disabled={deleting}>
              Cancel
            </button>
            <Button variant="primary" onClick={handleDelete} disabled={deleting}>
              {deleting ? 'Deleting…' : 'Delete'}
            </Button>
          </>
        }
      >
        <p style={{ fontSize: 14, color: 'var(--color-text)', margin: 0 }}>
          This cannot be undone. The record is removed from the database.
        </p>
      </Dialog>
    </>
  );
}
