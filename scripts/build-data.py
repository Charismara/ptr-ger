#!/usr/bin/env python3
"""
Builds the German name dictionaries used by the PTR 2e Deutsch module.

Sources (official German localizations):
  * pagefaultgames/pokerogue-locales  (data/de/*.json)
      - Pokémon names, move names, ability names (Gen 1-9)

The generated file is data/names.de.json. It is loaded by the module at
runtime; you can extend it manually with further mappings (see README).

Usage:
    python3 scripts/build-data.py

The script clones the sources into a temporary directory (git or the npm
registry). If a local checkout already exists (SRC_DIR env var or the
default /tmp locations), it is reused.
"""

import json
import os
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "names.de.json"

PF_LOCALES_REPO = "https://github.com/pagefaultgames/pokerogue-locales"

CACHE_DIR = Path(os.environ.get("PTR_GER_CACHE", "/tmp/ptr-ger-data-src"))


def clone(repo: str, dest: Path) -> Path:
    if dest.exists():
        return dest
    dest.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(["git", "clone", "--depth", "1", repo, str(dest)],
                   check=True, capture_output=True)
    return dest


def kebab(camel: str) -> str:
    """clangingScales -> clanging-scales"""
    s = re.sub(r"(?<!^)(?=[A-Z])", "-", camel)
    return s.lower()


def pretty(camel: str) -> str:
    """clangingScales -> Clanging Scales"""
    parts = re.sub(r"(?<!^)(?=[A-Z])", " ", camel)
    return " ".join(p[0].upper() + p[1:] for p in parts.split(" "))


def merge_variants(target: dict, slug: str, german: str) -> None:
    """Register slug, camelCase and pretty English name as keys -> german."""
    if not german or german.strip() == "":
        return
    for key in {slug, kebab(slug), pretty(slug)}:
        target.setdefault(key.lower(), german)


def load_json(path: Path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def main() -> int:
    CACHE_DIR.mkdir(parents=True, exist_ok=True)

    # ---- Pokémon (species) -------------------------------------------------
    pf = clone(PF_LOCALES_REPO, CACHE_DIR / "pokerogue-locales")
    de_dir = pf / "de"
    pf_pokemon = load_json(de_dir / "pokemon.json")  # {slug: "German name"}

    species = {}
    # pf-locales keyed by slug (e.g. "bulbasaur", "ironThorns")
    for slug, name in pf_pokemon.items():
        if isinstance(name, str):
            merge_variants(species, slug, name)
    print(f"species from pokerogue-locales: {len(pf_pokemon)}")

    # ---- Moves ---------------------------------------------------------------
    pf_moves = load_json(de_dir / "move.json")  # {slug: {"name": ...}}
    moves = {}
    for slug, entry in pf_moves.items():
        if isinstance(entry, dict):
            merge_variants(moves, slug, entry.get("name", ""))
        else:
            merge_variants(moves, slug, str(entry))
    print(f"moves from pokerogue-locales: {len(pf_moves)}")

    # ---- Abilities -----------------------------------------------------------
    pf_abilities = load_json(de_dir / "ability.json")
    abilities = {}
    for slug, entry in pf_abilities.items():
        if isinstance(entry, dict):
            merge_variants(abilities, slug, entry.get("name", ""))
        else:
            merge_variants(abilities, slug, str(entry))
    print(f"abilities from pokerogue-locales: {len(pf_abilities)}")

    # ---- Types ---------------------------------------------------------------
    types = {
        "normal": "Normal",
        "fire": "Feuer",
        "water": "Wasser",
        "grass": "Gras",
        "electric": "Elektro",
        "ice": "Eis",
        "fighting": "Kampf",
        "poison": "Gift",
        "ground": "Boden",
        "flying": "Flug",
        "psychic": "Psycho",
        "dark": "Unlicht",
        "bug": "Insekt",
        "rock": "Stein",
        "ghost": "Geist",
        "dragon": "Drache",
        "fairy": "Fee",
        "steel": "Stahl",
        "untyped": "Untyp",
    }

    data = {
        "_meta": {
            "description": "German name mappings (English slug/name -> German). "
                           "Extend freely; entries are matched case-insensitively, "
                           "whole-word, and exactly against rendered text.",
            "sources": [
                "pagefaultgames/pokerogue-locales (official German game localization)",
            ],
        },
        "types": types,
        "species": species,
        "moves": moves,
        "abilities": abilities,
    }

    OUT.parent.mkdir(parents=True, exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=1, sort_keys=True)
    print(f"written {OUT} ({OUT.stat().st_size} bytes)")
    print("counts:", {k: len(v) for k, v in data.items() if isinstance(v, dict)})
    return 0


if __name__ == "__main__":
    sys.exit(main())
