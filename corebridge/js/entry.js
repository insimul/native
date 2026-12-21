// entry.js — the bundle entry point: the ONLY place that says which of
// `@insimul/core`'s functions this library exposes across the C ABI.
//
// Adding a method here is what "adopting more of core" means. The method table
// is deliberately explicit: `insimul_core_call()` cannot reach arbitrary core
// internals, so the adopted surface is reviewable in one file. README.md
// ("The method table") documents every row; tests/corebridge_cases.* fail when
// the table and that document disagree, or when a row has no case.
//
// Contract with the C host (../src/insimulcore.c):
//   `globalThis.__insimul_core_dispatch(method, argsJson) -> Promise<any>`
// The host JSON.stringifies whatever the promise fulfils with, and turns a
// rejection into `insimul_core_last_error()`.
//
// THE ROWS DECIDE NOTHING. Every rule a row answers is core's and is imported,
// never restated. What a row does is the boundary's work only: JSON in (a Map
// or a callback core takes is built from plain data), argument checks for the
// enumerations core's TypeScript types declare but JSON cannot, and the model's
// view out. Where a row does more than that it says so in its comment.

// FIRST, and in this order: polyfills core needs at MODULE SCOPE. esbuild emits
// modules in import order. `identity/kinp.ts` constructs a TextEncoder when it
// loads; core logs through `console` from functions these rows call; the
// build-plan writer (`genrePieces.write`) copies with `structuredClone`.
import './host-text-codec.js';
import './host-structured-clone.js';
import { clearDiagnostics, diagnostics } from './host-console.js';

import { applyOps, applySteps, disposeSession, listSessions, openSession, session } from './host-sessions.js';

import { generateRadiantQuests } from '@insimul/core/radiant/radiant-engine';
import { BASE_RADIANT_TEMPLATES, BASE_RADIANT_TEMPLATE_IDS } from '@insimul/core/radiant/base-templates';
// The quest-golden manifest is core's declared authority for the SHAPE the
// quest corpus is compared in. NOT an adopted runtime surface: `quest.hydrate`
// and `quest.radiantTick` exist for the engines' parity gates
// (RUNTIME_CORE_ADOPTION.md §10).
import { computeHydrationExpected, radiantTick } from '@insimul/core-scripts/quest-golden-manifest';

// ── saves ─────────────────────────────────────────────────────────────────────
import {
	SAVE_FILE_VERSION,
	isMigrationOutcomeSignificant,
	migrateSaveFileWithOutcome,
} from '@insimul/core/save-file';
import { listMigrations } from '@insimul/core/save-file-migrations';
import { extensionRegistry } from '@insimul/core/save-extensions';
import {
	SAVE_ENVELOPE_FORMAT,
	buildSaveFileEnvelope,
	computeSaveFileIntegrity,
	validateSaveFileEnvelope,
} from '@insimul/core/save-envelope';
// The village-state save (PL.native-village-save-rows; core's P1.core and
// PL.core-save-conversations-projection): the save.village.* rows.
import {
	CONVERSATION_MS_MAX,
	CONVERSATION_MS_MIN,
	CONVERSATION_RECORD_KEYS,
	CONVERSATION_ROW_KEYS,
	GAME_STATE_VERSION,
	PLAYER_AGENT_LOCAL_ID,
	POSITION_FRAME_SLOT,
	RUNTIME_SLOT,
	VILLAGER_SLOTS,
	WEATHER_BLOCK_MEMBERS,
	WEATHER_DIRECTOR_KEYS,
	WEATHER_EXTENSION_KEY,
	agentCurie,
	checkSaveOwnership,
	checkVillageSave,
	conversationRecordsOf,
	conversationRowsOf,
	conversationTimestampOf,
	epochMsOfConversationTimestamp,
	positionFrameOf,
	readConversationRecords,
	readRuntimeSave,
	readVillageSave,
	readWeatherBlock,
	restoreWeatherFromSave,
	runtimeLabel,
	saveBelongsTo,
	saveRuntimeOf,
	timeStateOf,
	totalHoursOf,
	weatherSaveState,
	writeVillageSave,
} from '@insimul/core/save-file-game-state';
import { BLACKBOARD_EXTENSION_KEY } from '@insimul/core/ai/blackboard';
// The runtime save and a save written inside an interior (PL.native-runtime-save-rows; core's
// PL.core-load-refused-message, PL.core-load-refusal-codes and PL.core-interior-save-state): the
// save.runtime.* and save.interior.* rows. Never `runtime-save-corpus` or `interior-save-corpus`,
// core's corpus runners: the rows call the class and the functions, and
// tests/runtime_save_corpus.cpp is the runner here.
import { RuntimeSave } from '@insimul/core/runtime-save';
import {
	DEFAULT_INTERIOR_FLOOR_HEIGHT_M,
	INTERIOR_LOAD_NOTES,
	INTERIOR_POSITION_TOLERANCE_M,
	interiorExtentOf,
	interiorFramePoint,
	interiorLayoutOf,
	interiorLoadOf,
	isInteriorFramePoint,
	layoutSeedOf,
	readInteriorState,
	statedInteriorState,
} from '@insimul/core/props/interior-save';

// ── in-game UI view-models ────────────────────────────────────────────────────
import { DEFAULT_NOTIFICATION_LIFETIME, KIND_COLOR, Notifications } from '@insimul/core/ui/notifications';
// The HUD shell's other view-models (P2; PL.native-hud-rows, U143(2)): the history log
// behind the HUD feed, the compass and the minimap. Never `ui/hud-corpus`, core's corpus
// runner: the rows call the models, and tests/ui_hud_corpus.cpp is the runner here.
import { NOTIFICATION_HISTORY_MAX, NotificationLog } from '@insimul/core/game-engine/logic/NotificationStore';
import {
	COMPASS_MIN_DISTANCE_M,
	COMPASS_POINTS,
	DEFAULT_COMPASS_SPAN_DEG,
	DEFAULT_NORTH_YAW,
	compassCardinal,
	compassHeading,
	compassView,
	stripRelative,
	worldCompassView,
	worldNorth,
} from '@insimul/core/ui/compass-model';
import { MINIMAP_FEED_OWNED, MINIMAP_MARKER_TYPES, MinimapModel } from '@insimul/core/ui/minimap-model';
import { DEFAULT_MENU_TABS, PauseMenuModel } from '@insimul/core/ui/pause-menu-model';
import { QuestJournalModel } from '@insimul/core/ui/quest-journal-model';
import { SLOT_MESSAGES, SaveSlotModel, loadRefusalMessage, slotOutcomeOfLoadRefusal } from '@insimul/core/ui/save-slot-model';
import { LoadingScreenModel } from '@insimul/core/ui/loading-screen-model';
import { TradeModel } from '@insimul/core/ui/trade-model';

// ── quests: completion, markers, waypoints ────────────────────────────────────
import { QuestCompletionEngine } from '@insimul/core/game-engine/logic/QuestCompletionEngine';
import {
	MARKER_STYLES,
	hasActiveQuest,
	selectLocationMarker,
	selectNpcMarker,
} from '@insimul/core/game-engine/logic/QuestMarkerService';
import { extractObjectiveMarkers } from '@insimul/core/game-engine/logic/QuestMinimapMarkers';
import { DynamicQuestWaypointDirector } from '@insimul/core/game-engine/logic/DynamicQuestWaypointDirector';
// The quest lifecycle host contract (P3.core; PL.native-quest-lifecycle-rows, U143(2)):
// offer -> accept -> events -> complete -> reward, as fact deltas, for the quest.lifecycle.*
// rows. Never `quests/quest-corpus`, core's corpus runner: the rows call the lifecycle, and
// tests/quests_lifecycle_corpus.cpp is the runner here.
import {
	DEFAULT_QUEST_PLAYER,
	QUEST_COMPLETION_CRITERIA_TYPES,
	QUEST_HOST_EVENT_DISPATCH,
	QUEST_LIFECYCLE_OPS,
	QUEST_LIFECYCLE_PREDICATES,
	QUEST_LIFECYCLE_REFUSALS,
	QUEST_LIFECYCLE_STATUSES,
	createQuestLifecycle,
} from '@insimul/core/quests/quest-lifecycle';

// ── world: clock and weather ──────────────────────────────────────────────────
import { GameTimeManager } from '@insimul/core/game-engine/logic/GameTimeManager';
import { WeatherDirector } from '@insimul/core/game-engine/logic/WeatherDirector';
import {
	climateFromIR,
	initialWeatherState,
	runWeather,
	weatherIssues,
	weatherTuningFromIR,
	weatherView,
} from '@insimul/core/weather/weather';
import { weatherClimateFacts, weatherDelta } from '@insimul/core/weather/weather-facts';

// ── camera movement (PL.native-camera-movement, U95(5); core's PL.movement-contract
// and PL.movement-followups) ──────────────────────────────────────────────────
// Core's movement contract: what a lens hides, what blocks a side view's strip, a
// building's solid from the IR, how the move input maps per mode, the run, and the
// slope and step limits. The rules module only (core's PL.movement-prose-split):
// `camera/movement-contract` re-exports it with `camera/movement-prose`, the frozen
// prose tables no row reads (~3 KB of bundle), and `camera/movement-corpus`'s
// comparator import would bring core's save-file code into the bundle
// (vendor-core-bundle.mjs UNBUNDLED_CORE_MODULES refuses that).
import {
	BUILDING_STOREY_M,
	MOVEMENT_SOLID_KINDS,
	PLAYER_GAIT,
	PLAYER_GROUND,
	buildingSolidOf,
	movementModeTable,
	playerMove,
	sideViewBlockers,
	sightOccluders,
	slopeAtRest,
	slopeResponse,
	stepResponse,
} from '@insimul/core/camera/movement-rules';

// ── camera modes, the running camera and the control table (PL.native-camera-mode-rows,
// U241(2), U243(3); core's P7.core) ────────────────────────────────────────────
// Which of core's six modes a game is seen through and which the player may switch
// to (`selectCamera`, `selectGameCamera`), each mode's numbers with a game's
// overrides (`resolveCameraParameters`), the field of view on a screen, the running
// camera (`startCameraSession`, `stepCameraSession`: the toggle, a setting, photo
// mode, the dialogue framing) and the control bindings it frames (`CONTROL_BINDINGS`,
// `actionForControl`, `controlBindingConflicts`). Never `camera/camera-corpus`: its
// comparator import is the save-file code UNBUNDLED_CORE_MODULES refuses.
import {
	CAMERA_MODE_PARAMETERS,
	CAMERA_OVERRIDE_FIELDS,
	CAMERA_TRANSITION,
	DIALOGUE_FRAMING,
	horizontalFovDeg,
	resolveCameraParameters,
	verticalFovDeg,
} from '@insimul/core/camera/camera-modes';
import {
	BODY_VIEW_MODES,
	PHOTO_MODE_CAMERA,
	selectCamera,
	selectGameCamera,
	startCameraSession,
	stepCameraSession,
} from '@insimul/core/camera/camera-select';
import {
	CONTROL_BINDINGS,
	CONTROL_BINDING_DEPARTURES,
	CONTROL_CONTEXTS,
	GAMEPAD_CONTROLS,
	KEYBOARD_MAP_CHORDS,
	KEY_MODIFIERS,
	actionForControl,
	controlBindingConflicts,
} from '@insimul/core/game-engine/logic/KeyboardMap';

// ── the place and the ground underfoot read from the World IR (PL.native-ground-row,
// U97(3); core's PL.ground-from-ir, U94(5)) ─────────────────────────────────────
// Core states how a host reads, from the IR it holds, where its listener is
// (`placeAt`) and what is under the foot (`groundSurfaceAt`), and the step that
// makes (`footstepAt`). The reading module and the footstep table's default only,
// never `audio/ground-corpus`, whose comparator import is the save-file code
// UNBUNDLED_CORE_MODULES refuses.
import {
	GROUND_SURFACE_KIND_DEFAULTS,
	GROUND_SURFACE_KIND_FALLBACK,
	GROUND_TIERS,
	footstepAt,
	groundSurfaceAt,
	placeAt,
} from '@insimul/core/audio/ground-from-ir';
// The step clock (PL.native-step-clock-row, U122(1)): core's `stepFootsteps` and the
// constants it steps by, from the same module; never `audio/audio-cues-corpus`, whose
// comparator import is the save-file code UNBUNDLED_CORE_MODULES refuses.
import {
	DEFAULT_FOOTSTEP_SURFACE,
	GAIT_FOOTSTEPS,
	INITIAL_FOOTSTEP_STATE,
	SURFACE_FOOTSTEPS,
	stepFootsteps,
} from '@insimul/core/audio/footsteps';

// ── survival: the needs, the HUD bars and stamina (P9c; PL.native-survival-rows,
// U106(1); core's P9c.core and PL.core-survival-rules) ────────────────────────────
// Core's P9c logic, one function per row: the needs (`survival/needs`), the HUD
// bars over them and the stamina meter (`survival/survival-hud`), what runs
// (`survival/survival-systems`), the stamina meter (`stamina/stamina`) and its
// decision layer (`StaminaPool`). Never `survival/systems-corpus`, core's corpus
// runner: the rows are what a binding calls, and tests/survival_corpus.cpp drives
// the corpus through them the way that runner drives core.
import {
	advanceSurvival,
	applyNeedModifier,
	consumeForNeeds,
	initialSurvival,
	performSurvivalAction,
	readSurvivalBlock,
	removeNeedModifier,
	restoreNeed,
	setEnvironmentTemperature,
	setSurvivalEnabled,
	survivalFromSave,
	survivalSaveBlock,
	survivalTuningFromIR,
	useItemForNeeds,
} from '@insimul/core/survival/needs';
import { initialSurvivalHud, reduceStaminaHud, reduceSurvivalHud, survivalHudView } from '@insimul/core/survival/survival-hud';
import { survivalSystemsRunning } from '@insimul/core/survival/survival-systems';
import { regenerateStamina, spendStamina, staminaRestClock, staminaStateOf, staminaTuningFromIR } from '@insimul/core/stamina/stamina';
import { StaminaPool } from '@insimul/core/game-engine/logic/StaminaPool';

// ── traversal: the planner, vehicles, fast travel and ground seating — the
// stateless kernels (P9e; PL.native-traversal-rows slice 1, U106(1); core's
// P9e.core) ────────────────────────────────────────────────────────────────────
// Core's P9e kernels, one function per row: the link graph (`traversal/traversal`:
// affordances, cost, routes; its graph facts from `traversal/traversal-facts`), the
// three vehicle verbs (`traversal/vehicles`, `traversal/vehicle-facts`), fast travel
// (`traversal/fast-travel`, `traversal/fast-travel-facts`) and ground seating
// (`ground-seating/ground-seat`). Never `traversal/systems-corpus`, core's corpus
// runner: tests/traversal_corpus.cpp drives the corpora through these rows the way
// that runner (and core's traversal-corpus test) drives core. The stateful layers
// (TraversalPlanner, VehicleRegistry, FastTravelDirector, personal vehicles and the
// save block) are slice 2's.
import {
	DEFAULT_TRAVERSAL_TUNING,
	bestAffordance,
	findRoute,
	resolveAffordances,
	traversalLinksFromIR,
	traversalTuningFromIR,
} from '@insimul/core/traversal/traversal';
import { traversalGraphFacts } from '@insimul/core/traversal/traversal-facts';
import {
	VEHICLE_VERBS,
	applyVehicleVerb,
	isAnothersVehicle,
	resolveVehicleVerb,
	vehicleActions,
	vehicleSeats,
	vehiclesFromIR,
} from '@insimul/core/traversal/vehicles';
import { vehicleModeFact, vehicleStateDelta, vehicleStateFacts } from '@insimul/core/traversal/vehicle-facts';
import { fastTravelCeiling, fastTravelHours, fastTravelTuningFromIR, planFastTravel } from '@insimul/core/traversal/fast-travel';
import { discoveryDelta, fastTravelArrivalDelta } from '@insimul/core/traversal/fast-travel-facts';
import {
	drawnGround,
	footprintPoints,
	groundSeatTuning,
	initialSeat,
	movedSideways,
	retargetSeat,
	seatOffsetAt,
	seatTarget,
	standSeat,
	unseat,
} from '@insimul/core/ground-seating/ground-seat';

// ── traversal: the stateful layers (P9e; PL.native-traversal-rows slice 2, U106(1)) ──
// Core's three decision layers wired as core's doc (docs/traversal-systems.md §1, §8)
// wires them — a `TraversalPlanner` over the shared `StaminaPool`, a `VehicleRegistry`
// whose driver it follows on `traversal_completed`, a `FastTravelDirector` over the
// same planner with a clock — plus the personal vehicles (`personal-vehicles`), the
// lent-mode record (`mode-lending`) and the save block (`traversal-save`). Never
// `traversal/systems-corpus`, core's corpus runner: tests/traversal_corpus.cpp drives
// session.json, mounts.json and save.json through these rows as that runner drives core.
import { TraversalPlanner } from '@insimul/core/game-engine/logic/TraversalPlanner';
import { VehicleRegistry } from '@insimul/core/game-engine/logic/VehicleRegistry';
import { FastTravelDirector } from '@insimul/core/game-engine/logic/FastTravelDirector';
import { ANIMATION_INTENTS, MOVEMENT_STANCES, MOVEMENT_URGENCIES } from '@insimul/core/game-engine/host-contracts';
import {
	cyclePersonalVehicle,
	dismountPersonalVehicle,
	initialPersonalVehicles,
	mountPersonalVehicle,
	personalPace,
	personalVehicleLabel,
	personalVehicleModes,
	personalVehicleSaveRows,
	personalVehiclesFromSave,
	personalVehicleTuning,
} from '@insimul/core/traversal/personal-vehicles';
import { canonicalLent, lendMode, personalLender, returnMode, vehicleLender } from '@insimul/core/traversal/mode-lending';
// `loadVehicleLayers` (core's PL.core-vehicle-rules, U106(3)): what a load does to the world vehicles and the
// riders, in a session that runs traversal (the block's) and in one that runs the vehicles pack alone (none).
import { TRAVERSAL_EXTENSION_KEY, loadVehicleLayers, readTraversalBlock, traversalBlockOf, traversalSaveBlock } from '@insimul/core/traversal/traversal-save';
// The rider's intent (core's PL.core-ride-intent, 844020e, U106(4); bound here by PL.native-bundle-core):
// the `traversal.rider.*` rows and the session's `riderIntent` and `riders` ops.
import { bodyIntent, riderIntent, riderPostureOf, vehicleRiderIntents } from '@insimul/core/traversal/rider-intent';

// ── headless builds (P10; PL.native-headless-build, U106(1), U107) ────────────
// Core's headless build contract (P10.core: src/build/headless-build.ts, doc
// docs/headless-build.md): a build request's refusals or plan, the result and
// progress checkers with E6's summaries, the size and line formats, the credential
// scan (with the stand-in a credential key takes in a field path and the words a
// hidden detail is replaced by) and the two case folds the out-dir rules compare
// under. Never `build/headless-build-corpus`, core's corpus runner (it carries the
// village-state comparator, which the bundle leaves out): tests/build_corpus.cpp
// drives conformance/build/headless.json through these rows as that runner drives
// core, expanding its `<<secret:NAME>>` markers itself.
import {
	BUILD_ARTEFACT_KINDS,
	BUILD_CONFIGURATIONS,
	BUILD_CROSS_DESKTOP_ENGINES,
	BUILD_DEFAULT_TIMEOUT_SECONDS,
	BUILD_ENGINE_PLATFORMS,
	BUILD_ENGINE_RESERVED_DIRS,
	BUILD_FAILURE_STEPS,
	BUILD_HIDDEN_DETAIL,
	BUILD_HOST_OSES,
	BUILD_MAX_TIMEOUT_SECONDS,
	BUILD_NOTE_CODES,
	BUILD_PLATFORMS,
	BUILD_PLATFORM_LABELS,
	BUILD_PLATFORM_TITLES,
	BUILD_PRIMARY_ARTEFACT,
	BUILD_PROGRESS_ISSUE_CODES,
	BUILD_PROGRESS_SCHEMA,
	BUILD_REFUSAL_CODES,
	BUILD_REQUEST_PLATFORMS,
	BUILD_REQUEST_SCHEMA,
	BUILD_RESULT_ISSUE_CODES,
	BUILD_RESULT_SCHEMA,
	BUILD_SECRET_KEY_STAND_IN,
	BUILD_STATUSES,
	BUILD_STEPS,
	buildProgressLine,
	buildResultLine,
	checkBuildProgress,
	checkBuildResult,
	compareCodeUnits,
	findSecrets,
	foldPathCaseMacos,
	foldPathCaseWindows,
	formatBuildSize,
	isInsideDir,
	isInsideDirFolded,
	isPrimaryArtefactFor,
	isSecretKey,
	looksLikeSecret,
	planBuild,
	projectPathProblem,
	resolveBuildPlatform,
} from '@insimul/core/build/headless-build';
import { SYSTEM_PACKS_LOCK_SCHEMA } from '@insimul/core/system-packs/schema';
// What a headless build log redacts (core's PL.core-build-log-redaction, 8b77f2c;
// U115(11), U49(3); bound here by PL.native-build-redact-rows, U120): core's line
// rule and its log rule, nothing re-stated. Never `build/build-log-redaction-corpus`
// (core's runner): tests/build_log_redaction_corpus.cpp drives
// conformance/build/log-redaction.json through the two rows, expanding its markers.
import { redactBuildLog, redactBuildLogLine } from '@insimul/core/build/build-log-redaction';

// ── progression and skill trees (P9i; PL.native-progression-rows, U106(7)) ────
// Core's P9i logic (P9i.core: src/progression/, docs/progression-systems.md): the
// gamification tracker (XP, levels and tiers, the XP tables, achievements, daily
// challenges and streaks), the feature modules (definitions, verdicts, resolution,
// proficiency, adaptive difficulty, the quest difficulty adjustment) and the
// `progression` save block's reader, builder and writer; and core's skill trees
// (src/skills/: advancement, unlocks, effects, the drawn tree and its facts) with
// the decision layer over them (game-engine/logic/SkillProgression). One core
// function per row. Never `progression/systems-corpus`, core's corpus runner:
// tests/progression_corpus.cpp drives core's corpora through these rows as that
// runner (and core's skills-corpus test) drives core.
import {
	ACHIEVEMENTS,
	GAMIFICATION_TUNING,
	applyGamification,
	dailyChallengeView,
	dailyTemplateIndex,
	emptyGamification,
	gamificationView,
	levelForXp,
	levelProgressPermille,
	levelTier,
	nextLevelXp,
	previousDateKey,
	streakMultiplierTenths,
	streakXp,
	xpEventTable,
} from '@insimul/core/progression/gamification';
import {
	FEATURE_MODULE_DEFINITIONS,
	FEATURE_MODULE_VERDICTS,
	adjustDifficulty,
	applyAdjustment,
	bundleModuleConfigs,
	difficultyParams,
	difficultyTiers,
	performanceRecords,
	performanceScore,
	proficiencyOf,
	proficiencyTiers,
	resolveFeatureModules,
} from '@insimul/core/progression/feature-modules';
import { progressionBlockOf, progressionSaveBlock, readProgressionBlock } from '@insimul/core/progression/progression-save';
import { getDefaultModulesForGenre } from '@insimul/core/feature-modules/genre-bundles';
import {
	maxLevelOf,
	nodeCost,
	nodeDepth,
	nodeRequirements,
	resolveAdvance,
	resolveUnlock,
	skillDefinitionsFromIR,
	skillTreesFromIR,
	skillTuningFromIR,
	treesFundedBy,
	xpForLevel,
} from '@insimul/core/skills/skills';
import { modifierOf, permittedThings, skillModifiers, unlockedActions, withSkillModifiers } from '@insimul/core/skills/skill-effects';
import { buildSkillView } from '@insimul/core/skills/skill-view';
import { skillTreeFacts } from '@insimul/core/skills/skill-facts';
import { DOMAIN_SKILL_TREES } from '@insimul/core/skills/domain-trees';
import { SkillProgression } from '@insimul/core/game-engine/logic/SkillProgression';
// The skill KB that sees the live facts (core's PL.core-skill-kb-live-facts and
// PL.core-skill-kb-rule-head-facts, src/progression/skill-kb.ts): which of a save's
// prologFacts a skill KB holds, the program a recomposing host consults, and core's
// reference session that layers asserts and retracts and recomposes on a load.
import { SkillKbSession, composeSkillKbProgram, skillKbLiveFactsOf, skillKbLoadJson } from '@insimul/core/progression/skill-kb';
// The skill session's KB (`skill.create { kb }`) is a native Trealla KB, through the
// same seam core's own `prolog-engine` import resolves to in this bundle.
import { createPrologEngine } from './host-prolog-engine.js';

// ── genre and module activation ───────────────────────────────────────────────
import { CAMERA_MODES, DEFAULT_GENRE_ID, GENRE_IDS, getAllGenres } from '@insimul/core/game-genres/registry';
import { RECIPE_GENRE_BINDINGS, RECIPE_IDS } from '@insimul/core/game-genres/recipes';
import { GenreResolutionError, normalizeCameraMode, resolveGameGenre, resolveGenre } from '@insimul/core/game-genres/resolution';
import {
	activeModulesForWorld,
	moduleActivationTable,
	resolveActiveModules,
	resolveWorldActivation,
} from '@insimul/core/modules/module-activation';
import { PREDICATE_PACK_AREAS, PREDICATE_PACKS } from '@insimul/core/prolog/predicate-packs';

// ── the genre HUD, the rules panel and the mechanic runtime (P9a) ─────────────
// Core's own JSON boundaries for its P9a corpora: `runGenreHudOp` /
// `runRulesPanelOp` answer a `conformance/ui/{genre-hud,rules-panel}-cases.json`
// case in exactly the shape the file pins, and `runMechanicRuntimeCase` replays a
// `conformance/modules/mechanic-runtime.json` case over `createMechanicRuntime`.
// `MECHANIC_STEP_OPS` is core's own list of the step ops that runner applies
// (its `MechanicStep` union as data, held to the union by core's type check).
import { GENRE_HUD_OPS, runGenreHudOp } from '@insimul/core/ui/genre-hud-corpus';
import { RULES_PANEL_OPS, runRulesPanelOp } from '@insimul/core/ui/rules-panel-corpus';
import { MECHANIC_STEP_OPS, runMechanicRuntimeCase } from '@insimul/core/game-engine/mechanic-runtime-corpus';

// ── save slots, Continue, autosave and quick save (P1.core-slots, U83(1)) ─────
// Core's `SaveSlotsSession`: the engine-neutral logic around one save format
// (which slot a request goes to, what is refused, the rows and Continue, when an
// autosave is due, the indicator). It does no I/O; the host does the I/O each
// step's `effect` names and answers with `finished`.
import { SAVE_SLOTS_DEFAULTS, SaveSlotsSession } from '@insimul/core/save-slots';
// The bare save indicator (PL.native-indicator-row; U132(1), U133(1)): core's
// own three functions over its plain-data `SaveIndicator`, for a host that shows
// the indicator without a session (`conformance/saves/slots.json`'s `indicator`
// op). Already bundled with the session; the `saves.indicator.*` rows call these
// and decide nothing.
import {
	HIDDEN_SAVE_INDICATOR,
	SAVE_INDICATOR_STATES,
	advanceSaveIndicator,
	saveIndicatorView,
	showSaveIndicator,
} from '@insimul/core/ui/save-indicator-model';

// ── the title screen, the tutorial quest and the onboarding (P8.core; PL.native-title-rows, U92(1)) ──
// Core's title menu over the save slots (`titleMenu`, `chooseTitleEntry`), the
// tutorial quest (`TutorialQuestSystem`) and the onboarding flow built on it
// (`OnboardingManager`). The `ui.titleFlow.*`, `ui.tutorial.*` and
// `ui.onboarding.*` rows call these and decide nothing, so an engine drops its
// own copy (Unreal's interim `Portable/InsimulTitleFlow` and
// `Portable/InsimulTutorialQuest`, U92(1)) for them. From the corpus runners
// come only what a host needs beside the models: the ops and steps the corpora
// name (for the contract rows), core's bindings-as-changes reading
// (`corpusBindings`) and the tutorial state the corpus records
// (`tutorialStateJson`), so neither is restated here.
import { DEFAULT_GAME_TITLE, TITLE_ENTRIES, TITLE_ENTRY_LABELS, TITLE_MESSAGES, chooseTitleEntry, titleMenu } from '@insimul/core/ui/title-flow';
import { TITLE_FLOW_OPS, TITLE_FLOW_STEPS } from '@insimul/core/ui/title-flow-corpus-host';
import { GameEventBus } from '@insimul/core/game-engine/logic/GameEventBus';
import {
	TUTORIAL_ASSESSMENT_OBJECTIVE,
	TUTORIAL_OBJECTIVES,
	TutorialQuestSystem,
	buildTutorialObjectives,
} from '@insimul/core/game-engine/logic/TutorialQuestSystem';
import { ONBOARDING_FLOWS, OnboardingManager } from '@insimul/core/game-engine/logic/OnboardingManager';
import {
	ONBOARDING_STEPS,
	TUTORIAL_CORPUS_T0,
	TUTORIAL_OPS,
	TUTORIAL_RUN_STEPS,
	corpusBindings,
	tutorialStateJson,
} from '@insimul/core/quests/tutorial-corpus-host';
// The tutorial's save block (core's PL.tutorial-progress-save, U97(4);
// PL.native-tutorial-save, U99(1)): `readTutorialBlock` reads a stored
// `currentState.extensions.tutorial` exactly as core's load does, so the create
// rows take saved progress only in the shape core's save writes, and the
// contract states the block's key and members from core's constants. The module
// imports only a type, so it brings no save-file code into the bundle.
import { TUTORIAL_BLOCK_MEMBERS, TUTORIAL_EXTENSION_KEY, readTutorialBlock } from '@insimul/core/quests/tutorial-save';

// ── props, interiors and the inventory panel (P6.core; PL.native-props-rows, U89(2)) ──
// Core's P6 logic (core 31764b1 onward): containers (access, unlock, the deposit
// gate, location, respawn), documents (`documentOf`, `paginateText`, the reader
// panel's `DocumentReader`), doors (the door, its prompt, the enter X / exit to Y
// handoff), the notice board (`NoticeBoard`) and the notices a settlement posts
// (`generateSettlementNotices`), and the inventory panel's `InventoryViewModel`.
// The rows call these and decide nothing, so an engine drops its own copy
// (Unreal's interim `Portable/InsimulProps`, U89(2)) for them. The constants are
// imported for `props.contract`, which answers the tables core's P6 corpora state.
import {
	CONTAINER_ACCESS_STATES,
	CONTAINER_REFUSALS,
	CONTAINER_UNLOCK_RESULTS,
	DEFAULT_CONTAINER_CAPACITY,
	containerMoveRefusal,
	containerRespawnDue,
	containersAtLocation,
	containerView,
	unlockContainer,
} from '@insimul/core/props/containers';
import {
	DEFAULT_CHARS_PER_PAGE,
	DEFAULT_QUIZ_XP,
	DOCUMENT_KINDS,
	DOCUMENT_QUIZ_XP,
	DOCUMENT_READER_ACTIONS,
	DOCUMENT_READER_PHASES,
	DOCUMENT_REFUSALS,
	DocumentReader,
	documentOf,
	paginateText,
} from '@insimul/core/props/documents';
import {
	DOOR_ACTIONS,
	DOOR_PROMPT_RADIUS_M,
	DOOR_REFUSALS,
	DOOR_STANDOFF_M,
	DOOR_STATES,
	doorPrompt,
	doorStep,
	doorView,
} from '@insimul/core/props/doors';
import {
	NOTICE_BOARD_ACTIONS,
	NOTICE_BOARD_REFUSALS,
	NOTICE_FLUENCY_THRESHOLDS,
	NOTICE_HOOK_STATES,
	NoticeBoard,
} from '@insimul/core/props/notice-board';
import { generateSettlementNotices } from '@insimul/core/game-engine/logic/NoticeGenerator';
import {
	INVENTORY_DEFAULT_TYPE_COLOR,
	INVENTORY_EMPTY_MESSAGES,
	INVENTORY_EQUIPPED_NAME_COLOR,
	INVENTORY_FILTERS,
	INVENTORY_PINNED_GROUP,
	INVENTORY_PLAIN_BORDER,
	INVENTORY_RARITY_COLORS,
	INVENTORY_RARITY_ORDER,
	INVENTORY_SLOT_LABELS,
	INVENTORY_TYPE_COLORS,
	INVENTORY_USABLE_TYPES,
	InventoryViewModel,
	inventoryEntryId,
	inventoryItemName,
} from '@insimul/core/ui/inventory-model';

// ── where a pick-up is put down (PL.pickup-placement; PL.native-pickup-settle, U91(2), U89(3)) ──
// Core's pick-up placement (core ac229a7 onward, src/props/pickup-placement.ts):
// the authored spot settled clear of props, buildings, plants by their trunk,
// containers, roads, doors, villagers and the pick-ups settled before it, or
// refused with a code; the search pattern it walks; how clear a spot is. Data in,
// decision out, in core's metres on its ground plane (x, z). The `props.pickups.*`
// rows call these and decide nothing, so an engine drops its own settle (Unreal's
// interim one in InsimulVillageProps, U89(3)) for them. The constants are imported
// for `props.contract`, which answers the tables core's pick-up corpus states.
import {
	PICKUP_APPROACH_HEADINGS,
	PICKUP_APPROACH_PROBES_M,
	PICKUP_CLEARANCE_KINDS,
	PICKUP_CLEARANCE_M,
	PICKUP_CONTAINER_CLEARANCE_M,
	PICKUP_CONTAINER_RADIUS_M,
	PICKUP_CULL_RADIUS_M,
	PICKUP_DOOR_CLEARANCE_M,
	PICKUP_DOOR_RADIUS_M,
	PICKUP_GROUND_COVER_M,
	PICKUP_GROUND_KINDS,
	PICKUP_GROUND_PIECE_HALF_M,
	PICKUP_MOVED_M,
	PICKUP_NAV_SNAP_M,
	PICKUP_NOTHING_NEAR_M,
	PICKUP_OBSTACLE_KINDS,
	PICKUP_PLACEMENT_DEVIATIONS,
	PICKUP_PLACEMENT_FRAMES,
	PICKUP_PLACEMENT_REFUSALS,
	PICKUP_PLANT_ARCHETYPE_MARKS,
	PICKUP_PLANT_ENTITY_KINDS,
	PICKUP_RING_ARC_M,
	PICKUP_RING_MAX_POINTS,
	PICKUP_RING_MIN_POINTS,
	PICKUP_RING_STEP_M,
	PICKUP_ROAD_CLEARANCE_M,
	PICKUP_ROAD_DEFAULT_WIDTH_M,
	PICKUP_ROAD_POINT_SQ_M2,
	PICKUP_SEARCH,
	PICKUP_SEARCH_RADIUS_M,
	PICKUP_SPACING_M,
	PICKUP_STAND_HIGH_M,
	PICKUP_STAND_LOW_M,
	PICKUP_STATIC_CLEARANCE_M,
	PICKUP_STATIC_KINDS,
	PICKUP_TREE_HEIGHT_M,
	PICKUP_TRUNK_FRACTION,
	PICKUP_TRUNK_MAX_M,
	PICKUP_TRUNK_MIN_M,
	PICKUP_VILLAGER_CLEARANCE_M,
	PICKUP_VILLAGER_RADIUS_M,
	pickupClearance,
	pickupSearchPattern,
	pickupSearchRing,
	settlePickup,
	settlePickups,
} from '@insimul/core/props/pickup-placement';

// ── what the interact key does by a prop (PL.examine-props; PL.native-interact-target, U94(3)) ──
// Core's interact rule (core 2158b08 onward, src/props/interactables.ts): each
// stated prop's one meaning (open the notice board, read a sign, examine, or not
// offered), what reading and examining say and raise, which sign the notice board
// is posted on, and the ONE thing a press of E acts on where the player stands
// (an open panel closes; else the nearest action — talk, pick-up, container,
// board, door; only with none in range the nearest sign or examined prop). Data
// in, decision out, in core's metres on its ground plane (x, z). The
// `props.interactables.*` rows call these and decide nothing, so an engine drops
// its own copy (Unreal's interim `IsSign`, `IsOfferedProp`, `PropNoun`,
// `PropToInteract`, `PropPrompt`, `InteractWithProp` and the board-sign search)
// for them. The constants are imported for `props.contract`, which answers the
// tables core's interactables corpus states.
import {
	INTERACT_ACTIONS,
	INTERACT_ACTION_TIER,
	INTERACT_DEVIATIONS,
	INTERACT_FLOOR_BAND_M,
	INTERACT_INTERIOR_ACTIONS,
	INTERACT_LOOK_TIER,
	INTERACT_PRESS_PRECEDENCE,
	INTERACT_PRESS_SOURCES,
	INTERACT_RANGES_M,
	INTERACT_REFUSALS,
	INTERACT_VEHICLE_TIER,
	PROP_ACTIONS,
	PROP_NOT_OFFERED_ARCHETYPES,
	PROP_NOT_OFFERED_REASONS,
	PROP_SIGN_ARCHETYPES,
	interactTarget,
	interactWithProp,
	noticeBoardHost,
	propInteraction,
	propNoun,
	resolveInteractPress,
} from '@insimul/core/props/interactables';
// One E press, one object (core's PL.core-interact-pick-precedence, U118(4)): the
// language world's examine pick, which a press weighs against the target above.
import { EXAMINE_RANGE, examinePick } from '@insimul/core/language-learning/prompt-selector';

// ── where a world vehicle is parked (PL.native-vehicle-rows, U128, U115; core's PL.core-vehicle-rules, U106(3)) ──
// Core's parking rule (src/props/vehicle-placement.ts): the street spot a world vehicle nobody drives stands at by its
// place, in three tiers, or a refusal (`no-open-spot` with the spot an engine that still draws it draws it at, or
// `bad-place`), and the street search's probe points. Data in, decision out, in core's metres on its ground plane
// (x, z). The `props.vehicle.*` rows call these and decide nothing, so an engine drops its own copy of
// `parkVehicle` / `vehicleStreetProbes` (Unreal's interim `Portable/InsimulVehicleRules`) for them. The constants,
// tiers, refusals and deviations are imported for `props.vehicle.contract`. Never
// `props/vehicle-placement-corpus`, core's corpus runner: its comparator import is the save-file code
// UNBUNDLED_CORE_MODULES refuses.
import {
	VEHICLE_PARKING_DEVIATIONS,
	VEHICLE_PARKING_REFUSALS,
	VEHICLE_PARK_BODY_HIGH_M,
	VEHICLE_PARK_BODY_LOW_M,
	VEHICLE_PARK_BODY_RADIUS_M,
	VEHICLE_PARK_FALLBACK_M,
	VEHICLE_PARK_FOOTPRINT_MARGIN_M,
	VEHICLE_PARK_HEADINGS,
	VEHICLE_PARK_MIN_FROM_PLACE_M,
	VEHICLE_PARK_REACH_M,
	VEHICLE_PARK_REACH_MARGIN_M,
	VEHICLE_PARK_RINGS_M,
	VEHICLE_PARK_SLOT_CLEAR_M,
	VEHICLE_PARK_SNAP_DIRECTIONS,
	VEHICLE_PARK_SNAP_M,
	VEHICLE_PARK_SNAP_STEP_M,
	VEHICLE_PARK_STANDS,
	VEHICLE_PARK_STAND_M,
	VEHICLE_PARK_TIERS,
	VEHICLE_PARK_VEHICLE_CLEAR_M,
	parkVehicle,
	parkVehicles,
	vehicleStreetProbes,
} from '@insimul/core/props/vehicle-placement';

// ── language learning (PL.native-language-rows, slice 1: U128, U118, U107(2)) ──
// Core's P9h language kernels: the language book and the player's CEFR facts, the
// language save block, the prompt selector (with the identification, naming and
// collection registers it reads), hover and its word key, and the chat metrics
// (with the difficulty monitor a chat's lines feed). Every rule is core's; the rows
// pass JSON state in and out (core's kernels are pure: a state in, a new state out).
// Core's corpus runner (`language-learning/systems-corpus`) is NOT imported.
import {
	BOOK_REFUSALS,
	CEFR_ORDER,
	ENCOUNTER_HALVES,
	ENCOUNTER_TYPES,
	FLUENCY_GAIN_MAX,
	FLUENCY_GAIN_MIN,
	FLUENCY_MAX,
	GRAMMAR_MASTERY_CORRECT_USES,
	GRAMMAR_WEAKNESS_MIN_ATTEMPTS,
	GRAMMAR_WEAKNESS_RATE,
	advanceBook,
	bookSummary,
	emptyBook,
	encounterOfEvent,
	findWord,
	fluencyGain,
	isWeak,
	masteryOf,
	recordConversation,
	recordEncounter,
	recordGrammar,
	setCefr,
	weakPatterns,
	wordView,
} from '@insimul/core/language-learning/progress';
import { extractPlayerCefrFromFacts, extractPlayerWeakDimensions } from '@insimul/core/prolog/player-language-state';
import {
	LANGUAGE_BLOCK_MEMBERS,
	LANGUAGE_BOOK_KEYS,
	LANGUAGE_EXTENSION_KEY,
	LANGUAGE_GRAMMAR_KEYS,
	LANGUAGE_IDENTIFICATION_KEYS,
	LANGUAGE_NAMING_KEYS,
	LANGUAGE_WORD_KEYS,
	languageBlockOf,
	languageSaveBlock,
	readLanguageBlock,
} from '@insimul/core/language-learning/language-save';
import {
	PROMPT_REFUSALS,
	answerPick,
	answerStandingQuiz,
	initialPrompts,
	pickTargetIds,
	promptOnPick,
	quizOnReach,
	standingPick,
} from '@insimul/core/language-learning/prompt-selector';
// Slice 3 (U128, U118, U107(2)): the rest of world-words.ts (knowledge collection's
// distractors, reach, seeded quiz and answer; object identification's grading, prompts,
// answers and quests; point and name; examine and read sign) and of reading-writing.ts
// (composition writing and listening comprehension).
import {
	COLLECTION_TUNING,
	IDENTIFICATION_TUNING,
	NAMING_TUNING,
	SIGN_ROLES,
	WORLD_WORD_REFUSALS,
	answerIdentification,
	answerQuiz,
	distanceScore,
	editDistance,
	examineNearest,
	fluencyTier,
	identificationPrompt,
	initialCollection,
	initialIdentification,
	initialNaming,
	isSignRole,
	nameableObjects,
	nearestObject,
	normalizeAnswer,
	objectsInReach,
	pointAt,
	questIdentification,
	quizDraw,
	raiseQuiz,
	registerNameable,
	registerTags,
	registerTargets,
	removeQuestTargets,
	seedDistractors,
	submitName,
} from '@insimul/core/language-learning/world-words';
import {
	COMMON_ENGLISH_WORDS,
	COMPOSITION_REFUSALS,
	HOVER_REFUSALS,
	LISTENING_PASS,
	STORY_MIN_LENGTH,
	addHints,
	compositionView,
	countWords,
	fallbackGrade,
	gradeListening,
	hoverDisplay,
	initialHover,
	isLikelyTarget,
	listeningChat,
	listeningPrompt,
	lookup as hoverLookup,
	registerListening,
	resolveLookup,
	seeWord,
	setMastery,
	submitComposition,
	tokenize,
} from '@insimul/core/language-learning/reading-writing';
import { stripWordEdges, wordKey } from '@insimul/core/language-learning/word-key';
import {
	CHAT_PERCENT_PER_WORD_PER_TURN,
	CHAT_REFUSALS,
	chatLine,
	chatLineWords,
	chatQuestUsages,
	chatTargetPercent,
	checkErrors,
	endChat,
	finishChat,
	hearChatGrammar,
	lineTokens,
	startChat,
} from '@insimul/core/language-learning/chat-metrics';
// Slice 2 (U128, U118, U107(2)): the vocabulary bank, its grammar tab, weakness analysis and the
// learning profile (bank-profile.ts); the rest of adaptation.ts (the struggle signals, NPC
// language modes and their directives, hint behaviour, quest filtering by band, band advancement,
// the frequency constraint); pronunciation.ts with the phonetic code it blends
// (language/phonetic-similarity.ts phoneticEncode).
import {
	CEFR_ADVANCEMENT,
	FREQUENCY_RANGES,
	HINT_BEHAVIOR,
	NPC_MODE_PERCENT,
	QUEST_POOL_SIZES,
	SCAFFOLDING_THRESHOLD,
	SCAFFOLDING_TURNS,
	SIGNAL_WEIGHTS,
	STRETCH_THRESHOLD,
	STRETCH_TURNS,
	TEXT_COMPLEXITY,
	cefrAdvancement,
	filterQuestsByCefr,
	frequencyDirective,
	hintBehavior,
	initialDifficulty,
	isWordMastered,
	modeDirective,
	npcAdaptation,
	npcHash,
	npcLanguageMode,
	recordTurn,
	scaffoldingDirective,
	showsVocabHint,
	struggleScore,
	struggleSignals,
} from '@insimul/core/language-learning/adaptation';
import {
	CARD_INTERACTIONS,
	DUE_LABEL,
	DUE_TONE,
	IMPROVEMENT_PERMILLE,
	LEARNING_HISTORY_STATUSES,
	MASTERY_LABELS,
	MASTERY_TONES,
	QUEST_CATEGORIES,
	SKILL_DIMENSIONS,
	SKILL_TO_CATEGORIES,
	VOCABULARY_SORTS,
	WEAKNESS_CONFIDENCE_PERMILLE,
	WEAKNESS_MAX,
	WEAKNESS_MIN_ATTEMPTS,
	WEAKNESS_MIN_RATE_PERMILLE,
	WEAKNESS_VOLUME_PERMILLE,
	analyzeWeaknesses,
	bankCards,
	bankCategories,
	grammarTab,
	halfUpPercent,
	learningHistory,
	learningProfile,
	rateOf,
	revealsMeaning,
	strongPatterns,
	weaknessPriority,
} from '@insimul/core/language-learning/bank-profile';
import {
	BASE_XP,
	CLOSE_THRESHOLD,
	PASS_SCORE,
	PHONETIC_WEIGHT,
	grade as pronunciationGrade,
	hintPenalty,
	listenAndRepeat,
	listenXp,
	normalizePhrase,
	scorePhrase,
	wordFeedback,
	wordSimilarity,
} from '@insimul/core/language-learning/pronunciation';
import { phoneticEncode } from '@insimul/core/language/phonetic-similarity';
// Slice 4 (U128, U118(10), U107(2)): real-time quest language feedback (quest-feedback.ts: the
// targets, the quest words, grammar corrections and objective accuracy, pronunciation, the
// milestones and the lifecycle sync), and the language quest types (quest-types/index.ts's
// registry with language-learning, business-scavenger-hunt and customer-service; the language
// objective and reward type maps; language/quest-templates.ts). Core's genre quest types
// (quest-types/genre-quests.ts) are PL.native-genre-rows'.
import {
	FEEDBACK_TYPES,
	GRAMMAR_DEFAULT_REQUIRED,
	GRAMMAR_OBJECTIVES,
	PATTERN_EXAMPLES_MAX,
	PRONUNCIATION_DEFAULT_REQUIRED,
	PRONUNCIATION_OBJECTIVES,
	RECENT_FEEDBACK_MAX,
	VOCABULARY_DEFAULT_REQUIRED,
	VOCABULARY_OBJECTIVES,
	correctUsage,
	grammarFeedback,
	grammarObjectiveComplete,
	lockedGrammar,
	lockedPronunciation,
	lockedVocabulary,
	pronunciationFeedback,
	questFeedback,
	questFeedbackDone,
	questLanguageTargets,
	syncLifecycle,
	useVocabulary,
	vocabularyHints,
} from '@insimul/core/language-learning/quest-feedback';
import {
	QUEST_TYPE_REGISTRY,
	getAllQuestTypes,
	getQuestTypeById,
	getQuestTypeForWorld,
	getQuestTypesForMixing,
	getQuestTypesForWorld,
	hasQuestType,
	mergeQuestTypes,
} from '@insimul/core/quest-types/index';
import { LANGUAGE_OBJECTIVE_TYPE_MAP, LANGUAGE_REWARD_TYPE_MAP } from '@insimul/core/quest-types/language-learning';
import { QUEST_TEMPLATES, getTemplatesByCategory, getTemplatesByDifficulty } from '@insimul/core/language/quest-templates';

// ── the genre systems (P9j): the puzzle (PL.native-genre-rows slice 1, U128, U115) ──
// The puzzle module's pure half (puzzle.ts: the definition a world gives, authored or
// generated, its facts, the world facts its riddles are answered from, the answer key and
// the choices), its decision layer (PuzzleDirector, over a KB that module activation
// builds: GamePrologEngine with genre 'puzzle', on this library's native Trealla seam),
// and its save block (puzzle-save.ts). `worldOf` is the genre corpora's world input (a
// committed slice by name, a slice with KB predicates or entity lists dropped, or an
// inline world), which core exports with its runner. The platformer (slice 2), the
// strategy game (slice 3) and the genre pieces (slice 4) follow.
import {
	DEFAULT_PUZZLE_MAX_ATTEMPTS,
	PUZZLE_TUNING,
	PUZZLE_WORLD_PREDICATES,
	generatePuzzle,
	puzzleAnswerKey,
	puzzleChoices,
	puzzleFacts,
	puzzleForWorld,
	puzzleFromIR,
	puzzleIssues,
	puzzleWorldFacts,
} from '@insimul/core/puzzle/puzzle';
import { PUZZLE_AREA, PUZZLE_AUTHORED_PREDICATES, PUZZLE_RELATIONS, PUZZLE_RUNTIME_PREDICATES } from '@insimul/core/puzzle/puzzle-predicates';
import {
	PUZZLE_ACTOR_KEYS,
	PUZZLE_BLOCK_MEMBERS,
	PUZZLE_EXTENSION_KEY,
	puzzleBlockOf,
	puzzleSaveBlock,
	readPuzzleBlock,
} from '@insimul/core/puzzle/puzzle-save';
import { PUZZLE_WRITTEN_PREDICATES, PuzzleDirector } from '@insimul/core/game-engine/logic/PuzzleDirector';
import { GamePrologEngine } from '@insimul/core/game-engine/logic/GamePrologEngine';
import { worldOf } from '@insimul/core/genre-systems/systems-corpus';

// ── the genre systems (P9j): the platformer (PL.native-genre-rows slice 2, U128, U115) ──
// The platformer module's pure half (course.ts: the course a world gives, authored or
// generated over its streets, homes and workplaces, the junction atoms and labels, the
// cheapest route, the level facts and the stars), its decision layer (PlatformerDirector,
// over a KB module activation builds: GamePrologEngine with genre 'platformer', which
// selects traversal too; movement is core's TraversalPlanner inside the director), and its
// save block (platformer-save.ts).
import {
	COMPASS_WORDS,
	DEFAULT_LEVEL_COUNT,
	DEFAULT_RUNNER_MODES,
	JUNCTION_SIDE_MIN_M,
	PLATFORMER_TUNING,
	courseForWorld,
	courseFromIR,
	courseGraph,
	courseLevelFacts,
	courseRoute,
	generateCourse,
	junctionAtom,
	junctionLabel,
	starsFor,
} from '@insimul/core/platformer/course';
import { PLATFORMER_AREA, PLATFORMER_AUTHORED_PREDICATES, PLATFORMER_RUNTIME_PREDICATES } from '@insimul/core/platformer/platformer-predicates';
import {
	PLATFORMER_BLOCK_MEMBERS,
	PLATFORMER_EXTENSION_KEY,
	PLATFORMER_RUNNER_KEYS,
	platformerBlockOf,
	platformerSaveBlock,
	readPlatformerBlock,
} from '@insimul/core/platformer/platformer-save';
import { PLATFORMER_WRITTEN_PREDICATES, PlatformerDirector } from '@insimul/core/game-engine/logic/PlatformerDirector';

// ── the genre systems (P9j): the strategy game (PL.native-genre-rows slice 3, U128, U115) ──
// The strategy module's pure half (strategy.ts: the campaign a world gives over its
// businesses and settlements, the campaign as facts, the world facts it is decided over, a
// turn's books, a holding's price, the settlements a faction controls and the neighbours),
// its decision layer (StrategyDirector, over a KB module activation builds: GamePrologEngine
// with genre 'strategy'), and its save block (strategy-save.ts).
import {
	DEFAULT_CLAIM_COST,
	DEFAULT_PLAYER_FACTION,
	DEFAULT_STARTING_STOCK,
	DEFAULT_STRATEGY_RESOURCES,
	DEFAULT_TRADE_OUTPUTS,
	DEFAULT_WORKERS_PER_HOLDING,
	DEFAULT_WORKER_UPKEEP,
	STRATEGY_TUNING,
	STRATEGY_WORLD_PREDICATES,
	UNKNOWN_TRADE_OUTPUT,
	campaignFacts,
	campaignForWorld,
	campaignWorldFacts,
	claimCost,
	controlledSettlements,
	settlementAdjacency,
	turnBooks,
} from '@insimul/core/strategy/strategy';
import { STRATEGY_AREA, STRATEGY_AUTHORED_PREDICATES, STRATEGY_RUNTIME_PREDICATES } from '@insimul/core/strategy/strategy-predicates';
import { STRATEGY_BLOCK_MEMBERS, STRATEGY_EXTENSION_KEY, readStrategyBlock, strategyBlockOf, strategySaveBlock } from '@insimul/core/strategy/strategy-save';
import { STRATEGY_WRITTEN_PREDICATES, StrategyDirector } from '@insimul/core/game-engine/logic/StrategyDirector';

// ── the genre systems (P9j): the genre pieces (PL.native-genre-rows slice 4, U128, U115, U103) ──
// The pieces a recipe-plan genre places (genre-pieces.ts: which kinds a genre places, the
// key of one, a definition's pieces and their ids), the kinds they are keyed by
// (archetypes/taxonomy.ts: GENRE_PIECE_KINDS and its readers), the binding walk's genre
// piece leg (editor/binding/archetypes.ts: deriveGenrePieceArchetype, and
// collectPlaceableEntities / stampWorldArchetypes over a world holding only
// `entities.genrePieces`), and the build plan that stands them on the ground plane
// (build-plan.ts: the anchors, the placement, the settle offset, the plan, its ground and
// the writer). This slice completes the row. PL.native-bundle-core-r3 adds build-plan.ts's two
// villager functions (PL.core-recipe-level-villagers, U132(2), U133(2)): which villagers a
// grounded level brings in, and where one it brought in goes next.
//
// The same module's archetype key grammar (PL.native-archetype-key-rows, U128, U134(4)): the
// parser, the matcher and the specificity score every binding layer ranks its rules by
// (`parseArchetypeKey`, `matchArchetypeKey`, `archetypeSpecificity`), so an engine's binding
// table and atelier's kit route answer a key the way core does instead of carrying a copy.
import {
	GENRE_PIECE_KINDS,
	GENRE_PIECE_MODULES,
	archetypeSpecificity,
	genrePieceArchetype,
	genrePieceArtSlots,
	genrePieceKind,
	isGenrePieceVariant,
	matchArchetypeKey,
	parseArchetypeKey,
} from '@insimul/core/archetypes/taxonomy';
import {
	GENRE_PIECE_DEFINITIONS,
	campaignPieces,
	coursePieces,
	genrePieceId,
	genrePieceIdSegment,
	genrePieceKeyFor,
	genrePieceKindsFor,
	genrePieceModulesFor,
	genrePiecesFor,
	puzzlePieces,
} from '@insimul/core/genre-systems/genre-pieces';
import {
	GENRE_BUILD_ANCHOR_TABLES,
	GENRE_BUILD_GROUND_MARGIN_M,
	GENRE_BUILD_SETTLE_DIRECTIONS,
	GENRE_BUILD_SETTLE_STEP_M,
	GENRE_GROUND_MODULES,
	GENRE_PIECE_PLACEMENT,
	genreBuildAnchors,
	genreBuildGround,
	genreBuildPlan,
	genreBuildSettleOffset,
	genreLevelConfine,
	genreLevelVillagers,
	placeGenrePieces,
	writeGenreBuildPlan,
} from '@insimul/core/genre-systems/build-plan';
import { collectPlaceableEntities, deriveGenrePieceArchetype, stampWorldArchetypes } from '@insimul/core/editor/binding/archetypes';

// ── villager pass-by (P4; PL.native-pass-by-rows, U128, U118; core's PL.pass-by-core) ──
// When a villager walking its path steps aside for the player, which side, how far and
// for how long, the turn back round them, and the body guard no villager crosses
// (`pass-by/pass-by`), and the whole encounter stepped frame by frame over a scene given
// as data (`pass-by/pass-by-replay`). Never `pass-by/pass-by-corpus`, core's corpus
// runner: its comparator import is the save-file code UNBUNDLED_CORE_MODULES refuses.
import {
	PASS_BY_ABREAST_M,
	PASS_BY_ABREAST_MEASURED_S,
	PASS_BY_AHEAD_MAX_M,
	PASS_BY_AHEAD_MIN_M,
	PASS_BY_ARRIVE_M,
	PASS_BY_GOAL_BEYOND_M,
	PASS_BY_GUARD_BAND_MIN_M,
	PASS_BY_GUARD_COINCIDENT_M,
	PASS_BY_GUARD_EDGE_MPS,
	PASS_BY_GUARD_GAP_M,
	PASS_BY_GUARD_HEAD_ON_MPS,
	PASS_BY_GUARD_HORIZON_S,
	PASS_BY_GUARD_LOOKAHEAD_S,
	PASS_BY_GUARD_REST_SQ,
	PASS_BY_GUARD_STALL_MPS,
	PASS_BY_GUARD_STALL_S,
	PASS_BY_GUARD_STILL_MPS,
	PASS_BY_LANE_MARGIN_M,
	PASS_BY_MEET_CLOSING_MPS,
	PASS_BY_MEET_MAX_S,
	PASS_BY_PAST_LEGS_M,
	PASS_BY_PAST_MARGIN_M,
	PASS_BY_PLAYER_RADIUS_M,
	PASS_BY_PLAYER_WALKING_MPS,
	PASS_BY_POINT_MARGIN_M,
	PASS_BY_ROUND_LEG_S,
	PASS_BY_ROUND_MARGIN_M,
	PASS_BY_ROUND_MAX_LEGS,
	PASS_BY_ROUND_OUT_M,
	PASS_BY_ROUND_POINTS,
	PASS_BY_ROUND_STEP_DEG,
	PASS_BY_SIDE_FRAMES,
	PASS_BY_STEP_ASIDE_LIMIT_S,
	PASS_BY_STEP_OUT_M,
	PASS_BY_TRIGGER_MPS,
	PASS_BY_VILLAGER_RADIUS_M,
	PASS_BY_VILLAGER_WALK_MPS,
	PASS_BY_WAIT_RECHECK_S,
	PASS_BY_WAIT_S,
	PASS_BY_WATCH_S,
	keepClearOfPlayer,
	passByDistanceToSegment,
	passByGuardFloor,
	planRoundPlayer,
	planStepAside,
} from '@insimul/core/pass-by/pass-by';
import { replayPassBy } from '@insimul/core/pass-by/pass-by-replay';

// ── the dock-operations register (PL.native-dock-operations-rows; U132, U113) ──
// Core's request builder for the four operations engine editor docks call
// (`getWorldIRSummary`, `rereadReferenceTexts`, `mintPlayGrant`,
// `getEntityNeighbourhood`; PL.core-dock-operations-register): what a request
// for each may carry, and the request itself or core's refusal to build one.
// The `editor.dockOperations.*` rows call these and decide nothing, so an
// engine drops its own copy (Unreal's interim `Portable/InsimulDockOperations`,
// NX.unreal.retire-dock-operations-copy). Transport-free: no row sends anything.
import { DOCK_OPERATION_IDS, DOCK_OPERATION_RULES, dockOperationRequest } from '@insimul/core/editor/dock-operations';

// ── system packs (U50, U62(1): SP.composer-native) ────────────────────────────
// Core's composer: a game's recipe, world, pack choices and engine → its packs,
// settings and activation, over the pack catalog the caller sends.
import { CompositionError, resolveComposition } from '@insimul/core/system-packs/composer';

// ── village layout and composition (U23, U36: L.native-layout) ────────────────
// Core's own JSON boundary for its layout rules: `runLayoutOp` /
// `runCompositionOp` read a corpus input, call the rule, and answer in exactly
// the shape `conformance/layout/` and `conformance/layout-composition/` pin.
// The rows below call them and nothing else, so an engine binding (Unreal's
// `Portable/` shrinking to one, L.portable-binding) sends a case's input and
// reads a case's answer.
import { LAYOUT_OPS, runLayoutOp } from '@insimul/core/editor/layout/corpus';
import { COMPOSITION_OPS, runCompositionOp } from '@insimul/core/editor/layout/composition/corpus';

// ── hillside grading: the pads (PL.native-grading-plan-call, U115; core's NF.H3,
// ADR-0001) ──────────────────────────────────────────────────────────────────
// Core's grading plan of a World IR's map lots (pads, terraces, retaining walls, the
// walls between neighbours, the report, the findings) and its point function, so an
// engine takes the plan from this library instead of porting it. Never the corpus
// runner (`editor/scene/hillside-grading-corpus`): tests/hillside_corpus.cpp is that
// here. The stairs (ADR §6) are core's next slice and are not in this module yet.
import {
	BLEND_MAX_RISE_M,
	HILLSIDE_MAX_WALLS,
	MAP_PAD_ID_PREFIX,
	OVERLAP_SLOPE_DIFF_M,
	OVERLAP_SLOPE_LATTICE_M,
	OVERLAP_SLOPE_TOLERANCE,
	STAND_MAX_GRADIENT,
	TERRACE_DEPTH_M,
	WALL_MAX_M,
	WALL_STEP_MIN_M,
	checkPadSet,
	computeGradingPlan,
	gradingPlanHeight,
} from '@insimul/core/editor/scene/hillside-grading';
import { GRADED_CELL_M, LOT_PAD_BLEND_M, LOT_PAD_MARGIN_M } from '@insimul/core/editor/layout/ground-plan';

// ── boundary helpers ──────────────────────────────────────────────────────────

/** A caller error, named after the row it was made against. */
function refuse(method, message) {
	return new Error(`insimulcore: ${method}: ${message}`);
}

function needObject(method, value, name) {
	if (value === null || typeof value !== 'object' || Array.isArray(value)) {
		throw refuse(method, `\`${name}\` must be a JSON object`);
	}
	return value;
}

function needArray(method, value, name) {
	if (!Array.isArray(value)) throw refuse(method, `\`${name}\` must be an array`);
	return value;
}

function needString(method, value, name) {
	if (typeof value !== 'string') throw refuse(method, `\`${name}\` must be a string`);
	return value;
}

function needNumber(method, value, name) {
	if (typeof value !== 'number' || !Number.isFinite(value)) throw refuse(method, `\`${name}\` must be a finite number`);
	return value;
}

function optNumber(method, value, name) {
	return value === undefined || value === null ? undefined : needNumber(method, value, name);
}

function oneOf(method, value, allowed, name) {
	if (!allowed.includes(value)) {
		throw refuse(method, `\`${name}\` must be one of ${allowed.join(', ')} (got ${JSON.stringify(value)})`);
	}
	return value;
}

/** A JSON object as the Map core takes, keys in the object's own order. */
function mapOf(method, value, name) {
	if (value === undefined || value === null) return new Map();
	return new Map(Object.entries(needObject(method, value, name)));
}

/** Plain-JSON copy of a model's answer (drops undefined, freezes nothing). */
function plain(value) {
	return value === undefined ? null : JSON.parse(JSON.stringify(value));
}

/**
 * Run boundary checks so that whatever they refuse carries `code` (the P9a rows:
 * README.md "Errors"). `asRejection` then writes it as `insimulcore: Error:
 * [<code>] insimulcore: <method>: <what was wrong>`, so a host reads the code
 * between the brackets as it reads core's own. Only the row's checks run inside
 * `checks`, never a core call, so a core error is never relabelled.
 */
function coded(code, checks) {
	try {
		return checks();
	} catch (err) {
		if (err && typeof err === 'object' && typeof err.code !== 'string') err.code = code;
		throw err;
	}
}

/** `op` as one of the ops core's corpus runner declares, refused as `[unknown-op]`. */
function opOf(method, op, ops) {
	return coded('unknown-op', () => oneOf(method, op, ops, 'op'));
}

// ── the genre HUD, the rules panel and the mechanic runtime (P9a) ─────────────

/** `input[name]` is absent, null or an array (of objects when `objects`). */
function optArray(method, input, name, objects) {
	if (input[name] === undefined || input[name] === null) return;
	needArray(method, input[name], name).forEach((item, i) => {
		if (objects) needObject(method, item, `${name}[${i}]`);
	});
}

/**
 * The fields each rules-panel op reads, checked for the JSON type core's
 * `PanelRule` and its function signatures declare. Core's runner itself reads a
 * non-array as no rules and `String()`s a key, so without these a misspelt field
 * would answer an empty panel rather than fail.
 */
const RULES_PANEL_INPUTS = {
	panel: (m, input) => {
		optArray(m, input, 'worldRules', true);
		optArray(m, input, 'baseRules', true);
	},
	card: (m, input) => needObject(m, input.rule, 'rule'),
	byCategory: (m, input) => {
		needRules(m, input);
		needString(m, input.category, 'category');
	},
	byType: (m, input) => {
		needRules(m, input);
		needString(m, input.ruleType, 'ruleType');
	},
	isActive: (m, input) => {
		needRules(m, input);
		needString(m, input.ruleId, 'ruleId');
	},
};

/** `input.rules`: present, an array of objects. */
function needRules(method, input) {
	needArray(method, input.rules, 'rules');
	optArray(method, input, 'rules', true);
}

// ── save slots (P1.core-slots) ────────────────────────────────────────────────

/**
 * The init core's `SaveSlotsSession` takes (`SaveSlotsSessionInit`), checked for
 * the JSON types core declares and nothing more. `config` is an object or null,
 * and its fields go to core UNCHECKED: `resolveSaveSlotsConfig` reads a field of
 * the wrong type as its default on purpose, and `conformance/saves/slots.json`
 * pins each such reading. A slot is `{ index, outcome, summary? }` with an outcome
 * core's `SaveSlotModel` knows (as `ui.saveSlots` checks it); an index that is not
 * a slot is core's to ignore. `activeSlot` is a number or null; one that is not a
 * slot is core's to read as none.
 */
function saveSlotsInit(method, args) {
	const init = {};
	if (args.config !== undefined) {
		init.config = args.config === null ? null : needObject(method, args.config, 'config');
	}
	if (args.slots !== undefined && args.slots !== null) init.slots = slotListOf(method, args.slots);
	if (args.activeSlot !== undefined && args.activeSlot !== null) {
		init.activeSlot = needNumber(method, args.activeSlot, 'activeSlot');
	}
	return init;
}

/**
 * A save-file listing (`SlotLoadResult[]`, what the host's codec found in each
 * slot): `{ index, outcome, summary? }` entries with an outcome core's
 * `SaveSlotModel` knows. Used by `saves.slots.create`'s `slots` and the
 * `disk_changed` op's.
 */
function slotListOf(method, value) {
	return needArray(method, value, 'slots').map((slot, i) => {
		needObject(method, slot, `slots[${i}]`);
		needNumber(method, slot.index, `slots[${i}].index`);
		oneOf(method, slot.outcome, Object.keys(SLOT_MESSAGES), `slots[${i}].outcome`);
		if (slot.summary !== undefined && slot.summary !== null) needObject(method, slot.summary, `slots[${i}].summary`);
		return slot;
	});
}

/** `op[name]`, a string when present and not null. */
function optStringField(method, op, name) {
	if (op[name] !== undefined && op[name] !== null) needString(method, op[name], name);
}

/**
 * One `saves.slots.apply` op as core's `SaveSlotsStepResult`, in JSON: `{ ok,
 * refusal?, outcome?, effect, history?, disk? }` (`effect` null, or `{ write: {
 * slot, kind, autosave } }`, `{ read: { slot, kind } }` or `{ remove: { slot }
 * }`; `history` only on a finished delete; `disk` only on a `disk_changed` op
 * that was not refused) — the shape core's corpus runner records
 * (`saveSlotsResultJson`).
 */
function saveSlotsOps(m) {
	const slot = (op) => needNumber(m, op.slot, 'slot');
	return {
		save: ({ model }, op) => plain(model.save(slot(op))),
		load: ({ model }, op) => plain(model.load(slot(op))),
		continue: ({ model }) => plain(model.continueGame()),
		delete: ({ model }, op) => plain(model.delete(slot(op))),
		// The slot list's Delete asks first (PL.slots-delete-states, core 2e1706a):
		// `ask_delete` opens the view's `confirm` prompt, its two actions answer it.
		ask_delete: ({ model }, op) => plain(model.askDelete(slot(op))),
		confirm_delete: ({ model }) => plain(model.confirmDelete()),
		cancel_delete: ({ model }) => plain(model.cancelDelete()),
		key: ({ model }, op) => plain(model.key(needString(m, op.code, 'code'))),
		// JSON has no NaN: a `delta` of null is a non-finite tick, which core
		// answers as changing nothing (the corpus writes it the same way).
		tick: ({ model }, op) =>
			plain(model.tick(op.delta === null ? Number.NaN : needNumber(m, op.delta, 'delta'))),
		// The save files changed outside the game (PL.disk-changed-step, core
		// 4099a14..1a0667b): `slots` is the host's new listing, as at create (absent
		// or null lists none, every slot empty) — core's `diskChanged`. Its result
		// carries `disk { changed, deleted, added, droppedActive }`; a refusal
		// (`busy`, `confirm_open`) is a VALUE and changes nothing.
		disk_changed: ({ model }, op) =>
			plain(model.diskChanged(op.slots === undefined || op.slots === null ? null : slotListOf(m, op.slots))),
		finished: ({ model }, op) => {
			const { op: _name, ...result } = op;
			if (typeof result.ok !== 'boolean') throw refuse(m, '`ok` must be a boolean');
			optStringField(m, result, 'savedAt');
			optStringField(m, result, 'outcome');
			if (result.summary !== undefined && result.summary !== null) needObject(m, result.summary, 'summary');
			return plain(model.finished(result));
		},
	};
}

// ── the bare save indicator (PL.native-indicator-row) ─────────────────────────

// Core's `SaveKind`, a type-only union (ui/save-indicator-model.ts).
const SAVE_KINDS = ['auto', 'quick', 'manual'];

// The fields of core's `SaveIndicator`, all required (ui/save-indicator-model.ts).
const SAVE_INDICATOR_FIELDS = ['state', 'kind', 'detail', 'slot', 'ageSec'];

function saveKindOrNull(method, value, name) {
	if (value === null || SAVE_KINDS.includes(value)) return value;
	throw refuse(method, `\`${name}\` must be one of ${SAVE_KINDS.join(', ')} or null (got ${JSON.stringify(value ?? null)})`);
}

/**
 * Core's `showSaveIndicator(state, kind, detail, slot)` over a show's fields:
 * `state` one of core's `SAVE_INDICATOR_STATES` (required); `kind` one of core's
 * `SaveKind` or null (absent is null, as core's corpus runner reads it);
 * `detail` a string (absent or null is core's default, ''); `slot` a number or
 * null (absent is null). Any number goes to core, which shows a slot state only
 * with a 0-based integer slot and answers `hidden` otherwise (the corpus pins
 * -1, 1.5 and null).
 */
function showIndicatorOf(method, fields) {
	if (fields.state === undefined) throw refuse(method, '`state` is required (one of core\'s SAVE_INDICATOR_STATES)');
	const state = oneOf(method, fields.state, SAVE_INDICATOR_STATES, 'state');
	const kind = saveKindOrNull(method, fields.kind === undefined ? null : fields.kind, 'kind');
	const detail = fields.detail === undefined || fields.detail === null ? undefined : needString(method, fields.detail, 'detail');
	const slot = fields.slot === undefined || fields.slot === null ? null : needNumber(method, fields.slot, 'slot');
	return showSaveIndicator(state, kind, detail, slot);
}

/**
 * An indicator the host holds (core's `SaveIndicator`, as a row answered it):
 * exactly its five fields, of core's declared types. Nothing else is checked:
 * what an indicator means is core's to read.
 */
function saveIndicatorArg(method, value, name) {
	if (value === undefined) throw refuse(method, `\`${name}\` is required (core's SaveIndicator, as saves.indicator.show answered it)`);
	needObject(method, value, name);
	for (const k of Object.keys(value)) {
		if (!SAVE_INDICATOR_FIELDS.includes(k)) throw refuse(method, `\`${name}.${k}\` is not a field of core's SaveIndicator (${SAVE_INDICATOR_FIELDS.join(', ')})`);
	}
	for (const k of SAVE_INDICATOR_FIELDS) {
		if (!(k in value)) throw refuse(method, `\`${name}.${k}\` is required (core's SaveIndicator has ${SAVE_INDICATOR_FIELDS.join(', ')})`);
	}
	oneOf(method, value.state, SAVE_INDICATOR_STATES, `${name}.state`);
	saveKindOrNull(method, value.kind, `${name}.kind`);
	needString(method, value.detail, `${name}.detail`);
	if (value.slot !== null) needNumber(method, value.slot, `${name}.slot`);
	needNumber(method, value.ageSec, `${name}.ageSec`);
	return { state: value.state, kind: value.kind, detail: value.detail, slot: value.slot, ageSec: value.ageSec };
}

/** A tick's seconds: a number, or null for a non-finite tick (JSON has no NaN; the corpus writes it so). Required. */
function indicatorSeconds(method, value) {
	if (value === undefined) throw refuse(method, '`dtSec` is required (seconds; null is a non-finite tick)');
	return value === null ? Number.NaN : needNumber(method, value, 'dtSec');
}

// ── the dock-operations register (PL.native-dock-operations-rows) ─────────────

// The members of `editor.dockOperations.request`'s args: the operation, then core's
// `DockOperationInput` (editor/dock-operations.ts) member for member.
const DOCK_REQUEST_MEMBERS = ['operationId', 'worldId', 'query', 'body'];

/**
 * `editor.dockOperations.request`'s args as core's `dockOperationRequest(operationId,
 * input)` takes them. Types only, nothing core decides:
 *  - `operationId` is required and one of core's `DOCK_OPERATION_IDS` (core THROWS for
 *    any other: a broken checkout, not an answer a dock shows);
 *  - `worldId` is a string when given. Absent goes to core, which refuses it as
 *    `missing-path-parameter` ("no worldId"); an empty string goes to core too ("an
 *    empty worldId"). Null is not a string, and is refused here;
 *  - `query` is an object of strings when given; absent or null is no query (core reads
 *    `input.query ?? {}`). Which names and values are allowed is core's to say;
 *  - `body` is any JSON value: core reads it (absent, null and `{}` are no body, and it
 *    refuses the rest with its own codes);
 *  - no other member (a misspelt `body` would otherwise send a different request).
 */
function dockRequestArgs(method, args) {
	needObject(method, args, 'args');
	for (const k of Object.keys(args)) {
		if (!DOCK_REQUEST_MEMBERS.includes(k)) {
			throw refuse(method, `\`args.${k}\` is not a member (${DOCK_REQUEST_MEMBERS.join(', ')}: the operation and core's DockOperationInput)`);
		}
	}
	if (!hasOwn(args, 'operationId')) throw refuse(method, '`args.operationId` is missing (one of core\'s DOCK_OPERATION_IDS)');
	const operationId = oneOf(method, args.operationId, DOCK_OPERATION_IDS, 'args.operationId');
	const input = {};
	if (hasOwn(args, 'worldId')) input.worldId = needString(method, args.worldId, 'args.worldId');
	if (hasOwn(args, 'query') && args.query !== null) {
		needObject(method, args.query, 'args.query');
		for (const [k, v] of Object.entries(args.query)) needString(method, v, `args.query.${k}`);
		input.query = args.query;
	}
	if (hasOwn(args, 'body')) input.body = args.body;
	return { operationId, input };
}

// ── the title screen, the tutorial and the onboarding (P8; PL.native-title-rows) ──

/**
 * The tables core's P8 corpora (`conformance/ui/title-flow.json`,
 * `conformance/quests/tutorial.json`) state as data in their `contract`, built
 * from core's exported constants exactly as core's emitter
 * (`scripts/emit-title-onboarding-corpora.ts`) builds them, keyed by each file's
 * `area`. The prose rules are not data and are not here; nor are the tables the
 * emitter writes as literals (the title menu's refusal and action names, the
 * three onboarding event names), which core exports no constant for — those are
 * pinned by the cases themselves.
 */
function titleContract() {
	return plain({
		'ui-title-flow': {
			entries: TITLE_ENTRIES,
			labels: TITLE_ENTRY_LABELS,
			messages: TITLE_MESSAGES,
			slotMessages: SLOT_MESSAGES,
			defaultTitle: DEFAULT_GAME_TITLE,
			defaultSlotCount: SAVE_SLOTS_DEFAULTS.slotCount,
			ops: TITLE_FLOW_OPS,
			steps: TITLE_FLOW_STEPS,
		},
		'quests-tutorial': {
			objectives: TUTORIAL_OBJECTIVES,
			assessmentObjective: TUTORIAL_ASSESSMENT_OBJECTIVE,
			flows: ONBOARDING_FLOWS,
			ops: TUTORIAL_OPS,
			runSteps: TUTORIAL_RUN_STEPS,
			onboardingSteps: ONBOARDING_STEPS,
			t0: new Date(TUTORIAL_CORPUS_T0).toISOString(),
		},
		// conformance/saves/tutorial-progress.json's data tables (PL.native-tutorial-save).
		// Its `ops`, `tutorialSteps` and `onboardingSteps` are core's corpus-runner lists,
		// exported only by `quests/tutorial-progress-corpus`, whose comparator import is
		// the save-file code UNBUNDLED_CORE_MODULES refuses; the runner checks those
		// against the file instead (tests/title_corpus.cpp's areas()).
		'saves-tutorial-progress': {
			clockStart: new Date(TUTORIAL_CORPUS_T0).toISOString(),
			extensionKey: TUTORIAL_EXTENSION_KEY,
			blockMembers: TUTORIAL_BLOCK_MEMBERS,
		},
	});
}

/**
 * Saved tutorial progress for a create row: `value` is a stored
 * `currentState.extensions.tutorial` block, read by core's `readTutorialBlock`.
 * Absent or null is no progress (null: a new game, or a save written before the
 * block); a block core's load would refuse (`unreadable_tutorial`) is the row's
 * `[invalid-input]`, naming every unreadable member as core does. Otherwise the
 * block as core read it (unknown members dropped).
 */
function tutorialProgressArg(method, value, name) {
	const read = readTutorialBlock(value);
	if (!read.ok) {
		throw refuse(
			method,
			`\`${name}\` is not a readable tutorial save block` +
				(read.keys.length ? ` (unreadable: ${read.keys.join(', ')})` : ' (it must be a JSON object)'),
		);
	}
	return read.value;
}

/**
 * The title menu's input for session `s`: the host's `menu` (core's
 * `TitleFlowInput`, its fields read by core), with the linked `saves.slots`
 * session's view as `session` when one is linked — core then reads the rows,
 * Continue target and busy state from it, as the slot list does.
 */
function titleInputOf(method, s) {
	if (s.saves === null) return s.menu;
	let linked;
	try {
		linked = session(method, { session: s.saves }, 'saves.slots');
	} catch (err) {
		throw refuse(method, `the linked \`savesSession\` ${s.saves} is not an open saves.slots session (${err.message.replace(/^insimulcore: [^:]+: /, '')})`);
	}
	return { ...s.menu, session: linked.model.view() };
}

/**
 * The game's control bindings a tutorial or onboarding is built against, from
 * `src` (a tutorial `config` or onboarding `options`): `bindings`, the whole table
 * (core's `ControlBinding[]`), or the changes core's corpus writes — `unbind:
 * [action]`, `rebind: { action: [keys] }`, `bind: [binding]` — applied to core's
 * `CONTROL_BINDINGS` by core's own `corpusBindings`. Neither: `CONTROL_BINDINGS`.
 */
function tutorialBindingsOf(method, src, name) {
	const changes = ['unbind', 'rebind', 'bind'].filter((k) => src[k] !== undefined && src[k] !== null);
	if (src.bindings !== undefined && src.bindings !== null) {
		if (changes.length) {
			throw refuse(method, `\`${name}.bindings\` is the whole table: state it or the changes (${changes.join(', ')}), not both`);
		}
		return needArray(method, src.bindings, `${name}.bindings`).map((b, i) => needObject(method, b, `${name}.bindings[${i}]`));
	}
	(optArrayValue(method, src.unbind, `${name}.unbind`) ?? []).forEach((a, i) => needString(method, a, `${name}.unbind[${i}]`));
	Object.entries(optObject(method, src.rebind, `${name}.rebind`) ?? {}).forEach(([action, keys]) =>
		needArray(method, keys, `${name}.rebind.${action}`).forEach((k, i) => needString(method, k, `${name}.rebind.${action}[${i}]`)),
	);
	(optArrayValue(method, src.bind, `${name}.bind`) ?? []).forEach((b, i) => {
		needObject(method, b, `${name}.bind[${i}]`);
		needString(method, b.action, `${name}.bind[${i}].action`);
		needArray(method, b.keys, `${name}.bind[${i}].keys`);
	});
	return corpusBindings(src);
}

/** `value` absent or null (undefined), else a string. */
function optStringValue(method, value, name) {
	return value === undefined || value === null ? undefined : needString(method, value, name);
}

/** `value` absent or null (undefined), else an array of strings. */
function optStrings(method, value, name) {
	const list = optArrayValue(method, value, name);
	if (list !== undefined) list.forEach((v, i) => needString(method, v, `${name}[${i}]`));
	return list;
}

/**
 * A tutorial or onboarding session's clock. `now` stated (epoch ms, or an ISO
 * date-time string): a host clock that starts there and moves only on a `tick`
 * op, as core's corpus clock does. Absent: the wall clock (`Date.now()`), which a
 * `tick` cannot move.
 */
function sessionClockOf(method, value) {
	if (value === undefined || value === null) return { manual: false, at: 0 };
	const ms = typeof value === 'number' ? value : typeof value === 'string' ? Date.parse(value) : Number.NaN;
	if (!Number.isFinite(ms)) throw refuse(method, '`now` must be an ISO date-time string or finite epoch milliseconds');
	return { manual: true, at: ms };
}

/** The `now` core's models read from the session clock `io`. */
function clockReader(io) {
	return () => (io.manual ? io.at : Date.now());
}

/** A `tick { ms }` op on the session clock `io`. */
function tickClock(method, io, op) {
	if (!io.manual) throw refuse(method, '`tick` moves a host clock: open the session with `now`');
	io.at += needNumber(method, op.ms, 'ms');
	return null;
}

/** An `event { type, … }` op as the game event it raises (the op less its `op`). */
function gameEventOf(method, op) {
	const { op: _name, ...event } = op;
	needString(method, event.type, 'type');
	return event;
}

/** The onboarding flow's view: its current step's id and whether it is over. */
function onboardingView(model) {
	return { current: model.getCurrentStep()?.id ?? null, isComplete: model.isComplete() };
}

// ── props and the inventory panel (P6; PL.native-props-rows) ──────────────────

/** `value` absent or null (undefined), else a JSON object. */
function optObject(method, value, name) {
	return value === undefined || value === null ? undefined : needObject(method, value, name);
}

/** `value` absent or null (undefined), else an array. */
function optArrayValue(method, value, name) {
	return value === undefined || value === null ? undefined : needArray(method, value, name);
}

/** `value` absent or null, else a boolean (core reads these flags by truthiness; its types say boolean). */
function optBoolean(method, value, name) {
	if (value !== undefined && value !== null && typeof value !== 'boolean') {
		throw refuse(method, `\`${name}\` must be a boolean`);
	}
	return value;
}

/**
 * The tables core's P6 corpora state as data in their `contract`, built from
 * core's own exported constants exactly as core's emitters
 * (`scripts/emit-props-corpora.ts`, `scripts/emit-pickup-placement-corpus.ts`)
 * build them, keyed by each file's `area`. The prose keys of those contracts
 * (orders, rules, units, source lines) are not data and are not here.
 */
function propsContract() {
	return plain({
		'props-containers': {
			defaultCapacity: DEFAULT_CONTAINER_CAPACITY,
			states: CONTAINER_ACCESS_STATES,
			refusals: CONTAINER_REFUSALS,
			unlockResults: CONTAINER_UNLOCK_RESULTS,
		},
		'props-documents': {
			kinds: DOCUMENT_KINDS,
			refusals: DOCUMENT_REFUSALS,
			defaultCharsPerPage: DEFAULT_CHARS_PER_PAGE,
			quizXp: DOCUMENT_QUIZ_XP,
			defaultQuizXp: DEFAULT_QUIZ_XP,
			phases: DOCUMENT_READER_PHASES,
			actions: DOCUMENT_READER_ACTIONS,
		},
		'props-notice-board': {
			fluencyThresholds: NOTICE_FLUENCY_THRESHOLDS,
			hookStates: NOTICE_HOOK_STATES,
			actions: NOTICE_BOARD_ACTIONS,
			refusals: NOTICE_BOARD_REFUSALS,
		},
		'props-doors': {
			states: DOOR_STATES,
			actions: DOOR_ACTIONS,
			refusals: DOOR_REFUSALS,
			promptRadiusM: DOOR_PROMPT_RADIUS_M,
			standoffM: DOOR_STANDOFF_M,
		},
		'ui-inventory': {
			filters: INVENTORY_FILTERS,
			usableTypes: INVENTORY_USABLE_TYPES,
			slotLabels: INVENTORY_SLOT_LABELS,
			rarityColors: INVENTORY_RARITY_COLORS,
			rarityOrder: INVENTORY_RARITY_ORDER,
			typeColors: INVENTORY_TYPE_COLORS,
			defaultTypeColor: INVENTORY_DEFAULT_TYPE_COLOR,
			equippedNameColor: INVENTORY_EQUIPPED_NAME_COLOR,
			plainBorder: INVENTORY_PLAIN_BORDER,
			pinnedGroup: INVENTORY_PINNED_GROUP,
			emptyMessages: INVENTORY_EMPTY_MESSAGES,
		},
		// PL.native-pickup-settle: the data tables of conformance/props/pickup-placement.json
		// (core's scripts/emit-pickup-placement-corpus.ts). Its `constants` table
		// states each value with the Unreal line it was measured from; the value is
		// data and is here, the `source` line is prose and is not (nor `units` or
		// `sourceAbbreviation`).
		'props-pickup-placement': {
			frames: PICKUP_PLACEMENT_FRAMES,
			obstacleKinds: PICKUP_OBSTACLE_KINDS,
			clearanceKinds: PICKUP_CLEARANCE_KINDS,
			staticKinds: PICKUP_STATIC_KINDS,
			refusals: PICKUP_PLACEMENT_REFUSALS,
			clearanceM: PICKUP_CLEARANCE_M,
			search: PICKUP_SEARCH,
			constants: {
				staticClearanceM: PICKUP_STATIC_CLEARANCE_M,
				containerClearanceM: PICKUP_CONTAINER_CLEARANCE_M,
				doorClearanceM: PICKUP_DOOR_CLEARANCE_M,
				villagerClearanceM: PICKUP_VILLAGER_CLEARANCE_M,
				roadClearanceM: PICKUP_ROAD_CLEARANCE_M,
				spacingM: PICKUP_SPACING_M,
				doorRadiusM: PICKUP_DOOR_RADIUS_M,
				villagerRadiusM: PICKUP_VILLAGER_RADIUS_M,
				containerRadiusM: PICKUP_CONTAINER_RADIUS_M,
				roadDefaultWidthM: PICKUP_ROAD_DEFAULT_WIDTH_M,
				roadPointSqM2: PICKUP_ROAD_POINT_SQ_M2,
				standLowM: PICKUP_STAND_LOW_M,
				standHighM: PICKUP_STAND_HIGH_M,
				groundCoverM: PICKUP_GROUND_COVER_M,
				treeHeightM: PICKUP_TREE_HEIGHT_M,
				trunkFraction: PICKUP_TRUNK_FRACTION,
				trunkMinM: PICKUP_TRUNK_MIN_M,
				trunkMaxM: PICKUP_TRUNK_MAX_M,
				groundPieceHalfM: PICKUP_GROUND_PIECE_HALF_M,
				ringStepM: PICKUP_RING_STEP_M,
				searchRadiusM: PICKUP_SEARCH_RADIUS_M,
				ringArcM: PICKUP_RING_ARC_M,
				ringMinPoints: PICKUP_RING_MIN_POINTS,
				ringMaxPoints: PICKUP_RING_MAX_POINTS,
				movedM: PICKUP_MOVED_M,
				nothingNearM: PICKUP_NOTHING_NEAR_M,
				approachHeadings: PICKUP_APPROACH_HEADINGS,
				approachProbesM: PICKUP_APPROACH_PROBES_M,
				navSnapM: PICKUP_NAV_SNAP_M,
				cullRadiusM: PICKUP_CULL_RADIUS_M,
			},
			groundKinds: PICKUP_GROUND_KINDS,
			plantEntityKinds: PICKUP_PLANT_ENTITY_KINDS,
			plantArchetypeMarks: PICKUP_PLANT_ARCHETYPE_MARKS,
			deviations: PICKUP_PLACEMENT_DEVIATIONS,
		},
		// PL.native-interact-target: the data tables of conformance/props/interactables.json
		// (core's scripts/emit-props-corpora.ts). Its prose keys (segments, meaning,
		// noun, text, host, read, examine, board, notOfferedResult, target, ranges,
		// vehicles, notHere, gathering) are rules written out, not data, and are not here.
		'props-interactables': {
			propActions: PROP_ACTIONS,
			actions: INTERACT_ACTIONS,
			actionTier: INTERACT_ACTION_TIER,
			lookTier: INTERACT_LOOK_TIER,
			// core's PL.core-vehicle-rules: `board`, reached only where nothing else is.
			vehicleTier: INTERACT_VEHICLE_TIER,
			notOffered: PROP_NOT_OFFERED_ARCHETYPES,
			notOfferedReasons: PROP_NOT_OFFERED_REASONS,
			signArchetypes: PROP_SIGN_ARCHETYPES,
			rangesM: INTERACT_RANGES_M,
			doorPromptRadiusM: DOOR_PROMPT_RADIUS_M,
			refusals: INTERACT_REFUSALS,
			// core's PL.core-interior-interact-target: inside an interior, the only
			// actions a press can have, and the floor band (metres, compared with <)
			// that keeps a container or the exit on another floor out of reach.
			interiorActions: INTERACT_INTERIOR_ACTIONS,
			floorBandM: INTERACT_FLOOR_BAND_M,
			deviations: INTERACT_DEVIATIONS,
			// core's PL.core-interact-pick-precedence: the two sources one press weighs,
			// which wins when they name different objects, and the examine pick's reach.
			pressSources: INTERACT_PRESS_SOURCES,
			pressPrecedence: INTERACT_PRESS_PRECEDENCE,
			examineRangeM: EXAMINE_RANGE,
		},
	});
}

/**
 * The `props.interactables.*` rows' OWN contract (`props.interactables.contract`):
 * what these rows do with their input, as data, beside core's tables above (which
 * are core's corpus's and nothing else). `standWithoutY` (U126; two of core's
 * interactables stands omit `at.y`): the rows add no `y` to a stand and default
 * none to 0 — `at` reaches core as it was sent (`y: 'not_added'`) — and core reads
 * a `y` that is absent or not a finite number as on every candidate's floor
 * (`floor: 'every'`: `floorBandM` is not applied, and every distance stays on the
 * ground plane, x and z). Outside an interior no answer reads `y`. A binding that
 * filled in a `y` of its own (0, or its capsule's) would change which floor a press
 * reaches inside an interior.
 */
function interactablesRowContract() {
	return { standWithoutY: { y: 'not_added', floor: 'every' } };
}

/**
 * The world a pick-up rule reads (core's `PickupWorld`, plus a settle's `spot`,
 * `groundY` and `settled` and a sequence's `pickups`), checked for the JSON types
 * core declares and nothing more, and returned AS IS: the lists are arrays (core
 * walks them) and `clearance` and `search` objects, when present; a road object's
 * `waypoints` an array when it states them. Everything core reads itself goes to
 * core unchanged, because core's corpus pins each of those readings: a spot or
 * ground height that is not a finite number (core's `bad-spot`), a list entry
 * that is null or not a point (skipped, its index kept), an obstacle of a kind
 * core does not know (not kept off), a clearance or search field that is not a
 * usable number (its default). Coordinates are core's metres on its ground plane
 * `(x, z)`; nothing here converts or mirrors a frame.
 */
function pickupWorldOf(method, args) {
	for (const key of ['obstacles', 'settled', 'walkable', 'pickups']) optArrayValue(method, args[key], key);
	(optArrayValue(method, args.roads, 'roads') ?? []).forEach((road, i) => {
		if (road !== null && typeof road === 'object' && !Array.isArray(road)) {
			optArrayValue(method, road.waypoints, `roads[${i}].waypoints`);
		}
	});
	optObject(method, args.clearance, 'clearance');
	optObject(method, args.search, 'search');
	return args;
}

/**
 * The interact rows' inputs (core's `InteractInput`, `StatedProp`,
 * `InteractBoard`), checked for the JSON types core declares and nothing more,
 * and passed AS IS. The lists (`props`, `pickups`, `containers`, `buildings`) are
 * arrays when present (core walks them; a string would be walked by character);
 * a building is an object (core's `doorPrompt` reads its fields); `villager`,
 * `board` and `settlement` are objects or null; `panel` a string or null;
 * `ranges` an object of numbers (core compares each distance with `<=` against
 * it). Everything else core reads itself goes to core unchanged, because core's
 * corpus pins each reading: a position that is not a finite point (`at`:
 * core's `bad_position` VALUE; a candidate's: skipped), a null or id-less list
 * entry (skipped), a taken pick-up (skipped), an archetype or text that is not
 * a non-empty string (no archetype: not offered; no text: blank).
 */
function interactInputOf(method, args) {
	for (const key of ['props', 'pickups', 'containers']) optArrayValue(method, args[key], key);
	(optArrayValue(method, args.buildings, 'buildings') ?? []).forEach((b, i) => needObject(method, b, `buildings[${i}]`));
	optObject(method, args.villager, 'villager');
	optObject(method, args.board, 'board');
	if (args.panel !== undefined && args.panel !== null) needString(method, args.panel, 'panel');
	// The vehicles pack's inputs (core's PL.core-vehicle-rules) and the gathering pack's
	// (PL.core-gather-reach-tier): core walks each list and reads `aboard.id`,
	// `actionTable.actions` and `busy` unread, so each is the JSON type core reads.
	optObject(method, args.aboard, 'aboard');
	for (const key of ['vehicles', 'nodes', 'hotspots']) {
		(optArrayValue(method, args[key], key) ?? []).forEach((item, i) => needObject(method, item, `${key}[${i}]`));
	}
	if (optObject(method, args.actionTable, 'actionTable') !== undefined) {
		optionalArg(args.actionTable.actions, (v) => objectList(method, v, 'actionTable.actions'));
	}
	optBoolean(method, args.busy, 'busy');
	// The interior the player is in (core's PL.core-interior-interact-target): core reads
	// any value (`readInteriorState`: not a record, or no non-empty buildingId, is
	// outside), so only the list it walks is checked: a record's `containers`, an array.
	const interior = args.interior;
	if (interior !== null && typeof interior === 'object' && !Array.isArray(interior)) {
		optArrayValue(method, interior.containers, 'interior.containers');
	}
	const ranges = optObject(method, args.ranges, 'ranges') ?? {};
	for (const [k, v] of Object.entries(ranges)) needNumber(method, v, `ranges.${k}`);
	return [args, ranges];
}

/**
 * `props.interactables.examinePick`'s inputs, checked for the JSON types core's
 * `examinePick` declares and nothing more: `objects` (absent or null: none) an array of objects, each
 * with a `position` object (core reads `role` first and skips an object with
 * none, then the position's `x` and `z`); `at` an object with numeric `x` and
 * `z`. Returned AS IS.
 */
function examineArgsOf(method, args) {
	const objects = optArrayValue(method, args.objects, 'objects') ?? [];
	objects.forEach((o, i) => {
		needObject(method, o, `objects[${i}]`);
		needObject(method, o.position, `objects[${i}].position`);
	});
	const at = needObject(method, args.at, 'at');
	needNumber(method, at.x, 'at.x');
	needNumber(method, at.z, 'at.z');
	return [objects, at];
}

// ── camera movement (PL.native-camera-movement) ───────────────────────────────

/**
 * The data tables of core's `conformance/camera/movement.json` `contract`, built
 * from core's exported constants exactly as core's emitter
 * (`scripts/emit-camera-movement-corpus.ts`) builds them, keyed by the file's
 * `area`: `modes` (each mode's occlusion rule and opening view yaw),
 * `solidKinds` (the solid kinds core reads: `building`, the default, and `prop`,
 * which the lens never hides; core's PL.core-camera-movement-gaps), `storeyM`,
 * `gait` and `ground` (each with core's own `source` line). The prose keys
 * (`occlusion`, `solid`, `sideView`, `frame`, `slope`, `slopeAtRest`,
 * `slideSlowing`, `step`, `order`) are rules written out, not data, and are not here.
 */
function movementContract() {
	return plain({
		'camera-movement': {
			modes: movementModeTable(),
			solidKinds: [...MOVEMENT_SOLID_KINDS],
			storeyM: BUILDING_STOREY_M,
			gait: PLAYER_GAIT,
			ground: PLAYER_GROUND,
		},
	});
}

// ── camera modes, the running camera and the control table (PL.native-camera-mode-rows) ──

/**
 * The control table as core states it (`src/game-engine/logic/KeyboardMap.ts`):
 * every action's bindings (`CONTROL_BINDINGS`: `action`, `kind` button or axis2d,
 * the `contexts` it applies in, `keys` as KeyboardEvent.code or a chord, `pointer`,
 * `gamepad` by the W3C standard layout's positions, `source`), the contexts, the
 * gamepad controls a binding may name, the chord modifiers in their canonical
 * order, the old constants that are chords, and where the table departs from the
 * old Babylon constants. The data keys of core's `conformance/camera/modes.json`
 * `contract.controls`, built as core's emitter (`scripts/emit-camera-corpus.ts`)
 * builds them; its prose keys (`keys`, `lookup`, `conflicts`) are not here.
 */
function controlTable() {
	return plain({
		contexts: [...CONTROL_CONTEXTS],
		gamepad: [...GAMEPAD_CONTROLS],
		modifiers: [...KEY_MODIFIERS],
		chords: KEYBOARD_MAP_CHORDS,
		bindings: CONTROL_BINDINGS,
		departures: CONTROL_BINDING_DEPARTURES,
	});
}

/**
 * The data tables of core's `conformance/camera/modes.json` `contract`, keyed by
 * the file's `area`, built from core's constants as core's emitter builds them:
 * `modes` (the canonical order the toggle cycles), `bodyViews` (the two views that
 * offer each other), `photoMode.camera` (the mode photo mode looks through; the
 * table's `rule` is prose), `parameters` (every mode's numbers), `overrideFields`
 * (what a game may change), `dialogueFraming`, `transition` (a mode change's ease
 * and the events that cut) and `controls` ({@link controlTable}). The prose keys
 * (`order`, `irFieldThatWins`, `spellings`, `offered`, `toggle`, `dialogue`,
 * `overrideRules`, `sessionTransition`, `movementFrame`, `fov`) are rules written
 * out, not data, and are not here.
 */
function cameraModesContract() {
	return plain({
		'camera-modes': {
			modes: [...CAMERA_MODES],
			bodyViews: [...BODY_VIEW_MODES],
			photoMode: { camera: PHOTO_MODE_CAMERA },
			parameters: CAMERA_MODE_PARAMETERS,
			overrideFields: [...CAMERA_OVERRIDE_FIELDS],
			dialogueFraming: DIALOGUE_FRAMING,
			transition: CAMERA_TRANSITION,
			controls: controlTable(),
		},
	});
}

/**
 * The camera rows check only the JSON types core's TypeScript declares and core
 * does not read itself; everything core reads goes to core AS IS, because its
 * corpus pins the reading (a `configMode`, a world perspective, a game's pick, an
 * `offered` entry or a player's setting that names no mode is a NOTE in core's
 * answer, never an error here; an override that breaks a rule is a refusal; an
 * unknown session event or a setting that is not offered is `ignored`; a control
 * no binding holds answers null).
 */
const CAMERA_POLICIES = ['recipe', 'world-default'];
const CAMERA_FRAMINGS = ['play', 'dialogue', 'photo'];
const FOV_AXES = ['vertical', 'horizontal'];

/** A string, or absent/null (null): the shape core's `CameraLayers` and world fields declare. */
function cameraTextOf(method, value, name) {
	return value === undefined || value === null ? null : needString(method, value, name);
}

/** The game's and the player's layers (`gameMode`, `offered`, `playerSetting`), each absent or null for none. */
function cameraLayersOf(method, args) {
	return {
		gameMode: cameraTextOf(method, args.gameMode, 'gameMode'),
		offered: optArrayValue(method, args.offered, 'offered') ?? null,
		playerSetting: cameraTextOf(method, args.playerSetting, 'playerSetting'),
	};
}

/** A list of camera modes: an array of mode names (core puts it in canonical order). */
function cameraModeListOf(method, value, name) {
	const list = needArray(method, value, name);
	list.forEach((m, i) => oneOf(method, m, CAMERA_MODES, `${name}[${i}]`));
	return list;
}

/**
 * A running camera's state, as `camera.session.start` and `.step` answer it: `mode`
 * and `resume` (a mode, or null) among core's modes, `offered` a list of modes,
 * `framing` play, dialogue or photo, `talking` a boolean. Core reads none of these
 * itself (its step indexes its tables by the mode), so each is checked.
 */
function cameraSessionStateOf(method, value) {
	const s = needObject(method, value, 'state');
	oneOf(method, s.mode, CAMERA_MODES, 'state.mode');
	cameraModeListOf(method, s.offered, 'state.offered');
	oneOf(method, s.framing, CAMERA_FRAMINGS, 'state.framing');
	if (s.resume !== null) oneOf(method, s.resume, CAMERA_MODES, 'state.resume');
	if (typeof s.talking !== 'boolean') throw refuse(method, '`state.talking` must be a boolean');
	return { mode: s.mode, offered: s.offered, framing: s.framing, resume: s.resume, talking: s.talking };
}

/**
 * A game's own control table, or absent/null for core's `CONTROL_BINDINGS`. Core
 * walks each binding's `contexts` and its three device lists, so each is an array;
 * `action` is a string. Everything else (`kind`, `source`, the entries) core reads
 * or ignores itself.
 */
function controlBindingsOf(method, value) {
	const list = optArrayValue(method, value, 'bindings');
	if (list === undefined) return CONTROL_BINDINGS;
	list.forEach((b, i) => {
		needObject(method, b, `bindings[${i}]`);
		needString(method, b.action, `bindings[${i}].action`);
		for (const k of ['contexts', 'keys', 'pointer', 'gamepad']) needArray(method, b[k], `bindings[${i}].${k}`);
	});
	return list;
}

// ── the ground reading (PL.native-ground-row) ─────────────────────────────────

/**
 * The data tables of core's `conformance/audio/ground.json` `contract`, built from
 * core's exported constants exactly as core's emitter
 * (`scripts/emit-audio-ground-corpus.ts`) builds them, keyed by the file's `area`:
 * `ground.tiers` (the order the shapes are read in), `ground.kindDefaults` and
 * `ground.kindFallback` (a ground surface's surface when it states no archetype),
 * and `defaultFootstepSurface` (the step with no position). `ground` holds only
 * those three of the file's `ground` keys: the rest (`road`, `closed`, `open`,
 * `within`, `notRead`, `noGround`) and the file's other keys (`host`, `frame`,
 * `noPosition`, `place`, `later`) are rules written out, not data, and are not
 * here (tests/props_corpus.cpp holds `ground` to the file's on the keys stated
 * here). A binding needs no other value: every surface a reading names comes back
 * in its answer.
 */
function groundContract() {
	return plain({
		'audio-ground': {
			ground: {
				tiers: [...GROUND_TIERS],
				kindDefaults: { ...GROUND_SURFACE_KIND_DEFAULTS },
				kindFallback: GROUND_SURFACE_KIND_FALLBACK,
			},
			defaultFootstepSurface: DEFAULT_FOOTSTEP_SURFACE,
		},
	});
}

// ── the step clock (PL.native-step-clock-row) ─────────────────────────────────

/**
 * The data of core's `conformance/audio/cues.json` `contract.footsteps`, built from
 * core's exported constants exactly as core's emitter
 * (`scripts/emit-audio-cues-corpus.ts`) builds them, keyed by the file's `area`:
 * `gaits` (`GAIT_FOOTSTEPS`: each stepping gait's interval and volume), `surfaces`
 * (`SURFACE_FOOTSTEPS`: a surface to atelier's step surface, null for none) and
 * `defaultSurface` (`DEFAULT_FOOTSTEP_SURFACE`). The table's `match` and `clock`
 * keys are rules written out, not data, and are not here (tests/props_corpus.cpp
 * holds `footsteps` to the file's on the keys stated here); neither are the file's
 * ambient, music and keys tables, which no row here runs. `initialState` beside the
 * area is core's `INITIAL_FOOTSTEP_STATE`, the `state` a binding sends on a body's
 * first tick.
 */
function footstepsContract() {
	return plain({
		'audio-cues': {
			footsteps: {
				gaits: GAIT_FOOTSTEPS,
				surfaces: SURFACE_FOOTSTEPS,
				defaultSurface: DEFAULT_FOOTSTEP_SURFACE,
			},
		},
		initialState: INITIAL_FOOTSTEP_STATE,
	});
}

/**
 * The step clock row's own checks, coded `[invalid-input]`: `state` is the state
 * the last answer carried (or the contract's `initialState`), so a JSON object
 * whose `elapsedSec` is a finite number and whose `nextFoot` is `left` or `right`
 * (core adds `dtSec` to the first and hands the second on unread); `dtSec` is a
 * finite number (absent, null, a string or a JSON number past the double range is
 * refused). Zero and negative are numbers: core's clock moves nothing for them, as
 * its corpus pins. `gait` and `surface` go to core as sent: an intent that does
 * not step, an unknown surface (the default, `source: 'default'`) and a silent one
 * are core's answers, never refusals.
 */
function footstepTickOf(method, args) {
	return coded('invalid-input', () => {
		const state = needObject(method, args.state, 'state');
		needNumber(method, state.elapsedSec, 'state.elapsedSec');
		oneOf(method, state.nextFoot, ['left', 'right'], 'state.nextFoot');
		needNumber(method, args.dtSec, 'dtSec');
		return { state: { elapsedSec: state.elapsedSec, nextFoot: state.nextFoot }, tick: { dtSec: args.dtSec, gait: args.gait, surface: args.surface } };
	});
}

// ── hillside grading (PL.native-grading-plan-call) ────────────────────────────

/**
 * `hillside.contract`'s answer: the data of core's `conformance/hillside/pads.json`
 * `contract`, from core's exported constants as core's emitter
 * (`scripts/emit-hillside-corpus.ts`) builds it, at full precision (the file rounds
 * `standMaxGradient` and `blendMaxRiseM` to 1e-6). The file's prose keys
 * (`blendMaxRiseRule`, `reportLine`, `overlapSlopeRule`, `neighbourWallRule`, `frame`,
 * `module`) are rules written out, not data, and are not here; tests/hillside_corpus.cpp
 * holds every other key of the file's contract to this answer.
 */
function hillsideContract() {
	return {
		padIdPrefix: MAP_PAD_ID_PREFIX,
		lotPadMarginM: LOT_PAD_MARGIN_M,
		lotPadBlendM: LOT_PAD_BLEND_M,
		gradedCellM: GRADED_CELL_M,
		standMaxDeg: PLAYER_GROUND.standMaxDeg,
		standMaxGradient: STAND_MAX_GRADIENT,
		blendMaxRiseM: BLEND_MAX_RISE_M,
		wallMaxM: WALL_MAX_M,
		terraceDepthM: TERRACE_DEPTH_M,
		hillsideMaxWalls: HILLSIDE_MAX_WALLS,
		wallStepMinM: WALL_STEP_MIN_M,
		overlapSlopeLatticeM: OVERLAP_SLOPE_LATTICE_M,
		overlapSlopeDiffM: OVERLAP_SLOPE_DIFF_M,
		overlapSlopeTolerance: OVERLAP_SLOPE_TOLERANCE,
	};
}

/** The fields of core's `TerrainPad` (`editor/layout/ground-plan`) the point function and `checkPadSet` read as numbers. */
const TERRAIN_PAD_NUMBERS = ['cx', 'cz', 'halfAcross', 'halfAway', 'awayX', 'awayZ', 'height'];

/**
 * The grading plan row's own checks, coded `[invalid-input]`: only what core reads
 * unchecked. `world` is a JSON object (core reads `world.geography` and the
 * placement's records off it; what a world holds or lacks is core's to refuse, as a
 * value). `points`, when sent (null is none), is an array of objects with finite `x`
 * and `z` and, if any, a string `label` (core's point function computes on them
 * unread, so a missing coordinate would answer NaN). `otherPads`, when sent (null is
 * none), is an array of `GradeLots` pads in core's `TerrainPad` shape: a string
 * `lotId` and finite `cx`, `cz`, `halfAcross`, `halfAway`, `awayX`, `awayZ` and
 * `height`; each goes to core as sent. `engine` goes to core as sent: one core does
 * not know is core's refusal `unknown-engine`, a value.
 */
function gradingPlanArgsOf(method, args) {
	return coded('invalid-input', () => {
		const world = needObject(method, args.world, 'world');
		let points;
		if (args.points !== undefined && args.points !== null) {
			points = needArray(method, args.points, 'points').map((pt, i) => {
				needObject(method, pt, `points[${i}]`);
				needNumber(method, pt.x, `points[${i}].x`);
				needNumber(method, pt.z, `points[${i}].z`);
				if (pt.label !== undefined) needString(method, pt.label, `points[${i}].label`);
				return pt;
			});
		}
		let otherPads;
		if (args.otherPads !== undefined && args.otherPads !== null) {
			otherPads = needArray(method, args.otherPads, 'otherPads').map((pad, i) => {
				needObject(method, pad, `otherPads[${i}]`);
				needString(method, pad.lotId, `otherPads[${i}].lotId`);
				for (const k of TERRAIN_PAD_NUMBERS) needNumber(method, pad[k], `otherPads[${i}].${k}`);
				return pad;
			});
		}
		return { world, engine: args.engine, points, otherPads };
	});
}

/**
 * `hillside.gradingPlan`'s answer: core's `computeGradingPlan(world, { engine })`;
 * a refusal is core's value whole (`{ ok: false, engine, refused, message }`). With
 * `points`, each point's `raw` and `graded` height by core's point function
 * `gradingPlanHeight` (`raw` with no pads, `graded` with the plan and `otherPads` in
 * one pad set), as core's corpus runner reads them, unrounded. With `otherPads`,
 * `padSet` is core's `checkPadSet(plan, otherPads)` (the refusal of a map lot stacked
 * on `GradeLots`, or null). The raw ground grid stays here: an engine reads its own
 * terrain, or asks for points.
 */
function gradingPlanAnswer(input) {
	const result = computeGradingPlan(input.world, { engine: input.engine });
	if (!result.ok) return plain(result);
	const { plan, raw } = result;
	const answer = { ok: true, engine: result.engine, plan: plain(plan) };
	const otherPads = input.otherPads ?? [];
	if (input.points !== undefined) {
		answer.points = input.points.map((pt) => ({
			...(pt.label !== undefined ? { label: pt.label } : {}),
			x: pt.x,
			z: pt.z,
			raw: gradingPlanHeight({ pads: [] }, raw, pt.x, pt.z),
			graded: gradingPlanHeight(plan, raw, pt.x, pt.z, otherPads),
		}));
	}
	if (input.otherPads !== undefined) answer.padSet = checkPadSet(plan, otherPads);
	return answer;
}

// ── survival (PL.native-survival-rows) ────────────────────────────────────────

/**
 * The world's survival tuning, read by core from what the row was sent: `survival`
 * (the World IR's `survival` block) and `params` (the pack's flat parameters), as
 * core's corpus reads a case's input (`survivalTuningFromIR(input.survival,
 * input.params)`). Every needs row reads it this way, so the one tuning a binding
 * holds is the IR it already has, never a second copy of core's numbers.
 */
function survivalTuningOf(args) {
	return survivalTuningFromIR(args.survival, args.params);
}

/** The stamina tuning core reads from `staminaConfig` (`WorldIR.survival.staminaConfig`); absent is core's default. */
function staminaTuningOf(args) {
	return staminaTuningFromIR(args.staminaConfig ? { staminaConfig: args.staminaConfig } : null);
}

/**
 * The row's own check on the state it carries: `state` (a `SurvivalState`, what the
 * last row answered) and `hud` (a `SurvivalHudState`) must be JSON objects, which
 * core dereferences unread. Everything else goes to core as sent: core reads each
 * amount, need, action, item effect and temperature itself, and its corpus pins
 * the refusals (`need_not_tracked`, `unknown_action`, `bad_amount`, …) as values.
 */
function survivalStateOf(method, value, name = 'state') {
	return coded('invalid-input', () => needObject(method, value, name));
}

/** `{ ok: true, value }`, the shape core's survival corpus records an answer in. */
function survivalOk(value) {
	return { ok: true, value: plain(value) };
}

/**
 * A `StaminaPool` session's view: the tuning it read and every actor's meter
 * (core's `serialize()`, what a save carries), in registration order.
 */
function staminaPoolView(pool) {
	return plain({ tuning: pool.getTuning(), actors: pool.serialize().actors });
}

/**
 * The host side of `ISurvivalSystem` a `StaminaPool` session is given: it records
 * what core hands the host (`consumeStamina`, `recoverStamina`) and reads nothing,
 * as core's corpus runner's recording host does, so each op answers the calls it
 * caused under `host`. A binding applies them to its own meter display.
 */
function recordingSurvivalHost(calls) {
	const none = () => undefined;
	return {
		update: none,
		restoreNeed: none,
		consumeStamina: (amount) => {
			calls.push({ method: 'consumeStamina', amount });
			return true;
		},
		recoverStamina: (amount) => {
			calls.push({ method: 'recoverStamina', amount });
		},
		setTemperature: none,
		addModifier: none,
		removeModifier: none,
		getNeed: () => undefined,
		getAllNeeds: () => [],
		getNeedPercent: () => 0,
		isAnyCritical: () => false,
		isAnyWarning: () => false,
		setEnabled: none,
		isEnabled: () => true,
		setOnNeedChanged: none,
		setOnSurvivalEvent: none,
		setOnDamageFromNeed: none,
		dispose: none,
	};
}

// ── traversal kernels (PL.native-traversal-rows slice 1) ──────────────────────
// The rows' own checks, all coded `[invalid-input]`, are on what core dereferences
// unread or what its TypeScript declares and JSON cannot hold: lists that core
// filters, iterates or makes a Set of, the objects it reads members of, a verb of
// core's `VEHICLE_VERBS`, and the ground-seat numbers (integer mm and ms). A JSON
// `null` in an optional member is JSON's "absent". Everything else (ids, location
// atoms, costs, the seed) goes to core as sent.

/** `value` absent (`undefined` or `null`) → undefined; otherwise `check(value)`. */
function optionalArg(value, check) {
	return value === undefined || value === null ? undefined : check(value);
}

/** An array of JSON objects. */
function objectList(method, value, name) {
	needArray(method, value, name).forEach((item, i) => needObject(method, item, `${name}[${i}]`));
	return value;
}

/** An array of strings. */
function stringList(method, value, name) {
	needArray(method, value, name).forEach((item, i) => needString(method, item, `${name}[${i}]`));
	return value;
}

/** A resolved `TraversalTuning`: core indexes its `modeCost` and `modeAction` tables unread. */
function traversalTuningArg(method, value, name) {
	needObject(method, value, name);
	needObject(method, value.modeCost, `${name}.modeCost`);
	needObject(method, value.modeAction, `${name}.modeAction`);
	return value;
}

/**
 * A `TraversalAffordanceInput` (and a route's, which adds `to` and `maxSteps`), as
 * core's `resolveAffordances` and `findRoute` read it. `stamina`, when sent, reaches
 * every leg a route search resolves, exactly as core's corpus runner's spread of a
 * case's input sends it.
 */
function affordanceInputOf(method, args) {
	return coded('invalid-input', () => ({
		actor: args.actor,
		from: args.from,
		links: objectList(method, args.links, 'links'),
		modes: stringList(method, args.modes, 'modes'),
		blocked: optionalArg(args.blocked, (v) => objectList(method, v, 'blocked')),
		geometry: optionalArg(args.geometry, (v) => needObject(method, v, 'geometry')),
		stamina: optionalArg(args.stamina, (v) => needObject(method, v, 'stamina')),
		tuning: optionalArg(args.tuning, (v) => traversalTuningArg(method, v, 'tuning')),
	}));
}

/** A `VehicleState`: core reads its `occupants` list unread. */
function vehicleStateArg(method, value, name) {
	needObject(method, value, name);
	needArray(method, value.occupants, `${name}.occupants`);
	return value;
}

/**
 * A `VehicleState` the rider rows read: core sorts the vehicles that carry a body by
 * `id` (`compareIds`) and its occupants likewise, so both must be strings here.
 */
function riderVehicleArg(method, value, name) {
	vehicleStateArg(method, value, name);
	needString(method, value.id, `${name}.id`);
	stringList(method, value.occupants, `${name}.occupants`);
	return value;
}

/** An animation intent: one of core's `ANIMATION_INTENTS` (`game-engine/host-contracts`). */
function animationIntentArg(method, value, name) {
	return oneOf(method, value, ANIMATION_INTENTS, name);
}

/** A rider intent as `traversal.rider.intent` answers it: null (aboard nothing) or an animation intent. */
function riderIntentArg(method, value, name) {
	return value === undefined || value === null ? null : animationIntentArg(method, value, name);
}

/** A route as `findRoute` answers it: core walks `steps` and each step's `requires`. */
function routeArg(method, value, name) {
	needObject(method, value, name);
	objectList(method, value.steps, `${name}.steps`).forEach((step, i) => needArray(method, step.requires, `${name}.steps[${i}].requires`));
	return value;
}

/** The probes of a footprint: one list of `GroundHit { heightMm, paved }` per point. */
function groundProbesArg(method, value) {
	needArray(method, value, 'probes').forEach((probe, i) => {
		needArray(method, probe, `probes[${i}]`).forEach((hit, j) => {
			needObject(method, hit, `probes[${i}][${j}]`);
			needNumber(method, hit.heightMm, `probes[${i}][${j}].heightMm`);
			if (typeof hit.paved !== 'boolean') throw refuse(method, `\`probes[${i}][${j}].paved\` must be a boolean`);
		});
	});
	return value;
}

/** A ground-seat point `{ xMm, zMm }`. */
function groundPointArg(method, value, name) {
	needObject(method, value, name);
	needNumber(method, value.xMm, `${name}.xMm`);
	needNumber(method, value.zMm, `${name}.zMm`);
	return value;
}

/** A `SeatState` (what the last settle row answered). */
function seatStateArg(method, value) {
	return needObject(method, value, 'state');
}

/** The ground-seat tuning core reads from the pack's `params` (absent is core's default). */
function groundSeatTuningOf(args) {
	return groundSeatTuning(args.params ?? {});
}

// ── headless builds (PL.native-headless-build) ────────────────────────────────
// A request, a result and progress events go to core AS SENT, whatever they hold:
// reading them is core's job, and a wrong shape is one of core's VALUES
// (`invalid-request`, `result-invalid`, `progress-invalid`), never a row error. The
// rows' own checks, coded `[invalid-input]`, are on what core's functions read
// unchecked: the plan context's members (as `BuildPlanContext` types them; `lock` is
// any JSON, `null` included, because core parses it), the strings the scan and the
// path rules take, and the parts of a parsed result or event the line functions read.

/**
 * The `BuildPlanContext` a plan or a result check is given. Absent (or `null`, JSON's
 * absent) is core's `{}`: nothing verified, so the plan notes `lock-unverified` and
 * `inputs-unverified`.
 */
function buildContextArg(method, value) {
	if (value === undefined || value === null) return {};
	needObject(method, value, 'context');
	if (value.files !== undefined) needObject(method, value.files, 'context.files');
	if (value.predicateSchemaHash !== undefined) needString(method, value.predicateSchemaHash, 'context.predicateSchemaHash');
	return value;
}

/**
 * A result as `buildResultLine` reads it (a result core's schema accepts): its
 * `status` and resolved `target.platform`, each refusal's and the error's `detail`,
 * and each artefact's `kind` and `bytes`.
 */
function buildResultLineArg(method, value) {
	needObject(method, value, 'result');
	oneOf(method, value.status, BUILD_STATUSES, 'result.status');
	needObject(method, value.target, 'result.target');
	oneOf(method, value.target.platform, BUILD_PLATFORMS, 'result.target.platform');
	objectList(method, value.refusals, 'result.refusals').forEach((r, i) => needString(method, r.detail, `result.refusals[${i}].detail`));
	if (value.error !== undefined && value.error !== null) {
		needObject(method, value.error, 'result.error');
		needString(method, value.error.detail, 'result.error.detail');
	}
	objectList(method, value.artefacts, 'result.artefacts').forEach((a, i) => {
		needString(method, a.kind, `result.artefacts[${i}].kind`);
		needNumber(method, a.bytes, `result.artefacts[${i}].bytes`);
	});
	return value;
}

/** An event as `buildProgressLine` reads it: a step of core's `BUILD_STEPS` and a fraction (a number, or `null`). */
function buildProgressLineArg(method, value) {
	needObject(method, value, 'event');
	oneOf(method, value.step, BUILD_STEPS, 'event.step');
	if (value.fraction !== null) needNumber(method, value.fraction, 'event.fraction');
	return value;
}

// ── build-log redaction (PL.native-build-redact-rows) ─────────────────────────
// The rows' checks, coded `[invalid-input]`, are on what core reads unchecked: the
// line (or each line of the log) is a string core searches, and each part of the
// context core reads (`projectDir`, `homeDir`, `userName`) a string, absent or `null`
// being core's "unused". Nothing else is checked or rewritten: the rule is core's.

/**
 * The `BuildLogRedactionContext` a redaction row is given. Absent (or `null`) is
 * core's `{}`: only the usual home-folder forms are recognised.
 */
function buildLogContextArg(method, value) {
	if (value === undefined || value === null) return {};
	needObject(method, value, 'context');
	for (const k of ['projectDir', 'homeDir', 'userName']) {
		if (value[k] !== undefined && value[k] !== null) needString(method, value[k], `context.${k}`);
	}
	return value;
}

/** The `BuildLogRedactionState` a line row carries: `{ inPrivateKey: boolean }`, or absent (no state). */
function buildLogStateArg(method, value) {
	if (value === undefined || value === null) return undefined;
	needObject(method, value, 'state');
	if (typeof value.inPrivateKey !== 'boolean') throw refuse(method, '`state.inPrivateKey` must be a boolean');
	return { inPrivateKey: value.inPrivateKey };
}

// ── traversal: the stateful layers (PL.native-traversal-rows slice 2) ─────────
// The same check rule as slice 1's: `[invalid-input]` on what core iterates,
// spreads or reads members of unread, and on the enumerations its types declare.

/** A lent-mode record `{ <mode>: [<lender>, …] }`: core spreads each lender list into a Set. */
function lentArg(method, value, name) {
	needObject(method, value, name);
	for (const [mode, lenders] of Object.entries(value)) stringList(method, lenders, `${name}.${mode}`);
	return value;
}

/** A `string | null` core's types declare (a personal vehicle kind; absent is null). */
function kindOrNull(method, value, name) {
	if (value === undefined || value === null) return null;
	return needString(method, value, name);
}

/**
 * The pack's personal-vehicle `params` (`PersonalVehicleParams`), absent `{}`: core
 * iterates `kinds` and `cycle` and reads `onFoot`'s members.
 */
function personalParamsArg(method, value, name) {
	if (value === undefined || value === null) return {};
	needObject(method, value, name);
	optionalArg(value.kinds, (v) => needArray(method, v, `${name}.kinds`));
	optionalArg(value.cycle, (v) => needArray(method, v, `${name}.cycle`));
	optionalArg(value.onFoot, (v) => needObject(method, v, `${name}.onFoot`));
	return value;
}

/** The personal-vehicle tuning a row plays with: core's `personalVehicleTuning` over `args.params`. */
function personalTuningOf(method, args) {
	return personalVehicleTuning(coded('invalid-input', () => personalParamsArg(method, args.params, 'params')));
}

/** A `PersonalVehicleState` `{ riding: { <actor>: <kind> } }` (what the last personal row answered). */
function personalStateArg(method, value) {
	needObject(method, value, 'state');
	needObject(method, value.riding, 'state.riding');
	return value;
}

/** A saved `riding` map `{ <actor>: <kind> }` (absent: nobody riding). */
function ridingArg(method, value, name) {
	return optionalArg(value, (v) => needObject(method, v, name));
}

/**
 * The parts `traversalSaveBlock` copies, each one a layer's `serialize()` (or null):
 * core maps `planner.actors` and `.blocked`, spreads each actor's `modes` and reads
 * its `lent`, maps `vehicles.vehicles` and spreads each one's `occupants`, spreads
 * `fastTravel.discovered`; `riding` is the save rows `{ <actor>: <kind> }`.
 */
function traversalSavePartsOf(method, args) {
	return coded('invalid-input', () => {
		const planner = optionalArg(args.planner, (p) => {
			needObject(method, p, 'planner');
			objectList(method, p.actors, 'planner.actors').forEach((a, i) => {
				stringList(method, a.modes, `planner.actors[${i}].modes`);
				optionalArg(a.lent, (l) => lentArg(method, l, `planner.actors[${i}].lent`));
			});
			objectList(method, p.blocked, 'planner.blocked');
			return p;
		});
		const vehicles = optionalArg(args.vehicles, (v) => {
			needObject(method, v, 'vehicles');
			objectList(method, v.vehicles, 'vehicles.vehicles').forEach((row, i) => needArray(method, row.occupants, `vehicles.vehicles[${i}].occupants`));
			return v;
		});
		const fastTravel = optionalArg(args.fastTravel, (f) => {
			needObject(method, f, 'fastTravel');
			needArray(method, f.discovered, 'fastTravel.discovered');
			return f;
		});
		const riding = ridingArg(method, args.riding, 'riding');
		return { planner: planner ?? null, vehicles: vehicles ?? null, fastTravel: fastTravel ?? null, riding: riding === undefined ? null : { riding } };
	});
}

/**
 * A traversal session's view: what each layer remembers, as a save carries it —
 * core's `TraversalPlanner.serialize()`, `VehicleRegistry.serialize()`,
 * `FastTravelDirector.serialize()` and `personalVehicleSaveRows()` of who rides what.
 * A session that runs the vehicles pack without traversal has no planner and no
 * director: `planner` and `fastTravel` are null.
 */
function traversalSessionView(s) {
	return plain({
		planner: s.planner ? s.planner.serialize() : null,
		vehicles: s.registry.serialize(),
		fastTravel: s.director ? s.director.serialize() : null,
		riding: personalVehicleSaveRows(s.riding),
	});
}

/** A scripted probe's answers `{ <link id>: passable }` (a link not listed is unanswered, so passable). */
function probeTableArg(method, value, name) {
	needObject(method, value, name);
	for (const [link, passable] of Object.entries(value)) {
		if (typeof passable !== 'boolean') throw refuse(method, `\`${name}.${link}\` must be a boolean`);
	}
	return value;
}

/** A scripted locomotion host's `stuck` `{ <destination>: <where the host leaves the actor> }`. */
function stuckTableArg(method, value, name) {
	needObject(method, value, name);
	for (const [to, at] of Object.entries(value)) needString(method, at, `${name}.${to}`);
	return value;
}

const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

/**
 * One personal-vehicle verb inside a traversal session, wired as core's doc §8 says a
 * host wires it: the rider's registry vehicle (`VehicleRegistry.vehicleOf`) is the
 * request's `inVehicle`; a performed verb hands `personalVehicleModes(…)` of the
 * planner's modes and lent record to `TraversalPlanner.setModes(actor, modes, lent)`.
 * Answers `{ result, delta }`: core's `PersonalVehicleResult` without `state` (the
 * session holds it; the view's `riding`), and the planner's delta (null when refused).
 */
async function personalSessionVerb(s, verb, op) {
	const m = 'traversal.session.apply';
	const actor = op.actor;
	const request = { actor, inVehicle: s.registry.vehicleOf(actor) ?? null };
	const before = hasOwn(s.riding.riding, actor) ? s.riding.riding[actor] : null;
	let r;
	if (verb === 'mount') {
		const kind = coded('invalid-input', () => needString(m, op.kind, 'kind'));
		r = mountPersonalVehicle(s.riding, { ...request, kind }, s.ptuning);
	} else if (verb === 'dismount') {
		r = dismountPersonalVehicle(s.riding, request, s.ptuning);
	} else {
		r = cyclePersonalVehicle(s.riding, request, s.ptuning);
	}
	s.riding = r.state;
	let delta = null;
	// No planner (the vehicles pack without traversal): no mode is lent, as core's vehicles-only runner plays it.
	if (r.ok && s.planner) {
		const held = personalVehicleModes({ modes: s.planner.modesOf(actor), lent: s.planner.lentOf(actor) }, before, r.kind, s.ptuning);
		delta = await s.planner.setModes(actor, held.modes, held.lent);
	}
	const { state: _state, ...result } = r;
	return { result, delta };
}

/**
 * The movement rows check only the JSON types core's TypeScript declares and core
 * does not read itself: `mode` one of core's `CAMERA_MODES` (core indexes its
 * tables by it; anything else throws inside core), `feet` a point of three finite
 * numbers (`MovementVec3`; core builds the pivot from it unread), `view` an object
 * when present (absent or null is `{}`, as core's runner passes it), `solids` and
 * `exclude` arrays when present (absent or null is `[]`; a string would be walked
 * by character), each `exclude` entry a string, and `running` a boolean when
 * present. Everything else goes to core AS IS, because core reads it and its
 * corpus pins the reading: a solid that is not a readable box (counted in
 * `unreadable`), a view yaw that is not a number (the opening yaw, else
 * `missing-view-yaw`), a radius (`invalid-radius`), a move or a walk
 * (`invalid-move`, `invalid-walk`), a building (no solid), a slope or a rise that
 * is not a number (null).
 */
function movementModeOf(method, value) {
	return oneOf(method, value, CAMERA_MODES, 'mode');
}

function movementFeetOf(method, value) {
	const feet = needObject(method, value, 'feet');
	for (const k of ['x', 'y', 'z']) needNumber(method, feet[k], `feet.${k}`);
	return feet;
}

function movementSolidsOf(method, value) {
	return optArrayValue(method, value, 'solids') ?? [];
}

/** A stated prop (`entities.props[]`) and the board it may host: `{ prop, board? }`. */
function statedPropOf(method, args) {
	return [needObject(method, args.prop, 'prop'), optObject(method, args.board, 'board') ?? null];
}

/** A `ContainerRecord`: a JSON object (core reads every field of it itself). */
function containerOf(method, value, name = 'container') {
	return needObject(method, value, name);
}

/**
 * A `ContainerContext` (absent or null is `{}`, as core defaults it): the held
 * item ids and the buildings are arrays when present (a string's `includes`
 * would answer for its characters), `now` an ISO string or epoch ms.
 */
function containerContextOf(method, value) {
	const ctx = optObject(method, value, 'context') ?? {};
	optArrayValue(method, ctx.playerItemIds, 'context.playerItemIds');
	(optArrayValue(method, ctx.buildings, 'context.buildings') ?? []).forEach((b, i) =>
		needObject(method, b, `context.buildings[${i}]`),
	);
	nowOf(method, ctx.now, 'context.now');
	return ctx;
}

/** `now`: absent, null, an ISO date-time string or epoch milliseconds. */
function nowOf(method, value, name) {
	if (value !== undefined && value !== null && typeof value !== 'string' && typeof value !== 'number') {
		throw refuse(method, `\`${name}\` must be an ISO date-time string or epoch milliseconds`);
	}
	return value;
}

/** `DoorBuildingInput[]`: an array of JSON objects. */
function doorBuildingsOf(method, value) {
	return needArray(method, value, 'buildings').map((b, i) => needObject(method, b, `buildings[${i}]`));
}

/** `inside`: the building the player is in, or null (absent is null). */
function insideOf(method, value) {
	return value === undefined || value === null ? null : needString(method, value, 'inside');
}

/**
 * The `currentState.player` slice the inventory loads ({ gold, inventory }):
 * absent or null is an empty pack, as core's corpus runner opens one. `gold` goes
 * to core unchecked (core loads anything not finite as 0, and its corpus pins
 * `gold: null`); `inventory` is an array when present; its entries go to core,
 * which skips one with no id.
 */
function inventorySliceOf(method, value, name) {
	const player = optObject(method, value, name);
	if (player === undefined) return { gold: 0, inventory: [] };
	optArrayValue(method, player.inventory, `${name}.inventory`);
	return player;
}

/**
 * The inventory panel's view after a call: exactly the state core's P6 corpus
 * records after every step (`props-corpus.ts`, `inventorySnapshot`): the filter,
 * `{ total, shown }`, the gold, `rows()` with each item row's live `item` left
 * out (`inventory.apply`'s `get` returns the stored item), the equipped item's id
 * in each slot (or null), and `toSaveState()` — what a save writes.
 */
function inventoryView(model) {
	const equipment = model.equipment();
	return plain({
		filter: model.currentFilter(),
		counts: model.counts(),
		gold: model.getGold(),
		rows: model.rows().map((row) => {
			if (row.kind !== 'item') return row;
			const { item: _item, ...rest } = row;
			return rest;
		}),
		equipment: Object.fromEntries(
			Object.entries(equipment).map(([slot, item]) => [slot, item ? (item.id ?? item.itemId) : null]),
		),
		save: model.toSaveState(),
	});
}

/**
 * The `inventory.apply` ops: core's corpus steps (`conformance/ui/inventory-cases.json`)
 * by their names, plus what a game needs beside them (`get`, `items`, `load`,
 * `clear`). Each result is core's: a boolean for `add`, `remove`, `remove_gold`
 * and `equip_flag`, null for the others; `get` answers the stored item or null,
 * `items` every stored item as `{ id, name, item }`.
 */
function inventoryOps(m) {
	// JSON has no NaN: an `amount` of null is a non-finite amount, which core
	// ignores (set/add) or refuses (remove), as the corpus writes it.
	const amount = (op) => (op.amount === null ? Number.NaN : needNumber(m, op.amount, 'amount'));
	return {
		add: ({ model }, op) => model.addItem(needObject(m, op.item, 'item')),
		remove: ({ model }, op) => {
			const id = needString(m, op.item, 'item');
			return op.quantity === undefined || op.quantity === null
				? model.removeItem(id)
				: model.removeItem(id, needNumber(m, op.quantity, 'quantity'));
		},
		filter: ({ model }, op) => {
			model.setFilter(needString(m, op.filter, 'filter'));
		},
		toggle: ({ model }, op) => {
			model.toggleGroup(needString(m, op.group, 'group'));
		},
		set_gold: ({ model }, op) => {
			model.setGold(amount(op));
		},
		add_gold: ({ model }, op) => {
			model.addGold(amount(op));
		},
		remove_gold: ({ model }, op) => model.removeGold(amount(op)),
		// What a host's equip handler does to the row's item (Babylon's
		// handleEquipItem, core's corpus step `equip_flag`): writes `equipped` on the
		// STORED object; false when nothing is held under that id.
		equip_flag: ({ model }, op) => {
			const id = needString(m, op.item, 'item');
			if (typeof op.equipped !== 'boolean') throw refuse(m, '`equipped` must be a boolean');
			const item = model.getItem(id);
			if (item) item.equipped = op.equipped;
			return !!item;
		},
		get: ({ model }, op) => plain(model.getItem(needString(m, op.item, 'item')) ?? null),
		// Every stored item in insertion order, with core's id and display name for
		// it (`inventoryEntryId`, `inventoryItemName`): what a host lists when it
		// needs the whole pack, which `rows` (filtered, folded) is not.
		items: ({ model }) =>
			plain(model.allItems().map((item) => ({ id: inventoryEntryId(item), name: inventoryItemName(item), item }))),
		load: ({ model }, op) => {
			model.loadFromSaveState(inventorySliceOf(m, op.player, 'player'));
		},
		clear: ({ model }) => {
			model.clearAll();
		},
	};
}

/** A `NoticeBoardInput`, its fields checked for the JSON types core declares. */
function noticeBoardInputOf(method, args) {
	const input = { notices: optArrayValue(method, args.notices, 'notices') ?? [] };
	if (args.fluency !== undefined && args.fluency !== null) input.fluency = needNumber(method, args.fluency, 'fluency');
	for (const key of ['read', 'answered']) {
		const list = optArrayValue(method, args[key], key);
		if (list !== undefined) input[key] = list.map((id, i) => needString(method, id, `${key}[${i}]`));
	}
	const status = optObject(method, args.questStatus, 'questStatus');
	if (status !== undefined) {
		for (const [quest, value] of Object.entries(status)) needString(method, value, `questStatus.${quest}`);
		input.questStatus = status;
	}
	return input;
}

// ── progression and skill trees (PL.native-progression-rows) ──────────────────

/** `{ ok: true, value }`: every progression and skill row's answer; a refusal core returns is IN the value. */
function okValue(value) {
	return { ok: true, value: plain(value) };
}

/** An optional JSON object (absent or null → undefined, core's default applies). */
function optionalObject(method, value, name) {
	return optionalArg(value, (v) => needObject(method, v, name));
}

/** An optional array (absent or null → undefined, core's default applies). */
function optionalList(method, value, name) {
	return optionalArg(value, (v) => needArray(method, v, name));
}

/**
 * The tracker's numbers: `tuning` (the pack's parameters, any subset of core's
 * `GamificationTuning`) over core's `GAMIFICATION_TUNING`, as the pack's
 * parameters override core's defaults.
 */
function gamificationTuningOf(method, args) {
	return { ...GAMIFICATION_TUNING, ...(optionalObject(method, args.tuning, 'tuning') ?? {}) };
}

/** A `SkillTuning` core reads unread (`levelXp`, the defaults): a JSON object. */
function skillTuningArg(method, value, name = 'tuning') {
	return coded('invalid-input', () => needObject(method, value, name));
}

/** A JSON null (core's runner's "nothing declares it") is core's `undefined`. */
function orUndefined(value) {
	return value === null ? undefined : value;
}

/**
 * The skill session's own call: `fn(progression)`'s answer as `{ ok: true, value }`,
 * with `events` — what core raised on the session's bus during THIS call, in order.
 */
async function skillCall(s, fn) {
	s.events.length = 0;
	const value = await fn(s.progression);
	return { ok: true, value: plain(value), events: s.events.splice(0) };
}

/** `actor` (an id) and `field` (a skill or node id) as strings: core keys maps by them unread. */
function skillActorArgs(method, args, field) {
	return coded('invalid-input', () => {
		needString(method, args.actor, 'actor');
		if (field) needString(method, args[field], field);
		return args;
	});
}

// ── system packs ──────────────────────────────────────────────────────────────

/** The `{ index, manifests }` core's composer takes, checked for shape only. */
function catalogOf(method, value) {
	const catalog = needObject(method, value, 'catalog');
	const index = needObject(method, catalog.index, 'catalog.index');
	needArray(method, index.packs, 'catalog.index.packs').forEach((row, i) =>
		needObject(method, row, `catalog.index.packs[${i}]`),
	);
	needArray(method, catalog.manifests, 'catalog.manifests').forEach((m, i) =>
		needObject(method, m, `catalog.manifests[${i}]`),
	);
	return { index, manifests: catalog.manifests };
}

// ── layout ────────────────────────────────────────────────────────────────────

/**
 * One layout row: the args ARE the corpus case's `input` (fixtures resolved by
 * the caller), answered by core's `runLayoutOp` — which also turns -0 into 0, the
 * one normalisation the corpus pins. A row adds no check of its own: core's
 * reader refuses a malformed input with `layout corpus: …`.
 */
function layoutRow(op) {
	return (args) => runLayoutOp(op, args);
}

/**
 * One composition row: core's `runCompositionOp` under core's
 * `DEFAULT_COMPOSITION_RULES`, with the input's own `ruleOverrides` applied by
 * core (`applyRuleOverrides`), never by the row.
 */
function compositionRow(op) {
	return (args) => runCompositionOp(op, args);
}

// ── saves ─────────────────────────────────────────────────────────────────────

/**
 * Core's migration chain and its outcome, EXACTLY as core answers: the row
 * adds nothing to `outcome` and takes `significant` from core's own
 * `isMigrationOutcomeSignificant` over that unchanged outcome.
 *
 * At the pin, `migrateSaveFileWithOutcome` declares `orphanExtensionKeys` and
 * `droppedFacts` but leaves them empty ("populated by ... sibling stories"), so
 * this row reports them empty too. Filling them is a core change (with a core
 * corpus case), never a bridge one (GAUNTLET.md rule 1); the bridge picks it
 * up by re-pinning.
 */
function migrateWithOutcome(saveFile) {
	const { save, outcome } = migrateSaveFileWithOutcome(saveFile);
	return { saveFile: save, outcome, significant: isMigrationOutcomeSignificant(outcome) };
}

// ── the village-state save (PL.native-village-save-rows) ──────────────────────
// The rows' own checks, all coded `[invalid-input]`, are on what core
// dereferences unread: the save document (every function reads its members), the
// write's and read's options (the agent CURIEs and the board slots are built from
// them), a world id and a runtime (a string, or null for the legacy runtime).
// Everything core reads defensively (the game state, a stored block, a timestamp,
// a clock) is handed over as it came, and core answers it, refusals included.

/** A save document: core's functions read its members unread. */
function villageSaveArg(method, value) {
	return coded('invalid-input', () => needObject(method, value, 'save'));
}

/** `runtime`: a string, or null (absent too) for the legacy runtime, which stamps nothing. */
function runtimeArg(method, value) {
	return coded('invalid-input', () => (value === undefined || value === null ? null : needString(method, value, 'runtime')));
}

/** `WriteGameStateOptions`: every member is written into a board unread. */
function villageWriteOptions(method, value, name) {
	return coded('invalid-input', () => {
		needObject(method, value, name);
		for (const k of ['worldId', 'runtime', 'positionFrame']) needString(method, value[k], `${name}.${k}`);
		needNumber(method, value.tick, `${name}.tick`);
		return { worldId: value.worldId, runtime: value.runtime, positionFrame: value.positionFrame, tick: value.tick };
	});
}

/** `ReadGameStateOptions`: `worldId`, and `runtime` (absent or null: every villager board of the world). */
function villageReadOptions(method, value, name) {
	return coded('invalid-input', () => {
		needObject(method, value, name);
		needString(method, value.worldId, `${name}.worldId`);
		if (value.runtime === undefined || value.runtime === null) return { worldId: value.worldId };
		return { worldId: value.worldId, runtime: needString(method, value.runtime, `${name}.runtime`) };
	});
}

/**
 * A core refusal as JSON: `{ code, field, found?, expected?, keys?, message }`,
 * every key core set and none it left undefined (so `found: null`, "no version",
 * stays, and an absent `keys` stays absent). The message is core's sentence for
 * a log; the corpus pins the rest.
 */
function refusalOf(refusal) {
	return plain(refusal);
}

/** A checked write's answer in the corpus's shape: `{ ok: true, currentState, conversations }` or `{ ok: false, refusal }`. */
function villageWritten(r) {
	if (!r.ok) return { ok: false, refusal: refusalOf(r.refusal) };
	return { ok: true, currentState: plain(r.value.currentState), conversations: plain(r.value.conversations) };
}

/** A checked read's answer in the corpus's shape: `{ ok: true, gameState }` or `{ ok: false, refusal }`. */
function villageRead(r) {
	if (!r.ok) return { ok: false, refusal: refusalOf(r.refusal) };
	return { ok: true, gameState: plain(r.value) };
}

// ── the runtime save and the interior save (PL.native-runtime-save-rows) ──────
// Core's `RuntimeSave` (`runtime-save`) is one save document a running game holds, so its
// rows are a SESSION (`save.runtime.create`, `save.runtime.apply`); core's `props/interior-save`
// is values in and out (`save.interior.*`). The rows' own checks, coded `[invalid-input]`, are
// on what core dereferences unread: the fresh and loaded save documents (the checked read and
// writer read their members), the read and write options (as the save.village rows check
// them), the two points `interiorFramePoint` subtracts, the read interior state
// `interiorLayoutOf` reads, the building `statedInteriorState` reads and the buildings
// `interiorLoadOf` searches. Everything core reads defensively (a game state, an interior
// state, a saved position or rotation, an interior's extent) is handed over as it came.

/** The runtime save as a session's view: `{ runtimeSave, fresh }`, core's `current()` and `isFresh()`. */
function runtimeSaveView(rs) {
	return { runtimeSave: plain(rs.current()), fresh: rs.isFresh() };
}

/**
 * A Load's answer (core's `RuntimeSaveLoadResult`): `{ ok: true, gameState }`, or `{ ok: false,
 * refusal, outcome, message }`, the refusal whole (`refusalOf`), the slot outcome and the
 * message the refused Load shows.
 */
function runtimeLoaded(r) {
	if (!r.ok) return { ok: false, refusal: refusalOf(r.refusal), outcome: r.outcome, message: r.message };
	return { ok: true, gameState: plain(r.gameState) };
}

/** A Save's answer (core's `RuntimeSaveWriteResult`): `{ ok: true, save }`, the runtime save as written, or `{ ok: false, refusal }`. */
function runtimeSaved(r) {
	if (!r.ok) return { ok: false, refusal: refusalOf(r.refusal) };
	return { ok: true, save: plain(r.save) };
}

// ── the language rows (PL.native-language-rows) ───────────────────────────────
// Core's language kernels take a state and return a new one; a row hands the state
// over as JSON and answers core's result as JSON. Core's refusals (`empty_word`,
// `unknown_encounter`, `no_target_language`, `empty_line`, `no_turns`,
// `nothing_in_reach`, `no_prompt`, `no_quiz`) are VALUES in core's shape (`{ ok:
// false, ..., refusal }`); core states them as codes and no message, so none is
// added. `[invalid-input]` is only for what core dereferences unread: a book core's
// own save reader cannot read, a state, list or string a kernel indexes, an
// enumeration core's types declare.

/**
 * A language book: read with core's own reader of a stored book (`readLanguageBlock`,
 * the reader the village save's checked write and read use for
 * `extensions.languageLearning`), so a book the save would refuse is refused here,
 * naming core's keys. The book core reads (every member defaulted as core's reader
 * defaults it) is what the row hands core.
 */
function languageBookArg(method, value, name = 'book') {
	coded('invalid-input', () => needObject(method, value, name));
	const read = readLanguageBlock({ book: value });
	if (!read.ok) {
		coded('invalid-input', () => {
			throw refuse(method, `\`${name}\` is not a book core's save reader reads: ${read.keys.map((k) => k.replace(/^book/, name)).join(', ')}`);
		});
	}
	return read.value.book;
}

/** One of core's CEFR bands (`CEFRLevel`). */
function cefrArg(method, value, name) {
	return coded('invalid-input', () => oneOf(method, value, CEFR_ORDER, name));
}

/** A string, absent or null (core reads these through `??` or truthiness). */
function optStringOrNull(method, value, name) {
	if (value !== undefined && value !== null) needString(method, value, name);
	return value;
}

/** An `Encounter`: `word` a string (core trims it), the rest strings when present; `type` is core's to refuse. */
function encounterArg(method, value) {
	return coded('invalid-input', () => {
		needObject(method, value, 'encounter');
		needString(method, value.word, 'encounter.word');
		for (const k of ['meaning', 'language', 'category', 'context']) optStringOrNull(method, value[k], `encounter.${k}`);
		const { do: _do, ...e } = value;
		return e;
	});
}

/** A `GrammarFeedbackIn`: core's three statuses; each error's `pattern` a string (it keys a row). */
function grammarFeedbackArg(method, value) {
	return coded('invalid-input', () => {
		needObject(method, value, 'feedback');
		oneOf(method, value.status, ['correct', 'corrected', 'no_target_language'], 'feedback.status');
		(optArrayValue(method, value.errors, 'feedback.errors') ?? []).forEach((err, i) => {
			needObject(method, err, `feedback.errors[${i}]`);
			needString(method, err.pattern, `feedback.errors[${i}].pattern`);
			for (const k of ['incorrect', 'corrected', 'explanation']) optStringOrNull(method, err[k], `feedback.errors[${i}].${k}`);
		});
		return value;
	});
}

/** A `ConversationIn`: the counts are numbers, `wordsUsed` strings. */
function conversationArg(method, value) {
	return coded('invalid-input', () => {
		needObject(method, value, 'conversation');
		for (const k of ['turns', 'targetPercent', 'grammarCorrect', 'grammarErrors']) needNumber(method, value[k], `conversation.${k}`);
		stringList(method, value.wordsUsed, 'conversation.wordsUsed');
		optStringOrNull(method, value.npcName, 'conversation.npcName');
		return value;
	});
}

/** `SerializedFact[]` or null: each fact an object whose `args` is a list (core reads its length). */
function factsArg(method, value) {
	return coded('invalid-input', () => {
		if (value === undefined || value === null) return null;
		needArray(method, value, 'facts').forEach((f, i) => {
			needObject(method, f, `facts[${i}]`);
			needArray(method, f.args, `facts[${i}].args`);
		});
		return value;
	});
}

/** A tuning: absent or null (core's default applies), else every key of core's default, of the same JSON type. */
function tuningArg(method, value, name, defaults) {
	return coded('invalid-input', () => {
		if (value === undefined || value === null) return undefined;
		needObject(method, value, name);
		for (const [k, d] of Object.entries(defaults)) {
			if (typeof value[k] !== typeof d || (typeof d === 'number' && !Number.isFinite(value[k]))) {
				throw refuse(method, `\`${name}.${k}\` must be a ${typeof d} (core's tuning)`);
			}
		}
		if ('kind' in defaults) oneOf(method, value.kind, ['vocabulary', 'knowledge'], `${name}.kind`);
		return value;
	});
}

/** A record of JSON objects (core spreads or indexes each member). */
function objectRecord(method, value, name) {
	needObject(method, value, name);
	for (const [k, v] of Object.entries(value)) needObject(method, v, `${name}.${k}`);
	return value;
}

/** An `IdentificationState`: `targets` objects with a string `id`, `progress` a record of `IdentificationProgress` (`attempts` and `bestScore` numbers, `identified` a boolean). */
function identificationStateArg(method, value, name = 'identification') {
	return coded('invalid-input', () => {
		needObject(method, value, name);
		needArray(method, value.targets, `${name}.targets`).forEach((t, i) => {
			needObject(method, t, `${name}.targets[${i}]`);
			needString(method, t.id, `${name}.targets[${i}].id`);
		});
		for (const [k, p] of Object.entries(objectRecord(method, value.progress, `${name}.progress`))) {
			needNumber(method, p.attempts, `${name}.progress.${k}.attempts`);
			needBoolean(method, p.identified, `${name}.progress.${k}.identified`);
			needNumber(method, p.bestScore, `${name}.progress.${k}.bestScore`);
		}
		return value;
	});
}

/** A `NamingState`: `objects` with a string `objectId`, `attempts` a record, `named` strings. */
function namingStateArg(method, value, name = 'naming') {
	return coded('invalid-input', () => {
		needObject(method, value, name);
		needArray(method, value.objects, `${name}.objects`).forEach((o, i) => {
			needObject(method, o, `${name}.objects[${i}]`);
			needString(method, o.objectId, `${name}.objects[${i}].objectId`);
		});
		needObject(method, value.attempts, `${name}.attempts`);
		stringList(method, value.named, `${name}.named`);
		return value;
	});
}

/** A `CollectionState`: the seed, tags with a string `objectId` and a position, the pool's `[category, answers]`, `collected`, `quizzes`. */
function collectionStateArg(method, value, name = 'collection') {
	return coded('invalid-input', () => {
		needObject(method, value, name);
		needString(method, value.seed, `${name}.seed`);
		needArray(method, value.tags, `${name}.tags`).forEach((t, i) => {
			needObject(method, t, `${name}.tags[${i}]`);
			needString(method, t.objectId, `${name}.tags[${i}].objectId`);
			needObject(method, t.position, `${name}.tags[${i}].position`);
		});
		needArray(method, value.pool, `${name}.pool`).forEach((p, i) => {
			needArray(method, p, `${name}.pool[${i}]`);
			stringList(method, p[1], `${name}.pool[${i}][1]`);
		});
		stringList(method, value.collected, `${name}.collected`);
		needObject(method, value.quizzes, `${name}.quizzes`);
		return value;
	});
}

/** A `LanguagePromptState`: `pick` null or `{ kind: identify|name, id }`, `quiz` null or an object id, `offered` ids. */
function promptStateArg(method, value, name = 'state') {
	return coded('invalid-input', () => {
		needObject(method, value, name);
		if (value.pick !== null) {
			needObject(method, value.pick, `${name}.pick`);
			oneOf(method, value.pick.kind, ['identify', 'name'], `${name}.pick.kind`);
			needString(method, value.pick.id, `${name}.pick.id`);
		}
		if (value.quiz !== null) needString(method, value.quiz, `${name}.quiz`);
		stringList(method, value.offered, `${name}.offered`);
		return value;
	});
}

/** A `PickWorld`: the identification and naming states, the translations' key, the two tunings (absent: core's). */
function pickWorldArg(method, value) {
	coded('invalid-input', () => needObject(method, value, 'world'));
	const world = {
		identification: identificationStateArg(method, value.identification, 'world.identification'),
		naming: namingStateArg(method, value.naming, 'world.naming'),
		targetLanguage: coded('invalid-input', () => needString(method, value.targetLanguage, 'world.targetLanguage')),
	};
	const identifyTuning = tuningArg(method, value.identifyTuning, 'world.identifyTuning', IDENTIFICATION_TUNING);
	const namingTuning = tuningArg(method, value.namingTuning, 'world.namingTuning', NAMING_TUNING);
	if (identifyTuning) world.identifyTuning = identifyTuning;
	if (namingTuning) world.namingTuning = namingTuning;
	return world;
}

/** A `WorldObjectIn`: a string `id`, a string `role` (core lower-cases it), a position with numeric `x` and `z`; each translation a string `targetWord`, and `pronunciation` and `category` strings when present (a null refused: core declares them optional strings). */
function worldObjectArg(method, value, name) {
	needObject(method, value, name);
	needString(method, value.id, `${name}.id`);
	optStringOrNull(method, value.role, `${name}.role`);
	needObject(method, value.position, `${name}.position`);
	needNumber(method, value.position.x, `${name}.position.x`);
	needNumber(method, value.position.z, `${name}.position.z`);
	if (value.translations !== undefined && value.translations !== null) {
		for (const [k, t] of Object.entries(objectRecord(method, value.translations, `${name}.translations`))) {
			needString(method, t.targetWord, `${name}.translations.${k}.targetWord`);
			for (const f of ['pronunciation', 'category']) if (t[f] !== undefined) needString(method, t[f], `${name}.translations.${k}.${f}`);
		}
	}
	return value;
}

/** A point `{ x, z }` (a `y` is carried as sent; the prompt selector reads x and z). */
function xzArg(method, value, name) {
	needObject(method, value, name);
	needNumber(method, value.x, `${name}.x`);
	needNumber(method, value.z, `${name}.z`);
	return value;
}

/** A `HoverState`: its band, its target language (or null), the cache's `[key, hint]` pairs, the records, the counter, the pending keys. */
function hoverStateArg(method, value, name = 'state') {
	return coded('invalid-input', () => {
		needObject(method, value, name);
		oneOf(method, value.cefr, CEFR_ORDER, `${name}.cefr`);
		optStringOrNull(method, value.targetLanguage, `${name}.targetLanguage`);
		needArray(method, value.cache, `${name}.cache`).forEach((pair, i) => {
			needArray(method, pair, `${name}.cache[${i}]`);
			needString(method, pair[0], `${name}.cache[${i}][0]`);
			needObject(method, pair[1], `${name}.cache[${i}][1]`);
		});
		needObject(method, value.seen, `${name}.seen`);
		objectRecord(method, value.mastery, `${name}.mastery`);
		needNumber(method, value.newWordIndex, `${name}.newWordIndex`);
		stringList(method, value.pending, `${name}.pending`);
		return value;
	});
}

/** A `ChatSession`: the NPC's name, the turns, the words used (strings), the grammar counts. */
function chatSessionArg(method, value, name = 'session') {
	return coded('invalid-input', () => {
		needObject(method, value, name);
		needString(method, value.npcName, `${name}.npcName`);
		for (const k of ['turns', 'grammarCorrect', 'grammarErrors']) needNumber(method, value[k], `${name}.${k}`);
		stringList(method, value.wordsUsed, `${name}.wordsUsed`);
		return value;
	});
}

/** A heard `ChatGrammarCheck`: core's three statuses, `errorCount` a number and `errors` a list when present. */
function chatCheckArg(method, value) {
	return coded('invalid-input', () => {
		needObject(method, value, 'check');
		oneOf(method, value.status, ['correct', 'corrected', 'no_target_language'], 'check.status');
		if (value.errorCount !== undefined && value.errorCount !== null) needNumber(method, value.errorCount, 'check.errorCount');
		optArrayValue(method, value.errors, 'check.errors');
		return value;
	});
}

/** `ChatWordsIn`: the book (read as `language.book.*` reads it) and the world's words when given. */
function chatWordsArg(method, args) {
	const book = languageBookArg(method, args.book);
	if (args.worldWords === undefined) return { book };
	return { book, worldWords: coded('invalid-input', () => stringList(method, args.worldWords, 'worldWords')) };
}

/** A `DifficultyState`: its level, the turn count, the last scores, the run counters. */
function difficultyStateArg(method, value, name = 'state') {
	return coded('invalid-input', () => {
		needObject(method, value, name);
		oneOf(method, value.level, ['none', 'scaffolded', 'stretch'], `${name}.level`);
		for (const k of ['turns', 'high', 'low', 'scaffolded', 'stretched']) needNumber(method, value[k], `${name}.${k}`);
		needArray(method, value.history, `${name}.history`).forEach((h, i) => needNumber(method, h, `${name}.history[${i}]`));
		return value;
	});
}

/** `TurnMetrics`: four counts, and `quality` (0..100) when present. */
function turnMetricsArg(method, value) {
	return coded('invalid-input', () => {
		needObject(method, value, 'metrics');
		for (const k of ['grammarErrors', 'grammarChecked', 'targetWords', 'totalWords']) needNumber(method, value[k], `metrics.${k}`);
		if (value.quality !== undefined && value.quality !== null) needNumber(method, value.quality, 'metrics.quality');
		return value;
	});
}

// Slice 2's boundary (bank-profile.ts, adaptation.ts, pronunciation.ts). The enumerations
// below are core's declared TypeScript types, which leave no value at run time: core's
// `TranslationDisplayMode`, `ScaffoldingLevel`, `NpcLanguageMode`, `WordDifficulty` and
// `WordMatch` (the vocabulary sorts and the card interactions core exports, and they are
// imported above).
const TRANSLATION_DISPLAY_MODES = ['inline', 'hover', 'click'];
const SCAFFOLDING_LEVELS = ['none', 'scaffolded', 'stretch'];
const NPC_LANGUAGE_MODES = ['bilingual', 'simplified', 'natural'];
const WORD_DIFFICULTIES = ['beginner', 'intermediate', 'advanced'];
const WORD_MATCHES = ['exact', 'close', 'missed', 'extra'];

/** A `BankQuery`: absent or null is `{}`; each member absent or null reads as core's `??` default (a `limit` must be a number: core slices by it). */
function bankQueryArg(method, value) {
	return coded('invalid-input', () => {
		if (value === undefined || value === null) return {};
		needObject(method, value, 'query');
		const q = {};
		if (value.category !== undefined && value.category !== null) q.category = needString(method, value.category, 'query.category');
		if (value.sort !== undefined && value.sort !== null) q.sort = oneOf(method, value.sort, VOCABULARY_SORTS, 'query.sort');
		if (value.limit !== undefined) q.limit = needNumber(method, value.limit, 'query.limit');
		if (value.due !== undefined && value.due !== null) q.due = stringList(method, value.due, 'query.due');
		if (value.cefr !== undefined && value.cefr !== null) q.cefr = oneOf(method, value.cefr, CEFR_ORDER, 'query.cefr');
		return q;
	});
}

/** `WeaknessOptions`: absent or null is `{}`; the three numbers absent or null (core's `??` defaults), `previous` a record of numbers. */
function weaknessOptionsArg(method, value) {
	return coded('invalid-input', () => {
		if (value === undefined || value === null) return {};
		needObject(method, value, 'options');
		const o = {};
		for (const k of ['minRatePermille', 'minAttempts', 'max']) {
			if (value[k] !== undefined && value[k] !== null) o[k] = needNumber(method, value[k], `options.${k}`);
		}
		if (value.previous !== undefined && value.previous !== null) {
			needObject(method, value.previous, 'options.previous');
			for (const [k, v] of Object.entries(value.previous)) needNumber(method, v, `options.previous.${k}`);
			o.previous = value.previous;
		}
		return o;
	});
}

/** A grammar row's `correct` and `incorrect` (core's `rateOf` reads only these). */
function grammarCountsArg(method, value, name = 'row') {
	return coded('invalid-input', () => {
		needObject(method, value, name);
		needNumber(method, value.correct, `${name}.correct`);
		needNumber(method, value.incorrect, `${name}.incorrect`);
		return value;
	});
}

/** The host's quest records (`LearningQuestIn[]`): a list of objects; core reads each field whatever its type. */
function learningQuestsArg(method, value) {
	return coded('invalid-input', () => {
		needArray(method, value, 'quests').forEach((q, i) => needObject(method, q, `quests[${i}]`));
		return value;
	});
}

/** `QuestRecordIn[]` (learningHistory's rows): `questType` a string or null, `status` a string, `completedAtMs` a number or null, `objectives` a list of objects. */
function questRecordsArg(method, value) {
	return coded('invalid-input', () => {
		needArray(method, value, 'history').forEach((q, i) => {
			const at = `history[${i}]`;
			needObject(method, q, at);
			optStringOrNull(method, q.questType, `${at}.questType`);
			needString(method, q.status, `${at}.status`);
			optNumber(method, q.completedAtMs, `${at}.completedAtMs`);
			(optArrayValue(method, q.objectives, `${at}.objectives`) ?? []).forEach((o, k) => needObject(method, o, `${at}.objectives[${k}]`));
		});
		return value;
	});
}

/** `AssessmentIn[]`: `cefrLevel` a string or null, `dimensionScores` a record of numbers, `completedAtMs` a number or null. */
function assessmentsArg(method, value) {
	return coded('invalid-input', () => {
		needArray(method, value, 'assessments').forEach((a, i) => {
			const at = `assessments[${i}]`;
			needObject(method, a, at);
			optStringOrNull(method, a.cefrLevel, `${at}.cefrLevel`);
			if (a.dimensionScores !== undefined && a.dimensionScores !== null) {
				needObject(method, a.dimensionScores, `${at}.dimensionScores`);
				for (const [k, v] of Object.entries(a.dimensionScores)) needNumber(method, v, `${at}.dimensionScores.${k}`);
			}
			optNumber(method, a.completedAtMs, `${at}.completedAtMs`);
		});
		return value;
	});
}

/** A string argument core defaults when absent (`native = 'English'`): absent or null passes nothing, so core's default applies. */
function defaultedString(method, value, name) {
	return coded('invalid-input', () => (value === undefined || value === null ? undefined : needString(method, value, name)));
}

/** `WordResult[]` (scorePhrase's words): `expected` a string, `match` core's `WordMatch`, `similarity` a number (`spoken` core does not read). */
function wordResultsArg(method, value) {
	return coded('invalid-input', () => {
		needArray(method, value, 'words').forEach((w, i) => {
			needObject(method, w, `words[${i}]`);
			needString(method, w.expected, `words[${i}].expected`);
			oneOf(method, w.match, WORD_MATCHES, `words[${i}].match`);
			needNumber(method, w.similarity, `words[${i}].similarity`);
		});
		return value;
	});
}

// Slice 3's boundary (world-words.ts, reading-writing.ts). As slices 1 and 2: `[invalid-input]`
// follows core's declared types for what core reads (a point's numbers, a target's or an
// object's word, a state core indexes, a quest's questions, a composition's `minWords` and
// `objectiveType`); a defaulted parameter absent or null takes core's default. The
// composition's objective types are core's type-only union `CompositionConfig['objectiveType']`.
const COMPOSITION_OBJECTIVE_TYPES = ['write_response', 'describe_scene'];

/** A `Vec3` (`{ x, y, z }`, every one a number: core compares squared distances over all three). */
function vec3Arg(method, value, name) {
	needObject(method, value, name);
	for (const k of ['x', 'y', 'z']) needNumber(method, value[k], `${name}.${k}`);
	return value;
}

/** A target's progress, which core reads for the asked target (`state.progress[id]`). */
function targetProgressArg(method, state, id) {
	return coded('invalid-input', () => {
		if (state.targets.some((t) => t.id === id)) needObject(method, state.progress[id], `state.progress.${id}`);
		return state;
	});
}

/** A `WorldObjectIn` as examine reads it: the point's fields, `name` and `description` strings when given, a `sign`'s three texts, and its `category` a string when present (a null refused: core declares `category?: string`). */
function examinedObjectArg(method, value, name) {
	worldObjectArg(method, value, name);
	optStringOrNull(method, value.name, `${name}.name`);
	optStringOrNull(method, value.description, `${name}.description`);
	if (value.sign !== undefined && value.sign !== null) {
		needObject(method, value.sign, `${name}.sign`);
		for (const k of ['signId', 'targetText', 'nativeText']) needString(method, value.sign[k], `${name}.sign.${k}`);
		if (value.sign.category !== undefined) needString(method, value.sign.category, `${name}.sign.category`);
	}
	return value;
}

/** A `CompositionConfig`: `questId` a string; `minWords` a number and `objectiveType` core's two, each absent or null for core's default. */
function compositionConfigArg(method, value) {
	return coded('invalid-input', () => {
		needObject(method, value, 'config');
		needString(method, value.questId, 'config.questId');
		const c = { ...value };
		if (value.minWords === undefined || value.minWords === null) delete c.minWords;
		else needNumber(method, value.minWords, 'config.minWords');
		if (value.objectiveType === undefined || value.objectiveType === null) delete c.objectiveType;
		else oneOf(method, value.objectiveType, COMPOSITION_OBJECTIVE_TYPES, 'config.objectiveType');
		return c;
	});
}

/** A listening quest's questions: `{ question, correctAnswer }`, both strings (core quotes one and splits the other). */
function listeningQuestionsArg(method, value, name) {
	needArray(method, value, name).forEach((q, i) => {
		needObject(method, q, `${name}[${i}]`);
		needString(method, q.question, `${name}[${i}].question`);
		needString(method, q.correctAnswer, `${name}[${i}].correctAnswer`);
	});
	return value;
}

/** A `ListeningState`: each quest's id, its two NPCs and language (string or null), questions, story, flags, answers and score. */
function listeningStateArg(method, value, name = 'state') {
	return coded('invalid-input', () => {
		needArray(method, value, name).forEach((q, i) => {
			const at = `${name}[${i}]`;
			needObject(method, q, at);
			needString(method, q.questId, `${at}.questId`);
			for (const k of ['storyNpcId', 'answerNpcId', 'targetLanguage', 'story']) {
				if (q[k] !== null) needString(method, q[k], `${at}.${k}`);
			}
			listeningQuestionsArg(method, q.questions, `${at}.questions`);
			for (const k of ['storyHeard', 'evaluated']) {
				if (typeof q[k] !== 'boolean') throw refuse(method, `\`${at}.${k}\` must be a boolean`);
			}
			stringList(method, q.answers, `${at}.answers`);
			if (q.score !== null) needNumber(method, q.score, `${at}.score`);
		});
		return value;
	});
}

// Slice 4's boundary (quest-feedback.ts, quest-types/, language/quest-templates.ts). As slices 1
// to 3, and as slice 3's verdict m1 asks: `[invalid-input]` follows core's declared types for every
// member core reads. A member present must be of its declared type: a null is refused where core
// declares an optional string, number, list or boolean, and taken where core declares `| null`
// (an objective's `order`; a state's nullable members). A defaulted parameter absent or null takes
// core's default (slices 2 and 3's reading (a)): `meanings`, `max`, an objective check's
// `accuracy` and `correct`. Where core reads a declared-optional member defensively (a `typeof`
// test, `Array.isArray`, `=== true`), the row still holds it to its declared type, so core's
// defensive reading is never reached through a row with a value core's types exclude.

/** A list of finite numbers. */
function numberList(method, value, name) {
	needArray(method, value, name).forEach((x, i) => needNumber(method, x, `${name}[${i}]`));
	return value;
}

/** A boolean. */
function needBoolean(method, value, name) {
	if (typeof value !== 'boolean') throw refuse(method, `\`${name}\` must be a boolean`);
	return value;
}

const QUEST_OBJECTIVE_STRINGS = ['id', 'description', 'target', 'difficulty', 'grammarFocus', 'category'];
const QUEST_OBJECTIVE_NUMBERS = ['requiredCount', 'maxAttempts', 'minAverageScore', 'currentCount', 'attempts'];
const QUEST_OBJECTIVE_STRING_LISTS = ['dependsOn', 'targetWords', 'wordsUsed', 'grammarPatterns', 'pronunciationPhrases'];
const QUEST_OBJECTIVE_BOOLEANS = ['completed', 'failed'];

/**
 * A `QuestObjectiveIn` (a quest's objective, or the lifecycle's record of it): `type` a string;
 * each member core declares, when present, of its declared type (`order` a number or null,
 * `pronunciationScores` numbers). Members core does not declare are not read.
 */
function questObjectiveArg(method, value, name) {
	needObject(method, value, name);
	needString(method, value.type, `${name}.type`);
	for (const k of QUEST_OBJECTIVE_STRINGS) if (value[k] !== undefined) needString(method, value[k], `${name}.${k}`);
	for (const k of QUEST_OBJECTIVE_NUMBERS) if (value[k] !== undefined) needNumber(method, value[k], `${name}.${k}`);
	for (const k of QUEST_OBJECTIVE_STRING_LISTS) if (value[k] !== undefined) stringList(method, value[k], `${name}.${k}`);
	for (const k of QUEST_OBJECTIVE_BOOLEANS) if (value[k] !== undefined) needBoolean(method, value[k], `${name}.${k}`);
	if (value.order !== undefined && value.order !== null) needNumber(method, value.order, `${name}.order`);
	if (value.pronunciationScores !== undefined) numberList(method, value.pronunciationScores, `${name}.pronunciationScores`);
	return value;
}

/** A list of `QuestObjectiveIn`. */
function questObjectivesArg(method, value, name = 'objectives') {
	return coded('invalid-input', () => {
		needArray(method, value, name).forEach((o, i) => questObjectiveArg(method, o, `${name}[${i}]`));
		return value;
	});
}

const FEEDBACK_STATE_NUMBERS = [
	'vocabularyUsed', 'vocabularyRequired', 'vocabularyProgress', 'grammarCorrect', 'grammarErrors', 'grammarAccuracy',
	'pronunciationAttempts', 'pronunciationPassed', 'pronunciationRequired', 'pronunciationAverage', 'pronunciationProgress',
	'grammarUsed', 'grammarRequired', 'grammarProgress', 'nextId',
];

/**
 * A `QuestFeedbackState` (what `language.questFeedback.initial` answered, and every row after it):
 * each member of core's declared type, each nested record's too. An objective's `index` must name
 * one of `objectiveLocks` (core sets `objectiveLocks[o.index].completed` unread when it completes
 * one).
 */
function questFeedbackStateArg(method, value, name = 'state') {
	return coded('invalid-input', () => {
		needObject(method, value, name);
		needString(method, value.questId, `${name}.questId`);
		const each = (list, at, check) => needArray(method, list, at).forEach((x, i) => {
			needObject(method, x, `${at}[${i}]`);
			check(x, `${at}[${i}]`);
		});
		const nums = (x, at, keys) => keys.forEach((k) => needNumber(method, x[k], `${at}.${k}`));
		const bools = (x, at, keys) => keys.forEach((k) => needBoolean(method, x[k], `${at}.${k}`));
		const strs = (x, at, keys) => keys.forEach((k) => needString(method, x[k], `${at}.${k}`));
		const strsOrNull = (x, at, keys) => keys.forEach((k) => x[k] !== null && needString(method, x[k], `${at}.${k}`));
		const numsOrNull = (x, at, keys) => keys.forEach((k) => x[k] !== null && needNumber(method, x[k], `${at}.${k}`));
		each(value.objectiveLocks, `${name}.objectiveLocks`, (x, at) => {
			strsOrNull(x, at, ['id']);
			numsOrNull(x, at, ['order']);
			stringList(method, x.dependsOn, `${at}.dependsOn`);
			bools(x, at, ['completed']);
		});
		const locks = value.objectiveLocks.length;
		const indexed = (x, at) => {
			needNumber(method, x.index, `${at}.index`);
			if (!Number.isInteger(x.index) || x.index < 0 || x.index >= locks) throw refuse(method, `\`${at}.index\` must name one of \`${name}.objectiveLocks\``);
			strs(x, at, ['type']);
			nums(x, at, ['required', 'current']);
			bools(x, at, ['completed']);
		};
		each(value.vocabulary, `${name}.vocabulary`, (x, at) => {
			strs(x, at, ['word', 'meaning']);
			strsOrNull(x, at, ['category']);
			bools(x, at, ['used', 'usedCorrectly']);
			nums(x, at, ['uses']);
		});
		each(value.vocabularyObjectives, `${name}.vocabularyObjectives`, (x, at) => {
			indexed(x, at);
			if (x.targetWords !== null) stringList(method, x.targetWords, `${at}.targetWords`);
			stringList(method, x.wordsUsed, `${at}.wordsUsed`);
		});
		each(value.grammar, `${name}.grammar`, (x, at) => {
			strs(x, at, ['pattern']);
			strsOrNull(x, at, ['description', 'lastFeedback']);
			nums(x, at, ['correct', 'incorrect']);
		});
		each(value.pronunciation, `${name}.pronunciation`, (x, at) => {
			strs(x, at, ['phrase']);
			nums(x, at, ['bestScore', 'attempts']);
			bools(x, at, ['passed']);
		});
		each(value.pronunciationObjectives, `${name}.pronunciationObjectives`, (x, at) => {
			indexed(x, at);
			nums(x, at, ['attempts']);
			numberList(method, x.scores, `${at}.scores`);
			strsOrNull(x, at, ['difficulty']);
			numsOrNull(x, at, ['maxAttempts', 'minAverageScore']);
			bools(x, at, ['failed']);
		});
		each(value.grammarObjectives, `${name}.grammarObjectives`, indexed);
		if (value.objectives !== null) {
			each(value.objectives, `${name}.objectives`, (x, at) => {
				nums(x, at, ['index', 'correct', 'errors', 'accuracy']);
				strs(x, at, ['focus']);
				bools(x, at, ['completed']);
				each(x.patterns, `${at}.patterns`, (p, pat) => {
					strs(p, pat, ['pattern']);
					nums(p, pat, ['correct', 'incorrect']);
					strsOrNull(p, pat, ['lastFeedback']);
					needObject(method, p.examples, `${pat}.examples`);
					stringList(method, p.examples.correct, `${pat}.examples.correct`);
					stringList(method, p.examples.incorrect, `${pat}.examples.incorrect`);
				});
			});
		}
		each(value.recent, `${name}.recent`, (x, at) => {
			strs(x, at, ['id', 'message']);
			oneOf(method, x.type, FEEDBACK_TYPES, `${at}.type`);
			if (x.detail !== undefined) needString(method, x.detail, `${at}.detail`);
		});
		nums(value, name, FEEDBACK_STATE_NUMBERS);
		return value;
	});
}

/** A `World` as core's quest type registry reads it: its declared `id` and `name`, optional strings, and the members core casts (`config.questTypes`, `enabledModules`: strings). */
function questWorldArg(method, value, name = 'world') {
	return coded('invalid-input', () => {
		needObject(method, value, name);
		needString(method, value.id, `${name}.id`);
		needString(method, value.name, `${name}.name`);
		for (const k of ['worldType', 'gameType', 'description', 'targetLanguage']) if (value[k] !== undefined) needString(method, value[k], `${name}.${k}`);
		if (value.config !== undefined && value.config !== null) {
			needObject(method, value.config, `${name}.config`);
			if (value.config.questTypes !== undefined) stringList(method, value.config.questTypes, `${name}.config.questTypes`);
		}
		if (value.enabledModules !== undefined) stringList(method, value.enabledModules, `${name}.enabledModules`);
		return value;
	});
}

// `ObjectiveProgress`'s declared optional numbers (quest-types/types.ts); its `playerPos` and `targetPos` are `Vector3`s.
const OBJECTIVE_PROGRESS_NUMBERS = ['vocabularyUsed', 'vocabularyRequired', 'conversationTurns', 'requiredTurns', 'defeated', 'required', 'collected'];

// Core's `RewardType`, a type-only union (quest-types/types.ts).
const QUEST_REWARD_TYPES = ['experience', 'fluency', 'items', 'gold', 'skills', 'reputation', 'unlock'];

/** A quest type definition as data, as `mergeQuestTypes` reads it: its categories (`QuestCategory`: four strings), objective types (`id` and `name`) and reward types (core's `RewardType`). */
function questTypeDataArg(method, value, name) {
	needObject(method, value, name);
	needArray(method, value.questCategories, `${name}.questCategories`).forEach((c, i) => {
		const at = `${name}.questCategories[${i}]`;
		needObject(method, c, at);
		for (const k of ['id', 'name', 'icon', 'description']) needString(method, c[k], `${at}.${k}`);
	});
	needArray(method, value.objectiveTypes, `${name}.objectiveTypes`).forEach((o, i) => {
		const at = `${name}.objectiveTypes[${i}]`;
		needObject(method, o, at);
		for (const k of ['id', 'name']) needString(method, o[k], `${at}.${k}`);
	});
	needArray(method, value.rewardTypes, `${name}.rewardTypes`).forEach((r, i) => oneOf(method, r, QUEST_REWARD_TYPES, `${name}.rewardTypes[${i}]`));
	return value;
}

/** A value as JSON carries it: functions dropped (a definition's tracking and completion checks, its prompt), and null where JSON has no value. */
function jsonData(value) {
	const text = JSON.stringify(value);
	return text === undefined ? null : JSON.parse(text);
}

// ── the genre systems' boundary (PL.native-genre-rows) ────────────────────────
// Every argument is held to the type core declares for it (the language rows' rule,
// slice 3's verdict m1 and slice 4's m5): a declared member must be present and of its
// type; an optional one may be absent, and a null is refused unless core declares the
// member `| null`. Members core does not declare pass through untouched. Every member
// is looked up as an OWN key, so a name that is an Object.prototype member never reads
// the prototype.

/** How a declared member may be given: required, optional (`?`), and whether `| null`. */
const REQ = 'req';
const REQ_NULL = 'reqNull';
const OPT = 'opt';
const OPT_NULL = 'optNull';

/** `value` an object whose declared members (`[key, check, how]`) hold their types. */
function declared(method, value, name, spec) {
	needObject(method, value, name);
	for (const [key, check, how] of spec) {
		const where = `${name}.${key}`;
		if (!hasOwn(value, key)) {
			if (how === REQ || how === REQ_NULL) throw refuse(method, `\`${where}\` is missing`);
			continue;
		}
		if (value[key] === null) {
			if (how === REQ_NULL || how === OPT_NULL) continue;
			throw refuse(method, `\`${where}\` must not be null`);
		}
		check(method, value[key], where);
	}
	return value;
}

const tStr = (m, v, n) => needString(m, v, n);
const tNum = (m, v, n) => needNumber(m, v, n);
const tBool = (m, v, n) => needBoolean(m, v, n);
const tList = (check) => (m, v, n) => needArray(m, v, n).forEach((x, i) => check(m, x, `${n}[${i}]`));
const tObj = (spec) => (m, v, n) => declared(m, v, n, spec);
const tOneOf = (allowed) => (m, v, n) => oneOf(m, v, allowed, n);

// core's GenreVec3 and the street node's ground point (genre-mechanics/world-facts.ts).
const GENRE_VEC3 = [['x', tNum, REQ], ['y', tNum, OPT], ['z', tNum, REQ]];
const GENRE_XZ = [['x', tNum, REQ], ['z', tNum, REQ]];
const GENRE_PLAYER = [['startPosition', tObj(GENRE_VEC3), OPT_NULL]];
// A settlement's street network (GenreWorldSource's, which the platformer's junction label reads too).
const GENRE_STREET_NETWORK = [
	['nodes', tList(tObj([['id', tStr, REQ], ['position', tObj(GENRE_XZ), OPT_NULL]])), OPT_NULL],
	['segments', tList(tObj([['id', tStr, REQ], ['name', tStr, OPT_NULL], ['nodeIds', tList(tStr), OPT_NULL]])), OPT_NULL],
];

/** One of `GenreWorldSource.geography.settlements` (genre-mechanics/world-facts.ts), member for member. */
const GENRE_WORLD_SETTLEMENT = [
	['id', tStr, REQ],
	['name', tStr, REQ],
	['position', tObj(GENRE_VEC3), OPT_NULL],
	['radius', tNum, OPT_NULL],
	['lots', tList(tObj([
		['id', tStr, REQ],
		['address', tStr, OPT_NULL],
		['streetName', tStr, OPT_NULL],
		['districtName', tStr, OPT_NULL],
		['position', tObj(GENRE_VEC3), OPT_NULL],
		['streetEdgeId', tStr, OPT_NULL],
	])), OPT_NULL],
	['streetNetwork', tObj(GENRE_STREET_NETWORK), OPT_NULL],
];

/** core's `GenreWorldSource.entities` (genre-mechanics/world-facts.ts), member for member. */
const GENRE_WORLD_SOURCE_ENTITIES = [
	['characters', tList(tObj([['id', tStr, REQ], ['firstName', tStr, OPT_NULL], ['lastName', tStr, OPT_NULL], ['isAlive', tBool, OPT_NULL]])), OPT_NULL],
	['npcs', tList(tObj([
		['characterId', tStr, REQ],
		['schedule', tObj([['homeBuildingId', tStr, OPT_NULL], ['workBuildingId', tStr, OPT_NULL]]), OPT_NULL],
	])), OPT_NULL],
	['buildings', tList(tObj([
		['id', tStr, REQ],
		['settlementId', tStr, OPT_NULL],
		['lotId', tStr, OPT_NULL],
		['businessId', tStr, OPT_NULL],
		['occupantIds', tList(tStr), OPT_NULL],
	])), OPT_NULL],
	['businesses', tList(tObj([
		['id', tStr, REQ],
		['settlementId', tStr, OPT_NULL],
		['name', tStr, REQ],
		['businessType', tStr, OPT_NULL],
		['ownerId', tStr, OPT_NULL],
		['isOutOfBusiness', tBool, OPT_NULL],
		['lotId', tStr, OPT_NULL],
	])), OPT_NULL],
	['containers', tList(tObj([['id', tStr, REQ], ['buildingId', tStr, OPT_NULL], ['containerType', tStr, OPT_NULL]])), OPT_NULL],
];

/** core's `GenreWorldSource` (genre-mechanics/world-facts.ts), member for member. */
const GENRE_WORLD_SOURCE = [
	['meta', tObj([['worldId', tStr, OPT], ['worldName', tStr, OPT], ['genreConfig', tObj([['id', tStr, OPT]]), OPT_NULL]]), OPT_NULL],
	['geography', tObj([
		['georeference', tObj([['rotationRad', tNum, OPT_NULL]]), OPT_NULL],
		['settlements', tList(tObj(GENRE_WORLD_SETTLEMENT)), OPT_NULL],
	]), OPT_NULL],
	['entities', tObj(GENRE_WORLD_SOURCE_ENTITIES), OPT_NULL],
	['systems', tObj([['knowledgeBase', tStr, OPT_NULL]]), OPT_NULL],
	['player', tObj(GENRE_PLAYER), OPT_NULL],
];

/** A world as core's genre modules read it (`GenreWorldSource`). */
function genreWorldArg(method, value, name) {
	return declared(method, value, name, GENRE_WORLD_SOURCE);
}

// core's puzzle types: PuzzleNeed (puzzle.ts) and PuzzleNeedIR (ir-types.ts) share the four kinds.
const PUZZLE_NEED_KINDS = ['riddle', 'item', 'clue', 'lock'];
const PUZZLE_NEED = [['kind', tOneOf(PUZZLE_NEED_KINDS), REQ], ['ref', tStr, REQ]];
// PuzzleDefinition's `source` (a type-only union in puzzle.ts).
const PUZZLE_SOURCES = ['authored', 'generated', 'empty'];

/** core's `PuzzleIR` (game-engine/ir-types.ts): every member optional; a riddle's relation any string (puzzleIssues names a bad one). */
const PUZZLE_IR = [
	['riddles', tList(tObj([['id', tStr, REQ], ['relation', tStr, REQ], ['subject', tStr, REQ], ['prompt', tStr, OPT], ['clues', tList(tStr), OPT]])), OPT],
	['locks', tList(tObj([['id', tStr, REQ], ['target', tStr, REQ], ['needs', tList(tObj(PUZZLE_NEED)), REQ], ['holds', tList(tStr), OPT]])), OPT],
	['finalLock', tStr, OPT],
	['maxAttempts', tNum, OPT_NULL],
];

/** core's `PuzzleRiddle` (puzzle.ts): a relation is one of `PUZZLE_RELATIONS`. */
const PUZZLE_RIDDLE = [
	['id', tStr, REQ],
	['relation', tOneOf(PUZZLE_RELATIONS), REQ],
	['subject', tStr, REQ],
	['prompt', tStr, REQ],
	['clues', tList(tStr), REQ],
];

/** core's `PuzzleDefinition` (puzzle.ts), every member declared and required. */
const PUZZLE_DEFINITION = [
	['riddles', tList(tObj(PUZZLE_RIDDLE)), REQ],
	['locks', tList(tObj([['id', tStr, REQ], ['target', tStr, REQ], ['needs', tList(tObj(PUZZLE_NEED)), REQ], ['holds', tList(tStr), REQ]])), REQ],
	['finalLock', tStr, REQ_NULL],
	['maxAttempts', tNum, REQ_NULL],
	['clueTexts', tList(tObj([['id', tStr, REQ], ['clue', tStr, REQ]])), REQ],
	['source', tOneOf(PUZZLE_SOURCES), REQ],
	['notes', tList(tStr), REQ],
];

/** One `[riddle, wrong answers]` row of a `PuzzleActorState`. */
function puzzleAttemptArg(method, value, name) {
	if (needArray(method, value, name).length !== 2) throw refuse(method, `\`${name}\` must be a [riddle, count] pair`);
	needString(method, value[0], `${name}[0]`);
	needNumber(method, value[1], `${name}[1]`);
}

/** core's `PuzzleDirectorState` (PuzzleDirector.ts), which is also the save block (`SavedPuzzle`). */
const PUZZLE_DIRECTOR_STATE = [
	['actors', tList(tObj([
		['actor', tStr, REQ],
		['clues', tList(tStr), REQ],
		['solved', tList(tStr), REQ],
		['attempts', tList(puzzleAttemptArg), REQ],
		['opened', tList(tStr), REQ],
		['taken', tList(tStr), REQ],
	])), REQ],
];

/**
 * `PuzzleGenerationOptions` from a row's `maxAttempts`: absent is core's default (`{}`);
 * a number, or null for never spent, is passed (null is a value here, not a default).
 */
function puzzleOptionsArg(method, args) {
	if (!hasOwn(args, 'maxAttempts')) return {};
	if (args.maxAttempts !== null) needNumber(method, args.maxAttempts, 'maxAttempts');
	return { maxAttempts: args.maxAttempts };
}

/** The world a puzzle row reads: `world`, with `puzzle` over its own section when the row is given one. */
function puzzleWorldArg(method, args) {
	const world = genreWorldArg(method, args.world, 'world');
	if (hasOwn(args, 'puzzle')) {
		if (args.puzzle !== null) declared(method, args.puzzle, 'puzzle', PUZZLE_IR);
		return { ...world, puzzle: args.puzzle };
	}
	if (hasOwn(world, 'puzzle') && world.puzzle !== null) declared(method, world.puzzle, 'world.puzzle', PUZZLE_IR);
	return world;
}

/** A puzzle director session's actor and one more id (`text`, `riddle`, `lock` or `item`). */
function puzzleActorArgs(method, args, key) {
	coded('invalid-input', () => {
		needString(method, args.actor, 'actor');
		if (key) needString(method, args[key], key);
	});
}

// core's platformer types (platformer/course.ts, traversal/traversal.ts, game-engine/ir-types.ts,
// PlatformerDirector.ts), member for member, under the same rule as the puzzle's.

/** `{ <key>: <check> }`: a record whose every own value holds `check` (core's `Record<string, T>`). */
const tRecord = (check) => (m, v, n) => {
	needObject(m, v, n);
	for (const [k, x] of Object.entries(v)) check(m, x, `${n}.${k}`);
};

/** core's `TraversalLink` (traversal.ts), which `TraversalLinkIR` (ir-types.ts) mirrors member for member. */
const TRAVERSAL_LINK = [
	['id', tStr, OPT],
	['from', tStr, REQ],
	['to', tStr, REQ],
	['mode', tStr, REQ],
	['cost', tNum, OPT],
	['requires', tList(tStr), OPT],
	['action', tStr, OPT],
	['geometric', tBool, OPT],
];

/** core's resolved `TraversalTuning` (traversal.ts): every member required. */
const TRAVERSAL_TUNING = [
	['defaultCost', tNum, REQ],
	['modeCost', tRecord(tNum), REQ],
	['modeAction', tRecord(tStr), REQ],
	['defaultAction', tStr, REQ],
];

/**
 * core's `TraversalIR` (ir-types.ts) as the course reads it (`traversalLinksFromIR`,
 * `traversalTuningFromIR`): its links and numbers. `vehicles` and `fastTravel` are
 * objects when present; their members are the traversal rows' to read, not the course's.
 */
const TRAVERSAL_IR = [
	['links', tList(tObj(TRAVERSAL_LINK)), OPT],
	['defaultCost', tNum, OPT],
	['modeCost', tRecord(tNum), OPT],
	['modeAction', tRecord(tStr), OPT],
	['defaultAction', tStr, OPT],
	['vehicles', tList(tObj([])), OPT],
	['fastTravel', tObj([]), OPT],
];

// core's GoalKind and PlaceKind (course.ts, type-only unions) and Course's `source`.
const PLATFORMER_GOAL_KINDS = ['home', 'work', 'place'];
const PLATFORMER_PLACE_KINDS = ['junction', 'lot'];
const PLATFORMER_COURSE_SOURCES = ['authored', 'generated', 'empty'];

/** core's `PlatformerIR` (ir-types.ts): every member optional, and a level's `PlatformerLevelIR`. */
const PLATFORMER_IR = [
	['levels', tList(tObj([
		['id', tStr, REQ],
		['start', tStr, REQ],
		['goal', tStr, REQ],
		['goalKind', tOneOf(PLATFORMER_GOAL_KINDS), OPT],
		['subject', tStr, OPT],
		['checkpoints', tList(tStr), OPT],
		['par', tNum, OPT],
	])), OPT],
	['levelCount', tNum, OPT],
	['runnerModes', tList(tStr), OPT],
];

/** core's `Course` (course.ts), every member declared and required, with its `CoursePlace`s and `CourseLevel`s. */
const PLATFORMER_COURSE = [
	['places', tList(tObj([
		['id', tStr, REQ],
		['kind', tOneOf(PLATFORMER_PLACE_KINDS), REQ],
		['label', tStr, REQ],
		['position', tObj(GENRE_XZ), REQ],
	])), REQ],
	['links', tList(tObj(TRAVERSAL_LINK)), REQ],
	['levels', tList(tObj([
		['id', tStr, REQ],
		['order', tNum, REQ],
		['start', tStr, REQ],
		['goal', tStr, REQ],
		['goalKind', tOneOf(PLATFORMER_GOAL_KINDS), REQ],
		['subject', tStr, REQ_NULL],
		['checkpoints', tList(tStr), REQ],
		['par', tNum, REQ],
	])), REQ],
	['runnerModes', tList(tStr), REQ],
	['tuning', tObj(TRAVERSAL_TUNING), REQ],
	['source', tOneOf(PLATFORMER_COURSE_SOURCES), REQ],
	['notes', tList(tStr), REQ],
];

/** One `[level, best stars]` row of a `RunnerState`'s `cleared`. */
function platformerClearArg(method, value, name) {
	if (needArray(method, value, name).length !== 2) throw refuse(method, `\`${name}\` must be a [level, stars] pair`);
	needString(method, value[0], `${name}[0]`);
	needNumber(method, value[1], `${name}[1]`);
}

/** core's `PlatformerDirectorState` (PlatformerDirector.ts), which is also the save block (`SavedPlatformer`). */
const PLATFORMER_DIRECTOR_STATE = [
	['runners', tList(tObj([
		['runner', tStr, REQ],
		['level', tStr, REQ_NULL],
		['location', tStr, REQ],
		['runCost', tNum, REQ],
		['checkpoints', tList(tNum), REQ],
		['cleared', tList(platformerClearArg), REQ],
	])), REQ],
];

/** core's `JunctionLabelSettlement` (course.ts): a settlement's `name` and `streetNetwork`, as `GenreWorldSource` declares them. */
const PLATFORMER_LABEL_SETTLEMENT = [['name', tStr, REQ], ['streetNetwork', tObj(GENRE_STREET_NETWORK), OPT_NULL]];

/** The world a course row reads: `world`, with `platformer` and `traversal` (each a section, or null for none) over its own when the row is given them. */
function platformerWorldArg(method, args) {
	const world = genreWorldArg(method, args.world, 'world');
	const out = { ...world };
	for (const [key, spec] of [['platformer', PLATFORMER_IR], ['traversal', TRAVERSAL_IR]]) {
		if (hasOwn(args, key)) {
			if (args[key] !== null) declared(method, args[key], key, spec);
			out[key] = args[key];
		} else if (hasOwn(world, key) && world[key] !== null) declared(method, world[key], `world.${key}`, spec);
	}
	return out;
}

/** `CourseOptions` (course.ts) from the row's own `keys`: each passed when present; null is refused (core declares neither `| null`). */
function platformerOptionsArg(method, args, keys) {
	const checks = { levelCount: tNum, runnerModes: tList(tStr) };
	const options = {};
	for (const k of keys) {
		if (!hasOwn(args, k)) continue;
		if (args[k] === null) throw refuse(method, `\`${k}\` must not be null`);
		checks[k](method, args[k], k);
		options[k] = args[k];
	}
	return options;
}

/** A platformer director session's runner, and one more id (`level` or `to`). */
function platformerRunnerArgs(method, args, key) {
	coded('invalid-input', () => {
		needString(method, args.runner, 'runner');
		if (key) needString(method, args[key], key);
	});
}

// core's strategy types (strategy/strategy.ts, game-engine/ir-types.ts, StrategyDirector.ts),
// member for member, under the same rule as the puzzle's and the platformer's.

/** A fixed-length list whose k-th item holds `checks[k]` (core's tuple types); `shape` names it in the refusal. */
const tTuple = (shape, ...checks) => (m, v, n) => {
	if (needArray(m, v, n).length !== checks.length) throw refuse(m, `\`${n}\` must be a ${shape}`);
	checks.forEach((check, k) => check(m, v[k], `${n}[${k}]`));
};

/** core's `ResourceAmounts` (strategy.ts): resource → amount. */
const STRATEGY_AMOUNTS = tRecord(tNum);

/** core's `StrategyAmountIR` (ir-types.ts). */
const STRATEGY_AMOUNT_IR = [['resource', tStr, REQ], ['amount', tNum, REQ]];

/** core's `StrategyIR` (ir-types.ts): every member optional; a claim-cost row with no `trade` is the default price. */
const STRATEGY_IR = [
	['resources', tList(tStr), OPT],
	['outputs', tList(tObj([['trade', tStr, REQ], ...STRATEGY_AMOUNT_IR])), OPT],
	['claimCosts', tList(tObj([['trade', tStr, OPT], ...STRATEGY_AMOUNT_IR])), OPT],
	['workerUpkeep', tList(tObj(STRATEGY_AMOUNT_IR)), OPT],
	['workersPerHolding', tNum, OPT],
	['startingStock', tList(tObj(STRATEGY_AMOUNT_IR)), OPT],
	['playerFaction', tStr, OPT],
];

/** core's `Partial<StrategyTuning>` (strategy.ts): the pack's five tunables, each optional. */
const STRATEGY_TUNING_ARG = [
	['claimCoin', tNum, OPT],
	['upkeepFood', tNum, OPT],
	['startingCoin', tNum, OPT],
	['startingFood', tNum, OPT],
	['workersPerHolding', tNum, OPT],
];

// Campaign's `source` (a type-only union in strategy.ts).
const STRATEGY_CAMPAIGN_SOURCES = ['generated', 'empty'];

/** core's `Campaign` (strategy.ts), every member declared and required, with its `CampaignHolding`s. */
const STRATEGY_CAMPAIGN = [
	['resources', tList(tStr), REQ],
	['outputs', tRecord(STRATEGY_AMOUNTS), REQ],
	['claimCosts', tRecord(STRATEGY_AMOUNTS), REQ],
	['defaultClaimCost', STRATEGY_AMOUNTS, REQ],
	['workerUpkeep', STRATEGY_AMOUNTS, REQ],
	['workersPerHolding', tNum, REQ],
	['playerFaction', tStr, REQ],
	['startingStock', STRATEGY_AMOUNTS, REQ],
	['settlements', tList(tStr), REQ],
	['adjacency', tList(tTuple('[settlement, settlement] pair', tStr, tStr)), REQ],
	['holdings', tList(tObj([['business', tStr, REQ], ['trade', tStr, REQ], ['settlement', tStr, REQ], ['holder', tStr, REQ]])), REQ],
	['factions', tList(tStr), REQ],
	['residents', tRecord(tList(tStr)), REQ],
	['trading', tRecord(tList(tStr)), REQ],
	['businessTrade', tRecord(tStr), REQ],
	['source', tOneOf(STRATEGY_CAMPAIGN_SOURCES), REQ],
	['notes', tList(tStr), REQ],
];

/** core's `CampaignBoard` (strategy.ts): business → holder, business → workers. */
const STRATEGY_BOARD = [['holders', tRecord(tStr), REQ], ['workers', tRecord(tList(tStr)), REQ]];

/** core's `StrategyDirectorState` (StrategyDirector.ts), which is also the save block (`SavedStrategy`). */
const STRATEGY_DIRECTOR_STATE = [
	['turn', tNum, REQ],
	['holders', tList(tTuple('[business, faction] pair', tStr, tStr)), REQ],
	['stock', tList(tTuple('[faction, resource, amount] triple', tStr, tStr, tNum)), REQ],
	['workers', tList(tTuple('[worker, business] pair', tStr, tStr)), REQ],
];

/** The world a campaign row reads: `world`, with `strategy` (a section, or null for none) over its own when the row is given one. */
function strategyWorldArg(method, args) {
	const world = genreWorldArg(method, args.world, 'world');
	if (hasOwn(args, 'strategy')) {
		if (args.strategy !== null) declared(method, args.strategy, 'strategy', STRATEGY_IR);
		return { ...world, strategy: args.strategy };
	}
	if (hasOwn(world, 'strategy') && world.strategy !== null) declared(method, world.strategy, 'world.strategy', STRATEGY_IR);
	return world;
}

/** A strategy director session's ids (`faction`, `worker`, `business`), each a string. */
function strategyIdArgs(method, args, keys) {
	coded('invalid-input', () => {
		for (const key of keys) needString(method, args[key], key);
	});
}

// core's genre piece types (archetypes/taxonomy.ts, genre-systems/genre-pieces.ts,
// genre-systems/build-plan.ts, game-engine/ir-types.ts), member for member, under the same
// rule. Where core declares an argument `unknown` (a genre, a kind, a variant, a module asked
// about; placeGenrePieces' pieces) nothing is checked: core answers every value. Where core's
// own corpus replays a value outside a declared type and pins core's answer to it, the corpus
// governs and the boundary is widened at exactly that member (each one named where it is).

/** `null`, or a value holding `check` (a `T | null` table entry). */
const tOrNull = (check) => (m, v, n) => {
	if (v !== null) check(m, v, n);
};

/** core's `GenrePieceModule`. */
const GENRE_PIECE_MODULE = tOneOf([...GENRE_PIECE_MODULES]);

/** core's `GenrePieceKind` (taxonomy.ts): `variants` a list or `'segment'`, `source` a string or null. */
const GENRE_PIECE_KIND = [
	['module', GENRE_PIECE_MODULE, REQ],
	['kind', tStr, REQ],
	['archetype', tStr, REQ],
	['variants', (m, v, n) => (v === 'segment' ? v : tList(tStr)(m, v, n)), REQ],
	['source', tStr, REQ_NULL],
];

/** core's `GenrePiecePoint` (ir-types.ts). */
const GENRE_PIECE_POINT = [['x', tNum, REQ], ['z', tNum, REQ]];
const GENRE_PIECE_SPAN = [['from', tObj(GENRE_PIECE_POINT), REQ], ['to', tObj(GENRE_PIECE_POINT), REQ]];

/** core's `GenrePieceIR` (ir-types.ts) members after `id`, `module`, `kind` and `ref`: each optional. */
const GENRE_PIECE_IR_OPTIONAL = [
	['variant', tStr, OPT],
	['at', tStr, OPT],
	['level', tStr, OPT],
	['archetype', tStr, OPT],
	['position', tObj(GENRE_PIECE_POINT), OPT],
	['span', tObj(GENRE_PIECE_SPAN), OPT],
];

/** core's `GenrePieceIR` (ir-types.ts). */
const GENRE_PIECE_IR = [['id', tStr, REQ], ['module', GENRE_PIECE_MODULE, REQ], ['kind', tStr, REQ], ['ref', tStr, REQ], ...GENRE_PIECE_IR_OPTIONAL];

/**
 * The binding walk's piece: core's `Partial<GenrePieceIR>` (deriveGenrePieceArchetype's
 * parameter; collectPlaceableEntities and stampWorldArchetypes walk the same list), with
 * `module` any string: core's kinds corpus pins a piece of module `roguelike` as unbound
 * (archetype `''`), so the walk reads a module outside the union.
 */
const GENRE_WALK_PIECE = [['id', tStr, OPT], ['module', tStr, OPT], ['kind', tStr, OPT], ['ref', tStr, OPT], ...GENRE_PIECE_IR_OPTIONAL];

/** core's `GenreGroundIR` (ir-types.ts): a `GenrePieceIR` of kind `ground` with its extent. */
const GENRE_GROUND_IR = [
	['id', tStr, REQ],
	['module', tOneOf([...GENRE_GROUND_MODULES]), REQ],
	['kind', tOneOf(['ground']), REQ],
	['ref', tStr, REQ],
	['archetype', tStr, REQ],
	['position', tObj(GENRE_PIECE_POINT), REQ],
	['extent', tObj([['min', tObj(GENRE_PIECE_POINT), REQ], ['max', tObj(GENRE_PIECE_POINT), REQ]]), REQ],
	...GENRE_PIECE_IR_OPTIONAL.filter(([k]) => k !== 'archetype' && k !== 'position'),
];

// GenrePieceUnplacedReason (build-plan.ts, a type-only union).
const GENRE_UNPLACED_REASONS = [
	'invalid-piece',
	'duplicate-id',
	'unknown-kind',
	'kind-not-placed',
	'invalid-variant',
	'invalid-position',
	'no-anchor',
	'missing-anchor',
	'ambiguous-anchor',
	'not-derived',
	'off-ground',
];

/** core's `GenreBuildPlan | GenreGroundedBuildPlan` (build-plan.ts): a grounded plan carries `ground`. */
const GENRE_BUILD_PLAN = [
	['genre', tStr, REQ],
	['ground', tList(tObj(GENRE_GROUND_IR)), OPT],
	['pieces', tList(tObj(GENRE_PIECE_IR)), REQ],
	['unplaced', tList(tObj([
		['id', tStr, REQ_NULL],
		['reason', tOneOf(GENRE_UNPLACED_REASONS), REQ],
		['table', tOneOf([...GENRE_BUILD_ANCHOR_TABLES]), OPT],
		['atom', tStr, OPT],
	])), REQ],
];

/**
 * core's `GenreBuildAnchors` (build-plan.ts): each table, atom → its value or null (ambiguous). Core's type
 * declares all eight, but core reads each one as `anchors?.[table] ?? {}`, and its own corpus states only the
 * tables a case reads (the junction-spacing and gap cases since core 2c3afe9 give `places`, or `places` and
 * `links`), so a table may be absent here and is then read as empty. A table given null is still refused.
 */
const GENRE_BUILD_ANCHORS = [
	['places', tRecord(tOrNull(tObj(GENRE_PIECE_POINT))), OPT],
	['links', tRecord(tOrNull(tObj([['from', tStr, REQ], ['to', tStr, REQ]]))), OPT],
	['containers', tRecord(tOrNull(tObj(GENRE_PIECE_POINT))), OPT],
	['locks', tRecord(tOrNull(tStr)), OPT],
	['clues', tRecord(tOrNull(tStr)), OPT],
	['businesses', tRecord(tOrNull(tObj(GENRE_PIECE_POINT))), OPT],
	['settlements', tRecord(tOrNull(tObj(GENRE_PIECE_POINT))), OPT],
	['people', tRecord(tOrNull(tObj(GENRE_PIECE_POINT))), OPT],
];

/**
 * core's `Pick<Course, 'places' | 'links' | 'levels'>` (genre-pieces.ts), member for member
 * as the platformer's `Course`, but a level's `goalKind` any string (core's kinds corpus pins
 * an authored goal kind the course does not have, `castle`, as keying the bare goal) and a
 * place's `position` optional (core's build-plan corpus pins a place with none as no anchor).
 */
const GENRE_PIECE_COURSE = PLATFORMER_COURSE.filter(([k]) => ['places', 'links', 'levels'].includes(k)).map(([k, check, how]) =>
	k === 'links'
		? [k, check, how]
		: k === 'places'
		? [k, tList(tObj([
			['id', tStr, REQ],
			['kind', tOneOf(PLATFORMER_PLACE_KINDS), REQ],
			['label', tStr, REQ],
			['position', tObj(GENRE_XZ), OPT],
		])), how]
		: [k, tList(tObj([
			['id', tStr, REQ],
			['order', tNum, REQ],
			['start', tStr, REQ],
			['goal', tStr, REQ],
			['goalKind', tStr, REQ],
			['subject', tStr, REQ_NULL],
			['checkpoints', tList(tStr), REQ],
			['par', tNum, REQ],
		])), how],
);
/** core's `Pick<PuzzleDefinition, 'locks' | 'finalLock' | 'clueTexts'>` (genre-pieces.ts). */
const GENRE_PIECE_PUZZLE = PUZZLE_DEFINITION.filter(([k]) => ['locks', 'finalLock', 'clueTexts'].includes(k));
/** core's `Pick<Campaign, 'holdings' | 'settlements' | 'residents'>` (genre-pieces.ts). */
const GENRE_PIECE_CAMPAIGN = STRATEGY_CAMPAIGN.filter(([k]) => ['holdings', 'settlements', 'residents'].includes(k));

/** core's `GenrePieceDefinitions` (genre-pieces.ts) from the row's own `course`, `puzzle` and `campaign`: each passed when present; null refused (core declares none `| null`). */
function genrePieceDefinitionsArg(method, args) {
	const definitions = {};
	for (const [key, spec] of [['course', GENRE_PIECE_COURSE], ['puzzle', GENRE_PIECE_PUZZLE], ['campaign', GENRE_PIECE_CAMPAIGN]]) {
		if (!hasOwn(args, key)) continue;
		definitions[key] = declared(method, args[key], key, spec);
	}
	return definitions;
}

/**
 * core's `GenreBuildWorld` (build-plan.ts): a `GenreWorldSource` whose containers may carry a
 * position, and whose settlements' `id` may be absent: core's build-plan corpus gives every
 * settlement (Thistlecombe's fixture included) by `name` alone, which is all the anchors read.
 */
const GENRE_BUILD_WORLD = GENRE_WORLD_SOURCE.map(([k, check, how]) => {
	if (k === 'geography') {
		return [k, tObj([
			['georeference', tObj([['rotationRad', tNum, OPT_NULL]]), OPT_NULL],
			['settlements', tList(tObj(GENRE_WORLD_SETTLEMENT.map(([sk, scheck, show]) => [sk, scheck, sk === 'id' ? OPT : show]))), OPT_NULL],
		]), how];
	}
	if (k !== 'entities') return [k, check, how];
	return [k, tObj(GENRE_WORLD_SOURCE_ENTITIES.map(([ek, echeck, ehow]) =>
		ek !== 'containers'
			? [ek, echeck, ehow]
			: [ek, tList(tObj([['id', tStr, REQ], ['buildingId', tStr, OPT_NULL], ['containerType', tStr, OPT_NULL], ['position', tObj(GENRE_XZ), OPT_NULL]])), ehow],
	)), how];
});

/** A build row's `world`: core's `GenreBuildWorld | null | undefined` (absent or null: none). */
function genreBuildWorldArg(method, args) {
	return optionalArg(args.world, (v) => declared(method, v, 'world', GENRE_BUILD_WORLD));
}

// ── villager pass-by (PL.native-pass-by-rows) ─────────────────────────────────
// Every argument is held to the type core declares for it (`pass-by/pass-by.ts`,
// `pass-by/pass-by-replay.ts`), by the genre rows' `declared()`: a declared member
// present and of its type, an optional one absent (a null is refused: core declares no
// pass-by member `| null`), members core does not declare passed through. Core reads
// every NUMBER itself (a radius that is not a positive number is the default; a side
// that is not +1 or −1 is none), and its corpus pins those readings, so a number is only
// held to be one. Two readings beyond the types: the floor and round rows read a null
// radius as absent, as core's runner does (`?? undefined`), and a replay's villager with
// an empty `path` is `[invalid-input]`, because core's replay reads `path[0]` as a point
// on its first walking frame (a TypeError otherwise).

/** core's `Ground` (`pass-by/ground.ts`): a point or a velocity on the ground plane. */
const PASS_BY_GROUND = [['x', tNum, REQ], ['z', tNum, REQ]];
const tGround = tObj(PASS_BY_GROUND);

/** core's `PassByGuardInput`, member for member. */
const PASS_BY_GUARD_INPUT = [
	['at', tGround, REQ],
	['velocity', tGround, REQ],
	['player', tGround, REQ],
	['playerVelocity', tGround, REQ],
	['villagerRadius', tNum, OPT],
	['playerRadius', tNum, OPT],
	['maxSpeed', tNum, OPT],
	['side', tNum, OPT],
];

/** core's `StepAsideInput` (with `PassByRoom`), member for member. */
const PASS_BY_STEP_ASIDE_INPUT = [
	['villager', tObj([['at', tGround, REQ], ['velocity', tGround, REQ], ['path', tList(tGround), REQ], ['radius', tNum, OPT]]), REQ],
	['player', tObj([['at', tGround, REQ], ['velocity', tGround, OPT], ['radius', tNum, OPT]]), REQ],
	['room', tObj([['plus', tBool, OPT], ['minus', tBool, OPT]]), OPT],
];

/** A replay villager's path: core's `Ground[]`, and not empty (core's replay walks to `path[0]` unread). */
const tReplayPath = (m, v, n) => {
	tList(tGround)(m, v, n);
	if (v.length === 0) throw refuse(m, `\`${n}\` is empty: core's replay walks to its first point`);
};

/** core's `PassByScene` (with `PassByBox`), member for member. */
const PASS_BY_SCENE = [
	['dt', tNum, OPT],
	['seconds', tNum, REQ],
	['obstacles', tList(tObj([['minX', tNum, REQ], ['minZ', tNum, REQ], ['maxX', tNum, REQ], ['maxZ', tNum, REQ]])), OPT],
	['player', tObj([
		['at', tGround, REQ],
		['radius', tNum, OPT],
		['legs', tList(tObj([['velocity', tGround, REQ], ['seconds', tNum, REQ]])), OPT],
	]), REQ],
	['villagers', tList(tObj([['id', tStr, REQ], ['at', tGround, REQ], ['path', tReplayPath, REQ], ['speed', tNum, OPT], ['radius', tNum, OPT]])), REQ],
	['controls', tObj([['noStepAside', tBool, OPT], ['noGuard', tBool, OPT], ['straightBack', tBool, OPT]]), OPT],
];

/** A radius of the floor and round rows: absent or null is core's default (core's runner reads `?? undefined`); else a number. */
function passByRadiusArg(method, args, key) {
	return optionalArg(args[key], (v) => needNumber(method, v, key));
}

/**
 * core's PASS_BY_* constants, keyed as core's corpus contract keys them
 * (`conformance/villagers/pass-by.json` `contract.constants`, built by core's
 * `scripts/emit-pass-by-corpus.ts`), each with the name core exports it under. The
 * values are core's own exports; nothing here restates a number.
 */
const PASS_BY_CONSTANTS = [
	['gapM', 'PASS_BY_GUARD_GAP_M', PASS_BY_GUARD_GAP_M],
	['horizonS', 'PASS_BY_GUARD_HORIZON_S', PASS_BY_GUARD_HORIZON_S],
	['lookaheadS', 'PASS_BY_GUARD_LOOKAHEAD_S', PASS_BY_GUARD_LOOKAHEAD_S],
	['bandMinM', 'PASS_BY_GUARD_BAND_MIN_M', PASS_BY_GUARD_BAND_MIN_M],
	['headOnMps', 'PASS_BY_GUARD_HEAD_ON_MPS', PASS_BY_GUARD_HEAD_ON_MPS],
	['edgeMps', 'PASS_BY_GUARD_EDGE_MPS', PASS_BY_GUARD_EDGE_MPS],
	['stallMps', 'PASS_BY_GUARD_STALL_MPS', PASS_BY_GUARD_STALL_MPS],
	['stallS', 'PASS_BY_GUARD_STALL_S', PASS_BY_GUARD_STALL_S],
	['coincidentM', 'PASS_BY_GUARD_COINCIDENT_M', PASS_BY_GUARD_COINCIDENT_M],
	['restSq', 'PASS_BY_GUARD_REST_SQ', PASS_BY_GUARD_REST_SQ],
	['stillMps', 'PASS_BY_GUARD_STILL_MPS', PASS_BY_GUARD_STILL_MPS],
	['triggerMps', 'PASS_BY_TRIGGER_MPS', PASS_BY_TRIGGER_MPS],
	['aheadMinM', 'PASS_BY_AHEAD_MIN_M', PASS_BY_AHEAD_MIN_M],
	['aheadMaxM', 'PASS_BY_AHEAD_MAX_M', PASS_BY_AHEAD_MAX_M],
	['goalBeyondM', 'PASS_BY_GOAL_BEYOND_M', PASS_BY_GOAL_BEYOND_M],
	['laneMarginM', 'PASS_BY_LANE_MARGIN_M', PASS_BY_LANE_MARGIN_M],
	['stepOutM', 'PASS_BY_STEP_OUT_M', PASS_BY_STEP_OUT_M],
	['pointMarginM', 'PASS_BY_POINT_MARGIN_M', PASS_BY_POINT_MARGIN_M],
	['meetClosingMps', 'PASS_BY_MEET_CLOSING_MPS', PASS_BY_MEET_CLOSING_MPS],
	['meetMaxS', 'PASS_BY_MEET_MAX_S', PASS_BY_MEET_MAX_S],
	['stepAsideLimitS', 'PASS_BY_STEP_ASIDE_LIMIT_S', PASS_BY_STEP_ASIDE_LIMIT_S],
	['arriveM', 'PASS_BY_ARRIVE_M', PASS_BY_ARRIVE_M],
	['abreastM', 'PASS_BY_ABREAST_M', PASS_BY_ABREAST_M],
	['pastLegsM', 'PASS_BY_PAST_LEGS_M', PASS_BY_PAST_LEGS_M],
	['pastMarginM', 'PASS_BY_PAST_MARGIN_M', PASS_BY_PAST_MARGIN_M],
	['playerWalkingMps', 'PASS_BY_PLAYER_WALKING_MPS', PASS_BY_PLAYER_WALKING_MPS],
	['waitS', 'PASS_BY_WAIT_S', PASS_BY_WAIT_S],
	['waitRecheckS', 'PASS_BY_WAIT_RECHECK_S', PASS_BY_WAIT_RECHECK_S],
	['roundMarginM', 'PASS_BY_ROUND_MARGIN_M', PASS_BY_ROUND_MARGIN_M],
	['roundStepDeg', 'PASS_BY_ROUND_STEP_DEG', PASS_BY_ROUND_STEP_DEG],
	['roundPoints', 'PASS_BY_ROUND_POINTS', PASS_BY_ROUND_POINTS],
	['roundOutM', 'PASS_BY_ROUND_OUT_M', PASS_BY_ROUND_OUT_M],
	['roundMaxLegs', 'PASS_BY_ROUND_MAX_LEGS', PASS_BY_ROUND_MAX_LEGS],
	['roundLegS', 'PASS_BY_ROUND_LEG_S', PASS_BY_ROUND_LEG_S],
	['watchS', 'PASS_BY_WATCH_S', PASS_BY_WATCH_S],
	['villagerRadiusM', 'PASS_BY_VILLAGER_RADIUS_M', PASS_BY_VILLAGER_RADIUS_M],
	['playerRadiusM', 'PASS_BY_PLAYER_RADIUS_M', PASS_BY_PLAYER_RADIUS_M],
	['villagerWalkMps', 'PASS_BY_VILLAGER_WALK_MPS', PASS_BY_VILLAGER_WALK_MPS],
];

/** `passBy.contract`'s answer: the constants, their export names, the measured abreast window and the side frames. */
function passByContract() {
	return plain({
		constants: Object.fromEntries(PASS_BY_CONSTANTS.map(([key, , value]) => [key, value])),
		names: Object.fromEntries(PASS_BY_CONSTANTS.map(([key, name]) => [key, name])),
		measuredAbreastS: PASS_BY_ABREAST_MEASURED_S,
		sideFrames: PASS_BY_SIDE_FRAMES,
	});
}

// ── where a world vehicle is parked (PL.native-vehicle-rows) ──────────────────
// The props rows' line (`interactInputOf`, `pickupWorldOf`): an argument is checked
// for the JSON type core reads it as and nothing more, and goes to core AS IS, because
// core reads every member itself and its corpus pins the reading: a `place` or
// `groundY` that is not finite is core's `bad-place` VALUE (a null or absent groundY
// is 0), a list entry with no finite point is skipped, a footprint with no finite
// `half` is a circle, a radius that is not a number is 0, an axis that is not a
// finite non-zero point is +x, a height band that is not two numbers is no band.
// What core cannot read is refused: a list that is not an array (core walks it; a
// string would be walked by character, an object throws), and a null `streets`
// (core tells absent, the street everywhere, from a list, `[]` nowhere, by
// `=== undefined`, then walks it). The other four lists read null as absent (`?? []`).

/** core's `PickupPoint` as `vehicleStreetProbes` reads it: a point on the ground plane. */
const VEHICLE_POINT = [['x', tNum, REQ], ['z', tNum, REQ]];

/** core's `VehicleParkingInput`, checked for the types core reads (see above), returned as given. */
function vehicleParkingInputOf(method, args) {
	if (args.streets !== undefined) {
		if (args.streets === null) throw refuse(method, '`streets` must not be null: absent is the street everywhere, [] nowhere');
		needArray(method, args.streets, 'streets');
	}
	for (const key of ['buildings', 'statics', 'slots', 'interactables', 'parked']) optArrayValue(method, args[key], key);
	return args;
}

/**
 * core's VEHICLE_PARK_* constants, keyed as core's corpus contract keys them
 * (`conformance/props/vehicle-placement.json` `contract.constants`, built by core's
 * `scripts/emit-vehicle-placement-corpus.ts`), each with the name core exports it
 * under. The values are core's own exports (`reachM` is core's computed
 * VEHICLE_PARK_REACH_M); nothing here restates a number.
 */
const VEHICLE_PARK_CONSTANTS = [
	['ringsM', 'VEHICLE_PARK_RINGS_M', VEHICLE_PARK_RINGS_M],
	['headings', 'VEHICLE_PARK_HEADINGS', VEHICLE_PARK_HEADINGS],
	['snapM', 'VEHICLE_PARK_SNAP_M', VEHICLE_PARK_SNAP_M],
	['snapStepM', 'VEHICLE_PARK_SNAP_STEP_M', VEHICLE_PARK_SNAP_STEP_M],
	['snapDirections', 'VEHICLE_PARK_SNAP_DIRECTIONS', VEHICLE_PARK_SNAP_DIRECTIONS],
	['minFromPlaceM', 'VEHICLE_PARK_MIN_FROM_PLACE_M', VEHICLE_PARK_MIN_FROM_PLACE_M],
	['footprintMarginM', 'VEHICLE_PARK_FOOTPRINT_MARGIN_M', VEHICLE_PARK_FOOTPRINT_MARGIN_M],
	['bodyRadiusM', 'VEHICLE_PARK_BODY_RADIUS_M', VEHICLE_PARK_BODY_RADIUS_M],
	['bodyLowM', 'VEHICLE_PARK_BODY_LOW_M', VEHICLE_PARK_BODY_LOW_M],
	['bodyHighM', 'VEHICLE_PARK_BODY_HIGH_M', VEHICLE_PARK_BODY_HIGH_M],
	['stands', 'VEHICLE_PARK_STANDS', VEHICLE_PARK_STANDS],
	['standM', 'VEHICLE_PARK_STAND_M', VEHICLE_PARK_STAND_M],
	['slotClearM', 'VEHICLE_PARK_SLOT_CLEAR_M', VEHICLE_PARK_SLOT_CLEAR_M],
	['reachMarginM', 'VEHICLE_PARK_REACH_MARGIN_M', VEHICLE_PARK_REACH_MARGIN_M],
	['reachM', 'VEHICLE_PARK_REACH_M', VEHICLE_PARK_REACH_M],
	['fallbackM', 'VEHICLE_PARK_FALLBACK_M', VEHICLE_PARK_FALLBACK_M],
	['vehicleClearM', 'VEHICLE_PARK_VEHICLE_CLEAR_M', VEHICLE_PARK_VEHICLE_CLEAR_M],
];

/** `props.vehicle.contract`'s answer: the constants, their export names, the refusals, the tiers and the deviations. */
function vehicleParkingContract() {
	return plain({
		constants: Object.fromEntries(VEHICLE_PARK_CONSTANTS.map(([key, , value]) => [key, value])),
		names: Object.fromEntries(VEHICLE_PARK_CONSTANTS.map(([key, name]) => [key, name])),
		refusals: VEHICLE_PARKING_REFUSALS,
		tiers: VEHICLE_PARK_TIERS,
		deviations: VEHICLE_PARKING_DEVIATIONS,
	});
}

// ── the live NPC chat's CEFR adaptation (PL.native-chat-cefr-rows, slice 1: U128, U118) ──
// The World IR's `chatCefr` section is the export's DATA, read with no model call and no key
// (U110(3), U113(1)): the per-level table (`levels`), the world's lexicon (`lexicon`) and the
// chat's message kinds (`messages`). The export writes it; these rows replay the rules an engine
// applies over it, as the section's conformance corpus states them (the rule is ported from
// insimul/babylon, Apache-2.0: `shared/language/cefr-adaptation.ts`' NPC language mode and
// `shouldShowVocabHint`, and the hover normalisation and `VocabHint` of `HoverTranslationSystem.ts`
// and `BabylonChatPanel.ts`). Two steps are core's own and are called here, not restated: the NPC
// id hash (core's `npcHash`, Babylon's `simpleHash`) and a word's key (core's `wordKey`). Nothing
// here builds a section: a row takes one as an argument, and holds it to the section's declared
// shape (`chatCefrSectionProblem`) before it reads it. Slice 1 covers the vocabulary half: lookups
// (translate-word, the hint card), the hint rule, the line rule (hints only on target-language
// words, U118(10)) and the message kinds that decide which lines are read for hints. The grammar
// check, the strips and the speech steps (`grammar`, `messages.speech`) are slice 2's and pass
// through unread.

const CHAT_CEFR_SOURCES = ['wordTranslationCache', 'sampleWords', 'corpus:fr'];
const CHAT_CEFR_EMPTY_REASONS = ['no-target-language', 'target-is-base-language', 'no-language-record'];
const CHAT_TRANSLATION_MODES = ['inline', 'hover', 'click'];
const CHAT_MESSAGE_KIND_NAMES = ['user', 'system', 'correct', 'tip', 'focus', 'npc'];
const CHAT_MESSAGE_ROLES = ['user', 'assistant', 'system'];

/** The line rule's three constants (the corpus's `lineLanguageRule`). */
const CHAT_ENGLISH_EVIDENCE_MIN_LENGTH = 3;
const CHAT_GLOSS_ARTICLES = ['the', 'a', 'an'];
const CHAT_CLAUSE_END_PATTERN = '[.!?;:\u2026][)\\]\u00bb\u201d"\']*$';
const CHAT_CLAUSE_END = new RegExp(CHAT_CLAUSE_END_PATTERN);
const CHAT_NON_ASCII = /[^\x00-\x7F]/;

/** A member that must be exactly `value` (the section declares `version: 1`, `baseLanguage: 'English'`). */
const tExactly = (value) => (m, v, n) => {
	if (v !== value) throw refuse(m, `\`${n}\` must be ${JSON.stringify(value)} (got ${JSON.stringify(v)})`);
};

/** A colour's `rgba`: four numbers. */
const tRgba = (m, v, n) => {
	tList(tNum)(m, v, n);
	if (v.length !== 4) throw refuse(m, `\`${n}\` must hold four numbers (got ${v.length})`);
};

/** One row of `levels` (`ChatCefrLevelRow`), member for member. */
const CHAT_CEFR_LEVEL_ROW = [
	['npcLanguageModes', tObj([['bilingual', tNum, REQ], ['simplified', tNum, REQ], ['natural', tNum, REQ]]), REQ],
	['hints', tObj([
		['translationMode', tOneOf(CHAT_TRANSLATION_MODES), REQ],
		['showTranslateButton', tBool, REQ],
		['translateButtonProminence', tNum, REQ],
		['newWordHintFrequency', tNum, REQ],
		['advancedVocabOnly', tBool, REQ],
	]), REQ],
	['vocabularyFrequency', tObj([['min', tNum, REQ], ['max', tNum, REQ_NULL], ['label', tStr, REQ]]), REQ],
];

/** One lexicon entry (`ChatLexiconEntry`); `alsoEnglish` may be absent (an IR written before it), read as false. */
const CHAT_LEXICON_ENTRY = [
	['word', tStr, REQ],
	['key', tStr, REQ],
	['translation', tStr, REQ],
	['alternatives', tList(tStr), REQ],
	['partOfSpeech', tStr, REQ_NULL],
	['difficulty', tOneOf(WORD_DIFFICULTIES), REQ_NULL],
	['context', tStr, REQ_NULL],
	['source', tOneOf(CHAT_CEFR_SOURCES), REQ],
	['alsoEnglish', tBool, OPT],
];

/** `ChatLexicon`; `evidenceWords` may be absent (an empty lexicon, or an IR written before it), read as `[]`. */
const CHAT_LEXICON = [
	['targetLanguage', tObj([['id', tStr, REQ], ['name', tStr, REQ], ['code', tStr, REQ_NULL], ['kind', tStr, REQ_NULL]]), REQ_NULL],
	['reason', tOneOf(CHAT_CEFR_EMPTY_REASONS), REQ_NULL],
	['maxPhraseWords', tNum, REQ],
	['entries', tList(tObj(CHAT_LEXICON_ENTRY)), REQ],
	['evidenceWords', tList(tStr), OPT],
];

/** `ChatMessagesIR`'s kind table and hint skip (its `speech` is slice 2's and passes through). */
const CHAT_MESSAGES = [
	['kinds', tList(tObj([
		['kind', tOneOf(CHAT_MESSAGE_KIND_NAMES), REQ],
		['role', tOneOf(CHAT_MESSAGE_ROLES), REQ],
		['startsWith', tStr, REQ_NULL],
		['color', tObj([['css', tStr, REQ], ['rgba', tRgba, REQ]]), REQ],
		['hints', tBool, REQ],
	])), REQ],
	['hints', tObj([['skipStartsWith', tList(tStr), REQ]]), REQ],
];

/**
 * `ChatCefrIR` as slice 1 reads it: every level's row, the lexicon, and the message kinds when the
 * section states them (`messages` is absent from an IR written before the export added it; the
 * message rows refuse such a section). `grammar` and `messages.speech` pass through unread.
 */
const CHAT_CEFR_SECTION = [
	['version', tExactly(1), REQ],
	['baseLanguage', tExactly('English'), REQ],
	['levels', tObj(CEFR_ORDER.map((level) => [level, tObj(CHAT_CEFR_LEVEL_ROW), REQ])), REQ],
	['lexicon', tObj(CHAT_LEXICON), REQ],
	['messages', tObj(CHAT_MESSAGES), OPT],
];
const tChatCefrSection = tObj(CHAT_CEFR_SECTION);

/** The conversation's hint state (`ChatHintState`): absent is `{ seen: [], newWordIndex: 0 }`. */
const CHAT_HINT_STATE = [['seen', tList(tStr), REQ], ['newWordIndex', tNum, REQ]];
/** A chat message (`ChatMessageInput`): absent or null content is `''`. */
const CHAT_MESSAGE = [['role', tStr, REQ], ['content', tStr, OPT_NULL]];

/** The args of a row over a section, held to their types; the section is required. */
function chatCefrArgs(method, args, spec) {
	return coded('invalid-input', () => declared(method, args, 'args', [['section', tChatCefrSection, REQ], ...spec]));
}

/**
 * A word as a lookup sees it (the section's normalisation): Unicode NFC, U+2018/U+2019 to `'`,
 * every run of whitespace to one space, the ends trimmed; then core's `wordKey` (the edge
 * characters that are not a letter, mark, number or `_` stripped, then lower case).
 */
function chatWordKey(text) {
	return wordKey(String(text).normalize('NFC').replace(/[\u2018\u2019]/g, "'").replace(/\s+/g, ' ').trim());
}

/** The section's lexicon read for lookups: the FIRST entry of each key (entries are one per key, in key order). */
function chatLexiconOf(section) {
	const byKey = new Map();
	for (const e of section.lexicon.entries) if (!byKey.has(e.key)) byKey.set(e.key, e);
	return { lexicon: section.lexicon, byKey, englishWords: null, evidenceWords: null };
}

/** The entry a word or phrase looks up (its key), or null. */
function chatEntryFor(lex, text) {
	const key = chatWordKey(text);
	return key ? lex.byKey.get(key) ?? null : null;
}

/** The hint card (`VocabHint`): word and translation, then context, part of speech and difficulty when the entry states them. */
function chatHintOf(e) {
	const hint = { word: e.word, translation: e.translation };
	if (e.context !== null) hint.context = e.context;
	if (e.partOfSpeech !== null) hint.partOfSpeech = e.partOfSpeech;
	if (e.difficulty !== null) hint.difficulty = e.difficulty;
	return hint;
}

/** Translate-word's answer (`WordTranslation`) for an entry. */
function chatTranslationOf(e) {
	return {
		word: e.word, translation: e.translation, alternatives: [...e.alternatives],
		partOfSpeech: e.partOfSpeech, difficulty: e.difficulty, context: e.context, source: 'lexicon',
	};
}

/** Whether a new word gets a hint card at a level row: never when mastered; else as the row's `hints` say (unknown difficulty is beginner). */
function chatShowsHint(row, newWordIndex, difficulty, mastered) {
	if (mastered) return false;
	const d = difficulty ?? 'beginner';
	if (row.hints.advancedVocabOnly && d !== 'advanced') return false;
	if (row.hints.newWordHintFrequency === 0) return d === 'advanced';
	return newWordIndex % row.hints.newWordHintFrequency === 0;
}

/** The lexicon's English gloss words that are evidence of English: each gloss split on whitespace, keyed, of at least three code points. */
function chatEnglishWords(lex) {
	if (!lex.englishWords) {
		const words = new Set();
		for (const e of lex.lexicon.entries) {
			for (const gloss of [e.translation, ...e.alternatives]) {
				for (const w of String(gloss).split(/\s+/)) {
					const k = chatWordKey(w);
					if (Array.from(k).length >= CHAT_ENGLISH_EVIDENCE_MIN_LENGTH) words.add(k);
				}
			}
		}
		lex.englishWords = words;
	}
	return lex.englishWords;
}

/** The lexicon's target-language evidence words (absent: none). */
function chatEvidenceWords(lex) {
	if (!lex.evidenceWords) lex.evidenceWords = new Set(lex.lexicon.evidenceWords ?? []);
	return lex.evidenceWords;
}

/**
 * Whether the line glosses `e` right after raw token `end`: past the tokens that key to nothing
 * (at least one, unless the next token opens with `(` or `[`), the next pieces, read past one
 * optional gloss article, key to its translation or one of its alternatives (a gloss of k words
 * against the next k pieces joined by single spaces).
 */
function chatGlossedAfter(raw, end, e) {
	let r = end + 1;
	let separated = false;
	for (; r < raw.length && chatWordKey(raw[r]) === ''; r++) if (raw[r] !== '') separated = true;
	if (r >= raw.length) return false;
	if (raw[r].startsWith('(') || raw[r].startsWith('[')) separated = true;
	if (!separated) return false;
	const rest = raw.slice(r).map(chatWordKey).filter((w) => w !== '');
	const starts = CHAT_GLOSS_ARTICLES.includes(rest[0]) ? [0, 1] : [0];
	for (const gloss of [e.translation, ...e.alternatives]) {
		const g = chatWordKey(gloss);
		if (!g) continue;
		const k = g.split(' ').length;
		if (starts.some((s) => rest.slice(s, s + k).join(' ') === g)) return true;
	}
	return false;
}

/**
 * A line as units: its pieces (whitespace-separated tokens that key to something) from the first;
 * at each, the longest run of up to `maxPhraseWords` pieces that looks an entry up is one unit
 * (`target`, or `homograph` when the entry is `alsoEnglish`, with whether the line glosses it); a
 * piece that starts none is one unit: `english` (an English evidence word), else `foreign` (a
 * target evidence word, or a character outside ASCII), else `neutral`. A clause ends after a unit
 * whose last token matches the clause end, and where a token that keys to nothing stands between two units.
 */
function chatLineUnits(lex, line) {
	const raw = String(line).split(/\s+/);
	const pieces = [];
	for (let r = 0; r < raw.length; r++) if (chatWordKey(raw[r]) !== '') pieces.push(r);
	const maxLen = lex.lexicon.maxPhraseWords;
	const units = [];
	let clause = 0;
	let lastRaw = -1;
	for (let i = 0; i < pieces.length;) {
		if (lastRaw >= 0 && (CHAT_CLAUSE_END.test(raw[lastRaw]) || raw.slice(lastRaw + 1, pieces[i]).some((t) => t !== ''))) clause += 1;
		let matched = null;
		let len = Math.min(maxLen, pieces.length - i);
		for (; len >= 1; len--) {
			matched = chatEntryFor(lex, pieces.slice(i, i + len).map((r) => raw[r]).join(' '));
			if (matched) break;
		}
		if (matched) {
			const homograph = matched.alsoEnglish === true;
			lastRaw = pieces[i + len - 1];
			units.push({ kind: homograph ? 'homograph' : 'target', entry: matched, glossed: homograph && chatGlossedAfter(raw, lastRaw, matched), clause });
			i += len;
		} else {
			lastRaw = pieces[i];
			const word = chatWordKey(raw[lastRaw]);
			const kind = chatEnglishWords(lex).has(word) ? 'english'
				: chatEvidenceWords(lex).has(word) || CHAT_NON_ASCII.test(word) ? 'foreign' : 'neutral';
			units.push({ kind, entry: null, glossed: false, clause });
			i += 1;
		}
	}
	return units;
}

/** The nearest evidence unit to `units[u]` that `within` admits ('target' for a target or foreign word), the one before first at equal distance; null for none. */
function chatNearestEvidence(units, u, within) {
	for (let d = 1; u - d >= 0 || u + d < units.length; d++) {
		for (const k of [u - d, u + d]) {
			const unit = units[k];
			if (!unit || !within(unit)) continue;
			if (unit.kind === 'target' || unit.kind === 'foreign') return 'target';
			if (unit.kind === 'english') return 'english';
		}
	}
	return null;
}

/** A homograph is a target-language word when the line glosses it, or else the nearest evidence in its clause (with none there, in the line) is the target language. */
function chatHomographIsTarget(units, u) {
	if (units[u].glossed) return true;
	const clause = units[u].clause;
	return (chatNearestEvidence(units, u, (x) => x.clause === clause) ?? chatNearestEvidence(units, u, () => true)) === 'target';
}

/** The code-unit order (the section's sort of `seen`). */
const chatCodeUnitOrder = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Vocab hints for one line at `level`: each target-language lexicon word of the line (a homograph
 * only when judged target-language) met for the first time (its key not in `state.seen`) takes the
 * next `newWordIndex` and gets its card when the level row says so (a key in `mastered`, keyed,
 * never does); hints in line order, one per key. Answers `{ hints, state }` (`seen` sorted).
 */
function chatHintsForLine(section, line, level, state, mastered) {
	const lex = chatLexiconOf(section);
	const row = section.levels[level];
	const seen = new Set(state.seen);
	let index = state.newWordIndex;
	const hints = [];
	const masteredKeys = new Set(mastered.map(chatWordKey));
	const units = chatLineUnits(lex, line);
	for (let u = 0; u < units.length; u++) {
		const unit = units[u];
		if (unit.kind !== 'target' && !(unit.kind === 'homograph' && chatHomographIsTarget(units, u))) continue;
		const e = unit.entry;
		if (seen.has(e.key)) continue;
		seen.add(e.key);
		const newIndex = index++;
		if (chatShowsHint(row, newIndex, e.difficulty, masteredKeys.has(e.key))) hints.push(chatHintOf(e));
	}
	return { hints, state: { seen: [...seen].sort(chatCodeUnitOrder), newWordIndex: index } };
}

/** A message's kind row: the first of `messages.kinds` whose role is the message's and whose `startsWith` is null or starts its content (as stored); null for none. */
function chatMessageKindRow(section, message) {
	const content = message.content || '';
	for (const row of section.messages.kinds) {
		if (row.role === message.role && (row.startsWith === null || content.startsWith(row.startsWith))) return row;
	}
	return null;
}

/** Whether a message is read for hints: its kind has `hints` and its content starts with no `hints.skipStartsWith`. */
function chatMessageGetsHints(section, message) {
	const row = chatMessageKindRow(section, message);
	if (!row || !row.hints) return false;
	const content = message.content || '';
	return !section.messages.hints.skipStartsWith.some((p) => content.startsWith(p));
}

/** A section with no `messages` (an IR from before the export added the kinds): the message rows refuse it. */
function chatNeedMessages(method, section) {
	if (!hasOwn(section, 'messages')) throw Object.assign(refuse(method, '`args.section.messages` is missing: the section states no message kinds (one written before them)'), { code: 'invalid-input' });
	return section;
}

/** `chatCefr.section`'s problem with a section (the refusal's text after the row name), or null when it holds its declared shape. */
function chatCefrSectionProblem(method, section) {
	if (section === undefined || section === null) return 'the world states no chatCefr section';
	try {
		declared(method, { section }, 'args', [['section', tChatCefrSection, REQ]]);
		return null;
	} catch (err) {
		const prefix = `insimulcore: ${method}: `;
		const text = String(err && err.message);
		return text.startsWith(prefix) ? text.slice(prefix.length) : text;
	}
}

// ── quests ────────────────────────────────────────────────────────────────────

const QUEST_STATUSES = ['available', 'active', 'completed'];
const QUEST_FILTERS = ['all', 'active', 'completed', 'available'];

function questEntry(method, entry) {
	needObject(method, entry, 'quest');
	needString(method, entry.id, 'quest.id');
	oneOf(method, entry.status, QUEST_STATUSES, 'quest.status');
	return entry;
}

function journalView(model) {
	return {
		filter: model.currentFilter(),
		filtered: model.filtered(),
		counts: model.counts(),
		tracked: model.trackedQuests(),
		maxTracked: model.maxTracked,
	};
}

function completionView(engine) {
	return {
		quests: engine.getQuests().map((quest) => ({
			id: quest.id,
			complete: engine.isQuestComplete(quest.id),
			available: engine.getAvailableObjectives(quest.id).map((o) => o.id),
			locked: engine.getLockedObjectives(quest.id).map((o) => o.id),
			objectives: plain(quest.objectives ?? []),
		})),
		objectiveStates: plain(engine.serializeObjectiveStates()),
	};
}

// The quest lifecycle's boundary (PL.native-quest-lifecycle-rows). Core's
// `createQuestLifecycle` checks a quest's id, status, objective ids and types and its
// completionCriteria itself and refuses each as a VALUE; these are the members of a quest
// (`LifecycleQuestInput`) it reads WITHOUT checking: a list it maps or walks, a giver it
// compares, a reward it adds up and states as a fact. Members not listed pass through.
const tAnyList = (m, v, n) => needArray(m, v, n);
const QUEST_LIFECYCLE_QUEST = [
	['objectives', tAnyList, OPT_NULL],
	['prerequisiteQuestIds', tList(tStr), OPT_NULL],
	['activatesQuestIds', tList(tStr), OPT_NULL],
	['assignedByCharacterId', tStr, OPT_NULL],
	['experienceReward', tNum, OPT_NULL],
	['itemRewards', tList(tObj([['itemId', tStr, REQ], ['quantity', tNum, REQ], ['name', tStr, OPT]])), OPT_NULL],
];

/** Each quest of `quests` (when it is a list of objects; core refuses anything else) holds the members core reads unchecked. */
function lifecycleQuestsArg(method, quests) {
	if (!Array.isArray(quests)) return;
	quests.forEach((q, i) => {
		if (q !== null && typeof q === 'object' && !Array.isArray(q)) declared(method, q, `quests[${i}]`, QUEST_LIFECYCLE_QUEST);
	});
}

/**
 * Core's `createQuestLifecycle(args)`, behind the row's boundary: a set the boundary refuses is
 * `[invalid-input]` only when core would take it (or throw on it); when core refuses that same set
 * itself, core's refusal VALUE is the answer, as it would be without the row.
 */
function lifecycleOpen(method, args) {
	let problem = null;
	try {
		lifecycleQuestsArg(method, args.quests);
	} catch (err) {
		problem = err;
	}
	if (problem === null) return createQuestLifecycle(args);
	let own = null;
	try {
		own = createQuestLifecycle(args);
	} catch {
		own = null;
	}
	if (own !== null && own.ok === false) return own;
	return coded('invalid-input', () => {
		throw problem;
	});
}

// ── world ─────────────────────────────────────────────────────────────────────

function clockView(clock) {
	return {
		state: clock.getState(),
		timeOfDay: clock.timeOfDay,
		fractionalHour: clock.fractionalHour,
		timeString: clock.timeString,
		isDaytime: clock.isDaytime,
		realSecondsPerGameHour: clock.realSecondsPerGameHour,
	};
}

/**
 * The KB a weather session writes to. `WeatherDirector` decides which facts
 * move and writes them through `assertFact`/`retractFact`; the game's KB lives
 * on the host's side of the ABI (libinsimul, opened by the engine), so the
 * session RECORDS each write in order and the row hands them over to be applied
 * there verbatim. Reading back (`readState`) is not offered: the host's KB is
 * the one to read.
 */
function recordingKb(writes) {
	return {
		assertFact: async (fact) => {
			writes.push({ op: 'assert', fact });
		},
		retractFact: async (fact) => {
			writes.push({ op: 'retract', fact });
		},
		query: async () => {
			throw new Error('insimulcore: a weather session has no KB to query — query the host KB');
		},
	};
}

function weatherSessionView(director) {
	return { state: director.serialize(), view: plain(director.view()), issues: director.issues() };
}

/**
 * One corpus step, exactly as core's `scripts/emit-weather-progression-corpus.ts`
 * derives it: the run from `from` (day -1 with no sky when null) through
 * `throughDay`, each day's derived view, and the fact delta from the day before
 * (from `from` itself on the first day — `null` for a fresh world).
 */
function weatherRunSteps(climate, seed, from, throughDay) {
	const start = from ?? { ...initialWeatherState(), day: -1 };
	const run = runWeather(start, climate, seed, throughDay);
	const steps = [];
	let previous = from;
	for (const state of run) {
		const view = weatherView(state, climate);
		steps.push({
			day: state.day,
			season: state.season,
			condition: state.condition,
			dayOfSeason: view.dayOfSeason,
			severity: view.severity,
			harsh: view.harsh,
			barred: [...view.barred],
			delta: weatherDelta(previous, state),
		});
		previous = state;
	}
	return { steps, final: run.length > 0 ? run[run.length - 1] : start };
}

function climateOf(method, args) {
	if (args.climate !== undefined && args.climate !== null) return needObject(method, args.climate, 'climate');
	const ir = args.weather === undefined ? null : args.weather;
	if (ir !== null) needObject(method, ir, 'weather');
	if (args.tuning !== undefined && args.tuning !== null) {
		needObject(method, args.tuning, 'tuning');
		return climateFromIR(ir, { ...weatherTuningFromIR(ir), ...args.tuning });
	}
	return climateFromIR(ir);
}

// ── module activation (the rows Godot's fork proved, same semantics) ─────────

function activated(source, set) {
	return {
		source,
		active: set,
		predicatePacks: [...set.predicatePacks],
		hostInterfaces: [...set.hostInterfaces],
		reason: set.known ? '' : `core has no genre bundle "${set.genre}" — shared vocabulary only`,
	};
}

function undeclared(reason) {
	return { source: 'undeclared', active: null, predicatePacks: [...PREDICATE_PACK_AREAS], hostInterfaces: [], reason };
}

// ── the method table ──────────────────────────────────────────────────────────

/** The adopted surface. One entry per method name callable from the host. */
const METHODS = {
	// ── introspection ───────────────────────────────────────────────────────────

	/** `core.methods` — the method table, sorted; lets a gate assert the surface. */
	'core.methods': () => ({ methods: Object.keys(METHODS).sort() }),

	/**
	 * `core.diagnostics` — what core logged (console.*) during the PREVIOUS call
	 * on this handle. Nothing in this library prints; see js/host-console.js.
	 * result: `{ lines: [{ level, text }], dropped }`
	 */
	'core.diagnostics': () => diagnostics(),

	// ── sessions (js/host-sessions.js) ──────────────────────────────────────────

	/** `session.list` → `{ sessions: [{ session, kind }] }` */
	'session.list': () => ({ sessions: listSessions() }),

	/** `session.dispose { session }` → `{ disposed }` (false when none was open) */
	'session.dispose': (args) => ({ disposed: disposeSession(args.session) }),

	// ── radiant and quest parity (unchanged) ────────────────────────────────────

	/** `radiant.generate { kb, options: { seed, now, maxQuests? } }` → `{ quests }` */
	'radiant.generate': (args) => generateRadiantQuests(args.kb, args.options),

	/** `radiant.baseTemplates` → `{ templates, templateIds }` */
	'radiant.baseTemplates': () => ({
		templates: BASE_RADIANT_TEMPLATES,
		templateIds: BASE_RADIANT_TEMPLATE_IDS,
	}),

	/** `quest.hydrate { content, status? }` → `{ quest }` (parity surface) */
	'quest.hydrate': (args) => ({
		quest: computeHydrationExpected({
			content: args.content,
			...(args.status ? { status: args.status } : {}),
		}),
	}),

	/** `quest.radiantTick { quests, maxOffering, ticks }` → `{ facts }` (parity surface) */
	'quest.radiantTick': (args) => ({
		facts: radiantTick({
			quests: args.quests || [],
			maxOffering: args.maxOffering,
			ticks: args.ticks,
		}),
	}),

	// ── saves (P1) ──────────────────────────────────────────────────────────────

	/**
	 * `save.rules` — what a save view must not hard-code: the current version,
	 * the envelope format, the migration chain and the registered extension keys.
	 */
	'save.rules': () => ({
		saveFileVersion: SAVE_FILE_VERSION,
		envelopeFormat: SAVE_ENVELOPE_FORMAT,
		migrations: listMigrations().map(({ name, fromVersion, toVersion, description }) => ({
			name,
			fromVersion,
			toVersion,
			description,
		})),
		extensionKeys: Object.keys(extensionRegistry).sort(),
	}),

	/**
	 * `save.integrity { saveFile }` → `{ integrity }` — core's
	 * `computeSaveFileIntegrity`: SHA-256 hex of the canonical JSON.
	 */
	'save.integrity': (args) => ({
		integrity: computeSaveFileIntegrity(needObject('save.integrity', args.saveFile, 'saveFile')),
	}),

	/**
	 * `save.encode { saveFile, insimulVersion, exportedAt? }` → `{ envelope }` —
	 * core's `buildSaveFileEnvelope`. `exportedAt` defaults to now (core's rule);
	 * pass it for a reproducible file.
	 */
	'save.encode': (args) => {
		const m = 'save.encode';
		const saveFile = needObject(m, args.saveFile, 'saveFile');
		const insimulVersion = needString(m, args.insimulVersion, 'insimulVersion');
		const options = { insimulVersion };
		if (args.exportedAt !== undefined && args.exportedAt !== null) {
			options.exportedAt = needString(m, args.exportedAt, 'exportedAt');
		}
		return { envelope: buildSaveFileEnvelope(saveFile, options) };
	},

	/**
	 * `save.decode { envelope } | { text }` — validate an envelope (format,
	 * payload, SHA-256 integrity: core's `validateSaveFileEnvelope`) and migrate
	 * the save inside it to the current version.
	 *
	 * A slot that does not load is an ANSWER, not an error: `{ ok: false, error:
	 * { code, message } }` with core's codes (`invalid_format`,
	 * `missing_save_file`, `integrity_mismatch`). `text` that is not JSON is
	 * `invalid_format`. On success: `{ ok: true, envelope: { format, exportedAt,
	 * insimulVersion, integrity }, saveFile, outcome, significant }` — see
	 * `save.migrate` for the last three.
	 */
	'save.decode': (args) => {
		let candidate = args.envelope;
		if (candidate === undefined && typeof args.text === 'string') {
			try {
				candidate = JSON.parse(args.text);
			} catch {
				return { ok: false, error: { code: 'invalid_format', message: 'Envelope is not valid JSON' } };
			}
		}
		const res = validateSaveFileEnvelope(candidate);
		if (!res.ok) return { ok: false, error: res.error };
		const { format, exportedAt, insimulVersion, integrity } = res.envelope;
		return {
			ok: true,
			envelope: { format, exportedAt, insimulVersion, integrity },
			...migrateWithOutcome(res.envelope.saveFile),
		};
	},

	/**
	 * `save.migrate { saveFile }` → `{ saveFile, outcome, significant }` — core's
	 * `migrateSaveFileWithOutcome` unchanged (see migrateWithOutcome above) and
	 * `significant` from core's `isMigrationOutcomeSignificant`.
	 */
	'save.migrate': (args) => migrateWithOutcome(needObject('save.migrate', args.saveFile, 'saveFile')),

	// ── the village-state save (WV1 P1; PL.native-village-save-rows) ────────────
	// Core's `save-file-game-state`: a game's save interchange (`GameSaveState`)
	// in and out of the ONE persisted format (`SaveFile.currentState` and
	// `conversations`), every rule core's. Each row is one core function; the
	// args are a case's `input` of core's `conformance/saves/village-state.json`
	// and the answer is in its `expected` shape, plus a refusal's `message`
	// (core's sentence for a log, which the corpus does not pin). A refusal is a
	// VALUE; only an argument core would dereference unread is an ERROR, coded
	// `[invalid-input]`.

	/**
	 * `save.village.contract` → the constants a binding must not hard-code:
	 * `{ saveFileVersion, gameStateVersion, extensionKey, playerAgentLocalId,
	 * runtimeSlot, positionFrameSlot, villagerSlots, weatherExtensionKey,
	 * weatherDirectorKeys, weatherBlockMembers, conversationRowKeys,
	 * conversationRecordKeys, conversationMsRange: [min, max] }`, keyed as the
	 * corpus's `contract` keys them.
	 */
	'save.village.contract': () => ({
		saveFileVersion: SAVE_FILE_VERSION,
		gameStateVersion: GAME_STATE_VERSION,
		extensionKey: BLACKBOARD_EXTENSION_KEY,
		playerAgentLocalId: PLAYER_AGENT_LOCAL_ID,
		runtimeSlot: RUNTIME_SLOT,
		positionFrameSlot: POSITION_FRAME_SLOT,
		villagerSlots: [...VILLAGER_SLOTS],
		weatherExtensionKey: WEATHER_EXTENSION_KEY,
		weatherDirectorKeys: [...WEATHER_DIRECTOR_KEYS],
		weatherBlockMembers: [...WEATHER_BLOCK_MEMBERS],
		conversationRowKeys: [...CONVERSATION_ROW_KEYS],
		conversationRecordKeys: [...CONVERSATION_RECORD_KEYS],
		conversationMsRange: [CONVERSATION_MS_MIN, CONVERSATION_MS_MAX],
	}),

	/**
	 * `save.village.write { save, gameState, options: { worldId, runtime,
	 * positionFrame, tick } }` → core's `writeVillageSave` (the CHECKED write):
	 * `{ ok: true, currentState, conversations }`, the two bodies a save PUT takes
	 * (put them over the save: `{ ...save, currentState, conversations }`), or `{
	 * ok: false, refusal: { code, field, found?, expected?, keys?, message } }`.
	 * The checks run in core's order: the save's version, the game state's, the
	 * save's extensions, each stored block, each written block, the conversation
	 * records. `gameState` is handed over as it came (a missing or wrong one is
	 * core's `wrong_version` refusal). Never mutates `save`.
	 */
	'save.village.write': (args) => {
		const m = 'save.village.write';
		const save = villageSaveArg(m, args.save);
		const options = villageWriteOptions(m, args.options, 'options');
		return villageWritten(writeVillageSave(save, args.gameState, options));
	},

	/**
	 * `save.village.read { save, options: { worldId, runtime? } }` → core's
	 * `readVillageSave` (the CHECKED read): `{ ok: true, gameState }` or `{ ok:
	 * false, refusal }`. With `runtime`, only that runtime's villagers. It does not
	 * ask whose save it is: a game's Load asks `save.village.readRuntime`.
	 */
	'save.village.read': (args) => {
		const m = 'save.village.read';
		return villageRead(readVillageSave(villageSaveArg(m, args.save), villageReadOptions(m, args.options, 'options')));
	},

	/** `save.village.check { save }` → `{ refusal }`: core's `checkVillageSave`, the first reason the mapping cannot vouch for the save, or null. */
	'save.village.check': (args) => {
		const r = checkVillageSave(villageSaveArg('save.village.check', args.save));
		return { refusal: r ? refusalOf(r) : null };
	},

	/**
	 * `save.village.ownership { save, worldId, runtime }` → `{ refusal }`: core's
	 * `checkSaveOwnership`, `wrong_world` (field `worldId`) then `wrong_runtime`
	 * (field `runtime`, the C5-3 rule), each with `found` and `expected`, or null
	 * when the save is the game's own. `runtime` null (or absent) is the legacy
	 * runtime, which owns only unstamped saves.
	 */
	'save.village.ownership': (args) => {
		const m = 'save.village.ownership';
		const save = villageSaveArg(m, args.save);
		const worldId = coded('invalid-input', () => needString(m, args.worldId, 'worldId'));
		const r = checkSaveOwnership(save, worldId, runtimeArg(m, args.runtime));
		return { refusal: r ? refusalOf(r) : null };
	},

	/**
	 * `save.village.readRuntime { save, worldId, runtime }` → core's
	 * `readRuntimeSave`, a running game's Load: the ownership check, then the
	 * checked read of that runtime's villagers (every villager board for the
	 * legacy runtime, null). `{ ok: true, gameState }` or `{ ok: false, refusal }`
	 * with any code core states for a refused Load.
	 */
	'save.village.readRuntime': (args) => {
		const m = 'save.village.readRuntime';
		const save = villageSaveArg(m, args.save);
		const worldId = coded('invalid-input', () => needString(m, args.worldId, 'worldId'));
		return villageRead(readRuntimeSave(save, worldId, runtimeArg(m, args.runtime)));
	},

	/** `save.village.runtimeOf { save, worldId }` → `{ runtime }`: core's `saveRuntimeOf`, the player board's stamp, or null (a legacy or never-played save). */
	'save.village.runtimeOf': (args) => {
		const m = 'save.village.runtimeOf';
		const save = villageSaveArg(m, args.save);
		return { runtime: saveRuntimeOf(save, coded('invalid-input', () => needString(m, args.worldId, 'worldId'))) };
	},

	/** `save.village.positionFrameOf { save, worldId }` → `{ positionFrame }`: core's `positionFrameOf`, the frame the save's positions are in, or null. */
	'save.village.positionFrameOf': (args) => {
		const m = 'save.village.positionFrameOf';
		const save = villageSaveArg(m, args.save);
		return { positionFrame: positionFrameOf(save, coded('invalid-input', () => needString(m, args.worldId, 'worldId'))) };
	},

	/** `save.village.belongsTo { save, worldId, runtime }` → `{ belongsTo }`: core's `saveBelongsTo` (the stamp equals `runtime`; null is the legacy runtime). */
	'save.village.belongsTo': (args) => {
		const m = 'save.village.belongsTo';
		const save = villageSaveArg(m, args.save);
		const worldId = coded('invalid-input', () => needString(m, args.worldId, 'worldId'));
		return { belongsTo: saveBelongsTo(save, worldId, runtimeArg(m, args.runtime)) };
	},

	/** `save.village.runtimeLabel { runtime }` → `{ label }`: core's `runtimeLabel`, how a runtime is named to a player ("legacy" for null). */
	'save.village.runtimeLabel': (args) => ({ label: runtimeLabel(runtimeArg('save.village.runtimeLabel', args.runtime)) }),

	/** `save.village.agentCurie { localId, worldId }` → `{ curie }`: core's `agentCurie`, a villager's (or, with `player`, the player's) board key. */
	'save.village.agentCurie': (args) => {
		const m = 'save.village.agentCurie';
		const ids = coded('invalid-input', () => [needString(m, args.localId, 'localId'), needString(m, args.worldId, 'worldId')]);
		return { curie: agentCurie(ids[0], ids[1]) };
	},

	/**
	 * `save.village.timeStateOf { totalHours, timeScale, isPaused }` → `{ timeState
	 * }`: core's `timeStateOf`, the saved clock for a total in-game hour count
	 * (`timeScale` and `isPaused` carried as handed).
	 */
	'save.village.timeStateOf': (args) => {
		const totalHours = coded('invalid-input', () => needNumber('save.village.timeStateOf', args.totalHours, 'totalHours'));
		return { timeState: plain(timeStateOf(totalHours, args.timeScale, args.isPaused)) };
	},

	/** `save.village.totalHoursOf { timeState }` → `{ totalHours }`: core's `totalHoursOf`, or null when the save has no clock. */
	'save.village.totalHoursOf': (args) => ({ totalHours: totalHoursOf(args.timeState) }),

	/**
	 * `save.village.weather.read { block }` → core's `readWeatherBlock`: `{ ok:
	 * true, value }` (null for no block) or `{ ok: false, keys }`, every unreadable
	 * member named in ascending order (none when the block is not an object).
	 */
	'save.village.weather.read': (args) => plain(readWeatherBlock(args.block)),

	/**
	 * `save.village.weather.saveState { session, surfaceWetness? }` → `{ weather }`:
	 * core's `weatherSaveState` over a `weather.create` session's director, the
	 * `GameSaveState.weather` a host writes (`surfaceWetness` absent: null).
	 */
	'save.village.weather.saveState': (args) => {
		const m = 'save.village.weather.saveState';
		const s = session(m, args, 'weather');
		const wetness = coded('invalid-input', () => optionalArg(args.surfaceWetness, (v) => needNumber(m, v, 'surfaceWetness')));
		return { weather: plain(weatherSaveState(s.director, wetness ?? null)) };
	},

	/**
	 * `save.village.weather.restore { session, gameState }` → `{ surfaceWetness,
	 * state, view, issues }`: core's `restoreWeatherFromSave` into a
	 * `weather.create` session's director (a game state with no weather restores
	 * the director's default, no sky), then the session's state and view. The
	 * wetness is what the host resumes from, or null.
	 */
	'save.village.weather.restore': (args) => {
		const m = 'save.village.weather.restore';
		const s = session(m, args, 'weather');
		const gameState = coded('invalid-input', () => needObject(m, args.gameState, 'gameState'));
		const surfaceWetness = restoreWeatherFromSave(s.director, gameState);
		return { surfaceWetness, ...weatherSessionView(s.director) };
	},

	/**
	 * `save.village.conversations.read { records }` → core's
	 * `readConversationRecords`: `{ ok: true, value }` (absent or null reads as no
	 * record) or `{ ok: false, keys }`, every unreadable member named.
	 */
	'save.village.conversations.read': (args) => plain(readConversationRecords(args.records)),

	/**
	 * `save.village.conversations.rows { stored, records }` → `{ rows }`: core's
	 * `conversationRowsOf`, the per-conversation records folded into the save's
	 * one row per NPC (`stored`, the save's rows, any value; never mutated).
	 * `records` are read with core's `readConversationRecords` first, as the
	 * writer reads them; records it cannot read are `[invalid-input]`, naming
	 * core's keys.
	 */
	'save.village.conversations.rows': (args) => {
		const m = 'save.village.conversations.rows';
		const read = readConversationRecords(args.records);
		if (!read.ok) {
			coded('invalid-input', () => {
				throw refuse(m, `\`records\` cannot be read: ${read.keys.length ? read.keys.join(', ') : 'not a list'}`);
			});
		}
		return { rows: plain(conversationRowsOf(args.stored, read.value)) };
	},

	/** `save.village.conversations.records { rows }` → `{ records }`: core's `conversationRecordsOf`, the save's rows split back into one record per conversation. */
	'save.village.conversations.records': (args) => ({ records: plain(conversationRecordsOf(args.rows)) }),

	/** `save.village.conversations.timestamp { epochMs }` → `{ timestamp }`: core's `conversationTimestampOf`, the wall clock's instant, or null. */
	'save.village.conversations.timestamp': (args) => ({ timestamp: conversationTimestampOf(args.epochMs) }),

	/** `save.village.conversations.epochMs { timestamp }` → `{ epochMs }`: core's `epochMsOfConversationTimestamp`, the round trip back, or null. */
	'save.village.conversations.epochMs': (args) => ({ epochMs: epochMsOfConversationTimestamp(args.timestamp) }),

	// ── the runtime save (PL.native-runtime-save-rows; core's PL.core-load-refused-message) ──
	// Core's `RuntimeSave` (`runtime-save`): the save document a running game writes its
	// state into and loads it from. New Game makes it a copy of the fresh document whatever
	// was loaded or saved; a Load `readRuntimeSave` accepts replaces it (refused first
	// `wrong_world`, then `wrong_runtime`, then whatever the checked read refuses), a refused
	// one changes nothing and shows `invalid_format`'s message; a Save writes into it with the
	// checked writer, a refused one changes nothing. Held to core's
	// `conformance/saves/runtime-save.json` by tests/runtime_save_corpus.cpp.

	/** `save.runtime.contract` → `{ refusedLoadMessage }`: what every refused Load shows (`SLOT_MESSAGES.invalid_format`), keyed as the corpus's `contract` keys it. */
	'save.runtime.contract': () => ({ refusedLoadMessage: SLOT_MESSAGES.invalid_format }),

	/**
	 * `save.runtime.create { fresh }` → `{ session, runtimeSave, fresh }`: core's `new
	 * RuntimeSave(fresh)`, `fresh` being the document the host builds for a new game (a save
	 * document: an object). The runtime save starts as a copy of it; core keeps copies, so
	 * no caller's object is held.
	 */
	'save.runtime.create': (args) => {
		const m = 'save.runtime.create';
		const fresh = coded('invalid-input', () => needObject(m, args.fresh, 'fresh'));
		const rs = new RuntimeSave(fresh);
		return { session: openSession('save.runtime', { rs }), ...runtimeSaveView(rs) };
	},

	/**
	 * `save.runtime.apply { session, ops }` → `{ results, runtimeSave, fresh }`, the ops run in
	 * order, one result each, then the runtime save and whether it is the fresh document
	 * (core's `current()` and `isFresh()`, compared as canonical JSON). The ops are core's three:
	 * `new_game {}` → `{ ok: true }` (core's `newGame`) · `load { save, options: { worldId,
	 * runtime? } }` → core's `load`: `{ ok: true, gameState }` or `{ ok: false, refusal, outcome,
	 * message }` (`runtime` absent or null: the legacy runtime) · `save { gameState, options: {
	 * worldId, runtime, positionFrame, tick } }` → core's `save`: `{ ok: true, save }` (the runtime
	 * save as written) or `{ ok: false, refusal }`. A refusal is core's VALUE, whole, with its
	 * `message` (core's sentence for a log). `gameState` is handed over as it came (a missing or
	 * wrong one is core's `wrong_version`).
	 */
	'save.runtime.apply': async (args) => {
		const m = 'save.runtime.apply';
		const s = session(m, args, 'save.runtime');
		const results = await applyOps(m, s, args, {
			new_game: ({ rs }) => {
				rs.newGame();
				return { ok: true };
			},
			load: ({ rs }, op) => {
				const save = villageSaveArg(m, op.save);
				return runtimeLoaded(rs.load(save, villageReadOptions(m, op.options, 'options')));
			},
			save: ({ rs }, op) => runtimeSaved(rs.save(op.gameState, villageWriteOptions(m, op.options, 'options'))),
		});
		return { results, ...runtimeSaveView(s.rs) };
	},

	// ── a save written inside an interior (PL.native-runtime-save-rows; core's PL.core-interior-save-state) ──
	// Core's `props/interior-save`: what `currentState.interiorState` carries (`layoutSeed`
	// null for a stated interior), which frame `player.position` is in while it is not null
	// (the interior's own), and where a load puts the player. Held to core's
	// `conformance/saves/interior-state.json` by tests/runtime_save_corpus.cpp.

	/**
	 * `save.interior.contract` → `{ positionToleranceM, defaultFloorHeightM, loadNotes }`:
	 * core's `INTERIOR_POSITION_TOLERANCE_M`, `DEFAULT_INTERIOR_FLOOR_HEIGHT_M` and
	 * `INTERIOR_LOAD_NOTES`, keyed as the corpus's `contract` keys them.
	 */
	'save.interior.contract': () => ({
		positionToleranceM: INTERIOR_POSITION_TOLERANCE_M,
		defaultFloorHeightM: DEFAULT_INTERIOR_FLOOR_HEIGHT_M,
		loadNotes: [...INTERIOR_LOAD_NOTES],
	}),

	/**
	 * `save.interior.read { interiorState }` → `{ interiorState }`: core's `readInteriorState`,
	 * the one shape `{ buildingId, buildingName, buildingType, layoutSeed }`, or null (outside:
	 * anything with no non-empty string `buildingId`). Any value.
	 */
	'save.interior.read': (args) => ({ interiorState: plain(readInteriorState(args.interiorState)) }),

	/** `save.interior.layoutOf { interiorState }` → `{ layout }`: core's `interiorLayoutOf` over a read interior state, `stated` (layoutSeed null) or `seeded`. */
	'save.interior.layoutOf': (args) => {
		const state = coded('invalid-input', () => needObject('save.interior.layoutOf', args.interiorState, 'interiorState'));
		return { layout: interiorLayoutOf(state) };
	},

	/** `save.interior.layoutSeedOf { layoutSeed }` → `{ layoutSeed }`: core's `layoutSeedOf`, a finite integer (seeded) or null (stated). Any value. */
	'save.interior.layoutSeedOf': (args) => ({ layoutSeed: layoutSeedOf(args.layoutSeed) }),

	/**
	 * `save.interior.stated { building }` → `{ interiorState }`: core's `statedInteriorState`,
	 * what a writer puts in `interiorState` for a player inside `building`'s stated interior
	 * (its door's label, its `spec.buildingRole`, `layoutSeed` null). `building` is core's
	 * `DoorBuildingInput`, as `props.doors.door` takes it.
	 */
	'save.interior.stated': (args) => {
		const building = coded('invalid-input', () => needObject('save.interior.stated', args.building, 'building'));
		return { interiorState: plain(statedInteriorState(building)) };
	},

	/** `save.interior.framePoint { position, origin }` → `{ position }`: core's `interiorFramePoint`, a host's point in its interior scene as a point of the interior frame (`position − origin`, rounded to 1e-9). */
	'save.interior.framePoint': (args) => {
		const m = 'save.interior.framePoint';
		const [p, origin] = coded('invalid-input', () => [vec3Arg(m, args.position, 'position'), vec3Arg(m, args.origin, 'origin')]);
		return { position: plain(interiorFramePoint(p, origin)) };
	},

	/** `save.interior.extentOf { interior }` → `{ extent }`: core's `interiorExtentOf`, `{ width, depth, height }` of a stated interior's frame, or null (no extent). Any value. */
	'save.interior.extentOf': (args) => ({ extent: plain(interiorExtentOf(args.interior)) }),

	/** `save.interior.isFramePoint { position, interior }` → `{ isFramePoint }`: core's `isInteriorFramePoint` (within the tolerance of the extent; false when the interior states none). Any values. */
	'save.interior.isFramePoint': (args) => ({ isFramePoint: isInteriorFramePoint(args.position, args.interior) }),

	/**
	 * `save.interior.loadOf { interiorState, position, rotation?, buildings }` → core's
	 * `interiorLoadOf`: `{ where, building, interior, frame, position, rotation, note }`, where
	 * a load puts the player from the save's `interiorState` and `player.position` /
	 * `player.rotation`, over the world's buildings (`DoorBuildingInput` plus the interior's
	 * `width`, `depth`, `height`, `floors`). Never refuses: a note says why the player is not
	 * where the save put them.
	 */
	'save.interior.loadOf': (args) => {
		const buildings = coded('invalid-input', () => doorBuildingsOf('save.interior.loadOf', args.buildings));
		return plain(interiorLoadOf({ interiorState: args.interiorState, position: args.position, rotation: args.rotation }, buildings));
	},

	// ── language learning (PL.native-language-rows, slices 1 to 4) ─────────────
	// One core function per row, state in and out as JSON (README "The language
	// rows"). Core's corpus runner composes them per op; tests/language_corpus.cpp
	// replays conformance/language/{progress,save,prompts,hover,chat,bank,adaptation,
	// pronunciation,collection,objects,writing,quest-feedback,quest-types}.json the
	// same way.

	/**
	 * `language.contract` → the constants a binding must not hard-code: the CEFR
	 * bands, the encounter kinds and their weights in halves, the grammar and
	 * fluency thresholds, the book's refusals, the save block's extension key,
	 * members and row keys, the prompt selector's refusals and examine reach, the
	 * three default tunings (a game's own are these with its parameters over them),
	 * the hover and chat refusals and the chat's percent per word per turn; and
	 * (slice 2) the bank's sorts, labels, tones, due marker and card interactions,
	 * the weakness thresholds and log2 tables, the quest categories and skill
	 * dimensions, the history's statuses, the difficulty monitor's thresholds and
	 * weights, the NPC mode shares, hint behaviour, band advancement, frequency
	 * ranges, text complexity and quest pool sizes by band, and listen and repeat's
	 * close threshold, phonetic weight, pass score and base XP; and (slice 3) the
	 * world words' refusals and sign roles, the composition refusals, the common
	 * English words hover passes over, listening's pass score and a story's
	 * minimum length; and (slice 4) quest feedback's item types, the lifecycle's
	 * pronunciation, vocabulary and grammar objective types with their default
	 * required counts, the recent feedback's and a pattern's examples' caps, and the
	 * language objective and reward type maps.
	 */
	'language.contract': () => ({
		cefrOrder: [...CEFR_ORDER],
		encounterTypes: [...ENCOUNTER_TYPES],
		encounterHalves: { ...ENCOUNTER_HALVES },
		grammarWeaknessMinAttempts: GRAMMAR_WEAKNESS_MIN_ATTEMPTS,
		grammarWeaknessRate: { ...GRAMMAR_WEAKNESS_RATE },
		grammarMasteryCorrectUses: GRAMMAR_MASTERY_CORRECT_USES,
		fluencyMax: FLUENCY_MAX,
		fluencyGainMin: FLUENCY_GAIN_MIN,
		fluencyGainMax: FLUENCY_GAIN_MAX,
		bookRefusals: [...BOOK_REFUSALS],
		extensionKey: LANGUAGE_EXTENSION_KEY,
		blockMembers: [...LANGUAGE_BLOCK_MEMBERS],
		bookKeys: [...LANGUAGE_BOOK_KEYS],
		wordKeys: [...LANGUAGE_WORD_KEYS],
		grammarKeys: [...LANGUAGE_GRAMMAR_KEYS],
		namingKeys: [...LANGUAGE_NAMING_KEYS],
		identificationKeys: [...LANGUAGE_IDENTIFICATION_KEYS],
		promptRefusals: [...PROMPT_REFUSALS],
		examineRange: EXAMINE_RANGE,
		identificationTuning: { ...IDENTIFICATION_TUNING },
		namingTuning: { ...NAMING_TUNING },
		collectionTuning: { ...COLLECTION_TUNING },
		hoverRefusals: [...HOVER_REFUSALS],
		chatRefusals: [...CHAT_REFUSALS],
		chatPercentPerWordPerTurn: CHAT_PERCENT_PER_WORD_PER_TURN,
		// Slice 2: the bank, weakness analysis and the profile (bank-profile.ts).
		vocabularySorts: [...VOCABULARY_SORTS],
		masteryLabels: { ...MASTERY_LABELS },
		masteryTones: { ...MASTERY_TONES },
		dueLabel: DUE_LABEL,
		dueTone: DUE_TONE,
		cardInteractions: [...CARD_INTERACTIONS],
		weaknessMinAttempts: WEAKNESS_MIN_ATTEMPTS,
		weaknessMinRatePermille: WEAKNESS_MIN_RATE_PERMILLE,
		weaknessMax: WEAKNESS_MAX,
		improvementPermille: IMPROVEMENT_PERMILLE,
		weaknessVolumePermille: [...WEAKNESS_VOLUME_PERMILLE],
		weaknessConfidencePermille: [...WEAKNESS_CONFIDENCE_PERMILLE],
		questCategories: [...QUEST_CATEGORIES],
		skillDimensions: [...SKILL_DIMENSIONS],
		skillToCategories: plain(SKILL_TO_CATEGORIES),
		learningHistoryStatuses: [...LEARNING_HISTORY_STATUSES],
		// The difficulty monitor and the CEFR adaptation (adaptation.ts).
		scaffoldingThreshold: SCAFFOLDING_THRESHOLD,
		scaffoldingTurns: SCAFFOLDING_TURNS,
		stretchThreshold: STRETCH_THRESHOLD,
		stretchTurns: STRETCH_TURNS,
		signalWeights: { ...SIGNAL_WEIGHTS },
		npcModePercent: plain(NPC_MODE_PERCENT),
		hintBehavior: plain(HINT_BEHAVIOR),
		cefrAdvancement: plain(CEFR_ADVANCEMENT),
		frequencyRanges: plain(FREQUENCY_RANGES),
		textComplexity: plain(TEXT_COMPLEXITY),
		questPoolSizes: { ...QUEST_POOL_SIZES },
		// Listen and repeat (pronunciation.ts).
		closeThreshold: CLOSE_THRESHOLD,
		phoneticWeight: PHONETIC_WEIGHT,
		passScore: PASS_SCORE,
		baseXp: BASE_XP,
		// Slice 3: the words in the world (world-words.ts), composition and listening (reading-writing.ts).
		worldWordRefusals: [...WORLD_WORD_REFUSALS],
		signRoles: [...SIGN_ROLES],
		compositionRefusals: [...COMPOSITION_REFUSALS],
		commonEnglishWords: [...COMMON_ENGLISH_WORDS],
		listeningPass: LISTENING_PASS,
		storyMinLength: STORY_MIN_LENGTH,
		// Slice 4: quest feedback (quest-feedback.ts) and the language quest types' maps (quest-types/language-learning.ts).
		feedbackTypes: [...FEEDBACK_TYPES],
		pronunciationObjectives: [...PRONUNCIATION_OBJECTIVES],
		pronunciationDefaultRequired: PRONUNCIATION_DEFAULT_REQUIRED,
		vocabularyObjectives: [...VOCABULARY_OBJECTIVES],
		vocabularyDefaultRequired: VOCABULARY_DEFAULT_REQUIRED,
		grammarObjectives: [...GRAMMAR_OBJECTIVES],
		grammarDefaultRequired: GRAMMAR_DEFAULT_REQUIRED,
		recentFeedbackMax: RECENT_FEEDBACK_MAX,
		patternExamplesMax: PATTERN_EXAMPLES_MAX,
		languageObjectiveTypeMap: { ...LANGUAGE_OBJECTIVE_TYPE_MAP },
		languageRewardTypeMap: { ...LANGUAGE_REWARD_TYPE_MAP },
	}),

	// The language book (progress.ts) and the player's CEFR facts (prolog/player-language-state.ts).

	/** `language.book.empty { language? }` → `{ book }`: core's `emptyBook` (absent: core's default, 'target'). */
	'language.book.empty': (args) => {
		const language = coded('invalid-input', () => optStringOrNull('language.book.empty', args.language, 'language'));
		return { book: plain(language === undefined || language === null ? emptyBook() : emptyBook(language)) };
	},

	/** `language.book.mastery { encountered, halves }` → `{ mastery }`: core's `masteryOf`, the band of a word's counts. */
	'language.book.mastery': (args) => {
		const m = 'language.book.mastery';
		const [encountered, halves] = coded('invalid-input', () => [needNumber(m, args.encountered, 'encountered'), needNumber(m, args.halves, 'halves')]);
		return { mastery: masteryOf(encountered, halves) };
	},

	/** `language.book.wordView { row }` → `{ view }`: core's `wordView`, a word row with its mastery band (the row read as core's save reader reads one). */
	'language.book.wordView': (args) => {
		const m = 'language.book.wordView';
		coded('invalid-input', () => needObject(m, args.row, 'row'));
		const read = readLanguageBlock({ book: { words: [args.row] } });
		if (!read.ok) coded('invalid-input', () => { throw refuse(m, `\`row\` is not a word row core's save reader reads`); });
		return { view: plain(wordView(read.value.book.words[0])) };
	},

	/** `language.book.findWord { book, word, language? }` → `{ row }`: core's `findWord` (trimmed, any case; the book's language when absent), or null. */
	'language.book.findWord': (args) => {
		const m = 'language.book.findWord';
		const book = languageBookArg(m, args.book);
		const [word, language] = coded('invalid-input', () => [needString(m, args.word, 'word'), optStringOrNull(m, args.language, 'language') ?? undefined]);
		return { row: plain(findWord(book, word, language) ?? null) };
	},

	/** `language.book.advance { book, ms }` → `{ book }`: core's `advanceBook`, the book's own clock moved on. */
	'language.book.advance': (args) => {
		const m = 'language.book.advance';
		const book = languageBookArg(m, args.book);
		return { book: plain(advanceBook(book, coded('invalid-input', () => needNumber(m, args.ms, 'ms')))) };
	},

	/**
	 * `language.book.recordEncounter { book, encounter }` → core's `recordEncounter`:
	 * `{ ok: true, book, entry, isNew, masteryChanged }` or `{ ok: false, book,
	 * refusal }` (`empty_word`, `unknown_encounter`: VALUES, the book unchanged).
	 */
	'language.book.recordEncounter': (args) => {
		const m = 'language.book.recordEncounter';
		const book = languageBookArg(m, args.book);
		return plain(recordEncounter(book, encounterArg(m, args.encounter)));
	},

	/** `language.book.encounterOfEvent { event }` → `{ encounter }`: core's `encounterOfEvent`, the encounter a bus event is, or null. */
	'language.book.encounterOfEvent': (args) => {
		const event = coded('invalid-input', () => needObject('language.book.encounterOfEvent', args.event, 'event'));
		return { encounter: plain(encounterOfEvent(event) ?? null) };
	},

	/** `language.book.isWeak { row }` → `{ weak }`: core's `isWeak` over a grammar row's `correct` and `incorrect`. */
	'language.book.isWeak': (args) => {
		const m = 'language.book.isWeak';
		const row = coded('invalid-input', () => {
			needObject(m, args.row, 'row');
			needNumber(m, args.row.correct, 'row.correct');
			needNumber(m, args.row.incorrect, 'row.incorrect');
			return args.row;
		});
		return { weak: isWeak(row) };
	},

	/** `language.book.recordGrammar { book, feedback }` → `{ book, touched, signals }`: core's `recordGrammar`. */
	'language.book.recordGrammar': (args) => {
		const m = 'language.book.recordGrammar';
		const book = languageBookArg(m, args.book);
		return plain(recordGrammar(book, grammarFeedbackArg(m, args.feedback)));
	},

	/** `language.book.weakPatterns { book }` → `{ patterns }`: core's `weakPatterns`, most errors first. */
	'language.book.weakPatterns': (args) => ({ patterns: plain(weakPatterns(languageBookArg('language.book.weakPatterns', args.book))) }),

	/**
	 * `language.book.fluencyGain { fluency, uniqueWords, grammarCorrect,
	 * grammarAttempted, turns, targetPercent }` → `{ gain, bonuses }`: core's
	 * `fluencyGain` (thousandths of a point).
	 */
	'language.book.fluencyGain': (args) => {
		const m = 'language.book.fluencyGain';
		const n = coded('invalid-input', () =>
			['fluency', 'uniqueWords', 'grammarCorrect', 'grammarAttempted', 'turns', 'targetPercent'].map((k) => needNumber(m, args[k], k)),
		);
		return plain(fluencyGain(...n));
	},

	/** `language.book.recordConversation { book, conversation }` → `{ book, result, signals }`: core's `recordConversation`. */
	'language.book.recordConversation': (args) => {
		const m = 'language.book.recordConversation';
		const book = languageBookArg(m, args.book);
		return plain(recordConversation(book, conversationArg(m, args.conversation)));
	},

	/** `language.book.setCefr { book, level }` → `{ book, signals }`: core's `setCefr` (an assessment raises the fluency floor). */
	'language.book.setCefr': (args) => {
		const m = 'language.book.setCefr';
		const book = languageBookArg(m, args.book);
		return plain(setCefr(book, cefrArg(m, args.level, 'level')));
	},

	/** `language.book.summary { book }` → core's `bookSummary`. */
	'language.book.summary': (args) => plain(bookSummary(languageBookArg('language.book.summary', args.book))),

	/** `language.facts.cefr { facts }` → `{ cefr }`: core's `extractPlayerCefrFromFacts` (null: none). */
	'language.facts.cefr': (args) => ({ cefr: extractPlayerCefrFromFacts(factsArg('language.facts.cefr', args.facts)) }),

	/** `language.facts.weakDimensions { facts, threshold? }` → `{ weak }`: core's `extractPlayerWeakDimensions` (absent threshold: core's 60). */
	'language.facts.weakDimensions': (args) => {
		const m = 'language.facts.weakDimensions';
		const facts = factsArg(m, args.facts);
		const threshold = coded('invalid-input', () => optNumber(m, args.threshold, 'threshold'));
		return { weak: plain(threshold === undefined ? extractPlayerWeakDimensions(facts) : extractPlayerWeakDimensions(facts, threshold)) };
	},

	// The language save block (language-save.ts): the village save's own reader and writer path.

	/**
	 * `language.save.block { book?, collected?, naming?, identification? }` → `{ block }`:
	 * core's `languageSaveBlock`, the block a game hands the save
	 * (`gameState.languageLearning`) from the kernels it runs (`naming` is `{ attempts,
	 * named }`, `identification` a record of `{ attempts, identified, bestScore }`; absent
	 * or null: none).
	 */
	'language.save.block': (args) => {
		const m = 'language.save.block';
		const parts = {};
		if (args.book !== undefined && args.book !== null) parts.book = languageBookArg(m, args.book);
		coded('invalid-input', () => {
			if (args.collected !== undefined && args.collected !== null) parts.collected = stringList(m, args.collected, 'collected');
			if (args.naming !== undefined && args.naming !== null) {
				needObject(m, args.naming, 'naming');
				needObject(m, args.naming.attempts, 'naming.attempts');
				parts.naming = { attempts: args.naming.attempts, named: stringList(m, args.naming.named, 'naming.named') };
			}
			if (args.identification !== undefined && args.identification !== null) parts.identification = objectRecord(m, args.identification, 'identification');
		});
		return { block: plain(languageSaveBlock(parts)) };
	},

	/**
	 * `language.save.read { block }` → core's `readLanguageBlock`, the village save's
	 * reader of `extensions.languageLearning`: `{ ok: true, value }` (absent or null:
	 * no block, value null) or `{ ok: false, keys }`, every unreadable member named in
	 * ascending order (none when the block is not an object).
	 */
	'language.save.read': (args) => plain(readLanguageBlock(args.block)),

	/**
	 * `language.save.blockOf { block }` → `{ block }`: core's `languageBlockOf`, the
	 * block the save stores (its members only, each row its keys only, maps in
	 * canonical key order). The block is read first with core's reader, as the
	 * village save's writer reads `gameState.languageLearning`; one it cannot read, or
	 * none, is `[invalid-input]` naming core's keys.
	 */
	'language.save.blockOf': (args) => {
		const m = 'language.save.blockOf';
		const read = readLanguageBlock(args.block);
		if (!read.ok || read.value === null) {
			coded('invalid-input', () => {
				throw refuse(m, `\`block\` cannot be read: ${!read.ok ? (read.keys.length ? read.keys.join(', ') : 'not an object') : 'no block'}`);
			});
		}
		return { block: plain(languageBlockOf(read.value)) };
	},

	// The registers the prompt selector reads (world-words.ts; the rest of world-words is a later slice).

	/** `language.identification.initial {}` → `{ state }`: core's `initialIdentification`. */
	'language.identification.initial': () => ({ state: plain(initialIdentification()) }),

	/** `language.identification.registerTargets { state, targets }` → `{ state }`: core's `registerTargets` (a target by its id replaces, its progress starts again). */
	'language.identification.registerTargets': (args) => {
		const m = 'language.identification.registerTargets';
		const state = identificationStateArg(m, args.state, 'state');
		const targets = coded('invalid-input', () => {
			objectList(m, args.targets, 'targets').forEach((t, i) => needString(m, t.id, `targets[${i}].id`));
			return args.targets;
		});
		return { state: plain(registerTargets(state, targets)) };
	},

	/** `language.naming.initial {}` → `{ state }`: core's `initialNaming`. */
	'language.naming.initial': () => ({ state: plain(initialNaming()) }),

	/** `language.naming.registerNameable { state, objects }` → `{ state }`: core's `registerNameable` (an object by its id replaces). */
	'language.naming.registerNameable': (args) => {
		const m = 'language.naming.registerNameable';
		const state = namingStateArg(m, args.state, 'state');
		const objects = coded('invalid-input', () => {
			objectList(m, args.objects, 'objects').forEach((o, i) => needString(m, o.objectId, `objects[${i}].objectId`));
			return args.objects;
		});
		return { state: plain(registerNameable(state, objects)) };
	},

	/** `language.naming.nameableObjects { objects, targetLanguage }` → `{ objects }`: core's `nameableObjects`, a world's role-bearing objects with a translation, keyed by their lower-cased role. */
	'language.naming.nameableObjects': (args) => {
		const m = 'language.naming.nameableObjects';
		const [objects, targetLanguage] = coded('invalid-input', () => [
			needArray(m, args.objects, 'objects').map((o, i) => worldObjectArg(m, o, `objects[${i}]`)),
			needString(m, args.targetLanguage, 'targetLanguage'),
		]);
		return { objects: plain(nameableObjects(objects, targetLanguage)) };
	},

	/** `language.collection.initial { seed }` → `{ state }`: core's `initialCollection` (the seed draws the quizzes). */
	'language.collection.initial': (args) => ({
		state: plain(initialCollection(coded('invalid-input', () => needString('language.collection.initial', args.seed, 'seed')))),
	}),

	/** `language.collection.registerTags { state, tags }` → `{ state }`: core's `registerTags` (a tag by its object replaces; its answer joins the distractor pool). */
	'language.collection.registerTags': (args) => {
		const m = 'language.collection.registerTags';
		const state = collectionStateArg(m, args.state, 'state');
		const tags = coded('invalid-input', () => {
			objectList(m, args.tags, 'tags').forEach((t, i) => {
				needString(m, t.objectId, `tags[${i}].objectId`);
				needObject(m, t.position, `tags[${i}].position`);
			});
			return args.tags;
		});
		return { state: plain(registerTags(state, tags)) };
	},

	// The prompt selector (prompt-selector.ts): which object a pick or the reach offers, when.

	/** `language.prompts.initial {}` → `{ state }`: core's `initialPrompts`, `{ pick: null, quiz: null, offered: [] }`. */
	'language.prompts.initial': () => ({ state: plain(initialPrompts()) }),

	/** `language.prompts.pickTargetIds { identification, pick }` → `{ ids }`: core's `pickTargetIds`, the targets a pick asks about (its id, then its lower-cased role). */
	'language.prompts.pickTargetIds': (args) => {
		const m = 'language.prompts.pickTargetIds';
		const identification = identificationStateArg(m, args.identification);
		const pick = coded('invalid-input', () => {
			worldObjectArg(m, args.pick, 'pick');
			needString(m, args.pick.role, 'pick.role');
			return args.pick;
		});
		return { ids: plain(pickTargetIds(identification, pick)) };
	},

	/**
	 * `language.prompts.onPick { state, pick, at, world }` → core's `promptOnPick`:
	 * `{ ok: true, state, prompt, checked, events }` or `{ ok: false, state, refusal:
	 * nothing_in_reach }` (pick null). `pick` is examine's pick
	 * (`props.interactables.examinePick`) or the object a pointer picked; `at` the
	 * player's position; `world` core's `PickWorld` (`{ identification, naming,
	 * targetLanguage, identifyTuning?, namingTuning? }`).
	 */
	'language.prompts.onPick': (args) => {
		const m = 'language.prompts.onPick';
		const state = promptStateArg(m, args.state);
		const [pick, at] = coded('invalid-input', () => {
			if (args.pick !== null) {
				worldObjectArg(m, args.pick, 'pick');
				needString(m, args.pick.role, 'pick.role');
			}
			return [args.pick, xzArg(m, args.at, 'at')];
		});
		return plain(promptOnPick(state, pick, at, pickWorldArg(m, args.world)));
	},

	/** `language.prompts.standing { state, world }` → `{ state, prompt }`: core's `standingPick`, the standing pick prompt read again (one no longer standing is cleared). */
	'language.prompts.standing': (args) => {
		const m = 'language.prompts.standing';
		const state = promptStateArg(m, args.state);
		return plain(standingPick(state, pickWorldArg(m, args.world)));
	},

	/**
	 * `language.prompts.answer { state, input, world }` → core's `answerPick`: `{ ok:
	 * true, state, identification, naming, kind, id, result, standing }` or `{ ok:
	 * false, state, identification, naming, refusal: no_prompt }`.
	 */
	'language.prompts.answer': (args) => {
		const m = 'language.prompts.answer';
		const state = promptStateArg(m, args.state);
		const input = coded('invalid-input', () => needString(m, args.input, 'input'));
		return plain(answerPick(state, input, pickWorldArg(m, args.world)));
	},

	/**
	 * `language.prompts.quizOnReach { state, collection, at, tuning? }` → `{ state,
	 * collection, inReach, quiz }`: core's `quizOnReach`, the player at `at` (`{ x, y,
	 * z }`): an object in reach is asked a quiz once per stay, one standing at a time.
	 */
	'language.prompts.quizOnReach': (args) => {
		const m = 'language.prompts.quizOnReach';
		const state = promptStateArg(m, args.state);
		const collection = collectionStateArg(m, args.collection);
		const at = coded('invalid-input', () => {
			xzArg(m, args.at, 'at');
			needNumber(m, args.at.y, 'at.y');
			return args.at;
		});
		const tuning = tuningArg(m, args.tuning, 'tuning', COLLECTION_TUNING);
		return plain(tuning ? quizOnReach(state, collection, at, tuning) : quizOnReach(state, collection, at));
	},

	/**
	 * `language.prompts.answerQuiz { state, collection, answer, tuning? }` → core's
	 * `answerStandingQuiz`: `{ ok: true, state, collection, objectId, answer }` or `{
	 * ok: false, state, collection, refusal: no_quiz }`.
	 */
	'language.prompts.answerQuiz': (args) => {
		const m = 'language.prompts.answerQuiz';
		const state = promptStateArg(m, args.state);
		const collection = collectionStateArg(m, args.collection);
		const answer = coded('invalid-input', () => needString(m, args.answer, 'answer'));
		const tuning = tuningArg(m, args.tuning, 'tuning', COLLECTION_TUNING);
		return plain(tuning ? answerStandingQuiz(state, collection, answer, tuning) : answerStandingQuiz(state, collection, answer));
	},

	// A word's key (word-key.ts) and hover translation (the hover half of reading-writing.ts).

	/** `language.word.key { word }` → `{ key }`: core's `wordKey` (= hover's and the chat's key): the edges stripped, then lower case. */
	'language.word.key': (args) => ({ key: wordKey(coded('invalid-input', () => needString('language.word.key', args.word, 'word'))) }),

	/** `language.word.stripEdges { word }` → `{ word }`: core's `stripWordEdges`, the edge characters that are not a letter, mark, digit or `_` removed. */
	'language.word.stripEdges': (args) => ({ word: stripWordEdges(coded('invalid-input', () => needString('language.word.stripEdges', args.word, 'word'))) }),

	/** `language.hover.tokenize { text }` → `{ tokens }`: core's `tokenize`, the words and the spaces between (`{ text, isWord }`). */
	'language.hover.tokenize': (args) => ({ tokens: plain(tokenize(coded('invalid-input', () => needString('language.hover.tokenize', args.text, 'text')))) }),

	/** `language.hover.initial { cefr?, targetLanguage? }` → `{ state }`: core's `initialHover` (absent: A1, no target language). */
	'language.hover.initial': (args) => {
		const m = 'language.hover.initial';
		const cefr = args.cefr === undefined ? undefined : cefrArg(m, args.cefr, 'cefr');
		const targetLanguage = coded('invalid-input', () => optStringOrNull(m, args.targetLanguage, 'targetLanguage'));
		return { state: plain(initialHover(cefr, targetLanguage ?? null)) };
	},

	/** `language.hover.addHints { state, hints }` → `{ state }`: core's `addHints`, an NPC's hints into the cache. */
	'language.hover.addHints': (args) => {
		const m = 'language.hover.addHints';
		const state = hoverStateArg(m, args.state);
		const hints = coded('invalid-input', () => {
			objectList(m, args.hints, 'hints').forEach((h, i) => {
				for (const k of ['word', 'translation', 'context']) optStringOrNull(m, h[k], `hints[${i}].${k}`);
			});
			return args.hints;
		});
		return { state: plain(addHints(state, hints)) };
	},

	/** `language.hover.seeWord { state, word, difficulty? }` → `{ state, showHint }`: core's `seeWord`, a word's sighting and whether it hints. */
	'language.hover.seeWord': (args) => {
		const m = 'language.hover.seeWord';
		const state = hoverStateArg(m, args.state);
		const [word, difficulty] = coded('invalid-input', () => [
			needString(m, args.word, 'word'),
			args.difficulty === undefined ? undefined : oneOf(m, args.difficulty, ['beginner', 'intermediate', 'advanced'], 'difficulty'),
		]);
		return plain(seeWord(state, word, difficulty));
	},

	/** `language.hover.setMastery { state, word, encountered, correct }` → `{ state }`: core's `setMastery`, the book's counts for a word. */
	'language.hover.setMastery': (args) => {
		const m = 'language.hover.setMastery';
		const state = hoverStateArg(m, args.state);
		const [word, encountered, correct] = coded('invalid-input', () => [
			needString(m, args.word, 'word'),
			needNumber(m, args.encountered, 'encountered'),
			needNumber(m, args.correct, 'correct'),
		]);
		return { state: plain(setMastery(state, word, encountered, correct)) };
	},

	/** `language.hover.isLikelyTarget { state, word }` → `{ likely }`: core's `isLikelyTarget`. */
	'language.hover.isLikelyTarget': (args) => {
		const m = 'language.hover.isLikelyTarget';
		const state = hoverStateArg(m, args.state);
		return { likely: isLikelyTarget(state, coded('invalid-input', () => needString(m, args.word, 'word'))) };
	},

	/**
	 * `language.hover.lookup { state, word }` → core's `lookup`: `{ ok: true, state,
	 * result, request, signals }` (a cache hit, a pending ask, or a new ask for the
	 * host's translator) or `{ ok: false, state, refusal: no_target_language }`.
	 */
	'language.hover.lookup': (args) => {
		const m = 'language.hover.lookup';
		const state = hoverStateArg(m, args.state);
		return plain(hoverLookup(state, coded('invalid-input', () => needString(m, args.word, 'word'))));
	},

	/** `language.hover.resolve { state, word, translation, context? }` → `{ state, result, signals }`: core's `resolveLookup`, the translator's answer (null: it failed). */
	'language.hover.resolve': (args) => {
		const m = 'language.hover.resolve';
		const state = hoverStateArg(m, args.state);
		const [word, translation, context] = coded('invalid-input', () => [
			needString(m, args.word, 'word'),
			optStringOrNull(m, args.translation, 'translation') ?? null,
			args.context === undefined ? undefined : needString(m, args.context, 'context'),
		]);
		return plain(resolveLookup(state, word, translation, context));
	},

	/** `language.hover.display { state }` → `{ mode, size }`: core's `hoverDisplay`, the band's translation mode and the cache's size. */
	'language.hover.display': (args) => plain(hoverDisplay(hoverStateArg('language.hover.display', args.state))),

	// The chat language metrics (chat-metrics.ts) and the difficulty monitor its lines feed (adaptation.ts).

	/** `language.chat.lineTokens { line }` → `{ tokens }`: core's `lineTokens`, a line's whitespace-separated tokens. */
	'language.chat.lineTokens': (args) => ({ tokens: plain(lineTokens(coded('invalid-input', () => needString('language.chat.lineTokens', args.line, 'line')))) }),

	/** `language.chat.lineWords { line, book, worldWords? }` → `{ totalWords, targetWords, wordsUsed }`: core's `chatLineWords`. */
	'language.chat.lineWords': (args) => {
		const m = 'language.chat.lineWords';
		const line = coded('invalid-input', () => needString(m, args.line, 'line'));
		return plain(chatLineWords(line, chatWordsArg(m, args)));
	},

	/** `language.chat.questUsages { line, questWords, book, worldWords? }` → `{ usages }`: core's `chatQuestUsages`, quest words first. */
	'language.chat.questUsages': (args) => {
		const m = 'language.chat.questUsages';
		const [line, questWords] = coded('invalid-input', () => [needString(m, args.line, 'line'), stringList(m, args.questWords, 'questWords')]);
		return { usages: plain(chatQuestUsages(line, questWords, chatWordsArg(m, args))) };
	},

	/** `language.chat.targetPercent { used, turns }` → `{ targetPercent }`: core's `chatTargetPercent`. */
	'language.chat.targetPercent': (args) => {
		const m = 'language.chat.targetPercent';
		const [used, turns] = coded('invalid-input', () => [needNumber(m, args.used, 'used'), needNumber(m, args.turns, 'turns')]);
		return { targetPercent: chatTargetPercent(used, turns) };
	},

	/** `language.chat.start { npcName? }` → `{ session }`: core's `startChat`, a chat's counts at none. */
	'language.chat.start': (args) => {
		const npcName = coded('invalid-input', () => optStringOrNull('language.chat.start', args.npcName, 'npcName'));
		return { session: plain(npcName === undefined || npcName === null ? startChat() : startChat(npcName)) };
	},

	/** `language.chat.checkErrors { check }` → `{ errors }`: core's `checkErrors`, the errors a heard check adds. */
	'language.chat.checkErrors': (args) => ({ errors: checkErrors(chatCheckArg('language.chat.checkErrors', args.check)) }),

	/** `language.chat.hear { session, check }` → `{ session }`: core's `hearChatGrammar`, a heard check into the chat's counts. */
	'language.chat.hear': (args) => {
		const m = 'language.chat.hear';
		const session = chatSessionArg(m, args.session);
		return { session: plain(hearChatGrammar(session, chatCheckArg(m, args.check))) };
	},

	/**
	 * `language.chat.line { session, line, book, worldWords? }` → core's `chatLine`:
	 * `{ ok: true, session, metrics, wordsUsed }` (the metrics `language.difficulty.recordTurn`
	 * takes) or `{ ok: false, session, refusal: empty_line }`.
	 */
	'language.chat.line': (args) => {
		const m = 'language.chat.line';
		const session = chatSessionArg(m, args.session);
		const line = coded('invalid-input', () => needString(m, args.line, 'line'));
		return plain(chatLine(session, line, chatWordsArg(m, args)));
	},

	/** `language.chat.end { session }` → core's `endChat`: `{ ok: true, conversation }` or `{ ok: false, refusal: no_turns }`. */
	'language.chat.end': (args) => plain(endChat(chatSessionArg('language.chat.end', args.session))),

	/**
	 * `language.chat.finish { book, session }` → core's `finishChat`: `{ ok: true,
	 * book, conversation, result, signals }` (the chat folded into the book by
	 * `recordConversation`) or `{ ok: false, book, refusal: no_turns }`.
	 */
	'language.chat.finish': (args) => {
		const m = 'language.chat.finish';
		const book = languageBookArg(m, args.book);
		return plain(finishChat(book, chatSessionArg(m, args.session)));
	},

	/** `language.difficulty.initial {}` → `{ state }`: core's `initialDifficulty`, the difficulty monitor at the start of a chat. */
	'language.difficulty.initial': () => ({ state: plain(initialDifficulty()) }),

	/** `language.difficulty.recordTurn { state, metrics }` → `{ state, struggle, adjustment }`: core's `recordTurn`, a line's metrics into the monitor. */
	'language.difficulty.recordTurn': (args) => {
		const m = 'language.difficulty.recordTurn';
		const state = difficultyStateArg(m, args.state);
		return plain(recordTurn(state, turnMetricsArg(m, args.metrics)));
	},

	// Slice 2. The vocabulary bank, its grammar tab, weakness analysis and the learning profile (bank-profile.ts).

	/** `language.bank.categories { book }` → `{ categories }`: core's `bankCategories`, first-seen order, `general` for an untagged word. */
	'language.bank.categories': (args) => ({ categories: plain(bankCategories(languageBookArg('language.bank.categories', args.book))) }),

	/**
	 * `language.bank.cards { book, query? }` → `{ cards }`: core's `bankCards` (`query`:
	 * `{ category?, sort?, limit?, due?, cefr? }`, each absent or null read as core's
	 * default; a sort outside core's VOCABULARY_SORTS is `[invalid-input]`).
	 */
	'language.bank.cards': (args) => {
		const m = 'language.bank.cards';
		const book = languageBookArg(m, args.book);
		return { cards: plain(bankCards(book, bankQueryArg(m, args.query))) };
	},

	/** `language.bank.revealsMeaning { reveal, interaction }` → `{ reveals }`: core's `revealsMeaning` (inline always, hover on gaze or select, click on select). */
	'language.bank.revealsMeaning': (args) => {
		const m = 'language.bank.revealsMeaning';
		const [reveal, interaction] = coded('invalid-input', () => [
			oneOf(m, args.reveal, TRANSLATION_DISPLAY_MODES, 'reveal'),
			oneOf(m, args.interaction, CARD_INTERACTIONS, 'interaction'),
		]);
		return { reveals: revealsMeaning(reveal, interaction) };
	},

	/** `language.bank.grammarTab { book }` → `{ tab }`: core's `grammarTab`, each pattern's attempts, half-up accuracy (null with none), mastered and weak. */
	'language.bank.grammarTab': (args) => ({ tab: plain(grammarTab(languageBookArg('language.bank.grammarTab', args.book))) }),

	/** `language.bank.halfUpPercent { n, d }` → `{ percent }`: core's `halfUpPercent`, `Math.round(n / d × 100)` exactly for non-negative integers. */
	'language.bank.halfUpPercent': (args) => {
		const m = 'language.bank.halfUpPercent';
		const [n, d] = coded('invalid-input', () => [needNumber(m, args.n, 'n'), needNumber(m, args.d, 'd')]);
		return { percent: plain(halfUpPercent(n, d)) };
	},

	/** `language.bank.rateOf { row }` → `{ ratePermille }`: core's `rateOf`, a grammar row's error rate in thousandths (0 with no attempt). */
	'language.bank.rateOf': (args) => ({ ratePermille: rateOf(grammarCountsArg('language.bank.rateOf', args.row)) }),

	/** `language.bank.weaknessPriority { incorrect, total }` → `{ priority }`: core's `weaknessPriority` in thousandths. */
	'language.bank.weaknessPriority': (args) => {
		const m = 'language.bank.weaknessPriority';
		const [incorrect, total] = coded('invalid-input', () => [needNumber(m, args.incorrect, 'incorrect'), needNumber(m, args.total, 'total')]);
		return { priority: weaknessPriority(incorrect, total) };
	},

	/**
	 * `language.bank.analyzeWeaknesses { book, options? }` → `{ weaknesses, stats,
	 * improved }`: core's `analyzeWeaknesses` (`options`: `{ minRatePermille?,
	 * minAttempts?, max?, previous? }`, absent or null read as core's defaults).
	 */
	'language.bank.analyzeWeaknesses': (args) => {
		const m = 'language.bank.analyzeWeaknesses';
		const book = languageBookArg(m, args.book);
		return plain(analyzeWeaknesses(book, weaknessOptionsArg(m, args.options)));
	},

	/** `language.bank.strongPatterns { book, max? }` → `{ patterns }`: core's `strongPatterns`, lowest error rate first (absent or null max: core's 3). */
	'language.bank.strongPatterns': (args) => {
		const m = 'language.bank.strongPatterns';
		const book = languageBookArg(m, args.book);
		const max = coded('invalid-input', () => optNumber(m, args.max, 'max'));
		return { patterns: plain(max === undefined ? strongPatterns(book) : strongPatterns(book, max)) };
	},

	/** `language.profile.history { quests }` → `{ history }`: core's `learningHistory`, the finished quest records a learning profile holds. */
	'language.profile.history': (args) => ({ history: plain(learningHistory(learningQuestsArg('language.profile.history', args.quests))) }),

	/** `language.profile.build { history, assessments }` → core's `learningProfile` over `learningHistory`'s rows and the assessments. */
	'language.profile.build': (args) => {
		const m = 'language.profile.build';
		return plain(learningProfile(questRecordsArg(m, args.history), assessmentsArg(m, args.assessments)));
	},

	// The rest of adaptation.ts: the struggle signals, NPC language modes and directives, hints, quests by band, advancement.

	/** `language.difficulty.signals { metrics }` → `{ signals }`: core's `struggleSignals`, the monitor's four signals in thousandths. */
	'language.difficulty.signals': (args) => ({ signals: plain(struggleSignals(turnMetricsArg('language.difficulty.signals', args.metrics))) }),

	/** `language.difficulty.score { metrics }` → `{ score }`: core's `struggleScore`, the weighted struggle in thousandths. */
	'language.difficulty.score': (args) => ({ score: struggleScore(turnMetricsArg('language.difficulty.score', args.metrics)) }),

	/** `language.npc.hash { id }` → `{ hash }`: core's `npcHash`, the 32-bit hash of an NPC's id (UTF-16 code units), absolute. */
	'language.npc.hash': (args) => ({ hash: npcHash(coded('invalid-input', () => needString('language.npc.hash', args.id, 'id'))) }),

	/** `language.npc.mode { level, npcId }` → `{ mode }`: core's `npcLanguageMode`, the NPC's language mode at the learner's band. */
	'language.npc.mode': (args) => {
		const m = 'language.npc.mode';
		const level = cefrArg(m, args.level, 'level');
		return { mode: npcLanguageMode(level, coded('invalid-input', () => needString(m, args.npcId, 'npcId'))) };
	},

	/** `language.npc.modeDirective { mode, target, native?, level? }` → `{ directive }`: core's `modeDirective` (absent native: core's 'English'; with a band, its frequency constraint appended). */
	'language.npc.modeDirective': (args) => {
		const m = 'language.npc.modeDirective';
		const [mode, target] = coded('invalid-input', () => [oneOf(m, args.mode, NPC_LANGUAGE_MODES, 'mode'), needString(m, args.target, 'target')]);
		const native = defaultedString(m, args.native, 'native');
		const level = args.level === undefined || args.level === null ? undefined : cefrArg(m, args.level, 'level');
		return { directive: modeDirective(mode, target, native, level) };
	},

	/** `language.npc.scaffoldingDirective { level, target, native? }` → `{ directive }`: core's `scaffoldingDirective` ('' at none). */
	'language.npc.scaffoldingDirective': (args) => {
		const m = 'language.npc.scaffoldingDirective';
		const [level, target] = coded('invalid-input', () => [oneOf(m, args.level, SCAFFOLDING_LEVELS, 'level'), needString(m, args.target, 'target')]);
		return { directive: scaffoldingDirective(level, target, defaultedString(m, args.native, 'native')) };
	},

	/** `language.npc.frequencyDirective { level, target }` → `{ directive }`: core's `frequencyDirective`, the band's vocabulary constraint. */
	'language.npc.frequencyDirective': (args) => {
		const m = 'language.npc.frequencyDirective';
		const level = cefrArg(m, args.level, 'level');
		return { directive: frequencyDirective(level, coded('invalid-input', () => needString(m, args.target, 'target'))) };
	},

	/**
	 * `language.npc.adaptation { level, npcId, target, native?, scaffolding? }` → core's
	 * `npcAdaptation`: `{ mode, directive, scaffolding, hints, frequency, text,
	 * questPool }` (absent native: 'English'; absent scaffolding: 'none').
	 */
	'language.npc.adaptation': (args) => {
		const m = 'language.npc.adaptation';
		const level = cefrArg(m, args.level, 'level');
		const [npcId, target] = coded('invalid-input', () => [needString(m, args.npcId, 'npcId'), needString(m, args.target, 'target')]);
		const native = defaultedString(m, args.native, 'native');
		const scaffolding = args.scaffolding === undefined || args.scaffolding === null ? undefined : coded('invalid-input', () => oneOf(m, args.scaffolding, SCAFFOLDING_LEVELS, 'scaffolding'));
		return plain(npcAdaptation(level, npcId, target, native, scaffolding));
	},

	/** `language.hints.behavior { level }` → `{ behavior }`: core's `hintBehavior`, the band's translation display, translate button and new-word hint cadence. */
	'language.hints.behavior': (args) => ({ behavior: plain(hintBehavior(cefrArg('language.hints.behavior', args.level, 'level'))) }),

	/** `language.hints.showsVocabHint { level, index, difficulty?, mastered? }` → `{ show }`: core's `showsVocabHint` (absent: 'beginner', not mastered). */
	'language.hints.showsVocabHint': (args) => {
		const m = 'language.hints.showsVocabHint';
		const level = cefrArg(m, args.level, 'level');
		const [index, difficulty, mastered] = coded('invalid-input', () => [
			needNumber(m, args.index, 'index'),
			args.difficulty === undefined || args.difficulty === null ? undefined : oneOf(m, args.difficulty, WORD_DIFFICULTIES, 'difficulty'),
			optBoolean(m, args.mastered, 'mastered') ?? undefined,
		]);
		return { show: showsVocabHint(level, index, difficulty, mastered) };
	},

	/** `language.word.isMastered { encountered, correct }` → `{ mastered }`: core's `isWordMastered` (adaptation.ts re-exports it). */
	'language.word.isMastered': (args) => {
		const m = 'language.word.isMastered';
		const [encountered, correct] = coded('invalid-input', () => [needNumber(m, args.encountered, 'encountered'), needNumber(m, args.correct, 'correct')]);
		return { mastered: isWordMastered(encountered, correct) };
	},

	/** `language.quests.filterByCefr { quests, level }` → `{ shown }`: core's `filterQuestsByCefr`, the ids of untagged quests and those within one band, closest first. */
	'language.quests.filterByCefr': (args) => {
		const m = 'language.quests.filterByCefr';
		const quests = coded('invalid-input', () => {
			needArray(m, args.quests, 'quests').forEach((q, i) => {
				needObject(m, q, `quests[${i}]`);
				needString(m, q.id, `quests[${i}].id`);
				optStringOrNull(m, q.cefrLevel, `quests[${i}].cefrLevel`);
			});
			return args.quests;
		});
		return { shown: plain(filterQuestsByCefr(quests, cefrArg(m, args.level, 'level'))) };
	},

	/**
	 * `language.cefr.advancement { snapshot }` → core's `cefrAdvancement`: `{ advance,
	 * next, progress, words, conversations, texts }` in thousandths (`snapshot`:
	 * `{ level, wordsLearned, conversations, textsRead }`).
	 */
	'language.cefr.advancement': (args) => {
		const m = 'language.cefr.advancement';
		const snapshot = coded('invalid-input', () => {
			needObject(m, args.snapshot, 'snapshot');
			oneOf(m, args.snapshot.level, CEFR_ORDER, 'snapshot.level');
			for (const k of ['wordsLearned', 'conversations', 'textsRead']) needNumber(m, args.snapshot[k], `snapshot.${k}`);
			return args.snapshot;
		});
		return plain(cefrAdvancement(snapshot));
	},

	// Listen and repeat (pronunciation.ts) and the phonetic code it blends (language/phonetic-similarity.ts).

	/** `language.pronunciation.encode { word }` → `{ code }`: core's `phoneticEncode`. */
	'language.pronunciation.encode': (args) => ({ code: phoneticEncode(coded('invalid-input', () => needString('language.pronunciation.encode', args.word, 'word'))) }),

	/** `language.pronunciation.normalize { text }` → `{ normalized }`: core's `normalizePhrase` (lower case, punctuation dropped, spaces collapsed). */
	'language.pronunciation.normalize': (args) => ({ normalized: normalizePhrase(coded('invalid-input', () => needString('language.pronunciation.normalize', args.text, 'text'))) }),

	/** `language.pronunciation.wordSimilarity { expected, spoken }` → core's `wordSimilarity`: `{ similarity, text, phonetic, expectedCode, spokenCode }` in thousandths. */
	'language.pronunciation.wordSimilarity': (args) => {
		const m = 'language.pronunciation.wordSimilarity';
		const [expected, spoken] = coded('invalid-input', () => [needString(m, args.expected, 'expected'), needString(m, args.spoken, 'spoken')]);
		return plain(wordSimilarity(expected, spoken));
	},

	/** `language.pronunciation.score { expected, spoken }` → core's `scorePhrase`: `{ score, words, feedback }`. */
	'language.pronunciation.score': (args) => {
		const m = 'language.pronunciation.score';
		const [expected, spoken] = coded('invalid-input', () => [needString(m, args.expected, 'expected'), needString(m, args.spoken, 'spoken')]);
		return plain(scorePhrase(expected, spoken));
	},

	/** `language.pronunciation.grade { score }` → `{ grade }`: core's `grade` (A at 90, B at 70, C at 40, else D). */
	'language.pronunciation.grade': (args) => ({ grade: pronunciationGrade(coded('invalid-input', () => needNumber('language.pronunciation.grade', args.score, 'score'))) }),

	/** `language.pronunciation.wordFeedback { words }` → `{ words }`: core's `wordFeedback`, each expected word's status (extras dropped). */
	'language.pronunciation.wordFeedback': (args) => ({ words: plain(wordFeedback(wordResultsArg('language.pronunciation.wordFeedback', args.words))) }),

	/** `language.pronunciation.xp { score }` → `{ xp }`: core's `listenXp` (1 below the pass score, 4 from 90). */
	'language.pronunciation.xp': (args) => ({ xp: listenXp(coded('invalid-input', () => needNumber('language.pronunciation.xp', args.score, 'score'))) }),

	/** `language.pronunciation.hintPenalty { score, penalties, revealed }` → `{ score }`: core's `hintPenalty`, the revealed hints' penalties (thousandths) off the score, floored. */
	'language.pronunciation.hintPenalty': (args) => {
		const m = 'language.pronunciation.hintPenalty';
		const [score, penalties, revealed] = coded('invalid-input', () => [
			needNumber(m, args.score, 'score'),
			needArray(m, args.penalties, 'penalties').map((p, i) => needNumber(m, p, `penalties[${i}]`)),
			needNumber(m, args.revealed, 'revealed'),
		]);
		return { score: hintPenalty(score, penalties, revealed) };
	},

	/**
	 * `language.pronunciation.listenAndRepeat { phrase, spoken, questId? }` → core's
	 * `listenAndRepeat`: `{ score, passed, xp, grade, feedback, message, narrative,
	 * words, events }` (core reads the phrase's `targetPhrase`; the event carries
	 * `questId` when one is given).
	 */
	'language.pronunciation.listenAndRepeat': (args) => {
		const m = 'language.pronunciation.listenAndRepeat';
		const [phrase, spoken] = coded('invalid-input', () => {
			needObject(m, args.phrase, 'phrase');
			needString(m, args.phrase.targetPhrase, 'phrase.targetPhrase');
			return [args.phrase, needString(m, args.spoken, 'spoken')];
		});
		const questId = defaultedString(m, args.questId, 'questId');
		return plain(questId === undefined ? listenAndRepeat(phrase, spoken) : listenAndRepeat(phrase, spoken, questId));
	},

	// Slice 3: the words in the world (world-words.ts, beyond slice 1's registers) and
	// composition and listening (reading-writing.ts, beyond slice 1's hover). Core's
	// refusals here (`unknown_object`, `already_named`, `no_attempts_left`,
	// `nothing_in_reach`, `empty`, `too_short`) are VALUES in core's shape.

	/** `language.collection.seed { state, category, answers }` → `{ state }`: core's `seedDistractors`, answers joining a category's distractor pool. */
	'language.collection.seed': (args) => {
		const m = 'language.collection.seed';
		const state = collectionStateArg(m, args.state, 'state');
		const [category, answers] = coded('invalid-input', () => [needString(m, args.category, 'category'), stringList(m, args.answers, 'answers')]);
		return { state: plain(seedDistractors(state, category, answers)) };
	},

	/** `language.collection.quizDraw { seed, objectId, quiz, i }` → `{ draw }`: core's `quizDraw`, the seeded draw (0..999999) a quiz shuffles by. */
	'language.collection.quizDraw': (args) => {
		const m = 'language.collection.quizDraw';
		const [seed, objectId, quiz, i] = coded('invalid-input', () => [
			needString(m, args.seed, 'seed'),
			needString(m, args.objectId, 'objectId'),
			needNumber(m, args.quiz, 'quiz'),
			needNumber(m, args.i, 'i'),
		]);
		return { draw: quizDraw(seed, objectId, quiz, i) };
	},

	/** `language.collection.inReach { state, at, tuning? }` → `{ inReach }`: core's `objectsInReach`, the uncollected tagged objects within reach of `at` (`{ x, y, z }`), in registration order. */
	'language.collection.inReach': (args) => {
		const m = 'language.collection.inReach';
		const state = collectionStateArg(m, args.state, 'state');
		const at = coded('invalid-input', () => {
			state.tags.forEach((t, i) => vec3Arg(m, t.position, `state.tags[${i}].position`));
			return vec3Arg(m, args.at, 'at');
		});
		const tuning = tuningArg(m, args.tuning, 'tuning', COLLECTION_TUNING);
		return { inReach: plain(tuning ? objectsInReach(state, at, tuning) : objectsInReach(state, at)) };
	},

	/** `language.collection.quiz { state, objectId, tuning? }` → `{ state, quiz }`: core's `raiseQuiz`, the seeded multiple-choice quiz (null for an unknown or collected object). */
	'language.collection.quiz': (args) => {
		const m = 'language.collection.quiz';
		const state = collectionStateArg(m, args.state, 'state');
		const objectId = coded('invalid-input', () => {
			const id = needString(m, args.objectId, 'objectId');
			optNumber(m, state.quizzes[id], `state.quizzes.${id}`);
			return id;
		});
		const tuning = tuningArg(m, args.tuning, 'tuning', COLLECTION_TUNING);
		return plain(tuning ? raiseQuiz(state, objectId, tuning) : raiseQuiz(state, objectId));
	},

	/**
	 * `language.collection.answer { state, objectId, answer, tuning? }` → core's
	 * `answerQuiz`: `{ ok: true, state, correct, alreadyCollected, xp, label, answer,
	 * category, events }` or `{ ok: false, state, refusal: unknown_object }`.
	 */
	'language.collection.answer': (args) => {
		const m = 'language.collection.answer';
		const state = collectionStateArg(m, args.state, 'state');
		const [objectId, answer] = coded('invalid-input', () => [needString(m, args.objectId, 'objectId'), needString(m, args.answer, 'answer')]);
		const tuning = tuningArg(m, args.tuning, 'tuning', COLLECTION_TUNING);
		return plain(tuning ? answerQuiz(state, objectId, answer, tuning) : answerQuiz(state, objectId, answer));
	},

	/** `language.identification.normalize { text }` → `{ normalized }`: core's `normalizeAnswer` (trimmed, lower case, punctuation and accents off, single spaces). */
	'language.identification.normalize': (args) => ({
		normalized: normalizeAnswer(coded('invalid-input', () => needString('language.identification.normalize', args.text, 'text'))),
	}),

	/** `language.identification.editDistance { a, b }` → `{ distance }`: core's `editDistance`, Levenshtein over code points. */
	'language.identification.editDistance': (args) => {
		const m = 'language.identification.editDistance';
		const [a, b] = coded('invalid-input', () => [needString(m, args.a, 'a'), needString(m, args.b, 'b')]);
		return { distance: editDistance(a, b) };
	},

	/** `language.identification.distanceScore { distance, length }` → `{ score }`: core's `distanceScore`, the half-up percent an edit distance leaves of an answer `length` code points long. */
	'language.identification.distanceScore': (args) => {
		const m = 'language.identification.distanceScore';
		const [distance, length] = coded('invalid-input', () => [needNumber(m, args.distance, 'distance'), needNumber(m, args.length, 'length')]);
		return { score: distanceScore(distance, length) };
	},

	/** `language.identification.removeQuest { state, questId }` → `{ state }`: core's `removeQuestTargets`, a quest's targets and their progress dropped. */
	'language.identification.removeQuest': (args) => {
		const m = 'language.identification.removeQuest';
		const state = identificationStateArg(m, args.state, 'state');
		return { state: plain(removeQuestTargets(state, coded('invalid-input', () => needString(m, args.questId, 'questId')))) };
	},

	/** `language.identification.prompt { state, id, tuning? }` → `{ prompt, events }`: core's `identificationPrompt` (nothing for an unknown or identified target; the hint after `hintAfter` tries). */
	'language.identification.prompt': (args) => {
		const m = 'language.identification.prompt';
		const state = identificationStateArg(m, args.state, 'state');
		const id = coded('invalid-input', () => needString(m, args.id, 'id'));
		targetProgressArg(m, state, id);
		const tuning = tuningArg(m, args.tuning, 'tuning', IDENTIFICATION_TUNING);
		return plain(tuning ? identificationPrompt(state, id, tuning) : identificationPrompt(state, id));
	},

	/**
	 * `language.identification.answer { state, id, input, tuning? }` → core's
	 * `answerIdentification`: `{ ok: true, state, passed, score, feedback, bestMatch,
	 * objectiveCompleted, events }` or `{ ok: false, state, refusal: unknown_object }`.
	 */
	'language.identification.answer': (args) => {
		const m = 'language.identification.answer';
		const state = identificationStateArg(m, args.state, 'state');
		const [id, input] = coded('invalid-input', () => [needString(m, args.id, 'id'), needString(m, args.input, 'input')]);
		targetProgressArg(m, state, id);
		coded('invalid-input', () => {
			const at = state.targets.findIndex((t) => t.id === id);
			if (at < 0) return;
			needString(m, state.targets[at].expected, `state.targets[${at}].expected`);
			if (state.targets[at].accepted !== undefined && state.targets[at].accepted !== null) stringList(m, state.targets[at].accepted, `state.targets[${at}].accepted`);
		});
		const tuning = tuningArg(m, args.tuning, 'tuning', IDENTIFICATION_TUNING);
		return plain(tuning ? answerIdentification(state, id, input, tuning) : answerIdentification(state, id, input));
	},

	/** `language.identification.quest { state, questId }` → `{ identified, total, complete }`: core's `questIdentification`. */
	'language.identification.quest': (args) => {
		const m = 'language.identification.quest';
		const state = identificationStateArg(m, args.state, 'state');
		return plain(questIdentification(state, coded('invalid-input', () => needString(m, args.questId, 'questId'))));
	},

	/**
	 * `language.naming.point { state, objectId, tuning? }` → core's `pointAt`: `{ ok:
	 * true, prompt, attemptsLeft }` or `{ ok: false, refusal }` (`unknown_object`,
	 * `already_named`, `no_attempts_left`).
	 */
	'language.naming.point': (args) => {
		const m = 'language.naming.point';
		const state = namingStateArg(m, args.state, 'state');
		const objectId = coded('invalid-input', () => {
			const id = needString(m, args.objectId, 'objectId');
			optNumber(m, state.attempts[id], `state.attempts.${id}`);
			return id;
		});
		const tuning = tuningArg(m, args.tuning, 'tuning', NAMING_TUNING);
		return plain(tuning ? pointAt(state, objectId, tuning) : pointAt(state, objectId));
	},

	/**
	 * `language.naming.submit { state, objectId, input, tuning? }` → core's
	 * `submitName`: `{ ok: true, state, correct, xp, attempts, revealed, toasts,
	 * events }` or `{ ok: false, state, refusal: unknown_object }`.
	 */
	'language.naming.submit': (args) => {
		const m = 'language.naming.submit';
		const state = namingStateArg(m, args.state, 'state');
		const [objectId, input] = coded('invalid-input', () => {
			const id = needString(m, args.objectId, 'objectId');
			optNumber(m, state.attempts[id], `state.attempts.${id}`);
			const at = state.objects.findIndex((o) => o.objectId === id);
			if (at >= 0) needString(m, state.objects[at].targetWord, `state.objects[${at}].targetWord`);
			return [id, needString(m, args.input, 'input')];
		});
		const tuning = tuningArg(m, args.tuning, 'tuning', NAMING_TUNING);
		return plain(tuning ? submitName(state, objectId, input, tuning) : submitName(state, objectId, input));
	},

	/** `language.objects.isSignRole { role }` → `{ sign }`: core's `isSignRole` (one of SIGN_ROLES, or a role naming a sign or notice). */
	'language.objects.isSignRole': (args) => ({ sign: isSignRole(coded('invalid-input', () => needString('language.objects.isSignRole', args.role, 'role'))) }),

	/** `language.objects.fluencyTier { fluency }` → `{ tier }`: core's `fluencyTier` (fluency in thousandths of a point). */
	'language.objects.fluencyTier': (args) => ({ tier: fluencyTier(coded('invalid-input', () => needNumber('language.objects.fluencyTier', args.fluency, 'fluency'))) }),

	/** `language.objects.nearest { objects, at, range? }` → `{ object }`: core's `nearestObject`, the closest role-bearing object within reach on x and z (the first on a tie), or null (absent or null range: core's 5). */
	'language.objects.nearest': (args) => {
		const m = 'language.objects.nearest';
		const [objects, at, range] = coded('invalid-input', () => [
			needArray(m, args.objects, 'objects').map((o, i) => worldObjectArg(m, o, `objects[${i}]`)),
			xzArg(m, args.at, 'at'),
			optNumber(m, args.range, 'range'),
		]);
		return { object: plain((range === undefined ? nearestObject(objects, at) : nearestObject(objects, at, range)) ?? null) };
	},

	/**
	 * `language.objects.examine { objects, at, options }` → core's `examineNearest`:
	 * `{ ok: true, action, title, description, tier, narrative, events }` (a sign read,
	 * or an object examined) or `{ ok: false, refusal: nothing_in_reach }`. `options`
	 * is `{ languageWorld, targetLanguage, fluency, range? }`.
	 */
	'language.objects.examine': (args) => {
		const m = 'language.objects.examine';
		const [objects, at, options] = coded('invalid-input', () => {
			const opts = needObject(m, args.options, 'options');
			if (typeof opts.languageWorld !== 'boolean') throw refuse(m, '`options.languageWorld` must be a boolean');
			needString(m, opts.targetLanguage, 'options.targetLanguage');
			needNumber(m, opts.fluency, 'options.fluency');
			optNumber(m, opts.range, 'options.range');
			return [needArray(m, args.objects, 'objects').map((o, i) => examinedObjectArg(m, o, `objects[${i}]`)), xzArg(m, args.at, 'at'), opts];
		});
		return plain(examineNearest(objects, at, options));
	},

	/** `language.writing.countWords { text }` → `{ words }`: core's `countWords`, the whitespace-separated words of the trimmed text. */
	'language.writing.countWords': (args) => ({ words: countWords(coded('invalid-input', () => needString('language.writing.countWords', args.text, 'text'))) }),

	/** `language.writing.view { config, text }` → `{ header, instructions, count, label, tone, canSubmit }`: core's `compositionView`, the modal while the player types. */
	'language.writing.view': (args) => {
		const m = 'language.writing.view';
		const config = compositionConfigArg(m, args.config);
		return plain(compositionView(config, coded('invalid-input', () => needString(m, args.text, 'text'))));
	},

	/** `language.writing.submit { config, text }` → core's `submitComposition`: `{ ok: true, text, wordCount, events }` or `{ ok: false, refusal }` (`empty`, `too_short`). */
	'language.writing.submit': (args) => {
		const m = 'language.writing.submit';
		const config = compositionConfigArg(m, args.config);
		return plain(submitComposition(config, coded('invalid-input', () => needString(m, args.text, 'text'))));
	},

	/** `language.listening.register { state, quest }` → `{ state }`: core's `registerListening` (a quest by its id replaces; the state starts as `[]`). */
	'language.listening.register': (args) => {
		const m = 'language.listening.register';
		const state = listeningStateArg(m, args.state);
		const quest = coded('invalid-input', () => {
			needObject(m, args.quest, 'quest');
			needString(m, args.quest.questId, 'quest.questId');
			for (const k of ['storyNpcId', 'answerNpcId', 'targetLanguage']) optStringOrNull(m, args.quest[k], `quest.${k}`);
			listeningQuestionsArg(m, args.quest.questions, 'quest.questions');
			return args.quest;
		});
		return { state: plain(registerListening(state, quest)) };
	},

	/** `language.listening.prompt { state, npcId }` → `{ prompt }`: core's `listeningPrompt`, what the storyteller or the questioner is told, or null. */
	'language.listening.prompt': (args) => {
		const m = 'language.listening.prompt';
		const state = listeningStateArg(m, args.state);
		return { prompt: listeningPrompt(state, coded('invalid-input', () => needString(m, args.npcId, 'npcId'))) };
	},

	/** `language.listening.chat { state, npcId, player, npc }` → `{ state, captured, needsGrade }`: core's `listeningChat`, a storyteller's reply or a questioner's turn. */
	'language.listening.chat': (args) => {
		const m = 'language.listening.chat';
		const state = listeningStateArg(m, args.state);
		const [npcId, player, npc] = coded('invalid-input', () => [needString(m, args.npcId, 'npcId'), needString(m, args.player, 'player'), needString(m, args.npc, 'npc')]);
		return plain(listeningChat(state, npcId, player, npc));
	},

	/** `language.listening.fallbackGrade { quest }` → `{ score, results }`: core's `fallbackGrade` over `{ questions, answers }`, the local grade. */
	'language.listening.fallbackGrade': (args) => {
		const m = 'language.listening.fallbackGrade';
		const quest = coded('invalid-input', () => {
			needObject(m, args.quest, 'quest');
			listeningQuestionsArg(m, args.quest.questions, 'quest.questions');
			stringList(m, args.quest.answers, 'quest.answers');
			return args.quest;
		});
		return plain(fallbackGrade(quest));
	},

	/** `language.listening.grade { state, questId, score }` → `{ state, completed }`: core's `gradeListening`, the server's score, or null for the local grade (`score` stated, a number or null). */
	'language.listening.grade': (args) => {
		const m = 'language.listening.grade';
		const state = listeningStateArg(m, args.state);
		const [questId, score] = coded('invalid-input', () => {
			if (args.score !== null && (typeof args.score !== 'number' || !Number.isFinite(args.score))) throw refuse(m, '`score` must be a finite number or null');
			return [needString(m, args.questId, 'questId'), args.score];
		});
		return plain(gradeListening(state, questId, score));
	},

	// Slice 4: real-time quest language feedback (quest-feedback.ts). The strip is
	// STATELESS here too: `language.questFeedback.initial` answers the state, every
	// other row takes it and answers the next one. The quest lifecycle governs
	// (U118(10)): a host feeds the lifecycle's records back with `.syncLifecycle`.
	// Core states no refusal in this module.

	/** `language.questFeedback.initial { questId, objectives, meanings? }` → `{ state }`: core's `questFeedback`, the targets read from the objectives as the lifecycle reads them (meanings absent or null: none). */
	'language.questFeedback.initial': (args) => {
		const m = 'language.questFeedback.initial';
		const questId = coded('invalid-input', () => needString(m, args.questId, 'questId'));
		const objectives = questObjectivesArg(m, args.objectives);
		// Core reads `meanings[w] ?? ''` on the record, so a plain object would answer an `Object.prototype` member for a
		// word such as `constructor`; core is handed a prototype-free copy, which keeps its rule (the host's meaning,
		// else '') for every word. Absent or null: core's default, none (an empty record).
		const meanings = coded('invalid-input', () => {
			const own = Object.create(null);
			if (args.meanings === undefined || args.meanings === null) return own;
			needObject(m, args.meanings, 'meanings');
			for (const [k, v] of Object.entries(args.meanings)) own[k] = needString(m, v, `meanings.${k}`);
			return own;
		});
		return { state: plain(questFeedback(questId, objectives, meanings)) };
	},

	/** `language.questFeedback.targets { objectives }` → `{ targetWords, grammarPatterns, pronunciationPhrases, vocabularyRequired, pronunciationRequired, grammarRequired }`: core's `questLanguageTargets`. */
	'language.questFeedback.targets': (args) => plain(questLanguageTargets(questObjectivesArg('language.questFeedback.targets', args.objectives))),

	/** `language.questFeedback.useVocabulary { state, usages }` → `{ state, items }`: core's `useVocabulary`, each correct use counted as the lifecycle counts it (`usages`: `{ word, usedCorrectly }`). */
	'language.questFeedback.useVocabulary': (args) => {
		const m = 'language.questFeedback.useVocabulary';
		const state = questFeedbackStateArg(m, args.state);
		const usages = coded('invalid-input', () => needArray(m, args.usages, 'usages').map((u, i) => {
			needObject(m, u, `usages[${i}]`);
			needString(m, u.word, `usages[${i}].word`);
			needBoolean(m, u.usedCorrectly, `usages[${i}].usedCorrectly`);
			return u;
		}));
		return plain(useVocabulary(state, usages));
	},

	/** `language.questFeedback.syncLifecycle { state, objectives }` → `{ state, items }`: core's `syncLifecycle`, the lifecycle's records of the same quest (by index) taken again, with the milestones the change earns. */
	'language.questFeedback.syncLifecycle': (args) => {
		const m = 'language.questFeedback.syncLifecycle';
		const state = questFeedbackStateArg(m, args.state);
		return plain(syncLifecycle(state, questObjectivesArg(m, args.objectives)));
	},

	/** `language.questFeedback.lockedVocabulary { state }` → `{ locked }`: core's `lockedVocabulary`, the vocabulary objectives locked now, by index. */
	'language.questFeedback.lockedVocabulary': (args) => ({ locked: plain(lockedVocabulary(questFeedbackStateArg('language.questFeedback.lockedVocabulary', args.state))) }),

	/** `language.questFeedback.lockedPronunciation { state }` → `{ locked }`: core's `lockedPronunciation`. */
	'language.questFeedback.lockedPronunciation': (args) => ({ locked: plain(lockedPronunciation(questFeedbackStateArg('language.questFeedback.lockedPronunciation', args.state))) }),

	/** `language.questFeedback.lockedGrammar { state }` → `{ locked }`: core's `lockedGrammar`. */
	'language.questFeedback.lockedGrammar': (args) => ({ locked: plain(lockedGrammar(questFeedbackStateArg('language.questFeedback.lockedGrammar', args.state))) }),

	/**
	 * `language.questFeedback.grammar { state, feedback }` → `{ state, items,
	 * objectivesUpdated }`: core's `grammarFeedback` (`feedback`: `{ status, errorCount?,
	 * errors? }`, status one of correct, corrected, no_target_language; each error's four
	 * members strings).
	 */
	'language.questFeedback.grammar': (args) => {
		const m = 'language.questFeedback.grammar';
		const state = questFeedbackStateArg(m, args.state);
		const feedback = coded('invalid-input', () => {
			const fb = needObject(m, args.feedback, 'feedback');
			oneOf(m, fb.status, ['correct', 'corrected', 'no_target_language'], 'feedback.status');
			if (fb.errorCount !== undefined) needNumber(m, fb.errorCount, 'feedback.errorCount');
			if (fb.errors !== undefined) {
				needArray(m, fb.errors, 'feedback.errors').forEach((e, i) => {
					needObject(m, e, `feedback.errors[${i}]`);
					for (const k of ['pattern', 'incorrect', 'corrected', 'explanation']) needString(m, e[k], `feedback.errors[${i}].${k}`);
				});
			}
			return fb;
		});
		return plain(grammarFeedback(state, feedback));
	},

	/** `language.questFeedback.correctUsage { state, pattern, example? }` → `{ state, objectivesUpdated }`: core's `correctUsage`, a correct use of one pattern named by the grader. */
	'language.questFeedback.correctUsage': (args) => {
		const m = 'language.questFeedback.correctUsage';
		const state = questFeedbackStateArg(m, args.state);
		const [pattern, example] = coded('invalid-input', () => [
			needString(m, args.pattern, 'pattern'),
			args.example === undefined ? undefined : needString(m, args.example, 'example'),
		]);
		return plain(example === undefined ? correctUsage(state, pattern) : correctUsage(state, pattern, example));
	},

	/** `language.questFeedback.grammarObjectiveComplete { state, index, accuracy?, correct? }` → `{ complete }`: core's `grammarObjectiveComplete` (accuracy and correct absent or null: core's 60 and 3). */
	'language.questFeedback.grammarObjectiveComplete': (args) => {
		const m = 'language.questFeedback.grammarObjectiveComplete';
		const state = questFeedbackStateArg(m, args.state);
		const [index, accuracy, correct] = coded('invalid-input', () => [needNumber(m, args.index, 'index'), optNumber(m, args.accuracy, 'accuracy'), optNumber(m, args.correct, 'correct')]);
		return { complete: grammarObjectiveComplete(state, index, accuracy, correct) };
	},

	/** `language.questFeedback.pronunciation { state, result }` → `{ state, items }`: core's `pronunciationFeedback` (`result`: `{ phrase, score, passed, words? }`, each word `{ word, status }`). */
	'language.questFeedback.pronunciation': (args) => {
		const m = 'language.questFeedback.pronunciation';
		const state = questFeedbackStateArg(m, args.state);
		const result = coded('invalid-input', () => {
			const r = needObject(m, args.result, 'result');
			needString(m, r.phrase, 'result.phrase');
			needNumber(m, r.score, 'result.score');
			needBoolean(m, r.passed, 'result.passed');
			if (r.words !== undefined) {
				needArray(m, r.words, 'result.words').forEach((w, i) => {
					needObject(m, w, `result.words[${i}]`);
					needString(m, w.word, `result.words[${i}].word`);
					needString(m, w.status, `result.words[${i}].status`);
				});
			}
			return r;
		});
		return plain(pronunciationFeedback(state, result));
	},

	/** `language.questFeedback.hints { state, max? }` → `{ state, items }`: core's `vocabularyHints`, the first unused quest words (max absent or null: core's 3). */
	'language.questFeedback.hints': (args) => {
		const m = 'language.questFeedback.hints';
		const state = questFeedbackStateArg(m, args.state);
		const max = coded('invalid-input', () => optNumber(m, args.max, 'max'));
		return plain(max === undefined ? vocabularyHints(state) : vocabularyHints(state, max));
	},

	/** `language.questFeedback.done { state }` → `{ vocabulary, pronunciation, grammar }`: core's `questFeedbackDone`, each kind complete as the lifecycle completes it (none of a kind: false). */
	'language.questFeedback.done': (args) => plain(questFeedbackDone(questFeedbackStateArg('language.questFeedback.done', args.state))),

	// Slice 4: the language quest types (quest-types/index.ts's registry,
	// language-learning.ts, business-scavenger-hunt.ts, customer-service.ts) and the
	// quest templates (language/quest-templates.ts). A definition is answered as data:
	// JSON drops its tracking and completion functions and its generation prompt.

	/** `language.questTypes.forWorld { world }` → `{ types }`: core's `getQuestTypesForWorld`, the ids of every quest type a world gets (its config's, its modules', else one). */
	'language.questTypes.forWorld': (args) => ({ types: plain(getQuestTypesForWorld(questWorldArg('language.questTypes.forWorld', args.world)).map((t) => t.id)) }),

	/** `language.questTypes.primary { world }` → `{ type }`: core's `getQuestTypeForWorld`, the one quest type of a world's game type or setting (language-learning when none matches). */
	'language.questTypes.primary': (args) => ({ type: plain(getQuestTypeForWorld(questWorldArg('language.questTypes.primary', args.world)).id) }),

	/** `language.questTypes.definition { id }` → `{ definition }`: core's `getQuestTypeById`, as data, or null. */
	'language.questTypes.definition': (args) => ({ definition: jsonData(getQuestTypeById(coded('invalid-input', () => needString('language.questTypes.definition', args.id, 'id')))) }),

	/** `language.questTypes.has { id }` → `{ has }`: core's `hasQuestType`. */
	'language.questTypes.has': (args) => ({ has: hasQuestType(coded('invalid-input', () => needString('language.questTypes.has', args.id, 'id'))) }),

	/** `language.questTypes.all {}` → `{ definitions }`: core's `getAllQuestTypes`, every registered definition as data, in the registry's order. */
	'language.questTypes.all': () => ({ definitions: jsonData(getAllQuestTypes()) }),

	/** `language.questTypes.mixing { ids }` → `{ definitions }`: core's `getQuestTypesForMixing`, the definitions of the ids the registry holds, in the ids' order, as data. */
	'language.questTypes.mixing': (args) => ({
		definitions: jsonData(getQuestTypesForMixing(coded('invalid-input', () => stringList('language.questTypes.mixing', args.ids, 'ids')))),
	}),

	/** `language.questTypes.merge { definitions }` → `{ questCategories, objectiveTypes, rewardTypes }`: core's `mergeQuestTypes` over definitions as data (each category, objective and reward kept once, first seen first). */
	'language.questTypes.merge': (args) => {
		const m = 'language.questTypes.merge';
		const definitions = coded('invalid-input', () => needArray(m, args.definitions, 'definitions').map((d, i) => questTypeDataArg(m, d, `definitions[${i}]`)));
		return plain(mergeQuestTypes(definitions));
	},

	/**
	 * `language.questTypes.objectiveComplete { questType, objective, progress }` → `{
	 * complete }`: the registered quest type's objective type's `completionCheck(progress)`.
	 * A quest type the registry does not hold, or an objective type it does not define, is
	 * `[invalid-input]` (core's runner throws there), and so is a `progress` member core's
	 * `ObjectiveProgress` declares that is not of its declared type (a number, or an `{ x, y, z }`).
	 */
	'language.questTypes.objectiveComplete': (args) => {
		const m = 'language.questTypes.objectiveComplete';
		const [objective, progress] = coded('invalid-input', () => {
			const t = oneOf(m, args.questType, Object.keys(QUEST_TYPE_REGISTRY), 'questType');
			const ids = QUEST_TYPE_REGISTRY[t].objectiveTypes.map((o) => o.id);
			const o = QUEST_TYPE_REGISTRY[t].objectiveTypes[ids.indexOf(oneOf(m, args.objective, ids, 'objective'))];
			const p = needObject(m, args.progress, 'progress');
			// ObjectiveProgress's declared members (quest-types/types.ts), when present: optional numbers and `Vector3`s
			// (none is declared `| null`). Members only its index signature covers are passed through.
			for (const k of OBJECTIVE_PROGRESS_NUMBERS) if (p[k] !== undefined) needNumber(m, p[k], `progress.${k}`);
			for (const k of ['playerPos', 'targetPos']) if (p[k] !== undefined) vec3Arg(m, p[k], `progress.${k}`);
			// use_vocabulary_category filters `wordsUsed` and reads each one's category unread.
			if (o.id === 'use_vocabulary_category' && p.wordsUsed) {
				needArray(m, p.wordsUsed, 'progress.wordsUsed');
				if (p.targetCategory) p.wordsUsed.forEach((w, i) => needObject(m, w, `progress.wordsUsed[${i}]`));
			}
			return [o, p];
		});
		return { complete: plain(objective.completionCheck(progress)) };
	},

	/** `language.questTypes.templates {}` → `{ templates }`: core's `QUEST_TEMPLATES`, every quest template, in core's order. */
	'language.questTypes.templates': () => ({ templates: plain(QUEST_TEMPLATES) }),

	/** `language.questTypes.templatesByDifficulty { difficulty }` → `{ templates }`: core's `getTemplatesByDifficulty`. */
	'language.questTypes.templatesByDifficulty': (args) => ({
		templates: plain(getTemplatesByDifficulty(coded('invalid-input', () => needString('language.questTypes.templatesByDifficulty', args.difficulty, 'difficulty')))),
	}),

	/** `language.questTypes.templatesByCategory { category }` → `{ templates }`: core's `getTemplatesByCategory`. */
	'language.questTypes.templatesByCategory': (args) => ({
		templates: plain(getTemplatesByCategory(coded('invalid-input', () => needString('language.questTypes.templatesByCategory', args.category, 'category')))),
	}),

	// ── the genre systems (P9j): the world input and the puzzle (PL.native-genre-rows slice 1) ──
	// core's P9j corpora's runner (genre-systems/systems-corpus.ts, runGenreSystemsOp) composes
	// these functions; tests/genre_systems_corpus.cpp composes the rows the same way. A
	// refusal core states is a VALUE in the answer (a director outcome's `refusal`, a save
	// read's `keys`); an argument outside core's declared types is `[invalid-input]`.

	/**
	 * `genre.world.of { world, slices? }` → `{ world }` — core's `worldOf`: a world named
	 * by a slice (`"thistlecombe"`), a slice with whole KB predicates (`dropFacts`,
	 * `name/arity`) or entity lists (`dropEntities`) dropped or its player start replaced
	 * (`{ slice, dropFacts?, dropEntities?, player? }`), or an inline world (any other
	 * object). `slices` are the committed world slices by name (core's runner reads no
	 * file; the caller loads them). A slice name must be an own key of `slices`. An
	 * unknown entity list is core's error.
	 */
	'genre.world.of': (args) => {
		const m = 'genre.world.of';
		const slices = coded('invalid-input', () => {
			const s = optionalObject(m, args.slices, 'slices') ?? {};
			for (const [k, w] of Object.entries(s)) genreWorldArg(m, w, `slices.${k}`);
			const named = (v, where) => {
				needString(m, v, where);
				if (!hasOwn(s, v)) throw refuse(m, `\`${where}\` names no slice of \`slices\` (got ${JSON.stringify(v)})`);
			};
			const w = args.world;
			if (typeof w === 'string') named(w, 'world');
			else if (typeof needObject(m, w, 'world').slice === 'string') {
				named(w.slice, 'world.slice');
				optionalArg(w.dropFacts, (v) => stringList(m, v, 'world.dropFacts'));
				optionalArg(w.dropEntities, (v) => stringList(m, v, 'world.dropEntities'));
				if (hasOwn(w, 'player') && w.player !== null) declared(m, w.player, 'world.player', GENRE_PLAYER);
			} else genreWorldArg(m, w, 'world');
			return s;
		});
		return { world: plain(worldOf(args.world, slices)) };
	},

	/**
	 * `puzzle.contract {}` → core's puzzle constants: the relations a riddle asks, the world
	 * predicates the generator reads, the pack's authored, runtime and written predicates,
	 * the default attempt limit and the pack tuning, and the save block's key and members.
	 */
	'puzzle.contract': () => ({
		relations: [...PUZZLE_RELATIONS],
		worldPredicates: [...PUZZLE_WORLD_PREDICATES],
		authoredPredicates: [...PUZZLE_AUTHORED_PREDICATES],
		runtimePredicates: [...PUZZLE_RUNTIME_PREDICATES],
		writtenPredicates: [...PUZZLE_WRITTEN_PREDICATES],
		defaultMaxAttempts: DEFAULT_PUZZLE_MAX_ATTEMPTS,
		tuning: plain(PUZZLE_TUNING),
		extensionKey: PUZZLE_EXTENSION_KEY,
		blockMembers: [...PUZZLE_BLOCK_MEMBERS],
		actorKeys: [...PUZZLE_ACTOR_KEYS],
	}),

	/**
	 * `puzzle.forWorld { world, puzzle?, maxAttempts? }` → `{ definition }` — core's
	 * `puzzleForWorld`: the world's authored section when it has riddles, else one generated
	 * from the world. `puzzle` (a `PuzzleIR`, or null for none) stands over the world's own
	 * `puzzle` when given; `maxAttempts` is the pack tunable (a number, or null for never
	 * spent; absent: core's default).
	 */
	'puzzle.forWorld': (args) => {
		const m = 'puzzle.forWorld';
		const [world, options] = coded('invalid-input', () => [puzzleWorldArg(m, args), puzzleOptionsArg(m, args)]);
		return { definition: plain(puzzleForWorld(world, options)) };
	},

	/** `puzzle.generate { world, maxAttempts? }` → `{ definition }` — core's `generatePuzzle` (the world's own section unread). */
	'puzzle.generate': (args) => {
		const m = 'puzzle.generate';
		const [world, options] = coded('invalid-input', () => [genreWorldArg(m, args.world, 'world'), puzzleOptionsArg(m, args)]);
		return { definition: plain(generatePuzzle(world, options)) };
	},

	/** `puzzle.issues { puzzle? }` → `{ issues }` — core's `puzzleIssues` (absent or null: none). */
	'puzzle.issues': (args) => {
		const m = 'puzzle.issues';
		coded('invalid-input', () => optionalArg(args.puzzle, (v) => declared(m, v, 'puzzle', PUZZLE_IR)));
		return { issues: puzzleIssues(orUndefined(args.puzzle)) };
	},

	/** `puzzle.fromIR { puzzle, maxAttempts? }` → `{ definition }` — core's `puzzleFromIR`; a section with issues is core's error. */
	'puzzle.fromIR': (args) => {
		const m = 'puzzle.fromIR';
		const options = coded('invalid-input', () => {
			declared(m, args.puzzle, 'puzzle', PUZZLE_IR);
			return puzzleOptionsArg(m, args);
		});
		return { definition: plain(puzzleFromIR(args.puzzle, options)) };
	},

	/** `puzzle.facts { definition }` → `{ facts }` — core's `puzzleFacts` (the definition as the pack's authored facts). */
	'puzzle.facts': (args) => {
		coded('invalid-input', () => declared('puzzle.facts', args.definition, 'definition', PUZZLE_DEFINITION));
		return { facts: puzzleFacts(args.definition) };
	},

	/** `puzzle.worldFacts { world, definition }` → `{ facts }` — core's `puzzleWorldFacts` (the world facts its riddles are answered from). */
	'puzzle.worldFacts': (args) => {
		const m = 'puzzle.worldFacts';
		coded('invalid-input', () => {
			genreWorldArg(m, args.world, 'world');
			declared(m, args.definition, 'definition', PUZZLE_DEFINITION);
		});
		return { facts: puzzleWorldFacts(args.world, args.definition) };
	},

	/** `puzzle.answerKey { world, definition }` → `{ answerKey }` — core's `puzzleAnswerKey` (riddle id → the world's answers). */
	'puzzle.answerKey': (args) => {
		const m = 'puzzle.answerKey';
		coded('invalid-input', () => {
			genreWorldArg(m, args.world, 'world');
			declared(m, args.definition, 'definition', PUZZLE_DEFINITION);
		});
		return { answerKey: plain(puzzleAnswerKey(args.world, args.definition)) };
	},

	/** `puzzle.choices { world, riddle, count? }` → `{ choices }` — core's `puzzleChoices` (absent or null count: core's 4). */
	'puzzle.choices': (args) => {
		const m = 'puzzle.choices';
		coded('invalid-input', () => {
			genreWorldArg(m, args.world, 'world');
			declared(m, args.riddle, 'riddle', PUZZLE_RIDDLE);
			optNumber(m, args.count, 'count');
		});
		return { choices: puzzleChoices(args.world, args.riddle, orUndefined(args.count)) };
	},

	/**
	 * `puzzle.director.create { definition, worldFacts?, kb? }` → `{ session, published }` —
	 * core's `PuzzleDirector` over a KB of its own, built as core's runner builds it:
	 * `GamePrologEngine` with genre `puzzle` (module activation consults the puzzle pack and
	 * declares its runtime predicates) on a native KB. `kb` (a program, or a list of
	 * clauses) is consulted after the packs, as `GamePrologEngine.create`'s world content
	 * is; a program the KB refuses is `[invalid-input]`. `worldFacts` (`puzzle.worldFacts`)
	 * are published with the definition (`publish()`, whose count is `published`). The KB
	 * lives as long as the session: `session.dispose` destroys it.
	 */
	'puzzle.director.create': async (args) => {
		const m = 'puzzle.director.create';
		const input = coded('invalid-input', () => ({
			definition: declared(m, args.definition, 'definition', PUZZLE_DEFINITION),
			worldFacts: optionalArg(args.worldFacts, (v) => stringList(m, v, 'worldFacts')),
			kb: optionalArg(args.kb, (v) => (Array.isArray(v) ? stringList(m, v, 'kb').join('\n') : needString(m, v, 'kb'))),
		}));
		const engine = await createPrologEngine();
		try {
			// core's runner: genreEngine('puzzle') = GamePrologEngine.create({ genre: 'puzzle' }).
			await GamePrologEngine.create({ genre: 'puzzle', engine });
			if (input.kb !== undefined) {
				const consulted = await engine.consult(input.kb);
				if (!consulted.success) {
					const err = refuse(m, `the KB refused \`kb\`: ${consulted.error}`);
					err.code = 'invalid-input';
					throw err;
				}
			}
			const director = new PuzzleDirector({ definition: input.definition, engine, ...(input.worldFacts ? { worldFacts: input.worldFacts } : {}) });
			const published = await director.publish();
			return { session: openSession('puzzle.director', { director, onDispose: () => engine.destroy() }), published };
		} catch (err) {
			engine.destroy();
			throw err;
		}
	},

	/** `puzzle.director.findClue { session, actor, text }` → core's `findClue` outcome (`{ ok, refusal?, reason, applied }`). */
	'puzzle.director.findClue': async (args) => {
		const m = 'puzzle.director.findClue';
		const s = session(m, args, 'puzzle.director');
		puzzleActorArgs(m, args, 'text');
		return plain(await s.director.findClue(args.actor, args.text));
	},

	/** `puzzle.director.answer { session, actor, riddle, given }` → core's `answer` outcome (with `correct`, `attemptsLeft`). */
	'puzzle.director.answer': async (args) => {
		const m = 'puzzle.director.answer';
		const s = session(m, args, 'puzzle.director');
		puzzleActorArgs(m, args, 'riddle');
		coded('invalid-input', () => needString(m, args.given, 'given'));
		return plain(await s.director.answer(args.actor, args.riddle, args.given));
	},

	/** `puzzle.director.unlock { session, actor, lock }` → core's `unlock` outcome (with `unmet`, and the host's `order` when it opened). */
	'puzzle.director.unlock': async (args) => {
		const m = 'puzzle.director.unlock';
		const s = session(m, args, 'puzzle.director');
		puzzleActorArgs(m, args, 'lock');
		return plain(await s.director.unlock(args.actor, args.lock));
	},

	/** `puzzle.director.take { session, actor, item }` → core's `take` outcome. */
	'puzzle.director.take': async (args) => {
		const m = 'puzzle.director.take';
		const s = session(m, args, 'puzzle.director');
		puzzleActorArgs(m, args, 'item');
		return plain(await s.director.take(args.actor, args.item));
	},

	/** `puzzle.director.view { session, actor, riddle }` → `{ view }` — core's `view` (null: no such riddle). */
	'puzzle.director.view': async (args) => {
		const m = 'puzzle.director.view';
		const s = session(m, args, 'puzzle.director');
		puzzleActorArgs(m, args, 'riddle');
		return { view: plain(await s.director.view(args.actor, args.riddle)) };
	},

	/** `puzzle.director.progress { session, actor }` → `{ progress }` — core's `progress` (a quest tracker's counts). */
	'puzzle.director.progress': async (args) => {
		const m = 'puzzle.director.progress';
		const s = session(m, args, 'puzzle.director');
		puzzleActorArgs(m, args);
		return { progress: plain(await s.director.progress(args.actor)) };
	},

	/** `puzzle.director.isComplete { session, actor }` → `{ complete }` — core's `isComplete` (`puzzle_complete/1`). */
	'puzzle.director.isComplete': async (args) => {
		const m = 'puzzle.director.isComplete';
		const s = session(m, args, 'puzzle.director');
		puzzleActorArgs(m, args);
		return { complete: await s.director.isComplete(args.actor) };
	},

	/** `puzzle.director.serialize { session }` → `{ state }` — core's `serialize` (the save block's value). */
	'puzzle.director.serialize': (args) => {
		const s = session('puzzle.director.serialize', args, 'puzzle.director');
		return { state: plain(s.director.serialize()) };
	},

	/** `puzzle.director.restore { session, state }` → core's `restore` outcome (a director that has actors refuses: `schema`). */
	'puzzle.director.restore': async (args) => {
		const m = 'puzzle.director.restore';
		const s = session(m, args, 'puzzle.director');
		coded('invalid-input', () => declared(m, args.state, 'state', PUZZLE_DIRECTOR_STATE));
		return plain(await s.director.restore(args.state));
	},

	/** `puzzle.director.stateFacts { state }` → `{ facts }` — core's `PuzzleDirector.stateFacts` (every runtime fact a state implies). */
	'puzzle.director.stateFacts': (args) => {
		coded('invalid-input', () => declared('puzzle.director.stateFacts', args.state, 'state', PUZZLE_DIRECTOR_STATE));
		return { facts: PuzzleDirector.stateFacts(args.state) };
	},

	/** `puzzle.save.read { block? }` → core's `readPuzzleBlock` (`{ ok: true, value }`, null for no block; `{ ok: false, keys }`). */
	'puzzle.save.read': (args) => plain(readPuzzleBlock(args.block)),

	/** `puzzle.save.block { state? }` → `{ block }` — core's `puzzleSaveBlock` (absent or null state: null). */
	'puzzle.save.block': (args) => {
		coded('invalid-input', () => optionalArg(args.state, (v) => declared('puzzle.save.block', v, 'state', PUZZLE_DIRECTOR_STATE)));
		return { block: plain(puzzleSaveBlock(orUndefined(args.state))) };
	},

	/** `puzzle.save.blockOf { block }` → `{ block }` — core's `puzzleBlockOf` (only its member, rows by actor, lists in canonical order). */
	'puzzle.save.blockOf': (args) => {
		coded('invalid-input', () => declared('puzzle.save.blockOf', args.block, 'block', PUZZLE_DIRECTOR_STATE));
		return { block: plain(puzzleBlockOf(args.block)) };
	},

	/**
	 * `platformer.contract {}` → core's platformer constants: the pack's area and its authored,
	 * runtime and written predicates, the default level count and runner modes, the pack tuning,
	 * the junction label's compass words and side threshold, and the save block's key, members
	 * and runner keys.
	 */
	'platformer.contract': () => ({
		area: PLATFORMER_AREA,
		authoredPredicates: [...PLATFORMER_AUTHORED_PREDICATES],
		runtimePredicates: [...PLATFORMER_RUNTIME_PREDICATES],
		writtenPredicates: [...PLATFORMER_WRITTEN_PREDICATES],
		defaultLevelCount: DEFAULT_LEVEL_COUNT,
		defaultRunnerModes: [...DEFAULT_RUNNER_MODES],
		tuning: plain(PLATFORMER_TUNING),
		compassWords: plain(COMPASS_WORDS),
		junctionSideMinM: JUNCTION_SIDE_MIN_M,
		extensionKey: PLATFORMER_EXTENSION_KEY,
		blockMembers: [...PLATFORMER_BLOCK_MEMBERS],
		runnerKeys: [...PLATFORMER_RUNNER_KEYS],
	}),

	/** `platformer.junctionAtom { settlement, node }` → `{ atom }` — core's `junctionAtom` (a settlement's name and a street node id as the junction's place atom). */
	'platformer.junctionAtom': (args) => {
		const m = 'platformer.junctionAtom';
		coded('invalid-input', () => {
			needString(m, args.settlement, 'settlement');
			needString(m, args.node, 'node');
		});
		return { atom: junctionAtom(args.settlement, args.node) };
	},

	/**
	 * `platformer.junctionLabel { settlement, node, northYaw? }` → `{ label }` — core's
	 * `junctionLabel`: the player-facing name of a street junction, which a host shows as it
	 * is. `settlement` is a settlement's `name` and `streetNetwork`; `northYaw` absent is
	 * core's default north, null a refused north (no side).
	 */
	'platformer.junctionLabel': (args) => {
		const m = 'platformer.junctionLabel';
		coded('invalid-input', () => {
			declared(m, args.settlement, 'settlement', PLATFORMER_LABEL_SETTLEMENT);
			needString(m, args.node, 'node');
			if (hasOwn(args, 'northYaw') && args.northYaw !== null) needNumber(m, args.northYaw, 'northYaw');
		});
		return { label: hasOwn(args, 'northYaw') ? junctionLabel(args.settlement, args.node, args.northYaw) : junctionLabel(args.settlement, args.node) };
	},

	/** `platformer.courseGraph { world }` → `{ places, links }` — core's `courseGraph`: every settlement's junctions and built lots, and the walk and jump links between them. */
	'platformer.courseGraph': (args) => {
		const world = coded('invalid-input', () => genreWorldArg('platformer.courseGraph', args.world, 'world'));
		return plain(courseGraph(world));
	},

	/**
	 * `platformer.route { links, from, to, modes?, tuning? }` → `{ route }` — core's
	 * `courseRoute`: the cheapest route a runner with these modes has (null: none). `modes`
	 * and `tuning` absent or null are core's defaults (`walk` and `jump`; core's traversal
	 * tuning).
	 */
	'platformer.route': (args) => {
		const m = 'platformer.route';
		coded('invalid-input', () => {
			needArray(m, args.links, 'links').forEach((l, i) => declared(m, l, `links[${i}]`, TRAVERSAL_LINK));
			needString(m, args.from, 'from');
			needString(m, args.to, 'to');
			optionalArg(args.modes, (v) => stringList(m, v, 'modes'));
			optionalArg(args.tuning, (v) => declared(m, v, 'tuning', TRAVERSAL_TUNING));
		});
		return { route: plain(courseRoute(args.links, args.from, args.to, orUndefined(args.modes), orUndefined(args.tuning))) };
	},

	/** `platformer.generate { world, levelCount?, runnerModes? }` → `{ course }` — core's `generateCourse` (the world's own `platformer` section unread). */
	'platformer.generate': (args) => {
		const m = 'platformer.generate';
		const [world, options] = coded('invalid-input', () => [genreWorldArg(m, args.world, 'world'), platformerOptionsArg(m, args, ['levelCount', 'runnerModes'])]);
		return { course: plain(generateCourse(world, options)) };
	},

	/** `platformer.fromIR { platformer, traversal?, world }` → `{ course }` — core's `courseFromIR`: authored levels over the traversal section's links (absent or null: the world's own streets). */
	'platformer.fromIR': (args) => {
		const m = 'platformer.fromIR';
		coded('invalid-input', () => {
			declared(m, args.platformer, 'platformer', PLATFORMER_IR);
			optionalArg(args.traversal, (v) => declared(m, v, 'traversal', TRAVERSAL_IR));
			genreWorldArg(m, args.world, 'world');
		});
		return { course: plain(courseFromIR(args.platformer, args.traversal, args.world)) };
	},

	/**
	 * `platformer.forWorld { world, platformer?, traversal?, levelCount? }` → `{ course }` —
	 * core's `courseForWorld`: the authored levels when the world's `platformer` section has
	 * them, else a course generated from the world. `platformer` and `traversal` (a section,
	 * or null for none) stand over the world's own when given; `levelCount` is the pack
	 * tunable (absent: core's default; an authored level count wins).
	 */
	'platformer.forWorld': (args) => {
		const m = 'platformer.forWorld';
		const [world, options] = coded('invalid-input', () => [platformerWorldArg(m, args), platformerOptionsArg(m, args, ['levelCount'])]);
		return { course: plain(courseForWorld(world, options)) };
	},

	/** `platformer.levelFacts { course }` → `{ facts }` — core's `courseLevelFacts` (the course's levels as the pack's authored facts). */
	'platformer.levelFacts': (args) => {
		coded('invalid-input', () => declared('platformer.levelFacts', args.course, 'course', PLATFORMER_COURSE));
		return { facts: courseLevelFacts(args.course) };
	},

	/** `platformer.stars { par, cost }` → `{ stars }` — core's `starsFor` (3 within par, 2 within half as much again, else 1). */
	'platformer.stars': (args) => {
		const m = 'platformer.stars';
		coded('invalid-input', () => {
			needNumber(m, args.par, 'par');
			needNumber(m, args.cost, 'cost');
		});
		return { stars: starsFor(args.par, args.cost) };
	},

	/**
	 * `platformer.director.create { course, probe?, locomotion?, kb? }` → `{ session,
	 * published }` — core's `PlatformerDirector` over a KB of its own, built as core's runner
	 * builds it: `GamePrologEngine` with genre `platformer` (module activation consults the
	 * platformer and traversal packs) on a native KB, then `kb` (a program, or a list of
	 * clauses; refused: `[invalid-input]`), then the director, whose `publish()` writes the
	 * link graph and the levels (`published`). Movement is core's `TraversalPlanner` over the
	 * course's links, inside the director. Its two hosts are callbacks core calls
	 * mid-decision, which cannot cross this ABI, so the host states its answers as data, as
	 * `traversal.session.create` does:
	 *  - `probe { <link id>: passable }`: the geometry answer for a geometric link; a link not
	 *    listed is unanswered, so passable (core's rule). Absent: no probe, every jump makeable.
	 *  - `locomotion { stuck? }`: every movement core orders is recorded (a step's `orders`)
	 *    and arrives, except one to a destination in `stuck`, which leaves the runner where
	 *    `stuck` says. Absent: no locomotion host (every order arrives, none recorded).
	 * `platformer.director.host` restates either. The KB lives as long as the session:
	 * `session.dispose` destroys it.
	 */
	'platformer.director.create': async (args) => {
		const m = 'platformer.director.create';
		const input = coded('invalid-input', () => ({
			course: declared(m, args.course, 'course', PLATFORMER_COURSE),
			probe: optionalArg(args.probe, (v) => probeTableArg(m, v, 'probe')),
			locomotion: optionalArg(args.locomotion, (v) => {
				needObject(m, v, 'locomotion');
				return optionalArg(v.stuck, (st) => stuckTableArg(m, st, 'locomotion.stuck')) ?? {};
			}),
			kb: optionalArg(args.kb, (v) => (Array.isArray(v) ? stringList(m, v, 'kb').join('\n') : needString(m, v, 'kb'))),
		}));
		// What the hosts were asked during one step, and the answers they give (shared with the session).
		const hosts = { probe: input.probe ?? null, stuck: input.locomotion ?? null, probed: [], orders: [] };
		const probe =
			hosts.probe === null
				? undefined
				: {
						query: (q) => {
							hosts.probed.push(q.link);
							return hasOwn(hosts.probe, q.link) ? { passable: hosts.probe[q.link] } : null;
						},
					};
		const locomotion =
			hosts.stuck === null
				? undefined
				: {
						travel: (order) => {
							hosts.orders.push(plain(order));
							return hasOwn(hosts.stuck, order.to) ? { arrived: false, location: hosts.stuck[order.to], reason: 'stuck' } : { arrived: true };
						},
					};
		const engine = await createPrologEngine();
		try {
			// core's runner: genreEngine('platformer') = GamePrologEngine.create({ genre: 'platformer' }).
			await GamePrologEngine.create({ genre: 'platformer', engine });
			if (input.kb !== undefined) {
				const consulted = await engine.consult(input.kb);
				if (!consulted.success) {
					const err = refuse(m, `the KB refused \`kb\`: ${consulted.error}`);
					err.code = 'invalid-input';
					throw err;
				}
			}
			const director = new PlatformerDirector({ course: input.course, engine, ...(probe ? { probe } : {}), ...(locomotion ? { locomotion } : {}) });
			const published = await director.publish();
			return { session: openSession('platformer.director', { director, hosts, onDispose: () => engine.destroy() }), published };
		} catch (err) {
			engine.destroy();
			throw err;
		}
	},

	/** `platformer.director.host { session, probe?, stuck? }` → `{}`: replace the probe's answers or the `stuck` table (only for a director created with that host). */
	'platformer.director.host': (args) => {
		const m = 'platformer.director.host';
		const s = session(m, args, 'platformer.director');
		const [probe, stuck] = coded('invalid-input', () => {
			const p = optionalArg(args.probe, (v) => probeTableArg(m, v, 'probe'));
			const k = optionalArg(args.stuck, (v) => stuckTableArg(m, v, 'stuck'));
			if (p !== undefined && s.hosts.probe === null) throw refuse(m, '`probe`: the director was created with no probe');
			if (k !== undefined && s.hosts.stuck === null) throw refuse(m, '`stuck`: the director was created with no locomotion host');
			return [p, k];
		});
		if (probe !== undefined) s.hosts.probe = probe;
		if (stuck !== undefined) s.hosts.stuck = stuck;
		return {};
	},

	/** `platformer.director.isUnlocked { session, runner, level }` → `{ unlocked }` — core's `isUnlocked` (`platformer_unlocked/2`). */
	'platformer.director.isUnlocked': async (args) => {
		const m = 'platformer.director.isUnlocked';
		const s = session(m, args, 'platformer.director');
		platformerRunnerArgs(m, args, 'level');
		return { unlocked: await s.director.isUnlocked(args.runner, args.level) };
	},

	/** `platformer.director.enter { session, runner, level }` → core's `enter` outcome (`{ ok, refusal?, reason, applied }`; `unknown_level` and `locked` are values). */
	'platformer.director.enter': async (args) => {
		const m = 'platformer.director.enter';
		const s = session(m, args, 'platformer.director');
		platformerRunnerArgs(m, args, 'level');
		return plain(await s.director.enter(args.runner, args.level));
	},

	/**
	 * `platformer.director.step { session, runner, to }` → `{ outcome, probed, orders }` —
	 * core's `step`: `outcome` is its `StepOutcome` (the movement as traversal reported it,
	 * where the runner is, the checkpoint touched, the run's cost and, when the step finished
	 * the level, the clear and its stars; `not_running` and `movement` are values); `probed`
	 * the geometric link ids the probe was asked, in order, and `orders` the movements core
	 * ordered the locomotion host (each empty without that host).
	 */
	'platformer.director.step': async (args) => {
		const m = 'platformer.director.step';
		const s = session(m, args, 'platformer.director');
		platformerRunnerArgs(m, args, 'to');
		s.hosts.probed.length = 0;
		s.hosts.orders.length = 0;
		const outcome = plain(await s.director.step(args.runner, args.to));
		return { outcome, probed: [...s.hosts.probed], orders: [...s.hosts.orders] };
	},

	/** `platformer.director.respawn { session, runner }` → core's `respawn` outcome (with `location`: the furthest checkpoint this run touched, or the level's start). */
	'platformer.director.respawn': async (args) => {
		const m = 'platformer.director.respawn';
		const s = session(m, args, 'platformer.director');
		platformerRunnerArgs(m, args);
		return plain(await s.director.respawn(args.runner));
	},

	/** `platformer.director.hint { session, runner }` → `{ route }` — core's `hint`: the cheapest way from where the runner stands to the current goal (null: none). */
	'platformer.director.hint': (args) => {
		const m = 'platformer.director.hint';
		const s = session(m, args, 'platformer.director');
		platformerRunnerArgs(m, args);
		return { route: plain(s.director.hint(args.runner)) };
	},

	/** `platformer.director.progress { session, runner }` → `{ progress }` — core's `progress` (a quest tracker's counts). */
	'platformer.director.progress': async (args) => {
		const m = 'platformer.director.progress';
		const s = session(m, args, 'platformer.director');
		platformerRunnerArgs(m, args);
		return { progress: plain(await s.director.progress(args.runner)) };
	},

	/** `platformer.director.locationOf { session, runner }` → `{ location }` — where core's traversal last put the runner (`director.traversal.locationOf`; null: never put on a level). */
	'platformer.director.locationOf': (args) => {
		const m = 'platformer.director.locationOf';
		const s = session(m, args, 'platformer.director');
		platformerRunnerArgs(m, args);
		return { location: plain(s.director.traversal.locationOf(args.runner)) };
	},

	/** `platformer.director.serialize { session }` → `{ state }` — core's `serialize` (the save block's value). */
	'platformer.director.serialize': (args) => {
		const s = session('platformer.director.serialize', args, 'platformer.director');
		return { state: plain(s.director.serialize()) };
	},

	/** `platformer.director.restore { session, state }` → core's `restore` outcome (a director that has runners refuses: `schema`). */
	'platformer.director.restore': async (args) => {
		const m = 'platformer.director.restore';
		const s = session(m, args, 'platformer.director');
		coded('invalid-input', () => declared(m, args.state, 'state', PLATFORMER_DIRECTOR_STATE));
		return plain(await s.director.restore(args.state));
	},

	/** `platformer.save.read { block? }` → core's `readPlatformerBlock` (`{ ok: true, value }`, null for no block; `{ ok: false, keys }`). */
	'platformer.save.read': (args) => plain(readPlatformerBlock(args.block)),

	/** `platformer.save.block { state? }` → `{ block }` — core's `platformerSaveBlock` (absent or null state: null). */
	'platformer.save.block': (args) => {
		coded('invalid-input', () => optionalArg(args.state, (v) => declared('platformer.save.block', v, 'state', PLATFORMER_DIRECTOR_STATE)));
		return { block: plain(platformerSaveBlock(orUndefined(args.state))) };
	},

	/** `platformer.save.blockOf { block }` → `{ block }` — core's `platformerBlockOf` (only its member, each row with only its keys, rows by runner, clears by level). */
	'platformer.save.blockOf': (args) => {
		coded('invalid-input', () => declared('platformer.save.blockOf', args.block, 'block', PLATFORMER_DIRECTOR_STATE));
		return { block: plain(platformerBlockOf(args.block)) };
	},

	/**
	 * `strategy.contract {}` → core's strategy constants: the pack's area and its authored,
	 * runtime and written predicates, the world predicates a campaign reads, core's default
	 * tables (resources, trade outputs, the unknown trade's output, the claim cost, the upkeep,
	 * workers per holding, the starting stock, the player's faction), the pack tuning, and the
	 * save block's key and members.
	 */
	'strategy.contract': () => ({
		area: STRATEGY_AREA,
		authoredPredicates: [...STRATEGY_AUTHORED_PREDICATES],
		runtimePredicates: [...STRATEGY_RUNTIME_PREDICATES],
		writtenPredicates: [...STRATEGY_WRITTEN_PREDICATES],
		worldPredicates: [...STRATEGY_WORLD_PREDICATES],
		defaultResources: [...DEFAULT_STRATEGY_RESOURCES],
		defaultTradeOutputs: plain(DEFAULT_TRADE_OUTPUTS),
		unknownTradeOutput: plain(UNKNOWN_TRADE_OUTPUT),
		defaultClaimCost: plain(DEFAULT_CLAIM_COST),
		defaultWorkerUpkeep: plain(DEFAULT_WORKER_UPKEEP),
		defaultWorkersPerHolding: DEFAULT_WORKERS_PER_HOLDING,
		defaultStartingStock: plain(DEFAULT_STARTING_STOCK),
		defaultPlayerFaction: DEFAULT_PLAYER_FACTION,
		tuning: plain(STRATEGY_TUNING),
		extensionKey: STRATEGY_EXTENSION_KEY,
		blockMembers: [...STRATEGY_BLOCK_MEMBERS],
	}),

	/** `strategy.adjacency { world }` → `{ adjacency }` — core's `settlementAdjacency`: neighbouring settlements (each one's nearest, and any within three radii), unordered pairs in canonical order. */
	'strategy.adjacency': (args) => {
		const world = coded('invalid-input', () => genreWorldArg('strategy.adjacency', args.world, 'world'));
		return { adjacency: plain(settlementAdjacency(world)) };
	},

	/**
	 * `strategy.forWorld { world, strategy?, tuning? }` → `{ campaign }` — core's
	 * `campaignForWorld`: the world as a board (its businesses the holdings, their keepers the
	 * factions, its settlements the territory). `strategy` (a `StrategyIR`, or null for none)
	 * stands over the world's own section when given; `tuning` is the pack's tunables (absent
	 * or null: core's defaults; an authored row wins, table for table).
	 */
	'strategy.forWorld': (args) => {
		const m = 'strategy.forWorld';
		const world = coded('invalid-input', () => {
			const w = strategyWorldArg(m, args);
			optionalArg(args.tuning, (v) => declared(m, v, 'tuning', STRATEGY_TUNING_ARG));
			return w;
		});
		return { campaign: plain(campaignForWorld(world, orUndefined(args.tuning))) };
	},

	/** `strategy.facts { campaign }` → `{ facts }` — core's `campaignFacts` (the campaign as the pack's authored facts). */
	'strategy.facts': (args) => {
		coded('invalid-input', () => declared('strategy.facts', args.campaign, 'campaign', STRATEGY_CAMPAIGN));
		return { facts: campaignFacts(args.campaign) };
	},

	/** `strategy.worldFacts { world }` → `{ facts }` — core's `campaignWorldFacts` (the world facts a campaign is decided over, for a KB that did not consult the world). */
	'strategy.worldFacts': (args) => {
		const world = coded('invalid-input', () => genreWorldArg('strategy.worldFacts', args.world, 'world'));
		return { facts: campaignWorldFacts(world) };
	},

	/** `strategy.books { campaign, board }` → `{ books }` — core's `turnBooks` (faction → resource → the turn's net: yields per hand, less each worker's keep; `strategy_net/3` in TypeScript). */
	'strategy.books': (args) => {
		const m = 'strategy.books';
		coded('invalid-input', () => {
			declared(m, args.campaign, 'campaign', STRATEGY_CAMPAIGN);
			declared(m, args.board, 'board', STRATEGY_BOARD);
		});
		return { books: plain(turnBooks(args.campaign, args.board)) };
	},

	/** `strategy.claimCost { campaign, business }` → `{ cost }` — core's `claimCost` (the trade's own price, else the default; `{}` for a business off the board). */
	'strategy.claimCost': (args) => {
		const m = 'strategy.claimCost';
		coded('invalid-input', () => {
			declared(m, args.campaign, 'campaign', STRATEGY_CAMPAIGN);
			needString(m, args.business, 'business');
		});
		return { cost: plain(claimCost(args.campaign, args.business)) };
	},

	/** `strategy.controlled { campaign, board, faction }` → `{ settlements }` — core's `controlledSettlements` (where the faction holds a strict majority of the trading businesses; `strategy_controls/2`). */
	'strategy.controlled': (args) => {
		const m = 'strategy.controlled';
		coded('invalid-input', () => {
			declared(m, args.campaign, 'campaign', STRATEGY_CAMPAIGN);
			declared(m, args.board, 'board', STRATEGY_BOARD);
			needString(m, args.faction, 'faction');
		});
		return { settlements: controlledSettlements(args.campaign, args.board, args.faction) };
	},

	/**
	 * `strategy.director.create { campaign, worldFacts?, kb? }` → `{ session }` — core's
	 * `StrategyDirector` over a KB of its own, built as core's runner builds it:
	 * `GamePrologEngine` with genre `strategy` (module activation consults the strategy pack
	 * and declares its runtime predicates) on a native KB, then `kb` (a program, or a list of
	 * clauses: the game's own facts and rules, which every verdict reads; refused:
	 * `[invalid-input]`), then the director. Nothing is published until `start` or `restore`,
	 * which publish `worldFacts` (`strategy.worldFacts`) and the campaign. Core's
	 * `IAgentActionHost` is only TOLD (`perform` returns nothing), so no host crosses this
	 * ABI: `endTurn`'s report carries every order. The KB lives as long as the session:
	 * `session.dispose` destroys it.
	 */
	'strategy.director.create': async (args) => {
		const m = 'strategy.director.create';
		const input = coded('invalid-input', () => ({
			campaign: declared(m, args.campaign, 'campaign', STRATEGY_CAMPAIGN),
			worldFacts: optionalArg(args.worldFacts, (v) => stringList(m, v, 'worldFacts')),
			kb: optionalArg(args.kb, (v) => (Array.isArray(v) ? stringList(m, v, 'kb').join('\n') : needString(m, v, 'kb'))),
		}));
		const engine = await createPrologEngine();
		try {
			// core's runner: genreEngine('strategy') = GamePrologEngine.create({ genre: 'strategy' }).
			await GamePrologEngine.create({ genre: 'strategy', engine });
			if (input.kb !== undefined) {
				const consulted = await engine.consult(input.kb);
				if (!consulted.success) {
					const err = refuse(m, `the KB refused \`kb\`: ${consulted.error}`);
					err.code = 'invalid-input';
					throw err;
				}
			}
			const director = new StrategyDirector({ campaign: input.campaign, engine, ...(input.worldFacts ? { worldFacts: input.worldFacts } : {}) });
			return { session: openSession('strategy.director', { director, onDispose: () => engine.destroy() }) };
		} catch (err) {
			engine.destroy();
			throw err;
		}
	},

	/** `strategy.director.start { session }` → core's `start` outcome (`{ ok, refusal?, reason, applied }`): the campaign published, every keeper on their holding, the player's purse, turn 0; a second start refuses (`schema`). */
	'strategy.director.start': async (args) => {
		const s = session('strategy.director.start', args, 'strategy.director');
		return plain(await s.director.start());
	},

	/** `strategy.director.restore { session, state }` → core's `restore` outcome (the campaign published, then the state; a started director refuses: `schema`). */
	'strategy.director.restore': async (args) => {
		const m = 'strategy.director.restore';
		const s = session(m, args, 'strategy.director');
		coded('invalid-input', () => declared(m, args.state, 'state', STRATEGY_DIRECTOR_STATE));
		return plain(await s.director.restore(args.state));
	},

	/** `strategy.director.claim { session, faction, business }` → core's `claim` outcome (`unknown_faction`, `unknown_business` and `cannot_claim` are values). */
	'strategy.director.claim': async (args) => {
		const m = 'strategy.director.claim';
		const s = session(m, args, 'strategy.director');
		strategyIdArgs(m, args, ['faction', 'business']);
		return plain(await s.director.claim(args.faction, args.business));
	},

	/** `strategy.director.assign { session, faction, worker, business }` → core's `assign` outcome (`cannot_assign` is a value). */
	'strategy.director.assign': async (args) => {
		const m = 'strategy.director.assign';
		const s = session(m, args, 'strategy.director');
		strategyIdArgs(m, args, ['faction', 'worker', 'business']);
		return plain(await s.director.assign(args.faction, args.worker, args.business));
	},

	/** `strategy.director.release { session, faction, worker }` → core's `release` outcome (`not_assigned` is a value). */
	'strategy.director.release': async (args) => {
		const m = 'strategy.director.release';
		const s = session(m, args, 'strategy.director');
		strategyIdArgs(m, args, ['faction', 'worker']);
		return plain(await s.director.release(args.faction, args.worker));
	},

	/**
	 * `strategy.director.endTurn { session }` → core's `TurnReport` (`{ ok, refusal?, reason,
	 * applied, turn, net, released, orders }`): hands a faction cannot feed sent home
	 * (canonically last first), each faction's `strategy_net/3` added (floored at zero), the
	 * turn advanced, and every remaining worker's `work` order, which the host performs.
	 */
	'strategy.director.endTurn': async (args) => {
		const s = session('strategy.director.endTurn', args, 'strategy.director');
		return plain(await s.director.endTurn());
	},

	/** `strategy.director.holderOf { session, business }` → `{ holder }` — core's `holderOf` (null: nobody holds it). */
	'strategy.director.holderOf': (args) => {
		const m = 'strategy.director.holderOf';
		const s = session(m, args, 'strategy.director');
		strategyIdArgs(m, args, ['business']);
		return { holder: plain(s.director.holderOf(args.business)) };
	},

	/** `strategy.director.stockpile { session, faction }` → `{ stockpile }` — core's `stockpile` (every resource of the campaign, zero included). */
	'strategy.director.stockpile': (args) => {
		const m = 'strategy.director.stockpile';
		const s = session(m, args, 'strategy.director');
		strategyIdArgs(m, args, ['faction']);
		return { stockpile: plain(s.director.stockpile(args.faction)) };
	},

	/** `strategy.director.controls { session, faction }` → `{ settlements }` — core's `controls` (`strategy_controls/2`, canonical). */
	'strategy.director.controls': async (args) => {
		const m = 'strategy.director.controls';
		const s = session(m, args, 'strategy.director');
		strategyIdArgs(m, args, ['faction']);
		return { settlements: await s.director.controls(args.faction) };
	},

	/** `strategy.director.victory { session, faction }` → `{ victory }` — core's `victory` (`strategy_victory/1`). */
	'strategy.director.victory': async (args) => {
		const m = 'strategy.director.victory';
		const s = session(m, args, 'strategy.director');
		strategyIdArgs(m, args, ['faction']);
		return { victory: await s.director.victory(args.faction) };
	},

	/** `strategy.director.progress { session, faction }` → `{ progress }` — core's `progress` (a quest tracker's counts). */
	'strategy.director.progress': async (args) => {
		const m = 'strategy.director.progress';
		const s = session(m, args, 'strategy.director');
		strategyIdArgs(m, args, ['faction']);
		return { progress: plain(await s.director.progress(args.faction)) };
	},

	/** `strategy.director.turn { session }` → `{ turn }` — core's `getTurn`. */
	'strategy.director.turn': (args) => {
		const s = session('strategy.director.turn', args, 'strategy.director');
		return { turn: s.director.getTurn() };
	},

	/** `strategy.director.serialize { session }` → `{ state }` — core's `serialize` (the save block's value). */
	'strategy.director.serialize': (args) => {
		const s = session('strategy.director.serialize', args, 'strategy.director');
		return { state: plain(s.director.serialize()) };
	},

	/** `strategy.save.read { block? }` → core's `readStrategyBlock` (`{ ok: true, value }`, null for no block; `{ ok: false, keys }`). */
	'strategy.save.read': (args) => plain(readStrategyBlock(args.block)),

	/** `strategy.save.block { state? }` → `{ block }` — core's `strategySaveBlock` (absent or null state: null). */
	'strategy.save.block': (args) => {
		coded('invalid-input', () => optionalArg(args.state, (v) => declared('strategy.save.block', v, 'state', STRATEGY_DIRECTOR_STATE)));
		return { block: plain(strategySaveBlock(orUndefined(args.state))) };
	},

	/** `strategy.save.blockOf { block }` → `{ block }` — core's `strategyBlockOf` (only its members; holders by business, stock by faction then resource, workers by worker). */
	'strategy.save.blockOf': (args) => {
		coded('invalid-input', () => declared('strategy.save.blockOf', args.block, 'block', STRATEGY_DIRECTOR_STATE));
		return { block: plain(strategyBlockOf(args.block)) };
	},

	// ── the archetype key grammar (PL.native-archetype-key-rows; U128, U134(4)) ──
	// Stateless. Core declares every argument a `string`, so anything else is
	// [invalid-input] (core's own non-string guard is never reached through a row); a
	// malformed string is a VALUE: null, false, -1.

	/** `archetypes.parseArchetypeKey { key }` → `{ parsed }` — core's `parseArchetypeKey`: `{ raw, segments, isWildcard, root }` (a trailing `.*` stripped and marked), or null for a string that is not a well-formed key or pattern (empty, a leading, trailing or doubled dot, a bare `*`, a segment outside `[a-z][a-z0-9]*([-_][a-z0-9]+)*`). The root is not checked against the five taxonomy roots. */
	'archetypes.parseArchetypeKey': (args) => {
		coded('invalid-input', () => needString('archetypes.parseArchetypeKey', args.key, 'key'));
		return { parsed: plain(parseArchetypeKey(args.key)) };
	},

	/** `archetypes.matchArchetypeKey { pattern, key }` → `{ matches }` — core's `matchArchetypeKey`: a `.*` pattern matches its base and every descendant, a plain pattern itself and every strict descendant, segment by segment (never a string prefix); false when either is malformed or the key is a pattern. */
	'archetypes.matchArchetypeKey': (args) => {
		coded('invalid-input', () => {
			needString('archetypes.matchArchetypeKey', args.pattern, 'pattern');
			needString('archetypes.matchArchetypeKey', args.key, 'key');
		});
		return { matches: matchArchetypeKey(args.pattern, args.key) };
	},

	/** `archetypes.archetypeSpecificity { pattern, key }` → `{ specificity }` — core's `archetypeSpecificity`: -1 when the pattern does not match the key, else 2N for an exact match on N segments and 2N-1 for a wildcard or ancestor match (so the least a match scores is 1, a one-segment wildcard). */
	'archetypes.archetypeSpecificity': (args) => {
		coded('invalid-input', () => {
			needString('archetypes.archetypeSpecificity', args.pattern, 'pattern');
			needString('archetypes.archetypeSpecificity', args.key, 'key');
		});
		return { specificity: archetypeSpecificity(args.pattern, args.key) };
	},

	// ── the genre pieces (PL.native-genre-rows slice 4; U103) ──

	/**
	 * `genrePieces.contract {}` → core's genre piece tables: the piece modules
	 * (`GENRE_PIECE_MODULES`), every kind (`GENRE_PIECE_KINDS`: module, kind, archetype,
	 * variants, source), the definition each module's pieces come from
	 * (`GENRE_PIECE_DEFINITIONS`), the placement rules (`GENRE_PIECE_PLACEMENT`), the anchor
	 * tables, the settle step and directions, and the grounded modules and their margin.
	 */
	'genrePieces.contract': () => ({
		modules: [...GENRE_PIECE_MODULES],
		kinds: plain(GENRE_PIECE_KINDS),
		definitions: plain(GENRE_PIECE_DEFINITIONS),
		placement: plain(GENRE_PIECE_PLACEMENT),
		anchorTables: [...GENRE_BUILD_ANCHOR_TABLES],
		settleStepM: GENRE_BUILD_SETTLE_STEP_M,
		settleDirections: plain(GENRE_BUILD_SETTLE_DIRECTIONS),
		groundModules: [...GENRE_GROUND_MODULES],
		groundMarginM: GENRE_BUILD_GROUND_MARGIN_M,
	}),

	/** `genrePieces.kind { kind?, module? }` → `{ kind }` — core's `genrePieceKind` (the kind called `kind`, in `module` when the row names one, null included; null: none). Both are core's `unknown`. */
	'genrePieces.kind': (args) => ({ kind: plain(hasOwn(args, 'module') ? genrePieceKind(args.kind, args.module) : genrePieceKind(args.kind)) }),

	/** `genrePieces.isVariant { spec, variant? }` → `{ allowed }` — core's `isGenrePieceVariant` (`spec` a `GenrePieceKind`; no variant, null or `''` is always allowed). */
	'genrePieces.isVariant': (args) => {
		coded('invalid-input', () => declared('genrePieces.isVariant', args.spec, 'spec', GENRE_PIECE_KIND));
		return { allowed: isGenrePieceVariant(args.spec, args.variant) };
	},

	/** `genrePieces.archetype { module?, kind?, variant? }` → `{ archetype }` — core's `genrePieceArchetype` (`''` for an unknown module or kind, a kind of another module, or a variant the kind does not allow). */
	'genrePieces.archetype': (args) => ({ archetype: genrePieceArchetype(args.module, args.kind, args.variant) }),

	/** `genrePieces.artSlots { module }` → `{ artSlots }` — core's `genrePieceArtSlots` (one `<root>.<module>.*` per root its kinds use, sorted). */
	'genrePieces.artSlots': (args) => {
		coded('invalid-input', () => GENRE_PIECE_MODULE('genrePieces.artSlots', args.module, 'module'));
		return { artSlots: genrePieceArtSlots(args.module) };
	},

	/** `genrePieces.deriveArchetype { piece }` → `{ archetype }` — core's `deriveGenrePieceArchetype` (the binding walk's: a stamped key kept, else the derived one, `''` when none). */
	'genrePieces.deriveArchetype': (args) => {
		coded('invalid-input', () => declared('genrePieces.deriveArchetype', args.piece, 'piece', GENRE_WALK_PIECE));
		return { archetype: deriveGenrePieceArchetype(args.piece) };
	},

	/** `genrePieces.modules { genre? }` → `{ modules }` — core's `genrePieceModulesFor` (the piece modules the genre's bundle activates, in core's order; null for a genre the registry does not know). */
	'genrePieces.modules': (args) => ({ modules: genrePieceModulesFor(args.genre) }),

	/** `genrePieces.kinds { genre? }` → core's `genrePieceKindsFor` answer (`{ genre, modules, kinds, artSlots }`, or `{ refused }`). */
	'genrePieces.kinds': (args) => plain(genrePieceKindsFor(args.genre)),

	/** `genrePieces.key { genre?, kind?, variant? }` → core's `genrePieceKeyFor` answer (`{ module, archetype }`, or `{ refused }`: unknown-genre, unknown-kind, kind-not-placed, invalid-variant, in that order). */
	'genrePieces.key': (args) => plain(genrePieceKeyFor(args.genre, args.kind, args.variant)),

	/** `genrePieces.idSegment { ref }` → `{ segment }` — core's `genrePieceIdSegment` (`%` → `%25`, `.` → `%2E`). */
	'genrePieces.idSegment': (args) => {
		coded('invalid-input', () => needString('genrePieces.idSegment', args.ref, 'ref'));
		return { segment: genrePieceIdSegment(args.ref) };
	},

	/** `genrePieces.id { module, kind, refs }` → `{ id }` — core's `genrePieceId` (`<module>.<kind>.<ref…>`, each ref escaped). */
	'genrePieces.id': (args) => {
		const m = 'genrePieces.id';
		coded('invalid-input', () => {
			GENRE_PIECE_MODULE(m, args.module, 'module');
			needString(m, args.kind, 'kind');
			stringList(m, args.refs, 'refs');
		});
		return { id: genrePieceId(args.module, args.kind, args.refs) };
	},

	/** `genrePieces.course { course }` → `{ pieces }` — core's `coursePieces` (platforms, ledges, gaps, checkpoints and goals, in kind-table order). */
	'genrePieces.course': (args) => {
		coded('invalid-input', () => declared('genrePieces.course', args.course, 'course', GENRE_PIECE_COURSE));
		return { pieces: plain(coursePieces(args.course)) };
	},

	/** `genrePieces.puzzle { puzzle }` → `{ pieces }` — core's `puzzlePieces` (locks, the keys some lock needs, clues). */
	'genrePieces.puzzle': (args) => {
		coded('invalid-input', () => declared('genrePieces.puzzle', args.puzzle, 'puzzle', GENRE_PIECE_PUZZLE));
		return { pieces: plain(puzzlePieces(args.puzzle)) };
	},

	/** `genrePieces.campaign { campaign }` → `{ pieces }` — core's `campaignPieces` (holdings by trade, settlements, a worker per settlement and resident). */
	'genrePieces.campaign': (args) => {
		coded('invalid-input', () => declared('genrePieces.campaign', args.campaign, 'campaign', GENRE_PIECE_CAMPAIGN));
		return { pieces: plain(campaignPieces(args.campaign)) };
	},

	/**
	 * `genrePieces.for { genre?, course?, puzzle?, campaign? }` → core's `genrePiecesFor`
	 * answer (`{ pieces }`, or `{ refused, module? }`: an unknown genre first, then by module
	 * a definition the genre does not place or one it needs and was not given). A definition
	 * is given when its key is present.
	 */
	'genrePieces.for': (args) => {
		const definitions = coded('invalid-input', () => genrePieceDefinitionsArg('genrePieces.for', args));
		return plain(genrePiecesFor(args.genre, definitions));
	},

	/**
	 * `genrePieces.collect { genrePieces? }` → `{ entities }` — core's
	 * `collectPlaceableEntities` over a world holding only `entities.genrePieces` (the binding
	 * walk's genre piece leg: each piece an entity of kind `genrePiece`, its archetype derived
	 * or stamped, `''` when none). Absent: no list.
	 */
	'genrePieces.collect': (args) => {
		const m = 'genrePieces.collect';
		coded('invalid-input', () => {
			if (hasOwn(args, 'genrePieces')) tList(tObj(GENRE_WALK_PIECE))(m, args.genrePieces, 'genrePieces');
		});
		return { entities: plain(collectPlaceableEntities({ entities: hasOwn(args, 'genrePieces') ? { genrePieces: args.genrePieces } : {} })) };
	},

	/**
	 * `genrePieces.stamp { genrePieces? }` → `{ entityLists, genrePieces }` — core's
	 * `stampWorldArchetypes` over a world holding only `entities.genrePieces` (the exporter's
	 * genre piece leg: every piece with a legal key stamped, a stamped one kept, an unbound one
	 * left alone): the entity lists it returns with a value, and the stamped list (null when
	 * the world has none, which it does not gain).
	 */
	'genrePieces.stamp': (args) => {
		const m = 'genrePieces.stamp';
		coded('invalid-input', () => {
			if (hasOwn(args, 'genrePieces')) tList(tObj(GENRE_WALK_PIECE))(m, args.genrePieces, 'genrePieces');
		});
		const entities = stampWorldArchetypes({ entities: hasOwn(args, 'genrePieces') ? { genrePieces: args.genrePieces } : {} }).entities ?? {};
		const entityLists = Object.keys(entities).filter((k) => entities[k] !== undefined);
		return { entityLists, genrePieces: plain(entities.genrePieces ?? null) };
	},

	/**
	 * `genrePieces.anchors { world?, course?, puzzle?, campaign? }` → `{ anchors }` — core's
	 * `genreBuildAnchors(world, definitions)`: the eight tables (places, links, containers,
	 * locks, clues, businesses, settlements, people), atom → value, null for an atom two
	 * entries give different values; keys in code-unit order. `world` absent or null: none.
	 */
	'genrePieces.anchors': (args) => {
		const m = 'genrePieces.anchors';
		const input = coded('invalid-input', () => ({ world: genreBuildWorldArg(m, args), definitions: genrePieceDefinitionsArg(m, args) }));
		return { anchors: plain(genreBuildAnchors(input.world, input.definitions)) };
	},

	/**
	 * `genrePieces.place { genre?, pieces?, anchors? }` → core's `placeGenrePieces` answer
	 * (`{ genre, pieces, unplaced }`, or `{ refused: 'unknown-genre' }`). `pieces` is core's
	 * `unknown[] | null` (each item checked by core: `invalid-piece`); `anchors` is core's
	 * `GenreBuildAnchors`, absent or null read as no tables (core's corpus pins an absent
	 * `anchors` as every anchored piece missing its anchor), and any one table absent read
	 * as empty, as core reads it.
	 */
	'genrePieces.place': (args) => {
		const m = 'genrePieces.place';
		coded('invalid-input', () => {
			optionalArg(args.pieces, (v) => needArray(m, v, 'pieces'));
			optionalArg(args.anchors, (v) => declared(m, v, 'anchors', GENRE_BUILD_ANCHORS));
		});
		return plain(placeGenrePieces(args.genre, args.pieces, orUndefined(args.anchors)));
	},

	/**
	 * `genrePieces.plan { genre?, world?, course?, puzzle?, campaign? }` → core's
	 * `genreBuildPlan` answer (`{ genre, pieces, unplaced }`, or `genrePiecesFor`'s refusal):
	 * the definitions' pieces and the world's own `entities.genrePieces`, placed together.
	 */
	'genrePieces.plan': (args) => {
		const m = 'genrePieces.plan';
		const input = coded('invalid-input', () => ({ world: genreBuildWorldArg(m, args), definitions: genrePieceDefinitionsArg(m, args) }));
		return plain(genreBuildPlan(args.genre, input.world, input.definitions));
	},

	/** `genrePieces.settleOffset { n }` → `{ offset }` — core's `genreBuildSettleOffset` (the n-th piece after the first on one point; `{0, 0}` for n below 1 or not whole). */
	'genrePieces.settleOffset': (args) => {
		coded('invalid-input', () => needNumber('genrePieces.settleOffset', args.n, 'n'));
		return { offset: plain(genreBuildSettleOffset(args.n)) };
	},

	/**
	 * `genrePieces.ground { genre?, world?, course?, puzzle?, campaign? }` → core's
	 * `genreBuildGround` answer (`{ genre, ground, pieces, unplaced }`, or the plan's
	 * refusal): the plan standing on the ground it states for the platformer and the puzzle,
	 * every piece off it reported `off-ground`.
	 */
	'genrePieces.ground': (args) => {
		const m = 'genrePieces.ground';
		const input = coded('invalid-input', () => ({ world: genreBuildWorldArg(m, args), definitions: genrePieceDefinitionsArg(m, args) }));
		return plain(genreBuildGround(args.genre, input.world, input.definitions));
	},

	/**
	 * `genrePieces.write { world, plan }` → `{ world }` — core's `writeGenreBuildPlan`: a copy
	 * of `world` whose `entities.genrePieces` is the plan's placed pieces, then the assistant's
	 * it left out (less any position); a grounded plan (one carrying `ground`) also writes
	 * `entities.genreGround`, an ungrounded one removes it. `plan` is a `genrePieces.plan` or
	 * `genrePieces.ground` answer.
	 */
	'genrePieces.write': (args) => {
		const m = 'genrePieces.write';
		coded('invalid-input', () => {
			declared(m, args.world, 'world', [['entities', tObj([]), OPT_NULL]]);
			declared(m, args.plan, 'plan', GENRE_BUILD_PLAN);
		});
		return { world: plain(writeGenreBuildPlan(args.world, args.plan)) };
	},

	/**
	 * `genrePieces.levelVillagers { genre?, ground?, villagers? }` → core's
	 * `genreLevelVillagers` answer (`{ genre, grounded, ground, villagers, unplaced }`, or
	 * `{ refused: 'unknown-genre' }`): the villagers a level built from its recipe brings in,
	 * only those whose standing spot (`{ id, spot }`, `spot` in whole millimetres) has a
	 * counting ground under it, the rest reported in `unplaced`. `ground` is a
	 * `genrePieces.ground` answer's `ground` or a written world's `entities.genreGround`.
	 * Both lists are core's `unknown[] | null` (every entry is read by core: a malformed
	 * ground is no ground, a malformed villager `invalid-villager`); absent or null: none.
	 */
	'genrePieces.levelVillagers': (args) => {
		const m = 'genrePieces.levelVillagers';
		coded('invalid-input', () => {
			optionalArg(args.ground, (v) => needArray(m, v, 'ground'));
			optionalArg(args.villagers, (v) => needArray(m, v, 'villagers'));
		});
		return plain(genreLevelVillagers(args.genre, args.ground, args.villagers));
	},

	/**
	 * `genrePieces.levelConfine { genre?, ground?, at?, to? }` → core's `genreLevelConfine`
	 * answer: `{ to, held: false }`, or `{ to: at, held: true, reason: 'off-ground' }` when no
	 * counting ground under `at` also covers `to`, or `{ refused }` (`unknown-genre`,
	 * `invalid-position`, `off-ground`: VALUES). `at` is where a villager the level brought in
	 * stands and `to` any point it is sent to next, both core's `unknown` (whole millimetres,
	 * else `invalid-position`); `ground` as above.
	 */
	'genrePieces.levelConfine': (args) => {
		const m = 'genrePieces.levelConfine';
		coded('invalid-input', () => optionalArg(args.ground, (v) => needArray(m, v, 'ground')));
		return plain(genreLevelConfine(args.genre, args.ground, args.at, args.to));
	},

	// ── villager pass-by (P4; PL.native-pass-by-rows, U128, U118) ───────────────
	// One row per function of core's `pass-by/pass-by` and `pass-by/pass-by-replay`, each
	// answering in the shape core's corpus runner (`pass-by/pass-by-corpus.ts`, ops floor,
	// guard, plan, round, replay) records: the args are a case's `input` and the answer its
	// `expected`. Data in, decision out: metres and seconds on core's ground plane `{x, z}`;
	// the engine maps its own frame in (`passBy.contract`'s `sideFrames`) and its navmesh
	// answers `room`. A refused step aside is core's VALUE (`{ stepAside: false, reason }`),
	// never a row error. Stateless: the body guard's side and its stall clock are the
	// caller's (core's replay keeps them per encounter, and so does an engine).

	/** `passBy.contract` → `{ constants, names, measuredAbreastS, sideFrames }` — core's PASS_BY_* constants keyed as its corpus contract keys them, the name each is exported under, PASS_BY_ABREAST_MEASURED_S and PASS_BY_SIDE_FRAMES. */
	'passBy.contract': () => passByContract(),

	/**
	 * `passBy.guardFloor { villagerRadius?, playerRadius? }` → `{ floorM }` — core's
	 * `passByGuardFloor`: the body-guard radius, centre to centre, no villager enters (a
	 * radius absent, null or not a positive number is core's default body).
	 */
	'passBy.guardFloor': (args) => {
		const m = 'passBy.guardFloor';
		const radii = coded('invalid-input', () => [passByRadiusArg(m, args, 'villagerRadius'), passByRadiusArg(m, args, 'playerRadius')]);
		return { floorM: passByGuardFloor(radii[0], radii[1]) };
	},

	/**
	 * `passBy.keepClear { at, velocity, player, playerVelocity, villagerRadius?, playerRadius?,
	 * maxSpeed?, side? }` → `{ acted, velocity, side }` — core's `keepClearOfPlayer`, the body
	 * guard: a velocity in, a velocity out, and the side round the body written back (the
	 * caller passes it back for the rest of the encounter, and flips it after a stall).
	 */
	'passBy.keepClear': (args) => {
		coded('invalid-input', () => declared('passBy.keepClear', args, 'args', PASS_BY_GUARD_INPUT));
		return plain(keepClearOfPlayer(args));
	},

	/**
	 * `passBy.planStepAside { villager: { at, velocity, path, radius? }, player: { at,
	 * velocity?, radius? }, room?: { plus?, minus? } }` → core's `planStepAside` decision:
	 * `{ stepAside: true, side, preferredSide, to, meetAt, meetInS, aheadM, offLineM,
	 * laneHalfWidthM, stepOutM, offsetFromLineM, limitS, abreastM, pastLegsM, guardFloorM }`,
	 * or the refusal as a value `{ stepAside: false, reason, guardFloorM, … }` (`not-walking`,
	 * `not-ahead`, `too-far`, `off-line`, `goal-before-player`, `no-room`). `room`'s sides are
	 * what the engine's navmesh says (absent: room).
	 */
	'passBy.planStepAside': (args) => {
		coded('invalid-input', () => declared('passBy.planStepAside', args, 'args', PASS_BY_STEP_ASIDE_INPUT));
		return plain(planStepAside(args));
	},

	/**
	 * `passBy.planRound { here, next, player, villagerRadius?, playerRadius? }` → `{ way }` —
	 * core's `planRoundPlayer`: the three points round the player when the leg `here` → `next`
	 * cuts across them, else null (the leg is clear, or `here` is on the player's centre).
	 */
	'passBy.planRound': (args) => {
		const m = 'passBy.planRound';
		const radii = coded('invalid-input', () => {
			for (const k of ['here', 'next', 'player']) {
				if (!hasOwn(args, k)) throw refuse(m, `\`args.${k}\` is missing`);
				tGround(m, args[k], `args.${k}`);
			}
			return [passByRadiusArg(m, args, 'villagerRadius'), passByRadiusArg(m, args, 'playerRadius')];
		});
		return { way: plain(planRoundPlayer(args.here, args.next, args.player, radii[0], radii[1])) };
	},

	/**
	 * `passBy.distanceToSegment { p, a, b }` → `{ distanceM }` — core's
	 * `passByDistanceToSegment` (re-exported by `pass-by/pass-by`): the distance from `p` to
	 * the segment `a`–`b`, the measure the turn back and the round points are judged by.
	 */
	'passBy.distanceToSegment': (args) => {
		const m = 'passBy.distanceToSegment';
		coded('invalid-input', () => declared(m, args, 'args', [['p', tGround, REQ], ['a', tGround, REQ], ['b', tGround, REQ]]));
		return { distanceM: passByDistanceToSegment(args.p, args.a, args.b) };
	},

	/**
	 * `passBy.replay { scene }` → core's `replayPassBy` answer `{ frames, guardFloorM,
	 * villagers: [{ id, events, steppedAside, side, abreastAfterS, closestM, minGapM,
	 * guardFrames, reachedGoal, end, track }], player: { end } }`: the scene stepped frame by
	 * frame through the same rule (core's stand-in for a navmesh is axis-aligned walls), so an
	 * engine compares its own encounter with core's. Deterministic.
	 */
	'passBy.replay': (args) => {
		coded('invalid-input', () => declared('passBy.replay', args, 'args', [['scene', tObj(PASS_BY_SCENE), REQ]]));
		return plain(replayPassBy(args.scene));
	},

	// ── the live NPC chat's CEFR adaptation (PL.native-chat-cefr-rows, slice 1) ──
	// Every row but `chatCefr.section`, `chatCefr.lineRule` and `chatCefr.normalizeWord` takes the
	// World IR's `chatCefr` section as `section` and refuses one that does not hold its declared
	// shape (`[invalid-input]`). Stateless: an engine keeps the hint state between lines.

	/**
	 * `chatCefr.section { section? }` → `{ valid, why, targetLanguage, targetLanguageName,
	 * lexiconReason, lexiconSize, hasMessages }`: whether a section is readable (absent or null:
	 * the world states none) and, if not, why; else the lexicon's language record (null for a world
	 * with nothing to learn), its name, why the lexicon is empty when the world is the reason, how
	 * many entries it holds, and whether it states the message kinds.
	 */
	'chatCefr.section': (args) => {
		const m = 'chatCefr.section';
		coded('invalid-input', () => needObject(m, args, 'args'));
		const why = chatCefrSectionProblem(m, args.section);
		if (why !== null) return { valid: false, why, targetLanguage: null, targetLanguageName: null, lexiconReason: null, lexiconSize: 0, hasMessages: false };
		const lexicon = args.section.lexicon;
		return plain({
			valid: true,
			why: null,
			targetLanguage: lexicon.targetLanguage,
			targetLanguageName: lexicon.targetLanguage === null ? null : lexicon.targetLanguage.name,
			lexiconReason: lexicon.reason,
			lexiconSize: lexicon.entries.length,
			hasMessages: hasOwn(args.section, 'messages'),
		});
	},

	/** `chatCefr.levelRow { section, level }` → `{ row }`: the section's row for a CEFR level (`A1` … `C2`, exactly; anything else is `[invalid-input]`). */
	'chatCefr.levelRow': (args) => {
		chatCefrArgs('chatCefr.levelRow', args, [['level', tOneOf(CEFR_ORDER), REQ]]);
		return { row: plain(args.section.levels[args.level]) };
	},

	/** `chatCefr.lineRule {}` → `{ englishEvidenceMinLength, glossArticles, clauseEndPattern }`: the line rule's constants (the corpus's `lineLanguageRule`). */
	'chatCefr.lineRule': () => ({
		englishEvidenceMinLength: CHAT_ENGLISH_EVIDENCE_MIN_LENGTH,
		glossArticles: [...CHAT_GLOSS_ARTICLES],
		clauseEndPattern: CHAT_CLAUSE_END_PATTERN,
	}),

	/** `chatCefr.normalizeWord { text }` → `{ key }`: a word or phrase as a lookup sees it (NFC, curly apostrophes, whitespace, then core's `wordKey`). */
	'chatCefr.normalizeWord': (args) => {
		coded('invalid-input', () => declared('chatCefr.normalizeWord', args, 'args', [['text', tStr, REQ]]));
		return { key: chatWordKey(args.text) };
	},

	/**
	 * `chatCefr.npcMode { section, level, npcId }` → `{ hash, bucket, mode }`: the language mode an
	 * NPC speaks at a level: `hash` is core's `npcHash` of its id, `bucket` that mod 100; `bilingual`
	 * below the level's `bilingual` percent, `simplified` below bilingual + simplified, else `natural`.
	 */
	'chatCefr.npcMode': (args) => {
		chatCefrArgs('chatCefr.npcMode', args, [['level', tOneOf(CEFR_ORDER), REQ], ['npcId', tStr, REQ]]);
		const dist = args.section.levels[args.level].npcLanguageModes;
		const hash = npcHash(args.npcId);
		const bucket = hash % 100;
		const mode = bucket < dist.bilingual ? 'bilingual' : bucket < dist.bilingual + dist.simplified ? 'simplified' : 'natural';
		return { hash, bucket, mode };
	},

	/** `chatCefr.translateWord { section, word }` → `{ translation }`: the lexicon's answer for a word or phrase (`{ word, translation, alternatives, partOfSpeech, difficulty, context, source }`), null when it does not know it. */
	'chatCefr.translateWord': (args) => {
		chatCefrArgs('chatCefr.translateWord', args, [['word', tStr, REQ]]);
		const e = chatEntryFor(chatLexiconOf(args.section), args.word);
		return { translation: e ? plain(chatTranslationOf(e)) : null };
	},

	/** `chatCefr.vocabHintFor { section, word }` → `{ hint }`: the hint card for a word or phrase (`{ word, translation, context?, partOfSpeech?, difficulty? }`), null when the lexicon does not know it. */
	'chatCefr.vocabHintFor': (args) => {
		chatCefrArgs('chatCefr.vocabHintFor', args, [['word', tStr, REQ]]);
		const e = chatEntryFor(chatLexiconOf(args.section), args.word);
		return { hint: e ? plain(chatHintOf(e)) : null };
	},

	/** `chatCefr.shouldShowVocabHint { section, level, newWordIndex, difficulty, mastered }` → `{ show }`: whether the level's hint rule shows a new word's card (difficulty null is beginner). */
	'chatCefr.shouldShowVocabHint': (args) => {
		chatCefrArgs('chatCefr.shouldShowVocabHint', args, [
			['level', tOneOf(CEFR_ORDER), REQ],
			['newWordIndex', tNum, REQ],
			['difficulty', tOneOf(WORD_DIFFICULTIES), REQ_NULL],
			['mastered', tBool, REQ],
		]);
		return { show: chatShowsHint(args.section.levels[args.level], args.newWordIndex, args.difficulty, args.mastered) };
	},

	/**
	 * `chatCefr.vocabHintsForLine { section, line, level, state?, mastered? }` → `{ hints, state }`:
	 * the hint cards for one NPC line and the conversation's next hint state (`{ seen, newWordIndex }`;
	 * absent: none seen, index 0). Only target-language words are the line's lexicon words: a
	 * homograph (`alsoEnglish`) counts when the line glosses it or the nearest evidence says so.
	 */
	'chatCefr.vocabHintsForLine': (args) => {
		chatCefrArgs('chatCefr.vocabHintsForLine', args, [
			['line', tStr, REQ],
			['level', tOneOf(CEFR_ORDER), REQ],
			['state', tObj(CHAT_HINT_STATE), OPT],
			['mastered', tList(tStr), OPT],
		]);
		return plain(chatHintsForLine(args.section, args.line, args.level, args.state ?? { seen: [], newWordIndex: 0 }, args.mastered ?? []));
	},

	/** `chatCefr.messageKind { section, message: { role, content? } }` → `{ row }`: the message's kind row (`{ kind, role, startsWith, color, hints }`), null for a role with none. */
	'chatCefr.messageKind': (args) => {
		const m = 'chatCefr.messageKind';
		chatNeedMessages(m, chatCefrArgs(m, args, [['message', tObj(CHAT_MESSAGE), REQ]]).section);
		return { row: plain(chatMessageKindRow(args.section, args.message)) };
	},

	/** `chatCefr.messageGetsHints { section, message }` → `{ hints }`: whether the message is read for hover-translate and vocab hints. */
	'chatCefr.messageGetsHints': (args) => {
		const m = 'chatCefr.messageGetsHints';
		chatNeedMessages(m, chatCefrArgs(m, args, [['message', tObj(CHAT_MESSAGE), REQ]]).section);
		return { hints: chatMessageGetsHints(args.section, args.message) };
	},

	/** `chatCefr.messageHints { section, message, level, state?, mastered? }` → `{ hints, state }`: `chatCefr.vocabHintsForLine` over the content when the message is read for hints; otherwise no hints and the state unchanged. */
	'chatCefr.messageHints': (args) => {
		const m = 'chatCefr.messageHints';
		chatNeedMessages(m, chatCefrArgs(m, args, [
			['message', tObj(CHAT_MESSAGE), REQ],
			['level', tOneOf(CEFR_ORDER), REQ],
			['state', tObj(CHAT_HINT_STATE), OPT],
			['mastered', tList(tStr), OPT],
		]).section);
		const state = args.state ?? { seen: [], newWordIndex: 0 };
		if (!chatMessageGetsHints(args.section, args.message)) return plain({ hints: [], state });
		return plain(chatHintsForLine(args.section, args.message.content || '', args.level, state, args.mastered ?? []));
	},

	// ── in-game UI (P2, P3, P6, P8) ─────────────────────────────────────────────

	/**
	 * `ui.notifications.create { historyMax? }` → `{ session, view }` — core's two notification
	 * view-models in one session: the `Notifications` toast queue and the `NotificationLog`
	 * history behind the HUD feed and the Notifications tab (P2; PL.native-hud-rows).
	 * `historyMax` is the log's cap (core's `maxItems`, default `NOTIFICATION_HISTORY_MAX`, 200),
	 * a whole number from 0. The log's clock reads the last `at` an op gave (ms; 0 before any),
	 * as core's corpus runner gives it: a host passes its own clock, the row reads none.
	 */
	'ui.notifications.create': (args) => {
		const m = 'ui.notifications.create';
		const maxItems = coded('invalid-input', () => {
			if (args.historyMax === undefined) return NOTIFICATION_HISTORY_MAX;
			const n = needNumber(m, args.historyMax, 'historyMax');
			if (!Number.isInteger(n) || n < 0) throw refuse(m, '`historyMax` must be a whole number from 0');
			return n;
		});
		const model = new Notifications();
		const clock = { ms: 0 };
		const log = new NotificationLog({ now: () => clock.ms, maxItems });
		return { session: openSession('ui.notifications', { model, log, clock }), view: notificationsView(model) };
	},

	/**
	 * `ui.notifications.apply { session, ops }` → `{ results, view }`.
	 * Toasts: `push { text, kind?, lifetime? }` → id · `tick { delta }` (seconds) →
	 * changed · `dismiss { id }` → dismissed · `clear` → null.
	 * History: `historyPush { title, description?, icon?, color?, category?, at? }` → id (`at`,
	 * ms, sets the log's clock first, and it stays set; any other member is carried as core carries it) · `historyClock { at }` → null ·
	 * `historyRecent { count }` → the newest `count`, newest first · `historyAll` → every one,
	 * newest first · `historyLength` → the number kept · `historyClear` → null (ids keep
	 * counting). A history item is `{ id, timestamp, title, description?, icon?, color?, category? }`.
	 * view: `{ visible: [{ id, text, kind, remaining, color }], count }` (the toasts).
	 */
	'ui.notifications.apply': async (args) => {
		const m = 'ui.notifications.apply';
		const s = session(m, args, 'ui.notifications');
		const at = (op) => coded('invalid-input', () => needNumber(m, op.at, 'at'));
		const results = await applyOps(m, s, args, {
			push: ({ model }, op) => {
				const kind = op.kind === undefined ? 'info' : oneOf(m, op.kind, Object.keys(KIND_COLOR), 'kind');
				const lifetime = optNumber(m, op.lifetime, 'lifetime');
				return lifetime === undefined
					? model.push(needString(m, op.text, 'text'), kind)
					: model.push(needString(m, op.text, 'text'), kind, lifetime);
			},
			tick: ({ model }, op) => model.tick(needNumber(m, op.delta, 'delta')),
			dismiss: ({ model }, op) => model.dismiss(needNumber(m, op.id, 'id')),
			clear: ({ model }) => model.clear(),
			historyPush: ({ log, clock }, op) => {
				// The op is the push's options, less the op's own `op` and `at`: core spreads them
				// into the notification (its id and timestamp win), as it does any member it does not declare.
				const opts = coded('invalid-input', () => {
					declared(m, op, 'op', HISTORY_PUSH_INPUT);
					const { op: _op, at: _at, ...o } = op;
					return o;
				});
				if (hasOwn(op, 'at')) clock.ms = at(op);
				return log.push(opts).id;
			},
			historyClock: ({ clock }, op) => {
				clock.ms = at(op);
				return null;
			},
			historyRecent: ({ log }, op) => plain(log.recent(coded('invalid-input', () => needNumber(m, op.count, 'count')))),
			historyAll: ({ log }) => plain(log.all()),
			historyLength: ({ log }) => log.length,
			historyClear: ({ log }) => log.clear(),
		});
		return { results, view: notificationsView(s.model) };
	},

	/**
	 * `ui.notifications.contract {}` → `{ kinds, kindColor, defaultLifetimeSeconds, historyMax }`:
	 * the toast kinds and their token colours (`KIND_COLOR`), the default toast lifetime (s) and
	 * the history log's default cap, as core's exports state them. The rest of the corpus's
	 * contract (the first ids, the expiry and order rules, the categories) is behaviour the
	 * cases pin, not a value a row states.
	 */
	'ui.notifications.contract': () => ({
		kinds: Object.keys(KIND_COLOR),
		kindColor: { ...KIND_COLOR },
		defaultLifetimeSeconds: DEFAULT_NOTIFICATION_LIFETIME,
		historyMax: NOTIFICATION_HISTORY_MAX,
	}),

	// ── the HUD compass (P2; PL.native-hud-rows, U143(2)) ──
	// Core's compass view-model (`ui/compass-model`), stateless. Not the quest director's
	// compass that `quest.waypoints` returns (`getCompassData`: the nearest waypoint's
	// direction); these rows are the HUD strip's heading, cardinal and marker bearings, with
	// north a world fact. Numbers (and `mirrored`) go to core as they are, so core's own
	// refusals come back as values `{ ok: false, refusal: { code, field, message } }`; the
	// rows refuse as `[invalid-input]` only the structure core cannot read (a position or
	// marker that is not an object, markers that are not an array) and the declared strings.

	/** `ui.compass.contract {}` → `{ points, defaultSpanDegrees, minDistanceM, defaultNorthYaw }`, core's exports. */
	'ui.compass.contract': () => ({
		points: [...COMPASS_POINTS],
		defaultSpanDegrees: DEFAULT_COMPASS_SPAN_DEG,
		minDistanceM: COMPASS_MIN_DISTANCE_M,
		defaultNorthYaw: DEFAULT_NORTH_YAW,
	}),

	/**
	 * `ui.compass.view { yaw, northYaw, position, markers, span?, mirrored? }` → core's
	 * `compassView`: `{ ok: true, value: { heading, cardinal, span, markers: [{ id, kind?, label?,
	 * distance, bearing, relative, visible, offset }], mirrored? } }` or `{ ok: false, refusal }`.
	 */
	'ui.compass.view': (args) => {
		coded('invalid-input', () => compassViewArgs('ui.compass.view', args));
		return plain(compassView(args));
	},

	/**
	 * `ui.compass.worldView { geography?, yaw? | facing?, position, markers, span?, mirrored? }`
	 * → core's `worldCompassView`: north from the world's `georeference` (else the declared
	 * default), then the view: `{ ok: true, north: { northYaw, source }, value }` or
	 * `{ ok: false, refusal }` (`facing_unstated`, `facing_twice`, `facing_zero`, …).
	 */
	'ui.compass.worldView': (args) => {
		const m = 'ui.compass.worldView';
		coded('invalid-input', () => {
			compassViewArgs(m, args);
			northFactsArg(m, args.geography, 'geography');
			if (args.facing !== undefined && args.facing !== null) needObject(m, args.facing, 'facing');
		});
		return plain(worldCompassView(args));
	},

	/**
	 * `ui.compass.north { geography? }` → core's `worldNorth`: `{ ok: true, value: { northYaw,
	 * source } }` (`source` `georeference` or `default`) or `{ ok: false, refusal }`.
	 */
	'ui.compass.north': (args) => {
		coded('invalid-input', () => northFactsArg('ui.compass.north', args.geography, 'geography'));
		return plain(worldNorth(args.geography));
	},

	/** `ui.compass.heading { yaw, northYaw }` → `{ heading }`, core's `compassHeading` (degrees clockwise from north, [0, 360)). */
	'ui.compass.heading': (args) => {
		const m = 'ui.compass.heading';
		const [yaw, north] = coded('invalid-input', () => [needNumber(m, args.yaw, 'yaw'), needNumber(m, args.northYaw, 'northYaw')]);
		return { heading: compassHeading(yaw, north) };
	},

	/** `ui.compass.cardinal { degrees }` → `{ cardinal }`, core's `compassCardinal` (the nearest of the 8 points; half-way rounds clockwise). */
	'ui.compass.cardinal': (args) => {
		const degrees = coded('invalid-input', () => needNumber('ui.compass.cardinal', args.degrees, 'degrees'));
		return { cardinal: compassCardinal(degrees) };
	},

	/**
	 * `ui.compass.stripRelative { bearing, heading, mirrored? }` → `{ relative }`, core's
	 * `stripRelative`: where a bearing sits on the strip, degrees from its centre in (-180, 180],
	 * positive to the right as the player sees it. What an engine places its cardinal ticks with
	 * (the corpus contract's `relativeRule`: "Cardinal ticks use the same rule").
	 */
	'ui.compass.stripRelative': (args) => {
		const m = 'ui.compass.stripRelative';
		const [bearing, heading, mirrored] = coded('invalid-input', () => [
			needNumber(m, args.bearing, 'bearing'),
			needNumber(m, args.heading, 'heading'),
			args.mirrored === undefined ? false : needBoolean(m, args.mirrored, 'mirrored'),
		]);
		return { relative: stripRelative(bearing, heading, mirrored) };
	},

	/**
	 * `ui.compass.frame { geography?, yaw? | facing?, position, markers, span?, mirrored?, bearings }` →
	 * `{ view, strip }` (PL.native-hud-strip-one-row, U148(4), U151(5)): the compass strip's whole frame in
	 * ONE call, its view and the place of every strip target. It is EXACTLY the single rows composed:
	 * `view` is `.worldView`'s answer for the same args (`bearings` aside), and while that view stands,
	 * `strip[i]` is `.stripRelative { bearing: bearings[i], heading: view.value.heading, mirrored }`'s
	 * answer `{ relative }`, in input order, `mirrored` as the view states it (absent is false). When
	 * core refuses the view, `strip` is null: there is no heading to place a target against. Every
	 * bearing is checked before anything is answered, and a malformed one refuses the whole frame,
	 * `[invalid-input]`, naming `bearings[<i>]`.
	 */
	'ui.compass.frame': (args) => {
		const m = 'ui.compass.frame';
		const bearings = coded('invalid-input', () => {
			compassViewArgs(m, args);
			northFactsArg(m, args.geography, 'geography');
			if (args.facing !== undefined && args.facing !== null) needObject(m, args.facing, 'facing');
			return needArray(m, args.bearings, 'bearings').map((b, i) => needNumber(m, b, `bearings[${i}]`));
		});
		const { bearings: _bearings, ...input } = args;
		const view = plain(worldCompassView(input));
		if (!view.ok) return { view, strip: null };
		const mirrored = view.value.mirrored === true;
		return { view, strip: bearings.map((bearing) => ({ relative: stripRelative(bearing, view.value.heading, mirrored) })) };
	},

	// ── the HUD minimap (P2; PL.native-hud-rows, U143(2)) ──
	// Core's `MinimapModel` (`ui/minimap-model`): the stateless projection, tone and size rows,
	// and a session holding one model (the marker table, the live-feed fold, the visibility).

	/**
	 * `ui.minimap.contract {}` → `{ markerTypes, tones, unknownTypeTone, sizesPx,
	 * unknownTypeSizePx, defaultWorldSize, feedOwnedIds }`, read from core's model as core's
	 * corpus emitter reads it (`MINIMAP_MARKER_TYPES`, `toneFor`, `sizeFor`, a new model's
	 * world size, `MINIMAP_FEED_OWNED`'s source).
	 */
	'ui.minimap.contract': () => {
		const model = new MinimapModel();
		const unknown = '';
		return {
			markerTypes: [...MINIMAP_MARKER_TYPES],
			tones: Object.fromEntries(MINIMAP_MARKER_TYPES.map((t) => [t, model.toneFor(t)])),
			unknownTypeTone: model.toneFor(unknown),
			sizesPx: Object.fromEntries(MINIMAP_MARKER_TYPES.map((t) => [t, model.sizeFor(t)])),
			unknownTypeSizePx: model.sizeFor(unknown),
			defaultWorldSize: model.worldSize(),
			feedOwnedIds: MINIMAP_FEED_OWNED.source,
		};
	},

	/**
	 * `ui.minimap.project { worldSize?, position, sizePx, northYaw?, mirrored? }` → `{ x, y }`:
	 * a world position as an offset from the centre of a square map `sizePx` across, on a map
	 * of a world `worldSize` across (core's `new MinimapModel(worldSize).project(…)`; absent,
	 * null or not positive: 1024). With `northYaw` the map is north up, east right; `mirrored`
	 * (with a `northYaw`) puts east left; without `northYaw`, Babylon's legacy rule.
	 */
	'ui.minimap.project': (args) => {
		const m = 'ui.minimap.project';
		coded('invalid-input', () => declared(m, args, 'args', MINIMAP_PROJECT_INPUT));
		const model = args.worldSize === undefined ? new MinimapModel() : new MinimapModel(args.worldSize);
		return plain(model.project(args.position, args.sizePx, args.northYaw, args.mirrored));
	},

	/** `ui.minimap.toneFor { type }` → `{ tone }`: the token role a marker type paints with (an unknown type: `text_primary`). */
	'ui.minimap.toneFor': (args) => {
		const type = coded('invalid-input', () => needString('ui.minimap.toneFor', args.type, 'type'));
		return { tone: new MinimapModel().toneFor(type) };
	},

	/** `ui.minimap.sizeFor { type }` → `{ size }`: a marker type's diameter at the 2D overlay's scale (px; an unknown type: 4). */
	'ui.minimap.sizeFor': (args) => {
		const type = coded('invalid-input', () => needString('ui.minimap.sizeFor', args.type, 'type'));
		return { size: new MinimapModel().sizeFor(type) };
	},

	/**
	 * `ui.minimap.create { worldSize? }` → `{ session, view }` — one `MinimapModel`. view:
	 * `{ worldSize, visible, markerCount, markers (insertion order), player (the 'player' marker or null) }`.
	 */
	'ui.minimap.create': (args) => {
		const m = 'ui.minimap.create';
		coded('invalid-input', () => declared(m, args, 'args', [['worldSize', tNum, OPT_NULL]]));
		const model = args.worldSize === undefined ? new MinimapModel() : new MinimapModel(args.worldSize);
		return { session: openSession('ui.minimap', { model }), view: minimapView(model) };
	},

	/**
	 * `ui.minimap.apply { session, ops }` → `{ results, view }`. ops: `setWorldSize { size }` →
	 * null (not positive: 1024) · `add { marker: { id, type, position: { x, y, z }, label?,
	 * color?, shape? } }` → null (an id already there is replaced in place) · `remove { id }` →
	 * removed · `clear` → null · `ingest { feed }` → null (core's live-feed fold: one marker per
	 * feed entry, and the feed-owned ids it no longer reports retired) · `setVisible { visible }`
	 * → null · `placed { sizePx, scale?, theme?, northYaw?, mirrored? }` → `[{ id, offsetX,
	 * offsetY, size, color, tone }]` for every marker (`theme`: role → colour; with none, a
	 * marker with no colour of its own has `color` null).
	 */
	'ui.minimap.apply': async (args) => {
		const m = 'ui.minimap.apply';
		const s = session(m, args, 'ui.minimap');
		const check = (op, spec) => coded('invalid-input', () => declared(m, op, 'op', spec));
		const results = await applyOps(m, s, args, {
			setWorldSize: ({ model }, op) => {
				check(op, [['size', tNum, REQ]]);
				model.setWorldSize(op.size);
				return null;
			},
			add: ({ model }, op) => {
				check(op, [['marker', tObj(MINIMAP_MARKER), REQ]]);
				model.addMarker(op.marker);
				return null;
			},
			remove: ({ model }, op) => {
				check(op, [['id', tStr, REQ]]);
				return model.removeMarker(op.id);
			},
			clear: ({ model }) => model.clearMarkers(),
			ingest: ({ model }, op) => {
				check(op, [['feed', tObj(MINIMAP_FEED), REQ]]);
				model.ingest(op.feed);
				return null;
			},
			setVisible: ({ model }, op) => {
				check(op, [['visible', tBool, REQ]]);
				model.setVisible(op.visible);
				return null;
			},
			placed: ({ model }, op) => {
				check(op, MINIMAP_PLACED_INPUT);
				const theme = op.theme === undefined ? undefined : minimapTheme(m, model, op.theme);
				return model
					.placed(op.sizePx, op.scale, theme, op.northYaw, op.mirrored)
					.map((p) => ({ id: p.marker.id, offsetX: p.offsetX, offsetY: p.offsetY, size: p.size, color: p.color, tone: p.tone }));
			},
		});
		return { results: plain(results), view: minimapView(s.model) };
	},

	/**
	 * `ui.pause.create { enabledModules? | genre?, tabs? }` → `{ session, source,
	 * enabledModules, view }` — core's `PauseMenuModel`. With `genre` the enabled
	 * modules are that genre's feature-module bundle as core resolves it
	 * (`resolveGenre(genre).bundle.featureModules`; an unknown genre enables none).
	 */
	'ui.pause.create': (args) => {
		const m = 'ui.pause.create';
		let enabled = [];
		let source = 'none';
		if (args.enabledModules !== undefined && args.enabledModules !== null) {
			enabled = needArray(m, args.enabledModules, 'enabledModules').map(String);
			source = 'modules';
		} else if (args.genre !== undefined && args.genre !== null) {
			enabled = [...resolveGenre(args.genre).bundle.featureModules];
			source = 'genre';
		}
		const tabs = args.tabs === undefined || args.tabs === null ? undefined : needArray(m, args.tabs, 'tabs');
		const model = tabs === undefined ? new PauseMenuModel(enabled) : new PauseMenuModel(enabled, tabs);
		return { session: openSession('ui.pause', { model }), source, enabledModules: enabled, view: pauseView(model) };
	},

	/**
	 * `ui.pause.apply { session, ops }` → `{ results, view }`.
	 * ops: `open { tab? }` · `close` · `toggle` · `setActive { key }` → accepted.
	 * view: `{ open, active, visibleKeys, visibleTabs }`.
	 */
	'ui.pause.apply': async (args) => {
		const m = 'ui.pause.apply';
		const s = session(m, args, 'ui.pause');
		const results = await applyOps(m, s, args, {
			open: ({ model }, op) => model.openMenu(op.tab === undefined ? undefined : needString(m, op.tab, 'tab')),
			close: ({ model }) => model.closeMenu(),
			toggle: ({ model }) => model.toggle(),
			setActive: ({ model }, op) => model.setActive(needString(m, op.key, 'key')),
		});
		return { results, view: pauseView(s.model) };
	},

	/**
	 * `ui.journal.create { quests?, maxTracked? }` → `{ session, view }` — core's
	 * `QuestJournalModel`: the journal, the tracker HUD and the offer dialog.
	 */
	'ui.journal.create': (args) => {
		const m = 'ui.journal.create';
		const max = optNumber(m, args.maxTracked, 'maxTracked');
		const model = max === undefined ? new QuestJournalModel() : new QuestJournalModel(max);
		if (args.quests !== undefined && args.quests !== null) {
			model.setQuests(needArray(m, args.quests, 'quests').map((q) => questEntry(m, q)));
		}
		return { session: openSession('ui.journal', { model }), view: journalView(model) };
	},

	/**
	 * `ui.journal.apply { session, ops }` → `{ results, view }`.
	 * ops: `setQuests { quests }` · `upsert { quest }` · `accept { id }` ·
	 * `decline { id }` · `complete { id }` · `track { id }` · `untrack { id }` ·
	 * `setFilter { filter }` · `get { id }` → entry | null.
	 * view: `{ filter, filtered, counts, tracked, maxTracked }`.
	 */
	'ui.journal.apply': async (args) => {
		const m = 'ui.journal.apply';
		const s = session(m, args, 'ui.journal');
		const id = (op) => needString(m, op.id, 'id');
		const results = await applyOps(m, s, args, {
			setQuests: ({ model }, op) => model.setQuests(needArray(m, op.quests, 'quests').map((q) => questEntry(m, q))),
			upsert: ({ model }, op) => model.upsert(questEntry(m, op.quest)),
			accept: ({ model }, op) => model.accept(id(op)),
			decline: ({ model }, op) => model.decline(id(op)),
			complete: ({ model }, op) => model.complete(id(op)),
			track: ({ model }, op) => model.track(id(op)),
			untrack: ({ model }, op) => model.untrack(id(op)),
			setFilter: ({ model }, op) => model.setFilter(oneOf(m, op.filter, QUEST_FILTERS, 'filter')),
			get: ({ model }, op) => model.get(id(op)) ?? null,
		});
		return { results, view: journalView(s.model) };
	},

	/**
	 * `ui.saveSlots { slots }` → `{ slots, hasAnyLoadable }` — core's
	 * `SaveSlotModel`. A slot is either `{ index, envelope }` (classified by core's
	 * `SaveSlotModel.classifyEnvelope`, i.e. the real SHA-256 envelope check;
	 * `envelope: null` is an empty slot) or `{ index, outcome }` (a verdict the
	 * host already has). `summary` is shown on a slot that loads.
	 */
	'ui.saveSlots': (args) => {
		const m = 'ui.saveSlots';
		const results = needArray(m, args.slots, 'slots').map((slot, i) => {
			needObject(m, slot, `slots[${i}]`);
			const index = needNumber(m, slot.index, `slots[${i}].index`);
			const summary = slot.summary === undefined || slot.summary === null ? undefined : slot.summary;
			if (Object.prototype.hasOwnProperty.call(slot, 'envelope')) {
				return SaveSlotModel.classifyEnvelope(index, slot.envelope, () => summary);
			}
			const outcome = oneOf(m, slot.outcome, Object.keys(SLOT_MESSAGES), `slots[${i}].outcome`);
			return summary === undefined ? { index, outcome } : { index, outcome, summary };
		});
		const model = new SaveSlotModel(results);
		return { slots: plain(model.slots()), hasAnyLoadable: model.hasAnyLoadable() };
	},

	/**
	 * `ui.loadRefusal { refusal }` → `{ outcome, message }` — core's
	 * `slotOutcomeOfLoadRefusal` and `loadRefusalMessage` (PL.core-load-refused-message,
	 * PL.core-load-refusal-codes; U118(5), U124(1), U126(2)): what a refused Load
	 * shows. Every string is `invalid_format` with `SLOT_MESSAGES.invalid_format`:
	 * the codes core states (the checked read's `wrong_version`,
	 * `unregistered_extension` and every `unreadable_*`, the writer's
	 * `unreadable_conversations`, the ownership codes `wrong_world` and
	 * `wrong_runtime`) and every string core does not state (`not_this_game`, '',
	 * a bare `unreadable_`) alike. Any other value (absent, null, a number) names no
	 * refusal: `{ outcome: null, message: '' }`, and the slot stays as it was. Render
	 * the slot with `ui.saveSlots { slots: [{ index, outcome }] }`; a session's Load
	 * reports the code as `saves.slots.apply`'s `finished { ok: false, refusal }`.
	 */
	'ui.loadRefusal': (args) => ({
		outcome: slotOutcomeOfLoadRefusal(args.refusal),
		message: loadRefusalMessage(args.refusal),
	}),

	/**
	 * `saves.slots.create { config?, slots?, activeSlot? }` → `{ session, config,
	 * view }` — core's `SaveSlotsSession` (`save-slots`, P1.core-slots): deleting a
	 * slot, the Continue target, autosave at an interval with its indicator, and
	 * quick save / quick load on F5 / F9, for one play session. `config` is the
	 * saves pack's parameters (`slotCount` or `maxSlots`, `quickSlot`,
	 * `autosaveIntervalSec`, `autosaveIndicator`) and the answer's `config` is how
	 * core resolved them (`resolveSaveSlotsConfig`); `slots` is what the host's save
	 * codec found in each slot (`{ index, outcome, summary? }`, `SlotLoadResult`);
	 * `activeSlot` the autosave target at the start (default none).
	 */
	'saves.slots.create': (args) => {
		const m = 'saves.slots.create';
		const model = new SaveSlotsSession(saveSlotsInit(m, args));
		return { session: openSession('saves.slots', { model }), config: plain(model.config), view: plain(model.view()) };
	},

	/**
	 * `saves.slots.apply { session, ops }` → `{ results, view }`. The session does
	 * no I/O: a result's `effect` names the I/O the host does now (`write`, `read`,
	 * `remove`), and the host answers it with `finished` (a finished write: raise
	 * core's `game_saved`).
	 * ops (core's steps, `conformance/saves/slots.json`'s `run` steps): `save { slot }`
	 * · `load { slot }` · `continue` · `delete { slot }` · `ask_delete { slot }`
	 * (the list's Delete: opens the prompt) · `confirm_delete` · `cancel_delete`
	 * (the prompt's two actions) · `key { code }` (a KeyboardEvent.code; F5
	 * quick-saves, F9 quick-loads) · `tick { delta }` (seconds; null is a
	 * non-finite tick) · `finished { ok, savedAt?, summary?, outcome?, refusal? }`
	 * (`refusal`: a refused Load's code, which core maps to `invalid_format` when no
	 * `outcome` is given; see `ui.loadRefusal`) ·
	 * `disk_changed { slots }` (the save files changed outside the game: the new
	 * listing, as at create; null lists none). Each result is `{ ok, refusal?,
	 * outcome?, effect, history?, disk? }`; a refusal (`busy`,
	 * `no_such_slot`, `slot_empty`, `slot_corrupted`, `no_quick_slot`,
	 * `nothing_to_continue`, `nothing_pending`, `unbound_key`, `confirm_open`,
	 * `nothing_to_confirm`, `quick_slot_reserved`) is a VALUE.
	 * view: core's `SaveSlotsView` — `{ rows, continueSlot, activeSlot, pending,
	 * confirm, autosave: { on, target, inSec }, indicator }`.
	 */
	'saves.slots.apply': async (args) => {
		const m = 'saves.slots.apply';
		const s = session(m, args, 'saves.slots');
		const results = await applyOps(m, s, args, saveSlotsOps(m));
		return { results, view: plain(s.model.view()) };
	},

	/**
	 * The bare save indicator (PL.native-indicator-row; U132(1), U133(1)): core's
	 * `ui/save-indicator-model` without a session, for a host that shows the
	 * indicator itself (`conformance/saves/slots.json`'s `indicator` op). The host
	 * keeps the indicator (core's plain-data `SaveIndicator`, `{ state, kind,
	 * detail, slot, ageSec }`) and passes it back; nothing is held here.
	 *
	 * `saves.indicator.show { state, kind?, detail?, slot? }` → the indicator —
	 * core's `showSaveIndicator`. `state: "hidden"` answers core's hidden
	 * indicator, which is where a host starts.
	 */
	'saves.indicator.show': (args) => plain(showIndicatorOf('saves.indicator.show', args)),

	/**
	 * `saves.indicator.tick { indicator, dtSec }` → the indicator — core's
	 * `advanceSaveIndicator`. `dtSec` is seconds; null is a non-finite tick, which
	 * core answers by changing nothing (as it does 0 and a negative).
	 */
	'saves.indicator.tick': (args) => {
		const m = 'saves.indicator.tick';
		const ind = saveIndicatorArg(m, args.indicator, 'indicator');
		return plain(advanceSaveIndicator(ind, indicatorSeconds(m, args.dtSec)));
	},

	/**
	 * `saves.indicator.view { indicator }` → `{ visible, state, label, detail,
	 * kind, opacity }` — core's `saveIndicatorView`, what the host draws.
	 */
	'saves.indicator.view': (args) => plain(saveIndicatorView(saveIndicatorArg('saves.indicator.view', args.indicator, 'indicator'))),

	/**
	 * `saves.indicator.apply { indicator?, ops }` → `{ results, indicator, view }`
	 * — the same three functions as a batch: `indicator` absent or null is core's
	 * hidden indicator; each op is `show { state, kind?, detail?, slot? }` or
	 * `tick { dtSec }`, applied in order, and its result is the view after it
	 * (what the corpus records per step); `indicator` is the one to keep and
	 * `view` its view. A failing op stops the batch with an error naming its
	 * index; nothing is kept, since nothing is held.
	 */
	'saves.indicator.apply': async (args) => {
		const m = 'saves.indicator.apply';
		const s = {
			ind: args.indicator === undefined || args.indicator === null ? HIDDEN_SAVE_INDICATOR : saveIndicatorArg(m, args.indicator, 'indicator'),
		};
		const results = await applyOps(m, s, args, {
			show: (st, op) => {
				st.ind = showIndicatorOf(m, op);
				return plain(saveIndicatorView(st.ind));
			},
			tick: (st, op) => {
				st.ind = advanceSaveIndicator(st.ind, indicatorSeconds(m, op.dtSec));
				return plain(saveIndicatorView(st.ind));
			},
		});
		return { results, indicator: plain(s.ind), view: plain(saveIndicatorView(s.ind)) };
	},

	// ── the dock-operations register (PL.native-dock-operations-rows; U132, U113) ──
	// Core's `editor/dock-operations` (PL.core-dock-operations-register): the four
	// operations engine editor docks call, what a request for each may carry, and the
	// request a dock sends or core's refusal to build one. `conformance/
	// editor-operations/{get-world-ir-summary,reread-reference-texts,mint-play-grant,
	// get-entity-neighbourhood}.json` are the corpus: each `requestCases` entry's
	// `input` is this row's args (with the file's `operationId`), its `expect` the
	// answer. Stateless and transport-free: how the query string is escaped and the
	// body serialized is the client's (core leaves both to it).

	/** `editor.dockOperations.ids {}` → `{ ids }` — core's `DOCK_OPERATION_IDS`, in the register's order. */
	'editor.dockOperations.ids': () => ({ ids: plain(DOCK_OPERATION_IDS) }),

	/**
	 * `editor.dockOperations.rules {}` → `{ rules }` — core's `DOCK_OPERATION_RULES`,
	 * keyed by operation id: `{ query: [{ name, required, enum }], body: 'none' |
	 * 'optional-object', bodyMembers: { <name>: 'integer' } }` (`enum` null when any
	 * string is allowed). What each corpus file's published `row` states as its
	 * `queryParameters`, `body` and `bodyMembers`.
	 */
	'editor.dockOperations.rules': () => ({ rules: plain(DOCK_OPERATION_RULES) }),

	/**
	 * `editor.dockOperations.request { operationId, worldId?, query?, body? }` → core's
	 * `dockOperationRequest(operationId, { worldId, query, body })`, whole: `{ ok: true,
	 * request: { operationId, method, path, query, body, verdict } }` (`path` expanded,
	 * the world id percent-encoded; `body` the JSON value to send, or null for none) or
	 * `{ ok: false, error: { code, message, received } }`, core's refusal as a VALUE
	 * (`missing-path-parameter`, `missing-query-parameter`, `unknown-query-parameter`,
	 * `query-value-not-allowed`, `unexpected-body`, `body-not-object`,
	 * `unknown-body-member`, `invalid-body-member`). An absent body, null and `{}` are
	 * all no body. `[invalid-input]` only for what core's types exclude.
	 */
	'editor.dockOperations.request': (args) => {
		const m = 'editor.dockOperations.request';
		const { operationId, input } = coded('invalid-input', () => dockRequestArgs(m, args));
		return plain(dockOperationRequest(operationId, input));
	},

	/**
	 * `ui.titleFlow.contract {}` → `{ 'ui-title-flow': {…} }` — the data tables
	 * core's title-flow corpus states in its `contract`, from core's constants: the
	 * menu's `entries` (in order), `labels`, `messages`, `slotMessages`,
	 * `defaultTitle`, `defaultSlotCount`, and the corpus's `ops` and `steps`.
	 */
	'ui.titleFlow.contract': () => ({ 'ui-title-flow': titleContract()['ui-title-flow'] }),

	/**
	 * `ui.titleFlow.create { menu?, savesSession? }` → `{ session, view }` — core's
	 * title menu (`ui/title-flow`, P8.core): Continue, New Game, Load Game,
	 * Settings, Quit, which are shown and offered, why one is not, and the focus.
	 * `menu` is core's `TitleFlowInput` — `title`, `slots` (the codec's
	 * `SlotLoadResult[]`), `saves` (the saves pack's parameters), `session` (a
	 * `SaveSlotsView`), `busy`, `quit`, `settings`, `onboarding` — and its fields go
	 * to core UNCHECKED: core reads a flag of the wrong type as its default on
	 * purpose (`busy` only when true; `quit`, `settings`, `onboarding` off only when
	 * false; a title that is not a non-blank string is the default), and the corpus
	 * pins each reading. `savesSession` links an open `saves.slots` session: the
	 * menu then reads that session's view LIVE (its rows, Continue target, pending
	 * operation and delete prompt), so the title screen and the slot list never
	 * disagree. view: core's `TitleMenuView` — `{ title, entries: [{ id, label,
	 * shown, enabled, refusal, reason }], focus, busy, continueSlot, continueRow,
	 * newGameSlot, onboarding }`.
	 */
	'ui.titleFlow.create': (args) => {
		const m = 'ui.titleFlow.create';
		const s = coded('invalid-input', () => ({
			menu: optObject(m, args.menu, 'menu') ?? {},
			saves: args.savesSession === undefined || args.savesSession === null ? null : needNumber(m, args.savesSession, 'savesSession'),
		}));
		const view = plain(titleMenu(titleInputOf(m, s)));
		return { session: openSession('ui.titleFlow', s), view };
	},

	/**
	 * `ui.titleFlow.apply { session, ops }` → `{ results, view }` (the menu after
	 * the ops, read again from the linked `saves.slots` session when there is one).
	 * ops: `choose { entry }` → core's `TitleChoice` `{ ok, refusal?, action }`:
	 * the action the host does (`{ continue: { slot } }`, `{ newGame: { slot,
	 * onboarding } }`, `{ openLoad: true }`, `{ openSettings: true }`, `{ quit: true
	 * }`) or a refusal VALUE (`busy`, `nothing_to_continue`, `no_saves`,
	 * `not_shown`, `unknown_entry` — `entry` goes to core unchecked) · `set { menu
	 * }` replaces the host's `menu` (a new title, the host busy or not).
	 */
	'ui.titleFlow.apply': async (args) => {
		const m = 'ui.titleFlow.apply';
		const s = session(m, args, 'ui.titleFlow');
		const results = await applyOps(m, s, args, {
			choose: (st, op) => plain(chooseTitleEntry(titleInputOf(m, st), op.entry)),
			set: (st, op) => {
				st.menu = coded('invalid-input', () => optObject(m, op.menu, 'menu') ?? {});
				return null;
			},
		});
		return { results, view: plain(titleMenu(titleInputOf(m, s))) };
	},

	/**
	 * `ui.tutorial.contract {}` → `{ 'quests-tutorial': {…},
	 * 'saves-tutorial-progress': {…} }` — the data tables core's tutorial corpora
	 * state in their `contract`, from core's constants. `quests-tutorial`: the
	 * lessons (`objectives`), the `assessmentObjective`, the onboarding `flows`, and
	 * the corpus's `ops`, `runSteps`, `onboardingSteps` and its clock's `t0`.
	 * `saves-tutorial-progress` (conformance/saves/tutorial-progress.json): the save
	 * block's `extensionKey` (`tutorial`, under `currentState.extensions`), its
	 * `blockMembers` in the order core's writer stores them, and the corpus clock's
	 * `clockStart`.
	 */
	'ui.tutorial.contract': () => {
		const c = titleContract();
		return { 'quests-tutorial': c['quests-tutorial'], 'saves-tutorial-progress': c['saves-tutorial-progress'] };
	},

	/**
	 * `ui.tutorial.readProgress { stored? }` → `{ ok: true, progress }` or `{ ok:
	 * false, keys }` — core's `readTutorialBlock` over `stored`, a save's
	 * `currentState.extensions.tutorial` (absent: a save without the key, a new
	 * game's or one written before the block; null: the registry default after
	 * migration). `progress` is the block as core reads it (unknown members
	 * dropped), or null for no block (the tutorial starts fresh). An unreadable
	 * block is a VALUE, as core's load answers it (`unreadable_tutorial`): `keys`
	 * names every unreadable member in ascending order (`completed`,
	 * `completed[<i>]`, `skipped`, `skipped[<i>]`, `current`, `endedBySkip`;
	 * empty when the block is not an object). `ui.tutorial.create`'s
	 * `config.progress` and `ui.onboarding.create`'s `options.progress` refuse
	 * exactly the blocks this answers `ok: false` for.
	 */
	'ui.tutorial.readProgress': (args) => {
		const read = readTutorialBlock(args.stored);
		return read.ok ? { ok: true, progress: plain(read.value) } : { ok: false, keys: read.keys };
	},

	/**
	 * `ui.tutorial.objectives { includeAssessment?, bindings? | unbind?, rebind?,
	 * bind? }` → `{ objectives }` — core's `buildTutorialObjectives`: the lessons a
	 * game's bindings build (an unbound lesson is left out, the hints name the
	 * game's keys), the arrival assessment last when `includeAssessment` is true.
	 */
	'ui.tutorial.objectives': (args) => {
		const m = 'ui.tutorial.objectives';
		const [includeAssessment, bindings] = coded('invalid-input', () => [
			optBoolean(m, args.includeAssessment, 'includeAssessment') === true,
			tutorialBindingsOf(m, args, 'options'),
		]);
		return { objectives: plain(buildTutorialObjectives({ includeAssessment, bindings })) };
	},

	/**
	 * `ui.tutorial.create { config?, now? }` → `{ session, title, description,
	 * objectives, events, view }` — core's `TutorialQuestSystem` over the session's
	 * own game bus. `config` is core's `TutorialQuestConfig`: `worldName`,
	 * `targetLanguage`, `includeAssessment`, `questId?`, `skippable?`,
	 * `completedObjectiveIds?` (a resumed playthrough), `progress?` (a save's
	 * `currentState.extensions.tutorial` as stored, read by core's
	 * `readTutorialBlock`: absent or null starts fresh; unreadable is
	 * `[invalid-input]`, see `ui.tutorial.readProgress`; restored by core without
	 * raising anything, its first lesson left in this game's order current, so a
	 * lesson the game now teaches before the saved `current` is current), and the
	 * game's bindings (`bindings`, or the `unbind` / `rebind` / `bind` changes; see
	 * `ui.tutorial.objectives`). `now` (epoch ms or an ISO string) gives the session
	 * a host clock that moves only on `tick`; absent, the wall clock. `objectives`
	 * are the quest's objectives in full (id, title, description, controlHint,
	 * control keys, completesOn, …: what a HUD draws for the current one); `events`
	 * what the construction raised. view: the quest's state as core's corpus
	 * records it (`tutorialStateJson`): `{ questId, current, currentObjectiveIndex,
	 * completed, skipped, progress, isComplete, endedBySkip, canSkip, canAbandon,
	 * startedAt, completedAt }`.
	 */
	'ui.tutorial.create': (args) => {
		const m = 'ui.tutorial.create';
		const [config, io] = coded('invalid-input', () => {
			const c = optObject(m, args.config, 'config') ?? {};
			optStringValue(m, c.worldName, 'config.worldName');
			optStringValue(m, c.targetLanguage, 'config.targetLanguage');
			optBoolean(m, c.includeAssessment, 'config.includeAssessment');
			optStringValue(m, c.questId, 'config.questId');
			optBoolean(m, c.skippable, 'config.skippable');
			optStrings(m, c.completedObjectiveIds, 'config.completedObjectiveIds');
			const progress = tutorialProgressArg(m, c.progress, 'config.progress');
			const bindings = tutorialBindingsOf(m, c, 'config');
			return [{ ...c, bindings, progress }, { ...sessionClockOf(m, args.now), events: [], hostEvent: null }];
		});
		const bus = new GameEventBus();
		bus.onAny((e) => {
			if (e !== io.hostEvent) io.events.push(e);
		});
		const model = new TutorialQuestSystem(bus, {
			worldName: config.worldName,
			targetLanguage: config.targetLanguage,
			includeAssessment: config.includeAssessment === true,
			...(config.questId !== undefined && config.questId !== null ? { questId: config.questId } : {}),
			...(config.skippable !== undefined && config.skippable !== null ? { skippable: config.skippable } : {}),
			...(config.completedObjectiveIds !== undefined && config.completedObjectiveIds !== null
				? { completedObjectiveIds: config.completedObjectiveIds }
				: {}),
			progress: config.progress,
			bindings: config.bindings,
			now: clockReader(io),
		});
		const state = model.getState();
		return {
			session: openSession('ui.tutorial', { model, bus, io }),
			title: state.title,
			description: state.description,
			objectives: plain(state.objectives),
			events: plain(io.events.splice(0)),
			view: plain(tutorialStateJson(model)),
		};
	},

	/**
	 * `ui.tutorial.apply { session, ops }` → `{ results, view }`. Each result is
	 * `{ result, events }`: `events` are the onboarding events the quest raised on
	 * the session's bus during that op (`onboarding_step_started`,
	 * `onboarding_step_completed` with its `durationMs`, `onboarding_completed`
	 * with its `totalDurationMs`; the host raises them on its own bus), never an
	 * event the host sent. ops: `start` (result: the current objective's id, or
	 * null) · `event { type, … }` (a game event on the session's bus; only the
	 * current lesson completes, on one of its `completesOn`) · `complete` (the host
	 * completes the current objective; result: its id, or null) · `completeById {
	 * id }` (result: whether it completed) · `skip` (result: whether the game
	 * allowed it; never past an assessment) · `skipNonAssessment` · `tick { ms }`
	 * (moves a host clock) · `save` (reads without acting; result: core's
	 * `saveProgress()`, the block a save stores at `currentState.extensions.tutorial`:
	 * `{ completed, skipped, current, endedBySkip }`) · `dispose` (the quest stops
	 * listening).
	 */
	'ui.tutorial.apply': async (args) => {
		const m = 'ui.tutorial.apply';
		const s = session(m, args, 'ui.tutorial');
		const done = (io, result) => ({ result: plain(result ?? null), events: plain(io.events.splice(0)) });
		const results = await applyOps(m, s, args, {
			start: ({ model, io }) => done(io, model.start()?.id),
			event: ({ bus, io }, op) => {
				const event = coded('invalid-input', () => gameEventOf(m, op));
				io.hostEvent = event;
				try {
					bus.emit(event);
				} finally {
					io.hostEvent = null;
				}
				return done(io, null);
			},
			complete: ({ model, io }) => done(io, model.completeCurrentObjective()?.id),
			completeById: ({ model, io }, op) => done(io, model.completeObjectiveById(coded('invalid-input', () => needString(m, op.id, 'id')))),
			skip: ({ model, io }) => done(io, model.skip()),
			skipNonAssessment: ({ model, io }) => {
				model.skipNonAssessmentObjectives();
				return done(io, null);
			},
			tick: ({ io }, op) => done(io, coded('invalid-input', () => tickClock(m, io, op))),
			save: ({ model, io }) => done(io, model.saveProgress()),
			dispose: ({ model, io }) => {
				model.dispose();
				return done(io, null);
			},
		});
		return { results, view: plain(tutorialStateJson(s.model)) };
	},

	/**
	 * `ui.onboarding.create { definition?, options?, now? }` → `{ session,
	 * totalSteps, view }` — core's `OnboardingManager` (the onboarding flow, run as
	 * ONE tutorial quest) over its own bus. `definition` is core's
	 * `OnboardingDefinition` (`{ id?, flow?: generic | language, steps? }`; a step
	 * named like a tutorial lesson is that lesson, any other is completed by the
	 * host or by its own `completesOn`), read by core. `options`: `skippable?`,
	 * `completedStepIds?`, `worldName?`, `targetLanguage?`, `questId?`,
	 * `progress?` (a save's `currentState.extensions.tutorial`, read and refused
	 * as `ui.tutorial.create`'s `config.progress`; restored when the flow starts)
	 * and the game's bindings (as `ui.tutorial.create`'s `config`). `now` as there.
	 * `totalSteps` is the flow's step count built against those bindings, the same
	 * before `start` as after it. view: `{ current, isComplete }`.
	 */
	'ui.onboarding.create': (args) => {
		const m = 'ui.onboarding.create';
		const [definition, options, io] = coded('invalid-input', () => {
			const d = optObject(m, args.definition, 'definition') ?? null;
			const o = optObject(m, args.options, 'options') ?? {};
			optBoolean(m, o.skippable, 'options.skippable');
			optStrings(m, o.completedStepIds, 'options.completedStepIds');
			optStringValue(m, o.worldName, 'options.worldName');
			optStringValue(m, o.targetLanguage, 'options.targetLanguage');
			optStringValue(m, o.questId, 'options.questId');
			const progress = tutorialProgressArg(m, o.progress, 'options.progress');
			const bindings = tutorialBindingsOf(m, o, 'options');
			return [d, { ...o, bindings, progress }, { ...sessionClockOf(m, args.now), calls: [], events: [], hostEvent: null }];
		});
		const pick = (k) => (options[k] !== undefined && options[k] !== null ? { [k]: options[k] } : {});
		const model = new OnboardingManager(definition, {
			...pick('skippable'),
			...pick('completedStepIds'),
			...pick('worldName'),
			...pick('targetLanguage'),
			...pick('questId'),
			progress: options.progress,
			bindings: options.bindings,
			now: clockReader(io),
		});
		model.eventBus.onAny((e) => {
			if (e !== io.hostEvent) io.events.push(e);
		});
		return { session: openSession('ui.onboarding', { model, io }), totalSteps: model.totalSteps, view: onboardingView(model) };
	},

	/**
	 * `ui.onboarding.apply { session, ops }` → `{ results, totalSteps, view }`.
	 * Each result is `{ result, calls, events }`: `calls` are the manager's
	 * callbacks that came during that op, in order — `{ started: { stepId,
	 * stepIndex, totalSteps } }`, `{ completed: { stepId, stepIndex, totalSteps,
	 * durationMs } }`, `{ skipped: { stepId, stepIndex, totalSteps } }`, `{ done: {
	 * totalSteps, totalDurationMs } }` (a flow with nothing left is done on `start`,
	 * 0 ms, and raises nothing on the bus) — and `events` the onboarding events its
	 * quest raised on the manager's bus during it (as `ui.tutorial.apply`'s; never
	 * the host's own). ops: `start` · `complete` (the host completes the current
	 * step) · `skip` (result: whether it skipped) · `event { type, … }` (a game
	 * event on the manager's bus) · `tick { ms }` · `inspect` (reads without
	 * acting; result: `{ totalSteps, step }`, the current step in full or null) ·
	 * `state` (reads without acting; result: core's `getState()`, the tutorial
	 * quest's whole state — its objectives with `completed` and `skipped`, `skipped`
	 * when a skip ended it — or null before `start`) · `save` (reads without acting;
	 * result: core's `saveProgress()`, the block a save stores; before `start` the
	 * progress the session was created with, or null when it was given none, so a
	 * save written then carries the stored block untouched).
	 */
	'ui.onboarding.apply': async (args) => {
		const m = 'ui.onboarding.apply';
		const s = session(m, args, 'ui.onboarding');
		const done = (io, result) => ({ result: plain(result ?? null), calls: plain(io.calls.splice(0)), events: plain(io.events.splice(0)) });
		const results = await applyOps(m, s, args, {
			start: async ({ model, io }) => {
				await model.start({
					onStepStarted: (stepId, stepIndex, totalSteps) => io.calls.push({ started: { stepId, stepIndex, totalSteps } }),
					onStepCompleted: (stepId, stepIndex, totalSteps, durationMs) =>
						io.calls.push({ completed: { stepId, stepIndex, totalSteps, durationMs } }),
					onStepSkipped: (stepId, stepIndex, totalSteps) => io.calls.push({ skipped: { stepId, stepIndex, totalSteps } }),
					onCompleted: (totalSteps, totalDurationMs) => io.calls.push({ done: { totalSteps, totalDurationMs } }),
				});
				return done(io, null);
			},
			complete: ({ model, io }) => {
				model.completeCurrentStep();
				return done(io, null);
			},
			skip: ({ model, io }) => done(io, model.skip()),
			event: ({ model, io }, op) => {
				const event = coded('invalid-input', () => gameEventOf(m, op));
				io.hostEvent = event;
				try {
					model.eventBus.emit(event);
				} finally {
					io.hostEvent = null;
				}
				return done(io, null);
			},
			tick: ({ io }, op) => done(io, coded('invalid-input', () => tickClock(m, io, op))),
			inspect: ({ model, io }) => done(io, { totalSteps: model.totalSteps, step: model.getCurrentStep() }),
			state: ({ model, io }) => done(io, model.getState()),
			save: ({ model, io }) => done(io, model.saveProgress()),
		});
		return { results, totalSteps: s.model.totalSteps, view: onboardingView(s.model) };
	},

	/** `ui.loading.create { phases?, tips? }` → `{ session, view }` — core's `LoadingScreenModel`. */
	'ui.loading.create': (args) => {
		const m = 'ui.loading.create';
		const phases = args.phases === undefined || args.phases === null ? undefined : needArray(m, args.phases, 'phases');
		const tips = args.tips === undefined || args.tips === null ? undefined : needArray(m, args.tips, 'tips');
		const model =
			phases === undefined && tips === undefined
				? new LoadingScreenModel()
				: new LoadingScreenModel(phases ?? [], tips ?? []);
		return { session: openSession('ui.loading', { model }), view: loadingView(model) };
	},

	/**
	 * `ui.loading.apply { session, ops }` → `{ results, view }`.
	 * ops: `advance { key }` · `reset`.
	 * view: `{ phase, progress, label, tip, complete }`.
	 */
	'ui.loading.apply': async (args) => {
		const m = 'ui.loading.apply';
		const s = session(m, args, 'ui.loading');
		const results = await applyOps(m, s, args, {
			advance: ({ model }, op) => model.advance(needString(m, op.key, 'key')),
			reset: ({ model }) => model.reset(),
		});
		return { results, view: loadingView(s.model) };
	},

	/**
	 * `ui.trade { state, ops }` → `{ results, state }` — core's `TradeModel` over a
	 * `currentState` slice (`player.gold/inventory`, `containers.containers`,
	 * `npcs.merchantStates`). Stateless: the slice goes in and the moved slice
	 * comes back, because the save owns it. ops: `takeFromContainer { containerId,
	 * itemId, qty? }` · `takeAllFromContainer { containerId }` · `buy { merchantId,
	 * itemId, qty }` · `sell { merchantId, itemId, qty }`; each result is core's
	 * `{ ok, reason, moved }`.
	 */
	'ui.trade': async (args) => {
		const m = 'ui.trade';
		const state = plain(needObject(m, args.state, 'state'));
		needObject(m, state.player, 'state.player');
		needArray(m, state.player.inventory, 'state.player.inventory');
		needNumber(m, state.player.gold, 'state.player.gold');
		needObject(m, state.containers && state.containers.containers, 'state.containers.containers');
		needObject(m, state.npcs && state.npcs.merchantStates, 'state.npcs.merchantStates');
		const model = new TradeModel(state);
		const qty = (op) => (op.qty === undefined || op.qty === null ? 0 : needNumber(m, op.qty, 'qty'));
		const results = await applyOps(m, { model }, args, {
			takeFromContainer: (s, op) =>
				model.takeFromContainer(needString(m, op.containerId, 'containerId'), needString(m, op.itemId, 'itemId'), qty(op)),
			takeAllFromContainer: (s, op) => model.takeAllFromContainer(needString(m, op.containerId, 'containerId')),
			buy: (s, op) =>
				model.buy(needString(m, op.merchantId, 'merchantId'), needString(m, op.itemId, 'itemId'), needNumber(m, op.qty, 'qty')),
			sell: (s, op) =>
				model.sell(needString(m, op.merchantId, 'merchantId'), needString(m, op.itemId, 'itemId'), needNumber(m, op.qty, 'qty')),
		});
		return { results, state };
	},

	// ── props, interiors and the inventory panel (P6; PL.native-props-rows, U89(2)) ──
	//
	// Core's P6 logic, row for row; each answers in the shape core's P6 corpora
	// (`conformance/props/{containers,documents,doors,notice-board}.json`,
	// `conformance/ui/inventory-cases.json`) pin, so `tests/props_corpus.cpp` holds
	// every row to them. A domain refusal those corpora pin is a VALUE; what a row
	// refuses itself (a field of the wrong JSON type, which core's types declare
	// and JSON cannot hold) is an error `[invalid-input]`.

	/**
	 * `props.contract {}` → `{ <area>: { <table>: value } }` — the tables each P6
	 * corpus file's `contract` states as data (states, refusals, actions, the
	 * capacity, page size, quiz XP, the door's prompt radius and stand-off, the
	 * inventory's filters, colours, slot labels and empty messages, and the pick-up
	 * placement's kinds, clearances, search, frames, constants and deviations),
	 * from core's exported constants, keyed by the file's `area`. A binding reads
	 * its words and numbers here instead of restating them.
	 */
	'props.contract': () => propsContract(),

	/**
	 * `props.interactables.contract {}` → `{ standWithoutY: { y, floor } }` — what the
	 * `props.interactables.*` rows themselves do with a stand, stated as data (U126),
	 * not a table of core's corpus: a stand (`at`) that states no `y` is sent to core
	 * with none (`y: 'not_added'`; nothing defaults it to 0), and core reads it on every
	 * candidate's floor (`floor: 'every'`; `floorBandM` not applied). Two of core's
	 * interactables stands omit `y` and are read this way.
	 */
	'props.interactables.contract': () => interactablesRowContract(),

	/**
	 * `props.containers.view { container, context? }` → `{ view }` — core's
	 * `containerView`: `{ id, state (open | locked | unreachable), refusal,
	 * canUnlock, capacity, slotsUsed, slotsFree, full, respawnDue }`. `container` is
	 * a `ContainerRecord` (a runtime container, plus `buildingId`/`location` from
	 * the World IR); `context` is `{ playerItemIds?, buildings?: [{ id, interior }],
	 * now? }`.
	 */
	'props.containers.view': (args) => {
		const m = 'props.containers.view';
		const [container, ctx] = coded('invalid-input', () => [containerOf(m, args.container), containerContextOf(m, args.context)]);
		return { view: plain(containerView(container, ctx)) };
	},

	/**
	 * `props.containers.unlock { container, context? }` → `{ result, container }` —
	 * core's `unlockContainer`: `result` is `unlocked` (and `container` comes back
	 * with `locked: false`), `not_locked`, `no_key_item`, `key_missing`, or an
	 * unreachable container's refusal; the host stores the record it gets back.
	 */
	'props.containers.unlock': (args) => {
		const m = 'props.containers.unlock';
		const [container, ctx] = coded('invalid-input', () => [containerOf(m, args.container), containerContextOf(m, args.context)]);
		return plain(unlockContainer(container, ctx));
	},

	/**
	 * `props.containers.move { container, move: { kind: 'take' } | { kind: 'put',
	 * itemId }, context? }` → `{ refusal }` — core's `containerMoveRefusal`: null when
	 * `ui.trade` may run the move, else the first of `unknown_building`,
	 * `no_interior`, `locked`, `full` (a put that stacks onto a held id is allowed
	 * when full).
	 */
	'props.containers.move': (args) => {
		const m = 'props.containers.move';
		const [container, move, ctx] = coded('invalid-input', () => {
			const mv = needObject(m, args.move, 'move');
			oneOf(m, mv.kind, ['take', 'put'], 'move.kind');
			if (mv.kind === 'put') needString(m, mv.itemId, 'move.itemId');
			return [containerOf(m, args.container), mv, containerContextOf(m, args.context)];
		});
		return { refusal: containerMoveRefusal(container, move, ctx) };
	},

	/**
	 * `props.containers.at { containers, location: { businessId?, residenceId?,
	 * lotId? } }` → `{ ids }` — core's `containersAtLocation`, in input order.
	 */
	'props.containers.at': (args) => {
		const m = 'props.containers.at';
		const [containers, location] = coded('invalid-input', () => [
			needArray(m, args.containers, 'containers').map((c, i) => containerOf(m, c, `containers[${i}]`)),
			optObject(m, args.location, 'location') ?? {},
		]);
		return { ids: containersAtLocation(containers, location) };
	},

	/**
	 * `props.containers.respawn { container, now }` → `{ due }` — core's
	 * `containerRespawnDue` (`now` an ISO date-time or epoch milliseconds).
	 */
	'props.containers.respawn': (args) => {
		const m = 'props.containers.respawn';
		const [container, now] = coded('invalid-input', () => [containerOf(m, args.container), nowOf(m, args.now, 'now')]);
		return { due: containerRespawnDue(container, now) };
	},

	/**
	 * `props.documents.document { document, options?: { charsPerPage? } }` → core's
	 * `documentOf`: `{ ok: true, document }` (one `ReadableDocument` from a TextIR,
	 * a NoticeArticle, a book or a sign) or the refusal VALUE `{ ok: false, refusal:
	 * { code, field } }` (`missing_field`, `unknown_kind`, `bad_pages`,
	 * `bad_chars_per_page`). `document` goes to core unchecked: core types it
	 * `unknown` and refuses what it cannot read.
	 */
	'props.documents.document': (args) => {
		const m = 'props.documents.document';
		const options = coded('invalid-input', () => optObject(m, args.options, 'options') ?? {});
		return plain(documentOf(args.document, options));
	},

	/**
	 * `props.documents.paginate { text, charsPerPage? }` → `{ pages }` — core's
	 * `paginateText` (UTF-16 code units, word-boundary breaks, empty pages dropped;
	 * an absent `charsPerPage` is core's 800).
	 */
	'props.documents.paginate': (args) => {
		const m = 'props.documents.paginate';
		const [text, per] = coded('invalid-input', () => [needString(m, args.text, 'text'), optNumber(m, args.charsPerPage, 'charsPerPage')]);
		return { pages: per === undefined ? paginateText(text) : paginateText(text, per) };
	},

	/**
	 * `props.reader.create { document, options?, open?: { alreadyRead?,
	 * alreadyAnswered? } }` → `{ ok: true, session, document, view }` — the reader
	 * panel's `DocumentReader` over `documentOf(document, options)` (`document` is
	 * core's `ReadableDocument`, the pages a panel draws) — or, when `documentOf`
	 * refuses, its refusal VALUE `{ ok: false, refusal }` and no session.
	 * view: core's `DocumentReaderView` — `{ phase, page, pageCount, content,
	 * contentTranslation, canPrev, canNext, nextLabel, question, answer }`.
	 */
	'props.reader.create': (args) => {
		const m = 'props.reader.create';
		const [options, open] = coded('invalid-input', () => {
			const o = optObject(m, args.open, 'open') ?? {};
			optBoolean(m, o.alreadyRead, 'open.alreadyRead');
			optBoolean(m, o.alreadyAnswered, 'open.alreadyAnswered');
			return [optObject(m, args.options, 'options') ?? {}, o];
		});
		const r = documentOf(args.document, options);
		if (!r.ok) return plain(r);
		const model = new DocumentReader(r.document, open);
		return { ok: true, session: openSession('props.reader', { model }), document: plain(r.document), view: plain(model.view()) };
	},

	/**
	 * `props.reader.apply { session, ops }` → `{ results, view }`. ops are core's
	 * reader actions — `next` (Done on the last page), `prev`, `answer { index }`,
	 * `close` — and EVERY op goes to core's `step`: an action core does not know is
	 * its refusal VALUE `unknown_action`, never the row's error. Each result is
	 * `{ ok: true, events }` (`document_read`, `document_collected`, `reading_xp`,
	 * `vocabulary_added`, `clue_discovered`, `question_answered`, `document_closed`:
	 * the host raises them) or `{ ok: false, refusal: { code, field } }`.
	 */
	'props.reader.apply': async (args) => {
		const m = 'props.reader.apply';
		const s = session(m, args, 'props.reader');
		const results = await applySteps(m, s, args, ({ model }, op) => plain(model.step(op)));
		return { results, view: plain(s.model.view()) };
	},

	/**
	 * `props.doors.door { building }` → `{ door }` — core's `doorView`: `{ id, state
	 * (closed | locked | no_interior), doorAt, outside: { position, yaw }, label,
	 * interiorFunction }`. `building` is core's `DoorBuildingInput` (a BuildingIR's
	 * fields plus the host's name, lock, the layout's measured `door` and `doorYaw`).
	 */
	'props.doors.door': (args) => {
		const m = 'props.doors.door';
		const building = coded('invalid-input', () => needObject(m, args.building, 'building'));
		return { door: plain(doorView(building)) };
	},

	/**
	 * `props.doors.prompt { buildings, player: { position, inside? } }` → `{ prompt }`
	 * — core's `doorPrompt`: `{ building, action (enter | exit), label, state,
	 * distance }`, or null when nothing prompts.
	 */
	'props.doors.prompt': (args) => {
		const m = 'props.doors.prompt';
		const [buildings, player] = coded('invalid-input', () => {
			const p = needObject(m, args.player, 'player');
			const inside = insideOf(m, p.inside);
			if (!inside) needObject(m, p.position, 'player.position');
			return [doorBuildingsOf(m, args.buildings), p];
		});
		return { prompt: plain(doorPrompt(buildings, player)) };
	},

	/**
	 * `props.doors.step { buildings, inside?, playerItemIds?, action: { op: 'enter',
	 * building } | { op: 'exit' } }` → core's `doorStep`: `{ ok: true, handoff,
	 * inside }` (`enter_interior { building, interior, interiorFunction, arrive,
	 * entrance, unlocked }` or `exit_to_exterior { building, arrive, yaw }`; `inside`
	 * is where the player is after — the host keeps it) or the refusal VALUE `{ ok:
	 * false, refusal: { code, field } }`. `action` goes to core as it is, so an
	 * action core does not know is its `unknown_action`.
	 */
	'props.doors.step': (args) => {
		const m = 'props.doors.step';
		const [buildings, state, action] = coded('invalid-input', () => [
			doorBuildingsOf(m, args.buildings),
			{
				inside: insideOf(m, args.inside),
				playerItemIds: (optArrayValue(m, args.playerItemIds, 'playerItemIds') ?? []).map((id, i) =>
					needString(m, id, `playerItemIds[${i}]`),
				),
			},
			needObject(m, args.action, 'action'),
		]);
		return plain(doorStep(buildings, state, action));
	},

	/**
	 * `props.board.create { notices, fluency?, read?, answered?, questStatus? }` →
	 * `{ session, view }` — core's `NoticeBoard` for one settlement's board:
	 * `notices` are NoticeArticles (`props.notices.generate`'s, or the world's),
	 * `fluency` 0–100, `read`/`answered` the notice ids done before, `questStatus`
	 * quest id → its lifecycle status. view: core's `NoticeBoardView` — `{ rows,
	 * shown, hidden, unread, selected }`.
	 */
	'props.board.create': (args) => {
		const m = 'props.board.create';
		const input = coded('invalid-input', () => noticeBoardInputOf(m, args));
		const model = new NoticeBoard(input);
		return { session: openSession('props.board', { model }), view: plain(model.view()) };
	},

	/**
	 * `props.board.apply { session, ops }` → `{ results, view }`. ops are core's
	 * board actions — `select { id }`, `answer { id, index }`, `take_quest { id }` —
	 * and EVERY op goes to core's `step`: an action core does not know is its
	 * refusal VALUE `unknown_action`. Each result is `{ ok: true, events }`
	 * (`notice_read`, `reading_xp`, `question_answered`, `quest_requested`) or `{ ok:
	 * false, refusal: { code, field } }`.
	 */
	'props.board.apply': async (args) => {
		const m = 'props.board.apply';
		const s = session(m, args, 'props.board');
		const results = await applySteps(m, s, args, ({ model }, op) => plain(model.step(op)));
		return { results, view: plain(s.model.view()) };
	},

	/**
	 * `props.notices.generate { settlementId, settlementName, npcs: [{ characterId,
	 * name, occupation? }] }` → `{ articles }` — core's `generateSettlementNotices`:
	 * one NoticeArticle per NPC, chosen by occupation, deterministic.
	 */
	'props.notices.generate': (args) => {
		const m = 'props.notices.generate';
		const [id, name, npcs] = coded('invalid-input', () => [
			needString(m, args.settlementId, 'settlementId'),
			needString(m, args.settlementName, 'settlementName'),
			needArray(m, args.npcs, 'npcs').map((npc, i) => {
				needObject(m, npc, `npcs[${i}]`);
				needString(m, npc.characterId, `npcs[${i}].characterId`);
				needString(m, npc.name, `npcs[${i}].name`);
				if (npc.occupation !== undefined && npc.occupation !== null) needString(m, npc.occupation, `npcs[${i}].occupation`);
				return npc;
			}),
		]);
		return { articles: plain(generateSettlementNotices(id, name, npcs)) };
	},

	// Where a pick-up is put down (PL.native-pickup-settle, U91(2); core's
	// PL.pickup-placement, U89(3)). Stateless, one core function each, answering
	// the shape core's corpus runner (`runPickupPlacementOp`) records. Metres on
	// core's ground plane `(x, z)`, heights `y`; a binding maps its own frame in
	// (`props.contract`'s `props-pickup-placement.frames`; Unreal: its (X, Y) ÷ 100
	// as (x, z), its forward as `axis` unmirrored, its Z ÷ 100 as y). A refusal
	// (`bad-spot`, `no-clear-spot`) is a VALUE `{ ok: false, code }`; the rows'
	// own errors are `[invalid-input]` for a field of the wrong JSON type.

	/**
	 * `props.pickups.settle { spot, groundY?, settled?, obstacles?, roads?,
	 * walkable?, clearance?, search? }` → core's `settlePickup`: `{ ok: true, at,
	 * moved, shiftM, ring, clearanceM, nearest, authored, approach }`, or `{ ok:
	 * false, code: 'no-clear-spot', clearest, authored, approach }` (`clearest` is
	 * where an engine that still draws the pick-up draws it), or `{ ok: false,
	 * code: 'bad-spot' }`. `walkable` is the walkable ground as areas (absent:
	 * everywhere; empty: nowhere); core's `isWalkable` callback has no row.
	 */
	'props.pickups.settle': (args) => {
		const input = coded('invalid-input', () => pickupWorldOf('props.pickups.settle', args));
		return plain(settlePickup(input));
	},

	/**
	 * `props.pickups.sequence { pickups: [{ spot, groundY? }], obstacles?, roads?,
	 * walkable?, clearance?, search? }` → `{ placements }` — core's
	 * `settlePickups`: each settled in order, kept clear of those before it (a
	 * refused one where its `clearest` is; a `bad-spot` one nowhere).
	 */
	'props.pickups.sequence': (args) => {
		const input = coded('invalid-input', () => pickupWorldOf('props.pickups.sequence', args));
		return plain(settlePickups(input));
	},

	/**
	 * `props.pickups.clearance { spot, groundY?, settled?, obstacles?, roads?,
	 * clearance? }` → core's `pickupClearance`: `{ ok: true, clearanceM, nearest:
	 * { kind, index } | null }` (`clearanceM >= 0` is clear) or `{ ok: false,
	 * code: 'bad-spot' }`. A binding reads `ok` before `clearanceM`.
	 */
	'props.pickups.clearance': (args) => {
		const input = coded('invalid-input', () => pickupWorldOf('props.pickups.clearance', args));
		return plain(pickupClearance(input));
	},

	/**
	 * `props.pickups.pattern { search? }` → `{ rings: [{ radiusM, points }] }` —
	 * core's `pickupSearchPattern`: the rings the search walks out on.
	 */
	'props.pickups.pattern': (args) => {
		const search = coded('invalid-input', () => optObject('props.pickups.pattern', args.search, 'search'));
		return { rings: plain(pickupSearchPattern(search)) };
	},

	/**
	 * `props.pickups.ring { ring, search? }` → `{ points: [{ x, z }] }` — core's
	 * `pickupSearchRing`: ring `ring`'s (1-based) offsets from the authored spot,
	 * in the order tried, from +x toward +z (none past the search).
	 */
	'props.pickups.ring': (args) => {
		const m = 'props.pickups.ring';
		const [ring, search] = coded('invalid-input', () => [needNumber(m, args.ring, 'ring'), optObject(m, args.search, 'search')]);
		return { points: plain(pickupSearchRing(ring, search)) };
	},

	// What the interact key does by a prop (PL.native-interact-target, U94(3);
	// core's PL.examine-props, U49(3)). Stateless, one core function each,
	// answering what core's function answers (the shape its corpus runner
	// records). Metres on core's ground plane `(x, z)`; a binding maps its own
	// frame in (Unreal: its (X, Y) ÷ 100 as (x, z), as for `props.pickups.*`). A
	// refusal (`bad_position`, `not_offered`) is a VALUE `{ ok: false, refusal }`;
	// the rows' own errors are `[invalid-input]` for a field of the wrong JSON type.
	// The board is core's `InteractBoard` `{ host, name? }`: the host prop from
	// `props.interactables.host` and the settlement's name, which a binding works
	// out once per settlement and sends with each call.

	/**
	 * `props.interactables.target { at, panel?, villager?, pickups?, containers?,
	 * buildings?, props?, board?, ranges?, aboard?, vehicles?, nodes?, hotspots?,
	 * actionTable?, busy?, now?, interior? }` → core's `interactTarget`: `{ ok:
	 * true, target: { action, kind, id, prompt, distance } | null }` or `{ ok:
	 * false, refusal: { code: 'bad_position', field: 'at' } }`. The ONE thing a
	 * press of E acts on: an open props `panel` closes (`close_panel`); else the
	 * nearest ACTION in its range — `talk` the `villager` the host would talk to,
	 * `pick_up` a pick-up not `taken`, `open_container`, `open_board` (the board's
	 * host prop), `enter` a door that prompts (`doorPrompt` over `buildings`) —
	 * ties going talk, pick-up, container, board, door, then the first listed;
	 * only with no action in range the nearest `read_sign` or `examine` prop.
	 * `prompt` is the words after the key glyph ("Talk to Ada", "Read the sign").
	 * `ranges` overrides any of `props.contract`'s `rangesM` for this call.
	 * A game that runs the vehicles pack also states `aboard` (E gets off it, `get_off`,
	 * second only to an open panel) and `vehicles` (`board` the nearest, only when
	 * nothing else is in range; core's PL.core-vehicle-rules); one that runs the
	 * gathering pack states `nodes` (`gather`), `hotspots` (`perform`, prompted from
	 * `actionTable`, core's defaults when absent), `busy` and `now` (core's
	 * PL.core-gather-reach-tier: both rows in the actions tier after `enter`). Absent,
	 * nothing above changes; `props.contract` states the tiers and ranges.
	 * Inside an interior (core's PL.core-interior-interact-target), `interior` is the
	 * record the host writes into `currentState.interiorState` plus that interior's
	 * reachable `containers`, and `at` is in the interior's frame: only an open panel,
	 * those containers and the interior's `exit` are candidates (`interiorActions`),
	 * each only from its own floor (`floorBandM`). `at` is sent as given: a stand
	 * with no `y` is read on every floor (`props.interactables.contract`'s
	 * `standWithoutY`).
	 */
	'props.interactables.target': (args) => {
		const [input, ranges] = coded('invalid-input', () => interactInputOf('props.interactables.target', args));
		return plain(interactTarget(input, ranges));
	},

	/**
	 * `props.interactables.examinePick { objects, at }` → `{ pick }` — core's
	 * `examinePick` (`language-learning/prompt-selector`): the language world's pick
	 * for one E press, the nearest object with a non-empty `role` within
	 * `props.contract`'s `examineRangeM` (5 m) of `at` on the ground plane (compared
	 * squared, `<=`; the first listed on a tie), as the object was sent, or null.
	 * `objects` are core's `WorldObjectIn` (`{ id, role, name?, position: { x, z },
	 * translations?, sign? }`; absent or null: none); `at` a point with numeric `x` and `z` (a `y` is not
	 * read). The reach is core's and is not a parameter: a target's `ranges` never
	 * reach it.
	 */
	'props.interactables.examinePick': (args) => {
		const m = 'props.interactables.examinePick';
		const [objects, at] = coded('invalid-input', () => examineArgsOf(m, args));
		return { pick: plain(examinePick(objects, at) ?? null) };
	},

	/**
	 * `props.interactables.press { target, pick }` → core's `resolveInteractPress`:
	 * the ONE object an E press acts on (core's PL.core-interact-pick-precedence,
	 * U118(4)), `{ source: 'interactables'|'examine'|null, id, target, pick,
	 * shadowed }`. `target` is this press's `props.interactables.target` answer's
	 * `target` (or null); `pick` its `props.interactables.examinePick` answer (or
	 * null). The target wins whenever there is one; then `pick` is the same object
	 * (`{ id, role }`) when it names the target's id, else null with the pick under
	 * `shadowed` (it raises nothing this press). No target: the pick acts (`source`
	 * examine; the host hands it to `promptOnPick`). Neither: every field null. A
	 * target or pick with no non-empty id counts as none. Order, as core's corpus
	 * runner composes it: target, then (when the target is not refused) the pick,
	 * then this row.
	 */
	'props.interactables.press': (args) => {
		const m = 'props.interactables.press';
		coded('invalid-input', () => {
			optObject(m, args.target, 'target');
			optObject(m, args.pick, 'pick');
		});
		return plain(resolveInteractPress(args.target ?? null, args.pick ?? null));
	},

	/**
	 * `props.interactables.interact { prop, board? }` → core's `interactWithProp`:
	 * what pressing E on a stated prop says and raises — `{ ok: true, action,
	 * line, events }` (`read_sign`: "The sign reads: X" or "The sign is blank.",
	 * one `sign_read`; `examine`: "You examine the <noun>[: <text>].", one
	 * `object_examined`; `open_board`: line null, no event, the board's model
	 * takes over) or `{ ok: false, refusal: { code: 'not_offered', field:
	 * 'archetype', reason } }`. The host raises the events on its bus.
	 */
	'props.interactables.interact': (args) => {
		const [prop, board] = coded('invalid-input', () => statedPropOf('props.interactables.interact', args));
		return plain(interactWithProp(prop, board));
	},

	/**
	 * `props.interactables.meaning { prop, board? }` → core's `propInteraction`:
	 * a stated prop's one meaning and its prompt, `{ id, action: open_board |
	 * read_sign | examine, noun, prompt, text }`, or `{ id, action: null, reason:
	 * built_fabric | no_archetype }` (not offered: walls, fences, a prop with no
	 * archetype).
	 */
	'props.interactables.meaning': (args) => {
		const [prop, board] = coded('invalid-input', () => statedPropOf('props.interactables.meaning', args));
		return plain(propInteraction(prop, board));
	},

	/**
	 * `props.interactables.host { props, settlement }` → `{ host }` — core's
	 * `noticeBoardHost`: the prop the settlement's notice board is posted on (of
	 * the offered signs that state no other settlement, the nearest to the
	 * settlement's `position`, the first listed on a tie), or null (no board).
	 * The board a binding then sends is `{ host, name: <the settlement's name> }`.
	 */
	'props.interactables.host': (args) => {
		const m = 'props.interactables.host';
		const [props, settlement] = coded('invalid-input', () => [
			optArrayValue(m, args.props, 'props') ?? [],
			optObject(m, args.settlement, 'settlement') ?? null,
		]);
		return { host: plain(noticeBoardHost(props, settlement)) };
	},

	/**
	 * `props.interactables.noun { archetype }` → `{ noun }` — core's `propNoun`:
	 * what a prop is called from its archetype (`prop.container.barrel` "barrel",
	 * `prop.furniture.stall.produce` "produce stall"; fewer than three segments,
	 * null or absent: "object").
	 */
	'props.interactables.noun': (args) => {
		const m = 'props.interactables.noun';
		const archetype = coded('invalid-input', () =>
			args.archetype === undefined || args.archetype === null ? null : needString(m, args.archetype, 'archetype'),
		);
		return { noun: propNoun(archetype) };
	},

	// Where a world vehicle is parked (PL.native-vehicle-rows, U128, U115; core's
	// PL.core-vehicle-rules, U106(3), U49(3)). Stateless, one core function each,
	// answering what core's function answers (the shape its corpus runner,
	// `runVehiclePlacementOp`, records: ops park, pass and probes). Metres on core's ground
	// plane `(x, z)`, heights `y`, angles from +x toward +z; a binding maps its own frame
	// in (Unreal: its (X, Y) ÷ 100 as core (z, x) since B9.unreal.core-handedness, its
	// Z ÷ 100 as y) and states its street, footprints and statics as areas (core's
	// `isStreet` / `isOpen` callbacks cannot cross this ABI, so they have no row). A
	// refusal (`no-open-spot`, `bad-place`) is a VALUE `{ ok: false, code, … }`; the
	// rows' own errors are `[invalid-input]` for a member of a JSON type core cannot read.

	/** `props.vehicle.contract` → `{ constants, names, refusals, tiers, deviations }` — core's VEHICLE_PARK_* constants keyed as its corpus contract keys them, the name each is exported under, VEHICLE_PARKING_REFUSALS, VEHICLE_PARK_TIERS and VEHICLE_PARKING_DEVIATIONS. */
	'props.vehicle.contract': () => vehicleParkingContract(),

	/**
	 * `props.vehicle.park { place, groundY?, streets?, buildings?, statics?, slots?,
	 * interactables? }` → core's `parkVehicle`: `{ ok: true, at, tier, ringM, heading,
	 * distanceM, misses: { street, closed, interactable, slot } }`, or `{ ok: false, code:
	 * 'no-open-spot', at, onStreet, distanceM, misses }` (`at` is where an engine that still
	 * draws the vehicle draws it), or `{ ok: false, code: 'bad-place' }`. `streets` absent is
	 * the street everywhere, `[]` nowhere; each footprint is a box (`at`, `half`, `axis`) or
	 * a circle (`at`, `radius`), a static with an optional height band (`yMin`, `yMax`).
	 * Called once per world vehicle nobody drives, at its registry location's place, at
	 * world start and after every load (core's `docs/traversal-systems.md` §9).
	 */
	'props.vehicle.park': (args) => {
		const input = coded('invalid-input', () => vehicleParkingInputOf('props.vehicle.park', args));
		return plain(parkVehicle(input));
	},

	/**
	 * `props.vehicle.pass { vehicles: [{ id, input }] }` → `{ vehicles: [{ id, parking }] }` — core's
	 * `parkVehicles` (PL.core-vehicle-parking-statements): one pass over a world's vehicles in the order listed,
	 * each `input` read as `props.vehicle.park`'s, and each vehicle placed (or still drawn after `no-open-spot`)
	 * added to the next ones' `parked`, so no two stand closer than `vehicleClearM`. An `id` that is not a string
	 * is answered as `''`, as core answers it. Called once per pass, where an engine would call
	 * `props.vehicle.park` once per vehicle.
	 */
	'props.vehicle.pass': (args) => {
		const m = 'props.vehicle.pass';
		const vehicles = coded('invalid-input', () => {
			needArray(m, args.vehicles, 'vehicles');
			return args.vehicles.map((v, i) => {
				if (v === null || typeof v !== 'object' || Array.isArray(v)) throw refuse(m, `\`vehicles[${i}]\` must be an object`);
				if (v.input === undefined) return v; // core reads an absent input as {}: a bad-place refusal
				if (v.input === null || typeof v.input !== 'object' || Array.isArray(v.input)) throw refuse(m, `\`vehicles[${i}].input\` must be an object`);
				return { ...v, input: vehicleParkingInputOf(m, v.input) };
			});
		});
		return { vehicles: plain(parkVehicles(vehicles)) };
	},

	/**
	 * `props.vehicle.streetProbes { at, radiusM }` → `{ points: [{ x, z }] }` — core's
	 * `vehicleStreetProbes`: the street search's probe points round `at`, nearest first
	 * (the point, then rings 0.75 m apart out to `radiusM`, eight ways round, odd rings
	 * turned half a step). The points a parking spot is snapped to and the fallback walks.
	 */
	'props.vehicle.streetProbes': (args) => {
		const m = 'props.vehicle.streetProbes';
		coded('invalid-input', () => declared(m, args, 'args', [['at', tObj(VEHICLE_POINT), REQ], ['radiusM', tNum, REQ]]));
		return { points: plain(vehicleStreetProbes(args.at, args.radiusM)) };
	},

	/**
	 * `inventory.create { player? }` → `{ session, view }` — the inventory panel's
	 * `InventoryViewModel` (`ui/inventory-model`, moved into core from Babylon by
	 * P6.core) over a `currentState.player` slice `{ gold, inventory }` (absent:
	 * an empty pack). view: `{ filter, counts: { total, shown }, gold, rows,
	 * equipment: { weapon, armor, accessory } (the equipped item's id or null),
	 * save: { gold, inventory } }` — the state core's inventory corpus records.
	 * Not `ui.trade`: that row is core's `TradeModel` (moving stock between the
	 * pack, a container and a merchant over the same slice); this is the panel.
	 */
	'inventory.create': (args) => {
		const m = 'inventory.create';
		const player = coded('invalid-input', () => inventorySliceOf(m, args.player, 'player'));
		const model = InventoryViewModel.fromSaveState(player);
		return { session: openSession('inventory', { model }), view: inventoryView(model) };
	},

	/**
	 * `inventory.apply { session, ops }` → `{ results, view }`. ops (core's corpus
	 * steps, then three a game needs): `add { item }` · `remove { item, quantity? }`
	 * · `filter { filter }` (an unknown key is ignored) · `toggle { group }` ·
	 * `set_gold`/`add_gold`/`remove_gold { amount }` (null is a non-finite amount) ·
	 * `equip_flag { item, equipped }` (writes `equipped` on the stored item, as a
	 * host's equip handler does) · `get { item }` → the stored item or null ·
	 * `items` → every stored item, insertion order, as `{ id, name, item }` ·
	 * `load { player }` (replace the store from a save slice) · `clear`.
	 */
	'inventory.apply': async (args) => {
		const m = 'inventory.apply';
		const s = session(m, args, 'inventory');
		const results = await applyOps(m, s, args, inventoryOps(m));
		return { results, view: inventoryView(s.model) };
	},

	// ── quests (P3) ─────────────────────────────────────────────────────────────

	/**
	 * `quest.completion.create { quests? }` → `{ session, view }` — core's
	 * `QuestCompletionEngine`, the objective-progress decision layer.
	 */
	'quest.completion.create': (args) => {
		const m = 'quest.completion.create';
		const events = [];
		const engine = new QuestCompletionEngine();
		engine.setOnObjectiveCompleted((questId, objectiveId) => events.push({ type: 'objectiveCompleted', questId, objectiveId }));
		engine.setOnObjectiveProgress((questId, objectiveId, current, required, objectiveType) =>
			events.push({ type: 'objectiveProgress', questId, objectiveId, current, required, objectiveType }),
		);
		engine.setOnQuestCompleted((questId) => events.push({ type: 'questCompleted', questId }));
		engine.setOnPronunciationFeedback((questId, objectiveId, feedback) =>
			events.push({ type: 'pronunciationFeedback', questId, objectiveId, feedback }),
		);
		for (const quest of args.quests === undefined || args.quests === null ? [] : needArray(m, args.quests, 'quests')) {
			engine.addQuest(plain(needObject(m, quest, 'quest')));
		}
		return { session: openSession('quest.completion', { engine, events }), view: completionView(engine) };
	},

	/**
	 * `quest.completion.apply { session, ops }` → `{ results, events, view }`.
	 * ops: `addQuest { quest }` · `removeQuest { questId }` · `clear` ·
	 * `trackEvent { event }` (core's `CompletionEvent` union) ·
	 * `handleGameEvent { event }` → objectives affected (core's declarative
	 * quest-action mapping) · `completeObjective { questId, objectiveId }` → bool ·
	 * `trackByTrigger { trigger, questId? }` · `revealHint { questId,
	 * objectiveId }` → hint text | null · `checkTimedObjectives` → expiry
	 * messages (reads the wall clock: objectives' `startedAt` is epoch ms) ·
	 * `restoreObjectiveStates { states }`.
	 * events: what core's callbacks reported during these ops, in order —
	 * `objectiveCompleted`, `objectiveProgress`, `questCompleted`,
	 * `pronunciationFeedback`.
	 */
	'quest.completion.apply': async (args) => {
		const m = 'quest.completion.apply';
		const s = session(m, args, 'quest.completion');
		s.events.length = 0;
		const questId = (op) => needString(m, op.questId, 'questId');
		const results = await applyOps(m, s, args, {
			addQuest: ({ engine }, op) => engine.addQuest(plain(needObject(m, op.quest, 'quest'))),
			removeQuest: ({ engine }, op) => engine.removeQuest(questId(op)),
			clear: ({ engine }) => engine.clear(),
			trackEvent: ({ engine }, op) => {
				needString(m, needObject(m, op.event, 'event').type, 'event.type');
				return engine.trackEvent(op.event);
			},
			handleGameEvent: ({ engine }, op) => {
				needString(m, needObject(m, op.event, 'event').type, 'event.type');
				return engine.handleGameEvent(op.event);
			},
			completeObjective: ({ engine }, op) => engine.completeObjective(questId(op), needString(m, op.objectiveId, 'objectiveId')),
			trackByTrigger: ({ engine }, op) =>
				engine.trackByTrigger(needString(m, op.trigger, 'trigger'), op.questId === undefined ? undefined : questId(op)),
			revealHint: ({ engine }, op) => engine.revealHint(questId(op), needString(m, op.objectiveId, 'objectiveId')),
			checkTimedObjectives: ({ engine }) => engine.checkTimedObjectives(),
			restoreObjectiveStates: ({ engine }, op) => engine.restoreObjectiveStates(needObject(m, op.states, 'states')),
		});
		const events = s.events.splice(0, s.events.length);
		return { results, events: plain(events), view: completionView(s.engine) };
	},

	/**
	 * `quest.markers { quests, npcs?, surface?, activeObjectiveNpcId?,
	 * readyToTurnIn? }` — core's `QuestMarkerService`: which marker each NPC gets
	 * (`selectNpcMarker`), which objective locations get one
	 * (`selectLocationMarker`, every objective of every quest), on the `world` or
	 * `minimap` surface. `readyToTurnIn` lists the quest ids the host's completion
	 * check says are done (core takes that check as a callback). result:
	 * `{ hasActiveQuest, npcs: [{ id, kind, style }], locations: [{ questId,
	 * objectiveIndex, objectiveId, kind, style }], styles }` — `kind`/`style` are
	 * null where no marker shows.
	 */
	'quest.markers': (args) => {
		const m = 'quest.markers';
		const quests = needArray(m, args.quests, 'quests');
		const surface = args.surface === undefined ? 'world' : oneOf(m, args.surface, ['world', 'minimap'], 'surface');
		const ready = args.readyToTurnIn === undefined || args.readyToTurnIn === null
			? null
			: new Set(needArray(m, args.readyToTurnIn, 'readyToTurnIn').map(String));
		const context = {
			quests,
			activeObjectiveNpcId: args.activeObjectiveNpcId ?? null,
			questCompletionChecker: ready === null ? null : (id) => ready.has(id),
		};
		const style = (kind) => (kind === null ? null : MARKER_STYLES[kind]);
		const npcs = (args.npcs === undefined || args.npcs === null ? [] : needArray(m, args.npcs, 'npcs')).map((npc) => {
			needString(m, needObject(m, npc, 'npc').id, 'npc.id');
			const kind = selectNpcMarker(npc, context, surface);
			return { id: npc.id, kind, style: style(kind) };
		});
		const locations = [];
		for (const quest of quests) {
			const objectives = Array.isArray(quest && quest.objectives) ? quest.objectives : [];
			objectives.forEach((objective, objectiveIndex) => {
				const kind = selectLocationMarker(quest, objective, context, surface);
				locations.push({
					questId: quest.id,
					objectiveIndex,
					objectiveId: objective && objective.id !== undefined ? objective.id : null,
					kind,
					style: style(kind),
				});
			});
		}
		return { hasActiveQuest: hasActiveQuest(quests), npcs, locations, styles: MARKER_STYLES };
	},

	/**
	 * `quest.minimapMarkers { quests, resolvedPositions?, namedLocations?,
	 * activeObjectiveNpcId? }` → `{ markers }` — core's `extractObjectiveMarkers`:
	 * one marker per active quest's current objective. The two position tables are
	 * JSON objects keyed as core keys its Maps (`<questId>_obj_<index>`; location
	 * atoms).
	 */
	'quest.minimapMarkers': (args) => {
		const m = 'quest.minimapMarkers';
		return {
			markers: extractObjectiveMarkers(
				needArray(m, args.quests, 'quests'),
				mapOf(m, args.resolvedPositions, 'resolvedPositions'),
				mapOf(m, args.namedLocations, 'namedLocations'),
				args.activeObjectiveNpcId ?? null,
			),
		};
	},

	/**
	 * `quest.waypoints { quest, player, forwardAngle?, buildings?, npcBuildingMap?,
	 * npcPositions? }` — core's `DynamicQuestWaypointDirector`: where each
	 * incomplete objective points (`resolveWaypoints`), each one's distance fade
	 * (`getDistanceAlpha`), and the HUD compass to the nearest (`getCompassData`,
	 * angle in radians relative to `forwardAngle`; null when nothing resolved).
	 * `buildings` is an ARRAY of `{ id, position, metadata }` because core walks
	 * them in order and picks the first match; `npcBuildingMap` is `{ npcId:
	 * buildingId }`. result: `{ waypoints: [{ objectiveId, objectiveType,
	 * position, label?, alpha }], compass }`.
	 */
	'quest.waypoints': (args) => {
		const m = 'quest.waypoints';
		const quest = needObject(m, args.quest, 'quest');
		const player = needObject(m, args.player, 'player');
		const buildings = new Map();
		for (const b of args.buildings === undefined || args.buildings === null ? [] : needArray(m, args.buildings, 'buildings')) {
			needObject(m, b, 'building');
			buildings.set(needString(m, b.id, 'building.id'), { position: b.position, metadata: b.metadata ?? null });
		}
		const director = new DynamicQuestWaypointDirector();
		const npcPositions = args.npcPositions === undefined || args.npcPositions === null ? [] : needArray(m, args.npcPositions, 'npcPositions');
		const waypoints = director.resolveWaypoints(quest, buildings, mapOf(m, args.npcBuildingMap, 'npcBuildingMap'), npcPositions, player);
		const forward = args.forwardAngle === undefined || args.forwardAngle === null ? 0 : needNumber(m, args.forwardAngle, 'forwardAngle');
		return {
			waypoints: waypoints.map((wp) => ({ ...wp, alpha: director.getDistanceAlpha(player, wp.position) })),
			compass: director.getCompassData(waypoints, player, forward),
		};
	},

	// ── the quest lifecycle (P3.core; PL.native-quest-lifecycle-rows, U143(2)) ──
	// Core's `createQuestLifecycle` and `QuestLifecycle` (`quests/quest-lifecycle`): one quest
	// set, one player, a sequence of steps; core decides what follows and answers with the
	// quest state and the fact deltas the step caused. Every refusal core states (a malformed
	// set when the session opens, a step it will not take) is core's VALUE
	// `{ ok: false, refusal: { code, field } }`, never a row error.

	/**
	 * `quest.lifecycle.contract {}` → `{ statuses, ops, hostEventDispatch, refusalCodes,
	 * defaultPlayer, predicates, criteriaTypes }`: core's exported tables
	 * (`QUEST_LIFECYCLE_STATUSES`, `QUEST_LIFECYCLE_OPS`, `QUEST_HOST_EVENT_DISPATCH`,
	 * `QUEST_LIFECYCLE_REFUSALS`, `DEFAULT_QUEST_PLAYER`, `QUEST_LIFECYCLE_PREDICATES`,
	 * `QUEST_COMPLETION_CRITERIA_TYPES`), as core's corpus states them.
	 */
	'quest.lifecycle.contract': () => ({
		statuses: [...QUEST_LIFECYCLE_STATUSES],
		ops: [...QUEST_LIFECYCLE_OPS],
		hostEventDispatch: plain(QUEST_HOST_EVENT_DISPATCH),
		refusalCodes: [...QUEST_LIFECYCLE_REFUSALS],
		defaultPlayer: DEFAULT_QUEST_PLAYER,
		predicates: [...QUEST_LIFECYCLE_PREDICATES],
		criteriaTypes: [...QUEST_COMPLETION_CRITERIA_TYPES],
	}),

	/**
	 * `quest.lifecycle.create { quests, player? }` → `{ ok: true, session, state, facts }`, or
	 * core's refusal `{ ok: false, refusal: { code, field } }` (and no session): core's
	 * `createQuestLifecycle`. `quests` are the quest set's records (`QuestIR` fields: `id`,
	 * `status`, `objectives`, `prerequisiteQuestIds`, `activatesQuestIds`,
	 * `assignedByCharacterId`, `experienceReward`, `itemRewards`, `completionCriteria`,
	 * `completedAtMs`); `player` is the atom every fact names (default `player`). `state` is
	 * quest → `{ status, done, progress, offeredBy?, criteria?, completedAtMs? }` in input order;
	 * `facts` the fact set, `[{ predicate, args }]`, in its stated order.
	 * The row refuses `[invalid-input]` only a set core would TAKE and then misread or throw on
	 * (`objectives` not a list; `prerequisiteQuestIds`/`activatesQuestIds` not lists of strings;
	 * `assignedByCharacterId` not a string; `experienceReward` not a finite number; `itemRewards`
	 * not `[{ itemId, quantity, name? }]`; each may be absent or null): when core refuses the same
	 * set itself, core's value is the answer.
	 */
	'quest.lifecycle.create': (args) => {
		const m = 'quest.lifecycle.create';
		const opened = lifecycleOpen(m, args);
		if (!opened.ok) return plain(opened);
		const lifecycle = opened.session;
		return {
			ok: true,
			session: openSession('quest.lifecycle', { lifecycle }),
			state: plain(lifecycle.state()),
			facts: plain(lifecycle.facts()),
		};
	},

	/**
	 * `quest.lifecycle.apply { session, ops }` → `{ results, state }`. Each op is one of core's
	 * steps, given to core's `step` exactly as sent: `offer { quest, npc }` · `accept { quest }`
	 * · `talk_to { npc }` · `reach { location, name? }` · `pick_up { item, count? }` · `deliver
	 * { npc, item }` · `read { text, title? }` · `find_clue { clue, category?, source? }` ·
	 * `find_text { text, title?, category? }` · `read_sign { sign }` · `use_word { word, correct
	 * }` · `pronounce { phrase, score, passed }` · `identify { object }` · `answer_listening {
	 * quest, passed }` · `use_grammar { correct }`, each with an optional `atMs` (the host's
	 * time for it, whole ms from 0: it stamps `completedAtMs` on each quest the step completes).
	 * Each result is core's: `{ ok: true, deltas: [{ op: assert|retract, predicate, args }],
	 * completed: [quest], opened: [{ quest, status }] }` or `{ ok: false, refusal: { code,
	 * field } }` (an op core does not know is its `unknown_op` VALUE; a refused step changes
	 * nothing). `state` is the state after the last op, as `create` answers it.
	 */
	'quest.lifecycle.apply': async (args) => {
		const m = 'quest.lifecycle.apply';
		const s = session(m, args, 'quest.lifecycle');
		const results = await applySteps(m, s, args, ({ lifecycle }, op) => plain(lifecycle.step(op)));
		return { results, state: plain(s.lifecycle.state()) };
	},

	/** `quest.lifecycle.facts { session }` → `{ facts }`: core's fact set now, in its stated order (what a save keeps). */
	'quest.lifecycle.facts': (args) => {
		const s = session('quest.lifecycle.facts', args, 'quest.lifecycle');
		return { facts: plain(s.lifecycle.facts()) };
	},

	/**
	 * `quest.lifecycle.quests { session }` → `{ quests }`: core's `quests()`, every quest with its
	 * current `status`, its objective records as the completion engine keeps them (types
	 * normalised, counters and ledgers written) and `completedAtMs` once it has one: the records
	 * `quest.markers`, `quest.waypoints` and a learning history read.
	 */
	'quest.lifecycle.quests': (args) => {
		const s = session('quest.lifecycle.quests', args, 'quest.lifecycle');
		return { quests: plain(s.lifecycle.quests()) };
	},

	// ── world: clock and weather (P4) ───────────────────────────────────────────

	/**
	 * `clock.create { msPerGameHour?, startHour?, startMinute?, startDay?, state? }`
	 * → `{ session, view }` — core's `GameTimeManager`. `state` (a saved
	 * `GameTimeState`) is restored after construction.
	 */
	'clock.create': (args) => {
		const m = 'clock.create';
		const options = {};
		for (const key of ['msPerGameHour', 'startHour', 'startMinute', 'startDay']) {
			const v = optNumber(m, args[key], key);
			if (v !== undefined) options[key] = v;
		}
		const events = [];
		const clock = new GameTimeManager(options);
		clock.setEventBus({ emit: (event) => events.push(event) });
		if (args.state !== undefined && args.state !== null) clock.restoreState(needObject(m, args.state, 'state'));
		return { session: openSession('clock', { clock, events }), view: clockView(clock) };
	},

	/**
	 * `clock.apply { session, ops }` → `{ results, events, view }`.
	 * ops: `update { deltaMs }` (real milliseconds since the last update — call at
	 * event rate, never per frame) · `advanceHours { hours }` · `setTime { hour,
	 * minute?, day? }` · `pause` · `resume` · `setTimeScale { scale }` ·
	 * `setMsPerGameHour { ms }` · `restoreState { state }`.
	 * events: core's `hour_changed`, `day_changed`, `time_of_day_changed` in order.
	 * view: `{ state, timeOfDay, fractionalHour, timeString, isDaytime,
	 * realSecondsPerGameHour }`.
	 */
	'clock.apply': async (args) => {
		const m = 'clock.apply';
		const s = session(m, args, 'clock');
		s.events.length = 0;
		const results = await applyOps(m, s, args, {
			update: ({ clock }, op) => {
				const ms = needNumber(m, op.deltaMs, 'deltaMs');
				if (ms < 0) throw refuse(m, '`deltaMs` must not be negative');
				return clock.update(ms);
			},
			advanceHours: ({ clock }, op) => clock.advanceHours(needNumber(m, op.hours, 'hours')),
			setTime: ({ clock }, op) =>
				clock.setTime(needNumber(m, op.hour, 'hour'), optNumber(m, op.minute, 'minute') ?? 0, optNumber(m, op.day, 'day')),
			pause: ({ clock }) => clock.pause(),
			resume: ({ clock }) => clock.resume(),
			setTimeScale: ({ clock }, op) => clock.setTimeScale(needNumber(m, op.scale, 'scale')),
			setMsPerGameHour: ({ clock }, op) => clock.setMsPerGameHour(needNumber(m, op.ms, 'ms')),
			restoreState: ({ clock }, op) => clock.restoreState(needObject(m, op.state, 'state')),
		});
		const events = s.events.splice(0, s.events.length);
		return { results, events, view: clockView(s.clock) };
	},

	/**
	 * `weather.climate { weather, tuning? }` → `{ climate, climateFacts, issues }` —
	 * core's `climateFromIR` over a World IR's `weather` block, the authored facts
	 * (`weatherClimateFacts`) and the authoring problems (`weatherIssues`).
	 */
	'weather.climate': (args) => {
		const climate = climateOf('weather.climate', args);
		return { climate, climateFacts: weatherClimateFacts(climate), issues: weatherIssues(climate) };
	},

	/**
	 * `weather.run { weather | climate, seed, from, throughDay }` → `{ steps,
	 * final }` — core's seeded progression (`runWeather`) as
	 * `conformance/weather/progression.json` records it: every day from `from`
	 * (null = a fresh world, day -1) through `throughDay`, each with its view and
	 * its fact delta. Pure; for a playthrough use a `weather.create` session.
	 */
	'weather.run': (args) => {
		const m = 'weather.run';
		const climate = climateOf(m, args);
		const seed = typeof args.seed === 'number' ? args.seed : needString(m, args.seed, 'seed');
		const from = args.from === undefined || args.from === null ? null : needObject(m, args.from, 'from');
		return weatherRunSteps(climate, seed, from, needNumber(m, args.throughDay, 'throughDay'));
	},

	/**
	 * `weather.create { weather, seed?, tuning?, state? }` → `{ session, …view }` —
	 * core's `WeatherDirector` for one playthrough; `state` restores a saved sky
	 * (silently, as core does).
	 */
	'weather.create': (args) => {
		const m = 'weather.create';
		const writes = [];
		const events = [];
		const config = {
			weather: args.weather === undefined || args.weather === null ? null : needObject(m, args.weather, 'weather'),
			engine: recordingKb(writes),
			eventBus: { emit: (event) => events.push(event) },
		};
		if (args.seed !== undefined && args.seed !== null) {
			config.seed = typeof args.seed === 'number' ? args.seed : needString(m, args.seed, 'seed');
		}
		if (args.tuning !== undefined && args.tuning !== null) config.tuning = needObject(m, args.tuning, 'tuning');
		const director = new WeatherDirector(config);
		if (args.state !== undefined) director.restore(args.state === null ? null : needObject(m, args.state, 'state'));
		return { session: openSession('weather', { director, writes, events }), ...weatherSessionView(director) };
	},

	/**
	 * `weather.apply { session, ops }` → `{ results, writes, events, state, view,
	 * issues }`.
	 * ops: `advanceTo { day }` → core's `WeatherAdvance` · `impose { condition }` →
	 * imposed · `restore { state }` · `publishClimate` → facts written ·
	 * `publishState` → facts written.
	 * writes: the KB writes core made, in order (`{ op: 'assert'|'retract', fact }`,
	 * no trailing period) — apply them to the host KB verbatim. events: core's
	 * `weather_changed`.
	 */
	'weather.apply': async (args) => {
		const m = 'weather.apply';
		const s = session(m, args, 'weather');
		s.writes.length = 0;
		s.events.length = 0;
		const results = await applyOps(m, s, args, {
			advanceTo: ({ director }, op) => director.advanceTo(needNumber(m, op.day, 'day')),
			impose: ({ director }, op) =>
				director.impose(op.condition === null ? null : needString(m, op.condition, 'condition')),
			restore: ({ director }, op) => director.restore(op.state === null ? null : needObject(m, op.state, 'state')),
			publishClimate: ({ director }) => director.publishClimate(),
			publishState: ({ director }) => director.publishState(),
		});
		const writes = s.writes.splice(0, s.writes.length);
		const events = s.events.splice(0, s.events.length);
		return { results: plain(results), writes, events, ...weatherSessionView(s.director) };
	},

	// ── genre and module activation (P9; track G's registry) ────────────────────

	/** `genre.registry` → `{ defaultGenre, ids, genres, cameraModes }` — core's 15-genre registry. */
	'genre.registry': () => ({
		defaultGenre: DEFAULT_GENRE_ID,
		ids: [...GENRE_IDS],
		genres: plain(getAllGenres()),
		cameraModes: [...CAMERA_MODES],
	}),

	/** `genre.resolve { genre }` → core's `resolveGenre` (an unknown genre is never silently rpg). */
	'genre.resolve': (args) => resolveGenre(args.genre),

	/** `genre.camera { value }` → `{ mode }` — core's `normalizeCameraMode` (null when none). */
	'genre.camera': (args) => ({ mode: normalizeCameraMode(args.value) }),

	/**
	 * `genre.resolveGame { recipe?, world? }` → core's `resolveGameGenre`: which
	 * settings, camera (decision X3), bundle and activation a game runs with. A
	 * recipe core cannot resolve is an ERROR whose last_error carries core's code:
	 * `GenreResolutionError: [<code>] …` (see "Errors" in README.md).
	 */
	'genre.resolveGame': (args) => resolveGameGenre({ recipe: args.recipe ?? null, world: args.world ?? null }),

	/** `genre.recipes` → `{ ids, bindings }` — core's recipe → genre bindings. */
	'genre.recipes': () => ({ ids: [...RECIPE_IDS], bindings: plain(RECIPE_GENRE_BINDINGS) }),

	// ── camera movement (P7; PL.native-camera-movement, U95(5)) ─────────────────
	// One row per op of core's `conformance/camera/movement.json`, each ONE core
	// function of `camera/movement-rules`: the args are a case's `input` and the
	// answer is in its `expected` shape. Core's metres in the IR's world frame
	// (left-handed, +Y up, yaw from +Z toward +X); nothing is converted or
	// mirrored here, the engine's import maps it. Core's refusals (`missing-view-yaw`,
	// `not-a-side-view`, `invalid-radius`, `invalid-move`, `invalid-walk`) are
	// VALUES `{ error }`; only a field of the wrong JSON type is an ERROR coded
	// `[invalid-input]` (`movementModeOf`, `movementFeetOf`).

	/** `camera.movement.contract` → `{ 'camera-movement': { modes, storeyM, gait, ground } }`. */
	'camera.movement.contract': () => movementContract(),

	/**
	 * `camera.movement.occluders { mode, feet, view?, solids?, exclude? }` → core's
	 * `sightOccluders`: `{ rule, pivot, lens, hidden: [{ id, atM }], unreadable }` —
	 * what the mode's lens hides this frame (`hide`: every solid on the sight line
	 * from the pivot to the lens, nearest first; `pull-in` and `none` hide
	 * nothing), or `{ error: 'missing-view-yaw' }` for a follow mode given no view
	 * yaw. `exclude` names solids never hidden (the player, the conversation partner).
	 */
	'camera.movement.occluders': (args) => {
		const m = 'camera.movement.occluders';
		const input = coded('invalid-input', () => {
			const exclude = optArrayValue(m, args.exclude, 'exclude') ?? [];
			exclude.forEach((id, i) => needString(m, id, `exclude[${i}]`));
			return {
				mode: movementModeOf(m, args.mode),
				feet: movementFeetOf(m, args.feet),
				view: optObject(m, args.view, 'view') ?? {},
				solids: movementSolidsOf(m, args.solids),
				exclude,
			};
		});
		return plain(sightOccluders(input));
	},

	/**
	 * `camera.movement.sideView { mode, feet, radiusM, solids? }` → core's
	 * `sideViewBlockers`: `{ depthZ, blockers: [{ id, xMin, xMax, bottomY, topY }],
	 * unreadable }` — the solids across the player's strip in a side view (plane
	 * `xy`), or `{ error: 'not-a-side-view' | 'invalid-radius' }`.
	 */
	'camera.movement.sideView': (args) => {
		const m = 'camera.movement.sideView';
		const input = coded('invalid-input', () => ({
			mode: movementModeOf(m, args.mode),
			feet: movementFeetOf(m, args.feet),
			radiusM: args.radiusM,
			solids: movementSolidsOf(m, args.solids),
		}));
		return plain(sideViewBlockers(input));
	},

	/**
	 * `camera.movement.buildingSolid { building }` → `{ solid }` — core's
	 * `buildingSolidOf`: a `BuildingIR`'s solid (its stated footprint about its
	 * position, turned by its rotation, `max(1, floor(floors)) × storeyM` tall), or
	 * null when the footprint, position or rotation is not stated (core never
	 * guesses a size). The building goes to core as is.
	 */
	'camera.movement.buildingSolid': (args) => ({ solid: plain(buildingSolidOf(args.building)) }),

	/**
	 * `camera.movement.move { mode, move: { forward, right }, viewYawDeg?, walkMps,
	 * running? }` → core's `playerMove`: `{ frame, plane, viewYawDeg, velocity,
	 * speedMps }` — the input clamped to length 1, turned into the mode's frame
	 * (`world`: forward +Z, right +X, whatever the view; `view`: along the view's
	 * yaw), the plane's component dropped, scaled by the walk and, running, by
	 * `gait.runOverWalk`; or `{ error: 'invalid-move' | 'invalid-walk' |
	 * 'missing-view-yaw' }`.
	 */
	'camera.movement.move': (args) => {
		const m = 'camera.movement.move';
		const input = coded('invalid-input', () => ({
			mode: movementModeOf(m, args.mode),
			move: args.move,
			viewYawDeg: args.viewYawDeg ?? null,
			walkMps: args.walkMps,
			running: optBoolean(m, args.running, 'running') === true,
		}));
		return plain(playerMove(input));
	},

	/** `camera.movement.slope { slopeDeg }` → `{ response }` — core's `slopeResponse` (`walk`, `slide`, `blocked`; null unreadable). */
	'camera.movement.slope': (args) => ({ response: slopeResponse(args.slopeDeg) }),

	/** `camera.movement.slopeAtRest { slopeDeg }` → `{ atRest }` — core's `slopeAtRest` (`stand`, `slideBack`; null unreadable). */
	'camera.movement.slopeAtRest': (args) => ({ atRest: slopeAtRest(args.slopeDeg) }),

	/** `camera.movement.step { riseM }` → `{ response }` — core's `stepResponse` (`none`, `step`, `blocked`; null unreadable). */
	'camera.movement.step': (args) => ({ response: stepResponse(args.riseM) }),

	// ── camera modes, the running camera and the control table (P7;
	// PL.native-camera-mode-rows, U241(2), U243(3)) ────────────────────────────
	// One row per op of core's `conformance/camera/modes.json`, each ONE core
	// function of `camera/camera-select`, `camera/camera-modes` or
	// `game-engine/logic/KeyboardMap`; the corpus's `session` op is a list of
	// events, which a host sends one at a time: `camera.session.start`, then one
	// `camera.session.step` per event with the state the last answer carried
	// (STATELESS: the host keeps the state, as `audio.stepFootsteps`'s does). Core
	// keeps no camera state in a save, so neither does any row. Core's answers are
	// VALUES — a note, a refusal, an `ignored` reason, a null action, and
	// `selectGame`'s `{ error }` for a recipe core cannot resolve; only a field of
	// the wrong JSON type is an ERROR coded `[invalid-input]`.

	/**
	 * `camera.modes.contract` → `{ 'camera-modes': { modes, bodyViews, photoMode,
	 * parameters, overrideFields, dialogueFraming, transition, controls } }` — the
	 * data tables of core's camera-modes contract.
	 */
	'camera.modes.contract': () => cameraModesContract(),

	/**
	 * `camera.modes.select { configMode, policy, worldPerspective?, worldPlayerCamera?,
	 * gameMode?, offered?, playerSetting? }` → `{ selection: { mode, startMode,
	 * decidedBy, source, offered, canToggle, notes } }` — core's `selectCamera`, over
	 * plain values: layer 1 the recipe's `genreConfig.cameraMode` (`configMode`; under
	 * `world-default` the world's `meta.cameraPerspective`, else its `player.camera`),
	 * layer 2 the game's own pick (`gameMode`), layer 3 the player's setting (`auto`
	 * or none keeps the start mode; a mode the game offers replaces it). `offered` is
	 * the modes the player may switch to (absent: the start mode's group, so a body
	 * view offers both body views and a genre view only itself).
	 */
	'camera.modes.select': (args) => {
		const m = 'camera.modes.select';
		const input = coded('invalid-input', () => ({
			configMode: args.configMode,
			policy: oneOf(m, args.policy, CAMERA_POLICIES, 'policy'),
			worldPerspective: cameraTextOf(m, args.worldPerspective, 'worldPerspective'),
			worldPlayerCamera: cameraTextOf(m, args.worldPlayerCamera, 'worldPlayerCamera'),
			...cameraLayersOf(m, args),
		}));
		return { selection: plain(selectCamera(input)) };
	},

	/**
	 * `camera.modes.selectGame { recipe?, world?, gameMode?, offered?, playerSetting? }`
	 * → `{ selection }` as `camera.modes.select`'s, or `{ error: <code> }` for a recipe
	 * core cannot resolve — core's `selectGameCamera`: `resolveGameGenre` decides
	 * layer 1 from the recipe and the world (its camera notes are carried), then the
	 * game's and the player's layers. Send the world's `meta` (its `genreConfig`,
	 * `cameraPerspective`) and `player.camera` only, never the whole World IR: those
	 * are all the camera reads.
	 */
	'camera.modes.selectGame': (args) => {
		const m = 'camera.modes.selectGame';
		const layers = coded('invalid-input', () => cameraLayersOf(m, args));
		try {
			return { selection: plain(selectGameCamera({ recipe: args.recipe ?? null, world: args.world ?? null, ...layers })) };
		} catch (err) {
			if (err instanceof GenreResolutionError) return { error: err.code };
			throw err;
		}
	},

	/**
	 * `camera.modes.parameters { mode, overrides? }` → `{ parameters, applied, refusals }`
	 * — core's `resolveCameraParameters`: the mode's numbers (rig, distance, zoom,
	 * pivot, offset, pitch, yaw rule, fixed yaw, field of view and its axis, whether
	 * the body is drawn, collision, follow lag, movement frame and plane) with a
	 * game's overrides applied; a field that breaks a rule is refused whole and the
	 * table's value stands. Core's metres and degrees, pitch + looks up, a fixed yaw
	 * in the IR's world frame.
	 */
	'camera.modes.parameters': (args) => {
		const m = 'camera.modes.parameters';
		const mode = coded('invalid-input', () => oneOf(m, args.mode, CAMERA_MODES, 'mode'));
		return plain(resolveCameraParameters(mode, args.overrides ?? null));
	},

	/**
	 * `camera.modes.fov { fov: { deg, axis }, aspect }` → `{ verticalDeg, horizontalDeg }`
	 * — core's `verticalFovDeg` and `horizontalFovDeg` on a screen `aspect` (width /
	 * height) wide: a mode states its field of view on one axis, and an engine sets
	 * the other (Godot and Babylon the vertical, Unreal the horizontal).
	 */
	'camera.modes.fov': (args) => {
		const m = 'camera.modes.fov';
		const [fov, aspect] = coded('invalid-input', () => {
			const f = needObject(m, args.fov, 'fov');
			needNumber(m, f.deg, 'fov.deg');
			oneOf(m, f.axis, FOV_AXES, 'fov.axis');
			return [{ deg: f.deg, axis: f.axis }, needNumber(m, args.aspect, 'aspect')];
		});
		return { verticalDeg: verticalFovDeg(fov, aspect), horizontalDeg: horizontalFovDeg(fov, aspect) };
	},

	/**
	 * `camera.session.start { mode, offered }` → `{ state: { mode, offered, framing,
	 * resume, talking } }` — core's `startCameraSession` at a selection's mode (pass
	 * `camera.modes.select`'s `selection`, whose `mode` and `offered` are read):
	 * framing `play`, no mode to resume, not talking; `offered` in canonical order.
	 */
	'camera.session.start': (args) => {
		const m = 'camera.session.start';
		const start = coded('invalid-input', () => ({
			mode: oneOf(m, args.mode, CAMERA_MODES, 'mode'),
			offered: needArray(m, args.offered, 'offered'),
		}));
		return { state: plain(startCameraSession(start)) };
	},

	/**
	 * `camera.session.step { state, event }` → `{ state, change, transition, ignored }`
	 * — core's `stepCameraSession`: one event (`{ type: 'toggle' }`, `{ type:
	 * 'setting', value }`, `photo-enter`, `photo-exit`, `dialogue-start`,
	 * `dialogue-end`) against the running camera. `change` says what moved (`none`,
	 * `mode`, `framing`, `mode-and-framing`), `transition` how the lens gets there
	 * (`none`, `cut`, `ease` over `transition.seconds`, `blend` at the dialogue
	 * framing's rate), `ignored` why an event changed nothing (null when it did).
	 * The next step takes the answer's `state`.
	 */
	'camera.session.step': (args) => {
		const m = 'camera.session.step';
		const [state, event] = coded('invalid-input', () => [cameraSessionStateOf(m, args.state), needObject(m, args.event, 'event')]);
		return plain(stepCameraSession(state, event));
	},

	/**
	 * `camera.controls.table` → `{ contexts, gamepad, modifiers, chords, bindings,
	 * departures }` — core's control table ({@link controlTable}): each action's keys,
	 * pointer and gamepad bindings and the contexts they apply in. A game that
	 * rebinds passes its own `bindings` to `camera.controls.action` and `.conflicts`.
	 */
	'camera.controls.table': () => controlTable(),

	/**
	 * `camera.controls.action { device, control, context, bindings? }` → `{ action }`
	 * — core's `actionForControl`: the action a key (KeyboardEvent.code or a chord,
	 * `Shift+KeyV`), pointer or gamepad control does in a context (`play`, `photo`),
	 * or null; the first in table order where two claim it; a chord no binding holds
	 * falls to its plain key. `bindings` absent is core's table.
	 */
	'camera.controls.action': (args) => {
		const m = 'camera.controls.action';
		const [query, bindings] = coded('invalid-input', () => [
			{
				device: needString(m, args.device, 'device'),
				control: needString(m, args.control, 'control'),
				context: needString(m, args.context, 'context'),
			},
			controlBindingsOf(m, args.bindings),
		]);
		return { action: actionForControl(query, bindings) };
	},

	/**
	 * `camera.controls.conflicts { bindings? }` → `{ conflicts: [{ context, device,
	 * control, actions }] }` — core's `controlBindingConflicts`: every control two
	 * actions claim in one context, sorted (a game's rebinding screen asks this before
	 * it keeps a binding). `bindings` absent is core's table, which has none.
	 */
	'camera.controls.conflicts': (args) => {
		const m = 'camera.controls.conflicts';
		const bindings = coded('invalid-input', () => controlBindingsOf(m, args.bindings));
		return { conflicts: plain(controlBindingConflicts(bindings)) };
	},

	// ── the place and the ground underfoot (P5; PL.native-ground-row, U97(3)) ───
	// One row per op of core's `conformance/audio/ground.json`, each ONE core
	// function of `audio/ground-from-ir`: the args are a case's `input` and the
	// answer is in its `expected` shape. The host reads both facts from the World
	// IR it holds and hands them to core's audio rules; core's rules never read the
	// IR for them. `world` is the IR (or any object holding its
	// `geography.settlements`, `geography.groundSurfaces` and `entities.roads`) and
	// `at` a point in IR metres on the ground plane `{x, z}` (`y` is never read);
	// nothing is converted or mirrored here, the engine maps its own frame in.
	// Nothing is type-checked: core reads every input itself and its corpus pins
	// the reading (a world that is not an object has no ground stated and no
	// settlement; an `at` that is not a finite point has no reading, null). The
	// open ground `terrain.texture.ground` is a DEFAULT, never a refusal.

	/** `audio.ground.contract` → `{ 'audio-ground': { ground: { tiers, kindDefaults, kindFallback }, defaultFootstepSurface } }`. */
	'audio.ground.contract': () => groundContract(),

	/**
	 * `audio.ground.placeAt { world, at }` → `{ reading }` — core's `placeAt`:
	 * `{ place: 'settlement', settlementId, settlementName }` inside a
	 * `geography.settlements[]` circle (distance ≤ radius; overlaps: the nearest
	 * centre, then the smaller id), else `{ place: 'wilderness', settlementId:
	 * null, settlementName: null }`; null when `at` is not a position. `indoor` is
	 * never read from the IR: the host knows when its listener is inside.
	 */
	'audio.ground.placeAt': (args) => ({ reading: plain(placeAt(args.world, args.at ?? null)) }),

	/**
	 * `audio.ground.groundSurfaceAt { world, at }` → `{ reading }` — core's
	 * `groundSurfaceAt`: `{ surface, tier, shapeId }`, read from a road
	 * (`entities.roads[]`), then a closed, then an open
	 * `geography.groundSurfaces[]` surface, within a tier the nearest then the
	 * smaller id; where none covers the point, the open ground `{ surface:
	 * 'terrain.texture.ground', tier: 'ground', shapeId: null }`; null when `at` is
	 * not a position. `surface` is what the host hands `footstepCue`.
	 */
	'audio.ground.groundSurfaceAt': (args) => ({ reading: plain(groundSurfaceAt(args.world, args.at ?? null)) }),

	/**
	 * `audio.ground.footstepAt { world, at, gait }` → `{ cue }` — core's
	 * `footstepAt`: the ground reading handed to `footstepCue` (`{ key, surface,
	 * gait, volume, intervalSec, source }`), or null where no step sounds (`idle`,
	 * a surface that makes none). With no position the step is the default
	 * surface's (`source: 'default'`).
	 */
	'audio.ground.footstepAt': (args) => ({ cue: plain(footstepAt(args.world, args.at ?? null, args.gait ?? null)) }),

	// ── the step clock (P5; PL.native-step-clock-row, U122(1)) ─────────────────
	// Core's `stepFootsteps`, one tick of a body's step clock, STATELESS: the row
	// holds nothing between calls; the host keeps one `state` per body and sends
	// the one the last answer carried (the first tick sends the contract's
	// `initialState`, core's `INITIAL_FOOTSTEP_STATE`). Core's
	// `conformance/audio/cues.json` drives it: each `footstepRun` step is one call,
	// and each `footstep` case is one call from the initial state with a frame of
	// the longest gait interval (tests/props_corpus.cpp, area `audio-cues`).

	/** `audio.footsteps.contract` → `{ 'audio-cues': { footsteps: { gaits, surfaces, defaultSurface } }, initialState }`. */
	'audio.footsteps.contract': () => footstepsContract(),

	/**
	 * `audio.stepFootsteps { state, dtSec, gait?, surface? }` → `{ state, step }` —
	 * core's `stepFootsteps`, its answer whole. A body that does not step (a gait
	 * other than `walk`, `run` or `crouch`, or a silent surface such as water)
	 * resets the clock (`{ elapsedSec: 0, nextFoot: 'left' }`, `step` null). While
	 * it steps, `dtSec` is added (zero or negative adds nothing); when the elapsed
	 * time reaches the gait's interval one step falls (`step`: core's cue `{ key,
	 * surface, gait, volume, intervalSec, source }` and its `foot`), the interval is
	 * taken off and a remainder still past an interval is folded below one, so a
	 * long frame lets ONE step fall, never a burst. The feet alternate, left first.
	 * `[invalid-input]`: `state` not an object with a finite `elapsedSec` and a
	 * `nextFoot` of `left` or `right`, or `dtSec` absent or not a finite number.
	 */
	'audio.stepFootsteps': (args) => {
		const { state, tick } = footstepTickOf('audio.stepFootsteps', args);
		return plain(stepFootsteps(state, tick));
	},

	// ── survival: the needs, the HUD bars and stamina (P9c; PL.native-survival-rows, U106(1)) ──
	// One row per core function of `survival/needs`, `survival/survival-hud`,
	// `survival/survival-systems`, `stamina/stamina` and `StaminaPool`, named
	// `survival.<group>.<op>` after the corpus file's area (`survival-needs`,
	// `survival-hud`, `survival-stamina`). Where a row answers a whole corpus op,
	// its args are that case's `input` and its answer is the case's `expected`
	// shape (`{ ok: true, value }`, or `{ ok: false, refusal: { code, field, keys? } }`
	// for a refusal core's corpus records as a value). The step rows a game calls as
	// it plays (advance, restore, …) are STATELESS over the state they are sent: the
	// args are the last answer's `state` and the step's own fields, and the answer is
	// core's result whole, the new `state` in it; the HUD's state (`hud`) travels the
	// same way. The needs rows read the world's tuning from `survival` (the IR's
	// block) and `params` (the pack's flat parameters) on every call; the stamina
	// rows from `staminaConfig`. Times are the host's play clock in ms. Only what core
	// dereferences unread is type-checked (`[invalid-input]`): `state` and `hud`
	// objects, `item` and `stamina` objects, `events` an array, the pool's `actors`
	// and `actions` lists of objects, `costs` and `state` objects, `start` a number,
	// and `survival.hud.systems`' `catalog` as `packs.compose` checks it. Core reads every other field itself, and its corpus pins the refusals
	// (`need_not_tracked`, `unknown_action`, `unknown_modifier`, `bad_amount`,
	// `not_usable`, `not_held`) as values.

	/** `survival.needs.tuning { survival?, params? }` → `{ ok, value: SurvivalTuning }` — core's `survivalTuningFromIR`. */
	'survival.needs.tuning': (args) => survivalOk(survivalTuningOf(args)),

	/**
	 * `survival.needs.initial { survival?, params?, at? }` → `{ ok, value: SurvivalState }`
	 * — core's `initialSurvival`: each need at its start value, the clock at `at` (0
	 * when absent), the environment at its neutral 50.
	 */
	'survival.needs.initial': (args) => survivalOk(initialSurvival(survivalTuningOf(args), args.at ?? 0)),

	/**
	 * `survival.needs.advance { survival?, params?, state, at }` → core's
	 * `advanceSurvival`: `{ state, ticks, skipped, events, expired, hurt }` — decay over
	 * the whole ticks from `state.lastTickAt` to `at` (the remainder kept), band
	 * changes as events, expired modifiers, and the deprivation damage owed to
	 * `hurtPlayer` (whole points; the fraction stays in `state.damageOwed`).
	 */
	'survival.needs.advance': (args) => {
		const state = survivalStateOf('survival.needs.advance', args.state);
		return plain(advanceSurvival(state, survivalTuningOf(args), args.at));
	},

	/**
	 * `survival.needs.restore { survival?, params?, state, need, amount, at }` → core's
	 * `restoreNeed`: `{ ok: true, state, events }` or `{ ok: false, reason, state }`
	 * (`need_not_tracked`, `bad_amount`).
	 */
	'survival.needs.restore': (args) => {
		const state = survivalStateOf('survival.needs.restore', args.state);
		return plain(restoreNeed(state, survivalTuningOf(args), args.need, args.amount, args.at));
	},

	/**
	 * `survival.needs.action { survival?, params?, state, action, at, amount? }` → core's
	 * `performSurvivalAction`: the restore-actions hook (`eat`, `drink`, `sleep`, each
	 * restoring its row once at its flat amount, or `amount` when stated): `{ ok: true,
	 * state, events }` or `{ ok: false, reason, state }` (`unknown_action`, …).
	 */
	'survival.needs.action': (args) => {
		const state = survivalStateOf('survival.needs.action', args.state);
		return plain(performSurvivalAction(state, survivalTuningOf(args), args.action, args.at, args.amount));
	},

	/**
	 * `survival.needs.consume { survival?, params?, state, effects, at }` → core's
	 * `consumeForNeeds`: `{ state, applied: [{ need, amount }], events }` — an item's
	 * `effects` restoring the needs they name.
	 */
	'survival.needs.consume': (args) => {
		const state = survivalStateOf('survival.needs.consume', args.state);
		return plain(consumeForNeeds(state, survivalTuningOf(args), args.effects, args.at));
	},

	/**
	 * `survival.needs.useItem { survival?, params?, state, item: { type, quantity?,
	 * effects? }, at }` → core's `useItemForNeeds`: `{ ok: true, state, consumed,
	 * remaining, applied, action, events }` (one of a consumable, food or drink stack
	 * spent; a collectible, document, key or quest item used unspent) or `{ ok: false,
	 * reason, state }` (`not_usable`, `not_held`).
	 */
	'survival.needs.useItem': (args) => {
		const m = 'survival.needs.useItem';
		const [state, item] = coded('invalid-input', () => [needObject(m, args.state, 'state'), needObject(m, args.item, 'item')]);
		return plain(useItemForNeeds(state, survivalTuningOf(args), item, args.at));
	},

	/**
	 * `survival.needs.setTemperature { survival?, params?, state, value, at }` → core's
	 * `setEnvironmentTemperature`: `{ ok: true, state, events }` or `{ ok: false, reason,
	 * state }` (`bad_amount`).
	 */
	'survival.needs.setTemperature': (args) => {
		const state = survivalStateOf('survival.needs.setTemperature', args.state);
		return plain(setEnvironmentTemperature(state, survivalTuningOf(args), args.value, args.at));
	},

	/**
	 * `survival.needs.modifier { survival?, params?, state, modifier, at }` → core's
	 * `applyNeedModifier`: `modifier` is a preset id of the tuning's `modifierPresets`
	 * or a modifier object; `{ ok: true, state, events }` or `{ ok: false, reason, state }`
	 * (`unknown_modifier`, `need_not_tracked`, `bad_amount`).
	 */
	'survival.needs.modifier': (args) => {
		const state = survivalStateOf('survival.needs.modifier', args.state);
		return plain(applyNeedModifier(state, survivalTuningOf(args), args.modifier, args.at));
	},

	/** `survival.needs.removeModifier { state, id }` → `{ state }` — core's `removeNeedModifier`. */
	'survival.needs.removeModifier': (args) => {
		const state = survivalStateOf('survival.needs.removeModifier', args.state);
		return { state: plain(removeNeedModifier(state, args.id)) };
	},

	/** `survival.needs.enable { state, enabled }` → `{ state }` — core's `setSurvivalEnabled`. */
	'survival.needs.enable': (args) => {
		const state = survivalStateOf('survival.needs.enable', args.state);
		return { state: plain(setSurvivalEnabled(state, args.enabled)) };
	},

	/**
	 * `survival.needs.save { state, at }` → `{ ok, value: SavedSurvivalNeeds }` — core's
	 * `survivalSaveBlock`: the `survivalNeeds` save extension (`{ readings, modifiers }`).
	 */
	'survival.needs.save': (args) => {
		const state = survivalStateOf('survival.needs.save', args.state);
		return survivalOk(survivalSaveBlock(state, args.at));
	},

	/**
	 * `survival.needs.load { block, survival?, params?, at? }` → `{ ok, value:
	 * SurvivalState }` — core's `readSurvivalBlock` then `survivalFromSave` (a null
	 * block is a new playthrough's needs); an unreadable block is the VALUE `{ ok:
	 * false, refusal: { code: 'unreadable_survival', field: 'block', keys } }`, the
	 * keys core could not read.
	 */
	'survival.needs.load': (args) => {
		const read = readSurvivalBlock(args.block);
		if (!read.ok) return { ok: false, refusal: { code: 'unreadable_survival', field: 'block', keys: plain(read.keys) } };
		return survivalOk(survivalFromSave(read.value, survivalTuningOf(args), args.at ?? 0));
	},

	/**
	 * `survival.hud.view { survival?, params?, state?, hud?, now, visible?, stamina?,
	 * staminaConfig? }` → `{ ok, value: { visible, bars } }` — core's `survivalHudView`:
	 * one bar per tracked need, then the stamina bar when `stamina { current, max }` is
	 * sent, each with its band, tone and flash at `now`. `state` absent is a new
	 * playthrough's at 0, `hud` absent no flashes, `visible` false no bars.
	 */
	'survival.hud.view': (args) => {
		const m = 'survival.hud.view';
		const tuning = survivalTuningOf(args);
		const state = args.state === undefined || args.state === null ? initialSurvival(tuning, 0) : survivalStateOf(m, args.state);
		const hud = args.hud === undefined || args.hud === null ? initialSurvivalHud() : survivalStateOf(m, args.hud, 'hud');
		const stamina = args.stamina ? { ...args.stamina, tuning: staminaTuningOf(args) } : null;
		return survivalOk(survivalHudView(state, tuning, hud, { now: args.now, visible: args.visible !== false, stamina }));
	},

	/** `survival.hud.initial` → `{ hud }` — core's `initialSurvivalHud`: a new HUD, no flashes, no stamina band held yet. */
	'survival.hud.initial': () => ({ hud: plain(initialSurvivalHud()) }),

	/**
	 * `survival.hud.reduce { hud, events }` → `{ hud }` — core's `reduceSurvivalHud`:
	 * the band changes among a needs row's `events` recorded as the bars' flashes.
	 * Send every event list a needs row answers.
	 */
	'survival.hud.reduce': (args) => {
		const m = 'survival.hud.reduce';
		const [hud, events] = coded('invalid-input', () => [needObject(m, args.hud, 'hud'), needArray(m, args.events, 'events')]);
		return { hud: plain(reduceSurvivalHud(hud, events)) };
	},

	/**
	 * `survival.hud.stamina { hud, stamina: { current, max }, staminaConfig?, at }` →
	 * `{ hud, band, events }` — core's `reduceStaminaHud`: a new stamina reading on the
	 * bar, its band held with one rest tick of hysteresis, and the drop or climb event
	 * it raises (`need_warning`, `need_critical`, `need_restored`).
	 */
	'survival.hud.stamina': (args) => {
		const m = 'survival.hud.stamina';
		const [hud, reading] = coded('invalid-input', () => [needObject(m, args.hud, 'hud'), needObject(m, args.stamina, 'stamina')]);
		return plain(reduceStaminaHud(hud, { current: reading.current, max: reading.max }, staminaTuningOf(args), args.at));
	},

	/**
	 * `survival.hud.systems { request, catalog }` → `{ ok, value: { needs, stamina,
	 * running, worldActivation } }` — what runs: core's `resolveComposition` over the
	 * request (the `packs.compose` row's) and the catalog the caller sends, read by
	 * `survivalSystemsRunning`, beside the world's own activation
	 * (`resolveWorldActivation` over its `meta.genreConfig.id` and
	 * `meta.enabledModules`). A request core refuses is the VALUE `{ ok: false,
	 * refusal: { code, field: 'request' } }`.
	 */
	'survival.hud.systems': (args) => {
		const m = 'survival.hud.systems';
		const catalog = coded('invalid-input', () => catalogOf(m, args.catalog));
		const request = plain(args.request ?? null);
		const meta = (request && request.world && request.world.meta) || null;
		const genreId = meta && meta.genreConfig && typeof meta.genreConfig.id === 'string' ? meta.genreConfig.id : '';
		const world = resolveWorldActivation(genreId, meta ? meta.enabledModules : undefined);
		let composition;
		try {
			composition = resolveComposition(request, catalog);
		} catch (err) {
			if (err instanceof CompositionError || err instanceof GenreResolutionError) return { ok: false, refusal: { code: err.code, field: 'request' } };
			throw err;
		}
		return survivalOk({ ...survivalSystemsRunning(composition), worldActivation: world.modules.map((mod) => mod.id) });
	},

	/** `survival.stamina.tuning { staminaConfig? }` → `{ ok, value: StaminaTuning }` — core's `staminaTuningFromIR`. */
	'survival.stamina.tuning': (args) => survivalOk(staminaTuningOf(args)),

	/** `survival.stamina.state { current, max, staminaConfig? }` → `{ state }` — core's `staminaStateOf` (`fresh`, `winded`, `exhausted`). */
	'survival.stamina.state': (args) => ({ state: staminaStateOf(args.current, args.max, staminaTuningOf(args)) }),

	/**
	 * `survival.stamina.spend { current, max, cost, staminaConfig? }` → `{ ok, value:
	 * StaminaSpendResult }` — core's `spendStamina` (an unaffordable spend moves nothing).
	 */
	'survival.stamina.spend': (args) =>
		survivalOk(spendStamina({ current: args.current, max: args.max, cost: args.cost, tuning: staminaTuningOf(args) })),

	/**
	 * `survival.stamina.regen { current, max, ticks, rate?, inCombat?, encumbered?,
	 * staminaConfig? }` → `{ ok, value: StaminaRegenResult }` — core's `regenerateStamina`.
	 */
	'survival.stamina.regen': (args) =>
		survivalOk(
			regenerateStamina({
				current: args.current,
				max: args.max,
				ticks: args.ticks,
				tuning: staminaTuningOf(args),
				rate: args.rate,
				inCombat: args.inCombat,
				encumbered: args.encumbered,
			}),
		),

	/**
	 * `survival.stamina.clock { lastTickAt, now, tickMs? }` → `{ ticks, lastTickAt }` —
	 * core's `staminaRestClock`: the whole rest ticks (one second of play each) from
	 * the host's last grant to `now`, the remainder kept; a clock that does not move
	 * forward grants none.
	 */
	'survival.stamina.clock': (args) => plain(staminaRestClock(args.lastTickAt, args.now, args.tickMs)),

	/**
	 * `survival.stamina.pool.create { staminaConfig?, costs?, actions?, actors?,
	 * survivalActorId?, start?, state? }` → `{ session, view: { tuning, actors } }` —
	 * core's `StaminaPool` for one playthrough, with no KB (each op answers the fact
	 * delta for the host to apply): `costs` the authored cost table, `actions` the IR's
	 * action block (`loadCosts`), `actors` registered in order, `survivalActorId` the
	 * actor whose spends and rest reach the host (`host` in an op's answer), `state` a
	 * saved pool restored, `start` the play clock's first reading (0).
	 */
	'survival.stamina.pool.create': (args) => {
		const m = 'survival.stamina.pool.create';
		const input = coded('invalid-input', () => {
			const actors = optArrayValue(m, args.actors, 'actors') ?? [];
			actors.forEach((a, i) => needObject(m, a, `actors[${i}]`));
			const actions = optArrayValue(m, args.actions, 'actions');
			(actions ?? []).forEach((a, i) => needObject(m, a, `actions[${i}]`));
			return {
				costs: optObject(m, args.costs, 'costs') ?? {},
				actions,
				actors,
				state: optObject(m, args.state, 'state'),
				start: optNumber(m, args.start, 'start') ?? 0,
			};
		});
		const calls = [];
		const pool = new StaminaPool({
			tuning: staminaTuningOf(args),
			costs: input.costs,
			survival: recordingSurvivalHost(calls),
			survivalActorId: args.survivalActorId ?? undefined,
			state: input.state ?? undefined,
		});
		if (input.actions) pool.loadCosts(input.actions);
		for (const actor of input.actors) pool.register(actor);
		return { session: openSession('stamina-pool', { pool, calls, clock: input.start }), view: staminaPoolView(pool) };
	},

	/**
	 * `survival.stamina.pool.apply { session, ops }` → `{ results, view }`.
	 * ops: `cost { action }` → `{ cost }` · `afford { actor, action, cost? }` →
	 * `{ affordable }` · `spend { actor, action, cost? }` → `{ action, spend, facts, host }`
	 * · `rest { actor, ticks, inCombat?, encumbered? }` → `{ regen, facts, host }` ·
	 * `play { actor, at, inCombat?, encumbered? }` → `{ at, ticks, lastTickAt, regen,
	 * host }` (the session's play clock reaches `at`; its whole seconds since the last
	 * grant are rest ticks, core's `staminaRestClock`) · `band { actor }` → `{ state }`
	 * · `save` → `{ state }` (core's `serialize()`). `facts` is the `energy/3` delta
	 * (`{ retract, assert }`) for the host's KB; `host` the `ISurvivalSystem` calls core
	 * made for `survivalActorId` (`consumeStamina`, `recoverStamina`), in order.
	 */
	'survival.stamina.pool.apply': async (args) => {
		const m = 'survival.stamina.pool.apply';
		const s = session(m, args, 'stamina-pool');
		s.calls.length = 0;
		const host = () => s.calls.splice(0, s.calls.length);
		const results = await applyOps(m, s, args, {
			cost: ({ pool }, op) => ({ cost: pool.costOf(op.action) }),
			afford: ({ pool }, op) => ({ affordable: pool.canAfford(op.actor, op.action, op.cost ?? undefined) }),
			spend: async ({ pool }, op) => {
				const r = await pool.spend(op.actor, { action: op.action, cost: op.cost ?? undefined });
				return { action: r.action, spend: r.spend, facts: r.facts, host: host() };
			},
			rest: async ({ pool }, op) => {
				const r = await pool.rest(op.actor, { ticks: op.ticks, inCombat: op.inCombat, encumbered: op.encumbered });
				return { regen: r.regen, facts: r.facts, host: host() };
			},
			play: async (st, op) => {
				const c = staminaRestClock(st.clock, op.at);
				st.clock = c.lastTickAt;
				const r = await st.pool.rest(op.actor, { ticks: c.ticks, inCombat: op.inCombat, encumbered: op.encumbered });
				return { at: op.at, ticks: c.ticks, lastTickAt: c.lastTickAt, regen: r.regen, host: host() };
			},
			band: ({ pool }, op) => ({ state: pool.stateOf(op.actor) }),
			save: ({ pool }) => ({ state: pool.serialize() }),
		});
		return { results: plain(results), view: staminaPoolView(s.pool) };
	},

	// ── traversal: the stateless kernels (P9e; PL.native-traversal-rows slice 1, U106(1)) ──
	// One row per core function of `traversal/traversal` (+ its graph facts),
	// `traversal/vehicles` (+ `vehicle-facts`), `traversal/fast-travel` (+
	// `fast-travel-facts`) and `ground-seating/ground-seat`, named
	// `traversal.<group>.<fn>` after the corpus file's area (`traversal-affordances`,
	// `traversal-vehicles`, `traversal-fast-travel`, and `traversal/ground-seating`).
	// The three older corpora pin several functions per case, so a row answers ONE
	// function under a named key and tests/traversal_corpus.cpp composes a case's
	// record from several rows, as core's corpus test does from core's functions. The
	// ground-seating rows that answer a whole corpus op take the case's `input` and
	// answer its `expected`; the settle is three STATELESS rows over the `state` the
	// last answer carried. Tunings are core's RESOLVED tunings, as the corpora carry
	// them; the `*.tuning`, `.links` and `.fromIR` rows read a world's IR block into
	// them. Refusals (`mode`, `blocked`, `elsewhere`, `too_far`, …) are values.

	/** `traversal.affordances.tuning { traversal? }` → `{ tuning }` — core's `traversalTuningFromIR` over the World IR's `traversal` block (absent: core's defaults). */
	'traversal.affordances.tuning': (args) => {
		const ir = coded('invalid-input', () => optionalArg(args.traversal, (v) => needObject('traversal.affordances.tuning', v, 'traversal')));
		return { tuning: plain(traversalTuningFromIR(ir)) };
	},

	/** `traversal.affordances.links { traversal? }` → `{ links }` — core's `traversalLinksFromIR`: the authored `links` of the World IR's `traversal` block as `TraversalLink`s. */
	'traversal.affordances.links': (args) => {
		const m = 'traversal.affordances.links';
		const ir = coded('invalid-input', () =>
			optionalArg(args.traversal, (v) => {
				needObject(m, v, 'traversal');
				optionalArg(v.links, (l) => objectList(m, l, 'traversal.links'));
				return v;
			}),
		);
		return { links: plain(traversalLinksFromIR(ir)) };
	},

	/**
	 * `traversal.affordances.resolve { actor, from, links, modes, blocked?, geometry?,
	 * stamina?, tuning? }` → `{ affordances }` — core's `resolveAffordances`: every
	 * authored link out of `from`, refused ones included, sorted by (to, mode, id), each
	 * `{ id, from, to, mode, action, cost, available, refusal?, requires, conditional }`
	 * (the first refusal of `unreachable`, `blocked`, `mode`, `impassable`, `stamina`;
	 * `requires`/`forbidden` are the rules layer's). `geometry` is the host probe's
	 * answer per geometric link id; `tuning` absent is core's default.
	 */
	'traversal.affordances.resolve': (args) => ({
		affordances: plain(resolveAffordances(affordanceInputOf('traversal.affordances.resolve', args))),
	}),

	/** `traversal.affordances.best { affordances, to }` → `{ best }` — core's `bestAffordance`: the cheapest available affordance to `to`, or null. */
	'traversal.affordances.best': (args) => {
		const affordances = coded('invalid-input', () => objectList('traversal.affordances.best', args.affordances, 'affordances'));
		return { best: plain(bestAffordance(affordances, args.to)) };
	},

	/**
	 * `traversal.affordances.route { …resolve's args, to, maxSteps? }` → `{ route }` —
	 * core's `findRoute`: `{ from, to, steps, cost, conditional }` by uniform-cost search
	 * with core's tie-break, or null (no route within `maxSteps`, core's default 32).
	 */
	'traversal.affordances.route': (args) => {
		const input = affordanceInputOf('traversal.affordances.route', args);
		return { route: plain(findRoute({ ...input, to: args.to, maxSteps: args.maxSteps ?? undefined })) };
	},

	/**
	 * `traversal.affordances.graphFacts { links, tuning? }` → `{ facts }` — core's
	 * `traversalGraphFacts`: `traversal_link/3` per link, `traversal_cost/3` (the cheapest
	 * resolved way) and `traversal_requires/3` per edge. `tuning` absent is
	 * `DEFAULT_TRAVERSAL_TUNING`, the planner's own default.
	 */
	'traversal.affordances.graphFacts': (args) => {
		const m = 'traversal.affordances.graphFacts';
		const [links, tuning] = coded('invalid-input', () => [
			objectList(m, args.links, 'links'),
			optionalArg(args.tuning, (v) => traversalTuningArg(m, v, 'tuning')),
		]);
		return { facts: plain(traversalGraphFacts(links, tuning ?? DEFAULT_TRAVERSAL_TUNING)) };
	},

	/** `traversal.vehicles.fromIR { vehicles? }` → `{ vehicles }` — core's `vehiclesFromIR` over the World IR's `traversal.vehicles` (an action atom kept only when non-empty). */
	'traversal.vehicles.fromIR': (args) => {
		const vehicles = coded('invalid-input', () => optionalArg(args.vehicles, (v) => objectList('traversal.vehicles.fromIR', v, 'vehicles')));
		return { vehicles: plain(vehiclesFromIR(vehicles)) };
	},

	/**
	 * `traversal.vehicles.resolve { vehicle, state, actor, at, verb }` → `{ resolution }` —
	 * core's `resolveVehicleVerb`: `{ vehicle, actor, verb, action, available, refusal?,
	 * grants? }` (the first of `elsewhere`, `full`, `not_aboard`, `occupied`, `redundant`;
	 * `drive` grants the vehicle's mode). `at` is where the ACTOR is (a location atom).
	 */
	'traversal.vehicles.resolve': (args) => {
		const m = 'traversal.vehicles.resolve';
		const [vehicle, state, verb] = coded('invalid-input', () => [
			needObject(m, args.vehicle, 'vehicle'),
			vehicleStateArg(m, args.state, 'state'),
			oneOf(m, args.verb, VEHICLE_VERBS, 'verb'),
		]);
		return { resolution: plain(resolveVehicleVerb({ vehicle, state, actor: args.actor, at: args.at, verb })) };
	},

	/** `traversal.vehicles.apply { state, actor, verb, resolution }` → `{ next }` — core's `applyVehicleVerb`: the state the verb produced, or null for a refused verb. */
	'traversal.vehicles.apply': (args) => {
		const m = 'traversal.vehicles.apply';
		const [state, verb, resolution] = coded('invalid-input', () => [
			vehicleStateArg(m, args.state, 'state'),
			oneOf(m, args.verb, VEHICLE_VERBS, 'verb'),
			needObject(m, args.resolution, 'resolution'),
		]);
		return { next: plain(applyVehicleVerb(state, args.actor, verb, resolution)) };
	},

	/** `traversal.vehicles.actions { vehicle }` → `{ actions }` — core's `vehicleActions`: the board/drive/disembark action atoms over core's defaults. */
	'traversal.vehicles.actions': (args) => ({
		actions: plain(vehicleActions(coded('invalid-input', () => needObject('traversal.vehicles.actions', args.vehicle, 'vehicle')))),
	}),

	/** `traversal.vehicles.seats { vehicle }` → `{ seats }` — core's `vehicleSeats` (whole, at least 1). */
	'traversal.vehicles.seats': (args) => ({
		seats: vehicleSeats(coded('invalid-input', () => needObject('traversal.vehicles.seats', args.vehicle, 'vehicle'))),
	}),

	/** `traversal.vehicles.modeFact { vehicle }` → `{ fact }` — core's `vehicleModeFact`: `vehicle_mode(Id, Mode).` */
	'traversal.vehicles.modeFact': (args) => ({
		fact: vehicleModeFact(coded('invalid-input', () => needObject('traversal.vehicles.modeFact', args.vehicle, 'vehicle'))),
	}),

	/** `traversal.vehicles.stateFacts { state }` → `{ facts }` — core's `vehicleStateFacts`: where it is, its owner, occupants and driver as facts. */
	'traversal.vehicles.stateFacts': (args) => ({
		facts: plain(vehicleStateFacts(coded('invalid-input', () => vehicleStateArg('traversal.vehicles.stateFacts', args.state, 'state')))),
	}),

	/** `traversal.vehicles.stateDelta { before?, after }` → `{ delta }` — core's `vehicleStateDelta`: `{ retract, assert }` by diffing the two states (`before` absent: everything asserted). */
	'traversal.vehicles.stateDelta': (args) => {
		const m = 'traversal.vehicles.stateDelta';
		const [before, after] = coded('invalid-input', () => [
			optionalArg(args.before, (v) => vehicleStateArg(m, v, 'before')),
			vehicleStateArg(m, args.after, 'after'),
		]);
		return { delta: plain(vehicleStateDelta(before, after)) };
	},

	/** `traversal.vehicles.anothers { state, actor }` → `{ anothers }` — core's `isAnothersVehicle`: owned, and not by `actor`. */
	'traversal.vehicles.anothers': (args) => ({
		anothers: isAnothersVehicle(coded('invalid-input', () => needObject('traversal.vehicles.anothers', args.state, 'state')), args.actor),
	}),

	/** `traversal.fastTravel.tuning { fastTravel? }` → `{ tuning }` — core's `fastTravelTuningFromIR` over the World IR's `traversal.fastTravel` (absent: core's defaults). */
	'traversal.fastTravel.tuning': (args) => {
		const ir = coded('invalid-input', () => optionalArg(args.fastTravel, (v) => needObject('traversal.fastTravel.tuning', v, 'fastTravel')));
		return { tuning: plain(fastTravelTuningFromIR(ir)) };
	},

	/** `traversal.fastTravel.ceiling { tuning }` → `{ ceiling }` — core's `fastTravelCeiling`: the smaller of `maxHours` and `stepHours × maxSteps`. */
	'traversal.fastTravel.ceiling': (args) => ({
		ceiling: fastTravelCeiling(coded('invalid-input', () => needObject('traversal.fastTravel.ceiling', args.tuning, 'tuning'))),
	}),

	/** `traversal.fastTravel.hours { routeCost, tuning }` → `{ hours }` — core's `fastTravelHours`: the route cost × `hoursPerCost`, floored, clamped to the minimum and the ceiling. */
	'traversal.fastTravel.hours': (args) => ({
		hours: fastTravelHours(args.routeCost, coded('invalid-input', () => needObject('traversal.fastTravel.hours', args.tuning, 'tuning'))),
	}),

	/**
	 * `traversal.fastTravel.plan { seed, actor, from, to, journey, route, tuning? }` →
	 * `{ plan }` — core's `planFastTravel` over a route `traversal.affordances.route`
	 * answered: `{ actor, from, to, journey, route, cost, hours, ceiling, capped, steps,
	 * requires }`, each step `{ index, hours, elapsed, draw }` with its draw derived
	 * from (seed, actor, from, to, journey, index). `tuning` absent is core's default.
	 */
	'traversal.fastTravel.plan': (args) => {
		const m = 'traversal.fastTravel.plan';
		const [route, tuning] = coded('invalid-input', () => [
			routeArg(m, args.route, 'route'),
			optionalArg(args.tuning, (v) => needObject(m, v, 'tuning')),
		]);
		const { seed, actor, from, to, journey } = args;
		return { plan: plain(planFastTravel({ seed, actor, from, to, journey, route, tuning })) };
	},

	/** `traversal.fastTravel.arrival { actor, from, to }` → `{ delta }` — core's `fastTravelArrivalDelta`: the `at_location/2` swap. */
	'traversal.fastTravel.arrival': (args) => ({ delta: plain(fastTravelArrivalDelta(args.actor, args.from, args.to)) }),

	/** `traversal.fastTravel.discovery { location, known }` → `{ delta }` — core's `discoveryDelta`: `location_discovered/1` asserted unless already `known`. */
	'traversal.fastTravel.discovery': (args) => {
		coded('invalid-input', () => {
			if (typeof args.known !== 'boolean') throw refuse('traversal.fastTravel.discovery', '`known` must be a boolean');
		});
		return { delta: plain(discoveryDelta(args.location, args.known)) };
	},

	/** `traversal.groundSeating.tuning { params? }` → core's `groundSeatTuning` (Unity's defaults in mm and ms; an authored number merges, a bad or negative one keeps the default). */
	'traversal.groundSeating.tuning': (args) => plain(groundSeatTuningOf(args)),

	/** `traversal.groundSeating.footprint { xMm, zMm, params? }` → `{ points }` — core's `footprintPoints`: the centre, then +x, −x, +z, −z at the footprint. */
	'traversal.groundSeating.footprint': (args) => {
		const m = 'traversal.groundSeating.footprint';
		coded('invalid-input', () => [needNumber(m, args.xMm, 'xMm'), needNumber(m, args.zMm, 'zMm')]);
		return { points: plain(footprintPoints(args.xMm, args.zMm, groundSeatTuningOf(args))) };
	},

	/** `traversal.groundSeating.ground { probes, fromMm, params? }` → core's `drawnGround`: `{ found, heightMm, paved }`, the first highest hit inside the reach, the centre's first. */
	'traversal.groundSeating.ground': (args) => {
		const m = 'traversal.groundSeating.ground';
		const probes = coded('invalid-input', () => (needNumber(m, args.fromMm, 'fromMm'), groundProbesArg(m, args.probes)));
		return plain(drawnGround(probes, args.fromMm, groundSeatTuningOf(args)));
	},

	/** `traversal.groundSeating.target { meshMm, probes, params? }` → core's `seatTarget`: `{ reason, wantMm, onPaving }` for a body an agent carries. */
	'traversal.groundSeating.target': (args) => {
		const m = 'traversal.groundSeating.target';
		const probes = coded('invalid-input', () => (needNumber(m, args.meshMm, 'meshMm'), groundProbesArg(m, args.probes)));
		return plain(seatTarget({ meshMm: args.meshMm, probes }, groundSeatTuningOf(args)));
	},

	/** `traversal.groundSeating.stand { bodyMm, probes, params? }` → core's `standSeat`: `{ reason, heightMm, onPaving }` for a body standing with its agent off. */
	'traversal.groundSeating.stand': (args) => {
		const m = 'traversal.groundSeating.stand';
		const probes = coded('invalid-input', () => (needNumber(m, args.bodyMm, 'bodyMm'), groundProbesArg(m, args.probes)));
		return plain(standSeat({ bodyMm: args.bodyMm, probes }, groundSeatTuningOf(args)));
	},

	/** `traversal.groundSeating.moved { from, to }` → `{ moved }` — core's `movedSideways`: more than 1 mm² sideways. */
	'traversal.groundSeating.moved': (args) => {
		const m = 'traversal.groundSeating.moved';
		const [from, to] = coded('invalid-input', () => [groundPointArg(m, args.from, 'from'), groundPointArg(m, args.to, 'to')]);
		return { moved: movedSideways(from, to) };
	},

	/** `traversal.groundSeating.initial {}` → `{ state }` — core's `initialSeat`: not seated, offset 0. */
	'traversal.groundSeating.initial': () => ({ state: plain(initialSeat()) }),

	/**
	 * `traversal.groundSeating.retarget { state, wantMm, at, params? }` → `{ state }` —
	 * core's `retargetSeat`: the first seat at once, the same target changes nothing, a
	 * new one settles from the offset at `at` (an `at` before the settle's start is its start).
	 */
	'traversal.groundSeating.retarget': (args) => {
		const m = 'traversal.groundSeating.retarget';
		const state = coded('invalid-input', () => (needNumber(m, args.wantMm, 'wantMm'), needNumber(m, args.at, 'at'), seatStateArg(m, args.state)));
		return { state: plain(retargetSeat(state, args.wantMm, args.at, groundSeatTuningOf(args))) };
	},

	/** `traversal.groundSeating.offsetAt { state, at, params? }` → `{ offsetMm }` — core's `seatOffsetAt`: the carried offset at instant `at` (0 unseated). */
	'traversal.groundSeating.offsetAt': (args) => {
		const m = 'traversal.groundSeating.offsetAt';
		const state = coded('invalid-input', () => (needNumber(m, args.at, 'at'), seatStateArg(m, args.state)));
		return { offsetMm: seatOffsetAt(state, args.at, groundSeatTuningOf(args)) };
	},

	/** `traversal.groundSeating.unseat {}` → `{ state }` — core's `unseat`: whenever nothing carries the body (switched off, or standing with its agent off). */
	'traversal.groundSeating.unseat': () => ({ state: plain(unseat()) }),

	/**
	 * `traversal.groundSeating.frame { bodies: [{ state?, wantMm?, at, unseat?, params? }], params? }` →
	 * `{ bodies: [{ state, offsetMm }] }` in input order (PL.native-ground-seat-batch, U115): one call settles
	 * every carried body for a frame. It is EXACTLY the single rows composed, body by body, with the body's
	 * `params` when it sends them (null is absent) and the frame's otherwise:
	 * `state` absent or null is `.initial`'s; `unseat: true` is `.unseat`, then `.offsetAt` at `at` (0);
	 * a `wantMm` is `.retarget { state, wantMm, at }`, then `.offsetAt` over the state it answered; with neither,
	 * `.offsetAt { state, at }` and the state as sent. Every body is checked before any is settled, and a
	 * malformed one refuses the whole frame, `[invalid-input]`, naming `bodies[<i>]`.
	 */
	'traversal.groundSeating.frame': (args) => {
		const m = 'traversal.groundSeating.frame';
		const bodies = coded('invalid-input', () =>
			needArray(m, args.bodies, 'bodies').map((body, i) => {
				const at = `bodies[${i}]`;
				needObject(m, body, at);
				const unseating = optionalArg(body.unseat, (v) => {
					if (typeof v !== 'boolean') throw refuse(m, `\`${at}.unseat\` must be a boolean`);
					return v;
				});
				const wantMm = optNumber(m, body.wantMm, `${at}.wantMm`);
				if (unseating && wantMm !== undefined) throw refuse(m, `\`${at}\` cannot both unseat and send a \`wantMm\``);
				return {
					state: optionalArg(body.state, (v) => needObject(m, v, `${at}.state`)),
					at: unseating ? optNumber(m, body.at, `${at}.at`) : needNumber(m, body.at, `${at}.at`),
					wantMm,
					unseat: unseating === true,
					params: body.params,
				};
			}),
		);
		const frameTuning = groundSeatTuningOf(args);
		return {
			bodies: bodies.map((b) => {
				const tuning = b.params === undefined || b.params === null ? frameTuning : groundSeatTuningOf(b);
				let state = b.state === undefined ? plain(initialSeat()) : b.state;
				if (b.unseat) state = plain(unseat());
				else if (b.wantMm !== undefined) state = plain(retargetSeat(state, b.wantMm, b.at, tuning));
				else state = plain(state);
				return { state, offsetMm: seatOffsetAt(state, b.at ?? 0, tuning) };
			}),
		};
	},

	// ── traversal: the stateful layers (P9e; PL.native-traversal-rows slice 2, U106(1)) ──
	// The personal vehicles and the lent-mode record are pure functions, one row each
	// (`traversal.personal.*`, `traversal.lending.*`); the save block is two
	// (`traversal.save.*`). The three decision layers are ONE session,
	// `traversal.session.*`, because core wires them together (doc §1): the planner
	// spends the shared meter and names the driven vehicle in its orders, the registry
	// lends a driver its mode through the planner and follows the driver on
	// `traversal_completed`, the director plans over the planner's graph and moves the
	// traveller through it. tests/traversal_corpus.cpp drives conformance/traversal/
	// mounts.json through the personal rows, save.json through the save rows and a
	// session's `load`, and session.json through the session.

	/** `traversal.personal.tuning { params? }` → `{ tuning }` — core's `personalVehicleTuning`: the kinds merged by id over Babylon's bicycle and horse, the cycle, on-foot rates and mounted strafe/back, in thousandths. */
	'traversal.personal.tuning': (args) => ({ tuning: plain(personalTuningOf('traversal.personal.tuning', args)) }),

	/** `traversal.personal.pace { kind, params? }` → `{ pace }` — core's `personalPace`: the controller's factors for a rider on `kind` (null, or a kind the world does not author: on foot). */
	'traversal.personal.pace': (args) => {
		const m = 'traversal.personal.pace';
		const kind = coded('invalid-input', () => kindOrNull(m, args.kind, 'kind'));
		return { pace: plain(personalPace(kind, personalTuningOf(m, args))) };
	},

	/** `traversal.personal.label { kind, params? }` → `{ label }` — core's `personalVehicleLabel`: what a HUD shows (null: "On Foot"). */
	'traversal.personal.label': (args) => {
		const m = 'traversal.personal.label';
		const kind = coded('invalid-input', () => kindOrNull(m, args.kind, 'kind'));
		return { label: personalVehicleLabel(kind, personalTuningOf(m, args)) };
	},

	/**
	 * `traversal.personal.modes { modes, lent?, from, to, params? }` → `{ modes, lent }` —
	 * core's `personalVehicleModes`: `from` (a kind, or null on foot) gives back the mode
	 * it lent and `to` lends its own under `personal:<kind>`; what a host hands
	 * `setModes(actor, modes, lent)`.
	 */
	'traversal.personal.modes': (args) => {
		const m = 'traversal.personal.modes';
		const [modes, lent, from, to] = coded('invalid-input', () => [
			stringList(m, args.modes, 'modes'),
			optionalArg(args.lent, (v) => lentArg(m, v, 'lent')) ?? {},
			kindOrNull(m, args.from, 'from'),
			kindOrNull(m, args.to, 'to'),
		]);
		return plain(personalVehicleModes({ modes, lent }, from, to, personalTuningOf(m, args)));
	},

	/** `traversal.personal.initial {}` → `{ state }` — core's `initialPersonalVehicles`: nobody riding. */
	'traversal.personal.initial': () => ({ state: plain(initialPersonalVehicles()) }),

	/**
	 * `traversal.personal.mount { state, actor, kind, inVehicle?, params? }` → core's
	 * `mountPersonalVehicle`: `{ ok, refusal?, detail?, state, kind, pace, label, events }`
	 * (refusals `unknown_kind`, `in_vehicle` — `inVehicle` is the registry vehicle the
	 * rider is aboard, null for none — and `redundant`; `vehicle_mounted` names the rider).
	 */
	'traversal.personal.mount': (args) => {
		const m = 'traversal.personal.mount';
		const [state, kind, inVehicle] = coded('invalid-input', () => [
			personalStateArg(m, args.state),
			needString(m, args.kind, 'kind'),
			kindOrNull(m, args.inVehicle, 'inVehicle'),
		]);
		return plain(mountPersonalVehicle(state, { actor: args.actor, kind, inVehicle }, personalTuningOf(m, args)));
	},

	/** `traversal.personal.dismount { state, actor, inVehicle?, params? }` → core's `dismountPersonalVehicle` (`not_riding` on foot; never refused for being aboard). */
	'traversal.personal.dismount': (args) => {
		const m = 'traversal.personal.dismount';
		const [state, inVehicle] = coded('invalid-input', () => [personalStateArg(m, args.state), kindOrNull(m, args.inVehicle, 'inVehicle')]);
		return plain(dismountPersonalVehicle(state, { actor: args.actor, inVehicle }, personalTuningOf(m, args)));
	},

	/** `traversal.personal.cycle { state, actor, inVehicle?, params? }` → core's `cyclePersonalVehicle`: the B key, on foot → each kind of the cycle → on foot. */
	'traversal.personal.cycle': (args) => {
		const m = 'traversal.personal.cycle';
		const [state, inVehicle] = coded('invalid-input', () => [personalStateArg(m, args.state), kindOrNull(m, args.inVehicle, 'inVehicle')]);
		return plain(cyclePersonalVehicle(state, { actor: args.actor, inVehicle }, personalTuningOf(m, args)));
	},

	/** `traversal.personal.saveRows { state }` → `{ riding }` — core's `personalVehicleSaveRows`: every rider → kind, canonical order. */
	'traversal.personal.saveRows': (args) => ({
		riding: plain(personalVehicleSaveRows(coded('invalid-input', () => personalStateArg('traversal.personal.saveRows', args.state)))),
	}),

	/** `traversal.personal.fromSave { riding?, params? }` → `{ state, dropped }` — core's `personalVehiclesFromSave`: a kind the world no longer authors puts that rider on foot (named in `dropped`, ascending). */
	'traversal.personal.fromSave': (args) => {
		const m = 'traversal.personal.fromSave';
		const riding = coded('invalid-input', () => ridingArg(m, args.riding, 'riding'));
		return plain(personalVehiclesFromSave(riding, personalTuningOf(m, args)));
	},

	/** `traversal.lending.lend { modes, lent?, mode, lender }` → `{ modes, lent }` — core's `lendMode`: a mode held of the actor's own records nothing; otherwise held, and `lender` recorded. */
	'traversal.lending.lend': (args) => {
		const m = 'traversal.lending.lend';
		const [modes, lent] = coded('invalid-input', () => [stringList(m, args.modes, 'modes'), optionalArg(args.lent, (v) => lentArg(m, v, 'lent'))]);
		return plain(lendMode({ modes, lent }, args.mode, args.lender));
	},

	/** `traversal.lending.giveBack { modes, lent?, mode, lender }` → `{ modes, lent }` — core's `returnMode`: only a recorded lender gives back, and the mode goes only when nobody else still lends it. */
	'traversal.lending.giveBack': (args) => {
		const m = 'traversal.lending.giveBack';
		const [modes, lent] = coded('invalid-input', () => [stringList(m, args.modes, 'modes'), optionalArg(args.lent, (v) => lentArg(m, v, 'lent'))]);
		return plain(returnMode({ modes, lent }, args.mode, args.lender));
	},

	/** `traversal.lending.canonical { lent?, modes }` → `{ lent }` — core's `canonicalLent`: keys sorted, lenders sorted and deduplicated, empty lists and unheld modes dropped. */
	'traversal.lending.canonical': (args) => {
		const m = 'traversal.lending.canonical';
		const [modes, lent] = coded('invalid-input', () => [stringList(m, args.modes, 'modes'), optionalArg(args.lent, (v) => lentArg(m, v, 'lent'))]);
		return { lent: plain(canonicalLent(lent, modes)) };
	},

	/** `traversal.lending.vehicleLender { vehicle }` → `{ lender }` — core's `vehicleLender`: `vehicle:<id>`. */
	'traversal.lending.vehicleLender': (args) => ({ lender: vehicleLender(args.vehicle) }),

	/** `traversal.lending.personalLender { kind }` → `{ lender }` — core's `personalLender`: `personal:<kind>`. */
	'traversal.lending.personalLender': (args) => ({ lender: personalLender(args.kind) }),

	// ── the rider's intent (core's PL.core-ride-intent, 844020e, U106(4); PL.native-bundle-core) ──
	// What a body aboard a vehicle is DRAWN as: core's `traversal/rider-intent`, one row per
	// function. An order is one decision, so the order that put a body on a horse is long
	// gone while it rides; a host asks these after a mount, a board, a disembark or a load
	// and draws `body`. One atom for every vehicle (`ride`, the atom core's catalogue
	// declares for `drive` and `mount_vehicle`); getting off gives the body's own `prior`
	// back. Nothing here is a clip or a seat. A session asks the same through its
	// `riderIntent` and `riders` ops (`traversal.session.apply`).

	/**
	 * `traversal.rider.posture { actor, state?, vehicles? }` → `{ posture: { kind, aboard } }`
	 * — core's `riderPostureOf`: the personal kind `actor` rides in `state` (a
	 * `traversal.personal.*` state; absent or null: nobody rides) and the first world
	 * vehicle of `vehicles` (each a `VehicleState`, as `stateOf` and `roster` answer them;
	 * absent: none), in canonical id order, that lists `actor` among its occupants, driver
	 * or passenger. Both may be set.
	 */
	'traversal.rider.posture': (args) => {
		const m = 'traversal.rider.posture';
		const [actor, state, vehicles] = coded('invalid-input', () => [
			needString(m, args.actor, 'actor'),
			optionalArg(args.state, (v) => personalStateArg(m, v)) ?? null,
			(optionalArg(args.vehicles, (v) => needArray(m, v, 'vehicles')) ?? []).map((v, i) => riderVehicleArg(m, v, `vehicles[${i}]`)),
		]);
		return { posture: plain(riderPostureOf(actor, state, vehicles)) };
	},

	/** `traversal.rider.intent { posture: { kind, aboard } }` → `{ rider }` — core's `riderIntent`: `ride` aboard anything (a kind or a world vehicle), null aboard nothing. */
	'traversal.rider.intent': (args) => {
		const m = 'traversal.rider.intent';
		const posture = coded('invalid-input', () => {
			needObject(m, args.posture, 'posture');
			return { kind: kindOrNull(m, args.posture.kind, 'posture.kind'), aboard: kindOrNull(m, args.posture.aboard, 'posture.aboard') };
		});
		return { rider: riderIntent(posture) };
	},

	/** `traversal.rider.body { prior, rider? }` → `{ body }` — core's `bodyIntent`: what the host draws, the rider intent while there is one (`rider`, as `traversal.rider.intent` answers it), else `prior`, the body's own (its order's intent, or the host's locomotion for the player). Both are animation intents. */
	'traversal.rider.body': (args) => {
		const m = 'traversal.rider.body';
		const [prior, rider] = coded('invalid-input', () => [animationIntentArg(m, args.prior, 'prior'), riderIntentArg(m, args.rider, 'rider')]);
		return { body: bodyIntent(prior, rider) };
	},

	/** `traversal.rider.vehicleRiders { state }` → `{ riders }` — core's `vehicleRiderIntents`: every body a world vehicle carries (`state`, a `VehicleState`), occupant → `ride`, in canonical order; a parked vehicle gives `{}`, whoever owns it. */
	'traversal.rider.vehicleRiders': (args) => {
		const m = 'traversal.rider.vehicleRiders';
		const state = coded('invalid-input', () => riderVehicleArg(m, args.state, 'state'));
		return { riders: plain(vehicleRiderIntents(state)) };
	},

	/**
	 * `traversal.save.block { planner?, vehicles?, fastTravel?, riding? }` → `{ key, block }`
	 * — the block a save stores at `currentState.extensions[key]` (`key` is core's
	 * `TRAVERSAL_EXTENSION_KEY`): core's `traversalSaveBlock` of each layer's
	 * `serialize()` (absent or null: that layer is not run) and the save rows of who
	 * rides what, written as `traversalBlockOf` writes it (only its members, each row
	 * only its keys).
	 */
	'traversal.save.block': (args) => ({
		key: TRAVERSAL_EXTENSION_KEY,
		block: plain(traversalBlockOf(traversalSaveBlock(traversalSavePartsOf('traversal.save.block', args)))),
	}),

	/**
	 * `traversal.save.read { block? }` → core's `readTraversalBlock`: `{ ok: true, value }`
	 * (absent or null: `value` null, no traversal) or the VALUE `{ ok: false, keys }`
	 * naming every unreadable member in ascending order. Any JSON is an answer.
	 */
	'traversal.save.read': (args) => plain(readTraversalBlock(args.block)),

	/**
	 * `traversal.session.create { links?, tuning?, vehicles?, fastTravel?, seed?, stamina?,
	 * probe?, locomotion?, personal? }` → `{ session, view }` — one playthrough's
	 * traversal, wired as core's doc §1 wires it, with no KB (every permission granted,
	 * every authored requirement unmet: the layers' own no-KB rule):
	 *  - `links` and `tuning` are the planner's graph and numbers as core resolves them
	 *    (`traversal.affordances.links` / `.tuning` read them out of a World IR);
	 *    `vehicles` the IR's vehicles (core's `vehiclesFromIR`); `fastTravel` the IR's
	 *    fast-travel block (core's `fastTravelTuningFromIR`); `personal` the pack's
	 *    personal-vehicle params (core's `personalVehicleTuning`); `seed` the
	 *    playthrough seed fast travel draws from. Absent: core's defaults.
	 *  - `stamina { actors? }`: the planner spends the shared `StaminaPool`, each actor
	 *    registered as given; absent, movement costs nothing (core's degradation).
	 *  - `probe { <link id>: passable }`: the host's geometry answers, by link id; a
	 *    link not listed is unanswered, so passable (core's rule). Absent: no probe.
	 *  - `locomotion { stuck? }`: the host is told every movement core orders (each op's
	 *    `orders`) and reports it arrived, except an order to a destination in `stuck`,
	 *    which leaves the actor where `stuck` says (`{ arrived: false, location, reason:
	 *    'stuck' }`, the corpus host's report). Absent: no locomotion host, every order
	 *    reads as arrived and none is recorded (core's degradation).
	 *  - the world clock records the hours a journey passes (each op's `clock`), and the
	 *    bus every event core raises (each op's `events`).
	 * Probe and locomotion are callbacks core calls mid-decision, which cannot cross
	 * this ABI, so the host states its answers as data (and restates them with the
	 * `host` op); a host whose actor ends up elsewhere later says so with `arrive`.
	 *  - `runsTraversal: false` (PL.native-vehicle-rows; core's PL.core-vehicle-rules,
	 *    U106(3)): a game that runs the vehicles pack WITHOUT traversal, as core's
	 *    `traversal/vehicles-only` corpus plays it — a `VehicleRegistry` with no planner
	 *    (nobody's location asserted, no mode lent) and the personal vehicles on the
	 *    recording bus, no fast travel. Only `vehicles` and `personal` may be given (every
	 *    other member configures the planner or the director, and is refused); the view's
	 *    `planner` and `fastTravel` are null; `save` writes no block and `load` reads none
	 *    (see `traversal.session.apply`). Absent, null or true: the session above.
	 */
	'traversal.session.create': (args) => {
		const m = 'traversal.session.create';
		const runsTraversal = coded('invalid-input', () => optBoolean(m, args.runsTraversal, 'runsTraversal') ?? true);
		if (!runsTraversal) {
			const input = coded('invalid-input', () => {
				for (const key of ['links', 'tuning', 'fastTravel', 'seed', 'stamina', 'probe', 'locomotion']) {
					if (args[key] !== undefined && args[key] !== null) {
						throw refuse(m, `\`${key}\` configures traversal, which a session with \`runsTraversal: false\` does not run`);
					}
				}
				return {
					vehicles: optionalArg(args.vehicles, (v) => objectList(m, v, 'vehicles')) ?? [],
					personal: personalParamsArg(m, args.personal, 'personal'),
				};
			});
			// core's vehicles-only runner: new VehicleRegistry({ vehicles, eventBus }), no planner, no director.
			const s = { events: [], orders: [], clock: [], hosts: { probe: null, stuck: null } };
			const bus = new GameEventBus();
			bus.onAny((event) => void s.events.push(plain(event)));
			const registry = new VehicleRegistry({ vehicles: vehiclesFromIR(input.vehicles), eventBus: bus });
			Object.assign(s, { planner: null, registry, director: null, pool: null, ptuning: personalVehicleTuning(input.personal), riding: initialPersonalVehicles() });
			return { session: openSession('traversal', s), view: traversalSessionView(s) };
		}
		const input = coded('invalid-input', () => ({
			links: optionalArg(args.links, (v) => objectList(m, v, 'links')),
			tuning: optionalArg(args.tuning, (v) => traversalTuningArg(m, v, 'tuning')),
			vehicles: optionalArg(args.vehicles, (v) => objectList(m, v, 'vehicles')) ?? [],
			fastTravel: optionalArg(args.fastTravel, (v) => needObject(m, v, 'fastTravel')) ?? null,
			seed: optionalArg(args.seed, (v) => (typeof v === 'number' ? needNumber(m, v, 'seed') : needString(m, v, 'seed'))),
			stamina: optionalArg(args.stamina, (v) => {
				needObject(m, v, 'stamina');
				return optionalArg(v.actors, (a) => objectList(m, a, 'stamina.actors')) ?? [];
			}),
			probe: optionalArg(args.probe, (v) => probeTableArg(m, v, 'probe')),
			locomotion: optionalArg(args.locomotion, (v) => {
				needObject(m, v, 'locomotion');
				return optionalArg(v.stuck, (st) => stuckTableArg(m, st, 'locomotion.stuck')) ?? {};
			}),
			personal: personalParamsArg(m, args.personal, 'personal'),
		}));
		// The arrays and `hosts` are shared by reference with the session's copy (openSession spreads `s`).
		const s = { events: [], orders: [], clock: [], hosts: { probe: input.probe ?? null, stuck: input.locomotion ?? null } };
		const bus = new GameEventBus();
		bus.onAny((event) => void s.events.push(plain(event)));
		const pool = new StaminaPool();
		for (const actor of input.stamina ?? []) pool.register(actor);
		const probe =
			s.hosts.probe === null
				? undefined
				: { query: (q) => (hasOwn(s.hosts.probe, q.link) ? { passable: s.hosts.probe[q.link] } : null) };
		const locomotion =
			s.hosts.stuck === null
				? undefined
				: {
						travel: (order) => {
							s.orders.push(plain(order));
							const stuck = s.hosts.stuck;
							return hasOwn(stuck, order.to) ? { arrived: false, location: stuck[order.to], reason: 'stuck' } : { arrived: true };
						},
					};
		const planner = new TraversalPlanner({
			links: input.links,
			tuning: input.tuning,
			eventBus: bus,
			...(input.stamina !== undefined ? { stamina: pool } : {}),
			...(probe ? { probe } : {}),
			...(locomotion ? { locomotion } : {}),
		});
		const registry = new VehicleRegistry({ vehicles: vehiclesFromIR(input.vehicles), traversal: planner, eventBus: bus });
		planner.setVehicleSource(registry);
		const director = new FastTravelDirector({
			traversal: planner,
			clock: { advanceHours: (hours) => void s.clock.push(hours) },
			tuning: fastTravelTuningFromIR(input.fastTravel),
			...(input.seed !== undefined ? { seed: input.seed } : {}),
			eventBus: bus,
			...(locomotion ? { locomotion } : {}),
		});
		Object.assign(s, { planner, registry, director, pool, ptuning: personalVehicleTuning(input.personal), riding: initialPersonalVehicles() });
		return { session: openSession('traversal', s), view: traversalSessionView(s) };
	},

	/**
	 * `traversal.session.apply { session, ops }` → `{ results, view }`. Each op is ONE
	 * call into core and answers it under a named key, plus what the hosts recorded
	 * while it ran: `events` (the bus), `orders` (the locomotion host; carry them out)
	 * and `clock` (the hours to pass, in order). Refusals are values.
	 *  - planner: `register { actor, location, modes? }`, `setModes { actor, modes, lent? }`,
	 *    `lendMode` / `returnMode { actor, mode, lender }`, `arrive { actor, location }`,
	 *    `block` / `unblock { from, to }` → `{ delta }`; `isBlocked { from, to }` →
	 *    `{ blocked }`; `affordances { actor }` → `{ affordances }`; `route { actor, to }`
	 *    → `{ route }` (null: none); `canTraverse { actor, to }` → `{ decision }`;
	 *    `traverse { actor, to, intent? }` → `{ report }` (`intent { urgency?, stance? }`,
	 *    core's `MOVEMENT_URGENCIES` / `MOVEMENT_STANCES`); `locationOf { actor }` →
	 *    `{ location }` (null: never registered); `modesOf` → `{ modes }`; `lentOf` →
	 *    `{ lent }`.
	 *  - registry: `board` / `drive` / `disembark { actor, vehicle }` → `{ report }`;
	 *    `canDo { actor, vehicle, verb }` → `{ decision }`; `vehicleOf` / `drivenBy
	 *    { actor }` → `{ vehicle }` (null: none); `stateOf { vehicle }` → `{ state }`;
	 *    `roster` → `{ vehicles }`.
	 *  - director: `discover { location }` → `{ delta }`; `discoveries` → `{ discovered }`;
	 *    `destinations { actor }` → `{ destinations }`; `canFastTravel { actor, to }` →
	 *    `{ decision }`; `fastTravel { actor, to }` → `{ report }`.
	 *  - the shared meter: `meter { actor }` → `{ meter }` (core's `StaminaPool.get`, null
	 *    for an actor it does not hold).
	 *  - personal vehicles: `mount { actor, kind }`, `dismount { actor }`, `cycle { actor }`
	 *    → `{ result, delta }` (`personalSessionVerb`, core's doc §8 wiring).
	 *  - the rider's intent (core's PL.core-ride-intent): `riderIntent { actor, prior }` →
	 *    `{ posture, rider, body }` (the `traversal.rider.*` rows over the session's riders
	 *    and its registry's roster: what `actor` is aboard, the rider intent and what the
	 *    host draws given `prior`, an animation intent); `riders { vehicle }` → `{ riders }`
	 *    (every body the world vehicle carries with its intent; `{}` parked or unknown).
	 *    Neither changes any state.
	 *  - save: `save` → `{ key, block }` (the four layers' block, as `traversal.save.block`
	 *    writes it); `load { block? }` → `{ ok: true, dropped }` after core's
	 *    `readTraversalBlock` hands `planner` and `fastTravel` to their layers' `restore()`
	 *    and the block to core's `loadVehicleLayers` (the registry starts again from the
	 *    world's authored vehicles, then takes the block's `vehicles`; the riders are the
	 *    block's `riding`, through `personalVehiclesFromSave`), as core's session runner
	 *    loads; or the VALUE `{ ok: false, keys }` with nothing changed. An absent or null
	 *    block reads as no traversal: planner and fast travel untouched, every world
	 *    vehicle back at its authored place with nobody aboard, and nobody riding.
	 *  - a session created with `runsTraversal: false` knows only the registry, personal,
	 *    rider, `save` and `load` ops (a planner, director, meter or host op is an unknown
	 *    op). There `save` → `{ key, block: null }` (traversal owns the block and does not
	 *    run, so the game writes none) and `load { block? }` → `{ ok: true, dropped }` after
	 *    core's `loadVehicleLayers(registry, null)`: it reads NO block, even one given (a
	 *    file written while traversal ran still carries one), so every world vehicle is back
	 *    at its authored place with nobody aboard and every rider on foot. Silent: no events.
	 *  - `host { probe?, stuck? }` → `{}`: replace the scripted geometry answers or the
	 *    `stuck` table (only for a session created with a probe / a locomotion host).
	 * The view is the four layers' state (`traversalSessionView`). Every op settles the
	 * registry's follow (core's `settle()`) before it answers.
	 */
	'traversal.session.apply': async (args) => {
		const m = 'traversal.session.apply';
		const s = session(m, args, 'traversal');
		s.events.length = 0;
		s.orders.length = 0;
		s.clock.length = 0;
		const ops = {
			register: async ({ planner }, op) => {
				const modes = coded('invalid-input', () => optionalArg(op.modes, (v) => stringList(m, v, 'modes')));
				return { delta: await planner.register({ id: op.actor, location: op.location, ...(modes !== undefined ? { modes } : {}) }) };
			},
			setModes: async ({ planner }, op) => {
				const [modes, lent] = coded('invalid-input', () => [stringList(m, op.modes, 'modes'), optionalArg(op.lent, (v) => lentArg(m, v, 'lent'))]);
				return { delta: await planner.setModes(op.actor, modes, lent) };
			},
			lendMode: async ({ planner }, op) => ({ delta: await planner.lendMode(op.actor, op.mode, op.lender) }),
			returnMode: async ({ planner }, op) => ({ delta: await planner.returnMode(op.actor, op.mode, op.lender) }),
			arrive: async ({ planner }, op) => ({ delta: await planner.arrive(op.actor, op.location) }),
			block: async ({ planner }, op) => ({ delta: await planner.block(op.from, op.to) }),
			unblock: async ({ planner }, op) => ({ delta: await planner.unblock(op.from, op.to) }),
			isBlocked: ({ planner }, op) => ({ blocked: planner.isBlocked(op.from, op.to) }),
			affordances: async ({ planner }, op) => ({ affordances: await planner.affordances(op.actor) }),
			route: ({ planner }, op) => ({ route: planner.route(op.actor, op.to) ?? null }),
			canTraverse: async ({ planner }, op) => ({ decision: await planner.canTraverse(op.actor, op.to) }),
			traverse: async ({ planner }, op) => {
				const intent = coded('invalid-input', () =>
					optionalArg(op.intent, (v) => {
						needObject(m, v, 'intent');
						optionalArg(v.urgency, (u) => oneOf(m, u, MOVEMENT_URGENCIES, 'intent.urgency'));
						optionalArg(v.stance, (u) => oneOf(m, u, MOVEMENT_STANCES, 'intent.stance'));
						return v;
					}),
				);
				return { report: await planner.traverse(op.actor, op.to, intent) };
			},
			locationOf: ({ planner }, op) => ({ location: planner.locationOf(op.actor) ?? null }),
			modesOf: ({ planner }, op) => ({ modes: planner.modesOf(op.actor) }),
			lentOf: ({ planner }, op) => ({ lent: planner.lentOf(op.actor) }),
			board: async ({ registry }, op) => ({ report: await registry.board(op.actor, op.vehicle) }),
			drive: async ({ registry }, op) => ({ report: await registry.drive(op.actor, op.vehicle) }),
			disembark: async ({ registry }, op) => ({ report: await registry.disembark(op.actor, op.vehicle) }),
			canDo: async ({ registry }, op) => {
				const verb = coded('invalid-input', () => oneOf(m, op.verb, VEHICLE_VERBS, 'verb'));
				return { decision: await registry.canDo(op.actor, op.vehicle, verb) };
			},
			vehicleOf: ({ registry }, op) => ({ vehicle: registry.vehicleOf(op.actor) ?? null }),
			drivenBy: ({ registry }, op) => ({ vehicle: registry.drivenBy(op.actor) ?? null }),
			stateOf: ({ registry }, op) => ({ state: registry.stateOf(op.vehicle) ?? null }),
			roster: ({ registry }) => ({ vehicles: registry.roster() }),
			discover: async ({ director }, op) => ({ delta: await director.discover(op.location) }),
			discoveries: ({ director }) => ({ discovered: director.discoveries() }),
			destinations: async ({ director }, op) => ({ destinations: await director.destinations(op.actor) }),
			canFastTravel: async ({ director }, op) => ({ decision: await director.canFastTravel(op.actor, op.to) }),
			fastTravel: async ({ director }, op) => ({ report: await director.fastTravel(op.actor, op.to) }),
			meter: ({ pool }, op) => ({ meter: pool.get(op.actor) ?? null }),
			riderIntent: (st, op) => {
				const [actor, prior] = coded('invalid-input', () => [needString(m, op.actor, 'actor'), animationIntentArg(m, op.prior, 'prior')]);
				const posture = riderPostureOf(actor, st.riding, st.registry.roster());
				const rider = riderIntent(posture);
				return { posture, rider, body: bodyIntent(prior, rider) };
			},
			riders: ({ registry }, op) => {
				const state = registry.stateOf(coded('invalid-input', () => needString(m, op.vehicle, 'vehicle')));
				return { riders: state === undefined || state === null ? {} : vehicleRiderIntents(state) };
			},
			mount: (st, op) => personalSessionVerb(st, 'mount', op),
			dismount: (st, op) => personalSessionVerb(st, 'dismount', op),
			cycle: (st, op) => personalSessionVerb(st, 'cycle', op),
			save: (st) => ({
				key: TRAVERSAL_EXTENSION_KEY,
				// Without traversal the game writes no block (core's vehicles-only runner: `{ block: null }`).
				block: st.planner
					? traversalBlockOf(
							traversalSaveBlock({ planner: st.planner.serialize(), vehicles: st.registry.serialize(), fastTravel: st.director.serialize(), riding: st.riding }),
						)
					: null,
			}),
			load: (st, op) => {
				// Without traversal no block is read, whatever the op carries (core's loadVehicleLayers(registry, null)).
				let b = null;
				if (st.planner) {
					const read = readTraversalBlock(op.block);
					if (!read.ok) return { ok: false, keys: read.keys };
					b = read.value;
					if (b?.planner) st.planner.restore(b.planner);
					if (b?.fastTravel) st.director.restore(b.fastTravel);
				}
				// The registry starts again from the world's vehicles, then takes the block's (core's session runner).
				const back = loadVehicleLayers(st.registry, b, st.ptuning);
				st.riding = back.riding;
				return { ok: true, dropped: back.dropped };
			},
			host: (st, op) => {
				const [probe, stuck] = coded('invalid-input', () => {
					const p = optionalArg(op.probe, (v) => probeTableArg(m, v, 'probe'));
					const k = optionalArg(op.stuck, (v) => stuckTableArg(m, v, 'stuck'));
					if (p !== undefined && st.hosts.probe === null) throw refuse(m, '`probe`: the session was created with no probe');
					if (k !== undefined && st.hosts.stuck === null) throw refuse(m, '`stuck`: the session was created with no locomotion host');
					return [p, k];
				});
				if (probe !== undefined) st.hosts.probe = probe;
				if (stuck !== undefined) st.hosts.stuck = stuck;
				return {};
			},
		};
		// A session without traversal (`runsTraversal: false`) has no planner, director, meter or host to ask.
		const traversalOnly = new Set(['register', 'setModes', 'lendMode', 'returnMode', 'arrive', 'block', 'unblock', 'isBlocked', 'affordances', 'route',
			'canTraverse', 'traverse', 'locationOf', 'modesOf', 'lentOf', 'discover', 'discoveries', 'destinations', 'canFastTravel', 'fastTravel', 'meter', 'host']);
		const recorded = {};
		for (const [name, fn] of Object.entries(ops)) {
			if (s.planner === null && traversalOnly.has(name)) continue;
			recorded[name] = async (st, op) => {
				const answer = await fn(st, op);
				await st.registry.settle();
				// A copy now: a later op in the batch must not move an earlier answer (the meter is live).
				return plain({ ...answer, events: st.events.splice(0), orders: st.orders.splice(0), clock: st.clock.splice(0) });
			};
		}
		const results = await applyOps(m, s, args, recorded);
		return { results, view: traversalSessionView(s) };
	},

	// ── headless builds (P10; PL.native-headless-build, U106(1), U107) ──
	// One row per function of core's `build/headless-build` (P10.core), plus the
	// contract's tables. The three checkers answer core's whole answer, details
	// included (creator sentences, which core's corpus does not pin: it pins codes
	// and fields); a refusal or an issue is a VALUE. tests/build_corpus.cpp drives
	// conformance/build/headless.json through `build.plan`, `.checkResult`,
	// `.checkProgress` and `.size`, holds `build.contract` to the file's contract, and
	// asks the fold rows about every path the plan cases put inside or outside the
	// build folder. Unreal's `Portable/InsimulHeadlessBuild` is the interim copy these
	// rows retire (P10.unreal.retire-headless-build-copy).

	/**
	 * `build.contract {}` → core's tables, as conformance/build/headless.json's
	 * `contract` states them (less the corpus's own `secretFixtures` and `rules`, and
	 * `schemas.jsonSchemas`, which names core's files): the schema ids (`lock` is
	 * `insimul.packs-lock/1`), platforms, steps, artefact kinds, each platform's
	 * primary artefact, statuses, refusal, note, issue and progress-issue codes in
	 * their order, failure steps, each engine's reserved folders, the timeouts, and
	 * `secretKeyStandIn` / `hiddenDetail` (`BUILD_SECRET_KEY_STAND_IN`,
	 * `BUILD_HIDDEN_DETAIL`).
	 */
	'build.contract': () =>
		plain({
			schemas: { request: BUILD_REQUEST_SCHEMA, result: BUILD_RESULT_SCHEMA, progress: BUILD_PROGRESS_SCHEMA, lock: SYSTEM_PACKS_LOCK_SCHEMA },
			hostOses: BUILD_HOST_OSES,
			requestPlatforms: BUILD_REQUEST_PLATFORMS,
			configurations: BUILD_CONFIGURATIONS,
			enginePlatforms: BUILD_ENGINE_PLATFORMS,
			crossDesktopEngines: BUILD_CROSS_DESKTOP_ENGINES,
			engineReservedDirs: BUILD_ENGINE_RESERVED_DIRS,
			platformLabels: BUILD_PLATFORM_LABELS,
			platformTitles: BUILD_PLATFORM_TITLES,
			hiddenDetail: BUILD_HIDDEN_DETAIL,
			secretKeyStandIn: BUILD_SECRET_KEY_STAND_IN,
			steps: BUILD_STEPS,
			artefactKinds: BUILD_ARTEFACT_KINDS,
			primaryArtefact: BUILD_PRIMARY_ARTEFACT,
			statuses: BUILD_STATUSES,
			refusalCodes: BUILD_REFUSAL_CODES,
			noteCodes: BUILD_NOTE_CODES,
			failureSteps: BUILD_FAILURE_STEPS,
			issueCodes: BUILD_RESULT_ISSUE_CODES,
			progressIssueCodes: BUILD_PROGRESS_ISSUE_CODES,
			defaultTimeoutSeconds: BUILD_DEFAULT_TIMEOUT_SECONDS,
			maxTimeoutSeconds: BUILD_MAX_TIMEOUT_SECONDS,
		}),

	/**
	 * `build.plan { request, context? }` → core's `planBuild`: `{ ok, refusals: [{
	 * code, field, detail }], notes: [{ code, field, detail }], plan }`. The request is
	 * any JSON, sent as is (credentials first, in the raw request; then the shape; then
	 * paths, case-folded out-dir rules, target, recipe, packs, and what the context
	 * verifies), refusals and notes in core's order (codes, then fields by UTF-16 code
	 * unit). `context { lock?, files?, predicateSchemaHash? }`: absent, nothing is
	 * verified.
	 */
	'build.plan': (args) => {
		const context = coded('invalid-input', () => buildContextArg('build.plan', args.context));
		return plain(planBuild(args.request, context));
	},

	/**
	 * `build.checkResult { request, result, context? }` → core's `checkBuildResult`:
	 * `{ ok, issues: [{ code, field, detail }], summary }`, the summary E6's Build row
	 * (`{ status, platform, primary, bytes, open, line }`; null when the result cannot
	 * be read). The request is re-planned with the same context; result paths compare
	 * as spelt; a credential in the error's or a refusal's detail hides the engine's
	 * words from the line (`hiddenDetail`).
	 */
	'build.checkResult': (args) => {
		const context = coded('invalid-input', () => buildContextArg('build.checkResult', args.context));
		return plain(checkBuildResult(args.request, args.result, context));
	},

	/**
	 * `build.checkProgress { request, events }` → core's `checkBuildProgress`: `{ ok,
	 * issues: [{ code, field, detail }], summary }`, the summary E6's Busy state from
	 * the last event (`{ step, stepNumber, steps, fraction, canStop, line }`; null with
	 * no event or an unreadable one).
	 */
	'build.checkProgress': (args) => plain(checkBuildProgress(args.request, args.events)),

	/** `build.size { bytes }` → `{ text }` — core's `formatBuildSize` ("812 bytes", "9.9 kB", "18 MB"; a negative size is "unknown size"). */
	'build.size': (args) => {
		coded('invalid-input', () => needNumber('build.size', args.bytes, 'bytes'));
		return { text: formatBuildSize(args.bytes) };
	},

	/**
	 * `build.resultLine { result, hideDetails? }` → `{ line }` — core's
	 * `buildResultLine`: "Web build ready · 18 MB", "The web build failed: {detail}",
	 * "The web build did not start: {first refusal}", "The web build was stopped.";
	 * with `hideDetails`, the engine's words are `hiddenDetail`.
	 */
	'build.resultLine': (args) => {
		const m = 'build.resultLine';
		const [result, hide] = coded('invalid-input', () => [
			buildResultLineArg(m, args.result),
			optionalArg(args.hideDetails, (v) => {
				if (typeof v !== 'boolean') throw refuse(m, '`hideDetails` must be a boolean');
				return v;
			}),
		]);
		return { line: buildResultLine(result, hide ?? false) };
	},

	/** `build.progressLine { event }` → `{ line }` — core's `buildProgressLine`: "Building… 40%" (a half rounds up) or "Building… 3 of 7". */
	'build.progressLine': (args) => {
		const event = coded('invalid-input', () => buildProgressLineArg('build.progressLine', args.event));
		return { line: buildProgressLine(event) };
	},

	/** `build.isSecretKey { key }` → `{ secret }` — core's `isSecretKey`: the key, lower-cased (JavaScript's `toLowerCase`) without `_` and `-`, ends in a credential's name. */
	'build.isSecretKey': (args) => {
		coded('invalid-input', () => needString('build.isSecretKey', args.key, 'key'));
		return { secret: isSecretKey(args.key) };
	},

	/** `build.looksLikeSecret { value }` → `{ secret }` — core's `looksLikeSecret`: a JWT, a database URL, a URL with a password, a Bearer token, a model or cloud key shape, a private key. */
	'build.looksLikeSecret': (args) => {
		coded('invalid-input', () => needString('build.looksLikeSecret', args.value, 'value'));
		return { secret: looksLikeSecret(args.value) };
	},

	/**
	 * `build.findSecrets { value }` → `{ fields }` — core's `findSecrets`: every dotted
	 * field path carrying a credential, sorted by UTF-16 code unit, a key that is
	 * itself one named `secretKeyStandIn`. `value` is any JSON, and must be sent.
	 */
	'build.findSecrets': (args) => {
		coded('invalid-input', () => {
			if (args.value === undefined) throw refuse('build.findSecrets', '`value` must be sent (any JSON)');
		});
		return { fields: findSecrets(args.value) };
	},

	/** `build.pathProblem { path }` → `{ problem }` — core's `projectPathProblem`: `absolute`, `parent`, `backslash`, `empty-segment`, or null inside the project. */
	'build.pathProblem': (args) => {
		coded('invalid-input', () => needString('build.pathProblem', args.path, 'path'));
		return { problem: projectPathProblem(args.path) };
	},

	/** `build.foldMacos { path }` → `{ folded }` — core's `foldPathCaseMacos`: NFD, each code point's full lower, upper, lower case, then NFC (APFS). */
	'build.foldMacos': (args) => {
		coded('invalid-input', () => needString('build.foldMacos', args.path, 'path'));
		return { folded: foldPathCaseMacos(args.path) };
	},

	/** `build.foldWindows { path }` → `{ folded }` — core's `foldPathCaseWindows`: each code point's full lower, upper, lower case, no normalisation (NTFS). */
	'build.foldWindows': (args) => {
		coded('invalid-input', () => needString('build.foldWindows', args.path, 'path'));
		return { folded: foldPathCaseWindows(args.path) };
	},

	/** `build.insideDir { path, dir }` → `{ inside }` — core's `isInsideDir`, as spelt: equal, or the folder and a `/` (how a result's paths are held to `outDir`). */
	'build.insideDir': (args) => {
		const m = 'build.insideDir';
		coded('invalid-input', () => [needString(m, args.path, 'path'), needString(m, args.dir, 'dir')]);
		return { inside: isInsideDir(args.path, args.dir) };
	},

	/** `build.insideDirFolded { path, dir }` → `{ inside }` — core's `isInsideDirFolded`: inside under the macOS fold OR the Windows fold (the plan's out-dir rules). */
	'build.insideDirFolded': (args) => {
		const m = 'build.insideDirFolded';
		coded('invalid-input', () => [needString(m, args.path, 'path'), needString(m, args.dir, 'dir')]);
		return { inside: isInsideDirFolded(args.path, args.dir) };
	},

	/** `build.compareCodeUnits { a, b }` → `{ order }` (-1, 0, 1) — core's `compareCodeUnits`: UTF-16 code-unit order, the order refusals, notes and issues take by field. */
	'build.compareCodeUnits': (args) => {
		const m = 'build.compareCodeUnits';
		coded('invalid-input', () => [needString(m, args.a, 'a'), needString(m, args.b, 'b')]);
		return { order: compareCodeUnits(args.a, args.b) };
	},

	/** `build.resolvePlatform { platform, host }` → `{ platform }` — core's `resolveBuildPlatform`: `host` is the host's OS. */
	'build.resolvePlatform': (args) => {
		const m = 'build.resolvePlatform';
		coded('invalid-input', () => [
			oneOf(m, args.platform, BUILD_REQUEST_PLATFORMS, 'platform'),
			oneOf(m, args.host, BUILD_HOST_OSES, 'host'),
		]);
		return { platform: resolveBuildPlatform(args.platform, args.host) };
	},

	/** `build.isPrimaryArtefact { platform, artefact: { path, kind } }` → `{ primary }` — core's `isPrimaryArtefactFor`: the platform's kind and file name (web `index.html`, macOS `*.app`, Windows `*.exe`). */
	'build.isPrimaryArtefact': (args) => {
		const m = 'build.isPrimaryArtefact';
		coded('invalid-input', () => {
			oneOf(m, args.platform, BUILD_PLATFORMS, 'platform');
			needObject(m, args.artefact, 'artefact');
			needString(m, args.artefact.path, 'artefact.path');
			needString(m, args.artefact.kind, 'artefact.kind');
		});
		return { primary: isPrimaryArtefactFor(args.platform, args.artefact) };
	},

	// ── build-log redaction (PL.native-build-redact-rows; core's PL.core-build-log-redaction, U115(11), U120) ──
	// Core's `build/build-log-redaction`: what an engine's headless build writes to its
	// log (logFile, logs[].message, progress messages) with the credentials and local
	// paths gone, in core's step order — a private-key block, a credential-key
	// assignment, credentials anywhere in the line, then local paths (the project, the
	// home folder from the context, the usual home forms, then the user name as a path
	// segment). tests/build_log_redaction_corpus.cpp drives
	// conformance/build/log-redaction.json through both rows; Unreal's interim
	// `RedactCredentialAssignment` is what they retire (P10.unreal.retire-headless-build-copy).

	/**
	 * `build.redactLogLine { line, context?, state? }` → `{ line }`, or `{ line, state }`
	 * when `state` is sent — core's `redactBuildLogLine`. `context { projectDir?,
	 * homeDir?, userName? }` is what the runner knows of the machine (absent: only the
	 * usual home forms). `state { inPrivateKey }` is the private-key state a runner
	 * carries from one line of its log to the next: send the answer's `state` with the
	 * next line. Without it, only a line holding a private-key header is withheld.
	 */
	'build.redactLogLine': (args) => {
		const m = 'build.redactLogLine';
		const [line, context, state] = coded('invalid-input', () => [
			needString(m, args.line, 'line'),
			buildLogContextArg(m, args.context),
			buildLogStateArg(m, args.state),
		]);
		const out = redactBuildLogLine(line, context, state);
		return state === undefined ? { line: out } : { line: out, state: { inPrivateKey: state.inPrivateKey } };
	},

	/**
	 * `build.redactLog { log, context? }` → `{ log }` — core's `redactBuildLog`: every
	 * line of `log` (an array of strings) in order, one private-key state carried
	 * through it, as many lines out as in.
	 */
	'build.redactLog': (args) => {
		const m = 'build.redactLog';
		const [log, context] = coded('invalid-input', () => [stringList(m, args.log, 'log'), buildLogContextArg(m, args.context)]);
		return { log: redactBuildLog(log, context) };
	},

	// ── progression: the tracker, the feature modules and the save block (P9i; PL.native-progression-rows, U106(7)) ──
	// `progression.<group>.<op>` after core's corpus files (`progression/gamification`,
	// `progression/modules`, `progression/skills`, `progression/save`), one core
	// function per row; every answer is `{ ok: true, value }` and a refusal core
	// returns (a tracker step's `refusal`, a module's `refused`, an unreadable save
	// block's `{ ok: false, keys }`) is IN the value. The tracker is STATELESS here:
	// `progression.gamification.step` takes the run the last answer carried and
	// answers the next one (core's `applyGamification` does not change its input).
	// tests/progression_corpus.cpp composes each corpus op's record from these rows as
	// core's runner composes it from core's functions.

	/** `progression.gamification.tuning { tuning? }` → core's `GAMIFICATION_TUNING` with the pack's `tuning` over it. */
	'progression.gamification.tuning': (args) =>
		okValue(coded('invalid-input', () => gamificationTuningOf('progression.gamification.tuning', args))),

	/** `progression.gamification.levelForXp { total, thresholds? }` → core's `levelForXp` (absent thresholds: `LEVEL_THRESHOLDS`). */
	'progression.gamification.levelForXp': (args) => {
		const m = 'progression.gamification.levelForXp';
		coded('invalid-input', () => {
			needNumber(m, args.total, 'total');
			optionalList(m, args.thresholds, 'thresholds');
		});
		return okValue(levelForXp(args.total, orUndefined(args.thresholds)));
	},

	/** `progression.gamification.nextLevelXp { level, thresholds? }` → core's `nextLevelXp` (0 at the top). */
	'progression.gamification.nextLevelXp': (args) => {
		const m = 'progression.gamification.nextLevelXp';
		coded('invalid-input', () => {
			needNumber(m, args.level, 'level');
			optionalList(m, args.thresholds, 'thresholds');
		});
		return okValue(nextLevelXp(args.level, orUndefined(args.thresholds)));
	},

	/** `progression.gamification.progressPermille { total, thresholds? }` → core's `levelProgressPermille`. */
	'progression.gamification.progressPermille': (args) => {
		const m = 'progression.gamification.progressPermille';
		coded('invalid-input', () => {
			needNumber(m, args.total, 'total');
			optionalList(m, args.thresholds, 'thresholds');
		});
		return okValue(levelProgressPermille(args.total, orUndefined(args.thresholds)));
	},

	/** `progression.gamification.tier { level, labels? }` → core's `levelTier` (absent labels: `DEFAULT_TIER_LABELS`). */
	'progression.gamification.tier': (args) => {
		const m = 'progression.gamification.tier';
		coded('invalid-input', () => {
			needNumber(m, args.level, 'level');
			optionalList(m, args.labels, 'labels');
		});
		return okValue(levelTier(args.level, orUndefined(args.labels)));
	},

	/** `progression.gamification.table { bundle?, tuning?, overrides? }` → core's `xpEventTable` (bundle absent: the generic table). */
	'progression.gamification.table': (args) => {
		const m = 'progression.gamification.table';
		const tuning = coded('invalid-input', () => {
			if (args.bundle !== undefined && args.bundle !== null) needString(m, args.bundle, 'bundle');
			optionalObject(m, args.overrides, 'overrides');
			return gamificationTuningOf(m, args);
		});
		return okValue(xpEventTable(args.bundle ?? null, tuning, args.overrides ?? {}));
	},

	/** `progression.gamification.achievements {}` → core's `ACHIEVEMENTS`, the catalogue in order. */
	'progression.gamification.achievements': () => okValue(ACHIEVEMENTS),

	/** `progression.gamification.dailyIndex { date }` → core's `dailyTemplateIndex` (which template a day draws). */
	'progression.gamification.dailyIndex': (args) => {
		coded('invalid-input', () => needString('progression.gamification.dailyIndex', args.date, 'date'));
		return okValue(dailyTemplateIndex(args.date));
	},

	/** `progression.gamification.previousDate { date }` → core's `previousDateKey` (the civil yesterday). */
	'progression.gamification.previousDate': (args) => {
		coded('invalid-input', () => needString('progression.gamification.previousDate', args.date, 'date'));
		return okValue(previousDateKey(args.date));
	},

	/** `progression.gamification.dailyChallenge { daily: { dateKey, progress, completed } }` → core's `dailyChallengeView`. */
	'progression.gamification.dailyChallenge': (args) => {
		coded('invalid-input', () => needObject('progression.gamification.dailyChallenge', args.daily, 'daily'));
		return okValue(dailyChallengeView(args.daily));
	},

	/** `progression.gamification.streakTenths { streak, tuning? }` → core's `streakMultiplierTenths`. */
	'progression.gamification.streakTenths': (args) => {
		const m = 'progression.gamification.streakTenths';
		const tuning = coded('invalid-input', () => {
			needNumber(m, args.streak, 'streak');
			return gamificationTuningOf(m, args);
		});
		return okValue(streakMultiplierTenths(args.streak, tuning));
	},

	/** `progression.gamification.streakXp { reward, streak, tuning? }` → core's `streakXp` (a daily reward under the streak's multiplier). */
	'progression.gamification.streakXp': (args) => {
		const m = 'progression.gamification.streakXp';
		const tuning = coded('invalid-input', () => {
			needNumber(m, args.reward, 'reward');
			needNumber(m, args.streak, 'streak');
			return gamificationTuningOf(m, args);
		});
		return okValue(streakXp(args.reward, args.streak, tuning));
	},

	/** `progression.gamification.initial {}` → core's `emptyGamification()`, a new learner's state. */
	'progression.gamification.initial': () => okValue(emptyGamification()),

	/**
	 * `progression.gamification.step { run: { state, date }, step: { do, … }, tuning?,
	 * config?, at? }` → core's `applyGamification(run, step, { tuning, config, at })`:
	 * `{ run, events, signals, refusal? }`. `step.do` is one of core's step kinds (`day`,
	 * `conversation`, `word`, `mastered`, `grammar`, `pattern`, `quest`, `skillRewards`,
	 * `category`, `article`, `award`, `listening`, `event`, `stats`); a step core refuses
	 * (`bad_date`, `unknown_award`, `unknown_event`) answers its `refusal` as a value.
	 * `at` is when an achievement unlocks (the host's integer ms; absent: 0).
	 */
	'progression.gamification.step': (args) => {
		const m = 'progression.gamification.step';
		const input = coded('invalid-input', () => {
			const run = needObject(m, args.run, 'run');
			needObject(m, run.state, 'run.state');
			if (run.date !== undefined && run.date !== null) needString(m, run.date, 'run.date');
			needObject(m, args.step, 'step');
			const config = optionalObject(m, args.config, 'config');
			return { run: { state: run.state, date: run.date ?? null }, tuning: gamificationTuningOf(m, args), config, at: optNumber(m, args.at, 'at') };
		});
		return okValue(applyGamification(input.run, args.step, { tuning: input.tuning, config: input.config, at: input.at }));
	},

	/** `progression.gamification.view { state, config? }` → core's `gamificationView` (what a progress panel draws). */
	'progression.gamification.view': (args) => {
		const m = 'progression.gamification.view';
		const config = coded('invalid-input', () => {
			needObject(m, args.state, 'state');
			return optionalObject(m, args.config, 'config');
		});
		return okValue(gamificationView(args.state, config));
	},

	/** `progression.modules.definitions {}` → `{ definitions, verdicts }`: core's six definitions and a verdict for every module id. */
	'progression.modules.definitions': () => okValue({ definitions: FEATURE_MODULE_DEFINITIONS, verdicts: FEATURE_MODULE_VERDICTS }),

	/** `progression.modules.bundleModules { bundle }` → core's `getDefaultModulesForGenre` (a bundle's declared module ids; `[]` for an unknown one). */
	'progression.modules.bundleModules': (args) => {
		coded('invalid-input', () => needString('progression.modules.bundleModules', args.bundle, 'bundle'));
		return okValue(getDefaultModulesForGenre(args.bundle));
	},

	/** `progression.modules.resolve { ids, bundle? }` → core's `resolveFeatureModules(ids, bundle)`: enabled, refused (as values) and the contributions. */
	'progression.modules.resolve': (args) => {
		const m = 'progression.modules.resolve';
		coded('invalid-input', () => {
			needArray(m, args.ids, 'ids');
			if (args.bundle !== undefined && args.bundle !== null) needString(m, args.bundle, 'bundle');
		});
		return okValue(resolveFeatureModules(args.ids, args.bundle ?? null));
	},

	/**
	 * `progression.modules.genre { genre }` → what a genre leaves running, as core's
	 * `progression/modules` corpus states it: core's `resolveGenre` → its bundle's
	 * declared modules → `resolveFeatureModules` → the pause tabs the declared list
	 * gates on (`DEFAULT_MENU_TABS`) and the ones `PauseMenuModel` offers for the
	 * enabled list → the bundle's `bundleModuleConfigs`. Answer: `{ genre, bundle,
	 * featureModules, enabled, refused: [{ id, code }], tabsDeclared, tabs, configs }`.
	 * The one composite row of this family: the record is the corpus's, and every part
	 * of it is a core function's answer.
	 */
	'progression.modules.genre': (args) => {
		const r = resolveGenre(args.genre);
		const declared = r.bundle.id ? [...getDefaultModulesForGenre(r.bundle.id)] : [];
		const res = resolveFeatureModules(declared, r.bundle.id);
		return okValue({
			genre: args.genre,
			bundle: r.bundle.id,
			featureModules: declared,
			enabled: res.enabled,
			refused: res.refused.map((x) => ({ id: x.id, code: x.code })),
			tabsDeclared: DEFAULT_MENU_TABS.filter((t) => [t.requires ?? []].flat().every((mod) => declared.includes(mod))).map((t) => t.key),
			tabs: new PauseMenuModel(res.enabled).visibleKeys(),
			configs: r.bundle.id ? bundleModuleConfigs(r.bundle.id) : {},
		});
	},

	/** `progression.modules.configs { bundle }` → core's `bundleModuleConfigs` (sorted keys; `{}` for an unknown bundle). */
	'progression.modules.configs': (args) => {
		coded('invalid-input', () => needString('progression.modules.configs', args.bundle, 'bundle'));
		return okValue(bundleModuleConfigs(args.bundle));
	},

	/** `progression.modules.proficiencyTiers { tierLabels? }` → core's `proficiencyTiers` (labels relabel and cut the ladder). */
	'progression.modules.proficiencyTiers': (args) => {
		coded('invalid-input', () => optionalList('progression.modules.proficiencyTiers', args.tierLabels, 'tierLabels'));
		return okValue(proficiencyTiers(orUndefined(args.tierLabels)));
	},

	/** `progression.modules.proficiency { scores, tiers?, scale? }` → core's `proficiencyOf`. */
	'progression.modules.proficiency': (args) => {
		const m = 'progression.modules.proficiency';
		coded('invalid-input', () => {
			objectList(m, args.scores, 'scores');
			if (args.tiers !== undefined && args.tiers !== null) objectList(m, args.tiers, 'tiers');
			optNumber(m, args.scale, 'scale');
		});
		return okValue(proficiencyOf(args.scores, orUndefined(args.tiers), orUndefined(args.scale)));
	},

	/** `progression.modules.difficultyTiers { tierLabels? }` → core's `difficultyTiers`. */
	'progression.modules.difficultyTiers': (args) => {
		coded('invalid-input', () => optionalList('progression.modules.difficultyTiers', args.tierLabels, 'tierLabels'));
		return okValue(difficultyTiers(orUndefined(args.tierLabels)));
	},

	/** `progression.modules.difficulty { score, tiers? }` → core's `difficultyParams` (adaptive difficulty's parameters for a score). */
	'progression.modules.difficulty': (args) => {
		const m = 'progression.modules.difficulty';
		coded('invalid-input', () => {
			needNumber(m, args.score, 'score');
			if (args.tiers !== undefined && args.tiers !== null) objectList(m, args.tiers, 'tiers');
		});
		return okValue(difficultyParams(args.score, orUndefined(args.tiers)));
	},

	/** `progression.modules.performance { records }` → core's `performanceScore` over a window of quest records. */
	'progression.modules.performance': (args) => {
		coded('invalid-input', () => objectList('progression.modules.performance', args.records, 'records'));
		return okValue(performanceScore(args.records));
	},

	/** `progression.modules.adjust { records, current }` → core's `adjustDifficulty` (the quest difficulty adjustment). */
	'progression.modules.adjust': (args) => {
		const m = 'progression.modules.adjust';
		coded('invalid-input', () => {
			objectList(m, args.records, 'records');
			needString(m, args.current, 'current');
		});
		return okValue(adjustDifficulty(args.records, args.current));
	},

	/** `progression.modules.applyAdjustment { adjustment, objectiveCount, estimatedMinutes }` → core's `applyAdjustment`. */
	'progression.modules.applyAdjustment': (args) => {
		const m = 'progression.modules.applyAdjustment';
		coded('invalid-input', () => {
			needObject(m, args.adjustment, 'adjustment');
			needNumber(m, args.objectiveCount, 'objectiveCount');
			needNumber(m, args.estimatedMinutes, 'estimatedMinutes');
		});
		return okValue(applyAdjustment(args.adjustment, args.objectiveCount, args.estimatedMinutes));
	},

	/** `progression.modules.records { quests }` → core's `performanceRecords` (finished quests as performance records). */
	'progression.modules.records': (args) => {
		coded('invalid-input', () => objectList('progression.modules.records', args.quests, 'quests'));
		return okValue(performanceRecords(args.quests));
	},

	/** `progression.skills.domain {}` → core's `DOMAIN_SKILL_TREES`: the language and guild domain trees, as a World IR `skills` section. */
	'progression.skills.domain': () => okValue(DOMAIN_SKILL_TREES),

	/** `progression.save.build { gamification?, skills? }` → core's `progressionSaveBlock` (the block from the two kernels' states). */
	'progression.save.build': (args) => {
		const m = 'progression.save.build';
		coded('invalid-input', () => {
			optionalObject(m, args.gamification, 'gamification');
			optionalObject(m, args.skills, 'skills');
		});
		return okValue(progressionSaveBlock({ gamification: args.gamification ?? null, skills: args.skills ?? null }));
	},

	/**
	 * `progression.save.read { block }` → core's `readProgressionBlock(block)`, as core
	 * answers: `{ ok: true, value: SavedProgression | null }`, or `{ ok: false, keys }`
	 * naming every unreadable member in ascending order. Any JSON is an answer.
	 */
	'progression.save.read': (args) => okValue(readProgressionBlock(args.block)),

	/** `progression.save.write { block }` → core's `progressionBlockOf` (the block as the writer stores it: catalogue order, sorted maps). */
	'progression.save.write': (args) => {
		coded('invalid-input', () => needObject('progression.save.write', args.block, 'block'));
		return okValue(progressionBlockOf(args.block));
	},

	// ── skill trees: advancement, unlocks, effects and the drawn tree (P9i; PL.native-progression-rows, U106(7)) ──
	// `skill.<group>.<function>` after core's `conformance/skills/` files (`skills-
	// advancement`, `skills-unlocks`, `skills-effects`, `skills-trees`), one core
	// function per row, `{ ok: true, value }`; a resolution's `refusal` is a value.
	// Pure: a resolution never asks a KB (core's rule), so neither `requires` nor
	// `forbidden` ever appears here — that is the session's (`skill.canUnlock`).

	/** `skill.ir.tuning { ir }` → core's `skillTuningFromIR` (a World IR `skills` section's numbers; absent: core's defaults). */
	'skill.ir.tuning': (args) => okValue(skillTuningFromIR(orUndefined(coded('invalid-input', () => optionalObject('skill.ir.tuning', args.ir, 'ir'))))),

	/** `skill.ir.skills { ir, tuning? }` → core's `skillDefinitionsFromIR` (absent tuning: the IR's own). */
	'skill.ir.skills': (args) => {
		const m = 'skill.ir.skills';
		coded('invalid-input', () => {
			optionalObject(m, args.ir, 'ir');
			optionalObject(m, args.tuning, 'tuning');
		});
		return okValue(skillDefinitionsFromIR(orUndefined(args.ir), orUndefined(args.tuning)));
	},

	/** `skill.ir.trees { ir }` → core's `skillTreesFromIR` (every authored tree, node ids settled against their tree). */
	'skill.ir.trees': (args) => okValue(skillTreesFromIR(orUndefined(coded('invalid-input', () => optionalObject('skill.ir.trees', args.ir, 'ir'))))),

	/**
	 * `skill.advancement.resolve { actor, skill, skillId?, level, banked, levels, tuning }`
	 * → core's `resolveAdvance`: what the next level PRICES and whether the actor may
	 * take it (refusals `unknown`, `prerequisite`, `capped`, `xp`, in that order). A
	 * null `skill` is one nothing declares.
	 */
	'skill.advancement.resolve': (args) => {
		const m = 'skill.advancement.resolve';
		coded('invalid-input', () => {
			needString(m, args.actor, 'actor');
			optionalObject(m, args.skill, 'skill');
			needNumber(m, args.level, 'level');
			needNumber(m, args.banked, 'banked');
			needObject(m, args.levels, 'levels');
			skillTuningArg(m, args.tuning);
		});
		return okValue(resolveAdvance({ ...args, skill: orUndefined(args.skill) }));
	},

	/** `skill.advancement.xpForLevel { skill, level, tuning }` → core's `xpForLevel`: one level's PRICE (never a running total). */
	'skill.advancement.xpForLevel': (args) => {
		const m = 'skill.advancement.xpForLevel';
		coded('invalid-input', () => {
			optionalObject(m, args.skill, 'skill');
			needNumber(m, args.level, 'level');
			skillTuningArg(m, args.tuning);
		});
		return okValue(xpForLevel(orUndefined(args.skill), args.level, args.tuning));
	},

	/** `skill.advancement.maxLevel { skill, tuning }` → core's `maxLevelOf` (the skill's cap, else the world's default). */
	'skill.advancement.maxLevel': (args) => {
		const m = 'skill.advancement.maxLevel';
		coded('invalid-input', () => {
			optionalObject(m, args.skill, 'skill');
			skillTuningArg(m, args.tuning);
		});
		return okValue(maxLevelOf(orUndefined(args.skill), args.tuning));
	},

	/**
	 * `skill.unlocks.resolve { actor, node, nodeId?, points, unlocked, tuning }` → core's
	 * `resolveUnlock`: what a node costs, what it asks (`requires`, `conditional`) and
	 * whether core alone refuses it (`unknown`, `owned`, `points`, in that order). A
	 * null `node` is one nothing declares.
	 */
	'skill.unlocks.resolve': (args) => {
		const m = 'skill.unlocks.resolve';
		coded('invalid-input', () => {
			needString(m, args.actor, 'actor');
			optionalObject(m, args.node, 'node');
			needNumber(m, args.points, 'points');
			skillTuningArg(m, args.tuning);
		});
		return okValue(resolveUnlock({ ...args, node: orUndefined(args.node) }));
	},

	/** `skill.unlocks.requirements { node }` → core's `nodeRequirements`: its goals plus one `skill_unlocked(Actor, Parent)` per parent, sorted. */
	'skill.unlocks.requirements': (args) => {
		coded('invalid-input', () => needObject('skill.unlocks.requirements', args.node, 'node'));
		return okValue(nodeRequirements(args.node));
	},

	/** `skill.unlocks.cost { node, tuning }` → core's `nodeCost` (the node's cost, else the world's default). */
	'skill.unlocks.cost': (args) => {
		const m = 'skill.unlocks.cost';
		coded('invalid-input', () => {
			needObject(m, args.node, 'node');
			skillTuningArg(m, args.tuning);
		});
		return okValue(nodeCost(args.node, args.tuning));
	},

	/** `skill.effects.modifiers { effects }` → core's `skillModifiers` as `{ param: total }` (additive, summed). */
	'skill.effects.modifiers': (args) => {
		coded('invalid-input', () => objectList('skill.effects.modifiers', args.effects, 'effects'));
		return okValue(Object.fromEntries(skillModifiers(args.effects)));
	},

	/** `skill.effects.unlocks { effects }` → core's `unlockedActions` (the actions `unlocks(Action)` opens). */
	'skill.effects.unlocks': (args) => {
		coded('invalid-input', () => objectList('skill.effects.unlocks', args.effects, 'effects'));
		return okValue(unlockedActions(args.effects));
	},

	/** `skill.effects.permits { effects }` → core's `permittedThings` (what `permits(Thing)` allows). */
	'skill.effects.permits': (args) => {
		coded('invalid-input', () => objectList('skill.effects.permits', args.effects, 'effects'));
		return okValue(permittedThings(args.effects));
	},

	/** `skill.effects.apply { snapshot, effects }` → core's `withSkillModifiers` (a copy of the snapshot, its numbers modified). */
	'skill.effects.apply': (args) => {
		const m = 'skill.effects.apply';
		coded('invalid-input', () => {
			needObject(m, args.snapshot, 'snapshot');
			objectList(m, args.effects, 'effects');
		});
		return okValue(withSkillModifiers(args.snapshot, args.effects));
	},

	/** `skill.effects.modifierOf { effects, parameter }` → core's `modifierOf` (one parameter's total; 0 when nothing names it). */
	'skill.effects.modifierOf': (args) => {
		const m = 'skill.effects.modifierOf';
		coded('invalid-input', () => {
			objectList(m, args.effects, 'effects');
			needString(m, args.parameter, 'parameter');
		});
		return okValue(modifierOf(args.effects, args.parameter));
	},

	/**
	 * `skill.trees.view { trees, skills?, tuning?, actor }` → core's `buildSkillView`: the
	 * tree a skill panel draws (rows, edges, each node's state and refusal). The actor's
	 * `unmet` and `forbidden` are the KB's two answers, handed in.
	 */
	'skill.trees.view': (args) => {
		const m = 'skill.trees.view';
		coded('invalid-input', () => {
			objectList(m, args.trees, 'trees');
			if (args.skills !== undefined && args.skills !== null) objectList(m, args.skills, 'skills');
			optionalObject(m, args.tuning, 'tuning');
			needObject(m, args.actor, 'actor');
		});
		return okValue(buildSkillView({ trees: args.trees, skills: orUndefined(args.skills), tuning: orUndefined(args.tuning), actor: args.actor }));
	},

	/** `skill.trees.funded { trees, skill }` → core's `treesFundedBy` (the trees a skill's levels grant points to). */
	'skill.trees.funded': (args) => {
		const m = 'skill.trees.funded';
		coded('invalid-input', () => {
			objectList(m, args.trees, 'trees');
			needString(m, args.skill, 'skill');
		});
		return okValue(treesFundedBy(args.trees, args.skill));
	},

	/** `skill.trees.depth { tree, node }` → core's `nodeDepth` (the row a node is drawn in, from its parent edges). */
	'skill.trees.depth': (args) => {
		const m = 'skill.trees.depth';
		coded('invalid-input', () => {
			needObject(m, args.tree, 'tree');
			needString(m, args.node, 'node');
		});
		return okValue(nodeDepth(args.tree, args.node));
	},

	/** `skill.trees.facts { trees, tuning }` → core's `skillTreeFacts` (the authored tree as the KB carries it, one clause per line). */
	'skill.trees.facts': (args) => {
		const m = 'skill.trees.facts';
		coded('invalid-input', () => {
			objectList(m, args.trees, 'trees');
			skillTuningArg(m, args.tuning);
		});
		return okValue(skillTreeFacts(args.trees, args.tuning));
	},

	// ── the skill decision layer: one playthrough's SkillProgression (P9i; PL.native-progression-rows, U106(7)) ──
	// `skill.create` opens core's `SkillProgression`; each `skill.<method> { session, … }`
	// row is one of its methods, answering `{ ok: true, value, events }` (`events`: what
	// core raised on the session's bus during that call). With `kb`, the session's
	// requirement gate is core's own `skill_goal_met/2` evaluated in a native KB
	// holding that program, its permissibility gate is `forbidden_by/4` there, and its
	// fact deltas are written there; without one, core's no-KB rule stands: every
	// authored requirement is unmet ("locked until this world's rules open it") and
	// nothing is forbidden.

	/**
	 * `skill.create { skills?, trees?, tuning?, state?, kb? }` → `{ session, view: { roster,
	 * kb } }`. `skills`/`trees`/`tuning` are the world's, as `skill.ir.*` read them out of
	 * a World IR (absent tuning: core's `DEFAULT_SKILL_TUNING`); `state` a saved roster
	 * (core's `SkillProgressionState`, restored silently). `kb` is the KB program the
	 * session consults (a string, or a list of clauses joined one per line): it carries
	 * core's skill pack (`prolog.packs { areas: ['skill'] }`) and the world's facts and
	 * rules; a program the KB refuses is `[invalid-input]`. The KB lives as long as the
	 * session: `session.dispose` destroys it.
	 */
	'skill.create': async (args) => {
		const m = 'skill.create';
		const input = coded('invalid-input', () => ({
			skills: optionalArg(args.skills, (v) => objectList(m, v, 'skills')),
			trees: optionalArg(args.trees, (v) => objectList(m, v, 'trees')),
			tuning: optionalObject(m, args.tuning, 'tuning'),
			state: optionalObject(m, args.state, 'state'),
			kb: optionalArg(args.kb, (v) => (Array.isArray(v) ? stringList(m, v, 'kb').join('\n') : needString(m, v, 'kb'))),
		}));
		let engine;
		if (input.kb !== undefined) {
			engine = await createPrologEngine();
			const consulted = await engine.consult(input.kb);
			if (!consulted.success) {
				engine.destroy();
				const err = refuse(m, `the KB refused \`kb\`: ${consulted.error}`);
				err.code = 'invalid-input';
				throw err;
			}
		}
		const s = { events: [] };
		const bus = new GameEventBus();
		bus.onAny((event) => void s.events.push(plain(event)));
		s.progression = new SkillProgression({
			...(engine ? { engine } : {}),
			...(input.skills ? { skills: input.skills } : {}),
			...(input.trees ? { trees: input.trees } : {}),
			...(input.tuning ? { tuning: input.tuning } : {}),
			...(input.state ? { state: input.state } : {}),
			eventBus: bus,
		});
		if (engine) s.onDispose = () => engine.destroy();
		return { session: openSession('skill', s), view: { roster: plain(s.progression.roster()), kb: Boolean(engine) } };
	},

	/** `skill.register { session, actor: { id, levels?, xp?, points?, unlocked? } }` → core's `register`: the fact delta written. */
	'skill.register': (args) => {
		const m = 'skill.register';
		const s = session(m, args, 'skill');
		coded('invalid-input', () => needString(m, needObject(m, args.actor, 'actor').id, 'actor.id'));
		return skillCall(s, (p) => p.register(args.actor));
	},

	/** `skill.unregister { session, actor }` → core's `unregister`: the actor's facts retracted (the delta). */
	'skill.unregister': (args) => {
		const m = 'skill.unregister';
		const s = session(m, args, 'skill');
		skillActorArgs(m, args);
		return skillCall(s, (p) => p.unregister(args.actor));
	},

	/** `skill.award { session, actor, skill, amount }` → core's `award` (banked, never levelled). */
	'skill.award': (args) => {
		const m = 'skill.award';
		const s = session(m, args, 'skill');
		skillActorArgs(m, args, 'skill');
		coded('invalid-input', () => needNumber(m, args.amount, 'amount'));
		return skillCall(s, (p) => p.award(args.actor, args.skill, args.amount));
	},

	/** `skill.priceOfNextLevel { session, actor, skill }` → core's `priceOfNextLevel`. */
	'skill.priceOfNextLevel': (args) => {
		const m = 'skill.priceOfNextLevel';
		const s = session(m, args, 'skill');
		skillActorArgs(m, args, 'skill');
		return skillCall(s, (p) => p.priceOfNextLevel(args.actor, args.skill));
	},

	/** `skill.canAdvance { session, actor, skill }` → core's `canAdvance` (every gate, nothing taken). */
	'skill.canAdvance': (args) => {
		const m = 'skill.canAdvance';
		const s = session(m, args, 'skill');
		skillActorArgs(m, args, 'skill');
		return skillCall(s, (p) => p.canAdvance(args.actor, args.skill));
	},

	/** `skill.advance { session, actor, skill }` → core's `advance` (the level taken, its points granted, its facts written). */
	'skill.advance': (args) => {
		const m = 'skill.advance';
		const s = session(m, args, 'skill');
		skillActorArgs(m, args, 'skill');
		return skillCall(s, (p) => p.advance(args.actor, args.skill));
	},

	/**
	 * `skill.canUnlock { session, actor, node }` → core's `canUnlock`: the resolution,
	 * then the authored goals (`unmet`, through `skill_goal_met/2` in the session's KB;
	 * with no KB every goal is unmet), then permissibility (`check`).
	 */
	'skill.canUnlock': (args) => {
		const m = 'skill.canUnlock';
		const s = session(m, args, 'skill');
		skillActorArgs(m, args, 'node');
		return skillCall(s, (p) => p.canUnlock(args.actor, args.node));
	},

	/**
	 * `skill.unlock { session, actor, node }` → core's `unlock`: every gate `canUnlock`
	 * asks, then (only when all say yes) the points spent, the node recorded, its facts
	 * written to the KB and `skill_node_unlocked` raised (in `events`). A refusal
	 * (`unknown`, `owned`, `points`, `requires`, `forbidden`) is `performed: false` with
	 * its `refusal`. With a KB, a node's authored goals are core's `skill_goal_met/2`'s
	 * to answer (U106(7)); with none, a node that asks anything stays locked.
	 */
	'skill.unlock': (args) => {
		const m = 'skill.unlock';
		const s = session(m, args, 'skill');
		skillActorArgs(m, args, 'node');
		return skillCall(s, (p) => p.unlock(args.actor, args.node));
	},

	/** `skill.view { session, actor }` → core's `viewOf`: the drawn trees with the KB's answers asked for this actor. */
	'skill.view': (args) => {
		const m = 'skill.view';
		const s = session(m, args, 'skill');
		skillActorArgs(m, args);
		return skillCall(s, (p) => p.viewOf(args.actor));
	},

	/** `skill.effectsOf { session, actor }` → core's `effectsOf` (every taken node's effects). */
	'skill.effectsOf': (args) => {
		const m = 'skill.effectsOf';
		const s = session(m, args, 'skill');
		skillActorArgs(m, args);
		return skillCall(s, (p) => p.effectsOf(args.actor));
	},

	/** `skill.modifiersOf { session, actor }` → core's `modifiersOf` as `{ param: total }`. */
	'skill.modifiersOf': (args) => {
		const m = 'skill.modifiersOf';
		const s = session(m, args, 'skill');
		skillActorArgs(m, args);
		return skillCall(s, (p) => Object.fromEntries(p.modifiersOf(args.actor)));
	},

	/** `skill.serialize { session }` → core's `serialize()`: the roster a save carries. */
	'skill.serialize': (args) => skillCall(session('skill.serialize', args, 'skill'), (p) => p.serialize()),

	/** `skill.restore { session, state }` → core's `restore(state)` (silent: no events, no KB writes). */
	'skill.restore': (args) => {
		const m = 'skill.restore';
		const s = session(m, args, 'skill');
		coded('invalid-input', () => needObject(m, args.state, 'state'));
		return skillCall(s, (p) => p.restore(args.state));
	},

	/** `skill.publishWorld { session }` → core's `publishWorld()`: the authored skills and trees asserted into the KB (how many; 0 with none). */
	'skill.publishWorld': (args) => skillCall(session('skill.publishWorld', args, 'skill'), (p) => p.publishWorld()),

	/** `skill.publishActors { session }` → core's `publishActors()`: the roster's facts asserted into the KB (how many; 0 with none). */
	'skill.publishActors': (args) => skillCall(session('skill.publishActors', args, 'skill'), (p) => p.publishActors()),

	/** `skill.lastWriteRefusal { session }` → core's `lastWriteRefusal()`: why the last write was refused, or null. */
	'skill.lastWriteRefusal': (args) => skillCall(session('skill.lastWriteRefusal', args, 'skill'), (p) => p.lastWriteRefusal()),

	// ── the skill KB that sees the live facts (core's PL.core-skill-kb-live-facts, PL.core-skill-kb-rule-head-facts) ──
	// A fact the game asserts or retracts in play (`currentState.prologFacts`) reaches the
	// skill KB's requirement gate, in play and after a load; a fact the skill KB owns (a
	// roster or skill pack rule head: `skill_owned`), an authored one (`authored`), one
	// the engine owns (`reserved`), an unreadable one or a repeat is never live. Each row
	// answers `{ ok: true, value }` with core's answer; core's refusals are values.

	/**
	 * `skill.kb.liveFacts { prologFacts }` → core's `skillKbLiveFactsOf`: `{ live: [{
	 * fact, clause }], dropped: [{ at, code }] }` — a save's `prologFacts` (any value:
	 * absent or null holds none, a non-list is dropped whole as `unreadable`), live
	 * facts in clause order, the dropped in index order.
	 */
	'skill.kb.liveFacts': (args) => okValue(skillKbLiveFactsOf(args.prologFacts)),

	/**
	 * `skill.kb.loadJson { currentState }` → core's `skillKbLoadJson`, what a load
	 * recomposes the skill KB from (PL.native-village-save-rows: the village-state
	 * corpus's `skillKb` op, after a `save.village.read` that is not refused): `{
	 * ok: true, facts, dropped, roster }` (the live clauses, what was dropped, the
	 * roster the save's progression block publishes) or `{ ok: false, refusal: {
	 * code, field, keys } }`. `currentState` is any value, read as core reads it.
	 */
	'skill.kb.loadJson': (args) => plain(skillKbLoadJson(args.currentState)),

	/**
	 * `skill.kb.compose { pack?, world?, facts? }` → core's `composeSkillKbProgram`: the
	 * program a host that RECOMPOSES consults — the skill pack (absent: core's own),
	 * one `:- dynamic(Name/Arity).` per live predicate when there are live clauses,
	 * the world's program, then the live clauses (`facts`: clauses, as
	 * `skill.kb.liveFacts` answers them). A host that LAYERS opens `skill.kb.open`.
	 */
	'skill.kb.compose': (args) => {
		const m = 'skill.kb.compose';
		const input = coded('invalid-input', () => ({
			pack: optionalArg(args.pack, (v) => needString(m, v, 'pack')),
			world: optionalArg(args.world, (v) => needString(m, v, 'world')),
			facts: optionalArg(args.facts, (v) => stringList(m, v, 'facts')),
		}));
		return okValue(composeSkillKbProgram(input));
	},

	/**
	 * `skill.kb.open { program?, pack?, skills?, trees?, tuning? }` → `{ session, view:
	 * { facts } }` — core's `SkillKbSession.open`: a new game over the world (its KB
	 * `program`, consulted after the skill `pack`, core's when absent; `skills`,
	 * `trees` and `tuning` as `skill.ir.*` read them), no live facts, no roster. The
	 * session owns a native KB until `session.dispose`. A pack or program the KB
	 * refuses is `[invalid-input]`.
	 */
	'skill.kb.open': async (args) => {
		const m = 'skill.kb.open';
		const world = coded('invalid-input', () => ({
			program: optionalArg(args.program, (v) => needString(m, v, 'program')),
			pack: optionalArg(args.pack, (v) => needString(m, v, 'pack')),
			skills: optionalArg(args.skills, (v) => objectList(m, v, 'skills')),
			trees: optionalArg(args.trees, (v) => objectList(m, v, 'trees')),
			tuning: optionalObject(m, args.tuning, 'tuning'),
		}));
		let kb;
		try {
			kb = await SkillKbSession.open(world);
		} catch (e) {
			const err = refuse(m, String(e && e.message ? e.message : e));
			err.code = 'invalid-input';
			throw err;
		}
		const handle = openSession('skill.kb', { kb, onDispose: () => kb.dispose() });
		return { session: handle, view: { facts: kb.facts() } };
	},

	/**
	 * `skill.kb.load { session, currentState }` → core's `load`: the KB composed again
	 * from the save's live facts (`currentState.prologFacts`) and its restored roster
	 * (`currentState.extensions.progression.skills`) — `{ ok: true, dropped }`, or `{ ok:
	 * false, refusal: { code: 'unreadable_progression', field, keys } }`, which changes
	 * nothing. `currentState` is read as core reads it (any value).
	 */
	'skill.kb.load': async (args) => okValue(await session('skill.kb.load', args, 'skill.kb').kb.load(args.currentState)),

	/** `skill.kb.assert { session, fact }` → core's `assert`: `{ changed }`, or `{ changed: false, refusal }` (a fact that is never live). */
	'skill.kb.assert': async (args) => okValue(await session('skill.kb.assert', args, 'skill.kb').kb.assert(args.fact)),

	/** `skill.kb.retract { session, fact }` → core's `retract`: `{ changed }`, or `{ changed: false, refusal }`. */
	'skill.kb.retract': async (args) => okValue(await session('skill.kb.retract', args, 'skill.kb').kb.retract(args.fact)),

	/** `skill.kb.canUnlock { session, actor, node }` → core's `canUnlock` over the current KB (the decision `skill.canUnlock` answers). */
	'skill.kb.canUnlock': async (args) => {
		const m = 'skill.kb.canUnlock';
		const s = session(m, args, 'skill.kb');
		skillActorArgs(m, args, 'node');
		return okValue(await s.kb.canUnlock(args.actor, args.node));
	},

	/** `skill.kb.unlock { session, actor, node }` → core's `unlock` over the current KB (the report `skill.unlock` answers). */
	'skill.kb.unlock': async (args) => {
		const m = 'skill.kb.unlock';
		const s = session(m, args, 'skill.kb');
		skillActorArgs(m, args, 'node');
		return okValue(await s.kb.unlock(args.actor, args.node));
	},

	/** `skill.kb.facts { session }` → core's `facts()`: the live clauses, in clause order. */
	'skill.kb.facts': (args) => okValue(session('skill.kb.facts', args, 'skill.kb').kb.facts()),

	/** `skill.kb.savedFacts { session }` → core's `savedFacts()`: the live facts as `currentState.prologFacts` keeps them. */
	'skill.kb.savedFacts': (args) => okValue(session('skill.kb.savedFacts', args, 'skill.kb').kb.savedFacts()),

	/** `skill.kb.program { session }` → core's `program()`: what a recomposing host would consult now. */
	'skill.kb.program': (args) => okValue(session('skill.kb.program', args, 'skill.kb').kb.program()),

	/** `skill.kb.serialize { session }` → the session's roster (`progression.serialize()`), for the save's skills block. */
	'skill.kb.serialize': (args) => okValue(session('skill.kb.serialize', args, 'skill.kb').kb.progression.serialize()),

	// ── the genre HUD and the world rules panel (P9a) ──
	// Each row is one of core's corpus runners and nothing else: the args are
	// `{ op, ...input }`, where `input` is a `conformance/ui/` case's `input` and
	// the answer is in that case's `expected` shape (key sets included; a key core
	// leaves undefined is absent). A domain refusal core's runner answers is a
	// VALUE, as the corpus pins it (`{ ok: false, refusal: { code, field } }`); an
	// op the runner does not declare, or an input the row cannot pass on, is an
	// ERROR with a code (`[unknown-op]`, `[invalid-input]`).

	/**
	 * `ui.genreHud { op: 'config'|'view'|'genre_view'|'config_of'|'view_of', ...input }`
	 * → core's `runGenreHudOp(op, input)` (`ui/genre-hud-corpus`): `config { genre }`
	 * → `{ ok, value: GenreHudConfig }`; `view { config, state? }` → `{ ok, value:
	 * GenreHudView }`; `genre_view { genre, state? }` → the view of that genre's own
	 * config. A game's OWN settings (PL.native-genre-hud-config, U92(2)): `config_of
	 * { genreConfig }` (a world's `meta.genreConfig`, any genre id, projected by
	 * core's `genreHudConfigOf` as stated) or `config_of { recipe, world? }` (core's
	 * `resolveGameGenre`, then the projection of its `config`) → `{ ok, value:
	 * GenreHudConfig }`; `view_of { …the same, state? }` → that projection's view.
	 * Refusal values: `unknown_genre`, `unknown_layout`, `no_genre_source`,
	 * `two_genre_sources`, `not_a_genre_config`, `world_without_recipe`,
	 * `unresolved_recipe` (with `reason`). The row checks only `op` (core's
	 * `GENRE_HUD_OPS`): core's runner reads every input it is given, so the
	 * fighting rule and the recipe resolution stay core's and nothing is restated here.
	 */
	'ui.genreHud': (args) => {
		const { op, ...input } = args;
		return runGenreHudOp(opOf('ui.genreHud', op, GENRE_HUD_OPS), input);
	},

	/**
	 * `ui.rulesPanel { op: 'panel'|'card'|'byCategory'|'byType'|'isActive', ...input }`
	 * → core's `runRulesPanelOp(op, input)` (`ui/rules-panel-corpus`): `panel {
	 * worldRules?, baseRules? }` → `RulesPanelView`; `card { rule }` → `RuleCard`;
	 * `byCategory { rules, category }` / `byType { rules, ruleType }` → rule ids;
	 * `isActive { rules, ruleId }` → boolean. `op` is checked against core's
	 * `RULES_PANEL_OPS`, and each op's fields against the JSON types core's
	 * `PanelRule` declares (RULES_PANEL_INPUTS above) as `[invalid-input]`.
	 */
	'ui.rulesPanel': (args) => {
		const m = 'ui.rulesPanel';
		const { op, ...input } = args;
		opOf(m, op, RULES_PANEL_OPS);
		coded('invalid-input', () => RULES_PANEL_INPUTS[op](m, input));
		return runRulesPanelOp(op, input);
	},

	// ── the mechanic runtime (P9a) ──

	/**
	 * `mechanics.run { ir, seed, steps }` → `{ plan, steps, events }` — core's
	 * `runMechanicRuntimeCase` (`game-engine/mechanic-runtime-corpus`): the World
	 * IR's activation (`meta.genreConfig`, `meta.enabledModules`) assembles core's
	 * `createMechanicRuntime` (with `ir.routines` handed to the routine and
	 * locomotion directors), the steps run in order on its seven layers with no
	 * Prolog engine, and the answer is `conformance/modules/mechanic-runtime.json`'s
	 * `expected`: the plan, one result per step (`{ absent: true }` on a layer the
	 * world did not activate, else `{ absent: false, outcome, stamina }`) and the
	 * type of every event the one bus carried. Pure and seeded, like `weather.run`.
	 * Step ops: core's `MECHANIC_STEP_OPS` (imported, the `MechanicStep` union as
	 * data). The row checks the IR's shape, the seed and each step's `op`
	 * (`[invalid-input]`, `[unknown-op]`); a step's own fields go to core unchanged.
	 * `meta.enabledModules` goes to core unchecked, as core types it (`unknown`): a
	 * list that is not an array selects nothing and the genre decides, and a list
	 * holding the token `'none'` (core's `NO_MECHANIC_MODULES`) selects exactly its
	 * mechanic ids, so `['none']` assembles nothing whatever the genre, exactly as
	 * `modules.activate { ir }` answers the same IR (core's
	 * `conformance/modules/world-activation.json`, "rpg with a string", "rpg with
	 * 'none'"; `mechanic-runtime.json`, "survival with 'none': nothing assembled").
	 *
	 * Why a stateless `.run` and not a `mechanics.create`/`.apply` session pair:
	 * core defines the one operation as `{ ir, seed, steps }` → `{ plan, steps,
	 * events }` and exports it; the per-step answer (`outcome`, `stamina`) is a
	 * projection core keeps private to that runner, so a session would have to
	 * restate it here, and THE ROWS DECIDE NOTHING. A live game session also needs
	 * the layers' hosts (trajectory, perception, locomotion), which are engine
	 * callbacks that cannot cross this ABI — those are the per-system rows of
	 * P9b–P9j.
	 */
	'mechanics.run': (args) => {
		const m = 'mechanics.run';
		const input = coded('invalid-input', () => {
			const ir = needObject(m, args.ir, 'ir');
			const meta = needObject(m, ir.meta, 'ir.meta');
			needString(m, needObject(m, meta.genreConfig, 'ir.meta.genreConfig').id, 'ir.meta.genreConfig.id');
			if (ir.routines !== undefined && ir.routines !== null) needObject(m, ir.routines, 'ir.routines');
			const seed = typeof args.seed === 'string' ? args.seed : needNumber(m, args.seed, 'seed');
			const steps = needArray(m, args.steps, 'steps');
			steps.forEach((step, i) => needObject(m, step, `steps[${i}]`));
			return { ir, seed, steps };
		});
		input.steps.forEach((step, i) =>
			coded('unknown-op', () => oneOf(m, step.op, MECHANIC_STEP_OPS, `steps[${i}].op`)),
		);
		return runMechanicRuntimeCase(input);
	},

	/**
	 * `packs.compose { recipe?, world?, game?, engine?, catalog }` → core's
	 * `resolveComposition(request, catalog)`: the game's packs, its settings and
	 * activation, the overrides the composer wrote, and every refused choice. The
	 * args are a `conformance/packs/composition.json` case's `input` with the
	 * catalog beside it — `{ index, manifests }`, core's `packs/index.json` and
	 * each `packs/<id>/pack.json` as JSON (the files that corpus's `catalog`
	 * names); every other key is the request, passed to core unchanged. A choice
	 * core cannot honour is a refusal IN the answer; a recipe, preset, request
	 * or engine it cannot is an ERROR whose last_error carries core's code:
	 * `CompositionError: [<code>] …` or `GenreResolutionError: [<code>] …`.
	 * The row checks only the catalog's JSON shape (core's TypeScript types
	 * declare it; JSON cannot).
	 */
	'packs.compose': (args) => {
		const { catalog, ...request } = args;
		return resolveComposition(request, catalogOf('packs.compose', catalog));
	},

	/**
	 * `modules.activate { ir } | { genre } | {}` → `{ source, active,
	 * predicatePacks, hostInterfaces, reason }` — core's module activation, with
	 * the three answers kept apart exactly as Godot's fork answers them: a known
	 * genre (its bundle), an unknown one (`known: false`, no modules), and nothing
	 * declared (`source: 'undeclared'`, every pack, `active: null`).
	 */
	'modules.activate': (args) => {
		if (args.ir !== undefined && args.ir !== null) {
			const id = args.ir && args.ir.meta && args.ir.meta.genreConfig && args.ir.meta.genreConfig.id;
			if (typeof id !== 'string') return undeclared('the World IR carries no meta.genreConfig.id');
			return activated('worldIr', activeModulesForWorld(args.ir));
		}
		if (typeof args.genre === 'string') return activated('genre', resolveActiveModules(args.genre));
		return undeclared('no genre and no World IR was passed');
	},

	/** `modules.table` → core's `moduleActivationTable()` (= conformance/modules/genre-activation.json). */
	'modules.table': () => moduleActivationTable(),

	/**
	 * `prolog.packs { areas? }` → `{ packs: [{ area, prolog, runtimePredicates }],
	 * order, unknown }` — the rule-pack TEXT the activation names, in consult
	 * order (`PREDICATE_PACK_AREAS`; a `:- dynamic` must precede the clauses
	 * other packs add).
	 */
	'prolog.packs': (args) => {
		const wanted = Array.isArray(args.areas) ? new Set(args.areas.map(String)) : null;
		return {
			packs: PREDICATE_PACKS.filter((pack) => wanted === null || wanted.has(pack.area)).map((pack) => ({
				area: pack.area,
				prolog: pack.prolog,
				runtimePredicates: [...pack.runtimePredicates],
			})),
			order: [...PREDICATE_PACK_AREAS],
			unknown: wanted === null ? [] : [...wanted].filter((a) => !PREDICATE_PACK_AREAS.includes(a)),
		};
	},

	// ── village layout (U23, U36) ──
	// One row per op core's layout corpus may name (`LAYOUT_OPS`, then
	// `COMPOSITION_OPS`), each `layout.<op>`. The rows are written out rather than
	// generated so the adopted surface stays reviewable here; `layout.ops`
	// returns core's two lists so the layout gate (tests/layout_corpus.cpp) can
	// fail when core gains an op this table does not have.

	/** `layout.ops` → `{ layout: LAYOUT_OPS, composition: COMPOSITION_OPS }`, core's lists as core declares them. */
	'layout.ops': () => ({ layout: [...LAYOUT_OPS], composition: [...COMPOSITION_OPS] }),

	'layout.isDoorPartName': layoutRow('isDoorPartName'),
	'layout.faceYawOf': layoutRow('faceYawOf'),
	'layout.chooseDoorPart': layoutRow('chooseDoorPart'),
	'layout.bodyStature': layoutRow('bodyStature'),
	'layout.fitBuildingToLot': layoutRow('fitBuildingToLot'),
	// PL.native-survival-rows' re-pin: new in LAYOUT_OPS at core 6cd4b4e (PL.fit-front-line, PL.brightwater-door-facing).
	'layout.buildingAreaOf': layoutRow('buildingAreaOf'),
	'layout.findFitOverlaps': layoutRow('findFitOverlaps'),
	'layout.settleSeparation': layoutRow('settleSeparation'),
	'layout.settleBodies': layoutRow('settleBodies'),
	'layout.settleFittedBuildings': layoutRow('settleFittedBuildings'),
	'layout.settleClearance': layoutRow('settleClearance'),
	'layout.clearancePairGap': layoutRow('clearancePairGap'),
	'layout.markerClearance': layoutRow('markerClearance'),
	'layout.plantWallClearance': layoutRow('plantWallClearance'),
	'layout.settleBuildingMaxShift': layoutRow('settleBuildingMaxShift'),
	'layout.pairingSeatSink': layoutRow('pairingSeatSink'),
	'layout.layoutObstaclesOf': layoutRow('layoutObstaclesOf'),
	'layout.plantTrunkOutline': layoutRow('plantTrunkOutline'),
	'layout.layoutConstants': layoutRow('layoutConstants'),
	// PL.start-clearance (U78): the start's clear ground, new in LAYOUT_OPS at core f9aef13.
	'layout.startClearOutline': layoutRow('startClearOutline'),
	// PL.native-survival-rows' re-pin: a door's approach and the neighbour settle that keeps it clear, new at core 6cd4b4e.
	'layout.settleDoorFrontage': layoutRow('settleDoorFrontage'),
	'layout.doorApproachOutline': layoutRow('doorApproachOutline'),
	'layout.buildGroundPlan': layoutRow('buildGroundPlan'),
	'layout.gradeTerrain': layoutRow('gradeTerrain'),
	'layout.followSettledBuildings': layoutRow('followSettledBuildings'),
	'layout.pathMouths': layoutRow('pathMouths'),
	'layout.lanternsAtPathMouths': layoutRow('lanternsAtPathMouths'),
	'layout.keepPlantPropsOffPaving': layoutRow('keepPlantPropsOffPaving'),
	'layout.trimGeneratedPoints': layoutRow('trimGeneratedPoints'),
	'layout.keepLookNeighbours': layoutRow('keepLookNeighbours'),
	'layout.keepStatedRows': layoutRow('keepStatedRows'),
	'layout.planDistances': layoutRow('planDistances'),
	'layout.margins': layoutRow('margins'),
	'layout.readGroundLayers': layoutRow('readGroundLayers'),
	'layout.resolveGroundPaint': layoutRow('resolveGroundPaint'),
	'layout.groundNoise': layoutRow('groundNoise'),
	'layout.groundCoverage': layoutRow('groundCoverage'),
	'layout.groundLayerWeights': layoutRow('groundLayerWeights'),
	'layout.clump': layoutRow('clump'),
	'layout.lookHash01': layoutRow('lookHash01'),
	'layout.lookNeighbours': layoutRow('lookNeighbours'),
	'layout.lookPropStands': layoutRow('lookPropStands'),
	'layout.backdropRing': layoutRow('backdropRing'),
	'layout.backdropFrame': layoutRow('backdropFrame'),

	// ── village composition (B9) ──
	'layout.composeLaneNetwork': compositionRow('composeLaneNetwork'),
	'layout.transitionCoverage': compositionRow('transitionCoverage'),
	'layout.edgeBreakup': compositionRow('edgeBreakup'),
	'layout.groundTransitionCoverage': compositionRow('groundTransitionCoverage'),
	'layout.transitionBounds': compositionRow('transitionBounds'),
	'layout.auditGroundEdges': compositionRow('auditGroundEdges'),
	'layout.coverageAudit': compositionRow('coverageAudit'),
	'layout.propPurpose': compositionRow('propPurpose'),
	'layout.groupProps': compositionRow('groupProps'),
	'layout.auditPropGroups': compositionRow('auditPropGroups'),
	'layout.trimFloraOffSquare': compositionRow('trimFloraOffSquare'),
	'layout.yardRole': compositionRow('yardRole'),
	'layout.composeYards': compositionRow('composeYards'),
	'layout.lanternsOnRoutes': compositionRow('lanternsOnRoutes'),
	'layout.foliageKind': compositionRow('foliageKind'),
	'layout.composeFoliage': compositionRow('composeFoliage'),
	'layout.auditFoliageSpacing': compositionRow('auditFoliageSpacing'),
	'layout.assignHouseModels': compositionRow('assignHouseModels'),
	'layout.seatCapacity': compositionRow('seatCapacity'),
	'layout.seatVillagers': compositionRow('seatVillagers'),
	'layout.keepClearOfProps': compositionRow('keepClearOfProps'),
	'layout.composeVillage': compositionRow('composeVillage'),

	// ── hillside grading: the pads (PL.native-grading-plan-call, U115; core's NF.H3, ADR-0001) ──
	// Core's grading plan of a World IR and its point function, STATELESS: each call
	// computes the plan from the world it is sent. Core's
	// `conformance/hillside/pads.json` drives it (tests/hillside_corpus.cpp): each case
	// is one call per engine it names, with its points and otherPads. Pads only: the
	// stairs (ADR §6) and the tiled raster sidecar (§7) are not in core's module yet.

	/** `hillside.contract` → the data of `pads.json`'s `contract` (padIdPrefix, the pad and wall constants, the overlap lattice), core's constants at full precision. */
	'hillside.contract': () => hillsideContract(),

	/**
	 * `hillside.gradingPlan { world, engine, points?, otherPads? }` → `{ ok: true,
	 * engine, plan: { pads, walls, report, findings, dividers? }, points?: [{ label?, x,
	 * z, raw, graded }], padSet? }` — core's `computeGradingPlan`, its plan whole
	 * (pads ascending by id; walls with every vertex's `top` and `base`, already on
	 * core's 1 mm quantum; `dividers` only when neighbours were divided), in core's
	 * relative frame (metres over `[0, terrainSize]²`). A world core cannot place is
	 * its refusal VALUE `{ ok: false, engine, refused, message }`. `points` are read by
	 * core's point function (`raw` with no pads, `graded` with the plan's pads and
	 * `otherPads` in one set); `padSet`, present when `otherPads` is sent, is
	 * `checkPadSet`'s refusal string or null. `[invalid-input]`: `world` not an object;
	 * `points` not an array of objects with finite `x`, `z` (and a string `label` if
	 * any); `otherPads` not an array of `TerrainPad` objects.
	 */
	'hillside.gradingPlan': (args) => gradingPlanAnswer(gradingPlanArgsOf('hillside.gradingPlan', args)),
};

function notificationsView(model) {
	return { visible: plain(model.visible()), count: model.count() };
}

// ── the HUD rows' boundary (PL.native-hud-rows) ───────────────────────────────
// The line the props rows draw: core's numbers (and the compass's `mirrored`) reach core as
// they are, because core refuses them itself and its corpora pin those refusals (a yaw of
// null is `not_finite`, a `mirrored` of 1 is `not_boolean`, a world size of 0 falls back to
// 1024). What core cannot read (a position that is not an object, markers that are not an
// array, a feed list that is a string) and the strings core declares are `[invalid-input]`.

/** `GameNotification`'s members a push gives (NotificationStore.ts), and the op's clock. */
const HISTORY_PUSH_INPUT = [
	['title', tStr, REQ],
	['description', tStr, OPT],
	['icon', tStr, OPT],
	['color', tStr, OPT],
	['category', tStr, OPT],
	['at', tNum, OPT],
];

const tObject = (m, v, n) => needObject(m, v, n);

/** `CompassMarkerInput` (compass-model.ts): its id and its strings declared; its position's numbers are core's. */
const COMPASS_MARKER_INPUT = [
	['id', tStr, REQ],
	['position', tObject, REQ],
	['kind', tStr, OPT],
	['label', tStr, OPT],
];

/** The members `compassView` and `worldCompassView` read without a check of their own: `position` and `markers`. */
function compassViewArgs(method, args) {
	return declared(method, args, 'args', [
		['position', tObject, REQ],
		['markers', tList(tObj(COMPASS_MARKER_INPUT)), REQ],
	]);
}

/** `WorldNorthFacts` (compass-model.ts): absent or null states nothing; else an object whose `georeference` is absent, null or an object. */
function northFactsArg(method, value, name) {
	if (value === undefined || value === null) return value;
	needObject(method, value, name);
	const geo = value.georeference;
	if (geo !== undefined && geo !== null) needObject(method, geo, `${name}.georeference`);
	return value;
}

/** `MinimapVec3` (minimap-model.ts). */
const MINIMAP_VEC3 = [['x', tNum, REQ], ['y', tNum, REQ], ['z', tNum, REQ]];
/** A feed entry's ground position (`MinimapFeed`). */
const MINIMAP_XZ = [['x', tNum, REQ], ['z', tNum, REQ]];
const MINIMAP_SHAPES = ['diamond', 'circle'];

const MINIMAP_PROJECT_INPUT = [
	['worldSize', tNum, OPT_NULL],
	['position', tObj(MINIMAP_VEC3), REQ],
	['sizePx', tNum, REQ],
	['northYaw', tNum, OPT],
	['mirrored', tBool, OPT],
];

/** `MinimapMarker` (minimap-model.ts). `type` is any string: core paints an unknown one `text_primary`, size 4. */
const MINIMAP_MARKER = [
	['id', tStr, REQ],
	['type', tStr, REQ],
	['position', tObj(MINIMAP_VEC3), REQ],
	['label', tStr, OPT],
	['color', tStr, OPT],
	['shape', tOneOf(MINIMAP_SHAPES), OPT],
];

/** `MinimapFeed` (minimap-model.ts), member for member. A list, the player and the world size may be null: core reads them with `??` and `Number.isFinite`. */
const MINIMAP_FEED = [
	['playerPosition', tObj(MINIMAP_XZ), OPT_NULL],
	['worldSize', tNum, OPT_NULL],
	['settlements', tList(tObj([['id', tStr, REQ], ['name', tStr, OPT], ['position', tObj(MINIMAP_XZ), REQ]])), OPT_NULL],
	['npcPositions', tList(tObj([['id', tStr, REQ], ['name', tStr, OPT], ['position', tObj(MINIMAP_XZ), REQ]])), OPT_NULL],
	['questMarkers', tList(tObj([['id', tStr, REQ], ['title', tStr, OPT], ['position', tObj(MINIMAP_XZ), REQ]])), OPT_NULL],
	['questObjectiveMarkers', tList(tObj([
		['id', tStr, REQ],
		['questTitle', tStr, OPT],
		['position', tObj(MINIMAP_XZ), REQ],
		['color', tStr, OPT],
		['shape', tOneOf(MINIMAP_SHAPES), OPT],
	])), OPT_NULL],
	['questItemMarkers', tList(tObj([['id', tStr, REQ], ['itemName', tStr, OPT], ['position', tObj(MINIMAP_XZ), REQ]])), OPT_NULL],
	['noticeBoards', tList(tObj([['id', tStr, REQ], ['position', tObj(MINIMAP_XZ), REQ], ['questCount', tNum, REQ]])), OPT_NULL],
];

const MINIMAP_PLACED_INPUT = [
	['sizePx', tNum, REQ],
	['scale', tNum, OPT],
	['theme', tObject, OPT],
	['northYaw', tNum, OPT],
	['mirrored', tBool, OPT],
];

/**
 * A `placed` op's theme as core's `ColorRoleResolver`: role → colour as data (core's corpus
 * runner's `themeOf`). Every colour a string, and a colour for every role a marker with no
 * colour of its own paints with, or `[invalid-input]` before core is asked.
 */
function minimapTheme(method, model, theme) {
	return coded('invalid-input', () => {
		for (const [role, colour] of Object.entries(theme)) needString(method, colour, `op.theme.${role}`);
		for (const marker of model.markers()) {
			if (marker.color !== undefined && marker.color !== null) continue;
			const tone = model.toneFor(marker.type);
			if (!hasOwn(theme, tone)) throw refuse(method, `\`op.theme\` has no colour for role '${tone}' (marker ${JSON.stringify(marker.id)})`);
		}
		return { color: (role) => theme[role] };
	});
}

function minimapView(model) {
	return {
		worldSize: model.worldSize(),
		visible: model.isVisible(),
		markerCount: model.markerCount(),
		markers: plain(model.markers()),
		player: plain(model.player()),
	};
}

function pauseView(model) {
	return {
		open: model.isOpen(),
		active: model.activeTab(),
		visibleKeys: model.visibleKeys(),
		visibleTabs: plain(model.visibleTabs()),
	};
}

function loadingView(model) {
	return {
		phase: model.currentPhase(),
		progress: model.progress(),
		label: model.label(),
		tip: model.tip(),
		complete: model.isComplete(),
	};
}

/**
 * A rejection's text. Core's errors that carry a machine-readable `code`
 * (`GenreResolutionError`, an op failure wrapping one) keep their name and gain
 * a `[code] ` prefix, so a host reads the code without parsing prose:
 * last_error = `insimulcore: <Name>: [<code>] <message>`.
 */
function asRejection(err) {
	if (err && typeof err === 'object' && typeof err.code === 'string') {
		const wrapped = new Error(`[${err.code}] ${err.message}`);
		wrapped.name = err.name || 'Error';
		return wrapped;
	}
	return err;
}

globalThis.__insimul_core_dispatch = function (method, argsJson) {
	if (method !== 'core.diagnostics') clearDiagnostics();
	const fn = Object.prototype.hasOwnProperty.call(METHODS, method) ? METHODS[method] : null;
	if (!fn) {
		return Promise.reject(new Error(`insimulcore: unknown method "${method}"`));
	}
	// `Promise.resolve().then(...)` so a synchronous throw inside `fn` becomes a
	// rejection the host reports through last_error(), never a C-level exception.
	return Promise.resolve()
		.then(() => {
			const args = argsJson ? JSON.parse(argsJson) : {};
			if (args === null || typeof args !== 'object' || Array.isArray(args)) {
				throw new Error(`insimulcore: ${method}: the arguments must be a JSON object`);
			}
			return fn(args);
		})
		.catch((err) => {
			throw asRejection(err);
		});
};
