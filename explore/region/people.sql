-- People in the area and in its protected areas: GHS-POP 2020 population on
-- resolution 9 cells, each cell's people counted inside protected areas in
-- proportion to the share of the cell that the sites cover. The protected
-- areas and OECMs follow the same rules as the Protection section.
WITH cells AS MATERIALIZED ({{CELLS}}),
area AS (SELECT sum(h3_cell_area(c, 'km^2')) AS km2 FROM cells),
pop AS MATERIALIZED (
  SELECT g.h9, g.population AS n
  FROM read_parquet('{{POPULATION_HEX}}', hive_partitioning = true) g
  SEMI JOIN cells ON h3_cell_to_parent(g.h8, {{RES}}) = cells.c AND g.h0 = cells.h0
  WHERE g.population > 0),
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
fr AS MATERIALIZED (
  SELECT h9, coalesce(pa.f, 0) AS f, coalesce(pa.fs, 0) AS fs, greatest(coalesce(pa.f, 0), coalesce(oe.f, 0)) AS fa
  FROM pa FULL JOIN oe USING (h9)),
s AS (SELECT sum(pop.n) AS people,
             sum(pop.n * coalesce(fr.fs, 0)) AS strict,
             sum(pop.n * (coalesce(fr.f, 0) - coalesce(fr.fs, 0))) AS other,
             sum(pop.n * (coalesce(fr.fa, 0) - coalesce(fr.f, 0))) AS oecm
      FROM pop LEFT JOIN fr USING (h9)),
l AS (SELECT sum(a * fs) AS strict, sum(a * (f - fs)) AS other, sum(a * (fa - f)) AS oecm
      FROM (SELECT h3_cell_area(h9, 'km^2') AS a, * FROM fr)),
km2 AS (SELECT km2 FROM area)
-- one row for the people and one for the land, so the chart sets them side by side
SELECT 'People' AS label, people, people / (SELECT km2 FROM km2) AS density,
       strict + other + oecm AS protected_people,
       (strict + other + oecm) / people AS protected_share, strict / people AS strict_share,
       strict / people AS strict, other / people AS other, oecm / people AS oecm,
       1 - (strict + other + oecm) / people AS outside
FROM s
UNION ALL
SELECT 'Land', NULL, NULL, NULL, NULL, NULL,
       coalesce(strict, 0) / k.km2, coalesce(other, 0) / k.km2, coalesce(oecm, 0) / k.km2,
       1 - coalesce(strict + other + oecm, 0) / k.km2
FROM l, km2 k
ORDER BY label DESC
