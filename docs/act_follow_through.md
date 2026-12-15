# Act follow-through, lovers' dreams, factions on the site (engine v1.2, Dec 15 2026)

## Why half the chosen acts never happened

In the Dec 5 7B check (docs/compare_k3_3B_7B.md) 113 of 215 proposed acts happened. The refusals were the world's own
rules doing their job (similar act repeated 51, one inquiry a year 26, a quarrel that must move 21, a truce 4), but the
storyteller never knew the rules until after it had written, and a refused act was simply dropped. Harm was 0 because:

- nothing in the prompt said harm was a normal move once a quarrel was past words, so the model never offered it;
- the strategy question was always about the Flight, so every house kept searching and demanding answers (the acts
  the repeat cap and the one-inquiry rule refuse);
- when the prose did describe violence ("his men beat the steward"), the effects the model wrote often had no harm
  effect, so the world recorded a quarrel and nobody was hurt.

## What changed

- **The refusal guide** (world/v12/ladder.py `guide`). Before a house writes, its context says what the world would
  refuse this season: acts it has done enough lately, pacts in force, and for each live quarrel the rung it stands at,
  the next harsher moves that would count (claim, seizing goods, burning, beating, a raid, and killing only at the
  kill rung) and the people of that house within reach. Or the way down: a gift, a truce, a marriage offer.
- **A wider strategy question**: the Flight, an old quarrel, stores and debts, a marriage, clients, a rival's weakness.
- **Asked again**: acts the world refuses go back to the storyteller with the reasons and the guide, for up to
  `v12.ask_again_rounds` rounds (2), asking for as many new acts as were refused (at most 3 a house). Each act records
  its try; vital signs carry `follow_through` = proposed, happened at once, happened in the end, harm.
- **Harm from the act's words** (world/v12/season.py `from_words`). Violent prose with no harm effect gets one (death if
  the words say so), capped by the effect rules as always. An inquiry that confronts a house gets a small relation hit.
- The rules themselves are unchanged: the repeat cap, the one-inquiry year, the escalation ladder, the kill rung.

## The lovers' dreams reaching Corva (world/v12/lovers_dreams.py)

Now and then one of Livia's or Soren's dreams crosses the water as a rumour dream (no dreamer): 20% a season while they
are on the island, 8% while they are off it (`lovers_dreams` in config/rules_v12.yaml). A dream that names any place
or either of them is never passed on. Whose it was is kept only in sealed_facts (`lovers_dreams_heard`); the site never
shows the original, and nothing in vital signs counts or names it.

## Factions and practices on the site

publish.py builds `sandbox_factions`, `sandbox_faction_members` and `sandbox_practices` when `WORLD_FACTIONS=1`.
The tables come from supabase/migrations/20261215_factions_practices.sql, **not applied**. A faction or practice whose
name or words name the sealed place is held back.

## Tested and not tested

`python -m world.v12.smoke --seasons 12` (a stub storyteller, no model): follow-through 45 of 120 at once and 63 in
the end; 28 acts hurt someone; lovers' dreams heard 5 times (the smoke raises the chance to 50%), all as rumours, the
originals hidden, nothing in vital signs. These numbers show the mechanics work, not how Qwen 7B behaves: that needs a
test season on Kaggle.
