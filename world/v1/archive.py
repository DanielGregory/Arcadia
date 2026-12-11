"""Incremental state (engine v1, PROPOSED for the nightly job once approved): old years go to write-once shards.

The audit found the whole state file (6 MB, ~180 MB in a real year) uploaded to the private model repo after every
season. Most of it is append-only history nobody rewrites: dreams, dream memories, drives, proposals, model calls,
runtimes, belief changes, the market. So:

    archive_old_years(con, keep=2)   rows of those tables older than `keep` years move into data/world/archive/year<Y>.db
                                     (one file per year, written once, never changed again) and leave the hot file
    push(db, repo_dir)               uploads the hot file, and only the shards not uploaded before

The hot file then stays near the size of a few years of history, whatever the world's age; each night uploads it once
plus one small new shard. Everything the engine reads each season (the last two years of dreams, proposals for the
repeat cap, recent memories) stays hot; private memories never leave the hot file. Reports and audits read the
shards back with `merged_copy`.
"""

from __future__ import annotations

import os
import shutil
import sqlite3
from datetime import datetime
from pathlib import Path

HISTORY = {   # table -> extra condition (what may leave the hot file)
    "dreams": "1=1", "memories": "private = 0 and source_type = 'dream'", "drives": "1=1", "storyteller_proposals": "1=1",
    "model_calls": "1=1", "runtimes": "1=1", "belief_changes": "1=1", "market": "1=1", "checker_catches": "1=1",
}


def shard_dir(db: Path) -> Path:
    return db.parent / "archive"


def archive_old_years(con, db: Path, keep: int = 2) -> list[Path]:
    con.execute("create table if not exists archived_years (year int primary key, shard text, rows int, made text)")
    now = con.execute("select max(year) from vital_signs").fetchone()[0] or 0
    have = {r[0] for r in con.execute("select year from archived_years")}
    made = []
    for y in range(min(now - keep, now) + 1):
        if y in have or y < 0:
            continue
        path = shard_dir(db) / f"{db.stem}_year{y}.db"
        path.parent.mkdir(parents=True, exist_ok=True)
        if path.exists():
            path.unlink()
        con.execute("attach database ? as shard", (str(path),))
        n = 0
        for t, cond in HISTORY.items():
            if not con.execute("select 1 from sqlite_master where type = 'table' and name = ?", (t,)).fetchone():
                continue
            ddl = con.execute("select sql from sqlite_master where type = 'table' and name = ?", (t,)).fetchone()[0]
            import re
            con.execute(re.sub(r"(?is)^\s*create\s+table\s+(if\s+not\s+exists\s+)?\"?\w+\"?", f"create table shard.{t}", ddl))
            n += con.execute(f"insert into shard.{t} select * from main.{t} where year = ? and {cond}", (y,)).rowcount
            con.execute(f"delete from main.{t} where year = ? and {cond}", (y,))
        con.commit()
        con.execute("detach database shard")
        con.execute("insert into archived_years (year, shard, rows, made) values (?, ?, ?, ?)",
                    (y, path.name, n, datetime.now().isoformat(timespec="seconds")))
        con.commit()
        made.append(path)
    return made


def merged_copy(db: Path, out: Path) -> Path:
    """The hot file with every shard's rows put back (for reports and audits; read-only use)."""
    shutil.copy(db, out)
    con = sqlite3.connect(out)
    for (shard,) in con.execute("select shard from archived_years order by year").fetchall() if con.execute(
            "select 1 from sqlite_master where name = 'archived_years'").fetchone() else []:
        con.execute("attach database ? as shard", (str(shard_dir(db) / shard),))
        for (t,) in con.execute("select name from shard.sqlite_master where type = 'table'").fetchall():
            con.execute(f"insert or ignore into main.{t} select * from shard.{t}")
        con.commit()
        con.execute("detach database shard")
    con.commit()
    con.close()
    return out


def push(db: Path, repo_dir: str, repo: str = "DannyGregs/arcadia-dreams", message: str = "world v1: state") -> dict:
    """Upload the hot file (vacuumed) and the shards not uploaded yet. Returns what was sent, in bytes."""
    os.environ.setdefault("HF_HUB_DISABLE_XET", "1")
    from huggingface_hub import HfApi
    con = sqlite3.connect(db)
    con.execute("create table if not exists uploaded_shards (shard text primary key, at text)")
    sent = {}
    todo = [s for (s,) in con.execute("select shard from archived_years where shard not in (select shard from uploaded_shards)")]
    con.commit()
    con.execute("vacuum")
    con.close()
    api = HfApi()
    for s in todo:
        p = shard_dir(db) / s
        api.upload_file(path_or_fileobj=str(p), path_in_repo=f"{repo_dir}/archive/{s}", repo_id=repo, commit_message=f"{message}: {s}")
        sent[s] = p.stat().st_size
        c = sqlite3.connect(db)
        c.execute("insert into uploaded_shards values (?, ?)", (s, datetime.now().isoformat(timespec="seconds")))
        c.commit()
        c.close()
    api.upload_file(path_or_fileobj=str(db), path_in_repo=f"{repo_dir}/{db.name}", repo_id=repo, commit_message=message)
    sent[db.name] = db.stat().st_size
    return sent
