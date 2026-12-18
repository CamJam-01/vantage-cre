<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Engineering guide

**[`README.md`](README.md) is the single source of truth for *what* this product is, who it serves, and what is in or out of scope.** Read it before this file and before writing code. This file covers *how* to build here: architecture, constraints, and conventions. Where this file and the README appear to disagree about intent, the README wins and the disagreement is a defect in this file — fix it.

**If a request asks for something the README does not already describe as built, that is a scope question, not an implementation question.** Stop and confirm before writing code, and if the expansion is agreed, amend the README as part of the same change. The procedure is in README §5, "Changing this scope."

Section references below like "README §6.1" point into that document.

---

## 1. Stack

| | |
| --- | --- |
| Framework | Next.js **16.3** (App Router) |
| UI | React **19.2** |
| Language | TypeScript **6.0**, `strict` |
| Validation | Zod **4** |
| Data | Supabase — Postgres + Auth + Storage (`@supabase/ssr` 0.12, `@supabase/supabase-js` 2.x) |
| Icons | `lucide-react` |
| Host | Vercel |

`package.json` pins every dependency to `latest`. The versions above are what is currently installed — **check the installed version before relying on any API**, and do not assume a lockfile-stable world.

### Next 16 facts that contradict older training data

Confirm anything else against `node_modules/next/dist/docs/`, not memory.

- **Middleware is now Proxy.** The root file is `proxy.ts`, exporting `proxy()` plus a `config.matcher`. One per project. (`01-app/01-getting-started/16-proxy.md`)
- **`params` and `searchParams` are Promises.** Await them in every page and layout.
- **Cache Components is off** — `cacheComponents` is not set in `next.config.ts`, so the previous caching model applies. **Do not add `use cache` or `cacheLife` to this codebase.** Every screen renders per-user, per-request, authenticated data; caching it is a correctness and privacy bug, not an optimization. If Cache Components is ever adopted, every data path here is uncached-and-streamed by default.
- Docs are bundled and version-matched at `node_modules/next/dist/docs/`. No network lookup needed.

---

## 2. Architecture

### 2.1 Layers, and the one dependency rule

```
lib/                    pure domain logic — the product's actual rules
  └ lib/supabase/       data access (request-scoped clients)
app/**/page.tsx         Server Components — fetch, authorize, compose
app/**/actions.ts       Server Actions — the entire write path
components/             presentation; 'use client' only at interactive leaves
```

**Dependencies point inward only.** `lib/` never imports from `components/` or `app/`. Nothing outside `lib/supabase/` opens a database connection.

### 2.2 `lib/` is where the product lives

The single most important convention in this repository: **logic that can be a pure function must be a pure function in `lib/`, with a colocated test.** Components render; they do not decide.

Belongs in `lib/`: the field catalog, record ⟷ row mapping, validation, filter encoding/decoding, query-clause construction, arrangement resolution, permission predicates, formatting.

Must never appear in `lib/`: JSX, imports from `components/`, imports from `next/*` beyond types.

The payoff is that the rules in README §6 are testable without a browser, a database, or a render. Preserve that. When you find yourself writing a conditional inside a component that encodes a *domain* rule, it belongs in `lib/` instead.

### 2.3 Server by default

Pages are Server Components. They fetch, authorize, and pass **serializable props** down. `'use client'` goes at interactive leaves — a table, a form, a menu — never on a page or layout unless the entire screen is genuinely interactive.

Fetch independent reads concurrently; the established shape is:

```ts
const [{ data, error }, profile, display] = await Promise.all([...]);
```

### 2.4 The Supabase client boundary

- `lib/supabase/server.ts` — request-scoped, cookie-bound. Server Components and Server Actions **only**.
- `lib/supabase/client.ts` — browser.

Never import the server client into a Client Component. Consider adding `import 'server-only'` to server-only modules; the package is not currently installed, and adding it is a welcome hardening.

**Only the anonymous key is ever used. Row Level Security is the enforcement boundary.** There is no service-role key in this application. Do not introduce one to work around a permissions failure — fix the policy. A service-role key on a request path would silently defeat every access control in the system.

### 2.5 Server Actions are the entire write path

All mutations live in `'use server'` files under `app/**/actions.ts`.

**Every action begins by resolving the caller and checking authorization**, before touching data:

```ts
const denied = await landSaleWriteDeniedMessage(supabase);
if (denied) return { ok: false, error: denied };
```

This is not defensive style; it is required. The Next.js docs are explicit: *"Server Functions are reachable via direct POST requests, not just through your application's UI. Always verify authentication and authorization inside every Server Function."* Disabling a button protects nobody. This is README §6.4, and it is the rule most likely to be quietly broken by a plausible-looking change.

Also:
- Return a typed form-state object for user-correctable failures. Reserve `throw` for genuine faults.
- Write an audit entry after a successful mutation (§3.5).
- `revalidatePath` and/or `redirect` after a successful write.
- `next.config.ts` raises the action body limit to 3 MB for CSV import — keep import payloads within it.

### 2.6 `proxy.ts` is an optimistic gate only

The root proxy redirects unauthenticated requests to `/login` and signed-in users away from signup. The login page checks for an app profile before redirecting to `/search`, so an Auth session with a missing profile can still reach sign-in. The app layout and both sales search sheets redirect missing profiles to sign-in, and the sheets check the profile before reading settings or suggestions. Per the Next docs, Proxy "should not be used as a full session management or authorization solution" — it runs on every route including prefetches, so it must not query the database or make role decisions. Role enforcement happens at the point of execution (§2.5).

### 2.7 The URL is the search state container

A filter set must be fully expressible in the query string, and `encodeFilters` / `decodeFilters` must round-trip losslessly. Decoding is **total**: any malformed, stale, or hand-edited parameter yields a valid filter set, never a thrown error — a bad link renders a page. Resolve decoded criteria against the current per-table filter availability before use; unavailable criteria are ignored without changing the requested URL. Never introduce search state that cannot survive a reload or be pasted to a colleague.

---

## 3. Data rules

The technical expression of README §6. Everything here is testable, and everything here should have a test.

### 3.1 The catalog and the schema are the same thing

**README Appendices A and B are the contracts.** `COSTAR_HEADER_ROW` in `lib/land-sales/costar-fields.ts` is its executable copy and must stay byte-identical to it: **279 header positions, 278 distinct names** (`Sprinklers` at positions 260 and 261; Postgres cannot hold two columns of one name, so both positions share one column).

Land and Improved share 278 distinct stored fields and types, with separate canonical CSV sequences in README §3A. `IMPROVED_COSTAR_HEADER_ROW` matches Appendix B: 280 positions, with duplicate `Sprinklers` and `Average Rental Rate Per kW`. Thread the sales path through template, header validation, data-row parsing, export, and default display order. Provider identities and types remain exact. The approved provider field labels and optional app-only fields in README §3A use `lib/land-sales/app-fields.ts`. The CSV header sequence derives from `costar-fields.ts`.

`land_sales` and `improved_sales` column names are those header strings **verbatim**, spaces, parentheses and all. Consequences:

- Always quote identifiers in queries: `.select('"Secondary Type"')`, `.eq('Property State', v)`.
- Derive provider lists from `COSTAR_HEADER_ROW`. Pass the sales path to `appFieldNames` and its consumers so table-specific DBMS fields appear only where they can be stored. Financing is shared and Net Rental Area (NRA) is Improved-only.
- The original migration asserts its 278 input positions. Apply approved later fields through additive migrations and update the current counts in the contract tests.
- **The catalog is closed.** Adding, removing, renaming, or reordering a header is a contract change requiring a §5 decision, then constant + applicable appendix + tests together, with a migration only when storage changes. Sequence-only changes never require rebuilding a table.

**Carve-outs** — none is a catalog field; none may reach the catalog, the CSV template, or the export:

| | What | Why |
| --- | --- | --- |
| `id` | `uuid` primary key | Row identity; `Comp ID` is not unique. |
| Duplicate headers | `Sprinklers` in both paths; `Average Rental Rate Per kW` also in Improved | One column per name. Import keeps the last value and warns if duplicates differ; export writes it into every matching position. Accepted known lossiness. |
| `_sale_date_raw` | `text` system store | Original text of an unrecognized `Sale Date`. Not a field. |
| `_record_images` | `jsonb` `{ path, caption }[]` | Zero or more photos (`comp-images` bucket). Record UI + `{{ record_image }}` Print embed only — never CSV. |
| `_verified_by` | nullable `text` | One optional **Verified By** value, saved as text; editable by active Editors/Admins with active-profile username suggestions. Field Manager + `{{ verified_by }}`, never CSV. |

Verified By starts visible after Comments in both paths, including saved arrangements that do not yet name it. Explicit Admin placement/visibility wins. Username changes never rewrite stored values.

Any new non-catalog storage column joins that table in README §3A, or it is not added.

**Display never affects storage.** Field visibility, ordering, and record-image placement (`tab` default / `above`) are admin presentation configuration on `result_display_settings`. Hiding a field never drops a column; reordering never reorders the CSV. Export always emits its path's full canonical sequence (Land 279; Improved 280), whatever the arrangement says.

**Required drift guard.** A test must assert that README Appendices A/B and their header constants agree byte-for-byte, and the live `land_sales` / `improved_sales` columns contain their 278 distinct fields plus the system and app-only carve-outs in README §3A. Physical database order is independent of CSV order; names and types must agree, and that `costar-column-types.ts` matches the live Postgres types. Without it, "single source of truth" is aspirational.

### 3.2 Validation

Validation is **per column, driven by the column's type** — `appColumnType` uses the app-only storage type or the provider classification in `costar-column-types.ts`. There is one validation path, and it addresses columns by header name. Never re-validate ad hoc at a call site, and never hand-write rules for a favoured subset of fields.

It is **deliberately forgiving** (README §6.2). Numeric coercion strips currency symbols and separators and yields nothing rather than an error; an unrecognized date yields nothing, with the original text preserved and surfaced as a *warning*. Essentially nothing is required; an empty record is valid.

**Do not "tighten" this schema into rejecting rows.** Rejection is the failure mode it exists to prevent.

Validation runs identically client-side (immediate feedback) and server-side (the client is not trusted). If the two can disagree, that is a bug.

### 3.3 The round trip is the contract

`prepareCsvImport` matches headers against the selected path's CoStar catalog in any order, ignoring case and surrounding whitespace. Both paths map `Ceiling Height` to `Clear Height`. A file with at least one match can import, with unmatched headers listed in a warning. A file with no matches is rejected. Duplicate headers keep the last value and warn when values differ. Use this parser in the preview and in the authorized Server Action. Export emits `costarHeaderRow(path.id)` verbatim.

Report the parser's named skipped headers only after the import writes records. The scoped recording RPC lets active Editors and Admins add observations without giving Editors read access to the queue. It merges sightings across sales paths and preserves each review decision. The Admin action may resolve a pending entry once by ignoring it or queuing a CoStar or DBMS-only proposal. The queue is input to the repository's reviewed schema and deployment workflow.

New Search and the direct import pages share the CSV preview and Server Action. An attachment leaves the draft criteria in place. Search submits the import first so new matching rows are available to the results query. Keep duplicate confirmation and import feedback on the sheet until the user can proceed.

**Any change touching import, export, the catalog, or the schema must be tested in both directions**: a file exported from here re-imports here, and provider data survives unchanged. App-only values stay outside that round trip. This is README §6.1 and it is the system's central constraint.

### 3.4 Resolve the arrangement defensively

Stored configuration and the live catalog drift apart. Configuration naming a field that no longer exists is **dropped**; a field the configuration never mentioned keeps its **catalog position** and follows. Stored JSON is untrusted input — malformed entries are skipped, never thrown on.

Adding a catalog field must never require re-saving the arrangement and must never blank a screen.

### Search filter visibility

`result_display_settings.hidden_filter_keys` is a per-table `text[]` setting,
separate from `hidden_field_keys`, field order, dividers, and image placement.
An empty array enables every displayed results column as a filter. Both the
search sheet and results sidebar use `searchFilterColumns` from
`lib/land-sales/filter-visibility.ts`: filter-hidden and column-hidden keys are
excluded. Only displayed columns appear in Admin Search Filters; disabling all
filters is valid. Preserve the saved filter preference of a temporarily hidden
column without allowing that column to filter results.

At every URL-backed read boundary (search sheets, results, record neighbors and
counts, and result-position actions), run `effectiveSearchFilters` after decoding.
It drops unavailable field filters **and all corresponding legacy parameters**.
Old links must load without error or a redirect solely for hidden criteria;
ignored criteria must not affect SQL, active-filter counts, or selection state.
Do not filter the result columns or record arrangement to hide search controls.

The CoStar text fields in `numeric-search-fields.ts` use numeric projections for Min/Max queries. Stored values and CSV headers keep their provider types. Explicit text filters from older links continue to query the stored text. The search sheet defaults Year Built to text and uses the URL filter kind to restore an applied range.

Results keyword search uses the URL's `q` parameter and the shared results query, including counts and record navigation. The `results_keywords` projection searches enabled display fields without indexing hidden fields or system values.

The filter-settings Server Action authorizes an active Admin, validates against
the current displayed columns, updates **only** filter preferences plus update
metadata, and logs the mutation best-effort. Revalidate the selected table's
search/results/record pages. Field visibility changes must also revalidate the
search page because column visibility constrains eligibility. Existing settings
RLS remains the database authorization boundary.

### 3.5 Audit logging

Every mutation leaves an audit entry. Logging is **best-effort and must never block or fail the operation it describes** — `logAudit` swallows its own errors by design. Do not make it strict.

### 3.6 DOCX merge

README §6.7 is the rule; these are its mechanics.

**Field tags derive from app labels.** `mergeTagName` in `lib/land-sales/merge-tags.ts` lowercases `fieldLabel` and collapses non-alphanumeric runs to underscores. This includes Comments, Grantee, and Grantor. Preserve the original buyer and seller company tags for existing Word templates. Templates use `{{ comments }}` for `Transaction Notes`. `_verified_by` is an app field and produces `{{ verified_by }}`. All provider and app-only fields produce distinct current tags, asserted by a test. Derive the catalog from the provider and app field lists.

**Approved merge-only tags:** `{{ comp_number }}` (1-based position in the merge order; never stored) and `{{ record_image }}` (embeds every entry in `_record_images` into the DOCX via OPC media parts, with captions). Neither enters CSV, field configuration, or `COSTAR_HEADER_ROW`. Any additional computed tag is a README §5 scope decision, not an invitation to generalize a second field model. Image embed logic lives in `lib/land-sales/docx-image.ts`.

**Output Flows are Admin configuration for Print — exactly one per results table.** `docx_output_flows` stores the name and required default template (scoped by `database_key`); ordered rows in `docx_output_flow_rules` store exact catalog field names, `contains` / `equals` / `does_not_equal`, test text, and a routed template. Conditions are case-insensitive text comparisons, evaluated in position order with first match winning. The default handles every non-match. Print resolves the table's sole flow via `tableOutputFlow` — it does not accept a client-chosen flow id. Flow evaluation belongs in pure `lib/land-sales/output-flows.ts`, never as conditionals in the route or component. Active users read flows; active Admins mutate them; creating a second flow for a `database_key` is refused; every template reference uses `on delete restrict`.

**Merged values come from `formatCatalogValue`** — the same function the results table renders cells with, so a document reads as the screen it was selected from. The single deliberate divergence is the blank: a cell shows `—`, a merged tag shows nothing. Changing how a column formats is a `format.ts` change affecting both surfaces, never a merge-side special case.

**The merge reads the full record.** `projectVisibleLandSale` strips hidden columns for the table; the merge route re-fetches by id through `fetchLandSalesByIds` so a hidden field still fills its tag. Display configuration never reaches storage or output (§3.1).

**Word fragments tag text across runs.** A typed `{{ comp_id }}` routinely lands split over several `<w:r><w:t>` elements, so a plain string replace over `document.xml` finds nothing. `lib/land-sales/docx-xml.ts` works on each paragraph's concatenated text and writes each result back into the run where its tag opened, keeping that run's formatting and emptying the fragments the tag spilled into. Anything touching that file needs a test with a deliberately fragmented tag — the naive version passes a single-run test and fails on every real template.

**Structure rules for the combined document.** The body-level `<w:sectPr>` is page setup and must survive exactly once, at the end; records are separated by a page-break paragraph. For a single template, every other package part is repacked untouched. For a routed merge, the Output Flow's default template owns package-wide page setup, headers, footers, styles, numbering, themes, fonts, and relationships; alternate templates contribute body content only and must have compatible supporting parts. `mergeRoutedDocx` checks compatibility and fails visibly rather than emitting broken references. Headers and footers fill from the first selected record, regardless of which body template it routes to.

**Templates and Output Flows are Admin-managed and global.** Template rows live in `docx_templates`, with files in the private `docx-templates` bucket keyed by row id so a rename never moves a file. That bucket restricts `allowed_mime_types` to the `.docx` type alone, so uploads must pass `contentType` explicitly — a browser reporting `application/octet-stream` is otherwise rejected. Output Flow rule replacement is atomic through `save_docx_output_flow`; do not replace it with a delete-then-insert sequence that can strand a partially saved flow.

---

## 4. Migrations

Live in `supabase/migrations/`, named `<timestamp>_<snake_case_description>.sql`.

- **Additive and idempotent**: `add column if not exists`, guarded `do $$ ... $$` blocks for constraints.
- End schema-changing migrations with `notify pgrst, 'reload schema';` so PostgREST picks up the change.
- Explain *why* in a header comment. The existing migrations do this well — match them.
- New tables need RLS policies in the same migration. A table without a policy is either invisible or wide open.
- **Never write a destructive migration** (drop, truncate, non-additive type change) without explicit confirmation.

⚠️ **`supabase/migrations/` is not a complete history.** The `users`, `result_display_settings`, and `audit_log` tables exist live but have no creating migration checked in. Verify against the live schema before concluding a table or column is missing — and do not "restore" one by writing a creating migration.

Note also that migration timestamps are not in dependency order (`20260823015605` predates `20260823220450`, which creates the table the former alters). Read what is actually live rather than replaying the directory.

---

## 5. TypeScript and code conventions

These are observed from the codebase and are consistent — match them rather than importing habits from elsewhere.

**Types**
- `type` aliases only. The repository contains **zero** `interface` declarations across 69 type aliases. Keep it that way.
- **Discriminated unions with an exhaustive default**, the house pattern, used 24 times:
  ```ts
  default: {
    const _exhaustive: never = column;
    return _exhaustive;
  }
  ```
  Use it on every union switch. It turns "someone added a variant" from a runtime surprise into a compile error.
- No `any`. No non-null `!` except the documented environment-variable reads in `lib/supabase/*`.
- Derive types from values (`typeof X[number]`, `z.infer`) rather than restating them.

**Modules**
- Named exports everywhere. The only default exports are Next's required page/layout/error/loading exports — `components/` has none, by design.
- Import via the `@/` alias, not deep relative paths.
- Files `kebab-case.ts`; types `PascalCase`; functions `camelCase`; catalog constants `SCREAMING_SNAKE_CASE`.

**Formatting** — single quotes, semicolons, 2-space indent, trailing commas in multi-line literals. No formatter is configured; match surrounding code.

**Comments** — this codebase's comments are unusually good and are part of its value. They explain *why* and state invariants; they never narrate *what*. Block comments sit above exported functions that carry a rule:

```ts
/** Never blocks import: an unparseable date just comes through as undefined
 * (stored null) — `sale_date_raw` is where the CSV row builder stashes the
 * original text, so the UI can flag the record rather than losing source data. */
```

Match that standard. When you encode a non-obvious decision, say why in one sentence. Do not add comments that restate the code.

---

## 6. UI conventions

The interface is built against the **Industry** design system, which lives entirely in `styles/main.css` — the token sheet plus the component layer, imported once from `app/layout.tsx`. Its rules are requirements, not suggestions (README §6.5).

> The system's original prose guide is no longer checked in. **This section is now the only written record of its rules** — read `styles/main.css` for the tokens and classes, and keep the two in step. If you retune the sheet, update this section in the same change.

**The look:** a wireframe — steel-blue on a light technical ground, Barlow Condensed headings over Barlow body, a modular grid, and cards, figures and buttons framed as blueprint objects. Cards and figures stay transparent line drawings; the primary button is the one solid object on the board, an accent fill that keeps the square corners and the marks.

- Take every color, font, spacing, and radius from its CSS variables. **Never** hard-code a hex, font name, or pixel value the tokens already carry.
- Build from its component classes (`.btn`, `.card`, `.table`, `.field`, `.tag`, `.seg`, `.dialog`) rather than parallel ones.
- Cards, figures, and primary buttons are blueprint objects: the `.blueprint` class. Square corners; no fills on cards.
- Icons are `lucide-react` at `strokeWidth={1.5}`. Never thicker.
- **Tonal ramps**: every role carries `100`–`900` steps on one shared perceptual lightness scale. Use `100`–`300` for tinted fills, hovers and subtle borders, `500` as the role's base, and `700`–`900` for text on tinted fills and pressed states. Prefer a ramp step for tinted colors. When alpha is needed, use `rgba(var(--color-*-rgb), alpha)` from the canonical RGB channel tokens; `color-mix()` serializes as `color(srgb ...)`, which the feedback screenshot renderer cannot parse. Elevation comes from `--shadow-sm/md/lg`, never a hand-rolled `box-shadow`. Danger and warning use `--color-danger-*` and `--color-warning-*`; input fills and paper surfaces use `--color-paper`.
- **Contrast caveat**: the accent-to-ground pair is tuned to ~3:1 — enough for icons, large text and chrome, *not* for body copy. For paragraph-size text in the accent use a deep step (`--color-accent-700`).
- The palette is mono: `--color-accent-2-*` is a machine-derived stand-in that resolves to the same role as the accent. Treat them as one; do not build a two-accent design on it.
- Hover, pressed, `:focus-visible`, and disabled states are built into the system. Do not restyle them per screen. Disabled controls stay fully opaque and use muted ramp steps (never `opacity`) so content behind a filled button cannot show through.
- **Don't**: round cards, figures, or buttons; give cards or figures a surface fill (they are line drawings — the solid accent primary button is the one deliberate exception); drop the registration marks from a framed element; or add decorative color beyond the steel accent.
- **Inline `style={{}}` objects referencing `var(--token)` are the established pattern.** It is fine. Do not introduce Tailwind, CSS-in-JS, or a component library — that would be a stack change, not a refactor.
- Deferred features render **visible, disabled, and titled `"Coming in a later phase"`** (README §5). Do not hide them and do not enable them. The chat composer and Admin **AI Chat** settings follow that rule; the floating chat badge itself stays interactive and only opens the placeholder panel.
- **Chat widget** lives in `components/chat/chat-widget.tsx`, mounted from the authenticated app layout. It is in-repo design-system UI (unlike the third-party feedback widget). It shares `--app-fab-inset` and `--app-fab-size` with `.results-fab-dock` so the chat badge stays inline with the results controls.

---

## 7. Tests

`node:test` with `node:assert/strict`, colocated as `lib/**/*.test.ts`, importing subjects with explicit `.ts` extensions. Tests target pure functions in `lib/` — that is what the layering in §2.2 buys.

Run them with `npm test`. That registers `scripts/resolve-ts.mjs`, which retries failed relative specifiers with `.ts`/`.tsx` and delegates via `next()` so Node can follow the extensionless imports in `lib/` sources. Plain `node --test` without the hook still fails with `ERR_MODULE_NOT_FOUND`; that is the missing import, not a broken change.

`tsconfig.json` excludes `**/*.test.ts`, so type-checking does not cover test files.

Anything in §3 — catalog, mapping, validation, filter encoding, arrangement resolution, round-tripping — should ship with a test, whether or not you can execute it.

---

## 8. Verification

Two checks work out of the box. Run them before reporting work complete:

```bash
npx tsc --noEmit
```

```bash
npx next build
```

Lint:

```bash
npm run lint
```

For anything touching rendering or interaction, verify at runtime against `next dev`. Next 16 forwards browser console errors and warnings to the terminal, and writes the running server's PID/port/URL to `.next/dev/lock` — connect to an existing server rather than starting a duplicate. A dev-server MCP endpoint at `/_next/mcp` reports routes, logs, and compilation issues without a full build.

**Report honestly.** If a check did not run, say so. If it failed, show the output. Never describe work as verified on the strength of a check you skipped.

---

## 9. Git

- Branch from `main` with a typed prefix: `fix/`, `feat/`, `update/`, `chore/`. Kebab-case subject.
- Work merges via pull request.
- **Do not commit or push unless asked.**
- Commit subjects are short, lowercase, imperative, and describe effect (`fix CSV export headers`).
- Committing the Next-managed block in `AGENTS.md` alongside your work is correct — removing it only recreates the change (see the block itself).

---

## 10. Known traps

Specific, earned, and each one has cost time here before:

- **`Comp ID` is not unique.** Many imported rows share `0` or null. Row identity is the separate `id` uuid primary key. Never key, route, or deduplicate on `Comp ID`.
- **`Sprinklers` round-trips lossily.** Two header positions share one column, so an import keeps only the second position's value and export writes that value into both. If the two ever differ in a source file, data is lost. **Accepted known lossiness** — do not "fix" it by adding a column without a §5 decision.
- **Write repository text files as UTF-8.** `README.md` was previously UTF-16 and rendered as garbage in most tooling.
- **Field visibility is global, not per-user** (README §2). A request phrased as "let me hide that column" is an admin configuration change, not a user preference — and if it truly means per-user, it is a scope change to raise, not build.
- **The feedback widget fails silently, twice over.** Its loader configures itself from `document.currentScript.dataset` and simply returns if the site key is missing, and its badge is only appended after a config request that the vendor rejects from any origin not registered against that site key. **Only `https://vantagecre.camjetton.com` is registered, and deliberately so** — the widget does not render on localhost or on Vercel preview URLs, and no badge there is expected rather than a broken tag. Keep the `data-site-key` and `data-position` attributes on the script element itself; a post-load configuration call is not available.
- **The name prefill goes through the widget's public API, not its DOM.** `components/feedback/feedback-name-prefill.tsx` awaits `window.ClientFeedback.ready()` and calls `prefill({ name })`; the widget then re-applies it on open and after each successful send, and leaves a name the visitor edited alone. Do not reintroduce the earlier shadow-DOM approach — reaching into `#submitter-name` now fights the widget's own prefill state. The global is defined by a script injected after hydration, so anything calling it has to wait for it to appear.

---

## 11. Working docs

`docs/` holds written specs and task-by-task plans for past and in-flight work (`specs/` = intent and verification, `plans/` = checkboxed tasks, both dated `YYYY-MM-DD-slug`). Check for a relevant plan before starting substantial work, and follow it if one exists. Adding a spec and plan for non-trivial work is the established practice here.
