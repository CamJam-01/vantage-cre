'use client';

import { useActionState } from 'react';
import {
  reviewSkippedHeader, type SkippedHeaderReviewState,
} from '@/app/(app)/admin/database-manager/skipped-csv-headers/actions';
import { Button } from '@/components/ui/button';

const initialState: SkippedHeaderReviewState = null;

export function SkippedHeaderReviewForm({ headerKey, headerName }: { headerKey: string; headerName: string }) {
  const [state, formAction, pending] = useActionState(reviewSkippedHeader, initialState);

  return (
    <form action={formAction}>
      <input type="hidden" name="header_key" value={headerKey} />
      <fieldset disabled={pending} style={{
        display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 'var(--space-2)',
        padding: 0, margin: 0, border: 0, minWidth: 0,
      }}>
        <select
          name="destination"
          className="input"
          style={{ width: 'auto', maxWidth: '100%' }}
          aria-label={`Field type for ${headerName}`}
          defaultValue=""
          required
        >
          <option value="" disabled>Choose field type</option>
          <option value="costar">Permanent CoStar field</option>
          <option value="dbms">DBMS-only field</option>
        </select>
        <Button type="submit" variant="primary" name="review" value="add" aria-label={`Add ${headerName}`}>
          Add
        </Button>
        <Button type="submit" name="review" value="ignore" formNoValidate aria-label={`Ignore ${headerName}`}>
          Ignore
        </Button>
      </fieldset>
      {pending && <p role="status">Saving decision…</p>}
      {state?.error && <p className="record-error" role="alert">{state.error}</p>}
    </form>
  );
}
