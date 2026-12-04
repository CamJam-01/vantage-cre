# Optional sales fields plan

- [x] Confirm the app-only scope and reuse of Land SF Net and Corner.
- [x] Register the 25 fields and reuse record entry, display, and typed filters.
- [x] Add the shared nullable-column migration and document the CSV boundary.
- [x] Verify both CSV round trips, typed record mapping, and migration parity.
- [x] Verify all 25 nullable columns in the live schema and all 25 editable
  inputs in the local record forms for both sales paths.

All 393 tests, TypeScript, and the production build passed. Repo-wide lint
still reports five existing errors and four warnings. Browser checks stopped
before saving a live comp.
