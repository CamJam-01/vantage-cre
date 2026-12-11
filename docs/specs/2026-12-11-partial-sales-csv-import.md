# Partial sales CSV imports

Land Sales and Improved Sales accept CSVs with one or more CoStar columns in any order. Matching ignores case and surrounding whitespace. `Ceiling Height` maps to `Clear Height`. The preview and import result identify skipped headers, including app-only and system fields. Files with zero matching headers display an error and cannot be submitted.

Both import screens and the authorized write action share the same parser. Existing value coercion and duplicate-header warnings apply to matched columns. Rows without a parcel number, sale date, or address have no duplicate key. Templates and exports retain their canonical header sequences.
