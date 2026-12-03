# Third-party components

> **[`NOTICE`](NOTICE) is the legal artifact; this file is the engineering one.**
> `NOTICE` says who owns each component and under what terms, and reproduces the
> license texts that have to travel with every copy (Apache-2.0 §4(d)). This file
> says where each pin lives, how the vendored bytes are tied to an upstream
> commit, and how to bump one. Neither replaces the other, and the `attribution`
> ctest checks that every stanza in `NOTICE` names the same pin the build reads
> from the locations below.

This repository builds **two** libraries, and each vendors its own dependency:

| Library | Header | Vendors |
|---|---|---|
| `libinsimul` | `include/insimul.h` | Trealla Prolog (committed under `vendor/trealla/` at a pinned commit) |
| `libinsimulcore` | `corebridge/include/insimulcore.h` | QuickJS + a generated `@insimul/core` bundle (both committed) |

Everything below is permissively licensed (MIT / BSD-style / Apache-2.0) and
compatible with redistribution in the prebuilt binaries that the engine plugins
consume.

**Every pin has exactly one authoritative location, and the build reads it from
there** — so a stamp can never claim something other than what was compiled:

| Dependency | Pin lives in | Reported by |
|---|---|---|
| Trealla | `commit` in `vendor/trealla/VENDORED.json` | `insimul_version()` |
| QuickJS | `corebridge/vendor/quickjs/VERSION` | `insimul_core_version()` |
| `@insimul/core` bundle | `coreCommit` in `corebridge/vendor/core/VENDORED.json` | `insimul_core_version()` |

## Trealla Prolog

- **Repository:** https://github.com/trealla-prolog/trealla
- **Pinned commit:** `07de013677af760a8bca0594ae4b2bef158a3cde`
- **Tag at pin:** `v2.106.1`
- **License:** **MIT** (SPDX `MIT`) — Copyright (c) 2020 Andrew George Davison.
  Resolved by reading the license text at the pinned commit, not from a
  classifier: GitHub's API reports `NOASSERTION` for this repository. The
  evidence, the bundled components' licenses, and the exact `NOTICE` text to
  ship are in [`docs/TREALLA_LICENSE_FINDING.md`](docs/TREALLA_LICENSE_FINDING.md).
- **How it's vendored:** a source drop, **unmodified**, committed under
  `vendor/trealla/` — `src/`, `library/`, `util/bin2c.c`, `LICENSE` and
  `ATTRIBUTION` (upstream's `tests/`, `samples/`, `docs/`, `man/` and `Makefile`
  are omitted; this build does not use them). **The build performs no network
  fetch.** libinsimul is layer zero for four engine runtimes, the Rust server
  and every save file; a build of it must not depend on an upstream
  single-maintainer repository staying reachable or unchanged.
- **How you know it is really upstream's source:** `vendor/trealla/VENDORED.json`
  records the *git object id* of every vendored path, taken from upstream's tree
  at the pinned commit. The `trealla_vendor` ctest recomputes those ids offline
  (`git write-tree` over a throwaway index) and compares — so the bytes on disk
  are tied to a commit in `trealla-prolog/trealla`, not merely to a hash we
  invented. It also fails if the recorded pin drifts from the pin the build used,
  or if a `FetchContent` of the engine reappears. Each check is run against a
  tampered fixture too, so the gate is proven able to fail.

To bump: replace the files under `vendor/trealla/` from a fresh checkout of the
new commit, update `commit`/`tag`/`gitObjects` in `vendor/trealla/VENDORED.json`
together, re-run the build + conformance suite, re-check the license text (§8 of
the license finding), and record the change here. Because this PRD's `autoMerge`
is off, a human reviews toolchain/pin changes before merge.

### Components bundled inside Trealla

Trealla itself vendors these; they are compiled as part of `libinsimul`:

- **imath** (`src/imath/`) — arbitrary-precision integer/rational arithmetic,
  by M. J. Fromberger. MIT license.
- **isocline** (`src/isocline/`) — line editor, by Daan Leijen. MIT license.
  Used instead of system `libedit`/`readline` for portability.
- **Prolog standard library** (`library/*.pl`) — Prolog-Commons / SWI-Prolog
  derived predicates; see Trealla's `ATTRIBUTION` file. **BSD-2-Clause**
  (verified: two clauses, no "no endorsement" clause) — Mark Thom,
  Jan Wielemaker, Richard O'Keefe, University of Amsterdam / VU University
  Amsterdam / SWI-Prolog Solutions b.v. Its clause 2 requires the notice be
  reproduced in the documentation shipped with a binary, and these predicates
  are embedded in every `libinsimul` artifact — so this one is a real
  obligation on every engine plugin, not a formality.
- **mini regex** (`src/sre/`) — small regex module inspired by Rob Pike's code.
  **Unlicense** (public-domain dedication), *not* MIT.

Full license texts are committed with the source: `vendor/trealla/LICENSE`,
`vendor/trealla/ATTRIBUTION`, `vendor/trealla/src/imath/LICENSE`,
`vendor/trealla/src/isocline/LICENSE`, `vendor/trealla/src/sre/LICENSE`. Every
identifier above was read out of those files at the pinned commit — see
[`docs/TREALLA_LICENSE_FINDING.md`](docs/TREALLA_LICENSE_FINDING.md).

## QuickJS — the JS engine inside `libinsimulcore`

`corebridge/` embeds **QuickJS** so `@insimul/core`'s TypeScript can run behind a
C ABI (`corebridge/include/insimulcore.h`). See `corebridge/README.md`.

- **Upstream:** https://bellard.org/quickjs/ (Fabrice Bellard, Charlie Gordon)
- **Pinned version:** `2025-04-26`
- **Where the pin lives:** `corebridge/vendor/quickjs/VERSION`, read by
  `corebridge/CMakeLists.txt` into `CONFIG_VERSION`, which
  `insimul_core_version()` reports. That is the same discipline as Trealla's
  commit pin — one authoritative location, read by the build.
- **License:** MIT — `corebridge/vendor/quickjs/LICENSE`
- **How it's vendored:** a source drop, **unmodified**, committed under
  `corebridge/vendor/quickjs/`. Unlike Trealla it is not fetched, because a game
  developer who unzips an engine plugin into their project cannot be asked to
  init submodules or run a network fetch.
- **Only the engine core is taken.** `quickjs-libc` is deliberately excluded, so
  the embedded runtime has no filesystem, process or network access at all.

To bump: replace the files and the `VERSION` stamp **together**, rebuild, and run
`ctest --test-dir build` (`corebridge_smoke` asserts the reported pin matches the
one CMake read) plus the radiant corpus gate.

## `@insimul/core` bundle — generated, not third-party

`corebridge/vendor/core/` holds `@insimul/core` bundled to a single script and
embedded as a C array, so `libinsimulcore` is one self-contained artifact (the
same reason `libinsimul` embeds its boot Prolog). It is a **generated build
artifact**, not third-party source and not hand-written.

- **Source:** `@insimul/core` (`packages/core`), Apache-2.0 — the same
  TypeScript the web runtime executes. Zero lines of it are re-implemented here.
- **Pinned commit:** the INPUT pin is `coreCommit` in `corebridge/core-pin.json`
  (a full commit id, plus the exact `esbuild` version); the vendoring tool bundles
  core at exactly that commit with `git archive` — never a checkout's working tree
  — and records the result as `coreCommit` in `corebridge/vendor/core/VENDORED.json`,
  which the top-level `CMakeLists.txt` reads and `insimul_core_version()` reports.
  `--check` refuses a VENDORED.json that disagrees with the pin. That string is
  what to quote in a bug report about core behaviour. Today: `6a2b0d1`, core `main` (2026-12-03,
  PL.native-bundle-core-r5: core's step 6 fixes, the audio cue keys, a save's level and the r5 cleanup; the build plan's
  settle spacing, which the `genrePieces.*` rows answer, a pass that parks every world vehicle, which the new
  `props.vehicle.pass` row answers, one weather announcement per advance and the quest rows' counted words; no new
  vendored file). Before that, `b67a459`, core `main` (2026-12-01,
  PL.native-bundle-core-r4: five more system packs, whose manifests join the vendored catalog (44 of them), shops in a
  village game (PL.core-village-shop), which the `packs.compose` row answers, quest completion times in a save, which the
  `save.village.write` and `.read` rows carry, and who a talk objective names (PL.core-convert-talk-npc-id) with
  PL.core-cleanup-r4's quest text rules, which the `quest.*` rows answer). Before that, `ea57ec4`, core `main` (2026-11-28,
  PL.native-bundle-core-r3: the 13 system packs core landed after 45409ed, whose manifests join the vendored catalog (39 of
  them) that the `packs.compose` row composes from, and the villagers a grounded level brings in
  (PL.core-recipe-level-villagers), which the `genrePieces.levelVillagers` and `.levelConfine` rows run). Before that,
  `45409ed`, core `main` (2026-11-19,
  PL.native-bundle-core-r2: every core item landed after d88b6f0, among them run 22's four — the one-press rule
  (PL.core-interact-pick-precedence), which the `props.interactables.examinePick` and `.press` rows run, the load
  refusal codes, which the `ui.loadRefusal` row and the saves session answer, grammar objectives through the quest
  rows, and the ground-relative container y, which no row here reaches — plus the interior interact rule and the
  skill KB's live facts, which the `skill.kb.*` rows run). Before that, `d88b6f0`, core `main` (2026-11-16,
  PL.native-bundle-core: every core item landed after 6cd4b4e, among them PL.core-doorstep-rule's network answers,
  PL.core-ride-intent's rider intent, which the `traversal.rider.*` rows run, and the helper clauses of
  PL.core-helper-aggregate-all and PL.core-helper-sum-list). Before that, `6cd4b4e`, core `main` (2026-11-12,
  PL.native-survival-rows: P9c.core's survival needs, HUD bars and stamina (in since ac229a7) with
  PL.core-survival-rules' five host rules and grown corpora, which the `survival.*` rows run, and every other core
  item landed after 603063d, among them PL.core-camera-movement-gaps' `prop` solid kind and three new layout ops). Before that, `603063d`, core `main` (2026-11-11,
  PL.native-tutorial-save: PL.tutorial-progress-save's tutorial save block, which `ui.tutorial.readProgress`, the
  create rows' `progress` and the apply rows' `save` op carry, and PL.stale-corpora-checks). Before that, `6667999`,
  core `main` (2026-11-10, PL.native-ground-row: PL.movement-prose-split's `camera/movement-rules`, which the `camera.movement.*` rows now import
  so the bundle leaves core's movement prose out, and PL.core-doc-fixes; the `audio.ground.*` rows run PL.ground-from-ir's
  reading, already in at 431c95b). Before that, `431c95b`, core `main` (2026-11-10,
  PL.native-camera-movement: PL.movement-contract's movement contract that the `camera.movement.*` rows run,
  with PL.movement-followups; PL.ground-from-ir; PL.corpus-provenance-scrub, after which no vendored corpus
  names a private repository path; PL.interactables-cases and PL.core-props-docs). Before that, `72c658c`,
  core `main` (2026-11-10,
  PL.native-interact-target: PL.examine-props' interact rule that the `props.interactables.*` rows run,
  PL.disk-changed-step's `disk_changed` step, P9i.core's progression pack, PL.pickup-ring-search-case and
  PL.tutorial-corpus-bundle's `*-corpus-host` modules). Before that, `7376894`, core `main` (PL.native-genre-hud-config's
  two commits on eff846a, landed on core `main` by fast-forward on 2026-11-10; it adds
  the genre HUD runner's `config_of` / `view_of` ops, and PL.native-title-rows kept it
  as core `main`; core `main` eff846a on 2026-11-10 holds the layout and
  composition rules the `layout.*` rows run, the composer the `packs.compose` row runs, P9a.core's genre HUD, rules
  panel and mechanic runtime the `ui.genreHud`, `ui.rulesPanel` and `mechanics.run`
  rows run, the mechanic step op list `mechanics.run` imports, P1.core-slots'
  save-slots session the `saves.slots.*` rows run, P6.core's props and
  inventory logic the `props.*` and `inventory.*` rows run, the pick-up
  placement the `props.pickups.*` rows run, and P8.core's title menu, tutorial
  quest and onboarding the `ui.titleFlow.*`, `ui.tutorial.*` and `ui.onboarding.*`
  rows run; see the pin's
  `coreRefNote`). The vendor directory also holds core's layout corpora, its
  pack-composition corpus, its P9a corpora, its save-slots corpus, its P6
  props, inventory and pick-up placement corpora and its P8 title-flow and
  tutorial corpora
  (`corebridge/vendor/core/conformance/`) and the pack
  catalog that corpus names (`corebridge/vendor/core/packs/`), copied byte for byte
  at the pin.
- **npm packages inside the bundle:** `zod` 3.25.76 (MIT), which core's
  `system-packs/schema` imports and the composer pulls in; recorded in
  `VENDORED.json`'s `npmModules` and attributed in `NOTICE`. It is bundled from the
  core checkout's installed packages (the vendoring tool resolves npm imports along
  that checkout's `node_modules` chain, plus any `--node-modules <dir>` given).
- **Generator:** `corebridge/tools/vendor-core-bundle.mjs` (esbuild), which also
  writes `corebridge/vendor/core/cases/` — core's own conformance corpora at the
  same commit, transcribed into bridge cases by `corebridge/tools/emit-bridge-cases.mjs`.
- **npm packages bundled:** none (`npmModules` in VENDORED.json records each one
  with its version if a future core import pulls one in — that would need its own
  NOTICE stanza).
- **How it's vendored:** committed, exactly like the conformance corpus
  (`conformance/VENDORED.md`) and for the same reason — this repo is standalone
  by design and cannot run a bundler against a package it does not contain.

### The drift guard

A vendored bundle that silently falls out of step with `packages/core` is the
same hazard the conformance corpus had, so it is checked the same way — by hash,
in a ctest that cannot rot unrun (`core_vendor`):

```sh
node corebridge/tools/vendor-core-bundle.mjs --check                   # runs in ctest
node corebridge/tools/vendor-core-bundle.mjs --check --core <core checkout>
```

`--check` verifies a **sha256 per file** against `VENDORED.json`'s `files` map,
over the generated artifacts (bundle, C array, header, case files) AND their
inputs (`corebridge/js/*.js`, the case emitter, the pin) — so a hand-edited
bundle, a stale C array, or an input edit that was never re-vendored each fail
loudly. It cannot see core changing *underneath* the bundle; only `--core` can:
it re-bundles and re-derives the cases at the pin and diffs both byte for byte.
`<core checkout>` is any `@insimul/core` checkout that has the pinned commit and
an installed `node_modules` with the pinned esbuild. Set `INSIMUL_CORE_DIR` and
the `core_vendor` ctest passes it through.

To re-vendor (adopting more of core, or moving the pin):

```sh
node corebridge/tools/vendor-core-bundle.mjs --core <core checkout>
```

then rebuild and run `ctest -R corebridge` (the radiant gate and the case gates).
