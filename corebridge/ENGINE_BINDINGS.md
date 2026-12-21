# What each engine's binding must add (Features Round C0)

This component changed no engine. It made `libinsimulcore` answer the feature
phases' methods (`README.md`, "The method table"); this page is the list of what
each engine has to do before a phase can use them. Engines are listed in the
operator's order (Unreal, Unity, Babylon, Godot). Nothing here is done yet.

## Common to Unreal, Unity and Godot

1. **Take the new library.** The C ABI is unchanged — `insimulcore.h` is
   byte-identical, `INSIMULCORE_ABI_VERSION` is still `0.1.0`, the five functions
   behave as before — so a binding recompiles against nothing new. What changed is
   the bundle inside it (core `main` `c4b46c4`, 42 methods instead of 5) and the size of
   the library (the bundle is ~620 KB of JS instead of 54 KB). Re-fetch or re-stage
   the built `libinsimulcore` (Unity `scripts/fetch-native.sh`, Unreal
   `Source/ThirdParty/InsimulCoreLibrary/lib/`, Godot below) and quote the
   version stamp (`insimul_core_version()`, which names the core commit) in the
   change.

   **Two behaviour changes in the five old methods** (`core.methods`,
   `quest.hydrate`, `quest.radiantTick`, `radiant.generate`,
   `radiant.baseTemplates`), both visible to an existing binding:
   - **Arguments must be a JSON object** (or NULL / empty text, meaning `{}`). The
     old bundle handed any parsed JSON to the row as it was (`[]`, `42`, `"x"`,
     `null`), so what happened depended on the row;
     the new one refuses a non-object before the row runs, with `insimulcore:
     Error: insimulcore: <method>: the arguments must be a JSON object`. A binding
     that passes `"null"` or an array for "no arguments" must pass `{}` instead.
     (A method name that is only an `Object.prototype` key, such as `toString`, is
     now "unknown method" too.)
   - **Error text has a code prefix where core raises one.** A refusal core makes
     with a machine-readable code now reads `insimulcore: <ErrorName>: [<code>]
     <message>` (README, "Errors"). None of the five old methods raise one today,
     but a binding that matches error text must read the bracketed code, never
     the prose, and must not assume the message starts right after `<ErrorName>: `.
2. **Read the surface, do not assume it.** Both Unity's and Unreal's
   `InsimulMechanicSurface` already read `core.methods`; their comments and tests
   that say the bridge "answers with FIVE methods" become stale and must be
   updated when they take this library — any gate asserting the count five will go
   red, correctly.
3. **One translation site per phase.** Each phase's engine code turns engine
   types into a row's JSON in ONE place (as `InsimulRadiantSource` does for
   radiant) and draws the `view` the row returns. No rule is re-decided
   engine-side; a pure projection under ~300 lines may be mirrored only under the
   shared corpus (GAUNTLET.md rule 1).
4. **Sessions.** Hold the integer a `.create` row returns for as long as the
   object lives (a playthrough's clock, a pause menu, a journal), batch one game
   event's ops into one `.apply`, and `session.dispose` on teardown. A level reload
   that forgets to dispose shows up in `session.list`.
5. **Never per frame.** The clock is the trap: accumulate real time engine-side
   and send `clock.apply { ops: [{ op: "update", deltaMs }] }` at event rate (a few
   times a second at most), then `weather.apply { ops: [{ op: "advanceTo", day }] }`
   when the clock's `day` moves.
6. **Weather writes go into the game's KB.** `weather.apply` returns `writes` —
   the asserts and retracts `WeatherDirector` made, in order, without the trailing
   period. The game's KB is the engine's own libinsimul KB, so the binding applies
   them there (`insimul_kb_assert` / `insimul_kb_retract`) in that order.
   **One `advanceTo` announces once, for the sky it ends on.** Since the 6a2b0d1 pin
   (core's PL.core-weather-multi-day-change, d1ae9bd and 7c12e3c), core's
   `WeatherDirector.advanceTo` raises one `weather_changed` (and makes one `IWeatherSink`
   call) when the sky after its last day, the season or the condition, differs from the
   sky before the call, and none when they match, even if the sky changed and changed
   back in between. So day 2 → 6 over the monsoon world, which turns dry/dust into
   wet/downpour on day 5, now raises one event, with `seasonTurned` true (before this pin
   core announced only when the LAST day changed, and this call raised nothing). A call
   per day still announces every day the sky moved. The event carries the call's last
   day, not the day the sky moved. `events` is therefore enough to redraw the sky after
   an advance, and `view` is the same sky (no sink crosses this ABI: `view` stands in for
   the sink's report). The per-day `conditionChanged` / `seasonTurned` in `results` are
   still there for a binding that animates each day. Core's corpus pins this as
   `conformance/weather/progression.json`'s `advances` (5), which
   `cases/core-weather-progression.json` replays through a `weather.create` session and
   one `weather.apply` per op (the state, the days rolled, the events, and the sky of the
   one sink call, held to the `view`).
7. **Errors.** On NULL, read `insimul_core_last_error()`; when it contains
   `[<code>]` (genre resolution and pack composition refusals today, and the P9a
   rows' own `[unknown-op]` / `[invalid-input]`), that bracketed code is the
   machine-readable reason. Domain outcomes (a corrupt save slot, a refused trade)
   are NOT errors — they come back as values.
8. **Saves: one hash.** `save.encode` / `save.decode` compute the envelope's
   SHA-256 inside the library. An engine that keeps its own canonical-JSON +
   SHA-256 (Unreal's portable C++ save core, Godot's `canonical_json.cpp` /
   `sha256.cpp`) must either retire it for these rows or keep it pinned to
   `conformance/saves/integrity-vectors.json` — two hashers that disagree make a
   save written by one engine unloadable in another (the cross-engine save check in
   `PLAN.md` §4). **Registered extensions:** an engine that keeps its own list of
   registered save extensions (Unreal's `RegisteredExtensions()` in its interim
   village save) holds it to `save.rules`' `extensionKeys`, which is core's
   `extensionRegistry` at this library's pin, sorted: **22 keys at core 6a2b0d1** (as at b67a459, ea57ec4, 45409ed, d88b6f0 and 6cd4b4e)
   (`achievements`, `aiBlackboards`, `detectionStates`, `droppedFacts`,
   `evaluations`, `gamification`, `gathering`, `introShown`, `languageLearning`,
   `npcLife`, `platformer`, `playthroughTelemetry`, `progression`, `puzzle`,
   `sessions`, `skillTree`, `social`, `strategy`, `survivalNeeds`, `traversal`,
   `tutorial`, `weather`; P9j.core's `puzzle`, `platformer` and `strategy` took
   it from 19). `tests/cases/bridge-saves.json` states that exact list and
   `core_vendor` fails when it and the vendored registry disagree, so the count
   moves only with a re-pin that updates it on purpose (PL.native-save-extension-keys).
   **Villager blackboards:** the rows carry `currentState.extensions.aiBlackboards`
   unchanged (core registers it with no migrator), so re-saving a slot just loaded
   must give back its digest. A re-save whose villager `state` / `runtimeState`
   differ from the loaded slot's is the binding re-deriving them on capture, not the
   rows (`tests/cases/bridge-saves.json`, PL.native-slot9-digest, U115).
9. **An editor-free corpus runner** (track C0's gate). Each binding runs
   `corebridge/vendor/core/cases/*.json` and `corebridge/tests/cases/*.json`
   through its own wrapper (Unity: a dotnet test over `InsimulCore`; Unreal:
   `check:host`; Godot: headless), with the matcher in `tests/README.md`. The
   native C and JS harnesses here are the reference implementations of that loop.

## Unreal

- Stage the new `libinsimulcore` under `Source/ThirdParty/InsimulCoreLibrary/lib/`;
  the vendored `include/insimulcore.h` there needs no change (diff-identical).
- `Portable/InsimulCoreCaller` is the generic caller; add one portable view per
  phase over it: P1 `save.*` + `ui.saveSlots` (Unreal's save system is "code but
  unwired" — wire it to `save.encode`/`save.decode` instead of its own envelope),
  P2 `ui.notifications.*`, `ui.pause.*` (the genre path: `ui.pause.create { genre }`),
  `ui.compass.*`, `ui.minimap.*` (the HUD rows, below),
  P3 `ui.journal.*` (the journal port), `quest.lifecycle.*` (the lifecycle rows, below),
  `quest.completion.*`, `quest.markers`, `quest.minimapMarkers`, `quest.waypoints`, P4 `clock.*`,
  `weather.*`.
- Update `InsimulMechanicSurface.h`'s "FIVE methods" comment and any test pinning it.
- **The HUD view-models, P2 (Unreal's `P2.unreal.retire-hud-copy`, after PL.native-hud-rows;
  U143(2), U85(3), U128).** Core's three HUD view-models are rows (`README.md`, "The HUD rows"):
  the compass (`ui.compass.*`, stateless), the minimap (`ui.minimap.project`, `.toneFor`,
  `.sizeFor`, and a `ui.minimap` session) and the history log behind the HUD feed, which is
  ops of the SAME `ui.notifications` session as the toast queue (`historyPush`,
  `historyClock`, `historyRecent`, `historyAll`, `historyLength`, `historyClear`). The
  retirement row binds them in place of the interim copy on unreal main (`ffe479fd`, read
  only): `Portable/InsimulHudModels.{h,cpp}` (445 + 603 lines; U85(3) accepted it under U36
  until these rows) and its corpus runner `Tests/test_hud_corpus.cpp` (906 lines). The
  compass here is the HUD strip's, NOT the quest director's compass `quest.waypoints`
  returns (`getCompassData`, the nearest waypoint's direction); the two stay apart.

  | Unreal's interim copy (`insimul::hud`, `InsimulHudModels.h`) | Row |
  |---|---|
  | `kCompassPoints`, `kDefaultCompassSpanDeg`, `kCompassMinDistanceM`, `kDefaultNorthYaw` | `ui.compass.contract {}` → `{ points, defaultSpanDegrees, minDistanceM, defaultNorthYaw }` |
  | `FCompassInput`, `FCompassView`, `FCompassRefusal`, `FCompassResult`, `CompassView` | `ui.compass.view { yaw, northYaw, position, markers, span?, mirrored? }` → `{ ok: true, value }` or the refusal VALUE `{ ok: false, refusal: { code, field, message } }`. `EOptBool::NotBoolean` is any non-boolean `mirrored` sent as it is: core refuses it (`not_boolean`) |
  | `FNorthFacts`, `FWorldNorth`, `FWorldNorthResult`, `WorldNorth` | `ui.compass.north { geography? }` (the IR's `geography`, or just `{ georeference }`) |
  | `FWorldCompassInput`, `FWorldCompassResult`, `WorldCompassView` | `ui.compass.worldView { geography?, yaw? or facing?, position, markers, span?, mirrored? }` → `{ ok: true, north, value }` or a refusal VALUE |
  | `CompassHeading`, `CompassCardinal`, `StripRelative` (and `WrapDegrees`, `WrapSignedDegrees`, `YawOfDirection` inside them) | `ui.compass.heading { yaw, northYaw }`, `ui.compass.cardinal { degrees }`, `ui.compass.stripRelative { bearing, heading, mirrored? }` (the cardinal ticks' placement) |
  | the village HUD's frame: `FVillageHudRows::Compass` (`.worldView`) and then `FVillageHudRows::StripPlaces` (`.stripRelative` of every multiple of 15 degrees at the view's heading: 24 calls when the heading moved), about 25 calls a frame while the facing turns | `ui.compass.frame { geography?, yaw? or facing?, position, markers, span?, mirrored?, bearings }` → `{ view, strip }`, ONE call a frame (PL.native-hud-strip-one-row, U148(4), U151(5); `P2.unreal.compass-strip-one-call` binds it): `view` is exactly `.worldView`'s answer for the same args and `strip[i]` exactly `.stripRelative { bearing: bearings[i], heading: view.value.heading, mirrored }`'s `{ relative }` in input order (`mirrored` as the view states it), or `strip: null` when core refuses the view. Send the strip's targets as `bearings` (the 24 ticks; nothing stops a binding adding its own), and keep the cardinal labels (`.cardinal` of every multiple of 45) asked once, as today: they do not move with the heading. A malformed target refuses the frame whole, `[invalid-input]`, naming `bearings[<i>]`. The single rows stay. Replay `tests/cases/bridge-compass-frame.json` (core's world_view cases each beside the single rows, targets behind the player and on the strip's edges, empty lists, refused views) |
  | `kMinimapMarkerTypes`, `kDefaultMinimapWorldSize`, `MinimapFeedOwned`, `FMinimapModel::ToneFor`, `::SizeFor` | `ui.minimap.contract {}` → `{ markerTypes, tones, unknownTypeTone, sizesPx, unknownTypeSizePx, defaultWorldSize, feedOwnedIds }`; `ui.minimap.toneFor { type }`, `ui.minimap.sizeFor { type }` |
  | `FMinimapModel::Project` | `ui.minimap.project { worldSize?, position: { x, y, z }, sizePx, northYaw?, mirrored? }` → `{ x, y }`; `mirrored` without a `northYaw` is core's own error |
  | `FMinimapModel` (`SetWorldSize`, `AddMarker`, `RemoveMarker`, `ClearMarkers`, `GetMarker`, `MarkerCount`, `Markers`, `Player`, `SetVisible`, `IsVisible`, `Ingest`), `FVec3`, `FMinimapMarker`, `FFeedPoint`, `FMinimapFeed` | `ui.minimap.create { worldSize? }` and `ui.minimap.apply { session, ops: setWorldSize, add, remove, clear, ingest, setVisible }`; the view is `{ worldSize, visible, markerCount, markers, player }` |
  | `FMinimapModel::Placed`, `FPlacedMarker`, `FToneResolver` | the `placed { sizePx, scale?, theme?, northYaw?, mirrored? }` op → `[{ id, offsetX, offsetY, size, color, tone }]`; the theme is role → colour as data, and must hold every role a marker with no colour of its own paints with (`[invalid-input]` otherwise) |
  | `kNotificationHistoryMax`, `FGameNotification`, `FNotificationLog` (`Push`, `Recent`, `All`, `Length`, `Clear`) | `ui.notifications.create { historyMax? }` and the `history*` ops of `ui.notifications.apply`; the clock is the last `at` an op gave (ms), so the binding passes its own clock on each push; `ui.notifications.contract {}` → `{ kinds, kindColor, defaultLifetimeSeconds, historyMax }` |
  | `kNotificationCategories` | no row: core declares the categories as a type, not a value; its corpus pins every one carried as given (`ui_hud_corpus` measures it), and the log carries any string |
  | `FNotificationLog::Revision` | no row: the binding repaints when an `apply` changed the log (its results say so) |
  | the toast queue (`Portable/InsimulNotifications`, `FInsimulNotifications`) | `ui.notifications.create`/`.apply`'s `push`, `tick`, `dismiss`, `clear` (rows since C0) |
  | `VillageCompassView`, `VillageMinimapPlaced`, the engine's level-orientation constant, `CompassStripText`, `CompassMarkerRowText`, `CompassMarkerRowCell`, `FMinimapPin`, `FMinimapPaint`, `VillageMinimapPaintPlan`, `MinimapPaintVisibleArea`, `FVillageHudShows`, `VillageHudShows` | no row: the engine's own binding and drawing (its frame, its strip text, its paint plan, which HUD pieces its genre shows). They call the rows above in place of the copy; the `mirrored` they pass is the engine's statement about its own level, which the rows hand to core unchanged |

  Re-vendor `conformance/ui/{notifications,compass,minimap}-cases.json` from core at this
  library's pin and drive each case as `tests/ui_hud_corpus.cpp` does (core's runner
  `ui/hud-corpus.ts` through the rows; numbers within the file's `tolerance`).
- **The quest lifecycle, P3 (Unreal's `P9h.unreal.retire-lifecycle-copy`, after
  PL.native-quest-lifecycle-rows; U143(2), U128).** Core's quest lifecycle host contract is rows
  (`README.md`, "The quest lifecycle rows"): `quest.lifecycle.create` opens one quest set for one
  player, `quest.lifecycle.apply` takes core's steps (offer, accept and the thirteen reported events
  talk_to, reach, pick_up, deliver, read, find_clue, find_text, read_sign, use_word, pronounce,
  identify, answer_listening, use_grammar, each with an optional `atMs`) and answers each step's
  fact deltas, completions and openings with the state after the batch; `quest.lifecycle.facts` and
  `quest.lifecycle.quests` read the session. Every refusal core states is a VALUE. The retirement
  row binds them in place of the interim copy on unreal main (`ffe479fd`, read only):
  `Portable/InsimulQuestLifecycle.{h,cpp}` (350 + 1887 lines, with the mapping tables
  `Portable/InsimulQuestTables.generated.inl`, 330) and the lifecycle half of its corpus runner
  `Tests/test_quest_lifecycle.cpp` (719 lines).

  | Unreal's interim copy (`insimul::quests`, `InsimulQuestLifecycle.h`) | Row |
  |---|---|
  | `kLifecycleStatuses`, `kLifecycleOps`, `kLifecycleRefusals`, `kLifecyclePredicates`, `kCompletionCriteriaTypes`, `kDefaultQuestPlayer`, `QuestHostEventDispatch` | `quest.lifecycle.contract {}` → `{ statuses, ops, hostEventDispatch, refusalCodes, defaultPlayer, predicates, criteriaTypes }` |
  | `FQuestLifecycle::Create`, `FQuestRefusal` | `quest.lifecycle.create { quests, player? }` → `{ ok: true, session, state, facts }` or core's refusal VALUE `{ ok: false, refusal: { code, field } }` (no session) |
  | `FQuestLifecycle::Step` and the typed steps (`Offer`, `Accept`, `TalkTo`, `Reach`, `PickUp`, `Deliver`, `Read`, `FindClue`, `FindText`, `ReadSign`, `UseWord`, `Pronounce`, `Identify`, `AnswerListening`, `UseGrammar`), `FQuestStepResult`, `FQuestDelta` | `quest.lifecycle.apply { session, ops: [step] }` → `{ results, state }`: each op is core's step (`{ op, … , atMs? }`) exactly as sent, each result core's `{ ok: true, deltas: [{ op, predicate, args }], completed, opened: [{ quest, status }] }` or `{ ok: false, refusal }`. `kQuestPickUpMaxCount` (`bad_count`) and `kQuestPronounceScoreMax` (`bad_score`) are core's checks inside the step |
  | `FQuestLifecycle::State`, `FQuestStateView`, `FObjectiveProgress` | the `state` that `create` and every `apply` answer: quest → `{ status, done, progress: [{ index, current, required }], offeredBy?, criteria?, completedAtMs? }` |
  | `FQuestLifecycle::Facts`, `FQuestFact` | `quest.lifecycle.facts { session }` → `{ facts: [{ predicate, args }] }` (also `create`'s `facts`) |
  | `FQuestLifecycle::QuestsJson` | `quest.lifecycle.quests { session }` → `{ quests }` (core's `quests()`: the records `quest.markers`, `quest.waypoints` and a learning history read) |
  | `FQuestLifecycle::StatusOf`, `ObjectiveLocked`, `Player` | no row of their own: a quest's status is in `state`; the player is the one the binding gave `create` (`defaultPlayer` when none); the lifecycle answers no lock (`quest.completion.*`'s view answers `locked` per objective for a binding that draws one) |
  | `FCompletionEngine`, `NormalizeObjectiveType`, `ProgressRuleOf`, `QuantityRuleFor`, `DifficultyPassThreshold`, `kPronunciationRetryThreshold`, `DiffFacts`, `FactKey`, the mapping tables (`InsimulQuestTables.generated.inl`) | no row: core's internals behind `step` (QuestCompletionEngine, the quest-action mapping, the pronunciation helpers, `diffFacts`); the bundle carries them, so the binding drops them with the copy |
  | `FQuestLifecycle::RestoreFromFacts` | no row (PL.native-quest-restore-and-marker-rows). Since b67a459, core states one (`restoreQuestLifecycle`, lifecycle.json's op `restore`, and `restoreQuestLifecycleFromSave`, village-state.json's op `questLoad`), and the engine keeps its own copy for the game's save path until a row answers it. A session re-opened with `create` over the records `quest.lifecycle.quests` answered keeps each quest's status, its objectives' completion, counters and ledgers and `completedAtMs` (checked against core at the pin); an open offer, a `conversation_turns` quest's turn count and the grant facts (`experience_granted`, `item_granted`) are not carried that way. |
  | `QuestMarkerTargets`, `FQuestMarkerTarget`, `FQuestMarkerTargets`, `kWaypointSources`, `kConversationObjectiveTypes`, `kGrammarConversationType` | no row here: core's `quests/quest-markers.ts` and its corpus `conformance/quests/markers.json` are not this library's yet; the marker half of the copy stays until a row binds them |
  | `InsimulQuestHost.h` (`ToPrologFact`, `FromPrologFact`, `PrologArgText`, `QuestFactProlog`, `LifecycleFactsOf`, `DescribeFact`, `DocumentQuestSteps`, `DescribeStep`) | no row: the engine's glue between the deltas and its own runtime KB, its save and its game log; it reads the rows' deltas and facts in place of the copy's |

  Re-vendor `conformance/quests/lifecycle.json` from core at this library's pin and drive each
  case as `tests/quests_lifecycle_corpus.cpp` does (core's runner `quests/quest-corpus.ts`, op
  `session`: `create` with the case's input but its steps, then one `apply` per step, the step as
  given; numbers within the file's `tolerance`). Name and count its `restore` cases apart (120 at
  6a2b0d1, 80 at b67a459). They neither pass nor fail here.
- **Layout (L.portable-binding, after L.native-layout).** The `layout.*` rows
  (`README.md`, "The layout rows") answer every op of core's layout corpora, the
  same ops `Tests/layout_corpus_ops.h` maps onto `Portable/`. The binding replaces
  `Portable/`'s layout rules (`InsimulVillageLayout`, `InsimulBuildingFit`, …) by
  calls to `layout.<op>` with corpus-shaped inputs, and `layout_conformance` runs
  the same corpus files through the library. Re-vendor the corpus from core at
  this library's pin, not from `Portable/`'s.
- **Packs (SP.composer-unreal, U62(1)).** Part 1 is this library's
  `packs.compose` row (`README.md`, "The packs.compose row"):
  `insimul_core_call(core, "packs.compose", { recipe, world, game, engine, catalog })`
  answers core's `Composition`. The library carries no catalog: part 2
  re-vendors core's `packs/` (`index.json`, `<id>/pack.json`) and
  `conformance/packs/` into Unreal from core at this library's pin, and the
  binding sends `catalog: { index, manifests }` built from those files. Part 3
  is the Unreal replay target (`test_core_rows_corpus.cpp`) running
  `composition.json`'s cases through the row by the rule `tests/packs_corpus.cpp`
  implements here: send each case's `input` with the catalog beside it; an
  `expected` case answers exactly that JSON, an `expectedError` case fails with
  `CompositionError: [<code>]` or `GenreResolutionError: [<code>]`. A manifest's `variants` may
  be one variant set or a LIST of them (core's PL.core-pack-controls: `controls` has
  `controlScheme` and `movementStyle`), so a binding reads an answer's `variants` as a map
  from axis to option and never assumes one axis; a game's choice stays one bare option id,
  which picks the axis that has it.
- **P9a (Unreal's P9a cell, after P9a.native).** Three rows (`README.md`, "The
  P9a rows"): `ui.genreHud { op, ...input }` (the genre HUD view-model: bind the
  HUD to its `view`), `ui.rulesPanel { op, ...input }` (the world rules panel: draw
  its `panel` and `card` answers) and `mechanics.run { ir, seed, steps }` (core's
  mechanic runtime assembly replayed: `{ plan, steps, events }`). Re-vendor
  `conformance/ui/{genre-hud-cases,rules-panel-cases}.json` and
  `conformance/modules/mechanic-runtime.json` from core at this library's pin, and
  have the replay target send each case the way `tests/p9a_corpus.cpp` does: `{
  "op": <case op>, ...<case input> }` to the two UI rows, the case's `input` to
  `mechanics.run`, each answer compared exactly with `expected` (key sets
  included; a domain refusal is the VALUE `{ ok: false, refusal }`, never an
  error). Two rows are stricter than core's runners, and a binding must know
  where: `ui.rulesPanel` refuses a `worldRules`, `baseRules` or `rules` that
  is not an array of objects (`rules` is required by `byCategory`, `byType` and
  `isActive`), a `card` `rule` that is not an object, and a `category`,
  `ruleType` or `ruleId` that is not a string, as an ERROR `[invalid-input]`, where core's `runRulesPanelOp` would read a
  non-array as no rules and `String()` a key. Send the JSON types core's
  `PanelRule` declares. `mechanics.run` passes `meta.enabledModules` to core
  unchecked, as `modules.activate` answers it (a non-array list or an empty one:
  the genre decides; `['none']`, core's `NO_MECHANIC_MODULES` from fc88be9: no
  mechanic module whatever the genre), and it refuses only an `ir`, `ir.meta` or `ir.routines` that is not an object, a
  missing `meta.genreConfig.id`, a seed or a step of the wrong JSON type
  (`[invalid-input]`), and a step op outside core's `MECHANIC_STEP_OPS`
  (`[unknown-op]`; imported from core's `game-engine/mechanic-runtime-corpus`
  since PL.native-catchup, no longer a hand copy). Core's corpus now carries the
  same list as its top-level `ops` key; a replay target reads or ignores it.
  `mechanics.run` is a replay, not a live runtime: the decision layers
  `InsimulMechanicSurface.h` marks `BridgeHasNoRow` still need per-system rows
  (P9b–P9j). The existing `genre.*`, `modules.*` and `packs.compose` rows answer
  the six genres P9a.core added and `meta.enabledModules` with no row change.
- **The genre HUD of a game's own settings (Unreal's
  `P9a.unreal.retire-genre-hud-copy`, after PL.native-genre-hud-config, U92(2)).**
  `ui.genreHud` takes the settings a game is built with, not only a registry id,
  so a binding keeps no copy of core's `genreHudConfigOf` (Unreal's
  `GenreHudConfigOf` in `Portable/InsimulGenreGate.cpp`, the interim copy U92(2)
  accepts). The input shapes:
  - `{ "op": "view_of", "genreConfig": <the World IR's meta.genreConfig, as
    stated>, "state"?: {…} }` → `{ ok, value: { layout, chrome, elements } }`:
    the projection and the view in one call. This replaces the copy plus the
    `view` call. `{ "op": "config_of", "genreConfig": … }` answers the projection
    alone (`{ ok, value: { layout?, showMinimap?, … } }`; an absent flag stays
    absent, a `uiLayout` the model does not draw is projected as it is).
  - `{ "op": "view_of" | "config_of", "recipe": <a recipe id core binds, or a
    recipe file's { id, genre }>, "world"?: <the World IR, or its { meta } > }`:
    core resolves the game's settings with `resolveGameGenre` (what
    `genre.resolveGame` answers as `config`) and projects those.
  - Exactly one of `genreConfig` / `recipe` (a JSON `null` counts as absent);
    `world` only beside a recipe. Refusals are VALUES `{ ok: false, refusal: {
    code, field } }`: `no_genre_source`, `two_genre_sources`,
    `not_a_genre_config` (a string id or a list), `world_without_recipe`,
    `unresolved_recipe` (plus `reason`: `unknown-recipe`, `invalid-recipe`,
    `unknown-recipe-genre`, `recipe-drift`, …) and, for `view_of`,
    `unknown_layout` at `genreConfig.uiLayout` (or
    `world.meta.genreConfig.uiLayout` when a recipe kept the world's settings).
  - A world with NO `meta.genreConfig` keeps today's fallback, `{ "op":
    "genre_view", "genre": <id> }` (or `config { genre }`), which still refuses
    an id the registry does not hold (`unknown_genre`). Note the two differ in
    one place: Unreal's copy builds a config with no `layout` key from a
    `genreConfig` that has no `uiLayout`, and its `view` call is then refused
    `unknown_layout` at `config.layout`; `view_of` refuses the same settings at
    `genreConfig.uiLayout`.
  The evidence is core's corpus at this pin (`config_of` 28 cases, `view_of` 15),
  driven by `genre_hud_corpus`; re-vendor `conformance/ui/genre-hud-cases.json`
  and replay those ops the way the other ops are replayed.
- **Save slots (Unreal's `P1.unreal.slots` interim port, after PL.native-catchup).**
  Two session rows (`README.md`, "The saves.slots session") wrap core's
  `SaveSlotsSession`: `saves.slots.create { config?, slots?, activeSlot? }` →
  `{ session, config, view }` and `saves.slots.apply { session, ops }` →
  `{ results, view }`, the ops being core's steps (`save { slot }`, `load { slot }`,
  `continue`, `delete { slot }`, `ask_delete { slot }`, `confirm_delete`,
  `cancel_delete`, `key { code }`, `tick { delta }`, `finished { ok, savedAt?,
  summary?, outcome? }`; the three delete-prompt steps and a result's `history`
  arrived with the ac229a7 pin, core's PL.slots-delete-states, as did core's
  PL.quick-slot: an unset `quickSlot` is now a dedicated quick slot at index
  `slotCount`). The session does no I/O: each result's
  `effect` (`write`, `read`, `remove`) is the I/O the binding does with its own
  save codec (`save.encode`/`save.decode`), answered with `finished`. With them
  `Portable/InsimulSaveSlots` (the session, the indicator, the config resolution,
  Continue and the rows) can go: the binding keeps only the I/O and the drawing
  of `view`. Re-vendor `conformance/saves/slots.json` from core at this library's
  pin and have `test_save_slots` drive it the way `tests/saves_slots_corpus.cpp`
  does: a `run` case as one create and one apply per step (`{ save: i }` → `{ op:
  "save", slot: i }`, likewise `load`/`delete`/`ask_delete`; `key` → `code`, `tick`
  → `delta`, `confirm_delete`/`cancel_delete` with no field, `finished`'s fields
  spread), `config` through create's `config`, `continue` through the view of a
  session created with `config: { slotCount, quickSlot: null }` (core's
  `continueSlot` reads exactly `slotCount` slots), `rows` through create's `view`
  (a `busy` rows case: one pending `save` of slot 0 first). The
  15 `indicator` cases (11 at fc88be9) are not a session's (they show a bare
  indicator); in a session the view's `indicator` is the binding's whole
  indicator. Numbers compare within the file's `tolerance`.
- **The bare save indicator (Unreal's `P1.unreal.indicator-row`, after
  PL.native-indicator-row; U132(1), U133(1)).** Four rows over core's
  `ui/save-indicator-model` (`README.md`, "The bare indicator") let a binding run
  those 15 cases, which `P1.unreal.retire-slots-copy` holds NOT-YET-BOUND: the
  binding keeps the indicator (core's plain-data `SaveIndicator`, `{ state, kind,
  detail, slot, ageSec }`) and passes it back. `saves.indicator.show { state,
  kind?, detail?, slot? }` → the indicator (`showSaveIndicator`; `state:
  "hidden"` is core's hidden indicator, the start); `saves.indicator.tick {
  indicator, dtSec }` → the indicator (`advanceSaveIndicator`; `dtSec` null is
  the non-finite tick); `saves.indicator.view { indicator }` → `{ visible, state,
  label, detail, kind, opacity }` (`saveIndicatorView`); `saves.indicator.apply {
  indicator?, ops: [{ op: "show", state, kind?, detail?, slot? } | { op: "tick",
  dtSec }] }` → `{ results: [view after each op], indicator, view }`. Drive an
  `indicator` case the way `tests/saves_slots_corpus.cpp` does: start from `show {
  state: "hidden", kind: null }`; a step `{ show: {…} }` is `show` with those
  fields as they stand, a step `{ tick: s }` is `tick { indicator, dtSec: s }`
  (null stays null); after each, `view` is the step's view, compared with
  `expected.views[i]` by the file's rule (numbers within `tolerance`, the rest
  exactly, key sets included). The same case as one `apply` must give the same
  views. The binding draws `label` (and `detail`, when not empty) at `opacity`
  while `visible`; it restates no state, label, "Slot N" numbering, hold or fade —
  core states them, the rows answer them.
- **Props and inventory (Unreal's `P6.unreal.retire-props-copy`, after
  PL.native-props-rows; U89(2)).** `Portable/InsimulProps.{h,cpp}` is an interim
  port of core's P6 logic; every entry point of it has a row (`README.md`, "The
  props and inventory rows"), so the retirement is a substitution, entry point by
  entry point:

  | `InsimulProps.h` entry point | Row (and what of its answer) |
  |---|---|
  | `kDefaultContainerCapacity`, `kDefaultCharsPerPage`, `kDefaultQuizXp`, `kDoorPromptRadiusM`, `kDoorStandoffM` | `props.contract` → `props-containers.defaultCapacity`, `props-documents.defaultCharsPerPage`, `props-documents.defaultQuizXp`, `props-doors.promptRadiusM`, `props-doors.standoffM` |
  | `ContractTables(Area)` | `props.contract` → `[Area]` (the same keys; `test_props_corpus`'s contract check holds the file's tables to it) |
  | `FInventoryModel::FromSaveState(Player)` | `inventory.create { player }` → `{ session, view }` |
  | `LoadFromSaveState(Player)` | `inventory.apply` op `load { player }` |
  | `ToSaveState()` | `view.save` |
  | `AddItem(Item)` | op `add { item }` → bool |
  | `RemoveItem(Id)`, `RemoveItem(Id, Quantity)` | op `remove { item, quantity? }` → bool |
  | `GetItem(Id)`, `HasItem(Id)` | op `get { item }` → the stored item, or null (has = non-null). A write through the pointer (the equip handler) is op `equip_flag { item, equipped }` |
  | `ItemCount()`, `Counts()` | `view.counts` (`total`, `shown`) |
  | `LiveItems()` | op `items` → `[{ id, name, item }]`, every stored item in insertion order |
  | `InventoryEntryId`, `InventoryItemName` (a held item's id and display name) | op `items`' `id` and `name`, or an item row's `id` and `name` |
  | `GetGold()`, `SetGold`, `AddGold`, `RemoveGold` | `view.gold`; ops `set_gold`, `add_gold`, `remove_gold { amount }` (→ bool) |
  | `Equipment()` | `view.equipment` (the equipped item's id per slot; `get` for the item) |
  | `SetFilter`, `CurrentFilter()` | op `filter { filter }`; `view.filter` |
  | `ToggleGroup`, `IsCollapsed` | op `toggle { group }`; a group row's `collapsed` |
  | `Rows()`, `RowItemIds()` | `view.rows` (an item row without its live `item`); the item rows' `id`s |
  | `FoldInventoryName`, `CompareInventoryNames`, `ItemFilterCategory`, `ItemGroupLabel` | no row of their own: they order, file and label `view.rows`, which the rows already answer (the game calls none of them directly at 29c37ab) |
  | `ContainerView(Container, Context)` | `props.containers.view { container, context }` → `view` |
  | `UnlockContainer` | `props.containers.unlock` → `{ result, container }` |
  | `ContainerMoveRefusal` (`""` = allowed) | `props.containers.move { container, move, context }` → `refusal` (null = allowed) |
  | `ContainersAtLocation` | `props.containers.at` → `ids` |
  | `ContainerRespawnDue` | `props.containers.respawn { container, now }` → `due` |
  | `PaginateText` | `props.documents.paginate { text, charsPerPage? }` → `pages` |
  | `DocumentOf` | `props.documents.document { document, options? }` |
  | `FDocumentReader(Doc, Open)`; `Document()` | `props.reader.create { document, options?, open? }` (it runs `documentOf` itself; a refusal opens no session) → `{ session, document, view }` |
  | `FDocumentReader::View()`, `Phase()` | `view`; `view.phase` |
  | `FDocumentReader::Step(Action)` | `props.reader.apply { session, ops: [action] }` → `results[0]` |
  | `DoorView` | `props.doors.door { building }` → `door` |
  | `DoorPrompt` | `props.doors.prompt { buildings, player }` → `prompt` |
  | `DoorStep(Buildings, Inside, PlayerItemIds, Action)` | `props.doors.step { buildings, inside?, playerItemIds?, action }` |
  | `FNoticeBoard(Input)`, `View()`, `Step(Action)` | `props.board.create { notices, fluency?, read?, answered?, questStatus? }`; `view`; `props.board.apply` |
  | `GenerateSettlementNotices(Id, Name, Npcs)` | `props.notices.generate { settlementId, settlementName, npcs }` → `articles` (full NoticeArticles) |
  | `PropsCorpusOps()`, `RunPropsOp(...)` | no row: the replay is the runner's. Re-vendor `conformance/props/{containers,documents,doors,notice-board}.json` and `conformance/ui/inventory-cases.json` from core at this library's pin and drive each case as `tests/props_corpus.cpp` does (its header lists the mapping per op: the stateless ops send `input` as the args; `read`, `board`, `inventory` are one create and one apply per step; a door `session` keeps `inside` host-side; `generate` projects the articles) |

  The sessions are `props.reader`, `props.board` and `inventory` (dispose each
  with `session.dispose`). Every row answers in exactly the JSON the corpora pin,
  so the `FJsonValue` code around the calls stays; what goes is the port's own
  rules.
- **Pick-up settle (Unreal's `P6.unreal.retire-pickup-settle`, after
  PL.native-pickup-settle; U91(2), U89(3)).** The interim settle in
  `Private/InsimulVillageProps.cpp` (unreal main a0ec591 lines 515–797; at
  `feat/p6-unreal` 29c37ab, VP:513–790, the lines core cites) is core's
  `src/props/pickup-placement.ts` now, through the `props.pickups.*` rows
  (`README.md`, "The pick-up settle rows"). What the block keeps is what is the
  engine's: walking the level for what stands (the actor and mesh walk, its
  `Ground` kinds and plant test, each mesh's bounds through its transform) and
  the navmesh. What goes is the rule:

  | In the settle block | Row (and what the binding sends or reads) |
  |---|---|
  | `FObstacle` statics (each mesh's footprint: `C`, `Half`, `Ax`, `ZMin`/`ZMax`; a plant over 250 cm as its trunk at the pivot) | `obstacles: [{ kind: prop \| building \| plant, at, half, axis, pivot?, yMin, yMax }]` — the box as measured, ÷ 100; core decides ground pieces, ground cover, trees by their trunk and the height band itself (`props-pickup-placement.constants`), so state a plant's full footprint and pivot, not the trunk |
  | `Movers`: villagers (40 cm, 150 cm off), doors (60 cm, 200 cm off), containers (50 cm) | `obstacles: [{ kind: villager \| door \| container, at }]` (the radius is core's unless stated) |
  | `FRoadSeg` from the world's `roads` (`width` or 3 m) | `roads: [{ waypoints, width? }]` as the world states them (core joins the waypoints and breaks a road at one that is not a point) |
  | `Near(At, 2100)` (the cull) | nothing: core reads every obstacle stated (deviation `no-culling`); a binding may still send only those within 21 m (`constants.cullRadiusM`) of the spot |
  | `Clearance(At, …)` | `props.pickups.clearance` → `{ ok, clearanceM, nearest: { kind, index } }` (read `ok` first; `nearest.index` is into the list sent) |
  | `OnNav(At)` (navmesh within 30 cm) | `walkable` areas — no callback crosses the C ABI. Either send the navmesh as areas, or settle with `walkable` absent and keep `OnNav` as the binding's own check of the answer (deviation `walkable-areas`) |
  | the ring search (`Radius` 50 → 2000 cm, 8–64 steps), `Was`/`Found`/`bClear`, `Shift > 1.0` | `props.pickups.sequence { pickups: [{ spot, groundY }], … }` in `S.PickUps` order → `placements[i]`: `ok` and `at`, `moved`, `shiftM`, `ring`; `{ ok: false, code: no-clear-spot, clearest }` is Unreal's "NO clear spot within 20 m, the clearest taken" — draw it at `clearest.at` (deviation `refuse-when-nothing-clear`) |
  | `P.Approach` (16 headings, probes 60/150/250/350 cm) | `approach.heading` (core's `(x, z)`, so Unreal `(X, Y)`), `headingDeg`, `roomM` |
  | the `UE_LOG` lines | the same facts from the answer: `authored.clearanceM` and `.nearest` (`Was`, `WasNear`), `clearanceM`, `nearest` |

  **Frames** (`props.contract` → `props-pickup-placement.frames.unreal`): every
  point is Unreal's `(X, Y)` ÷ 100 as core's `(x, z)` and its `Z` ÷ 100 as `y`
  (`groundY`, `yMin`, `yMax`); a static's forward `Ax` goes as `axis` UNMIRRORED
  (`axis: { x: Ax.X, z: Ax.Y }`, `half: { x: Half.X / 100, z: Half.Y / 100 }`:
  `half.x` is along `axis`, `half.z` across), and the answers come back in the
  same frame. Core's ring and heading angles turn from +x toward +z, which is +X
  toward +Y in Unreal, the same order the block walks. The rows compute in double
  precision, as the corpus's `numerics` asks (several cases decide exactly on a
  boundary). Re-vendor `conformance/props/pickup-placement.json` from core at this
  library's pin and drive each case as `tests/props_corpus.cpp` does (`input` as
  the args of `props.pickups.<op>`, the answer compared whole within the file's
  `tolerance`, the contract's tables held to `props.contract`, the constants on
  their `value`).
- **Title menu, tutorial and onboarding (Unreal's `P8.unreal.retire-title-copy`,
  after PL.native-title-rows; U92(1)).** `Portable/InsimulTitleFlow.{h,cpp}` and
  `Portable/InsimulTutorialQuest.{h,cpp}` (unreal `feat/p8-unreal` 981b59b, read
  only) are an interim port of core's P8 logic; every entry point of them has a
  row (`README.md`, "The title, tutorial and onboarding rows"), so the retirement
  is a substitution, entry point by entry point:

  | `InsimulTitleFlow.h` / `InsimulTutorialQuest.h` entry point | Row (and what of its answer) |
  |---|---|
  | `TitleEntries()`, `TitleEntryLabel`, `kDefaultGameTitle`, `kNothingToContinue`, `kNoSaves` | `ui.titleFlow.contract` → `ui-title-flow.entries`, `.labels`, `.defaultTitle`, `.messages` |
  | `TitleRefusals()`, `TitleActions()` | no row: core states them only in its corpus (`contract.refusals`, `contract.actions`); a choice's `refusal` and the one key of its `action` are the names |
  | `FTitleInput` with `FromSession(View, In)` | `ui.titleFlow.create { menu, savesSession }` — link the game's `saves.slots` session (the menu then reads its rows, Continue target, pending operation and delete prompt live); or `menu.session` = the session's view as JSON |
  | `FTitleInput` with `FromSlots(Slots, SavesConfig, In)` | `ui.titleFlow.create { menu: { slots, saves } }` (`SlotLoadResult[]` and the saves pack's parameters) |
  | `FTitleInput.Title`, `bBusy`, `bQuit`, `bSettings`, `bOnboarding` | `menu.title`, `.busy`, `.quit`, `.settings`, `.onboarding` (core reads them; `ui.titleFlow.apply` op `set { menu }` changes them) |
  | `TitleMenu(In)`; `FTitleMenuView::Entry(Id)` | the `view` of `create` / `apply` → `{ title, entries, focus, busy, continueSlot, continueRow, newGameSlot, onboarding }`; the entry is `view.entries[i]` with that `id` (`ContinueRowPos` → `view.continueRow` itself) |
  | `ChooseTitleEntry(In, Entry)`, `ChoiceJson` | `ui.titleFlow.apply` op `choose { entry }` → `{ ok, refusal?, action }` (`action` is `{ continue: { slot } }`, `{ newGame: { slot, onboarding } }`, `{ openLoad: true }`, `{ openSettings: true }` or `{ quit: true }`) |
  | `EntryViewJson`, `JsTrim` | no row: the view is JSON already, and core trims the title |
  | `TutorialObjectives()`, `TutorialAssessmentObjective()`, `OnboardingFlows()` | `ui.tutorial.contract` → `quests-tutorial.objectives`, `.assessmentObjective`, `.flows` |
  | `OnboardingEvents()` | no row: the three names (`onboarding_step_started`, `onboarding_step_completed`, `onboarding_completed`) are each event's `type` |
  | `KeyLabel`, `ControlKeysText` | no row of their own: they write a lesson's `controlHint` and `description`, which `ui.tutorial.objectives` answers built against the game's bindings |
  | `BuildTutorialObjectives(bIncludeAssessment, Bindings)` | `ui.tutorial.objectives { includeAssessment, bindings }` → `objectives` (the bindings as core's `ControlBinding[]`, or as `unbind` / `rebind` / `bind` changes to `CONTROL_BINDINGS`) |
  | `FEventBus`, `FGameEvent` | the session's own bus: the host sends a game event as op `event { type, … }` and reads what the quest raised in each op's `events`; it raises those on its own bus |
  | `FTutorialQuest(Bus, Config)` (`FTutorialConfig`: `WorldName`, `TargetLanguage`, `bIncludeAssessment`, `QuestId`, `bSkippable`, `CompletedObjectiveIds`, `Bindings`, `Now`) | `ui.tutorial.create { config: { worldName, targetLanguage, includeAssessment, questId?, skippable?, completedObjectiveIds?, bindings? }, now? }` → `{ session, title, description, objectives, events, view }`; `Now` is the session clock (`now` and op `tick { ms }`, or the wall clock) |
  | `FTutorialQuest::State()`, `CurrentObjective()`, `Progress(…)` | `view` → `questId`, `current`, `currentObjectiveIndex`, `completed`, `skipped`, `progress { completed, total, percentage }`, `isComplete`, `endedBySkip`, `canSkip`, `startedAt`, `completedAt`; the current objective in full from `create`'s `objectives` by `current` |
  | `Start()`, `CompleteCurrentObjective()`, `CompleteObjectiveById(Id)`, `HandleEvent(E)`, `Skip()`, `SkipNonAssessmentObjectives()`, `Dispose()` | `ui.tutorial.apply` ops `start`, `complete`, `completeById { id }`, `event { type }`, `skip`, `skipNonAssessment`, `dispose` → each `{ result, events }` |
  | `FTutorialListener` (`OnStepStarted`, `OnStepCompleted`, `OnStepSkipped`, `OnCompleted`) | each op's `events` (the same facts as the bus events); for the callbacks themselves, run the flow through `ui.onboarding.*` |
  | `MarkIntroShown()`, `IsoOfMs` | no row: the game calls neither through the title flow at 981b59b (the intro is the host's), and the dates come back as ISO strings |
  | `FOnboardingDefinition::FromJson`, `OnboardingObjectives(Definition)` | `ui.onboarding.create { definition }` (core reads the JSON as it stands; the objectives it runs are `state`'s) |
  | `FOnboardingManager(Definition, Options)` (`FOnboardingOptions`: `Bus`, `Now`, `WorldName`, `TargetLanguage`, `bSkippable`, `Bindings`, `CompletedStepIds`, `QuestId`) | `ui.onboarding.create { definition, options: { worldName?, targetLanguage?, skippable?, completedStepIds?, questId?, bindings? }, now? }` → `{ session, totalSteps, view }`. `Bus`: the manager runs on its own bus — forward the game's events with op `event`, raise each op's `events` on the game's bus |
  | `TotalSteps()`, `CurrentStep()`, `IsComplete()`, `Quest()->State()` | `totalSteps` beside every answer; op `inspect` → `{ totalSteps, step }`; `view.isComplete`; op `state` → the quest's whole state (objectives with `completed` / `skipped`, `skipped` when a skip ended it), null before `start` |
  | `Start(Callbacks)`, `CompleteCurrentStep()`, `Skip()`, `Bus().Emit(E)`, `Dispose()` | `ui.onboarding.apply` ops `start`, `complete`, `skip`, `event { type }` → each `{ result, calls, events }` (`calls`: `started`, `completed`, `skipped`, `done` in the order the callbacks came); `session.dispose` |

  The sessions are `ui.titleFlow`, `ui.tutorial` and `ui.onboarding` (dispose each
  with `session.dispose`; a title session linked to a `saves.slots` session needs
  that session open, and errors naming it otherwise). Re-vendor
  `conformance/ui/title-flow.json` and `conformance/quests/tutorial.json` from core
  at this library's pin and drive each case as `tests/title_corpus.cpp` does (its
  header lists the mapping per op; the sessions open with `now` = the file's
  `contract.t0`).
- **The tutorial's save block (Unreal's `P8.unreal.tutorial-save`, after
  PL.native-tutorial-save; U99(1), U97(4)).** Core's save carries the tutorial's
  progress as the registered extension `currentState.extensions.tutorial`
  (`{ completed, skipped, current, endedBySkip }`), and the rows carry it both ways,
  so the game decides nothing about it. Read only, at unreal origin/main b577c11:
  `Portable/InsimulTitleRows.cpp:227` `OnboardingArgs` opens the flow with no
  progress; `FOnboardingSession::Apply` (`:339`) sends each op with `state` and
  `inspect`; `Portable/InsimulVillageSave.cpp:36` `RegisteredExtensions()` has no
  `tutorial`, and the block table ends at `unreadable_progression` (`:1946`, `:1964`).

  | The game's need | Row (and what of its answer) |
  |---|---|
  | Load: is the stored block readable? | `ui.tutorial.readProgress { stored }` with the save's `currentState.extensions.tutorial` (absent stays absent) → `{ ok: true, progress }` (null: start fresh) or `{ ok: false, keys }`, which core's load refuses as `unreadable_tutorial` |
  | Load: restore the flow | `ui.onboarding.create { options: { …, progress: <the stored block> } }` (or `ui.tutorial.create`'s `config.progress`); an unreadable block is `[invalid-input]`. `start` then announces the restored lesson; a lesson the game now teaches before the saved `current` is the one current (U99(2)) |
  | Save: what to write | op `save` on `ui.onboarding.apply` / `ui.tutorial.apply` → `saveProgress()`, written as `currentState.extensions.tutorial`; before `start` it is the block the session was given (null when none, so the save keeps the stored block) |
  | New Game | create with no `progress` |
  | The block's key and members | `ui.tutorial.contract` → `saves-tutorial-progress.extensionKey`, `.blockMembers` |

  Unreal's own village save (`InsimulVillageSave`, an interim copy of core's save
  file) must also register `tutorial`, read and write the block, and refuse
  `unreadable_tutorial` after `unreadable_progression`, against core's
  `conformance/saves/village-state.json` (298 cases at 603063d; native has no
  village-state rows). `save.migrate` and `save.decode` already give a save
  without the key `extensions.tutorial: null`. Re-vendor
  `conformance/saves/tutorial-progress.json` and drive it as `tests/title_corpus.cpp`
  does (its header lists the mapping; sessions open with `now` = the file's
  `contract.clockStart`).
- **What E does by a prop (Unreal's P8 binding, after PL.native-interact-target;
  U94(3)).** Unreal's interim interact rule — the P8 prop rule in
  `Private/InsimulPlayerTitle.cpp` and the P6 target in
  `Private/InsimulPlayerCharacter.cpp` / `Private/InsimulVillageProps.cpp`
  (unreal `feat/p8-unreal-r4` 26080de and main 360c482, read only; core cites
  `feat/p8-unreal` 981b59b, the same lines) — is core's
  `src/props/interactables.ts` now (PL.examine-props, core 2158b08), through the
  `props.interactables.*` rows (`README.md`, "The interact rows"). What stays the
  engine's: finding the villager it would talk to (sight, facing), the reachable
  containers, the props panel that is open, the E press inside an interior or in
  a conversation, and raising the answered events on its bus. What goes is the
  rule:

  | Interim Unreal code | Row (and what the binding sends or reads) |
  |---|---|
  | `IsSign`, `IsOfferedProp` (`InsimulPlayerTitle.cpp` 88–89) | `props.interactables.meaning { prop, board }` → `action` (`read_sign`, `examine`, `open_board`, or null with `reason`): whole dotted segments (deviation `segments`), and a fence is not offered either (`fence`) |
  | `PropNoun` (73–86) | `props.interactables.noun { archetype }` → `noun` (underscores read as spaces: `noun`); `meaning` answers it too |
  | the board on the sign nearest the settlement centre (`InsimulVillageProps.cpp`, the P6 board) | `props.interactables.host { props, settlement }` → `host`, once per settlement; send `board: { host, name: <the settlement's name> }` with every other call. A sign that states another settlement is not this board's (`board-settlement`), and the host is never also read as a sign (`board-sign`) |
  | `PropToInteract(kPropRange 260 cm)`, `PropPrompt` (572–609) and `InteractWithNearest`'s choice between the talk villager and `PropsTargetNear(…, 220 cm)` (`InsimulPlayerCharacter.cpp` 427–479 at 26080de; the board 100 cm more) | `props.interactables.target { at, panel?, villager?, pickups?, containers?, buildings?, props, board }` → `target { action, kind, id, prompt, distance }` or null: ONE rule for both cells (`tiers`) — the nearest action (talk, pick-up, container, board, door) within its reach, only then the nearest sign or examined prop; a tie to the first listed (`prop-tie`); a door at its own distance, not 0 (`door-distance`). Draw `"E   " + prompt`; act on `action` with `id` |
  | `InteractWithProp` (611–641: the line, `sign_read` / `object_examined`) | `props.interactables.interact { prop, board }` → `{ ok, action, line, events }`: show `line`, raise each of `events`; `open_board` has no line (open `props.board.*`); a refusal is the value `not_offered`; no second full stop after a text that ends in one (`full-stop`) |
  | `kPropRange`, the 220 / 320 cm targets, `InteractRange` 350 cm | `props.contract` → `props-interactables.rangesM` (metres); a call may pass its own `ranges` |

  **Frames**: as for `props.pickups.*`, every point is Unreal's `(X, Y)` ÷ 100 as
  core's `(x, z)` (`y` is not read); `distance` comes back in metres on that
  plane. A stated prop is the World IR's `entities.props[]` entry as the world
  states it (`id`, `archetype`, `position`, `text`, `settlementId`). Re-vendor
  `conformance/props/interactables.json` from core at this library's pin and drive
  each case as `tests/props_corpus.cpp` does: the rows take one prop or one stand,
  so a `meanings` / `interact` case is one call per prop, a `target` case with
  `stands` one call per stand with the stand's fields over the case's, and the
  board is the case's `board`, else `{ host, name }` from `host` and its
  `settlement`. The P8 play test's `PickProp` must skip the board's sign (it
  opens the board).
- **Camera movement (Unreal's P7 binding, after PL.native-camera-movement;
  U95(5)).** Core's movement contract (PL.movement-contract 89dd9ed and
  PL.movement-followups 431c95b, values confirmed by U95(1)) answers the P7
  cell's round-2 m4, m5 and m6 through the `camera.movement.*` rows (`README.md`,
  "The camera movement rows"), so the cell binds them instead of a second interim
  copy of the rule. Read at unreal main `b3da381` (read only):

  | Unreal today | Row (and what the binding sends or reads) |
  |---|---|
  | `kRunOverWalk = 7.5f / 4.2f` (`Private/InsimulPlayerCamera.cpp:79`, applied at `:930`) | `camera.movement.contract` → `camera-movement.gait.runOverWalk` (2): the run is twice the walk, 804 → 900 cm/s on the 450 cm/s walk; `camera.movement.move { …, running: true }` answers the velocity |
  | the player's `UCharacterMovementComponent` defaults (walkable floor 44.765°, `MaxStepHeight` 45 cm); the villagers' `SetWalkableFloorAngle(50.f)` (`Private/InsimulAICharacter.cpp:271`) is theirs and stays | `…contract` → `ground` (`standMaxDeg` 15, `climbMaxDeg` 75, `stepUpM` 0.75): `SetWalkableFloorAngle(75)`, `MaxStepHeight` 75 cm, and a slide back while there is no move input on any floor steeper than 15° (`camera.movement.slopeAtRest`, every slope above 15° including the blocked ones); `camera.movement.slope` / `.step` answer an angle or a rise |
  | nothing hides what stands between the overhead lens and the player (m4: every `-side` run "hidden behind Denham's Smithy") | `camera.movement.occluders { mode, feet, view: { yawDeg, pitchDeg, distanceM }, solids, exclude: [player, partner] }` each frame → `hidden`: the ids not to draw this frame (draw each again once it is no longer listed); `rule` `pull-in` for the third-person arm (its sweep stays) and `none` for first person. The solids are `camera.movement.buildingSolid { building }` per `BuildingIR` (or the engine's own drawn bounds, as `{ id, at, halfWidthM, halfDepthM, rotation, heightM }`) |
  | the move input's mapping in the isometric and top-down views (m5) | `camera.movement.move { mode, move: { forward, right }, viewYawDeg, walkMps }` → `velocity` in the IR's frame: world frame for isometric/top-down (orbiting the lens never changes it), view frame for the others; a follow mode without a view yaw is `missing-view-yaw` |
  | what blocks the platformer's line in the side view (m4) | `camera.movement.sideView { mode, feet, radiusM: <capsule radius in m>, solids }` → `blockers` (a diagnostic: the engine's collision already blocks them) |

  **Frames**: Unreal's level mirrors the IR (`X = x`, `Y = z`), so a point is
  Unreal `(X, Y, Z)` ÷ 100 as core's `(x, z, y)` (`feet` and every solid's `at`),
  an Unreal yaw φ (from +X toward +Y) is the IR's ψ = 90° − φ, and a `velocity`
  comes back as core's `(x, y, z)` m/s → Unreal `(X, Y, Z)` = `(x, z, y)` × 100.
  The contract's `frame.mirroredLevel` keeps the player's right at the opening
  view, which Unreal already plays. Re-vendor `conformance/camera/movement.json`
  from core at this library's pin and drive each case as `tests/props_corpus.cpp`
  does: the case's `input` is the row's args, and every case is driven again with
  its `solids` and `exclude` reversed.
- **The place and the ground underfoot (Unreal's `P5.unreal.ground-from-ir`,
  after PL.native-ground-row; U97(3)).** Core states how a host reads, from the
  World IR, where its listener is and what is under the foot (PL.ground-from-ir
  91a180d, U94(5)), through the `audio.ground.*` rows (`README.md`, "The ground
  reading rows"), so the P5 cell binds them in place of its interim
  `Portable/InsimulAudioPlace` reading. Read at unreal main `b3da381` (read only):

  | Unreal today | Row (and what the binding sends or reads) |
  |---|---|
  | `audioplace::PlaceAt` (`Portable/InsimulAudioPlace.cpp:150`, called at `Private/InsimulAudioDirector.cpp:215`): the FIRST listed settlement whose circle holds the point | `audio.ground.placeAt { world, at }` → `reading`: the NEAREST centre, then the smaller id; `settlementId`/`settlementName` name it; null when `at` is not a finite point (keep the last place) |
  | `audioplace::GroundSurfaceAt` (`:129`, called at `InsimulAudioDirector.cpp:222`): the first listed shape within a tier | `audio.ground.groundSurfaceAt { world, at }` → `reading.surface` (hand it to core's footstep rule as `surface`), `tier`, `shapeId`: the nearest shape within a tier, then the smaller id |
  | a ground surface with no archetype reads `terrain.texture.sidewalk` whatever its kind (`:37`) | by its kind: plaza → `terrain.texture.sidewalk`, footpath or any other → `terrain.texture.path` (`audio.ground.contract` → `audio-ground.ground.kindDefaults` / `kindFallback`) |
  | a road's id is always `road.<fromId>.<toId>` (`:36`) | a road's stated `id`, else `road.<fromId>.<toId>` |
  | a road or open surface of width 0, or a shape with a non-finite point, is read | not read (the corpus pins each) |
  | — | `audio.ground.footstepAt { world, at, gait }` → `cue`: the reading handed to `footstepCue` in one call, for a host that wants the step itself |

  **What the binding sends**: `world` in the IR's own paths —
  `geography.settlements[]` (`id`, `name`, `position`, `radius`),
  `geography.groundSurfaces[]` (`id`, `kind`, `archetype`, `points`, `closed`,
  `width`) and `entities.roads[]` (`fromId`, `toId`, `id`, `waypoints`, `width`,
  `archetype`) — not the director's flattened `{ groundSurfaces, roads,
  settlements }` document, and `at` as IR metres `{ x, z }`: Unreal `(X, Y)` ÷ 100,
  less the director's measured level offset, as core's `(x, z)`. Nothing comes
  back to convert: a reading is names and ids. `indoor` stays the host's own (it
  knows when its listener is inside an interior). Re-vendor
  `conformance/audio/ground.json` from core at this library's pin and drive each
  case as `tests/props_corpus.cpp` does: the case's `input` is the row's args, and
  every case is driven again with the world's `settlements`, `groundSurfaces` and
  `roads` reversed.
- **The step clock (U122(1): P5's retire covers it, after PL.native-step-clock-row).**
  Core's `stepFootsteps` is the `audio.stepFootsteps` row (`README.md`, "The step
  clock row"), so the P5 retire binds it in place of Unreal's interim step clock.
  Read at unreal main `30521cf1` (read only); the copy is core's rule line for line
  (the same reset, carry and fold; `std::fmod` for `%` on positive operands), and
  its runner `Tests/test_audio_cues.cpp:344` replays the same `cues.json` cases:

  | Unreal today | Row (and what the binding sends or reads) |
  |---|---|
  | `insimul::audio::StepFootsteps(State, DtSec, Gait, Surface, OutStep)` (`Portable/InsimulAudioCues.cpp:552`, called at `Private/InsimulAudioDirector.cpp:517`), mutating `FFootstepState` in place | `audio.stepFootsteps { state, dtSec, gait, surface }` → `{ state, step }`: keep the answered `state` per body and send it back next tick; `step` null is no step |
  | `FFootstepState{}` (`ElapsedSec` 0, `bNextLeft`) | `audio.footsteps.contract` → `initialState` (`{ elapsedSec: 0, nextFoot: 'left' }`); `bNextLeft` is `nextFoot == 'left'` |
  | `FFootstepStep{ Cue, bLeft }` | `step`: the cue's `key`, `surface`, `gait`, `volume`, `intervalSec`, `source` and `foot` (`left`/`right`) |
  | `GaitFootsteps()`, `SurfaceFootsteps()`, `kDefaultFootstepSurface` | `audio.footsteps.contract` → `audio-cues.footsteps.gaits`, `.surfaces`, `.defaultSurface` (the row reads them itself; a binding needs them only to show them) |
  | a non-finite `DtSec` moves nothing (core's reading; the runner sends NaN for a missing one) | `[invalid-input]`: send a finite `dtSec` (Unreal's `DeltaTime` always is); zero and negative still move nothing |

  `FootstepCue` stays reachable through `audio.ground.footstepAt` (with a world and
  a position) or as this row's `step` less its `foot`. Re-vendor
  `conformance/audio/cues.json` from core at this library's pin and drive each
  `footstepRun` case one row call per step from `initialState`, and each `footstep`
  case as one call from `initialState` with a frame of the longest gait interval,
  as `tests/props_corpus.cpp` does.
- **Hillside grading, the pads (NX.H4 on core's ADR-0001; after
  PL.native-grading-plan-call).** Core's grading plan of a World IR's map lots is
  the `hillside.gradingPlan` row (`README.md`, "The hillside grading rows"), so the
  engine that grades map lots binds it instead of porting
  `src/editor/scene/hillside-grading.ts`. Read at unreal main `a3d5ad71` (read
  only): Unreal mirrors `conformance/hillside/pads.json` but has no runner for it
  and no port; its `GradeLots` (`Portable/InsimulGroundPlan.cpp:308`) is the
  default pad (ADR §2), which the plan's default pads grade by core's own
  `gradedHeight` (the corpus case `default-parity-with-gradedheight`). The
  binding, as ADR-0001 §§1–3 and core's `docs/editor-core-adoption.md` §2.6c state it:

  | Unreal today | Row (and what the binding sends or reads) |
  |---|---|
  | `GradeLots(Nodes)` over every lot (map lots included) | `hillside.gradingPlan { world, engine: 'unreal' }` for the world's map lots (`pad.map.<sourceFeatureId>`); `GradeLots` keeps the non-map lots only, never a lot the plan grades |
  | one pad set, resampled once (`GradedHeight(Pads, Raw, X, Z)`) | send the grid's points with `otherPads` = `GradeLots`' `FTerrainPad`s (`LotId`→`lotId`, `Cx`/`Cz`→`cx`/`cz`, `HalfAcross`/`HalfAway`, `AwayX`/`AwayZ`, `HeightM`→`height`, metres in core's frame) → each point's `graded` (core's point function, the plan's pads and the others in one set) and `raw`; `padSet` must be null (else a map lot is also a `GradeLots` pad, ADR §3) |
  | no retaining walls | `plan.walls[]`: each `wall.<padId>.<line>.<n>` a run of vertices `{ x, z, top, base }` (core's frame, 1 mm quantum); spawn a wall from `base` to `top` along them (`closed` runs close on themselves) |
  | nothing reported | `plan.report.lines` (`N grading patches not applied`, none when N is 0) until the walls are spawned; `plan.findings` are what the plan could not do within the limits, one line each, never silent |

  Heights are metres in core's relative frame (an IR point `p` is the frame point
  `p + terrainSize / 2`; a height is `n × verticalScale.value`), so the binding adds
  nothing to them and converts only its own axes and units. The plan states no
  building Y: a building seats on the graded ground by BYOA B7's rule, as today.
  `plan.dividers` (present only when neighbours were divided) is what the point
  function reads; a binding that asks for points never needs it. Each call computes
  the plan afresh, so ask once per import with every point of the grid, not once per
  point. **Pads only:** core's stairs (ADR §6, the corpus's cases 5–8) and the tiled
  raster sidecar (§7, the server owner's) are not in this row. Re-vendor
  `conformance/hillside/pads.json` from core at this library's pin and replay it as
  `tests/hillside_corpus.cpp` does: each case one call per engine it names, its
  points and `otherPads` sent as they are, projected as core's runner projects
  (`cx`, `cz`, `halfAcross`, `halfAway`, `height`, `raw` and `graded` on the 1 mm
  quantum, `awayX`, `awayZ` and `carryM` rounded to 1e-6), compared within the file's
  tolerance, and every control refused.
- **Survival: needs, the HUD bars and stamina (Unreal's
  `P9c.unreal.retire-survival-copy`, after PL.native-survival-rows; U106(1)).**
  Core's P9c logic is the `survival.*` rows (`README.md`, "The survival rows"), so
  the retirement row binds them in place of the interim copy
  `Portable/InsimulSurvival.{h,cpp}` (1,685 lines, accepted under U36 by U106(1)).
  Read at the P9c cell's branch `71dd7b4` (read only; not yet on unreal main):

  | Unreal's interim copy (`insimul::survival`) | Row |
  |---|---|
  | `SurvivalTuningFromIr(Ir, Overrides)` | `survival.needs.tuning { survival, params }` (every needs row reads the same two fields itself: send them, never a tuning) |
  | `InitialSurvival`, `AdvanceSurvival` | `survival.needs.initial { …, at }`, `survival.needs.advance { …, state, at }` |
  | `RestoreNeed`, `PerformSurvivalAction`, `ConsumeForNeeds`, `SetEnvironmentTemperature`, `ApplyNeedModifier`, `RemoveNeedModifier`, `SetSurvivalEnabled` | `survival.needs.restore`, `.action`, `.consume`, `.setTemperature`, `.modifier`, `.removeModifier`, `.enable`, each over the `state` the last answer carried |
  | — (core's `useItemForNeeds`, PL.core-survival-rules; not in the copy) | `survival.needs.useItem { …, state, item: { type, quantity, effects }, at }` → `consumed`, `remaining` (take ONE from the stack; 0 drops the entry) |
  | `SurvivalSaveBlock`, `ReadSurvivalBlock` + `SurvivalFromSave` | `survival.needs.save { state, at }`, `survival.needs.load { block, survival, params, at }` (an unreadable block is the value `unreadable_survival`) |
  | `ReduceSurvivalHud`, `StaminaHudEvents`, `SurvivalHudView` | `survival.hud.initial`, `survival.hud.reduce { hud, events }` (send every needs answer's `events`), `survival.hud.stamina { hud, stamina, staminaConfig, at }`, `survival.hud.view { …, state, hud, now, visible, stamina, staminaConfig }` |
  | — (what runs, from the composer's activation: core's `survivalSystemsRunning`, PL.core-survival-rules) | `survival.hud.systems { request, catalog }`, beside `packs.compose` |
  | `StaminaTuningFromConfig`, `StaminaStateOf`, `SpendStamina`, `RegenerateStamina` | `survival.stamina.tuning`, `.state`, `.spend`, `.regen` (`staminaConfig` on each) |
  | `FStaminaPool` (`SetCost`, `LoadCosts`, `Register`, `CanAfford`, `Spend`, `Rest`, `DrainHostCalls`, `Serialize`, `Restore`) | the session `survival.stamina.pool.create { staminaConfig, costs, actions, actors, survivalActorId, start, state }` / `.apply` ops `cost`, `afford`, `spend`, `rest`, `play { actor, at }` (the rest clock, core's `staminaRestClock`, kept in the session), `band`, `save`; each op answers its `energy/3` delta (`facts`) and the `ISurvivalSystem` calls (`host`), the copy's `DrainHostCalls` |
  | — (the rest clock, core's `staminaRestClock`, PL.core-survival-rules) outside a pool | `survival.stamina.clock { lastTickAt, now, tickMs? }` |

  **What changes for the binding**: the state lives in the game as the JSON the
  rows answer (the copy's `StateToJson`/`StateFromJson` become the row's args and
  answer), the pool in one session per playthrough (dispose it on unload). Times
  are the play clock in ms, as the copy's. Nothing is converted. Re-vendor
  `conformance/survival/{needs,hud,stamina}.json` from core at this library's pin
  and drive each case as `tests/survival_corpus.cpp` does (its header lists the
  mapping step by step). The copy's corpus is core's at its own re-vendor (70
  cases); at this pin the files hold 89, among them the `use_item`, `action`,
  `systems`, `clock` and `play` cases the copy has no function for.
- **Traversal: the planner, vehicles, fast travel and ground seating (Unreal's
  `P9e.unreal.retire-traversal-copy`, after BOTH slices of PL.native-traversal-rows;
  U106(1), U107).** Core's P9e kernels are the `traversal.*` rows of slice 1
  (`README.md`, "The traversal kernel rows") and its stateful layers those of slice 2
  ("The traversal layers"). The retirement row binds both in place of the interim copy
  `Portable/InsimulTraversal.{h,cpp}` (3,238 lines: 725 + 2,513, accepted under U36
  by U106(1)). Read at the P9e cell's branch `a68b6d0` (read only; not yet on unreal
  main). **Slice 1 (this library, now):**

  | Unreal's interim copy (`insimul::traversal`) | Row |
  |---|---|
  | `TraversalTuningFromIR(Ir)` (and `DefaultTraversalTuning`) | `traversal.affordances.tuning { traversal }` (the World IR's `traversal` block; absent: core's defaults) |
  | `LinksFromJson(Ir->Find("links"))` | `traversal.affordances.links { traversal }` (core's `traversalLinksFromIR`) |
  | `ResolveAffordances` (with `TraversalLinkId`, `EdgeRequirements`, `TraversalCost`, `TraversalAction`, `EdgeKey` inside it) | `traversal.affordances.resolve { actor, from, links, modes, blocked, geometry, stamina, tuning }` — each affordance carries its `id`, `cost`, `action` and `requires` |
  | `BestAffordance` | `traversal.affordances.best { affordances, to }` |
  | `FindRoute` | `traversal.affordances.route { …, to, maxSteps }` |
  | `TraversalGraphFacts` (with `TraversalLinkFact`) | `traversal.affordances.graphFacts { links, tuning }` |
  | `VehiclesFromIR(Ir->Find("vehicles"))` | `traversal.vehicles.fromIR { vehicles }` |
  | `ResolveVehicleVerb`, `ApplyVehicleVerb` | `traversal.vehicles.resolve { vehicle, state, actor, at, verb }`, `traversal.vehicles.apply { state, actor, verb, resolution }` (null `next` for a refused verb) |
  | `VehicleActionsOf`, `VehicleSeats`, `IsAnothersVehicle` | `traversal.vehicles.actions`, `.seats { vehicle }`, `.anothers { state, actor }` |
  | `VehicleModeFact`, `VehicleStateFacts`, `VehicleStateDelta` | `traversal.vehicles.modeFact { vehicle }`, `.stateFacts { state }`, `.stateDelta { before, after }` |
  | `FastTravelTuningFromIR(Ir->Find("fastTravel"))` | `traversal.fastTravel.tuning { fastTravel }` |
  | `FastTravelCeiling`, `FastTravelHours` | `traversal.fastTravel.ceiling { tuning }`, `.hours { routeCost, tuning }` |
  | `PlanFastTravel` (with `FastTravelSteps`, `FastTravelDraw`, `SeedString`, and `DerivedValue`/`RoundDeterministic` inside them) | `traversal.fastTravel.plan { seed, actor, from, to, journey, route, tuning }` over a route the route row answered — each step carries its `draw` |
  | `DiscoveryDelta` (with `LocationDiscoveredFact`), and `ArrivalDelta` as a journey's arrival (core's `fastTravelArrivalDelta`) | `traversal.fastTravel.discovery { location, known }`, `.arrival { actor, from, to }` |
  | `GroundSeatTuning(Params)` | `traversal.groundSeating.tuning { params }` (every ground-seat row reads `params` itself) |
  | `FootprintPoints`, `DrawnGround` | `traversal.groundSeating.footprint { xMm, zMm }`, `.ground { probes, fromMm }` |
  | `SeatTarget`, `StandSeat`, `MovedSideways` | `traversal.groundSeating.target { meshMm, probes }`, `.stand { bodyMm, probes }`, `.moved { from, to }` |
  | `FSeatState()`, `RetargetSeat`, `SeatOffsetAt`, `Unseat` | `traversal.groundSeating.initial`, `.retarget { state, wantMm, at }`, `.offsetAt { state, at }`, `.unseat` (stateless: the binding's `FSeatBook` keeps each body's `state` as the JSON the rows answer) |
  | `FSeatBook::Carry` over every carried body of a frame (a `.retarget` and an `.offsetAt` per body) | `traversal.groundSeating.frame { bodies: [{ state, wantMm?, at }], params }` → `{ bodies: [{ state, offsetMm }] }` in input order, ONE call a frame (PL.native-ground-seat-batch, U115): exactly those rows composed; a body not looked up this frame sends no `wantMm` (`.offsetAt` only), a body that stops being carried sends `unseat: true`, a new body no `state`. The binding keeps each body's `state` as the frame answered it; `.target` stays per looked-up body. Replay `tests/cases/bridge-ground-seat-frame.json` (core's settle cases as frames) |
  | `JNull` … `JPush`, `CompareIds`, `JsRound`, `PrologAtom` | none: JSON building and core's own id order, atom quoting and rounding run inside the rows |

  **Slice 2 (this library, now):** the copy's three classes are ONE session, as core
  wires them (doc §1): `traversal.session.create { links, tuning, vehicles, fastTravel,
  seed, stamina, probe, locomotion, personal }` stands for the copy's constructors
  and their wiring, and every method below is an op of `traversal.session.apply {
  session, ops }`, whose answer carries what the hosts recorded while it ran
  (`events`, `orders`, `clock`).

  | Unreal's interim copy (`insimul::traversal`) | Row |
  |---|---|
  | `FTraversalPlanner(Links, Tuning)`, `FVehicleRegistry(Vehicles, Planner, Bus)`, `FFastTravelDirector(Planner, Tuning, Seed)`, `SetEventBus`, `LoadLinks`, `LoadVehicles` | `traversal.session.create` (`links`/`tuning` as the slice 1 readers answer them; `vehicles` and `fastTravel` the IR's blocks, read by core in the row); `session.dispose` on unload |
  | `FTraversalPlanner::Register`, `SetModes`, `LendModeTo`, `ReturnModeFrom`, `Arrive`, `Block`, `Unblock` (with the planner's deltas `MovementModeFact`, `TraversalBlockedFact`, `AtLocationFact`, `MovementModeDelta`, `ArrivalDelta`, `Merge` inside them) | ops `register`, `setModes`, `lendMode`, `returnMode`, `arrive`, `block`, `unblock` → `{ delta }` |
  | `IsBlocked`, `LocationOf`, `ModesOf`, `LentOf` | ops `isBlocked` → `{ blocked }`, `locationOf` → `{ location }` (null: never registered), `modesOf`, `lentOf` |
  | `Affordances`, `Route`, `CanTraverse`, `Traverse(Id, To, Urgency, Stance)` (with `AskProbe`) | ops `affordances`, `route` (null: none), `canTraverse` → `{ decision }`, `traverse { actor, to, intent: { urgency, stance } }` → `{ report }` |
  | `FVehicleRegistry::Perform` (board, drive, disembark), `CanDo`, and `Follow` on `traversal_completed` | ops `board`, `drive`, `disembark` → `{ report }`, `canDo { verb }` → `{ decision }`; the follow is core's, inside the session (each op settles it) |
  | `VehicleOf`, `DrivenBy`, `StateOf`, `Roster`, `GetVehicles` (with `InitialVehicleState`, `VehicleStateFromJson`) | ops `vehicleOf`, `drivenBy` → `{ vehicle }` (null: none), `stateOf` → `{ state }`, `roster` → `{ vehicles }`; the authored roster is `traversal.vehicles.fromIR` (slice 1) |
  | `FFastTravelDirector::Discover`, `Discoveries`, `Destinations`, `CanFastTravel`, `FastTravel`, `Ceiling` | ops `discover` → `{ delta }`, `discoveries`, `destinations`, `canFastTravel` → `{ decision }`, `fastTravel` → `{ report }`; the ceiling is `traversal.fastTravel.ceiling` over the tuning (slice 1) |
  | `FStaminaPool` (`Register`, `Get`, `Spend` as the planner charges a link) | `stamina { actors }` at create (the planner spends core's `StaminaPool`); op `meter { actor }` → `{ meter }` |
  | `FTraversalBus` (`On`, `OnAny`, `Emit`) | none: core's `GameEventBus` inside the session; every op answers the events it raised (`events`), which the binding raises on its own bus |
  | `FProbe` | `probe { <link id>: passable }` at create, restated with op `host { probe }`: the binding asks its navigation for the geometric links out of the actor's place before it asks (a link not listed is passable, core's rule) |
  | `FLocomotion` | `locomotion { stuck }` at create: every order core makes is answered in `orders` for the binding to carry out (arrived, unless `stuck` names the destination); when the body ends up elsewhere, op `arrive { actor, location }` tells core, once |
  | `FClock` | none: the director's clock is recorded; each op answers the hours to pass in order (`clock`), which the binding hands its world clock |
  | `Serialize`, `Restore` (all three classes), `FSavedTraversal::ToJson`, `ReadTraversalBlock`, `PersonalFromSave`, `kTraversalExtensionKey` | ops `save` → `{ key, block }` and `load { block }` → `{ ok, dropped }` or `{ ok: false, keys }`; the session's `view` is the four layers' state. Stateless: `traversal.save.block { planner, vehicles, fastTravel, riding }` → `{ key, block }`, `traversal.save.read { block }` |
  | `MountPersonal`, `DismountPersonal`, `CyclePersonal` with `PersonalVehicleModes` handed to `SetModes` | ops `mount { actor, kind }`, `dismount`, `cycle` → `{ result, delta }` (core's doc §8 wiring: the rider's registry vehicle is `inVehicle`). Stateless: `traversal.personal.mount`, `.dismount`, `.cycle { state, actor, inVehicle, params }`, `.initial` |
  | `PersonalVehicleTuning`, `PersonalPace`, `PersonalVehicleLabel`, `PersonalVehicleModes`, `RidingToJson` | `traversal.personal.tuning { params }`, `.pace { kind }`, `.label { kind }`, `.modes { modes, lent, from, to }`, `.saveRows { state }`; `.fromSave { riding }` |
  | `VehicleLender`, `PersonalLender`, `CanonicalLent`, `LendMode`, `ReturnMode` (with `LentFromJson`, `LentToJson`) | `traversal.lending.vehicleLender { vehicle }`, `.personalLender { kind }`, `.canonical { lent, modes }`, `.lend`, `.giveBack { modes, lent, mode, lender }` (the session's planner uses core's own) |

  Nothing of the copy is left without a row. The binding's `FSeatBook` stays the
  binding's (bookkeeping over the settle rows), and so does carrying out an order.

  **The rider's intent (this library from the d88b6f0 pin, PL.native-bundle-core;
  core's PL.core-ride-intent, U106(4), the P9e critic's M4 "rides not drawn").** What
  a body aboard a vehicle is drawn as is core's, not the binding's: after a mount, a
  board, a disembark or a load the binding asks the session's op `riderIntent { actor,
  prior }` → `{ posture: { kind, aboard }, rider, body }` and draws `body` (`ride`
  aboard anything, driver and passenger alike; off it, the `prior` it sent back), and
  op `riders { vehicle }` → `{ riders }` for every body a world vehicle carries (`{}`
  parked: an owner is not a rider). Stateless, over the JSON the other rows answer:
  `traversal.rider.posture { actor, state, vehicles }`, `.intent { posture }`, `.body
  { prior, rider }`, `.vehicleRiders { state }`. Core's corpus drives them through the
  `intent` and `riders` steps of `session.json` and `mounts.json` (7 cases at the pin).
  The interact rows take the vehicles and gathering packs' inputs too (`aboard`,
  `vehicles`, `nodes`, `hotspots`, `actionTable`, `busy`, `now` on
  `props.interactables.target`; core's PL.core-vehicle-rules and
  PL.core-gather-reach-tier), so E's `get_off`, `board`, `gather` and `perform` are
  core's answers as well.

  **What changes for the binding**: tunings are core's resolved tunings, read once
  from the IR through the four reader rows and sent back on each call; a seat's
  state lives in the game as the JSON the settle rows answer; the planner, registry
  and director live in one session per playthrough (dispose it on unload), and the
  probe and the locomotion host are data the binding states, not callbacks core
  calls (they cannot cross this ABI). Units are core's (location atoms; integer mm
  and ms for seating; thousandths for the personal paces), nothing converted.
  Re-vendor all seven `conformance/traversal/*.json` from core at this library's pin
  and drive each case as `tests/traversal_corpus.cpp` does (its header lists the
  mapping row by row and op by op).
- **The headless build contract (Unreal's `P10.unreal.retire-headless-build-copy`,
  after PL.native-headless-build; U106(1), U107).** Core's P10 contract is the
  `build.*` rows (`README.md`, "The headless build rows"). The retirement row binds
  them in place of the interim copy `Portable/InsimulHeadlessBuild.{h,cpp}` (159 +
  2,506 = 2,665 lines, plus the generated `InsimulHeadlessBuildUnicode.generated.inl`,
  1,057 lines, and its generator `tools/headless-build/gen-unicode-tables.mjs`;
  accepted under U36 by U106(1)). Read at unreal main `8ce6165` (read only):

  | Unreal's interim copy (`insimul::headless`) | Row |
  |---|---|
  | `PlanBuild` (with `ContextOf`, `FPlanContext`, `FPlanResult`, `FFinding`, `RecipeIds`, the packs-lock schema and zod's field rules inside it) | `build.plan { request, context? }` → `{ ok, refusals, notes, plan }`, each refusal and note `{ code, field, detail }` in core's order |
  | `CheckBuildResult` (with `FCheckResult`; the Build row's `line`, `bytes`, `open` and `primary` inside it) | `build.checkResult { request, result, context? }` → `{ ok, issues, summary }` |
  | `CheckBuildProgress` | `build.checkProgress { request, events }` → `{ ok, issues, summary }` |
  | `FormatBuildSize` | `build.size { bytes }` → `{ text }` |
  | the Build row's line (`PlatformLabel`, `PlatformTitle` and the hidden-detail words inside it) | `build.resultLine { result, hideDetails? }` → `{ line }` |
  | `BuildProgressLine` | `build.progressLine { event: { step, fraction } }` → `{ line }` |
  | `IsSecretKey`, `LooksLikeSecret`, `FindSecrets`, `SecretKeyStandIn` | `build.isSecretKey { key }`, `build.looksLikeSecret { value }`, `build.findSecrets { value }`; the stand-in is `build.contract`'s `secretKeyStandIn` |
  | `FoldPathCaseMacos`, `FoldPathCaseWindows` (with `NormalizeNfd`, `NormalizeNfc`, `UnicodeVersion` and the generated tables) | `build.foldMacos { path }`, `build.foldWindows { path }` → `{ folded }` |
  | `ProjectPathProblem`, `IsInsideDir`, `IsInsideDirFolded`, `CompareCodeUnits` | `build.pathProblem { path }`, `build.insideDir { path, dir }`, `build.insideDirFolded { path, dir }`, `build.compareCodeUnits { a, b }` |
  | the resolved platform and the primary-artefact rule (inside `PlanBuild` and `CheckBuildResult`) | `build.resolvePlatform { platform, host }`, `build.isPrimaryArtefact { platform, artefact }` |
  | `Steps`, `RefusalCodes`, `NoteCodes`, `ResultIssueCodes`, `ProgressIssueCodes`, `EngineReservedDirs`, `FailureStep`, `RequestSchema`, `ResultSchema`, `ProgressSchema`, `LockSchema`, `DefaultTimeoutSeconds`, `MaxTimeoutSeconds` | `build.contract {}` (also `hiddenDetail`, core's `BUILD_HIDDEN_DETAIL`) |
  | `RunBuildOp`, `ExpandSecretFixtures` | none: a corpus runner's, as `tests/build_corpus.cpp` does both; Unreal's `headless_build_corpus` runner keeps them, over the rows |
  | `DecodeUtf8`, `EncodeUtf8`, `JNull`…`JPush`, `FindingsJson` | none (JSON and UTF-8 handling inside the rows) |
  | `RedactCredentialAssignment` (the build log's `NAME=value` lines; `FBuildRows::RedactCredentialAssignment`, the interim rule core's corpus names as its source) | `build.redactLogLine { line, context?, state? }` → `{ line }` (`{ line, state }` with a state), or `build.redactLog { log, context? }` → `{ log }` for a whole log (PL.native-build-redact-rows): core's whole log rule, of which the assignment is step 2 — a private-key block, the assignment, credentials anywhere in the line, then local paths (project-relative, `<home>`, `<user>`) |
  | `StepOfPackagingLine` | none: engine-side, it stays Unreal's (the UAT banner → core step map) |

  **What changes for the binding**: the plan, the checks and the lines come from the
  rows, so the copy's Unicode tables (measured from node 20.20.2's, Unicode 17.0)
  give way to the library's QuickJS tables (Unicode 16.0); `corebridge_cases_parity`
  holds QuickJS's folds to V8's on the hand cases' vectors, and `build_corpus` runs
  every fold case of core's corpus through QuickJS. **The 9 fold differences**
  (PL.native-headless-fold-rules, U115), measured against the copy's own
  `fold-vectors.json` (1,593 strings as V8 folded them, Unicode 17.0): the rows agree
  on every fold but 9, over 6 strings, every one holding a Unicode 17.0 addition.

  | Vector | `build.foldMacos` | `build.foldWindows` | What 17.0 added |
  |---|---|---|---|
  | #29 | differs | agrees | marks U+1ACF–U+1ADD, U+1AE0–U+1AEB: 17.0's combining classes order them under NFC; to 16.0 they are unassigned (class 0) |
  | #55 | differs | differs | case pairs U+A7CE/U+A7CF, U+A7D2/U+A7D3, U+A7D4/U+A7D5 |
  | #72 | differs | agrees | marks U+10EFA, U+10EFB (NFC order, as #29) |
  | #76 | differs | differs | Beria Erfe capitals U+16EA0–U+16EA2 (lower case U+16EBB–U+16EBD) |
  | #77 | differs | differs | Beria Erfe capitals U+16EA3–U+16EB8 (lower case U+16EBE–U+16ED3) |
  | #79 | differs | agrees | marks U+1E6E3, U+1E6E6, U+1E6EE, U+1E6EF, U+1E6F5 (NFC order, as #29) |

  That is the 6 macOS folds `headless_build_fold` declares by index, and the 3
  Windows folds of the same strings (the Windows fold does not normalise, so only the
  case pairs reach it). No ruling pins a Unicode version or a case fold, so **the
  rows' current answers are the contract** (U101(4)'s builder default): a fold is
  what this library's QuickJS 2025-04-26 tables (Unicode 16.0) say, a letter or mark
  newer than them is left as it is, and a binding takes the row's answer, never its
  own tables'. Each of the 9 is in `tests/cases/bridge-build.json` as a declared
  library-version answer (the row's answer in `expect`, V8's in
  `libraryVersion.v8`; `tests/README.md`): `corebridge_cases_parity` holds every
  other step to V8 and fails if a declared one starts agreeing, so an engine suite
  that keeps V8's vectors declares these 9 the same way, both ways. **Whether core
  pins a Unicode version** (native then updating QuickJS's tables, or an engine's
  suite skipping code points newer than the library's) **is core's question under
  U49(3), unanswered.**

  **What "lower-cased" means for a credential key** (`build.isSecretKey`, and
  `build.findSecrets`, which asks it of every key): core's code, the key through
  JavaScript's `toLowerCase` run in QuickJS, `_` and `-` dropped, then core's
  endings. Full lower case, not a case fold: the Kelvin-sign spelling of `TOKEN`
  (U+212A) is a credential key, `PAſSWORD` (U+017F stays `ſ`) is not, `APİKEY`
  (U+0130 becomes `i` + U+0307) is not, and `APıKEY` (U+0131 stays `ı`) is not. No
  17.0 letter lower-cases into ASCII, so these answers do not change with the
  Unicode version (a key with U+A7CE or U+16EA0 in front of `TOKEN` is a credential
  key on QuickJS and V8 alike). This is the rows' current behaviour stated as the
  contract (U101(4)); core's text says only "lower-cased", and whether it means a
  case fold is core's to state (U49(3)), unanswered. A binding that redacts a build
  log asks `build.redactLogLine` / `build.redactLog` (below) and lower-cases nothing
  itself.

  Re-vendor `conformance/build/headless.json` from core at this
  library's pin and drive each case as `tests/build_corpus.cpp` does: expand the
  markers from the file's own `secretFixtures`, then one row per case.

  **What the build log redacts (PL.native-build-redact-rows; U120, U115(11)).** The
  binding writes every line of its build log (`logFile`), every `logs[].message` and
  every progress message through the rows, never its own rule (core's corpus "runner"
  rule). A runner streaming UAT's output line by line calls `build.redactLogLine` with
  `context { projectDir, homeDir, userName }` (what it knows of the machine; absent
  parts are unused) and `state`, starting at `{ inPrivateKey: false }` and sending back
  each answer's `state` with the next line, so a private-key block is withheld header
  to footer; a runner holding the whole log calls `build.redactLog`. A line whose row
  call fails is withheld, not passed on (core: "a runner that cannot answer the rule
  for a line withholds the line"). Core's order is the contract and its corpus pins the
  two orders that change answers — credentials before paths (a database URL carrying a
  home path goes whole) and the usual home forms before the user-name segment (the
  user's own home is `<home>`) — so the binding redacts nothing before or after the
  row. The assignment forms are core's (`NAME=value`, `export NAME=value`; U120(13): not
  widened). Re-vendor `conformance/build/log-redaction.json` from core at this
  library's pin and drive each case as `tests/build_log_redaction_corpus.cpp` does:
  expand `<<secret:NAME>>` in the input from `secretFixtures`, then `<<local:NAME>>` in
  the input and the expectation from `localFixtures`, one row per case (`redactLog`'s
  `lines` as the row's `log`).
- **Progression and skill trees (Unreal's P9i retirement rows, after
  PL.native-progression-rows; U106(7)).** Core's P9i logic is the `progression.*`
  and `skill.*` rows (`README.md`, "The progression and skill rows"). The two
  retirement rows bind them in place of the interim copy on the P9i cell's branch
  (`origin/feat/p9i-unreal` `8dacd3c`, read only; not on unreal main):
  `Portable/InsimulProgression.{h,cpp}` (209 + 1,202 lines, with the generated
  `InsimulProgressionTables.generated.inl`), `Portable/InsimulSkillDecisions.{h,cpp}`
  (129 + 302) and `Portable/InsimulSkillTreeModel.{h,cpp}` (314 + 743).

  | Unreal's interim copy | Row |
  |---|---|
  | `FTuning` (`Merge`, `Get`, `CurveOrDefault`, `LabelsOrDefault`), `DefaultThresholds`, `DefaultTierLabels` | `progression.gamification.tuning { tuning? }` (every tracker row takes the pack's `tuning` and reads core's defaults under it: send the pack's parameters, never a merged tuning) |
  | `LevelForXp`, `NextLevelXp`, `LevelProgressPermille`, `LevelTier` | `progression.gamification.levelForXp`, `.nextLevelXp`, `.progressPermille`, `.tier` |
  | `XpEventTable` | `progression.gamification.table { bundle?, tuning?, overrides? }` |
  | the achievement catalogue | `progression.gamification.achievements {}` |
  | `IsDateKey`, `PreviousDateKey`, `DailyTemplateIndex`, `DailyChallengeView`, `StreakMultiplierTenths`, `StreakXp` | `progression.gamification.previousDate`, `.dailyIndex`, `.dailyChallenge`, `.streakTenths`, `.streakXp` (a bad date is the step's `bad_date` refusal) |
  | `FGamState` (new), `ApplyStep` | `progression.gamification.initial {}`, `progression.gamification.step { run, step, tuning?, config?, at? }` → `{ run, events, signals, refusal? }`; keep the `run` the last answer carried and send it with the next step |
  | `GamificationView` | `progression.gamification.view { state, config? }` |
  | `GamificationBlock`, `GamificationFromBlock` | `progression.save.build { gamification, skills }` + `progression.save.write { block }`; `progression.save.read { block }` (an unreadable block is core's `{ ok: false, keys }`, a value) |
  | `GenreBundle`, `ResolveFeatureModules`, `BundleModuleConfigs`, `MenuTabs` | `progression.modules.bundleModules`, `.resolve`, `.configs`, `.genre` (the pause tabs a genre's modules leave, as core's `modules` corpus states them) |
  | `ProficiencyTiers`, `ProficiencyOf`, `DifficultyTiers`, `DifficultyParams`, `PerformanceScore`, `AdjustDifficulty`, `ApplyAdjustment`, `PerformanceRecords` | `progression.modules.proficiencyTiers`, `.proficiency`, `.difficultyTiers`, `.difficulty`, `.performance`, `.adjust`, `.applyAdjustment`, `.records` |
  | `SkillNodeFromJson`, `SkillDefinitionFromJson` (a World IR `skills` section read) | `skill.ir.trees { ir }`, `skill.ir.skills { ir }`, `skill.ir.tuning { ir }` |
  | `ResolveAdvance`, `MaxLevelOf`, `XpForLevel` | `skill.advancement.resolve`, `.maxLevel`, `.xpForLevel` |
  | `ResolveUnlock`, `NodeRequirements`, `NodeCost` | `skill.unlocks.resolve`, `.requirements`, `.cost` |
  | `SkillModifiers`, `ModifierOf`, `UnlockedActions`, `PermittedThings`, `WithSkillModifiers` (`ParameterField` inside it) | `skill.effects.modifiers`, `.modifierOf`, `.unlocks`, `.permits`, `.apply` |
  | `FInsimulSkillTreeModel::BuildView`, `TreesFundedBy`, `NodeDepth`, `Depths` | `skill.trees.view`, `.funded`, `.depth` (one call per node) |
  | `CanUnlockWithoutKb`, `UnmetWithoutKb`, `FindNode`, `PrologAtom`, `EffectTerm` and the binding's `TakeNode` / `CanTakeNode` | the session: `skill.create { skills, trees, tuning, state, kb? }`, then `skill.canUnlock` / `skill.unlock { session, actor, node }` (the `skill_node_unlocked` event, effects as `effectTerm` text, is in the answer's `events`); `skill.register`, `.award`, `.priceOfNextLevel`, `.canAdvance`, `.advance`, `.view`, `.effectsOf`, `.modifiersOf`, `.serialize`, `.restore`, `.publishWorld`, `.publishActors`, `.lastWriteRefusal`, `.unregister`; `session.dispose` |
  | `ToProjection`, `ProjectionCanonical`, `JNull`…`JsString`, `IdLess` | none: corpus-runner and JSON helpers |
  | `ComposeProgression`, `BuildCatalog`, `TuningFromParameters`, `ResolvePauseModules`, `NoticesOf`, the binding's tracker wrapper (`Start`, `Step`, `BusEvent`, `Quest`, `Article`, `View`, `Block`, `Load`) | engine-side: they stay Unreal's, calling the rows above in place of the copy's functions |

  **What changes for the binding: the deeper nodes (p9i-unreal m7).** The copy
  decides unlocks without a KB, so every node that asks anything stays "locked until
  this world's rules open it" and a player can take only a tree's root. With the
  rows, a host that has a KB passes it to `skill.create { kb }` (the world's program
  with core's skill pack in it, as `prolog.packs { areas: ['skill'] }` answers it;
  a string or a list of clauses): `skill.unlock` then asks core's own
  `skill_goal_met/2` in that native KB for each authored goal, bound to the asking
  actor, and writes the take's facts there. A host with no KB keeps core's stated
  answer. The KB lives as long as the session; `session.dispose` destroys it.
  Re-vendor `conformance/progression/*.json`, `conformance/skills/*.json` and
  `conformance/prolog/mechanic-skill.json` from core at this library's pin and drive
  each case as `tests/progression_corpus.cpp` does.
- **The village-state save and its conversations (Unreal's
  `P1.unreal.retire-village-save-copy` and `P9g.unreal.retire-save-conversations-copy`,
  after PL.native-village-save-rows; U118, U128).** Core's `save-file-game-state` is the
  `save.village.*` rows (`README.md`, "The village-state save rows"). The two retirement
  rows bind them in place of the interim copy on unreal main (`234fc83`, read only):
  `Portable/InsimulVillageSave.{h,cpp}` (319 + 3,562 lines), and the village-save and
  save-conversations calls `InsimulUIStateBinding` (`HydrateConversation`,
  `CanonicalOutsideConversations`) and `InsimulSocialBinding` (the session's
  `GameSaveState.conversations` hand-off and `History`) make into it.

  | Unreal's interim copy (`insimul::villagesave`) | Row |
  |---|---|
  | `kGameStateVersion`, `kSaveFileVersion`, `kExtensionKey`, `kPlayerAgentLocalId`, `kRuntimeSlot`, `kPositionFrameSlot`, `VillagerSlots`, `kConversationMsMin`/`Max`, `ConversationRowKeys`, `ConversationRecordKeys`, `StateBlockContract`'s weather keys | `save.village.contract {}` |
  | `WriteVillageSave` (and the unchecked `WriteGameStateIntoSave` behind it), `ApplyWrite` | `save.village.write { save, gameState, options: { worldId, runtime, positionFrame, tick } }` → `{ ok, currentState, conversations }` or `{ ok: false, refusal }`; put the two bodies over the save (`ApplyWrite` stays the binding's: `{ ...save, ...body }`) |
  | `ReadVillageSave` (and `ReadGameStateFromSave`) | `save.village.read { save, options: { worldId, runtime? } }` |
  | `CheckVillageSave`, `FRefusal`, `RefusalCodes`, `RefusalOrder` | `save.village.check { save }` → `{ refusal }`; a refusal's `code` and `field` are the contract, `message` is core's sentence for a log |
  | `CheckSaveOwnership`, `ReadRuntimeSave` (both overloads) | `save.village.ownership { save, worldId, runtime }`, `save.village.readRuntime { save, worldId, runtime }` (`runtime` null: the legacy runtime) |
  | `WriteRuntimeSave` | the binding's composition: `save.village.belongsTo` (refuse a save another runtime stamped; a never-played save is written into), then `save.village.write`, then the bodies over the save |
  | `SaveRuntimeOf`, `PositionFrameOf`, `SaveBelongsTo`, `RuntimeLabel`, `AgentCurie` (`SanitizeLocalId` inside it) | `save.village.runtimeOf`, `.positionFrameOf`, `.belongsTo`, `.runtimeLabel`, `.agentCurie` |
  | `TimeStateOf`, `TotalHoursOf` | `save.village.timeStateOf`, `.totalHoursOf` |
  | the weather block reader and the sky's hand-off to the director | `save.village.weather.read { block }`; `save.village.weather.saveState { session, surfaceWetness? }` and `.restore { session, gameState }` over a `weather.create` session |
  | `ReadConversationRecords`, `ConversationRowsOf`, `ConversationRecordsOf`, `ConversationTimestampOf`, `EpochMsOfConversationTimestamp` | `save.village.conversations.read`, `.rows`, `.records`, `.timestamp`, `.epochMs` (the checked write and read already fold and split them) |
  | `ReadProgression`/`WrittenProgression`, `ReadLanguage`/`WrittenLanguage`, `ReadSocial`/`WrittenSocial`, `ReadGathering`, `ReadGenreRunBlock`/`GenreRunBlockOf` | inside `save.village.write`/`.read` for the save; each block's own rows (`progression.save.*`, `traversal.save.*` and the other blocks' rows where native has them) for its own corpus. A block reader with no row of its own is not this row's: its system's native rows retire it |
  | `VillageDigest`, `LoadedVillagerWordsOf`, `KeepLoadedVillagerWords`, `NpcRecordsByteForByte`, the KINP helpers' `Utf16Less`, `UnsanitizeLocalId`, the JSON helpers | engine-side: the game's own capture, re-save and test helpers, none of them a core rule |

  The skill KB a load recomposes (the corpus's `skillKb` op) is `skill.kb.loadJson {
  currentState }` after a `save.village.read` that is not refused. Re-vendor
  `conformance/saves/village-state.json` from core at this library's pin and drive each
  case as `tests/village_save_corpus.cpp` does: one row per op, `roundTrip` as a write
  whose two bodies are put over the save and then read, `stamp` as the four stamp
  readers, a refusal compared without its `message`.
- **The runtime save and a save made inside an interior (after PL.native-runtime-save-rows;
  U131, U128, U118(5), U124(1), U126(3)).** Core's `RuntimeSave` is the `save.runtime.*`
  session and core's `props/interior-save` the `save.interior.*` rows (`README.md`, "The
  runtime save and interior save rows"). On unreal main (`54404465`, read only) the interim
  copy is `Portable/InsimulRuntimeSave.{h,cpp}` (52 + 48 lines, over the village-save copy
  above), replayed by `Tests/test_runtime_save.cpp` (341 lines) against Unreal's own vendored
  `conformance/saves/runtime-save.json`; no retirement row names it yet (it would follow
  `P1.unreal.retire-village-save-copy`). Unreal has no copy of the interior rules: its writer
  `AInsimulVillageDirector::WriteInteriorIntoSave` (`Private/InsimulVillageProps.cpp`) writes no
  `layoutSeed`, which core reads as a stated interior, and `Portable/InsimulInteractables.cpp`
  tests an interior state the way `readInteriorState` reads one; `P6.unreal.interior-save-frame`
  is the cell that binds the frame and the load placement.

  | Unreal | Row |
  |---|---|
  | `FRuntimeSave(Fresh)` | `save.runtime.create { fresh }` → `{ session, runtimeSave, fresh }` |
  | `NewGame`, `Load(Save, WorldId, Runtime)` / `FRuntimeLoad`, `SaveState(GameState, Options)` | `save.runtime.apply { session, ops: [{ op: new_game }, { op: load, save, options: { worldId, runtime? } }, { op: save, gameState, options }] }`: one result per op (`{ ok: true, gameState }` or `{ ok: false, refusal, outcome, message }` for a Load; `{ ok: true, save }` or `{ ok: false, refusal }` for a Save) |
  | `Current`, `IsFresh` | every `save.runtime.create` and `.apply` answer's `runtimeSave` and `fresh` |
  | `FInsimulSaveSlotModel::OutcomeOfLoadRefusal`, `LoadRefusalMessage` (as the runtime save calls them) | inside a refused Load's `outcome` and `message`; `save.runtime.contract`'s `refusedLoadMessage`; `ui.loadRefusal` for any code |
  | the session's destruction | `session.dispose { session }` |
  | `WriteInteriorIntoSave`'s record (`buildingId`, the door's label, the building's type) | `save.interior.stated { building }` → `{ interiorState }` (with `layoutSeed` null) |
  | reading `interiorState` back (`InsimulInteractables.cpp`'s test, the load's placement) | `save.interior.read`, `.layoutOf`, `.loadOf { interiorState, position, rotation?, buildings }` → where the player stands and the `note` |
  | the bay offset an interior scene is drawn at | `save.interior.framePoint { position, origin }` writes `p − O`; a load draws at `O + p` (engine-side) |

  Re-vendor `conformance/saves/runtime-save.json` and `interior-state.json` from core at this
  library's pin and drive each case as `tests/runtime_save_corpus.cpp` does: a run as one
  `create` and one `apply` per step, a refusal compared by `{ code, field }`, the interior file's
  `controls` each refused.
- **Villager pass-by (Unreal's `P4.unreal.retire-pass-by-copy`, after
  PL.native-pass-by-rows; U118, U128, U107(2)).** Core's villager pass-by rule and its
  replay are the `passBy.*` rows (`README.md`, "The villager pass-by rows"). The
  retirement row binds them in place of the interim copy on unreal main (`7ff96080`,
  read only): `Portable/InsimulPassBy.{h,cpp}` (178 + 192 lines), which
  `InsimulAICharacter.cpp` calls (`KeepClearOfPlayer`, `PlanSidestep` /
  `TrySidestepPlayer`, `PlanRoundPlayer`, `EndSidestep`, `PassByTick`), and the scene
  stepper its corpus runner `Tests/test_pass_by_corpus.cpp` (853 lines) ports for the
  corpus's `replay` op. Every function of the copy, and of that stepper, maps to a row:

  | Unreal's interim copy (`insimul::passby`, `InsimulPassBy.h`) | Row |
  |---|---|
  | the 38 constants `kGuardGapM` … `kVillagerWalkMps` (each commented with the `PASS_BY_*` it copies) | `passBy.contract {}` → `constants[<key>]`, keyed as core's corpus contract keys them; `names[<key>]` is the `PASS_BY_*` export, so each `k…` constant finds its value by the name its comment cites |
  | `GuardFloor` | `passBy.guardFloor { villagerRadius?, playerRadius? }` → `{ floorM }` |
  | `FGuardInput`, `FGuardOutcome`, `KeepClearOfPlayer` | `passBy.keepClear { at, velocity, player, playerVelocity, villagerRadius?, playerRadius?, maxSpeed?, side? }` → `{ acted, velocity, side }` (`Side` 0: pass 0 or leave it out) |
  | `FRoom`, `FStepAsideInput`, `FStepAsideDecision`, `PlanStepAside` | `passBy.planStepAside { villager: { at, velocity, path, radius? }, player: { at, velocity?, radius? }, room?: { plus?, minus? } }` → core's decision; `bStepAside` false is `{ stepAside: false, reason, guardFloorM, … }` (`bSeen`: the refusal carries `preferredSide`, `meetAt`, `meetInS`, `aheadM`, `offLineM`), true carries `pastLegsM` beside the fields the struct holds |
  | `PlanRoundPlayer(Here, Next, Player, OutWay, …)` | `passBy.planRound { here, next, player, villagerRadius?, playerRadius? }` → `{ way }`: three points, or null where the copy answers false |
  | `DistanceToSegment` (which `InsimulAICharacter.cpp` also calls for its round-point check) | `passBy.distanceToSegment { p, a, b }` → `{ distanceM }` |
  | `FGround`, `Sub`, `Add`, `Scale`, `Dot`, `Length`, `Distance`, `Perp` | no row: core's `pass-by/ground.ts` is internal (not exported from the package); they are the binding's own vector maths in its frame, around the rows |
  | the corpus runner's scene stepper (`ReplayPassBy`, `SegmentHitsBox`, `RoomTo`, `InsideBox`, `SideRoom`, `MarkAbreast`, the end of a step aside and the slide move) | `passBy.replay { scene }` → core's `PassByReplay`: the runner sends the case's scene and compares, and stops porting the stepper |
  | the frame and units (`insimul::frame::UePlanToCore` / `CorePlanToUe`, centimetres to metres) | engine-side; `passBy.contract`'s `sideFrames.unreal` is core's statement of which way `+1` is (its Unreal entry still reads `core (x, z) = Unreal (X, Y)`, written before `B9.unreal.core-handedness` changed Unreal's mapping; restating it is core's) |

  The engine keeps its state machine (`PassByTick`, `EndSidestep`), its navmesh (which
  answers `room` and the room for a past leg or a round point) and its stall clock; the
  rows are stateless, so the body guard's `side` is the binding's to pass back each
  frame and to flip after `stallS` under `stallMps`. Re-vendor
  `conformance/villagers/pass-by.json` from core at this library's pin and drive each
  case as `tests/villagers_pass_by_corpus.cpp` does: ONE row call per case, the case's
  `input` as the args, compared by the corpus's `tolerance`.
- **Dock operations (Unreal's `NX.unreal.retire-dock-operations-copy`, after
  PL.native-dock-operations-rows; U132, U113, U107(2)).** Core's request builder for the
  four operations editor docks call is the `editor.dockOperations.*` rows (`README.md`,
  "The dock-operations rows"). The retirement row binds them in place of the interim copy
  on unreal main (`7ff96080`, read only): `Source/InsimulEditor/Portable/InsimulDockOperations.{h,cpp}`,
  which `Private/Connect/InsimulDockCalls.cpp` calls through `SendDockOperation`, and whose
  corpus runner is `Source/InsimulEditor/Tests/test_editor_operations_corpus.cpp`
  (`RunRequestCases`, `CheckRow`). Every function of the copy maps to a row or stays
  transport:

  | Unreal's interim copy (`insimul`, `InsimulDockOperations.h`) | Row |
  |---|---|
  | `DockOperationIds`, `IsDockOperationId` | `editor.dockOperations.ids {}` → `{ ids }` (the four, in the register's order) |
  | `FDockQueryRule`, `FDockOperationRule`, `DockOperationRuleFor` (what `CheckRow` holds each file's `row` to) | `editor.dockOperations.rules {}` → `{ rules: { <id>: { query: [{ name, required, enum }], body, bodyMembers } } }` (`enum` null where the copy has `bHasEnum` false; `bodyMembers` an object where the copy keeps pairs) |
  | `FDockOperationInput`, `FDockOperationRequest`, `FDockOperationRefusal`, `FDockOperationResult`, `DockOperationRequest`, `DescribeDockValue` | `editor.dockOperations.request { operationId, worldId?, query?, body? }` → `{ ok: true, request: { operationId, method, path, query, body, verdict } }` or `{ ok: false, error: { code, message, received } }`. `bHasWorldId` false is `worldId` left out (core: "no worldId"); `Query` is an object (a name given twice keeps its last value, as the copy's `AskedQuery` does); `Body` nullptr is `body` left out. The request's `query` is an object in the row's parameter order; `body` null is none. `Broken` (core throws: an id that is not one of the four) is the row's `[invalid-input]` error |
  | `DockRequestTarget` (the path plus `?name=value&…`, encodeURIComponent on both), `DockRequestBody` (canonical JSON of the body) | no row: core leaves the query string and the body's serialization to the client, so they stay the binding's transport, around the request row's answer |
  | `SendDockOperation` (build, then send through the session's authenticated path only when built) | engine-side: the binding calls the request row, and sends only on `ok: true` |

  Re-vendor `conformance/editor-operations/` from core at this library's pin and drive each
  request case as `tests/editor_dock_operations_corpus.cpp` does: ONE
  `editor.dockOperations.request` call per case with the file's `operationId` and the
  case's `input` members as the args; an `ok` expectation compares method, path, query and
  body exactly, an `error` one the code and `received`. The four files' `cases` are empty,
  so the copy's response comparator is not involved.
- **World-vehicle parking, and what a load does to the vehicles (Unreal's
  `P9e.unreal.retire-vehicle-rules-copy`, after PL.native-vehicle-rows; U115, U128,
  U106(3)/(4), U107(2)).** Core's parking rule is the `props.vehicle.*` rows (`README.md`,
  "The world-vehicle parking rows"); the rest of what the interim copy holds was already
  rows. The retirement row binds them in place of the copy on unreal main (`7ff96080`,
  read only): `Portable/InsimulVehicleRules.{h,cpp}` (208 + 323 lines), called from
  `InsimulVillageTraversal.cpp` (`PlaceWorldVehicles`: `ParkVehicle`, `ParkTierWords`),
  `InsimulInteractables.cpp` (`GetOffTarget`, `BoardTarget`), `InsimulTraversalBinding.cpp`
  (`RiderIntent`), `InsimulPlayerTraversal.cpp` and `InsimulVillageProps.cpp`
  (`kBoardReachM`), and its corpus runner `tools/verify-unreal/test_vehicle_placement_corpus.cpp`
  (399 lines). Every function of the copy maps to a row:

  | Unreal's interim copy (`insimul::vehiclerules`, `InsimulVehicleRules.h`) | Row |
  |---|---|
  | `kParkRingsM`, `kParkHeadings`, `kParkSnapM`, `kParkSnapStepM`, `kParkSnapDirections`, `kParkMinFromPlaceM`, `kParkFootprintMarginM`, `kParkBodyRadiusM`, `kParkBodyLowM`, `kParkBodyHighM`, `kParkStands`, `kParkStandM`, `kParkSlotClearM`, `kParkReachMarginM`, `kParkReachM`, `kParkFallbackM` | `props.vehicle.contract {}` → `constants[<key>]`, keyed as core's corpus contract keys them; `names[<key>]` is the `VEHICLE_PARK_*` export each copies |
  | `FArea`, `FParkInput`, `FParkMisses`, `FParking`, `ParkVehicle(In, Options)` | `props.vehicle.park { place, groundY?, streets?, buildings?, statics?, slots?, interactables?, parked? }` (`parked` since the 6a2b0d1 pin: where vehicles already stand, each a point; a spot nearer than `vehicleClearM`, 5 m, to one is closed) → core's `VehicleParking` (`bOk` true: `{ ok, at, tier, ringM, heading, distanceM, misses }`; `Code` `no-open-spot`: `{ ok: false, code, at, onStreet, distanceM, misses }`; `bad-place`: `{ ok: false, code }`). `bStreets` false is `streets` left out; `bBox` is a stated `half`, `bAxis` an `axis`, `bRadius` a `radius`, `bYMin`/`bYMax` a static's `yMin`/`yMax` |
  | `FParkOptions` (`IsStreet`, `IsOpen`) | no row: core's `VehicleParkingOptions` are callbacks, which cannot cross this ABI. The binding states its street (`streets`: the road bands and paving its `OnStreet` reads, as areas) and what a body cannot stand in (`statics`: footprints with their height bands) as data, which is core's own reading of them (the corpus's `stated-streets` and `open-as-cylinder` deviations). Unreal's `PlaceWorldVehicles` passes its navmesh projection and its WorldStatic overlap today, so its retire row moves those two tests into stated areas |
  | `PlaceWorldVehicles`'s loop over `TraversalSession->Vehicles()` (one `ParkVehicle` per vehicle, none told of the others: Unreal's run 22 parked two carts 15 cm apart) | `props.vehicle.pass { vehicles: [{ id, input }] }` → `{ vehicles: [{ id, parking }] }`, core's `parkVehicles` (PL.core-vehicle-parking-statements, at the 6a2b0d1 pin): one pass in the order given, each vehicle placed before it in the others' `parked`. The contract's seventh deviation, `vehicles-kept-clear`, states the difference |
  | `StreetProbes` | `props.vehicle.streetProbes { at, radiusM }` → `{ points }` |
  | `ParkTierWords` | `props.vehicle.contract {}` → `tiers["<tier>"]` |
  | `kBoardReachM`, `FAboard`, `FStanding`, `FVehicleTarget`, `GetOffTarget`, `BoardTarget`, `RoundDistance` | `props.interactables.target { …, aboard?, vehicles? }` (`get_off`, `board`; core's PL.core-vehicle-rules, already rows: core 9312ec7's ten vehicle cases of `conformance/props/interactables.json` run on `props_interactables_corpus`) and `props.contract`'s `props-interactables.rangesM.board` |
  | `kRiderIntent`, `FPosture`, `FCarrying`, `PostureOf`, `RiderIntent`, `BodyIntent`, `VehicleRiderIntents` | `traversal.rider.posture`, `.intent`, `.body`, `.vehicleRiders`, and a session's `riderIntent` / `riders` ops (core's PL.core-ride-intent, bound by PL.native-bundle-core; held by `mounts.json` and `session.json`, and now `vehicles-only.json`) |
  | `Finite`, `FinitePt`, `Dist`, `UnitAxis`, `ShapeOf`, `Local`, `DistanceTo`, `Within`, `Toward`, `Shapes` | no row: `parkVehicle`'s own geometry, inside the row |
  | `FTraversalSession::ResetVehicleLayers` (`InsimulTraversalBinding.cpp`: a FRESH `traversal.session.create` in place of a load, because a load with no block kept the registry's state) | a session's `load` now runs core's `loadVehicleLayers` (no block, or a block with no `vehicles`: every world vehicle back at its authored place, nobody aboard, nobody riding). A game that runs the vehicles pack without traversal is a session created with `runsTraversal: false`: its `save` writes no block and its `load` reads none, as core's `traversal/vehicles-only` corpus plays it |

  The engine keeps what it draws: the frame and units (core `(x, z)` in metres is Unreal
  `(Y, X)` ÷ 100 since `B9.unreal.core-handedness`), which way the drawn cart faces at its
  spot (core states the spot, not a facing), its collision and its navmesh hole. Re-vendor
  `conformance/props/vehicle-placement.json` and `conformance/traversal/vehicles-only.json`
  from core at this library's pin and drive each case as
  `tests/props_vehicle_placement_corpus.cpp` and `tests/traversal_corpus.cpp` do: ONE row
  call per parking case, the case's `input` as the args, compared by the corpus's
  `tolerance`; a vehicles-only run one `runsTraversal: false` session.
- **The live NPC chat's CEFR adaptation, slice 1 of 2 (Unreal's
  `P9h.unreal.retire-chat-cefr-copy`, after PL.native-chat-cefr-rows; U118, U128,
  U107(2)).** The World IR's `chatCefr` section is read by the `chatCefr.*` rows
  (`README.md`, "The live NPC chat's CEFR rows"). Slice 1 covers the copy's vocabulary half;
  its grammar check, strips and marker-only rule wait for slice 2, so the retirement row can
  start only when slice 2 lands. The interim copy on unreal main (`7ff96080`, read only):
  `Portable/InsimulChatCefr.{h,cpp}` (129 + 687 lines), which `InsimulVillageLanguage.cpp`
  and `InsimulPlayerLanguage.cpp` call through `AInsimulVillageDirector::ChatCefrSection()`,
  and its runner `Tests/test_chat_cefr_corpus.cpp` (525 lines). Slice 1's part of it maps
  to rows:

  | Unreal's interim copy (`insimul::chatcefr`, `InsimulChatCefr.h`) | Row |
  |---|---|
  | `FChatCefr::From`, `IsValid`, `Why` | `chatCefr.section { section }` → `valid`, `why` (the rows hold the section to its whole declared shape; the copy checked `levels`, `lexicon` and `lexicon.entries` only) |
  | `HasLexicon`, `LexiconReason`, `TargetLanguageName`, `LexiconSize` | `chatCefr.section` → `targetLanguage !== null && lexiconSize > 0`, `lexiconReason`, `targetLanguageName`, `lexiconSize` |
  | `HasMessages` | `chatCefr.section` → `hasMessages` (the message rows refuse a section without kinds; the copy's `ChatLineHoverable` reads "no kinds" as hoverable, which is its own reading, not the section's) |
  | `LevelRow` | `chatCefr.levelRow { section, level }` → `{ row }` (a level outside A1-C2 is `[invalid-input]`, where the copy answered nullptr) |
  | `NpcModeHash`, `NpcLanguageMode` | `chatCefr.npcMode { section, level, npcId }` → `{ hash, bucket, mode }` (the hash alone is also `language.npc.hash`) |
  | `Nfc`, `NormalizeChatWord` | `chatCefr.normalizeWord { text }` → `{ key }` (no row for NFC alone: the rows normalise inside) |
  | `TranslateWord`, `VocabHintFor` | `chatCefr.translateWord` / `chatCefr.vocabHintFor { section, word }` → `{ translation }` / `{ hint }`, null when unknown |
  | `ShouldShowVocabHint` | `chatCefr.shouldShowVocabHint { section, level, newWordIndex, difficulty, mastered }` → `{ show }` (`difficulty` null, where the copy took `""`) |
  | `VocabHintsForLine` | `chatCefr.vocabHintsForLine { section, line, level, state?, mastered? }` → `{ hints, state }`. **The copy predates the target-language-only rule** (PL.pipelines-hint-language-filter, U118(10)): it hints every lexicon match, so on a homograph in an English line (`Last chance, friend`) the row and the copy differ; the row is the section's rule |
  | `MessageKind`, `MessageGetsHints`, `MessageHints` | `chatCefr.messageKind` → `{ row }` (the kind row; its `color.rgba` is what `ChatKindColor` draws), `chatCefr.messageGetsHints` → `{ hints }`, `chatCefr.messageHints` → `{ hints, state }` |
  | the runner's parts (1), (2), (4), (5), (11), (12) | `tests/chat-cefr/chat-cefr-corpus.json`'s `levelCases`, `npcModeCases`, `lookupCases`, `lineCases` (with `lineLanguageRule`), `messageKindCases`, `messageHintCases`: the same families, so the runner replays this library's corpus as it replays the export's, one row call per expectation (`tools/chat-cefr-cases.mjs` shows the mapping); and `tests/chat-cefr/chat-cefr-generated.json`'s drawn `lineCases` and `lookupCases` (2500 and 300, the same families again, each naming a world of `chat-cefr-corpus.json` whose section it is read against), which a runner replays the same way |
  | `ReadGrammarFields`, `ConversationTurnGrammar`, `StripBlocks`, `SharedStarNames`, `SharedStarSplit`, `MarkerOnlyReplyLine`, `HasGrammar`, `GrammarActive`, `GrammarInactiveReason`, `GrammarReadable`, `ParseGrammarFeedback`, `StripMarkers`, `PresentGrammarFeedback` | slice 2 (no row yet) |

  The engine keeps the hint state (`ChatHintState`) between lines and passes it back, as
  the copy does; the rows are stateless and take the section on every call.
- **The language kernels, slices 1 to 4 (Unreal's `P9h.unreal.retire-language-copy`,
  released by slice 4, the last of PL.native-language-rows; U118, U128, U107(2)).** Core's P9h language
  kernels are the `language.*` rows (`README.md`, "The language rows"). The retirement
  row binds them in place of the interim copy on unreal main (`234fc83`, read only):
  `Portable/InsimulLanguage.{h,cpp}` (282 + 1,437 lines), `InsimulLanguageInternal.h`
  (189), `InsimulLanguageWorld.cpp` (1,615), `InsimulLanguagePrompts.cpp` (197),
  `InsimulLanguageChat.cpp` (239), `InsimulLanguageQuests.cpp` (230) and the generated
  `InsimulLanguageTables.generated.inl` (51), held to core's language corpus by its
  `language_corpus` (+ `_negative`). The rows are stateless: the binding's `FSession`
  keeps the JSON states (the book, the collection, naming, identification, the prompt
  state, the hover state, a chat's session and difficulty state, a quest's feedback
  strip) and hands each to the row that moves it. Slices 1 to 4 answer these, file by
  file of the header's list; every function the header declares has a row, so the
  retirement waits on nothing more of this row (the chat-cefr copy, `InsimulChatCefr`,
  is PL.native-chat-cefr-rows').

  | Unreal's interim copy (`insimul::language`) | Row |
  |---|---|
  | `kCefrOrder`, the encounter weights, the book's thresholds, the save block's keys, `kChatPercentPerWordPerTurn`, the three tunings' defaults (`CollectionTuning`/`IdentificationTuning`/`NamingTuning` of no params) | `language.contract {}` (a game's own tuning is the default with its parameters over it) |
  | progress.ts: `EmptyBook`, `MasteryOf`, `WordView`, `FindWord`, `AdvanceBook`, `RecordEncounter`, `EncounterOfEvent`, `IsWeak`, `RecordGrammar`, `FluencyGain`, `RecordConversation`, `SetCefr`, `WeakPatterns`, `BookSummary` | `language.book.empty`, `.mastery`, `.wordView`, `.findWord`, `.advance`, `.recordEncounter`, `.encounterOfEvent`, `.isWeak`, `.recordGrammar`, `.fluencyGain`, `.recordConversation`, `.setCefr`, `.weakPatterns`, `.summary` |
  | player-language-state.ts: `PlayerCefrFromFacts`, `PlayerWeakDimensions` | `language.facts.cefr { facts }`, `language.facts.weakDimensions { facts, threshold? }` |
  | language-save.ts: `LanguageSaveBlock` (the reader and writer were already the village save's: `villagesave::ReadLanguage` / `WrittenLanguage`) | `language.save.block`; `language.save.read` (`readLanguageBlock`) and `language.save.blockOf` (`languageBlockOf`) for a binding that shows the block between saves; the save itself carries it through `save.village.write`/`.read` |
  | world-words.ts, the registers the prompt selector reads: `InitialIdentification`, `RegisterTargets`, `InitialNaming`, `RegisterNameable`, `NameableObjects`, `InitialCollection`, `RegisterTags` | `language.identification.initial`, `.registerTargets`; `language.naming.initial`, `.registerNameable`, `.nameableObjects`; `language.collection.initial`, `.registerTags` |
  | prompt-selector.ts (`InsimulLanguagePrompts.cpp`): `InitialPrompts`, `ExaminePick`, `PickTargetIds`, `PromptOnPick`, `StandingPick`, `AnswerPick`, `QuizOnReach`, `AnswerStandingQuiz` | `language.prompts.initial`, `props.interactables.examinePick` (already bound for the E press), `language.prompts.pickTargetIds`, `.onPick`, `.standing`, `.answer`, `.quizOnReach`, `.answerQuiz` |
  | word-key.ts and the hover half of reading-writing.ts: `StripPunctuation`/`StripWordEdges`, `HoverKey`/`ChatKey`, `Tokenize`, `InitialHover`, `AddHints`, `SeeWord`, `SetMastery`, `IsLikelyTarget`, `Lookup`, `ResolveLookup`, `HoverDisplay` | `language.word.stripEdges`, `language.word.key`, `language.hover.tokenize`, `.initial`, `.addHints`, `.seeWord`, `.setMastery`, `.isLikelyTarget`, `.lookup`, `.resolve`, `.display` |
  | chat-metrics.ts (`InsimulLanguageChat.cpp`): `LineTokens`, `ChatLineWords`, `ChatQuestUsages`, `ChatTargetPercent`, `StartChat`, `CheckErrors`, `HearChatGrammar`, `ChatLine`, `EndChat`, `FinishChat`; adaptation.ts's `InitialDifficulty`, `RecordTurn` (the monitor a line's metrics feed) | `language.chat.lineTokens`, `.lineWords`, `.questUsages`, `.targetPercent`, `.start`, `.checkErrors`, `.hear`, `.line`, `.end`, `.finish`; `language.difficulty.initial`, `.recordTurn` |
  | slice 2, bank-profile.ts: `BankCategories`, `BankCards` (its unknown-sort throw), `RevealsMeaning`, `GrammarTab`, `HalfUpPercent`, `AnalyzeWeaknesses`, `StrongPatterns`, `LearningHistory`, `LearningProfile` | `language.bank.categories`, `.cards` (a sort outside `vocabularySorts` is `[invalid-input]`), `.revealsMeaning`, `.grammarTab`, `.halfUpPercent`, `.analyzeWeaknesses`, `.strongPatterns`; `language.profile.history`, `language.profile.build`; core's `rateOf` and `weaknessPriority` are `language.bank.rateOf`, `.weaknessPriority` (the copy folds them into `AnalyzeWeaknesses`) |
  | slice 2, bank-profile.ts's tables: `WeaknessVolumePermille`, `WeaknessConfidencePermille` (and the copy's labels, tones, sorts, categories and dimensions) | `language.contract {}`: `weaknessVolumePermille`, `weaknessConfidencePermille`, `vocabularySorts`, `masteryLabels`, `masteryTones`, `dueLabel`, `dueTone`, `cardInteractions`, `weaknessMinAttempts`, `weaknessMinRatePermille`, `weaknessMax`, `improvementPermille`, `questCategories`, `skillDimensions`, `skillToCategories`, `learningHistoryStatuses` |
  | slice 2, adaptation.ts beyond the monitor: `StruggleSignals`, `StruggleScore`, `NpcHash`, `NpcLanguageMode`, `HintBehavior`, `ShowsVocabHint`, `FilterQuestsByCefr`, `CefrAdvancement`, `FrequencyDirective`, `ScaffoldingDirective`, `NpcAdaptation` | `language.difficulty.signals`, `.score`; `language.npc.hash`, `.mode`; `language.hints.behavior`, `.showsVocabHint`; `language.quests.filterByCefr`; `language.cefr.advancement`; `language.npc.frequencyDirective`, `.scaffoldingDirective`, `.adaptation`; core's `modeDirective` (the copy's `BaseModeDirective`, inside `NpcAdaptation`) and `isWordMastered` (inlined in the copy's `SeeWord`) are `language.npc.modeDirective`, `language.word.isMastered`; the band tables (`npcModePercent`, `hintBehavior`, `cefrAdvancement`, `frequencyRanges`, `textComplexity`, `questPoolSizes`) and the monitor's thresholds and weights are `language.contract`'s |
  | slice 2, pronunciation.ts and phonetic-similarity.ts: `PhoneticEncode`, `NormalizePhrase`, `WordSimilarity`, `ScorePhrase`, `ListenXp`, `HintPenalty`, `ListenAndRepeat` | `language.pronunciation.encode`, `.normalize`, `.wordSimilarity`, `.score`, `.xp`, `.hintPenalty`, `.listenAndRepeat`; core's `grade` (the copy's internal `Grade`) and `wordFeedback` (inlined in the copy's `ListenAndRepeat`) are `.grade`, `.wordFeedback`; the close threshold, phonetic weight, pass score and base XP are `language.contract`'s |
  | slice 3, world-words.ts (the header's world-words section beyond slice 1's registers): `SeedDistractors`, `ObjectsInReach`, `RaiseQuiz`, `AnswerQuiz` | `language.collection.seed`, `.inReach` (`at` is `{ x, y, z }`), `.quiz` (`{ state, quiz }`), `.answer`; core's `quizDraw` (inside the copy's `RaiseQuiz`) is `language.collection.quizDraw` |
  | slice 3, world-words.ts: `NormalizeAnswer`, `EditDistance`, `DistanceScore`, `RemoveQuestTargets`, `IdentificationPrompt`, `AnswerIdentification`, `QuestIdentification` | `language.identification.normalize`, `.editDistance`, `.distanceScore`, `.removeQuest`, `.prompt` (`{ prompt, events }`), `.answer`, `.quest` |
  | slice 3, world-words.ts: `PointAt`, `SubmitName`, `ExamineNearest`, `IsSignRole` | `language.naming.point`, `.submit`; `language.objects.examine` (`options` `{ languageWorld, targetLanguage, fluency, range? }`), `language.objects.isSignRole`; core's `nearestObject` and `fluencyTier` (inside the copy's `ExamineNearest`) are `language.objects.nearest`, `.fluencyTier` |
  | slice 3, world-words.ts: `CollectionTuning`, `IdentificationTuning`, `NamingTuning` (`{...DEFAULTS, ...Params}`), and the copy's refusal codes and sign roles | `language.contract {}`'s `collectionTuning`, `identificationTuning`, `namingTuning` with the game's params over them (each row's `tuning` absent or null is core's default); `worldWordRefusals`, `signRoles` |
  | slice 3, reading-writing.ts (the header's reading-writing section beyond slice 1's hover): `CountWords`, `CompositionView`, `SubmitComposition` | `language.writing.countWords`, `.view`, `.submit` |
  | slice 3, reading-writing.ts: `RegisterListening`, `ListeningPrompt`, `ListeningChat`, `GradeListening` (`ServerScore` nullptr = null) | `language.listening.register` (the state starts as `[]`), `.prompt`, `.chat`, `.grade` (`score` stated: a number, or null for the local grade); core's `fallbackGrade` (inside the copy's `GradeListening`) is `language.listening.fallbackGrade`; `LISTENING_PASS`, `STORY_MIN_LENGTH`, `COMPOSITION_REFUSALS` and `COMMON_ENGLISH_WORDS` are `language.contract`'s `listeningPass`, `storyMinLength`, `compositionRefusals`, `commonEnglishWords` |
  | slice 4, quest-feedback.ts (the header's quest-feedback section, lines 214-233): `QuestFeedback`, `UseVocabulary`, `SyncLifecycle`, `LockedVocabulary`, `LockedPronunciation`, `LockedGrammar` | `language.questFeedback.initial { questId, objectives, meanings? }` (meanings absent or null: none), `.useVocabulary`, `.syncLifecycle` (the lifecycle's records of the same quest, by index), `.lockedVocabulary`, `.lockedPronunciation`, `.lockedGrammar` |
  | slice 4, quest-feedback.ts: `GrammarFeedback`, `CorrectUsage` (`Example` nullptr = absent), `GrammarObjectiveComplete` (`RequiredAccuracy`/`RequiredCorrect` nullptr = 60, 3), `PronunciationFeedback`, `VocabularyHints` (`Max` 3), `QuestFeedbackDone`, `QuestLanguageTargets` | `language.questFeedback.grammar`, `.correctUsage` (`example` absent), `.grammarObjectiveComplete` (`accuracy`, `correct` absent or null), `.pronunciation`, `.hints` (`max` absent or null), `.done`, `.targets`; `FEEDBACK_TYPES`, the three objective-type lists, their default required counts and the two caps are `language.contract`'s `feedbackTypes`, `pronunciationObjectives`, `pronunciationDefaultRequired`, `vocabularyObjectives`, `vocabularyDefaultRequired`, `grammarObjectives`, `grammarDefaultRequired`, `recentFeedbackMax`, `patternExamplesMax` |
  | slice 4, quest types (the header's quest-types section, lines 235-247; `InsimulLanguageQuests.cpp` and the generated tables): `QuestTypesForWorld`, `QuestTypeDefinition` (functions dropped, nullptr when unknown), `ObjectiveComplete` (throws on an unknown type or objective) | `language.questTypes.forWorld { world }`, `.definition { id }` (as data, null when unknown), `.objectiveComplete { questType, objective, progress }` (an unknown type or objective is `[invalid-input]`); also `.primary`, `.has`, `.all`, `.mixing`, `.merge`, the rest of `quest-types/index.ts` |
  | slice 4: `LanguageObjectiveTypeMap`, `LanguageRewardTypeMap`, `QuestTemplates`, `TablesCoreCommit` | `language.contract`'s `languageObjectiveTypeMap`, `languageRewardTypeMap`; `language.questTypes.templates` (core's order), `.templatesByDifficulty`, `.templatesByCategory`; the commit is `insimul_core_version()`'s (`core <sha>`; no generated tables left to date) |
  | `Utf32`, `JsLower`, `JsTrim`, `CompareUtf16` and the other JavaScript string semantics | gone with the copy: QuickJS is JavaScript |

  Re-vendor `conformance/language/{progress,save,prompts,hover,chat,bank,adaptation,pronunciation,collection,objects,writing,quest-feedback,quest-types}.json`
  from core at this library's pin (Unreal's `collection.json`, `objects.json`,
  `writing.json`, `quest-feedback.json` and `quest-types.json` at `234fc83` are already
  byte-identical to core's at 45409ed) and drive
  each case as `tests/language_corpus.cpp` does: each op
  composed from the rows as core's `runLanguageSystemsOp` composes its kernels (a case's
  book is `language.book.empty` with the case's book over it, core's `bookOf`; a prompts,
  collection, identify or naming run's tunings are `language.contract`'s defaults with the
  case's params over them; a mode case's roll is the hash mod 100, and its six bands and a
  reveal case's three modes and three interactions are the runner's own lists; a
  normalize pair's score is over the expected answer's code points; a listening run starts
  from `[]`, a chat's missing `player` or `npc` is `''`, a grade's absent score is null, and
  each quest's `answers` is answered as their count, as in core's runner; a quest feedback
  run starts with `meanings ?? {}`, answers its start as the state less `recent` and
  `nextId`, reads each step's `done` from `.done` and its `locked` from the matching
  `.locked*` row, a lifecycle step's passes and grammar uses likewise, and a done step's
  `recent` as the state's item ids; a quest type table is the runner's three language
  types, their categories and objectives as ids; a template as its objective templates'
  type and count and its parameters' names), exact comparison, key sets included. `chat-strip.json` (the NPC reply's marker strip,
  which `InsimulChatCefr` holds) is not this row's: it goes with PL.native-chat-cefr-rows.
- **The puzzle, slice 1 of PL.native-genre-rows (Unreal's `P9j.unreal.retire-puzzle-copy`;
  U115, U128).** Core's P9j puzzle module is the `puzzle.*` rows (`README.md`, "The genre
  systems rows"). The retirement row binds them in place of the interim copy on unreal main
  (`8568cf5c`, read only): `Portable/InsimulPuzzle.{h,cpp}` (101 + 901 lines), held to core's
  puzzle corpus by its `puzzle_corpus` (+ `_negative`). The definition rows are stateless;
  the director is a session (`puzzle.director.create` → `{ session, published }`), whose KB
  is its OWN: `GamePrologEngine` with genre `puzzle` (the pack consulted, its runtime
  predicates declared) on the library's native KB, as core's runner builds it. Unreal's
  copy asks the game's KB (`FScopedKb`); a binding that wants the director to see the
  world's whole knowledge base passes it as `kb` (a program, or a list of clauses), and
  one that does not passes `worldFacts` (`puzzle.worldFacts`), as the corpus does.

  | Unreal's interim copy (`insimul::puzzle`) | Row |
  |---|---|
  | `kRelations`, `kRuntimePredicates`, `kWrittenPredicates`, `kDefaultMaxAttempts` | `puzzle.contract {}` (`relations`, `runtimePredicates`, `writtenPredicates`, `defaultMaxAttempts`; also the world and authored predicates, the pack tuning and the save block's key and members) |
  | `PuzzleIssues(Ir)` (nullptr or null: none) | `puzzle.issues { puzzle? }` → `{ issues }` |
  | `PuzzleFromIR(Ir, MaxAttempts)` (nullptr = undefined) | `puzzle.fromIR { puzzle, maxAttempts? }` → `{ definition }` (omit the key for undefined; null is never spent) |
  | `GeneratePuzzle(World, MaxAttempts)` | `puzzle.generate { world, maxAttempts? }` |
  | `PuzzleForWorld(World, Puzzle, MaxAttempts)` (Puzzle nullptr or null: none authored) | `puzzle.forWorld { world, puzzle, maxAttempts? }` (send `puzzle: null` for none: absent, the row reads the world's own `puzzle`) |
  | `PuzzleFacts(Def)`, `PuzzleWorldFacts(World, Def)`, `PuzzleChoices(World, Riddle, Count)`, `PuzzleAnswerKey(World, Def)` | `puzzle.facts`, `puzzle.worldFacts`, `puzzle.choices { world, riddle, count? }`, `puzzle.answerKey` |
  | `FPuzzleDirector(Def, Kb, WorldFacts)` + `Publish()` | `puzzle.director.create { definition, worldFacts?, kb? }` → `{ session, published }` |
  | `FindClue`, `View` (nullptr: undefined), `Answer`, `Unlock`, `Take`, `IsComplete`, `Progress`, `Serialize`, `Restore`, `StateFacts` | `puzzle.director.findClue`, `.view` (`{ view: null }`), `.answer`, `.unlock`, `.take`, `.isComplete` (`{ complete }`), `.progress` (`{ progress }`), `.serialize` (`{ state }`), `.restore`; `puzzle.director.stateFacts { state }` |
  | `LastOrder()` (the `open_container` order told to the host) | the `order` member of `.unlock`'s outcome when the lock opened |
  | `Definition()` | the binding keeps the definition it created the session with |
  | the village save's own reader (`GenreRunBlockRead` for `extensions.puzzle`) | `puzzle.save.read`, `puzzle.save.block`, `puzzle.save.blockOf` for a binding that shows the block between saves; the save itself carries it through `save.village.write`/`.read` |

  Re-vendor `conformance/puzzle/{definition,run,save}.json` and
  `conformance/genre-mechanics/thistlecombe.world-slice.json` from core at this library's pin
  and drive each case as `tests/genre_systems_corpus.cpp` does: a `world` through
  `genre.world.of { world, slices }` (core's `worldOf`; the slices by name, from
  `<name>.world-slice.json`'s `world`); generate as `puzzle.forWorld` (`puzzle ?? null`, the
  case's `maxAttempts` when it has the key, null included), `.facts`, `.worldFacts` and
  `.answerKey`; authored as `puzzle.issues`, then `puzzle.fromIR` when there are none; choices
  as `puzzle.forWorld` then `puzzle.choices` per riddle (count 4 unless given); a run as
  `puzzle.director.create` (worldFacts ?? []), each step's row with the actor `player`
  unless named, a final `.serialize` and `session.dispose`; a save's block as
  `puzzle.save.block` then `.blockOf`; a read as `puzzle.save.read` then `.blockOf` of a
  value; a restore as the read, then the run with the READ value restored first. Exact
  comparison, key sets included; an unknown op or step is an error.
  `conformance/prolog/mechanic-puzzle.json` stays with PL.native-prolog-mirror-full (U120(9)).
- **The platformer, slice 2 of PL.native-genre-rows (Unreal's
  `P9j.unreal.retire-platformer-copy`; U115, U128).** Core's P9j platformer module is the
  `platformer.*` rows (`README.md`, "The genre systems rows: the platformer"). The retirement
  row binds them in place of the interim copy on unreal main (`8568cf5c`, read only):
  `Portable/InsimulPlatformer.{h,cpp}` (137 + 1043 lines), held to core's platformer corpus by
  its `platformer_corpus` (+ `_negative`). The course rows are stateless; the director is a
  session (`platformer.director.create` → `{ session, published }`) whose KB is its OWN:
  `GamePrologEngine` with genre `platformer` (the platformer and traversal packs) on the
  library's native KB, as core's runner builds it. Unreal's copy writes the run into the game's
  KB through an `FScopedKb` (`FGenreSystemsSession`'s `PlatformerKb`), so its verdicts also
  see the game's rules. Through the rows, whatever of those rules a verdict must see (the facts
  an authored link's `requires` goal names, a norm that forbids a mode's action through
  `forbidden_by/4`) is passed as `kb`. The director's KB loads no enforcement pack, so a
  norm passed this way carries its category too: `kb: ["forbidden_by(player, walk, yard,
  gate_shut).", "norm_kind(gate_shut, law)."]` refuses that walk (`movement`, `forbidden`,
  `breached: [{ rule: gate_shut, kind: law }]`), while a `forbidden_by/4` without its
  `norm_kind/2` makes core's `checkAction` throw (uncoded). `kb: ["bridge_repaired."]` meets a
  link's `requires: ["bridge_repaired"]`; with no `kb` the same step is refused `requires`
  (the hand cases in `tests/cases/bridge-platformer.json` pin all three). A binding whose game rules must see the run mirrors each outcome's `applied` facts and a
  step's `outcome.movement.facts` (the traversal delta) into the game's KB, as the scoped KB
  did. The host's probe (`FProbe`) is a callback core calls mid-decision, which
  cannot cross the ABI: the binding states its answers as data, `probe { <link id>: passable }`
  at create, and restates them with `platformer.director.host { probe }` whenever its geometry
  changes (before a step from a new place, say: core asks one query per geometric link out of
  where the runner stands, and each step's `probed` names the links it asked). A link the table
  does not list is unanswered, so passable, as `FProbe` returning true is.

  | Unreal's interim copy (`insimul::platformer`) | Row |
  |---|---|
  | `kRuntimePredicates`, `kDefaultLevelCount` | `platformer.contract {}` (`runtimePredicates`, `writtenPredicates`, `defaultLevelCount`; also the area, the authored predicates, the default runner modes, the pack tuning, the junction words and the save block's key, members and runner keys) |
  | `Row(Core, Method, Args, Why)` | the binding's own `ICoreCaller` call; not a core function |
  | `TraversalTuning(Core, TraversalIr)` | `traversal.affordances.tuning { traversal? }` (already a row); a course's own `tuning` member is that value |
  | `CourseRoute(Core, Links, From, To, Modes, Tuning)` (Modes, Tuning nullptr: core's defaults) | `platformer.route { links, from, to, modes?, tuning? }` → `{ route }` (null: none) |
  | `CourseGraph(World)` (with its junction atoms and labels) | `platformer.courseGraph { world }` → `{ places, links }`; one junction's atom and label: `platformer.junctionAtom`, `platformer.junctionLabel` |
  | `CourseForWorld(Core, World, Platformer, Traversal, LevelCount)` (LevelCount nullptr: undefined) | `platformer.forWorld { world, platformer, traversal, levelCount? }` (send `platformer: null` / `traversal: null` for none: absent, the row reads the world's own section; omit `levelCount` for undefined) |
  | `GenerateCourse`, `CourseFromIR` (the copy's internals) | `platformer.generate { world, levelCount?, runnerModes? }`, `platformer.fromIR { platformer, traversal?, world }` |
  | `CourseLevelFacts(Course)`, `StarsFor(Par, Cost)` | `platformer.levelFacts { course }`, `platformer.stars { par, cost }` |
  | `FPlatformerDirector(Course, Kb, Core, Probe)` + `Publish()` | `platformer.director.create { course, probe?, locomotion?, kb? }` → `{ session, published }` (Unreal's copy has no locomotion host: omit `locomotion`) |
  | `IsUnlocked`, `Enter`, `Respawn`, `Hint` (nullptr: none), `Progress`, `Serialize`, `Restore` | `platformer.director.isUnlocked` (`{ unlocked }`), `.enter`, `.respawn`, `.hint` (`{ route: null }`), `.progress` (`{ progress }`), `.serialize` (`{ state }`), `.restore` |
  | `Step(Runner, To)` (the outcome with `movement` reduced to `movementView`) | `platformer.director.step { session, runner, to }` → `{ outcome, probed, orders }`: `outcome.movement` is core's whole `TraversalReport`; the corpus's view is `{ performed, refusal? (when non-empty), mode: affordance.mode, link: affordance.id (when there is an affordance), cost, location }` |
  | `FProbe` | `probe` at create, `platformer.director.host { session, probe }` after |
  | `Traversal().LocationOf(Runner)` (`""`: never registered), `Traversal().Registered(Runner)` | `platformer.director.locationOf { session, runner }` → `{ location }` (null: never put on a level) |
  | `FGenreTraversal` `Register`, `Arrive`, `Traverse` | inside the director: `.enter` registers the runner at the level's start, `.respawn` arrives it, `.step` traverses |
  | `LevelOf(Runner)` (`""`: none) | the runner's `level` in `.serialize`'s `state` (null: between runs) |
  | `Course()` | the binding keeps the course it created the session with |
  | the village save's own reader (`GenreRunBlockRead` for `extensions.platformer`) | `platformer.save.read`, `platformer.save.block`, `platformer.save.blockOf` for a binding that shows the block between saves; the save itself carries it through `save.village.write`/`.read` |

  Re-vendor `conformance/platformer/{course,run,save}.json` (with the world slice above) from
  core at this library's pin and drive each case as `tests/genre_systems_corpus.cpp` does:
  generate as `genre.world.of`, then `platformer.forWorld` (`platformer ?? null`,
  `traversal ?? null`, the case's `levelCount` when it has the key), then
  `platformer.levelFacts`; route as `platformer.route` (the case's `modes` when it has the
  key); stars as `platformer.stars` per `[par, cost]`; a run as `platformer.director.create`
  with `probe` answering each `impassable` link id false (every other link unanswered), each
  step's row with the runner `player` unless named (a `step` shown as `{ ...outcome,
  movement: movementView(outcome.movement), probed }`, the movement key absent when the
  outcome has none), a final `.serialize` and `session.dispose`; a save as the puzzle's, over
  `platformer.save.*` and the platformer run. Exact comparison, key sets included; an
  unknown op or step is an error. `conformance/prolog/mechanic-platformer.json` stays with
  PL.native-prolog-mirror-full (U120(9)).
- **The strategy game, slice 3 of PL.native-genre-rows (Unreal's
  `P9j.unreal.retire-strategy-copy`; U115, U128).** Core's P9j strategy module is the
  `strategy.*` rows (`README.md`, "The genre systems rows: the strategy game"). The retirement
  row binds them in place of the interim copy on unreal main (`8568cf5c`, read only; unchanged
  at `9dac49f4`): `Portable/InsimulStrategy.{h,cpp}` (91 + 880 lines), held to core's strategy
  corpus by its `strategy_corpus` (+ `_negative`). The campaign rows are stateless; the
  director is a session (`strategy.director.create` → `{ session }`; nothing is published until
  `.start` or `.restore`) whose KB is its OWN: `GamePrologEngine` with genre `strategy` on the
  library's native KB, as core's runner builds it. Unreal's copy writes the campaign into the
  game's KB through an `FScopedKb` (`FGenreSystemsSession`'s `StrategyKb`), so its verdicts see
  the game's own `business/1`, `business_out_of_business/1`, `lives_at/2` and
  `residence_of_settlement/2`. Through the rows, pass those as `worldFacts`
  (`strategy.worldFacts { world }`, published at `.start`) or as `kb` (consulted at create):
  either reaches every verdict. With neither, no business trades, so every claim is refused
  `cannot_claim` and every hand `cannot_assign`; a `kb` that adds
  `business_out_of_business(<b>).` takes that business off the board for the KB (the hand
  cases in `tests/cases/bridge-strategy.json` pin all three). A binding whose game rules must
  see the campaign mirrors it into the game's KB as the scoped KB did: first the campaign's own
  facts, `strategy.facts { campaign }` (`strategy_resource/1`, `strategy_trade_output/3`,
  `strategy_adjacent/2`, `strategy_faction/1`, …), and the world facts it is decided over
  (`strategy.worldFacts { world }`, unless the game's KB already holds them), which core's
  director publishes at `.start`/`.restore` but no outcome's `applied` lists; then each
  outcome's `applied` facts (`.start`'s and `.restore`'s carry only the turn, the holds and the
  stock). Core's `IAgentActionHost` is only told (`perform` returns nothing), so no host crosses
  the ABI and none is stated: `.endTurn`'s report carries every `work` order, which the
  binding performs (the copy takes no host either).

  | Unreal's interim copy (`insimul::strategy`) | Row |
  |---|---|
  | `kRuntimePredicates` | `strategy.contract {}` (`runtimePredicates`, `writtenPredicates`; also the area, the authored and world predicates, core's default tables, the pack tuning and the save block's key and members) |
  | `SettlementAdjacency(World)` | `strategy.adjacency { world }` → `{ adjacency }` |
  | `CampaignForWorld(World, Strategy, Tuning)` (nullptr: none) | `strategy.forWorld { world, strategy, tuning? }` → `{ campaign }` (send `strategy: null` for none: absent, the row reads the world's own section; `tuning` absent or null is core's defaults) |
  | `CampaignFacts(Campaign)`, `CampaignWorldFacts(World)` | `strategy.facts { campaign }`, `strategy.worldFacts { world }` → `{ facts }` |
  | `TurnBooks(Campaign, Board)` | `strategy.books { campaign, board }` → `{ books }`. `board` is core's `CampaignBoard`, `{ holders: { <business>: <faction> }, workers: { <business>: [<worker>] } }`, both required: build it from `.serialize`'s state (holders as an object; workers grouped by business). The copy's `TurnBooks(D->Campaign(), *D->Serialize())` (InsimulPlayerGenres.cpp) passes the state's lists, which the row refuses `[invalid-input]` |
  | `ClaimCost(Campaign, Business)` | `strategy.claimCost { campaign, business }` → `{ cost }` (`{}` off the board) |
  | `ControlledSettlements(Campaign, Board, Faction)` | `strategy.controlled { campaign, board, faction }` → `{ settlements }` |
  | `FStrategyDirector(Campaign, Kb, WorldFacts)` | `strategy.director.create { campaign, worldFacts?, kb? }` → `{ session }` |
  | `Start`, `Claim`, `Assign`, `Release`, `EndTurn`, `Restore` | `strategy.director.start`, `.claim { faction, business }`, `.assign { faction, worker, business }`, `.release { faction, worker }`, `.endTurn` (core's `TurnReport`), `.restore { state }`: each answers core's outcome, its refusal a value |
  | `HolderOf(Business)` (`""`: nobody) | `strategy.director.holderOf { session, business }` → `{ holder }` (null: nobody) |
  | `Stockpile`, `Controls`, `Victory`, `Progress`, `Turn`, `Serialize` | `strategy.director.stockpile` (`{ stockpile }`), `.controls` (`{ settlements }`), `.victory` (`{ victory }`), `.progress` (`{ progress }`), `.turn` (`{ turn }`), `.serialize` (`{ state }`) |
  | `Campaign()`, `Started()` | the binding keeps the campaign it created the session with; started is whether its `.start` or `.restore` answered `ok` |
  | `Workers()` (worker → business) | `.serialize`'s `state.workers` (`[worker, business]` pairs, by worker) |
  | the village save's own reader (`GenreRunBlockRead` for `extensions.strategy`) | `strategy.save.read`, `strategy.save.block`, `strategy.save.blockOf` for a binding that shows the block between saves; the save itself carries it through `save.village.write`/`.read` |

  Re-vendor `conformance/strategy/{campaign,run,save}.json` (with the world slice above) from
  core at this library's pin and drive each case as `tests/genre_systems_corpus.cpp` does:
  generate as `genre.world.of`, then `strategy.forWorld` (`strategy ?? null`, `tuning ??
  null`), `strategy.facts` and `strategy.worldFacts`; adjacency as `genre.world.of` then
  `strategy.adjacency`; books as `strategy.books` (the case's `board`, else
  `{ holders: {}, workers: {} }`); claimCost as `strategy.claimCost` per business; controlled
  as `strategy.controlled` per faction of the campaign; a run as `strategy.director.create`
  (`worldFacts ?? []`), each step's row with the faction the campaign's `playerFaction` unless
  named (`holder` is `.holderOf`, `controls` answers `{ settlements }`, shown as `controls`), a
  final `.serialize` and `session.dispose`; a save as the puzzle's, over `strategy.save.*` and
  the strategy run. Exact comparison, key sets included; an unknown op or step is an error.
  `conformance/prolog/mechanic-strategy.json` stays with PL.native-prolog-mirror-full
  (U120(9)).
- **The genre pieces, slice 4 of PL.native-genre-rows, the row's last (Unreal's
  `P9j.unreal.retire-genre-pieces-copy`; U115, U128, U103).** Core's P9j genre pieces
  (`src/genre-systems/genre-pieces.ts`), the taxonomy's piece kinds (`src/archetypes/taxonomy.ts`),
  the binding walk's genre piece leg (`src/editor/binding/archetypes.ts`) and the build plan
  (`src/genre-systems/build-plan.ts`) are the `genrePieces.*` rows (`README.md`, "The genre
  systems rows: the genre pieces"). The retirement row binds them in place of the interim copy on
  unreal main (`9dac49f4`, read only; unchanged at `a8fa0b0b`): `Portable/InsimulGenrePieces.{h,cpp}`
  (96 + 1,158 lines), held to core's two corpora by its `genre_pieces_corpus` (+ `_negative`).
  Every row is stateless. Which genre places which module is the rows' own module activation
  (core's `resolveActiveModules`, the same table `modules.table` answers), so the copy's
  `FModulesOf` resolver has no counterpart to pass: a binding sends the genre id.

  | Unreal's interim copy (`insimul::genrepieces`) | Row |
  |---|---|
  | `ModulesFromActivation(ActivationTable)` (the resolver over `genre-activation.json`) | none needed: every row takes `genre` and resolves it through core's `resolveActiveModules`; `modules.table` answers the table and `modules.activate { genre }` one genre's bundle, for a binding that still shows them |
  | `PieceKinds()`, `kModules` | `genrePieces.contract {}` → `kinds` (each `{ module, kind, archetype, variants, source }`, `variants` a list or `"segment"`), `modules`; also `definitions`, `placement`, `anchorTables`, `settleStepM`, `settleDirections`, `groundModules`, `groundMarginM` |
  | `PieceKind(Kind, Module)` (Module nullptr: any) | `genrePieces.kind { kind, module? }` → `{ kind }` (null: none). Omit `module` for any module; a `module` of null matches none, as core's `undefined`/`null` differ |
  | `IsVariant(Spec, Variant)` | `genrePieces.isVariant { spec, variant? }` → `{ allowed }` (`spec` one of the contract's `kinds`) |
  | `Archetype(Module, Kind, Variant)` | `genrePieces.archetype { module?, kind?, variant? }` → `{ archetype }` (`""` when refused) |
  | `ArtSlots(Module)` (in `KindsFor`) | `genrePieces.artSlots { module }` → `{ artSlots }` |
  | `DeriveArchetype(Piece)` (also `InsimulGenrePieceRoute`'s `Route` and `InsimulGenreBuildPath`'s `PlacedPieces`) | `genrePieces.deriveArchetype { piece }` → `{ archetype }` |
  | `ModulesFor(Resolve, Genre, Out)` (false: unknown) | `genrePieces.modules { genre }` → `{ modules }` (null: unknown) |
  | `KindsFor`, `KeyFor`, `PiecesFor` | `genrePieces.kinds { genre }`, `genrePieces.key { genre, kind, variant? }`, `genrePieces.for { genre, course?, puzzle?, campaign? }`: each answers core's whole value, its refusal a value (`{ refused }`, `{ refused, module }`). A definition is given when its key is present; send none for a module the genre does not place |
  | `IdSegment`, `PieceId`, `CoursePieces`, `PuzzlePieces`, `CampaignPieces` (internal) | `genrePieces.idSegment { ref }`, `genrePieces.id { module, kind, refs }`, `genrePieces.course { course }`, `genrePieces.puzzle { puzzle }`, `genrePieces.campaign { campaign }` |
  | `Collect(GenrePieces)` | `genrePieces.collect { genrePieces? }` → `{ entities }` (omit `genrePieces` for a world with none) |
  | `Stamp(GenrePieces)` | `genrePieces.stamp { genrePieces? }` → `{ entityLists, genrePieces }` (`genrePieces` null when absent: the world does not gain one) |
  | `BuildAnchors(World, Course, Puzzle)` | `genrePieces.anchors { world?, course?, puzzle? }` → `{ anchors }` |
  | `PlacePieces(Resolve, Genre, Pieces, Anchors)` | `genrePieces.place { genre, pieces?, anchors? }` → core's plan or `{ refused }` |
  | `BuildPlan(Resolve, Genre, World, Course, Puzzle, Campaign)` | `genrePieces.plan { genre, world?, course?, puzzle?, campaign? }` |
  | `SettleOffset(N)` | `genrePieces.settleOffset { n }` → `{ offset }` |
  | `BuildGround(...)` | `genrePieces.ground { genre, world?, course?, puzzle?, campaign? }` → `{ genre, ground, pieces, unplaced }` or the refusal |
  | — (the level's villagers; `P9j.unreal.build-path`, PL.native-bundle-core-r3) | `genrePieces.levelVillagers { genre, ground?, villagers? }` → `{ genre, grounded, ground, villagers, unplaced }` or `{ refused }`, then, each time one of them is sent anywhere, `genrePieces.levelConfine { genre, ground?, at, to }` → `{ to, held, reason? }` or `{ refused }` (below) |
  | `WriteBuildPlan(World, Plan)` | `genrePieces.write { world, plan }` → `{ world }` (`plan` a `.plan` or `.ground` answer as given: a grounded plan writes `entities.genreGround`, an ungrounded one removes it) |

  **`InsimulGenreBuildPath.cpp`** (95 lines) composes ports and keeps no rule: its `Plan` builds
  the definitions the genre's modules need (`puzzle.forWorld`, `platformer.forWorld`,
  `strategy.forWorld` over the world's own sections, slices 1–3), then `genrePieces.plan` (or
  `genrePieces.ground`, which the build should prefer since PL.core-recipe-plan-ground: it states
  the ground the pieces stand on and reports every piece off it), then `genrePieces.write`; its
  `PlacedPieces` reads the written world's `entities.genrePieces` with a position, keyed by
  `genrePieces.deriveArchetype`. Its `ModulesFor` is `genrePieces.modules`, and its
  "a course needs libinsimulcore" error goes away: every step is now a row.
  **`InsimulGenrePieceRoute.cpp`** (363 lines) is ATELIER's route (`P9j.unreal.retire-genre-piece-route-copy`),
  not core's: only its `DeriveArchetype` is a genre piece rule, and it is `genrePieces.deriveArchetype`
  above. Its other core helpers from `src/archetypes/taxonomy.ts` are rows since
  PL.native-archetype-key-rows: its `Parse` is `archetypes.parseArchetypeKey` (`{ parsed }`, null
  where `Parse` answers false), its rule match `archetypes.matchArchetypeKey` (`{ matches }`) and
  its `ArchetypeSpecificity` `archetypes.archetypeSpecificity` (`{ specificity }`: 2N exact, 2N-1
  wildcard or ancestor, -1 no match; the six values `test_atelier_kinds_corpus.cpp` states are
  among `tests/cases/bridge-archetype-keys.json`'s steps), so `LegalSegment`, `FParsed`, `Parse`,
  `Prefix` and the score can go. `RuleFor`'s tie rule (the earlier rule keeps a tie) is the
  caller's ranking over those scores, as core leaves it to each binding layer. Atelier's kit
  profiles, licences and entries are atelier's to state.

  Re-vendor `conformance/genre-pieces/{kinds,build-plan}.json` from core at this library's pin
  and drive each case as `tests/genre_systems_corpus.cpp` does, every input member passed when
  the input has it (an absent member stays absent): kinds as `genrePieces.kinds`, key as
  `genrePieces.key`, pieces as `genrePieces.for`, collect as `genrePieces.collect` (its
  `entities`), stamp as `genrePieces.stamp`; anchors as `genrePieces.anchors` (its `anchors`),
  place as `genrePieces.place`, plan as `genrePieces.plan`, settle as `genrePieces.settleOffset`
  (its `offset`), ground as `genrePieces.ground`, write as `genrePieces.ground` over `world ??
  {}` then (unless refused) `genrePieces.write` with that plan, answering the written world's
  `entities.genrePieces` and `entities.genreGround`, villagers as `genrePieces.levelVillagers`
  and confine as `genrePieces.levelConfine`. A build-plan input's `{"$fixture": name}` is
  the file's `fixtures[name]` (core's `resolveGenreBuildPlanFixtures`), and the file's
  `placement`, `settle` and `ground` tables must be what `genrePieces.contract` states. Exact
  comparison, key sets included; an unknown op is an error.
  **The boundary reads four members wider than core declares, and one argument and its tables as optional**, because core's own corpora
  replay values outside the declared types and pin core's answers to them: a world's settlement
  may omit `id` (the build plan reads settlements by name; every build-plan world, Thistlecombe's
  fixture included, gives none), a course place may omit `position` (no anchor), a course level's
  `goalKind` may be any string (keys the bare goal), and the binding walk's piece `module` may be
  any string (unbound); `genrePieces.place`'s `anchors` may be absent (no tables), and since the
  6a2b0d1 pin so may any one of its eight tables (read as empty, as core reads it: core's own
  junction-spacing and gap cases give only `places`, or `places` and `links`). A table given null
  is still `[invalid-input]`.
- **What changes at the 6a2b0d1 pin** (PL.native-bundle-core-r5; U164(5), U171, U176(3), U181). Rebuild
  the native dist from this library, and re-vendor core's `packs/` and `conformance/` from core at
  6a2b0d1, not from here. It carries U164(5)'s six core fixes, PL.core-audio-cue-keys,
  PL.core-save-built-level and the seven slices of PL.core-cleanup-r5. One row is new,
  `props.vehicle.pass` (664 rows), and these answers change:
  - **`genrePieces.*`:** pieces on one point settle 2 m apart, not 1 m (`settleStepM` 2,
    `genrePieces.settleOffset` doubles), a junction's pieces keep a stated 2 m gap from every
    piece standing, a gap holds its slot (no piece settles on a jump's midpoint), and the ground
    under them grows with them. `genrePieces.place` also reads an anchor table that is absent as
    empty (above). The build-plan corpus has 94 cases (84 at b67a459).
  - **`props.vehicle.*`:** `park` takes `parked`; `pass` is new; the contract states
    `vehicleClearM` (5 m) and a seventh deviation, `vehicles-kept-clear`.
  - **`weather.apply`:** one `advanceTo` announces once, for the sky it ends on (item 6 above).
  - **`quest.lifecycle.*`:** a counted word is a fact,
    `objective_word_used(Player, Quest, Index, Word)` (Index the objective's position, as in
    `objective_complete`), stated after its `objective_progress`, by the word's lower case
    (core's `wordRule`), so a word used again in any case counts nothing; a word a load restores
    stays used.
    `quest.lifecycle.contract` states 8 predicates and 20 refusal codes (`bad_word`, which only
    core's restore answers). 8 earlier sessions answer the new facts.
  - **`quest.hydrate`:** it reads only the facts core's engine loads: a fact spelled in a `%` or
    `/* */` comment, or inside quoted text, is not read, and an objective's order, locks and details
    are read only where Prolog reads them. `collect_vocabulary`'s `targetWords` and a pronunciation
    objective's `minAverageScore` and `hints` come back. hydration-cases.json has 37 cases (25).
  - **`packs.compose`:** combat needs inventory only for loot drops (PL.core-genre-inventory-chains),
    so a fighting game with loot drops off no longer brings inventory in (and one whose recipe
    presets them off while the game switches them on has another activation), and a recipe's preset
    offers what its offers need (`offered` gains `inventory` on the platformer and strategy presets
    and five more cases on the platformer recipe). 12 of
    composition.json's 132 cases answer differently from b67a459's composer; 10 are new. The
    manifests of audio, combat, quests, saves, time-weather and vehicles changed (44, as before).
  - **`audio.footsteps.contract`:** `terrain.texture.cobble` and `terrain.texture.square` step on
    stone.
  - **`save.village.write` and `.read`:** a quest session's word facts are carried exactly (two new
    cases).
  - **Replay** composition.json (132) through `packs.compose`, village-state.json (428 of 444),
    lifecycle.json (153 of 273), vehicle-placement.json (41, `pass` through `props.vehicle.pass`),
    build-plan.json (94), hydration-cases.json (37) through `quest.hydrate`, and progression.json's
    `advances` (5) through a weather session, as `emit-bridge-cases.mjs` does.
  - **Not answered here, so name and count these cases:** lifecycle.json's `restore` (120),
    village-state.json's `questLoad` (16), talk-npc.json's `conversation` (3) and `uncompletable`
    (11); and in audio/cues.json, which is vendored, every op but the footsteps': `ambient` (48),
    `ambientIssues` (8), `ambientRun` (7), `music` (27), `musicRun` (4), and the new
    `thunderRun` (7), `doorSound` (11), `eventSound` (30), `attackSound` (10) and `menuSound` (9)
    of PL.core-audio-cue-keys. No row answers any of these files, none of them vendored:
    `saves/save-level.json` (42, new: PL.core-save-built-level's read, load, runtime load and
    round trip), `actions/conversion-cases.json` (18, new), `actions/hydration-cases.json` (10),
    `combat/loot-drops.json` (14), `packs/params.json` (111), `packs/cases.json` (402), the
    conversion half of `quests/conversion-cases.json` (78), `gathering/hotspots.json` (7),
    `time/time-facts.json` (10), `metadata/quoted-names.json` (8), `quests/markers.json` (30) and
    `camera/modes.json` (125). `time/clock.json` (57) isn't vendored either, although the
    `clock.*` rows run its class. Replay them all from core at 6a2b0d1.
- **What changes at the b67a459 pin** (PL.native-bundle-core-r4; U150(5), U166, U169). Rebuild the
  native dist from this library, and re-vendor core's `packs/` and `conformance/` from core at
  b67a459, not from here. No row is new, but these answers change:
  - **`packs.compose`:** a village game (no recipe, and a world that Living world would keep the
    settings of) now has `shops`, with the packs shops needs (PL.core-village-shop). The packs
    `time-weather` and `audio` are now authored (`authored`, `version`), and `construction`,
    `herbalism` and `woodcutting` join the catalog: 44 manifests and 122 composition cases.
    `time-weather`'s manifest also declares its module, `weather`. If the game's own choices bring
    the pack in, `weather` joins the activation. If a world's `enabledModules` leaves `weather`
    out, the answer has a `world-modules-pack-outside` note.
  - **`quest.lifecycle.apply` and `quest.completion.apply` (`handleGameEvent`):** a `talk_to_npc`
    with an `npcName` and no `npcId` is completed only by a talk whose NPC is that exact name.
    Before, any talk completed it. `quest.lifecycle.contract`'s `refusalCodes` goes from 13 to 19.
    Only core's restore answers the six new ones, and it has no row.
  - **`quest.markers`:** that same objective, with no location, goes from `active_objective` to
    null in `locations`, because its NPC's own marker shows it. An NPC named in `npc('…')` is found by
    its whole name, even with an apostrophe, a bracket or an escaped backslash in it.
  - **`quest.minimapMarkers`:** place names in `location('…')`, `merchant('…')` and
    `settlement('…')` are read the same way.
  - **`quest.hydrate`:** it answers as core's hydrator does at the pin: an `npcName` beside an
    `npcId`, text with escapes, old `objective('talk_to(…)')` goals that keep their NPC, word
    lists, badly formed goals (which no longer loop forever), and quoted text with U+2028 or
    U+2029. It also answers `itemRewards`, `skillRewards`, `unlocks` and `failureConditions` when
    a quest has them. **Any engine goal parser with core's old `)` loop must be fixed before it
    replays `goal_unmatched_bracket` or `goal_badly_formed`** (Unreal's `ParseGoalArgs`, whose
    text after an unmatched `[` needs fixing too). Never run those two cases on a library built
    before this pin.
  - **`save.village.write` and `.read`:** they carry `gameState.questTimes`, as
    `currentState.quests.completedTimes`. An engine that passes `questTimes` to the row must not
    also run its own writer for them.
  - **A KB that loads core's helper program** has one more `objective_complete/3` clause, for
    `talk_to('', N)`.
  - **Replay** hydration-cases.json (25) through `quest.hydrate`, and talk-npc.json's
    `location_markers` (3) and `npc_markers` (9) through `quest.markers` and its `minimap_markers`
    (7) through `quest.minimapMarkers`, as `emit-bridge-cases.mjs` does. Replay village-state.json
    (426 of 437) and lifecycle.json (149 of 229) through their rows, and composition.json (122)
    through `packs.compose`.
  - **Not answered here, so name and count these cases:** lifecycle.json's `restore` (80),
    village-state.json's `questLoad` (11), and talk-npc.json's `conversation` (3) and
    `uncompletable` (11). Nor does a row answer any of `packs/params.json` (109),
    `packs/cases.json` (396), `gathering/hotspots.json` (7), `time/time-facts.json` (10),
    `actions/hydration-cases.json` (5), `metadata/quoted-names.json` (8), `quests/markers.json`
    (30), `camera/modes.json` (125), or the conversion half of `quests/conversion-cases.json`
    (47). None of those files is vendored. `time/clock.json` (57) isn't either, although the
    `clock.*` rows run its class. Replay them all from core at b67a459.
- **Queue run 28's packs and the level's villagers, from the ea57ec4 pin**
  (PL.native-bundle-core-r3; U150(1), U151). Rebuild the native dist from this library, and
  re-vendor core's `packs/` and `conformance/` from core at ea57ec4, not from here.
  - **The packs** (`P2`, `P3`, `P6`, `P7`, `P8` and `P9h.unreal.pack`): 13 more manifests
    (hud, camera, controls, quests, menus-settings, onboarding, map, interiors, narrative,
    reading, photo-mode, dungeon-runs, language-assessment; 39 in all) and 79 composition
    cases through `packs.compose`. Earlier answers changed only where a pack they install is
    now authored (`authored`, `version`). Two axes: see **Packs** above.
  - **The level's villagers** (`P9j.unreal.build-path`; core's PL.core-recipe-level-villagers,
    U132(2), U133(2)). A level built from its recipe brings in only the villagers whose
    standing spot has stated ground under it. Ask `genrePieces.levelVillagers` once, with
    `ground` the `genrePieces.ground` answer's (or the written world's
    `entities.genreGround`) and each villager `{ id, spot }`, `spot` in WHOLE MILLIMETRES on
    the IR ground plane, as core's npc-life kernels report a point (a fraction is
    `invalid-position`, and the row rounds nothing). Spawn the answer's `villagers` and no others; report its
    `unplaced`. Then ask `genrePieces.levelConfine { genre, ground, at, to }` for EVERY point
    a villager is sent to (a routine's next spot, a wander, a patrol or a put-back point),
    `at` where it stands now, and send it to the answer's `to`: a held one stays where it
    is. `off-ground` as a `refused` value means it was never brought in. Invent no ground
    and float nobody. Replay build-plan.json's `villagers` (13) and `confine` (14) cases.
  - **Not answered here:** core's `conformance/packs/cases.json` (302 cases, the manifest
    validator) and `conformance/camera/modes.json` (125 cases, the camera modes and the
    control table). No row reaches either and neither is vendored, so replay both from core
    at ea57ec4.
- **Run 22's cases, from the 45409ed pin** (PL.native-bundle-core-r2; U124, U126). What
  each Unreal cell binds, and what it does not get here:
  - **One E press, one object** (`P6.unreal.interact-press`; core's
    PL.core-interact-pick-precedence, U118(4)). A press is three calls, in this order, as
    core's `runPress` composes them: `props.interactables.target` (as before), then, when
    it is not refused, `props.interactables.examinePick { objects, at }` (the language
    world's objects as `WorldObjectIn`, the nearest with a role within 5 m, `<=`;
    `props.contract`'s `examineRangeM`; a target's `ranges` never reach it), then
    `props.interactables.press { target, pick }` → `{ source, id, target, pick,
    shadowed }`. Act on `source`: `interactables` → the target's `action`; `examine` →
    hand `pick` to `promptOnPick`; null → nothing. A pick that lost to another object is
    `shadowed` and raises nothing this press. This replaces the lane's own InteractTarget
    then `lg::ExaminePick` choice; replay `conformance/props/interactables.json`'s 8
    `press` cases as `tests/props_corpus.cpp` does (per stand: the stand's fields over
    the case's, less its `objects` and `name`; its `objects`, else the case's).
  - **A stand with no y** (U126). Inside an interior (`interior`, core's
    PL.core-interior-interact-target) a candidate is in reach only from its own floor
    (`floorBandM` 1.5, `<`). These rows add no `y` to `at` and default none to 0, and
    core reads a `y` that is absent or not a finite number as on every candidate's floor.
    That reading is stated as data by `props.interactables.contract` →
    `{ standWithoutY: { y: "not_added", floor: "every" } }`. So: send the capsule's
    height when the player has one, and send NO `y` (never 0) when the binding has none:
    under an upstairs chest, a stand with no `y` opens it while one at `y` 0 gets the
    exit. Two of core's interactables stands omit `y`; replay them as given.
  - **Load refusals** (`P1.unreal.load-refusals`; core's PL.core-load-refusal-codes,
    U124(1), U126(2)). Report a refused Load's code as `saves.slots.apply` op `finished
    { ok: false, refusal: <code> }`: core maps every string to `invalid_format` with
    `SLOT_MESSAGES.invalid_format`, the stated codes (`wrong_world`, another world's save;
    `wrong_runtime`, another runtime's; the checked read's `wrong_version`,
    `unregistered_extension`, every `unreadable_*`) and every other string alike
    (`not_this_game`, '', a bare `unreadable_`). Outside a session,
    `ui.loadRefusal { refusal }` → `{ outcome, message }` answers the same mapping;
    render with `ui.saveSlots`. A value that is not a string names no refusal (outcome
    null, message ''). Retire `NotThisGameMessage`: no engine words its own message.
    `cases/core-ui-save-slots.json` carries core's 20 `load_refusals`.
  - **Grammar objectives** (`P9h.unreal.grammar-objective-type`; core's
    PL.core-grammar-objective-type, U120(4)). `quest.completion.*` normalizes
    `practice_grammar`, `grammar_drill`, `grammar_pattern`, `grammar_activities`,
    `grammar_practice`, `conjugation` and `conjugate` to `grammar`, counted by
    `trackEvent { type: "grammar_demonstrated", patternCount }` toward `requiredCount`
    (default 2), never by words; `quest.waypoints` sends a grammar objective to the
    nearest NPC. Core's own cases are in `conformance/quests/lifecycle.json` (op
    `session`, step `use_grammar`) and `markers.json`, which this library does not
    vendor or run; replay them through the binding's own quest runner.
  - **Container y** (`P7.unreal.container-y`; core's PL.core-container-y-ground-relative,
    U120(2)). A placed container's IR `y` is an offset above the ground at its own
    unsnapped x/z (0 on the ground; negative clamped to 0; non-finite 0). That is core's
    scene placement (`src/editor/scene/placement.ts`), which no row of this library
    reaches: bind it against core's `conformance/editor/ground-relative-height.json`
    (`containerCases`) in the engine's own placement.
  - **The skill KB sees the live facts** (core's PL.core-skill-kb-live-facts and
    PL.core-skill-kb-rule-head-facts). A host that LAYERS opens `skill.kb.open { program,
    skills, trees, tuning }` and sends each fact the game asserts or retracts in play
    (`skill.kb.assert` / `.retract { fact }`), each Load (`skill.kb.load {
    currentState }`), and asks `skill.kb.canUnlock` / `.unlock`; a Save writes
    `skill.kb.savedFacts` as `currentState.prologFacts`. A host that RECOMPOSES consults
    `skill.kb.compose { pack?, world, facts }` over `skill.kb.liveFacts { prologFacts }`'s
    clauses. A fact naming a skill pack rule head (`can_unlock/2`, `skill_goal_met/2`, …)
    is `skill_owned` and never live. Replay `conformance/progression/skills.json`'s
    `compose` and `kb` cases as `tests/progression_corpus.cpp` does.
- **Save slots: the disk can change under the session since the 72c658c pin**
  (core's PL.disk-changed-step). When the save files change outside the game,
  send the new listing as `saves.slots.apply` op `disk_changed { slots }` (the
  `SlotLoadResult[]` a create takes; null for none). Its result's `disk` says what
  changed; when the active slot changed or went, core clears it so autosave never
  writes over the outside change, and the indicator says so. Refused `busy` or
  `confirm_open` as a value: list again once the session is free. Re-vendor
  `conformance/saves/slots.json` (147 cases) and `conformance/ui/title-flow.json`
  (57) to pick up the new cases.
- **Save slots: `quickSlot` is 1-based since the eff846a pin** (core's
  PL.quick-slot-one-based). A character or pack config that states
  `quickSlot: 0` (the old "Slot 1") is now refused `quick_slot_out_of_range`, and
  F5/F9 answer that refusal and write nothing: state `1`. The resolved `config`'s
  `quickSlot` is still the session's 0-based index.
- **Layout: one more op.** Core f9aef13 added `startClearOutline` to `LAYOUT_OPS`
  (PL.start-clearance, U78): the `layout.startClearOutline` row answers it, and
  `Tests/layout_corpus_ops.h` needs the matching entry when Unreal re-vendors
  `conformance/layout/settle.json`.

## Unity

- `scripts/fetch-native.sh` already copies `libinsimulcore`; re-fetch from a
  build of this branch. `Runtime/CoreBridge/InsimulCore.cs` is already a generic
  JSON-in/JSON-out handle and needs no change for the new rows.
- Add one C# translation site per phase (UnityEngine-free where it can be, as
  `Runtime/Prolog/` is): P1 the save system (unwired today) onto `save.*` and
  `ui.saveSlots`; P2 the HUD/notifications/pause (live but engine-local today —
  move the decisions onto `ui.notifications.*`, `ui.pause.*`, `quest.waypoints`'
  compass and `quest.minimapMarkers`); P3 `ui.journal.*`, `quest.completion.*`,
  `quest.markers`; P4 `clock.*`, `weather.*`.
- `Editor/Connect/InsimulEmbedProtocol.cs`, `Runtime/Mechanics/InsimulMechanicSurface.cs`
  and `InsimulModulePacks.cs` say the bridge carries five methods and no packs; with
  this library `prolog.packs` returns the pack text, so `InsimulModulePacks` can stop
  vendoring the packs as game data (its own comment names that as the reason).

## Babylon

- Babylon does not use `libinsimulcore`: its game imports `@insimul/core` as
  TypeScript. Its binding is therefore "call the same core function each row
  wraps" — the "Core behind it" column of the table — so the browser and the
  native engines run one implementation. The rows add no rule of their own (the
  enumeration checks only refuse what core's TypeScript types already forbid), so
  Babylon's call site takes core's answer as it is — `save.decode` /
  `save.migrate`'s outcome included.
- Its corpus runner (vitest) can execute `corebridge/vendor/core/cases/` against
  core directly only through a thin shim mapping each `call` to the core function
  in the table; that shim is Babylon's to write if it wants this gate.

## Godot

- Godot still ships its own fork of the bridge (`gdextension/corebridge/`, core
  `44ea906`, 47 methods). Repointing it at this library is its own task, because
  the two tables differ:
  - **Only in Godot's fork**: the band-120 mechanic rows (`combat.*`,
    `stamina.*`, `perception.*`, `traversal.*`, `skill.*`, `equipment.*`,
    `routine.*`, `mechanic.dispose|sessions|modules`), its conformance runners
    (`prolog.run`, `conformance.run`, `conformance.areas`) and its save projection
    (`save.newGame`, `save.capture`, `save.restore`, `save.summary`). Repointing
    without porting those (they are P9 and Godot-template concerns, outside this
    component) would break Godot's mechanic surface.
  - **Same name, different shape**: Godot's `save.migrate` takes and returns
    `save`, this library's takes and returns `saveFile` (core's own field name in
    the envelope); Godot's `save.rules` adds `unregisteredKeys`. Godot's GDScript
    views must adapt when they switch.
  - **Same semantics**: `modules.activate`, `modules.table`, `prolog.packs` were
    carried over unchanged.
- Godot's `insimulcore.h` copy is still diff-identical to this one.
- **Camera modes, the running camera and the control table (Godot's
  PL.godot-camera-mode-selection, after PL.native-camera-mode-rows; U241(2),
  U243(3)).** Rows by these names, and no other: `camera.modes.select`,
  `.selectGame`, `.parameters`, `.fov`, `.contract`; `camera.session.start`,
  `.step`; `camera.controls.table`, `.action`, `.conflicts` (README.md "The camera
  mode rows"). A binding reads them in this order:
  1. **At spawn**, `camera.modes.select { configMode, policy, worldPerspective,
     worldPlayerCamera, gameMode, offered, playerSetting }` with the recipe's
     `genreConfig.cameraMode` and camera policy, the world's
     `meta.cameraPerspective` and `player.camera`, the game's own pick (Godot:
     the `camera_view` export, else the `insimul/player/camera` setting, resolved
     between the two first), the game's offered list (Godot's "third person off"
     is `offered: ['first_person']`) and the player's setting. Godot's own
     merge (export > setting > world > route default > first) is retired for
     the answer's `mode`, `offered` and `canToggle`; its `notes` are the
     warnings. A shooter world plays `first_person`; isometric, top-down,
     side-scroll and fighting worlds play their genre's view with no toggle.
  2. **The rig** from `camera.modes.parameters { mode, overrides }` (the camera
     pack's per-mode parameters as `overrides`): Godot sets the vertical field of
     view (`fov.axis` vertical as stated; `camera.modes.fov` converts Unreal's
     horizontal one), pitch is `rotation.x` with + looking up, a fixed yaw is in
     the IR's frame (watch Godot's −Z forward against the IR's +Z yaw), and the
     movement frame is the one `camera.movement.move` maps the input into.
     Each overhead mode then gives `camera.movement.occluders` (what to hide
     per frame), `camera.movement.sideView` (side-scroll and fighting) and
     `camera.movement.buildingSolid` (the solids) their caller.
  3. **While playing**, `camera.session.start` with the selection, then one
     `camera.session.step { state, event }` per toggle (V / right stick
     press), settings change, photo mode in or out and conversation start or
     end, keeping the answer's `state`; `transition` says cut, ease
     (`camera.modes.contract` `transition`) or blend (`dialogueFraming`). Nothing
     of it goes in a save (core keeps none); a load starts a new session from
     the selection.
  4. **Input**: the project's InputMap from `camera.controls.table` (each
     action's keys, chords, pointer and gamepad positions per context); a
     rebinding screen checks a candidate table with `camera.controls.conflicts`
     and resolves a press with `camera.controls.action` when the table is the
     game's own.
