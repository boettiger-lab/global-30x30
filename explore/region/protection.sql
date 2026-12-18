-- Protection of the area: the shares of its land in strict protected areas
-- (IUCN Ia, Ib, II), in other protected areas, and in OECMs outside them.
-- The area's cells (h0, c) are at resolution 8 for a country, province,
-- protected area or drawn area, and 6 for the World.
-- Protected areas are counted at their native resolution 9, each cell
-- weighted by its largest cover_frac so overlapping sites count once.
WITH cells AS MATERIALIZED ({{CELLS}}),
area AS (SELECT sum(h3_cell_area(c, 'km^2')) AS km2 FROM cells),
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
j AS (SELECT h3_cell_area(h9, 'km^2') AS a, coalesce(pa.f, 0) AS f, coalesce(pa.fs, 0) AS fs, coalesce(oe.f, 0) AS fo
      FROM pa FULL JOIN oe USING (h9)),
s AS (SELECT (SELECT km2 FROM area) AS area_km2,
             coalesce(sum(a * fs), 0) AS strict_km2,
             coalesce(sum(a * (f - fs)), 0) AS other_km2,
             coalesce(sum(a * (greatest(f, fo) - f)), 0) AS oecm_km2
      FROM j)
SELECT 'Land' AS label, area_km2,
       strict_km2 / area_km2 AS strict,
       other_km2 / area_km2 AS other,
       oecm_km2 / area_km2 AS oecm,
       (strict_km2 + other_km2 + oecm_km2) / area_km2 AS protected,
       1 - (strict_km2 + other_km2 + oecm_km2) / area_km2 AS unprotected,
       (strict_km2 + other_km2 + oecm_km2) AS protected_km2,
       greatest(0, 0.3 - (strict_km2 + other_km2 + oecm_km2) / area_km2) AS gap
FROM s
