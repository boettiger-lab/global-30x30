-- Land cover of the area in 2019 and the share of each class in protected
-- areas and OECMs: Copernicus CGLS-LC100 fractions on resolution 9 cells,
-- each class's area weighted by the protected share of its cell, which
-- assumes the classes are spread evenly within a cell.
WITH cells AS MATERIALIZED ({{CELLS}}),
lc AS MATERIALIZED (
  SELECT l.h9, l.lc_class AS k, l.frac * h3_cell_area(l.h9, 'km^2') AS km2
  FROM read_parquet('{{LAND_COVER}}', hive_partitioning = true) l
  SEMI JOIN cells ON h3_cell_to_parent(l.h8, {{RES}}) = cells.c AND l.h0 = cells.h0
  WHERE l.lc_class NOT IN (0, 80, 200, 255)),
pa AS (SELECT p.h9, max(p.cover_frac) AS f
       FROM read_parquet('{{WDPA_HEX}}', hive_partitioning = true) p
       SEMI JOIN cells ON h3_cell_to_parent(p.h8, {{RES}}) = cells.c AND p.h0 = cells.h0
       WHERE {{WDPA_COUNTED}}
       GROUP BY p.h9),
oe AS (SELECT o.h9, max(o.cover_frac) AS f
       FROM read_parquet('{{OECM_HEX}}', hive_partitioning = true) o
       SEMI JOIN cells ON h3_cell_to_parent(o.h8, {{RES}}) = cells.c AND o.h0 = cells.h0
       WHERE {{OECM}} = 1
       GROUP BY o.h9),
fr AS (SELECT h9, greatest(coalesce(pa.f, 0), coalesce(oe.f, 0)) AS f FROM pa FULL JOIN oe USING (h9)),
g AS (SELECT CASE WHEN k BETWEEN 111 AND 126 THEN 'Forest'
                  WHEN k = 20 THEN 'Shrubland'
                  WHEN k = 30 THEN 'Grassland'
                  WHEN k = 90 THEN 'Herbaceous wetland'
                  WHEN k = 100 THEN 'Moss and lichen'
                  WHEN k = 60 THEN 'Bare or sparse'
                  WHEN k = 70 THEN 'Snow and ice'
                  WHEN k = 40 THEN 'Cropland'
                  WHEN k = 50 THEN 'Built-up' END AS cover,
             sum(lc.km2) AS km2, sum(lc.km2 * coalesce(fr.f, 0)) AS p
      FROM lc LEFT JOIN fr USING (h9) GROUP BY 1)
SELECT cover, km2 AS area_km2, km2 / sum(km2) OVER () AS share,
       p / sum(km2) OVER () AS protected_of_land, (km2 - p) / sum(km2) OVER () AS unprotected_of_land,
       p / km2 AS protected
FROM g WHERE cover IS NOT NULL
ORDER BY km2 DESC
