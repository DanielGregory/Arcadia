# /world: Corva, living (three.js)

Stage 1 of the 3D Corva. Plain ES modules, no build step; three.js 0.170 is vendored in `vendor/`.
The earlier Godot "living painting" moved to `/painting`.

```
js/main.js              wires everything and runs the loop
js/config.js            quality presets (low / medium / high) and URL switches
js/camera.js            FlyRig: fly anywhere (drag, pinch, twist, tap to travel; "Corva" flies home)
js/world/terrain.js     the island as a function: heightAt(x, z), inland(), coastX()   (no three.js)
js/world/ground.js      the colour of the ground at a point; where forests and groves are (no three.js)
js/world/features.js    villages, rivers and roads made from the seed                    (no three.js)
js/world/featuremap.js  fast "how near a river / road / village is this?" lookups         (no three.js)
js/world/tilework.js    one ground tile as plain arrays, plus the shore depth map        (no three.js)
js/world/tileworker.js  a worker that runs tilework.js off the main thread
js/world/layout.js      the city as data: houses, temples, stairs, walls, trees, ships, chimneys,
                        streets; generateLayout(seed)                                   (no three.js)
js/world/daycycle.js    time of day -> sun, sky, light and fog colours
js/scene/terrain.js     the ground in 640 m tiles, finer near the camera, built in workers,
                        with each near tile's trees (forests, olive groves, cypresses)
js/scene/surfaces.js    what things are made of: shaders for ground, rock, cut stone; the noise and ripple
                        textures they share with the sea and rivers
js/scene/foliage.js     trees and bushes: leaf cards lit as one round crown; boulders
js/scene/architecture.js houses (8 kinds x 3 sizes, lit windows, plaster) and Doric temples
js/scene/paths.js       roads, lanes, quays, squares, a footpath to every door; bridges over rivers
js/scene/boats.js       merchant ships, galleys and fishing boats, lofted from their lines
js/scene/rivers.js      the rivers' flowing water
js/world/ways.js         every street, stair and road as one network; the way from anywhere to anywhere (no three.js)
js/world/daily.js        everyone's day: who, where to, when, doing what; stalls, herds, event crowds     (no three.js)
js/world/character.js    how one of the engine's people spends a day, from their temperament, values, quirks and family
js/world/boards.js       where the dream paintings stand on the mole
js/walk.js               walk a day with someone: the camera beside them, the words, the strip of their day
js/war.js                watching a war: the list, the battle's clock, the words, the camera
js/scene/army.js         turns a battle's record into soldiers, horses, arrows, dust and fire
js/scene/soldier.js      the soldier and the warhorse, each at three levels of detail (shapes from js/scene/sculpt.js)
js/world/strongholds.js  the houses' strongholds and farmland (assets/island/seats.json); js/scene/strongholds.js draws them
js/scene/dream.js        lights over sleepers; the still sea a dream is told on
js/scene/gallery.js      the dream paintings (`mornings` table), hung on the mole as you come near
js/scene/people.js       draws them all where they are now; lamps, sheep, donkeys, gulls, stalls, boats under way
js/scene/figures.js      the bodies, and the shader that moves their limbs
js/scene/labels.js      place names; tap one to fly there
tools/make_features.mjs makes assets/island/features-<seed>.json (and a map to check by eye)
js/scene/horizon.js     other islands far out at sea (shapes on the horizon)
js/scene/*.js           the rest: sky and sea, the city, life (ships, smoke, lanterns, clouds), AI assets
js/render/painterly.js  ambient occlusion, aerial perspective, glow, ACES and grade; a light oil-paint filter
```

The island: about 7 x 9.5 km, its centre ~3.8 km east of the city, Mount Aetos (~1,100 m) in the
middle, rolling hills and basins round it, five villages (harbour towns Elaia and Ampelos at
river mouths, river villages Kryoneri and Platanos inland on the banks, and Melissa up in the hills
with no river) joined to Corva by roads, five rivers from the mountain to the sea, forests on the middle slopes,
olive groves round the villages. Change the terrain or the rules and run
`node site/world/tools/make_features.mjs 1717 map.ppm` to remake the saved features. Near the city (within ~0.7-1.5 km) the hand-tuned bay of
stage 1 is blended in, so the city keeps its shape.

URL switches: `?q=low|medium|high`, `?t=0.715` (start at this time of day; held only with ?shot=1: 0.305 dawn, 0.715 golden hour,
0.95 night), `?still=1` (no drift), `?shot=1` (render 6 frames and stop, for screenshots),
`?seed=1717`, `?view=x,z,dist,az,el` (start looking at a place), `?fps` (frame counter),
`?ai=0` (hand-built only), `?backdrop=sdxl` (stage 1's painted backdrops, for comparison).

Next stages, and where they plug in:
- **Step A (done), the island to fly over:** `heightAt()` widened to the island, the ground in
  tiles with levels of detail, the fly rig, distant islands.
- **Step B (done), villages, roads, rivers, forests:** made from the seed (features.js), rivers
  carved into the land, villages built by the same code as Corva's houses, trees per tile.
- **Later, street level in Corva:** a walking mode inside the city only (not built yet).
- **Step C, the world tables:** replace `generateLayout()` with a layout built from Supabase
  (`places`, `objects`, `people`, weather in `vital_signs`) in the same shape; the scene builders
  only read that shape. Lanterns already walk `layout.streets`; people become walkers on routes.

**Step C, first part (Dec 15 2026):** in `?world=sandbox` the engine's tables now shape the layout
(`world/worldlayout.js`, `addWorld(layout, W)`), read before the city is built: each landed house outside the city
gets its homestead at its estate (a manor and a dwelling for about every four living people, a lane towards the
city, and its land: olive rows for groves, cut stone benches for quarries, a walled fold and huts for herds), the
city gate stands where the gate place is, and an active shrine practice (sandbox_practices, once published) gets a
small temple. Without `?world=sandbox`, or if the tables can't be read, the layout is exactly as before.
Still to do for Step C: objects, people as walkers on routes, weather from vital_signs, damaged places.

**The look (Dec 28 2026).** The aim is the canonical painting (assets/canonical/corva.png): a clear, sunlit
Mediterranean town, sharp close up and painterly only in the distance. What that means in practice: the oil filter is a
light touch (it used to erase the windows, leaves and masonry); shadows get a fill of sky light, so the shaded side of
the city can be read; colour detail is made per pixel in `scene/surfaces.js`, not per grid point; the sun sets to the
north-west so golden hour falls across the city's fronts. If the frame rate stays under 27, `keepUp()` in main.js lowers
the resolution step by step, then turns shadows off. After changing the look, also run the page live
(without `?shot=1`), because screenshots stop after six frames.

**Daily life (Dec 28 2026).** The island is lived in. Everyone's position is a function of the time of day
(`whereAt(person, t)`), not a simulation stepped forward, so the time buttons can jump about and it costs about a tenth
of a millisecond a frame. In `?world=sandbox` the engine's own people walk about, at the places the location model
gives them (`site/js/locations.js`); unnamed townsfolk fill the streets (`townsfolk` in config.js). **The hours,
errands and poses are imagined and are never written back: the engine alone says what happened.** A day lasts
about 30 minutes (`DAY` in daily.js), the night going by four times as fast. Tap anyone to follow them; drag to let go.
The babies stay in, and so do Livia and Soren: the location model has no place for the absent.

**Walking a day (Dec 29 2026).** `?walk=ID` (a person's number) or the button. The day is cut to a few minutes:
long roads and long stops are skipped through; the strip can be dragged. Each stop says why, from the person's
traits; the thoughts are their beliefs and the dreams their dreams, both as the Codex already shows them, so nothing
sealed can appear. The day ends in their newest dream: shapes are matched to its words (`WORDS` in dream.js), and
if a painting of it exists it closes the dream. At night, tapping a light over a house goes straight into a dream.

## Watching a war

`python -m world.v12.war --tables <folder of published tables> [--houses 10,1]` works out a war between two houses (by
default the two nearest to it) and writes it to `assets/wars/`. The engine side decides everything: who joins whom, how
many men each can raise, and every battle, second by second. What it keeps is where each company was every four seconds,
how many men it had left and what it was doing. `army.js` turns that into men, so any moment can be replayed exactly. Armies are 2,000 to 3,000 men on an open field; only the men nearest the camera
are drawn in full.

Soldiers are numbers: no names, minds, memories or dreams. Captains are the house's own people. A record with
`"happened": false` is a war that has not taken place, and the page says so throughout. Nothing from it is written back to
the world. The nightly run does not start wars: the storyteller's ladder still stops at raids and duels.

`/world/?war=whatif-19-10-1&battle=2` opens a battle directly (0 raid, 1 field, 2 stronghold).
