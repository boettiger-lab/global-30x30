# Explore tab

The Explore tab of the main app has two ways in, after Map of Life: a species, or a
region. A reader picks one or the other; choosing a region replaces the species, and
the reverse.

- **Species:** any of the roughly 98,000 species in the IUCN 2025 range maps, found by
  scientific or common name. Its card (photo, Wikipedia summary, Red List assessment),
  then Protection, Habitat, Climate and Records, with its range, protected cells, area
  of habitat, climate exposure and GBIF records on the map.
- **Region:** the World (the default), a country, a province or state, a protected
  area, or a drawn or uploaded area. Protection gives the share of its land in
  protected areas and OECMs against the 30% target of the Global Biodiversity
  Framework. Threatened species lists the critically endangered, endangered and
  vulnerable species whose ranges reach into the area, with the share of each
  species' whole range that lies there; a species' name opens it as the subject.
  People gives the population and the share of it living in protected areas and
  OECMs, beside the share of the land. Ecosystems lists the area's ecoregions with
  the protected share of each, against the 30% mark, and its land cover classes
  with their protected parts. Carbon and pressures gives the irrecoverable carbon
  in protected areas, tree cover loss since 2001 inside and outside them, and human
  modification inside and outside them in 1990, 2005 and 2020.
  A protected area shows its WDPA record.

A link keeps the choice: `?subject=species:12520`, `?subject=country:BR`,
`?subject=province:US-CA`, `?subject=pa:916`.

Species and Region are separate sidebar tabs (`subject.tabs`, glen v5.8.0,
SchmidtDSE/glen#627). The Region tab holds the World and the country, province,
protected area and drawn or uploaded area kinds. Each tab's section menu and
settings show only its own sections and controls: Climate scenario, Occurrence
records and Climate exposure have `"when": {"kind": "species"}`.

| File | Purpose |
|---|---|
| `../layers-input.json` | `tokens`, `subject` (the kinds), `report`, `sections` and the controls |
| `explore.js` | The species card, the threatened species and ecoregion lists, the species layers on the map, and the `{{RES}}` token |
| `region/*.sql` | The Region sections' queries |

## Region kinds

Every region kind gives `{{CELLS}}` as `(h0, c)`, its cells at resolution `{{RES}}`:
resolution 8 for a country, province, protected area or drawn area, and 6 for the
World, which keeps the World's queries to about 30 seconds. A section query joins a
dataset to the area with `SEMI JOIN cells ON h3_cell_to_parent(x.h8, {{RES}}) = cells.c AND x.h0 = cells.h0`.

| Kind | Picked by | Source |
|---|---|---|
| World | default | land of every Overture country at resolution 6 |
| Country | list, map | Overture Maps divisions, countries, land (February 2026) |
| Province or state | search, map | Overture Maps divisions, first-level regions, land; id is the region code, such as `US-CA` |
| Protected area | search, map | WDPA June 2026; id is `SITE_ID` |
| Your area | draw, upload | glen's drawn or uploaded area |

Measured live on the duckdb-geo MCP server, the Protection section takes about 30 s
for the World, 7–9 s for Brazil and a few seconds for a province or protected area.
Ecosystems takes about 10 s for its ecoregions and up to 50 s for a country's land
cover, which reads every land cover fraction in the area; on the World the two take
100 s and 240 s, so the section is not computed for the World.
Carbon and pressures takes 13–26 s per query for a country and about a minute each
for the World's carbon and tree cover loss; human modification would take over four
minutes for the World, so its chart is left out there, and glen does not run a
query whose cards are all hidden.
People takes about 22 s for the World and 6–18 s for a country, province or
protected area. Threatened species takes 50–60 s for Brazil, California and the Serengeti alike. The
IUCN range hex is partitioned by `h0` but not sorted by place within a partition, so
any area reads whole partitions: about 33 s to find the ranges in the area and 20 s
for those species' whole ranges. A summary of the ranges by coarse cell, sorted by
place, would bring this to a few seconds (SchmidtDSE/geo-workflows#1181). The section is not
computed for the World.

## Methods

### Regions

Shares are of the area's land, on H3 resolution 8 cells (about 0.7 km²), or
resolution 6 cells (about 36 km²) for the World, whose coastal cells take in some sea.
Protected areas are WDPA sites that are not proposed and not UNESCO-MAB biosphere
reserves, as for a species. They are counted on their native resolution 9 cells,
each weighted by the largest share of it that any site covers, so overlapping sites
count once. Strict protection is IUCN categories Ia, Ib and II. OECMs count only with
"Protected areas and OECMs" chosen, and only where no protected area is. In the
category chart each cell counts once, at the strictest category among the sites that
cover it.

Threatened species are those the IUCN Red List (2025) assesses as critically
endangered, endangered or vulnerable, with a range map, counted where they are
extant, probably or possibly extant (as the Range control sets) and native or
reintroduced. Each range is stored at its own H3 resolution (8, 6 or 5) and is
matched at that resolution to the area's land cells summed to it, so a coarse range
counts only the land of the area inside its cells. The share of range divides that
area by the area of the species' whole range at the same resolution; a species with
a share of at least 99.5% is counted as found nowhere else. Because the area is land
only, a marine species' share counts only its coastal cells.

Ecoregions are the WWF Terrestrial Ecoregions of the World (2017), 847 ecoregions in
14 biomes, on H3 resolution 8 cells; a cell where two ecoregions meet is given to the
one with the lower `ECO_ID`. An ecoregion's protected share is that of its part of the
area. Land cover is Copernicus CGLS-LC100 for 2019, as the share of each resolution 9
cell in each class; the forest classes are joined, and water and open sea are left
out. A class's protected area weights each cell's class area by the share of the cell
that sites cover, which takes the classes to be spread evenly within a cell.

Irrecoverable carbon is the 2024 map of Noon et al. (2022) in its v2 update by
Conservation International (2025), summed to resolution 8 cells. Tree cover loss is
Hansen Global Forest Change v1.13, the area of 30 m pixels that lost tree cover in
each year from 2001 to 2025 at any canopy density, so it runs higher than Global
Forest Watch's figures at 30% canopy; it is grouped into five-year periods because
loss before 2011 was mapped with an older method. Human modification is gHM v3
(Theobald et al. 2025), the area-weighted mean of its 0 to 1 index, shown as a
percentage. For all three, a resolution 8 cell counts as protected in proportion to
the share of it that protected areas cover. Worldwide this gives 131 Gt of
irrecoverable carbon, 27% of it protected, and 6.5 million km² of tree cover loss,
12% of it inside protected areas.

Population is GHS-POP 2020 (JRC Global Human Settlement Layer, release R2023A),
apportioned by area to H3 resolution 9 cells. A cell's people count inside protected
areas in proportion to the share of the cell that sites cover, so people are taken
to be spread evenly within a cell. With OECMs counted, the live query gives 221
million people in protected areas and OECMs worldwide, against 236 million in
`s3://public-wdpa/wdpa/people-in-protected-areas-by-country.parquet`, which keeps
UNESCO-MAB biosphere reserves.

A species' protected share counts resolution 8 cells that any protected area touches,
which the region sections, weighting by cover, do not; for small protected areas the
species rule gives a larger share.

### Species

Range shares count H3 resolution 8 cells of the native, extant (optionally possibly
extant) IUCN range inside WDPA sites that are not proposed and are not UNESCO-MAB
biosphere reserves. Strict protection is IUCN categories Ia, Ib and II. The protection
score compares the protected share with a target that falls log-linearly from 100% of
ranges under 10,000 km² to 15% of ranges over 2.5 million km², the Species Protection
Score rule of Jetz et al. (2022). Map of Life applies that rule to habitat-refined
ranges, so its scores differ from these.

A species' range is the range of its current Red List `id_no` only. The range data also
holds an older, superseded `id_no` for 337 names, mostly ranges from before a species
split; these are left out (issue #75).

The map draws protected areas only where they overlap the range, as the H3 cells the
shares are counted on. Cells are grouped to the finest resolution that keeps the range
under 25,000 cells, coloured by their main kind of protection and shaded by how much of
the cell is protected. The full WDPA and OECM maps are in the layer list.

The Habitat section gives the area of habitat (Brooks et al. 2019): the H3 resolution 9
cells of the range whose class on the Lumbierres et al. (2021) habitat map matches the
species' IUCN habitat codes through the Lumbierres crosswalk, and whose mean elevation
on the Copernicus GLO-90 surface model lies within the assessment's elevation limits
(no limit where none is recorded). The share of it in protected areas is counted as for
the range, and the habitat protection score applies the same target to the area of
habitat, which is closer to Map of Life's method. The map's classes are broad, so for
generalists the area of habitat is close to the range.

The section also gives tree cover loss from Hansen Global Forest Change v1.13 (H3 resolution 8). Tree
cover in 2000 is canopy area weighted by cover. Loss is the whole area of 30 m pixels
that lost canopy in each year from 2001 to 2025, from any cause, without regrowth.
Because one is cover-weighted and the other counts whole pixels, loss is reported as a
share of land area (of the range, its protected part and the rest), not of tree cover.
The producers improved their method from 2011 on, which the chart marks.

The Climate section measures climate exposure after Trisos et al. (2020), with CHELSA 2.1
bioclimate on H3 resolution 8. The species' realized thermal limit is the warmest
1981–2010 mean annual temperature in its range; a range cell is exposed in a period when
its projected mean annual temperature exceeds that limit. It gives the exposed
share of the range for 2011–2040, 2041–2070 and 2071–2100 under the scenario chosen in
the Climate scenario setting (SSP1-2.6, SSP3-7.0 or SSP5-8.5), as the median of the five
CMIP6 models with their range, together with median warming and precipitation change,
and maps the exposed cells for a chosen period. Exposure is heat beyond the conditions
the species occupies now, not certain loss: the realized limit understates tolerance
for small ranges, and the measure leaves out habitat, land use and dispersal. The
catalogue has no future land-use layers, so the section does not project habitat change as
Map of Life does.

The Habitat section also gives the STAR threat abatement score (Mair et al. 2021): 100 times
the species' Red List weight (NT 1, VU 2, EN 3, CR 4; LC 0), spread over its area of
habitat, and split into the parts in protected areas, strict protected areas and the
rest. STAR also divides the score among threats by scope and severity, but the taxonomy
table keeps only threat codes, so that split is not shown; the restoration score needs
past habitat loss and is not computed. This is calculated from Red List data under its
non-commercial terms and is not the official STAR layer distributed through IBAT.
