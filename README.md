# Bowery Valuation DBMS

> **Read this before changing anything.** This document defines *what this
> product is and what it is for*, independent of how it is built. It is the
> authority on purpose, scope, vocabulary, and the rules a change must not
> break. `AGENTS.md` / `CLAUDE.md` carry the technical conventions; where the
> two disagree about *intent*, this file wins.
>
> It is also a **living document**. Scope is expected to change; what is not
> expected is scope changing without this file changing with it. See
> §5 "Changing this scope" before building anything it does not describe.

---

## 1. What this is

An internal database of **real estate comparables** for a commercial appraisal
practice.

An appraiser valuing a property needs evidence: recent transactions of similar
properties in a similar market. Those transactions are called *comps*. This
application is where the practice keeps its comps, and where an appraiser goes
to pull the handful that support a specific valuation.

The product exists to serve one loop, repeated many times a day:

> **Ingest** a body of market transactions → **narrow** it to the comps relevant
> to the property being valued → **inspect and correct** individual records →
> **export** the chosen set so it can be carried into an appraisal report.

Everything in the codebase is in service of that loop. A feature that does not
make that loop faster, more accurate, or more trustworthy is out of scope.

**This is not a system of record.** The authoritative source for most records is
an external commercial market-data provider. This application holds a working
copy the practice can filter, correct, annotate, and organize to its own taste.
That framing drives most of the design rules in §6.

---

## 2. Who uses it

A single firm. One shared corpus of records; no customer separation, no
workspaces, no per-user data partitioning. Everyone signed in is looking at the
same database.

Users are distinguished only by **role**:

| Role | Can do |
| --- | --- |
| **Viewer** | Search, read records, export a selection. Cannot change data. |
| **Editor** | Everything a Viewer can, plus create records (one at a time or in bulk) and edit existing ones. |
| **Admin** | Everything an Editor can, plus delete records, manage users and roles, and define the field configuration (§3) that everyone else sees. |

A user may additionally be **suspended**, which revokes write ability
regardless of role.

Two consequences worth stating plainly, because they are easy to get wrong:

- **Role is an authorization boundary, not a UI preference.** Hiding a button is
  a courtesy. Every operation that changes data must independently verify the
  caller's role at the point of execution. Assume any write path can be invoked
  directly, without the UI.
- **Admin configuration is global.** When an Admin changes how fields are
  arranged, it changes for every user. There is no personal view. If a change
  request sounds like "let each user pick…", it is a scope change, not a bug.

---

## 3. Vocabulary

These terms have precise meanings here. Use them; do not invent synonyms.

**Record / comp**
: One observed transaction. The unit of everything — search returns records,
  export emits records, a detail screen shows one record.

**Database (category)**
: A family of comps that share a shape. The intended set is **Sales**,
  **Rentals**, **Expenses**, and **Costs**. Only *Sales* exists as real data.

**Property-type path**
: Within Sales, a further split by what was transacted: **Land**, **Improved**,
  **Ground Leases**. Land and Improved are built; they share the CoStar sales
  catalog and keep separate tables and arrangements. Ground Leases is still
  deferred. `Sales → Land` remains the reference implementation for paths whose
  catalog is not yet known.

**Field**
: One named attribute of a record. **Provider fields retain their CoStar header strings in storage and CSV.**
  **Comments**, **Grantee**, and **Grantor** are provider field labels in the app
  (§3A). App-only fields are optional sales annotations stored outside
  the CoStar catalog. The provider catalog
  is *large* (278 distinct names; 279 Land positions and 280 Improved positions) because it is inherited
  wholesale from the provider's export format rather than designed here. Most
  fields are empty on most records. That is expected and must not be
  "cleaned up." The catalog is **closed**: see §3A.

**Skipped CSV Headers**
: The Admin list of named headers skipped by a sales import that saved records.
  **Ignore** dismisses the header. **Add** queues it for review and deployment
  as a permanent CoStar field or a DBMS-only field.

**Field configuration (the *arrangement*)**
: The Admin-owned, global answer to which fields are **visible**, in what
  **order**, how they are **divided** into pages and groups on the record
  screen, and where the **record image** sits (Photos tab by default, or above
  the details sheet). It is stored data, not code. One arrangement per
  database.

**Search filter configuration**
: Admin-owned filter visibility for one results table, configured separately for
  Land and Improved Sales in **Search Filters** under that table's field
  configuration. A filter can appear only if its column is displayed in the
  results table. Hiding a filter does not hide the column or change any record
  data, record form, CSV, or merge tag.

**Divider**
: A labeled break in the arrangement that holds no data of its own. A **page**
  divider starts a new tab on the record screen; a **group** divider titles a
  section within a page. Admins can lock a divider so reordering it moves its
  fields together, including hidden fields. A locked page also moves its groups.

**Merge template**
: A Word `.docx` file an Admin has uploaded and named, used to turn selected
  records into a document. Templates are global, like the arrangement — there is
  one shared set per database, not one per user.

**Merge tag**
: The placeholder a template writes to pull in a field's value, in the form
  `{{ comp_id }}`. A tag names a field by its
  app label — mechanically lowercased with non-alphanumeric runs collapsed
  to underscores. Comments uses `{{ comments }}` and Verified By uses
  `{{ verified_by }}`. Field tags are *derived* from the app field sequence
  and labels, never written down separately (§6.1, §6.7).

**Merge sequence tag**
: `{{ comp_number }}`, a merge-only tag. It resolves to the selected record's
  1-based position in each generated document, resets for every merge, and is
  never stored or presented as a database field (§6.1, §6.7).

**Record images**
: Zero or more photos per sales record, each with an optional caption, stored
  outside the CoStar catalog and CSV. On the record screen they live in a
  **Photos** tab by default; Admin field configuration may move them above the
  details sheet. Print embeds every photo (with captions) when the template
  uses `{{ record_image }}` (§3A carve-outs, §6.7).

**Output Flow**
: A named, Admin-owned DOCX output such as **Land Comps**. Each results table
  has exactly one. It has one required default template and an ordered list of
  field conditions that may route each selected record to another saved
  template. **Print** uses that flow automatically; appraisers never pick a
  flow or its implementation templates (§6.7).

**Print**
: The Viewer action that turns the selected result rows into one Word `.docx`
  via the table's Output Flow. Same permission as CSV export; a deliverable,
  not the provider format (§4 spine step 6, §6.7).

**Feedback widget**
: The hosted, third-party panel behind the "Feedback" badge in the corner of
  every page. It belongs to a separate service; this application only loads it
  and tells it what name to start its "Name" field with. It is not part of the
  comp loop, holds no records, and is never a place to put product
  functionality (§5).

**Chat widget**
: The design-system floating badge (speech bubble) on signed-in app pages. It
  opens a placeholder message panel. Connecting a live AI chat service, and the
  Admin settings that will configure it, are deferred (§5).

**The provider format**
: The CoStar CSV export — a fixed, ordered header row. It is simultaneously the
  field catalog, the database columns, the import contract, and the export
  contract. See §3A and §6.1; this is the single most load-bearing fact about
  the system.

---

## 3A. The field catalog — closed and canonical

**Each sales path has its own exact CoStar CSV sequence.** Appendix A defines
Land (279 positions); Appendix B defines Improved (280 positions), based on
`Costar Improved Sales Template.csv`. They contain the same 278 distinct field
names and use the same Postgres types. The selected path's sequence governs its
import template, export, and default display order. Storage and CSV use the
original provider identifiers. App-only fields are excluded from CSV.

`Sale Method` is an optional provider text field on both paths. The Land
export `Costar Comm Land.csv` confirms its placement between `Sale Condition`
and `Sale Price Comment`. Improved uses the same neighboring fields for the
addition. Older CSVs can omit it.

The live `improved_sales` table already contains all 278 required fields. Its
physical column order remains unchanged; CSV values bind by exact header name,
so matching the provider sequence does not require rebuilding either table.

**The catalog is closed.** Changes to its names, order, or membership follow
§5 "Changing this scope". The app uses these approved display labels on both
sales paths.

| CoStar storage and CSV header | App label |
| --- | --- |
| `Transaction Notes` | Comments |
| `Buyer (True) Company` | Grantee |
| `Seller (True) Company` | Grantor |

**Display never touches storage.** What appears in the results table and on the
record create/view/edit screens is the result of an Admin toggling visibility,
reordering fields, and choosing record-image placement in settings (§3
*arrangement*). That configuration is presentation only. **It has no bearing
whatsoever on the database columns, the import template, or the export file.**
Hiding a field does not drop a column. Reordering fields does not reorder the
CSV. Every export emits all header positions in its path's canonical sequence
regardless of what any user can see.

### The carve-outs

These things in the physical table are not catalog fields. All are documented
here. **None may ever appear in the catalog, the import template, or the export
file.** Record images and app-only fields have controls outside the provider contract.

| | What | Why |
| --- | --- | --- |
| `id` | `uuid`, primary key | Row identity. CoStar's `Comp ID` is not unique — many rows share `0` or null — so it cannot serve as a key. |
| Duplicate headers | one stored column per distinct name | Both paths repeat `Sprinklers`; Improved also repeats `Average Rental Rate Per kW`. Import keeps the last value and warns if repeated values differ. Export fills every matching position. **Accepted known lossiness** — do not add storage without a §5 decision. |
| `_sale_date_raw` | `text`, system store | Holds the original text of an unrecognized `Sale Date` so ingest can flag the row for review and export can re-emit it. Named to be self-evidently outside the catalog. |
| `_record_images` | `jsonb`, array of `{ path, caption }` | Zero or more photos in the private `comp-images` bucket. Record UI only; Print embeds them via `{{ record_image }}`. Never CSV. |
| `_verified_by` | nullable `text` | App-only **Verified By**; one optional text value. Active Editors/Admins may type custom text or choose an active profile username. The saved text survives profile changes. Available in Field Manager and as `{{ verified_by }}`, never CSV. |
| `_record_image_path`, `_record_image_caption` | nullable `text` | Legacy single-photo values read for records created before the `_record_images` array. |
| [Manual sales fields](#manual-sales-fields) | nullable text, numbers, or dates | App-only annotations on both sales tables. Field Manager and DOCX tags use their app labels. |

**Verified By** starts visible immediately after Comments on both sales paths,
including existing arrangements, unless an Admin has explicitly placed or hidden
it. It uses the same create/edit, display, text filtering, and sorting behavior as
other text fields. CSV import leaves it blank for new records; export excludes it.
A CSV round trip preserves provider data, not app-only annotations.

Any future non-catalog storage column joins this table or it does not exist.

### Manual sales fields

Active Editors and Admins can enter and clear these optional fields on either
sales table. They follow the existing record arrangement, which appends new
fields that the Admin has yet to place. `Land SF Net` supplies net land area
in square feet and `Corner` supplies corner status.

| Storage type | Fields |
| --- | --- |
| `text` | `_unit_types`, `_property_rights`, `_topography`, `_access`, `_visibility`, `_available_utilities`, `_reason_for_adjustment` |
| `numeric` | `_land_to_building_ratio`, `_post_sale_adjustment`, `_adjusted_sale_price`, `_average_size_sf_studio_units`, `_average_size_sf_1_bedroom_units`, `_average_size_sf_2_bedroom_units`, `_average_size_sf_3_bedroom_units`, `_asking_price_per_month_studio_units`, `_asking_price_per_month_1_bedroom_units`, `_asking_price_per_month_2_bedroom_units`, `_asking_price_per_month_3_bedroom_units`, `_net_building_area_sf`, `_conditioned_area_pct`, `_net_land_area_ac` |
| `integer` | `_number_of_buildings` |
| `date` | `_verification_date`, `_listing_date`, `_contract_date` |

Post Sale Adjustment is a signed USD amount. Adjusted Sale Price and the four
monthly asking prices are also entered as USD amounts. Conditioned Area uses
a 0–100 scale. **Financing** is optional text on both sales tables.
**Net Rental Area (NRA)** is optional numeric square footage on Improved Sales.
CSV import omits app-only fields and CSV export uses the provider
sequence in Appendix A or B.

### Verified state

The distinct field names and types in Appendices A/B, the code catalog, and the
live `land_sales` / `improved_sales` tables agree: 278 catalog columns plus
the documented system and app-only carve-outs. The physical
database order remains unchanged. **Each appendix is the CSV contract; its code
constant is the executable copy.** Tests must assert byte-identical header
sequences and the shared field/type contract.

---

## 4. The spine

Seven capabilities. A change either extends one of these or is out of scope.

1. **Sign in.** Email/password with confirmation and password reset. Every
   screen except the auth screens requires a session; an unauthenticated
   request is redirected to sign-in rather than shown an empty state.

2. **Choose what to search.** A deliberate narrowing: pick a database category,
   then a property-type path, then build filters. The picker steps exist to make
   the *shape of the full product* legible even while most branches are unbuilt.

3. **Filter.** The search sheet and results apply the same field criteria:
   - **Sales search sheet.** Land and Improved search screens mirror each
     path's record-detail arrangement — the same Admin pages, groups, and
     visible fields, further limited by that table's Search Filters settings,
     presented as a tall sheet with record-style tabs and a single Search action
     in the sticky bar. Every enabled field is a typed
     filter control (text *contains*, numeric *min/max*, date *from/to*,
     boolean *is*); values start blank. Location and type text fields that
     appraisers reach for most — `Property City`, `Property State`,
     `Property County`, `Market`, `Submarket Name`, `Property Type`,
     `Secondary Type`, `Proposed Use`, `Sale Type`, and `Sale Status` — open a
     searchable combobox of distinct database values while still accepting a
     typed custom value. Dependent lists are scoped from co-occurring values
     in the database: City←State, County←State, Market←State,
     Submarket←Market (and←State when Market is blank), Secondary Type←Property
     Type, and Proposed Use←Property Type. Incompatible dependents clear when a
     parent changes. Submitting encodes those choices as field filters in the
     page address. Legacy primary-filter query parameters still decode and seed
     matching blanks so old links keep working.
   - **Field filters** over displayed columns enabled in that table's Search
     Filters settings, typed by the column's search type: text *contains*,
     numeric *min/max*, date *from/to*, boolean *is*.
     The results sidebar edits them for every path; both search sheets build
     them from the form above.
   - **Keyword search** on both results tables finds all entered words across
     displayed, filter-enabled fields on every page. Submitting or clearing
     keywords returns to page one while preserving field filters and sort.

   The effective filter set is fully expressible in the page address, so a search is a
   shareable, bookmarkable, reloadable thing. Do not introduce filter state that
   cannot survive a page reload. **Unavailable filters are ignored**, including
   criteria in bookmarked, legacy, or hand-edited URLs. They do not restrict
   results or record navigation, contribute to counts, or appear as active
   filters. The URL still loads normally without a redirect just to remove
   those criteria. Subsequent navigation encodes only effective filters.

   Filter visibility is global per table. Initially every displayed column is
   available as a filter. Admins may hide all filters; Search then returns all
   records. A hidden results column cannot be selected as a filter. Its saved
   filter preference is retained if the column is later displayed again.

4. **Read the results.** A table of matching records, one column per visible
   field in the Admin's order, sortable by any column, with rows selectable
   individually or all at once. Records whose imported data was flagged during
   ingest are marked here for review. In both sales tables, users can drag a
   column header’s right edge to resize it, or focus that edge and use the
   Left/Right arrow keys (Home/End select the minimum/maximum width). Widths
   are temporary and reset on reload; resizing does not change the global
   arrangement, stored records, or CSV output.

5. **Inspect and correct one record.** A detail screen laid out entirely by the
   arrangement — the visible catalog fields, in the Admin's order, distributed
   across the Admin's pages and groups. An Editor edits in place. Every editable
   field submits together, so a field must appear exactly once across the whole
   layout. The layout is presentation; the record's columns are unaffected by it
   (§3A).

6. **Get the comps out.** Export the *selected* rows in the provider format:
   **all header positions in the selected path's canonical order, every time** — never only the
   visible fields, never in the Admin's display order. Selection survives paging
   through a result set; the header checkbox adds or removes the current page
   only. Export is a Viewer-level capability: reading and taking away what you
   read are the same permission.

   The **Reports** menu offers CSV export and Print for the same selection.

   The same selection can instead be **printed to a Word document**. The table's
   single Admin-defined Output Flow routes each full record to a saved template,
   then the records return as one `.docx` in selected order. Print is the same
   Viewer-level permission as CSV export and reads the full record, not just
   visible fields — but it is a *deliverable*, not the provider format, and does
   not round-trip (§6.7). A template may use `{{ comp_number }}` to number the
   records continuously across template changes.

7. **Get records in.** Two paths, both Editor-level:
   - **Bulk import** of a CSV attached through the **Import CSV** dialog on New
     Search. Editors and Admins can attach or remove a file without resetting the search criteria. Search
     saves the CSV first, then loads matches using the entered filters.
     The preview names skipped headers and supports the legacy height label
     (§6.1). Duplicate confirmation and import errors keep the search draft open.
     The standalone import pages remain available and link back to results.
   - **Manual entry** of a single record through a form driven by the same
     arrangement as the detail screen. Fields the Admin has hidden are simply
     not offered; their columns still exist and stay untouched.

Alongside the spine, **administration**: field configuration, user and role
management, skipped CSV header review, and an **audit log** of who changed what and when. Every mutation is
expected to leave an audit entry; audit logging is best-effort and must never
prevent the operation it describes from succeeding.

---

## 5. Scope

### Built and load-bearing

Authentication and roles · `Sales → Land` and `Sales → Improved` end to end · Land and Improved
search as arrangement-driven record-style sheets with typed field filters and dependent suggestion
comboboxes · per-field filtering on results · results table with sort, selection, temporary column
resizing, and CSV export · record detail with in-place editing · CSV import with per-row validation ·
manual record entry · global field visibility, ordering, and dividers ·
**separate per-table search filter visibility for displayed columns** · **Print to
DOCX through one admin-managed Output Flow per results table, conditional
template routing, and sequential comp numbering** · user administration · audit
log · user profiles with avatars · an embedded third-party feedback widget ·
a floating **chat widget** placeholder (badge + panel; no live AI yet) ·
**record images per comp** (UI + Print embed; excluded from CSV) ·
path-specific CoStar CSV sequences (279 positions for Land, 280 for Improved) ·
partial and reordered CoStar headers with skipped-header warnings and legacy
`Ceiling Height` support for both sales CSV imports ·
Admin review of skipped headers with Ignore and a queue for CoStar or DBMS-only field proposals ·
**Comments** as the app label and merge tag for provider Transaction Notes ·
**Grantee** and **Grantor** as app labels and merge tags for the buyer and seller company fields ·
app-only **Verified By** text with active username suggestions and a merge tag ·
26 optional, manually entered app-only fields on both sales tables ·
optional Net Rental Area (NRA) on Improved Sales.

**The feedback widget** loads on every page, signed in or not, and opens a
panel for sending a comment to the people who maintain this tool. Its "Name"
field arrives pre-filled with the signed-in user's display name — username,
then full name, blank if neither is set. That name is the *only* thing this
application hands the widget. The widget can also attach a screenshot, but
only when a user deliberately captures one, which means a comp on screen can
leave with a bug report; that is the user's action, not a transfer this system
performs. The widget is a reporting channel, not a step in the spine (§4), and
it is the one surface outside the design system (§6.5).

**The chat widget** loads on signed-in app pages as a design-system badge in
the bottom-right area. Clicking it shows or hides a placeholder panel; message
send stays disabled until an AI service is connected. It is not a step in the
spine (§4).

### Deliberately deferred

Rentals, Expenses, and Costs databases · Ground Lease path ·
live schema editing (adding, retyping, or removing fields from the database
itself, as opposed to configuring their display) · **live AI chat service and
Admin AI Chat configuration** (provider, endpoint, credentials) — the floating
badge and panel are built; the connection is not.

**Deferred features are shown, disabled, and labeled "Coming in a later
phase" — not hidden.** This is intentional and is a product decision, not an
oversight. The navigation is a map of the finished product; users should be able
to see where the roads will go. Do not remove a disabled affordance to "clean
up" the UI, and do not silently enable one.

### Out of scope entirely

Multi-tenancy or workspaces · saved per-user view preferences · valuation math,
adjustment grids, or report generation · acting as the authoritative source for
provider data · public or unauthenticated access of any kind.

### Changing this scope

This section is a **boundary, not a filter**. Scope here is a product decision
that gets revisited, and the lists above are expected to move over time. What
must not happen is scope moving *silently* — in either direction.

**If a request asks for a feature or capability that is not listed under
"Built", or that touches "Deferred" or "Out of scope entirely," stop and ask
before building it.** This includes requests that only *seem* out of scope, and
requests that arrive as small, reasonable-sounding additions — those are the
ones that expand the product without anyone deciding to. Do not quietly build
it, and do not quietly refuse it.

Ask before starting the work, not after. Make the question specific and easy to
answer:

- name the boundary the request crosses, and quote the line it crosses;
- state the closest in-scope reading, if there is one, and what it would cost;
- ask plainly whether scope is being expanded.

**If the answer is yes, this document is now wrong, and fixing it is part of
the work — not a follow-up.** In the same change that implements the feature:

1. Move the item into **§5 "Built and load-bearing"**, or add it there.
2. Add any new term to **§3 Vocabulary** — new concepts need shared names
   before anyone builds on them.
3. Add or amend a **§4 spine** capability if the request adds a step to the
   loop, rather than extending an existing one.
4. Revisit **§6 Governing principles**. A genuinely new capability often
   introduces a new invariant, or puts pressure on an existing one. Say so
   here; that is what §6 is for.
5. Update **§8 How to extend** if the request establishes a new kind of change.
6. Carry any technical constraints into `AGENTS.md`.

The reason this is not optional: the next agent will read this file, not the
conversation that authorized the change. An expansion recorded only in chat
history will read as scope creep to whoever comes next, and will be
"cleaned up" by someone acting in good faith on a stale document.

If the answer is no, the boundary stands. Say what you did not build and why,
and leave this document alone.

---

## 6. Governing principles

These are the invariants. Breaking one is a defect even if every test passes.

### 6.1 The CoStar header row *is* the schema

The selected path's header row (Appendix A for Land, Appendix B for Improved)
defines its CSV sequence, including repeated positions. The stored record
mirrors the distinct names verbatim. Both paths share those names and types.
Import matches CoStar headers by name in any order, ignoring capitalization
and surrounding whitespace. Both paths map `Ceiling Height` to `Clear Height`.
Unrecognized headers are skipped and named in a warning. Files with zero
matching headers are rejected. Omitted fields are left blank on new records.
Export always emits the complete canonical header row, including `Clear Height`.

After an import writes records, only its skipped header names and originating
sales path are recorded for Admin review. The two sales paths share one entry
per name, matched without capitalization or surrounding whitespace. Repeat
imports preserve the decision and update where and when the header appeared.
Blank headers appear in the import warning and have no name to record. A
tracking failure appears as a warning on the import result.

Active Admins can ignore a pending header or choose a destination and queue it
for review. A CoStar proposal needs provider verification and a canonical
catalog update. A DBMS-only proposal adds an optional manual field outside CSV.
Both destinations take effect through the usual reviewed migration and app
deployment.

The point is **lossless round-tripping**: a file exported from here must be
re-importable here, and provider data must survive the trip unchanged. When adding a
capability, ask what it does to the round trip before asking anything else.

**Provider identities remain canonical.** Every provider field keeps its exact
CoStar name and type in storage and CSV. The approved app labels in §3A also
produce the tags `{{ comments }}`, `{{ grantee }}`, and `{{ grantor }}`.
Existing buyer and seller company tags still resolve in Word templates.
Templates that use `{{ transaction_notes }}` must use `{{ comments }}` instead.
**Verified By** and the approved manual sales fields also derive tags from their
labels. CSV import and export use CoStar fields exclusively.

Two deliberate exceptions sit outside catalog-derived names. `{{ comp_number }}`
is output structure: the merge computes it from each selected record's 1-based
position, resets it for every generated document, and never stores, imports,
exports, filters, arranges, or presents it as a field. `{{ record_image }}`
embeds the non-catalog record photos into the Word package; paths and captions
live in `_record_images` and must never enter CSV (§3A).

Changing the catalog is therefore not ordinary work: it changes the product's
contract with CoStar and with every previously exported file. It requires an
explicit decision under §5, and then a migration, a constant update, and an
applicable appendix update together. A sequence-only change with the same
stored field names and types does not require a schema migration.

### 6.2 Never lose the user's data

Ingest is forgiving in a specific, deliberate way:

- A value that cannot be understood does **not** reject its record. The record
  imports with that field blank.
- When a value is dropped, the **original text is preserved** and the record is
  **flagged for human review** in the results table. Silent loss is the failure
  mode this is designed to prevent.
- Likely duplicates are **reported to the user**, never silently skipped or
  silently merged. The user decides. A row with no parcel number, sale date,
  or address has no duplicate key.
- Essentially no field is mandatory. An empty record is valid. Ingest exists to
  capture what the provider actually sent, not to enforce an ideal.

Validation runs identically on the client (for immediate feedback) and on the
server (because the client is not trusted). When those two disagree, the server
is right and the divergence is a bug.

Price Per SF, Price Per SF (Net), Building SF, Price Per Room, Price Per Unit,
Number of Units, Avg Unit SF, Percent Office, and Clear Height offer Min and Max
in search. Percent Office uses percentage points and Clear Height uses feet.
Year Built on the search sheet starts with one text input and can switch to
numeric Min and Max. These CoStar values remain text in storage and CSV. Search compares parsed numeric values
and excludes values that cannot be parsed from range matches. Existing text
filters in URLs still use their original operator.

### 6.3 Configuration is data

Which fields exist, which are shown, in what order, under what headings — all of
this is stored configuration resolved at read time. It is never expressed as
per-field components, hard-coded lists, or bespoke screens.

The arrangement is resolved **defensively**, because stored configuration and
the live catalog drift apart: a configuration entry naming a field that no
longer exists is dropped, and a field the configuration never mentioned falls
back to its catalog position. Adding a field to the catalog must never require
re-saving the arrangement, and must never blank a screen.

Corollary: "add a new field to the record screen" is an *administrative*
action, not a code change. If a request can be satisfied by configuration,
satisfy it by configuration.

### 6.4 Authorization lives on the server

Stated in §2 and repeated because it is the most consequential rule in the
codebase: every write verifies the caller's role and suspension status at the
point of execution. Client-side gating is presentation only.

### 6.5 Visual fidelity is a requirement

The interface is built against a checked-in design system ("Industry" — a
blueprint/wireframe aesthetic: square corners, hairline borders, corner
registration marks, a single steel accent), which lives in `styles/main.css`
and is imported once from `app/layout.tsx`. Its rules are non-negotiable in the
same way the data rules are: take every color, font, spacing, and radius from
its tokens, and build from its component classes rather than parallel ones. A
visually inconsistent screen is an unfinished screen.

`styles/main.css` is now the whole system — the token sheet and the component
layer, and the only stylesheet. The system's original prose guide is no longer
checked in, so its governing rules are recorded in `AGENTS.md` §6; read that
before styling, and keep it in step with the sheet.

**One surface is exempt: the third-party feedback widget (§5).** It renders
inside its own shadow root under `all: initial`, so it neither inherits the
tokens nor leaks its styling into the page. Its badge and panel will not look
like Industry and cannot be made to without forking someone else's stylesheet.
That is an accepted, contained exception — not a precedent for a second visual
language anywhere a screen of ours is rendered.

### 6.6 Prefer the boring shape

This is a small, single-tenant internal tool with a handful of users. Favor the
direct implementation over the general one. Do not introduce abstraction layers,
plugin systems, or configuration surfaces in anticipation of the deferred
features in §5 — build them when the feature is actually built, informed by
`Sales → Land` as the worked example. Improved shares that catalog on a second
table and arrangement; a path with a *different* catalog is still a new spine.

### 6.7 A merged document is a deliverable, not an interchange format

§6.1 makes the CSV round trip the system's central constraint: what this
exports, this re-imports, unchanged. **DOCX merge is deliberately outside that
rule**, and the distinction matters because both are reached from the same
Reports menu.

A merged document is written for a person to read. Values are display-formatted
exactly as the results table renders them, an empty field merges as nothing at
all rather than a placeholder, and the whole thing is shaped by whatever the
template author wrote. It is lossy by construction and **nothing ever imports
it**. Do not add a DOCX import path, do not extend the round-trip test to cover
it, and do not "fix" the merge to preserve raw values — the CSV export is where
fidelity lives, and it is untouched by any of this.

Two rules do carry over from §6.1. Every **field tag** derives from the app
field sequence and labels. Provider fields follow `COSTAR_HEADER_ROW`. The
catalog shows the current tags derived from the labels in §3A. Existing
`{{ buyer_true_company }}` and `{{ seller_true_company }}` placeholders still
merge from their original columns. App-only tags derive from their labels,
such as `{{ verified_by }}` and `{{ adjusted_sale_price }}`.
There is no second hand-maintained provider field list. The approved non-field tags are
`{{ comp_number }}` (sequence) and `{{ record_image }}` (embedded photos from
`_record_images`). Neither enters CSV. And a template is **user content,
not code** — an unrecognized tag is left visibly in place rather than silently
blanked, so the author can see their own typo.

An Output Flow makes Print stable while templates vary. Each results table has
exactly one flow. That flow has a required default template, then zero or more
conditions evaluated top-to-bottom against each record's stored catalog values.
Comparisons are case-insensitive text comparisons; the first match wins and the
default makes routing total. Routing always preserves the selected-record order,
and `{{ comp_number }}` increments across the whole output rather than restarting
when the template changes. Hidden fields remain eligible because routing reads
the full record. Zero or more than one flow for a table is a configuration error
— Print refuses until Admin keeps exactly one.

One DOCX package can only have one coherent set of package-wide resources. The
flow's default template therefore owns page setup, headers, footers, styles,
numbering, themes, and fonts; alternate templates contribute body content and
must be created from a compatible base document. A mismatch fails visibly
rather than returning a corrupt Word file. A template referenced by any flow
cannot be deleted until that flow is changed or removed.

---

## 7. Map of the codebase

Enough to orient; the details belong in `AGENTS.md`.

| Concern | Where |
| --- | --- |
| Screens and routes, one directory per step of the spine | `app/` |
| Authenticated area (search, results, record detail, import, admin, profile) | `app/(app)/` |
| Sign-in, sign-up, callbacks, password reset | `app/login/`, `app/signup/`, `app/auth/` |
| Domain logic — the part worth reading first | `lib/land-sales/` |
| The provider catalog, field types, and record ⟷ row mapping | `lib/land-sales/` (catalog and mapping modules) |
| Filter encoding/decoding and query construction | `lib/land-sales/` (search-params, query, field-filters, search-sheet) |
| The arrangement: visibility, ordering, dividers, page layout | `lib/land-sales/` (field-visibility, display-settings) |
| Import/export, validation, duplicate detection | `lib/land-sales/` (csv, schema, dates) |
| Print / DOCX merge: tags, Output Flow routing, WordprocessingML surgery, template metadata | `lib/land-sales/` (merge-tags, output-flows, docx-xml, docx-merge, docx-templates) |
| Roles, permissions, user profiles | `lib/users/` |
| Admin descriptors and configuration handling | `lib/admin/` |
| Audit logging | `lib/audit/` |
| Feature components, grouped by area | `components/` |
| The feedback widget loader and its name prefill | `components/feedback/` |
| Chat widget placeholder (badge + panel) | `components/chat/` |
| Shared primitives built on the design system | `components/ui/` |
| Database schema history | `supabase/migrations/` |
| The design system — tokens and component classes, the only stylesheet | `styles/main.css` |
| Written specs and plans for past and in-flight work | `docs/specs/`, `docs/plans/` |

Unit tests sit beside the modules they cover in `lib/`, as `*.test.ts`.

### Repository caveats

Two things that will otherwise cost an agent time:

- **`supabase/migrations/` is not a complete history.** Several live tables —
  user profiles, the display-configuration table, the audit log — were created
  outside the migration files present here. Do not infer that a table is absent
  because no migration creates it, and do not "restore" one by writing a
  creating migration without checking the live schema first.
- **Tests run through the resolver hook.** Test files are meaningful;
  run them with `npm test`, which registers the repository resolver hook.
  Type-checking and the production build are also required checks.

---

## 8. How to extend

Match the request to its shape before writing anything.

| The request | What it actually is |
| --- | --- |
| "Show field X on the record screen" / "reorder fields" / "group these together" | **Configuration.** Do it through the admin arrangement. No code. |
| "Add field X to the database" / "rename this column" / "drop the fields we don't use" | **A change to a closed catalog (§3A).** Not ordinary work. Confirm under §5 first; if approved, the selected header constant, applicable appendix, and tests move together; migrate only if storage changes. |
| "Add an app-only sales field" | **A scope decision (§5).** After approval, register the field in `app-fields.ts`, document its storage in §3A, and add a migration and tests for both sales paths. The CoStar headers and appendices stay canonical. |
| "Review a column skipped during import" | In **Settings → Skipped CSV Headers**, choose Ignore or select the field type and choose Add. Review queued proposals against the live catalog and provider contract before preparing the applicable migration and app change. |
| "Field X should show as *Y* on screen" | **A scope decision (§5).** §3A lists the approved app labels. Use `fieldLabel` to display them. |
| "Show or hide a search filter" | **Configuration.** Active Admins use Search Filters for the selected table. Only displayed results columns are eligible; hidden criteria in old URLs are ignored. Record data and field/column configuration are unchanged. |
| "Make field X filterable" | Display its results column, then enable its search filter. The control type follows the column's Postgres type. |
| "Only export the columns we're actually using" | **No.** Export is always the selected path's full canonical sequence (§4.6, §3A). |
| "Add a merge tag for field X" | Every app field already has a derived tag, including `{{ comments }}` and `{{ verified_by }}`. Additional app-only fields require a §5 decision. |
| "Add a computed/non-field merge tag" | **A scope decision.** Only `{{ comp_number }}` and `{{ record_image }}` are approved merge-only tags; another requires the §5 process and must not silently create a second field model. |
| "Route different records to different DOCX templates" | **Output Flow configuration.** Define the table's one flow — default plus ordered conditions — in the Admin Output Router; do not hard-code a field or template choice in the Print route (§6.7). |
| "Let the user pick which Output Flow / template to print" | **No.** Each table has exactly one Output Flow; Print uses it. Multiple flows per table are a configuration error (§3 *Output Flow*, §6.7). |
| "Make the merged document keep raw values" / "import a DOCX" | **No.** A merged document is a deliverable, not an interchange format (§6.7). Fidelity lives in the CSV export. |
| "Add a Rentals/Ground Lease/… database" | **A new spine branch.** Substantial. Follow `Sales → Land` structurally; expect a new catalog, a new table, and a new arrangement, not a parameterized generalization of the existing one. Improved is already built: the same distinct fields as Land, with its own CSV sequence, table, and arrangement. |
| "Change what import accepts" | Follow §6.1 and test the canonical round trip for both sales paths. |
| "Let users customize their own view" | **Out of scope** as stated (§2, §5). Raise it rather than building it. |
| "Change a color/spacing/border" | Through design-system tokens only (§6.5). |
| "Change what the feedback widget asks for / looks like / does with a submission" | **Not here.** Only the loader tag and the name prefill live in this repository (`components/feedback/`); the panel's fields, categories, styling, and destination are configured in the widget vendor's dashboard. Do not rebuild any of it locally. |
| "Connect a real AI chat backend" / "enable Admin AI Chat settings" | **Deferred (§5).** The floating badge and placeholder panel are built; wiring a service and enabling the Admin AI Chat tab requires a §5 decision to move them out of deferred. |
| Anything not on this table and not in §5's "Built" list | **A possible scope change.** Ask before building, and if it is confirmed, amend this document as part of the work — see §5 "Changing this scope". |

When a request is genuinely ambiguous, the tie-breaker is §1: which reading
makes an appraiser's ingest → narrow → inspect → export loop faster or more
trustworthy? If no reading does, that is a strong signal the request is a scope
change rather than an extension — ask.

---

## 9. Running it

A Next.js application backed by Supabase (Postgres, authentication, storage) and
deployed to Vercel.

```bash
npm run dev
```

Copy `.env.example` to `.env.local` and fill in the Supabase project URL and
anonymous key from the project's API settings. Authentication redirects use the
deployed origin, so the Supabase project's redirect allowlist must include the
callback path for whichever origin you are running against.

See `AGENTS.md` for framework conventions, code style, and verification steps —
and read it before writing code, as the framework in use here diverges from what
you may expect.

---

## Appendix A. Land Sales canonical CoStar header row

**This is the contract.** 279 header positions, 278 distinct names
(`Sprinklers` appears at positions 260 and 261). This is Land's template/export
sequence and default field order. Appendix B defines Improved's sequence.
Both share these 278 stored names and the column types below; physical database
column order does not control CSV order.

```text
Property Address,Property City,Property State,Property Type,Land Area AC,Land Area SF,Star Rating,Sale Price,Sale Date,Sale Status,Asking Price,Price Per AC Land,Price Per SF Land,Sale Type,Property Name,Buyer (True) Company,Buyer (True) Type,Buyer (True) Secondary Type,Buyer (True) Origin,Acquisition Fund Name,Buyers Broker Company,Seller (True) Company,Seller (True) Type,Seller (True) Secondary Type,Seller (True) Origin,Listing Broker Company,Hold Period,Secondary Type,Proposed Use,Zoning,Market,Disposition Fund Name,Submarket Name,Location Type,Property County,Country,Subcontinent,Continent,Property Zip Code,Corner,Map Code,Actual Cap Rate,Affordable Type,Age,All-Inclusive,All-Suites,Amenities,Anchor Tenants,Assessed Improved,Assessed Land,Assessed Value,Assessed Year,Average Rental Rate Per kW,Avg Unit SF,Brand,Building Class,Building Condition,Building Materials,Building Operating Expenses,Building Park,Building SF,Building Tax Expenses,Buyer (Contact) Address,Buyer (Contact) City,Buyer (Contact) Company,Buyer (Contact) Contact Name,Buyer (Contact) Phone,Buyer (Contact) State,Buyer (Contact) Zip Code,Buyer (Recorded) Address,Buyer (Recorded) City,Buyer (Recorded) Company,Buyer (Recorded) Contact Name,Buyer (Recorded) Phone,Buyer (Recorded) State,Buyer (Recorded) Street Name,Buyer (Recorded) Street Number,Buyer (Recorded) Street Post-Direction,Buyer (Recorded) Street Pre-Direction,Buyer (Recorded) Zip Code,Buyer (True) Address,Buyer (True) City,Buyer (True) Contact Name,Buyer (True) Phone,Buyer (True) Post-Direction,Buyer (True) Pre-Direction,Buyer (True) State,Buyer (True) Street Name,Buyer (True) Street Number,Buyer (True) Zip Code,Buyers Broker Address,Buyers Broker Agent First Name,Buyers Broker Agent Last Name,Buyers Broker City,Buyers Broker Phone,Buyers Broker State,Buyers Broker Street Name,Buyers Broker Street Number,Buyers Broker Street Post-Direction,Buyers Broker Street Pre-Direction,Buyers Broker Zip Code,Capacity - Available kW,Capacity - Critical IT kW,Capacity - Total Utility kW,Clear Height,Column Spacing,Comp ID,Comps Number,Construction Begin,Construction Material,Cooling Redundancy,Coverage,Cross Street,Data Center Tier,Data Center Type,Data Hall Area SF,Data Hall Count,Density kW/rack,Density kW/SF,Description Text,Document Number,Down Payment,Drive Ins,Electric Utility,Fips Code,Fire Sprinkler,First Trust Deed Balance,First Trust Deed Lender,First Trust Deed Payment,First Trust Deed Terms,Flood Risk,Flood Zone,Floor Area Ratio,Frontage,GIM,GRM,Gross Income,Has Lab Space,Heating,Hotel Class,Hotel Location Type,Hotel Operator,Improvement Ratio,Lab Space (SF),Lab Space Percent Composition,Land Improvements,Land SF Gross,Land SF Net,Latitude,Legal Description,Listing Broker Address,Listing Broker Agent First Name,Listing Broker Agent Last Name,Listing Broker City,Listing Broker Phone,Listing Broker State,Listing Broker Street Name,Listing Broker Street Number,Listing Broker Street Post-Direction,Listing Broker Street Pre-Direction,Listing Broker Zip Code,Loading Docks,Longitude,Lot Dimensions,Map Page,Map X,Map Y,Market Time,Multi-Sale Name,Net Income,Non-Arms Length Reasons,Number of 1 Bedroom Units,Number of 2 Bedroom Units,Number of 3 Bedroom Units,Number of Beds,Number of Cranes,Number of Floors,Number of Other Bedroom Units,Number of Parking Spaces,Number of Rooms,Number of Studio Units,Number of Tenants,Number of Units,Office Space,One Bedroom Mix,Other Mix,Parcel Number 1 (Min),Parcel Number 2 (Max),Parent Company,Parking Ratio,Percent Leased,Percent Office,Portfolio City,Portfolio County,Portfolio Name,Portfolio State,Portfolio Zip,Power,Power Redundancy,Power Usage Effectiveness,Pre-Leasing,Price Per AC Land Net,Price Per Room,Price Per SF,Price Per SF (Net),Price Per SF Land Net,Price Per Total kW,Price Per Unit,Pro Forma Cap Rate,Property Street Name,Property Street Number,Property Street Post-Direction,Property Street Pre-Direction,PropertyID,Publication Date,Rail Served,Recording Date,Region,Research Status,Roof Type,Sale Category,Sale Condition,Sale Method,Sale Price Comment,Scale,Second Trust Deed Balance,Second Trust Deed Lender,Second Trust Deed Payment,Second Trust Deed Terms,Seller (Contact) Address,Seller (Contact) City,Seller (Contact) Company,Seller (Contact) Contact Name,Seller (Contact) Phone,Seller (Contact) State,Seller (Contact) Zip Code,Seller (Recorded) Address,Seller (Recorded) City,Seller (Recorded) Company,Seller (Recorded) Contact Name,Seller (Recorded) Phone,Seller (Recorded) State,Seller (Recorded) Street Name,Seller (Recorded) Street Number,Seller (Recorded) Street Post-Direction,Seller (Recorded) Street Pre-Direction,Seller (Recorded) Zip Code,Seller (True) Address,Seller (True) City,Seller (True) Contact Name,Seller (True) Phone,Seller (True) Post-Direction,Seller (True) Pre-Direction,Seller (True) State,Seller (True) Street Name,Seller (True) Street Number,Seller (True) Zip Code,Sewer,Size,Sprinklers,Sprinklers,Stamp,Studio Mix,Submarket Cluster,Submarket Code,Tenancy,Three Bedroom Mix,Title Company,Total Expense Amount,Transaction Notes,Transfer Tax,Two Bedroom Mix,Typical Floor (SF),Units Per Acre,University,Vacancy,Water,Year Built,Year Renovated
```

### Typed columns

Every column is `text` except these, which are typed in Postgres and must be
coerced accordingly on read and write:

- **numeric** (22) — Actual Cap Rate, Asking Price, Assessed Improved, Assessed
  Land, Assessed Value, Down Payment, First Trust Deed Balance, Improvement
  Ratio, Land Area AC, Land Area SF, Land SF Gross, Land SF Net, Latitude,
  Longitude, Percent Leased, Price Per AC Land, Price Per AC Land Net, Price Per
  SF Land, Price Per SF Land Net, Sale Price, Second Trust Deed Balance,
  Transfer Tax
- **bigint** (6) — Assessed Year, Comp ID, Market Time, Number of Floors, Number
  of Tenants, PropertyID
- **timestamp** (3) — Publication Date, Recording Date, Sale Date
- **boolean** (1) — Has Lab Space

This is the same classification `lib/land-sales/costar-column-types.ts` holds;
the two must not diverge.


## Appendix B — Improved Sales CoStar CSV sequence

The canonical sequence extends the supplied Improved Sales template with the shared Sale Method header.
It has 280 positions and 278 distinct names. `Average Rental Rate Per kW` and `Sprinklers`
each occur twice; both positions share one stored field. Import keeps the last
value and warns if duplicates differ. Export repeats the stored value into both.
The field types are the same as Appendix A; database physical order is independent.

```text
Property Address,Property City,Property State,Property Type,Building SF,Capacity - Total Utility kW,Capacity - Critical IT kW,Capacity - Available kW,Star Rating,Sale Price,Price Per SF,Sale Date,Sale Status,Asking Price,Percent Leased,Actual Cap Rate,Pro Forma Cap Rate,Sale Type,Property Name,Buyer (True) Company,Buyer (True) Type,Buyer (True) Secondary Type,Buyer (True) Origin,Acquisition Fund Name,Buyers Broker Company,Seller (True) Company,Seller (True) Type,Seller (True) Secondary Type,Seller (True) Origin,Listing Broker Company,Hold Period,Secondary Type,Data Center Type,Building Class,Year Built,Land Area AC,Land Area SF,Number of Floors,Clear Height,Column Spacing,Number of Cranes,Loading Docks,Drive Ins,Sewer,Power,Zoning,Market,Disposition Fund Name,Submarket Name,Location Type,Property County,Country,Subcontinent,Continent,Property Zip Code,Map Code,Data Hall Area SF,Data Hall Count,Power Usage Effectiveness,Data Center Tier,Power Redundancy,Cooling Redundancy,Electric Utility,Density kW/SF,Density kW/rack,Average Rental Rate Per kW,Affordable Type,Age,All-Inclusive,All-Suites,Amenities,Anchor Tenants,Assessed Improved,Assessed Land,Assessed Value,Assessed Year,Average Rental Rate Per kW,Avg Unit SF,Brand,Building Condition,Building Materials,Building Operating Expenses,Building Park,Building Tax Expenses,Buyer (Contact) Address,Buyer (Contact) City,Buyer (Contact) Company,Buyer (Contact) Contact Name,Buyer (Contact) Phone,Buyer (Contact) State,Buyer (Contact) Zip Code,Buyer (Recorded) Address,Buyer (Recorded) City,Buyer (Recorded) Company,Buyer (Recorded) Contact Name,Buyer (Recorded) Phone,Buyer (Recorded) State,Buyer (Recorded) Street Name,Buyer (Recorded) Street Number,Buyer (Recorded) Street Post-Direction,Buyer (Recorded) Street Pre-Direction,Buyer (Recorded) Zip Code,Buyer (True) Address,Buyer (True) City,Buyer (True) Contact Name,Buyer (True) Phone,Buyer (True) Post-Direction,Buyer (True) Pre-Direction,Buyer (True) State,Buyer (True) Street Name,Buyer (True) Street Number,Buyer (True) Zip Code,Buyers Broker Address,Buyers Broker Agent First Name,Buyers Broker Agent Last Name,Buyers Broker City,Buyers Broker Phone,Buyers Broker State,Buyers Broker Street Name,Buyers Broker Street Number,Buyers Broker Street Post-Direction,Buyers Broker Street Pre-Direction,Buyers Broker Zip Code,Comp ID,Comps Number,Construction Begin,Construction Material,Corner,Coverage,Cross Street,Description Text,Document Number,Down Payment,Fips Code,Fire Sprinkler,First Trust Deed Balance,First Trust Deed Lender,First Trust Deed Payment,First Trust Deed Terms,Flood Risk,Flood Zone,Floor Area Ratio,Frontage,GIM,GRM,Gross Income,Has Lab Space,Heating,Hotel Class,Hotel Location Type,Hotel Operator,Improvement Ratio,Lab Space (SF),Lab Space Percent Composition,Land Improvements,Land SF Gross,Land SF Net,Latitude,Legal Description,Listing Broker Address,Listing Broker Agent First Name,Listing Broker Agent Last Name,Listing Broker City,Listing Broker Phone,Listing Broker State,Listing Broker Street Name,Listing Broker Street Number,Listing Broker Street Post-Direction,Listing Broker Street Pre-Direction,Listing Broker Zip Code,Longitude,Lot Dimensions,Map Page,Map X,Map Y,Market Time,Multi-Sale Name,Net Income,Non-Arms Length Reasons,Number of 1 Bedroom Units,Number of 2 Bedroom Units,Number of 3 Bedroom Units,Number of Beds,Number of Other Bedroom Units,Number of Parking Spaces,Number of Rooms,Number of Studio Units,Number of Tenants,Number of Units,Office Space,One Bedroom Mix,Other Mix,Parcel Number 1 (Min),Parcel Number 2 (Max),Parent Company,Parking Ratio,Percent Office,Portfolio City,Portfolio County,Portfolio Name,Portfolio State,Portfolio Zip,Pre-Leasing,Price Per AC Land,Price Per AC Land Net,Price Per Room,Price Per SF (Net),Price Per SF Land,Price Per SF Land Net,Price Per Total kW,Price Per Unit,Property Street Name,Property Street Number,Property Street Post-Direction,Property Street Pre-Direction,PropertyID,Proposed Use,Publication Date,Rail Served,Recording Date,Region,Research Status,Roof Type,Sale Category,Sale Condition,Sale Method,Sale Price Comment,Scale,Second Trust Deed Balance,Second Trust Deed Lender,Second Trust Deed Payment,Second Trust Deed Terms,Seller (Contact) Address,Seller (Contact) City,Seller (Contact) Company,Seller (Contact) Contact Name,Seller (Contact) Phone,Seller (Contact) State,Seller (Contact) Zip Code,Seller (Recorded) Address,Seller (Recorded) City,Seller (Recorded) Company,Seller (Recorded) Contact Name,Seller (Recorded) Phone,Seller (Recorded) State,Seller (Recorded) Street Name,Seller (Recorded) Street Number,Seller (Recorded) Street Post-Direction,Seller (Recorded) Street Pre-Direction,Seller (Recorded) Zip Code,Seller (True) Address,Seller (True) City,Seller (True) Contact Name,Seller (True) Phone,Seller (True) Post-Direction,Seller (True) Pre-Direction,Seller (True) State,Seller (True) Street Name,Seller (True) Street Number,Seller (True) Zip Code,Size,Sprinklers,Sprinklers,Stamp,Studio Mix,Submarket Cluster,Submarket Code,Tenancy,Three Bedroom Mix,Title Company,Total Expense Amount,Transaction Notes,Transfer Tax,Two Bedroom Mix,Typical Floor (SF),Units Per Acre,University,Vacancy,Water,Year Renovated
```
