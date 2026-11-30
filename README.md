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

**Phase 2 — Beschreibungen** (geplant): Die PTR2e-spezifischen Regeltexte der Attacken (`@Affliction[...]`, DEF-Stufen, Aktivierungen etc.) werden Satz für Satz ins Deutsche übersetzt, wobei die HTML-/Enricher-Syntax intakt bleibt.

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

Ein GitHub-Actions-Workflow (`.github/workflows/latest-release.yml`) erstellt bei jedem Push auf `main` automatisch ein versioniertes Release:

- Die **Release-Nummer / der Git-Tag** wird aus dem `version`-Feld in `module.json` gelesen — eine neue Version wird also allein durch das Hochsetzen dieses Feldes veröffentlicht.
- Die Release-Assets `module.json` (Manifest) und `module.zip` (Paket) werden unter `/releases/latest/download/` abgelegt, auf die das Manifest bereits zeigt.

Um eine neue Version zu veröffentlichen: `version` in `module.json` erhöhen, auf `main` committen/pushen — der Rest passiert automatisch.

## Datenquellen

- Pokémon-/Attackennamen (deutsch): [`PokeAPI/api-data`](https://github.com/PokeAPI/api-data) — `data/api/v2/move/*/index.json`, `data/api/v2/pokemon-species/*/index.json`, `data/api/v2/pokemon-form/*/index.json`
- Pokémon-/Attacken-Slugs: PTR2e-Compendium-Packs (`packs/core-species`, `packs/core-moves`)

## Hinweise & Einschränkungen

- **Compendium-Browser-Suche:** Die Filter-Suche arbeitet weiterhin auf den englischen Originalnamen (die Suchdaten werden nicht verändert). Die **Anzeige** ist deutsch. Wer nach einem deutschen Namen suchen möchte, kann vorerst den englischen Begriff verwenden. Eine erweiterte Suche folgt mit Phase 2.
- **Owned Items:** Wenn ein Pokémon-/Move-Item auf einen Actor gezogen und dessen Sheet gespeichert wird, übernimmt das Item den angezeigten deutschen Namen. Die Mechanik (Slug-basierte Referenzen) bleibt davon unberührt.
- **PTR2e-Eigenkreationen** bleiben englisch, da keine offizielle deutsche Vorlage existiert.

## Mitwirkung

Fehlerhafte oder fehlende Übersetzungen können als Issue gemeldet werden. Bitte den englischen Slug und den erwarteten deutschen Namen angeben.
