"""A song for each legend: when a house's legend is first told, run 5 makes a verse of it in its `<poem>` voice.

The legend (prose) comes from the storyteller; the song comes from the dream model, started from the legend's title,
so the two voices of Arcadia meet. A song is an account, like the legend: whose song it is (the legend's house) is
kept, and nothing about what it means. Names run 5 invents are replaced as in dreams (world/v1/season.py
scrub_dream). Kept in legend_songs; shown in the season log and in the Codex once the site's table has its column
(supabase/migrations/20261212_legend_songs.sql, not applied; world/publish.py sends songs only with WORLD_SONGS=1).
"""

from __future__ import annotations

from world.db import insert, rows


def ensure(con) -> None:
    con.execute("create table if not exists legend_songs (id integer primary key, legend_id int not null unique, year int, "
                "season text, text text not null, run text)")


def verse(source, title: str, r) -> tuple[str, str]:
    """One verse: run 5 started from the title when it can, else a past `<poem>` of run 5's (the harness's stand-in)."""
    if hasattr(source, "song"):
        return source.song(title, r), "run5"
    return source.dream("poem", r), "placeholder"


def sing(con, R, source, year: int, season: str, r) -> list[dict]:
    """Songs for this season's new legends (the ones without one yet)."""
    if source is None or not (R.get("songs") or {}).get("enabled", True):
        return []
    ensure(con)
    from world.v1.scrub import known_names, scrub_dream
    known = known_names(con)
    out = []
    for leg in rows(con, "select l.id, l.title, h.name house from legends l left join houses h on h.id = l.house_id "
                         "where l.year = ? and l.season = ? and l.id not in (select legend_id from legend_songs)", year, season):
        raw, run = verse(source, leg["title"], r)
        text, _replaced = scrub_dream(raw.strip(), known)
        if not text:
            continue
        insert(con, "legend_songs", legend_id=leg["id"], year=year, season=season, text=text, run=run)
        out.append({"legend": leg["title"], "house": leg["house"], "text": text})
    return out
