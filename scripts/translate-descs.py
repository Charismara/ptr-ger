#!/usr/bin/env python3
"""
Translate PTR2e move descriptions EN -> DE (clause-pattern based).

Strategy:
  1. Protect HTML tags, @Enricher[...], dice, numbers, %-values, and
     "[Type]" / "Type-Type" tokens by replacing them with placeholders
     so text patterns can be matched cleanly.
  2. Apply regex-based CLAUSE rewrites that capture whole recurring
     sentence skeletons and emit grammatically correct German, keeping
     the placeholders in the right German positions.
  3. Apply a TERM table for any remaining standalone rule vocabulary.
  4. Restore all placeholders.

This yields proper German sentence structure (e.g. "Bei Treffer hat das
Ziel eine 30 %-Chance, @Affliction[poison 5] zu erhalten.") instead of
word-salad. References, values, dice and enrichers are preserved verbatim.
"""
import json, re, sys

GLOSSARY = json.load(open(sys.argv[1]))

# ---------- placeholder system ----------
# We encode placeholder indices as base-26 LETTERS (a, b, ..., z, ba, bb, ...)
# so that no digits appear in placeholders — otherwise NUM_RE (\d+) would
# eat the index digits during the later number-protection pass.
_PH = []  # list of original protected strings
def _idx_to_letters(i):
    s = ""
    i += 1
    while i > 0:
        i, r = divmod(i - 1, 26)
        s = chr(ord('a') + r) + s
    return s
def _letters_to_idx(s):
    i = 0
    for ch in s:
        i = i * 26 + (ord(ch) - ord('a') + 1)
    return i - 1
def _stash(s):
    _PH.append(s)
    return f"\x00{_idx_to_letters(len(_PH) - 1)}\x00"
def _restore(s):
    return re.sub(r"\x00([a-z]+)\x00", lambda m: _PH[_letters_to_idx(m.group(1))], s)

# protect, in order: enrichers(+label), html tags, dice, percents, [Bracketed], Type-Type
ENRICHER_RE = re.compile(r"@(?:Affliction|Trait|UUID|Tick)\[[^\]]+\](?:\{[^}]*\})?")
HTML_RE     = re.compile(r"<[^>]+>")
DICE_RE     = re.compile(r"\d+d\d+(?:[+\-]\d+)?(?:\s*\+\s*\d+d\d+)?")
PCT_RE      = re.compile(r"\d+%")
NUM_RE      = re.compile(r"\b\d+(?:[.,]\d+)?\b")
BRACKET_RE  = re.compile(r"\[[^\]]+\]")
TYPETYPE_RE = re.compile(r"[A-Z][a-z]+-Type")

def protect(desc):
    _PH.clear()
    def go(re_, repl):
        nonlocal desc
        desc = re_.sub(lambda m: _stash(repl(m)) if callable(repl) else _stash(repl) if repl is None else _stash(repl), desc)
    # enrichers kept verbatim
    desc = ENRICHER_RE.sub(lambda m: _stash(m.group(0)), desc)
    desc = HTML_RE.sub(lambda m: _stash(m.group(0)), desc)
    desc = DICE_RE.sub(lambda m: _stash(m.group(0)), desc)
    desc = PCT_RE.sub(lambda m: _stash(m.group(0)), desc)
    # bracketed [Poison], [Dark], [Priority X], [Trainer] ...
    desc = BRACKET_RE.sub(lambda m: _stash(m.group(0)), desc)
    desc = TYPETYPE_RE.sub(lambda m: _stash(m.group(0)), desc)
    # plain numbers last (after dice/pct so they aren't sub-matched)
    desc = NUM_RE.sub(lambda m: _stash(m.group(0)), desc)
    return desc

# ---------- clause patterns ----------
# Each entry: (regex, replacement). Applied in order; first match wins per
# location via re.sub. Patterns are written against the PROTECTED text,
# so "\x00N\x00" placeholders stand for tokens. We use a generic token
# placeholder symbol P = r"\x00\d+\x00" in patterns.
P = r"\x00[a-z]+\x00"

CLAUSES = [
    # --- labels ---
    (re.compile(r"Effect:\s*"), "Effekt: "),
    (re.compile(r"Trigger:\s*"), "Auslöser: "),
    (re.compile(r"Requirement:\s*"), "Voraussetzung: "),
    (re.compile(r"Note:\s*"), "Hinweis: "),
    (re.compile(r"Notes:\s*"), "Hinweise: "),

    # --- Z-move trigger boilerplate ---
    (re.compile(r"User's partner uses Z-Pose! and triggers the appropriate Z-Crystal\."), "Der Partner des Anwenders nutzt Z-Pose! und aktiviert den entsprechenden Z-Kristall."),
    (re.compile(r"User's partner uses Z-Pose! and triggers the appropriate Z-Power-Crystal\."), "Der Partner des Anwenders nutzt Z-Pose! und aktiviert den entsprechenden Z-Kraft-Kristall."),
    (re.compile(r"Z-Crystal as an Accessory Item and a"), "Z-Kristall als Accessoire und eine"),
    (re.compile(r"Z-Power-Crystal as an Accessory Item and"), "Z-Kraft-Kristall als Accessoire und"),
    (re.compile(r"on the user's Active List\."), "auf der Aktiv-Liste des Anwenders."),
    (re.compile(r"attack on the user's Active List"), "Attacke auf der Aktiv-Liste des Anwenders"),

    # --- "On hit," openers ---
    (re.compile(r"On hit,\s*"), "Bei Treffer "),
    (re.compile(r"On resolution,\s*"), "Bei Auflösung "),
    (re.compile(r"On resolution\s*"), "Bei Auflösung "),

    # --- chance-of-gaining / chance-of-being (very common) ---
    # "the target has a N% chance of gaining E" -> "hat das Ziel eine N%-Chance, E zu erhalten"
    # NOTE: the N% placeholder already contains the % sign, so we write
    # "-Chance" (not "%-Chance") in the replacement.
    (re.compile(rf"the target has a ({P}) chance of gaining ({P})\."),
     r"hat das Ziel eine \1-Chance, \2 zu erhalten."),
    (re.compile(rf"all valid targets have a ({P}) chance of gaining ({P})\."),
     r"haben alle gültigen Ziele eine \1-Chance, \2 zu erhalten."),
    (re.compile(rf"the target has a ({P}) chance of being ({P})\."),
     r"hat das Ziel eine \1-Chance, von \2 betroffen zu sein."),
    (re.compile(rf"all valid targets have a ({P}) chance of being ({P})\."),
     r"haben alle gültigen Ziele eine \1-Chance, von \2 betroffen zu sein."),
    (re.compile(rf"the user has a ({P}) chance of gaining ({P})\."),
     r"hat der Anwender eine \1-Chance, \2 zu erhalten."),
    # two enrichers: "chance of gaining E and E"
    (re.compile(rf"the target has a ({P}) chance of gaining ({P}) and a ({P}) chance of gaining ({P})\."),
     r"hat das Ziel eine \1-Chance, \2 zu erhalten, und eine \3-Chance, \4 zu erhalten."),
    (re.compile(rf"the target has a ({P}) chance of gaining ({P}), and a ({P}) chance of being ({P})\."),
     r"hat das Ziel eine \1-Chance, \2 zu erhalten, und eine \3-Chance, von \4 betroffen zu sein."),
    (re.compile(rf"has a ({P}) chance of gaining ({P}) and ({P})\."),
     r"hat eine \1-Chance, \2 und \3 zu erhalten."),
    (re.compile(rf"has a ({P}) chance of gaining ({P})\."),
     r"hat eine \1-Chance, \2 zu erhalten."),
    (re.compile(rf"has a ({P}) chance of being ({P})\."),
     r"hat eine \1-Chance, von \2 betroffen zu sein."),
    (re.compile(rf"has a ({P}) chance of"), r"hat eine \1-Chance,"),

    # --- gains / loses (simple) ---
    (re.compile(r"the target gains"), "das Ziel erhält"),
    (re.compile(r"all valid targets gain"), "alle gültigen Ziele erhalten"),
    (re.compile(r"the user gains"), "der Anwender erhält"),
    (re.compile(r"the target loses"), "das Ziel verliert"),
    (re.compile(r"all valid targets lose"), "alle gültigen Ziele verlieren"),
    (re.compile(r"the user loses"), "der Anwender verliert"),
    (re.compile(r"the target becomes"), "das Ziel wird"),
    (re.compile(r"all valid targets become"), "alle gültigen Ziele werden"),
    (re.compile(r"the target is"), "das Ziel ist"),
    (re.compile(r"all valid targets are"), "alle gültigen Ziele sind"),
    # standalone verbs (after subject has been translated)
    (re.compile(r"\bgains\b"), "erhält"),
    (re.compile(r"\bgain\b"), "erhalten"),
    (re.compile(r"\bloses\b"), "verliert"),
    (re.compile(r"\blose\b"), "verlieren"),
    (re.compile(r"\braises the\b"), "erhöht die"),
    (re.compile(r"\braise the\b"), "erhöhen die"),
    (re.compile(r"\braise their\b"), "erhöhen ihre"),
    (re.compile(r"\braises\b"), "erhöht"),
    (re.compile(r"\braise\b"), "erhöhen"),
    (re.compile(r"\bincreases by\b"), "steigt um"),
    (re.compile(r"\bincreases\b"), "steigt"),
    (re.compile(r"\breduced by\b"), "reduziert um"),
    (re.compile(r"\breduced\b"), "reduziert"),
    (re.compile(r"\bare removed\b"), "werden entfernt"),
    (re.compile(r"\bis removed\b"), "wird entfernt"),
    (re.compile(r"\bbecomes\b"), "wird"),

    # --- stage changes: "loses -N STAT Stage(s) for N Activations" ---
    # Capture the numbers explicitly (P alone is not a group).
    (re.compile(rf"loses -({P}) (\w+) Stages? for ({P}) Activations\."),
     r"verliert -\1 \2-Stufen für \3 Aktivierungen."),
    (re.compile(rf"gains \+({P}) (\w+) Stages? for ({P}) Activations\."),
     r"erhält +\1 \2-Stufen für \3 Aktivierungen."),
    (re.compile(rf"lose -({P}) (\w+) Stages? for ({P}) Activations\."),
     r"verlieren -\1 \2-Stufen für \3 Aktivierungen."),
    (re.compile(rf"gain \+({P}) (\w+) Stages? for ({P}) Activations\."),
     r"erhalten +\1 \2-Stufen für \3 Aktivierungen."),
    (re.compile(rf"for ({P}) Activations"), r"für \1 Aktivierungen"),
    (re.compile(rf"for ({P}) Activation"), r"für \1 Aktivierung"),
    (re.compile(rf"for ({P}) Rounds?"), r"für \1 Runden"),

    # --- stat abbreviations: keep PTR2e's English stat codes (ATK, DEF,
    # --- SPATK, SPDEF, SPD, ACC, EVA, CRIT) since they appear throughout
    # --- the system UI; only translate "Stage(s)" -> "Stufe(n)".
    (re.compile(r"\bDEF Stages\b"), "DEF-Stufen"),
    (re.compile(r"\bDEF Stage\b"), "DEF-Stufe"),
    (re.compile(r"\bATK Stages\b"), "ATK-Stufen"),
    (re.compile(r"\bATK Stage\b"), "ATK-Stufe"),
    (re.compile(r"\bSPATK Stages\b"), "SPATK-Stufen"),
    (re.compile(r"\bSPATK Stage\b"), "SPATK-Stufe"),
    (re.compile(r"\bSPDEF Stages\b"), "SPDEF-Stufen"),
    (re.compile(r"\bSPDEF Stage\b"), "SPDEF-Stufe"),
    (re.compile(r"\bSPD Stages\b"), "SPD-Stufen"),
    (re.compile(r"\bSPD Stage\b"), "SPD-Stufe"),
    (re.compile(r"\bEVA Stages\b"), "EVA-Stufen"),
    (re.compile(r"\bEVA Stage\b"), "EVA-Stufe"),
    (re.compile(r"\bACC Stages\b"), "ACC-Stufen"),
    (re.compile(r"\bACC Stage\b"), "ACC-Stufe"),
    (re.compile(r"\bCRIT Stages\b"), "CRIT-Stufen"),
    (re.compile(r"\bCRIT Stage\b"), "CRIT-Stufe"),

    # --- the user / the target (remaining) ---
    # Possessive FIRST (before non-possessive subject replacement),
    # using \S+ so hyphenated stat tokens are captured whole.
    (re.compile(r"The user's (\S+)"), r"Die \1 des Anwenders"),
    (re.compile(r"the user's (\S+)"), r"die \1 des Anwenders"),
    (re.compile(r"the user"), "der Anwender"),
    (re.compile(r"The user"), "Der Anwender"),
    (re.compile(r"the target"), "das Ziel"),
    (re.compile(r"The target"), "Das Ziel"),
    (re.compile(r"all valid targets"), "alle gültigen Ziele"),
    (re.compile(r"allied creatures"), "verbündete Kreaturen"),
    (re.compile(r"all allied"), "alle verbündeten"),
    (re.compile(r"allied"), "verbündet"),

    # --- common terms ---
    (re.compile(r"\bActivations\b"), "Aktivierungen"),
    (re.compile(r"\bActivation\b"), "Aktivierung"),
    (re.compile(r"\bActive List\b"), "Aktiv-Liste"),
    (re.compile(r"\bAccessory Item\b"), "Accessoire"),
    (re.compile(r"\bMovement Score\b"), "Bewegungswert"),
    (re.compile(r"\bMovement Scores\b"), "Bewegungswerte"),
    (re.compile(r"\bMax HP\b"), "Max. KP"),
    (re.compile(r"\bHP\b"), "KP"),
    (re.compile(r"\bsuper effective\b"), "sehr effektiv"),
    (re.compile(r"\bnot very effective\b"), "wenig effektiv"),
    (re.compile(r"\bimmune\b"), "immun"),
    (re.compile(r"\bSimple Action\b"), "Einfache Aktion"),
    (re.compile(r"\bStacks\b"), "Stapel"),
    (re.compile(r"\bStages\b"), "Stufen"),
    (re.compile(r"\bStage\b"), "Stufe"),
    (re.compile(r"\bTicks\b"), "Ticks"),
    (re.compile(r"\bTick\b"), "Tick"),
    (re.compile(r"\bPower\b"), "Stärke"),
    (re.compile(r"\bRounds\b"), "Runden"),
    (re.compile(r"\bHazard\b"), "Hazard"),
    (re.compile(r"\bHeld\b"), "getragen"),
    (re.compile(r"\bAttacks\b"), "Attacken"),
    (re.compile(r"\bAttack\b"), "Attacke"),
    (re.compile(r"\bPhysical\b"), "physisch"),
    (re.compile(r"\bSpecial\b"), "spezial"),
    (re.compile(r"\bCategory\b"), "Kategorie"),
    (re.compile(r"\bPP\b"), "AP"),
    (re.compile(r"\beffects\b"), "Effekte"),
    (re.compile(r"\beffect\b"), "Effekt"),
    (re.compile(r"\bdamage\b"), "Schaden"),
    (re.compile(r"\bcreature\b"), "Kreatur"),
    (re.compile(r"\bcreatures\b"), "Kreaturen"),
    (re.compile(r"\btargets\b"), "Ziele"),
    (re.compile(r"\bUser Choice\b"), "Anwenderwahl"),

    # --- function words (word-boundary, last resort) ---
    (re.compile(r"\ball\b"), "alle"),
    (re.compile(r"\bby\b"), "um"),
    (re.compile(r"\bin the\b"), "in der"),
    (re.compile(r"\bof\b"), "von"),
    (re.compile(r"\bthis attack\b"), "diese Attacke"),
    (re.compile(r"\bthis\b"), "diese"),
    (re.compile(r"\btheir\b"), "ihre"),
    (re.compile(r"\bwhen\b"), "wenn"),
    (re.compile(r"\bwith\b"), "mit"),
    (re.compile(r"\bfrom\b"), "von"),
    (re.compile(r"\bused\b"), "genutzt"),
    (re.compile(r"\buse\b"), "nutzen"),
    (re.compile(r"\bto\b"), "zu"),
    (re.compile(r"\bfor\b"), "für"),
    (re.compile(r"\bRoll\b"), "Wirf"),
    (re.compile(r"\broll\b"), "wirf"),
    (re.compile(r"\bthe designated ally\b"), "der bestimmte Verbündete"),
    (re.compile(r"\bdesignates\b"), "bestimmt"),
    (re.compile(r"\bdesignated\b"), "bestimmt"),
    (re.compile(r"\benters Combat\b"), "tritt in den Kampf ein"),
    (re.compile(r"\bleaves Combat\b"), "verlässt den Kampf"),
    (re.compile(r"\bCombat\b"), "Kampf"),
]

# terms to apply as plain replace after regex clauses (lowercase leftovers).
# IMPORTANT: use word-boundary regex to avoid replacing substrings inside
# German words (e.g. "or" inside "Voraussetzung" -> "Voderaussetzung").
LEFTOVER = [
    (r"\bcannot\b", "kann nicht"), (r"\bcan not\b", "kann nicht"),
    (r"\bmay not\b", "darf nicht"), (r"\bmay freely\b", "darf frei"),
    (r"\band\b", "und"), (r"\bor\b", "oder"),
    (r"\bcorresponding table\b", "entsprechenden Tabelle"),
    (r"\bthe stat\b", "den Statuswert"), (r"\bof the stat\b", "des Statuswerts"),
    (r"\beffects\b", "Effekte"), (r"\beffect\b", "Effekt"),
    (r"\bdamage\b", "Schaden"), (r"\bcreature\b", "Kreatur"), (r"\bcreatures\b", "Kreaturen"),
    (r"\btargets\b", "Ziele"), (r"\bvalid\b", "gültig"),
]

def translate_segment(text):
    if not text or not text.strip():
        return text
    out = text
    for rx, repl in CLAUSES:
        out = rx.sub(repl, out)
    for en, de in LEFTOVER:
        out = re.sub(en, de, out)
    return out

def translate_description(desc):
    if not desc or not desc.strip():
        return desc
    protected = protect(desc)
    translated = translate_segment(protected)
    return _restore(translated)

def main():
    moves = json.load(open("/tmp/move_descs.json"))
    translated = {}
    for m in moves:
        key = f"{m['moveSlug']}__{m['actionSlug']}"
        translated[key] = translate_description(m["description"])
    json.dump(translated, sys.stdout, ensure_ascii=False, indent=0)

if __name__ == "__main__":
    main()
