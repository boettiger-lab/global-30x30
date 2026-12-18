-- One protected area's WDPA record. A site with several parts has several
-- rows, which agree on these fields.
WITH s AS (SELECT * FROM read_parquet('{{WDPA}}') WHERE SITE_ID = TRY_CAST('{{ID}}' AS INTEGER) LIMIT 1)
SELECT * FROM (
  SELECT 1 AS o, 'Designation' AS item, DESIG_ENG AS value FROM s UNION ALL
  SELECT 2, 'IUCN category', IUCN_CAT FROM s UNION ALL
  SELECT 3, 'Status', STATUS || CASE WHEN STATUS_YR > 0 THEN ' in ' || STATUS_YR ELSE '' END FROM s UNION ALL
  SELECT 4, 'Country', ISO3 FROM s UNION ALL
  SELECT 5, 'Realm', REALM FROM s UNION ALL
  SELECT 6, 'Governance', GOV_TYPE FROM s UNION ALL
  SELECT 7, 'Management authority', MANG_AUTH FROM s UNION ALL
  SELECT 8, 'Reported area', format('{:,} km²', round(REP_AREA)::BIGINT) FROM s UNION ALL
  SELECT 9, 'No-take', NO_TAKE FROM s)
WHERE value IS NOT NULL AND value NOT IN ('', 'Not Reported', 'Not Applicable') ORDER BY o
