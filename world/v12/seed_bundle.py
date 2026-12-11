"""The seed bundle for runs away from this machine (Kaggle): the v0 timeline's records of the people genesis makes
(traits, looks, bios, portraits), by name. Never its sealed facts, memories or anything private.

    python -m world.v12.seed_bundle data/world/v1/v0_year12.db data/world/v12/kaggle/seed_people.json
"""

from __future__ import annotations

import json
import sqlite3
import sys

FIELDS = ("traits", "appearance", "bio", "bio_status", "sex", "portrait", "portrait_ref")


def main(src: str, out: str) -> None:
    con = sqlite3.connect(f"file:{src}?mode=ro", uri=True)
    con.row_factory = sqlite3.Row
    people = {p["name"]: {k: p[k] for k in FIELDS} for p in con.execute(
        f"select name, {', '.join(FIELDS)} from people where year = 0 or year is null")}
    open(out, "w").write(json.dumps(people, ensure_ascii=False))
    print(f"{len(people)} people -> {out}")


if __name__ == "__main__":
    main(*sys.argv[1:3])
