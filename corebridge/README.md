# `libinsimulcore` — running `@insimul/core` from a native engine

This directory is the answer to the question the whole unification program hung
on: **how does a C++/C#/GDScript engine run 19,000 lines of TypeScript?**

The answer (`RUNTIME_CORE_ADOPTION.md` §4.5) is *not a language*. It is a **C
ABI** — `include/insimulcore.h`, five functions, opaque handle, JSON in, JSON out
— shaped exactly like `libinsimul`'s ABI, which Godot, Unity and Unreal already
consume successfully. Behind that ABI runs core's TypeScript inside an embedded
**QuickJS** today, and a Rust port later if it is ever funded, *without any
adapter noticing the difference*.

Zero lines of core are re-implemented here. TypeScript stays the single
semantics authority.

## Why it is in this repo

It was built in `insimul-godot/gdextension/corebridge/`, because the tasklist
that built it (100) had that repository as its worktree. That was always
temporary. The corollary it recorded is the reason this directory now exists:

> **Do not invent a second mechanism.** If Unity needs core, it P/Invokes
> `libinsimulcore`. If Unreal needs core, it links `libinsimulcore`. The bridge
> is built once, not three times.

A bridge that lives inside one engine's plugin gets forked by the second engine
that needs it. Promoting it here — beside `libinsimul`, built by the same CMake,
packaged by the same `scripts/package.sh` — is what makes "built once" true
rather than aspirational.

**`insimulcore.h` moved byte-for-byte.** It is the contract three engines bind,
and a header that forks between repositories is the exact failure this move
prevents; so the copy here is `diff`-identical to the one in the Godot plugin,
including its closing paragraph about where the bridge "should eventually live".
That paragraph is now satisfied by this very directory, and it will be dropped
when the Godot plugin stops carrying its own copy — which is a change in *that*
repository, with its own tasklist. Leaving both briefly is safer than breaking a
working adapter from outside it.

## The stack

```
engine host              Godot GDScript / Unity C# / Unreal C++
   │  Dictionary → JSON      ← the ONLY place engine types are translated
engine wrapper           e.g. Godot's gdextension/src/insimul_core.{h,cpp}
   │  C ABI                  insimul_core_call(h, "radiant.generate", json)
libinsimulcore           src/insimulcore.c  =  QuickJS + the vendored core bundle
   │  JS → C                 __insimul_prolog_{create,consult,query,destroy},
   │                         __insimul_sha256_hex (core's save-envelope hash)
libinsimul               Trealla, natively linked (../include/insimul.h)
```

Dependencies run one way only: adapters depend on core. Core gains no knowledge
of any engine, and this repository gains no edge into `packages/core` beyond
vendored artifacts (the bundle and the case corpus derived from it, here; the
Prolog and radiant corpora in `../conformance/`).

## Why the Prolog seam is wired to the native engine

Core's `createPrologEngine()` dynamic-imports `WasmPrologEngine`, which
instantiates libinsimul/Trealla compiled to **wasm32**. QuickJS has no
WebAssembly — and even if it did, wrapping a wasm build of an engine this
library already links natively would be absurd.

So the bundler resolves core's `../prolog/prolog-engine` import to
`js/host-prolog-engine.js`, an adapter-owned module implementing the same seam
over libinsimul's C ABI. **Core's source is never patched**; only the resolution
of its seam import changes, which is what a seam is for. The contract amendment
that would make this explicit (an injectable engine rather than a resolver
trick) is `RUNTIME_CORE_ADOPTION.md` §8.

`js/host-prolog-engine.js` therefore has one hard obligation: agree with
`packages/core/src/prolog/wasm-engine.ts` on everything the caller can observe —
`collapseTerm`, the trailing-`.` trim, the 1000-result default. The conformance
corpus is what proves it.

## Layout

| Path | What it is |
|------|------------|
| `include/insimulcore.h` | **The contract.** The one file that must not fork. |
| `src/insimulcore.c` | The QuickJS host: ABI, promise pump, Prolog bridge, the SHA-256 global. |
| `src/insimulcore_sha256.{c,h}` | SHA-256 (FIPS 180-4) for core's save envelope. Internal; not exported. |
| `src/insimulcore_testing.h` | Test-only views (the handle's QuickJS context, its KB table) for this repo's `prolog_engine_cases`. Never shipped, never included by a plugin. |
| `js/entry.js` | **The method table** — one entry per callable method (below). |
| `js/host-sessions.js` | The session table behind every stateful row (`<area>.create` / `<area>.apply`). |
| `js/host-prolog-engine.js` | Core's Prolog seam, implemented over libinsimul. Fact writes go into the held KB where that is provably what a rebuild would hold (PL.native-consult-floor-leak); everything else rebuilds. |
| `js/host-crypto.js` | Core's `crypto` import: `createHash('sha256')` backed by the C host. Anything else throws. |
| `js/host-console.js` | A `console` for QuickJS: records what core logs, prints nothing (`core.diagnostics`). |
| `js/host-text-codec.js` | `TextEncoder`/`TextDecoder` polyfill (byte-for-byte Godot's; core's `identity/kinp.ts` needs one at load). |
| `core-pin.json` | **The input pin**: the core commit and the esbuild version the bundle is built from. |
| `vendor/quickjs/` | QuickJS 2025-04-26, unmodified (see `../THIRD_PARTY.md`). |
| `vendor/core/` | **Generated.** The bundle, its C array, `VENDORED.json` (provenance + sha256 per file), `cases/` (core's corpora transcribed into bridge cases), and core's layout corpora, pack-composition corpus, pack catalog and P9a corpora (`conformance/`, `packs/`) copied byte for byte. Never hand-edit. |
| `tools/vendor-core-bundle.mjs` | Produces `vendor/core/` from the pin, and the `--check` drift guard the `core_vendor` ctest runs. |
| `tools/emit-bridge-cases.mjs` | The transcription of core's corpora into `vendor/core/cases/` (run by the tool above). |
| `tests/cases/` | Hand-written cases for behaviour no core corpus pins yet. |
| `tests/prolog-engine/` | The Prolog seam's own corpus and driver: each step against the rebuild-only oracle, with stated answers and native cost, plus a seeded differential (`prolog_engine_cases`). |
| `tests/README.md` | The case format and the matcher rules both harnesses implement. |
| `ENGINE_BINDINGS.md` | What each engine's binding must add to use this table. |
| `CMakeLists.txt` | The two targets: `insimulcore` (static) + `insimulcore_shared`. |

## The method table

Every method is `insimul_core_call(core, "<name>", "<args JSON object>")` → a JSON
document, or NULL with `insimul_core_last_error()` set (see "Errors"). `core.methods`
returns the names; the `corebridge_cases_js` gate fails if this table and the
bundle's disagree, and both case harnesses fail if a method has no case.

Status: **adopted** = an engine calls it at runtime today; **feature phase** = added
for the Features Round phase named (the loop's `features/PLAN.md` §3: P1 saves, P2 HUD/notifications/pause, P3 quests, P4 clock and weather, P6 inventory and shops, P7 camera, P8 title, P9 genre systems), no
engine binds it yet; **parity** = exists for an engine's comparison gate, not for a
game; **meta** = about the bridge itself.

<!-- BEGIN METHOD TABLE -->
| Method | Args → result | Core behind it | Status |
|---|---|---|---|
| `core.methods` | `{}` → `{ methods }` (sorted) | — | meta |
| `core.diagnostics` | `{}` → `{ lines: [{ level, text }], dropped }` — what core logged during the previous call | `js/host-console.js` | meta |
| `session.list` | `{}` → `{ sessions: [{ session, kind }] }` | `js/host-sessions.js` | meta |
| `session.dispose` | `{ session }` → `{ disposed }` | `js/host-sessions.js` | meta |
| `radiant.generate` | `{ kb, options: { seed, now, maxQuests? } }` → `{ quests }` | `radiant/radiant-engine` `generateRadiantQuests` | adopted (Godot, Unreal) |
| `radiant.baseTemplates` | `{}` → `{ templates, templateIds }` | `radiant/base-templates` | adopted |
| `quest.hydrate` | `{ content, status? }` → `{ quest }` | `scripts/quest-golden-manifest` `computeHydrationExpected` | parity |
| `quest.radiantTick` | `{ quests, maxOffering, ticks }` → `{ facts }` (a multiset) | `scripts/quest-golden-manifest` `radiantTick` | parity |
| `save.rules` | `{}` → `{ saveFileVersion, envelopeFormat, migrations, extensionKeys }` | `save-file`, `save-file-migrations`, `save-extensions`, `save-envelope` | feature phase P1 |
| `save.integrity` | `{ saveFile }` → `{ integrity }` | `save-envelope` `computeSaveFileIntegrity` | P1 |
| `save.encode` | `{ saveFile, insimulVersion, exportedAt? }` → `{ envelope }` | `save-envelope` `buildSaveFileEnvelope` | P1 |
| `save.decode` | `{ envelope }` or `{ text }` → `{ ok: false, error: { code, message } }` or `{ ok: true, envelope, saveFile, outcome, significant }` | `validateSaveFileEnvelope` then `migrateSaveFileWithOutcome` | P1 |
| `save.migrate` | `{ saveFile }` → `{ saveFile, outcome, significant }` | `save-file` `migrateSaveFileWithOutcome`, unchanged; `significant` = `isMigrationOutcomeSignificant` | P1 |
| `save.village.contract` | `{}` → `{ saveFileVersion, gameStateVersion, extensionKey, playerAgentLocalId, runtimeSlot, positionFrameSlot, villagerSlots, weatherExtensionKey, weatherDirectorKeys, weatherBlockMembers, conversationRowKeys, conversationRecordKeys, conversationMsRange }` | `save-file-game-state` constants, `ai/blackboard` `BLACKBOARD_EXTENSION_KEY`, `save-file` `SAVE_FILE_VERSION` | P1 village-state save (PL.native-village-save-rows; core's P1.core, PL.core-save-conversations-projection) |
| `save.village.write` | `{ save, gameState, options: { worldId, runtime, positionFrame, tick } }` → `{ ok: true, currentState, conversations }` or `{ ok: false, refusal }` | `save-file-game-state` `writeVillageSave` | P1 village-state save (PL.native-village-save-rows; core's P1.core, PL.core-save-conversations-projection) |
| `save.village.read` | `{ save, options: { worldId, runtime? } }` → `{ ok: true, gameState }` or `{ ok: false, refusal }` | `save-file-game-state` `readVillageSave` | P1 village-state save (PL.native-village-save-rows; core's P1.core, PL.core-save-conversations-projection) |
| `save.village.check` | `{ save }` → `{ refusal }` (null: none) | `save-file-game-state` `checkVillageSave` | P1 village-state save (PL.native-village-save-rows; core's P1.core, PL.core-save-conversations-projection) |
| `save.village.ownership` | `{ save, worldId, runtime }` → `{ refusal }`: `wrong_world`, `wrong_runtime` or null | `save-file-game-state` `checkSaveOwnership` | P1 village-state save (PL.native-village-save-rows; core's P1.core, PL.core-save-conversations-projection) |
| `save.village.readRuntime` | `{ save, worldId, runtime }` → `{ ok: true, gameState }` or `{ ok: false, refusal }`: a game's Load | `save-file-game-state` `readRuntimeSave` | P1 village-state save (PL.native-village-save-rows; core's P1.core, PL.core-save-conversations-projection) |
| `save.village.runtimeOf` | `{ save, worldId }` → `{ runtime }` | `save-file-game-state` `saveRuntimeOf` | P1 village-state save (PL.native-village-save-rows; core's P1.core, PL.core-save-conversations-projection) |
| `save.village.positionFrameOf` | `{ save, worldId }` → `{ positionFrame }` | `save-file-game-state` `positionFrameOf` | P1 village-state save (PL.native-village-save-rows; core's P1.core, PL.core-save-conversations-projection) |
| `save.village.belongsTo` | `{ save, worldId, runtime }` → `{ belongsTo }` | `save-file-game-state` `saveBelongsTo` | P1 village-state save (PL.native-village-save-rows; core's P1.core, PL.core-save-conversations-projection) |
| `save.village.runtimeLabel` | `{ runtime }` → `{ label }` | `save-file-game-state` `runtimeLabel` | P1 village-state save (PL.native-village-save-rows; core's P1.core, PL.core-save-conversations-projection) |
| `save.village.agentCurie` | `{ localId, worldId }` → `{ curie }` | `save-file-game-state` `agentCurie` | P1 village-state save (PL.native-village-save-rows; core's P1.core, PL.core-save-conversations-projection) |
| `save.village.timeStateOf` | `{ totalHours, timeScale, isPaused }` → `{ timeState }` | `save-file-game-state` `timeStateOf` | P1 village-state save (PL.native-village-save-rows; core's P1.core, PL.core-save-conversations-projection) |
| `save.village.totalHoursOf` | `{ timeState }` → `{ totalHours }` | `save-file-game-state` `totalHoursOf` | P1 village-state save (PL.native-village-save-rows; core's P1.core, PL.core-save-conversations-projection) |
| `save.village.weather.read` | `{ block }` → `{ ok: true, value }` or `{ ok: false, keys }` | `save-file-game-state` `readWeatherBlock` | P1 village-state save (PL.native-village-save-rows; core's P1.core, PL.core-save-conversations-projection) |
| `save.village.weather.saveState` | `{ session, surfaceWetness? }` → `{ weather }`: a `weather.create` session's sky as the game state carries it | `save-file-game-state` `weatherSaveState` | P1 village-state save (PL.native-village-save-rows; core's P1.core, PL.core-save-conversations-projection) |
| `save.village.weather.restore` | `{ session, gameState }` → `{ surfaceWetness, state, view, issues }`: the saved sky into a `weather.create` session | `save-file-game-state` `restoreWeatherFromSave` | P1 village-state save (PL.native-village-save-rows; core's P1.core, PL.core-save-conversations-projection) |
| `save.village.conversations.read` | `{ records }` → `{ ok: true, value }` or `{ ok: false, keys }` | `save-file-game-state` `readConversationRecords` | P1 village-state save (PL.native-village-save-rows; core's P1.core, PL.core-save-conversations-projection) |
| `save.village.conversations.rows` | `{ stored, records }` → `{ rows }`: the records folded into one row per NPC (unreadable records: `[invalid-input]`) | `save-file-game-state` `readConversationRecords` then `conversationRowsOf` | P1 village-state save (PL.native-village-save-rows; core's P1.core, PL.core-save-conversations-projection) |
| `save.village.conversations.records` | `{ rows }` → `{ records }`: the rows split back, one record per conversation | `save-file-game-state` `conversationRecordsOf` | P1 village-state save (PL.native-village-save-rows; core's P1.core, PL.core-save-conversations-projection) |
| `save.village.conversations.timestamp` | `{ epochMs }` → `{ timestamp }` (null outside the range) | `save-file-game-state` `conversationTimestampOf` | P1 village-state save (PL.native-village-save-rows; core's P1.core, PL.core-save-conversations-projection) |
| `save.village.conversations.epochMs` | `{ timestamp }` → `{ epochMs }` (null unless it writes back to itself) | `save-file-game-state` `epochMsOfConversationTimestamp` | P1 village-state save (PL.native-village-save-rows; core's P1.core, PL.core-save-conversations-projection) |
| `save.runtime.contract` | `{}` → `{ refusedLoadMessage }` | `ui/save-slot-model` `SLOT_MESSAGES.invalid_format` | P1 runtime and interior save (PL.native-runtime-save-rows; core's PL.core-load-refused-message, PL.core-load-refusal-codes, PL.core-interior-save-state) |
| `save.runtime.create` | `{ fresh }` → `{ session, runtimeSave, fresh }`: a runtime save over the host's fresh document | `runtime-save` `new RuntimeSave(fresh)` | P1 runtime and interior save (PL.native-runtime-save-rows; core's PL.core-load-refused-message, PL.core-load-refusal-codes, PL.core-interior-save-state) |
| `save.runtime.apply` | `{ session, ops: [{ op: new_game } \| { op: load, save, options: { worldId, runtime? } } \| { op: save, gameState, options: { worldId, runtime, positionFrame, tick } }] }` → `{ results, runtimeSave, fresh }`; a Load `{ ok: true, gameState }` or `{ ok: false, refusal, outcome, message }`, a Save `{ ok: true, save }` or `{ ok: false, refusal }` | `RuntimeSave` `newGame`, `load`, `save`, `current`, `isFresh` | P1 runtime and interior save (PL.native-runtime-save-rows; core's PL.core-load-refused-message, PL.core-load-refusal-codes, PL.core-interior-save-state) |
| `save.interior.contract` | `{}` → `{ positionToleranceM, defaultFloorHeightM, loadNotes }` | `props/interior-save` constants | P1 runtime and interior save (PL.native-runtime-save-rows; core's PL.core-load-refused-message, PL.core-load-refusal-codes, PL.core-interior-save-state) |
| `save.interior.read` | `{ interiorState }` → `{ interiorState }` (the one shape, or null) | `props/interior-save` `readInteriorState` | P1 runtime and interior save (PL.native-runtime-save-rows; core's PL.core-load-refused-message, PL.core-load-refusal-codes, PL.core-interior-save-state) |
| `save.interior.layoutOf` | `{ interiorState }` → `{ layout }`: `stated` or `seeded` | `props/interior-save` `interiorLayoutOf` | P1 runtime and interior save (PL.native-runtime-save-rows; core's PL.core-load-refused-message, PL.core-load-refusal-codes, PL.core-interior-save-state) |
| `save.interior.layoutSeedOf` | `{ layoutSeed }` → `{ layoutSeed }` (an integer, or null) | `props/interior-save` `layoutSeedOf` | P1 runtime and interior save (PL.native-runtime-save-rows; core's PL.core-load-refused-message, PL.core-load-refusal-codes, PL.core-interior-save-state) |
| `save.interior.stated` | `{ building }` → `{ interiorState }`: what a writer puts in for a player inside | `props/interior-save` `statedInteriorState` | P1 runtime and interior save (PL.native-runtime-save-rows; core's PL.core-load-refused-message, PL.core-load-refusal-codes, PL.core-interior-save-state) |
| `save.interior.framePoint` | `{ position, origin }` → `{ position }` in the interior frame | `props/interior-save` `interiorFramePoint` | P1 runtime and interior save (PL.native-runtime-save-rows; core's PL.core-load-refused-message, PL.core-load-refusal-codes, PL.core-interior-save-state) |
| `save.interior.extentOf` | `{ interior }` → `{ extent }` (`{ width, depth, height }` or null) | `props/interior-save` `interiorExtentOf` | P1 runtime and interior save (PL.native-runtime-save-rows; core's PL.core-load-refused-message, PL.core-load-refusal-codes, PL.core-interior-save-state) |
| `save.interior.isFramePoint` | `{ position, interior }` → `{ isFramePoint }` | `props/interior-save` `isInteriorFramePoint` | P1 runtime and interior save (PL.native-runtime-save-rows; core's PL.core-load-refused-message, PL.core-load-refusal-codes, PL.core-interior-save-state) |
| `save.interior.loadOf` | `{ interiorState, position, rotation?, buildings }` → `{ where, building, interior, frame, position, rotation, note }` | `props/interior-save` `interiorLoadOf` | P1 runtime and interior save (PL.native-runtime-save-rows; core's PL.core-load-refused-message, PL.core-load-refusal-codes, PL.core-interior-save-state) |
| `language.contract` | `{}` → `{ cefrOrder, encounterTypes, encounterHalves, grammarWeaknessMinAttempts, grammarWeaknessRate, grammarMasteryCorrectUses, fluencyMax, fluencyGainMin, fluencyGainMax, bookRefusals, extensionKey, blockMembers, bookKeys, wordKeys, grammarKeys, namingKeys, identificationKeys, promptRefusals, examineRange, identificationTuning, namingTuning, collectionTuning, hoverRefusals, chatRefusals, chatPercentPerWordPerTurn, vocabularySorts, masteryLabels, masteryTones, dueLabel, dueTone, cardInteractions, weaknessMinAttempts, weaknessMinRatePermille, weaknessMax, improvementPermille, weaknessVolumePermille, weaknessConfidencePermille, questCategories, skillDimensions, skillToCategories, learningHistoryStatuses, scaffoldingThreshold, scaffoldingTurns, stretchThreshold, stretchTurns, signalWeights, npcModePercent, hintBehavior, cefrAdvancement, frequencyRanges, textComplexity, questPoolSizes, closeThreshold, phoneticWeight, passScore, baseXp, worldWordRefusals, signRoles, compositionRefusals, commonEnglishWords, listeningPass, storyMinLength, feedbackTypes, pronunciationObjectives, pronunciationDefaultRequired, vocabularyObjectives, vocabularyDefaultRequired, grammarObjectives, grammarDefaultRequired, recentFeedbackMax, patternExamplesMax, languageObjectiveTypeMap, languageRewardTypeMap }` | `language-learning/{progress,language-save,prompt-selector,world-words,reading-writing,chat-metrics,bank-profile,adaptation,pronunciation,quest-feedback}`, `quest-types/language-learning` constants | P9h language (PL.native-language-rows slices 1 to 4; core's P9h.core) |
| `language.book.empty` | `{ language? }` → `{ book }` | `language-learning/progress` `emptyBook` | P9h language (PL.native-language-rows slice 1; core's P9h.core) |
| `language.book.mastery` | `{ encountered, halves }` → `{ mastery }` | `language-learning/progress` `masteryOf` | P9h language (PL.native-language-rows slice 1; core's P9h.core) |
| `language.book.wordView` | `{ row }` → `{ view }` (a row core's save reader cannot read: `[invalid-input]`) | `language-learning/progress` `wordView` | P9h language (PL.native-language-rows slice 1; core's P9h.core) |
| `language.book.findWord` | `{ book, word, language? }` → `{ row }` (null: none) | `language-learning/progress` `findWord` | P9h language (PL.native-language-rows slice 1; core's P9h.core) |
| `language.book.advance` | `{ book, ms }` → `{ book }` | `language-learning/progress` `advanceBook` | P9h language (PL.native-language-rows slice 1; core's P9h.core) |
| `language.book.recordEncounter` | `{ book, encounter }` → `{ ok: true, book, entry, isNew, masteryChanged }` or `{ ok: false, book, refusal }` | `language-learning/progress` `recordEncounter` | P9h language (PL.native-language-rows slice 1; core's P9h.core) |
| `language.book.encounterOfEvent` | `{ event }` → `{ encounter }` (null: not a word event) | `language-learning/progress` `encounterOfEvent` | P9h language (PL.native-language-rows slice 1; core's P9h.core) |
| `language.book.isWeak` | `{ row }` → `{ weak }` | `language-learning/progress` `isWeak` | P9h language (PL.native-language-rows slice 1; core's P9h.core) |
| `language.book.recordGrammar` | `{ book, feedback }` → `{ book, touched, signals }` | `language-learning/progress` `recordGrammar` | P9h language (PL.native-language-rows slice 1; core's P9h.core) |
| `language.book.weakPatterns` | `{ book }` → `{ patterns }` | `language-learning/progress` `weakPatterns` | P9h language (PL.native-language-rows slice 1; core's P9h.core) |
| `language.book.fluencyGain` | `{ fluency, uniqueWords, grammarCorrect, grammarAttempted, turns, targetPercent }` → `{ gain, bonuses }` | `language-learning/progress` `fluencyGain` | P9h language (PL.native-language-rows slice 1; core's P9h.core) |
| `language.book.recordConversation` | `{ book, conversation }` → `{ book, result, signals }` | `language-learning/progress` `recordConversation` | P9h language (PL.native-language-rows slice 1; core's P9h.core) |
| `language.book.setCefr` | `{ book, level }` → `{ book, signals }` | `language-learning/progress` `setCefr` | P9h language (PL.native-language-rows slice 1; core's P9h.core) |
| `language.book.summary` | `{ book }` → `{ language, clockMs, fluency, cefr, conversations, correctUsages, wordsLearned, mastered }` | `language-learning/progress` `bookSummary` | P9h language (PL.native-language-rows slice 1; core's P9h.core) |
| `language.facts.cefr` | `{ facts }` → `{ cefr }` (null: none) | `prolog/player-language-state` `extractPlayerCefrFromFacts` | P9h language (PL.native-language-rows slice 1; core's P9h.core) |
| `language.facts.weakDimensions` | `{ facts, threshold? }` → `{ weak }` | `prolog/player-language-state` `extractPlayerWeakDimensions` | P9h language (PL.native-language-rows slice 1; core's P9h.core) |
| `language.save.block` | `{ book?, collected?, naming?, identification? }` → `{ block }` | `language-learning/language-save` `languageSaveBlock` | P9h language (PL.native-language-rows slice 1; core's P9h.core) |
| `language.save.read` | `{ block }` → `{ ok: true, value }` or `{ ok: false, keys }` | `language-learning/language-save` `readLanguageBlock` | P9h language (PL.native-language-rows slice 1; core's P9h.core) |
| `language.save.blockOf` | `{ block }` → `{ block }`: the stored block (one core's reader cannot read: `[invalid-input]`) | `language-learning/language-save` `readLanguageBlock` then `languageBlockOf` | P9h language (PL.native-language-rows slice 1; core's P9h.core) |
| `language.identification.initial` | `{}` → `{ state }` | `language-learning/world-words` `initialIdentification` | P9h language (PL.native-language-rows slice 1; core's P9h.core) |
| `language.identification.registerTargets` | `{ state, targets }` → `{ state }` | `language-learning/world-words` `registerTargets` | P9h language (PL.native-language-rows slice 1; core's P9h.core) |
| `language.naming.initial` | `{}` → `{ state }` | `language-learning/world-words` `initialNaming` | P9h language (PL.native-language-rows slice 1; core's P9h.core) |
| `language.naming.registerNameable` | `{ state, objects }` → `{ state }` | `language-learning/world-words` `registerNameable` | P9h language (PL.native-language-rows slice 1; core's P9h.core) |
| `language.naming.nameableObjects` | `{ objects, targetLanguage }` → `{ objects }` | `language-learning/world-words` `nameableObjects` | P9h language (PL.native-language-rows slice 1; core's P9h.core) |
| `language.collection.initial` | `{ seed }` → `{ state }` | `language-learning/world-words` `initialCollection` | P9h language (PL.native-language-rows slice 1; core's P9h.core) |
| `language.collection.registerTags` | `{ state, tags }` → `{ state }` | `language-learning/world-words` `registerTags` | P9h language (PL.native-language-rows slice 1; core's P9h.core) |
| `language.prompts.initial` | `{}` → `{ state }` | `language-learning/prompt-selector` `initialPrompts` | P9h language (PL.native-language-rows slice 1; core's P9h.core) |
| `language.prompts.pickTargetIds` | `{ identification, pick }` → `{ ids }` | `language-learning/prompt-selector` `pickTargetIds` | P9h language (PL.native-language-rows slice 1; core's P9h.core) |
| `language.prompts.onPick` | `{ state, pick, at, world }` → `{ ok: true, state, prompt, checked, events }` or `{ ok: false, state, refusal }` | `language-learning/prompt-selector` `promptOnPick` | P9h language (PL.native-language-rows slice 1; core's P9h.core) |
| `language.prompts.standing` | `{ state, world }` → `{ state, prompt }` | `language-learning/prompt-selector` `standingPick` | P9h language (PL.native-language-rows slice 1; core's P9h.core) |
| `language.prompts.answer` | `{ state, input, world }` → `{ ok: true, state, identification, naming, kind, id, result, standing }` or `{ ok: false, state, identification, naming, refusal }` | `language-learning/prompt-selector` `answerPick` | P9h language (PL.native-language-rows slice 1; core's P9h.core) |
| `language.prompts.quizOnReach` | `{ state, collection, at, tuning? }` → `{ state, collection, inReach, quiz }` | `language-learning/prompt-selector` `quizOnReach` | P9h language (PL.native-language-rows slice 1; core's P9h.core) |
| `language.prompts.answerQuiz` | `{ state, collection, answer, tuning? }` → `{ ok: true, state, collection, objectId, answer }` or `{ ok: false, state, collection, refusal }` | `language-learning/prompt-selector` `answerStandingQuiz` | P9h language (PL.native-language-rows slice 1; core's P9h.core) |
| `language.word.key` | `{ word }` → `{ key }` | `language-learning/word-key` `wordKey` | P9h language (PL.native-language-rows slice 1; core's P9h.core) |
| `language.word.stripEdges` | `{ word }` → `{ word }` | `language-learning/word-key` `stripWordEdges` | P9h language (PL.native-language-rows slice 1; core's P9h.core) |
| `language.hover.tokenize` | `{ text }` → `{ tokens }` | `language-learning/reading-writing` `tokenize` | P9h language (PL.native-language-rows slice 1; core's P9h.core) |
| `language.hover.initial` | `{ cefr?, targetLanguage? }` → `{ state }` | `language-learning/reading-writing` `initialHover` | P9h language (PL.native-language-rows slice 1; core's P9h.core) |
| `language.hover.addHints` | `{ state, hints }` → `{ state }` | `language-learning/reading-writing` `addHints` | P9h language (PL.native-language-rows slice 1; core's P9h.core) |
| `language.hover.seeWord` | `{ state, word, difficulty? }` → `{ state, showHint }` | `language-learning/reading-writing` `seeWord` | P9h language (PL.native-language-rows slice 1; core's P9h.core) |
| `language.hover.setMastery` | `{ state, word, encountered, correct }` → `{ state }` | `language-learning/reading-writing` `setMastery` | P9h language (PL.native-language-rows slice 1; core's P9h.core) |
| `language.hover.isLikelyTarget` | `{ state, word }` → `{ likely }` | `language-learning/reading-writing` `isLikelyTarget` | P9h language (PL.native-language-rows slice 1; core's P9h.core) |
| `language.hover.lookup` | `{ state, word }` → `{ ok: true, state, result, request, signals }` or `{ ok: false, state, refusal }` | `language-learning/reading-writing` `lookup` | P9h language (PL.native-language-rows slice 1; core's P9h.core) |
| `language.hover.resolve` | `{ state, word, translation, context? }` → `{ state, result, signals }` | `language-learning/reading-writing` `resolveLookup` | P9h language (PL.native-language-rows slice 1; core's P9h.core) |
| `language.hover.display` | `{ state }` → `{ mode, size }` | `language-learning/reading-writing` `hoverDisplay` | P9h language (PL.native-language-rows slice 1; core's P9h.core) |
| `language.chat.lineTokens` | `{ line }` → `{ tokens }` | `language-learning/chat-metrics` `lineTokens` | P9h language (PL.native-language-rows slice 1; core's P9h.core) |
| `language.chat.lineWords` | `{ line, book, worldWords? }` → `{ totalWords, targetWords, wordsUsed }` | `language-learning/chat-metrics` `chatLineWords` | P9h language (PL.native-language-rows slice 1; core's P9h.core) |
| `language.chat.questUsages` | `{ line, questWords, book, worldWords? }` → `{ usages }` | `language-learning/chat-metrics` `chatQuestUsages` | P9h language (PL.native-language-rows slice 1; core's P9h.core) |
| `language.chat.targetPercent` | `{ used, turns }` → `{ targetPercent }` | `language-learning/chat-metrics` `chatTargetPercent` | P9h language (PL.native-language-rows slice 1; core's P9h.core) |
| `language.chat.start` | `{ npcName? }` → `{ session }` | `language-learning/chat-metrics` `startChat` | P9h language (PL.native-language-rows slice 1; core's P9h.core) |
| `language.chat.checkErrors` | `{ check }` → `{ errors }` | `language-learning/chat-metrics` `checkErrors` | P9h language (PL.native-language-rows slice 1; core's P9h.core) |
| `language.chat.hear` | `{ session, check }` → `{ session }` | `language-learning/chat-metrics` `hearChatGrammar` | P9h language (PL.native-language-rows slice 1; core's P9h.core) |
| `language.chat.line` | `{ session, line, book, worldWords? }` → `{ ok: true, session, metrics, wordsUsed }` or `{ ok: false, session, refusal }` | `language-learning/chat-metrics` `chatLine` | P9h language (PL.native-language-rows slice 1; core's P9h.core) |
| `language.chat.end` | `{ session }` → `{ ok: true, conversation }` or `{ ok: false, refusal }` | `language-learning/chat-metrics` `endChat` | P9h language (PL.native-language-rows slice 1; core's P9h.core) |
| `language.chat.finish` | `{ book, session }` → `{ ok: true, book, conversation, result, signals }` or `{ ok: false, book, refusal }` | `language-learning/chat-metrics` `finishChat` | P9h language (PL.native-language-rows slice 1; core's P9h.core) |
| `language.difficulty.initial` | `{}` → `{ state }` | `language-learning/adaptation` `initialDifficulty` | P9h language (PL.native-language-rows slice 1; core's P9h.core) |
| `language.difficulty.recordTurn` | `{ state, metrics }` → `{ state, struggle, adjustment }` | `language-learning/adaptation` `recordTurn` | P9h language (PL.native-language-rows slice 1; core's P9h.core) |
| `language.bank.categories` | `{ book }` → `{ categories }`: first-seen order, `general` for an untagged word | `language-learning/bank-profile` `bankCategories` | P9h language (PL.native-language-rows slice 2; core's P9h.core) |
| `language.bank.cards` | `{ book, query? }` → `{ cards }` (`query`: `{ category?, sort?, limit?, due?, cefr? }`, absent or null members read as core's defaults; a sort outside `vocabularySorts` is `[invalid-input]`) | `language-learning/bank-profile` `bankCards` | P9h language (PL.native-language-rows slice 2; core's P9h.core) |
| `language.bank.revealsMeaning` | `{ reveal, interaction }` → `{ reveals }` | `language-learning/bank-profile` `revealsMeaning` | P9h language (PL.native-language-rows slice 2; core's P9h.core) |
| `language.bank.grammarTab` | `{ book }` → `{ tab }`: each pattern's attempts, half-up accuracy (null with none), mastered, weak | `language-learning/bank-profile` `grammarTab` | P9h language (PL.native-language-rows slice 2; core's P9h.core) |
| `language.bank.halfUpPercent` | `{ n, d }` → `{ percent }` | `language-learning/bank-profile` `halfUpPercent` | P9h language (PL.native-language-rows slice 2; core's P9h.core) |
| `language.bank.rateOf` | `{ row: { correct, incorrect } }` → `{ ratePermille }` | `language-learning/bank-profile` `rateOf` | P9h language (PL.native-language-rows slice 2; core's P9h.core) |
| `language.bank.weaknessPriority` | `{ incorrect, total }` → `{ priority }` (thousandths) | `language-learning/bank-profile` `weaknessPriority` | P9h language (PL.native-language-rows slice 2; core's P9h.core) |
| `language.bank.analyzeWeaknesses` | `{ book, options? }` → `{ weaknesses, stats, improved }` (`options`: `{ minRatePermille?, minAttempts?, max?, previous? }`) | `language-learning/bank-profile` `analyzeWeaknesses` | P9h language (PL.native-language-rows slice 2; core's P9h.core) |
| `language.bank.strongPatterns` | `{ book, max? }` → `{ patterns }` (absent max: core's 3) | `language-learning/bank-profile` `strongPatterns` | P9h language (PL.native-language-rows slice 2; core's P9h.core) |
| `language.profile.history` | `{ quests }` → `{ history }`: the finished records (completed, failed, abandoned), one row each | `language-learning/bank-profile` `learningHistory` | P9h language (PL.native-language-rows slice 2; core's P9h.core) |
| `language.profile.build` | `{ history, assessments }` → `{ cefrLevel, categories, skills, weakCategories, strongCategories, weakSkills, strongSkills, unexplored, completed, attempted }` | `language-learning/bank-profile` `learningProfile` | P9h language (PL.native-language-rows slice 2; core's P9h.core) |
| `language.difficulty.signals` | `{ metrics }` → `{ signals: { grammar, targetLanguage, length, quality } }` (thousandths) | `language-learning/adaptation` `struggleSignals` | P9h language (PL.native-language-rows slice 2; core's P9h.core) |
| `language.difficulty.score` | `{ metrics }` → `{ score }` (thousandths) | `language-learning/adaptation` `struggleScore` | P9h language (PL.native-language-rows slice 2; core's P9h.core) |
| `language.npc.hash` | `{ id }` → `{ hash }` | `language-learning/adaptation` `npcHash` | P9h language (PL.native-language-rows slice 2; core's P9h.core) |
| `language.npc.mode` | `{ level, npcId }` → `{ mode }` (`bilingual`, `simplified`, `natural`) | `language-learning/adaptation` `npcLanguageMode` | P9h language (PL.native-language-rows slice 2; core's P9h.core) |
| `language.npc.modeDirective` | `{ mode, target, native?, level? }` → `{ directive }` (absent native: `English`; with a band, its frequency constraint appended) | `language-learning/adaptation` `modeDirective` | P9h language (PL.native-language-rows slice 2; core's P9h.core) |
| `language.npc.scaffoldingDirective` | `{ level, target, native? }` → `{ directive }` (`''` at `none`) | `language-learning/adaptation` `scaffoldingDirective` | P9h language (PL.native-language-rows slice 2; core's P9h.core) |
| `language.npc.frequencyDirective` | `{ level, target }` → `{ directive }` | `language-learning/adaptation` `frequencyDirective` | P9h language (PL.native-language-rows slice 2; core's P9h.core) |
| `language.npc.adaptation` | `{ level, npcId, target, native?, scaffolding? }` → `{ mode, directive, scaffolding, hints, frequency, text, questPool }` | `language-learning/adaptation` `npcAdaptation` | P9h language (PL.native-language-rows slice 2; core's P9h.core) |
| `language.hints.behavior` | `{ level }` → `{ behavior: { translationMode, showTranslateButton, translateButtonProminence, newWordHintFrequency, advancedVocabOnly } }` | `language-learning/adaptation` `hintBehavior` | P9h language (PL.native-language-rows slice 2; core's P9h.core) |
| `language.hints.showsVocabHint` | `{ level, index, difficulty?, mastered? }` → `{ show }` | `language-learning/adaptation` `showsVocabHint` | P9h language (PL.native-language-rows slice 2; core's P9h.core) |
| `language.word.isMastered` | `{ encountered, correct }` → `{ mastered }` | `language-learning/adaptation` `isWordMastered` (core's `language/mastery`, re-exported) | P9h language (PL.native-language-rows slice 2; core's P9h.core) |
| `language.quests.filterByCefr` | `{ quests, level }` → `{ shown }` (ids: untagged, then within one band, closest first) | `language-learning/adaptation` `filterQuestsByCefr` | P9h language (PL.native-language-rows slice 2; core's P9h.core) |
| `language.cefr.advancement` | `{ snapshot: { level, wordsLearned, conversations, textsRead } }` → `{ advance, next, progress, words, conversations, texts }` | `language-learning/adaptation` `cefrAdvancement` | P9h language (PL.native-language-rows slice 2; core's P9h.core) |
| `language.pronunciation.encode` | `{ word }` → `{ code }` | `language/phonetic-similarity` `phoneticEncode` | P9h language (PL.native-language-rows slice 2; core's P9h.core) |
| `language.pronunciation.normalize` | `{ text }` → `{ normalized }` | `language-learning/pronunciation` `normalizePhrase` | P9h language (PL.native-language-rows slice 2; core's P9h.core) |
| `language.pronunciation.wordSimilarity` | `{ expected, spoken }` → `{ similarity, text, phonetic, expectedCode, spokenCode }` (thousandths) | `language-learning/pronunciation` `wordSimilarity` | P9h language (PL.native-language-rows slice 2; core's P9h.core) |
| `language.pronunciation.score` | `{ expected, spoken }` → `{ score, words, feedback }` | `language-learning/pronunciation` `scorePhrase` | P9h language (PL.native-language-rows slice 2; core's P9h.core) |
| `language.pronunciation.grade` | `{ score }` → `{ grade }` (`A`..`D`) | `language-learning/pronunciation` `grade` | P9h language (PL.native-language-rows slice 2; core's P9h.core) |
| `language.pronunciation.wordFeedback` | `{ words }` → `{ words: [{ word, status, similarity }] }` | `language-learning/pronunciation` `wordFeedback` | P9h language (PL.native-language-rows slice 2; core's P9h.core) |
| `language.pronunciation.xp` | `{ score }` → `{ xp }` | `language-learning/pronunciation` `listenXp` | P9h language (PL.native-language-rows slice 2; core's P9h.core) |
| `language.pronunciation.hintPenalty` | `{ score, penalties, revealed }` → `{ score }` | `language-learning/pronunciation` `hintPenalty` | P9h language (PL.native-language-rows slice 2; core's P9h.core) |
| `language.pronunciation.listenAndRepeat` | `{ phrase, spoken, questId? }` → `{ score, passed, xp, grade, feedback, message, narrative, words, events }` | `language-learning/pronunciation` `listenAndRepeat` | P9h language (PL.native-language-rows slice 2; core's P9h.core) |
| `language.collection.seed` | `{ state, category, answers }` → `{ state }` | `language-learning/world-words` `seedDistractors` | P9h language (PL.native-language-rows slice 3; core's P9h.core) |
| `language.collection.quizDraw` | `{ seed, objectId, quiz, i }` → `{ draw }` (0..999999) | `language-learning/world-words` `quizDraw` | P9h language (PL.native-language-rows slice 3; core's P9h.core) |
| `language.collection.inReach` | `{ state, at, tuning? }` → `{ inReach }` | `language-learning/world-words` `objectsInReach` | P9h language (PL.native-language-rows slice 3; core's P9h.core) |
| `language.collection.quiz` | `{ state, objectId, tuning? }` → `{ state, quiz }` | `language-learning/world-words` `raiseQuiz` | P9h language (PL.native-language-rows slice 3; core's P9h.core) |
| `language.collection.answer` | `{ state, objectId, answer, tuning? }` → `{ ok, state, correct, alreadyCollected, xp, label, answer, category, events }` or `{ ok: false, state, refusal }` | `language-learning/world-words` `answerQuiz` | P9h language (PL.native-language-rows slice 3; core's P9h.core) |
| `language.identification.normalize` | `{ text }` → `{ normalized }` | `language-learning/world-words` `normalizeAnswer` | P9h language (PL.native-language-rows slice 3; core's P9h.core) |
| `language.identification.editDistance` | `{ a, b }` → `{ distance }` | `language-learning/world-words` `editDistance` | P9h language (PL.native-language-rows slice 3; core's P9h.core) |
| `language.identification.distanceScore` | `{ distance, length }` → `{ score }` | `language-learning/world-words` `distanceScore` | P9h language (PL.native-language-rows slice 3; core's P9h.core) |
| `language.identification.removeQuest` | `{ state, questId }` → `{ state }` | `language-learning/world-words` `removeQuestTargets` | P9h language (PL.native-language-rows slice 3; core's P9h.core) |
| `language.identification.prompt` | `{ state, id, tuning? }` → `{ prompt, events }` | `language-learning/world-words` `identificationPrompt` | P9h language (PL.native-language-rows slice 3; core's P9h.core) |
| `language.identification.answer` | `{ state, id, input, tuning? }` → `{ ok, state, passed, score, feedback, bestMatch, objectiveCompleted, events }` or `{ ok: false, state, refusal }` | `language-learning/world-words` `answerIdentification` | P9h language (PL.native-language-rows slice 3; core's P9h.core) |
| `language.identification.quest` | `{ state, questId }` → `{ identified, total, complete }` | `language-learning/world-words` `questIdentification` | P9h language (PL.native-language-rows slice 3; core's P9h.core) |
| `language.naming.point` | `{ state, objectId, tuning? }` → `{ ok, prompt, attemptsLeft }` or `{ ok: false, refusal }` | `language-learning/world-words` `pointAt` | P9h language (PL.native-language-rows slice 3; core's P9h.core) |
| `language.naming.submit` | `{ state, objectId, input, tuning? }` → `{ ok, state, correct, xp, attempts, revealed, toasts, events }` or `{ ok: false, state, refusal }` | `language-learning/world-words` `submitName` | P9h language (PL.native-language-rows slice 3; core's P9h.core) |
| `language.objects.isSignRole` | `{ role }` → `{ sign }` | `language-learning/world-words` `isSignRole` | P9h language (PL.native-language-rows slice 3; core's P9h.core) |
| `language.objects.fluencyTier` | `{ fluency }` → `{ tier }` | `language-learning/world-words` `fluencyTier` | P9h language (PL.native-language-rows slice 3; core's P9h.core) |
| `language.objects.nearest` | `{ objects, at, range? }` → `{ object }` (or null) | `language-learning/world-words` `nearestObject` | P9h language (PL.native-language-rows slice 3; core's P9h.core) |
| `language.objects.examine` | `{ objects, at, options }` → `{ ok, action, title, description, tier, narrative, events }` or `{ ok: false, refusal }` | `language-learning/world-words` `examineNearest` | P9h language (PL.native-language-rows slice 3; core's P9h.core) |
| `language.writing.countWords` | `{ text }` → `{ words }` | `language-learning/reading-writing` `countWords` | P9h language (PL.native-language-rows slice 3; core's P9h.core) |
| `language.writing.view` | `{ config, text }` → `{ header, instructions, count, label, tone, canSubmit }` | `language-learning/reading-writing` `compositionView` | P9h language (PL.native-language-rows slice 3; core's P9h.core) |
| `language.writing.submit` | `{ config, text }` → `{ ok, text, wordCount, events }` or `{ ok: false, refusal }` | `language-learning/reading-writing` `submitComposition` | P9h language (PL.native-language-rows slice 3; core's P9h.core) |
| `language.listening.register` | `{ state, quest }` → `{ state }` | `language-learning/reading-writing` `registerListening` | P9h language (PL.native-language-rows slice 3; core's P9h.core) |
| `language.listening.prompt` | `{ state, npcId }` → `{ prompt }` (or null) | `language-learning/reading-writing` `listeningPrompt` | P9h language (PL.native-language-rows slice 3; core's P9h.core) |
| `language.listening.chat` | `{ state, npcId, player, npc }` → `{ state, captured, needsGrade }` | `language-learning/reading-writing` `listeningChat` | P9h language (PL.native-language-rows slice 3; core's P9h.core) |
| `language.listening.fallbackGrade` | `{ quest: { questions, answers } }` → `{ score, results }` | `language-learning/reading-writing` `fallbackGrade` | P9h language (PL.native-language-rows slice 3; core's P9h.core) |
| `language.listening.grade` | `{ state, questId, score }` → `{ state, completed }` | `language-learning/reading-writing` `gradeListening` | P9h language (PL.native-language-rows slice 3; core's P9h.core) |
| `language.questFeedback.initial` | `{ questId, objectives, meanings? }` → `{ state }` | `language-learning/quest-feedback` `questFeedback` | P9h language (PL.native-language-rows slice 4; core's P9h.core, U118(10)) |
| `language.questFeedback.targets` | `{ objectives }` → `{ targetWords, grammarPatterns, pronunciationPhrases, vocabularyRequired, pronunciationRequired, grammarRequired }` | `language-learning/quest-feedback` `questLanguageTargets` | P9h language (PL.native-language-rows slice 4; core's P9h.core) |
| `language.questFeedback.useVocabulary` | `{ state, usages }` → `{ state, items }` | `language-learning/quest-feedback` `useVocabulary` | P9h language (PL.native-language-rows slice 4; core's P9h.core, U118(10)) |
| `language.questFeedback.syncLifecycle` | `{ state, objectives }` → `{ state, items }` (the lifecycle's records, by index) | `language-learning/quest-feedback` `syncLifecycle` | P9h language (PL.native-language-rows slice 4; core's P9h.core, U118(10)) |
| `language.questFeedback.lockedVocabulary` | `{ state }` → `{ locked }` (indices) | `language-learning/quest-feedback` `lockedVocabulary` | P9h language (PL.native-language-rows slice 4; core's P9h.core) |
| `language.questFeedback.lockedPronunciation` | `{ state }` → `{ locked }` (indices) | `language-learning/quest-feedback` `lockedPronunciation` | P9h language (PL.native-language-rows slice 4; core's P9h.core) |
| `language.questFeedback.lockedGrammar` | `{ state }` → `{ locked }` (indices) | `language-learning/quest-feedback` `lockedGrammar` | P9h language (PL.native-language-rows slice 4; core's P9h.core) |
| `language.questFeedback.grammar` | `{ state, feedback }` → `{ state, items, objectivesUpdated }` | `language-learning/quest-feedback` `grammarFeedback` | P9h language (PL.native-language-rows slice 4; core's P9h.core) |
| `language.questFeedback.correctUsage` | `{ state, pattern, example? }` → `{ state, objectivesUpdated }` | `language-learning/quest-feedback` `correctUsage` | P9h language (PL.native-language-rows slice 4; core's P9h.core) |
| `language.questFeedback.grammarObjectiveComplete` | `{ state, index, accuracy?, correct? }` → `{ complete }` | `language-learning/quest-feedback` `grammarObjectiveComplete` | P9h language (PL.native-language-rows slice 4; core's P9h.core) |
| `language.questFeedback.pronunciation` | `{ state, result }` → `{ state, items }` | `language-learning/quest-feedback` `pronunciationFeedback` | P9h language (PL.native-language-rows slice 4; core's P9h.core) |
| `language.questFeedback.hints` | `{ state, max? }` → `{ state, items }` | `language-learning/quest-feedback` `vocabularyHints` | P9h language (PL.native-language-rows slice 4; core's P9h.core) |
| `language.questFeedback.done` | `{ state }` → `{ vocabulary, pronunciation, grammar }` | `language-learning/quest-feedback` `questFeedbackDone` | P9h language (PL.native-language-rows slice 4; core's P9h.core) |
| `language.questTypes.forWorld` | `{ world }` → `{ types }` (ids) | `quest-types/index` `getQuestTypesForWorld` | P9h language (PL.native-language-rows slice 4; core's P9h.core) |
| `language.questTypes.primary` | `{ world }` → `{ type }` (id) | `quest-types/index` `getQuestTypeForWorld` | P9h language (PL.native-language-rows slice 4; core's P9h.core) |
| `language.questTypes.definition` | `{ id }` → `{ definition }` (as data, or null) | `quest-types/index` `getQuestTypeById` | P9h language (PL.native-language-rows slice 4; core's P9h.core) |
| `language.questTypes.has` | `{ id }` → `{ has }` | `quest-types/index` `hasQuestType` | P9h language (PL.native-language-rows slice 4; core's P9h.core) |
| `language.questTypes.all` | `{}` → `{ definitions }` (as data) | `quest-types/index` `getAllQuestTypes` | P9h language (PL.native-language-rows slice 4; core's P9h.core) |
| `language.questTypes.mixing` | `{ ids }` → `{ definitions }` (as data) | `quest-types/index` `getQuestTypesForMixing` | P9h language (PL.native-language-rows slice 4; core's P9h.core) |
| `language.questTypes.merge` | `{ definitions }` → `{ questCategories, objectiveTypes, rewardTypes }` | `quest-types/index` `mergeQuestTypes` | P9h language (PL.native-language-rows slice 4; core's P9h.core) |
| `language.questTypes.objectiveComplete` | `{ questType, objective, progress }` → `{ complete }` | `quest-types/index` `QUEST_TYPE_REGISTRY` (an objective type's `completionCheck`) | P9h language (PL.native-language-rows slice 4; core's P9h.core) |
| `language.questTypes.templates` | `{}` → `{ templates }` | `language/quest-templates` `QUEST_TEMPLATES` | P9h language (PL.native-language-rows slice 4; core's P9h.core) |
| `language.questTypes.templatesByDifficulty` | `{ difficulty }` → `{ templates }` | `language/quest-templates` `getTemplatesByDifficulty` | P9h language (PL.native-language-rows slice 4; core's P9h.core) |
| `language.questTypes.templatesByCategory` | `{ category }` → `{ templates }` | `language/quest-templates` `getTemplatesByCategory` | P9h language (PL.native-language-rows slice 4; core's P9h.core) |
| `genre.world.of` | `{ world, slices? }` → `{ world }`: a slice by name, a slice with `dropFacts`/`dropEntities`/`player`, or an inline world | `genre-systems/systems-corpus` `worldOf` | P9j genre systems (PL.native-genre-rows slice 1; core's P9j.core) |
| `puzzle.contract` | `{}` → `{ relations, worldPredicates, authoredPredicates, runtimePredicates, writtenPredicates, defaultMaxAttempts, tuning, extensionKey, blockMembers, actorKeys }` | `puzzle/puzzle`, `puzzle/puzzle-predicates`, `puzzle/puzzle-save`, `PuzzleDirector` constants | P9j puzzle (PL.native-genre-rows slice 1; core's P9j.core) |
| `puzzle.forWorld` | `{ world, puzzle?, maxAttempts? }` → `{ definition }` (`puzzle` over the world's own section; `maxAttempts` a number or null) | `puzzle/puzzle` `puzzleForWorld` | P9j puzzle (PL.native-genre-rows slice 1; core's P9j.core) |
| `puzzle.generate` | `{ world, maxAttempts? }` → `{ definition }` | `puzzle/puzzle` `generatePuzzle` | P9j puzzle (PL.native-genre-rows slice 1; core's P9j.core) |
| `puzzle.issues` | `{ puzzle? }` → `{ issues }` | `puzzle/puzzle` `puzzleIssues` | P9j puzzle (PL.native-genre-rows slice 1; core's P9j.core) |
| `puzzle.fromIR` | `{ puzzle, maxAttempts? }` → `{ definition }` (a section with issues is core's error) | `puzzle/puzzle` `puzzleFromIR` | P9j puzzle (PL.native-genre-rows slice 1; core's P9j.core) |
| `puzzle.facts` | `{ definition }` → `{ facts }` | `puzzle/puzzle` `puzzleFacts` | P9j puzzle (PL.native-genre-rows slice 1; core's P9j.core) |
| `puzzle.worldFacts` | `{ world, definition }` → `{ facts }` | `puzzle/puzzle` `puzzleWorldFacts` | P9j puzzle (PL.native-genre-rows slice 1; core's P9j.core) |
| `puzzle.answerKey` | `{ world, definition }` → `{ answerKey }` | `puzzle/puzzle` `puzzleAnswerKey` | P9j puzzle (PL.native-genre-rows slice 1; core's P9j.core) |
| `puzzle.choices` | `{ world, riddle, count? }` → `{ choices }` | `puzzle/puzzle` `puzzleChoices` | P9j puzzle (PL.native-genre-rows slice 1; core's P9j.core) |
| `puzzle.director.create` | `{ definition, worldFacts?, kb? }` → `{ session, published }` (a KB of its own: `GamePrologEngine` genre `puzzle`) | `game-engine/logic/PuzzleDirector` (`publish`), `GamePrologEngine` | P9j puzzle (PL.native-genre-rows slice 1; core's P9j.core) |
| `puzzle.director.findClue` | `{ session, actor, text }` → `{ ok, refusal?, reason, applied }` | `PuzzleDirector.findClue` | P9j puzzle (PL.native-genre-rows slice 1; core's P9j.core) |
| `puzzle.director.answer` | `{ session, actor, riddle, given }` → the outcome with `correct`, `attemptsLeft` | `PuzzleDirector.answer` | P9j puzzle (PL.native-genre-rows slice 1; core's P9j.core) |
| `puzzle.director.unlock` | `{ session, actor, lock }` → the outcome with `unmet`, and `order` when it opened | `PuzzleDirector.unlock` | P9j puzzle (PL.native-genre-rows slice 1; core's P9j.core) |
| `puzzle.director.take` | `{ session, actor, item }` → the outcome | `PuzzleDirector.take` | P9j puzzle (PL.native-genre-rows slice 1; core's P9j.core) |
| `puzzle.director.view` | `{ session, actor, riddle }` → `{ view }` (null: no such riddle) | `PuzzleDirector.view` | P9j puzzle (PL.native-genre-rows slice 1; core's P9j.core) |
| `puzzle.director.progress` | `{ session, actor }` → `{ progress }` | `PuzzleDirector.progress` | P9j puzzle (PL.native-genre-rows slice 1; core's P9j.core) |
| `puzzle.director.isComplete` | `{ session, actor }` → `{ complete }` | `PuzzleDirector.isComplete` | P9j puzzle (PL.native-genre-rows slice 1; core's P9j.core) |
| `puzzle.director.serialize` | `{ session }` → `{ state }` | `PuzzleDirector.serialize` | P9j puzzle (PL.native-genre-rows slice 1; core's P9j.core) |
| `puzzle.director.restore` | `{ session, state }` → the outcome (`schema` once the director has actors) | `PuzzleDirector.restore` | P9j puzzle (PL.native-genre-rows slice 1; core's P9j.core) |
| `puzzle.director.stateFacts` | `{ state }` → `{ facts }` | `PuzzleDirector.stateFacts` | P9j puzzle (PL.native-genre-rows slice 1; core's P9j.core) |
| `puzzle.save.read` | `{ block? }` → `{ ok: true, value }` (null: no block) or `{ ok: false, keys }` | `puzzle/puzzle-save` `readPuzzleBlock` | P9j puzzle (PL.native-genre-rows slice 1; core's P9j.core) |
| `puzzle.save.block` | `{ state? }` → `{ block }` (null for no state) | `puzzle/puzzle-save` `puzzleSaveBlock` | P9j puzzle (PL.native-genre-rows slice 1; core's P9j.core) |
| `puzzle.save.blockOf` | `{ block }` → `{ block }` (rows by actor, lists in canonical order) | `puzzle/puzzle-save` `puzzleBlockOf` | P9j puzzle (PL.native-genre-rows slice 1; core's P9j.core) |
| `platformer.contract` | `{}` → `{ area, authoredPredicates, runtimePredicates, writtenPredicates, defaultLevelCount, defaultRunnerModes, tuning, compassWords, junctionSideMinM, extensionKey, blockMembers, runnerKeys }` | `platformer/course`, `platformer/platformer-predicates`, `platformer/platformer-save`, `PlatformerDirector` constants | P9j platformer (PL.native-genre-rows slice 2; core's P9j.core) |
| `platformer.junctionAtom` | `{ settlement, node }` → `{ atom }` | `platformer/course` `junctionAtom` | P9j platformer (PL.native-genre-rows slice 2; core's P9j.core) |
| `platformer.junctionLabel` | `{ settlement: { name, streetNetwork? }, node, northYaw? }` → `{ label }` (`northYaw` absent: core's north; null: refused, no side) | `platformer/course` `junctionLabel` | P9j platformer (PL.native-genre-rows slice 2; core's P9j.core) |
| `platformer.courseGraph` | `{ world }` → `{ places, links }` | `platformer/course` `courseGraph` | P9j platformer (PL.native-genre-rows slice 2; core's P9j.core) |
| `platformer.route` | `{ links, from, to, modes?, tuning? }` → `{ route }` (null: none; `modes`/`tuning` absent or null: core's defaults) | `platformer/course` `courseRoute` | P9j platformer (PL.native-genre-rows slice 2; core's P9j.core) |
| `platformer.generate` | `{ world, levelCount?, runnerModes? }` → `{ course }` | `platformer/course` `generateCourse` | P9j platformer (PL.native-genre-rows slice 2; core's P9j.core) |
| `platformer.fromIR` | `{ platformer, traversal?, world }` → `{ course }` | `platformer/course` `courseFromIR` | P9j platformer (PL.native-genre-rows slice 2; core's P9j.core) |
| `platformer.forWorld` | `{ world, platformer?, traversal?, levelCount? }` → `{ course }` (`platformer`/`traversal`, or null for none, over the world's own sections) | `platformer/course` `courseForWorld` | P9j platformer (PL.native-genre-rows slice 2; core's P9j.core) |
| `platformer.levelFacts` | `{ course }` → `{ facts }` | `platformer/course` `courseLevelFacts` | P9j platformer (PL.native-genre-rows slice 2; core's P9j.core) |
| `platformer.stars` | `{ par, cost }` → `{ stars }` | `platformer/course` `starsFor` | P9j platformer (PL.native-genre-rows slice 2; core's P9j.core) |
| `platformer.director.create` | `{ course, probe?, locomotion?, kb? }` → `{ session, published }` (a KB of its own: `GamePrologEngine` genre `platformer`; `probe { <link>: passable }`, `locomotion { stuck? }` the hosts as data) | `game-engine/logic/PlatformerDirector` (`publish`), `GamePrologEngine` | P9j platformer (PL.native-genre-rows slice 2; core's P9j.core) |
| `platformer.director.host` | `{ session, probe?, stuck? }` → `{}` (restates the hosts' answers) | the director's `ITraversalProbe` / `ILocomotionHost` | P9j platformer (PL.native-genre-rows slice 2; core's P9j.core) |
| `platformer.director.isUnlocked` | `{ session, runner, level }` → `{ unlocked }` | `PlatformerDirector.isUnlocked` | P9j platformer (PL.native-genre-rows slice 2; core's P9j.core) |
| `platformer.director.enter` | `{ session, runner, level }` → `{ ok, refusal?, reason, applied }` | `PlatformerDirector.enter` | P9j platformer (PL.native-genre-rows slice 2; core's P9j.core) |
| `platformer.director.step` | `{ session, runner, to }` → `{ outcome, probed, orders }` (`outcome` core's `StepOutcome`; the links probed and movements ordered) | `PlatformerDirector.step` | P9j platformer (PL.native-genre-rows slice 2; core's P9j.core) |
| `platformer.director.respawn` | `{ session, runner }` → the outcome with `location` | `PlatformerDirector.respawn` | P9j platformer (PL.native-genre-rows slice 2; core's P9j.core) |
| `platformer.director.hint` | `{ session, runner }` → `{ route }` (null: none) | `PlatformerDirector.hint` | P9j platformer (PL.native-genre-rows slice 2; core's P9j.core) |
| `platformer.director.progress` | `{ session, runner }` → `{ progress }` | `PlatformerDirector.progress` | P9j platformer (PL.native-genre-rows slice 2; core's P9j.core) |
| `platformer.director.locationOf` | `{ session, runner }` → `{ location }` (null: never put on a level) | `PlatformerDirector.traversal.locationOf` | P9j platformer (PL.native-genre-rows slice 2; core's P9j.core) |
| `platformer.director.serialize` | `{ session }` → `{ state }` | `PlatformerDirector.serialize` | P9j platformer (PL.native-genre-rows slice 2; core's P9j.core) |
| `platformer.director.restore` | `{ session, state }` → the outcome (`schema` once the director has runners) | `PlatformerDirector.restore` | P9j platformer (PL.native-genre-rows slice 2; core's P9j.core) |
| `platformer.save.read` | `{ block? }` → `{ ok: true, value }` (null: no block) or `{ ok: false, keys }` | `platformer/platformer-save` `readPlatformerBlock` | P9j platformer (PL.native-genre-rows slice 2; core's P9j.core) |
| `platformer.save.block` | `{ state? }` → `{ block }` (null for no state) | `platformer/platformer-save` `platformerSaveBlock` | P9j platformer (PL.native-genre-rows slice 2; core's P9j.core) |
| `platformer.save.blockOf` | `{ block }` → `{ block }` (rows by runner, checkpoints ascending, clears by level) | `platformer/platformer-save` `platformerBlockOf` | P9j platformer (PL.native-genre-rows slice 2; core's P9j.core) |
| `strategy.contract` | `{}` → `{ area, authoredPredicates, runtimePredicates, writtenPredicates, worldPredicates, defaultResources, defaultTradeOutputs, unknownTradeOutput, defaultClaimCost, defaultWorkerUpkeep, defaultWorkersPerHolding, defaultStartingStock, defaultPlayerFaction, tuning, extensionKey, blockMembers }` | `strategy/strategy`, `strategy/strategy-predicates`, `strategy/strategy-save`, `StrategyDirector` constants | P9j strategy (PL.native-genre-rows slice 3; core's P9j.core) |
| `strategy.adjacency` | `{ world }` → `{ adjacency }` (unordered pairs, canonical) | `strategy/strategy` `settlementAdjacency` | P9j strategy (PL.native-genre-rows slice 3; core's P9j.core) |
| `strategy.forWorld` | `{ world, strategy?, tuning? }` → `{ campaign }` (`strategy`, or null for none, over the world's own section; `tuning` absent or null: core's defaults) | `strategy/strategy` `campaignForWorld` | P9j strategy (PL.native-genre-rows slice 3; core's P9j.core) |
| `strategy.facts` | `{ campaign }` → `{ facts }` | `strategy/strategy` `campaignFacts` | P9j strategy (PL.native-genre-rows slice 3; core's P9j.core) |
| `strategy.worldFacts` | `{ world }` → `{ facts }` | `strategy/strategy` `campaignWorldFacts` | P9j strategy (PL.native-genre-rows slice 3; core's P9j.core) |
| `strategy.books` | `{ campaign, board }` → `{ books }` (faction → resource → the turn's net) | `strategy/strategy` `turnBooks` | P9j strategy (PL.native-genre-rows slice 3; core's P9j.core) |
| `strategy.claimCost` | `{ campaign, business }` → `{ cost }` (`{}` off the board) | `strategy/strategy` `claimCost` | P9j strategy (PL.native-genre-rows slice 3; core's P9j.core) |
| `strategy.controlled` | `{ campaign, board, faction }` → `{ settlements }` | `strategy/strategy` `controlledSettlements` | P9j strategy (PL.native-genre-rows slice 3; core's P9j.core) |
| `strategy.director.create` | `{ campaign, worldFacts?, kb? }` → `{ session }` (a KB of its own: `GamePrologEngine` genre `strategy`; nothing published until `start` or `restore`) | `game-engine/logic/StrategyDirector`, `GamePrologEngine` | P9j strategy (PL.native-genre-rows slice 3; core's P9j.core) |
| `strategy.director.start` | `{ session }` → `{ ok, refusal?, reason, applied }` (`schema` the second time) | `StrategyDirector.start` | P9j strategy (PL.native-genre-rows slice 3; core's P9j.core) |
| `strategy.director.restore` | `{ session, state }` → the outcome (`schema` once started) | `StrategyDirector.restore` | P9j strategy (PL.native-genre-rows slice 3; core's P9j.core) |
| `strategy.director.claim` | `{ session, faction, business }` → the outcome (`unknown_faction`, `unknown_business`, `cannot_claim`) | `StrategyDirector.claim` | P9j strategy (PL.native-genre-rows slice 3; core's P9j.core) |
| `strategy.director.assign` | `{ session, faction, worker, business }` → the outcome (`cannot_assign`) | `StrategyDirector.assign` | P9j strategy (PL.native-genre-rows slice 3; core's P9j.core) |
| `strategy.director.release` | `{ session, faction, worker }` → the outcome (`not_assigned`) | `StrategyDirector.release` | P9j strategy (PL.native-genre-rows slice 3; core's P9j.core) |
| `strategy.director.endTurn` | `{ session }` → `{ ok, refusal?, reason, applied, turn, net, released, orders }` (`orders`: each worker's `work` order, which the host performs) | `StrategyDirector.endTurn` | P9j strategy (PL.native-genre-rows slice 3; core's P9j.core) |
| `strategy.director.holderOf` | `{ session, business }` → `{ holder }` (null: nobody) | `StrategyDirector.holderOf` | P9j strategy (PL.native-genre-rows slice 3; core's P9j.core) |
| `strategy.director.stockpile` | `{ session, faction }` → `{ stockpile }` | `StrategyDirector.stockpile` | P9j strategy (PL.native-genre-rows slice 3; core's P9j.core) |
| `strategy.director.controls` | `{ session, faction }` → `{ settlements }` | `StrategyDirector.controls` | P9j strategy (PL.native-genre-rows slice 3; core's P9j.core) |
| `strategy.director.victory` | `{ session, faction }` → `{ victory }` | `StrategyDirector.victory` | P9j strategy (PL.native-genre-rows slice 3; core's P9j.core) |
| `strategy.director.progress` | `{ session, faction }` → `{ progress }` | `StrategyDirector.progress` | P9j strategy (PL.native-genre-rows slice 3; core's P9j.core) |
| `strategy.director.turn` | `{ session }` → `{ turn }` | `StrategyDirector.getTurn` | P9j strategy (PL.native-genre-rows slice 3; core's P9j.core) |
| `strategy.director.serialize` | `{ session }` → `{ state }` | `StrategyDirector.serialize` | P9j strategy (PL.native-genre-rows slice 3; core's P9j.core) |
| `strategy.save.read` | `{ block? }` → `{ ok: true, value }` (null: no block) or `{ ok: false, keys }` | `strategy/strategy-save` `readStrategyBlock` | P9j strategy (PL.native-genre-rows slice 3; core's P9j.core) |
| `strategy.save.block` | `{ state? }` → `{ block }` (null for no state) | `strategy/strategy-save` `strategySaveBlock` | P9j strategy (PL.native-genre-rows slice 3; core's P9j.core) |
| `strategy.save.blockOf` | `{ block }` → `{ block }` (holders by business, stock by faction then resource, workers by worker) | `strategy/strategy-save` `strategyBlockOf` | P9j strategy (PL.native-genre-rows slice 3; core's P9j.core) |
| `archetypes.parseArchetypeKey` | `{ key }` → `{ parsed }`: `{ raw, segments, isWildcard, root }`, or null for a string that is not a well-formed key or pattern | `archetypes/taxonomy` `parseArchetypeKey` | P9j genre piece route (PL.native-archetype-key-rows; core's US-UB1 taxonomy) |
| `archetypes.matchArchetypeKey` | `{ pattern, key }` → `{ matches }` (segment by segment; false for a malformed side or a wildcard key) | `archetypes/taxonomy` `matchArchetypeKey` | P9j genre piece route (PL.native-archetype-key-rows; core's US-UB1 taxonomy) |
| `archetypes.archetypeSpecificity` | `{ pattern, key }` → `{ specificity }`: 2N exact, 2N-1 wildcard or ancestor, -1 no match | `archetypes/taxonomy` `archetypeSpecificity` | P9j genre piece route (PL.native-archetype-key-rows; core's US-UB1 taxonomy) |
| `genrePieces.contract` | `{}` → `{ modules, kinds, definitions, placement, anchorTables, settleStepM, settleDirections, groundModules, groundMarginM }` | `archetypes/taxonomy`, `genre-systems/genre-pieces`, `genre-systems/build-plan` constants | P9j genre pieces (PL.native-genre-rows slice 4; core's P9j.core-asset-kinds, P9j.core-build-plan) |
| `genrePieces.kind` | `{ kind?, module? }` → `{ kind }` (null: none; `module` absent is any module, null none) | `archetypes/taxonomy` `genrePieceKind` | P9j genre pieces (PL.native-genre-rows slice 4; core's P9j.core-asset-kinds, P9j.core-build-plan) |
| `genrePieces.isVariant` | `{ spec, variant? }` → `{ allowed }` | `archetypes/taxonomy` `isGenrePieceVariant` | P9j genre pieces (PL.native-genre-rows slice 4; core's P9j.core-asset-kinds, P9j.core-build-plan) |
| `genrePieces.archetype` | `{ module?, kind?, variant? }` → `{ archetype }` (`''` when refused) | `archetypes/taxonomy` `genrePieceArchetype` | P9j genre pieces (PL.native-genre-rows slice 4; core's P9j.core-asset-kinds, P9j.core-build-plan) |
| `genrePieces.artSlots` | `{ module }` → `{ artSlots }` | `archetypes/taxonomy` `genrePieceArtSlots` | P9j genre pieces (PL.native-genre-rows slice 4; core's P9j.core-asset-kinds, P9j.core-build-plan) |
| `genrePieces.deriveArchetype` | `{ piece }` → `{ archetype }` (stamped, else derived, else `''`) | `editor/binding/archetypes` `deriveGenrePieceArchetype` | P9j genre pieces (PL.native-genre-rows slice 4; core's P9j.core-asset-kinds, P9j.core-build-plan) |
| `genrePieces.modules` | `{ genre? }` → `{ modules }` (null: a genre the registry does not know) | `genre-systems/genre-pieces` `genrePieceModulesFor` | P9j genre pieces (PL.native-genre-rows slice 4; core's P9j.core-asset-kinds, P9j.core-build-plan) |
| `genrePieces.kinds` | `{ genre? }` → `{ genre, modules, kinds, artSlots }` or `{ refused }` | `genre-systems/genre-pieces` `genrePieceKindsFor` | P9j genre pieces (PL.native-genre-rows slice 4; core's P9j.core-asset-kinds, P9j.core-build-plan) |
| `genrePieces.key` | `{ genre?, kind?, variant? }` → `{ module, archetype }` or `{ refused }` | `genre-systems/genre-pieces` `genrePieceKeyFor` | P9j genre pieces (PL.native-genre-rows slice 4; core's P9j.core-asset-kinds, P9j.core-build-plan) |
| `genrePieces.idSegment` | `{ ref }` → `{ segment }` | `genre-systems/genre-pieces` `genrePieceIdSegment` | P9j genre pieces (PL.native-genre-rows slice 4; core's P9j.core-asset-kinds, P9j.core-build-plan) |
| `genrePieces.id` | `{ module, kind, refs }` → `{ id }` | `genre-systems/genre-pieces` `genrePieceId` | P9j genre pieces (PL.native-genre-rows slice 4; core's P9j.core-asset-kinds, P9j.core-build-plan) |
| `genrePieces.course` | `{ course }` → `{ pieces }` | `genre-systems/genre-pieces` `coursePieces` | P9j genre pieces (PL.native-genre-rows slice 4; core's P9j.core-asset-kinds, P9j.core-build-plan) |
| `genrePieces.puzzle` | `{ puzzle }` → `{ pieces }` | `genre-systems/genre-pieces` `puzzlePieces` | P9j genre pieces (PL.native-genre-rows slice 4; core's P9j.core-asset-kinds, P9j.core-build-plan) |
| `genrePieces.campaign` | `{ campaign }` → `{ pieces }` | `genre-systems/genre-pieces` `campaignPieces` | P9j genre pieces (PL.native-genre-rows slice 4; core's P9j.core-asset-kinds, P9j.core-build-plan) |
| `genrePieces.for` | `{ genre?, course?, puzzle?, campaign? }` → `{ pieces }` or `{ refused, module? }` (a definition is given when its key is present) | `genre-systems/genre-pieces` `genrePiecesFor` | P9j genre pieces (PL.native-genre-rows slice 4; core's P9j.core-asset-kinds, P9j.core-build-plan) |
| `genrePieces.collect` | `{ genrePieces? }` → `{ entities }` (the binding walk over a world holding only that list) | `editor/binding/archetypes` `collectPlaceableEntities` | P9j genre pieces (PL.native-genre-rows slice 4; core's P9j.core-asset-kinds, P9j.core-build-plan) |
| `genrePieces.stamp` | `{ genrePieces? }` → `{ entityLists, genrePieces }` (the stamped list; null when absent) | `editor/binding/archetypes` `stampWorldArchetypes` | P9j genre pieces (PL.native-genre-rows slice 4; core's P9j.core-asset-kinds, P9j.core-build-plan) |
| `genrePieces.anchors` | `{ world?, course?, puzzle?, campaign? }` → `{ anchors }` (eight tables, atom → value, null ambiguous) | `genre-systems/build-plan` `genreBuildAnchors` | P9j genre pieces (PL.native-genre-rows slice 4; core's P9j.core-asset-kinds, P9j.core-build-plan) |
| `genrePieces.place` | `{ genre?, pieces?, anchors? }` → `{ genre, pieces, unplaced }` or `{ refused }` (`anchors` absent or null: no tables; one table absent: that table empty) | `genre-systems/build-plan` `placeGenrePieces` | P9j genre pieces (PL.native-genre-rows slice 4; core's P9j.core-asset-kinds, P9j.core-build-plan) |
| `genrePieces.plan` | `{ genre?, world?, course?, puzzle?, campaign? }` → `{ genre, pieces, unplaced }` or `{ refused, module? }` | `genre-systems/build-plan` `genreBuildPlan` | P9j genre pieces (PL.native-genre-rows slice 4; core's P9j.core-asset-kinds, P9j.core-build-plan) |
| `genrePieces.settleOffset` | `{ n }` → `{ offset }` | `genre-systems/build-plan` `genreBuildSettleOffset` | P9j genre pieces (PL.native-genre-rows slice 4; core's P9j.core-asset-kinds, P9j.core-build-plan) |
| `genrePieces.ground` | `{ genre?, world?, course?, puzzle?, campaign? }` → `{ genre, ground, pieces, unplaced }` or `{ refused, module? }` | `genre-systems/build-plan` `genreBuildGround` | P9j genre pieces (PL.native-genre-rows slice 4; core's P9j.core-asset-kinds, P9j.core-build-plan) |
| `genrePieces.write` | `{ world, plan }` → `{ world }` (`entities.genrePieces` the plan's; `genreGround` written by a grounded plan, removed by an ungrounded one) | `genre-systems/build-plan` `writeGenreBuildPlan` | P9j genre pieces (PL.native-genre-rows slice 4; core's P9j.core-asset-kinds, P9j.core-build-plan) |
| `genrePieces.levelConfine` | `{ genre?, ground?, at?, to? }` → `{ to, held: false }`, `{ to, held: true, reason }` or `{ refused }` (`at`, `to` in whole millimetres) | `genre-systems/build-plan` `genreLevelConfine` | P9j genre pieces (PL.native-bundle-core-r3; core's PL.core-recipe-level-villagers) |
| `genrePieces.levelVillagers` | `{ genre?, ground?, villagers? }` → `{ genre, grounded, ground, villagers, unplaced }` or `{ refused }` (`villagers` each `{ id, spot }`, `spot` in whole millimetres) | `genre-systems/build-plan` `genreLevelVillagers` | P9j genre pieces (PL.native-bundle-core-r3; core's PL.core-recipe-level-villagers) |
| `ui.saveSlots` | `{ slots: [{ index, envelope } or { index, outcome }, summary?] }` → `{ slots, hasAnyLoadable }` | `ui/save-slot-model` `SaveSlotModel` | P1 |
| `ui.loadRefusal` | `{ refusal }` → `{ outcome, message }`: every string `invalid_format` with its message; any other value `{ outcome: null, message: '' }` | `ui/save-slot-model` `slotOutcomeOfLoadRefusal`, `loadRefusalMessage` | P1 refused Load (PL.native-bundle-core-r2; core's PL.core-load-refusal-codes, U124(1), U126(2)) |
| `saves.slots.create` | `{ config?, slots?: [{ index, outcome, summary? }], activeSlot? }` → `{ session, config, view }` (`config` as core resolved it) | `save-slots` `SaveSlotsSession` (`resolveSaveSlotsConfig`) | P1 slots (PL.native-catchup; core's P1.core-slots, U83(1)) |
| `saves.slots.apply` | `{ session, ops: save, load, continue, delete, ask_delete, confirm_delete, cancel_delete, key, tick, finished, disk_changed }` → `{ results: [{ ok, refusal?, outcome?, effect, history?, disk? }], view }` | same | P1 slots |
| `saves.indicator.show` | `{ state, kind?, detail?, slot? }` → the indicator `{ state, kind, detail, slot, ageSec }` (`state: "hidden"` is core's hidden indicator, where a host starts) | `ui/save-indicator-model` `showSaveIndicator` | P1 bare indicator (PL.native-indicator-row; U132(1)) |
| `saves.indicator.tick` | `{ indicator, dtSec }` (`dtSec` null: a non-finite tick) → the indicator | `ui/save-indicator-model` `advanceSaveIndicator` | P1 bare indicator |
| `saves.indicator.view` | `{ indicator }` → `{ visible, state, label, detail, kind, opacity }` | `ui/save-indicator-model` `saveIndicatorView` | P1 bare indicator |
| `saves.indicator.apply` | `{ indicator?, ops: show, tick }` → `{ results: [view after each op], indicator, view }` (`indicator` absent or null: core's hidden indicator) | the same three | P1 bare indicator |
| `editor.dockOperations.ids` | `{}` → `{ ids }` — the four operations engine editor docks call, in the register's order | `editor/dock-operations` `DOCK_OPERATION_IDS` | dock operations (PL.native-dock-operations-rows; U132; core's PL.core-dock-operations-register) |
| `editor.dockOperations.rules` | `{}` → `{ rules: { <id>: { query: [{ name, required, enum }], body: none \| optional-object, bodyMembers } } }` | `editor/dock-operations` `DOCK_OPERATION_RULES` | dock operations |
| `editor.dockOperations.request` | `{ operationId, worldId?, query?, body? }` → `{ ok: true, request: { operationId, method, path, query, body, verdict } }` or core's refusal as a value `{ ok: false, error: { code, message, received } }` (absent, null and `{}` are no body) | `editor/dock-operations` `dockOperationRequest` | dock operations |
| `props.contract` | `{}` → `{ <area>: { <table>: value } }` — the data tables each P6 corpus file's `contract` states (`props-containers`, `props-documents`, `props-notice-board`, `props-doors`, `ui-inventory`, `props-pickup-placement`, `props-interactables`) | `props/containers`, `props/documents`, `props/doors`, `props/notice-board`, `ui/inventory-model`, `props/pickup-placement`, `props/interactables` constants | P6 (PL.native-props-rows, U89(2); `props-pickup-placement` PL.native-pickup-settle, U91(2); `props-interactables` PL.native-interact-target, U94(3)) |
| `props.containers.view` | `{ container, context?: { playerItemIds?, buildings?, now? } }` → `{ view }` | `props/containers` `containerView` | P6 |
| `props.containers.unlock` | `{ container, context? }` → `{ result, container }` | `props/containers` `unlockContainer` | P6 |
| `props.containers.move` | `{ container, move: { kind: take } or { kind: put, itemId }, context? }` → `{ refusal }` (null: `ui.trade` may run it) | `props/containers` `containerMoveRefusal` | P6 |
| `props.containers.at` | `{ containers, location: { businessId?, residenceId?, lotId? } }` → `{ ids }` | `props/containers` `containersAtLocation` | P6 |
| `props.containers.respawn` | `{ container, now }` → `{ due }` | `props/containers` `containerRespawnDue` | P6 |
| `props.documents.document` | `{ document, options?: { charsPerPage? } }` → `{ ok: true, document }` or the refusal value `{ ok: false, refusal: { code, field } }` | `props/documents` `documentOf` | P6 |
| `props.documents.paginate` | `{ text, charsPerPage? }` → `{ pages }` | `props/documents` `paginateText` | P6 |
| `props.reader.create` | `{ document, options?, open?: { alreadyRead?, alreadyAnswered? } }` → `{ ok: true, session, document, view }`, or `documentOf`'s refusal value and no session | `props/documents` `DocumentReader` | P6 |
| `props.reader.apply` | `{ session, ops: next, prev, answer, close }` (every op goes to core; an unknown one is its `unknown_action`) → `{ results: [{ ok, events } or { ok: false, refusal }], view }` | same | P6 |
| `props.doors.door` | `{ building }` → `{ door: { id, state, doorAt, outside, label, interiorFunction } }` | `props/doors` `doorView` | P6 |
| `props.doors.prompt` | `{ buildings, player: { position, inside? } }` → `{ prompt }` (null when nothing prompts) | `props/doors` `doorPrompt` | P6 |
| `props.doors.step` | `{ buildings, inside?, playerItemIds?, action: { op: enter, building } or { op: exit } }` → `{ ok: true, handoff, inside }` or the refusal value | `props/doors` `doorStep` | P6 |
| `props.board.create` | `{ notices, fluency?, read?, answered?, questStatus? }` → `{ session, view }` | `props/notice-board` `NoticeBoard` | P6 |
| `props.board.apply` | `{ session, ops: select, answer, take_quest }` (every op goes to core) → `{ results, view }` | same | P6 |
| `props.notices.generate` | `{ settlementId, settlementName, npcs: [{ characterId, name, occupation? }] }` → `{ articles }` | `game-engine/logic/NoticeGenerator` `generateSettlementNotices` | P6 |
| `props.pickups.settle` | `{ spot, groundY?, settled?, obstacles?, roads?, walkable?, clearance?, search? }` → `{ ok: true, at, moved, shiftM, ring, clearanceM, nearest, authored, approach }`, or the refusal value `{ ok: false, code: no-clear-spot, clearest, authored, approach }` or `{ ok: false, code: bad-spot }` | `props/pickup-placement` `settlePickup` | P6 pick-up settle (PL.native-pickup-settle, U91(2); core's PL.pickup-placement, U89(3)) |
| `props.pickups.sequence` | `{ pickups: [{ spot, groundY? }], obstacles?, roads?, walkable?, clearance?, search? }` → `{ placements }` | `props/pickup-placement` `settlePickups` | P6 pick-up settle |
| `props.pickups.clearance` | `{ spot, groundY?, settled?, obstacles?, roads?, clearance? }` → `{ ok: true, clearanceM, nearest }` or `{ ok: false, code: bad-spot }` | `props/pickup-placement` `pickupClearance` | P6 pick-up settle |
| `props.pickups.pattern` | `{ search? }` → `{ rings: [{ radiusM, points }] }` | `props/pickup-placement` `pickupSearchPattern` | P6 pick-up settle |
| `props.pickups.ring` | `{ ring, search? }` → `{ points: [{ x, z }] }` | `props/pickup-placement` `pickupSearchRing` | P6 pick-up settle |
| `props.interactables.target` | `{ at, panel?, villager?, pickups?, containers?, buildings?, props?, board?, ranges?, aboard?, vehicles?, nodes?, hotspots?, actionTable?, busy?, now?, interior? }` → `{ ok: true, target: { action, kind, id, prompt, distance } or null }`, or the refusal value `{ ok: false, refusal: { code: bad_position, field: at } }` | `props/interactables` `interactTarget` | P8 interact (PL.native-interact-target, U94(3); core's PL.examine-props, U49(3)) |
| `props.interactables.examinePick` | `{ objects?, at }` → `{ pick }`: the nearest object with a role within 5 m of `at`, as sent, or null | `language-learning/prompt-selector` `examinePick` | P8 interact, one press (PL.native-bundle-core-r2; core's PL.core-interact-pick-precedence, U118(4)) |
| `props.interactables.press` | `{ target?, pick? }` → `{ source, id, target, pick, shadowed }`: the one object an E press acts on | `props/interactables` `resolveInteractPress` | P8 interact, one press (PL.native-bundle-core-r2) |
| `props.interactables.contract` | `{}` → `{ standWithoutY: { y: not_added, floor: every } }`: the rows' own reading of a stand with no y, as data | (these rows; core reads such a stand on every floor) | P8 interact (PL.native-bundle-core-r2, U126) |
| `props.interactables.interact` | `{ prop, board? }` → `{ ok: true, action, line, events }`, or the refusal value `{ ok: false, refusal: { code: not_offered, field: archetype, reason } }` | `props/interactables` `interactWithProp` | P8 interact |
| `props.interactables.meaning` | `{ prop, board? }` → `{ id, action, noun, prompt, text }` or `{ id, action: null, reason }` | `props/interactables` `propInteraction` | P8 interact |
| `props.interactables.host` | `{ props, settlement }` → `{ host }` (null: no board) | `props/interactables` `noticeBoardHost` | P8 interact |
| `props.interactables.noun` | `{ archetype }` → `{ noun }` | `props/interactables` `propNoun` | P8 interact |
| `props.vehicle.contract` | `{}` → `{ constants, names, refusals, tiers, deviations }` — every VEHICLE_PARK_* constant keyed as core's corpus contract keys it, with its export name | `props/vehicle-placement` constants (`VEHICLE_PARK_*`, `VEHICLE_PARK_TIERS`, `VEHICLE_PARKING_REFUSALS`, `VEHICLE_PARKING_DEVIATIONS`) | P9e world-vehicle parking (PL.native-vehicle-rows; core's PL.core-vehicle-rules, U106(3)) |
| `props.vehicle.park` | `{ place, groundY?, streets?, buildings?, statics?, slots?, interactables?, parked? }` → `{ ok: true, at, tier, ringM, heading, distanceM, misses }`, or the refusal value `{ ok: false, code: no-open-spot, at, onStreet, distanceM, misses }` or `{ ok: false, code: bad-place }` | `props/vehicle-placement` `parkVehicle` | P9e world-vehicle parking |
| `props.vehicle.pass` | `{ vehicles: [{ id, input }] }` → `{ vehicles: [{ id, parking }] }`, each `input` as `props.vehicle.park`'s and each `parking` its answer, every vehicle placed before it added to its `parked` | `props/vehicle-placement` `parkVehicles` | P9e world-vehicle parking (core's PL.core-vehicle-parking-statements, at the 6a2b0d1 pin) |
| `props.vehicle.streetProbes` | `{ at, radiusM }` → `{ points: [{ x, z }] }` | `props/vehicle-placement` `vehicleStreetProbes` | P9e world-vehicle parking |
| `inventory.create` | `{ player?: { gold, inventory } }` → `{ session, view: { filter, counts, gold, rows, equipment, save } }` | `ui/inventory-model` `InventoryViewModel` | P6 |
| `inventory.apply` | `{ session, ops: add, remove, filter, toggle, set_gold, add_gold, remove_gold, equip_flag, get, items, load, clear }` → `{ results, view }` | same | P6 |
| `ui.notifications.create` | `{ historyMax? }` → `{ session, view }` (the toast queue and the history log, one session) | `ui/notifications` `Notifications`; `game-engine/logic/NotificationStore` `NotificationLog` | P2; the log PL.native-hud-rows (U143(2)) |
| `ui.notifications.apply` | `{ session, ops: push, tick, dismiss, clear, historyPush, historyClock, historyRecent, historyAll, historyLength, historyClear }` → `{ results, view }` | same | P2; the history ops PL.native-hud-rows |
| `ui.notifications.contract` | `{}` → `{ kinds, kindColor, defaultLifetimeSeconds, historyMax }` | `ui/notifications` `KIND_COLOR`, `DEFAULT_NOTIFICATION_LIFETIME`; `NOTIFICATION_HISTORY_MAX` | P2 HUD (PL.native-hud-rows) |
| `ui.compass.contract` | `{}` → `{ points, defaultSpanDegrees, minDistanceM, defaultNorthYaw }` | `ui/compass-model` constants | P2 HUD (PL.native-hud-rows) |
| `ui.compass.view` | `{ yaw, northYaw, position, markers, span?, mirrored? }` → `{ ok: true, value: { heading, cardinal, span, markers, mirrored? } }` or the refusal VALUE `{ ok: false, refusal: { code, field, message } }` | `ui/compass-model` `compassView` | P2 HUD |
| `ui.compass.worldView` | `{ geography?, yaw? or facing?, position, markers, span?, mirrored? }` → `{ ok: true, north, value }` or a refusal VALUE | `ui/compass-model` `worldCompassView` | P2 HUD (north: P2.core-north) |
| `ui.compass.north` | `{ geography? }` → `{ ok: true, value: { northYaw, source } }` or a refusal VALUE | `ui/compass-model` `worldNorth` | P2 HUD |
| `ui.compass.heading` | `{ yaw, northYaw }` → `{ heading }` | `ui/compass-model` `compassHeading` | P2 HUD |
| `ui.compass.cardinal` | `{ degrees }` → `{ cardinal }` | `ui/compass-model` `compassCardinal` | P2 HUD |
| `ui.compass.stripRelative` | `{ bearing, heading, mirrored? }` → `{ relative }` | `ui/compass-model` `stripRelative` | P2 HUD |
| `ui.compass.frame` | `{ geography?, yaw? or facing?, position, markers, span?, mirrored?, bearings }` → `{ view, strip }`: `view` is `.worldView`'s answer, `strip` `[{ relative }]` (each `.stripRelative` of a bearing at the view's heading, in input order) or null when the view is refused; one call a frame for the strip | `ui/compass-model` `worldCompassView` + `stripRelative` | P2 HUD (PL.native-hud-strip-one-row) |
| `ui.minimap.contract` | `{}` → `{ markerTypes, tones, unknownTypeTone, sizesPx, unknownTypeSizePx, defaultWorldSize, feedOwnedIds }` | `ui/minimap-model` `MINIMAP_MARKER_TYPES`, `MINIMAP_FEED_OWNED`, `MinimapModel` | P2 HUD (PL.native-hud-rows) |
| `ui.minimap.project` | `{ worldSize?, position, sizePx, northYaw?, mirrored? }` → `{ x, y }` | `ui/minimap-model` `MinimapModel.project` | P2 HUD |
| `ui.minimap.toneFor` | `{ type }` → `{ tone }` | `MinimapModel.toneFor` | P2 HUD |
| `ui.minimap.sizeFor` | `{ type }` → `{ size }` | `MinimapModel.sizeFor` | P2 HUD |
| `ui.minimap.create` | `{ worldSize? }` → `{ session, view: { worldSize, visible, markerCount, markers, player } }` | `ui/minimap-model` `MinimapModel` | P2 HUD |
| `ui.minimap.apply` | `{ session, ops: setWorldSize, add, remove, clear, ingest, setVisible, placed }` → `{ results, view }` | same | P2 HUD |
| `ui.pause.create` | `{ enabledModules? or genre?, tabs? }` → `{ session, source, enabledModules, view }` | `ui/pause-menu-model` `PauseMenuModel`; `genre` via `resolveGenre` | P2 |
| `ui.pause.apply` | `{ session, ops: open, close, toggle, setActive }` → `{ results, view }` | same | P2 |
| `ui.journal.create` | `{ quests?, maxTracked? }` → `{ session, view }` | `ui/quest-journal-model` `QuestJournalModel` (journal, tracker HUD, offer) | P3 |
| `ui.journal.apply` | `{ session, ops: setQuests, upsert, accept, decline, complete, track, untrack, setFilter, get }` → `{ results, view }` | same | P3 |
| `ui.loading.create` | `{ phases?, tips? }` → `{ session, view }` | `ui/loading-screen-model` `LoadingScreenModel` | P8 |
| `ui.loading.apply` | `{ session, ops: advance, reset }` → `{ results, view }` | same | P8 |
| `ui.titleFlow.contract` | `{}` → `{ 'ui-title-flow': { entries, labels, messages, slotMessages, defaultTitle, defaultSlotCount, ops, steps } }` | `ui/title-flow` constants (`TITLE_ENTRIES`, …), `save-slots` `SAVE_SLOTS_DEFAULTS`, `ui/title-flow-corpus` ops and steps | P8 title (PL.native-title-rows, U92(1)) |
| `ui.titleFlow.create` | `{ menu?, savesSession? }` (`menu` core's `TitleFlowInput`, read by core; `savesSession` an open `saves.slots` session the menu reads live) → `{ session, view }` | `ui/title-flow` `titleMenu` | P8 title |
| `ui.titleFlow.apply` | `{ session, ops: choose, set }` → `{ results: [TitleChoice or null], view }`; a refusal (`busy`, `nothing_to_continue`, `no_saves`, `not_shown`, `unknown_entry`) is a VALUE | `ui/title-flow` `chooseTitleEntry`, `titleMenu` | P8 title |
| `ui.tutorial.contract` | `{}` → `{ 'quests-tutorial': { objectives, assessmentObjective, flows, ops, runSteps, onboardingSteps, t0 }, 'saves-tutorial-progress': { clockStart, extensionKey, blockMembers } }` | `TutorialQuestSystem` / `OnboardingManager` constants, `quests/tutorial-corpus-host` ops, steps and clock; `quests/tutorial-save` `TUTORIAL_EXTENSION_KEY`, `TUTORIAL_BLOCK_MEMBERS` | P8 onboarding; tutorial save (PL.native-tutorial-save, U99(1)) |
| `ui.tutorial.objectives` | `{ includeAssessment?, bindings? or unbind?, rebind?, bind? }` → `{ objectives }` | `TutorialQuestSystem` `buildTutorialObjectives` (`corpusBindings` for the changes) | P8 onboarding |
| `ui.tutorial.readProgress` | `{ stored? }` (a save's `currentState.extensions.tutorial`) → `{ ok: true, progress }` or `{ ok: false, keys }` (a VALUE, as core's load refuses it `unreadable_tutorial`) | `quests/tutorial-save` `readTutorialBlock` | tutorial save (PL.native-tutorial-save, U99(1)) |
| `ui.tutorial.create` | `{ config?, now? }` (`config.progress`: a stored tutorial block, read by `readTutorialBlock`; unreadable is `[invalid-input]`) → `{ session, title, description, objectives, events, view }` | `game-engine/logic/TutorialQuestSystem` over the session's own `GameEventBus` (`progress` restores); view `tutorialStateJson` | P8 onboarding; tutorial save |
| `ui.tutorial.apply` | `{ session, ops: start, event, complete, completeById, skip, skipNonAssessment, tick, save, dispose }` → `{ results: [{ result, events }], view }` (`save`: `saveProgress()`, the block a save stores) | same | P8 onboarding; tutorial save |
| `ui.onboarding.create` | `{ definition?, options?, now? }` (`options.progress` as `ui.tutorial.create`'s `config.progress`) → `{ session, totalSteps, view: { current, isComplete } }` | `game-engine/logic/OnboardingManager` | P8 onboarding; tutorial save |
| `ui.onboarding.apply` | `{ session, ops: start, complete, skip, event, tick, inspect, state, save }` → `{ results: [{ result, calls, events }], totalSteps, view }` | same (`getState` for `state`, `saveProgress` for `save`) | P8 onboarding; tutorial save |
| `ui.trade` | `{ state, ops: takeFromContainer, takeAllFromContainer, buy, sell }` → `{ results, state }` | `ui/trade-model` `TradeModel` | P6 |
| `quest.completion.create` | `{ quests? }` → `{ session, view }` | `game-engine/logic/QuestCompletionEngine` | P3 |
| `quest.completion.apply` | `{ session, ops: addQuest, removeQuest, clear, trackEvent, handleGameEvent, completeObjective, trackByTrigger, revealHint, checkTimedObjectives, restoreObjectiveStates }` → `{ results, events, view }` | same | P3 |
| `quest.markers` | `{ quests, npcs?, surface?, activeObjectiveNpcId?, readyToTurnIn? }` → `{ hasActiveQuest, npcs, locations, styles }` | `game-engine/logic/QuestMarkerService` | P3 |
| `quest.minimapMarkers` | `{ quests, resolvedPositions?, namedLocations?, activeObjectiveNpcId? }` → `{ markers }` | `game-engine/logic/QuestMinimapMarkers` `extractObjectiveMarkers` | P2/P3 (minimap) |
| `quest.waypoints` | `{ quest, player, forwardAngle?, buildings?, npcBuildingMap?, npcPositions? }` → `{ waypoints, compass }` | `game-engine/logic/DynamicQuestWaypointDirector` | P2/P3 (compass, waypoints) |
| `quest.lifecycle.contract` | `{}` → `{ statuses, ops, hostEventDispatch, refusalCodes, defaultPlayer, predicates, criteriaTypes }` | `quests/quest-lifecycle` (its exported tables) | P3 quest lifecycle |
| `quest.lifecycle.create` | `{ quests, player? }` → `{ ok: true, session, state, facts }` or the refusal VALUE `{ ok: false, refusal: { code, field } }` | `quests/quest-lifecycle` `createQuestLifecycle` | P3 quest lifecycle |
| `quest.lifecycle.apply` | `{ session, ops: [core's steps: offer, accept, talk_to, reach, pick_up, deliver, read, find_clue, find_text, read_sign, use_word, pronounce, identify, answer_listening, use_grammar, each with atMs?] }` → `{ results: [{ ok, deltas, completed, opened } or { ok: false, refusal }], state }` | same (`QuestLifecycle.step`, `state`) | P3 quest lifecycle |
| `quest.lifecycle.facts` | `{ session }` → `{ facts }` | same (`facts`) | P3 quest lifecycle |
| `quest.lifecycle.quests` | `{ session }` → `{ quests }` | same (`quests`) | P3 quest lifecycle |
| `clock.create` | `{ msPerGameHour?, startHour?, startMinute?, startDay?, state? }` → `{ session, view }` | `game-engine/logic/GameTimeManager` | P4 |
| `clock.apply` | `{ session, ops: update, advanceHours, setTime, pause, resume, setTimeScale, setMsPerGameHour, restoreState }` → `{ results, events, view }` | same | P4 |
| `weather.climate` | `{ weather, tuning? }` → `{ climate, climateFacts, issues }` | `weather/weather` `climateFromIR`, `weatherIssues`; `weather/weather-facts` | P4 |
| `weather.run` | `{ weather or climate, seed, from, throughDay }` → `{ steps, final }` | `weather/weather` `runWeather`, `weatherView`; `weatherDelta` | P4 |
| `weather.create` | `{ weather, seed?, tuning?, state? }` → `{ session, state, view, issues }` | `game-engine/logic/WeatherDirector` | P4 |
| `weather.apply` | `{ session, ops: advanceTo, impose, restore, publishClimate, publishState }` → `{ results, writes, events, state, view, issues }` | same | P4 |
| `genre.registry` | `{}` → `{ defaultGenre, ids, genres, cameraModes }` | `game-genres/registry` | P9 |
| `genre.resolve` | `{ genre }` → core's `GenreResolution` | `game-genres/resolution` `resolveGenre` | P9 |
| `genre.camera` | `{ value }` → `{ mode }` | `game-genres/resolution` `normalizeCameraMode` | P7 |
| `genre.resolveGame` | `{ recipe?, world? }` → core's `GameGenreResolution` (refusals are errors with a code) | `game-genres/resolution` `resolveGameGenre` | P7/P9 |
| `genre.recipes` | `{}` → `{ ids, bindings }` | `game-genres/recipes` | P9 |
| `camera.movement.contract` | `{}` → `{ 'camera-movement': { modes, solidKinds, storeyM, gait, ground } }` — the data tables of core's `conformance/camera/movement.json` `contract` | `camera/movement-rules` `movementModeTable`, `MOVEMENT_SOLID_KINDS`, `BUILDING_STOREY_M`, `PLAYER_GAIT`, `PLAYER_GROUND` | P7 movement (PL.native-camera-movement, U95(5); core's PL.movement-contract, U94(4)) |
| `camera.movement.occluders` | `{ mode, feet, view?, solids?, exclude? }` → `{ rule, pivot, lens, hidden: [{ id, atM }], unreadable }`, or the refusal value `{ error: missing-view-yaw }` | `camera/movement-rules` `sightOccluders` | P7 movement |
| `camera.movement.sideView` | `{ mode, feet, radiusM, solids? }` → `{ depthZ, blockers: [{ id, xMin, xMax, bottomY, topY }], unreadable }`, or the refusal values `{ error: not-a-side-view }` and `{ error: invalid-radius }` | `camera/movement-rules` `sideViewBlockers` | P7 movement |
| `camera.movement.buildingSolid` | `{ building }` → `{ solid }` (null: no footprint stated) | `camera/movement-rules` `buildingSolidOf` | P7 movement |
| `camera.movement.move` | `{ mode, move: { forward, right }, viewYawDeg?, walkMps, running? }` → `{ frame, plane, viewYawDeg, velocity, speedMps }`, or the refusal values `{ error }`: `invalid-move`, `invalid-walk`, `missing-view-yaw` | `camera/movement-rules` `playerMove` | P7 movement |
| `camera.movement.slope` | `{ slopeDeg }` → `{ response }`: `walk`, `slide`, `blocked`, or null (unreadable) | `camera/movement-rules` `slopeResponse` | P7 movement |
| `camera.movement.slopeAtRest` | `{ slopeDeg }` → `{ atRest }`: `stand`, `slideBack`, or null (unreadable) | `camera/movement-rules` `slopeAtRest` | P7 movement |
| `camera.movement.step` | `{ riseM }` → `{ response }`: `none`, `step`, `blocked`, or null (unreadable) | `camera/movement-rules` `stepResponse` | P7 movement |
| `camera.modes.contract` | `{}` → `{ 'camera-modes': { modes, bodyViews, photoMode, parameters, overrideFields, dialogueFraming, transition, controls } }` — the data tables of core's `conformance/camera/modes.json` `contract` | `camera/camera-modes` `CAMERA_MODE_PARAMETERS`, `CAMERA_OVERRIDE_FIELDS`, `DIALOGUE_FRAMING`, `CAMERA_TRANSITION`; `camera/camera-select` `BODY_VIEW_MODES`, `PHOTO_MODE_CAMERA`; `game-engine/logic/KeyboardMap` | P7 camera modes (PL.native-camera-mode-rows, U241(2), U243(3); core's P7.core) |
| `camera.modes.select` | `{ configMode, policy, worldPerspective?, worldPlayerCamera?, gameMode?, offered?, playerSetting? }` → `{ selection: { mode, startMode, decidedBy, source, offered, canToggle, notes } }` | `camera/camera-select` `selectCamera` | P7 camera modes |
| `camera.modes.selectGame` | `{ recipe?, world?, gameMode?, offered?, playerSetting? }` → `{ selection }`, or the value `{ error: <code> }` for a recipe core cannot resolve (send the world's `meta` and `player.camera` only) | `camera/camera-select` `selectGameCamera` | P7 camera modes |
| `camera.modes.parameters` | `{ mode, overrides? }` → `{ parameters, applied, refusals }` — the mode's numbers with a game's overrides | `camera/camera-modes` `resolveCameraParameters` | P7 camera modes |
| `camera.modes.fov` | `{ fov: { deg, axis }, aspect }` → `{ verticalDeg, horizontalDeg }` | `camera/camera-modes` `verticalFovDeg`, `horizontalFovDeg` | P7 camera modes |
| `camera.session.start` | `{ mode, offered }` (a selection) → `{ state: { mode, offered, framing, resume, talking } }` | `camera/camera-select` `startCameraSession` | P7 camera modes |
| `camera.session.step` | `{ state, event }` → `{ state, change, transition, ignored }` — STATELESS: the host keeps `state` and sends the answer's on the next step | `camera/camera-select` `stepCameraSession` | P7 camera modes |
| `camera.controls.table` | `{}` → `{ contexts, gamepad, modifiers, chords, bindings, departures }` — core's control table | `game-engine/logic/KeyboardMap` `CONTROL_BINDINGS`, `GAMEPAD_CONTROLS`, `KEY_MODIFIERS`, `KEYBOARD_MAP_CHORDS`, `CONTROL_BINDING_DEPARTURES` | P7 camera modes |
| `camera.controls.action` | `{ device, control, context, bindings? }` → `{ action }` (null: nothing bound) | `game-engine/logic/KeyboardMap` `actionForControl` | P7 camera modes |
| `camera.controls.conflicts` | `{ bindings? }` → `{ conflicts: [{ context, device, control, actions }] }` | `game-engine/logic/KeyboardMap` `controlBindingConflicts` | P7 camera modes |
| `audio.ground.contract` | `{}` → `{ 'audio-ground': { ground: { tiers, kindDefaults, kindFallback }, defaultFootstepSurface } }` — the data of core's `conformance/audio/ground.json` `contract` | `audio/ground-from-ir` `GROUND_TIERS`, `GROUND_SURFACE_KIND_DEFAULTS`, `GROUND_SURFACE_KIND_FALLBACK`; `audio/footsteps` `DEFAULT_FOOTSTEP_SURFACE` | P5 ground (PL.native-ground-row, U97(3); core's PL.ground-from-ir, U94(5)) |
| `audio.ground.placeAt` | `{ world, at }` → `{ reading }`: `{ place: settlement, settlementId, settlementName }`, `{ place: wilderness, settlementId: null, settlementName: null }`, or null (no position) | `audio/ground-from-ir` `placeAt` | P5 ground |
| `audio.ground.groundSurfaceAt` | `{ world, at }` → `{ reading }`: `{ surface, tier, shapeId }` (tier `road`, `closed`, `open`, or `ground`: the open ground `terrain.texture.ground`, a default), or null (no position) | `audio/ground-from-ir` `groundSurfaceAt` | P5 ground |
| `audio.ground.footstepAt` | `{ world, at, gait }` → `{ cue }`: `{ key, surface, gait, volume, intervalSec, source }`, or null (no step) | `audio/ground-from-ir` `footstepAt` | P5 ground |
| `audio.footsteps.contract` | `{}` → `{ 'audio-cues': { footsteps: { gaits, surfaces, defaultSurface } }, initialState }` — the data of core's `conformance/audio/cues.json` `contract.footsteps`, and the state a body's clock starts from | `audio/footsteps` `GAIT_FOOTSTEPS`, `SURFACE_FOOTSTEPS`, `DEFAULT_FOOTSTEP_SURFACE`, `INITIAL_FOOTSTEP_STATE` | P5 step clock (PL.native-step-clock-row, U122(1)) |
| `audio.stepFootsteps` | `{ state, dtSec, gait?, surface? }` → `{ state, step }`: one tick of a body's step clock, stateless (send back the `state` the last answer carried); `step` is `{ key, surface, gait, volume, intervalSec, source, foot }` or null; `[invalid-input]` for a `state` that is not a clock state or a `dtSec` absent or not finite | `audio/footsteps` `stepFootsteps` | P5 step clock |
| `survival.needs.tuning` | `{ survival?, params? }` → `{ ok, value: SurvivalTuning }` | `survival/needs` `survivalTuningFromIR` | P9c survival (PL.native-survival-rows, U106(1); core's P9c.core, PL.core-survival-rules) |
| `survival.needs.initial` | `{ survival?, params?, at? }` → `{ ok, value: SurvivalState }` | `survival/needs` `initialSurvival` | P9c survival |
| `survival.needs.advance` | `{ survival?, params?, state, at }` → `{ state, ticks, skipped, events, expired, hurt }` | `survival/needs` `advanceSurvival` | P9c survival |
| `survival.needs.restore` | `{ survival?, params?, state, need, amount, at }` → `{ ok: true, state, events }` or `{ ok: false, reason, state }` | `survival/needs` `restoreNeed` | P9c survival |
| `survival.needs.action` | `{ survival?, params?, state, action, at, amount? }` → `{ ok: true, state, events }` or `{ ok: false, reason, state }` | `survival/needs` `performSurvivalAction` | P9c survival |
| `survival.needs.consume` | `{ survival?, params?, state, effects, at }` → `{ state, applied, events }` | `survival/needs` `consumeForNeeds` | P9c survival |
| `survival.needs.useItem` | `{ survival?, params?, state, item, at }` → `{ ok: true, state, consumed, remaining, applied, action, events }` or `{ ok: false, reason, state }` | `survival/needs` `useItemForNeeds` | P9c survival |
| `survival.needs.setTemperature` | `{ survival?, params?, state, value, at }` → `{ ok: true, state, events }` or `{ ok: false, reason, state }` | `survival/needs` `setEnvironmentTemperature` | P9c survival |
| `survival.needs.modifier` | `{ survival?, params?, state, modifier, at }` → `{ ok: true, state, events }` or `{ ok: false, reason, state }` | `survival/needs` `applyNeedModifier` | P9c survival |
| `survival.needs.removeModifier` | `{ state, id }` → `{ state }` | `survival/needs` `removeNeedModifier` | P9c survival |
| `survival.needs.enable` | `{ state, enabled }` → `{ state }` | `survival/needs` `setSurvivalEnabled` | P9c survival |
| `survival.needs.save` | `{ state, at }` → `{ ok, value: SavedSurvivalNeeds }` (the `survivalNeeds` save extension) | `survival/needs` `survivalSaveBlock` | P9c survival |
| `survival.needs.load` | `{ block, survival?, params?, at? }` → `{ ok, value: SurvivalState }`, or the value `{ ok: false, refusal: { code: unreadable_survival, field: block, keys } }` | `survival/needs` `readSurvivalBlock`, `survivalFromSave` | P9c survival |
| `survival.hud.initial` | `{}` → `{ hud }` (a new HUD state) | `survival/survival-hud` `initialSurvivalHud` | P9c survival |
| `survival.hud.view` | `{ survival?, params?, state?, hud?, now, visible?, stamina?, staminaConfig? }` → `{ ok, value: { visible, bars } }` | `survival/survival-hud` `survivalHudView` | P9c survival |
| `survival.hud.reduce` | `{ hud, events }` → `{ hud }` (a needs row's band changes as the bars' flashes) | `survival/survival-hud` `reduceSurvivalHud` | P9c survival |
| `survival.hud.stamina` | `{ hud, stamina: { current, max }, staminaConfig?, at }` → `{ hud, band, events }` | `survival/survival-hud` `reduceStaminaHud` | P9c survival |
| `survival.hud.systems` | `{ request, catalog }` → `{ ok, value: { needs, stamina, running, worldActivation } }`, or the value `{ ok: false, refusal: { code, field: request } }` | `survival/survival-systems` `survivalSystemsRunning` over `system-packs/composer` `resolveComposition`; `modules/module-activation` `resolveWorldActivation` | P9c survival |
| `survival.stamina.tuning` | `{ staminaConfig? }` → `{ ok, value: StaminaTuning }` | `stamina/stamina` `staminaTuningFromIR` | P9c survival |
| `survival.stamina.state` | `{ current, max, staminaConfig? }` → `{ state }` (`fresh`, `winded`, `exhausted`) | `stamina/stamina` `staminaStateOf` | P9c survival |
| `survival.stamina.spend` | `{ current, max, cost, staminaConfig? }` → `{ ok, value: StaminaSpendResult }` | `stamina/stamina` `spendStamina` | P9c survival |
| `survival.stamina.regen` | `{ current, max, ticks, rate?, inCombat?, encumbered?, staminaConfig? }` → `{ ok, value: StaminaRegenResult }` | `stamina/stamina` `regenerateStamina` | P9c survival |
| `survival.stamina.clock` | `{ lastTickAt, now, tickMs? }` → `{ ticks, lastTickAt }` | `stamina/stamina` `staminaRestClock` | P9c survival |
| `survival.stamina.pool.create` | `{ staminaConfig?, costs?, actions?, actors?, survivalActorId?, start?, state? }` → `{ session, view: { tuning, actors } }` | `game-engine/logic/StaminaPool` | P9c survival |
| `survival.stamina.pool.apply` | `{ session, ops }` → `{ results, view }`; ops `cost`, `afford`, `spend`, `rest`, `play`, `band`, `save` | `StaminaPool` `costOf`, `canAfford`, `spend`, `rest` (with `staminaRestClock`), `stateOf`, `serialize` | P9c survival |
| `traversal.affordances.tuning` | `{ traversal? }` (the World IR's `traversal` block) → `{ tuning }` (`TraversalTuning`; absent: core's defaults) | `traversal/traversal` `traversalTuningFromIR` | P9e traversal kernels (PL.native-traversal-rows slice 1, U106(1); core's P9e.core) |
| `traversal.affordances.links` | `{ traversal? }` → `{ links }` (the block's authored links as `TraversalLink`s) | `traversal/traversal` `traversalLinksFromIR` | P9e traversal kernels |
| `traversal.affordances.resolve` | `{ actor, from, links, modes, blocked?, geometry?, stamina?, tuning? }` → `{ affordances }` (every authored way out of `from`, refused ones included, sorted) | `traversal/traversal` `resolveAffordances` | P9e traversal kernels |
| `traversal.affordances.best` | `{ affordances, to }` → `{ best }` (the cheapest available affordance to `to`, or null) | `traversal/traversal` `bestAffordance` | P9e traversal kernels |
| `traversal.affordances.route` | `{ …resolve's args, to, maxSteps? }` → `{ route }` (`{ from, to, steps, cost, conditional }`, or null) | `traversal/traversal` `findRoute` | P9e traversal kernels |
| `traversal.affordances.graphFacts` | `{ links, tuning? }` → `{ facts }` (`traversal_link/3` per link, `traversal_cost/3` and `traversal_requires/3` per edge) | `traversal/traversal-facts` `traversalGraphFacts` | P9e traversal kernels |
| `traversal.vehicles.fromIR` | `{ vehicles? }` (the IR's `traversal.vehicles`) → `{ vehicles }` | `traversal/vehicles` `vehiclesFromIR` | P9e traversal kernels |
| `traversal.vehicles.resolve` | `{ vehicle, state, actor, at, verb }` → `{ resolution }` (`{ vehicle, actor, verb, action, available, refusal?, grants? }`) | `traversal/vehicles` `resolveVehicleVerb` | P9e traversal kernels |
| `traversal.vehicles.apply` | `{ state, actor, verb, resolution }` → `{ next }` (null for a refused verb) | `traversal/vehicles` `applyVehicleVerb` | P9e traversal kernels |
| `traversal.vehicles.actions` | `{ vehicle }` → `{ actions }` (`{ board, drive, disembark }`) | `traversal/vehicles` `vehicleActions` | P9e traversal kernels |
| `traversal.vehicles.seats` | `{ vehicle }` → `{ seats }` | `traversal/vehicles` `vehicleSeats` | P9e traversal kernels |
| `traversal.vehicles.modeFact` | `{ vehicle }` → `{ fact }` (`vehicle_mode/2`) | `traversal/vehicle-facts` `vehicleModeFact` | P9e traversal kernels |
| `traversal.vehicles.stateFacts` | `{ state }` → `{ facts }` | `traversal/vehicle-facts` `vehicleStateFacts` | P9e traversal kernels |
| `traversal.vehicles.stateDelta` | `{ before?, after }` → `{ delta: { retract, assert } }` | `traversal/vehicle-facts` `vehicleStateDelta` | P9e traversal kernels |
| `traversal.vehicles.anothers` | `{ state, actor }` → `{ anothers }` | `traversal/vehicles` `isAnothersVehicle` | P9e traversal kernels |
| `traversal.fastTravel.tuning` | `{ fastTravel? }` (the IR's `traversal.fastTravel`) → `{ tuning }` (`FastTravelTuning`) | `traversal/fast-travel` `fastTravelTuningFromIR` | P9e traversal kernels |
| `traversal.fastTravel.ceiling` | `{ tuning }` → `{ ceiling }` | `traversal/fast-travel` `fastTravelCeiling` | P9e traversal kernels |
| `traversal.fastTravel.hours` | `{ routeCost, tuning }` → `{ hours }` | `traversal/fast-travel` `fastTravelHours` | P9e traversal kernels |
| `traversal.fastTravel.plan` | `{ seed, actor, from, to, journey, route, tuning? }` → `{ plan }` (`{ …, cost, hours, ceiling, capped, steps, requires }`) | `traversal/fast-travel` `planFastTravel` | P9e traversal kernels |
| `traversal.fastTravel.arrival` | `{ actor, from, to }` → `{ delta }` | `traversal/fast-travel-facts` `fastTravelArrivalDelta` | P9e traversal kernels |
| `traversal.fastTravel.discovery` | `{ location, known }` → `{ delta }` | `traversal/fast-travel-facts` `discoveryDelta` | P9e traversal kernels |
| `traversal.groundSeating.tuning` | `{ params? }` → `GroundSeatTuning` (a `conformance/traversal/ground-seating.json` `tuning` case's `input` → its `expected`) | `ground-seating/ground-seat` `groundSeatTuning` | P9e traversal kernels |
| `traversal.groundSeating.footprint` | `{ xMm, zMm, params? }` → `{ points }` | `ground-seating/ground-seat` `footprintPoints` | P9e traversal kernels |
| `traversal.groundSeating.ground` | `{ probes, fromMm, params? }` → `{ found, heightMm, paved }` | `ground-seating/ground-seat` `drawnGround` | P9e traversal kernels |
| `traversal.groundSeating.target` | `{ meshMm, probes, params? }` → `{ reason, wantMm, onPaving }` | `ground-seating/ground-seat` `seatTarget` | P9e traversal kernels |
| `traversal.groundSeating.stand` | `{ bodyMm, probes, params? }` → `{ reason, heightMm, onPaving }` | `ground-seating/ground-seat` `standSeat` | P9e traversal kernels |
| `traversal.groundSeating.moved` | `{ from: { xMm, zMm }, to }` → `{ moved }` | `ground-seating/ground-seat` `movedSideways` | P9e traversal kernels |
| `traversal.groundSeating.initial` | `{}` → `{ state }` (a `SeatState`, not seated) | `ground-seating/ground-seat` `initialSeat` | P9e traversal kernels |
| `traversal.groundSeating.retarget` | `{ state, wantMm, at, params? }` → `{ state }` | `ground-seating/ground-seat` `retargetSeat` | P9e traversal kernels |
| `traversal.groundSeating.offsetAt` | `{ state, at, params? }` → `{ offsetMm }` | `ground-seating/ground-seat` `seatOffsetAt` | P9e traversal kernels |
| `traversal.groundSeating.unseat` | `{}` → `{ state }` | `ground-seating/ground-seat` `unseat` | P9e traversal kernels |
| `traversal.groundSeating.frame` | `{ bodies: [{ state?, wantMm?, at, unseat?, params? }], params? }` → `{ bodies: [{ state, offsetMm }] }` in input order: one call settles every carried body for a frame, exactly the single rows composed body by body (`.initial` for an absent state, `.unseat`, `.retarget`, `.offsetAt`; a body's own `params` over the frame's) | `ground-seating/ground-seat` `initialSeat`, `retargetSeat`, `seatOffsetAt`, `unseat` | P9e traversal kernels (PL.native-ground-seat-batch, U115) |
| `traversal.personal.tuning` | `{ params? }` → `{ tuning }` (`PersonalVehicleTuning`: kinds merged by id over the bicycle and horse, the cycle, on-foot rates) | `traversal/personal-vehicles` `personalVehicleTuning` | P9e traversal layers (PL.native-traversal-rows slice 2, U106(1); core's P9e.core) |
| `traversal.personal.pace` | `{ kind, params? }` → `{ pace }` (`{ walk, run, turn, strafe, back }` in thousandths; null kind: on foot) | `traversal/personal-vehicles` `personalPace` | P9e traversal layers |
| `traversal.personal.label` | `{ kind, params? }` → `{ label }` | `traversal/personal-vehicles` `personalVehicleLabel` | P9e traversal layers |
| `traversal.personal.modes` | `{ modes, lent?, from, to, params? }` → `{ modes, lent }` (what a host hands `setModes`) | `traversal/personal-vehicles` `personalVehicleModes` | P9e traversal layers |
| `traversal.personal.initial` | `{}` → `{ state }` (nobody riding) | `traversal/personal-vehicles` `initialPersonalVehicles` | P9e traversal layers |
| `traversal.personal.mount` | `{ state, actor, kind, inVehicle?, params? }` → `{ ok, refusal?, detail?, state, kind, pace, label, events }` | `traversal/personal-vehicles` `mountPersonalVehicle` | P9e traversal layers |
| `traversal.personal.dismount` | `{ state, actor, inVehicle?, params? }` → the same | `traversal/personal-vehicles` `dismountPersonalVehicle` | P9e traversal layers |
| `traversal.personal.cycle` | `{ state, actor, inVehicle?, params? }` → the same | `traversal/personal-vehicles` `cyclePersonalVehicle` | P9e traversal layers |
| `traversal.personal.saveRows` | `{ state }` → `{ riding }` (`{ <actor>: <kind> }`) | `traversal/personal-vehicles` `personalVehicleSaveRows` | P9e traversal layers |
| `traversal.personal.fromSave` | `{ riding?, params? }` → `{ state, dropped }` | `traversal/personal-vehicles` `personalVehiclesFromSave` | P9e traversal layers |
| `traversal.lending.lend` | `{ modes, lent?, mode, lender }` → `{ modes, lent }` | `traversal/mode-lending` `lendMode` | P9e traversal layers |
| `traversal.lending.giveBack` | `{ modes, lent?, mode, lender }` → `{ modes, lent }` | `traversal/mode-lending` `returnMode` | P9e traversal layers |
| `traversal.lending.canonical` | `{ lent?, modes }` → `{ lent }` | `traversal/mode-lending` `canonicalLent` | P9e traversal layers |
| `traversal.lending.vehicleLender` | `{ vehicle }` → `{ lender }` (`vehicle:<id>`) | `traversal/mode-lending` `vehicleLender` | P9e traversal layers |
| `traversal.lending.personalLender` | `{ kind }` → `{ lender }` (`personal:<kind>`) | `traversal/mode-lending` `personalLender` | P9e traversal layers |
| `traversal.rider.posture` | `{ actor, state?, vehicles? }` → `{ posture: { kind, aboard } }` (the personal kind ridden in `state`; the first world vehicle of `vehicles`, in canonical id order, that carries `actor`) | `traversal/rider-intent` `riderPostureOf` | P9e rider intent (PL.native-bundle-core; core's PL.core-ride-intent, U106(4)) |
| `traversal.rider.intent` | `{ posture: { kind, aboard } }` → `{ rider }` (`ride` aboard anything, null aboard nothing) | `traversal/rider-intent` `riderIntent` | P9e rider intent |
| `traversal.rider.body` | `{ prior, rider? }` → `{ body }` (the rider intent while there is one, else `prior`; both animation intents) | `traversal/rider-intent` `bodyIntent` | P9e rider intent |
| `traversal.rider.vehicleRiders` | `{ state }` → `{ riders }` (occupant → `ride`, canonical order; `{}` parked) | `traversal/rider-intent` `vehicleRiderIntents` | P9e rider intent |
| `traversal.save.block` | `{ planner?, vehicles?, fastTravel?, riding? }` → `{ key, block }` (the block stored at `currentState.extensions[key]`) | `traversal/traversal-save` `traversalSaveBlock`, `traversalBlockOf`, `TRAVERSAL_EXTENSION_KEY` | P9e traversal layers |
| `traversal.save.read` | `{ block? }` → `{ ok: true, value }` or `{ ok: false, keys }` | `traversal/traversal-save` `readTraversalBlock` | P9e traversal layers |
| `traversal.session.create` | `{ links?, tuning?, vehicles?, fastTravel?, seed?, stamina?, probe?, locomotion?, personal?, runsTraversal? }` → `{ session, view }` (view: the four layers' state; `runsTraversal: false`: the vehicles pack without traversal, `vehicles` and `personal` only) | `game-engine/logic/TraversalPlanner`, `VehicleRegistry`, `FastTravelDirector`, `StaminaPool`, `GameEventBus` (wired as core's doc §1) | P9e traversal layers (a session) |
| `traversal.session.apply` | `{ session, ops }` → `{ results, view }` (each op one core call under a named key, plus `events`, `orders`, `clock`; ops in "The traversal layers") | the same three layers, `traversal/personal-vehicles`, `traversal/traversal-save` | P9e traversal layers (a session) |
| `build.contract` | `{}` → core's tables, as `conformance/build/headless.json`'s `contract` states them (less `secretFixtures`, `rules`, `schemas.jsonSchemas`): schema ids, platforms, steps, artefact kinds, primary artefacts, statuses, refusal / note / issue / progress-issue codes in order, failure steps, reserved folders, timeouts, `secretKeyStandIn`, `hiddenDetail` | `build/headless-build` constants, `system-packs/schema` `SYSTEM_PACKS_LOCK_SCHEMA` | P10 headless build |
| `build.plan` | `{ request, context?: { lock?, files?, predicateSchemaHash? } }` → `{ ok, refusals: [{ code, field, detail }], notes: [{ code, field, detail }], plan }` | `build/headless-build` `planBuild` | P10 headless build |
| `build.checkResult` | `{ request, result, context? }` → `{ ok, issues: [{ code, field, detail }], summary: { status, platform, primary, bytes, open, line } \| null }` | `build/headless-build` `checkBuildResult` | P10 headless build |
| `build.checkProgress` | `{ request, events }` → `{ ok, issues: [{ code, field, detail }], summary: { step, stepNumber, steps, fraction, canStop, line } \| null }` | `build/headless-build` `checkBuildProgress` | P10 headless build |
| `build.size` | `{ bytes }` → `{ text }` | `build/headless-build` `formatBuildSize` | P10 headless build |
| `build.resultLine` | `{ result, hideDetails? }` → `{ line }` | `build/headless-build` `buildResultLine` | P10 headless build |
| `build.progressLine` | `{ event: { step, fraction } }` → `{ line }` | `build/headless-build` `buildProgressLine` | P10 headless build |
| `build.isSecretKey` | `{ key }` → `{ secret }` | `build/headless-build` `isSecretKey` | P10 headless build |
| `build.looksLikeSecret` | `{ value }` → `{ secret }` | `build/headless-build` `looksLikeSecret` | P10 headless build |
| `build.findSecrets` | `{ value }` (any JSON) → `{ fields }` (dotted, code-unit sorted; a credential key as `<credential>`) | `build/headless-build` `findSecrets` | P10 headless build |
| `build.pathProblem` | `{ path }` → `{ problem }` (`absolute`, `parent`, `backslash`, `empty-segment` or null) | `build/headless-build` `projectPathProblem` | P10 headless build |
| `build.foldMacos` | `{ path }` → `{ folded }` | `build/headless-build` `foldPathCaseMacos` | P10 headless build |
| `build.foldWindows` | `{ path }` → `{ folded }` | `build/headless-build` `foldPathCaseWindows` | P10 headless build |
| `build.insideDir` | `{ path, dir }` → `{ inside }` (as spelt) | `build/headless-build` `isInsideDir` | P10 headless build |
| `build.insideDirFolded` | `{ path, dir }` → `{ inside }` (under either fold) | `build/headless-build` `isInsideDirFolded` | P10 headless build |
| `build.compareCodeUnits` | `{ a, b }` → `{ order }` (-1, 0, 1) | `build/headless-build` `compareCodeUnits` | P10 headless build |
| `build.resolvePlatform` | `{ platform, host }` → `{ platform }` | `build/headless-build` `resolveBuildPlatform` | P10 headless build |
| `build.isPrimaryArtefact` | `{ platform, artefact: { path, kind } }` → `{ primary }` | `build/headless-build` `isPrimaryArtefactFor` | P10 headless build |
| `build.redactLogLine` | `{ line, context?: { projectDir?, homeDir?, userName? }, state?: { inPrivateKey } }` → `{ line }`, or `{ line, state: { inPrivateKey } }` when `state` is sent | `build/build-log-redaction` `redactBuildLogLine` | P10 build-log redaction |
| `build.redactLog` | `{ log: [line], context? }` → `{ log: [line] }` (as many lines out as in, one private-key state carried through) | `build/build-log-redaction` `redactBuildLog` | P10 build-log redaction |
| `progression.gamification.tuning` | `{ tuning? }` → `{ ok: true, value }`: core's tuning with the pack's `tuning` over it | `progression/gamification` `GAMIFICATION_TUNING` | P9i progression (PL.native-progression-rows) |
| `progression.gamification.levelForXp` | `{ total, thresholds? }` → `{ ok: true, value }` | `progression/gamification` `levelForXp` | P9i progression (PL.native-progression-rows) |
| `progression.gamification.nextLevelXp` | `{ level, thresholds? }` → `{ ok: true, value }` (0 at the top) | `progression/gamification` `nextLevelXp` | P9i progression (PL.native-progression-rows) |
| `progression.gamification.progressPermille` | `{ total, thresholds? }` → `{ ok: true, value }` | `progression/gamification` `levelProgressPermille` | P9i progression (PL.native-progression-rows) |
| `progression.gamification.tier` | `{ level, labels? }` → `{ ok: true, value }` | `progression/gamification` `levelTier` | P9i progression (PL.native-progression-rows) |
| `progression.gamification.table` | `{ bundle?, tuning?, overrides? }` → `{ ok: true, value }`: the XP event table | `progression/gamification` `xpEventTable` | P9i progression (PL.native-progression-rows) |
| `progression.gamification.achievements` | `{}` → `{ ok: true, value }`: the catalogue in order | `progression/gamification` `ACHIEVEMENTS` | P9i progression (PL.native-progression-rows) |
| `progression.gamification.dailyIndex` | `{ date }` → `{ ok: true, value }` | `progression/gamification` `dailyTemplateIndex` | P9i progression (PL.native-progression-rows) |
| `progression.gamification.previousDate` | `{ date }` → `{ ok: true, value }` | `progression/gamification` `previousDateKey` | P9i progression (PL.native-progression-rows) |
| `progression.gamification.dailyChallenge` | `{ daily: { dateKey, progress, completed } }` → `{ ok: true, value }` | `progression/gamification` `dailyChallengeView` | P9i progression (PL.native-progression-rows) |
| `progression.gamification.streakTenths` | `{ streak, tuning? }` → `{ ok: true, value }` | `progression/gamification` `streakMultiplierTenths` | P9i progression (PL.native-progression-rows) |
| `progression.gamification.streakXp` | `{ reward, streak, tuning? }` → `{ ok: true, value }` | `progression/gamification` `streakXp` | P9i progression (PL.native-progression-rows) |
| `progression.gamification.initial` | `{}` → `{ ok: true, value }`: a new learner's state | `progression/gamification` `emptyGamification` | P9i progression (PL.native-progression-rows) |
| `progression.gamification.step` | `{ run: { state, date }, step: { do, … }, tuning?, config?, at? }` → `{ ok: true, value }` with `{ run, events, signals, refusal? }`; a refused step (`bad_date`, `unknown_award`, `unknown_event`, which an unknown step kind also answers) is a value | `progression/gamification` `applyGamification` | P9i progression (PL.native-progression-rows) |
| `progression.gamification.view` | `{ state, config? }` → `{ ok: true, value }`: what a progress panel draws | `progression/gamification` `gamificationView` | P9i progression (PL.native-progression-rows) |
| `progression.modules.definitions` | `{}` → `{ ok: true, value }` with `{ definitions, verdicts }` | `progression/feature-modules` `FEATURE_MODULE_DEFINITIONS`, `FEATURE_MODULE_VERDICTS` | P9i progression (PL.native-progression-rows) |
| `progression.modules.bundleModules` | `{ bundle }` → `{ ok: true, value }` (`[]` for an unknown bundle) | `feature-modules/genre-bundles` `getDefaultModulesForGenre` | P9i progression (PL.native-progression-rows) |
| `progression.modules.resolve` | `{ ids, bundle? }` → `{ ok: true, value }`: enabled, refused (values) and the contributions | `progression/feature-modules` `resolveFeatureModules` | P9i progression (PL.native-progression-rows) |
| `progression.modules.genre` | `{ genre }` → `{ ok: true, value }` with `{ genre, bundle, featureModules, enabled, refused, tabsDeclared, tabs, configs }` (the corpus's `genre` record) | `game-genres/resolution` `resolveGenre`, `getDefaultModulesForGenre`, `resolveFeatureModules`, `ui/pause-menu-model` `DEFAULT_MENU_TABS` and `PauseMenuModel`, `bundleModuleConfigs` | P9i progression (PL.native-progression-rows) |
| `progression.modules.configs` | `{ bundle }` → `{ ok: true, value }` | `progression/feature-modules` `bundleModuleConfigs` | P9i progression (PL.native-progression-rows) |
| `progression.modules.proficiencyTiers` | `{ tierLabels? }` → `{ ok: true, value }` | `progression/feature-modules` `proficiencyTiers` | P9i progression (PL.native-progression-rows) |
| `progression.modules.proficiency` | `{ scores, tiers?, scale? }` → `{ ok: true, value }` | `progression/feature-modules` `proficiencyOf` | P9i progression (PL.native-progression-rows) |
| `progression.modules.difficultyTiers` | `{ tierLabels? }` → `{ ok: true, value }` | `progression/feature-modules` `difficultyTiers` | P9i progression (PL.native-progression-rows) |
| `progression.modules.difficulty` | `{ score, tiers? }` → `{ ok: true, value }` | `progression/feature-modules` `difficultyParams` | P9i progression (PL.native-progression-rows) |
| `progression.modules.performance` | `{ records }` → `{ ok: true, value }` | `progression/feature-modules` `performanceScore` | P9i progression (PL.native-progression-rows) |
| `progression.modules.adjust` | `{ records, current }` → `{ ok: true, value }` | `progression/feature-modules` `adjustDifficulty` | P9i progression (PL.native-progression-rows) |
| `progression.modules.applyAdjustment` | `{ adjustment, objectiveCount, estimatedMinutes }` → `{ ok: true, value }` | `progression/feature-modules` `applyAdjustment` | P9i progression (PL.native-progression-rows) |
| `progression.modules.records` | `{ quests }` → `{ ok: true, value }` | `progression/feature-modules` `performanceRecords` | P9i progression (PL.native-progression-rows) |
| `progression.skills.domain` | `{}` → `{ ok: true, value }`: the language and guild domain trees as a World IR `skills` section | `skills/domain-trees` `DOMAIN_SKILL_TREES` | P9i progression (PL.native-progression-rows) |
| `progression.save.build` | `{ gamification?, skills? }` → `{ ok: true, value }`: the `progression` save block | `progression/progression-save` `progressionSaveBlock` | P9i progression (PL.native-progression-rows) |
| `progression.save.read` | `{ block }` → `{ ok: true, value }` with core's `{ ok: true, value }` or `{ ok: false, keys }` | `progression/progression-save` `readProgressionBlock` | P9i progression (PL.native-progression-rows) |
| `progression.save.write` | `{ block }` → `{ ok: true, value }`: the block as the writer stores it | `progression/progression-save` `progressionBlockOf` | P9i progression (PL.native-progression-rows) |
| `skill.ir.tuning` | `{ ir? }` → `{ ok: true, value }` | `skills/skills` `skillTuningFromIR` | P9i skill trees (PL.native-progression-rows) |
| `skill.ir.skills` | `{ ir?, tuning? }` → `{ ok: true, value }` | `skills/skills` `skillDefinitionsFromIR` | P9i skill trees (PL.native-progression-rows) |
| `skill.ir.trees` | `{ ir? }` → `{ ok: true, value }` | `skills/skills` `skillTreesFromIR` | P9i skill trees (PL.native-progression-rows) |
| `skill.advancement.resolve` | `{ actor, skill, skillId?, level, banked, levels, tuning }` → `{ ok: true, value }`: the price and the verdict (refusal a value) | `skills/skills` `resolveAdvance` | P9i skill trees (PL.native-progression-rows) |
| `skill.advancement.xpForLevel` | `{ skill, level, tuning }` → `{ ok: true, value }`: one level's price | `skills/skills` `xpForLevel` | P9i skill trees (PL.native-progression-rows) |
| `skill.advancement.maxLevel` | `{ skill, tuning }` → `{ ok: true, value }` | `skills/skills` `maxLevelOf` | P9i skill trees (PL.native-progression-rows) |
| `skill.unlocks.resolve` | `{ actor, node, nodeId?, points, unlocked, tuning }` → `{ ok: true, value }`: cost, `requires`, `conditional` and core's own refusal (a value) | `skills/skills` `resolveUnlock` | P9i skill trees (PL.native-progression-rows) |
| `skill.unlocks.requirements` | `{ node }` → `{ ok: true, value }` | `skills/skills` `nodeRequirements` | P9i skill trees (PL.native-progression-rows) |
| `skill.unlocks.cost` | `{ node, tuning }` → `{ ok: true, value }` | `skills/skills` `nodeCost` | P9i skill trees (PL.native-progression-rows) |
| `skill.effects.modifiers` | `{ effects }` → `{ ok: true, value }` as `{ param: total }` | `skills/skill-effects` `skillModifiers` | P9i skill trees (PL.native-progression-rows) |
| `skill.effects.unlocks` | `{ effects }` → `{ ok: true, value }` | `skills/skill-effects` `unlockedActions` | P9i skill trees (PL.native-progression-rows) |
| `skill.effects.permits` | `{ effects }` → `{ ok: true, value }` | `skills/skill-effects` `permittedThings` | P9i skill trees (PL.native-progression-rows) |
| `skill.effects.apply` | `{ snapshot, effects }` → `{ ok: true, value }`: the snapshot modified | `skills/skill-effects` `withSkillModifiers` | P9i skill trees (PL.native-progression-rows) |
| `skill.effects.modifierOf` | `{ effects, parameter }` → `{ ok: true, value }` | `skills/skill-effects` `modifierOf` | P9i skill trees (PL.native-progression-rows) |
| `skill.trees.view` | `{ trees, skills?, tuning?, actor }` → `{ ok: true, value }`: the tree a skill panel draws | `skills/skill-view` `buildSkillView` | P9i skill trees (PL.native-progression-rows) |
| `skill.trees.funded` | `{ trees, skill }` → `{ ok: true, value }` | `skills/skills` `treesFundedBy` | P9i skill trees (PL.native-progression-rows) |
| `skill.trees.depth` | `{ tree, node }` → `{ ok: true, value }` | `skills/skills` `nodeDepth` | P9i skill trees (PL.native-progression-rows) |
| `skill.trees.facts` | `{ trees, tuning }` → `{ ok: true, value }`: one clause per line | `skills/skill-facts` `skillTreeFacts` | P9i skill trees (PL.native-progression-rows) |
| `skill.create` | `{ skills?, trees?, tuning?, state?, kb? }` → `{ session, view: { roster, kb } }`; `kb` (a program, or a list of clauses) is a native KB the session consults and owns; a program the KB refuses is `[invalid-input]` | `game-engine/logic/SkillProgression` `new SkillProgression` | P9i skill trees (PL.native-progression-rows) |
| `skill.register` | `{ session, actor: { id, levels?, xp?, points?, unlocked? } }` → `{ ok: true, value, events }`: the fact delta | `game-engine/logic/SkillProgression` `register` | P9i skill trees (PL.native-progression-rows) |
| `skill.unregister` | `{ session, actor }` → `{ ok: true, value, events }` | `game-engine/logic/SkillProgression` `unregister` | P9i skill trees (PL.native-progression-rows) |
| `skill.award` | `{ session, actor, skill, amount }` → `{ ok: true, value, events }` | `game-engine/logic/SkillProgression` `award` | P9i skill trees (PL.native-progression-rows) |
| `skill.priceOfNextLevel` | `{ session, actor, skill }` → `{ ok: true, value, events }` | `game-engine/logic/SkillProgression` `priceOfNextLevel` | P9i skill trees (PL.native-progression-rows) |
| `skill.canAdvance` | `{ session, actor, skill }` → `{ ok: true, value, events }` | `game-engine/logic/SkillProgression` `canAdvance` | P9i skill trees (PL.native-progression-rows) |
| `skill.advance` | `{ session, actor, skill }` → `{ ok: true, value, events }` | `game-engine/logic/SkillProgression` `advance` | P9i skill trees (PL.native-progression-rows) |
| `skill.canUnlock` | `{ session, actor, node }` → `{ ok: true, value, events }`: resolution, then `skill_goal_met/2` in the KB (no KB: every goal unmet), then permissibility | `game-engine/logic/SkillProgression` `canUnlock` | P9i skill trees (PL.native-progression-rows) |
| `skill.unlock` | `{ session, actor, node }` → `{ ok: true, value, events }`: `performed`, or a refusal value (`unknown`, `owned`, `points`, `requires`, `forbidden`); with a KB a node's goals are core's `skill_goal_met/2`'s (U106(7)), with none a node that asks anything stays locked | `game-engine/logic/SkillProgression` `unlock` | P9i skill trees (PL.native-progression-rows) |
| `skill.view` | `{ session, actor }` → `{ ok: true, value, events }` | `game-engine/logic/SkillProgression` `viewOf` | P9i skill trees (PL.native-progression-rows) |
| `skill.effectsOf` | `{ session, actor }` → `{ ok: true, value, events }` | `game-engine/logic/SkillProgression` `effectsOf` | P9i skill trees (PL.native-progression-rows) |
| `skill.modifiersOf` | `{ session, actor }` → `{ ok: true, value, events }` with `{ param: total }` | `game-engine/logic/SkillProgression` `modifiersOf` | P9i skill trees (PL.native-progression-rows) |
| `skill.serialize` | `{ session }` → `{ ok: true, value, events }`: the roster a save carries | `game-engine/logic/SkillProgression` `serialize` | P9i skill trees (PL.native-progression-rows) |
| `skill.restore` | `{ session, state }` → `{ ok: true, value, events }` (silent) | `game-engine/logic/SkillProgression` `restore` | P9i skill trees (PL.native-progression-rows) |
| `skill.publishWorld` | `{ session }` → `{ ok: true, value, events }`: clauses asserted (0 with no KB) | `game-engine/logic/SkillProgression` `publishWorld` | P9i skill trees (PL.native-progression-rows) |
| `skill.publishActors` | `{ session }` → `{ ok: true, value, events }`: clauses asserted (0 with no KB) | `game-engine/logic/SkillProgression` `publishActors` | P9i skill trees (PL.native-progression-rows) |
| `skill.lastWriteRefusal` | `{ session }` → `{ ok: true, value, events }`: why the last write was refused, or null | `game-engine/logic/SkillProgression` `lastWriteRefusal` | P9i skill trees (PL.native-progression-rows) |
| `skill.kb.liveFacts` | `{ prologFacts }` → `{ ok: true, value: { live: [{ fact, clause }], dropped: [{ at, code }] } }` | `progression/skill-kb` `skillKbLiveFactsOf` | P9i skill KB live facts (PL.native-bundle-core-r2; core's PL.core-skill-kb-live-facts, PL.core-skill-kb-rule-head-facts) |
| `skill.kb.loadJson` | `{ currentState }` → `{ ok: true, facts, dropped, roster }` or `{ ok: false, refusal }`: what a load recomposes the skill KB from | `progression/skill-kb` `skillKbLoadJson` | P1 village-state save (PL.native-village-save-rows; core's P1.core, PL.core-save-conversations-projection) |
| `skill.kb.compose` | `{ pack?, world?, facts? }` → `{ ok: true, value }`: the program a recomposing host consults | `progression/skill-kb` `composeSkillKbProgram` | P9i skill KB live facts (PL.native-bundle-core-r2; core's PL.core-skill-kb-live-facts, PL.core-skill-kb-rule-head-facts) |
| `skill.kb.open` | `{ program?, pack?, skills?, trees?, tuning? }` → `{ session, view: { facts } }`: a skill session with a native KB of its own | `progression/skill-kb` `SkillKbSession.open` | P9i skill KB live facts (PL.native-bundle-core-r2; core's PL.core-skill-kb-live-facts, PL.core-skill-kb-rule-head-facts) |
| `skill.kb.load` | `{ session, currentState }` → `{ ok: true, value: { ok: true, dropped } or { ok: false, refusal } }` | `progression/skill-kb` `SkillKbSession.load` | P9i skill KB live facts (PL.native-bundle-core-r2; core's PL.core-skill-kb-live-facts, PL.core-skill-kb-rule-head-facts) |
| `skill.kb.assert` | `{ session, fact }` → `{ ok: true, value: { changed } or { changed: false, refusal } }` | `progression/skill-kb` `SkillKbSession.assert` | P9i skill KB live facts (PL.native-bundle-core-r2; core's PL.core-skill-kb-live-facts, PL.core-skill-kb-rule-head-facts) |
| `skill.kb.retract` | `{ session, fact }` → `{ ok: true, value: { changed } or { changed: false, refusal } }` | `progression/skill-kb` `SkillKbSession.retract` | P9i skill KB live facts (PL.native-bundle-core-r2; core's PL.core-skill-kb-live-facts, PL.core-skill-kb-rule-head-facts) |
| `skill.kb.canUnlock` | `{ session, actor, node }` → `{ ok: true, value }`: the unlock decision over the current KB | `progression/skill-kb` `SkillKbSession.canUnlock` | P9i skill KB live facts (PL.native-bundle-core-r2; core's PL.core-skill-kb-live-facts, PL.core-skill-kb-rule-head-facts) |
| `skill.kb.unlock` | `{ session, actor, node }` → `{ ok: true, value }`: the unlock report | `progression/skill-kb` `SkillKbSession.unlock` | P9i skill KB live facts (PL.native-bundle-core-r2; core's PL.core-skill-kb-live-facts, PL.core-skill-kb-rule-head-facts) |
| `skill.kb.facts` | `{ session }` → `{ ok: true, value }`: the live clauses, in clause order | `progression/skill-kb` `SkillKbSession.facts` | P9i skill KB live facts (PL.native-bundle-core-r2; core's PL.core-skill-kb-live-facts, PL.core-skill-kb-rule-head-facts) |
| `skill.kb.savedFacts` | `{ session }` → `{ ok: true, value }`: the live facts as `currentState.prologFacts` keeps them | `progression/skill-kb` `SkillKbSession.savedFacts` | P9i skill KB live facts (PL.native-bundle-core-r2; core's PL.core-skill-kb-live-facts, PL.core-skill-kb-rule-head-facts) |
| `skill.kb.program` | `{ session }` → `{ ok: true, value }`: what a recomposing host would consult now | `progression/skill-kb` `SkillKbSession.program` | P9i skill KB live facts (PL.native-bundle-core-r2; core's PL.core-skill-kb-live-facts, PL.core-skill-kb-rule-head-facts) |
| `skill.kb.serialize` | `{ session }` → `{ ok: true, value }`: the session's roster, for the save's skills block | `progression/skill-kb` `SkillKbSession.progression` | P9i skill KB live facts (PL.native-bundle-core-r2; core's PL.core-skill-kb-live-facts, PL.core-skill-kb-rule-head-facts) |
| `ui.genreHud` | `{ op: config, view, genre_view, config_of or view_of, ...input }` (a `conformance/ui/genre-hud-cases.json` case's `op` and `input`; `config_of` / `view_of` take a game's own settings, `{ genreConfig }` or `{ recipe, world? }`, plus `state?` for `view_of`) → its `expected` shape: `{ ok: true, value }` or a refusal VALUE `{ ok: false, refusal: { code, field } }` (`unresolved_recipe` also carries `reason`); an unknown `op` is an error `[unknown-op]` | `ui/genre-hud-corpus` `runGenreHudOp` (`genre-hud-model`, `genreHudConfigOf`; `game-genres/resolution` `resolveGameGenre` for a recipe) | P9a.native (U84); `config_of` / `view_of` PL.native-genre-hud-config (U92(2)) |
| `ui.rulesPanel` | `{ op: panel, card, byCategory, byType or isActive, ...input }` (a `conformance/ui/rules-panel-cases.json` case's `op` and `input`) → its `expected` shape; an unknown `op` is an error `[unknown-op]`, an input of the wrong JSON type `[invalid-input]` | `ui/rules-panel-corpus` `runRulesPanelOp` (`rules-panel-model`) | P9a.native (U84) |
| `packs.compose` | `{ recipe?, world?, game?, engine?, catalog: { index, manifests } }` → core's `Composition` (packs, settings, activation, overrides; a refused choice is a `refusals` entry; a refused recipe, preset, request or engine is an error with a code) | `system-packs/composer` `resolveComposition` | SP.composer-native (U62(1)) |
| `passBy.contract` | `{}` → `{ constants, names, measuredAbreastS, sideFrames }` — every PASS_BY_* constant keyed as core's corpus contract keys it, with its export name | `pass-by/pass-by` constants (`PASS_BY_*`, `PASS_BY_ABREAST_MEASURED_S`, `PASS_BY_SIDE_FRAMES`) | P4 villager pass-by (PL.native-pass-by-rows; core's PL.pass-by-core) |
| `passBy.guardFloor` | `{ villagerRadius?, playerRadius? }` → `{ floorM }` (absent or null: core's default body) | `pass-by/pass-by` `passByGuardFloor` | P4 villager pass-by (PL.native-pass-by-rows; core's PL.pass-by-core) |
| `passBy.keepClear` | `{ at, velocity, player, playerVelocity, villagerRadius?, playerRadius?, maxSpeed?, side? }` → `{ acted, velocity, side }` | `pass-by/pass-by` `keepClearOfPlayer` | P4 villager pass-by (PL.native-pass-by-rows; core's PL.pass-by-core) |
| `passBy.planStepAside` | `{ villager: { at, velocity, path, radius? }, player: { at, velocity?, radius? }, room?: { plus?, minus? } }` → core's decision (a refusal `{ stepAside: false, reason, … }` is a value) | `pass-by/pass-by` `planStepAside` | P4 villager pass-by (PL.native-pass-by-rows; core's PL.pass-by-core) |
| `passBy.planRound` | `{ here, next, player, villagerRadius?, playerRadius? }` → `{ way }` (three points, or null) | `pass-by/pass-by` `planRoundPlayer` | P4 villager pass-by (PL.native-pass-by-rows; core's PL.pass-by-core) |
| `passBy.distanceToSegment` | `{ p, a, b }` → `{ distanceM }` | `pass-by/pass-by` `passByDistanceToSegment` | P4 villager pass-by (PL.native-pass-by-rows; core's PL.pass-by-core) |
| `passBy.replay` | `{ scene: { dt?, seconds, obstacles?, player: { at, radius?, legs? }, villagers: [{ id, at, path, speed?, radius? }], controls? } }` → core's `PassByReplay` (`{ frames, guardFloorM, villagers, player }`) | `pass-by/pass-by-replay` `replayPassBy` | P4 villager pass-by (PL.native-pass-by-rows; core's PL.pass-by-core) |
| `chatCefr.section` | `{ section? }` → `{ valid, why, targetLanguage, targetLanguageName, lexiconReason, lexiconSize, hasMessages }` (an absent, null or malformed section answers `valid: false` and why, never a refusal) | the World IR's `chatCefr` section, held to its declared shape | P9h live NPC chat CEFR adaptation (PL.native-chat-cefr-rows slice 1; U110(3), U118) |
| `chatCefr.levelRow` | `{ section, level }` → `{ row }` (`level` one of A1-C2, exactly) | the section's `levels` | P9h live NPC chat CEFR adaptation (PL.native-chat-cefr-rows slice 1) |
| `chatCefr.lineRule` | `{}` → `{ englishEvidenceMinLength, glossArticles, clauseEndPattern }` | the line rule's constants (the corpus's `lineLanguageRule`) | P9h live NPC chat CEFR adaptation (PL.native-chat-cefr-rows slice 1) |
| `chatCefr.normalizeWord` | `{ text }` → `{ key }` (NFC, curly apostrophes, whitespace runs, then core's word key) | `language-learning/word-key` `wordKey` | P9h live NPC chat CEFR adaptation (PL.native-chat-cefr-rows slice 1) |
| `chatCefr.npcMode` | `{ section, level, npcId }` → `{ hash, bucket, mode }` | `language-learning/adaptation` `npcHash`; the section's `npcLanguageModes` | P9h live NPC chat CEFR adaptation (PL.native-chat-cefr-rows slice 1) |
| `chatCefr.translateWord` | `{ section, word }` → `{ translation }` (`{ word, translation, alternatives, partOfSpeech, difficulty, context, source }`, or null) | the section's `lexicon` | P9h live NPC chat CEFR adaptation (PL.native-chat-cefr-rows slice 1) |
| `chatCefr.vocabHintFor` | `{ section, word }` → `{ hint }` (`{ word, translation, context?, partOfSpeech?, difficulty? }`, or null) | the section's `lexicon` | P9h live NPC chat CEFR adaptation (PL.native-chat-cefr-rows slice 1) |
| `chatCefr.shouldShowVocabHint` | `{ section, level, newWordIndex, difficulty, mastered }` → `{ show }` (`difficulty` may be null: beginner) | the section's `levels[level].hints` | P9h live NPC chat CEFR adaptation (PL.native-chat-cefr-rows slice 1) |
| `chatCefr.vocabHintsForLine` | `{ section, line, level, state?, mastered? }` → `{ hints, state }` (only target-language words: a homograph by its gloss or the nearest evidence) | the section's `levels` and `lexicon` | P9h live NPC chat CEFR adaptation (PL.native-chat-cefr-rows slice 1; PL.pipelines-hint-language-filter) |
| `chatCefr.messageKind` | `{ section, message: { role, content? } }` → `{ row }` (the kind row, or null) | the section's `messages.kinds` | P9h live NPC chat CEFR adaptation (PL.native-chat-cefr-rows slice 1) |
| `chatCefr.messageGetsHints` | `{ section, message }` → `{ hints }` | the section's `messages.kinds` and `messages.hints` | P9h live NPC chat CEFR adaptation (PL.native-chat-cefr-rows slice 1) |
| `chatCefr.messageHints` | `{ section, message, level, state?, mastered? }` → `{ hints, state }` (a line not read for hints: none, the state unchanged) | the section's `messages`, `levels` and `lexicon` | P9h live NPC chat CEFR adaptation (PL.native-chat-cefr-rows slice 1) |
| `modules.activate` | `{ ir }` or `{ genre }` or `{}` → `{ source, active, predicatePacks, hostInterfaces, reason }` | `modules/module-activation` | P9 (Godot's fork has the same row) |
| `modules.table` | `{}` → core's `moduleActivationTable()` | same | P9 |
| `prolog.packs` | `{ areas? }` → `{ packs: [{ area, prolog, runtimePredicates }], order, unknown }` | `prolog/predicate-packs` | P9 |
| `mechanics.run` | `{ ir: { meta: { genreConfig, enabledModules? }, routines? }, seed, steps }` (a `conformance/modules/mechanic-runtime.json` case's `input`) → `{ plan, steps, events }`; an IR without a `meta.genreConfig.id`, a seed or a step of the wrong JSON type is an error `[invalid-input]`, a step op core's runner does not apply `[unknown-op]`; `meta.enabledModules` goes to core unchecked (not an array: the genre decides, as `modules.activate` answers) | `game-engine/mechanic-runtime-corpus` `runMechanicRuntimeCase` over `game-engine/mechanic-runtime` `createMechanicRuntime` | P9a.native (U84) |
| `layout.ops` | `{}` → `{ layout, composition }` — core's `LAYOUT_OPS` and `COMPOSITION_OPS` | `editor/layout/corpus`, `editor/layout/composition/corpus` | L.native-layout (U36) |
| `layout.isDoorPartName` | a `conformance/layout/` case's `input` → its `expected` shape | `editor/layout/corpus` `runLayoutOp('isDoorPartName')` | L.native-layout |
| `layout.faceYawOf` | a `conformance/layout/` case's `input` → its `expected` shape | `editor/layout/corpus` `runLayoutOp('faceYawOf')` | L.native-layout |
| `layout.chooseDoorPart` | a `conformance/layout/` case's `input` → its `expected` shape | `editor/layout/corpus` `runLayoutOp('chooseDoorPart')` | L.native-layout |
| `layout.bodyStature` | a `conformance/layout/` case's `input` → its `expected` shape | `editor/layout/corpus` `runLayoutOp('bodyStature')` | L.native-layout |
| `layout.fitBuildingToLot` | a `conformance/layout/` case's `input` → its `expected` shape | `editor/layout/corpus` `runLayoutOp('fitBuildingToLot')` | L.native-layout |
| `layout.buildingAreaOf` | a `conformance/layout/` case's `input` → its `expected` shape | `editor/layout/corpus` `runLayoutOp('buildingAreaOf')` | PL.native-survival-rows' re-pin (core's PL.fit-front-line) |
| `layout.findFitOverlaps` | a `conformance/layout/` case's `input` → its `expected` shape | `editor/layout/corpus` `runLayoutOp('findFitOverlaps')` | L.native-layout |
| `layout.settleSeparation` | a `conformance/layout/` case's `input` → its `expected` shape | `editor/layout/corpus` `runLayoutOp('settleSeparation')` | L.native-layout |
| `layout.settleBodies` | a `conformance/layout/` case's `input` → its `expected` shape | `editor/layout/corpus` `runLayoutOp('settleBodies')` | L.native-layout |
| `layout.settleFittedBuildings` | a `conformance/layout/` case's `input` → its `expected` shape | `editor/layout/corpus` `runLayoutOp('settleFittedBuildings')` | L.native-layout |
| `layout.settleClearance` | a `conformance/layout/` case's `input` → its `expected` shape | `editor/layout/corpus` `runLayoutOp('settleClearance')` | L.native-layout |
| `layout.clearancePairGap` | a `conformance/layout/` case's `input` → its `expected` shape | `editor/layout/corpus` `runLayoutOp('clearancePairGap')` | L.native-layout |
| `layout.markerClearance` | a `conformance/layout/` case's `input` → its `expected` shape | `editor/layout/corpus` `runLayoutOp('markerClearance')` | L.native-layout |
| `layout.plantWallClearance` | a `conformance/layout/` case's `input` → its `expected` shape | `editor/layout/corpus` `runLayoutOp('plantWallClearance')` | L.native-layout |
| `layout.settleBuildingMaxShift` | a `conformance/layout/` case's `input` → its `expected` shape | `editor/layout/corpus` `runLayoutOp('settleBuildingMaxShift')` | L.native-layout |
| `layout.pairingSeatSink` | a `conformance/layout/` case's `input` → its `expected` shape | `editor/layout/corpus` `runLayoutOp('pairingSeatSink')` | L.native-layout |
| `layout.layoutObstaclesOf` | a `conformance/layout/` case's `input` → its `expected` shape | `editor/layout/corpus` `runLayoutOp('layoutObstaclesOf')` | L.native-layout |
| `layout.plantTrunkOutline` | a `conformance/layout/` case's `input` → its `expected` shape | `editor/layout/corpus` `runLayoutOp('plantTrunkOutline')` | L.native-layout |
| `layout.layoutConstants` | a `conformance/layout/` case's `input` → its `expected` shape | `editor/layout/corpus` `runLayoutOp('layoutConstants')` | L.native-layout |
| `layout.startClearOutline` | a `conformance/layout/` case's `input` → its `expected` shape | `editor/layout/corpus` `runLayoutOp('startClearOutline')` | P9a.native (core's PL.start-clearance, U78) |
| `layout.settleDoorFrontage` | a `conformance/layout/` case's `input` → its `expected` shape | `editor/layout/corpus` `runLayoutOp('settleDoorFrontage')` | PL.native-survival-rows' re-pin (core's PL.brightwater-door-facing) |
| `layout.doorApproachOutline` | a `conformance/layout/` case's `input` → its `expected` shape | `editor/layout/corpus` `runLayoutOp('doorApproachOutline')` | PL.native-survival-rows' re-pin (core's PL.brightwater-door-facing) |
| `layout.buildGroundPlan` | a `conformance/layout/` case's `input` → its `expected` shape | `editor/layout/corpus` `runLayoutOp('buildGroundPlan')` | L.native-layout |
| `layout.gradeTerrain` | a `conformance/layout/` case's `input` → its `expected` shape | `editor/layout/corpus` `runLayoutOp('gradeTerrain')` | L.native-layout |
| `layout.followSettledBuildings` | a `conformance/layout/` case's `input` → its `expected` shape | `editor/layout/corpus` `runLayoutOp('followSettledBuildings')` | L.native-layout |
| `layout.pathMouths` | a `conformance/layout/` case's `input` → its `expected` shape | `editor/layout/corpus` `runLayoutOp('pathMouths')` | L.native-layout |
| `layout.lanternsAtPathMouths` | a `conformance/layout/` case's `input` → its `expected` shape | `editor/layout/corpus` `runLayoutOp('lanternsAtPathMouths')` | L.native-layout |
| `layout.keepPlantPropsOffPaving` | a `conformance/layout/` case's `input` → its `expected` shape | `editor/layout/corpus` `runLayoutOp('keepPlantPropsOffPaving')` | L.native-layout |
| `layout.trimGeneratedPoints` | a `conformance/layout/` case's `input` → its `expected` shape | `editor/layout/corpus` `runLayoutOp('trimGeneratedPoints')` | L.native-layout |
| `layout.keepLookNeighbours` | a `conformance/layout/` case's `input` → its `expected` shape | `editor/layout/corpus` `runLayoutOp('keepLookNeighbours')` | L.native-layout |
| `layout.keepStatedRows` | a `conformance/layout/` case's `input` → its `expected` shape | `editor/layout/corpus` `runLayoutOp('keepStatedRows')` | L.native-layout |
| `layout.planDistances` | a `conformance/layout/` case's `input` → its `expected` shape | `editor/layout/corpus` `runLayoutOp('planDistances')` | L.native-layout |
| `layout.margins` | a `conformance/layout/` case's `input` → its `expected` shape | `editor/layout/corpus` `runLayoutOp('margins')` | L.native-layout |
| `layout.readGroundLayers` | a `conformance/layout/` case's `input` → its `expected` shape | `editor/layout/corpus` `runLayoutOp('readGroundLayers')` | L.native-layout |
| `layout.resolveGroundPaint` | a `conformance/layout/` case's `input` → its `expected` shape | `editor/layout/corpus` `runLayoutOp('resolveGroundPaint')` | L.native-layout |
| `layout.groundNoise` | a `conformance/layout/` case's `input` → its `expected` shape | `editor/layout/corpus` `runLayoutOp('groundNoise')` | L.native-layout |
| `layout.groundCoverage` | a `conformance/layout/` case's `input` → its `expected` shape | `editor/layout/corpus` `runLayoutOp('groundCoverage')` | L.native-layout |
| `layout.groundLayerWeights` | a `conformance/layout/` case's `input` → its `expected` shape | `editor/layout/corpus` `runLayoutOp('groundLayerWeights')` | L.native-layout |
| `layout.clump` | a `conformance/layout/` case's `input` → its `expected` shape | `editor/layout/corpus` `runLayoutOp('clump')` | L.native-layout |
| `layout.lookHash01` | a `conformance/layout/` case's `input` → its `expected` shape | `editor/layout/corpus` `runLayoutOp('lookHash01')` | L.native-layout |
| `layout.lookNeighbours` | a `conformance/layout/` case's `input` → its `expected` shape | `editor/layout/corpus` `runLayoutOp('lookNeighbours')` | L.native-layout |
| `layout.lookPropStands` | a `conformance/layout/` case's `input` → its `expected` shape | `editor/layout/corpus` `runLayoutOp('lookPropStands')` | L.native-layout |
| `layout.backdropRing` | a `conformance/layout/` case's `input` → its `expected` shape | `editor/layout/corpus` `runLayoutOp('backdropRing')` | L.native-layout |
| `layout.backdropFrame` | a `conformance/layout/` case's `input` → its `expected` shape | `editor/layout/corpus` `runLayoutOp('backdropFrame')` | L.native-layout |
| `layout.composeLaneNetwork` | a `conformance/layout-composition/` case's `input` (with its `ruleOverrides`) → its `expected` shape | `editor/layout/composition/corpus` `runCompositionOp('composeLaneNetwork')` | L.native-layout |
| `layout.transitionCoverage` | a `conformance/layout-composition/` case's `input` (with its `ruleOverrides`) → its `expected` shape | `editor/layout/composition/corpus` `runCompositionOp('transitionCoverage')` | L.native-layout |
| `layout.edgeBreakup` | a `conformance/layout-composition/` case's `input` (with its `ruleOverrides`) → its `expected` shape | `editor/layout/composition/corpus` `runCompositionOp('edgeBreakup')` | L.native-layout |
| `layout.groundTransitionCoverage` | a `conformance/layout-composition/` case's `input` (with its `ruleOverrides`) → its `expected` shape | `editor/layout/composition/corpus` `runCompositionOp('groundTransitionCoverage')` | L.native-layout |
| `layout.transitionBounds` | a `conformance/layout-composition/` case's `input` (with its `ruleOverrides`) → its `expected` shape | `editor/layout/composition/corpus` `runCompositionOp('transitionBounds')` | L.native-layout |
| `layout.auditGroundEdges` | a `conformance/layout-composition/` case's `input` (with its `ruleOverrides`) → its `expected` shape | `editor/layout/composition/corpus` `runCompositionOp('auditGroundEdges')` | L.native-layout |
| `layout.coverageAudit` | a `conformance/layout-composition/` case's `input` (with its `ruleOverrides`) → its `expected` shape | `editor/layout/composition/corpus` `runCompositionOp('coverageAudit')` | L.native-layout |
| `layout.propPurpose` | a `conformance/layout-composition/` case's `input` (with its `ruleOverrides`) → its `expected` shape | `editor/layout/composition/corpus` `runCompositionOp('propPurpose')` | L.native-layout |
| `layout.groupProps` | a `conformance/layout-composition/` case's `input` (with its `ruleOverrides`) → its `expected` shape | `editor/layout/composition/corpus` `runCompositionOp('groupProps')` | L.native-layout |
| `layout.auditPropGroups` | a `conformance/layout-composition/` case's `input` (with its `ruleOverrides`) → its `expected` shape | `editor/layout/composition/corpus` `runCompositionOp('auditPropGroups')` | L.native-layout |
| `layout.trimFloraOffSquare` | a `conformance/layout-composition/` case's `input` (with its `ruleOverrides`) → its `expected` shape | `editor/layout/composition/corpus` `runCompositionOp('trimFloraOffSquare')` | L.native-layout |
| `layout.yardRole` | a `conformance/layout-composition/` case's `input` (with its `ruleOverrides`) → its `expected` shape | `editor/layout/composition/corpus` `runCompositionOp('yardRole')` | L.native-layout |
| `layout.composeYards` | a `conformance/layout-composition/` case's `input` (with its `ruleOverrides`) → its `expected` shape | `editor/layout/composition/corpus` `runCompositionOp('composeYards')` | L.native-layout |
| `layout.lanternsOnRoutes` | a `conformance/layout-composition/` case's `input` (with its `ruleOverrides`) → its `expected` shape | `editor/layout/composition/corpus` `runCompositionOp('lanternsOnRoutes')` | L.native-layout |
| `layout.foliageKind` | a `conformance/layout-composition/` case's `input` (with its `ruleOverrides`) → its `expected` shape | `editor/layout/composition/corpus` `runCompositionOp('foliageKind')` | L.native-layout |
| `layout.composeFoliage` | a `conformance/layout-composition/` case's `input` (with its `ruleOverrides`) → its `expected` shape | `editor/layout/composition/corpus` `runCompositionOp('composeFoliage')` | L.native-layout |
| `layout.auditFoliageSpacing` | a `conformance/layout-composition/` case's `input` (with its `ruleOverrides`) → its `expected` shape | `editor/layout/composition/corpus` `runCompositionOp('auditFoliageSpacing')` | L.native-layout |
| `layout.assignHouseModels` | a `conformance/layout-composition/` case's `input` (with its `ruleOverrides`) → its `expected` shape | `editor/layout/composition/corpus` `runCompositionOp('assignHouseModels')` | L.native-layout |
| `layout.seatCapacity` | a `conformance/layout-composition/` case's `input` (with its `ruleOverrides`) → its `expected` shape | `editor/layout/composition/corpus` `runCompositionOp('seatCapacity')` | L.native-layout |
| `layout.seatVillagers` | a `conformance/layout-composition/` case's `input` (with its `ruleOverrides`) → its `expected` shape | `editor/layout/composition/corpus` `runCompositionOp('seatVillagers')` | L.native-layout |
| `layout.keepClearOfProps` | a `conformance/layout-composition/` case's `input` (with its `ruleOverrides`) → its `expected` shape | `editor/layout/composition/corpus` `runCompositionOp('keepClearOfProps')` | L.native-layout |
| `layout.composeVillage` | a `conformance/layout-composition/` case's `input` (with its `ruleOverrides`) → its `expected` shape | `editor/layout/composition/corpus` `runCompositionOp('composeVillage')` | L.native-layout |
| `hillside.contract` | `{}` → `{ padIdPrefix, lotPadMarginM, lotPadBlendM, gradedCellM, standMaxDeg, standMaxGradient, blendMaxRiseM, wallMaxM, terraceDepthM, hillsideMaxWalls, wallStepMinM, overlapSlopeLatticeM, overlapSlopeDiffM, overlapSlopeTolerance }` — the data of core's `conformance/hillside/pads.json` `contract`, core's constants unrounded | `editor/scene/hillside-grading` (`MAP_PAD_ID_PREFIX`, `WALL_MAX_M`, `TERRACE_DEPTH_M`, `HILLSIDE_MAX_WALLS`, `OVERLAP_SLOPE_*`, …), `editor/layout/ground-plan`, `camera/movement-rules` | NF.H3 hillside grading, the pads (PL.native-grading-plan-call; core's NF.H3, ADR-0001) |
| `hillside.gradingPlan` | `{ world, engine, points?: [{ label?, x, z }], otherPads?: [TerrainPad] }` → `{ ok: true, engine, plan: { pads, walls, report, findings, dividers? }, points?: [{ label?, x, z, raw, graded }], padSet? }`, or core's refusal value `{ ok: false, engine, refused, message }` | `editor/scene/hillside-grading` `computeGradingPlan`, `gradingPlanHeight`, `checkPadSet` | NF.H3 hillside grading, the pads (PL.native-grading-plan-call) |
<!-- END METHOD TABLE -->

Each row's comment in `js/entry.js` gives the exact argument and result fields.
A row DECIDES nothing: it builds what core takes from JSON (a Map, a callback),
checks at the boundary the enumerations core's TypeScript types declare but JSON
cannot (a notification kind, a quest status, a slot outcome, a marker surface),
and hands core's answer back. One place does more, and says so in its comment:

- `weather.run` steps core's pure functions exactly as core's
  `scripts/emit-weather-progression-corpus.ts` does (that script writes files at
  import, so it cannot be bundled).

### The layout rows (L.native-layout, ruling U36)

Core's village-layout rules (`src/editor/layout/`: building fit, settle, the
ground plan and its paint, the backdrop; and `composition/`: the lane network,
transitions, prop grouping, yards, lanterns, foliage, house variety, seating,
reach, the composed village) are one row each, `layout.<op>`, for every op core's
two corpus runners declare (`LAYOUT_OPS`, `COMPOSITION_OPS`). A row is core's
own JSON boundary and nothing else: `runLayoutOp(op, args)` or
`runCompositionOp(op, args)` (core's `DEFAULT_COMPOSITION_RULES`, with the
input's `ruleOverrides` applied by core). So **the args are a corpus case's
`input` and the answer is in its `expected` shape**, `-0` already written as
`0`. A caller resolves a case's `{"$fixture": …}` references before sending;
the rows never see a fixture.

The evidence is core's own corpus, not a transcription: `vendor/core/conformance/
layout/` and `layout-composition/` are core's files at the pin, copied byte for
byte by `tools/vendor-core-bundle.mjs` and hashed in `VENDORED.json`
(`core_vendor`; `--check --core` byte-compares them with core). The
`layout_corpus` ctest (`tests/layout_corpus.cpp`) runs every case through
`insimulcore.h` and compares by the corpus's rule (the case's tolerance or the
file's, `angleKeys` round the circle, exact keys). It also fails when a row is
named by no case, when core declares an op that is not a row (`layout.ops`), and
when its comparator cannot fail; `layout_corpus_negative` runs it over a
deliberately wrong one-case file (`tests/layout-negative/`) and must fail. The
two case harnesses therefore do not require a case per `layout.*` row.

**What Unreal's binding will call (L.portable-binding, a later row on the 36 GB
Mac).** Unreal's `Portable/` layout code (`InsimulVillageLayout`,
`InsimulBuildingFit`, …; ~3,700 lines held by the same corpus under U36) shrinks
to a binding that builds each op's corpus-shaped input from its scene and calls
`insimul_core_call(core, "layout.<op>", input)`. Its `layout_corpus_ops.h` table
maps one-to-one onto these rows (the op names are the corpus's), so its host
suite's `layout_conformance` can run the same files through this library
instead of `Portable/`. The calls a placement pass makes, in order: `layout.fitBuildingToLot`
per building (or `layout.composeVillage` for the composed village), then
`layout.settleFittedBuildings` / `layout.settleBodies` / `layout.settleClearance`,
`layout.buildGroundPlan`, `layout.gradeTerrain`, `layout.followSettledBuildings`,
the paint (`layout.readGroundLayers`, `layout.resolveGroundPaint`,
`layout.groundLayerWeights`), the prop passes (`layout.keepPlantPropsOffPaving`,
`layout.trimGeneratedPoints`, `layout.lanternsAtPathMouths`, …) and the backdrop
(`layout.backdropRing`, `layout.backdropFrame`). The binding owns only the scene
reads and writes; every number it places comes back from a row.

**Cost.** Under QuickJS the whole corpus (427 cases) takes about 11 s on this
repo's 2026-10-29 build host, nearly all of it `ground-plan.json` (≈ 9.4 s) and
`settle.json` (≈ 1.1 s), every other file under 0.2 s; `gradeTerrain` at core's cap (2,049² heights) is the largest call, and it
is what sized the JS heap cap (`INSIMULCORE_JS_MEMORY_LIMIT`, 192 MiB,
`src/insimulcore.c`). A game calls these at authoring or load time, never per
frame.

### The packs.compose row (SP.composer-native, rulings U62(1) and U79(4))

Core's composer (`src/system-packs/composer.ts`, SP.composer) is one row,
`packs.compose`: `resolveComposition(request, catalog)`, nothing else. The args
are a `conformance/packs/composition.json` case's `input` (`recipe`, `world`,
`game`, `engine`) with `catalog` beside it — `{ index, manifests }`, core's
`packs/index.json` and each `packs/<id>/pack.json` as JSON, the files that
corpus's own `catalog` names. Every key but `catalog` is the request and goes to
core unchanged; the row checks only the catalog's JSON shape, and no field of a
manifest, so its `variants` may be one variant set or a list of them, one axis
each (core's PL.core-pack-controls). The answer is
core's `Composition`: the packs (with their source, variants by axis, style,
parameters and whether they run), the genre settings and activation the game runs with, the
overrides the composer wrote, and every choice it refused (`refusals`, with
core's code). A recipe, preset, request or engine core cannot compose is an
error: `CompositionError: [<code>]` (`invalid-request`, `invalid-preset`,
`preset-drift`, `unknown-engine`) or `GenreResolutionError: [<code>]`.

The library carries no catalog of its own: an engine sends the one it vendored
from core at this library's pin (Unreal's re-vendor of `packs/` and
`conformance/packs/` is SP.composer-unreal part 2). The evidence is core's corpus,
not a transcription: `vendor/core/conformance/packs/composition.json` and the
catalog files it names, at their core paths under `vendor/core/`, copied byte for
byte by `tools/vendor-core-bundle.mjs` and hashed in `VENDORED.json`
(`core_vendor`; `--check --core` byte-compares them with core). The `packs_corpus`
ctest (`tests/packs_corpus.cpp`) sends every case through `insimulcore.h` and
holds it to core's replay rule (the exact answer, or core's code in last_error):
132 cases over 44 manifests at 6a2b0d1 (122 over 44 at b67a459, 79 over 39 at ea57ec4, 44 over 26 at 45409ed);
`packs_corpus_negative` must see it fail a wrong answer, a wrong code and an
answer without a two-axis pack's second axis. The hand cases in
`tests/cases/bridge-packs.json` pin the row's own contract (the catalog checks,
the pass-through, a refusal as a value, the error codes), and the generated
`bridge-pack-axes.json` (`tools/hand-cases/pack-axes.mjs`) runs one and two
variant sets on both legs.

**Cost at 6a2b0d1** (PL.native-bundle-core-r5): the bundle goes from 2,971,982 to 3,027,699
bytes (+55,717), and from 286 to 293 core modules: `prolog/code-facts`, which core's quest and
action hydrators now read code through, `prolog/action-converter` with `action-effects`,
`action-prerequisites`, `comment-lines` and `quoted-atoms` (core's `prolog/index` exports the
converter), and `save-level`, which `runtime-save` imports for `RuntimeSave.loadInLevel` (no row
calls it). The rest is the new rules' code in modules already bundled, and `props.vehicle.pass`.

**Cost at b67a459** (PL.native-bundle-core-r4): the bundle goes from 2,950,540 to
2,971,982 bytes (+21,442), and from 280 to 286 core modules. Three of those six add code:
`prolog/quest-goal-text`, `quests/quest-times-save` and `system-packs/params`, which the composer
now imports. The bundle carries only the part of `params` that checks one value against its
parameter. `system-packs/schema` also builds the zod schema of the params document
(`packParamsDocumentSchema`), as it already did for the manifest's.

**Cost at ea57ec4** (PL.native-bundle-core-r3): the bundle goes from 2,945,232 to
2,950,540 bytes (+5,308, the two villager rows among it) over the same 280 core modules.

**Cost.** The composer imports `system-packs/schema`, which builds core's zod
schemas at module scope, so the bundle now carries `zod` (3.25.76, MIT;
`npmModules` in `VENDORED.json`, a NOTICE stanza): at the b38e60d pin the bundle
grew from 819,818 to 988,816 bytes, of which zod is 129,138 and the composer and
schema 37,715. The 34 corpus cases take about 35 ms under QuickJS.

`save.decode` / `save.migrate` return core's `migrateSaveFileWithOutcome` outcome
exactly as core answers it. At the pin core declares `orphanExtensionKeys` and
`droppedFacts` but leaves both empty ("populated by … sibling stories"; when a
migration step runs, core's `migrateExtensions` only logs an orphan key, which
`core.diagnostics` shows), so
the rows report them empty and an unregistered key does not by itself make an
outcome `significant`. Filling them is core work with a core corpus case; the
bridge picks it up by re-pinning, and no binding (Babylon's included) fills them
itself.

**A re-save keeps the villagers' blackboards (PL.native-slot9-digest, U115).** `save.decode`,
`save.migrate` and `save.encode` carry `currentState.extensions.aiBlackboards` byte for byte: core
registers the key with no migrator, so `migrateExtensions` hands every board back as it was, and an
envelope decoded and re-encoded has the integrity it was loaded with. Two hand cases in
`tests/cases/bridge-saves.json` pin it over four villagers whose slots hold `state` walking or idle and
`runtimeState` walking or active: the round trip through the envelope, its text and `save.migrate`, a
tampered villager `state` (`integrity_mismatch`) and the walking/idle-swapped save's different digest; and
an older build's save with 19 extension keys, which decodes with `puzzle`, `platformer` and `strategy`
added as `null` and its boards unchanged, so its first re-save moves the ENVELOPE integrity (to the
22-key save's) and never the village state. Every expected digest is core's `computeSaveFileIntegrity`
run in Node outside the bridge. Core's village mapping (`save-file-game-state.ts`, which the
`save.village.*` rows run since PL.native-village-save-rows) copies `state` and `runtimeState` verbatim
both ways as well. So a village digest that moves
when a binding re-saves a slot it has just loaded is the binding re-deriving villager state on capture,
not the codec, and it is the binding's to fix (U49(3)).

### The P9a rows: the genre HUD, the rules panel, the mechanic runtime (P9a.native, U84)

Three of core's P9a corpus runners are rows, each core's own JSON boundary and
nothing else, as the layout rows are:

- **`ui.genreHud { op, ...input }`** is `runGenreHudOp(op, input)`: `config {
  genre }` (the registry entry's HUD config), `view { config, state? }` (core's
  `genreHudView`: which base HUD parts show and the genre's own elements, text
  and tone formatted by core) and `genre_view { genre, state? }`; and, for a
  game's OWN settings rather than a registry id (PL.native-genre-hud-config,
  U92(2)), `config_of { genreConfig }` (a world's `meta.genreConfig` as stated,
  any genre id, projected by core's `genreHudConfigOf`: the fighting HUD for the
  fighting camera or combat style, else `uiLayout`; an absent flag stays absent)
  or `config_of { recipe, world? }` (core's `resolveGameGenre`, then the
  projection of its `config`), and `view_of { …the same, state? }`, that
  projection composed with `view`. Refusal values: `no_genre_source`,
  `two_genre_sources`, `not_a_genre_config`, `world_without_recipe`,
  `unresolved_recipe` (with `reason`, core's `GenreResolutionError` code) and
  `unknown_layout` at `genreConfig.uiLayout` or `world.meta.genreConfig.uiLayout`.
  The row adds nothing: it checks `op` against core's `GENRE_HUD_OPS`.
- **`ui.rulesPanel { op, ...input }`** is `runRulesPanelOp(op, input)`: `panel {
  worldRules?, baseRules? }`, `card { rule }`, `byCategory { rules, category }`,
  `byType { rules, ruleType }`, `isActive { rules, ruleId }`.
- **`mechanics.run { ir, seed, steps }`** is `runMechanicRuntimeCase`: the IR's
  activation assembles core's `createMechanicRuntime` (`ir.routines` handed to the
  routine and locomotion directors), the steps run in order on its seven layers
  with no Prolog engine (`stamina.register`; `combat.register`, `combat.attack`;
  `traversal.links`, `traversal.register`, `traversal.traverse`;
  `locomotion.pursue`; `detection.observer`, `detection.target`,
  `detection.observe`; `routine.assign`, `routine.tick`; `skills.load`,
  `skills.register`, `skills.award`, `skills.advance`: core's `MECHANIC_STEP_OPS`,
  imported, so the list is core's and not a copy), and the answer is the
  plan, one result per step (`{ absent: true }` on a layer the world did not
  activate) and every event type the one bus carried.

So **the args are a corpus case's `op` and `input` (or its `input`) and the answer
is its `expected`**, key sets included. A domain refusal core's runner answers is
a VALUE, as the corpus pins it (`{ ok: false, refusal: { code: "unknown_genre",
field } }`); what the row itself refuses is an ERROR with a code (see "Errors"):
`[unknown-op]` for an op core's runner does not declare (`GENRE_HUD_OPS`,
`RULES_PANEL_OPS`, `MECHANIC_STEP_OPS`), `[invalid-input]`
for an input of the wrong JSON type (the rules-panel fields core's `PanelRule`
types; the mechanic IR's `meta.genreConfig.id`, the seed and the steps). Core's
runners would otherwise answer a misspelt rules field as an empty panel, and a
mechanic step op they do not know as `{ absent: false }` with no outcome. The
rows refuse only inputs core's types declare and its runners would answer
silently wrong, never one core types loosely and answers on purpose: the IR's
`meta.enabledModules` is `unknown` in core's `MechanicRuntimeInput`, and
core's `conformance/modules/world-activation.json` ("rpg with a string") pins
that a list that is not an array selects nothing and the genre decides, so
`mechanics.run` passes it to core unchecked and answers that IR exactly as
`modules.activate { ir }` does — including core's "no mechanic modules" form,
`meta.enabledModules: ['none']` (`NO_MECHANIC_MODULES`, core 798d333), which
assembles nothing whatever the genre (`mechanic-runtime.json`, "survival with
'none': nothing assembled"; `world-activation.json`, "rpg with 'none'" and seven
more), while an empty list still means the genre decides.

**Why `mechanics.run` is stateless and not a `mechanics.create`/`.apply` session.**
The session rows above hold a core model whose methods answer JSON-ready values.
The mechanic runtime's per-step answer (`outcome`, `stamina`) is a projection core
keeps private to its corpus runner; the one thing core exports is the whole
replay, `{ ir, seed, steps }` → `{ plan, steps, events }`. A session would have to
restate that projection here, and the rows decide nothing. It is named and shaped
like `weather.run`, the other seeded corpus replay. A live game session also needs
the layers' hosts (trajectory probe, perception, locomotion, skill modifiers),
which are engine callbacks that cannot cross this ABI: those are the per-system
rows of P9b–P9j. When core exports a per-step function, a session pair can wrap
it without restating anything.

The evidence is core's corpora, not a transcription:
`vendor/core/conformance/ui/genre-hud-cases.json` (106 cases at 7376894: config
16, view 31, genre_view 16, config_of 28, view_of 15),
`ui/rules-panel-cases.json` (17) and `modules/mechanic-runtime.json` (8 cases at
fc88be9, 25 steps each), copied byte for byte by `tools/vendor-core-bundle.mjs` and hashed
in `VENDORED.json` (`core_vendor`; `--check --core` byte-compares them with core).
`tests/p9a_corpus.cpp` sends every case through `insimulcore.h` and compares
exactly; it is three ctests, `genre_hud_corpus`, `rules_panel_corpus` and
`mechanic_runtime_corpus`, so removing one row turns its own test red, and it
also fails when a UI corpus declares an op (`ops`) no case exercises or when a
case is not driven through the row (each file's line prints `driven N (<op>
<count>, …), 0 undriven`). `p9a_corpus_negative` must see it fail one wrong answer
per row (`tests/p9a-negative/`), plus, for the genre HUD, a wrong `config_of`
projection (the fighting rule dropped) and a case it cannot drive, counted
undriven. The hand cases in `tests/cases/bridge-p9a.json` pin the
rows' own contract (the coded errors, a refusal as a value).

**Cost.** The three rows bring core's HUD and rules-panel models and the whole
mechanic assembly (the seven layers' directors, combat resolution, perception,
traversal, routines, skills, and the Prolog helper text those modules import):
47 core modules. At the f9aef13 pin the bundle grew from 1,005,516 bytes (the pin
bump alone, from 988,816 at b38e60d) to 1,392,156. The 86 cases take about 60 ms
under QuickJS. `config_of` / `view_of` (PL.native-genre-hud-config) add no core
module (152 before and after; `game-genres/resolution` was already in): the bundle
went from 1,553,471 bytes at eff846a to 1,563,073 with the 7376894 pin bump alone
(+9,602, core's runner and its cases) and 1,563,744 with this row's comment
(+10,273 in all, +0.66 %). The 106 genre HUD cases take about 3 ms.

### The saves.slots session: save slots, Continue, autosave, quick save (PL.native-catchup)

Core's `SaveSlotsSession` (`src/save-slots.ts`, P1.core-slots, ruling U83(1)) is
the engine-neutral logic around the one save format: which slot a request goes
to and what is refused, the slot rows and the Continue target, deleting a slot,
autosave at an interval with its "Saving…"/"Saved!" indicator, and quick save /
quick load on F5 / F9. It does no I/O, so it is a session pair like the clock:

- **`saves.slots.create { config?, slots?, activeSlot? }`** → `{ session, config,
  view }`. `config` is the saves pack's parameters (`slotCount`, or the pack's
  `maxSlots`; `quickSlot`, null for none; `autosaveIntervalSec`, 0 for off;
  `autosaveIndicator`), passed to core UNCHECKED: core reads a field of the wrong
  type as its default on purpose, and its corpus pins each reading. The answer's
  `config` is how core resolved them. `slots` is what the host's save codec found
  (`{ index, outcome, summary? }`; `ui.saveSlots` classifies an envelope into
  one). `activeSlot` is the autosave target at the start.
- **`saves.slots.apply { session, ops }`** → `{ results, view }`. The ops are
  core's steps: `save { slot }`, `load { slot }`, `continue`, `delete { slot }`,
  `ask_delete { slot }` (the slot list's Delete, which asks first: it opens the
  view's `confirm` prompt), `confirm_delete` and `cancel_delete` (the prompt's
  two actions; core's PL.slots-delete-states), `key { code }` (a
  KeyboardEvent.code: `F5`, `F9`; any other is `unbound_key`), `tick { delta }`
  (seconds; null is a non-finite tick, as the corpus writes it), `finished {
  ok, savedAt?, summary?, outcome?, refusal? }` and `disk_changed { slots }` (the save
  files changed outside the game: `slots` is the host's new listing, as at
  create, null for none; core's PL.disk-changed-step, in from the 72c658c pin).
  Each result is core's `{ ok, refusal?, outcome?, effect, history?, disk? }`:
  a refusal (`busy`, `no_such_slot`, `slot_empty`,
  `slot_corrupted`, `no_quick_slot`, `nothing_to_continue`, `nothing_pending`,
  `unbound_key`, `confirm_open`, `nothing_to_confirm`, `quick_slot_reserved`) is
  a VALUE, `effect` is the I/O the host does now — `{ write: { slot, kind,
  autosave } }` (then raise core's `game_saved`), `{ read: { slot, kind } }` or
  `{ remove: { slot } }` — answered with `finished`, and `history` is the line a
  finished delete leaves in the game's log ("Deleted Slot N"), and `disk` (only
  on a `disk_changed` that was not refused) is `{ changed, deleted, added,
  droppedActive }`: when the active slot changed or went outside the game core
  clears it, so autosave never writes over the outside change, and the indicator
  says so (`slot_changed_outside`, `slot_deleted_outside`, or the `quick_` ones).
  The view is core's
  `SaveSlotsView`: `rows` (core's `SlotView` plus `canDelete`, `isContinue`,
  `isActive`, `isQuick`), `continueSlot`, `activeSlot`, `pending`, `confirm` (the
  delete prompt, or null), `autosave { on, target, inSec }` and `indicator`
  (state, label, detail, kind, opacity). Since core's PL.quick-slot (in from the
  ac229a7 pin) an unset `quickSlot` is a DEDICATED quick slot after the manual
  ones (index `slotCount`), so the table holds `slotCount + 1` rows; null names
  none. Since core's PL.quick-slot-one-based (in from the eff846a pin) a stated
  `quickSlot` is the 1-BASED slot number the player reads (`quickSlot: 1` is
  "Slot 1", index 0 — the old default), which core maps to the session's 0-based
  index in the resolved `config`; 0 and any number past the manual slots are
  refused `quick_slot_out_of_range` (F5 and F9 then answer that refusal and write
  nothing). A binding that stated a 0-based index must add one.
- **A refused Load** (core's PL.core-load-refused-message and PL.core-load-refusal-codes,
  U118(5), U124(1), U126(2); in from the 45409ed pin, bound by PL.native-bundle-core-r2).
  A read the host refused is answered `finished { ok: false, refusal: <code> }`: with no
  `outcome`, core makes the slot `invalid_format` and the indicator's detail
  `SLOT_MESSAGES.invalid_format`, the one message every engine shows. Every string is
  mapped that way — the codes core states (`wrong_world`, another world's save;
  `wrong_runtime`, another runtime's; the checked read's `wrong_version`,
  `unregistered_extension`, every `unreadable_*`) and every other string (`not_this_game`,
  '', a bare `unreadable_`); a stated `outcome` wins; a value that is not a string names no
  refusal and the slot stays as it was. **`ui.loadRefusal { refusal }`** → `{ outcome,
  message }` is the same mapping outside a session (`slotOutcomeOfLoadRefusal`,
  `loadRefusalMessage`); render it with `ui.saveSlots`. Core's 20 `load_refusals`
  (`conformance/ui/save-slot-cases.json`) are transcribed into
  `vendor/core/cases/core-ui-save-slots.json`, each the mapping then the slot it renders,
  and `conformance/saves/slots.json`'s 9 `finished { refusal }` runs go through
  `saves.slots.apply` in `saves_slots_corpus`.

What the rows refuse as errors is only what core's types declare and JSON cannot
hold: a `config` that is not an object, a slot (at create or in a `disk_changed`
listing) that is not `{ index: number, outcome }` with an outcome core's
`SaveSlotModel` knows, a listing that is not an array, an `activeSlot`, `slot`
or `delta` that is not a number, a `code` that is not a string, and a `finished`
without a boolean `ok`. A slot index that is not a slot (`1.5`, `7`) goes to core,
which answers `no_such_slot` on purpose.

The evidence is core's corpus `conformance/saves/slots.json` (156 cases at
45409ed; 147 at 72c658c; 130 at eff846a; 126 at ac229a7; 94 at fc88be9), copied byte for byte by `tools/vendor-core-bundle.mjs`
and hashed in `VENDORED.json`. `tests/saves_slots_corpus.cpp` (ctest
`saves_slots_corpus`) drives ALL of it from C: every `run` case as
one create and one apply per step (so the view after every step is the session's
own), every `config` case through create's `config`, every `continue` case
through the view of a session with no quick slot (core's `continueSlot(slots,
slotCount)` reads exactly `slotCount` slots), every `rows` case through create's
view (a `busy` rows case with one pending save first), and every `indicator`
case through the bare indicator rows below — 156 of 156 at 45409ed (config 28,
continue 13, indicator 15, rows 10, run 90; 0 undriven). Before
PL.native-indicator-row the 15 `indicator` cases went undriven with a printed
reason (132 of 147 at 72c658c); that exemption is gone, and an undrivable case of
any op fails the run. `saves_slots_corpus_negative` must see it fail one wrong
config, one wrong run, one wrong indicator case (on both of its legs) and one
indicator case no row can drive (`tests/saves-negative/`). The hand cases in
`tests/cases/bridge-saves-slots.json` pin the rows' own contract (results in a
batch, the effects, the errors), the indicator rows' among them.

**The bare indicator (PL.native-indicator-row; U132(1), U133(1)).** The 15
`indicator` cases show any state, kind, detail and slot on an indicator no
session holds — what a host draws when it shows the indicator itself. Core
states that as three functions over plain data in `ui/save-indicator-model`
(already bundled with the session, so no module and no pin move), and four rows
call them and decide nothing. The host keeps the indicator, core's
`SaveIndicator` `{ state, kind, detail, slot, ageSec }`, and passes it back:

- **`saves.indicator.show { state, kind?, detail?, slot? }`** → the indicator
  (`showSaveIndicator`). `state` is one of core's `SAVE_INDICATOR_STATES`;
  `kind` one of core's `SaveKind` (`auto`, `quick`, `manual`) or null (absent is
  null, as core's corpus runner reads it); `detail` a string (absent or null is
  core's default `''`); `slot` a number or null. Any number goes to core, which
  shows a slot state (the delete states, a manual slot's disk states) only with a
  0-based integer slot, labelled "Slot N" with N = index + 1, and answers
  `hidden` otherwise; a state that names no slot ignores one. `state: "hidden"`
  answers core's hidden indicator, which is where a host starts.
- **`saves.indicator.tick { indicator, dtSec }`** → the indicator
  (`advanceSaveIndicator`): a result ages, an in-progress state (`saving`,
  `loading`) does not, and a result is `hidden` once its age reaches hold + fade
  (1 s + 2 s). `dtSec` null is a non-finite tick (JSON has no NaN), which core
  answers by changing nothing, as it does 0 and a negative.
- **`saves.indicator.view { indicator }`** → `{ visible, state, label, detail,
  kind, opacity }` (`saveIndicatorView`): what the host draws.
- **`saves.indicator.apply { indicator?, ops }`** → `{ results, indicator,
  view }`: the same functions as a batch, ops `show { state, kind?, detail?,
  slot? }` and `tick { dtSec }`; each result is the view after its op, `indicator`
  the one to keep. `indicator` absent or null is core's hidden indicator.

The runner drives each indicator case both ways: one `show` or `tick` call per
step then a `view` (the host holding the indicator between calls), and the whole
case as one `apply`, whose `indicator` must equal the per-step one; both are held
to `expected.views` by the corpus's rule (opacity within the file's tolerance, so
the bad-tick and fade cases count, and the delete states' "Slot N" exactly). What
the rows refuse as errors is what core's types declare and JSON cannot hold: a
missing `state`, `indicator` or `dtSec`; a `state` or `kind` core does not
state; a `detail` that is not a string, a `slot` or `dtSec` that is not a number;
an `indicator` that is not exactly core's five fields of their declared types.

**Cost.** The rows bring three core modules, `save-slots`, `ui/save-indicator-model`
and `game-engine/logic/KeyboardMap` (the slot model was already in; 138 → 141): at the fc88be9 pin the bundle went from 1,402,117
bytes (the pin bump alone, from 1,392,156 at f9aef13) to 1,422,744. The 83 driven
cases take about 20 ms under QuickJS. The four indicator rows (PL.native-indicator-row)
bring no module (141 → 141 then; 257 → 257 at 45409ed): the bundle went from 2,734,766
bytes to 2,740,262 (+5,496, +0.20 %) with the rows and their comments, and all 156 cases take about 50 ms.

### The props and inventory rows: containers, documents, doors, the notice board, the inventory panel (PL.native-props-rows)

Core's P6 logic (P6.core, 31764b1 onward; ruling U89(2)) is the engine-neutral
half of the props a player uses: `src/props/containers.ts` (whether a chest can
be opened, unlocked, put into, where it is, when it respawns),
`src/props/documents.ts` (one readable document from a TextIR, a NoticeArticle, a
book or a sign; its pages; the reader panel's `DocumentReader`),
`src/props/doors.ts` (a building's door, its prompt, and the handoff "enter
interior X" / "exit to Y"), `src/props/notice-board.ts` (`NoticeBoard`: which
notices a board shows, unread, read / answer / take a quest),
`game-engine/logic/NoticeGenerator.ts` (`generateSettlementNotices`, one notice
per NPC) and `src/ui/inventory-model.ts` (`InventoryViewModel`, the inventory
panel, moved into core from Babylon). The rows call those and decide nothing:

- **Stateless:** `props.containers.{view, unlock, move, at, respawn}`,
  `props.documents.{document, paginate}`, `props.doors.{door, prompt, step}` and
  `props.notices.generate` — one core function each, answering in the shape the
  corpus pins (the host keeps the state: a container record `unlock` returns, the
  door's `inside`).
- **Sessions** (`js/host-sessions.js`): `props.reader.create/apply` (a refused
  document answers `documentOf`'s refusal value and opens no session),
  `props.board.create/apply`, and `inventory.create/apply`. The reader's and the
  board's `apply` send EVERY op to core's `step`, because core answers an action
  it does not know as its refusal value `unknown_action` (`applySteps`); the
  inventory's ops are core's corpus steps (`add`, `remove`, `filter`, `toggle`,
  `set_gold`, `add_gold`, `remove_gold`, `equip_flag`) plus `get`, `items`,
  `load` and `clear` a game needs, refused by name otherwise (`applyOps`).
- **`props.contract`** answers the data tables of each P6 corpus file's
  `contract` (the states, refusals and actions, the default capacity, page size
  and quiz XP, the door's prompt radius and stand-off, the inventory's filters,
  colours, slot labels and empty messages) from core's own constants, keyed by
  area: a binding reads its words and numbers there, not from a copy.

The inventory's `view` is `{ filter, counts: { total, shown }, gold, rows,
equipment: { weapon, armor, accessory }, save: { gold, inventory } }` — exactly
the state core's inventory corpus records after every step: `rows()` with each
item row's live `item` left out (`get` returns the stored item), the equipped
item's id per slot, and `toSaveState()`. **`ui.trade` is not this row and is
unchanged**: C0's `ui.trade` is core's `TradeModel` (moving stock between the
pack, a container and a merchant over the same `currentState` slice); there was
no inventory-panel row to extend, so `inventory.*` is new beside it, and a host
runs a trade through `ui.trade` and re-loads the panel (`inventory.apply` `load`)
from the slice it returns.

What the rows refuse as errors (`[invalid-input]`) is only a field of the wrong
JSON type that core's types declare: a container, building, move, action,
player or option that is not an object, a list (`containers`, `buildings`,
`notices`, `npcs`, `read`, `answered`, the held item ids) that is not an array,
a `text`, `inside`, id or settlement name that is not a string, a `charsPerPage`
or `fluency` that is not a number, `now` that is neither a string nor a number,
and a reader flag or `equipped` that is not a boolean. Every value core reads
itself (a document of any shape, a stack's `quantity`, a `gold` of `null`) goes
to core, which answers it as its corpus pins.

The evidence is core's five P6 corpora, copied byte for byte by
`tools/vendor-core-bundle.mjs` (`PROPS_CORPUS_FILES`) and hashed in
`VENDORED.json`: `conformance/props/containers.json` (31 cases),
`documents.json` (32), `doors.json` (29), `notice-board.json` (17) and
`conformance/ui/inventory-cases.json` (19). `tests/props_corpus.cpp` drives
EVERY case of every file through the rows from C, one ctest per file
(`props_containers_corpus`, `props_documents_corpus`, `props_doors_corpus`,
`props_notice_board_corpus`, `inventory_corpus`): the stateless ops send the
case's `input` as the row's args; `read`, `board` and `inventory` open the
session and apply ONE op per step; a door `session` is the host's side of a door
as core's runner keeps it (`prompt` and `step` with the player's `inside`); and
`generate` projects the row's full articles to the fields the corpus records.
Each file's data tables are held to `props.contract`. 129 cases at 431c95b (core's
PL.core-props-docs added a turned-tavern door `session` case; 128 at ac229a7), none undriven.
`props_corpus_negative` must see one wrong case per file reported
(`tests/props-negative/`). The hand cases in `tests/cases/bridge-props.json` pin
the rows' own contract (refusal values, an unknown action as core's, a refused
document opening no session, the session kinds, the errors).

**Cost.** The rows bring eight core modules (the four `props/` modules,
`ui/inventory-model` and the `EquipmentManager` it reads its slots from, and
`game-engine/logic/NoticeGenerator` with its `GameTextTypes`; 141 → 149): at the
ac229a7 pin the bundle went from 1,435,892 bytes (the pin bump and the
saves.slots catch-up alone, from 1,422,744 at fc88be9) to 1,511,366. The 128 cases take about 30 ms under
QuickJS.

### The pick-up settle rows: where a pick-up is put down (PL.native-pickup-settle)

Core's pick-up placement (PL.pickup-placement, ac229a7 onward; ruling U89(3), in
U78's shape) is the rule Unreal's P6 cell wrote as an interim settle
(`InsimulVillageProps.cpp`, unreal `feat/p6-unreal` 29c37ab, VP:513–790): a
world's quest-object position is a point on the map, not a free one, so before a
pick-up is drawn its authored spot is settled clear of what stands round it
(props, buildings, plants by their trunk, containers), of the villagers' paths
(roads, doors, where a villager stands) and of the pick-ups settled before it, or
refused with a code. `src/props/pickup-placement.ts` states it as data in,
decision out, in core's metres on its ground plane `(x, z)` with heights `y`; the
rows (ruling U91(2)) call it and decide nothing:

- **`props.pickups.settle`** — one pick-up (`settlePickup`): the settled spot,
  whether it `moved`, the `ring` it was found on (0: the authored spot), its
  clearance and what it is `nearest`, how clear the `authored` spot was, and the
  `approach` (the side it is walked up to from); or `no-clear-spot` with the
  `clearest` spot (where an engine that still draws it draws it, as Unreal does),
  or `bad-spot` for a spot or ground height that is not a finite number. Both
  refusals are VALUES.
- **`props.pickups.sequence`** — several, in settle order (`settlePickups`), each
  kept clear of those settled before it (a refused one where its `clearest` is).
- **`props.pickups.clearance`** — how clear a spot is (`pickupClearance`;
  `clearanceM >= 0` is clear, `ok` first: a `bad-spot` has no clearance).
- **`props.pickups.pattern`** / **`props.pickups.ring`** — the search the settle
  walks (`pickupSearchPattern`, `pickupSearchRing`: rings 0.5 m apart out to 20 m,
  from +x toward +z).
- **`props.contract`'s `props-pickup-placement`** — the corpus's data tables from
  core's constants: the kinds, `clearanceM`, `search`, `refusals`, `frames` (how
  each engine maps its frame onto core's), every constant's value (`constants`;
  the Unreal line each was measured from is prose and stays in the corpus), the
  engine-side ground and plant kinds, and the `deviations` from Unreal.

**Frames, and what a binding sends.** Everything crosses in core's frame; the rows
convert nothing. Unreal sends its `(X, Y)` ÷ 100 as `(x, z)` and its `Z` ÷ 100 as
`y`, and a turned footprint's forward as `axis` UNMIRRORED (`half.x` is along it,
`half.z` across): core's ring and heading angles turn from +x toward +z, which is
+X toward +Y in Unreal (`frames.unreal`). Walkable ground is `walkable` areas (a
circle or a box each; absent is everywhere, empty is nowhere): core's
`isWalkable` callback (an engine's navmesh query) has no row, because a callback
cannot cross the C ABI — a binding states its navmesh as areas, or settles with
`walkable` absent and keeps its own navmesh test on the answer
(`ENGINE_BINDINGS.md`, "Pick-up settle").

**Errors** (`[invalid-input]`) are only a field of the wrong JSON type core's types
declare: `obstacles`, `roads`, `settled`, `walkable` or `pickups` that is not an
array, a road object's `waypoints` that is not an array, `clearance` or `search`
that is not an object, and a `ring` that is not a number. Every value core reads
itself goes to core, which answers it as its corpus pins: a null or non-point
list entry (skipped, keeping its index), an obstacle of a kind core does not know
(not kept off), a clearance or search field that is not a usable number (its
default), a spot that is not a point (`bad-spot`).

**The evidence** is core's `conformance/props/pickup-placement.json` (72 cases at
72c658c, the six added by core's PL.pickup-ring-search-case a `ring` that states a
`search`; 66 at eff846a; over
`pattern`, `ring`, `clearance`, `settle`, `sequence`), copied byte for byte with
the other P6 corpora (`PROPS_CORPUS_FILES`) and driven by the same runner,
`tests/props_corpus.cpp`, as the ctest `props_pickup_placement_corpus`: every
case's `input` is the row's args as is, every answer compared whole within the
file's `tolerance` (1e-6), none undriven. The runner also requires the file's
top-level `numerics` to name double precision (the rows run in QuickJS, whose
numbers are IEEE-754 doubles; several cases decide exactly on a boundary) and
holds the contract's data tables, `frames` and the constants' values among them,
to `props.contract`. `props_pickup_placement_corpus_negative`
(`tests/props-negative/pickup-placement-wrong.json`) must see a float32
`numerics`, a wrong frame, a wrong constant, an op with no case, a clearance's
wrong `ok`, a settle whose building axis was mirrored, a placement off by 0.01 m
and a refusal where core settles each reported. The hand cases in
`tests/cases/bridge-props.json` pin the rows' answer shapes, the refusal values
and the errors.

**Cost.** One core module (`props/pickup-placement`; 151 → 152 at the eff846a
pin): the bundle went from 1,530,726 bytes (the eff846a pin bump alone, from
1,511,366 at ac229a7) to 1,553,471. The 66 cases take about 20 ms under QuickJS.

### The interact rows: what E does by a prop (PL.native-interact-target)

Core's interact rule (PL.examine-props, core 2158b08; ruling U49(3), on the
Unreal P8 critic's m1 and its collision with P6's E actions) is the rule Unreal's
P8 cell wrote as an interim copy (`IsSign`, `IsOfferedProp`, `PropNoun`,
`PropToInteract`, `PropPrompt`, `InteractWithProp` and the board-sign search,
`InsimulPlayerTitle.cpp` and `InsimulVillageProps.cpp`): which ONE thing a press
of E acts on where the player stands, what each stated prop (`entities.props`,
pipelines' settlement dressing) means, and what reading and examining say.
`src/props/interactables.ts` states it as data in, decision out, in core's
metres on its ground plane `(x, z)`; the rows (ruling U94(3)) call it and decide
nothing:

- **`props.interactables.target`** — the ONE thing E acts on (`interactTarget`):
  an open props `panel` closes; else the nearest ACTION within its reach — `talk`
  (the `villager` the host would talk to, 3.5 m), `pick_up` (a pick-up not
  `taken`, 2.2 m), `open_container` (2.2 m), `open_board` (the board's host prop,
  3.2 m), `enter` (a door that prompts by `doorPrompt` over `buildings`, at its
  own distance) — ties going talk, pick-up, container, board, door, then the first
  listed; only with no action in range, the nearest LOOK, `read_sign` or `examine`
  (2.6 m, the first listed on a tie). It answers the target's `action`, `kind`,
  `id`, `prompt` ("Talk to Ada", "Pick up Apple", "Read the Elmford notice
  board", "Examine the barrel"; the key glyph is the host's) and `distance`, or
  null with nothing in reach; `ranges` overrides any reach for the call. A
  position that is not a finite point is the refusal VALUE `bad_position`.
- **`props.interactables.interact`** — what pressing E on a stated prop says and
  raises (`interactWithProp`): "The sign reads: X" or "The sign is blank." with
  one `sign_read`; "You examine the <noun>." or "You examine the <noun>: <text>."
  (no second full stop after a text that ends in one) with one `object_examined`;
  `open_board` with no line and no event (the board's model, `props.board.*`,
  takes over); a prop with no meaning is the refusal VALUE `not_offered`. The host
  raises the events on its bus (the tutorial's lessons complete on them).
- **`props.interactables.meaning`** — a prop's one meaning and prompt
  (`propInteraction`): `open_board` for the board's host prop (never also read as
  a sign), `read_sign` for `prop.structural.sign` by whole dotted segments,
  `examine` for every other stated prop (a `prop.container.*` prop too: only a
  `ContainerIR` opens), or none for the built fabric (`prop.structural.wall`,
  `prop.structural.fence`) and a prop with no archetype.
- **`props.interactables.host`** — the prop a settlement's notice board is posted
  on (`noticeBoardHost`): of the offered signs that state no other settlement, the
  nearest to the settlement's `position`, the first listed on a tie; null is no
  board. The `board` the other rows take is `{ host, name }`, `name` the
  settlement's: a binding works it out once per settlement.
- **`props.interactables.noun`** — what a prop is called (`propNoun`:
  `prop.furniture.stall.produce` is "produce stall"; fewer than three segments is
  "object").
- **`props.contract`'s `props-interactables`** — the corpus's data tables from
  core's constants: `propActions`, `actions`, `actionTier`, `lookTier`,
  `vehicleTier`, `notOffered`, `notOfferedReasons`, `signArchetypes`, `rangesM`,
  `doorPromptRadiusM`, `refusals`, `interiorActions` and `floorBandM` (inside an
  interior), the `deviations` from Unreal's interim rules (nineteen at the 45409ed
  pin, each with Unreal's reading, core's and why), and the press's `pressSources`,
  `pressPrecedence` and `examineRangeM`. The prose keys are rules written out and
  stay in the corpus.
- **One E press, one object** (core's PL.core-interact-pick-precedence, U118(4); in at
  the 45409ed pin, bound by PL.native-bundle-core-r2). The language world's examine
  pick can name an object the target does not. **`props.interactables.examinePick`
  `{ objects?, at }`** → `{ pick }` is core's `examinePick`: of `objects` (core's
  `WorldObjectIn`) with a non-empty `role`, the nearest to `at` on the ground plane
  within 5 m (`<=`, squared; the first listed on a tie), as it was sent, or null.
  **`props.interactables.press { target?, pick? }`** → `{ source, id, target, pick,
  shadowed }` is core's `resolveInteractPress`: the target wins whenever there is one
  (`source` `interactables`; `pick` the same object when it names the target's id,
  else null with the pick `shadowed`), else the pick acts (`source` `examine`),
  else every field is null. A press is target, then (when not refused) the pick,
  then this row, as core's corpus runner composes it.
- **Inside an interior** (core's PL.core-interior-interact-target, in at the 45409ed
  pin). The target row also takes `interior` (`currentState.interiorState`'s record
  plus that interior's reachable `containers`): inside, only an open panel, those
  containers and the interior's `exit` are candidates, each only from its own floor.
  **`props.interactables.contract {}`** → `{ standWithoutY: { y: "not_added", floor:
  "every" } }` states, as data, how these rows read a stand that states no `y`
  (U126): they add none and default none to 0, and core reads it on every
  candidate's floor. A binding that has no `y` sends none.
- **The vehicles and gathering packs' inputs** (core's PL.core-vehicle-rules and
  PL.core-gather-reach-tier, in at the d88b6f0 pin; bound by PL.native-bundle-core).
  A game that runs the vehicles pack also sends `aboard { id, name? }` (E gets off
  it, `get_off`, second only to an open panel) and `vehicles [{ id, name?,
  position }]` (`board` the nearest within `rangesM.board`, only when nothing else
  is in range); one that runs the gathering pack sends `nodes`, `hotspots`,
  `actionTable` (absent: core's default physical actions), `busy` and `now`
  (`gather` 2.0 m and `perform` 2.5 m, both in the actions tier after `enter`;
  `busy` offers neither). The row passes them to core as sent, like the rest.

What stays the host's: the villager it would talk to (sight and facing), which
containers are reachable, the panel that is open, the E press inside an interior
or during a conversation (core's `notHere`; PL.examine-props m3), and a language
world's translated objects (`examineNearest`, m4).

**Errors** (`[invalid-input]`) are only a field of the wrong JSON type core's types
declare: `props`, `pickups`, `containers` or `buildings` that is not an array, a
building that is not an object, `villager`, `board`, `settlement`, `prop` or
`ranges` that is not an object, a range that is not a number, a `panel` or an
`archetype` that is not a string; and of the packs' inputs, `vehicles`, `nodes` or
`hotspots` that is not an array of objects, `aboard` or `actionTable` that is not
an object, `actionTable.actions` that is not an array of objects, `busy` that is
not a boolean; `interior.containers` that is not an array (any other `interior` goes
to core, which reads a non-record as outside); and of the press rows, `objects`
that is not an array of objects each with a `position` object, `at` with no
numeric `x` and `z`, a `target` or `pick` that is not an object. Every value core
reads itself goes to core,
which answers it as its corpus pins: a position that is not a finite point (`at`:
`bad_position`; a candidate's: skipped), a null or id-less list entry, a taken
pick-up (skipped), an archetype or text that is not a non-empty string (no
archetype: not offered; no text: blank).

**The evidence** is core's `conformance/props/interactables.json` (73 cases at
45409ed over `noun` 1, `meanings` 4, `host` 5, `interact` 4, `target` 51, `press` 8,
after core's PL.core-interior-interact-target added 12 `target` cases and
PL.core-interact-pick-precedence the 8 `press` cases, none of an earlier case's answer
changed; the runner counts the stands it sent with no `y` and holds them to
`props.interactables.contract`; 53 at d88b6f0 with `target` 39, after core's
PL.core-vehicle-rules and PL.core-gather-reach-tier added 20 `target` cases, none
of an earlier case's answer changed; 33 at 431c95b with `target` 19, after core's
PL.interactables-cases added four `target` cases whose answer depends on the stated
`ranges` and two `interact` cases with a lone `prop`; 27 at 72c658c; Brightwater's 78
stated props among them), copied byte for byte with the other props corpora
(`PROPS_CORPUS_FILES`) and driven by the same runner, `tests/props_corpus.cpp`, as
the ctest `props_interactables_corpus`, 0 undriven. The rows take ONE prop or one
stand, as core's functions do; the runner walks a case's lists and composes its
board exactly as core's corpus runner does (`runMeanings`, `runTarget`): the board
as the case states it, else `{ host, name }` from `props.interactables.host` and
the settlement; a `meanings` case's `count` per action made from the rows'
meanings; a `target` case's `stands` one call each with the stand's fields over
the case's. Both projections are self-tested on every start.
`props_interactables_corpus_negative`
(`tests/props-negative/interactables-wrong.json`) must see a wrong range, an op
with no case, and five answers an engine keeping one of Unreal's interim rules
would give — the board's host sign also read as a sign, a fence offered, a nearer
barrel examined before a pick-up, a tie kept by the last prop, a second full stop
— and two runner controls no core case can be (a case's own `ranges` reaching a
prop the defaults do not; an `interact` case that states one `prop` alone), each
reported. The hand cases in `tests/cases/bridge-props.json` pin the answer
shapes, the refusal values and the errors.

**Cost.** One core module (`props/interactables`; 158 → 159 at the 72c658c pin):
the bundle went from 1,611,435 bytes (the pin, the repointed P8 imports and the
`disk_changed` op) to 1,628,183 (+16,748). The 27 cases take about 12 ms under
QuickJS.

### The camera movement rows: what the lens hides, the move, slopes and steps (PL.native-camera-movement)

Core's movement contract (PL.movement-contract, core 89dd9ed, and
PL.movement-followups, 431c95b; rulings U94(4), U95(1) and U95(5)) answers the four
questions Unreal's P7 cell left with core's owner (its round-2 m4, m5 and m6):
what a camera mode does about a solid between the player and the lens, what the
world (isometric) frame means for the move input, the run speed, and the slope and
step limits. `src/camera/movement-contract.ts` states them as data in, decision
out (since core's PL.movement-prose-split, the rules are `src/camera/movement-rules.ts`,
which the rows import, and the prose tables no row reads `movement-prose.ts`; the
contract module re-exports both), in core's metres in the IR's world frame (left-handed, +Y up, a yaw from +Z
toward +X); the rows (ruling U95(5)) call it and decide nothing, so Unreal's P7
cell binds them as its P6 cell binds `props.*` instead of keeping an interim copy:

- **`camera.movement.occluders`** — what the mode's lens hides this frame
  (`sightOccluders`): the four overhead rigs (`isometric`, `side_scroll`,
  `top_down`, `fighting`) `hide` every solid the sight line from the pivot (the
  feet plus the mode's `pivotHeightM`) to the lens touches, nearest first, and
  never one named in `exclude` (the player, the conversation partner);
  `third_person` pulls the lens in (`pull-in`, its own sweep) and `first_person`
  has no line (`none`): neither hides anything. The answer carries the `pivot` and
  `lens` it read. A follow mode given no view yaw is the refusal VALUE
  `missing-view-yaw` (never yaw 0; PL.movement-followups).
- **`camera.movement.sideView`** — what blocks the player on a side view's strip
  (`sideViewBlockers`; plane `xy`): every solid whose footprint comes within the
  body's `radiusM` of the player's own depth line, as the stretch `xMin`–`xMax` it
  blocks and its `bottomY`/`topY` (passed over its top only); `not-a-side-view`
  and `invalid-radius` are values.
- **`camera.movement.buildingSolid`** — a `BuildingIR`'s solid (`buildingSolidOf`):
  its stated footprint about its position, turned by its rotation,
  `max(1, floor(floors)) × storeyM` (4 m) tall; null when the footprint, position or
  rotation is not stated (core never guesses a size; a host that knows its drawn
  bounds states its own solids).
- **`camera.movement.move`** — where the move input takes the player (`playerMove`):
  clamped to length 1, turned into the mode's frame (`world` for isometric and
  top-down: forward +Z and right +X whatever the view's yaw, so orbiting never
  changes the mapping; `view` for the others, along the view's yaw), the plane's
  component dropped (a side view keeps only x), scaled by the engine's own walk
  and, `running`, by `gait.runOverWalk` (2). `invalid-move`, `invalid-walk` and
  `missing-view-yaw` are values. An engine whose level mirrors the IR (Unreal's
  `X = x`, `Y = z`) maps the answer through its import; the row converts nothing.
- **`camera.movement.slope`**, **`.slopeAtRest`**, **`.step`** — the ground table
  (`slopeResponse`, `slopeAtRest`, `stepResponse`): moving, a slope at or below
  15° is walked, below 75° walked up slowed (`slide`), at or above 75° `blocked`;
  at rest every slope above 15° slides the player back (`slideBack`), the blocked
  ones too; a rise up to 0.75 m is stepped, a higher one `blocked`, none or a drop
  `none`. Anything unreadable is null.
- **`camera.movement.contract`** — the corpus's data tables from core's constants:
  `modes` (each mode's occlusion rule and opening view yaw: the follow modes open
  on the player's facing, isometric and top-down at 0, the side and fighting views
  at their fixed 180), `storeyM`, `gait` and `ground` (with core's own source
  lines). The prose keys stay in the corpus.

What stays the engine's: its physics moving the body, the boom's sweep, drawing
and hiding meshes, the walk speed, and mapping the IR's frame onto its level.

**Errors** (`[invalid-input]`) are only a field of the wrong JSON type core's types
declare and core does not read itself: a `mode` that is not one of core's
`CAMERA_MODES`, `feet` that is not a point of three finite numbers, a `view` that is
not an object, `solids` or `exclude` that is not an array, an `exclude` entry that
is not a string, a `running` that is not a boolean. Absent `solids`/`exclude` and a
null `view` read as empty, as core's runner passes them. Everything else goes to
core, which answers it as its corpus pins: an unreadable solid (counted in
`unreadable`), a view yaw, radius, move, walk, building, slope or rise that is not
a number.

**The evidence** is core's `conformance/camera/movement.json` (95 cases at the
6cd4b4e pin over `occluders` 28, `sideView` 10, `buildingSolid` 8, `move` 19,
`slope` 11, `slopeAtRest` 11, `step` 8; 87 before core's
PL.core-camera-movement-gaps added a solid's optional `kind`, `building` or `prop`,
a prop never hidden by the lens, and the contract's `solidKinds` table), copied byte for byte as its own set
(`CAMERA_CORPUS_FILES`) and driven by `tests/props_corpus.cpp` as the ctest
`camera_movement_corpus`, 0 undriven. The case's `input` is the row's args as it
stands; every case with more than one solid or exclusion is driven a second time
with `solids` and `exclude` reversed (the file's `order` rule, as core's
`checkMovementCase` checks it; 20 cases at 6cd4b4e), and the data tables are held to
`camera.movement.contract`. `camera_movement_corpus_negative`
(`tests/props-negative/movement-wrong.json`) must see Unreal's 45 cm step in the
contract, an op with no case, and six answers an engine keeping one of its interim
rules would give — the Smithy drawn in the side view, a third-person sight line
read at yaw 0, the isometric right mirrored onto the IR's −X, Unreal's 7.5/4.2 run,
a 50° slope walked and a 0.75 m rise refused — each reported. The hand cases in
`tests/cases/bridge-camera.json` pin the answer shapes, the refusal values and the
errors.

**Cost.** Two core modules (`camera/movement-contract` and the `camera/camera-modes`
table it reads; 160 → 162 at the 431c95b pin): the bundle went from 1,628,178
bytes (the pin alone) to 1,652,390 (+24,212). The 87 cases, with their 13 reversed
runs, take about 5 ms under QuickJS. At the 6667999 pin (PL.native-ground-row) the
rows import `camera/movement-rules` instead, which leaves core's prose tables out:
1,652,390 → 1,649,195 (−3,195) before the ground rows. Importing
`camera/movement-contract` again would bring them back; the vendor tool refuses that
(`UNBUNDLED_CORE_MODULES`).

### The camera mode rows: which view, the running camera and the control table (PL.native-camera-mode-rows)

Core's camera-modes contract (P7.core; `src/camera/camera-select.ts`,
`src/camera/camera-modes.ts` and the control bindings of
`src/game-engine/logic/KeyboardMap.ts`; `docs/camera-modes.md`) answers three
questions no engine had a row for (P7.godot.wired: "camera mode selection, the camera
session and the control table have no row on any engine"). The rows (rulings U241(2)
and U243(3)) call it and decide nothing, so an engine's camera, its view toggle and
its input map bind them instead of keeping their own rule:

- **Mode selection** — **`camera.modes.select`** (`selectCamera`, over plain values)
  and **`camera.modes.selectGame`** (`selectGameCamera`, over a recipe and the world's
  settings): which of core's six modes (`first_person`, `third_person`, `isometric`,
  `side_scroll`, `top_down`, `fighting`) the game is seen through, and which the player
  may switch to. Layer 1 is the recipe's `genreConfig.cameraMode` (under the
  `world-default` policy the world's `meta.cameraPerspective` replaces it, else its
  `player.camera`), layer 2 the game project's own pick (`gameMode`: Godot's
  `camera_view` export or `insimul/player/camera` setting, resolved between themselves
  first), layer 3 the player's setting (`auto` or none keeps the start mode; a mode
  the game offers replaces it; any other is a note). `offered` defaults to the start
  mode's group: a body view offers both body views, a genre view only itself, so a
  shooter plays first person with third person on the toggle and a strategy game is
  isometric with no toggle. `canToggle` says whether the view toggle does anything.
  Every reading core makes is a NOTE in the answer, never an error. `selectGame`'s
  recipe core cannot resolve is the value `{ error: <code> }`. Send `selectGame` the
  world's `meta` (its `genreConfig`, `cameraPerspective`) and `player.camera` only,
  never the whole World IR.
- **Each mode's numbers** — **`camera.modes.parameters`** (`resolveCameraParameters`):
  the rig (`eye`, `boom`, `overhead`), distance and zoom range, pivot height, offset,
  pitch rest and range (+ looks up), the yaw rule (`follow`, `orbit`, `fixed`) and a
  fixed yaw in the IR's world frame, the field of view and its axis, whether the body is
  drawn, the boom's collision and follow lag, and the movement frame and plane (the same
  frame `camera.movement.move` maps the input into), with a game's overrides: a field
  that breaks a rule is refused whole and the table's value stands.
  **`camera.modes.fov`** converts a field of view to the other axis for a screen.
- **The camera session** — **`camera.session.start`** (`startCameraSession`) and
  **`camera.session.step`** (`stepCameraSession`): the running camera as a state
  `{ mode, offered, framing, resume, talking }` and one event at a time (`toggle`,
  `setting`, `photo-enter`, `photo-exit`, `dialogue-start`, `dialogue-end`). The toggle
  cycles the offered modes in canonical order; photo mode looks through
  `first_person` and returns to the mode it left (a setting made meanwhile is what it
  returns to); a conversation puts a `boom` mode into the dialogue framing. Each step
  answers what moved (`change`), how the lens gets there (`transition`: `cut` for
  photo mode, `ease` over `transition.seconds` for a mode change, `blend` at the
  dialogue framing's rate for a framing change) and why an event changed nothing
  (`ignored`). The rows are STATELESS: the host keeps the state and sends the
  answer's `state` with its next event. **A save carries nothing of it**: core keeps no
  camera state in a save, so a load starts a session again from the selection (the
  player's setting is the game's settings, not the save's).
- **The control table** — **`camera.controls.table`** (core's `CONTROL_BINDINGS` and
  the tables beside it): each action (`move`, `look`, `run`, `jump`, `interact`,
  `pause`, `quest_log`, `camera_view`, `photo_mode`, `take_photo`, `quick_save`,
  `quick_load`), its kind (`button`, `axis2d`), the contexts it applies in (`play`,
  `photo`), and its keys (KeyboardEvent.code or a chord such as `Shift+KeyV`), pointer
  and gamepad bindings (the W3C standard layout's positions: `south` is Xbox A, Godot
  `JOY_BUTTON_A`); the gamepad controls a binding may name, the chord modifiers in
  their canonical order, and where the table departs from the old Babylon constants.
  **`camera.controls.action`** (`actionForControl`) answers what a control does in a
  context (null: nothing), and **`camera.controls.conflicts`**
  (`controlBindingConflicts`) every control two actions claim in one context; both
  take a game's own `bindings` (a rebinding screen asks `conflicts` before it keeps
  one), and absent mean core's table.
- **`camera.modes.contract`** — the corpus's data tables from core's constants:
  `modes`, `bodyViews`, `photoMode.camera`, `parameters`, `overrideFields`,
  `dialogueFraming`, `transition` and `controls` (the control table). The prose keys
  stay in the corpus.

What stays the engine's: the rig itself (spring arm, sweep, lens, blending curves),
drawing or hiding the body, reading its input devices and mapping the IR's frame onto
its level.

**Errors** (`[invalid-input]`) are only a field of the wrong JSON type core's types
declare and core does not read itself: a `policy` that is not `recipe` or
`world-default`; a world perspective, player camera, game pick or player setting that
is not a string or null; an `offered` that is not an array; a `mode` that is not one
of core's `CAMERA_MODES` (`parameters`, `session.start`); a `fov` that is not
`{ deg, axis }` with a finite `deg` and an axis `vertical` or `horizontal`, or an
`aspect` that is not a finite number; a session `state` whose `mode`, `offered`
entries or `resume` are not modes, whose `framing` is not `play`, `dialogue` or
`photo`, or whose `talking` is not a boolean, and an `event` that is not an object; a
`device`, `control` or `context` that is not a string; a `bindings` that is not an
array of objects with a string `action` and arrays `contexts`, `keys`, `pointer` and
`gamepad`. Everything else goes to core, which answers it as its corpus pins: a
config, perspective, game pick, `offered` entry or setting that names no mode (a
note), an override (a refusal), an unknown event or a setting not offered
(`ignored`), an unbound device or control (null).

**The evidence** is core's `conformance/camera/modes.json` (125 cases at the 6a2b0d1
pin over `select` 33, `selectGame` 8, `parameters` 32, `fov` 4, `session` 12,
`control` 31, `conflicts` 5), copied byte for byte into the camera set
(`CAMERA_CORPUS_FILES`, beside `movement.json`) and driven by `tests/props_corpus.cpp`
as the ctest `camera_modes_corpus`, 0 undriven: the case's `input` is the row's args as
it stands, and a `session` case is driven as a host drives it (`camera.session.start`,
then one `camera.session.step` per event with the state the last answer carried).
Every case with an `offered` list of two or more (top level or `start.offered`) is
driven a second time with it reversed (the file's order rule, as core's
`checkCameraCase` checks it; 13 cases), the data tables are held to
`camera.modes.contract` (`photoMode` and `controls` on the keys the row states), and
`camera.controls.table` must answer exactly the contract's `controls`.
`camera_modes_corpus_negative` (`tests/props-negative/camera-modes-wrong.json`) must
see Godot's 2.8 m boom in the contract, an op with no case, and five answers an engine
keeping its own rule would give — a genre view offering the body views, an unknown
recipe played as rpg, photo mode not looking through the eye, the old Babylon G
talking and a chord reported as conflicting with its plain key — each reported. The
hand cases in `tests/cases/bridge-camera-modes.json` pin the answer shapes, the values
and the errors.

**Cost.** One core module more (`camera/camera-select`; `camera/camera-modes` and
`KeyboardMap` were already bundled; 293 → 294 at the 6a2b0d1 pin): the bundle went
from 3,047,422 to 3,075,171 bytes (+27,749). The 125 cases with their 13 reversed runs
take about 13 ms under QuickJS.

### The ground reading rows: where the listener is and what is under the foot (PL.native-ground-row)

Core's audio rules take two facts as inputs and never look them up: **where the
listener is** (`settlement`, `wilderness` or `indoor`; the ambient and music rules)
and **what is under the foot** (a surface archetype; `footstepCue`). Reading them is
the host's job, from the World IR it already holds, and core states exactly how
(PL.ground-from-ir, core 91a180d; ruling U94(5)) so that every engine reads them the
same way. The rows (ruling U97(3)) call core's reading and decide nothing, so
Unreal's `P5.unreal.ground-from-ir` cell binds them in place of its interim
`Portable/InsimulAudioPlace` reading:

- **`audio.ground.placeAt { world, at }`** → `{ reading }` (`placeAt`): `settlement`
  inside a `geography.settlements[]` circle (plan distance ≤ `radius`; overlapping
  circles: the nearest centre, then the smaller id), with its `settlementId` and
  `settlementName` (its `name`, else its id); else `wilderness`. `indoor` is never
  read from the IR: the host knows when its listener is inside.
- **`audio.ground.groundSurfaceAt { world, at }`** → `{ reading }`
  (`groundSurfaceAt`): `{ surface, tier, shapeId }` from a road (`entities.roads[]`,
  within half its width of its waypoints; its `archetype`, else
  `terrain.texture.road`; its `id`, else `road.<fromId>.<toId>`), then a closed
  ground surface (inside its polygon, even-odd), then an open one (within half its
  width); a surface with no archetype is read by its kind (plaza → sidewalk, any
  other → path). Within a tier the nearest shape wins, then the smaller id. Where
  none covers the point, the open ground `terrain.texture.ground` (tier `ground`,
  `shapeId` null) — a default, never a refusal.
- **`audio.ground.footstepAt { world, at, gait }`** → `{ cue }` (`footstepAt`): the
  ground reading handed to `footstepCue` — `{ key, surface, gait, volume,
  intervalSec, source }`, or null where no step sounds (`idle`, an unknown gait, a
  surface that makes none). With no position the step is the default surface's
  (`stone`, `source: default`).
- **`audio.ground.contract`** — the corpus contract's data from core's constants:
  `ground.tiers`, `ground.kindDefaults`, `ground.kindFallback` and
  `defaultFootstepSurface`. The file's other `ground` keys and its other keys are
  rules written out, and stay in the corpus.

Points are IR metres on the ground plane `{x, z}`; `y` is never read. The rows
convert nothing: the engine maps its listener's position into the IR's frame first
(Unreal: centimetres and `(X, Y)` to metres and `(x, z)`, less the director's level
offset). **Nothing is an error**: core reads every input itself and its corpus pins
the reading — a world that is absent or not an object states no ground and no
settlement, and an `at` that is absent or not a finite point has no reading (null).

**The evidence** is core's `conformance/audio/ground.json` (48 cases over `placeAt`
13, `groundSurfaceAt` 27, `footstepAt` 8), copied byte for byte as its own set
(`AUDIO_CORPUS_FILES`, which also holds `cues.json` for the step clock row below) and driven by
`tests/props_corpus.cpp` as the ctest `audio_ground_corpus`, 0 undriven. Every case
whose world lists two or more settlements, ground surfaces or roads is driven a
second time with those lists reversed (the file's order rule, as core's
`checkGroundCase` drives it; 31 cases), and the contract's data is held to
`audio.ground.contract` on the keys the row states. `audio_ground_corpus_negative`
(`tests/props-negative/ground-wrong.json`) must see Unreal's sidewalk for a footpath
in the contract, an op with no case, and six answers an engine keeping one of its
interim readings would give — a non-finite position read as the wilderness, the open
ground refused, a stated road id ignored, a footpath with no archetype read as
sidewalk, the first listed road taken on a tie, and a road of width 0 read — each
reported. The hand cases in `tests/cases/bridge-audio.json` pin the answer shapes and
the inputs core reads itself.

**Cost.** Three core modules (`audio/ground-from-ir`, `audio/footsteps` and the
`audio/audio-keys` it reads; `geometry/plan-geometry` was already in): at the 6667999
pin the bundle goes from 1,649,195 bytes (the pin and the movement repoint alone) to
1,659,828 (+10,633: core's three modules 7,253, the rows and their comments the
rest). Against the 431c95b pin's 1,652,390 that is +7,438. The 48 cases, with their
31 reversed runs, take about 5 ms under QuickJS.

### The step clock row: when each footstep falls (PL.native-step-clock-row)

Core states the footstep **step clock** (P5.core, `src/audio/footsteps.ts`
`stepFootsteps`): how often a gait steps and on which frame each step falls. A host
that kept its own clock (Unreal's interim `insimul::audio::StepFootsteps` in
`Portable/InsimulAudioCues`, the P5 port U122(1) lets stand until this row lands)
binds this row instead. The row is **stateless**: it holds nothing between calls;
the host keeps one `state` per body and hands back the one the last answer carried.

- **`audio.stepFootsteps { state, dtSec, gait?, surface? }`** → `{ state, step }`
  (core's `stepFootsteps`, its answer whole). `gait` is the locomotion intent the
  body plays and `surface` what is under the foot (`audio.ground.groundSurfaceAt`'s
  `reading.surface`, or a floor material). A body that does not step (any gait but
  `walk`, `run` or `crouch`, or a silent surface such as water) **resets** the clock
  to `{ elapsedSec: 0, nextFoot: 'left' }` with `step` null, so the first step after
  it starts moving falls one full interval later. While it steps, `dtSec` is added
  (zero or negative adds nothing); when the elapsed time reaches the gait's interval
  ONE step falls — `step` is `footstepCue`'s cue `{ key, surface, gait, volume,
  intervalSec, source }` plus its `foot` — the interval is taken off, and a remainder
  still past an interval is folded below one, so a long frame never bursts. The feet
  alternate, left first. Gaits: `walk` every 0.4 s at 0.8, `run` every 0.28 s at 1,
  `crouch` every 0.6 s at 0.4 (`GAIT_FOOTSTEPS`).
- **`audio.footsteps.contract`** → `{ 'audio-cues': { footsteps: { gaits, surfaces,
  defaultSurface } }, initialState }`: the data of the corpus contract's `footsteps`
  table from core's constants (its `match` and `clock` keys are rules written out,
  and stay in the corpus), and `initialState`, core's `INITIAL_FOOTSTEP_STATE`, the
  `state` a binding sends on a body's first tick.

**Errors.** An unknown gait or an unknown or silent surface is core's answer (no
step, or the default surface `stone` marked `source: 'default'`), never a refusal.
The row's own boundary, coded `[invalid-input]`: a `state` that is not a JSON object
with a finite `elapsedSec` and a `nextFoot` of `left` or `right`, and a `dtSec` that
is absent or not a finite number (null, a string, a JSON number past the double
range). Core itself would read a non-finite `dtSec` as 0; the row refuses it so a
host's broken frame time is seen rather than silently freezing the clock.

**The evidence** is core's `conformance/audio/cues.json`, copied byte for byte into
the audio set and driven by `tests/props_corpus.cpp` as the ctest
`audio_cues_corpus`: its 7 `footstepRun` cases one row call per step from the
contract's `initialState` (the state the last answer carried sent back each time,
recorded as core's runner records `{ elapsedSec, nextFoot, step }`), and its 28
`footstep` cases (26 until the 6a2b0d1 pin) one call each from the initial state with a frame of the longest
gait interval (the step less its `foot` is `footstepCue`'s cue; a body that does not
step must come back at the initial state). The file's other 161 cases reach no row
here and are reported as not reached, op by op: ambient and music (94), and since the
6a2b0d1 pin (core's PL.core-audio-cue-keys) `thunderRun`, `doorSound`, `eventSound`,
`attackSound` and `menuSound` (67). The contract's `footsteps` data
is held to `audio.footsteps.contract`. `audio_cues_corpus_negative`
(`tests/props-negative/cues-wrong.json`) must see a wrong run interval in the
contract and seven wrong clocks — the remainder dropped at a step (Godot's
template), a long frame not folded, standing keeping the clock, a negative frame
moving it, the right foot first, an unknown surface marked `table`, idle stepping —
and an op that is neither driven nor listed as unreached, each reported. The hand
cases in `tests/cases/bridge-audio.json` pin the contract, a long frame spanning
several intervals, idle resetting the state, unknown gaits and surfaces as values,
the row holding nothing between calls, and the boundary.

### The hillside grading rows: the pads, terraces and retaining walls (PL.native-grading-plan-call)

Core states how a world's map lots are graded on a hillside (core's NF.H3, ADR-0001
`docs/decisions/0001-hillside-grading-carrier.md` §§1–5 and §8;
`src/editor/scene/hillside-grading.ts`): one pad `pad.map.<sourceFeatureId>` per fitted
map building footprint, a default pad graded as `GradeLots` grades a lot, a hillside pad
(its flat area's edge more than `BLEND_MAX_RISE_M` ≈ 0.7145 m off its target) built of
terraces `TERRACE_DEPTH_M` deep and retaining walls of at most `WALL_MAX_M`, neighbours
whose blend would tilt the ground past `standMaxDeg` divided by a wall or a shared
terrace, the `N grading patches not applied` report and the findings. An engine takes
the plan from this row instead of porting the module (ADR §1: "the plan reaches
`libinsimulcore` as `insimul_core_call` rows"; no new C symbol). The row is
**stateless**: each call computes the plan from the world it is sent.

- **`hillside.gradingPlan { world, engine, points?, otherPads? }`** → `{ ok: true,
  engine, plan, points?, padSet? }`: core's `computeGradingPlan(world, { engine })`,
  its plan whole — `pads` (ascending by id: the `TerrainPad` rectangle and target
  `height`, `id`, `sourceFeatureId`, `footprintId`, `hillside`, `wallCount`,
  `terraceDepthM`, `carryM`), `walls` (each `wall.<padId>.<line>.<n>` a run of vertices
  `{ x, z, top, base }` on core's 1 mm quantum; the walls between divided neighbours
  are `wall.<lower id>.nb.<other>.<n>`), `report` `{ patches, lines }`, `findings`
  (never silent) and, only when neighbours were divided, `dividers` (what the point
  function reads). Numbers are unrounded metres in core's relative frame (an IR point
  `p` is the frame point `p + terrainSize / 2`; a height is `n × verticalScale.value`),
  so an engine adds nothing to them. `points` (`[{ label?, x, z }]`) are read by core's
  point function `gradingPlanHeight`: each answered `{ label?, x, z, raw, graded }`,
  `raw` with no pads and `graded` with the plan's pads and `otherPads` in one pad set.
  `otherPads` are the engine's own `GradeLots` pads of its non-map lots (core's
  `TerrainPad`: `lotId`, `cx`, `cz`, `halfAcross`, `halfAway`, `awayX`, `awayZ`,
  `height`), and with them `padSet` is `checkPadSet`'s answer: null when the set is
  one pass, else the refusal naming the map lot stacked on `GradeLots` (ADR §3).
- **`hillside.contract`** → the data of the corpus's `contract`: `padIdPrefix`,
  `lotPadMarginM`, `lotPadBlendM`, `gradedCellM`, `standMaxDeg`, `standMaxGradient`,
  `blendMaxRiseM`, `wallMaxM`, `terraceDepthM`, `hillsideMaxWalls`, `wallStepMinM`,
  `overlapSlopeLatticeM`, `overlapSlopeDiffM` and `overlapSlopeTolerance`, from core's
  constants unrounded (the file rounds `standMaxGradient` and `blendMaxRiseM` to 1e-6).
  The file's prose keys (`blendMaxRiseRule`, `reportLine`, `overlapSlopeRule`,
  `neighbourWallRule`, `frame`, `module`) are rules written out and stay in the corpus.

**Pads only.** Core's stairs (ADR §6, the corpus's §9 cases 5–8, `N stairs not graded`)
are NF.H3's next slice and are not in core's module at the pin, so this row answers no
stair element. The tiled raster sidecar (§7) is the server owner's, not a row here.

**Errors.** A world core cannot place is core's refusal VALUE `{ ok: false, engine,
refused, message }` (`unknown-engine` for an engine core does not know, absent
included; `terrain-size-not-positive`; `heightmap-not-square`;
`raster-terrain-source-without-elevation`; …), never an error. The row's own boundary,
coded `[invalid-input]`, refuses only what core reads unchecked: a `world` that is not a
JSON object; `points` that are not an array of objects with a finite `x` and `z` (and a
string `label`, if any); `otherPads` that are not an array of objects with a string
`lotId` and finite `cx`, `cz`, `halfAcross`, `halfAway`, `awayX`, `awayZ` and `height`.
`points` or `otherPads` sent as null are not sent.

**The evidence** is core's `conformance/hillside/pads.json` (16 cases and 14 controls at
45409ed, last changed in 129d80c), copied byte for byte as the hillside set and driven
by `tests/hillside_corpus.cpp` as the ctest `hillside_corpus`, core's
`hillside-grading-corpus.ts` step for step: the contract's data keys held to
`hillside.contract`; each case one row call per engine it names (all four), projected
as core's `runHillsideEngine` projects (`cx`, `cz`, `halfAcross`, `halfAway`, `height`,
`raw` and `graded` on the 1 mm quantum; `awayX`, `awayZ` and `carryM` rounded to 1e-6),
every engine the same, the expected answer's invariants checked
(`hillsideAnswerFlaws`), and the answer compared by `compareHillside` within the file's
tolerance; every control refused. `hillside_corpus_negative`
(`tests/hillside-negative/pads-wrong.json`) must see a wrong `wallMaxM` in the contract,
a key the row states and the file does not (`overlapSlopeDiffM` dropped),
six wrong answers (a terraced pad answered as a default pad, a target 2 mm high, the
report line on an empty plan, a stacked pad set read as one pass, an engine the row
refuses, an overlap finding where the blend holds) and a control that changes nothing,
each reported. The hand cases in `tests/cases/bridge-hillside.json` (generated from core
by `tools/hand-cases/hillside.mjs`) pin the plan whole as the row answers it (unrounded,
`dividers` included), the contract unrounded, a terraced pad (three walls on a 26 %
slope), the wall count stopping at `HILLSIDE_MAX_WALLS` with its findings, divided
neighbours (one wall; a shared terrace), each engine's legacy scale where a world
states no relief, core's refusals as values, `GradeLots` pads in one set (a pad 1.5 mm
off a map pad is not a stack: `WALL_STEP_MIN_M`), a house and shed on either side of the
overlap rule's margin (charged and divided at 10 %, held at 9.8 % and 9.866 % and across
a 3 m gap: worlds that turn red when the overlap lattice, its difference or its
tolerance moves) and the boundary. Core's own cases pin the wall step and terrace depth
in the plan; the overlap constants move none of them, which is why these worlds exist.
Moving the difference to 0.01 m changes no world found, and only `hillside.contract`
catches it. **Cost:** the overlap cases read the slope on core's 0.1 m lattice; a pair of
terraced neighbours takes about 1 s per engine in QuickJS (the whole corpus, 64 calls,
about 18 s on the 16 GB Mac), so a binding asks once per import, not once per point.

**Cost.** No new core module (`audio/footsteps` was already in for the ground rows):
at the 45409ed pin the bundle goes from 2,757,224 bytes to 2,760,706 (+3,482, the two
rows and their comments); the corpus file adds 115 KB of tracked data (63 of its 96 cases are the ambient and music ones no row runs).

### The title, tutorial and onboarding rows (PL.native-title-rows)

Core's P8 work (P8.core, ff599d7; in every pin since f9aef13) is the title
screen and the first minute of play: the title menu over the save slots
(`src/ui/title-flow.ts`), the tutorial quest (`TutorialQuestSystem`) and the
onboarding flow built on it (`OnboardingManager`). Unreal's P8 cell copied them as
an interim engine-side copy (`Portable/InsimulTitleFlow`,
`Portable/InsimulTutorialQuest`, U92(1)); these rows are what its retirement
(`P8.unreal.retire-title-copy`) binds instead, as `P6.unreal.retire-props-copy`
binds the `props.*` rows. They call core and decide nothing:

- **`ui.titleFlow.create` / `.apply`** — a session holding the host's `menu`
  (core's `TitleFlowInput`: `title`, `slots`, `saves`, `session`, `busy`, `quit`,
  `settings`, `onboarding`). Its fields go to core UNCHECKED, because core reads a
  flag of the wrong type as its default on purpose and the corpus pins each
  reading. `savesSession` LINKS an open `saves.slots` session: every view is then
  core's `titleMenu` over that session's live view (its rows, Continue target,
  pending write or read, delete prompt), so the title screen and the slot list
  never disagree. ops: `choose { entry }` → core's `TitleChoice` (an action the
  host does, or a refusal VALUE; `entry` goes to core unchecked, so a label or a
  number is core's `unknown_entry`) · `set { menu }` (replaces the host's input).
- **`ui.tutorial.objectives`** — the lessons a game's bindings build
  (`buildTutorialObjectives`).
- **`ui.tutorial.create` / `.apply`** — a `TutorialQuestSystem` on the session's
  own `GameEventBus`. Each op answers `{ result, events }`: the onboarding events
  the quest raised during it (`onboarding_step_started`,
  `onboarding_step_completed` with `durationMs`, `onboarding_completed` with
  `totalDurationMs`), which the host raises on its own bus; an event the host
  sent through `event` is never echoed back. The view is the state core's corpus
  records (`tutorialStateJson`); `create` also answers the quest's `title`,
  `description` and full `objectives` (what a HUD draws for the current one).
- **`ui.onboarding.create` / `.apply`** — an `OnboardingManager` (a definition's
  steps run as ONE tutorial quest) on its own bus. Each op answers `{ result,
  calls, events }`: the manager's callbacks during it (`started`, `completed` with
  `durationMs`, `skipped`, `done` with `totalDurationMs`) and the onboarding events
  its quest raised (as `ui.tutorial.apply`'s); `totalSteps` beside every answer is
  the flow's count against the game's bindings, the same before `start` as after
  (core's `totalStepsRule`); a flow with nothing left is `done` on `start` and
  raises nothing (`nothingLeftRule`). `inspect` (the count and the current step in
  full) and `state` (core's `getState()`: the quest's objectives with `completed`
  and `skipped`, and whether a skip ended it; null before `start`) read without
  acting.
- **`ui.titleFlow.contract`**, **`ui.tutorial.contract`** — each corpus file's
  data tables from core's constants. The title menu's refusal and action names and
  the three onboarding event names are literals in core's emitter, with no
  exported constant, so they are not restated here; the cases pin them.

**The game's bindings** are `bindings` (the whole `ControlBinding[]` table) or the
changes core's corpus writes (`unbind: [action]`, `rebind: { action: [keys] }`,
`bind: [binding]`, applied to `CONTROL_BINDINGS` by core's own `corpusBindings`),
never both. **The clock**: `now` (epoch ms or an ISO string) gives a session a host
clock that moves only on `tick { ms }`, as core's corpus clock does; without it the
session reads the wall clock and `tick` is an error.

**Errors** (`[invalid-input]`) are only a field of the wrong JSON type core's types
declare (`menu`, `config`, `options`, `definition` not an object; a flag not a
boolean; an id list not of strings; `bindings` beside its changes; an unreadable
`now`; `tick` without a host clock; an event without a string `type`). A linked
`savesSession` that is not an open `saves.slots` session is an error naming it.

**The evidence** is core's `conformance/ui/title-flow.json` (57 cases at 72c658c:
menu 29, choose 18, session 10, the tenth a session whose saves change outside the
game, through the `disk_changed` op; 56 at 7376894; it was 51 at ff599d7 and gained the quick-slot and
delete-prompt cases since) and `conformance/quests/tutorial.json` (40 cases:
objectives 8, run 18, onboarding 14; contract `totalStepsRule`, `bindingsRule`,
`nothingLeftRule`), copied byte for byte (`TITLE_CORPUS_FILES`) and driven by
`tests/title_corpus.cpp` as the ctests `title_flow_corpus` and `tutorial_corpus`:
every case through the rows, 0 undriven, each file's contract tables held to its
contract row. A title `session` case runs a `saves.slots` session and a title
session linked to it, one `saves.slots.apply` per slot step and the menu read
after it; tutorial and onboarding sessions open on a host clock at the file's
`contract.t0`. `title_flow_corpus_negative` and `tutorial_corpus_negative`
(`tests/title-negative/`) must see a wrong contract table, a wrong case per op and
an undrivable case each reported. The hand cases in `tests/cases/bridge-title.json`
pin the answer shapes, the live link, the clock, the events and the errors.

**Cost.** Five core modules for the rows (`ui/title-flow`,
`TutorialQuestSystem`, `OnboardingManager`, and the two corpus modules
`ui/title-flow-corpus`, `quests/tutorial-corpus`), and the modules the corpus
modules pull in through core's corpus comparator (`save-file-game-state-corpus` and
the save-file modules behind it): 152 → 183 at the 7376894 pin. The bundle went
from 1,563,744 bytes to 1,628,012 (+64,268, +4.1 %); the three models account for
about 39,400 of that, and about 23,500 is `tutorialStateJson` and `corpusBindings`
living in core's corpus module, whose comparator import brings the save-file code
with it. The 96 cases take about 30 ms under QuickJS. Since the 72c658c pin
(PL.native-interact-target, U94(3)) the rows import those host names from core's
`ui/title-flow-corpus-host` and `quests/tutorial-corpus-host` (core's
PL.tutorial-corpus-bundle, U94(2)), which reach no save module: at 72c658c the
repointed imports alone take the bundle from 1,639,824 bytes to 1,610,712
(−29,112) and 188 core modules to 158.

### The tutorial's save block: progress in, `save` out (PL.native-tutorial-save)

Core's save carries the tutorial's progress (core's PL.tutorial-progress-save,
U97(4)): the registered extension `currentState.extensions.tutorial`, `{ completed,
skipped, current, endedBySkip }` (core's `TUTORIAL_BLOCK_MEMBERS`, in the order its
writer stores them). The tutorial and onboarding rows carry it both ways (U99(1)),
so an engine's save writes the block from a row and its load restores it through
one, and decides nothing itself:

- **`ui.tutorial.readProgress { stored? }`** — core's `readTutorialBlock` over a
  save's stored block. Absent (a new game's save, or one written before the block)
  and null (the registry default after `migrateExtensions`) are no block: `{ ok:
  true, progress: null }`, and the tutorial starts fresh. A readable block answers
  `{ ok: true, progress }` as core reads it (unknown members dropped). An
  unreadable one is a VALUE, `{ ok: false, keys }`, naming every unreadable member
  in ascending order (empty when the block is not an object): core's load refuses
  that save as `unreadable_tutorial`.
- **`ui.tutorial.create`'s `config.progress`** and **`ui.onboarding.create`'s
  `options.progress`** take the stored block as it is. They read it with
  `readTutorialBlock` and refuse exactly what `readProgress` answers `ok: false`
  for, as `[invalid-input]` with the same member names. Core restores it without
  raising anything: completed lessons done, skipped ones done by a skip, and the
  first lesson left in THIS game's order current, which `start` then announces;
  the clock counts from that `start`. So **a mid-tutorial save loaded by a game
  that now teaches a new lesson before the saved `current` makes the new lesson
  current** (core's rule, confirmed by U99(2)); a block whose `current` is null
  restores a tutorial that is over. Ids the game does not run are kept for the
  next save.
- **The `save` op** on `ui.tutorial.apply` and `ui.onboarding.apply` reads without
  acting: its result is core's `saveProgress()`, the block the engine stores at
  `currentState.extensions.tutorial`. An onboarding session's `save` before
  `start` is the progress it was created with, or null when it was given none (the
  save then carries the stored block untouched).
- **`ui.tutorial.contract`** also states the progress corpus's data tables under
  `saves-tutorial-progress`: `extensionKey` (`tutorial`), `blockMembers` and the
  corpus clock's `clockStart`. The corpus's `ops`, `tutorialSteps` and
  `onboardingSteps` are core's runner lists, exported only by
  `quests/tutorial-progress-corpus`, whose comparator import is the save-file code
  the vendor tool refuses; the runner holds them to the steps it maps instead.

**The evidence** is core's `conformance/saves/tutorial-progress.json` (23 cases at
603063d: tutorial 18, onboarding 5), copied byte for byte with the save corpora
(`SAVES_CORPUS_FILES`) and driven by `tests/title_corpus.cpp` as the ctest
`tutorial_progress_corpus`: `stored` goes to `readProgress` (its answer is the
case's `read`), then, when readable, as the create row's `progress` on a host clock
at the file's `contract.clockStart`. A `save` op right after `create` gives
`start.saved`, and one op per step follows. When unreadable, the create row must
refuse the same block as `[invalid-input]`. `tutorial_progress_corpus_negative`
(`tests/title-negative/tutorial-progress-wrong.json`) must see a wrong contract
table, a wrong runner list, four wrong answers (among them the saved `current`
kept where the game now teaches a new lesson) and an undrivable step, each
reported. The hand cases in `tests/cases/bridge-tutorial-save.json` pin absent vs
null, the refusal text and code, the new-lesson rule once more, and the save rows'
answers the pin changed.

**What the core pin changed in the save rows.** `tutorial` is a registered
extension at 603063d. `save.rules`' `extensionKeys` gains it (19 keys), and
`save.migrate` and `save.decode` give a save without the key `extensions.tutorial:
null`, the registry default. A save that carries a block keeps it as a registered
extension, no longer as an orphan. Engines that compare a migrated save field by
field see the new key.

**Cost.** One core module for the rows (`quests/tutorial-save`, which imports only
a type; 165 → 166). The pin alone takes the bundle from 1,659,828 bytes to
1,663,154 (+3,326: the restore and `saveProgress` code in `TutorialQuestSystem` and
`OnboardingManager`, and the registry entry). The rows take it to 1,669,036
(+5,882), for +9,208 in all; `libinsimulcore.dylib` (Release) goes from 5,068,152 bytes to 5,084,664. The 23 cases take about 13 ms under QuickJS.

### The survival rows: the needs, the HUD bars and stamina (PL.native-survival-rows)

Core's P9c logic (P9c.core, with PL.core-survival-rules' five host rules; catalog
systems `survival-needs` and `survival-stamina`) is a set of rows (U106(1)), so an
engine binds core's survival instead of keeping a copy of it (Unreal's interim
`Portable/InsimulSurvival`, which `P9c.unreal.retire-survival-copy` retires):
hunger, thirst, temperature and sleep decaying per whole tick, restored by the
restore actions (`eat`, `drink`, `sleep`) and by items, modified by presets, with
deprivation damage owed to the host; the HUD bars over them and the stamina bar,
held with one rest tick of hysteresis; what runs, read from the composer's
activation; the stamina meter; and `StaminaPool`, the decision layer that spends
and grants rest.

The rows are named `survival.<group>.<op>` after the corpus file's area
(`survival-needs`, `survival-hud`, `survival-stamina`), one core function each:

- **A row that answers a whole corpus op** takes the case's `input` as its args
  and answers its `expected` shape: `survival.needs.{tuning, initial, save, load}`,
  `survival.hud.{view, systems}`, `survival.stamina.{tuning, spend, regen}` answer
  `{ ok: true, value }`; an unreadable save block (`unreadable_survival`, with the
  keys core could not read) and a composition core refuses are VALUES `{ ok: false,
  refusal: { code, field, keys? } }`.
- **The step rows a game calls as it plays are stateless over the state they are
  sent.** `survival.needs.{advance, restore, action, consume, useItem,
  setTemperature, modifier, removeModifier, enable}` take the `state` the last
  answer carried (a `SurvivalState`) with the step's own fields, and answer core's
  result whole, the new `state` in it: `advance` → `{ state, ticks, skipped,
  events, expired, hurt }` (`hurt` is the whole points of deprivation damage the
  host hands its vitals), a change → `{ ok: true, state, events }` or `{ ok: false,
  reason, state }`, `useItem` → `{ ok, state, consumed, remaining, applied, action,
  events }` (one of a stack spent). The HUD's state travels the same way:
  `survival.hud.initial` → `{ hud }`, then `survival.hud.reduce { hud, events }`
  with every needs answer's `events`, and `survival.hud.stamina { hud, stamina:
  { current, max }, staminaConfig, at }` → `{ hud, band, events }` on every stamina
  reading. Nothing is kept between two calls, so a save is `survival.needs.save`
  of the state the game holds and a load is `survival.needs.load`.
- **The tuning is read, never sent back.** Every needs row reads the world's
  tuning from `survival` (the World IR's block) and `params` (the pack's flat
  parameters), as core's corpus reads a case's input; the stamina rows read
  `staminaConfig`. A binding sends the IR it holds on each call; `survival.needs.tuning`
  and `survival.stamina.tuning` answer what core read, for display.
- **`StaminaPool` is a session**, `survival.stamina.pool.create { staminaConfig,
  costs, actions, actors, survivalActorId, start, state }` → `{ session, view: {
  tuning, actors } }` and `.apply` with the ops `cost`, `afford`, `spend`, `rest`,
  `play { actor, at }` (the session's play clock reaches `at`: core's
  `staminaRestClock` grants its whole seconds as rest ticks and keeps the
  remainder), `band` and `save`. The session holds no KB: each `spend` and `rest`
  answers its `energy/3` delta (`facts: { retract, assert }`) for the host's KB, and
  `host` lists the `ISurvivalSystem` calls core made for `survivalActorId`
  (`consumeStamina`, `recoverStamina`). `survival.stamina.state` and
  `survival.stamina.clock` are the meter's band and the rest clock outside a pool.

Only the JSON types core dereferences unread are checked, as `[invalid-input]`
errors: `state` and `hud` objects, `item` an object, `events` an array, `stamina`
an object, the pool's `actors`/`actions` lists of objects, `costs` and `state`
objects and `start` a number, and the systems row's `catalog` as `packs.compose`
checks it. Everything else goes to core, whose corpus pins the
refusals as values (`need_not_tracked`, `unknown_action`, `unknown_modifier`,
`bad_amount`, `not_usable`, `not_held`). The rows import `survival/needs`,
`survival/survival-hud`, `survival/survival-systems`, `stamina/stamina` and
`StaminaPool`, never `survival/systems-corpus` (core's runner).

**The evidence** is core's three P9c corpora (89 cases at the 6cd4b4e pin:
`needs.json` 43 over `tuning` 4, `initial` 2, `run` 30, `save` 1, `load` 6;
`hud.json` 19 over `view` 6, `run` 8, `systems` 5; `stamina.json` 27 over `tuning`
3, `bands` 2, `spend` 7, `regen` 6, `pool` 5, `clock` 4), copied byte for byte as
their own set (`SURVIVAL_CORPUS_FILES`) and driven by their own runner,
`tests/survival_corpus.cpp`, as the ctest `survival_corpus`, 0 undriven. A `run`
case is one row per step (161 steps across the two files), each sent the state
the last answer carried, and recorded in core's runner's shape; a `pool` case is
one `.apply` per step (42); `bands` and `clock` are one row call per reading;
`systems` sends the case's request with the pack catalog the vendored
`composition.json` names. Each file's catalog and op list must be core's.
`survival_corpus_negative` perturbs EVERY case's expectation (the last leaf of its
`value` or `refusal`) and must see all 89 refused, as Unreal's
`survival_corpus_negative` does for its copy. The hand cases in
`tests/cases/bridge-survival.json` (every expectation computed by core's own
functions at the pin) pin the state threading, the refusal values, the
`[invalid-input]` errors and the pool session's lifecycle.

**What the core pin changed beside the survival corpora** (603063d → 6cd4b4e): the
movement corpus's solids gained an optional `kind` (`building`, the default, or
`prop`, which the lens never hides), and `camera.movement.contract` states the new
`solidKinds` table; core's layout corpus gained the ops `buildingAreaOf`,
`settleDoorFrontage` and `doorApproachOutline`, each a new `layout.*` row; core
refuses genre flags and feature modules nothing reads (G.cat-flags), so the rpg
bundle no longer lists `world-lore` nor the platformer bundle `performance-scoring`,
and a refused module (`assessment`, port-later) gates no pause-menu tab even when
listed; P9j's puzzle, platformer and strategy packs join the vendored catalog and
their save extensions `save.rules`' `extensionKeys` (22 keys).

**Cost.** Three core modules for the rows (`survival/needs`,
`survival/survival-hud`, `survival/survival-systems`; `stamina/stamina` and
`StaminaPool` were already bundled, 169 → 172 modules). The pin alone takes the
bundle from 1,669,036 bytes to 1,697,748 (+28,712); the rows, the three layout
rows and `solidKinds` take it to 1,740,208 (+42,460). The 89 cases take about
25 ms under QuickJS.

### The traversal kernel rows: affordances, routes, vehicles, fast travel, ground seating (PL.native-traversal-rows, slice 1)

Core's P9e kernels (P9e.core; catalog systems `traversal-planner`,
`traversal-vehicles`, `traversal-fast-travel` and `traversal-ground-seating`) are a
set of rows (U106(1)), so an engine binds core's traversal instead of keeping a copy
of it (Unreal's interim `Portable/InsimulTraversal`, which
`P9e.unreal.retire-traversal-copy` retires with these rows and slice 2's): what the
link graph affords an actor out of a place and what each way costs, the cheapest way
and the route by core's uniform-cost search, the graph as facts; the three vehicle
verbs (board, drive, disembark) over one vehicle and the facts they change; a fast
travel's hours, its bounded advances and their derived draws; and where a body is
seated on the drawn ground. This is **slice 1 of 2**: the stateless kernels. The
stateful layers (`TraversalPlanner`, `VehicleRegistry`, `FastTravelDirector`, the
personal vehicles, mode lending and the `extensions.traversal` save block, with
core's `session.json`, `mounts.json` and `save.json`) are slice 2's, the next
section.

The rows are named `traversal.<group>.<fn>` after the corpus file's area
(`traversal-affordances`, `traversal-vehicles`, `traversal-fast-travel`, and
`traversal/ground-seating`), one core function each:

- **The three older corpora pin several functions per case** (core's traversal
  corpus test composes each case's record from `resolveAffordances`,
  `bestAffordance`, `findRoute` and `traversalGraphFacts`; from the vehicle verb
  and its facts; from `findRoute` and `planFastTravel` with the arrival and
  discovery deltas), so each row answers ONE function under a named key
  (`{ affordances }`, `{ best }`, `{ route }`, `{ facts }`, `{ resolution }`,
  `{ next }`, `{ plan }`, `{ delta }`, …) and the runner composes the record from
  the rows. A route the route row answered is what `traversal.fastTravel.plan`
  prices; a resolution the resolve row answered is what `traversal.vehicles.apply`
  applies.
- **A ground-seating row that answers a whole corpus op** takes the case's `input`
  and answers its `expected` (`traversal.groundSeating.{tuning, footprint, ground,
  target, stand, moved}`), and the settle is three rows **stateless over the
  state they are sent**: `.initial` → `{ state }`, then per frame `.retarget {
  state, wantMm, at }` → `{ state }` and `.offsetAt { state, at }` → `{ offsetMm }`,
  and `.unseat` → `{ state }` whenever nothing carries the body. Each reads the
  pack's `params` on every call (core's `groundSeatTuning`).
- **`traversal.groundSeating.frame` settles every carried body of a frame in ONE
  call** (PL.native-ground-seat-batch, U115): `{ bodies: [{ state?, wantMm?, at,
  unseat?, params? }], params? }` → `{ bodies: [{ state, offsetMm }] }`, in input
  order. It is defined as exactly the settle rows composed, body by body: a
  `state` absent or null is `.initial`'s; `unseat: true` is `.unseat` (its `at`
  optional, its offset 0); a `wantMm` is `.retarget { state, wantMm, at }` and then
  `.offsetAt { state, at }` over the state it answered; with neither, `.offsetAt {
  state, at }` and the state as sent. A body's own `params` (null is absent) stand
  over the frame's, so `{}` is core's defaults under a frame that states params.
  Every body is checked before any is settled, and one malformed body refuses the
  whole frame, `[invalid-input]`, naming it (`` `bodies[2].at` must be a finite
  number ``; `unseat` a boolean; `unseat` with a `wantMm` refused). The single rows
  stay as they are; `.target`, `.stand` and the probes stay per body (a body is
  looked up only when it moved). Unreal measured the per-body calls at about 0.19
  ms a frame for 10 bodies (run 13); `bench/results/ground-seat-frame.json` is this
  library's measurement of both (below).
- **Tunings are core's resolved tunings**, as the corpora carry them. A binding
  reads its World IR's `traversal` block once through `traversal.affordances.tuning`
  and `.links`, `traversal.vehicles.fromIR` (its `vehicles`) and
  `traversal.fastTravel.tuning` (its `fastTravel`), and sends what they answered.
  An absent tuning is core's own default (`DEFAULT_TRAVERSAL_TUNING`, which the
  planner also defaults to, for `.resolve`, `.route` and `.graphFacts`;
  `DEFAULT_FAST_TRAVEL_TUNING` for `.plan`); `.ceiling` and `.hours` take one,
  as core's functions do.
- **`stamina` on the route row** reaches every leg the search resolves, as core's
  corpus test's spread of a case's input sends it to `findRoute`; core's planner
  sends none, and neither need a binding that routes as the planner does.

Refusals are values (`unreachable`, `blocked`, `mode`, `impassable`, `stamina` on an
affordance; `elsewhere`, `full`, `not_aboard`, `occupied`, `redundant` on a vehicle
verb; `nothing_drawn`, `too_far`, `level` on a seat), and a refused verb's `next`
is null. Only what core dereferences unread or its TypeScript declares and JSON
cannot hold is checked, as `[invalid-input]` errors: `links`, `blocked`,
`affordances`, `vehicles` and a route's `steps` lists of objects, `modes` a list of
strings, `geometry`, `stamina`, `vehicle`, `resolution` and the fast-travel
`tuning` objects, a stated traversal `tuning`'s `modeCost`/`modeAction` objects, a
vehicle state's `occupants` list, `verb` one of core's `VEHICLE_VERBS`, `known` a
boolean, and the ground-seat numbers, points and probes (each hit `{ heightMm:
number, paved: boolean }`). Ids, location atoms, costs and the seed go to core as
sent. The rows import `traversal/traversal`, `traversal/traversal-facts`,
`traversal/vehicles`, `traversal/vehicle-facts`, `traversal/fast-travel`,
`traversal/fast-travel-facts` and `ground-seating/ground-seat`, never
`traversal/systems-corpus` (core's runner).

**The evidence** is core's four kernel corpora (67 cases at the 6cd4b4e pin:
`affordances.json` 14, `vehicles.json` 14, `fast-travel.json` 11,
`ground-seating.json` 28 over `tuning` 2, `footprint` 2, `ground` 7, `target` 5,
`stand` 5, `moved` 2, `settle` 5), copied byte for byte as their own set
(`TRAVERSAL_CORPUS_FILES`) and driven by their own runner,
`tests/traversal_corpus.cpp`, as the ctest `traversal_corpus`, 0 undriven. The
runner composes each older case's record from the rows as core's test composes it
from core's functions, and drives every one of them a second time with its lists
reversed (the links, modes and closures; a vehicle's occupants), as core's order
guard does; each planned fast-travel case also asks `.ceiling` and `.hours`, which
must answer the pinned plan's. A settle is one row per step (28 steps). The
ground-seating file's catalog, op list and settle steps must be core's.
`traversal_corpus_negative` perturbs EVERY case's expectation (its last leaf) and
must see all 67 refused, as Unreal's `traversal_corpus_negative` does for its copy.
The hand cases in `tests/cases/bridge-traversal.json` (every expectation computed
by core's own functions at the pin) pin the IR readers, the answer of one row sent
to the next, a stated `stamina` on the route row, the ground-seat `params` (on a
settle; and on `ground`, `stand` and a mid-settle `retarget`, each with an answer
core's default tuning would give differently, because no `ground-seating.json` case
of those ops states `params`) and the `[invalid-input]` errors.

**The frame row's evidence** (PL.native-ground-seat-batch) is in two parts, both
replayable from data. `tests/cases/bridge-ground-seat-frame.json` is generated from
core at the pin by `tools/hand-cases/ground-seat-frame.mjs` through
`tools/gen-hand-cases.mjs` (`expect`s are core's `initialSeat`, `retargetSeat`,
`seatOffsetAt` and `unseat`): core's five settle cases of the vendored
`ground-seating.json` played as five bodies of one frame per step, in the file's
order and reversed, every body's answer checked against the corpus's own `expected`
when the file is generated; a mixed frame (a new body, a mid-settle retarget, the
same target again, a clock-only body seated and unseated, a body unseated this
frame, an unseated body seated at once, `unseat: false`, nulls as absent) after
the single rows called body by body, with their answers; the empty frame; one
body; a body's own params over the frame's (absent, null, `{}`, stated); and
thirteen refusals. An engine runner replays it as the case harnesses do: each
step's `call` with its `args`, its answer matched to `expect` (or its error to
`expectError`). And `traversal_corpus` (`tests/traversal_corpus.cpp`) holds the
frame's RAW answer to the single rows' raw answers composed,
`{"bodies":[{"state":<.retarget's state text>,"offsetMm":<.offsetAt's number>},…]}`,
byte for byte, over the same settle cases: in order and reversed (each body also
held to the case's `expected`), under frame params with bodies' own (absent, null,
stated), one case to a frame, the empty frame, and bodies with no state (absent
and null: `.initial`'s); ten malformed frames must be refused `[invalid-input]`,
and, where a single row takes the same malformed value, so must it. `traversal_corpus_negative` doctors each composed frame (one body's
offset one mm off) and must see every one refused.

**The frame row's cost** (`bench/results/ground-seat-frame.json`, written by
`bench/ground_seat_frame.sh` from `tests/ground_seat_bench.cpp`; 10 bodies, 600
frames a run, 9 runs a leg, every frame's answers checked equal first): see that
file for the figures and the host. The `ground_seat_bench_smoke` ctest runs 40
frames for the equality check only; a wall clock is never a gate.

**Cost.** Five core modules for the rows (`traversal/vehicles`,
`traversal/vehicle-facts`, `traversal/fast-travel`, `traversal/fast-travel-facts`,
`ground-seating/ground-seat`; `traversal/traversal` and `traversal/traversal-facts`
were already bundled through the mechanic runtime, 172 → 177 modules). The bundle
goes from 1,740,440 bytes to 1,773,586 (+33,146). The 67 cases take about 15 ms
under QuickJS.

### The traversal layers: the session, personal vehicles, lent modes and the save block (PL.native-traversal-rows, slice 2)

Slice 2 of the same task (U106(1)): core's P9e decision layers and what they keep
(catalog systems `traversal-planner`, `traversal-vehicles`, `traversal-fast-travel`).
With slice 1's kernels these rows hold everything Unreal's interim copy does, so
`P9e.unreal.retire-traversal-copy` can bind them in its place
(`ENGINE_BINDINGS.md` maps every function of the copy to its row).

- **The three decision layers are ONE session**, `traversal.session.create` /
  `traversal.session.apply`, because core wires them together (core's
  `docs/traversal-systems.md` §1): a `TraversalPlanner` over the shared
  `StaminaPool` (when `stamina` is stated), a `VehicleRegistry` that lends a driver
  its mode through the planner, names the driven vehicle in the planner's orders and
  follows the driver on `traversal_completed`, and a `FastTravelDirector` over the
  same planner with a world clock. There is no KB, so every permission is granted
  and every authored requirement unmet (the layers' own no-KB rule); each answer's
  fact `delta` is for the host's KB. `links` and `tuning` are the planner's graph
  and numbers as slice 1's `traversal.affordances.links` / `.tuning` answer them;
  `vehicles` and `fastTravel` are the IR's blocks (core's `vehiclesFromIR`,
  `fastTravelTuningFromIR` in the row); `personal` the pack's personal-vehicle
  params; `seed` the playthrough seed. Absent, each is core's default.
- **The hosts are data, not callbacks.** Core's planner and director call a probe
  and a locomotion host in the middle of a decision, and a callback cannot cross
  this ABI. So the binding states them: `probe { <link id>: passable }` (a link not
  listed is unanswered, so passable: core's rule) and `locomotion { stuck? }` (every
  order core makes is recorded and reported arrived, except one to a destination
  `stuck` names, which leaves the actor where it says, `reason: 'stuck'`, the
  corpus host's report). Op `host { probe?, stuck? }` restates them. Absent, there
  is no probe and no locomotion host (core's degradations: geometry passable, every
  order arrived and none recorded). The world clock and the bus are recorded.
- **Each op is ONE call into core**, answered under a named key, with what the hosts
  recorded while it ran: `events` (raise them on the game's bus), `orders` (carry
  them out; if a body ends up elsewhere, `arrive` tells core once) and `clock` (the
  hours to pass, in order). Planner: `register`, `setModes`, `lendMode`,
  `returnMode`, `arrive`, `block`, `unblock` → `{ delta }`; `isBlocked`,
  `affordances`, `route` (null: none), `canTraverse` → `{ decision }`, `traverse
  { actor, to, intent? }` → `{ report }`, `locationOf` (null: never registered),
  `modesOf`, `lentOf`. Registry: `board`, `drive`, `disembark` → `{ report }`,
  `canDo { verb }` → `{ decision }`, `vehicleOf`, `drivenBy` (null: none),
  `stateOf`, `roster`. Director: `discover`, `discoveries`, `destinations`,
  `canFastTravel`, `fastTravel`. The meter: `meter { actor }` (core's
  `StaminaPool.get`). Personal vehicles: `mount { actor, kind }`, `dismount`,
  `cycle` → `{ result, delta }` — core's verb with the rider's registry vehicle as
  `inVehicle`, and when performed `personalVehicleModes` of the planner's modes and
  lent record handed to `setModes(actor, modes, lent)`, the wiring core's doc §8
  states (the result is core's without `state`, which the session holds). The
  rider's intent (core's PL.core-ride-intent, bound by PL.native-bundle-core):
  `riderIntent { actor, prior }` → `{ posture, rider, body }` (what `actor` is
  aboard over the session's riders and its registry's roster, the rider intent, and
  what the host draws given `prior`, the body's own animation intent), `riders
  { vehicle }` → `{ riders }` (`{}` parked or unknown); neither changes state. Save:
  `save` → `{ key, block }`; `load { block? }` hands `planner` and `fastTravel` of the
  block core's reader read to their layers' `restore()` and the block to core's
  `loadVehicleLayers` (the registry starts again from the world's authored vehicles,
  then takes the block's `vehicles`; the riders are its `riding`, through
  `personalVehiclesFromSave`), as core's session runner loads (PL.native-vehicle-rows;
  core's PL.core-vehicle-rules) → `{ ok, dropped }`, or the VALUE `{ ok: false, keys }`
  with nothing changed. A load with no block (absent or null) puts every world vehicle
  back at its authored place with nobody aboard, and nobody riding. Every op
  settles the registry's follow before it answers. The `view` after each apply is
  the four layers' state (each `serialize()` and the save rows of who rides what).
- **A game that runs the vehicles pack without traversal** (PL.native-vehicle-rows;
  core's PL.core-vehicle-rules, U106(3), and its `traversal/vehicles-only` corpus) is a
  session created with **`runsTraversal: false`**: a `VehicleRegistry` with no planner
  (nobody's location asserted, no mode lent) and the personal vehicles on the recording
  bus, as core's vehicles-only runner builds it. Only `vehicles` and `personal` may be
  given (the other members configure the planner or the director and are refused). It
  knows the registry, personal, rider, `save` and `load` ops; a planner, director,
  meter or `host` op is an unknown op. `save` → `{ key, block: null }`: traversal owns
  the block and does not run, so the game writes none. `load { block? }` → `{ ok: true,
  dropped }` after core's `loadVehicleLayers(registry, null)`: it reads NO block, even
  one given (a file written while traversal ran still carries one), so every world
  vehicle is back at its authored place with nobody aboard and every rider on foot,
  with no events. The view's `planner` and `fastTravel` are null.
- **The pure parts are rows of their own**, one core function each, stateless over
  the state they are sent: `traversal.personal.*` (`tuning`, `pace`, `label`,
  `modes`, `initial`, `mount`, `dismount`, `cycle`, `saveRows`, `fromSave`; each
  reads the pack's `params`), `traversal.lending.*` (`lend`, `giveBack`,
  `canonical`, `vehicleLender`, `personalLender`), `traversal.save.*` (`block`,
  the writer at core's `TRAVERSAL_EXTENSION_KEY`; `read`, core's reader, whose
  refusal is a value) and `traversal.rider.*` (`posture`, `intent`, `body`,
  `vehicleRiders`: core's `traversal/rider-intent`, what a body aboard a vehicle is
  drawn as; one atom, `ride`, for every vehicle, driver and passenger alike, and
  getting off gives the body's own intent back).

Checked as `[invalid-input]` errors, as slice 1: the lists core iterates or spreads
(`links`, `vehicles`, `stamina.actors`, `modes`, a save part's rows, each actor's
`modes` and each vehicle's `occupants`), the objects it reads (a lent record with
list values, the personal `params` with its `kinds`/`cycle` lists and `onFoot`
object, a personal `state` with its `riding` map, a saved `riding`, the probe's
boolean answers, `stuck`'s location atoms), a stated traversal `tuning`'s tables,
`seed` a string or number, a personal `kind` a string (or null where core's type
allows it), `verb` one of `VEHICLE_VERBS` and an `intent`'s `urgency`/`stance` one
of core's `MOVEMENT_URGENCIES`/`MOVEMENT_STANCES`; `host` refuses a probe or a
`stuck` the session was created without. Ids and location atoms go to core as sent.
The rows import `game-engine/logic/{TraversalPlanner, VehicleRegistry,
FastTravelDirector}`, `game-engine/host-contracts`, `traversal/personal-vehicles`,
`traversal/mode-lending` and `traversal/traversal-save`, never
`traversal/systems-corpus` (core's runner).

**`traversal/vehicles-only.json`** (core 9312ec7 PL.core-vehicle-rules and 844020e
PL.core-ride-intent; 4 run cases at the 45409ed pin) joined the set with
PL.native-vehicle-rows: each case is one session created with `runsTraversal: false`,
each step one apply composed as core's vehicles-only runner records it (board, drive,
disembark → the op, `vehicleOf` and `roster`: `{ report, aboard, vehicles, events }`; a
personal verb → its result and events; save → `{ block }`; load → `{ dropped }` and the
view's `vehicles` and `riding`; intent and riders as in a session). Its catalog
(`traversal-vehicles`), op and ten steps are held to core's, and every step is driven.

**The evidence** is core's three systems corpora (69 cases at the d88b6f0 pin:
`session.json` 26 runs over all 21 of its steps, `mounts.json` 27 over `tuning` 3,
`pace` 5, `modes` 9 and `run` 10, `save.json` 16 over `block` 4, `read` 8 and
`restore` 4; core's PL.core-ride-intent added the `intent` and `riders` steps and
the 7 cases that use them, which a mounts run drives through `traversal.rider.*`
with the stated `inVehicle` as `aboard`, as core's runner does), copied byte for byte into the same set as slice 1's and driven by the
same runner, `tests/traversal_corpus.cpp` (129 cases in all, 0 undriven). Each
session case is ONE session, each step one `traversal.session.apply` whose ops'
answers compose core's runner's record; the hosts' recordings stay pending until a
step records them, as core's runner keeps them. A mounts run is one personal row per
step over the state the last answer carried; a save `restore` is a session's
`load` and its view. Each file's catalog, op list and steps must be core's, and
every step a header declares must be driven. `traversal_corpus_negative` perturbs
EVERY case of all seven files and must see all 129 refused. The hand cases in
`tests/cases/bridge-traversal-session.json` (every expectation computed by core's own
functions and classes at the pin) call every row and every op: the state one
personal row answers sent to the next, the writer's and the reader's answers, one
session through every op (the `host` op restating both hosts, a save loaded back
after the playthrough moved on, an unreadable block refused), core's degradations
with no hosts, and the `[invalid-input]` errors.

**Cost.** Four core modules (`game-engine/logic/VehicleRegistry`,
`game-engine/logic/FastTravelDirector`, `traversal/personal-vehicles`,
`traversal/traversal-save`; the planner and mode lending were already bundled,
177 → 181 modules). The bundle goes from 1,773,586 bytes to 1,847,883 (+74,297).
The 129 cases take about 40 ms under QuickJS.

### The headless build rows: plan, result, progress, credentials, folds (PL.native-headless-build)

Core's P10 headless build contract (P10.core: `src/build/headless-build.ts`,
`docs/headless-build.md`; the schemas `insimul.build-request/1`,
`insimul.build-result/1`, `insimul.build-progress/1`) is a set of rows (U106(1),
U107), so an engine binds core's build contract instead of keeping a copy of it
(Unreal's interim `Portable/InsimulHeadlessBuild`, which
`P10.unreal.retire-headless-build-copy` retires). Core holds no engine build code,
and neither do these rows: they say what a build is asked for and what it answers.

The rows are named `build.<fn>`, one core function each, plus the contract's tables:

- **The three checkers answer core's whole answer**, details included.
  `build.plan { request, context? }` is `planBuild`: `{ ok, refusals, notes, plan }`,
  each refusal and note `{ code, field, detail }`, in core's order (the code lists'
  order, then the field by UTF-16 code unit). `build.checkResult { request, result,
  context? }` is `checkBuildResult` (`{ ok, issues, summary }`, the summary E6's Build
  row: `status`, `platform`, `primary`, `bytes`, `open`, `line`), and
  `build.checkProgress { request, events }` is `checkBuildProgress` (the summary E6's
  Busy state from the last event). A refusal or an issue is a VALUE. Core's corpus
  pins codes and fields; the details are creator sentences, and a hand case pins
  them as core words them.
- **What a request, a result or the events hold goes to core as sent**: a wrong
  shape is core's `invalid-request`, `result-invalid` or `progress-invalid`, never a
  row error. The rows' own checks (`[invalid-input]`) are on the plan context
  (`files` an object, `predicateSchemaHash` a string; `lock` any JSON, `null`
  included, because core parses it; an absent or `null` context is core's `{}`, so
  the plan notes `lock-unverified` and `inputs-unverified`), the strings the scan and
  path rows take, and the parts of a parsed result or event the line rows read.
- **The lines and the size**: `build.resultLine { result, hideDetails? }` (core's
  `buildResultLine`; with `hideDetails` the engine's words are `hiddenDetail`),
  `build.progressLine { event }` ("Building… 41%", a half rounding up, or
  "Building… 3 of 7") and `build.size { bytes }` ("999 kB", "1 MB").
- **The credential scan**: `build.isSecretKey`, `build.looksLikeSecret` and
  `build.findSecrets` (dotted fields, code-unit sorted, a key that is itself a
  credential named `<credential>`, `secretKeyStandIn`). **What "lower-cased" means
  for a credential key** (PL.native-headless-fold-rules): core's own code, the key
  through JavaScript's `toLowerCase` as the rows run it in QuickJS, `_` and `-`
  dropped, then a match on one of core's endings. That is full Unicode lower case,
  not a case fold: the Kelvin sign (U+212A) lower-cases to `k`, so `TOKEN` spelt with
  it is a credential key (and `ACCESS_KEY` with it); the long s (U+017F) is already
  lower case and stays `ſ`, so `PAſSWORD` and `ſECRET` are not (a case fold would
  make them `s`); dotted capital `İ` (U+0130) lower-cases to `i` + U+0307, so
  `APİKEY` and `SESSİONİD` are not; dotless `ı` (U+0131) stays `ı`, so `APıKEY` is
  not. No letter Unicode 17.0 added lower-cases into ASCII, so these answers are the
  same under QuickJS's 16.0 tables and V8's 17.0 (a key holding U+A7CE or U+16EA0
  before `TOKEN` is a credential key on both; after it, on neither). Core's rule text
  says only "lower-cased" and its corpus holds no such key, so this is the rows'
  current behaviour stated as the contract (U101(4)); whether core means a case fold
  is core's to answer (U49(3)), unanswered. Hand cases in
  `tests/cases/bridge-build.json` pin each key, and `build.findSecrets` over them, on
  both legs.
  Unreal's engine-side `RedactCredentialAssignment` (a build log's `NAME=value`
  lines) gives way to `build.redactLogLine` / `build.redactLog` (below), core's whole
  log rule, of which the assignment is one step.
- **The path rules**: `build.pathProblem`, the two case folds `build.foldMacos`
  (NFD, each code point's full lower, upper, lower case, then NFC) and
  `build.foldWindows` (the same without normalising), `build.insideDir` (as spelt:
  how a result's paths are held to `outDir`) and `build.insideDirFolded` (under
  either fold: the plan's `out-dir-holds-inputs` and `out-dir-reserved`), with
  `build.compareCodeUnits`, `build.resolvePlatform` and `build.isPrimaryArtefact`.
  The folds run in QuickJS with QuickJS's Unicode tables; `corebridge_cases_parity`
  holds them to V8's on the hand cases' fold vectors, and the corpus's fold cases run
  through `build.plan` in QuickJS. QuickJS 2025-04-26's tables are Unicode 16.0's:
  measured over every code point against Node 26 (Unicode 17.0), both folds differ on
  28 code points, all case pairs Unicode 17.0 added (U+A7CE, U+A7D2, U+A7D4,
  U+16EA0–U+16EB8), and the macOS fold also on strings holding marks 17.0 added (their
  combining classes). **The 9 fold differences** (PL.native-headless-fold-rules):
  against Unreal's `fold-vectors.json` (1,593 strings as V8 folded them, Unicode
  17.0), the rows answer differently on 6 strings, 9 folds: the macOS fold of all 6
  (#29, #72 and #79 hold marks 17.0 added, U+1ACF–U+1AEB, U+10EFA–U+10EFB and
  U+1E6E3–U+1E6F5, which 17.0's combining classes order under NFC and which 16.0's
  tables call unassigned, class 0; #55 holds the case pairs U+A7CE, U+A7D2 and
  U+A7D4; #76 and #77 hold Beria Erfe, U+16EA0–U+16EB8) and the Windows fold of 3
  (#55, #76, #77, the case pairs; the Windows fold does not normalise, so the marks
  agree). Core names no Unicode version and no ruling pins one, so **the rows'
  current answers are the contract** (U101(4)): a fold is what this library's QuickJS
  tables say, and a letter or mark newer than Unicode 16.0 is left as it is.
  Whether core pins a Unicode version (and native then updates QuickJS's tables, or
  an engine's own suite skips code points newer than the library's) is core's
  question under U49(3), unanswered. `tests/cases/bridge-build.json` states each of
  the 9 as a **library-version answer** (`tests/README.md`): the row's answer in
  `expect`, V8's in `libraryVersion.v8`; `corebridge_cases_parity` holds every other
  step to V8 byte for byte and fails if a declared one starts agreeing.
- **`build.contract`** answers the tables `conformance/build/headless.json`'s
  `contract` states, less the corpus's own `secretFixtures` and `rules` and
  `schemas.jsonSchemas` (core's file names).

Core's corpus `conformance/build/headless.json` (233 cases at 6cd4b4e) is copied
byte for byte as its own set (`BUILD_CORPUS_FROM`) to
`vendor/core/conformance/headless-build/headless.json`, one folder over from core's
(`build/` is a folder name `.gitignore` and the `build-output-tree` scan rule read as
build output; the bytes are core's, and `--check --core` compares them with core's
`conformance/build/headless.json`), and driven by `tests/build_corpus.cpp` (ctest `build_corpus`): every
`<<secret:NAME>>` marker expanded from the file's own `secretFixtures` (core's
`expandSecretFixtures`), every case through `build.plan`, `.checkResult`,
`.checkProgress` or `.size` and cut to core's runner's shape; `build.contract` held to
the file's contract; no credential repeated in a detail or a line; and every out-dir
refusal a plan case expects asked of the fold rows (which fold catches it: the corpus
has two cases only the macOS fold catches and one only the Windows fold catches), and
every accepted plan's inputs clear of its build folder under them.
`build_corpus_negative` perturbs every case's expectation and, on purpose, a
credential not caught, a credential shown (as an expectation, and planted in an
answer the leak check must catch), a path escaping the build folder (by fold), an
artefact outside it and a path outside the project; all must be refused.

#### What a build log redacts: `build.redactLogLine` and `build.redactLog` (PL.native-build-redact-rows)

Core states what an engine's headless build writes to its log with the credentials
and local paths gone (PL.core-build-log-redaction, `src/build/build-log-redaction.ts`,
`docs/headless-build.md` § "What a build log redacts"; U115(11), U49(3): core is the
source). The two rows run core's own functions, nothing re-stated (U120(13): the
assignment forms are core's, not widened here):

- **`build.redactLogLine { line, context?, state? }`** is `redactBuildLogLine`: one
  line, in core's step order — a private-key header line withheld whole; a
  credential-key assignment (`NAME=value`, `export NAME="value"`) keeping `NAME=`; every
  credential span in the line, to the end of its word; then local paths — the project
  folder (project-relative, or `<project>` alone), the home folder the context names,
  the usual home forms (a root `Users` or `home` folder then a name, or a drive's
  `Users` folder then a name; not the shared folders) as `<home>`, and the user name as a whole path segment as `<user>`.
  Two of those orders change answers, and core's corpus pins both: **credentials before
  paths** (a database URL carrying a home path goes whole) and **the home forms before
  the user segment** (the user's own home is `<home>`, never a home folder holding `<user>`).
  `context { projectDir?, homeDir?, userName? }` is what the runner knows of the
  machine (absent or `null`, and each part absent or `null`: unused). `state {
  inPrivateKey }` is the private-key state a runner STREAMING its tools' output
  carries: sent, the answer is `{ line, state }`, and the answer's `state` goes with
  the next line, so a block is withheld header to footer; not sent, only a header line
  is withheld (core's `redactBuildLogLine` without a state).
- **`build.redactLog { log, context? }`** is `redactBuildLog`: a whole log (an array of
  lines), one state carried through it, as many lines out as in.
- **The rows' checks** (`[invalid-input]`) are on what core reads unchecked: the line
  and each line of the log are strings; the context an object whose three parts are
  strings (or absent or `null`); the state an object with a boolean `inPrivateKey`.

Core's corpus `conformance/build/log-redaction.json` (90 cases at 45409ed: 86
`redactLine`, 4 `redactLog`) is copied byte for byte beside the headless corpus
(`BUILD_CORPUS_FROM`, `vendor/core/conformance/headless-build/log-redaction.json`;
`--check --core` compares it with core's) and driven by
`tests/build_log_redaction_corpus.cpp` (ctest `build_log_redaction_corpus`): every
`<<secret:NAME>>` marker in the input expanded from the file's `secretFixtures`, then
every `<<local:NAME>>` marker, in the input and the expectation, from its
`localFixtures` (core's `expandSecretFixtures` and `expandLocalFixtures`); every case
through the two rows (`redactLog`'s `lines` as the row's `log`); every log case driven
AGAIN line by line through `build.redactLogLine` with the state carried, which must
answer the same lines; `secretKeyStandIn` held to `build.contract`'s and each other
stand-in (`<home>`, `<user>`, `<project>`) pinned by at least one expected line; and
every line answered asked of `build.looksLikeSecret` (core: no line that comes out
holds a credential by its shapes). `build_log_redaction_corpus_negative` perturbs every
expectation and, on purpose, a credential shown, a home path shown and a private-key
line let through (against the log row and the carried leg); all must be refused.
`build_log_redaction_corpus_order` (Node, `tests/build_log_redaction_order.mjs`) finds both
pinned orders in the vendored bundle as core states them, replays the 90 cases through
the rows of that bundle, then swaps each order in a copy of the bundle and requires the
corpus to refuse it (at 45409ed: 1 case refuses paths-before-credentials, 2 refuse the
user segment before the home forms). Hand cases (`tests/cases/bridge-build-redact.json`,
generated from core by `tools/hand-cases/build-redact.mjs`) pin the carried state step
by step, a `null` context and `null` parts, both orders on lines of their own, and the
rows' boundary.

### The progression and skill rows: XP, modules, the save block, skill trees (PL.native-progression-rows)

Core's P9i progression (P9i.core: `src/progression/gamification.ts`,
`feature-modules.ts` and `progression-save.ts`, `docs/progression-systems.md`) and
core's skill trees (`src/skills/`, with the decision layer
`game-engine/logic/SkillProgression`) are rows (U106(7)), so an engine binds them
instead of keeping a copy (Unreal's interim P9i copy, which its retirement rows
retire; `ENGINE_BINDINGS.md` maps it row by row).

- **`progression.<group>.<op>`, one core function each**, groups after core's corpus
  files: `progression.gamification.*` (levels, tiers, the XP table, achievements, the
  daily challenge and streaks, and the tracker), `progression.modules.*` (the module
  definitions and verdicts, resolution, proficiency, adaptive difficulty and the quest
  difficulty adjustment), `progression.skills.domain` (core's language and guild
  domain trees) and `progression.save.*` (the `progression` save block's builder,
  reader and writer). Every answer is `{ ok: true, value }`, and a refusal core
  returns is IN the value: a tracker step's `refusal` (`bad_date`, `unknown_award`,
  `unknown_event`, which an unknown step kind also answers), a module's `refused`,
  an unreadable block's `{ ok: false, keys }`. One row is a composite:
  `progression.modules.genre` answers the record core's `modules` corpus states for a
  genre (its bundle, declared and enabled modules, refusals, pause tabs and configs),
  each part a core function's answer.
- **The tracker is stateless here**: `progression.gamification.step { run, step,
  tuning?, config?, at? }` is core's `applyGamification`, which does not change its
  input; keep the `run` the answer carried and send it with the next step. `tuning` is
  the pack's parameters over core's `GAMIFICATION_TUNING`, read on every call.
- **`skill.<group>.<fn>` are the pure skill-tree functions** (`skill.ir.*`,
  `skill.advancement.*`, `skill.unlocks.*`, `skill.effects.*`, `skill.trees.*`): a
  resolution's refusal is a value, and a pure resolution never asks a KB.
- **`skill.create` opens core's `SkillProgression`**; each `skill.<method> { session,
  … }` row is one of its methods and answers `{ ok: true, value, events }`, `events`
  being what core raised on the session's bus during that call (a take's
  `skill_node_unlocked`, its effects as `effectTerm` text). **With `kb`** (a program,
  or a list of clauses, holding core's skill pack from `prolog.packs { areas:
  ['skill'] }` and the world's facts and rules), the session's KB is a native Prolog
  KB: `skill.unlock` and `skill.canUnlock` ask core's own `skill_goal_met/2` there for
  each authored goal, bound to the asking actor, permissibility is asked there, and
  the take's facts are written there. **With none**, core's rule stands: a node that
  asks anything stays locked until this world's rules open it (refusal `requires`),
  and nothing is forbidden. A program the KB refuses is `[invalid-input]`; the KB
  lives as long as the session and `session.dispose` destroys it.
- **`skill.kb.*` is the skill KB that sees the live facts** (core's
  PL.core-skill-kb-live-facts and PL.core-skill-kb-rule-head-facts, in at the 45409ed
  pin; bound by PL.native-bundle-core-r2). A fact the game asserts or retracts in play
  (`currentState.prologFacts`) reaches the requirement gate, in play and after a load.
  `skill.kb.liveFacts { prologFacts }` (core's `skillKbLiveFactsOf`) says which facts a
  skill KB holds, in clause order, and which it drops and why (`unreadable`,
  `skill_owned` — a roster predicate or a rule head of the skill pack — `authored`,
  `reserved`, `duplicate`); `skill.kb.compose { pack?, world?, facts? }` (core's
  `composeSkillKbProgram`) is the program a host that recomposes consults. A host that
  layers opens core's reference session, `skill.kb.open { program?, pack?, skills?,
  trees?, tuning? }` (a native KB of its own), then `skill.kb.load { currentState }`
  (recomposed from the save; a refused progression block is the value `{ ok: false,
  refusal }` and changes nothing), `.assert` / `.retract { fact }`, `.canUnlock` /
  `.unlock { actor, node }`, `.facts`, `.savedFacts` (what a save writes as
  `prologFacts`), `.program` and `.serialize` (the roster). Each answers `{ ok: true,
  value }`. The JS leg has no Prolog, so its hand case is C-only.

Evidence: `progression_corpus` (`tests/progression_corpus.cpp`) drives core's
`conformance/progression/{gamification,modules,skills,save}.json` (87 cases at
45409ed, the 14 `compose` and `kb` cases of skills.json among them, a `kb` case one
`skill.kb.open` session with one row per step; 73 at 6cd4b4e), `conformance/skills/{advancement,unlocks,effects,trees,effect-terms}.json`
(52) and the three `can_unlock/2` cases of `conformance/prolog/mechanic-skill.json`
through the rows, each copied byte for byte at the pin; a KB-backed unlock replays
each `can_unlock` case with the case's KB behind the session, and every node the KB
opens is asked again with no KB and must stay locked. Its refusal probes show that an
unknown op, step or area is refused (a failed case, never a skip), that
`progression.gamification.step` answers an unknown step kind with core's
`unknown_event`, and that an unknown row is the method table's error.
`progression_corpus_negative` perturbs every case's expectation. Hand cases:
`tests/cases/bridge-progression.json` (every row, the threaded tracker run, the
`[invalid-input]` errors, the no-KB session and, on the C leg, a KB-backed unlock),
every expectation computed by core's own functions at the pin.

### The village-state save rows: the checked write and read, ownership, the sky, the conversations (PL.native-village-save-rows)

Core's village-state save (`src/save-file-game-state.ts`, `docs/village-state-save.md`:
P1.core, and the conversations projection of PL.core-save-conversations-projection)
is rows (U118, U128), so an engine binds them instead of keeping a copy (Unreal's
interim `Portable/InsimulVillageSave` and the village-save and save-conversations
copies in `InsimulUIStateBinding` and `InsimulSocialBinding`, which its retirement
rows retire; `ENGINE_BINDINGS.md` maps them row by row). The mapping sits between a
game's save interchange (`GameSaveState`) and the ONE persisted format, core's
`SaveFile` (`currentState` and `conversations`); every rule is core's.

- **`save.village.write` and `save.village.read` are core's CHECKED entry points**
  (`writeVillageSave`, `readVillageSave`), answered in the corpus's shape: `{ ok: true,
  currentState, conversations }` (the two bodies a save PUT takes: put them over the
  save, `{ ...save, currentState, conversations }`) or `{ ok: true, gameState }`, and a
  refusal is a VALUE, `{ ok: false, refusal: { code, field, found?, expected?, keys?,
  message } }`, in core's order: the save's version, the game state's, unregistered
  extensions, each stored block, each written block, the conversation records. The
  codes are core's (`wrong_version`, `unregistered_extension`, `unreadable_<block>`,
  `unreadable_conversations`); `message` is core's sentence for a log, which the corpus
  does not pin. `save.village.check` is `checkVillageSave` alone.
- **Whose save it is.** `save.village.ownership` (`checkSaveOwnership`) answers
  `wrong_world` (field `worldId`) and then `wrong_runtime` (field `runtime`, C5-3),
  each with `found` and `expected`, or null; `save.village.readRuntime`
  (`readRuntimeSave`) is a game's Load: that check, then the checked read of the
  runtime's villagers. `runtime` null (or absent) is the legacy runtime, which owns only
  unstamped saves. The stamp readers are `save.village.runtimeOf`, `.positionFrameOf`,
  `.belongsTo` and `.runtimeLabel`; `save.village.agentCurie` is a board key.
- **The clock and the sky.** `save.village.timeStateOf` and `.totalHoursOf` are core's
  clock mapping (an hour that rounds to 24 carries into the next day).
  `save.village.weather.read` is `readWeatherBlock` (`{ ok, value }` or `{ ok: false,
  keys }`); `save.village.weather.saveState` and `.restore` run `weatherSaveState` and
  `restoreWeatherFromSave` over a `weather.create` session's director, so the sky a save
  carries goes into and out of core's own `WeatherDirector`.
- **The conversations.** `save.village.conversations.read` is `readConversationRecords`;
  `.rows { stored, records }` is `conversationRowsOf`, the records folded into one row
  per NPC (read with core's reader first, as the writer reads them; records it cannot
  read are `[invalid-input]` naming core's keys); `.records { rows }` is
  `conversationRecordsOf`, the rows split back; `.timestamp` and `.epochMs` are the wall
  clock's instant and the round trip back (null outside `CONVERSATION_MS_MIN`..`MAX`).
  The checked write and read fold and split them already; these rows are for a binding
  that shows or edits conversations between saves.
- **`save.village.contract`** states the constants a binding must not hard-code
  (versions, the board extension key, the player's local id, the slot names, the
  villager slots, the weather keys, the conversation keys and the ms range), keyed as
  the corpus's `contract` keys them. **`skill.kb.loadJson`** is core's `skillKbLoadJson`,
  what a load recomposes the skill KB from (the corpus's `skillKb` op).
- **Quest completion times are core's** (PL.core-lifecycle-completed-at-save-field, from the
  b67a459 pin): `write` puts `gameState.questTimes` (quest id to a whole number of ms, or null)
  in `currentState.quests.completedTimes`, and `read` answers `gameState.questTimes` when the
  save has a time. No row is new. `quest.lifecycle.*` has no row that restores a session from
  the saved facts and times (the corpus's `questLoad` op). Since the 6a2b0d1 pin
  (PL.core-lifecycle-words-used) a session's `objective_word_used` facts go through `write` and
  `read` exactly, as every other writer's facts do (two cases).
- **`[invalid-input]` only for what core dereferences unread**: the save document,
  the write's and read's options, a world id, a runtime (a string or null), the
  `totalHours` of `timeStateOf`, the restore's `gameState`. The game state, a stored
  block, a timestamp and a clock are handed over as they came, and core answers them.

Evidence: `village_save_corpus` (`tests/village_save_corpus.cpp`) drives core's
`conformance/saves/village-state.json` (444 cases at 6a2b0d1: write 192, read 140,
roundTrip 47, stamp 4, agentCurie 4, timeStateOf 10, totalHoursOf 5,
conversationTimestamp 8, conversationEpochMs 8, skillKb 10, and 16 of `questLoad`, which no
row answers; the runner names and counts them apart), copied byte for byte at
the pin, each op composed from the rows as core's reference runner
(`save-file-game-state-corpus.ts`) composes it, and holds `save.village.contract` to the
corpus's contract key for key. Its refusal probes show that another version, an
unregistered extension, another world and another runtime are core's values, that a
save that is not an object and unreadable records are `[invalid-input]`, that an
unknown op fails its case and that an unknown row is the method table's error.
`village_save_corpus_negative` perturbs every case's expectation. The same 426 bound cases
also run on both case legs (and `corebridge_cases_parity`) as
`vendor/core/cases/core-saves-village.json`, which `emit-bridge-cases.mjs` transcribes
and `core_vendor` holds to the vendored corpus case by case; its `unbound` names the other 11. Hand cases:
`tests/cases/bridge-village-save.json` (every row; malformed saves and game states,
foreign-world and foreign-runtime ownership through `ownership` and `readRuntime`, the
`[invalid-input]` boundary, the projection's round trip through the rows and through
the checked write and read, the conversation clock, the sky against a `weather.create`
session), every expectation computed by core's own functions at the pin.

### The runtime save and interior save rows: New Game, Load and Save, refused Loads, a save made inside (PL.native-runtime-save-rows)

Core's runtime save (`src/runtime-save.ts`, `docs/village-state-save.md` §16:
PL.core-load-refused-message, PL.core-load-refusal-codes; rulings U118(5), U124(1), U126(2)) and
its rules for a save written inside an interior (`src/props/interior-save.ts`,
`docs/props-and-interiors.md` §1b, `docs/village-state-save.md` §17:
PL.core-interior-save-state; U122(4), U126(3)) are rows (U131, U128), so an engine binds them
instead of keeping a copy (Unreal's interim `Portable/InsimulRuntimeSave`; `ENGINE_BINDINGS.md`
maps it). They sit beside the `save.village.*` rows, whose checked write and read they call.

- **The runtime save is a SESSION.** Core's `RuntimeSave` holds one save document between calls,
  so `save.runtime.create { fresh }` opens one over the document the host builds for a new game
  (`{ session, runtimeSave, fresh }`) and `save.runtime.apply { session, ops }` runs core's three
  operations in order: `new_game` (the runtime save becomes a copy of the fresh document, whatever
  was loaded or saved), `load { save, options: { worldId, runtime? } }` (core's `load`:
  `readRuntimeSave` refuses another world's save, `wrong_world`, then another runtime's,
  `wrong_runtime`, then whatever the checked read refuses; accepted, the document becomes the
  runtime save) and `save { gameState, options: { worldId, runtime, positionFrame, tick } }`
  (core's `save`: the checked writer lays its bodies over the runtime save). Each answer is
  `{ results, runtimeSave, fresh }`: one result per op, then core's `current()` and `isFresh()`.
  `session.dispose` closes it.
- **A refused Load changes nothing and shows core's words.** Its result is `{ ok: false, refusal,
  outcome, message }`: core's refusal whole (`code`, `field`, `found`/`expected` for the ownership
  codes, `keys` for an unreadable block, core's log sentence), the slot outcome `invalid_format`
  and `SLOT_MESSAGES.invalid_format`, for every code (U124(1), U126(2)). An engine shows that
  message and no words of its own. A refused Save is `{ ok: false, refusal }` and changes nothing.
  An accepted Load answers the game state, an accepted Save the runtime save as written.
- **`save.runtime.contract`** states `refusedLoadMessage`. The slot outcome of any code is
  `ui.loadRefusal`'s; core states no list of the codes as a value.
- **A save made inside an interior** (`save.interior.*`): `.read` is `readInteriorState` (the one
  shape `{ buildingId, buildingName, buildingType, layoutSeed }`, or null outside), `.layoutOf` is
  `interiorLayoutOf` (`stated` when `layoutSeed` is null, else `seeded`), `.layoutSeedOf` is
  `layoutSeedOf`, `.stated` is `statedInteriorState` (what a writer puts in for a player inside),
  `.framePoint` is `interiorFramePoint` (a host's point in its interior scene minus where it drew
  the frame's origin, Unreal's bay), `.extentOf` and `.isFramePoint` are `interiorExtentOf` and
  `isInteriorFramePoint`, and `.loadOf` is `interiorLoadOf`: where a load puts the player (inside
  at the saved interior-frame point, inside at the entrance when the point is not one of the
  frame's, outside at the door for a seeded interior or a building with none, nowhere stated for a
  building not in the world), with a `note` that is never a refusal (U126(3)). `.contract` states
  `positionToleranceM`, `defaultFloorHeightM` and `loadNotes`.
- **`[invalid-input]` only for what core dereferences unread**: the fresh and loaded save
  documents, the read and write options (as `save.village.*` checks them), the two points
  `framePoint` subtracts, the read interior state `layoutOf` reads, the building `stated` reads
  and the buildings `loadOf` searches. A game state, an interior state, a saved position or
  rotation and an interior's extent are handed over as they came, and core answers them.

Evidence: `runtime_save_corpus` and `interior_save_corpus` (one runner,
`tests/runtime_save_corpus.cpp`) drive core's `conformance/saves/runtime-save.json` (33 run cases
at 45409ed: 55 new_game, load and save steps) and `conformance/saves/interior-state.json` (29
cases: read 9, load 14, round_trip 6), copied byte for byte at the pin, each op composed from the
rows as core's reference runners (`runtime-save-corpus.ts`, `interior-save-corpus.ts`) compose
it. The runner holds each contract row to its file's contract and accounts for every other key
(the ops and steps exactly its own, the refusal outcome table and the interior file's refusal
codes through `ui.loadRefusal`, the rest named prose rules), refuses each of the interior file's
7 controls, and probes the refusals (another world's save a value that changes nothing,
`[invalid-input]`, an unknown op or row). The `_negative` ctests perturb every case. The same
cases run on both case legs as `vendor/core/cases/core-saves-{runtime,interior}.json`, which
`emit-bridge-cases.mjs` transcribes and `core_vendor` holds to the vendored corpora call for call
(its negative, `core_vendor_runtime_save_negative`, proves the guard fails). Hand cases:
`tests/cases/bridge-runtime-save.json` (each contract whole; a session answered whole, a refusal
with `found`, `expected` and core's message, several ops in one apply; the boundary; and the
interior exports the corpus reaches only through `interiorLoadOf`), **generated in this
repository** by `tools/gen-hand-cases.mjs` from `tools/hand-cases/runtime-save.mjs` over core at
the pin: every expectation is core's own answer, `--check` re-derives the file byte for byte, and
`core_vendor` refuses a generated file that names another core commit than the pin, so a re-pin
regenerates it on purpose.

### The language rows: the book, the save block, the prompt selector, hover, the chat, the bank and profile, adaptation, pronunciation, the words in the world, composition and listening, quest feedback and the quest types (PL.native-language-rows, slices 1 to 4)

Core's P9h language kernels (`src/language-learning/`, `docs/language-systems.md`) are
rows (U118, U128), so an engine binds them instead of keeping a copy (Unreal's interim
`Portable/InsimulLanguage*`, which `P9h.unreal.retire-language-copy` retires once the
row's last slice, slice 4, lands; `ENGINE_BINDINGS.md` maps them function by function). Core's
kernels are PURE: each takes a state and returns a new one, so each row takes the state
as JSON and answers core's result as JSON, and the host keeps the state between calls
(no session). Slice 1 binds five of core's thirteen corpus files, slice 2 three more
(the bank and learning profile, adaptation, pronunciation) and slice 3 three more
(collection, objects, writing) and slice 4, the last, two more (quest feedback, quest
types): twelve of the thirteen (`chat-strip.json`, the NPC reply's marker strip, is the
chat-cefr copy's and goes with `PL.native-chat-cefr-rows`; core's genre quest types,
`conformance/quest-types/`, go with `PL.native-genre-rows`).

- **The book** (`progress.ts`): `language.book.empty`, `.recordEncounter`, `.advance`,
  `.recordGrammar`, `.recordConversation`, `.setCefr` move a book; `.findWord`,
  `.wordView`, `.mastery`, `.isWeak`, `.weakPatterns`, `.fluencyGain`, `.summary` and
  `.encounterOfEvent` read one. A book is read with core's own reader of a stored book
  (`readLanguageBlock`, the reader the village save's checked write and read use for
  `extensions.languageLearning`), so a book the save would refuse is `[invalid-input]`
  naming core's keys (`book.words[0]`, `book.fluency`, ...), and a book with members
  missing reads with core's defaults. `language.facts.cefr` and `.weakDimensions` are
  `prolog/player-language-state.ts`, the player's band and weak dimensions from facts.
- **The save block** (`language-save.ts`): `language.save.block` is `languageSaveBlock`
  (the block a game hands the save from its kernels), `language.save.read` is
  `readLanguageBlock` (`{ ok, value }` or `{ ok: false, keys }`), and
  `language.save.blockOf` is `languageBlockOf`, the stored form, over the block read
  first with that reader, as the village save's writer reads `gameState.languageLearning`.
  The checked write and read (`save.village.*`) carry the block already; these rows are
  for a binding that builds or shows it between saves.
- **The prompt selector** (`prompt-selector.ts`): `language.prompts.onPick`,
  `.standing`, `.answer`, `.quizOnReach`, `.answerQuiz`, `.pickTargetIds` and `.initial`,
  over core's `PickWorld` (`{ identification, naming, targetLanguage, identifyTuning?,
  namingTuning? }`); a pick is examine's (`props.interactables.examinePick`) or a
  pointer's. The registers it reads are core's `world-words.ts`:
  `language.identification.initial`/`.registerTargets`, `language.naming.initial`/
  `.registerNameable`/`.nameableObjects`, `language.collection.initial`/`.registerTags`
  (the rest of `world-words` is slice 3's, below). A tuning given is checked to hold every
  key of core's default with the same JSON type; `language.contract` states the defaults.
- **Hover and the word key** (the hover half of `reading-writing.ts`; `word-key.ts`):
  `language.hover.initial`, `.tokenize`, `.addHints`, `.seeWord`, `.setMastery`,
  `.isLikelyTarget`, `.lookup`, `.resolve`, `.display`; `language.word.key` and
  `.stripEdges` are the one key hover and the chat share.
- **The chat metrics** (`chat-metrics.ts`): `language.chat.start`, `.line`, `.hear`,
  `.end`, `.finish`, `.lineTokens`, `.lineWords`, `.questUsages`, `.targetPercent`,
  `.checkErrors`; a line's metrics feed core's difficulty monitor,
  `language.difficulty.initial` and `.recordTurn` (`adaptation.ts`; the rest of
  adaptation is slice 2's, below).
- **The bank and the learning profile** (slice 2, `bank-profile.ts`):
  `language.bank.categories`, `.cards` (core's `BankQuery`, each member absent or null
  read as core's `??` default; a sort outside `vocabularySorts` is `[invalid-input]`
  before core would throw, and a `limit` must be a number, since core slices by it),
  `.revealsMeaning`, `.grammarTab`, `.analyzeWeaknesses`, `.strongPatterns` and the
  arithmetic rows `.halfUpPercent`, `.rateOf`, `.weaknessPriority`; `language.profile.history`
  is `learningHistory` (which of a host's quest records a profile holds: finished ones
  only) and `language.profile.build` is `learningProfile` over those rows and the
  assessments. The weakness tables, labels, tones, quest categories and skill dimensions
  are `language.contract`'s.
- **Adaptation** (slice 2, the rest of `adaptation.ts`): `language.difficulty.signals`
  and `.score` (the struggle the monitor reads), `language.npc.hash`, `.mode`,
  `.modeDirective`, `.scaffoldingDirective`, `.frequencyDirective` and `.adaptation`
  (what an NPC's chat request carries), `language.hints.behavior` and `.showsVocabHint`,
  `language.word.isMastered` (core's `language/mastery`, which `adaptation.ts`
  re-exports), `language.quests.filterByCefr` and `language.cefr.advancement`. A
  default argument (`native = 'English'`, `scaffolding = 'none'`, a word's difficulty)
  is core's when the member is absent or null.
- **Pronunciation** (slice 2, `pronunciation.ts`): `language.pronunciation.normalize`,
  `.wordSimilarity`, `.score`, `.grade`, `.wordFeedback`, `.xp`, `.hintPenalty` and
  `.listenAndRepeat` (core reads a phrase's `targetPhrase` only), and `.encode`, core's
  `language/phonetic-similarity.ts` `phoneticEncode`, the code the similarity blends.
  The STT transcript and the TTS voice stay the host's.
- **Words in the world** (slice 3, the rest of `world-words.ts`): knowledge collection,
  `language.collection.seed`, `.inReach` (a point `{ x, y, z }`), `.quiz` (the seeded
  quiz; `.quizDraw` is the draw it shuffles by) and `.answer`; object identification,
  `language.identification.prompt`, `.answer`, `.quest` and `.removeQuest`, graded by
  `.normalize`, `.editDistance` (over code points) and `.distanceScore`; point and name,
  `language.naming.point` and `.submit`; examine and read sign,
  `language.objects.examine` (`options` `{ languageWorld, targetLanguage, fluency,
  range? }`), with `.nearest`, `.isSignRole` and `.fluencyTier`, the parts it reads. A
  tuning absent or null is core's default. Every target's progress is held to core's
  `IdentificationProgress` (`attempts` and `bestScore` numbers, `identified` a boolean),
  a translation to its string `targetWord` and optional string `pronunciation` and
  `category`, and a sign's optional `category` to a string (a null is `[invalid-input]`,
  slice 4 round 2 carrying slice 3's verdict m1).
- **Composition and listening** (slice 3, the rest of `reading-writing.ts`):
  `language.writing.countWords`, `.view` and `.submit` (a config's `minWords` and
  `objectiveType` absent or null are core's defaults); `language.listening.register`,
  `.prompt`, `.chat` and `.grade` over core's `ListeningState` (a list the host starts as
  `[]`), with `.fallbackGrade`, the local grade a `grade` with `score: null` gives. A
  grade's `score` is core's `number | null` and must be stated. `stripPunctuation` and
  `hoverKey` are core's `stripWordEdges` and `wordKey` under other names:
  `language.word.stripEdges` and `language.word.key` answer them.
- **Quest feedback** (slice 4, `quest-feedback.ts`; the quest lifecycle governs, U118(10)):
  `language.questFeedback.initial` (the strip's state from a quest's objectives, read as
  the lifecycle reads them; `meanings` absent or null: none; core is handed a
  prototype-free copy, so a word such as `constructor` takes the host's meaning or none
  like any other), `.useVocabulary`,
  `.grammar`, `.correctUsage`, `.pronunciation` and `.hints` move it;
  `.syncLifecycle` takes the lifecycle's records of the same quest again (by index);
  `.lockedVocabulary`, `.lockedPronunciation`, `.lockedGrammar`, `.done`,
  `.grammarObjectiveComplete` (the analyser's check; `accuracy` and `correct` absent or
  null: core's 60 and 3) and `.targets` (`questLanguageTargets`) read. Core states no
  refusal here. Every member of an objective and of the state is held to core's declared
  type (slice 3's verdict m1): a null is `[invalid-input]` where core declares an optional
  string, number, list or boolean, and taken where core declares `| null`; an objective's
  `index` must name one of the state's `objectiveLocks`.
- **The quest types** (slice 4, `quest-types/index.ts` with `language-learning.ts`,
  `business-scavenger-hunt.ts`, `customer-service.ts`, and `language/quest-templates.ts`):
  `language.questTypes.forWorld` (every quest type a world gets, as ids), `.primary`,
  `.definition` (as data: JSON drops the tracking and completion functions and the
  generation prompt; null when unknown), `.has`, `.all`, `.mixing`, `.merge` (over
  definitions as data), `.objectiveComplete` (a registered objective type's
  `completionCheck`; an unknown quest type or objective is `[invalid-input]`, where core's
  runner throws, and so is a member core's `ObjectiveProgress` declares that is not its
  declared number or `{ x, y, z }`), and `.templates`, `.templatesByDifficulty`, `.templatesByCategory`. The
  objective and reward type maps are `language.contract`'s. The genre quest types
  (`quest-types/genre-quests.ts`) are bundled through `index.ts` and bound by no row here.
- **Refusals are values** in core's shape: `empty_word`, `unknown_encounter`
  (the book handed back unchanged), `no_target_language`, `empty_line`, `no_turns`,
  `nothing_in_reach`, `no_prompt`, `no_quiz`; slice 3: `unknown_object`, `already_named`,
  `no_attempts_left`, `empty`, `too_short`. Core states them as codes with no message,
  so none is added. **`[invalid-input]` only for what core dereferences unread**: a book
  core's reader cannot read, a state, list or string a kernel indexes, an enumeration
  core's types declare (a CEFR band, a grammar status, a word difficulty, a tuning's
  kind; slice 2: a vocabulary sort, a card interaction, a translation display mode, a
  scaffolding level, an NPC language mode, a word match; slice 3: a composition's
  objective type; slice 4: a grammar feedback status, a feedback item type, a reward
  type), each checked as core's
  declared TypeScript type reads it (slice 1's line). **`language.contract`** states the
  constants a binding must not hard-code, every one imported from core.

Evidence: `language_corpus` (`tests/language_corpus.cpp`) drives core's
`conformance/language/{progress,save,prompts,hover,chat,bank,adaptation,pronunciation,collection,objects,writing,quest-feedback,quest-types}.json`
(186 cases at 45409ed: 14, 12, 10, 20 and 20; slice 2's 24, 16 and 15; slice 3's 3, 18 and 5; slice 4's 22 and 7), copied byte for byte at the pin, each op composed from the
rows as core's reference runner (`systems-corpus.ts`, `runLanguageSystemsOp`) composes
core's kernels, and needs each file's declared `ops` and `steps` to be exactly the ones
it drives (0 undriven, every step driven). Its 27 refusal probes show that core's thirteen
refusals and an unknown quest type's null definition are values, that an unreadable book, a
vocabulary sort and a band outside core's types, a listening grade with no score, an
objective type a quest type does not define, a grammar status outside core's three, an
objective's null description and an objective index naming no lock are `[invalid-input]`
naming the member, that an unknown op or step fails its case
and that an unknown row is the method table's error.
`language_corpus_negative` perturbs every case's expectation. The same 186 cases also run
on both case legs (and `corebridge_cases_parity`) as
`vendor/core/cases/core-language-<file>.json`, which
`emit-bridge-cases.mjs` transcribes and `core_vendor` holds to the vendored corpora case by
case (by name, by the calls core's runner makes for it, row for row and count for count,
and with every answer of a run's steps stated in some expectation; for slice 2's to 4's
files every member of every answer, except the input echoes the runner makes, which the
emitter checks, and a register's ids, a listening quest's projection, a quest feedback run's
recent ids, a quest type's categories and objectives and a template's objectives and
parameters, stated in their own shape, each still required in that shape, and a quest
feedback step's members assembled from several rows, each member required);
`core_vendor_language_negative` proves the guard names twenty perturbations of those files.
Hand cases: `tests/cases/bridge-language.json` (every row; malformed books and the
`[invalid-input]` boundary of every state; core's refusals as values; a game's own
tunings; slice 4: every quest feedback row on its own with its defaults, every setting a
world's quest type is read from, the definitions and templates whole, every objective
type's completion check, a quest word naming an `Object.prototype` member), every expectation computed by core's own functions at the pin.

### The genre systems rows: the puzzle (PL.native-genre-rows, slice 1)

Core's P9j genre systems (`docs/genre-systems.md`) are rows (U115, U128), so an engine binds
them instead of keeping a copy (Unreal's interim `Portable/InsimulPuzzle.{h,cpp}`, which
`P9j.unreal.retire-puzzle-copy` retires). Slice 1 binds the puzzle (catalog
`puzzle-rule-module`); slice 2 binds the platformer (below), and the strategy game and the
genre pieces are later slices of the row.

- **The definition** (`puzzle/puzzle.ts`, pure): `puzzle.forWorld` (the world's authored
  section when it has riddles, else one generated from the world; the row's `puzzle`, or null
  for none, stands over the world's own section when given; `maxAttempts` is the pack tunable,
  a number or null for never spent, absent for core's default), `puzzle.generate`,
  `puzzle.issues` and `puzzle.fromIR` (an authored section; one with issues is core's error),
  `puzzle.facts` (the pack's authored facts), `puzzle.worldFacts` (the world facts its riddles
  are answered from, for a KB that did not consult the whole world), `puzzle.answerKey` and
  `puzzle.choices` (what a host offers; the verdict stays the KB's). `puzzle.contract` states
  core's constants.
- **The director** (`game-engine/logic/PuzzleDirector.ts`): `puzzle.director.create` opens a
  session holding a KB of its own, built as core's runner builds it — `GamePrologEngine` with
  genre `puzzle`, whose module activation consults the puzzle pack and declares its runtime
  predicates — on this library's native Trealla seam; `kb` (a host program, for instance the
  world's whole knowledge base) is consulted after the packs, and `worldFacts` and the
  definition are published. Each further row is one method: `.findClue`, `.answer`,
  `.unlock` (the host's `open_container` order is IN the outcome), `.take`, `.view`,
  `.progress`, `.isComplete`, `.serialize` and `.restore`; `puzzle.director.stateFacts` is the
  static. Every verdict is the KB's; a refusal (`unknown_riddle`, `clue_missing`, `spent`,
  `locked`, …) is a VALUE in the outcome. `session.dispose` destroys the KB.
- **The save block** (`puzzle/puzzle-save.ts`): `puzzle.save.read` (core's reader, its
  refusal `{ ok: false, keys }` a value), `puzzle.save.block` and `puzzle.save.blockOf`. A load
  builds the definition again from the same world and restores the READ value into a fresh
  director.
- **The world input** (`genre.world.of`, core's `worldOf`): the corpora's `world` — a committed
  slice by name, a slice with KB predicates (`dropFacts`) or entity lists (`dropEntities`)
  dropped or its player replaced, or an inline world. `slices` are the committed slices by name
  (a name must be an own key of it); an unknown entity list is core's error. Bundling it brings
  core's genre systems runner module and, with it, the platformer and strategy modules and
  directors the later slices bind (the bundle grows 2,481,156 → 2,553,569 bytes).
- **The boundary.** Every argument is held to the type core declares for it, member for member
  (`GenreWorldSource`, `PuzzleIR`, `PuzzleDefinition`, `PuzzleRiddle`, `PuzzleDirectorState`):
  a declared member must be present and of its type, an optional one may be absent, and a null
  is refused unless core declares `| null`; members core does not declare pass through. Every
  member is looked up as an own key. Anything else is `[invalid-input]`.

Gates: `genre_systems_corpus` (+ `_negative`) drives every case of core's
`conformance/puzzle/{definition,run,save}.json` (17 + 6 + 11) through the rows, each op as
core's runner (`genre-systems/systems-corpus.ts`, `runGenreSystemsOp`) composes it, with the
committed world slice `conformance/genre-mechanics/thistlecombe.world-slice.json`; all four
files are copied byte for byte at the pin. `emit-bridge-cases.mjs` transcribes the three corpora
into `cases/core-genre-puzzle-{definition,run,save}.json` (a world through `genre.world.of`
over the vendored slice, named by `$file`; a case that reaches the KB is C-only), which
`core_vendor` holds to the corpora (by name, by the calls core's runner makes in order, C-only
exactly where a case reaches the KB, and with every answer stated) and
`core_vendor_genre_negative` proves names nine perturbations of. Hand cases:
`tests/cases/bridge-puzzle.json` (the contract, generate, a world's own section, issues, ids
naming `Object.prototype` members, stateFacts and the save block's defaults, `worldOf`'s forms,
the `[invalid-input]` boundary of every argument, and a director over its own KB with a host
program), every expectation computed by core's own functions at the pin.

### The genre systems rows: the platformer (PL.native-genre-rows, slice 2)

Slice 2 binds core's platformer (catalog `genre-platformer`) the way slice 1 binds the
puzzle, so Unreal's interim `Portable/InsimulPlatformer.{h,cpp}` can go
(`P9j.unreal.retire-platformer-copy`).

- **The course** (`platformer/course.ts`, pure): `platformer.forWorld` (the world's authored
  levels when its `platformer` section has them, else a course generated over its streets,
  homes and workplaces; the row's `platformer` and `traversal`, each a section or null for
  none, stand over the world's own when given; `levelCount` is the pack tunable, which an
  authored level count beats), `platformer.generate` (`generateCourse`, the world's own
  section unread), `platformer.fromIR` (authored levels over the traversal section's links,
  or over the world's streets when it has none), `platformer.courseGraph`,
  `platformer.junctionAtom` and `platformer.junctionLabel` (the player-facing name a host shows
  as it is, never the node id), `platformer.route` (the cheapest route; `modes` and `tuning`
  absent or null are core's defaults, as a function default is), `platformer.levelFacts` (the
  pack's authored facts) and `platformer.stars`. `platformer.contract` states core's constants.
  `levelCount` and `runnerModes` are members of core's `CourseOptions`, not `| null`: a null
  is refused.
- **The director** (`game-engine/logic/PlatformerDirector.ts`): `platformer.director.create`
  opens a session holding a KB of its own, built as core's runner builds it — `GamePrologEngine`
  with genre `platformer`, whose module activation consults the platformer and traversal packs
  — on the native Trealla seam, then `kb` (a host program) and the director, whose `publish()`
  writes the link graph and the levels. Movement is core's `TraversalPlanner` inside the
  director. Its hosts are callbacks core calls mid-decision, which cannot cross this ABI, so
  the host states their answers as data, exactly as `traversal.session.create` does: `probe
  { <link id>: passable }` (a link not listed is unanswered, so passable) and `locomotion
  { stuck? }` (an order to a destination in `stuck` leaves the runner where it says); a host
  restates them with `platformer.director.host` (before a step, say, once its geometry
  changed). Each further row is one method: `.isUnlocked`, `.enter`, `.step` (`{ outcome,
  probed, orders }`: core's `StepOutcome` whole, its `movement` the full `TraversalReport`, and
  what the hosts were asked during the step), `.respawn`, `.hint`, `.progress`, `.locationOf`
  (`director.traversal.locationOf`), `.serialize` and `.restore`. Every verdict is the KB's; a
  refusal (`unknown_level`, `locked`, `not_running`, `movement`, `schema`) is a VALUE.
  `session.dispose` destroys the KB.
- **The save block** (`platformer/platformer-save.ts`): `platformer.save.read`,
  `platformer.save.block` and `platformer.save.blockOf`, as the puzzle's. A load builds the
  course again from the same world and restores the READ value into a fresh director.
- **The bundle** grows 2,553,569 → 2,597,665 bytes: the platformer modules were already in its
  module list (through `worldOf`'s runner module), but esbuild left their code out while no row
  reached it; it comes in now (about 21 KB) with the rows (about 23 KB).
- **The boundary.** As slice 1's, member for member: `Course` (with `CoursePlace`,
  `CourseLevel`, `TraversalLink`, `TraversalTuning`), `PlatformerIR`, `TraversalIR` (its links
  and numbers; `vehicles` and `fastTravel` objects when present), `PlatformerDirectorState`,
  `JunctionLabelSettlement`. Anything else is `[invalid-input]`.

Gates: `genre_systems_corpus` (+ `_negative`) also drives every case of core's
`conformance/platformer/{course,run,save}.json` (17 + 6 + 9), copied byte for byte at the pin,
each op as core's runner composes it (a run's host probe answers every `impassable` link id
false and leaves every other link unanswered, as core's runner's probe answers; a step's
movement is reduced to core's `movementView`). `emit-bridge-cases.mjs` transcribes them into
`cases/core-genre-platformer-{course,run,save}.json`, where a `step`'s outcome is stated
exactly but for its `movement`, held as a subset (performed, refusal, cost, location, the
affordance's mode and id); `core_vendor` reads core's view back out of each such expectation
and requires it to be the corpus's answer, holds the stars in place, and
`core_vendor_genre_negative` names seventeen perturbations. Hand cases:
`tests/cases/bridge-platformer.json` (the contract, junction atoms and labels, the graph,
generate and fromIR alone, the row's sections over the world's own, routes with modes and
tuning, the stars at their edges, the save block's defaults and refusals, ids naming
`Object.prototype` members, the `[invalid-input]` boundary of every argument, and directors
over their own KB with and without the hosts), every expectation computed by core's own
functions at the pin.

### The genre systems rows: the strategy game (PL.native-genre-rows, slice 3)

Slice 3 binds core's strategy game (catalog `genre-strategy`) the way slices 1 and 2 bind the
puzzle and the platformer, so Unreal's interim `Portable/InsimulStrategy.{h,cpp}` can go
(`P9j.unreal.retire-strategy-copy`).

- **The campaign** (`strategy/strategy.ts`, pure): `strategy.forWorld` (`campaignForWorld`:
  the world as a board, its businesses the holdings, their keepers the factions, its
  settlements the territory; the row's `strategy`, a section or null for none, stands over the
  world's own when given; `tuning` is the pack's tunables, absent or null core's defaults, as a
  function default is, and an authored table beats them whole), `strategy.facts` (the
  campaign as the pack's authored facts), `strategy.worldFacts` (the world facts a campaign is
  decided over, for a KB that did not consult the world), `strategy.adjacency`
  (`settlementAdjacency`), `strategy.books` (`turnBooks`, `strategy_net/3` in TypeScript),
  `strategy.claimCost` and `strategy.controlled` (`controlledSettlements`).
  `strategy.contract` states core's constants and default tables.
- **The director** (`game-engine/logic/StrategyDirector.ts`): `strategy.director.create`
  opens a session holding a KB of its own, built as core's runner builds it — `GamePrologEngine`
  with genre `strategy`, whose module activation consults the strategy pack — on the native
  Trealla seam, then `kb` (a host program: the game's facts and rules, which every verdict
  reads) and the director. Nothing is published until `.start` (the campaign and
  `worldFacts`, every keeper on their holding, the player's purse, turn 0) or `.restore` (the
  same, then the state). Core's `IAgentActionHost` is only TOLD (`perform` returns nothing),
  so no host crosses the ABI: `.endTurn` answers core's whole `TurnReport`, whose `orders`
  are the `work` orders the host performs. Each further row is one method: `.claim`,
  `.assign`, `.release`, `.holderOf` (null: nobody), `.stockpile`, `.controls`, `.victory`,
  `.progress`, `.turn` and `.serialize`. Every verdict is the KB's; a refusal
  (`unknown_faction`, `unknown_business`, `cannot_claim`, `cannot_assign`, `not_assigned`,
  `schema`) is a VALUE. `session.dispose` destroys the KB.
- **The save block** (`strategy/strategy-save.ts`): `strategy.save.read`,
  `strategy.save.block` and `strategy.save.blockOf`, as the puzzle's. A load builds the
  campaign again from the same world and restores the READ value into a fresh director.
- **The bundle** grows 2,597,665 → 2,634,628 bytes (the strategy modules' code and the rows).
- **The boundary.** As slices 1 and 2, member for member: `Campaign` (with its
  `CampaignHolding`s and `ResourceAmounts` tables), `CampaignBoard`, `StrategyIR` (with its
  `StrategyAmountIR` rows), `Partial<StrategyTuning>`, `StrategyDirectorState` (its tuples by
  length and item). Anything else is `[invalid-input]`.

Gates: `genre_systems_corpus` (+ `_negative`) also drives every case of core's
`conformance/strategy/{campaign,run,save}.json` (13 + 5 + 9), copied byte for byte at the pin,
each op as core's runner composes it (a step's faction is the campaign's `playerFaction`
unless named). `emit-bridge-cases.mjs` transcribes them into
`cases/core-genre-strategy-{campaign,run,save}.json`, every answer stated exactly; `core_vendor`
holds each answer as its step row's whole expectation and a campaign's books, prices and
controlled settlements in place, and `core_vendor_genre_negative` names twenty-seven
perturbations. Hand cases: `tests/cases/bridge-strategy.json` (the contract, the campaign over
a world's own section and the row's over it, the tunables absent, null, partial and whole,
facts, world facts and neighbours alone, books, prices and control at their edges, the save
block's defaults, duplicates and refusals, ids naming `Object.prototype` members, the
`[invalid-input]` boundary of every declared member, directors over their own KB, a restore
mid-game, and a director's `kb` carrying the facts its verdicts read), every expectation
computed by core's own functions at the pin.

### The archetype key rows (PL.native-archetype-key-rows)

Core's archetype key grammar (`archetypes/taxonomy.ts`, unchanged from 45409ed to 6a2b0d1): the parser, the
matcher and the specificity score a binding layer ranks its rules by, so an engine's binding
table and atelier's kit route (Unreal's `Portable/InsimulGenrePieceRoute.cpp`, retired by
`P9j.unreal.retire-genre-piece-route-copy`) answer a key as core does instead of carrying a copy.
Stateless; no pin move.

- `archetypes.parseArchetypeKey` (`parseArchetypeKey`): `{ parsed }`, core's
  `ParsedArchetypeKey` (`raw`, `segments`, `isWildcard`, `root`; a trailing `.*` stripped and
  marked) or null (empty; a leading, trailing or doubled dot; a bare or inner `*`; a segment
  outside `[a-z][a-z0-9]*([-_][a-z0-9]+)*`). The root is not checked against the five roots.
- `archetypes.matchArchetypeKey` (`matchArchetypeKey`): `{ matches }`. A `.*` pattern matches its
  base and every descendant, a plain pattern itself and every strict descendant, compared
  segment by segment (`prop.plat` never matches `prop.platformer`); false when either side is
  malformed or the key is itself a pattern.
- `archetypes.archetypeSpecificity` (`archetypeSpecificity`): `{ specificity }`, -1 when the
  pattern does not match, else 2N for an exact match on N segments and 2N-1 for a wildcard or
  ancestor match. The least a match scores is 1 (`npc.*`); nothing scores 0.
- **The boundary.** Core declares every argument a `string`: an absent or non-string `key` or
  `pattern` is `[invalid-input]`; a malformed string is a value (null, false, -1).

Core has no conformance corpus for these three functions (only its unit tests), so the hand
cases `tests/cases/bridge-archetype-keys.json` (9 cases, 90 steps, both legs) are the replayable
data: every expectation computed by core's own functions at the pin. They cover every parse
branch, wildcard and plain patterns, a string prefix that is not a segment boundary, malformed
sides and a wildcard query, -1 against the per-segment scores, the six values Unreal's
`test_atelier_kinds_corpus` states, a binding layer's ranking, and the boundary.

### The genre systems rows: the genre pieces (PL.native-genre-rows, slice 4)

Slice 4, the row's last, binds what a recipe-plan genre places (core's P9j.core-asset-kinds and
P9j.core-build-plan, operator ruling U103), so Unreal's interim
`Portable/InsimulGenrePieces.{h,cpp}` can go (`P9j.unreal.retire-genre-pieces-copy`). Every row
is stateless; which genre places which module is core's module activation
(`resolveActiveModules`), so a row takes the genre id.

- **The kinds** (`archetypes/taxonomy.ts`): `genrePieces.contract` states core's tables (the
  piece modules, every kind with its key, variants and source, the definition each module's
  pieces come from, the placement rules, the anchor tables, the settle step and directions, the
  grounded modules and their margin); `genrePieces.kind` (`genrePieceKind`: `module` absent is
  any module, a `module` of null none, as core's `undefined` and `null` differ),
  `genrePieces.isVariant`, `genrePieces.archetype` and `genrePieces.artSlots` read them.
- **The pieces** (`genre-systems/genre-pieces.ts`): `genrePieces.modules`, `genrePieces.kinds`
  and `genrePieces.key` (the refusals `unknown-genre`, `unknown-kind`, `kind-not-placed`,
  `invalid-variant` are VALUES), `genrePieces.idSegment` and `genrePieces.id`,
  `genrePieces.course`, `.puzzle` and `.campaign` (one definition's pieces), and
  `genrePieces.for` (`genrePiecesFor`: a definition is given when its key is present;
  `definition-not-placed` and `missing-definition` are values).
- **The binding walk** (`editor/binding/archetypes.ts`): `genrePieces.deriveArchetype`, and
  `genrePieces.collect` / `genrePieces.stamp` — core's `collectPlaceableEntities` and
  `stampWorldArchetypes` over a world holding only `entities.genrePieces`, which is the genre
  piece leg Unreal's copy carries (the other entity kinds are the exporter's and the binding
  resolver's).
- **The build plan** (`genre-systems/build-plan.ts`): `genrePieces.anchors`,
  `genrePieces.place` (a piece left out is a value in `unplaced`), `genrePieces.plan`,
  `genrePieces.settleOffset`, `genrePieces.ground` (the plan standing on the ground it states,
  PL.core-recipe-plan-ground) and `genrePieces.write` (`writeGenreBuildPlan`: a grounded plan
  writes `entities.genreGround`, an ungrounded one removes it).
- **The level's villagers** (the same module; PL.native-bundle-core-r3, core's
  PL.core-recipe-level-villagers, U132(2) and U133(2)): `genrePieces.levelVillagers`
  (`genreLevelVillagers`: the villagers a grounded level brings in, by whole-millimetre
  standing spot over the grounds that count, edges included, the rest reported
  `invalid-villager`, `duplicate-id`, `invalid-position` or `off-ground`) and
  `genrePieces.levelConfine` (`genreLevelConfine`: where one goes next, or held where it
  stands). Every answer and refusal is core's value; the rows add no rule and no rounding.
- **`structuredClone`.** Core's writer copies each piece with it, which QuickJS (and a fresh
  Node `vm` context) does not have: `js/host-structured-clone.js` installs the structured clone
  algorithm over plain data, `Date`, `Map` and `Set`, only when the engine has none, beside
  `host-text-codec.js`.
- **The bundle** grows 2,634,628 → 2,686,625 bytes (core modules 247 → 253:
  `archetypes/taxonomy`, `genre-systems/genre-pieces` and `build-plan`,
  `editor/binding/archetypes` with `roles`, and `identity/entity-ids`).
- **The boundary.** As slices 1-3, member for member: `GenrePieceKind`, `Partial<GenrePieceIR>`
  (the binding walk's), `GenrePieceIR`, `GenreGroundIR`, `GenreBuildPlan |
  GenreGroundedBuildPlan` (with its `GenrePieceUnplaced` rows), `GenreBuildAnchors`,
  `GenreBuildWorld`, and the three definitions' `Pick`s of `Course`, `PuzzleDefinition` and
  `Campaign`. A genre, a kind, a variant and a module asked about are core's `unknown`, and so
  are `placeGenrePieces`' pieces, the two villager rows' `at`, `to` and every entry of their
  `ground` and `villagers` lists (the lists themselves must be lists, or absent or null): core
  answers every value. Where core's own corpora replay a
  value outside a declared type and pin core's answer to it, the corpus governs and the boundary
  is wider at exactly that member: a build world's settlement may omit `id`, a course place its
  `position`, a course level's `goalKind` may be any string, a walked piece's `module` any
  string, and `genrePieces.place`'s `anchors` may be absent, and so may any one of its tables
  (read as empty, as core reads it; core's junction-spacing and gap cases give only `places`, or
  `places` and `links`). Anything else is `[invalid-input]`.

Gates: `genre_systems_corpus` (+ `_negative`) also drives every case of core's
`conformance/genre-pieces/kinds.json` (79: key 39, kinds 20, pieces 16, collect 2, stamp 2) and
`build-plan.json` (94 at 6a2b0d1: anchors 6, place 17, plan 12, settle 12, ground 13, write 6,
villagers 14, confine 14; 84 at ea57ec4 and b67a459, 56 at 45409ed), copied byte
for byte at the pin, each op as core's runners compose it (a build-plan input's
`{"$fixture": name}` resolved as `resolveGenreBuildPlanFixtures` resolves it), and holds the
file's `placement`, `settle` and `ground` tables to `genrePieces.contract`.
`emit-bridge-cases.mjs` transcribes them into `cases/core-genre-genre-pieces-{kinds,build-plan}.json`
(a fixture named by `$file`, never copied), every answer stated exactly; `core_vendor` holds
every call in place, args and answer, and `core_vendor_genre_negative` names thirty-six
perturbations. Hand cases: `tests/cases/bridge-level-villagers.json` (the two villager rows,
generated by `tools/hand-cases/level-villagers.mjs`) and `tests/cases/bridge-genre-pieces.json` (the contract, the taxonomy
readers with a module named, null or absent, the derive alone, modules, kinds and keys at their
edges, ids with dots and percents, each definition's pieces alone, the walk over placed pieces
and an empty list, the anchors with a campaign and a null world, placement with null pieces
and anchors, the settle offset below 1 and between whole numbers, the writer's grounded and
ungrounded plans over a world with other sections and a stale ground, and the
`[invalid-input]` boundary of every declared member of every argument), every expectation
computed by core's own functions at the pin.

### The villager pass-by rows: the body guard, the step aside, the turn back and the replay (PL.native-pass-by-rows)

Core's villager pass-by rule (`src/pass-by/pass-by.ts`, `docs/villager-pass-by.md`:
PL.pass-by-core) and its frame-by-frame replay (`src/pass-by/pass-by-replay.ts`) are
rows (U128, U118), so an engine binds them instead of keeping a copy (Unreal's interim
`Portable/InsimulPassBy`, which `P4.unreal.retire-pass-by-copy` retires;
`ENGINE_BINDINGS.md` maps it function by function). Data in, decision out: metres and
seconds on core's ground plane `{x, z}`; no navmesh, no physics, no clock. Where a side
needs room the caller says so (`room`), as its navmesh would.

- **`passBy.keepClear`** is the body guard (`keepClearOfPlayer`): the velocity the
  villager would move at this frame in, the one it may move at out, `acted` when it had
  to change, and the side round the body written back. The caller keeps that side for
  the encounter and passes it back (`side`), and flips it after a stall
  (`stallMps`/`stallS` in the contract), as core's replay does.
  **`passBy.guardFloor`** is the radius, centre to centre, it never lets a villager
  inside (`passByGuardFloor`).
- **`passBy.planStepAside`** is when to step aside, which side, how far and for how long
  (`planStepAside`): core's whole decision, or a refusal as a VALUE (`not-walking`,
  `not-ahead`, `too-far`, `off-line`, `goal-before-player`, `no-room`) with what it saw.
  **`passBy.planRound`** is the turn back round the player (`planRoundPlayer`): three
  points, or null when the leg is clear. **`passBy.distanceToSegment`** is the measure
  both are judged by (`passByDistanceToSegment`).
- **`passBy.replay`** steps a whole encounter (`replayPassBy`) over a scene given as data
  (villagers walking straight between path points, a player on constant-velocity legs,
  axis-aligned walls standing in for a navmesh): an engine replays the same scene through
  its own binding and compares. It is deterministic.
- **`passBy.contract`** states every PASS_BY_* constant, keyed as core's corpus contract
  keys it (`gapM`, `waitS`, …), the name core exports each under (`names`), the measured
  abreast window and `sideFrames`: which way `+1` is in each engine's frame.
- **`[invalid-input]` follows core's declared types**: a point that is not `{ x, z }`
  numbers, a missing required member, a null where core declares an optional member, a
  string where a number or boolean is declared. Core reads every number itself (a radius
  that is not positive is the default body; a side that is not ±1 is none) and its corpus
  pins those readings. Two readings beyond the types: the floor and round rows read a
  null radius as absent, as core's runner does, and a replay villager with an empty
  `path` is refused, because core's replay walks to `path[0]` unread.

Evidence: `villagers_pass_by_corpus` (`tests/villagers_pass_by_corpus.cpp`) drives core's
`conformance/villagers/pass-by.json` (63 cases at 45409ed: floor 3, guard 15, plan 21,
round 6, replay 18), copied byte for byte at the pin, one row call per case in the file's
order as core's reference runner (`pass-by-corpus.ts`) makes one core call, compared by
the corpus's own rule (numbers within its `tolerance`, the rest exactly, key sets
included; it also counts the answers identical to the last bit), and holds
`passBy.contract` to the corpus's contract. Its refusal probes show that no room either
side is core's value and that the boundary refuses what core's types exclude.
`villagers_pass_by_corpus_negative` perturbs every case's expectation. The same 63 cases
also run on both case legs (and `corebridge_cases_parity`, byte for byte) as
`vendor/core/cases/core-villagers-pass-by.json`, which `emit-bridge-cases.mjs` transcribes
and `core_vendor` holds to the vendored corpus case by case (`core_vendor_pass_by_negative`:
ten perturbations named). Hand cases: `tests/cases/bridge-pass-by.json` (the contract
whole, null radii, the segment distance, the replay's `dt`, a villager's speed and radius,
the player's radius, no time, `straightBack` on the corpus's doorway and alcove scenes
beside the same scenes without it, where core's answers differ, and the `[invalid-input]`
boundary of every declared member), every expectation computed by core's own functions at
the pin.

### The dock-operations rows: what a dock may send for the four operations it calls (PL.native-dock-operations-rows)

Core's request builder for the four operations engine editor docks call
(`src/editor/dock-operations.ts`, PL.core-dock-operations-register: `getWorldIRSummary` and
`rereadReferenceTexts`, which Unreal's served-worlds and Create World docks call, and
`mintPlayGrant` and `getEntityNeighbourhood`, which Godot's World Browser and Neighbourhood
panel call) is three rows (U132), so an engine binds them instead of keeping a copy
(Unreal's interim `Portable/InsimulDockOperations`, which
`NX.unreal.retire-dock-operations-copy` retires; `ENGINE_BINDINGS.md` maps it). Transport-free:
no row sends anything.

- **`editor.dockOperations.request`** builds the request (`dockOperationRequest`): the
  method, the path with the world id percent-encoded, the query to send and the body (the
  JSON value to serialize, or null for none), beside core's `operationId` and the table's
  `verdict`. Or it refuses, as a VALUE: `missing-path-parameter`,
  `missing-query-parameter`, `unknown-query-parameter`, `query-value-not-allowed`,
  `unexpected-body`, `body-not-object`, `unknown-body-member` or `invalid-body-member`, with
  core's `message` and the `received` clause naming what was asked for. Core checks the world,
  then the query, then the body. An absent body, null and `{}` are all no body (Unreal's
  re-read and Godot's mint send `{}` today).
- **`editor.dockOperations.rules`** is what a request for each may carry
  (`DOCK_OPERATION_RULES`): the query parameters each published row names (with the
  contract's enumeration, or null), `body` `none` or `optional-object`, and the body members
  with their JSON type. **`editor.dockOperations.ids`** names the four (`DOCK_OPERATION_IDS`).
- **The rows add no rule.** `[invalid-input]` follows core's types only: an `operationId` that
  is not one of the four (core throws for it), a `worldId` that is not a string, a `query`
  that is not an object of strings, and an args member other than `operationId`, `worldId`,
  `query` and `body`. Two readings: an absent `worldId` goes to core, which refuses it
  (`missing-path-parameter`, "no worldId"), and a null `query` is no query, as core reads
  `input.query ?? {}`. The body is any JSON value: core reads it.
- How the query string is escaped and the body serialized is the client's, as core leaves
  them (Unreal's copy escapes each name and value with encodeURIComponent and sends canonical
  JSON; those two functions are transport and stay engine-side).

Evidence: `editor_dock_operations_corpus` (`tests/editor_dock_operations_corpus.cpp`) holds
core's four row files `conformance/editor-operations/{get-world-ir-summary,
reread-reference-texts,mint-play-grant,get-entity-neighbourhood}.json` (27 request cases at
45409ed: 7 / 5 / 8 / 7, 10 accepted and 17 refused) and the area's `MANIFEST.json`, copied
byte for byte at the pin as their own set. Each file must hash to the sha256 MANIFEST.json
records and hold the case counts it records, so stale vendored bytes are red here as well as
in `core_vendor`. Each file's published `row` must state the rule `editor.dockOperations.rules`
answers, and `editor.dockOperations.ids` must name the four files' operations. Every request
case is one `editor.dockOperations.request` call with the file's `operationId` and the
case's `input`: method, path, query and body compared exactly (key sets included), the
`operationId` and the row's `verdict` beside them, or the refusal's code and `received`. All
eight refusal codes must be answered by a case, `{}` must be no body (the corpus's two `{}`
cases and a probe per operation), and the refusal probes show the boundary refuses only what
core's types exclude. `editor_dock_operations_corpus_negative` perturbs every expectation
(an ok case five ways, a refusal three: 101 perturbations), each of which must be refused.
Hand cases: `tests/cases/bridge-editor-dock-operations.json` (the ids and rules rows whole,
every engine value, an empty optional query value, a null query, escaping on a POST, the mint's
member at its edges, `{}`/null/absent on all four, core's refusal order and every code, and the
`[invalid-input]` boundary), every answer computed by core's own exports at the pin.

### The world-vehicle parking rows (PL.native-vehicle-rows)

Where a world vehicle nobody drives stands by its place (core's PL.core-vehicle-rules,
U106(3), U49(3): `src/props/vehicle-placement.ts`; core's `docs/traversal-systems.md` §9).
A world vehicle is at a location atom, never a coordinate, so an engine asks this once per
vehicle at world start and after every load, at its registry location's place. Data in,
decision out, in core's metres on its ground plane `(x, z)`, heights `y`, angles from +x
toward +z. Stateless, one core function each; a refusal is a VALUE.

- **`props.vehicle.park`** is core's `parkVehicle`: in three tiers (every rule; then a
  spot whose stands need only be open; then a villager's slot may be nearer than 4 m), on
  rings of 7, 9, 11, 13 then 5 m round the place's point, sixteen headings each, the ring
  point snapped to the first street probe within 1.5 m, the first spot that is at least
  4 m from the place, outdoors (outside every building footprint grown by 0.6 m), open (no
  static whose height band meets the body's 0.12–1.88 m within 0.4 m), with its eight
  stands 2.5 m round it outdoors and open, nothing E acts on within 4 m and, below tier 3,
  4 m clear of every slot: `{ ok: true, at, tier, ringM, heading, distanceM, misses }`. No
  tier: `{ ok: false, code: no-open-spot, at, onStreet, distanceM, misses }`, `at` the
  first street probe within 8 m of the place (or the place itself, `onStreet` false), where
  an engine that still draws the vehicle draws it. A place or ground height that is not
  finite is `{ ok: false, code: bad-place }`. The engine states its street (absent: the
  street everywhere; `[]` nowhere), its building footprints and its statics as areas (a box
  `at`, `half`, `axis`, or a circle `at`, `radius`; a static with an optional `yMin`/`yMax`);
  core's `isStreet`/`isOpen` callbacks cannot cross this ABI. Since the 6a2b0d1 pin
  (core's PL.core-vehicle-parking-statements) it also takes `parked`, the points where
  vehicles already stand: a spot nearer than 5 m (`vehicleClearM`) to one is closed.
- **`props.vehicle.pass`** is core's `parkVehicles`: one pass over a world's vehicles in
  the order listed, each `input` read as `props.vehicle.park`'s, and each vehicle placed
  before it (or still drawn after `no-open-spot`) added to its `parked`, so two vehicles at
  one place no longer stand on one spot (Unreal's run 22 found two parked 15 cm apart). An
  engine that parks every vehicle at world start calls this once, in place of one
  `props.vehicle.park` per vehicle. An `id` that is not a string is answered as `''`, and an
  absent `input` as core reads it (`{}`: `bad-place`); a `vehicles` that is not an array,
  an entry or an `input` that is not an object is `[invalid-input]`.
- **`props.vehicle.streetProbes`** is core's `vehicleStreetProbes`: the street search's
  probe points round a point, nearest first (the point, then rings 0.75 m apart out to
  `radiusM`, eight ways round, odd rings turned half a step).
- **`props.vehicle.contract`** states every VEHICLE_PARK_* constant keyed as core's corpus
  contract keys it (`ringsM`, `snapM`, … `reachM`, core's computed reach), the name core
  exports each under (`names`), the refusals, the tiers' words and the seven deviations from
  Unreal's interim rule (the seventh, `vehicles-kept-clear`, and `vehicleClearM` since the
  6a2b0d1 pin).
- **`[invalid-input]` only for what core cannot read**, the props rows' line: a list that is
  not an array (core walks it) and a null `streets` (core tells absent from a list by
  `=== undefined`, then walks it; the other four lists read null as absent). Everything
  else goes to core as sent, because core reads it and its corpus pins the reading: a
  `place` or `groundY` that is not finite is `bad-place` (null or absent `groundY` is 0), a
  list entry with no finite point is skipped, a footprint with no finite `half` is a
  circle, a radius that is not a number is 0, an axis that is not a finite non-zero point
  is +x, a band that is not two numbers is no band. `streetProbes` holds `at` to `{ x, z }`
  numbers and `radiusM` to a number. Like core, neither row bounds `radiusM` or the lists:
  a very large `radiusM` makes core walk that many rings.

Evidence: `props_vehicle_placement_corpus` (`tests/props_vehicle_placement_corpus.cpp`)
drives core's `conformance/props/vehicle-placement.json` (41 cases at 6a2b0d1: park 28,
probes 3, pass 10; 26 at 45409ed), copied byte for byte with the props set, one row call per case in the file's
order as core's reference runner (`vehicle-placement-corpus.ts`, `runVehiclePlacementOp`)
makes one core call, compared by the corpus's own rule (`checkVehiclePlacementCase`:
numbers within its `tolerance`, the rest exactly, key sets included; it also counts the
answers identical to the last bit), requires the file's `numerics` to name double
precision, and holds `props.vehicle.contract` to the corpus's contract (every constant's
value with its export name, the refusals, tiers and deviations; the contract's prose is
core's emitter's text and is named as not held). Its refusal probes show that `bad-place`
and `no-open-spot` are core's values and that the boundary refuses what core cannot read.
`props_vehicle_placement_corpus_negative` perturbs every case's expectation. The same 26
cases also run on both case legs (and `corebridge_cases_parity`) as
`vendor/core/cases/core-props-vehicle-placement.json`, which `emit-bridge-cases.mjs`
transcribes and `core_vendor` holds to the vendored corpus case by case
(`core_vendor_vehicle_placement_negative`: thirteen perturbations named). One case is a
declared library-version answer: its `distanceM` is `Math.hypot(7, 1.5)`, 7.158910531638177 on
QuickJS (the correctly rounded √51.25) and 7.158910531638176 on V8, which wrote the corpus;
core's runner and `props_vehicle_placement_corpus` compare within the corpus's tolerance
(25 of 26 answers are identical to the last bit), and `core_vendor` holds the declaration to
the corpus (V8's answer exactly, the row's within the tolerance). Hand cases:
`tests/cases/bridge-vehicle.json`, every expectation computed by core's own functions at
the pin. Unreal's interim `Portable/InsimulVehicleRules` (`ParkVehicle`, `StreetProbes`)
is what these rows retire (`P9e.unreal.retire-vehicle-rules-copy`; `ENGINE_BINDINGS.md`).
### The live NPC chat's CEFR rows: lookups, hints and message kinds (PL.native-chat-cefr-rows, slice 1)

The World IR's `chatCefr` section is the export's data for the live NPC chat's CEFR
adaptation (U110(3), U113(1)): a table per CEFR level, the world's lexicon (target-language
words with their English glosses) and the chat's message kinds. These rows replay the rules
an engine applies over it, with no model call and no key, so an engine binds them instead of
keeping a copy (Unreal's interim `Portable/InsimulChatCefr`, which
`P9h.unreal.retire-chat-cefr-copy` retires; `ENGINE_BINDINGS.md` maps it). Nothing here
builds a section: every row but `chatCefr.lineRule` and `chatCefr.normalizeWord` takes one as `section`. Slice 1 is the vocabulary
half; the grammar check, the strips and the speech steps (the section's `grammar` and
`messages.speech`) are slice 2's and pass through unread.

- **`chatCefr.section`** says whether a section is readable and why not (absent or null: the
  world states none; otherwise the first member that breaks its declared shape), and reads
  the lexicon's language record, its name, why it is empty when the world is the reason
  (`no-target-language`, `target-is-base-language`, `no-language-record`), its size, and
  whether the section states the message kinds (a section written before them does not).
  It never refuses a section; every other row refuses an unreadable one as `[invalid-input]`.
- **`chatCefr.levelRow`** is the section's row for a level (`A1` … `C2`, exactly).
  **`chatCefr.npcMode`** is the language an NPC speaks at a level: core's `npcHash` of its
  id, mod 100, against the level's percentages. **`chatCefr.shouldShowVocabHint`** is the
  level's hint rule for one new word.
- **`chatCefr.translateWord`** and **`chatCefr.vocabHintFor`** answer one hovered or clicked
  word or phrase from the lexicon (null when it does not know it), keyed as
  **`chatCefr.normalizeWord`** keys it: NFC, curly apostrophes made straight, whitespace
  runs made one space, then core's `wordKey`.
- **`chatCefr.vocabHintsForLine`** is the hint cards for one NPC line and the conversation's
  next hint state (`{ seen, newWordIndex }`, which the engine keeps between lines). Only
  target-language words are hinted (U118(10)): a lexicon word that is also an English word
  (`alsoEnglish`) counts when the line glosses it, or else when the nearest evidence in its
  clause (or in the line) is the target language; **`chatCefr.lineRule`** states the rule's
  constants.
- **`chatCefr.messageKind`**, **`chatCefr.messageGetsHints`** and **`chatCefr.messageHints`**
  read the kind table: a message's kind row (its colour among it), whether it is read for
  hints, and the hints of a line that is (a line that is not meets no word).

Evidence: the corpus `tests/chat-cefr/chat-cefr-corpus.json` is replayable data in the
section's own conformance families (9 hand-written sections; `levelCases` 6,
`npcModeCases` 21, `lookupCases` 38, `lineCases` 95, `lineLanguageRule`,
`messageKindCases` 18, `messageHintCases` 10), every expectation computed by the export's
own rule. `tools/chat-cefr-cases.mjs --write` transcribes it into
`tests/cases/chat-cefr-corpus.json` (189 cases, each section named by `$file`), which both
case legs run and `corebridge_cases_parity` diffs byte for byte; `chat_cefr_cases` holds the
transcription to the corpus and `chat_cefr_cases_negative` names sixteen perturbations.
Beside it, a GENERATED differential corpus, `tests/chat-cefr/chat-cefr-generated.json`:
`lineCases` 2500 and `lookupCases` 300 in the same two families, read against the hand
corpus's own sections by world name (no section and no lexicon entry of its own).
`tools/gen-chat-cefr-lines.mjs` draws the inputs with a fixed seed (20261203) from those
sections' entries, phrase pieces, glosses, homographs and evidence words and from a
Unicode-class alphabet (ECMAScript `\s` members and non-members, `\p{N}` beyond ASCII,
`\p{M}`, apostrophe and quote variants, keyless separator tokens, clause ends); every answer
is the export's own `vocabHintsForLine`, `translateWord` or `vocabHintFor` at the commit the
file names, run by `gen-chat-cefr-lines.mjs --reference <its chat-cefr.ts> --write` with a
TypeScript loader. `chat-cefr-cases.mjs --write` transcribes it into
`tests/cases/chat-cefr-generated.json` (112 cases, 3100 steps); `chat_cefr_cases` draws the
inputs again from the seed and holds them and the transcription to it, and the negative names
eight perturbations of it (twenty-four in all).
Hand cases: `tests/cases/bridge-chat-cefr.json` (every declared member of the section answered
unreadable, the refusal by every other row, the level names, a section's own table, a key held
twice, the hint rule over every level, absent state and mastered words, the whole kind row, a
section with no kinds, and the `[invalid-input]` boundary of every argument). The export's own
corpus is NOT vendored here (it is not open data): `chat-cefr-cases.mjs --emit <dir> --corpus
<file>` transcribes it for a local run of both legs from a checkout of the export.

### The HUD rows (PL.native-hud-rows)

Core's three HUD view-models (P2.core and P2.core-north; U143(2), U128): the compass
(`src/ui/compass-model.ts`), the minimap (`src/ui/minimap-model.ts`) and the notification
history log behind the HUD feed and the Notifications tab (`NotificationLog`,
`src/game-engine/logic/NotificationStore.ts`), beside the toast queue the
`ui.notifications` rows already ran. Core space throughout: ground axes `x` and `z` in
metres, yaw in radians about +Y, a positive yaw turning +Z toward +X.

- **`ui.compass.*` is stateless.** `view` is core's `compassView` (north an input),
  `worldView` its `worldCompassView` (north from the world's `georeference`, else the one
  declared default, +Z; the facing given as a core yaw or as a ground direction `facing`),
  `north` its `worldNorth`, `heading`, `cardinal` and `stripRelative` its helpers (the last
  is where an engine puts its cardinal ticks), `contract` its constants. A refusal is a
  VALUE, `{ ok: false, refusal: { code, field, message } }` (`message` is for a log; core's
  corpus pins `code` and `field`). `mirrored` is core's input flag, passed to core exactly as
  given: the engine states whether its own level lays the plan out mirrored, and core
  refuses anything but a boolean (`not_boolean`). This is NOT the quest director's compass
  `quest.waypoints` answers (the nearest waypoint's direction).
- **`ui.minimap.*`**: `project`, `toneFor` and `sizeFor` are stateless (`project` on a new
  `MinimapModel(worldSize)`, as core's corpus runner asks); a `ui.minimap` session holds
  one model: `add`, `remove`, `clear`, `ingest` (the live feed: one marker per feed entry,
  the feed-owned ids it no longer reports retired, hand-added markers kept), `setVisible`,
  `setWorldSize`, and `placed` (every marker placed on a map `sizePx` across: `{ id,
  offsetX, offsetY, size, color, tone }`; `theme` is role → colour as data, and with none a
  marker with no colour of its own has `color: null` for the engine to resolve in its own
  tokens). With a `northYaw` the map is north up, east right; `mirrored` with a `northYaw`
  puts east left; `mirrored` without one is core's own error. The view is `{ worldSize,
  visible, markerCount, markers, player }`.
- **The history log is ops of the `ui.notifications` session**, not a second surface:
  `historyPush { title, description?, icon?, color?, category?, at? }` → its id (from 0;
  the toasts' count from 1), `historyClock { at }`, `historyRecent { count }` and
  `historyAll` (newest first), `historyLength`, `historyClear` (ids keep counting).
  `create { historyMax? }` sets the cap (default 200; the oldest is evicted first). The
  log's clock is the last `at` an op gave, in ms (0 before any): the row reads no clock of
  its own, so a host passes its own on each push, and a replay is exact. A push's members
  core does not declare are carried as core carries them; core's id and timestamp win.
  The view stays the toasts'.
- **`[invalid-input]` only for the structure core cannot read and the strings it
  declares**: a position or marker that is not an object, markers that are not an array, a
  feed list that is not an array (null reads as absent, as core's `??` does), a minimap
  position without `x`, `y` and `z`, a marker type or id that is not a string, a theme
  missing a role it needs, a heading, cardinal or strip input that is not a finite number
  (core would answer NaN), a `historyMax` that is not a whole number from 0. Every number
  core checks itself (a compass yaw, span, position or rotation, a world size) goes to core
  as sent, because core's corpora pin its refusals and fallbacks (a null yaw is
  `not_finite`, a world size of 0 is 1024).

Evidence: `ui_hud_corpus` (`tests/ui_hud_corpus.cpp`) drives core's
`conformance/ui/{notifications,compass,minimap}-cases.json` (22, 82 and 50 cases at
45409ed), copied byte for byte as the P2 HUD set, each case answered as core's reference
runner (`src/ui/hud-corpus.ts`, `runHudOp`) answers it, through the rows, and compared by
the corpora's own rule (`compareHudValue`: numbers within the file's `tolerance`, 1e-9,
the rest exactly, key sets included; it also counts the answers identical to the last
bit). Each file's `contract` block is held whole: the keys a contract row states
(`ui.notifications.contract`, `ui.compass.contract`, `ui.minimap.contract`, read from
core's exports) exactly; the keys the run measures (the refusal codes and north sources
the rows answered over the file's cases, each feed list's id prefix, the first toast and
history ids, every category carried as given); and the rule keys the cases pin, named; a
key the runner does not know fails it. Its refusal probes show that what core refuses is a
value and what core cannot read is `[invalid-input]`. `ui_hud_corpus_negative` perturbs
every case's expectation; `ui_hud_corpus_wrong` runs a doctored compass file and a doctored
minimap file (a feed id prefix the rows do not ingest by) and must see each wrong named. Its
regexes hold no `;`, which CMake would split into a list that passes when any part matches. The same 154 cases run on both case legs (and
`corebridge_cases_parity`) as `vendor/core/cases/core-ui-{notifications,compass,minimap}.json`,
which `emit-bridge-cases.mjs` transcribes and `core_vendor` holds to the vendored corpora by
its own derivation (`core_vendor_hud_negative`: seventeen perturbations named). The case
legs compare numbers exactly, so the two compass cases where this library's QuickJS
answers one ulp from the V8 the corpus was written on (`Math.hypot` in one, `Math.atan2`
in the other, both within the file's 1e-9) are declared library-version answers
(`tests/README.md`): `expect` is the row's answer, `libraryVersion.v8` the corpus's, and
`core_vendor` requires the V8 answer to be the corpus's exactly and the row's within its
tolerance. Hand cases:
`tests/cases/bridge-hud.json`, every expectation computed by core's own functions and
classes at the pin. Unreal's interim `Portable/InsimulHudModels` is what these rows retire
(`P2.unreal.retire-hud-copy`; `ENGINE_BINDINGS.md`).

### The compass strip in one call (PL.native-hud-strip-one-row)

A HUD that draws the compass strip asked `.worldView` and then `.stripRelative` of every tick
at the heading it answered: Unreal's village asks 24 ticks (every multiple of 15 degrees), so
about 25 calls a frame while the facing turns, which Unreal run 21 measured at 196-232 us a
frame (U148(4)). `ui.compass.frame` answers that frame in ONE call (U151(5), U153, U164(5)):

- **`ui.compass.frame { geography?, yaw? or facing?, position, markers, span?, mirrored?,
  bearings }` → `{ view, strip }`.** It is DEFINED as the single rows composed: `view` is
  `.worldView`'s answer for the same args (`bearings` aside) and, while that view stands,
  `strip[i]` is `.stripRelative { bearing: bearings[i], heading: view.value.heading, mirrored }`'s
  answer `{ relative }`, in input order, `mirrored` as the view states it (absent is false).
  When core refuses the view (a facing given twice or of length 0, a mirrored that is not a
  boolean, a span of 0, a georeference rotation that is not finite, …) `strip` is null:
  there is no heading to place a target against. Change a single row and the frame must
  change with it; the single rows stay as they are.
- **The targets are the binding's**: `bearings` is any list of finite numbers in degrees
  clockwise from north (the 24 ticks; a marker's own `bearing`, which lands exactly on the
  marker's `relative`; anything else the strip draws), empty included (`strip: []`). The
  cardinal labels (`.cardinal` of every multiple of 45) do not move with the heading, so a
  binding asks them once, not every frame.
- **`[invalid-input]`** is `.worldView`'s (a position or marker that is not an object, markers
  that are not an array, a facing or geography that is not an object) and the targets':
  `bearings` not an array, or a member that is not a finite number, refuses the whole frame,
  naming `bearings[<i>]`, before anything is answered. The single `.stripRelative` refuses the
  same bearing the same way.
- **How it sits with "Nothing per-frame crosses this boundary"** (Limits, below). That rule
  stands, and this row does not make a per-frame call part of the contract. A compass strip
  that follows the camera is the one HUD piece whose answer changes with every turn of the
  facing, so a binding that draws it from core has to ask at least when the heading moved.
  What the row changes is the cost of asking: one JSON round trip instead of about 25, on the
  precedent of `traversal.groundSeating.frame` (PL.native-ground-seat-batch, U115), which
  batches a frame's settle rows the same way. A binding still asks only when the facing, the
  position or the markers moved since the frame it last drew (Unreal's `StripPlaces` already
  keeps its places while the heading stands), and the clock, the weather and every other
  stateful row stay at event rate.

**The evidence** is in two parts, both replayable from data.
`tests/cases/bridge-compass-frame.json` is generated from core at the pin by
`tools/hand-cases/compass-frame.mjs` through `tools/gen-hand-cases.mjs` (every `expect` is
core's `worldCompassView` and `stripRelative`): each of core's world_view cases of the vendored
`conformance/ui/compass-cases.json` first through the single rows (`.worldView`, then
`.stripRelative` of the 24 ticks at the heading it answered) and then as one frame with the
same args and those bearings, every view held to the corpus's own `expected` (within its
tolerance) when the file is generated; targets at the heading, straight behind (heading +- 180,
+180 both ways), on the strip's edges (heading +- span/2) and just outside, past 360 and below
0, unmirrored, mirrored, under a stated span of 90 and of 360 and under a georeference's north,
each beside the single rows; empty target lists; refused views (strip null, with targets and
without); and fourteen refusals (`[invalid-input]` frames, and the single row given the same
bearing). One world_view case is left out of the file, by name: its marker is a library-version
answer (QuickJS's `Math.atan2` one ulp from V8's), so no expectation computed on V8 holds both
legs. An engine runner replays the file as the case harnesses do: each step's `call` with its
`args`, its answer matched to `expect` (or its error to `expectError`). And `ui_hud_corpus`
(`tests/ui_hud_corpus.cpp`) holds the frame's RAW answer to the single rows' raw answers
composed, `{"view":<.worldView's text>,"strip":[<.stripRelative's text>,…]}` (or
`"strip":null`), byte for byte, over EVERY view and world_view case of the same file, the
library-version one included (a view case as a world view, its `northYaw` stated as the
georeference's `rotationRad`): each with the 24 ticks, every marker's bearing (held to the
marker's `relative`), straight behind and the strip's edges, and again with no target (110
frames, 1500 targets at 6a2b0d1); four views core cannot read must be `[invalid-input]` from
the frame as from `.worldView`, and eight malformed frames `[invalid-input]` (five of them also
from `.stripRelative` given the same bearing). `ui_hud_corpus_negative` doctors each composed
frame (the last target one degree off; a null strip as `[]`, an empty one as null) and must see
all 110 refused.

### The quest lifecycle rows (PL.native-quest-lifecycle-rows)

Core's quest lifecycle host contract (P3.core; U143(2), U128): `src/quests/quest-lifecycle.ts`,
one quest set, one player, a sequence of steps, answered as fact deltas (offer → accept →
events → complete → reward). The engine reports what the player did as thirteen events
(`talk_to`, `reach`, `pick_up`, `deliver`, `read`, `find_clue`, `find_text`, `read_sign`,
`use_word`, `pronounce`, `identify`, `answer_listening`, `use_grammar`) and the two dialogue
steps (`offer`, `accept`); core decides what follows. The rows decide nothing.

- **A `quest.lifecycle` session holds one `QuestLifecycle`.** `create { quests, player? }` is
  core's `createQuestLifecycle`: `{ ok: true, session, state, facts }`, or core's refusal VALUE
  `{ ok: false, refusal: { code, field } }` with no session (`missing_field`,
  `duplicate_quest`, `duplicate_objective`, `bad_status`, `bad_criteria`, in core's
  `sessionRefusalOrder`). `apply { session, ops }` hands each op to core's `step` exactly as
  sent and answers one result per op, in order, then the `state` after the batch; a step core
  refuses (an unknown op, a missing field, `bad_count`, `bad_score`, `bad_time`, an offer or
  accept core will not take) is its VALUE and changes nothing, and the ops after it still run.
  `facts { session }` and `quests { session }` read core's fact set and `quests()` (the records
  `quest.markers`, `quest.waypoints` and a learning history read). `contract {}` states core's
  exported tables. `session.dispose` releases it.
- **Facts and deltas are core's**: `quest_status`, `quest_offered`, `objective_complete`,
  `objective_progress`, `quest_progress`, `experience_granted`, `item_granted`, with the player
  atom the set opened with (`player` when none); a step's deltas are retractions then
  assertions, so a binding applies them to its own knowledge base in order.
- **The clock is the host's**: a step's optional `atMs` (whole ms from 0) stamps
  `completedAtMs` on each quest that step completes; the rows read no clock.
- **`[invalid-input]` only for the members core reads unchecked**, and only where core does not
  refuse the same set itself: `objectives` not a list, `prerequisiteQuestIds` or
  `activatesQuestIds` not lists of strings, `assignedByCharacterId` not a string,
  `experienceReward` not a finite number, `itemRewards` not `[{ itemId, quantity, name? }]`
  (each may be absent or null). Everything core checks (ids, statuses, objective ids and
  types, `completionCriteria`, every step field, `atMs`) goes to core as sent, because core's
  corpus pins those refusals as values.
- **Not here** (PL.native-quest-restore-and-marker-rows): core's marker targets
  (`quests/quest-markers.ts`, `conformance/quests/markers.json`), and core's restore of a session
  from saved facts and times (`restoreQuestLifecycle`, lifecycle.json's op `restore`). Only that
  restore answers the last six of `contract`'s 19 refusal codes: `conflicting_facts`,
  `bad_offer`, `bad_objective`, `bad_progress`, `bad_turns` and `bad_grant`.

Evidence: `quests_lifecycle_corpus` (`tests/quests_lifecycle_corpus.cpp`) drives core's
`conformance/quests/lifecycle.json` (273 cases at 6a2b0d1: 153 sessions, and 120 of op `restore`,
which no row answers), copied byte for byte as the quest
lifecycle set, each session case answered as core's reference runner (`src/quests/quest-corpus.ts`,
`runQuestOp` op `session`) answers it, through the rows (`create` with the case's input but its
steps, then one `apply` per step), and compared by the corpus's own rule (`compareHudValue`:
numbers within the file's `tolerance`, 1e-9, the rest exactly, key sets included; it also counts
the answers identical to the last bit). The `contract` block is held whole: the seven keys
`quest.lifecycle.contract` states exactly; `deltaRule` measured (after every accepted session,
`quest.lifecycle.facts` is the initial facts with each step's deltas applied); the twenty rule
keys the cases pin, and the four only the `restore` cases pin, named; a key the runner does not
know fails it. The stated predicates, statuses and ops must each be answered over the cases, and
nothing else. The stated refusal codes must be exactly the ones the rows answered and the ones
the `restore` cases state, and the ctest names the six that only those cases have. The runner
prints each `restore` case as `[UNBOUND]` and counts it apart from passes and failures. After every
accepted session `quest.lifecycle.quests` must agree with the state. Its refusal probes show that
what core refuses is a value, what core reads unchecked is `[invalid-input]`, and that core's own
refusal of a set wins over the boundary. `quests_lifecycle_corpus_negative` perturbs every case's
expectation; `quests_lifecycle_corpus_wrong` runs a doctored cut of the file and must see each
wrong named. The same 149 sessions run on both case legs (and `corebridge_cases_parity`) as
`vendor/core/cases/core-quests-lifecycle.json`, which `emit-bridge-cases.mjs` transcribes and
`core_vendor` holds to the vendored corpus by its own derivation
(`core_vendor_quest_lifecycle_negative`: eighteen perturbations named); its `unbound` names the
80 `restore` cases. Hand cases:
`tests/cases/bridge-quest-lifecycle.json`, every expectation computed by core's own lifecycle at
the pin. Unreal's interim `Portable/InsimulQuestLifecycle` is what these rows retire
(`P9h.unreal.retire-lifecycle-copy`; `ENGINE_BINDINGS.md` maps it).

### The extension keys `save.rules` answers (PL.native-save-extension-keys, U110)

`save.rules`' `extensionKeys` is `Object.keys(extensionRegistry).sort()` over core's
`src/save-extensions.ts` at the pin, so it moves with every pin that registers an
extension. At 6a2b0d1 (as at b67a459, ea57ec4, 45409ed, d88b6f0 and 6cd4b4e) it is **22 keys**: `achievements`, `aiBlackboards`,
`detectionStates`, `droppedFacts`, `evaluations`, `gamification`, `gathering`,
`introShown`, `languageLearning`, `npcLife`, `platformer`, `playthroughTelemetry`,
`progression`, `puzzle`, `sessions`, `skillTree`, `social`, `strategy`,
`survivalNeeds`, `traversal`, `tutorial`, `weather` (P9j.core's `puzzle`,
`platformer` and `strategy` took it from 19 to 22). The rules case in
`tests/cases/bridge-saves.json` states that exact list (it used to accept any
array, so a drop back to 19 passed), as `bridge-tutorial-save.json`'s re-pin case
does inside `$subset`; both legs replay them. `core_vendor` evaluates the vendored
bundle, asks it `save.rules`, and fails unless every `save.rules` step under
`tests/cases/` that names `extensionKeys` states exactly that sorted list; so the
next pin that changes the registry is red until those cases are updated on purpose.
With `--check --core` it also reads the top-level keys of core's
`extensionRegistry` at the pin and needs the bundle to answer the same.
`core_vendor_extension_keys_negative` must see five wrong statements named. An
engine's own registry (Unreal's `RegisteredExtensions()` in its interim village
save) should equal this list; `save.rules` is the row to hold it to.

### What the feature phases asked for and core does not have yet

Exposed "as core has them". The HUD shell's compass and minimap view-models, which
the Features Round plan (§1) listed as core work, landed in core with P2.core and are
the `ui.compass.*` and `ui.minimap.*` rows since PL.native-hud-rows (above), with the
history log as the `ui.notifications` session's `history*` ops; the quest marker
functions (`quest.minimapMarkers`, `quest.markers` with `surface: "minimap"`) feed the
minimap's markers. (The inventory panel's view-model landed in core with P6.core and is
the `inventory.*` rows since PL.native-props-rows, above.)

## Sessions

A stateful core object lives in the handle's JS heap and the host holds an
integer (`js/host-sessions.js`):

- `<area>.create {…}` returns `{ session, … }`. Handles count from 1 per
  `insimul_core` handle, in order, never reused.
- `<area>.apply { session, ops: [{ op, … }, …] }` runs the ops in order — one
  result per op in `results` (null for a void op) — then reports the model's
  `view` once. Batch everything one game event causes into one call.
- An op that throws stops the batch; earlier ops' effects are KEPT (core's models
  mutate in place and have no undo), and the error names the op's index.
- A handle of the wrong kind is refused by name; `session.dispose` releases one
  (idempotent); `session.list` shows what is open — a leak in a game is growth here.
- `events` (quest completion, clock, weather) are what core's callbacks or event
  bus reported during THIS call's ops, in order. `writes` (weather) are the KB
  writes core made through its engine seam, in order — the game's KB lives on
  the host's side of the ABI, so the host applies them there verbatim.

## Errors

The ABI's rule is unchanged: NULL and `insimul_core_last_error()`. What the text
looks like is now part of the contract:

- every failure reads `insimulcore: <ErrorName>: <message>`;
- a caller error found at the boundary reads `insimulcore: Error: insimulcore:
  <method>: <what was wrong>` (an op failure: `… <method>: ops[<i>] (<op>)
  failed: …`);
- **a refusal core raises with a machine-readable code** (`GenreResolutionError`,
  `CompositionError`, and any op failure wrapping one) reads `insimulcore: <ErrorName>: [<code>]
  <message>` — a host reads the code between the brackets and never parses prose;
- **a caller error the P9a rows refuse** (`ui.genreHud`, `ui.rulesPanel`,
  `mechanics.run`) carries a code the same way: `insimulcore: Error: [<code>]
  insimulcore: <method>: <what was wrong>`, with `unknown-op` or `invalid-input`;
- arguments must be a JSON object (or NULL / empty, meaning `{}`).

A domain outcome is not an error: a save slot that does not load is
`{ ok: false, error: { code, message } }` from `save.decode`, a refused trade is
`{ ok: false, reason }`, a marker that does not show is `kind: null`.

## Building

There is nothing special to do — `libinsimulcore` builds with everything else:

```sh
cmake -B build && cmake --build build && ctest --test-dir build
```

Artifacts land beside `libinsimul`'s, in the top-level build directory:
`build/libinsimulcore.a` and `build/libinsimulcore.dylib` (`.so` / `.dll`
elsewhere). `scripts/package.sh` copies the shared one and `insimulcore.h` into
`dist/<platform>/` — see `../docs/consuming.md` for the GDExtension, P/Invoke and
Unreal-module linkage recipes.

The shared library **static-links `libinsimul`**, so it loads on its own with no
rpath dance. That is safe precisely because the two ABIs share no state: no
`insimul_kb` handle ever crosses `insimulcore.h`.

It is **not** built for wasm (`cmake/wasm.cmake` returns before this directory is
added). A browser host runs `@insimul/core` as the TypeScript it already is;
compiling a JS engine to wasm in order to run JS would be circular.

## The gates

| ctest | What it proves |
|---|---|
| `corebridge_smoke` | the library boots, the version stamp names both pins, the table holds every row this file documents |
| `corebridge_cases` | **every method, from C**: all case files on a fresh handle per case, through `insimulcore.h` (QuickJS, the C SHA-256, the native Prolog seam) |
| `corebridge_cases_js` | the same cases with the same bundle in Node (V8, Node's crypto); also that this README's table equals `core.methods` |
| `corebridge_cases_parity` | the C and JS legs' RAW result strings are byte-identical for every step |
| `corebridge_sha256` | the C SHA-256 against the NIST vectors, at every split point |
| `corebridge_radiant`, `corebridge_radiant_none` | the radiant corpus through core's real radiant engine on the native Prolog engine |
| `core_vendor` | every vendored file matches its recorded sha256 and the pin; `cases/core-ui-save-slots.json` carries core's `load_refusals` as `ui.loadRefusal` cases (with `--check --core`, exactly as many as core states at the pin); every `save.rules` case under `tests/cases/` states exactly the sorted extension keys the vendored bundle's registry answers (22 at 6a2b0d1; with `--check --core`, also the keys of core's `extensionRegistry` in `src/save-extensions.ts` at the pin); every case of a transcribed corpus that no row answers is named, with its reason, in its case file's `unbound` (150 at 6a2b0d1, 105 at b67a459), and is never transcribed (with `--check --core`, `cases/core-quests.json` is also held to core's hydration, radiant and talk-npc corpora, case by case, and `cases/core-weather-progression.json`'s advances to core's `conformance/weather/progression.json`, op by op) |
| `core_vendor_extension_keys_negative` | that extension-key check alone over `tests/save-extension-keys-negative/`: a dropped key, a reordered list, an unregistered key, a list loosened to any array and a dropped key inside `$subset`, each named, and the run failed |
| `core_vendor_language_negative` | the language transcription guard alone, over fourteen in-memory perturbations of `cases/core-language-*.json` (a dropped case, a dropped call, a first call changed, an answer expected nowhere, a call that is no language row, an answer weakened to a subset, an NPC's mode at one band dropped; slice 3: an identification answer dropped, an examine weakened, a collection run's first call changed, a knowledge world's collected words expected nowhere, a listening chat dropped, a listening chat's quests not expected, a submitted composition weakened): passes only when the guard names all fourteen |
| `saves_slots_corpus`, `saves_slots_corpus_negative` | core's `conformance/saves/slots.json` driven whole (156 of 156 cases at 45409ed, 0 undriven): config, continue, rows and run through the `saves.slots.*` session rows, the 15 indicator cases through the bare `saves.indicator.*` rows (one call per step, then one `apply` batch); and a wrong config, run and indicator answer (the last on both legs) and an undrivable indicator case seen as wrong |
| `editor_dock_operations_corpus`, `editor_dock_operations_corpus_negative` | core's four dock-operation row files (`conformance/editor-operations/`, 27 request cases at 45409ed) held to their MANIFEST.json (sha256 and case counts), each published `row` to `editor.dockOperations.rules`, every request case one `editor.dockOperations.request` call (method, path, query, body exactly, or the refusal's code and `received`), all eight refusal codes answered and `{}` as no body; and every expectation perturbed (101) and refused |
| `props_containers_corpus`, `props_documents_corpus`, `props_doors_corpus`, `props_notice_board_corpus`, `inventory_corpus`, `props_corpus_negative` | core's five P6 corpora driven whole through the `props.*` and `inventory.*` rows (129 cases at 431c95b, each file's contract tables held to `props.contract`), and a wrong answer per file seen as wrong |
| `props_pickup_placement_corpus`, `props_pickup_placement_corpus_negative` | core's pick-up placement corpus driven whole through the `props.pickups.*` rows (72 cases; its `numerics` must name double precision; its contract tables, `frames` and the constants' values among them, held to `props.contract`), and a wrong numerics, frame, constant, undriven op and four wrong answers (a mirrored building axis among them) seen as wrong |
| `props_vehicle_placement_corpus`, `props_vehicle_placement_corpus_negative`, `props_vehicle_placement_corpus_numerics` | core's world-vehicle parking corpus (`conformance/props/vehicle-placement.json`, 41 cases at 6a2b0d1: park 28, probes 3, pass 10) driven whole through the `props.vehicle.*` rows by `tests/props_vehicle_placement_corpus.cpp`, one row call per case (0 undriven; `numerics` must name double precision; `props.vehicle.contract` held to the file's contract; refusal probes for `bad-place`, `no-open-spot`, `[invalid-input]`, an unknown op and row); the negative perturbs every case; the numerics control (`tests/props-negative/vehicle-placement-float.json`, a file naming single precision) must fail on that line |
| `core_vendor_vehicle_placement_negative` | the vehicle-placement transcription guard alone, over thirteen in-memory perturbations of `cases/core-props-vehicle-placement.json` (a dropped case, an invented one, a call changed, an argument dropped, an answer weakened to a subset, a number changed, a refusal code changed, a case on one leg, a contract constant dropped, the deviations weakened, a tier reworded, a declared answer outside the corpus's tolerance, a declaration whose V8 answer is not the corpus's): passes only when the guard names all thirteen |
| `ui_hud_corpus`, `ui_hud_corpus_negative`, `ui_hud_corpus_wrong` | core's HUD corpora (`conformance/ui/{notifications,compass,minimap}-cases.json`, 22, 82 and 50 cases at 45409ed) driven whole through the `ui.notifications.*`, `ui.compass.*` and `ui.minimap.*` rows by `tests/ui_hud_corpus.cpp`, each case as core's `runHudOp` answers it (0 undriven; each file's contract block held whole: the keys its contract row states, the keys the run measures, the rule keys the cases pin; refusal probes for core's value refusals, `[invalid-input]`, an unknown op and row); the compass file also drives the `ui.compass.frame` differential (PL.native-hud-strip-one-row: the frame's raw answer byte for byte the single rows' composed, 110 frames and 1500 targets over every view and world_view case, plus its `[invalid-input]` frames); the negative perturbs every case and doctors every composed frame; the wrong-file control (`tests/hud-negative/compass-wrong.json` and `minimap-wrong.json`) must see each doctored contract key, feed id prefix, expectation and op named |
| `core_vendor_hud_negative` | the HUD transcription guard alone, over seventeen in-memory perturbations of `cases/core-ui-{notifications,compass,minimap}.json` (a dropped case, an invented one, a call changed, an argument dropped, a refusal's message no longer held, a number changed, a minimap view weakened, a placed list dropped, a toast op dropped, a history clock dropped, history ids weakened, a case on one leg, a contract key dropped, a contract value changed, a declared library-version answer past the tolerance, a declaration's V8 answer not the corpus's, a declaration on a minimap case): passes only when the guard names all seventeen |
| `quests_lifecycle_corpus`, `quests_lifecycle_corpus_negative`, `quests_lifecycle_corpus_wrong` | core's quest lifecycle corpus (`conformance/quests/lifecycle.json`, 273 cases at 6a2b0d1): its 153 sessions driven through the `quest.lifecycle.*` rows by `tests/quests_lifecycle_corpus.cpp`, and its 120 `restore` cases named as unbound and counted apart. Each session as core's `runQuestOp` op `session` answers it: `create`, then one `apply` per step (0 undriven; the contract block held whole: the seven keys `quest.lifecycle.contract` states, `deltaRule` measured after every accepted session through `quest.lifecycle.facts`, the rule keys the cases pin; the stated refusal codes, predicates, statuses and ops held to what the rows answered over the cases; `quest.lifecycle.quests` held to the state; refusal probes for core's value refusals, `[invalid-input]`, core's own refusal over the boundary, another session kind and an unknown op and row); the negative perturbs every case; the wrong-file control (`tests/quests-negative/lifecycle-wrong.json`) must see the doctored contract value and key, a wrong expectation, an op core's runner does not have and the tables the cut file does not answer named |
| `core_vendor_quest_lifecycle_negative` | the quest lifecycle transcription guard alone, over thirteen in-memory perturbations of `cases/core-quests-lifecycle.json` (a dropped case, an invented one, a call changed, two steps merged into one apply, a step's atMs dropped, a result weakened to a subset, a state dropped, the initial facts dropped, a refusal's field changed, a completedAtMs changed, a case on one leg, a contract key dropped, a contract value changed): passes only when the guard names all thirteen |
| `props_interactables_corpus`, `props_interactables_corpus_negative` | core's interact-rule corpus driven whole through the `props.interactables.*` rows (73 cases at 45409ed with 8 `press`, 53 at d88b6f0, 33 at 431c95b, 27 at 72c658c; 0 undriven; the runner walks each case's props and stands one row call each, as core's runner does, a press through target, examinePick and press; its contract's data tables held to `props.contract`; the stands sent with no `y` counted against `props.interactables.contract`), and a wrong range, an undriven op, five answers an engine keeping one of Unreal's interim rules would give, two runner controls (a case's `ranges`, a lone `prop`), a stand with no `y` read as floor 0, a pick acting over the target and a stand's dropped `objects` seen as wrong |
| `audio_ground_corpus`, `audio_ground_corpus_negative` | core's ground reading corpus driven whole through the `audio.ground.*` rows (48 cases, 0 undriven; every case whose world lists two or more settlements, ground surfaces or roads driven again with them reversed; its contract's data held to `audio.ground.contract`), and Unreal's sidewalk for a footpath in the contract, an undriven op and six answers an engine keeping one of its interim readings would give seen as wrong |
| `audio_cues_corpus`, `audio_cues_corpus_negative` | the footstep cases of core's audio cue corpus (`conformance/audio/cues.json` at 6a2b0d1: footstepRun 7, footstep 28) driven through the stateless `audio.stepFootsteps` row (0 undriven; the runner keeps the state as a host does; its contract's `footsteps` data held to `audio.footsteps.contract`; the other 161 cases, ambient, music, thunder and the door, event, attack and menu sounds, reported as not reached op by op), and a wrong run interval, seven wrong clocks and an op on no list seen as wrong |
| `hillside_corpus`, `hillside_corpus_negative` | core's hillside grading corpus (`conformance/hillside/pads.json` at 45409ed: 16 cases, 14 controls) driven whole through the stateless `hillside.gradingPlan` row, one call per engine a case names (64), projected as core's runner projects (the 1 mm quantum, r6), every engine the same, compared within the file's tolerance, every control refused, the contract's data held to `hillside.contract`; and a wrong `wallMaxM`, a contract key the file lacks, six wrong answers and a control that changes nothing seen as wrong |
| `camera_movement_corpus`, `camera_movement_corpus_negative` | core's movement contract corpus driven whole through the `camera.movement.*` rows (95 cases at 6cd4b4e, 0 undriven; every case with more than one solid or exclusion driven again with them reversed; its contract's data tables held to `camera.movement.contract`), and Unreal's step in the contract, an undriven op and six answers an engine keeping one of its interim rules would give seen as wrong |
| `camera_modes_corpus`, `camera_modes_corpus_negative` | core's camera-modes corpus driven whole through the `camera.modes.*`, `camera.session.*` and `camera.controls.*` rows (125 cases at 6a2b0d1, 0 undriven; a session driven one event at a time with the state carried; every case with an offered list of two or more driven again with it reversed; its contract's data tables held to `camera.modes.contract` and `camera.controls.table` to its controls), and Godot's boom in the contract, an undriven op and five answers an engine keeping its own rule would give seen as wrong |
| `title_flow_corpus`, `tutorial_corpus`, `title_flow_corpus_negative`, `tutorial_corpus_negative` | core's P8 corpora driven whole through the `ui.titleFlow.*`, `ui.tutorial.*` and `ui.onboarding.*` rows (97 cases, 0 undriven; each file's contract tables held to its contract row), and a wrong contract table, a wrong answer per op and an undrivable case per file seen as wrong |
| `survival_corpus`, `survival_corpus_negative` | core's three P9c corpora (`needs.json`, `hud.json`, `stamina.json`; 89 cases at 6cd4b4e) driven whole through the `survival.*` rows by `tests/survival_corpus.cpp` (0 undriven per file; a `run` one row per step over the state the last answer carried, a `pool` one `survival.stamina.pool.apply` per step; each file's catalog and op list held to core's), and EVERY case's expectation perturbed and seen as wrong, as Unreal's `survival_corpus_negative` does |
| `traversal_corpus`, `traversal_corpus_negative` | core's eight P9e corpora (the kernels' `affordances.json`, `vehicles.json`, `fast-travel.json`, `ground-seating.json`, and the layers' `session.json`, `mounts.json`, `save.json`, `vehicles-only.json`; 140 cases at 45409ed with vehicles-only's 4 runs in a `runsTraversal: false` session, 136 at d88b6f0, 129 at 6cd4b4e) driven whole through the `traversal.*` rows by `tests/traversal_corpus.cpp` (0 undriven per file; each older case's record composed from one row per core function and driven again with its lists reversed, a settle one row per step, a session case one `traversal.session` with one apply per step, a mounts run one personal row per step; each systems file's catalog, ops and steps held to core's and every step driven), and EVERY case's expectation perturbed and seen as wrong, as Unreal's `traversal_corpus_negative` does; with them the `traversal.groundSeating.frame` differential (PL.native-ground-seat-batch): the frame's raw answer byte-identical to the settle rows' raw answers composed over the settle cases (in order, reversed, under params, one body a frame, empty, no state), ten malformed frames refused `[invalid-input]`, and, in the negative, every doctored composition refused |
| `ground_seat_bench_smoke` | `tests/ground_seat_bench.cpp` over 40 frames of 10 bodies: every frame's `traversal.groundSeating.frame` answer equals the `.retarget` and `.offsetAt` answers composed, byte for byte (the timing is `bench/ground_seat_frame.sh`'s, never a gate) |
| `build_corpus`, `build_corpus_negative` | core's P10 headless build corpus (`conformance/build/headless.json`, 233 cases at 6cd4b4e) driven whole through the `build.*` rows by `tests/build_corpus.cpp` (credential markers expanded as core's runner does; 0 undriven; `build.contract` held to the file's contract; no credential repeated in a detail or a line; every out-dir refusal asked of the fold rows, with at least one case only the macOS fold catches and one only the Windows fold catches), and EVERY case's expectation perturbed and seen as wrong, with purposeful perturbations (a credential not caught or shown, a path escaping the build folder under either fold, an artefact outside it, a path outside the project) each refused |
| `build_log_redaction_corpus`, `build_log_redaction_corpus_negative`, `build_log_redaction_corpus_order` | core's build-log redaction corpus (`conformance/build/log-redaction.json`, 90 cases at 45409ed) driven whole through `build.redactLogLine` and `build.redactLog` by `tests/build_log_redaction_corpus.cpp` (secret and local markers expanded as core's runner does; 0 undriven; every log case again line by line with the state carried; the stand-ins held; every line answered clear of `build.looksLikeSecret`), EVERY expectation perturbed and refused with purposeful perturbations (a credential, a home path or a private-key line shown); and the order witness: both orders core pins found in the vendored bundle, and each swapped in a copy of it refused by the corpus |
| `progression_corpus`, `progression_corpus_negative` | core's P9i progression corpora (`conformance/progression/{gamification,modules,skills,save}.json`, 87 cases at 45409ed with skills.json's `compose` and `kb` through the `skill.kb.*` rows, 73 at 6cd4b4e), its skill-tree corpora (`conformance/skills/*.json`, 52) and the `can_unlock/2` cases of `conformance/prolog/mechanic-skill.json` (3) driven whole through the `progression.*` and `skill.*` rows by `tests/progression_corpus.cpp` (0 undriven per file; a gamification `run` one `progression.gamification.step` per step, every step kind driven; each progression file's catalog, ops and steps held to core's; a KB-backed `skill.unlock` per `can_unlock` case, with a no-KB control; refusal probes for an unknown op, step, area and row); the negative pass perturbs every expectation and needs every one refused |
| `village_save_corpus`, `village_save_corpus_negative` | core's village-state save corpus (`conformance/saves/village-state.json`, 444 cases at 6a2b0d1): 428 driven through the `save.village.*` rows and `skill.kb.loadJson` by `tests/village_save_corpus.cpp`, each op as core's reference runner composes it, and the 16 `questLoad` cases named as unbound and counted apart (0 undriven; `save.village.contract` held to the file's contract; refusal probes for another version, an unregistered extension, another world and runtime, `[invalid-input]` and an unknown op or row); the negative perturbs every case |
| `runtime_save_corpus`, `runtime_save_corpus_negative`, `interior_save_corpus`, `interior_save_corpus_negative`, `interior_save_corpus_wrong` | core's runtime save and interior save corpora (`conformance/saves/runtime-save.json`, 33 cases, and `interior-state.json`, 29 cases and 7 controls, at 45409ed) driven whole through the `save.runtime.*` and `save.interior.*` rows by `tests/runtime_save_corpus.cpp`, each op as core's reference runners compose it (0 undriven, every runtime step driven; each contract row held to its file, every other contract key accounted for; every control refused; refusal probes); the negatives perturb every case; `_wrong` runs a doctored cut (`tests/saves-negative/interior-state-wrong.json`: a contract value changed, an unknown contract key, a wrong expectation, an unknown op, an undriven op, a control claiming the true answer) and must see each named and FAIL |
| `core_vendor_runtime_save_negative` | `vendor-core-bundle.mjs --check-runtime-save-transcription-negative`: the runtime and interior save transcription guard must name each perturbed transcription |
| `language_corpus`, `language_corpus_negative` | core's P9h language corpora `conformance/language/{progress,save,prompts,hover,chat,bank,adaptation,pronunciation,collection,objects,writing}.json` (157 cases at 45409ed) driven whole through the `language.*` rows (and `props.interactables.examinePick` for the prompts' examine pick) by `tests/language_corpus.cpp`, each op as core's reference runner composes it (every op and step of each file driven, 0 undriven; each file's declared ops and steps held to the runner's; refusal probes for core's thirteen refusal values, the `[invalid-input]` of an unreadable book, a vocabulary sort and a band outside core's types and a listening grade with no score, an unknown op, step or row); the negative perturbs every case |
| `tutorial_progress_corpus`, `tutorial_progress_corpus_negative` | core's tutorial progress corpus driven whole through `ui.tutorial.readProgress`, the create rows' `progress` and the apply rows' `save` op (23 cases, 0 undriven; contract tables held to `ui.tutorial.contract`, the runner lists to the steps it maps), and a wrong contract table, a wrong runner list, four wrong answers and an undrivable step seen as wrong |

The cases come from two places (`tests/README.md`): `vendor/core/cases/` is core's
OWN corpora (saves, the UI matrices, weather progression, genre resolution,
recipes, module activation, quest goldens), transcribed at the pinned commit by
`tools/emit-bridge-cases.mjs` — expectations core committed, not ones this repo
computed — and `tests/cases/` is hand-written for what no core corpus pins yet
(notifications, quest completion, markers, waypoints and the compass, the clock,
weather sessions, the codec round trip, sessions and errors).

## Adopting more of core

1. Add a row to `js/entry.js` and to the table above.
2. Re-vendor from any `@insimul/core` checkout that has the pinned commit and an
   installed `node_modules` (`npm install` in it); which commit it has checked
   out does not matter — the tool reads the pin with `git archive`:
   ```sh
   node corebridge/tools/vendor-core-bundle.mjs --core <core checkout>
   ```
   To move core, change `coreCommit` (a full id) in `core-pin.json` first; to move
   the bundler, `esbuild` (the tool refuses any other installed version).
3. Add cases: transcribe the area's core corpus in `tools/emit-bridge-cases.mjs`
   if core has one, hand-write them in `tests/cases/` if it does not.
4. Rebuild; `ctest -R corebridge`.

The bundle is a **checked-in build artifact**, not a build step, because this
repository is standalone by design — it cannot run a bundler against a package it
does not contain. `--check` (the `core_vendor` ctest) verifies a sha256 per file
over the generated artifacts AND their inputs (`js/*.js`, the emitter, the pin),
so an adapter edit that was never re-vendored is caught. Only `--check --core`
re-bundles and re-derives the cases at the pin and diffs them byte for byte —
the reproducibility check:

```sh
node corebridge/tools/vendor-core-bundle.mjs --check --core <core checkout>
```

## Limits worth knowing

- **Nothing per-frame crosses this boundary.** Every call is a JSON round trip.
  Core is the decision layer; rendering, input and physics stay engine-side. The
  clock in particular: send `clock.apply { ops: [{ op: "update", deltaMs }] }` at
  event rate (a fraction of a second is plenty) with the real time since the last
  one, never once a frame; core accrues minutes from any delta.
  Where a binding must draw a core answer that changes as the camera turns, it asks
  ONE batched row for the whole frame, and only when its inputs moved:
  `traversal.groundSeating.frame` for the carried bodies and `ui.compass.frame` for
  the compass strip (each defined as single rows composed). Those rows bound the
  cost of a frame that has to ask; they do not make asking every frame the
  contract.
- **`insimul_core_call` is synchronous**, driving the JS job queue until the
  promise settles. Every promise in the adopted surface is resolved by JS or by
  a synchronous C call. A method that awaits real I/O would need a pump driven
  from the host's frame loop — the ABI would not change.
- **One handle, one thread**, exactly like an `insimul_kb`.
- **No keepalive KB** is held any more: libinsimul fixed the create/destroy-cycle
  defect inside itself (top-level `CLAUDE.md`, "Create/destroy CYCLE hangs").
- **Wall clock**: `quest.completion.apply`'s `checkTimedObjectives` reads
  `Date.now()` (objectives' `startedAt` is epoch milliseconds), and `save.encode`
  without `exportedAt` stamps the current time. Everything else is a function of
  its arguments.
