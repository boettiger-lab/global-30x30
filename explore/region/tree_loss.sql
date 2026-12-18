-- Tree cover loss in the area by five-year period, 2001 to 2025, inside and outside
-- protected areas and OECMs: Hansen Global Forest Change v1.13 on resolution 8
-- cells, each cell's loss counted as protected in proportion to the share of
-- the cell that sites cover. Every row also carries the totals.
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
l AS (SELECT t.h8, t.loss_year AS y, t.frac * h3_cell_area(t.h8, 'km^2') AS km2
      FROM read_parquet('{{TREE_LOSS}}', hive_partitioning = true) t
      SEMI JOIN cells ON h3_cell_to_parent(t.h8, {{RES}}) = cells.c AND t.h0 = cells.h0
      WHERE t.loss_year BETWEEN 1 AND 25),
y AS (SELECT (y - 1) // 5 AS k, sum(km2 * coalesce(p8.f, 0)) AS inside, sum(km2 * (1 - coalesce(p8.f, 0))) AS outside
      FROM l LEFT JOIN p8 USING (h8) GROUP BY 1)
SELECT CAST(2001 + 5 * k AS VARCHAR) || '–' || CAST(2005 + 5 * k AS VARCHAR) AS period, inside, outside,
       sum(inside + outside) OVER () AS loss_km2,
       sum(inside) OVER () / sum(inside + outside) OVER () AS loss_protected_share
FROM y ORDER BY k
