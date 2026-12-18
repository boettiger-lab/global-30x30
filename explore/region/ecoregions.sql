-- The ecoregions of the area and how much of each lies in protected areas
-- and OECMs, within the area. Each resolution 8 cell is given to one
-- ecoregion (the lowest ECO_ID where two meet) so border cells count once.
-- Protection follows the Protection section, on resolution 9 cells weighted
-- by cover.
WITH cells AS MATERIALIZED ({{CELLS}}),
eco AS MATERIALIZED (
  SELECT e.h8, min(e.ECO_ID) AS eco
  FROM read_parquet('{{ECOREGION_HEX}}', hive_partitioning = true) e
  SEMI JOIN cells ON h3_cell_to_parent(e.h8, {{RES}}) = cells.c AND e.h0 = cells.h0
  GROUP BY e.h8),
pa AS (SELECT p.h9, max(p.cover_frac) AS f,
              coalesce(max(p.cover_frac) FILTER (p.IUCN_CAT IN ('Ia', 'Ib', 'II')), 0) AS fs
       FROM read_parquet('{{WDPA_HEX}}', hive_partitioning = true) p
       SEMI JOIN cells ON h3_cell_to_parent(p.h8, {{RES}}) = cells.c AND p.h0 = cells.h0
       WHERE {{WDPA_COUNTED}}
       GROUP BY p.h9),
oe AS (SELECT o.h9, max(o.cover_frac) AS f
       FROM read_parquet('{{OECM_HEX}}', hive_partitioning = true) o
       SEMI JOIN cells ON h3_cell_to_parent(o.h8, {{RES}}) = cells.c AND o.h0 = cells.h0
       WHERE {{OECM}} = 1
       GROUP BY o.h9),
p8 AS (SELECT h3_cell_to_parent(h9, 8) AS h8,
              sum(h3_cell_area(h9, 'km^2') * greatest(coalesce(pa.f, 0), coalesce(oe.f, 0))) AS p,
              sum(h3_cell_area(h9, 'km^2') * coalesce(pa.fs, 0)) AS s
       FROM pa FULL JOIN oe USING (h9) GROUP BY 1),
per AS (SELECT eco, sum(h3_cell_area(h8, 'km^2')) AS km2, sum(coalesce(p, 0)) AS p, sum(coalesce(s, 0)) AS s
        FROM eco LEFT JOIN p8 USING (h8) GROUP BY eco)
SELECT per.eco AS id, a.ECO_NAME AS name, a.BIOME_NAME AS biome, a.COLOR_BIO AS color, a.REALM AS realm,
       per.km2 AS area_km2, per.km2 / sum(per.km2) OVER () AS share,
       least(1, per.p / per.km2) AS protected, least(1, per.s / per.km2) AS strict
FROM per JOIN read_parquet('{{ECOREGIONS}}') a ON a.ECO_ID = per.eco
ORDER BY per.km2 DESC
