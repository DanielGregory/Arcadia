# Engine v1.2 as the nightly engine (built, not switched on)

Everything here is ready to run and nothing is running. The nightly job is still v0 (`world/run_day.py` with no
flag) and it is switched off since Dec 8. Three steps are Danny's to say yes to, in this order (below).

## What a night does

`python -m world.run_day --engine v12` on the machine that runs the nightly:

1. **Kaggle (T4, free quota):** `daily/kaggle_run.py world` pushes `notebooks/kaggle_world_nightly.ipynb`, which
   clones main, pulls Corva's state from the private model repo (`world/v12/corva.db` and its yearly shards) and
   the run 5 checkpoint, and runs `world/v12/nightly.py`:
   - models: Qwen2.5-7B-Instruct in 4-bit as the storyteller and the legend writer (docs/compare_k3_3B_7B.md:
     31 distinct acts per 100 against the 3B's 13), the 1.5B dream reader, run 5 for the dreams;
   - the year's remaining seasons, one after another, until the winter; a season only starts if it fits the
     3-hour ceiling at the slowest pace seen that night;
   - after each whole season the state is pushed back (a season that fails is rolled back, never pushed half
     done); at the winter the chroniclers write the year and years older than two move into write-once shards;
   - returns only what is public: the season logs, the year's chronicle and a summary. Nothing sealed leaves the
     notebook: the logs say "searched" without the reason, and the chronicle goes through the same check as
     publishing.
2. **Here:** the logs and chronicle go to `docs/v12/`, the state is pulled with its shards and put back together,
   published to the `sandbox_*` tables (a full replace, as v0 does), and the docs are committed to main.

Time: 7B seasons took 6.4 minutes each on a T4 in the comparison (all ten houses asked, one dream read every fourth
season). The nightly reads four dreams a season, so expect a little more: a year is about 30 to 45 minutes of GPU
with loading and the chronicles. The first night measures it. Seven nights is about 5 GPU hours of Kaggle's free 30 a week. No paid service.

## What changed in the engine (picks 1 and 2)

- **Searches against the sealed location** (`world/v12/effects.py`, effect `search`): a house spends food to search
  a place; off the island costs double. The public record always says they found no trace. A find, when it
  happens (right place, a success, and a small chance), is a separate sealed event and a private memory for the
  finder. A fruitless search moves Corva's beliefs about where the lovers went (`world/v1/beliefs.py`).
- **Second tries** were already happening; the counts said 0 because the JSON was matched with a pattern that
  could never match. The audits now read the JSON fields (`world/v12/compare.py`, `world/v1/audit_v1.py`,
  `world/audit.py`).
- **Legend drift** (`world/v1/fit.py`): legends and shrine descriptions are checked for the wrong land (deserts,
  jungles), magic, a recorded person named as an ancestor or founder, and festivals Corva doesn't keep. A legend
  that fails is asked for once more, then the bad sentences are cut.
- **The map:** an act that happens somewhere (a move, a search, sabotage) now records that place, so the 3D map's
  lanterns (`site/js/locations.js`) put the people who did it there.
- **Tests without a GPU:** `python -m world.v12.smoke --seasons 6` runs v1.2 seasons with a stub storyteller and
  checks the re-asks, searches, belief shifts, that no trace is public and that searches are on the map.

## More of the world (picks 3 to 6)

- **The creator's planting:** one thing a week in `world/plantings.yaml` (an object, a stranger or a dream; what it
  is, never what it means). The nightly plants that week's entry once: an object is found by whoever is at the
  place, a stranger arrives, a dream is dreamt by one person and read by Corva like any other. Wording that says what
  it means, or names a place or person not in the world, is refused, and the season log says why.
- **Rare natural events** (`world/v12/strange.py`): about two a year (a comet, an eclipse, an earthquake, a whale on
  the beach, red rain, locusts...), never two seasons running and no repeat within three years. Everyone on the
  island remembers them; an earthquake damages a place, locusts and red tides hit the next season's food.
- **A song for each legend** (`world/v12/songs.py`): run 5 makes a verse in its `<poem>` voice from each new legend's
  title. The songs are in the season logs now; the Codex shows them once `sandbox_legends` has its `song` column
  (`supabase/migrations/20261212_legend_songs.sql`, not applied) and the nightly runs with `WORLD_SONGS=1`.
- **The Sky on the island** (`site/world/js/sandbox.js`): this season's dreams are stars in the 3D sky at night,
  placed by meaning like the home page's Sky, brighter for dreams that were remembered and told. Tap one to read it.
  It uses data already published, so it works on v0's sandbox too.

## Danny's steps, in order

1. **Merge the PR.** Nothing runs on its own after the merge.
2. **Attach the secret on Kaggle, once:** the first `python daily/kaggle_run.py world` creates the kernel
   `arcadia-world-nightly`. Open it on Kaggle, Add-ons, Secrets, and attach `HF_TOKEN` (the same one the training
   notebooks use). Without it the notebook stops at the start and nothing changes.
3. **Start the new timeline from the Flight:** `python -m world.v12.restart` builds year 0 locally and stops;
   `python -m world.v12.restart --push` uploads it. It keeps the v0 timeline as a copy
   (`world/forks/v0_year<Y>.db` in the model repo) and deletes nothing; it refuses to run if a v1.2 timeline has
   already started. The website shows v0 until the first v1.2 night publishes.
4. **Switch the nightly routine** to `python -m world.run_day --engine v12`.

## Not done yet (follow-ups)

- Factions, practices and belief changes are not published to Supabase yet (they need new `sandbox_*` tables); the
  site shows people, events, beliefs, legends and the map as before.
- Publishing is still a full replace each night; `world/publish.py --incremental` is written but not used.
- The morning wallpaper preview (world/wallpaper_preview.py) now shows the season's dream stars above its caption, this dream the bright one. The real daily morning (daily/morning_job.py) is unchanged.
