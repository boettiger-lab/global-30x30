-- Threatened species whose IUCN range overlaps the area: the area each
-- range covers in it, and the share of the species' whole range that lies there.
-- A range is matched at its own resolution (8, 6 or 5), against the area's
-- cells summed to that resolution, so a coarse range counts only the part
-- of each of its cells that lies in the area.
WITH cells AS MATERIALIZED ({{CELLS}}),
r8 AS MATERIALIZED (SELECT DISTINCT c AS cell, h3_cell_area(c, 'km^2') AS km2 FROM cells),
r6 AS MATERIALIZED (SELECT h3_cell_to_parent(cell, 6) AS cell, sum(km2) AS km2 FROM r8 GROUP BY 1),
r5 AS MATERIALIZED (SELECT h0, h3_cell_to_parent(c, 5) AS h5 FROM cells GROUP BY ALL),
r5a AS MATERIALIZED (SELECT h3_cell_to_parent(cell, 5) AS cell, sum(km2) AS km2 FROM r8 GROUP BY 1),
hits AS MATERIALIZED (
  SELECT DISTINCT i.id_no, i.native_res, CASE i.native_res WHEN 8 THEN i.h8 WHEN 6 THEN i.h6 ELSE i.h5 END AS cell
  FROM read_parquet('{{IUCN_HEX}}', hive_partitioning = true) i
  SEMI JOIN r5 ON i.h5 = r5.h5 AND i.h0 = r5.h0
  WHERE i.presence IN ({{PRESENCE}}) AND i.origin IN (1, 2) AND i.latest_category_code IN ('CR', 'EN', 'VU')),
inside AS MATERIALIZED (
  SELECT h.id_no, sum(coalesce(a8.km2, a6.km2, a5.km2)) AS km2
  FROM hits h
  LEFT JOIN r8 a8 ON h.native_res = 8 AND h.cell = a8.cell
  LEFT JOIN r6 a6 ON h.native_res = 6 AND h.cell = a6.cell
  LEFT JOIN r5a a5 ON h.native_res = 5 AND h.cell = a5.cell
  GROUP BY 1 HAVING sum(coalesce(a8.km2, a6.km2, a5.km2)) > 0),
whole AS (
  SELECT id_no, sum(h3_cell_area(cell, 'km^2')) AS km2 FROM (
    SELECT DISTINCT i.id_no, CASE i.native_res WHEN 8 THEN i.h8 WHEN 6 THEN i.h6 ELSE i.h5 END AS cell
    FROM read_parquet('{{IUCN_HEX}}', hive_partitioning = true) i
    WHERE i.h0 IN (SELECT DISTINCT h0 FROM read_parquet('{{IUCN_INDEX}}') WHERE id_no IN (SELECT id_no FROM inside))
      AND i.id_no IN (SELECT id_no FROM inside)
      AND i.presence IN ({{PRESENCE}}) AND i.origin IN (1, 2))
  GROUP BY 1)
SELECT n.id_no AS id, t.scientific_name AS name, coalesce(t.common_name_en, '') AS common,
  t.latest_category_code AS cat, upper(t.class[1]) || lower(t.class[2:]) AS class,
  n.km2 AS area_km2, least(1, n.km2 / w.km2) AS share
FROM inside n JOIN whole w USING (id_no)
JOIN read_parquet('{{TAXONOMY}}') t ON t.sis_taxon_id = n.id_no
ORDER BY share DESC, area_km2 DESC
