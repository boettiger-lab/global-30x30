-- Mean human modification of the area's land in 1990, 2005 and 2020, inside
-- and outside protected areas and OECMs: gHM v3 (Theobald et al. 2025) on
-- resolution 8 cells, each cell weighted by its area and by the share of it
-- that sites cover or do not.
WITH cells AS MATERIALIZED ({{CELLS}}),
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
-- the protected share of each resolution 8 cell
p8 AS MATERIALIZED (
  SELECT h3_cell_to_parent(h9, 8) AS h8,
         least(1, sum(h3_cell_area(h9, 'km^2') * greatest(coalesce(pa.f, 0), coalesce(oe.f, 0)))
                  / h3_cell_area(h3_cell_to_parent(h9, 8), 'km^2')) AS f
  FROM pa FULL JOIN oe USING (h9) GROUP BY 1),
g AS (SELECT m.h8, m.year, m.ghm
      FROM read_parquet('{{GHM}}', hive_partitioning = true) m
      SEMI JOIN cells ON h3_cell_to_parent(m.h8, {{RES}}) = cells.c AND m.h0 = cells.h0
      WHERE m.year IN (1990, 2005, 2020) AND m.ghm IS NOT NULL AND NOT isnan(m.ghm)),
w AS (SELECT g.year, g.ghm, h3_cell_area(g.h8, 'km^2') AS a, coalesce(p8.f, 0) AS f FROM g LEFT JOIN p8 USING (h8))
SELECT 'Protected areas' AS label,
       sum(ghm * a * f) FILTER (year = 1990) / nullif(sum(a * f) FILTER (year = 1990), 0) AS y1990,
       sum(ghm * a * f) FILTER (year = 2005) / nullif(sum(a * f) FILTER (year = 2005), 0) AS y2005,
       sum(ghm * a * f) FILTER (year = 2020) / nullif(sum(a * f) FILTER (year = 2020), 0) AS y2020
FROM w
UNION ALL
SELECT 'Unprotected land',
       sum(ghm * a * (1 - f)) FILTER (year = 1990) / nullif(sum(a * (1 - f)) FILTER (year = 1990), 0),
       sum(ghm * a * (1 - f)) FILTER (year = 2005) / nullif(sum(a * (1 - f)) FILTER (year = 2005), 0),
       sum(ghm * a * (1 - f)) FILTER (year = 2020) / nullif(sum(a * (1 - f)) FILTER (year = 2020), 0)
FROM w
ORDER BY label
