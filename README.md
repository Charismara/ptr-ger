# PTR 2e Deutsch

Ein **Foundry VTT-Modul** für das System [Pokémon Tabletop Reunited: Evolved (PTR 2e)](https://github.com/pokemon-tabletop-reunited/ptr2e). Es ermöglicht es dem Gamemaster, die Spielsprache auf Deutsch umzustellen — unabhängig von der Foundry-Oberflächensprache — sodass sowohl die System-UI-Texte als auch die Spielinhalte (Pokémon, Attacken, Fähigkeiten, Typen) mit ihren offiziellen deutschen Namen angezeigt werden.

## Kompatibilität

| Bereich | unterstützt |
|---|---|
| **Foundry VTT** | **13.x und 14.x** |
| **PTR 2e-System** | **1.5.0 bis latest** (Current) |

## Funktion

Das Modul setzt auf zwei Ebenen an:

1. **i18n-Override** — die `game.i18n`-API wird so gepatcht, dass alle PTR 2e-UI-Strings (Schaltflächen, Beschriftungen, Tooltips, Blätter) auf Deutsch aufgelöst werden, auch wenn die Foundry-Oberfläche in einer anderen Sprache läuft.
2. **Namen-Wörterbuch** — bei den Render-Hooks werden die fertig gerenderten Blätter (Charakter, Item, Chat, Seitenleiste, Kompendium) durchsucht und englische Pokémon-/Attacken-/Fähigkeiten-/Typ-Namen durch die offiziellen deutschen Namen aus `data/names.de.json` ersetzt (19 Typen, 1280 Arten, 2383 Attacken, 721 Fähigkeiten, Datenquelle: die offizielle PokéRogue-Lokalisierung).

## Installation

Foundry VTT installiert Add-ons über das **Manifest** (`module.json`). Das Modul-Release liefert sowohl das Manifest als auch das ZIP-Archiv als Release-Assets — Foundry lädt das Manifest, liest daraus die `download`-URL und zieht das Archiv.

1. In Foundry VTT: **Add-on installieren** → **„Add-on via URL installieren"**
2. Die Manifest-URL eingeben:
   `https://github.com/Charismara/ptr-ger/releases/latest/download/module.json`
3. Das Modul aktivieren.
4. Öffne die **Modul-Einstellungen** („PTR 2e Deutsch") und aktiviere den Schalter **„Deutsch als Spielsprache erzwingen"**.
5. Die Umstellung gilt für **alle Clients der Welt** und ist **nur für den GM** sichtbar.

> **Hinweis:** Für Pre-Releases (z. B. PR-Builds) die URL des jeweiligen Pre-Release-Releases verwenden, da `latest` nur den letzten stabilen Release zeigt.

## Nutzung

- Die Umstellung erfolgt durch den GM in den Modul-Einstellungen und greift sofort auf allen betroffenen Blättern und im Chat.
- Ohne Aktivierung bleibt das System unverändert — das Modul ändert nichts am System selbst.

## Datenquellen

Die deutschen Namen der Spielinhalte stammen aus der offiziellen [PokéRogue-Lokalisierung](https://github.com/pagefaultgames/pokerogue-locales). Nicht in dieser Quelle vorhandene Einträge (einige seltene Attacken) verbleiben beim englischen Namen.

## Entwicklung

```bash
npm install        # Abhängigkeiten
npm run build      # src/*.ts → module.mjs (esbuild)
python3 scripts/build-data.py   # Daten-Namenkatalog (data/names.de.json, benötigt Git + Netzwerk)
python3 tools/build-de-json.py  # UI-Katalog (lang/de.json) aus tools/de_translations.py
```

## Lizenz

Zur Nutzung im Foundry VTT frei.
