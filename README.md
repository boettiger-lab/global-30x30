# global-30x30 — geo-agent app

A geo-agent configuration for exploring the spatial and social context of the **Kunming-Montreal Global Biodiversity Framework Target 3** ("30×30") — the commitment that at least 30% of terrestrial, inland water, marine and coastal areas be effectively conserved by 2030.

Inspired by the analysis in Fajardo et al. 2026, *Social implications of the 30×30 global conservation target* (Nature Communications, [doi:10.1038/s41467-026-71860-8](https://doi.org/10.1038/s41467-026-71860-8)). See [`coverage.md`](coverage.md) for which of that paper's analyses can and cannot be reproduced from the current STAC catalog.

A second app, the IUCN species explorer, is served at `/iucn/`: pick any species with an IUCN range map to see its range, GBIF records, Red List assessment and how much of its range is protected. See [`iucn/README.md`](iucn/README.md).

## Layers

The layer menu groups the datasets as follows:

- **Protected & Conserved Areas**: WDPA, WD-OECM, EBSAs (2023) and high seas MPA candidates
- **Indigenous & Community Lands**: LandMark community and indicative lands, ICCA Registry
- **Biodiversity Context**: IUCN species richness (2025), IUCN habitat classes (Lumbierres 2021), terrestrial (WWF) and marine (MEOW) ecoregions, Longhurst provinces
- **Nature's Contributions to People**: NCP biodiversity and natural habitat, irrecoverable and vulnerable carbon
- **Biodiversity Intactness (GLOBIO MSA)**: 2015 baseline and three 2050 scenarios
- **Population**: GHS-POP 2020
- **Ecosystems & Freshwater**: land cover (CGLS 2019), tree cover and its loss (Hansen), lakes and wetlands (GLWD v2), Ramsar sites, HydroBASINS
- **Marine Boundaries**: EEZs and the high seas, extended continental shelves, regional fisheries bodies and VME closures
- **Coastal & Marine Ecosystems**: mangroves (1985–2025), coral reefs, seagrass, tidal marshes and tidal wetland change
- **Human Pressures**: human modification (gHM), fishing effort (2012–2024), shipping density, pesticide pollution risk
- **Administrative Boundaries**: Overture countries and regions

The agent can also query IUCN ranges and taxonomy, GBIF, iNaturalist and the Corruption Perceptions Index, which have no map layer.

## Repository structure

```
index.html          ← HTML shell — loads core JS/CSS from CDN
layers-input.json   ← STAC collections + LLM settings + welcome examples
system-prompt.md    ← LLM system prompt (30×30 framing + caveats)
iucn/               ← IUCN species explorer (glen core + controls and charts plugins)
sdm/                ← species distribution model builder
k8s/                ← Kubernetes deployment manifests (optional)
```

This is a fork of [`SchmidtDSE/glen-template`](https://github.com/SchmidtDSE/glen-template); the JavaScript runtime is loaded from CDN. See the [geo-agent docs](https://schmidtdse.github.io/glen/) for the full configuration reference.

## Local preview

```bash
python -m http.server 8000
# Open http://localhost:8000 — enter an API key in the settings panel
```
