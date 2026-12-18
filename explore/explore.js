/**
 * explore.js — What the Explore tab of the global 30x30 app adds to glen v5's
 * report, as a plugin listed in layers-input.json.
 *
 * The Explore tab has two ways in (SchmidtDSE/glen#627): a species, or a
 * region (the World, a country, a province or state, a protected area, or a
 * drawn or uploaded area). For a species this plugin adds the species card,
 * whose photo and description come from web APIs rather than SQL, and draws
 * the species on the map: its IUCN range, the protected cells, the area of
 * habitat, the climate exposure in it, and its GBIF records. For a region it
 * gives the `{{RES}}` token: the H3 resolution of the region's `{{CELLS}}`,
 * 6 for the World and 8 for every other kind.
 *
 * Ported from glen's preview/iucn.js (v5.7.0), which was ported from the
 * retired /iucn/ app's species.js.
 *
 * Options: `paths` to the datasets, as the config's tokens give them: the
 * IUCN index and hex, the GBIF index and hex, WDPA and OECM hex, the
 * taxonomy, the habitat map and its crosswalk, the elevation model, and the
 * CHELSA bioclimate folder. The exposure layer shows the period of the
 * EXPOSURE_PERIOD control.
 */


// IUCN Red List category names and colours (IUCN's own palette).
const CATEGORIES = {
    EX: ['Extinct', '#000000', '#fff'],
    EW: ['Extinct in the Wild', '#542344', '#fff'],
    CR: ['Critically Endangered', '#d81e05', '#fff'],
    EN: ['Endangered', '#fc7f3f', '#1a1a1a'],
    VU: ['Vulnerable', '#f9e814', '#1a1a1a'],
    NT: ['Near Threatened', '#cce226', '#1a1a1a'],
    LC: ['Least Concern', '#60c659', '#1a1a1a'],
    DD: ['Data Deficient', '#d1d1c6', '#1a1a1a'],
};
const GBIF_FILTER = `NOT list_has_any(issue, ['ZERO_COORDINATE', 'COORDINATE_INVALID', 'COORDINATE_OUT_OF_RANGE', 'COUNTRY_COORDINATE_MISMATCH'])
  AND coalesce(occurrencestatus, 'PRESENT') <> 'ABSENT' AND basisofrecord NOT IN ('FOSSIL_SPECIMEN', 'LIVING_SPECIMEN')`;
const SAFE_NAME = /^[A-Z][a-z]+( [a-z][a-z-]*){1,2}$/;
const RANGE = 'iucn-range';
const PROTECTED = 'protected-in-range';
const HABITAT = 'area-of-habitat';
const EXPOSURE = 'climate-exposure';
const RECORDS = 'gbif-records';
const COLORS = { strict: '#e8a33d', other: '#5b8cc0', oecm: '#4db6ac', aoh: '#1b5e20', exposed: '#c62828' };
// cells drawn: the finest H3 resolution that keeps the range under this many
const MAX_CELLS = 25000;
const WDPA_FILTER = "STATUS <> 'Proposed' AND DESIG_ENG <> 'UNESCO-MAB Biosphere Reserve'";

/** The range CTEs the cell queries share: h0s, src, nr (the range's resolution), rng, and dr (the drawing resolution). */
export function rangeCtes(paths, id, presence) {
    return `h0s AS (SELECT DISTINCT h0 FROM read_parquet('${paths.iucn_index}') WHERE id_no = ${id}),
        src AS (SELECT native_res, h8, h6, h5 FROM read_parquet('${paths.iucn_hex}', hive_partitioning = true)
                WHERE h0 IN (SELECT h0 FROM h0s) AND id_no = ${id} AND presence IN (${presence}) AND origin IN (1, 2)),
        nr AS (SELECT CASE WHEN min(native_res) >= 8 THEN 8 WHEN min(native_res) >= 6 THEN 6 ELSE 5 END AS r FROM src),
        rng AS (SELECT DISTINCT CASE (SELECT r FROM nr) WHEN 8 THEN h8 WHEN 6 THEN h6 ELSE h5 END AS cell FROM src),
        dr AS (SELECT CASE WHEN n <= ${MAX_CELLS} THEN 8 WHEN n <= ${MAX_CELLS} * 7 THEN 7 WHEN n <= ${MAX_CELLS} * 49 THEN 6
                           WHEN n <= ${MAX_CELLS} * 343 THEN 5 ELSE 4 END AS r
               FROM (SELECT count(*) * pow(7, 8 - (SELECT r FROM nr)) AS n FROM rng))`;
}
const IN_RANGE = 'h0 IN (SELECT h0 FROM h0s) AND h3_cell_to_parent(h8, (SELECT r FROM nr)) IN (SELECT cell FROM rng)';

/**
 * The protected cells of the range at the drawing resolution: how many of
 * each cell's resolution-8 children are in strict (s) or other (o)
 * protected areas, or in OECMs outside them (e).
 */
export function protectedCellsSql(paths, id, presence, oecm) {
    return `WITH ${rangeCtes(paths, id, presence)},
        pa AS (SELECT h8, max(CASE WHEN IUCN_CAT IN ('Ia', 'Ib', 'II') THEN 2 ELSE 1 END) AS lvl
               FROM read_parquet('${paths.wdpa_hex}', hive_partitioning = true) WHERE ${IN_RANGE} AND ${WDPA_FILTER} GROUP BY h8),
        oe AS (SELECT DISTINCT h8 FROM read_parquet('${paths.oecm_hex}', hive_partitioning = true)
               WHERE ${oecm ? 1 : 0} = 1 AND ${IN_RANGE} AND h8 NOT IN (SELECT h8 FROM pa)),
        pc AS (SELECT h3_cell_to_parent(h8, (SELECT r FROM dr)) AS c, count(*) FILTER (lvl = 2) AS s, count(*) FILTER (lvl = 1) AS o, 0 AS e FROM pa GROUP BY 1
               UNION ALL SELECT h3_cell_to_parent(h8, (SELECT r FROM dr)), 0, 0, count(*) FROM oe GROUP BY 1)
        SELECT h3_h3_to_string(c) AS c, sum(s)::INT AS s, sum(o)::INT AS o, sum(e)::INT AS e, any_value((SELECT r FROM dr)) AS res
        FROM pc GROUP BY c`;
}

export const PERIODS = ['2011-2040', '2041-2070', '2071-2100'];

/**
 * Climate exposure at the drawing resolution (after Trisos et al. 2020, as the
 * Climate section counts it): for each period, the share of each cell's
 * resolution-8 children whose projected mean annual temperature (median of
 * five models) passes the warmest 1981–2010 temperature in the range.
 */
export function exposureCellsSql(paths, id, presence, ssp) {
    if (!/^ssp\d{3}$/.test(ssp)) throw new Error(`no climate scenario "${ssp}"`);
    const inRange = IN_RANGE;
    const fut = PERIODS.map((per, i) => `SELECT ${i} AS p, h8, bio1_median AS m
        FROM read_parquet('${paths.climate}/${ssp}-${per}/hex/h0=*/data_0.parquet', hive_partitioning = true) WHERE ${inRange}`).join(' UNION ALL ');
    return `WITH ${rangeCtes(paths, id, presence)},
        b AS (SELECT h8 FROM read_parquet('${paths.climate}/baseline-1981-2010/hex/h0=*/data_0.parquet', hive_partitioning = true) WHERE ${inRange}),
        lim AS (SELECT max(bio1) AS t FROM read_parquet('${paths.climate}/baseline-1981-2010/hex/h0=*/data_0.parquet', hive_partitioning = true) WHERE ${inRange}),
        f AS (${fut}),
        j AS (SELECT f.* FROM f JOIN b USING (h8)),
        disp AS (SELECT h3_cell_to_parent(h8, (SELECT r FROM dr)) AS c,
                        ${PERIODS.map((_, i) => `coalesce(avg(CASE WHEN p = ${i} THEN (m > (SELECT t FROM lim))::INT END), 0) AS e${i}`).join(', ')}
                 FROM j GROUP BY 1)
        SELECT h3_h3_to_string(c) AS c, ${PERIODS.map((_, i) => `e${i}`).join(', ')} FROM disp
        WHERE greatest(${PERIODS.map((_, i) => `e${i}`).join(', ')}) > 0`;
}

/**
 * The area of habitat at the drawing resolution: each cell's share that is
 * the species' habitat (by the Lumbierres map and the IUCN habitat codes)
 * within its elevation limits, as the Habitat section's figures count it.
 */
export function habitatCellsSql(paths, id, presence) {
    const elev = col => `CASE WHEN isnan(try_cast(${col} AS DOUBLE)) THEN NULL ELSE try_cast(${col} AS DOUBLE) END`;
    return `WITH ${rangeCtes(paths, id, presence)},
        tx AS (SELECT habitat_codes, ${elev('elevation_lower_m')} AS lo, ${elev('elevation_upper_m')} AS hi
               FROM read_parquet('${paths.taxonomy}') WHERE sis_taxon_id = ${id}),
        cls AS (SELECT DISTINCT habitat_class FROM read_parquet('${paths.crosswalk}')
                WHERE iucn_habitat_code IN (SELECT unnest(habitat_codes) FROM tx)),
        hab AS (SELECT h9, coalesce(sum(frac) FILTER (habitat_class IN (SELECT habitat_class FROM cls)), 0) AS s
                FROM read_parquet('${paths.habitat_map}', hive_partitioning = true) WHERE ${IN_RANGE} GROUP BY h9),
        dem AS (SELECT h9, elevation FROM read_parquet('${paths.dem}', hive_partitioning = true) WHERE ${IN_RANGE}),
        j AS (SELECT hab.h9, hab.s * h3_cell_area(hab.h9, 'km^2') AS hk FROM hab LEFT JOIN dem d USING (h9)
              WHERE hab.s > 0 AND (d.elevation IS NULL OR (((SELECT lo FROM tx) IS NULL OR d.elevation >= (SELECT lo FROM tx))
                                   AND ((SELECT hi FROM tx) IS NULL OR d.elevation <= (SELECT hi FROM tx))))),
        disp AS (SELECT h3_cell_to_parent(h9, (SELECT r FROM dr)) AS c, sum(hk) AS k FROM j GROUP BY 1)
        SELECT h3_h3_to_string(c) AS c, least(1, k / h3_cell_area(c, 'km^2')) AS f FROM disp`;
}


async function wikipedia(name) {
    try {
        const res = await fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(name.replace(/ /g, '_'))}`);
        if (!res.ok) return null;
        const d = await res.json();
        if (d.type !== 'standard' || !d.extract) return null;
        return { text: d.extract, url: d.content_urls?.desktop?.page, image: d.thumbnail?.source || null };
    } catch { return null; }
}

async function inatPhoto(name) {
    try {
        const res = await fetch(`https://api.inaturalist.org/v1/taxa?q=${encodeURIComponent(name)}&rank=species&per_page=5`);
        if (!res.ok) return null;
        const hit = (await res.json()).results?.find(r => r.name === name && r.default_photo);
        return hit ? { src: hit.default_photo.medium_url, credit: hit.default_photo.attribution, url: `https://www.inaturalist.org/taxa/${hit.id}` } : null;
    } catch { return null; }
}

const CSS = `
.iucn-card { display: grid; grid-template-columns: 112px 1fr; gap: 10px 12px; align-items: start; }
.iucn-photo img { width: 112px; height: 112px; object-fit: cover; border-radius: 6px; display: block; }
.iucn-photo .iucn-credit { font-size: 10px; color: var(--text-3, #888); margin-top: 2px; overflow-wrap: anywhere; }
.iucn-nophoto { width: 112px; height: 112px; border-radius: 6px; background: var(--surface, #eee); display: grid; place-items: center; font-size: 11px; color: var(--text-3, #888); }
.iucn-common { font-size: 17px; font-weight: 600; }
.iucn-sci { font-style: italic; color: var(--text-2, #555); margin-bottom: 6px; }
.iucn-cat { display: inline-block; padding: 2px 8px; border-radius: 10px; font-size: 12px; font-weight: 600; }
.iucn-about { grid-column: 1 / -1; font-size: 13px; line-height: 1.45; }
.iucn-about .iucn-source { font-size: 11px; color: var(--text-3, #888); }
`;
const LIST_CSS = `
.iucn-list-summary { font-size: 13px; line-height: 1.45; margin: 0 0 8px; }
.iucn-list { width: 100%; table-layout: auto; }
.iucn-list td { vertical-align: top; }
.iucn-list td:first-child { overflow-wrap: anywhere; }
.iucn-list .num { text-align: right; white-space: nowrap; }
.iucn-list .iucn-sub { font-size: 11px; color: var(--text-2, #555); }
.iucn-list .iucn-cat { font-size: 11px; padding: 1px 6px; }
.iucn-pick { font-weight: 600; }
.iucn-more { margin-top: 8px; }
`;
const ECO_CSS = `
.eco-dot { display: inline-block; width: 9px; height: 9px; border-radius: 2px; margin-right: 5px; vertical-align: baseline; }
.eco-bar-cell { width: 34%; min-width: 70px; }
.eco-bar { position: relative; display: flex; height: 10px; background: #e6e6e0; border-radius: 2px; margin-top: 4px; }
.eco-strict { background: #e8a33d; }
.eco-other { background: #5b8cc0; }
.eco-bar .eco-target { position: absolute; left: 30%; top: -3px; bottom: -3px; width: 2px; background: #333; }
.eco-key { font-weight: normal; font-size: 11px; white-space: nowrap; }
.eco-key span { display: inline-block; width: 9px; height: 9px; margin: 0 3px 0 6px; }
.eco-note { font-size: 11px; color: var(--text-2, #555); margin: 6px 0 0; }
`;

export default {
    name: 'global-30x30-explore',

    setup(ctx, options = {}) {
        const paths = options.paths || {};

        // The resolution of the region's cells: the World's are resolution 6,
        // which keeps its queries to about half a minute; every other kind's
        // are resolution 8.
        ctx.reportToken('RES', ({ subject }) => (subject?.kind === 'region' ? '6' : '8'));

        // The species' photo, names, Red List category and Wikipedia summary.
        ctx.cardType('species-card', {
            async load({ subject }) {
                if (!subject?.name) return null;
                const [wiki, photo] = await Promise.all([wikipedia(subject.name), inatPhoto(subject.name)]);
                return { wiki, photo };
            },
            render(el, card, data, { subject, escapeHtml: esc }) {
                const cat = CATEGORIES[subject?.cat];
                const w = data?.wiki, p = data?.photo;
                const img = w?.image ? { src: w.image, credit: 'Wikipedia', url: w.url } : p;
                el.innerHTML = `<div class="iucn-card">
                    <div class="iucn-photo">${img
                        ? `<a href="${esc(img.url || '#')}" target="_blank" rel="noopener"><img src="${esc(img.src)}" alt="${esc(subject.common || subject.name)}"></a><div class="iucn-credit">${esc(img.credit || '')}</div>`
                        : '<div class="iucn-nophoto">No photo</div>'}</div>
                    <div>
                        <div class="iucn-common">${esc(subject.common || subject.name)}</div>
                        <div class="iucn-sci">${esc(subject.name)}</div>
                        ${cat ? `<span class="iucn-cat" style="background:${cat[1]};color:${cat[2]}">${esc(cat[0])} on the IUCN Red List</span>` : '<span class="iucn-cat">Not evaluated</span>'}
                    </div>
                    ${w ? `<div class="iucn-about">${esc(w.text)} <span class="iucn-source">Source: <a href="${esc(w.url)}" target="_blank" rel="noopener">Wikipedia</a></span></div>` : ''}
                </div>`;
            },
            describe(card, data) {
                return data?.wiki ? [{ label: 'Wikipedia summary', value: data.wiki.text }] : [];
            },
            css: CSS,
        });

        // The threatened species of a region, one row each. A species' name
        // chooses it as the subject; its link opens it on a page of its own.
        ctx.cardType('species-list', {
            render(el, card, rows, { escapeHtml: esc }) {
                if (!rows?.length) {
                    el.innerHTML = '<p class="report-card-empty">No threatened species has a range here.</p>';
                    return;
                }
                const shown = Number(card.limit) || 15;
                const counts = ['CR', 'EN', 'VU'].map(c => [c, rows.filter(r => r.cat === c).length]);
                const only = rows.filter(r => Number(r.share) >= 0.995).length;
                const num = v => Number(v).toLocaleString(undefined, { maximumFractionDigits: 0 });
                const pct = v => `${(100 * Number(v)).toLocaleString(undefined, { maximumFractionDigits: Number(v) < 0.01 ? 1 : 0 })}%`;
                const badge = c => { const k = CATEGORIES[c]; return k ? `<span class="iucn-cat" title="${esc(k[0])}" style="background:${k[1]};color:${k[2]}">${esc(c)}</span>` : esc(c || ''); };
                const row = r => {
                    const cls = r.class && r.class !== 'nan' ? r.class : '';
                    const sub = [r.common ? `<i>${esc(r.name)}</i>` : '', esc(cls)].filter(Boolean).join(' · ');
                    return `<tr>
                    <td><a class="iucn-pick" href="?subject=species:${encodeURIComponent(r.id)}" data-id="${esc(String(r.id))}">${esc(r.common || r.name)}</a>${sub ? `<div class="iucn-sub">${sub}</div>` : ''}</td>
                    <td>${badge(r.cat)}</td>
                    <td class="num">${num(r.area_km2)}</td>
                    <td class="num">${pct(r.share)}</td></tr>`;
                };
                const draw = n => {
                    el.innerHTML = `<p class="iucn-list-summary">${num(rows.length)} threatened species have part of their range here: ${counts.map(([c, k]) => `${num(k)} ${esc(CATEGORIES[c][0].toLowerCase())}`).join(', ')}. ${num(only)} of them are found nowhere else.</p>
                    <div class="report-table-wrap"><table class="report-table iucn-list"><thead><tr>
                        <th scope="col">Species</th><th scope="col"><abbr title="IUCN Red List category">Cat.</abbr></th><th scope="col" class="num" title="Area of the range in this area">km² here</th><th scope="col" class="num" title="Share of the species' whole range that lies in this area">Share</th>
                    </tr></thead><tbody>${rows.slice(0, n).map(row).join('')}</tbody></table></div>
                    ${rows.length > n ? `<button type="button" class="iucn-more">Show all ${num(rows.length)}</button>` : ''}`;
                    el.querySelector('.iucn-more')?.addEventListener('click', () => draw(rows.length));
                };
                draw(shown);
                if (el.dataset.iucnPick) return;
                el.dataset.iucnPick = '1';
                el.addEventListener('click', e => {
                    const a = e.target.closest?.('a.iucn-pick');
                    if (!a || e.ctrlKey || e.metaKey || e.shiftKey || e.button || !ctx.report) return;
                    e.preventDefault();
                    // glen v5.7.0 drops the first choice of a search kind not yet
                    // opened: it marks the kind's empty list loaded without choosing
                    // again (SchmidtDSE/glen#628). A second call then looks the species up.
                    const pick = () => ctx.report.choose(a.dataset.id, { kind: 'species', source: 'table' });
                    const r = pick();
                    if (r?.pending && !r.promise) pick();
                });
            },
            describe(card, rows) {
                return (rows || []).slice(0, 25).map(r => ({
                    label: `${r.common || r.name} (${r.name}, ${r.cat})`,
                    value: `${Math.round(r.area_km2).toLocaleString()} km², ${(100 * r.share).toFixed(1)}% of its range`,
                }));
            },
            css: LIST_CSS,
        });

        // The ecoregions of a region, one row each, with a bar for the share
        // of each that is protected within the region and a mark at 30%.
        ctx.cardType('ecoregion-list', {
            render(el, card, rows, { escapeHtml: esc }) {
                if (!rows?.length) {
                    el.innerHTML = '<p class="report-card-empty">No ecoregion covers this area.</p>';
                    return;
                }
                const num = v => Number(v).toLocaleString(undefined, { maximumFractionDigits: 0 });
                const pct = v => `${(100 * Number(v)).toLocaleString(undefined, { maximumFractionDigits: Number(v) < 0.1 ? 1 : 0 })}%`;
                const biomes = new Set(rows.map(r => r.biome)).size;
                const met = rows.filter(r => Number(r.protected) >= 0.3);
                const metShare = met.reduce((a, r) => a + Number(r.share), 0);
                const shown = Number(card.limit) || 15;
                const row = r => {
                    const p = Math.min(1, Number(r.protected) || 0), st = Math.min(p, Number(r.strict) || 0);
                    return `<tr>
                    <td><span class="eco-dot" style="background:${esc(/^#[0-9a-f]{6}$/i.test(r.color || '') ? r.color : '#999')}"></span>${esc(r.name)}<div class="iucn-sub">${esc(r.biome)}</div></td>
                    <td class="num">${num(r.area_km2)}</td>
                    <td class="eco-bar-cell"><div class="eco-bar" title="${pct(st)} strict, ${pct(p)} in all"><span class="eco-strict" style="width:${100 * st}%"></span><span class="eco-other" style="width:${100 * (p - st)}%"></span><i class="eco-target"></i></div></td>
                    <td class="num">${pct(p)}</td></tr>`;
                };
                const draw = n => {
                    el.innerHTML = `<p class="iucn-list-summary">The area spans ${num(rows.length)} ecoregion${rows.length === 1 ? '' : 's'} in ${num(biomes)} biome${biomes === 1 ? '' : 's'}. In ${num(met.length)} of them at least 30% of their part of the area is protected, and these cover ${pct(metShare)} of the area.</p>
                    <div class="report-table-wrap"><table class="report-table iucn-list"><thead><tr>
                        <th scope="col">Ecoregion</th><th scope="col" class="num">km² here</th><th scope="col"><span class="eco-key"><span class="eco-strict"></span>Strict <span class="eco-other"></span>Other</span></th><th scope="col" class="num">Protected</th>
                    </tr></thead><tbody>${rows.slice(0, n).map(row).join('')}</tbody></table></div>
                    <p class="eco-note">The mark on each bar is at 30%.</p>
                    ${rows.length > n ? `<button type="button" class="iucn-more">Show all ${num(rows.length)}</button>` : ''}`;
                    el.querySelector('.iucn-more')?.addEventListener('click', () => draw(rows.length));
                };
                draw(shown);
            },
            describe(card, rows) {
                return (rows || []).slice(0, 25).map(r => ({
                    label: `${r.name} (${r.biome})`,
                    value: `${Math.round(r.area_km2).toLocaleString()} km² here, ${(100 * r.protected).toFixed(1)}% protected, ${(100 * r.strict).toFixed(1)}% strict`,
                }));
            },
            css: ECO_CSS,
        });

        // The range, its protected cells, its area of habitat and the records
        // on the map, for the species chosen. The protected cells and the
        // habitat wait until their section has loaded, as its figures do, so
        // a section that loads in view costs nothing before it is seen.
        ctx.onReady(() => {
            const report = ctx.report, mm = ctx.map, ml = mm?.map;
            if (!report || !ml || !paths.iucn_hex) return;
            const EMPTY = { type: 'FeatureCollection', features: [] };
            const setLayer = (id, geojson, opts, paint = {}) => {
                const lid = `upload-${id}`;
                if (mm.layers.has(lid) && ml.getSource(lid)) ml.getSource(lid).setData(geojson);
                else {
                    mm.addUploadedLayer({ id, geojson, fitBounds: false, ...opts });
                    for (const [layer, props] of Object.entries(paint)) {
                        const target = layer === 'outline' ? `${lid}-outline` : lid;
                        if (ml.getLayer(target)) for (const [k, v] of Object.entries(props)) ml.setPaintProperty(target, k, v);
                    }
                }
                // the range at the bottom, then the habitat, the protected cells and the records on top
                for (const l of [RANGE, HABITAT, PROTECTED, EXPOSURE, RECORDS]) {
                    for (const x of [`upload-${l}`, `upload-${l}-outline`]) if (ml.getLayer(x)) ml.moveLayer(x);
                }
            };
            const settings = () => {
                const t = ctx.params?.tokens?.() || {};
                return {
                    presence: /^[\d, ]+$/.test(t.PRESENCE || '') ? t.PRESENCE : '1, 2, 3',
                    oecm: t.OECM === '1',
                    since: Number(t.SINCE) || 0,
                    ssp: /^ssp\d{3}$/.test(t.SSP || '') ? t.SSP : 'ssp370',
                    // the period the exposure layer shows; the layer holds all three
                    period: Math.max(0, PERIODS.indexOf(t.EXPOSURE_PERIOD || '2041-2070')),
                };
            };
            const sectionReady = id => {
                const sec = report.spec.sections.find(x => x.id === id);
                return Boolean(sec) && report.applies(sec) && !report.waiting?.(sec);
            };
            const drawn = new Map();   // layer → the key it was drawn for
            let subjectKey = null;

            const cellPolys = (h3, rows, props) => ({ type: 'FeatureCollection', features: rows.map(r => ({
                type: 'Feature', properties: props(r), geometry: { type: 'Polygon', coordinates: [h3.cellToBoundary(r.c, true)] },
            })) });

            const layers = {
                async [RANGE](row, st, h3) {
                    const id = Number(row.id);
                    const cells = await ctx.query(`
                        WITH src AS (SELECT native_res, h7, h6, h5, h4 FROM read_parquet('${paths.iucn_hex}', hive_partitioning = true)
                                     WHERE h0 IN (SELECT DISTINCT h0 FROM read_parquet('${paths.iucn_index}') WHERE id_no = ${id})
                                       AND id_no = ${id} AND presence IN (${st.presence}) AND origin IN (1, 2)),
                        k AS (SELECT min(native_res) AS m, count(DISTINCT h6) AS n6 FROM src)
                        SELECT DISTINCT h3_h3_to_string(CASE
                            WHEN (SELECT m FROM k) >= 8 AND (SELECT n6 FROM k) < 3000 THEN h7
                            WHEN (SELECT m FROM k) >= 6 AND (SELECT n6 FROM k) < 20000 THEN h6
                            WHEN (SELECT n6 FROM k) < 140000 THEN h5 ELSE h4 END) AS cell FROM src`);
                    const coords = h3.cellsToMultiPolygon(cells.map(c => c.cell).filter(Boolean), true);
                    const fc = { type: 'FeatureCollection', features: coords.length ? [{ type: 'Feature', properties: { layer: 'IUCN range' }, geometry: { type: 'MultiPolygon', coordinates: coords } }] : [] };
                    return () => {
                        setLayer(RANGE, fc, { displayName: 'IUCN range', fillColor: '#7cb342', outlineColor: '#33691e', opacity: 0.35, tooltipFields: ['layer'] });
                        fitTo(ml, fc);
                    };
                },
                async [PROTECTED](row, st, h3) {
                    if (!sectionReady('protection') || !paths.wdpa_hex) return null;
                    const rows = await ctx.query(protectedCellsSql(paths, Number(row.id), st.presence, st.oecm));
                    const full = 7 ** (8 - Number(rows[0]?.res ?? 8));
                    const fc = cellPolys(h3, rows.filter(r => r.s + r.o + r.e > 0), r => {
                        const prot = Math.min(1, (r.s + r.o + r.e) / full);
                        const cls = r.s >= r.o && r.s >= r.e ? 'strict' : r.o >= r.e ? 'other' : 'oecm';
                        return {
                            cls, cover: prot,
                            protection: { strict: 'Mostly strict protected areas', other: 'Mostly other protected areas', oecm: 'Mostly OECMs' }[cls],
                            'share of cell protected': `${Math.round(100 * prot)}%`,
                        };
                    });
                    const color = ['match', ['get', 'cls'], 'strict', COLORS.strict, 'oecm', COLORS.oecm, COLORS.other];
                    return () => setLayer(PROTECTED, fc, {
                        displayName: 'Protected areas in the range', fillColor: COLORS.other, outlineColor: COLORS.other, opacity: 0.6,
                        tooltipFields: ['protection', 'share of cell protected'],
                    }, { fill: { 'fill-color': color, 'fill-opacity': ['+', 0.3, ['*', 0.45, ['get', 'cover']]] }, outline: { 'line-color': color, 'line-width': 0.3 } });
                },
                async [HABITAT](row, st, h3) {
                    if (!sectionReady('habitat') || !paths.habitat_map) return null;
                    const rows = await ctx.query(habitatCellsSql(paths, Number(row.id), st.presence));
                    const fc = cellPolys(h3, rows, r => ({ share: Number(r.f), 'share of cell that is habitat': `${Math.round(100 * Number(r.f))}%` }));
                    return () => setLayer(HABITAT, fc, {
                        displayName: 'Area of habitat', fillColor: COLORS.aoh, outlineColor: COLORS.aoh, opacity: 0.5,
                        tooltipFields: ['share of cell that is habitat'],
                    }, { fill: { 'fill-opacity': ['+', 0.1, ['*', 0.5, ['get', 'share']]] }, outline: { 'line-opacity': 0 } });
                },
                async [EXPOSURE](row, st, h3) {
                    if (!sectionReady('projection') || !paths.climate) return null;
                    const rows = await ctx.query(exposureCellsSql(paths, Number(row.id), st.presence, st.ssp));
                    const pct = v => `${Math.round(100 * Number(v))}%`;
                    const fc = cellPolys(h3, rows, r => ({
                        e0: Number(r.e0), e1: Number(r.e1), e2: Number(r.e2),
                        ...Object.fromEntries(PERIODS.map((per, i) => [`exposed ${per.replace('-', '–')}`, pct(r[`e${i}`])])),
                    }));
                    return () => {
                        setLayer(EXPOSURE, fc, {
                            displayName: 'Climate exposure', fillColor: COLORS.exposed, outlineColor: COLORS.exposed, opacity: 0.6,
                            tooltipFields: PERIODS.map(per => `exposed ${per.replace('-', '–')}`),
                        }, { outline: { 'line-opacity': 0 } });
                        showPeriod(settings().period);
                    };
                },
                async [RECORDS](row, st, h3) {
                    if (!SAFE_NAME.test(row.name || '') || !paths.gbif_hex) return null;
                    const name = row.name.replace(/'/g, "''");
                    const recs = await ctx.query(`
                        WITH r AS (SELECT h6, h5, h4 FROM read_parquet('${paths.gbif_hex}', hive_partitioning = true)
                                   WHERE h0 IN (SELECT h0 FROM read_parquet('${paths.gbif_index}') WHERE species = '${name}')
                                     AND species = '${name}' AND ${GBIF_FILTER} AND (${st.since} = 0 OR "year" >= ${st.since})),
                        k AS (SELECT count(DISTINCT h6) AS n6, count(DISTINCT h5) AS n5 FROM r)
                        SELECT h3_h3_to_string(CASE WHEN (SELECT n6 FROM k) <= 1500 THEN h6 WHEN (SELECT n5 FROM k) <= 1500 THEN h5 ELSE h4 END) AS c,
                               count(*)::INT AS records
                        FROM r GROUP BY 1`);
                    const fc = cellPolys(h3, recs, r => ({ records: r.records }));
                    return () => setLayer(RECORDS, fc, { displayName: 'GBIF records', fillColor: '#7b4fc9', outlineColor: '#7b4fc9', opacity: 0.6, tooltipFields: ['records'] });
                },
            };
            // what each layer depends on, beyond the species
            const keyOf = {
                [RANGE]: st => st.presence, [PROTECTED]: st => `${st.presence}|${st.oecm}`, [HABITAT]: st => st.presence,
                [EXPOSURE]: st => `${st.presence}|${st.ssp}`, [RECORDS]: st => st.since,
            };
            // the exposure layer shows one period: the cells exposed in it, darker the more of the cell is
            const showPeriod = (i) => {
                const lid = `upload-${EXPOSURE}`;
                if (!ml.getLayer(lid)) return;
                const e = ['get', `e${i}`];
                ml.setPaintProperty(lid, 'fill-opacity', ['+', 0.2, ['*', 0.6, e]]);
                ml.setFilter(lid, ['>', e, 0]);
            };

            const update = async () => {
                const row = report.current;
                if (!row || row.kind !== 'species') {
                    // a region: no species stays on the map
                    if (subjectKey !== null) {
                        subjectKey = null;
                        drawn.clear();
                        for (const l of [RANGE, PROTECTED, HABITAT, EXPOSURE, RECORDS]) if (mm.layers.has(`upload-${l}`)) setLayer(l, EMPTY, {});
                    }
                    return;
                }
                const st = settings();
                const sk = `${row.kind}:${row.id}`;
                if (sk !== subjectKey) {
                    // a new species: nothing of the last one stays on the map
                    subjectKey = sk;
                    drawn.clear();
                    for (const l of [PROTECTED, HABITAT, EXPOSURE, RECORDS]) if (mm.layers.has(`upload-${l}`)) setLayer(l, EMPTY, {});
                }
                showPeriod(st.period);
                const h3 = await ctx.loadH3();
                for (const [name, make] of Object.entries(layers)) {
                    const key = `${sk}|${keyOf[name](st)}`;
                    if (drawn.get(name) === key) continue;
                    drawn.set(name, key);
                    make(row, st, h3).then(paint => {
                        // drawn only if nothing newer was asked for meanwhile
                        if (paint && drawn.get(name) === key) paint();
                        else if (!paint && drawn.get(name) === key) drawn.delete(name);
                    }, err => {
                        if (drawn.get(name) === key) drawn.delete(name);
                        console.warn(`[iucn] Could not draw ${name}:`, err?.message || err);
                    });
                }
            };
            const run = () => { update().catch(err => console.warn('[iucn]', err?.message || err)); };
            report.subscribe(run);
            report.onResults?.(run);
            ctx.params?.subscribe?.(run);
            run();
        });
    },
};

function fitTo(ml, fc) {
    let w = 180, s = 90, e = -180, n = -90;
    const visit = c => { if (typeof c[0] === 'number') { w = Math.min(w, c[0]); e = Math.max(e, c[0]); s = Math.min(s, c[1]); n = Math.max(n, c[1]); } else c.forEach(visit); };
    fc.features.forEach(f => visit(f.geometry.coordinates));
    if (w > e) return;
    // a range across the antimeridian spans the globe; show it whole
    if (e - w > 300) { ml.fitBounds([[-180, -60], [180, 75]], { padding: 20, duration: 800 }); return; }
    ml.fitBounds([[w, s], [e, n]], { padding: 50, duration: 800, maxZoom: 7 });
}
