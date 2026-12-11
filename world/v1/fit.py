"""Does a legend or a description of a shrine, custom or festival fit Corva? (engine v1.2, pick 1: legend drift)

world/anachronism.py catches modern and real-world words. The three-year checks on a Kaggle T4 (docs/audit_v1_k3_7B.md,
docs/audit_v1_k3_3B.md) showed what else slips into the storyteller's culture writing:

  * land Corva doesn't have: "a cold wind sweeping across the desert", on a green island of olive hills and coves;
  * magic told as fact by the narrator: "the air crackles with magic" (a house may claim the gods did something; the
    telling itself may not say that magic is real);
  * people of the records turned into founders: "led by their ancestor, Soren of the Harbor" (Soren is a living man
    who vanished at the festival, not an ancestor);
  * festivals that don't exist: "the Festival of the Star", when no such festival was ever founded.

    problems(con, text)  ->  ["desert", "magic", "Soren of the Harbor as an ancestor", "the Festival of the Star"]

Raw dreams may hold anything (dreams are strange); this is for what Corva says about them. The writer asks again once
without the problems, then cuts the sentences that still have one (world/v1/writer.py), and logs each catch.
"""

from __future__ import annotations

import re

from world.db import rows

WRONG_LAND = ["desert", "deserts", "dune", "dunes", "sand dunes", "oasis", "jungle", "jungles", "rainforest", "glacier", "glaciers",
              "tundra", "iceberg", "icebergs", "camel", "camels", "savanna", "prairie", "steppe", "steppes"]
MAGIC = ["magic", "magical", "magically", "sorcery", "sorcerer", "sorcerers", "sorceress", "wizard", "wizards", "witchcraft",
         "enchantment", "enchanted", "spellbound", "mana"]
_WORDS = [(w, re.compile(r"(?<![\w-])" + re.escape(w) + r"(?![\w-])", re.I)) for w in sorted(set(WRONG_LAND + MAGIC), key=len, reverse=True)]
_FOUNDER = re.compile(r"\b(ancestors?|forefathers?|foremothers?|founders?|first lord)\b", re.I)
_FESTIVAL = re.compile(r"\b(?:the )?(Festival|Feast|Rite) of (?:the )?([A-Z][\w']+(?: [A-Z][\w']+)?)")


def _names(con) -> list[str]:
    """Everyone the records know by name (the living, the dead and the absent): none of them founded Corva."""
    return [p["name"] for p in rows(con, "select name from people") if len(p["name"]) > 3]


def problems(con, text: str, allow: str = "") -> list[str]:
    """allow: the prompt the text answers (a festival named after the image it was asked about is the one being founded)."""
    t = text or ""
    out = [w for w, pat in _WORDS if pat.search(t)]
    if con is None:
        return out
    names = _names(con)
    for n in names:
        nm = re.escape(n)
        if re.search(rf"{_FOUNDER.pattern},? (?:was |were )?{nm}(?![\w-])", t, re.I) or \
                re.search(rf"(?<![\w-]){nm},? (?:was |is )?(?:their|our|the house's|the|its|his|her) (?:own )?{_FOUNDER.pattern}", t, re.I):
            out.append(f"{n} as an ancestor")
    held = {(p["name"] or "").lower() for p in rows(con, "select name from practices")} if _has(con, "practices") else set()
    for m in _FESTIVAL.finditer(t):
        name = m.group(0)
        word = m.group(2).lower()
        if not any(word in h for h in held) and word not in (allow or "").lower():
            out.append(name)
    return list(dict.fromkeys(out))


def note(found: list[str]) -> str:
    return (f"\n(Write it again without: {', '.join(found)}. Corva is a green island of olive hills, coves and a harbour, with no "
            "deserts; the telling may report what people claim, never that magic is real; nobody in Corva's records is an "
            "ancestor of the founders; and name no festival that Corva doesn't keep.)")


def strip(con, text: str, allow: str = "") -> str:
    """The text without the sentences that still have a problem."""
    parts = re.split(r"(?<=[.!?])\s+", (text or "").strip())
    return " ".join(p for p in parts if p and not problems(con, p, allow)).strip()


def _has(con, table: str) -> bool:
    return bool(con.execute("select 1 from sqlite_master where type = 'table' and name = ?", (table,)).fetchone())
