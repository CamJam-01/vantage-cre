import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { searchAfterCsvImport } from './search-csv-import.ts';

describe('search after a CSV import', () => {
  it('continues after the write succeeds with warnings already shown in the preview', () => {
    const warnings = ['Skipped CSV headers: “Extra Field”.'];
    assert.equal(searchAfterCsvImport({ inserted: 2, warnings }, warnings), true);
    assert.equal(searchAfterCsvImport({ inserted: 1 }, []), true);
  });

  it('keeps the sheet open for duplicates, write errors and new warnings', () => {
    assert.equal(searchAfterCsvImport({ awaitingConfirmation: true, freshCount: 1 }, []), false);
    assert.equal(searchAfterCsvImport({ inserted: 1, rowErrors: ['Partial import'] }, []), false);
    assert.equal(searchAfterCsvImport({ headerError: 'Invalid CSV' }, []), false);
    assert.equal(searchAfterCsvImport({ inserted: 1, warnings: ['Tracking failed'] }, []), false);
  });
});
