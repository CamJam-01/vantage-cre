# Optional sales fields

Land Sales and Improved Sales share 25 additional optional fields for manual
entry. The field catalog in `lib/land-sales/app-fields.ts` defines their names,
types, and presentation. Active Editors and Admins can enter or clear the
fields using the record form. Field Manager controls their placement and
visibility. The existing layout appends new fields to saved arrangements.

Use `Land SF Net` for net land area in square feet and `Corner` for corner
status. Decimal fields cover areas, unit sizes, the land-to-building ratio,
and USD amounts. Post Sale Adjustment is a signed USD amount, Conditioned Area
is entered on a 0–100 scale, and Number of Buildings is a whole number. Listing,
contract, and verification dates are calendar dates. Values are entered manually.

The CoStar import templates and exports use the existing canonical 278 and 279
positions. CSV import omits all app-only fields from its insert payload. The
new fields participate in existing result sorting, search filter visibility,
and DOCX field tags.
