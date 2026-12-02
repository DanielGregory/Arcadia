"""Engine v1's tables (created if missing) and the indexes on the engine's hot queries.

Never stored anywhere: what a faction, a custom or a symbol MEANS. A faction is its members, the belief they share
(a belief is a person's, so the faction's is a copy of its members' words), its leader and its practices.
"""

from __future__ import annotations

V1_TABLES = """
create table if not exists belief_changes (
  id integer primary key, year int, season text, holder_id int, subject_type text, subject_id text, interpretation text,
  before real, after real, cause text, event_id int, source_person int);
create table if not exists factions (
  id integer primary key, name text not null, founded_year int, founded_season text, leader_id int, belief text,
  dimension text, parent_id int, merged_into int, dissolved_year int, dissolved_season text, end_reason text, event_id int);
create table if not exists faction_members (
  id integer primary key, faction_id int not null, person_id int not null, joined_year int, joined_season text,
  left_year int, left_season text, why_left text);
create table if not exists practices (
  id integer primary key, kind text not null, name text not null, symbol text, house_id int, faction_id int, place_id int,
  season text, founded_year int, founded_season text, founded_event int, active int not null default 1, last_held_tick int);
create table if not exists debts (
  id integer primary key, debtor int not null, creditor int not null, amount real not null, since_year int, since_season text,
  settled_year int, settled_season text, event_id int);
create table if not exists market (
  id integer primary key, year int, season text, house_id int, weather text, blight text, food_made real, goods_made real,
  materials_made real, food_bought real, food_sold real, price real, food_after real, need real, fed int);
create table if not exists embeddings (kind text not null, ref_id text not null, vec blob not null, primary key (kind, ref_id));
create table if not exists checker_catches (
  id integer primary key, year int, season text, checker text not null, context text, caught text, action text);
create table if not exists pacts (
  id integer primary key, kind text not null, house_a int not null, house_b int not null, from_tick int, until_tick int,
  event_id int, broken_event int);
create table if not exists archived_years (year int primary key, shard text, rows int, made text);
"""

V1_COLUMNS = {"people": [("cause_of_death", "text")], "dreams": [("raw", "text")], "practices": [("description", "text")]}

# the hot queries: the tick, drives, feelings, recall, promotions, the reports
INDEXES = [
    "create index if not exists ix_beliefs_holder on beliefs(holder_id)",
    "create index if not exists ix_beliefs_subject on beliefs(subject_type, subject_id)",
    "create index if not exists ix_beliefs_about on beliefs(about_house)",
    "create index if not exists ix_events_year on events(year, season)",
    "create index if not exists ix_events_kind on events(kind)",
    "create index if not exists ix_memories_person on memories(person_id)",
    "create index if not exists ix_drives_person on drives(person_id, year, season)",
    "create index if not exists ix_members_person on house_members(person_id)",
    "create index if not exists ix_members_house on house_members(house_id)",
    "create index if not exists ix_rel_a on relationships(person_a)",
    "create index if not exists ix_rel_b on relationships(person_b)",
    "create index if not exists ix_clients_house on house_clients(house_id, id)",
    "create index if not exists ix_dreams_year on dreams(year, season)",
    "create index if not exists ix_lineage_child on lineage(child_id)",
    "create index if not exists ix_lineage_parent on lineage(parent_id)",
    "create index if not exists ix_fmembers on faction_members(faction_id, person_id)",
    "create index if not exists ix_bchanges on belief_changes(year, season)",
]


def ensure(con) -> None:
    con.executescript(V1_TABLES)
    for table, cols in V1_COLUMNS.items():
        have = {r[1] for r in con.execute(f"pragma table_info({table})")}
        for name, kind in cols:
            if name not in have:
                con.execute(f"alter table {table} add column {name} {kind}")
    for ix in INDEXES:
        con.execute(ix)
    con.commit()


def log_catch(con, year, season, checker: str, context: str, caught, action: str) -> None:
    """Every catch by a checker (family ties, out-of-world words, the dream scrubber): what, where, and what was done."""
    con.execute("insert into checker_catches (year, season, checker, context, caught, action) values (?, ?, ?, ?, ?, ?)",
                (year, season, checker, context[:120], ", ".join(map(str, caught))[:300] if isinstance(caught, (list, tuple)) else str(caught)[:300], action))
