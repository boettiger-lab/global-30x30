-- The area's land by the strictest IUCN management category protecting it.
-- Each resolution 9 cell counts once, at its strictest category, weighted
-- by its largest cover_frac; OECMs count where no protected area is.
WITH cells AS MATERIALIZED ({{CELLS}}),
area AS (SELECT sum(h3_cell_area(c, 'km^2')) AS km2 FROM cells),
pa AS (SELECT p.h9, max(p.cover_frac) AS f,
              min(CASE p.IUCN_CAT WHEN 'Ia' THEN 1 WHEN 'Ib' THEN 2 WHEN 'II' THEN 3 WHEN 'III' THEN 4 WHEN 'IV' THEN 5
                                  WHEN 'V' THEN 6 WHEN 'VI' THEN 7 ELSE 8 END) AS k
       FROM read_parquet('{{WDPA_HEX}}', hive_partitioning = true) p
       SEMI JOIN cells ON h3_cell_to_parent(p.h8, {{RES}}) = cells.c AND p.h0 = cells.h0
       WHERE {{WDPA_COUNTED}}
       GROUP BY p.h9),
oe AS (SELECT o.h9, max(o.cover_frac) AS f
       FROM read_parquet('{{OECM_HEX}}', hive_partitioning = true) o
       SEMI JOIN cells ON h3_cell_to_parent(o.h8, {{RES}}) = cells.c AND o.h0 = cells.h0
       WHERE {{OECM}} = 1
       GROUP BY o.h9),
cls AS (SELECT k, h3_cell_area(h9, 'km^2') * f AS km2 FROM pa
        UNION ALL
        SELECT 9, h3_cell_area(oe.h9, 'km^2') * greatest(0, oe.f - coalesce(pa.f, 0))
        FROM oe LEFT JOIN pa USING (h9))
SELECT CASE k WHEN 1 THEN 'Ia strict nature reserve' WHEN 2 THEN 'Ib wilderness area' WHEN 3 THEN 'II national park'
              WHEN 4 THEN 'III natural monument' WHEN 5 THEN 'IV habitat or species management area'
              WHEN 6 THEN 'V protected landscape or seascape' WHEN 7 THEN 'VI sustainable use area'
              WHEN 8 THEN 'No IUCN category' ELSE 'OECM' END AS category,
       sum(km2) / (SELECT km2 FROM area) AS share
FROM cls GROUP BY k HAVING sum(km2) > 0 ORDER BY k
