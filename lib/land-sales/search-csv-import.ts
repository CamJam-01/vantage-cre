import type { ImportOutcome } from './csv';

/** Search reads after the import so newly saved records can match. Keep the
 * form in place if the user needs to act or see feedback unavailable at preview. */
export function searchAfterCsvImport(outcome: ImportOutcome, previewWarnings: readonly string[]): boolean {
  if (outcome.awaitingConfirmation || outcome.headerError || outcome.rowErrors?.length) return false;
  const seenWarnings = new Set(previewWarnings);
  return outcome.warnings?.every(warning => seenWarnings.has(warning)) ?? true;
}
