# Reproducibility coverage

This app's layers are a partial reproduction kit for Fajardo et al. 2026, *Social implications of the 30×30 global conservation target* (Nature Communications, [doi:10.1038/s41467-026-71860-8](https://doi.org/10.1038/s41467-026-71860-8)). The table below tracks what we can and cannot reproduce against the paper's reported figures.

Datasets we currently lack are tracked in [boettiger-lab/data-workflows#161](https://github.com/boettiger-lab/data-workflows/issues/161) — see also #140 (Theobald gHM), #157 (KBA + IUCN AOH ranges).

## Reproducibility status by figure / table

| Paper artefact | What it shows | Reproducible? | Blocker |
|---|---|:---:|---|
| **Headline: 396 M in existing PAs, 1.15 B within 10 km** | Resident + buffer population for current PA/OECM network | 🟡 Resident, by a different method | On our data the paper's cell rule gives 261 M and an exact count 213 M (both with Protected Planet's filters). The rest of the gap to 396 M comes from the paper's inputs; see [Why the paper's coverage figures are higher](#why-the-papers-coverage-figures-are-higher). The 10 km buffer figure still needs a spatial buffer step. |
| **Fig 1 — scenario maps** | Three Target-3 scenarios overlaid with current PAs | ❌ | Scenario rasters not hosted; the `prioritizr` runs that produced them require species AOH, KBA, NCP, HMI we don't have |
| **Fig 2a — resident + neighbouring population by scenario** | Population in new PAs vs buffer | ❌ | Same scenario rasters |
| **Fig 2b — HDI breakdown by scenario** | % of scenario population in Low / Medium / High / Very High HDI | ❌ | MOSAIKS gridded HDI not in catalog |
| **Fig 2c — livelihood overlap (wild harvest / farm / livestock)** | % of scenario area / population overlapping each livelihood class | ❌ | Wells (wild harvesting), Lesiv/Mehrabi (farm size), GLPS v5 (livestock) all missing |
| **Fig 3 — continental HDI × population** | Per-continent comparison of scenario populations and HDI | ❌ | Both blockers above |
| **Suppl Table 1 — population in each scenario** | Per-scenario population totals + % of global | 🟡 Partial | Row for "Existing PAs" only; scenario rows need the rasters |
| **Suppl Table 2 — population in scenarios by continent** | Continent-level totals | 🟡 Partial | Existing-PA row only |
| **Suppl Table 3 — population × HDI** | All scenarios × HDI groups | ❌ | MOSAIKS HDI |
| **Suppl Table 4 — livelihood overlap** | Wild harvesting / farm area / livestock × scenario | ❌ | Livelihood layers |
| **Suppl Fig 1 — % global area in scenarios + buffers** | Area accounting | 🟡 Partial | Existing-PA portion only |
| **Suppl Fig 2 / 3 — spatial overlap between scenarios** | Venn / overlap maps | ❌ | Scenario rasters |
| **Suppl Fig 5 — ITT scenario distribution** | 100-replicate ITT map | 🟡 Partial | Have LandMark IPLC as a proxy, not the ICCA Registry + HMI-masked composite the paper uses |

## What we can reproduce today

These analyses are doable with the layers currently configured in `layers-input.json`:

- **Global conserved-area coverage**: `% of land area inside a designated PA or OECM` from `wdpa` and `wdoecm-may-2026`, with `cgls-lc100-2019` as the land mask (exclude `lc_class` 0/80/200 = no-data/water/sea so ocean PAs don't inflate the denominator). Measured on each feature's finest cells this is 16.60%, not the paper's 17.2%; see below.
- **Population inside conserved areas**: `ghs-pop-2020` × (`wdpa` ∪ `wdoecm-may-2026`), 248.5 M on finest cells; see below.
- **Country-level coverage**: `ISO3` on WDPA/OECM × Overture countries.
- **Ecoregion representation**: `wwf-ecoregions-2017` × (`wdpa` ∪ `wdoecm-may-2026`). % of each ecoregion inside the conserved-area network (388 of 846 ecoregions reach 17% on finest cells; 418 on h8) — speaks to the biodiversity-representation argument of the paper without reproducing the `prioritizr` optimization.
- **Biodiversity value of PAs vs unprotected**: `iucn-ranges-2025` × `wdpa`. Per-species range hex enables on-demand richness (`COUNT(DISTINCT id_no)`) for any taxon and a true per-species coverage check (what fraction of each species' range is inside the network) — closer to the paper's analysis than the old aggregated richness rasters.
- **Carbon stocks inside / outside PAs**: `irrecoverable-carbon` × `wdpa`. Closest analogue to one of the paper's 10 NCP layers (vulnerable ecosystem carbon).
- **IPLC × PA overlap**: `landmark-iplc-poly` × `wdpa`. Proxy for the ITT lens.

## Why the paper's coverage figures are higher

We ran the paper's rule on our own data to see how much of the difference it explains
(data-workflows#1010, measured 2026-11-29). The paper counts a 25 km² Mollweide cell as protected
when at least half of it is covered, and counts everyone in that cell. We applied that rule, and an
exact count, to GHS-POP 2020 at its own ~90 m pixels, with WDPA (June 2026) and WD-OECM (May 2026)
dissolved so that nobody is counted twice.

| People in protected areas and OECMs (GHS-POP 2020) | All statuses | Protected Planet's filters |
|---|---|---|
| Exact: each pixel weighted by its share inside | 236.0 M | 212.6 M |
| The paper's rule: 25 km² cells at least half covered | 285.8 M | 261.4 M |
| Fajardo et al. 2026, as published | | 396 M |

With the same filters on the same data, the cell rule gives 261 M against an exact 213 M. That is
about 49 M of the 183 M gap. The rule inflates most where protected areas are small and dense
(Germany: 18.3 M against an exact 5.4 M; the United Kingdom: 4.9 M against 2.0 M) and changes
little where they are large.

The rest of the gap, about 135 M, has to come from the paper's inputs. It used WDPA August 2024,
added point-only sites as circles of their reported area, and used supplementary data for China and
India. WDPA withholds most Chinese and Indian sites: on our data China has 6.8 M people inside
protected areas and India 0.6 M. That is likely the largest part of the difference.

An earlier version of this section said the paper's figure is high because it counts whole coarse
cells, and showed that unioning WDPA and WD-OECM on `h8` cells (385.5 M) came close to 396 M. That
match was a coincidence of two different coarse-cell rules, not a reproduction. The cell rule
explains only a quarter of the gap.

| Figure | Paper | Exact on our data |
|---|---|---|
| People in PAs + OECMs, Protected Planet's filters | 396 M | 212.6 M |
| People in PAs + OECMs, all statuses | | 236.0 M |
| People in WDPA alone | | 208.3 M |
| Land in PAs + OECMs, excluding Antarctica | 17.2% | 16.58% |
| Ecoregions with at least 17% protected | | 388 |

Per-country figures (exact and the paper's rule, with and without the filters) are in the WDPA
collection's `wdpa-people-by-country-parquet` table, published with data-workflows#1098. Use it for
population questions rather than summing population over hex cells: the resolution 9 hex with
`cover_frac` runs about 6% high, because people live more densely just outside protected-area
boundaries than just inside.

These notes are for people. The app's system prompt deliberately does not mention the
paper's figures, so the model is not steered toward a method that matches them.

## Things we should *not* fabricate

If a user asks for HDI breakdowns, wild-harvesting estimates, farm-size or livestock-area overlaps, or scenario-specific results: say plainly we don't host those layers and point at the source datasets in [data-workflows#161](https://github.com/boettiger-lab/data-workflows/issues/161). Do not substitute unrelated layers (e.g. don't approximate HDI with SVI — SVI is US-only and a different construct).
