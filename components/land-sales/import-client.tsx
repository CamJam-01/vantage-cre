'use client';

import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { Blueprint } from '@/components/ui/blueprint';
import { Button } from '@/components/ui/button';
import { CsvImportFile, CsvTemplateButton, useCsvImport } from '@/components/land-sales/csv-import-file';
import type { SalesPath } from '@/lib/land-sales/sales-path';

export function ImportLandSalesClient({ path }: { path: SalesPath }) {
  const csv = useCsvImport(path);
  const { ready, outcome, importing, runImport, clearFile } = csv;
  const awaiting = Boolean(outcome?.awaitingConfirmation);
  const finished = Boolean(outcome && !outcome.awaitingConfirmation);
  const importCount = awaiting ? outcome?.freshCount ?? 0 : ready?.count ?? 0;
  const importNoun = awaiting ? 'non-duplicate' : 'record';

  return (
    <>
      <div className="record-bar">
        <Link href={path.basePath} className="record-bar-back">
          <ArrowLeft size={14} strokeWidth={1.5} aria-hidden />
          Back
        </Link>
      </div>
      <main style={{
        flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center',
        padding: 'var(--space-8) var(--space-6) calc(var(--space-8) * 3)', boxSizing: 'border-box',
        background: 'var(--color-accent-2-100)',
      }}>
        <div style={{ width: '100%', maxWidth: 760 }}>
          <div className="record-head">
            <h1>Import {path.label} CSV</h1>
            <p className="sub">Matching CoStar headers import in any order. “Ceiling Height” imports as “Clear Height”.</p>
            <CsvTemplateButton path={path} />
          </div>
          <Blueprint elevation="sm" style={{ padding: 'var(--space-6)', background: 'var(--color-paper)' }}>
            <CsvImportFile csv={csv} label="CSV file" />
            {ready && !finished && (
              <div style={{ display: 'flex', gap: 'var(--space-3)', flexWrap: 'wrap' }}>
                <Button type="button" variant="primary" onClick={() => void runImport(awaiting)}
                  disabled={importing || importCount === 0}>
                  {importing ? 'Importing…' : `Import ${importCount} ${importNoun}${importCount === 1 ? '' : 's'}`}
                </Button>
                <Button type="button" variant="secondary" onClick={clearFile} disabled={importing}>
                  Cancel
                </Button>
              </div>
            )}
            {finished && <Link href={path.basePath} className="btn btn-primary">Back to results</Link>}
          </Blueprint>
        </div>
      </main>
    </>
  );
}
