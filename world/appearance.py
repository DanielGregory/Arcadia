"""Each person's fixed physical description: what they look like, so every portrait of them agrees.

    python -m world.appearance draft     # write drafts (PROPOSED) into world/appearance.yaml for anyone not yet in it
    python -m world.appearance load      # copy world/appearance.yaml into the engine's records (people.appearance)

world/appearance.yaml is the source, like docs/seed_history.md: plain text that Danny edits. Every entry has
  status:   proposed (a draft by the engine, to be rewritten freely) | danny (Danny writes it) | written (settled)
  born_year, and the age it describes (the portrait prompt uses the person's age in the year it is painted)
  build, face, hair, eyes, marks (distinguishing marks), clothing (the colours of their house and station)
Danny writes Livia, Soren, Lucan, Marius, Galen, Tiberon, Neria and Theodric himself: their entries start as
stubs (status: danny, fields empty), and nobody is painted until their stub is filled in.

The drafts are composed from the person's house, role, age and the public note about them, with a seeded
choice of features (the same person always gets the same draft). Family resemblance: children take their hair
and eyes after a parent when one is known.
"""

from __future__ import annotations

import hashlib
import json
import sys
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from world.db import connect, rows  # noqa: E402

PATH = ROOT / "world/appearance.yaml"
DANNY = ["Livia Corvane", "Soren of the Harbor", "Lucan Valerius", "Marius Corvane", "Galen Theren", "Tiberon Theren",
         "Neria", "Theodric Aurelian"]
FIELDS = ["skin", "build", "face", "hair", "eyes", "marks", "clothing"]

# --- the house's colours and dress, by station (PROPOSED) -------------------------------------------------------
HOUSE_DRESS = {
    "Corvane": ("black and deep gold", "a long black robe banded in gold, a gold signet ring", "plain black wool with a gold-thread hem"),
    "Valerius": ("sea blue and bronze", "a sea-blue cloak pinned with a bronze clasp over a white tunic", "a short blue tunic and a bronze-studded belt"),
    "Theren": ("olive green and undyed linen", "an olive-green wool mantle over undyed linen", "a green-bordered working tunic, sleeves rolled"),
    "Aurelian": ("white and sea blue", "white priestly robes with a sea-blue stole and a shell pendant", "a plain white temple tunic with a blue cord"),
    "Marcellan": ("saffron orange and brown", "rich saffron-orange robes, rings on several fingers", "a brown tunic with an orange sash and a purse at the belt"),
    "Cassian": ("stone grey and rust", "a grey tunic with a rust-red border, dusted with stone", "a grey leather apron over a rough tunic"),
    "Severin": ("violet and pale linen", "a violet judge's mantle over pale linen", "pale linen with a violet cord at the waist"),
    "Damaris": ("teal and white", "teal healer's robes with a white headcloth, a satchel of herbs", "a teal smock, a bundle of dried herbs at the belt"),
    "Veyra": ("rust red and fur", "rust-red hunter's leathers with a fur collar", "a red wool cloak over leathers, a horn at the belt"),
    "Solenne": ("faded rose and silver", "faded rose silk, once very fine, now worn at the seams, an old silver brooch", "a rose-dyed tunic, much mended"),
}
BUILD = {"m": ["tall and lean", "broad-shouldered and heavy", "short and wiry", "of middling height, solid", "rangy and long-limbed",
               "stocky, thick through the chest"],
         "f": ["tall and slender", "small and quick", "sturdy and broad-hipped", "of middling height, straight-backed", "slight and wiry",
               "full-figured and strong"]}
FACE = ["a long face with a high forehead", "a broad face with heavy cheekbones", "a narrow face and a sharp chin", "a round, open face",
        "a strong hooked nose", "a square jaw", "deep-set features", "a wide mouth quick to smile", "a thin, severe mouth"]
HAIR = ["black", "dark brown", "chestnut", "auburn", "light brown", "dark, tightly curled"]
HAIR_STYLE = {"m": ["cropped short", "worn to the shoulder", "tied back", "thick and unruly"],
              "f": ["braided and pinned up", "worn long and loose", "bound in a plain cloth", "coiled at the nape"]}
SKIN = ["olive", "light olive", "deep olive", "warm brown", "deep brown", "sun-darkened bronze", "pale, quick to burn", "ruddy",
        "golden brown", "tawny"]
EYES = ["dark brown", "black", "hazel", "grey", "green", "amber-brown"]
MARKS = ["a thin scar through the left eyebrow", "a crooked nose, once broken", "a mole on the right cheek", "deep lines at the eyes",
         "calloused, ink-stained fingers", "a missing fingertip on the left hand", "a burn scar on the back of one hand",
         "a gap between the front teeth", "freckles across the nose", "no marks of note"]
ROLE_MARKS = {"Cassian": "stone-cut scars across the knuckles", "Veyra": "a weathered, windburned face", "Valerius": "skin browned by sea wind",
              "Theren": "sun-browned forearms", "Damaris": "hands that smell of rosemary and myrrh"}


# --- the face, feature by feature (PROPOSED) ---------------------------------------------------------------------
# One phrase per person ("a square jaw") left most faces to the painting model's default face, so many read alike.
# Each person now gets one of each feature below, by a seeded pick on their name; a child takes one or two
# features after a parent (family resemblance runs only along a lineage), and the rest are their own.
# Skin runs across the Mediterranean range, light to dark, and a child's skin is a parent's, a step either way.
FACE_SHAPE = ["a long narrow face", "a broad square face", "a round full face", "a heart-shaped face with a pointed chin",
              "a gaunt angular face with hollow cheeks", "an oval face", "a wide flat face with high cheekbones",
              "a heavy rectangular face", "a small sharp-featured face"]
NOSE = ["a straight Grecian nose", "a strong hooked nose", "a broad flat nose", "a short snub nose", "a long thin nose",
        "a fleshy bulbous nose", "an aquiline beak of a nose", "a small upturned nose", "a wide nose with flared nostrils"]
JAW = ["a heavy square jaw", "a narrow pointed chin", "a soft rounded jaw", "a cleft chin", "a weak receding chin",
       "a jutting chin", "a sharp angular jawline", "a double chin", "a long lantern jaw"]
BROW = ["thick straight brows", "heavy brows nearly meeting", "thin arched brows", "a low heavy brow ridge",
        "sparse faint brows", "bushy wild brows", "high surprised brows", "brows drawn in a permanent frown"]
LIPS = ["full lips", "thin tight lips", "a wide mouth", "a small pursed mouth", "a downturned mouth",
        "a prominent upper lip", "a crooked half-smile", "a heavy lower lip"]
EYE_SHAPE = ["deep-set", "wide-set", "close-set", "heavy-lidded", "large round", "narrow hooded", "almond-shaped",
             "slightly protruding", "small bright"]
SKIN_RANGE = ["fair and freckled", "pale olive", "light olive", "olive", "warm olive", "deep olive", "tan",
              "golden brown", "warm brown", "deep brown"]
HAIR_TEXTURE = ["straight", "wavy", "tightly curled", "coarse and springy", "fine and thin", "thick and glossy"]
FACIAL_HAIR = ["clean-shaven", "dark stubble", "a short neat beard", "a full curly beard", "a long forked beard",
               "a heavy moustache and shaven chin", "a pointed goatee", "thick sideburns, shaven chin"]
FACE_MARKS = ["pockmarked cheeks", "a scar across the chin", "a birthmark at the temple", "a broken front tooth",
              "heavy freckles", "a drooping eyelid", "a notched ear", "a mole above the lip", "a white scar through one brow",
              "ruddy wind-chapped cheeks", "none", "none", "none"]
INHERITED = ["face_shape", "nose", "jaw", "brow", "lips", "eye_shape"]   # what a child may take after a parent


def features(name: str, sex: str, parent: dict | None = None) -> dict:
    """The face, one feature each, seeded on the name; with a parent's features, one or two of them carry over."""
    f = {"face_shape": pick(FACE_SHAPE, name, "f-shape"), "nose": pick(NOSE, name, "f-nose"), "jaw": pick(JAW, name, "f-jaw"),
         "brow": pick(BROW, name, "f-brow"), "lips": pick(LIPS, name, "f-lips"), "eye_shape": pick(EYE_SHAPE, name, "f-eyes"),
         "skin": pick(SKIN_RANGE, name, "f-skin"), "hair_texture": pick(HAIR_TEXTURE, name, "f-hair"),
         "face_mark": pick(FACE_MARKS, name, "f-mark")}
    if sex == "m":
        f["facial_hair"] = pick(FACIAL_HAIR, name, "f-beard")
    if parent:
        n = 1 + pick([0, 1], name, "f-n")
        first = INHERITED.index(pick(INHERITED, name, "f-from"))
        taken = [INHERITED[(first + 2 * i) % len(INHERITED)] for i in range(n)]
        for k in taken:
            if parent.get(k):
                f[k] = parent[k]
        f["takes_after_parent"] = taken
        if parent.get("skin") in SKIN_RANGE:   # skin: the parent's, or a step lighter or darker
            i = SKIN_RANGE.index(parent["skin"]) + pick([-1, 0, 0, 1], name, "f-skin-step")
            f["skin"] = SKIN_RANGE[max(0, min(len(SKIN_RANGE) - 1, i))]
        if parent.get("hair_texture"):
            f["hair_texture"] = parent["hair_texture"]
        if f["face_mark"] == parent.get("face_mark") and f["face_mark"] != "none":   # marks are not inherited
            f["face_mark"] = FACE_MARKS[(FACE_MARKS.index(f["face_mark"]) + 1) % len(FACE_MARKS)]
    return f


def all_features(con, have: dict | None = None) -> dict[int, dict]:
    """Everyone's features, eldest first so parents come before children. A person whose appearance.yaml entry
    already has `features` (edited by hand) keeps them, and their children inherit from those."""
    have = have if have is not None else load_yaml()
    people = rows(con, "select id, name, born_year from people order by born_year, id")
    parents = {}
    for l in rows(con, "select parent_id, child_id from lineage"):
        parents.setdefault(l["child_id"], l["parent_id"])
    by_name = {}
    for k, v in have.items():
        by_name[k] = v
    out = {}
    for p in people:
        rec = by_name.get(p["name"]) or by_name.get(f"{p['name']} (p{p['id']})") or {}
        sex = rec.get("sex") or sex_of(p["name"])
        out[p["id"]] = rec.get("features") or features(p["name"], sex, out.get(parents.get(p["id"])))
    return out


def face_words(f: dict, sex: str, age: int, eyes: str, hair: str, natural: str | None = None) -> str:
    """The face as a prompt: shape, nose, jaw, brow, mouth, eyes, skin, hair, beard and one mark. The hair's colour
    follows their age now (the record's hair may describe them years younger)."""
    nat = natural or hair.split(",")[0].replace(" going grey", "")
    hair_col = "white" if age >= 65 else f"grey-streaked {nat}" if age >= 50 else nat
    beard = f.get("facial_hair") if sex == "m" and age >= 18 else None
    if beard and age >= 60 and beard != "clean-shaven":
        beard = beard.replace("dark ", "") + " gone grey"
    skin = f"skin {f['skin']}" if "," in f["skin"] else f"{f['skin']} skin"
    parts = [f["face_shape"], f["nose"], f["jaw"], f["brow"], f["lips"], f"{f['eye_shape']} {eyes} eyes",
             skin, f"{f['hair_texture']} {hair_col} hair"]
    if beard:
        parts.append(beard)
    if f.get("face_mark") and f["face_mark"] != "none":
        parts.append(f["face_mark"])
    return ", ".join(parts)


def pick(seq, key: str, salt: str):
    return seq[int(hashlib.sha1((key + salt).encode()).hexdigest(), 16) % len(seq)]


def sex_of(name: str) -> str:
    from world.portraits import sex_of as s
    return s(name)


def draft_one(p: dict, house: str, role: str, year: int, parent: dict | None) -> dict:
    age = year - p["born_year"]
    sex = sex_of(p["name"])
    k = p["name"]
    hair = (parent or {}).get("hair_colour") or pick(HAIR, k, "hair")
    hair_words = (f"{hair}, {pick(HAIR_STYLE[sex], k, 'style')}" if age < 45 else
                  f"{hair} going grey, {pick(HAIR_STYLE[sex], k, 'style')}" if age < 60 else
                  f"white, {pick(HAIR_STYLE[sex], k, 'style')}")
    if sex == "m" and age >= 18:
        hair_words += ", " + pick(["clean-shaven", "a short beard", "a full beard", "a trimmed beard"], k, "beard")
    colours, high, low = HOUSE_DRESS[house]
    station = high if role in ("head", "heir", "spouse") or p["tier"] == "principal" else low
    marks = pick(MARKS, k, "marks")
    if house in ROLE_MARKS and role not in ("child",):
        marks = ROLE_MARKS[house] + ("" if marks == "no marks of note" else "; " + marks)
    if age < 12:
        build = "a child, small for their age" if pick([0, 1], k, "small") else "a child, tall for their age"
    else:
        build = pick(BUILD[sex], k, "build") + (", stooped a little with age" if age >= 65 else "")
    return {"status": "proposed", "born_year": p["born_year"], "age_in_year": {year: age}, "sex": sex,
            "skin": pick(SKIN, k, "skin"), "build": build, "face": pick(FACE, k, "face") + (", weathered" if age >= 50 else ""),
            "hair": hair_words, "eyes": (parent or {}).get("eye_colour") or pick(EYES, k, "eyes"), "marks": marks,
            "clothing": f"{station} (House {house}: {colours})", "natural_hair": hair}


def load_yaml() -> dict:
    return yaml.safe_load(PATH.read_text(encoding="utf-8")) or {} if PATH.exists() else {}


def draft() -> None:
    con = connect()
    year = rows(con, "select max(year) y from storyteller_proposals")[0]["y"] or 0
    have = load_yaml()
    people = rows(con, "select p.*, m.role, h.name house from people p join house_members m on m.person_id = p.id "
                       "join houses h on h.id = m.house_id order by p.born_year")
    parents = {}
    for l in rows(con, "select parent_id, child_id from lineage"):
        parents.setdefault(l["child_id"], l["parent_id"])
    made = {}
    out = dict(have)
    from collections import Counter
    dup = Counter(p["name"] for p in people)
    key = lambda p: p["name"] if dup[p["name"]] == 1 else f"{p['name']} (p{p['id']})"   # two Julias: told apart by id
    for p in people:   # eldest first, so parents are drafted before their children
        p["key"] = key(p)
        if p["key"] in have and have[p["key"]].get("status") == "proposed" and not have[p["key"]].get("skin"):
            have[p["key"]]["skin"] = pick(SKIN, p["name"], "skin")   # older drafts get the newer field
        if p["key"] in have:
            made[p["id"]] = {"hair_colour": have[p["key"]].get("natural_hair"), "eye_colour": have[p["key"]].get("eyes")}
            continue
        if p["name"] in DANNY:
            out[p["key"]] = {"status": "danny", "born_year": p["born_year"], "age_in_year": {year: year - p["born_year"]},
                              "sex": sex_of(p["name"]), **{f: "" for f in FIELDS}}
            continue
        par = made.get(parents.get(p["id"]))
        d = draft_one(p, p["house"], p["role"], year, par)
        out[p["key"]] = d
        made[p["id"]] = {"hair_colour": d["natural_hair"], "eye_colour": d["eyes"]}
    header = ("# Physical descriptions of Corva's people: the fixed record every portrait is built from.\n"
              "# status: proposed (an engine draft: rewrite freely) | danny (Danny writes it; empty until then) | written (settled)\n"
              "# age_in_year: the age this describes, by year (the portrait uses their age in the year it is painted).\n"
              "# natural_hair: their hair colour before any grey (their children are drafted with it).\n"
              "# scene: (optional) what their character card shows them doing, with the prop of their role; it leads the card's prompt.\n"
              "# pose: (optional) the body their card holds (world/poses.py: seated_high, bow, helm, point_up, kneel).\n"
              "# Change anything; then: python -m world.appearance load\n\n")
    order = {p["key"]: (p["tier"] != "principal", p["house"], p["born_year"]) for p in people}
    text = yaml.safe_dump({k: out[k] for k in sorted(out, key=lambda n: order.get(n, (True, "", 0)))},
                          sort_keys=False, allow_unicode=True, width=120)
    PATH.write_text(header + text, encoding="utf-8")
    print(f"{PATH.relative_to(ROOT)}: {len(out)} people ({sum(v['status'] == 'danny' for v in out.values())} for Danny to write)")


def load() -> None:
    """The engine adopts the descriptions: people.appearance (JSON) for everyone in the file who has one."""
    con = connect()
    n = 0
    for name, d in load_yaml().items():
        if d.get("status") == "danny" and not any(d.get(f) for f in FIELDS):
            continue
        rec = {k: v for k, v in d.items() }
        import re
        m = re.search(r"\(p(\d+)\)$", name)
        cur = (con.execute("update people set appearance = ? where id = ?", (json.dumps(rec, ensure_ascii=False), int(m.group(1)))) if m
               else con.execute("update people set appearance = ? where name = ?", (json.dumps(rec, ensure_ascii=False), name)))
        n += cur.rowcount
    con.commit()
    print(f"{n} descriptions on their people's records")


def write_features() -> None:
    """Add `features` to every appearance.yaml entry that lacks one (drafts, to edit like the rest)."""
    con = connect()
    have = load_yaml()
    F = all_features(con, have)
    ids = {r["name"]: r["id"] for r in rows(con, "select id, name from people")}
    import re
    n = 0
    for key, rec in have.items():
        m = re.search(r"\(p(\d+)\)$", key)
        pid = int(m.group(1)) if m else ids.get(key)
        if pid in F and not rec.get("features"):
            rec["features"] = {k: v for k, v in F[pid].items() if k != "takes_after_parent"}
            if F[pid].get("takes_after_parent"):
                rec["features"]["takes_after_parent"] = F[pid]["takes_after_parent"]
            n += 1
    head = PATH.read_text(encoding="utf-8").split("\n\n", 1)[0] + "\n# features: the face, feature by feature (world/appearance.py: features); a child takes one or two after a parent.\n\n"
    PATH.write_text(head + yaml.safe_dump(have, sort_keys=False, allow_unicode=True, width=120), encoding="utf-8")
    print(f"features drafted for {n} people")


if __name__ == "__main__":
    {"draft": draft, "load": load, "features": write_features}[sys.argv[1]]()
