# PTR2e — Deutsche Übersetzung

Foundry-VTT-Modul für das **PTR2e**-System ([pokemon-tabletop-reunited/ptr2e](https://github.com/pokemon-tabletop-reunited/ptr2e)).
Übersetzt alle Pokémon-Namen und Attackennamen zur Laufzeit ins Deutsche.

Die Übersetzungen stammen aus **offiziellen Quellen** — den deutschen Pokémon-/Attackennamen der Hauptspielreihe, wie sie über die [PokéAPI](https://github.com/PokeAPI/api-data) bereitgestellt werden.

## Status

**Phase 1 — Namen** ✅

| Inhalt | Abdeckung |
| --- | --- |
| Pokémon-Species (inkl. Mega-/Alola-/Galar-/Hisui-/Paldea-Formen) | 1035 von 1175 |
| Attacken (offizielle Spiel-Attacken + Z-Moves) | 911 von 1569 |

Die jeweils übrigen Einträge sind **PTR2e-eigene Kreationen** (Fan-Spiel-Pokémon wie aus *Pokémon Uranium*, D&D-artige Fantasy-Rassen wie *Dark Elf*, *Halfling*, *Kobold* sowie hausgemachte Tabletop-Attacken wie *Abrasion*, *Achilles Heel*). Für diese gibt es **keinen offiziellen deutschen Namen** — sie bleiben daher bewusst auf Englisch.

**Phase 2 — Beschreibungen** ✅ (teilautomatisiert)

| Inhalt | Abdeckung |
| --- | --- |
| Attacken-Beschreibungen (PTR2e-Regeltexte) | 1408 von 1408 |

Die Beschreibungen werden musterbasiert übersetzt: wiederkehrende Satzstrukturen (z. B. „On hit, the target has a N% chance of gaining E" → „Bei Treffer hat das Ziel eine N%-Chance, E zu erhalten") werden mit korrekter deutscher Wortstellung erfasst. `@Affliction`/`@Trait`/`@UUID`-Enricher, HTML-Struktur, Zahlen und Würfel bleiben erhalten. PTR2e-Stat-Abkürzungen (ATK, DEF, SPDEF etc.) werden bewusst beibehalten, da sie im gesamten System-UI verwendet werden. Komplexe/lange Beschreibungen können noch englische Reste enthalten.

## Funktionsweise

Das Modul ist **nicht-invasiv**: Es verändert **keine** persistenten Compendium- oder Dokumentdaten. Stattdessen werden die Namen zur **Render-Zeit** über Foundry-Hooks übersetzt:

- `renderCompendiumBrowser` — die Move-/Species-Listen des PTR2e-Compendium-Browsers
- `renderItemSheet` — Move-/Species-Sheets (Fenster­titel, Namensfeld, Action-Namen)
- `renderChatMessage` — Attacken-Header (`„Bisasams Absorber"`) und Inline-Referenzen
- `renderActorSheet` — Move-Listen und Species-Anzeige auf Pokémon-Bögen
- `renderCompendium` — die Standard-Foundry-Compendium-Seitenleiste

Die Zuordnung erfolgt über den **Slug** (`system.slug` bzw. `sluggify(name)`), den das PTR2e-System selbst als eindeutigen Schlüssel verwendet. Dadurch stimmt der Lookup immer exakt mit den internen Referenzen überein — Move-/Species-Verknüpfungen bleiben intakt.

## Installation

Foundry → **Module installieren** → Manifest-URL einfügen:

```
https://github.com/Charismara/ptr-ger/releases/latest/download/module.json
```

> Das PTR2e-System muss installiert und aktiviert sein.

## Releases & Versionierung

Ein GitHub-Actions-Workflow (`.github/workflows/latest-release.yml`) erstellt bei jedem Push auf `main` (oder bei manueller Ausführung) automatisch ein **neues, versioniertes Release**.

**Versionslogik:** `<MAJOR.MINOR>.<run_number>` — z. B. `0.1.0` → `0.1.3` → `0.1.4` …

- **MAJOR.MINOR** kommt aus dem `version`-Feld in `module.json` (z. B. `0.1`). Den Patch-Teil dort ignoriert die CI.
- **Patch** = GitHub-Run-Nummer, die bei jedem Workflow-Lauf streng aufsteigt. Dadurch entsteht bei **jedem Merge eine neue Version** statt ein bestehendes Release zu überschreiben.
- Die berechnete Version wird vor dem Packen in `module.json` zurückgeschrieben, sodass das ausgelieferte Manifest exakt zum Git-Tag passt.
- Die Release-Assets `module.json` (Manifest) und `module.zip` (Paket) liegen unter `/releases/latest/download/`, auf die das Manifest bereits zeigt. Das neueste Release wird automatisch als „Latest" markiert.

**Neue Version veröffentlichen:** einfach auf `main` pushen/mergen — die CI erledigt den Rest. Für einen Minor-/Major-Sprung `MAJOR.MINOR` in `module.json` erhöhen (z. B. auf `0.2.0`); der nächste Lauf veröffentlicht dann `0.2.<run_number>`.

> Foundry erkennt ein verfügbares Update, indem es die `version` des installierten Moduls mit der `version` im Manifest unter der Installations-URL vergleicht. Da jede CI-Veröffentlichung eine höhere Version trägt, bekommen Nutzer mit älteren Installationen automatisch ein Update angeboten.

## Datenquellen

- Pokémon-/Attackennamen (deutsch): [`PokeAPI/api-data`](https://github.com/PokeAPI/api-data) — `data/api/v2/move/*/index.json`, `data/api/v2/pokemon-species/*/index.json`, `data/api/v2/pokemon-form/*/index.json`
- Pokémon-/Attacken-Slugs: PTR2e-Compendium-Packs (`packs/core-species`, `packs/core-moves`)

## Hinweise & Einschränkungen

- **Compendium-Browser-Suche:** Die Filter-Suche arbeitet weiterhin auf den englischen Originalnamen (die Suchdaten werden nicht verändert). Die **Anzeige** ist deutsch. Wer nach einem deutschen Namen suchen möchte, kann vorerst den englischen Begriff verwenden. Eine erweiterte Suche folgt mit Phase 2.
- **Owned Items:** Wenn ein Pokémon-/Move-Item auf einen Actor gezogen und dessen Sheet gespeichert wird, übernimmt das Item den angezeigten deutschen Namen. Die Mechanik (Slug-basierte Referenzen) bleibt davon unberührt.
- **PTR2e-Eigenkreationen** bleiben englisch, da keine offizielle deutsche Vorlage existiert.

## Mitwirkung

Fehlerhafte oder fehlende Übersetzungen können als Issue gemeldet werden. Bitte den englischen Slug und den erwarteten deutschen Namen angeben.
