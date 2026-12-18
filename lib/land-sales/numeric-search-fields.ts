/** The numeric PostgREST projections for CoStar columns stored as text. Keep
 * these names in step with the sales_numeric_search_fields migration. */
export const NUMERIC_TEXT_SEARCH_FIELDS = new Map([
  ['Price Per SF', 'search_price_per_sf'],
  ['Price Per SF (Net)', 'search_price_per_sf_net'],
  ['Building SF', 'search_building_sf'],
  ['Price Per Room', 'search_price_per_room'],
  ['Price Per Unit', 'search_price_per_unit'],
  ['Number of Units', 'search_number_of_units'],
  ['Avg Unit SF', 'search_avg_unit_sf'],
  ['Year Built', 'search_year_built'],
  ['Percent Office', 'search_percent_office'],
  ['Clear Height', 'search_clear_height'],
]);
