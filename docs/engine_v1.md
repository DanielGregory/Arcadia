# World engine v1 (PROPOSED, sandbox harness only)

Engine v1 answers the two-week audit's verdict (looping and stagnating, with an economic spiral underneath). It runs only in
the fast-forward harness. The nightly job still runs v0 (`world/run_season.py`), untouched, until Danny approves the switch.

## How to run it

```
python -m world.v1.harness --years 30 --fresh                  # policy only: about a minute (all tuning happens here)
python -m world.v1.harness --years 30 --fresh --llm 3B --llm_houses 1 --llm_every 2 \
       --interpret 1 --interpret_every 4 --chronicle_every 10 --archive --audit --tag 30y   # with the models: ~1.5 hours
python -m world.v1.audit_v1 --db data/world/v1/harness.db --tag 30y   # the audit again, read-only
```

- **Where it runs.** The harness writes its own world file (`data/world/v1/harness.db`; `data/` is never committed). It never
  touches the nightly sandbox, Supabase or the morning wallpaper.
- **Starting point.** It starts from v0's genesis, the Flight in the autumn of year 0. The same people take back their
  traits, looks and bios from the archived v0 timeline, which is kept untouched as `world/forks/v0_year12.db` (tag
  `v0-year12`) in the private model repo. The same sealed truth carries over too.
- **Rules.** It reads `config/rules_v1.yaml`, merged over `config/rules.yaml`, through the `WORLD_RULES` setting. Every new
  rate is there, marked PROPOSED.
- **Cheaper stand-ins.** To make 30 years fit in about 2 hours, the harness cuts costs in three places:
  - Dreams are placeholders: run 5's own past dreams, drawn by voice and scrubbed like real ones.
  - Most readings are placeholders.
  - The 3B storyteller is asked about one house every second season; `world/v1/policy.py` proposes for the rest.

  Every proposal is validated by the engine, whoever made it.

## What is new

| # | System | Module | In one line |
|---|---|---|---|
| 1 | Life cycle | `world/v1/life.py` | Everyone dies (Gompertz mortality, illness, accidents, violence), principals included. Heads are succeeded by heirs. Betrothals become weddings in 1–2 seasons unless broken. Townsfolk marry in. Names are unique within a house ("the Younger"). Promotions resume as places free up. |
| 2 | Belief dynamics | `world/v1/beliefs.py` | The Flight is two questions, WHY and WHERE. Views spread through family, house, faction, the market and festivals, weighted by trust. Public evidence moves them: failed searches, verdicts, confessions, storms, rumours. Unreinforced views fade and are forgotten. Every change is logged in `belief_changes`. |
| 3 | Factions | `world/v1/factions.py` | Strongly shared beliefs across houses gather a faction, with a generated name, a leader and a practice. Factions grow, split, merge (only within the same question) and die. Nothing stores what a faction "means". |
| 4 | Economy | `world/v1/economy.py` | Land plus clients' labour, up to the land's capacity. Weather and blight. A market priced by scarcity. Grain imports over the sea, with Marcellan's dues. Debts that turn into grievances. Loyalty moves both ways, and a fallen house can recover. The town grows and shrinks. |
| 5 | Storyteller memory and the ladder | `world/v1/memory.py`, `world/v1/escalation.py` | The storyteller gets embedding retrieval over all of history, plus its feuds. Repeated hostility must climb (sanctions, a lawsuit before Severin, a raid, a duel) or come down (mediation, a truce, a marriage offer, a gift). Identical repeats are capped. |
| 6 | Culture | `world/v1/culture.py` | Recurring dream symbols with believers lead to proposals for shrines, customs, festivals and legends. Accepted ones become places, practices and legend records. Festivals are held every year. |
| 7 | Leaks | `world/v1/scrub.py`, `world/anachronism.py` | Real-world names are scrubbed from dreams before they are told or read. "Our Lord", Christian and calendar terms, and four-digit years are blocked. Dream text is kept out of drives. |
| 8 | Scale | `world/v1/schema.py`, `world/v1/archive.py`, `world/publish.py --incremental`, `world/ties_check.py` | Indexes on the hot queries. Yearly write-once history shards, so each upload is the hot file plus one small shard. Publishing sends only changed rows (opt-in). Every checker catch is logged in `checker_catches`. |

## Switching the nightly to v1 (not done; for Danny's approval)

1. **Run v1 seasons.** `world/run_day.py` would run v1 seasons (`world.v1.season.run`) in place of `world.run_season`, with
   `WORLD_RULES=config/rules_v1.yaml`. Real run 5 dreams replace the placeholders, the model reads the four most-told dreams,
   and the storyteller is asked about every house.
2. **Watch the runtime.** At about 50 s per storyteller call, ten houses × four seasons comes to about 35 minutes. Retrieval
   lengthens the prompt (~1,800 tokens, against ~1,500 today), so the night's runtime needs watching against the 2-hour
   ceiling. Proposals for half the houses each season would halve it.
3. **Push once a night.** State would be pushed once a night with `world.v1.archive.push` (hot file plus new shards), instead
   of after every season.
4. **Publish incrementally.** Publishing would use `--incremental`. The `sandbox_*` tables would also need the new tables
   (factions, practices, belief changes) to show them on the site.
5. **Which world.** The nightly world could continue the v0 timeline from year 12 with v1 rules, or start the v1 timeline
   from the seed. That is Danny's choice.
