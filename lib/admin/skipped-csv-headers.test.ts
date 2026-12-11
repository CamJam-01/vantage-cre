import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseSkippedHeaderDecision } from './skipped-csv-headers.ts';

describe('parseSkippedHeaderDecision', () => {
  const key = 'a'.repeat(64);

  function submission(action: string, destination: string, headerKey = key) {
    const data = new FormData();
    data.set('header_key', headerKey);
    data.set('review', action);
    data.set('destination', destination);
    return parseSkippedHeaderDecision(data);
  }

  it('accepts either queue destination and ignores without a destination', () => {
    assert.deepEqual(submission('add', 'costar'), { key, disposition: 'queued_costar' });
    assert.deepEqual(submission('add', 'dbms'), { key, disposition: 'queued_dbms' });
    assert.deepEqual(submission('ignore', ''), { key, disposition: 'ignored' });
  });

  it('rejects invalid destinations, unknown actions, and malformed keys', () => {
    assert.equal(submission('add', ''), null);
    assert.equal(submission('add', 'improved'), null);
    assert.equal(submission('publish', 'costar'), null);
    assert.equal(submission('ignore', '', 'Sale Method'), null);
  });
});
