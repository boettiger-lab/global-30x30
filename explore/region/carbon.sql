-- Irrecoverable carbon in the area in 2024 and the share of it in protected
-- areas and OECMs: Noon et al. v2 (Conservation International, 2025) summed to
-- resolution 8 cells, each cell's carbon counted as protected in proportion to
-- the share of the cell that sites cover.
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
c AS (SELECT r.h8, r.carbon
      FROM read_parquet('{{CARBON}}', hive_partitioning = true) r
      SEMI JOIN cells ON h3_cell_to_parent(r.h8, {{RES}}) = cells.c AND r.h0 = cells.h0
      WHERE r.pool = 'irrecoverable' AND r.year = 2024),
s AS (SELECT sum(c.carbon) AS t, sum(c.carbon * coalesce(p8.f, 0)) AS p FROM c LEFT JOIN p8 USING (h8))
SELECT t AS carbon_t,
       t / (SELECT sum(h3_cell_area(c, 'km^2')) * 100 FROM cells) AS density,
       p / nullif(t, 0) AS protected_share
FROM s
