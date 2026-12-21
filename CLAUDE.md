# insimul-native — conventions for the native Prolog core

## The ABI boundary is opaque
- `include/insimul.h` must **never** include Trealla headers, expose Trealla
  types, **or name a vendor** — not in a type, a macro or a format string. It is
  the contract three engine wrappers (C#/C++/GDScript) parse. Two ctests hold
  it: `abi` includes *only* `insimul.h` (no engine TYPE is reachable), and
  `abi_neutrality` (tests/run_abi_neutrality.sh) greps the header for vendor
  names and compiles a consumer that tries `#include "trealla.h"` — **each check
  also runs against a deliberately broken fixture and must fail it**. Keep that
  negative control when you touch the script; a gate that cannot fail is the
  failure mode this repo keeps re-learning.
- **The ABI's promises are written down in the header** (US-2): what a swap must
  reproduce (ISO semantics, the pinned `double_quotes`/`unknown` flags, the
  binding-set JSON byte for byte, an ISO error class on every failure, reserved
  `$` names) and what it may NOT (numeric term ordering, bounded-ness, the
  library set, arithmetic-functor names as predicates, error TEXT). Adding
  behaviour means adding it to one of those two lists.
  `docs/ABI_ENGINE_LEAK_AUDIT.md` §5 is the ledger of what each of the 19
  findings became.
- `src/insimul.c` is the only unit that includes `trealla.h`. It talks to Trealla
  through the **public** C API (`pl_create`, `pl_consult_fp`, `pl_query`/`pl_redo`,
  `set_quiet`, `set_opt`, `get_status`), never internal headers.

## Two engines, one tree: the engine PORT (tasklist 250)
- **`src/insimul.c` names no engine.** It talks to `src/insimul_engine.h` — three
  functions (`insimul_engine_open/close/run`) — and one `src/engine_<name>.c`
  implements them. `engine_trealla.c` is the default; `engine_swipl.c` is the D20
  spike's second engine. Pick with `-DINSIMUL_ENGINE=trealla|swipl`. The port is
  three functions because the C layer never walks terms: an engine only has to
  load a program and run a ground goal, and everything a host sees is produced by
  `insimul_boot.pl` on top of that. Adding engine surface means adding it to the
  port, not to `insimul.c`.
- `ctest -R abi_neutrality` check C enforces the shape: an engine header is
  reachable ONLY from `src/engine_*.c`, and `src/insimul.c` includes none. Both
  halves keep a negative control.
- **Behaviours `insimul.h` lists as NOT PROMISED are declared by the BUILD.**
  `INSIMUL_ENGINE_ROWS` in `CMakeLists.txt` (numeric term ordering, whether
  arithmetic functor names are also static predicates) is compiled into
  `tests/neutrality.c`, which reads them as properties. The vendor's name stays
  where the pin lives and out of the tests (leak L-02) — and the row still goes
  red if an engine changes behaviour without CMake being updated.
- **The snapshot set is a LEDGER, not a probe.** `'$snap_owns'/2` records every
  predicate the ABI created (assert, consult, restore, `:- dynamic`), and
  `'$snap_preds'/1` snapshots that. Asking `current_predicate/1 +
  predicate_property(dynamic)` instead only works on an engine whose instance
  starts empty; on one shared database it dragged the system's own dynamic
  predicates into the image. Never go back to the probe.
- SWI is **located, not vendored**: `scripts/build_swipl.sh` holds the pin and the
  configure flags and writes `INSIMUL_SWIPL_PIN` into the prefix, which
  `cmake/swipl.cmake` reads into the version stamp. That is a spike shape, not a
  shipping shape — see `docs/SWIPL_SPIKE.md` §"G-10". `--target wasm` produces a
  SECOND, differently-shaped prefix (`lib/libswipl.a` + `include/` + `home/`);
  the pin file's `target=` says which, and `cmake/swipl.cmake` refuses the wrong
  one rather than link a host build into a wasm module.
- **`cmake/wasm.cmake` names no engine.** Anything an engine needs beyond its
  objects reaches the wasm link as `INSIMUL_ENGINE_WASM_LINK_OPTIONS` and
  `INSIMUL_ENGINE_WASM_PRELOAD_DIR`/`_MOUNT`, set by that engine's own cmake
  module. An engine whose Prolog library is not compiled in ships it as an
  Emscripten `--preload-file` image, which makes the browser payload THREE files
  — and a data package is resolved relative to the PAGE, so every JS caller must
  pass `locateFile` (`tests/wasm_*.mjs`, `scripts/wasm_payload.mjs` do).
  `node scripts/wasm_payload.mjs <build-dir>` is the one place payload bytes get
  quoted: it counts every file and refuses to print a partial total.
- Every place SWI could not implement the ABI cleanly is a NUMBERED GAP in
  `docs/SWIPL_SPIKE.md` §3. The one that is a correctness difference rather than
  packaging is **G-05: `op/3` is not KB-scoped in SWI**, so one world's operators
  reach another world's source.
- **The spike's ANSWER is `docs/SWIPL_MEASUREMENT.md`, and it is a NO** — SWI
  missed the bar on size alone (2.55x shipped natively, 2.33x over the wire) and
  beat the incumbent on startup, on memory, and matched it byte for byte on all
  76 corpus cases on all three legs. Trealla stays; `chief/252` stays parked.
  Do not re-derive that verdict from the tables — and do not quote a figure from
  it without `scripts/measure.sh` having produced it.

## Measuring the two engines (US-3)
- **`scripts/measure.sh` is the one command**, and it REGENERATES the doc: the
  tables in `docs/SWIPL_MEASUREMENT.md` live between
  `<!-- BEGIN/END GENERATED: <id> -->` markers that `scripts/measure_report.mjs`
  splices. Prose around them was written against the run in
  `bench/results/measurements.json`; a re-run that moves a figure materially
  makes the prose wrong, and fixing the prose is part of re-running.
- **The world is a COMMITTED fixture, not something the benchmark invents.**
  `bench/world/` (6 files, 1,630 clauses, 143,807 bytes) + `QUERIES.txt`, both
  generated deterministically by `bench/world/generate.mjs` (fixed LCG, no
  clock). `measure.sh` runs `generate.mjs --check` BEFORE it times anything, so
  a mutated world fails the measurement instead of silently changing what every
  published figure describes.
- **Two cross-checks make the comparison legitimate, and both are hard errors**:
  every record carries its own `insimul_version()` stamp, which the reporter
  matches against the tree it was told to measure (measuring the wrong build
  tree is the easiest mistake here and the hardest to see in a finished table),
  and every leg of both engines must report the SAME solution total for the same
  world. One harness per leg, shared by both engines: `tests/bench.c` (built by
  the default build, deliberately NOT a ctest — a benchmark's wall clock is not
  a gate), `rust/insimul/examples/bench.rs`, `scripts/wasm_bench.mjs`.
- **Size means TOTAL BYTES SHIPPED, never the library file.** With SWI,
  `libinsimul.a` is 40 KB against 3.3 MB and its `.wasm` is smaller than
  Trealla's — because its Prolog library is a 6.5 MB home tree / 2.7 MB `.data`
  image beside it. The build states that itself: `INSIMUL_ENGINE_RUNTIME_DIR`
  (set in the engine's own cmake module) becomes a `runtime=` line in
  `<build>/insimul-link.txt`, so `measure.sh` sizes "everything shipped" without
  naming an engine.
- **`<build>/insimul-link.txt` is how a NON-CMAKE consumer links this tree.**
  `rust/insimul-sys/build.rs` replays it (`search=`/`lib=`), and
  `rust/insimul/build.rs` replays the `rpath=` line — a build script's
  `rustc-link-arg` only reaches its OWN package's targets, and the binaries that
  must start (tests, examples) are the wrapper crate's. Without it every Rust
  binary on a located engine dies in dyld before `main`. Point the Rust leg at
  the other engine with `INSIMUL_LIB_DIR=<build-dir>`.
- **A loaded host inflates the SLOWER engine most** (more phases to be
  descheduled in): at load 18 on this 14-CPU host Trealla's wasm `create` read
  244 ms instead of 86 ms while no SWI figure moved. The load average is
  recorded in the published provenance table and `measure.sh` warns when it is
  above the CPU count. Also: the first process of a run pays cold file cache
  (SWI's first `create` ~12 ms vs a ~7 ms median), which is why nothing here is
  ever measured with one sample.

## Engine neutrality lives in the bootstrap (US-2)
- **Flags the output depends on are PINNED, never inherited**: `insimul_boot.pl`
  sets `double_quotes = chars` and `unknown = error` at load. Changing either is
  changing the ABI, not a build detail.
- **Errors cross as `ERR <class> <term>`**: `'$err_lines'/3` is the single place
  an exception becomes a record. It classifies with `'$err_class'/2` (ISO
  7.12.2's ten names + `unknown`) and normalises the error CONTEXT with
  `'$err_norm'/3`, so a host is never told its syntax error happened inside
  `read_term_from_atom/3`. C splits the class off in `split_err`/
  `set_error_record`; `insimul_last_error_class()` exposes it. Never make a
  consumer string-match `insimul_last_error()`.
- **`$`-prefixed names are a boundary, not a convention**: `'$guard'/2` walks
  every host term (query goal, asserted/retracted term, consulted clause and
  directive) and throws `permission_error(access, private_procedure, N/A)`.
  Before US-2, `'$ij_str'(user_output, hi)` from an ordinary goal printed to the
  process's stdout.
- **A directive that raises OR fails fails the whole consult** (`'$run_directive'/2`).
  It used to be swallowed by `catch(_, _, true)`, so a misspelled
  `:- set_prolog_flag(...)` loaded "successfully".
- **The binding-set JSON is RFC 8259 and lossless**: `'$ij_esc'/2` escapes every
  C0 control; integers past 2^53-1 become `{"bigint":"<digits>"}`; `inf`/`nan`
  become `{"float":…}`; the cons functor is normalised to `"."` whatever the
  engine calls it. Five wrappers parse this — extend the shape in the header,
  `docs/c-abi.md`, `rust/insimul/src/term.rs` and `tests/neutrality.c` together.

## The C layer does not walk Prolog terms — the bootstrap does
- All term work (running goals, JSON-serializing solutions, catching exceptions,
  snapshotting) lives in **`src/insimul_boot.pl`**, consulted into every KB at
  create time. `cmake/gen_boot.cmake` embeds it as a NUL-terminated byte array
  (`insimul_boot_pl[]` / `_len`); `insimul.c` `fmemopen()`s it. To extend the ABI
  (US-LI3/LI4), add a `'$insimul_...'/N` helper there and a thin C wrapper.
- C↔Prolog data channel: C passes the goal/fact **inline as an escaped
  single-quoted atom** (`quote_atom`) and a **temp result-file path**; the helper
  writes tagged records (`SOL`/`ERR`/`OK`/`NONE`) one per line; C reads them back.
  This avoids process stdout/stderr entirely, so it stays per-KB / thread-safe.

## Trealla gotchas learned here (public C API)
- `pl_query` returns "ran without a *hard* error", not goal success; and its var
  dump goes to stdout. Give dispatch goals **no free top-level variables** and
  call `set_quiet(pl)` so nothing prints. Read solutions from the result file.
- Drive/free a sub-query with `while (pl_redo(q)) {}` (redo frees it when
  exhausted). Do **not** call `pl_done` on an already-exhausted query.
- `dynamic/1` does **not** exist as a runtime goal (only as a directive) — calling
  it throws `existence_error`. `assertz/1` auto-creates an undefined predicate as
  dynamic, so you don't need it to *populate* one — but you do need it to declare
  a predicate a KB only ever **calls** (the KINP corpus does this for `same_as/3`
  and `world_parent/2`), or the call raises instead of failing. Because the
  bootstrap consults via `read_term/3` + `call/1`, it must honor `:- dynamic`
  itself: `'$declare_dynamic'/1` does `asserta(H), retract(H)` on a fresh head
  (`asserta`, so the retract can only remove our placeholder, never a real clause
  of an already-populated predicate). `:- op/3` executed via `call/1` *does* affect
  subsequent `read_term/3`, so a read-term consult loop honors custom operators.
- Trealla's `consult/1` and loader print syntax errors to **C `stderr`** and can't
  be captured per-KB (fd redirection is racy and unreliable against Trealla).
  That's why consult is a transactional `read_term/3` loop in the bootstrap:
  syntax errors surface as **catchable** exceptions, and clauses are asserted only
  after the whole source parses (rollback on error).
- Capture a term's text deterministically with
  `with_output_to(atom(A), (current_output(S), <write to S>))` — `string(...)`
  renders oddly when re-written.
- **Create/destroy CYCLE hangs (process-global teardown) — FIXED IN `insimul.c`,
  do not re-add a keepalive.** `create → destroy(the last KB) → create` used to
  spin forever: `pl_destroy` calls `g_destroy()` when `g_tpl_count` hits 0 and
  re-`g_init`-ing then tearing down again never returns. US-2 moved the fix
  inside the library: `ensure_keepalive()` opens one engine instance on the
  first `insimul_kb_create` and never closes it. Every hand-rolled keepalive in
  this repo is gone; `abi_neutral_runtime` cycles KBs with none held, under a
  ctest `TIMEOUT` (the failure spins, so a clock is the only gate that catches
  it).
  **The internal instance must be BOOTSTRAPPED, not a bare `pl_create()`.** With
  a bare one, the third KB creation dies with SIGTRAP — the same crash
  `corebridge` independently hit and worked around. Keeping `g_tpl_count` above
  zero is necessary but not sufficient; consulting the bootstrap in that first
  instance is what makes it safe.
- **Arithmetic functors are also STATIC builtin predicates.** Names like `log`,
  `sin`, `max`, `gcd` are registered in `src/bif_functions.c` as `name/N`
  predicates, not just evaluable functors. So a user KB that uses e.g. `log/1` as
  a dynamic predicate hits `permission_error(modify, static_procedure, log/1)` on
  `asserta`/`assertz` — ISO allows it (there `log` is an evaluable functor only)
  and tau-prolog accepts it. The conformance harness handles this with a
  documented, printed amendment (rename), never a silent skip — see its
  `AMENDMENTS` table.
- **The runtime optimiser is OFF in every KB (`set_opt(pl, 0)` after the
  bootstrap; PL.native-kb-instantiation-error).** With it on, the pinned engine's
  frame recovery (trimming a clause's frame on exit when no newer choice point is
  left) LOSES BINDINGS on this tree's KBs, whose clauses are all `assertz`'d by the
  bootstrap: after a goal that backtracks through an asserted rule holding an
  if-then-else, variables bound before it read as unbound. A host query lost its
  own `variable_names` list, `'$ij_binds'` raised `instantiation_error(list)`
  outside the catch, the engine printed `   true  error(instantiation_error,list).`
  to stdout, and the answer came back as `[{}]`. It is layout-sensitive (the same
  program consulted by Trealla's own loader, or a slightly smaller one, does not
  show it), so the regression data is the programs that did:
  `corebridge/tests/prolog-engine/frame-bindings.json`. Do not switch the
  optimiser back on without re-running that file on the engine with it on; a pin
  bump is the moment to check whether upstream fixed it. Cost, measured on an arm64
  macOS host: the bench world unchanged within noise (query ~29 ms, 720 solutions, peak
  RSS +~1 MB); deep recursion holds more frames (a 3M-step tail-recursive count:
  peak 0.60 → 0.92 GB; a 300k-element list built and measured: 0.25 → 0.46 GB).
  Both runners that drive KBs from C now FAIL on any library output to stdout
  (`tests/stdout_guard.h`, in `prolog_engine_cases` and `genre_systems_corpus`) —
  a test-only fd 1 redirect around the calls under test, never a runtime one.

## The per-KB floor and the Prolog seam's cost (PL.native-consult-floor-leak)
- **What a KB leaves behind is stated as data, native's part and the engine's.**
  `kb_floor` (`tests/kb_floor.cpp` over `tests/kb-floor/cases.json`) replays
  create/consult/query/destroy cycles and held-KB ops and bounds the heap left
  per cycle. **Native's own part is nothing**: a query's solutions are kept as
  binding TERMS and rendered into the result stream (`'$insimul_query'`,
  `src/insimul_boot.pl`). Never build a binding set, or anything findall keeps,
  with `with_output_to(atom(_))`: the engine never frees such an atom, so every
  solution of every query used to stay for the process's life (~70 B each, past
  `insimul_kb_destroy`, and a held KB grew per query). Nor write SOL lines from
  inside the query's catch with the result stream open: a raised query then
  keeps ~48-96 B. Both shapes have a red case. **The engine's part is declared
  upstream**, each with a measured per-unit bound and a FLOOR so it goes red the
  day it stops being true: 32 B per engine instance (its library load's
  `atom_concat`); ~72 B per atom **new to the process** (one process-wide atom
  table, freed only when the last instance goes, which the L-01 keepalive never
  allows); and ~32-64 B per **quoted atom of 15+ characters or double-quoted
  string the reader reads** (vendored Trealla keeps those as reference-counted
  cells, not interned atoms, when read by `read_term`, which our transactional
  consult and the query parser use): once per occurrence in a consulted program,
  and once per run of a held KB's query whose text carries one. A program whose
  atoms repeat and are unquoted or short leaves nothing more. Measured after a
  warm-up, so the keepalive is outside the window. Registered only where the
  allocator reports bytes in use (macOS, glibc).
- **The seam no longer re-consults the world per fact.** `host-prolog-engine.js`
  still mirrors core's wasm-engine bookkeeping, but `assertFact(s)`/`retractFact`
  write into the HELD KB when that is provably the clause list a rebuild would
  make (plain fact, its predicate is its bucket and already declared, no
  mis-bucketed fact of that predicate; a retract only of a ground fact the KB holds
  exactly once and `retract/1` would take first) and rebuild otherwise. A skill take
  is a few hundred bytes of consult instead of the whole program and a fresh KB.
  One stated behaviour change: a query's own assert/retract survives the next fact
  write (the rebuild used to discard it). `prolog_engine_cases`
  (`tests/prolog_engine_cases.c`, corpus + driver in `corebridge/tests/prolog-engine/`)
  runs the shipped file and its rebuild-only oracle (the old code, in the driver)
  side by side in a real libinsimulcore runtime and fails on any difference in an
  answer or its ORDER, on a step's stated `cost` (KBs created, bytes consulted), and
  on the bridge's KB table growing (slots are reused now). Keep the oracle as it is:
  it is the definition of "exact".
- A disposed session's JS objects wait for QuickJS's cycle collector (the session
  graph is cyclic), so the bridge's heap per skill session is ~11 KB that plateaus,
  not a leak; `destroy()` drops the engine's program text at once so that wait
  never holds a world.

## The engine source is VENDORED here (US-3)
- **Trealla is committed under `vendor/trealla/`, not fetched.** libinsimul is
  layer zero — four engine runtimes, the Rust server and every save file sit on
  it — so its build must not depend on an upstream single-maintainer repo staying
  reachable. There is no `FetchContent` for the engine and none may come back;
  `trealla_vendor` fails on one. The drop is `src/`, `library/`, `util/bin2c.c`,
  `LICENSE`, `ATTRIBUTION` — upstream's `tests/`/`samples/`/`docs/`/`Makefile` are
  omitted. **Never hand-edit it**; see `vendor/trealla/VENDORED.md` to re-vendor.
- **Provenance is proven with git's own object ids, not a hash we invented.**
  `VENDORED.json`'s `gitObjects` holds upstream's tree/blob id for each vendored
  path at the pin; `tests/run_trealla_vendor.sh` recomputes them offline with
  `git write-tree` over a throwaway index (config-isolated, so nobody's
  `core.autocrlf` can make the gate lie). That ties the bytes on disk to a commit
  in `trealla-prolog/trealla`, and it catches an ADDED file — which a
  hash-per-listed-file manifest silently would not. Both negative controls (a
  tampered byte, an extra file) are part of the test.
- **The engine's license is RESOLVED, in writing:** `docs/TREALLA_LICENSE_FINDING.md`
  — SPDX `MIT`, read from the text, with the bundled components (imath MIT,
  isocline MIT, `sre` **Unlicense**, the Prolog library **BSD-2-Clause**) and the
  exact `NOTICE` stanza to ship. GitHub's API says `NOASSERTION` for Trealla and
  is wrong; cite the finding instead of re-asking a classifier. Re-read the text
  on every pin bump (§8 of that doc) — a `NOTICE` written against an unverified
  claim is the bug that survives going public.

## The conformance corpus is VENDORED here
- `conformance/prolog/*.json` is a mirror of `@insimul/core`'s
  `packages/core/conformance/prolog` (the source of truth) — the same vendoring the
  standalone engine repos do (`insimul-godot/conformance/`, unity, unreal). It is
  what makes the parity gates runnable from a fresh checkout with no sibling
  submodule. Re-sync it with the recorder (`tests/prolog_mirror_digest.cmake`
  `MODE=record`, from core's git objects at `corebridge/core-pin.json`'s
  `coreCommit`), never a hand copy; see `conformance/VENDORED.md`. It holds **all 37
  of core's files** at 6a2b0d1 (741 cases, no file changed since b67a459, where `quest-count-goals` gained 13; the row is complete) (PL.native-prolog-mirror-full slice 1 added `geo-map`,
  `mechanic-farming` and `mechanic-strategy`; slice 2 `mechanic-puzzle`,
  `mechanic-platformer`, `mechanic-business`, `mechanic-crafting` and
  `mechanic-equipment`; slice 3 `mechanic-combat`, `mechanic-dialogue`,
  `mechanic-fishing`, `mechanic-gameplay-state`, `mechanic-mining` and
  `mechanic-perception`; slice 4 `mechanic-routine`, `mechanic-skill`,
  `mechanic-stamina`, `mechanic-traversal`, `mechanic-volition` and
  `mechanic-weather`; slice 5, the last, `agent-ai`, `alive-negation`,
  `death-readers`, `placement` and `scaffold`, 97 cases).
  `conformance/PROLOG_MIRROR.json`'s `notMirrored` is `[]` and the digest gate
  refuses any name there ("incomplete mirror"), so a core file new at a moved pin
  must be recorded with `ADD=` in the same change, and the mirror cannot shrink
  back to a subset while staying green.
- **The mirror's BYTES are a gate, not only its answers.** `prolog_mirror_digest`
  holds every mirrored file to the sha256 of core's bytes at the pin recorded in
  `conformance/PROLOG_MIRROR.json`, refuses an extra, missing, renamed or changed
  file and a record taken at another commit than the pin, and with a core checkout
  holds the record itself to core's objects (record drift, an unlisted core file).
  The checkout is `-DCORE_DIR`, else `INSIMUL_CORE_DIR`, else by default the
  monorepo's sibling core (`../babylon/packages/core`, then
  `../insimul-runtime/packages/core`, found from the mirror's path; the one list is
  `tests/prolog_mirror_sibling.cmake`, which CMakeLists.txt includes too) when it holds
  the pin's commit; a stale sibling is named and set aside, and the PASS line names
  where the core came from, or why none was used (`-DCORE_DIR=` empty says the
  checks were turned off; `prolog_mirror_digest_optout` holds that wording).
  `prolog_mirror_digest_negative` proves each refusal (seven, nine with a core
  checkout). CMake looks for that sibling itself at configure time, and when one
  holding the pin is there the ctests require it: the digest must say it held the
  record to core's objects and the negative must refuse 9 of 9, so a script that
  lost its default lookup goes red rather than passing manifest-only with 7 of 7
  (a sibling gone after configure is named by the script from `-DEXPECT_SIBLING`;
  re-run cmake). A stale `pack-agreement.json`
  whose answers had not changed stayed green on every leg (self-sweep M22): grading
  answers cannot see stale bytes.
- **Every leg follows core's order rule** (core's `conformance/README.md`,
  "Order-independence"; U120(9)): `expected` is an unordered multiset — the same
  count, each solution matched once — in the C leg (`solutions_match`), the wasm
  leg (`solutionsMatch`) and the Rust leg (`solutions_match`). C
  (`order_rule_self_check`) and wasm (`orderRuleSelfCheck`) put five probes straight
  to the comparator, both lists given, and refuse to grade (exit 2) if one fails; the
  Rust test `order_is_not_significant_but_multiplicity_is` runs six one-case corpora
  through the engine (`run_case`), its answers fixed at `a, b` and only `expected`
  varied. Both cover the same four properties: a reordered list matches; a wrong
  multiplicity, a member never bound and an extra one do not. There is no `"unordered"` key
  (core never states one). Solution ORDER across legs stays held by
  `scripts/conformance_parity.sh`'s raw diff.
- `conformance/radiant/` is vendored the same way, for the **second** library —
  see "libinsimulcore" below and `conformance/RADIANT_PARITY.md`.
- **Every leg resolves the corpus the same way**: `INSIMUL_CONFORMANCE_DIR` (env) →
  the vendored `conformance/prolog` → the sibling
  `../insimul-runtime/packages/core/conformance/prolog`. That order is implemented
  in `CMakeLists.txt` (baked as `INSIMUL_CONFORMANCE_DEFAULT_DIR`) and in
  `rust/insimul/tests/conformance.rs`. Any new leg must follow it — and must
  **hard-fail** on a missing/empty corpus rather than skip (no vacuous passes).
- The `AMENDMENTS` tables in `tests/conformance.c`, `rust/insimul/tests/
  conformance.rs` and `tests/wasm_conformance.mjs` must stay in lockstep; all three
  print an `[AMEND]` line and the same
  `files / cases / passed / failed / amended` summary, so the legs are
  directly comparable (currently 37 files, 741 cases, 741 passed, 1 amended, since
  PL.native-bundle-core-r4; 728 cases since PL.native-prolog-mirror-full slice 5, which
  mirrored the whole of core's corpus;
  32 files and 631 cases after slice 4; 26 files and 513 cases after slice 3;
  20 files and 420 cases after slice 2;
  15 files and 261 cases after slice 1;
  12 files and 181 cases before it; 10 files
  and 76 cases until PL.native-bundle-core re-copied the mirror at core d88b6f0;
  PL.native-bundle-core-r2 re-copied the same 12 at core 45409ed;
  PL.native-bundle-core-r3 re-recorded all 37 at core ea57ec4, no file changed;
  PL.native-bundle-core-r4 re-recorded them at core b67a459, where only
  `quest-count-goals.json` changed; PL.native-bundle-core-r5 re-recorded them at core 6a2b0d1,
  no file changed). The
  legs compare a binding's JSON numbers as NUMBERS (C `jv_equal`, wasm `deepEqual`,
  Rust `terms_match`): core states `83` where Trealla's `Total / Count` binds `83.0`.
- **Cross-leg parity is a diff, not three green checkmarks.** Every leg supports
  `INSIMUL_CONFORMANCE_JSON=<path>`, writing one JSON-Lines record per case that
  carries the **raw** `insimul_query_next()` strings (not a reparsed model — the
  Rust leg uses `KnowledgeBase::solve_raw`, which exists for exactly this).
  `scripts/conformance_parity.sh` runs native + wasm + **rust** that way and
  `diff`s the records against native, so a difference in solution *order*, error
  wording or number formatting fails even when every leg still satisfies
  `expected`. A missing toolchain is a hard failure, not a skip (`--no-rust`
  makes skipping explicit). A new leg should emit the same records. Result
  today: 741/741 byte-identical on all three — see `conformance/WASM_PARITY.md`,
  which is where any future divergence gets documented (never skipped).
- The corpus carries the **KINP identity layer** (`identity.json`,
  `equivalence.json`, `worlds.json`, and a rewritten `gameplay.json`): entity
  atoms are CURIEs (`'insimul:ent:<id>'`, world-scoped
  `'insimul:world:<w>:ent:<id>'`), and `kb`/`query` are no longer atom-only — they
  contain compound terms (`id(ent, Ns, Local)`, `'@world'(W)`, `confidence(0.8)`).
  A CURIE is always a **quoted atom**, never a term to decompose; a world's local
  id may contain a percent escape (`alderforest%23save-7f`) that the engine must
  leave undecoded. See `@insimul/core`'s `conformance/README.md`.

## Snapshot / restore format (US-LI4)
- `insimul_kb_snapshot` serializes the **dynamic user clause set** only. Enumerate
  it with `current_predicate(N/A)` + `predicate_property(H, dynamic)` and drop
  `$`-prefixed names — the bootstrap's own predicates are loaded *static* (via
  `pl_consult_fp`), so the dynamic filter already excludes them; the `$` filter is
  belt-and-suspenders. `sort/2` the `N/A` list for deterministic predicate order;
  `clause/2` preserves assert order within a predicate. Result: **byte-identical**
  output for equal states (the `snapshot` ctest asserts it).
- Write clauses with `copy_term` → `numbervars(T,0,_)` → `write_term(S,T,[quoted(true),
  numbervars(true)])` so variables render as `A,B,C` (not `_G123`) and the text is
  BOTH re-readable by restore AND parseable by the wrappers' `prolog-fact-parser.ts`.
  The `snapshot_parse` ctest runs that real TS parser (via `node
  --experimental-strip-types`, gracefully skipping if node/submodule absent) over
  the committed golden fixture `conformance/snapshots/basic.snapshot.pl`.
- Snapshot's result file is **not** the tagged SOL/OK/NONE channel: line 1 is the
  status (`OK`/`ERR <term>`) and the image text follows (it is multi-line). Build
  the image into an atom first (`with_output_to`) so a serialization error is
  reported *before* any status byte is written. Restore reuses the transactional
  consult loop but parses the image first, then `retractall`s every dynamic pred,
  then asserts — so a bad image never destroys existing state.

## Versioning & packaging (US-LI5)
- **The version stamp names the engine as a VALUE, never a field.**
  `insimul <semver> (git <sha>, engine <name>/<version>/<commit>)`, and the
  package `VERSION` uses `engine_name`/`engine_version`/`engine_commit`
  (`trealla_*` survive as deprecated aliases for one re-vendor, asserted equal by
  `wasm_package_smoke`). A test that asserts the vendor's name here turns an
  engine swap into a red test in someone else's repository — that was leak L-02.
- **Semver has ONE source of truth: the tracked `VERSION` file.** `CMakeLists.txt`
  `file(STRINGS VERSION ...)` reads it into `project(... VERSION)` and compile defs;
  `insimul_version()` (src/insimul.c) embeds it; `scripts/package.sh` stamps it. To
  bump the version, edit `VERSION` only — do not hardcode it anywhere else. The
  engine pin has the same rule, but it lives with the DROP (US-3):
  `commit`/`tag` in `vendor/trealla/VENDORED.json` are authoritative —
  `CMakeLists.txt` reads them into `TREALLA_GIT_TAG`/`_COMMIT` and
  `scripts/package.sh` reads the same file, so a stamp can never name a commit
  other than the bytes compiled. Only `INSIMUL_ENGINE_NAME` still lives in
  `CMakeLists.txt`.
- `insimul_version()` is stamped from CMake compile defs (`INSIMUL_VERSION`,
  `INSIMUL_GIT_SHA` via `git rev-parse --short HEAD` at configure time,
  `INSIMUL_ENGINE_NAME`/`_VERSION`/`_COMMIT`). The `#ifndef` fallbacks in src/insimul.c only
  fire for a non-CMake compile. Applied to BOTH `insimul` and `insimul_shared`.
- `scripts/package.sh` builds `insimul_shared` and assembles `dist/<platform>/`
  (shared lib + `insimul.h` + `VERSION`). Platform from `uname` → `macos-arm64`
  etc. It reads the Trealla pin by `sed`-ing `CMakeLists.txt` (the authoritative
  pin), so the stamp can't drift from what was built. `dist/` is gitignored.
- **`--target wasm` is a sibling package, not a second mechanism** (US-3). The
  same script, the same `write_stamp` helper (only the `platform` field differs:
  `wasm32-emscripten`), so a browser host cross-checks its engine exactly as a
  Unity build does. Default target stays `native` — the existing no-arg
  invocation must keep behaving identically.
- The wasm package's identity lives in the generated `package.json`
  (`@insimul/prolog-wasm`, `type: module`, an `exports` map). Its `dependencies`
  are **empty on purpose**: the dependency direction is one-way, nothing here
  may depend on a JS consumer. Adding a file to the package means adding it to
  BOTH `files` and (if importable) `exports` — `tests/wasm_package_smoke.mjs`
  asserts every named path resolves.
- `wasm/index.mjs` is the package entry (`exports["."]`). It imports
  `./insimul.mjs`, the **generated** glue, so it only resolves once packaged
  under `dist/wasm/`; inside the repo import `wasm/insimul-api.mjs` and pass it
  the glue yourself (what `tests/wasm_*.mjs` do).
- Packaging ends by running `tests/wasm_package_smoke.mjs` over the assembled
  directory — layout, exports map, no-deps, a real query, and
  `insimul_version()` **byte-equal** to the `VERSION` stamp (rebuilt from its
  five fields), which is what makes shipping a stale `build-wasm/` a hard error.
  It also prints the raw/gzip/brotli size table `docs/consuming.md` records;
  regenerate those numbers from its output after any Trealla or Emscripten bump.
- **"Fetched, not inlined" is judged by `tests/wasm_glue_shape.mjs`, never by
  grepping for `data:application/octet-stream;base64,`.** Emscripten 3.1.50 –
  4.0.2 emit that string in every glue (an unconditional `isDataURI` helper;
  gone in 4.0.3), and 4.0.18+'s SINGLE_FILE embeds a raw string with no data URI
  at all, so the grep was wrong in both directions. The judge's three rules
  (names `insimul.wasm`; no data URI carrying a payload; glue < half the binary)
  each have a red case in `tests/wasm-glue-shape/cases.json`, replayed by the
  `wasm_glue_shape` ctest on the real glue; the package smoke adds the
  behavioural proof (a lone glue cannot start). There is no exact emsdk pin —
  the floor is 3.1.50 (`docs/webassembly.md`).

## The wasm target (US-1) — cross-build rules
- **One CMakeLists, two toolchains.** `emcmake cmake` sets
  `CMAKE_SYSTEM_NAME=Emscripten`, so `if(EMSCRIPTEN)` is the switch. Everything
  wasm-specific lives in **`cmake/wasm.cmake`**, `include()`d after
  `enable_testing()` followed by a top-level `return()` — the native test
  executables below that point are host binaries a cross build cannot run. Keep
  new wasm surface in that file, not scattered through `CMakeLists.txt`.
- **Host build-tools must not be cross-compiled.** `bin2c` has to *run* during
  the build, so under `CMAKE_CROSSCOMPILING` it is compiled at configure time
  with `find_program(... cc clang gcc)` + `execute_process`, not
  `add_executable` (which emcc would turn into a .js). Same trap applies to any
  future generator tool. `find_program` works on host paths because
  Emscripten.cmake sets `CMAKE_FIND_ROOT_PATH_MODE_PROGRAM BOTH`.
- **The wasm build is single-threaded on purpose.** `-pthread` in wasm ⇒
  SharedArrayBuffer ⇒ COOP/COEP headers on every embedding page. Upstream
  Trealla does the same (`NOTHREADS=1` for its WASI target); `USE_THREADS`
  defaults to 0 in `src/internal.h` and Emscripten's libc supplies the stubs.
- **`posix_spawnp` is the only symbol Emscripten's libc lacks** (Trealla's
  `process_create/3`). Stubbed to `ENOSYS` in `src/insimul_wasm_stubs.c` —
  deliberately NOT `-sERROR_ON_UNDEFINED_SYMBOLS=0`, which would silently turn
  every future missing symbol into a runtime abort.
- Link flags that are not optional: `-sSTACK_SIZE=8388608` (Trealla recurses
  deeply; the 64KB default overflows on ordinary goals) and `-sFORCE_FILESYSTEM=1`
  (the C↔Prolog channel `mkstemp`s under `/tmp`, which is MEMFS here).
- `EXPORTED_FUNCTIONS` in `cmake/wasm.cmake` **is** the wasm ABI — the linker
  garbage-collects anything unnamed. Adding a function to `insimul.h` means
  adding it there too.
- `INSIMUL_CONFORMANCE_DEFAULT_DIR` is resolved in `CMakeLists.txt` **above** the
  `if(EMSCRIPTEN) ... return()` block, because the wasm conformance ctest needs it
  too. `cmake/wasm.cmake` hard-errors at *configure* time if that directory holds
  no `*.json`, so a wasm build whose parity gate has nothing to run cannot even be
  generated.
- `wasm/insimul-api.mjs` is the hand-written JS wrapper. It keeps `insimul.h`'s
  ownership rules: borrowed `const char *` are `UTF8ToString`'d at the call site
  and never stored; handles are owned by one JS object that nulls them on
  release; argument strings are `malloc`/`free`d rather than `ccall`'s
  `'string'` marshalling (which copies onto the wasm **stack** — a snapshot
  image would blow it). `createKb()` no longer opens a keepalive KB — the
  library owns that now (see "Trealla gotchas") — and `InsimulError` carries
  `.class`, the ISO error class, alongside `.message`.

## libinsimulcore — the SECOND library (corebridge/)
- **Two libraries, two ABIs, one build. Do not merge them.** `libinsimul` is
  Trealla behind `include/insimul.h`; `libinsimulcore` is `@insimul/core`'s
  TypeScript in an embedded QuickJS behind `corebridge/include/insimulcore.h`.
  The only edge between them is that the second *consumes the first's public
  ABI* exactly as a game plugin does — `src/insimulcore.c` includes `insimul.h`,
  never `trealla.h`, and **no `insimul_kb` handle ever crosses `insimulcore.h`**.
  That last fact is what makes `insimulcore_shared` static-linking `libinsimul`
  safe: a host that also loads `libinsimul.dylib` gets an independent engine
  instance, not corrupted shared state.
- `insimulcore.h` is the contract Godot, Unity and Unreal all bind. It was moved
  here from `insimul-godot/gdextension/corebridge/` **byte-for-byte** and the two
  copies must stay `diff`-identical until Godot repoints at this one (its own
  tasklist). A header that forks between repos is the failure the promotion
  exists to prevent — change it here first, never in an engine repo.
- Everything corebridge-specific lives in `corebridge/CMakeLists.txt`, added from
  the root under `if(NOT EMSCRIPTEN)`. It is **not** built for wasm: a browser
  host runs core as the TypeScript it already is, so compiling a JS engine to
  wasm to run JS would be circular. Artifacts are forced into `${CMAKE_BINARY_DIR}`
  so `libinsimulcore.{a,dylib}` sit beside `libinsimul`'s — the engine repos'
  gates probe `<native>/build/libinsimul.*` and expect that flat layout.
- **Each vendored dependency has ONE authoritative pin location, and the build
  reads it from there**: Trealla's is `commit`/`tag` in
  `vendor/trealla/VENDORED.json`, read by the root `CMakeLists.txt` via
  `string(JSON ...)`; QuickJS's is `corebridge/vendor/quickjs/VERSION` →
  `CONFIG_VERSION`; the core bundle's is `coreCommit` in
  `corebridge/vendor/core/VENDORED.json`, regex'd out by the root `CMakeLists.txt`. `corebridge_smoke` then asserts
  `insimul_core_version()` reports both, so a stale vendored tree is a red ctest
  rather than a mystery in a bug report.
- **The evidence moves with the code.** Promoting the bridge promoted its gate:
  `tests/radiant/` holds `radiant_bridge.cpp` + `json_value`/`canonical_json`/
  `sha256` as **byte-for-byte copies** of insimul-godot's, and
  `conformance/radiant/` mirrors the 5-file/11-case corpus (digests recorded in
  `conformance/VENDORED.md`). Because the comparison code is literally the same
  file, "the promotion changed no behaviour" is a `diff` of the two runs, not an
  argument — both legs are byte-identical, recorded in
  `conformance/RADIANT_PARITY.md`. Never tidy those copies (the `INSIMUL_GODOT_*`
  guards stay); a copy you have edited is a copy you can no longer diff. They are
  test support, **not** a contract — that rule is `insimulcore.h`'s.
- **`enable_language(CXX)` is in the test section, not `project()`.** That gate is
  the only C++ in the repo and nothing shipped is C++, so `project(... LANGUAGES C)`
  stands and CXX is enabled next to `add_executable(insimulcore_radiant ...)`.
  It sits below the `if(EMSCRIPTEN) ... return()` block, so the wasm build never
  sees it.
- **The bundle is a function of its INPUTS, not of where core sits.** esbuild
  labels each bundled module with its path *relative to the process cwd*, so the
  artifact used to change bytes when core was reached by a different relative
  path — and `--check --core`, which re-bundles and diffs, would then report
  DRIFT on a perfectly correct tree. `bundle()` rewrites every label to a
  canonical name (`@insimul/core/src/…`, `corebridge/js/…`) before writing.
  Keep that: a gate that fires on a correct tree gets muted, and a muted gate is
  the failure mode this repo keeps re-learning. It is also what makes this
  bundle byte-identical to `insimul-godot`'s — previously true only because 104
  *copied* the artifact rather than re-bundling it.
- `corebridge/vendor/core/` is **generated** — never hand-edit it.
  `corebridge/tools/vendor-core-bundle.mjs --check` (the `core_vendor` ctest)
  verifies a sha256 per file from `VENDORED.json`'s `files` map. It hashes the
  **adapter inputs** (`corebridge/js/*.js`) as well as the generated outputs,
  because editing `js/entry.js` without re-vendoring leaves the shipping library
  running the old code while the source reads as the new — invisible to any
  output-only check. Only `--check --core <packages/core>` can see core drifting
  underneath the bundle; say so rather than implying the cheap check covers it.
- **`core_vendor` also pins `save.rules`' `extensionKeys`** (PL.native-save-extension-keys,
  U110): it evaluates the vendored bundle and fails unless every `save.rules` step under
  `corebridge/tests/cases/` naming `extensionKeys` states exactly the sorted registry
  keys (22 at 6a2b0d1, unchanged since 6cd4b4e); `--check --core` also holds them to core's `extensionRegistry`
  source at the pin. A re-pin that registers an extension must update those cases on
  purpose. `core_vendor_extension_keys_negative` (`tests/save-extension-keys-negative/`)
  must see five wrong statements named.

## The feature-phase method table (Features Round C0, 2026-10-15)
- **The bundle has an INPUT pin now: `corebridge/core-pin.json`** (`coreCommit`,
  a full id, and the exact `esbuild` version). `vendor-core-bundle.mjs --core
  <checkout>` bundles core AT THAT COMMIT via `git archive` into a throwaway dir —
  never the checkout's working tree — with the checkout's `node_modules` as
  `nodePaths`, and refuses any other installed esbuild. VENDORED.json's
  `coreCommit` is the RECORD (still what CMake reads); `--check` fails when record
  and pin disagree. The pin today is core `main` 6a2b0d1 (2026-12-03,
  PL.native-bundle-core-r5, U164(5), U171, U181: U164(5)'s six core fixes, PL.core-audio-cue-keys,
  PL.core-save-built-level and the seven slices of PL.core-cleanup-r5. One row is new,
  `props.vehicle.pass` (core's `parkVehicles`, 664 rows); `genrePieces.*` settle 2 m apart and keep
  a junction's gap, `weather.apply` announces once per `advanceTo` for the sky it ends on, the
  quest rows state a counted word as `objective_word_used`, `quest.hydrate` reads only the facts
  core's engine loads, and `packs.compose` brings inventory in for combat only with loot drops.
  `core-pin.json`'s `coreRefNote` and `ENGINE_BINDINGS.md` ("What changes at the 6a2b0d1 pin")
  list every changed answer and every corpus no row answers. Before that, core b67a459 (2026-12-01,
  PL.native-bundle-core-r4, U150(5): five more packs (composition.json 79 -> 122 cases over 44
  manifests), shops in a village game (PL.core-village-shop, so `packs.compose` answers more
  packs there), quest completion times (`questTimes`, through `save.village.write` and `.read`),
  who a talk names (talk-npc.json's marker cases, through `quest.markers` and
  `quest.minimapMarkers`) and PL.core-cleanup-r4's quest text rules (`quest.hydrate`). No row
  is new. `core-pin.json`'s `coreRefNote` lists the corpora that no row answers).
  Before that, core `main` ea57ec4 (2026-11-28,
  PL.native-bundle-core-r3, U150(1): the 13 packs core landed after 45409ed
  (composition.json 44 -> 79 cases over 39 manifests, 39 earlier answers changed only in
  `authored` and `version`; a manifest's `variants` may be a LIST, one axis per set, which
  `packs.compose` hands to core unread) and PL.core-recipe-level-villagers (U132(2), U133(2);
  build-plan.json 56 -> 84 cases with the ops `villagers` and `confine`, run by the new
  `genrePieces.levelVillagers` and `.levelConfine` rows). Core's `packs/cases.json` (the manifest
  validator) and `camera/modes.json` also grew; neither is vendored and no row answers either).
  Before that, core `main` 45409ed (2026-11-19,
  PL.native-bundle-core-r2, U124/U126: every core item landed after d88b6f0, among them
  run 22's four — PL.core-interact-pick-precedence's `press` op (8 interactables
  cases, run through the new `props.interactables.examinePick` and `.press` rows),
  PL.core-load-refusal-codes (every string a refused Load names is `invalid_format`,
  U126(2); the new `ui.loadRefusal` row and core's 20 `load_refusals`, transcribed
  into `cases/core-ui-save-slots.json`), PL.core-grammar-objective-type (through the
  quest rows; a hand case) and PL.core-container-y-ground-relative (scene placement,
  which no row here reaches) — plus PL.core-interior-interact-target's interior rule,
  whose two stands with no `y` the rows' own contract reads as data
  (`props.interactables.contract`: `standWithoutY`), and PL.core-skill-kb-live-facts'
  `compose`/`kb` ops, run by the new `skill.kb.*` rows). Before that, core `main`
  d88b6f0 (2026-11-16,
  PL.native-bundle-core, U115(1)/U116(3): every core item landed after 6cd4b4e, among
  them PL.core-doorstep-rule's network and village answers (48 doorstep cases, 33
  changed and 15 appended, which `layout_corpus` now runs on this library),
  PL.core-ride-intent's `intent`/`riders` steps (7 cases, run through the new
  `traversal.rider.*` rows and the session's `riderIntent`/`riders` ops),
  PL.core-placement-building-area's building-fit and settle answers,
  PL.core-vehicle-rules' and PL.core-gather-reach-tier's interact rows and contract
  tables (`vehicleTier`), and PL.core-helper-aggregate-all / PL.core-helper-sum-list's
  helper clauses in the bundle, with their `conformance/prolog` files
  `quest-count-goals.json` and `pack-agreement.json` added to the vendored mirror).
  Before that, core `main` 6cd4b4e (2026-11-12,
  PL.native-survival-rows: PL.core-survival-rules' five survival host rules and
  grown corpora, which the new `survival.*` rows run over P9c.core's needs, HUD bars
  and stamina; PL.core-camera-movement-gaps' `prop` solid kind, which
  `camera.movement.contract` states as `solidKinds`; three new layout ops, each a
  `layout.*` row; and G.cat-flags' refused genre flags and modules, which move
  some genre, pause-menu and composition answers). Before that, core `main` 603063d (2026-11-11,
  PL.native-tutorial-save: PL.tutorial-progress-save's tutorial save block — the
  registered extension `tutorial`, `readTutorialBlock`, and the `progress` option
  and `saveProgress()` of `TutorialQuestSystem` and `OnboardingManager` — which the
  tutorial and onboarding rows now carry, with its corpus; and
  PL.stale-corpora-checks, which changes nothing vendored here). Before that,
  core `main` 6667999 (2026-11-10, PL.native-ground-row: PL.movement-prose-split's split of core's movement
  contract, after which the `camera.movement.*` rows import
  `camera/movement-rules` and the bundle leaves the prose tables out, and
  PL.core-doc-fixes; the `audio.ground.*` rows run PL.ground-from-ir's reading,
  in since 431c95b). Before that, 431c95b (2026-11-10,
  PL.native-camera-movement: every core item the Unreal-first queue landed after
  72c658c — PL.movement-contract's movement contract and its corpus, which the
  `camera.movement.*` rows run, with PL.movement-followups' `missing-view-yaw`
  sight line and `slopeAtRest`; PL.ground-from-ir; PL.corpus-provenance-scrub,
  after which no vendored corpus names a private repository path;
  PL.interactables-cases' six cases and PL.core-props-docs' turned-tavern door
  case). Before that, 72c658c (2026-11-10,
  PL.native-interact-target: every core item the Unreal-first queue landed after
  7376894 — PL.examine-props' interact rule and its corpus, which the
  `props.interactables.*` rows run; PL.disk-changed-step's `disk_changed` step,
  which `saves.slots.apply` now takes; P9i.core's progression pack;
  PL.pickup-ring-search-case's six ring cases; and PL.tutorial-corpus-bundle's
  `*-corpus-host` modules, which the P8 rows import so the bundle reaches no save
  module). Before that, 7376894 (2026-11-10,
  PL.native-genre-hud-config: its two commits on eff846a, landed on core `main` by
  checked fast-forward; it gives core's genre HUD runner the `config_of` /
  `view_of` ops that the `ui.genreHud` row passes through, and 43 corpus cases).
  PL.native-title-rows (2026-11-10) found core `main` still at 7376894 and kept the
  pin: P8.core's title menu, tutorial and onboarding (ff599d7) were already in it;
  it added their rows and copied their two corpora.
  Before that, core `main` eff846a (2026-11-10, PL.native-pickup-settle: every core item the Unreal-first queue landed after
  ac229a7, among them P9f/P9g/P9h.core's packs, PL.quick-slot-one-based's 1-based
  `quickSlot` that the `saves.slots.*` rows pass through, and PL.quest-converter-gaps;
  core's pick-up placement and its corpus, which the `props.pickups.*` rows run,
  were already in at ac229a7). Before that, ac229a7 (2026-11-09,
  PL.native-props-rows: every core item the Unreal-first queue landed through
  PL.pickup-placement, among them PL.slots-delete-states' delete prompt and
  PL.quick-slot's dedicated quick slot that the `saves.slots.*` rows answer, and
  P6.core's props and inventory logic with its corpora that the `props.*` and
  `inventory.*` rows run). Before that, fc88be9 (2026-11-09, PL.native-catchup:
  core's `MECHANIC_STEP_OPS` that `mechanics.run` imports, the World IR's
  `['none']` modules form, and P1.core-slots' `SaveSlotsSession` with its corpus
  that the `saves.slots.*` rows run). Before that, f9aef13 (2026-11-07, P9a.native: it holds P9a.core's genre HUD, rules
  panel and mechanic runtime and their corpora); before that, b38e60d (2026-11-05, SP.composer-native: it holds
  SP.composer's composer and its corpus); before that, 4a46789 (2026-10-29, L.native-layout: it holds L1's layout rules and B9's
  composition rules); before that, c4b46c4 (the 2026-10-16 landing of tracks G and E and C0's wasm entry). To
  move it again: bump the pin, re-vendor, re-run `--check --core` and
  `ctest -R 'corebridge|core_vendor|layout|packs|corpus'` (every corpus ctest matches `corpus`: the P9a, saves-slots, props, pick-up, interactables, title-flow, tutorial, tutorial progress, camera movement, camera modes, audio ground, audio cues, hillside, survival, traversal (vehicles-only among them), headless build, build-log redaction, progression, village save, runtime save, interior save, villager pass-by, world-vehicle parking, HUD (notifications, compass, minimap), quest lifecycle and dock-operations ones and their negatives; `core-pin.json`'s `coreRefNote` lists them by name), then regenerate the generated hand cases
  (`node corebridge/tools/gen-hand-cases.mjs --core <checkout>`; `core_vendor` refuses them until you do) and the two pre-open
  reports (`node scripts/check-attribution.mjs . --report docs/pre-open/attribution.json`,
  `check-open-boundary.mjs . --rules scripts/open-boundary.rules.json --report docs/pre-open/open-boundary.json`) — NOTICE's `Pinned-Commit` must move too.
- **The layout rows (L.native-layout, U36) run core's layout corpus UNCHANGED.**
  `layout.<op>` is one row per op of core's `LAYOUT_OPS` / `COMPOSITION_OPS`, each
  calling core's own corpus boundary (`runLayoutOp` / `runCompositionOp`).
  `vendor-core-bundle.mjs` COPIES core's `conformance/layout/` and
  `conformance/layout-composition/` into `corebridge/vendor/core/conformance/`
  (hashed in VENDORED.json; `--check --core` byte-compares them) — never transcribe
  them into bridge cases. `layout_corpus` (`tests/layout_corpus.cpp`) runs them
  through `insimulcore.h`; `layout_corpus_negative` must see it fail a wrong
  answer. `gradeTerrain` at core's 2,049² cap is what sized the JS heap cap
  (192 MiB; it OOMs at 80).
- **The packs.compose row (SP.composer-native, U62(1)) runs core's composition
  corpus UNCHANGED**, the same way: `vendor-core-bundle.mjs` copies
  `conformance/packs/composition.json` and exactly the catalog files its `catalog`
  names (`packs/index.json`, `packs/<id>/pack.json`) to their core paths under
  `corebridge/vendor/core/`; `packs_corpus` (`tests/packs_corpus.cpp`) sends each
  case's `input` with `catalog: { index, manifests }` beside it and holds the answer
  to core's replay rule (exact JSON, or core's `[<code>]` in last_error);
  `packs_corpus_negative` must see it fail. The library carries no catalog: a
  binding sends the one it vendored at this pin.
- **The P9a rows (P9a.native, U84) run core's P9a corpora UNCHANGED**, the same
  way: `vendor-core-bundle.mjs` copies `conformance/ui/genre-hud-cases.json`,
  `conformance/ui/rules-panel-cases.json` and `conformance/modules/mechanic-runtime.json`;
  `tests/p9a_corpus.cpp` sends `{ op, ...input }` to `ui.genreHud` / `ui.rulesPanel`
  and `input` to `mechanics.run`, compared exactly; one ctest per row
  (`genre_hud_corpus`, `rules_panel_corpus`, `mechanic_runtime_corpus`) and
  `p9a_corpus_negative`; every case must be DRIVEN (the per-file line prints the
  driven count per op and `0 undriven`). `ui.genreHud` checks only `op` against
  core's `GENRE_HUD_OPS`, so a game's own settings (`config_of` / `view_of` over a
  world's `genreConfig` or a `recipe` on its `world`, PL.native-genre-hud-config,
  U92(2)) are projected by core's `genreHudConfigOf` and never restated in
  `entry.js` or a binding. A domain refusal those corpora pin is a VALUE; the rows'
  own refusals are errors with a code (`[unknown-op]`, `[invalid-input]`).
  `mechanics.run` is a stateless replay (core's `runMechanicRuntimeCase`), not a
  session: core keeps the per-step projection private, so a session would restate
  it (corebridge/README.md, "The P9a rows"). Its step-op list is core's
  `MECHANIC_STEP_OPS`, IMPORTED — never copy it back into `entry.js`.
- **The saves.slots rows (PL.native-catchup) are a SESSION over core's
  `SaveSlotsSession`**, held to core's `conformance/saves/slots.json`, copied the
  same way (`SAVES_CORPUS_FILES`). `tests/saves_slots_corpus.cpp` drives every
  `config`/`continue`/`rows`/`run` case through `saves.slots.create` and ONE
  `saves.slots.apply` per run step (the view after each step is the session's),
  and every `indicator` case (a bare indicator, which no session step shows)
  through the bare `saves.indicator.show` / `.tick` / `.view` rows over core's
  `ui/save-indicator-model` (PL.native-indicator-row, U132(1)): one row call per
  step with the indicator held by the runner, as an engine holds it, then the
  whole case again as one `saves.indicator.apply` batch. All 156 cases are
  driven; there is NO exemption any more, so an undrivable case of any op fails
  the run — add a way to drive it. `saves_slots_corpus_negative` must see a
  wrong config, a wrong run, a wrong indicator case (on both legs) and an
  undrivable indicator case fail.
- **The props and inventory rows (PL.native-props-rows, U89(2)) run core's P6
  corpora UNCHANGED**, copied the same way (`PROPS_CORPUS_FILES`:
  `conformance/props/{containers,documents,doors,notice-board}.json` and
  `conformance/ui/inventory-cases.json`; the inventory file shares
  `conformance/ui/` with the P9a corpora, so a file there belongs to the list that
  names it). `tests/props_corpus.cpp` drives EVERY case through the rows, one
  ctest per file (`props_*_corpus`, `inventory_corpus`) plus
  `props_corpus_negative`; no case may go undriven. Stateless rows answer one
  core function each; `props.reader.*`, `props.board.*` and `inventory.*` are
  sessions. The reader's and board's `apply` send every op to core's `step`
  (`applySteps` in `js/host-sessions.js`), because core answers an unknown action
  as its refusal VALUE `unknown_action` — do not route them through `applyOps`'
  op table, which would turn that value into an error. `props.contract` answers
  each corpus file's data tables from core's constants; never restate one in
  `entry.js`. `ui.trade` (core's `TradeModel`) is a different model from the
  inventory panel and stays its own row.
- **The pick-up settle rows (PL.native-pickup-settle, U91(2)) run core's
  `conformance/props/pickup-placement.json` UNCHANGED**, copied with the P6 set
  (`PROPS_CORPUS_FILES`) and driven by the same runner as
  `props_pickup_placement_corpus` (+ `props_pickup_placement_corpus_negative`).
  `props.pickups.{settle, sequence, clearance, pattern, ring}` are stateless, one
  core function each, answering the shape core's corpus runner records; they
  take and answer core's metres on its ground plane `(x, z)` and convert or
  mirror NOTHING — a binding maps its own frame in (`props.contract` →
  `props-pickup-placement.frames`). Refusals (`bad-spot`, `no-clear-spot`) are
  values. The runner holds the file's `numerics` to double precision and the
  contract's `constants` on their `value` (the `source` line is prose): keep both
  checks, they are what an engine port must also honour. Core's `isWalkable`
  callback has no row (nothing callable crosses the ABI); walkable ground is
  `walkable` areas.
- **The title, tutorial and onboarding rows (PL.native-title-rows, U92(1)) run
  core's P8 corpora UNCHANGED**, copied the same way (`TITLE_CORPUS_FILES`:
  `conformance/ui/title-flow.json`, which shares `conformance/ui/` and belongs to
  the list that names it, and `conformance/quests/tutorial.json`).
  `tests/title_corpus.cpp` drives EVERY case through `ui.titleFlow.*`,
  `ui.tutorial.*` and `ui.onboarding.*` (a title `session` case through a
  `saves.slots` session the title session links with `savesSession`; tutorial
  and onboarding sessions on a host clock at the file's `contract.t0`), prints
  the driven count per op and `0 undriven`, and holds each file's contract tables
  to `ui.titleFlow.contract` / `ui.tutorial.contract`; one ctest per file
  (`title_flow_corpus`, `tutorial_corpus`) plus one negative each. The title
  menu's `menu` fields go to core UNCHECKED (core reads a wrong-typed flag as its
  default, and the corpus pins that). The tutorial's state is core's
  `tutorialStateJson` and the bindings' changes core's `corpusBindings`, both
  IMPORTED from `quests/tutorial-corpus-host` (and the title ops and steps from
  `ui/title-flow-corpus-host`; core's PL.tutorial-corpus-bundle) — never from the
  corpus modules themselves, whose comparator import drags the save-file code
  into the bundle (−29,112 bytes at 72c658c), and never restated in `entry.js`. An
  op's `events` are what the quest raised on the session's bus, never the
  host's own event.
- **The tutorial save rows (PL.native-tutorial-save, U99(1)) run core's
  `conformance/saves/tutorial-progress.json` UNCHANGED**, copied with the save
  corpora (`SAVES_CORPUS_FILES`, beside `slots.json`) and driven by the title runner
  as `tutorial_progress_corpus` (+ `tutorial_progress_corpus_negative`). The save
  block is core's: `ui.tutorial.readProgress` answers core's `readTutorialBlock`
  (an unreadable block is a VALUE, `{ ok: false, keys }`); `ui.tutorial.create`'s
  `config.progress` and `ui.onboarding.create`'s `options.progress` read the stored
  block with it and refuse exactly those blocks as `[invalid-input]`; the `save` op
  on both apply rows is core's `saveProgress()`. Import `quests/tutorial-save`
  (it imports only a type), never `quests/tutorial-progress-corpus` (its comparator
  is the save-file code `UNBUNDLED_CORE_MODULES` refuses), which is why
  `ui.tutorial.contract` states the progress file's `clockStart`, `extensionKey`
  and `blockMembers` but not its runner lists; the runner holds those to the steps
  it maps. The restore rule is core's and is not restated: a lesson the game now
  teaches before a save's `current` becomes current (U99(2)).
- **The interact rows (PL.native-interact-target, U94(3)) run core's
  `conformance/props/interactables.json` UNCHANGED**, copied with the props set
  (`PROPS_CORPUS_FILES`) and driven by the same runner as
  `props_interactables_corpus` (+ `props_interactables_corpus_negative`).
  `props.interactables.{target, interact, meaning, host, noun}` are stateless,
  one core function each (`interactTarget`, `interactWithProp`,
  `propInteraction`, `noticeBoardHost`, `propNoun`), over ONE prop or one stand:
  the runner walks a case's `props` and `stands` and composes its board (`board`
  as stated, else `{ host, name }` from the `host` row and the settlement) the
  way core's runner does, and makes a `meanings` case's `count` from the rows'
  meanings — both projections self-tested. Do not widen a row to take the
  corpus's lists: the rows are what a binding calls. Core's metres on `(x, z)`,
  nothing converted. Refusals (`bad_position`, `not_offered`) are values; a
  position that is not a finite point goes to core (the corpus pins `x: "here"`).
- **The camera movement rows (PL.native-camera-movement, U95(5)) run core's
  `conformance/camera/movement.json` UNCHANGED**, copied as their own set
  (`CAMERA_CORPUS_FILES`; P7.core's `modes.json` beside it joined the set with
  PL.native-camera-mode-rows, below) and driven by the same runner as `camera_movement_corpus` (+
  `camera_movement_corpus_negative`). `camera.movement.{occluders, sideView,
  buildingSolid, move, slope, slopeAtRest, step}` are stateless, one core
  function of `camera/movement-contract` each (`sightOccluders`,
  `sideViewBlockers`, `buildingSolidOf`, `playerMove`, `slopeResponse`,
  `slopeAtRest`, `stepResponse`; since PL.native-ground-row imported from
  `camera/movement-rules`, which core's PL.movement-prose-split keeps free of the
  prose tables no row reads — importing `camera/movement-contract`, which
  re-exports `camera/movement-prose`, is refused by the vendor tool
  (`UNBUNDLED_CORE_MODULES`, with its own remedy)), taking a case's `input` as their args; the
  runner drives every case a second time with `solids` and `exclude` reversed
  (the file's `order` rule, as core's `checkMovementCase` does; self-tested), and
  holds the data tables (`modes`, `solidKinds` since 6cd4b4e, `storeyM`, `gait`, `ground`) to
  `camera.movement.contract` — an Area's `contract_row`, not `props.contract`.
  Import the contract module only, never `camera/movement-corpus` (its comparator
  is the save-file code `UNBUNDLED_CORE_MODULES` refuses). Core's metres in the
  IR's left-handed world frame, nothing converted or mirrored (Unreal's import
  maps it). Refusals (`missing-view-yaw`, `not-a-side-view`, `invalid-radius`,
  `invalid-move`, `invalid-walk`) are values; only `mode`, `feet`, `view`,
  `solids`, `exclude` and `running` are type-checked.
- **The camera mode rows (PL.native-camera-mode-rows, U241(2), U243(3)) run core's
  `conformance/camera/modes.json` UNCHANGED** (125 cases at 6a2b0d1), copied into
  the camera set beside `movement.json` and driven by the same runner as
  `camera_modes_corpus` (+ `camera_modes_corpus_negative`). Mode selection
  (`camera.modes.select` over plain values, `.selectGame` over a recipe and the
  world's settings), each mode's numbers (`.parameters`, `.fov`), the running
  camera (`camera.session.start`, `.step`) and the control table
  (`camera.controls.table`, `.action`, `.conflicts`) are one core function each of
  `camera/camera-select`, `camera/camera-modes` or `game-engine/logic/KeyboardMap`
  (never `camera/camera-corpus`: its comparator is the save-file code
  `UNBUNDLED_CORE_MODULES` refuses). The session rows are STATELESS: the host keeps
  `{ mode, offered, framing, resume, talking }` and the runner drives a `session`
  case one `.step` per event with the state carried, as a host does; core keeps no
  camera state in a save, so no row writes one. Every case is driven again with
  its `offered` and `start.offered` reversed (core's `checkCameraCase`); the data
  tables are held to `camera.modes.contract` (`photoMode` and `controls` keyed) and
  `camera.controls.table` to the contract's `controls`. Notes, refusals, `ignored`
  reasons, a null action and `selectGame`'s `{ error }` are values; only a field of
  the wrong JSON type is `[invalid-input]`. `selectGame` takes the world's `meta`
  and `player.camera` only, never the whole World IR. Hand cases:
  `corebridge/tests/cases/bridge-camera-modes.json`.
- **The ground reading rows (PL.native-ground-row, U97(3)) run core's
  `conformance/audio/ground.json` UNCHANGED**, copied as their own set
  (`AUDIO_CORPUS_FILES`, which since PL.native-step-clock-row holds P5.core's
  `cues.json` too) and driven by the same runner as `audio_ground_corpus` (+
  `audio_ground_corpus_negative`). `audio.ground.{placeAt, groundSurfaceAt,
  footstepAt}` are stateless, one core function of `audio/ground-from-ir` each,
  taking a case's `input` (`world`, `at`, `gait`) as their args and checking
  NOTHING: core reads every input itself and its corpus pins the reading (a world
  that is not an object has no ground and no settlement; an `at` that is not a
  finite point has no reading, null). The open ground `terrain.texture.ground` is a
  default, never a refusal. The runner drives every case a second time with the
  world's `geography.settlements`, `geography.groundSurfaces` and `entities.roads`
  reversed (`reversed_world`, the file's order rule as core's `checkGroundCase`
  drives it; self-tested), and holds `audio.ground.contract` to the file's
  contract: the file's `ground` table mixes data and prose, so the row states its
  data keys only (`tiers`, `kindDefaults`, `kindFallback`) and the runner compares
  on the row's keys (`keyed_tables`), plus `defaultFootstepSurface` whole. Import
  `audio/ground-from-ir` and `audio/footsteps` only, never `audio/ground-corpus`
  (its comparator is the save-file code). IR metres on `{x, z}`, nothing converted
  (Unreal's `Portable/InsimulAudioPlace` maps centimetres and its level offset in,
  then binds these rows in place of its interim reading).
- **The step clock row (PL.native-step-clock-row, U122(1)) runs the footstep cases
  of core's `conformance/audio/cues.json` UNCHANGED**, copied into the audio set
  (`AUDIO_CORPUS_FILES`) and driven by the same runner as `audio_cues_corpus` (+
  `audio_cues_corpus_negative`). `audio.stepFootsteps { state, dtSec, gait?,
  surface? }` → `{ state, step }` is core's `stepFootsteps` whole and STATELESS:
  the host keeps one `state` per body and sends back the one the last answer
  carried; the first is `audio.footsteps.contract`'s `initialState` (core's
  `INITIAL_FOOTSTEP_STATE`). The runner does the same: each `footstepRun` step is
  one call, and each `footstep` case is one call from the initial state with a
  frame of the longest gait interval (the step less its `foot` is `footstepCue`'s
  cue; no step must leave the initial state). The file's ambient and music ops
  reach no row: the runner counts and reports them as not reached (`Area::unreached`),
  and any other op still fails. `[invalid-input]` is the row's own boundary, not
  core's: a `state` that is not an object with a finite `elapsedSec` and a
  `nextFoot` of `left`/`right`, and a `dtSec` that is absent or not a finite number
  (core would read the last as 0); zero and negative frames, an unknown gait and an
  unknown or silent surface are core's answers. `audio.footsteps.contract` states
  the `footsteps` table's data keys (`gaits`, `surfaces`, `defaultSurface`) from
  core's constants, held to the file on those keys. Import `audio/footsteps` only,
  never `audio/audio-cues-corpus` (its comparator is the save-file code). Unreal's
  `insimul::audio::StepFootsteps` (`Portable/InsimulAudioCues`) is the P5 copy
  these rows retire.
- **The hillside grading rows (PL.native-grading-plan-call, U115, U128) run core's
  `conformance/hillside/pads.json` UNCHANGED**, copied as their own set
  (`HILLSIDE_CORPUS_FILES`, `conformance/hillside/` this set's alone) and driven by
  their own runner, `tests/hillside_corpus.cpp`, as `hillside_corpus` (+
  `hillside_corpus_negative`): core's `hillside-grading-corpus.ts` step for step —
  each case one `hillside.gradingPlan` call per engine it names, projected as
  `runHillsideEngine` projects (the 1 mm quantum for positions, heights, `raw` and
  `graded`; r6 for `awayX`, `awayZ`, `carryM`), every engine the same, the expected
  answer's invariants (`hillsideAnswerFlaws`), `compareHillside` within the file's
  tolerance, every control refused. `hillside.gradingPlan { world, engine, points?,
  otherPads? }` is core's `computeGradingPlan` whole and STATELESS, its plan unrounded
  (`dividers` included when neighbours were divided), `points` read by
  `gradingPlanHeight` and `padSet` by `checkPadSet`; a world core cannot place is its
  refusal VALUE. `[invalid-input]` is the row's own boundary: a `world` that is not an
  object, `points` without finite `x`/`z`, `otherPads` not in `TerrainPad` shape.
  `hillside.contract` states the contract's data keys from core's constants unrounded;
  the runner holds the file's to them within `tolerance.unit` and skips the six prose
  keys by name. Import `editor/scene/hillside-grading` (and `editor/layout/ground-plan`
  for the contract), never `editor/scene/hillside-grading-corpus`. **Pads only:** core's
  stairs (ADR-0001 §6) have not landed; a re-pin that brings them needs a new row and
  the corpus's cases 5–8. QuickJS takes ~1 s per engine on an overlap case (the corpus
  ~18 s in all).
- **The survival rows (PL.native-survival-rows, U106(1)) run core's P9c corpora
  UNCHANGED**, `conformance/survival/{needs,hud,stamina}.json` copied as their own
  set (`SURVIVAL_CORPUS_FILES`) and driven by their own runner,
  `tests/survival_corpus.cpp`, as `survival_corpus` (+ `survival_corpus_negative`,
  which perturbs EVERY case's expectation and must see each refused, as Unreal's
  does). One row per core function of `survival/needs`, `survival/survival-hud`,
  `survival/survival-systems`, `stamina/stamina` and `StaminaPool`, named
  `survival.<group>.<op>` after the file's area (`survival.needs.*`,
  `survival.hud.*`, `survival.stamina.*`). A row that answers a whole corpus op
  takes the case's `input` and answers its `expected` (`{ ok, value }`, a refusal
  `{ ok: false, refusal }` as a VALUE); the step rows a game calls as it plays
  (`advance`, `restore`, `action`, `consume`, `useItem`, `setTemperature`,
  `modifier`, `removeModifier`, `enable`; `survival.hud.reduce`/`.stamina`) are
  STATELESS over the `state` (and `hud`) the last answer carried, so a `run` case
  is one row per step and the runner records each in core's runner's shape. The
  needs rows read the tuning from `survival` and `params` on every call (never a
  tuning sent back), the stamina rows from `staminaConfig`. `StaminaPool` is the
  session `survival.stamina.pool.create`/`.apply` (no KB: each op answers its
  `energy/3` delta and the `ISurvivalSystem` calls core made, under `host`).
  Import those modules only, never `survival/systems-corpus` (core's runner). Only
  `state`, `hud`, `item`, `events`, `stamina` and the pool's create lists are
  type-checked (`[invalid-input]`); core reads the rest and its corpus pins the
  refusals (`need_not_tracked`, `bad_amount`, `not_usable`, …) as values. Unreal's
  `Portable/InsimulSurvival` is the interim copy these rows retire
  (`P9c.unreal.retire-survival-copy`).
- **The traversal kernel rows (PL.native-traversal-rows slice 1, U106(1)) run
  core's P9e kernel corpora UNCHANGED**,
  `conformance/traversal/{affordances,vehicles,fast-travel,ground-seating}.json`
  copied as their own set (`TRAVERSAL_CORPUS_FILES`, with slice 2's three) and driven by their own
  runner, `tests/traversal_corpus.cpp`, as `traversal_corpus` (+
  `traversal_corpus_negative`, every case perturbed and refused). One row per core
  function of `traversal/traversal` (+ `traversalGraphFacts`), `traversal/vehicles`
  (+ `vehicle-facts`), `traversal/fast-travel` (+ `fast-travel-facts`) and
  `ground-seating/ground-seat`, named `traversal.<group>.<fn>` after the file's area
  (`traversal.affordances.*`, `traversal.vehicles.*`, `traversal.fastTravel.*`,
  `traversal.groundSeating.*`). The three older corpora pin several functions per
  case, so each row answers ONE function under a named key and the runner composes
  the case's record from the rows, as core's corpus test composes it from core's
  functions, then drives it again with its lists reversed (core's order guard).
  The ground-seating rows that answer a whole op take the case's `input` and answer
  its `expected`; the settle rows (`initial`, `retarget`, `offsetAt`, `unseat`) are
  STATELESS over the `state` the last answer carried. Tunings are core's RESOLVED
  tunings, read from the IR by the `*.tuning`, `.links` and `.fromIR` rows. Never
  import `traversal/systems-corpus` (core's runner).
  **`traversal.groundSeating.frame` (PL.native-ground-seat-batch, U115) is DEFINED
  as those settle rows composed body by body** (one call a frame instead of a
  `.retarget` and an `.offsetAt` per body): change a single row and the frame must
  change with it. `traversal_corpus` holds its RAW answer to the single rows' raw
  answers composed, byte for byte, over the ground-seating file's settle cases (in
  order, reversed, under params, one body a frame, empty, no state), and
  `traversal_corpus_negative` doctors that composition and must see every frame
  refused; `tests/cases/bridge-ground-seat-frame.json` is generated from core
  (`tools/hand-cases/ground-seat-frame.mjs`). The single rows stay as they are.
- **The traversal layers (PL.native-traversal-rows slice 2, U106(1)) run core's
  `conformance/traversal/{session,mounts,save}.json` UNCHANGED** in the same set and
  runner. Core's `TraversalPlanner`, `VehicleRegistry` and `FastTravelDirector` are
  ONE session (`traversal.session.create` / `.apply`), wired as core's
  `docs/traversal-systems.md` §1 and §8 wire them (the shared `StaminaPool`, the
  registry's follow and lent reins, the personal verbs' `personalVehicleModes`
  handed to `setModes`); each op is one core call answered under a named key plus
  what the hosts recorded (`events`, `orders`, `clock`), and the view is the four
  layers' state. The probe and the locomotion host are DATA the binding states
  (`probe`, `locomotion.stuck`, op `host`), because core's callbacks cannot cross
  the ABI. The pure parts are one row per function: `traversal.personal.*`,
  `traversal.lending.*`, `traversal.save.*`. A session case is driven as one session
  with one apply per step; the runner keeps the recordings pending until a step
  records them, as core's runner does. Unreal's `Portable/InsimulTraversal` is the
  interim copy both slices retire (`P9e.unreal.retire-traversal-copy`;
  `corebridge/ENGINE_BINDINGS.md` maps every function of it to its row). A session's
  `load` runs core's `loadVehicleLayers` (the registry starts again from the authored
  vehicles, then takes the block's), as core's session runner loads; a session created
  with `runsTraversal: false` is a game that runs the vehicles pack WITHOUT traversal
  (PL.native-vehicle-rows; core's `conformance/traversal/vehicles-only.json`, in the same
  set and runner): no planner, director or meter (their ops are unknown ops), `save`
  writes no block and `load` reads none, even one given.
- **The headless build rows (PL.native-headless-build, U106(1), U107) run core's
  P10 corpus UNCHANGED**, `conformance/build/headless.json` copied as its own set
  (`BUILD_CORPUS_FROM`) to `vendor/core/conformance/headless-build/headless.json`:
  the one set vendored under another folder than core's, because every `build/`
  rule here (`.gitignore`; history-scan's and open-boundary's `build-output-tree`,
  which reads every REF, so one branch's finding turns every branch's scan red)
  would read core's folder as build output. Driven by its own runner, `tests/build_corpus.cpp`, as `build_corpus` (+
  `build_corpus_negative`). One row per function of core's `build/headless-build`,
  named `build.<fn>` (`build.plan`, `.checkResult`, `.checkProgress`, `.size`,
  `.resultLine`, `.progressLine`, the credential scan, the path rules and both case
  folds) plus `build.contract`. The checkers answer core's whole answer, details
  included; a request, result or event list core cannot read is core's VALUE, never
  a row error. The corpus's credentials are `<<secret:NAME>>` markers the RUNNER
  expands from the file's own fixtures (never a literal credential in a committed
  file: hand cases use shapes core's scan names and no history-scan rule does). Never
  import `build/headless-build-corpus` (core's runner: it drags in the village-state
  comparator). Unreal's `Portable/InsimulHeadlessBuild` is the interim copy these
  rows retire (`P10.unreal.retire-headless-build-copy`). Core names no Unicode
  version and no case fold, so the rows' current answers are the contract
  (PL.native-headless-fold-rules, U115, U101(4)): the folds are QuickJS 2025-04-26's
  Unicode 16.0 tables (9 folds of Unreal's V8 vectors differ, each a declared
  library-version answer in `bridge-build.json`), and a credential key is lower-cased
  by JavaScript's `toLowerCase` (Kelvin-sign `TOKEN` is one, `PAſSWORD` is not).
  Whether core pins either is core's question (U49(3)); do not "fix" the rows' answers
  toward V8's or a fold without that ruling.
- **The build-log redaction rows (PL.native-build-redact-rows, U120, U115(11)) run
  core's redaction corpus UNCHANGED**: `conformance/build/log-redaction.json`, in the
  same set beside headless.json (`vendor/core/conformance/headless-build/`), driven by
  `tests/build_log_redaction_corpus.cpp` as `build_log_redaction_corpus` (+ `_negative`;
  every log case also line by line with the state carried) and witnessed by
  `build_log_redaction_corpus_order` (Node: both orders core pins, credentials before paths
  and the home forms before the user segment, found in the vendored bundle, and each
  swapped in a copy of it refused by the corpus). `build.redactLogLine { line, context?,
  state? }` and `build.redactLog { log, context? }` are core's `redactBuildLogLine` and
  `redactBuildLog`; the rule, its order and its assignment forms are core's (U49(3);
  U120(13): not widened), so never add a form or a step here. The corpus's `<<local:NAME>>`
  markers stand for home-path starts and are expanded in the input AND the expectation;
  hand cases spell homes `/home/…`, `/users/…` or with backslashes, so no committed file
  names a home folder as the private-strings gate reads it. Never import
  `build/build-log-redaction-corpus` (core's runner).
- **The progression and skill rows (PL.native-progression-rows, U106(7)) run core's
  P9i corpora UNCHANGED**: `conformance/progression/*.json`, `conformance/skills/*.json`
  and `conformance/prolog/mechanic-skill.json`, copied as one set
  (`PROGRESSION_CORPUS_FILES`) and driven by `tests/progression_corpus.cpp` as
  `progression_corpus` (+ `_negative`). `progression.<group>.<op>` and
  `skill.<group>.<fn>` are one core function each, `{ ok: true, value }` with core's
  refusals as values; the tracker is stateless (`progression.gamification.step` takes
  the `run` the last answer carried). `skill.create` opens core's `SkillProgression`
  as a session; with `kb` it owns a native KB (`host-prolog-engine.js`'s
  `createPrologEngine`, the WHOLE `PrologEngine` seam, released by the session's
  `onDispose` in `host-sessions.js`), so `skill.unlock` asks core's own
  `skill_goal_met/2` there; with none, core's no-KB rule stands (a node that asks
  anything stays locked). Never import `progression/systems-corpus` (core's runner).
  The JS case leg has no Prolog: a KB-backed hand case is `"legs": ["c"]`.
- **The village-state save rows (PL.native-village-save-rows, U118, U128) run core's
  `conformance/saves/village-state.json` UNCHANGED**, copied with the save set
  (`SAVES_CORPUS_FILES`) and driven by `tests/village_save_corpus.cpp` as
  `village_save_corpus` (+ `_negative`); `emit-bridge-cases.mjs` also transcribes it
  into `vendor/core/cases/core-saves-village.json` so both case legs run it, and
  `core_vendor` holds that transcription to the vendored corpus case by case.
  `save.village.<fn>` is one function of core's `save-file-game-state` each (the
  checked write and read, the ownership check and a game's Load, the stamp readers,
  the clock, the weather block over a `weather.create` session, the conversations
  projection), answered in the corpus's shape with a refusal as a VALUE plus core's
  `message`; `[invalid-input]` only for what core dereferences unread. The bundle now
  carries `src/save-file-game-state.ts` on purpose (it left `UNBUNDLED_CORE_MODULES`);
  never import `save-file-game-state-corpus` (core's runner), which stays refused.
- **The runtime save and interior save rows (PL.native-runtime-save-rows, U131, U128) run
  core's `conformance/saves/runtime-save.json` and `interior-state.json` UNCHANGED**, copied
  with the save set (`SAVES_CORPUS_FILES`) and driven by ONE runner,
  `tests/runtime_save_corpus.cpp`, as `runtime_save_corpus` and `interior_save_corpus` (+
  `_negative` each, and `interior_save_corpus_wrong` over `tests/saves-negative/`); it accounts for every contract key (stated by the contract row, held
  through the rows, or a named prose rule; an unknown key fails) and refuses each of the
  interior file's `controls`. `emit-bridge-cases.mjs` transcribes both into
  `vendor/core/cases/core-saves-{runtime,interior}.json`, and `core_vendor` holds them to the
  corpora call for call (`core_vendor_runtime_save_negative`: nineteen perturbations named).
  Core's `RuntimeSave` is a SESSION (`save.runtime.create`, `save.runtime.apply` with ops
  `new_game`, `load`, `save`; the answer carries `runtimeSave` and `fresh`); `save.interior.<fn>`
  is one function of `props/interior-save` each. Never import `runtime-save-corpus` or
  `interior-save-corpus` (core's runners; both in `UNBUNDLED_CORE_MODULES`).
- **Hand cases whose answers are core's are GENERATED in this repo**: `tools/gen-hand-cases.mjs
  --core <checkout> [--node-modules <dir>]… [--check]` bundles each spec under
  `tools/hand-cases/` against core AT THE PIN (git archive, the pinned esbuild) and writes its
  `tests/cases/<file>`, recording `generatedBy` and `source: { coreCommit, spec }`; `--check`
  re-derives it byte for byte. `core_vendor` refuses a generated file that names another
  commit than the pin (and a spec with no file), so a re-pin is red until you regenerate. A spec
  computes every `expect` by calling core; only the rows' own `[invalid-input]` errors are
  literal. Today: `build-redact`, `compass-frame`, `ground-seat-frame`, `hillside`, `level-villagers`, `pack-axes` and
  `runtime-save`, each `hand-cases/<name>.mjs` → `bridge-<name>.json`. The older hand
  files (e.g. `bridge-village-save.json`) were generated outside the repo and are not covered.
- **The language rows (PL.native-language-rows, U118, U128; landed in SLICES) run core's
  `conformance/language/*.json` UNCHANGED**, copied as the language set
  (`LANGUAGE_CORPUS_FILES`; slice 1: progress, save, prompts, hover, chat; slice 2: bank,
  adaptation, pronunciation; slice 3: collection, objects, writing; slice 4: quest-feedback,
  quest-types, 186 cases in all) and driven by
  `tests/language_corpus.cpp` as `language_corpus` (+ `_negative`), which composes each op
  as core's `systems-corpus.ts` composes its kernels and fails unless each file's declared
  `ops` and `steps` are exactly the ones it drives; `emit-bridge-cases.mjs` transcribes each
  file into `vendor/core/cases/core-language-<file>.json` and `core_vendor` holds each
  transcription to its corpus by name, by the calls core's runner makes (row for row,
  count for count) and by every run answer being stated, for slice 2's to 4's files every
  answer member but the runner's input echoes and a run's reshaped members
  (`LANGUAGE_ANSWER_ECHOES`; each reshaped member still required in its own shape,
  `LANGUAGE_RESHAPED_FORMS`, which also holds a non-run answer's reshaped members; a quest
  feedback step's members assembled from several rows, `LANGUAGE_NESTED_KEYS`;
  `core_vendor_language_negative` must see twenty perturbations named). `language.<area>.<fn>` is one core
  kernel each, STATELESS (a JSON state in, core's result out; the host keeps the state), a
  refusal a value in core's shape (core's codes, no message: core states none). A book is
  read with core's own `readLanguageBlock` (the village save's reader), so an unreadable one
  is `[invalid-input]` naming core's keys. Slice 2 binds `bank-profile.ts`, the rest of
  `adaptation.ts` and `pronunciation.ts` (with `language/phonetic-similarity.ts`'s
  `phoneticEncode`); every constant they export is a `language.contract` member imported
  from core, and an enumeration core declares only as a TypeScript type (a translation
  display mode, a scaffolding level, an NPC mode, a word match) is checked at the boundary
  as `[invalid-input]`. Slice 3 binds the rest of `world-words.ts` (collection,
  identification, point and name, examine: `language.collection.*`,
  `language.identification.*`, `language.naming.*`, `language.objects.*`) and of
  `reading-writing.ts` (`language.writing.*`, `language.listening.*`); a tuning absent or
  null is core's default, and a listening grade's `score` (core's `number | null`) must
  be stated. Slice 4, the last, binds `quest-feedback.ts` (`language.questFeedback.*`, the
  strip the quest lifecycle governs, stateless like the rest) and the language quest types
  (`quest-types/index.ts`, imported as `@insimul/core/quest-types/index` since a specifier
  names `src/<x>.ts`; `language/quest-templates.ts`: `language.questTypes.*`, a definition
  answered as JSON data, its functions dropped); every member of an objective and of the
  strip's state is held to core's declared type (a null refused where core declares an
  optional member). Never import `language-learning/systems-corpus` (core's runner).
  `chat-strip.json` belongs to PL.native-chat-cefr-rows, and core's genre quest types
  (`quest-types/genre-quests.ts`, bundled through `index.ts`) to PL.native-genre-rows.
- **The genre systems rows (PL.native-genre-rows, U115, U128; landed in SLICES) run core's
  `conformance/<genre>/*.json` UNCHANGED**, copied as the genre systems set
  (`GENRE_SYSTEMS_CORPUS_FILES`; slice 1: `puzzle/{definition,run,save}.json`, 34 cases, with
  the world slice they name, `genre-mechanics/thistlecombe.world-slice.json`) and driven by
  `tests/genre_systems_corpus.cpp` as `genre_systems_corpus` (+ `_negative`), which composes
  each op as core's `genre-systems/systems-corpus.ts` (`runGenreSystemsOp`) composes core's
  functions and fails unless each file's declared `ops` and `steps` are exactly the ones it
  drives. `emit-bridge-cases.mjs` transcribes each file into
  `vendor/core/cases/core-genre-puzzle-<file>.json` (the slice named by `$file`, not copied
  into each case; a case that reaches the KB is C-only) and `core_vendor` holds each to its
  corpus (by name, by the calls core's runner makes in order, C-only exactly where it
  reaches the KB, every answer stated; `core_vendor_genre_negative` must see nine
  perturbations named). The definition rows are stateless; `puzzle.director.*` is a session
  whose KB is its own (`GamePrologEngine` genre `puzzle` on the native seam, a host program
  as `kb`), destroyed by `session.dispose`. Every argument is held to core's declared type
  member by member (`declared()` in entry.js: present and typed, optional may be absent,
  null only where core declares `| null`, own keys only). `genre.world.of` (core's
  `worldOf`) is the ONE import of `genre-systems/systems-corpus` (core's runner): no row runs
  `runGenreSystemsOp`. Slice 2 adds the platformer the same way
  (`platformer/{course,run,save}.json`, 32 cases, transcribed as
  `core-genre-platformer-<file>.json`; `core_vendor_genre_negative` then names seventeen
  perturbations): the course rows are stateless, `platformer.director.*` is a session whose KB
  is its own (`GamePrologEngine` genre `platformer`, which selects traversal; movement is
  core's `TraversalPlanner` inside the director), and its probe and locomotion hosts are
  stated as data (`probe { <link>: passable }`, `locomotion { stuck? }`, restated with
  `platformer.director.host`), as `traversal.session.create` states them. A `step` answers
  `{ outcome, probed, orders }` with core's whole `StepOutcome`; core's runner shows only
  `movementView` of its movement, so the transcription holds the movement as a subset and the
  guard reads the view back. Slice 3 adds the strategy game the same way
  (`strategy/{campaign,run,save}.json`, 27 cases, transcribed as
  `core-genre-strategy-<file>.json`; `core_vendor_genre_negative` then names twenty-seven
  perturbations): the campaign rows are stateless, `strategy.director.*` is a session whose KB is
  its own (`GamePrologEngine` genre `strategy`; nothing published until `.start` or `.restore`),
  and core's `IAgentActionHost` is only told, so no host crosses the ABI: `.endTurn` answers the
  whole `TurnReport`, its `orders` included. The guard holds each strategy answer as its step
  row's WHOLE expectation (`{ victory }`, `{ settlements }`), never a bare scalar any step could
  state, and a campaign's books, prices and control in place. Slice 4, the row's last, adds the
  genre pieces (`genre-pieces/{kinds,build-plan}.json`, 79 + 84 cases, 56 in build-plan until
  PL.native-bundle-core-r3, transcribed as
  `core-genre-genre-pieces-<file>.json`; `core_vendor_genre_negative` then names thirty-four
  perturbations, thirty-six since r3): the `genrePieces.*` rows are all stateless (the taxonomy's piece kinds, a
  genre's pieces, the binding walk's genre piece leg, the build plan, its ground and the
  writer, and since PL.native-bundle-core-r3 the villagers a grounded level brings in
  and where one goes next: `.levelVillagers`, `.levelConfine`), the corpora carry their OWN schemas (`insimul.conformance.genre-pieces/1`,
  `.genre-build-plan/1`), a build-plan input's `{"$fixture": name}` is resolved by the runner
  (and named by `$file` in the transcription, never copied), and the file's `placement`,
  `settle` and `ground` tables are held to `genrePieces.contract`. The guard holds every genre
  piece call in place, args and answer. **Where core's own corpus replays a value outside a
  declared type, the corpus governs**: the boundary is widened at exactly that member and each
  one is named in entry.js and ENGINE_BINDINGS.md (a build world's settlement `id`, a course
  place's `position`, a level's `goalKind`, a walked piece's `module`, `place`'s `anchors`), never
  silently. Core's writer calls `structuredClone`, which QuickJS lacks:
  `js/host-structured-clone.js` installs it only when absent, imported first with the text
  codec. `conformance/prolog/mechanic-{puzzle,platformer,strategy}.json`, the genre
  trio's Prolog cases, are in the mirror (PL.native-prolog-mirror-full, U120(9):
  strategy in its slice 1, puzzle and platformer in slice 2).
- **The archetype key rows (PL.native-archetype-key-rows, U128, U134(4))** are core's
  `parseArchetypeKey`, `matchArchetypeKey` and `archetypeSpecificity` (`archetypes/taxonomy.ts`)
  as `archetypes.<same name>`, stateless; a non-string argument is `[invalid-input]` (core
  declares `string`), a malformed string a value (null, false, -1). Core has NO conformance
  corpus for them, so their replayable data is the hand case file
  `tests/cases/bridge-archetype-keys.json`, every expectation computed by core's own functions
  at the pin; if core ships a corpus, transcribe it and keep the hand cases only for what it
  leaves unpinned.
- **The villager pass-by rows (PL.native-pass-by-rows, U118, U128) run core's
  `conformance/villagers/pass-by.json` UNCHANGED**, copied as its own set
  (`PASS_BY_CORPUS_FILES`; 63 cases at 45409ed: floor 3, guard 15, plan 21, round 6,
  replay 18) and driven by `tests/villagers_pass_by_corpus.cpp` as
  `villagers_pass_by_corpus` (+ `_negative`): ONE row call per case, in the file's order,
  as core's runner (`pass-by/pass-by-corpus.ts`) makes one core call, compared by the
  corpus's own rule (its `tolerance`, key sets included). `emit-bridge-cases.mjs`
  transcribes it into `vendor/core/cases/core-villagers-pass-by.json` (each case one call,
  the whole input and answer, exact as doubles on both legs) and `core_vendor` holds that
  transcription to the vendored corpus case by case and its contract case to the corpus's
  contract (`core_vendor_pass_by_negative` must see ten perturbations named).
  `passBy.<fn>` is one function of core's `pass-by/pass-by` or `pass-by/pass-by-replay`
  each (`guardFloor`, `keepClear`, `planStepAside`, `planRound`, `distanceToSegment`,
  `replay`), STATELESS (the guard's side and stall clock are the caller's), a refused step
  aside a VALUE; `passBy.contract` states every PASS_BY_* constant keyed as the corpus's
  contract keys it, with its export name, `PASS_BY_ABREAST_MEASURED_S` and
  `PASS_BY_SIDE_FRAMES`. `[invalid-input]` follows core's declared types (`declared()`),
  plus two readings: the floor and round rows read a null radius as absent (core's runner's
  `?? undefined`), and a replay villager's empty `path` is refused (core walks to
  `path[0]` unread). Never import `pass-by/pass-by-corpus` (core's runner: its comparator
  is the save-file corpus module UNBUNDLED_CORE_MODULES refuses). Unreal's
  `Portable/InsimulPassBy` is the interim copy these rows retire
  (`P4.unreal.retire-pass-by-copy`; `corebridge/ENGINE_BINDINGS.md` maps it function by
  function).
- **The dock-operations rows (PL.native-dock-operations-rows, U132, U113, U128) run core's
  four row files `conformance/editor-operations/{get-world-ir-summary,reread-reference-texts,
  mint-play-grant,get-entity-neighbourhood}.json` and the area's `MANIFEST.json` UNCHANGED**,
  copied as their own set (`EDITOR_OPERATIONS_CORPUS_FILES`; 27 request cases at 45409ed:
  7 / 5 / 8 / 7) and driven by `tests/editor_dock_operations_corpus.cpp` as
  `editor_dock_operations_corpus` (+ `_negative`): each file held to MANIFEST.json's sha256
  and case counts (stale bytes are red there, not only in `core_vendor`), each published
  `row` to `editor.dockOperations.rules`, and every request case ONE
  `editor.dockOperations.request` call with the file's `operationId` and the case's `input`
  (method, path, query, body exactly, or the refusal's code and `received`); all eight
  refusal codes answered, `{}` as no body. Only those five files: the area's response
  corpora are answered by no row here. The three rows are core's `DOCK_OPERATION_IDS`,
  `DOCK_OPERATION_RULES` and `dockOperationRequest` (`editor/dock-operations`), STATELESS
  and transport-free, a refusal a VALUE (`{ ok: false, error: { code, message, received } }`).
  `[invalid-input]` is core's types only (an id not one of the four, which core throws on; a
  non-string `worldId`; a `query` not an object of strings; an args member that is not
  `operationId`, `worldId`, `query` or `body`), plus two readings: an absent `worldId` goes to
  core ("no worldId") and a null `query` is no query (core's `input.query ?? {}`). The query
  string's escaping and the body's serialization stay the client's. Unreal's
  `Portable/InsimulDockOperations` is the interim copy these rows retire
  (`NX.unreal.retire-dock-operations-copy`; `corebridge/ENGINE_BINDINGS.md` maps it).
- **The world-vehicle parking rows (PL.native-vehicle-rows, U115, U128) run core's
  `conformance/props/vehicle-placement.json` UNCHANGED**, copied with the props set
  (`PROPS_CORPUS_FILES`; 41 cases at 6a2b0d1: park 28, probes 3, pass 10; 26 at 45409ed) and driven by
  `tests/props_vehicle_placement_corpus.cpp` as `props_vehicle_placement_corpus` (+
  `_negative`): ONE row call per case, in the file's order, as core's runner
  (`props/vehicle-placement-corpus.ts`, `runVehiclePlacementOp`) makes one core call,
  compared by the corpus's own rule (its `tolerance`, key sets included; its `numerics` must
  name double precision). `emit-bridge-cases.mjs` transcribes it into
  `vendor/core/cases/core-props-vehicle-placement.json` and `core_vendor` holds that
  transcription to the vendored corpus case by case and its contract case to the corpus's
  contract (`core_vendor_vehicle_placement_negative` must see thirteen perturbations named). One
  case's `distanceM` is one ulp apart on QuickJS and V8 (`Math.hypot`), within the corpus's
  tolerance: it is a declared library-version answer, which the guard holds to the corpus.
  `props.vehicle.park` is core's `parkVehicle`, `props.vehicle.pass` its `parkVehicles` (one
  pass, each vehicle placed before it in the next ones' `parked`; since the 6a2b0d1 pin) and
  `props.vehicle.streetProbes` its `vehicleStreetProbes`, STATELESS, a refusal (`no-open-spot`, `bad-place`) a VALUE;
  `props.vehicle.contract` states every VEHICLE_PARK_* constant keyed as the corpus's
  contract keys it, with its export name, the refusals, tiers and deviations.
  `[invalid-input]` only for what core cannot read (a list that is not an array, a null
  `streets`); every other member goes to core as sent, because core reads it and its corpus
  pins the reading. Core's `isStreet`/`isOpen` callbacks have no row: the binding states its
  street and statics as areas. Never import `props/vehicle-placement-corpus` (core's runner).
  Unreal's `Portable/InsimulVehicleRules` is the interim copy these rows (with the
  interactables, rider and session rows already here) retire
  (`P9e.unreal.retire-vehicle-rules-copy`; `corebridge/ENGINE_BINDINGS.md` maps it).
- **The HUD rows (PL.native-hud-rows, U143(2), U128) run core's
  `conformance/ui/{notifications,compass,minimap}-cases.json` UNCHANGED** (22, 82 and 50
  cases at 45409ed), copied as their own P2 HUD set (`HUD_CORPUS_FILES`; they share
  `conformance/ui/` with the P9a, P6 and P8 sets, and a file belongs to one) and driven by
  `tests/ui_hud_corpus.cpp` as `ui_hud_corpus` (+ `_negative`, and `_wrong` over the
  doctored `tests/hud-negative/{compass,minimap}-wrong.json`): each case answered as core's runner
  (`ui/hud-corpus.ts`, `runHudOp`) answers it, through the rows, compared by
  `compareHudValue`'s rule (the file's `tolerance`, key sets included). Each file's
  `contract` block is held WHOLE: every key is stated by its contract row
  (`ui.notifications.contract`, `ui.compass.contract`, `ui.minimap.contract`: core's
  exports), measured by the run (the refusal codes and north sources the rows answer, the
  feed's id prefixes, the first ids, the categories carried) or a rule the cases pin, and an
  unknown key fails. `emit-bridge-cases.mjs` transcribes the three into
  `vendor/core/cases/core-ui-{notifications,compass,minimap}.json` and `core_vendor` holds them
  to the corpora by its own derivation (`core_vendor_hud_negative`: seventeen perturbations
  named); two compass cases are declared library-version answers (QuickJS's `Math.hypot`
  and `Math.atan2` one ulp from V8's, within the file's tolerance). The toast queue and the history log are ONE `ui.notifications` session (the log's
  ops are `history*`; its clock is the last `at` an op gave); `ui.minimap.*` is a stateless
  projection/tone/size trio plus a session; `ui.compass.*` is stateless and is NOT the quest
  director's compass `quest.waypoints` returns. Numbers (and `mirrored`) go to core as sent,
  so core's refusals are VALUES (`{ ok: false, refusal: { code, field, message } }`);
  `[invalid-input]` is only the structure core cannot read and the strings it declares. The
  rows pass `mirrored` exactly as core states it and say nothing about any engine's level.
  Never import `ui/hud-corpus` (core's runner). Unreal's `Portable/InsimulHudModels` is the
  interim copy these rows retire (`P2.unreal.retire-hud-copy`; `corebridge/ENGINE_BINDINGS.md`
  maps it).
  **`ui.compass.frame` (PL.native-hud-strip-one-row, U148(4), U151(5)) is DEFINED as `.worldView`
  and then `.stripRelative` of every `bearings[i]` at the heading it answered** (`{ view, strip }`;
  `strip` null when core refuses the view): one call for the strip's frame instead of about 25.
  Change a single row and the frame must change with it. `ui_hud_corpus` holds its RAW answer to
  the single rows' raw answers composed, byte for byte, over every view and world_view case of the
  compass file (each marker's bearing held to the marker's `relative`), and its negative doctors
  each composition; `tests/cases/bridge-compass-frame.json` is generated from core
  (`tools/hand-cases/compass-frame.mjs`). It does not repeal "Nothing per-frame crosses this
  boundary" (corebridge/README.md, Limits): it bounds what a frame that must ask costs, as
  `traversal.groundSeating.frame` does.
- **The quest lifecycle rows (PL.native-quest-lifecycle-rows, U143(2), U128) run core's
  `conformance/quests/lifecycle.json` UNCHANGED** (273 cases at 6a2b0d1: 153 of op `session`,
  and 120 of op `restore`, which no row answers; 229, 149 and 80 at b67a459), copied as their own
  set (`QUEST_LIFECYCLE_CORPUS_FILES`; it shares `conformance/quests/` with the P8 set's
  `tutorial.json`, both directories listed in `SHARED_COPY_DIRS`, and a file belongs to one) and
  driven by `tests/quests_lifecycle_corpus.cpp` as `quests_lifecycle_corpus` (+ `_negative`, and
  `_wrong` over the doctored `tests/quests-negative/lifecycle-wrong.json`): each case answered as
  core's runner (`quests/quest-corpus.ts`, `runQuestOp` op `session`) answers it, through the rows
  (`quest.lifecycle.create` with the input but its steps, then ONE `quest.lifecycle.apply` per
  step, the step as given), compared by `compareHudValue`'s rule. The contract block is held
  WHOLE (seven keys `quest.lifecycle.contract` states from core's exports, `deltaRule` measured
  through `quest.lifecycle.facts`, twenty-one rule keys the cases pin (`wordRule` since 6a2b0d1)
  and four that only the `restore` cases pin; an unknown key fails), and the stated predicates,
  statuses and ops must each be answered over the cases. So must the stated codes, except the
  seven that only `restore` answers (`bad_word` joined them at 6a2b0d1).
  `emit-bridge-cases.mjs` transcribes it into `vendor/core/cases/core-quests-lifecycle.json` and
  `core_vendor` holds that to the corpus by its own derivation (`core_vendor_quest_lifecycle_negative`:
  eighteen perturbations named). Every refusal core states is a VALUE (`create`'s, with no
  session; `apply`'s per step, the batch going on); `[invalid-input]` is only a member core reads
  unchecked (objectives, prerequisite and activation ids, the giver, the rewards), and only when
  core does not refuse the same set itself. The rows read no clock: a step's `atMs` is the host's.
  Never import `quests/quest-corpus` (core's runner). Core's marker targets
  (`quests/quest-markers.ts`) and a restore from a saved fact set (core's `restoreQuestLifecycle`)
  are not rows (PL.native-quest-restore-and-marker-rows). Unreal's
  `Portable/InsimulQuestLifecycle` is the interim copy these rows retire
  (`P9h.unreal.retire-lifecycle-copy`; `corebridge/ENGINE_BINDINGS.md` maps it).
- **A case no row answers is NAMED, never skipped (PL.native-bundle-core-r4).** When a
  transcribed corpus has an op this library has no row for, `emit-bridge-cases.mjs`'s
  `UNBOUND_OPS` gives the reason, and the case file's `unbound` (`{ corpus, op, why, cases }`)
  names every case of it. An op with neither a row nor an entry fails the emit, and so does an
  entry with no case. `core_vendor` holds each list to `vendor-core-bundle.mjs`'s own
  `UNBOUND_CASES` (how many cases each op has at the pin). Where the corpus is vendored, it
  holds the names to it too. Today there are 150: lifecycle.json `restore` 120, village-state.json
  `questLoad` 16, and talk-npc.json `conversation` 3 and `uncompletable` 11 (105 at b67a459).
  `quests_lifecycle_corpus` and `village_save_corpus` print each of their unbound cases
  (`[UNBOUND]`) and count them apart from passes and failures, and the ctests pin the counts. If
  a re-pin adds one, or a new row starts to answer an op, change these on purpose.
  `cases/core-quests.json` (the hydration, radiant and talk-npc cases) has no vendored corpus, so
  `--check --core` holds it to core's own files: every case's name, call, arguments and answer.
- **The weather advances are replayed, not only the runs (PL.native-bundle-core-r5).** Core's
  `conformance/weather/progression.json` gained `advances` at 6a2b0d1 (PL.core-weather-multi-day-change):
  what ONE `WeatherDirector.advanceTo` call announces. `emit-bridge-cases.mjs` transcribes each into
  `cases/core-weather-progression.json` as `advance <name>`: a `weather.create` with the case's weather
  and seed, then one `weather.apply` per op, expecting the state, the days rolled and the events.
  Core's runner also records its `IWeatherSink` calls, which cannot cross the ABI: the emitter
  refuses an op whose sink calls are not one per event, and holds the one sink call's sky to the
  answer's `view`. The corpus is not vendored, so `--check --core` holds the transcription to core's
  file op for op (`weatherAdvanceProblems`), apart from the emitter.
- **`genrePieces.place` reads an absent anchor table as empty** (since 6a2b0d1): core reads each
  as `anchors?.[table] ?? {}`, and its own junction-spacing and gap cases give only the tables they
  read. A table given null is still `[invalid-input]`.
- **The live NPC chat's CEFR rows (PL.native-chat-cefr-rows slice 1, U118, U128) read a
  section this library never builds.** The World IR's `chatCefr` section is the export's
  data (U110(3), U113(1)); `chatCefr.<fn>` takes it as `section` on every call, holds it to
  its declared shape (`CHAT_CEFR_SECTION`; `chatCefr.section` answers an unreadable one as
  `valid: false` and why, every other row refuses it `[invalid-input]`) and replays the
  export's rule over it. Two steps are core's and are CALLED: `npcHash` and `wordKey`. The
  corpus is NOT core's and NOT the export's: the export's own corpus is not open data, so it
  is never vendored here. `corebridge/tests/chat-cefr/chat-cefr-corpus.json` holds
  hand-written sections and cases in the section's conformance families, every expectation
  computed by the export's rule (its description states the rule in full, so an engine
  runner replays it from the data alone). `tools/chat-cefr-cases.mjs --write` transcribes
  it into `tests/cases/chat-cefr-corpus.json` (sections named by `$file`) for both case legs
  and parity; `chat_cefr_cases` holds the transcription to the corpus, and
  `chat_cefr_cases_negative` must see twenty-four perturbations named (sixteen of this
  corpus, eight of the generated one below). To compare with the export's own corpus, `--emit <dir> --corpus <file>` transcribes it OUTSIDE this tree for a
  local run; never commit what it writes. **The line rule is Unicode-heavy, so hand witnesses
  are not enough:** `tests/chat-cefr/chat-cefr-generated.json` is a GENERATED differential
  corpus (drawn `lineCases` and `lookupCases` over the hand corpus's sections, named by world;
  no section or lexicon entry of its own). `tools/gen-chat-cefr-lines.mjs` draws the inputs
  from a fixed seed and is the only writer: run it with `--reference <the export's
  chat-cefr.ts> --write` under a TypeScript loader, so every answer is the export's, then
  `chat-cefr-cases.mjs --write`. `chat_cefr_cases` draws the inputs again and fails on any
  drift, so a change to the generator, its alphabets or the hand corpus's sections means
  regenerating; it never adds lexicon content or world data (native is public). Slice 2 (the grammar check, the strips, the speech
  steps, the marker-only rule) is still to come; Unreal's `Portable/InsimulChatCefr` is the
  interim copy both slices retire (`ENGINE_BINDINGS.md` maps slice 1's part).
- **The bundle carries one npm package, `zod`** (core's `system-packs/schema`
  builds its schemas with it at module scope, and the composer imports that
  module). npm imports resolve along the core checkout's `node_modules` chain
  (its own, then each one above it — a hoisted install keeps esbuild and zod in
  different ones), plus any `--node-modules <dir>`; a symlinked package is
  labelled and recorded by its last `node_modules` segment, since esbuild reports
  its real path. `npmModules` is compared by `--check --core`; NOTICE has its
  stanza.
- **macOS realpath trap**: esbuild reports paths it resolves itself through
  symlinks (macOS's `/var` → its real path), so the extracted root, `node_modules` and
  `js/` are all `realpathSync`'d before any label is matched by prefix. Without it
  only the modules resolved by the plugin got canonical labels and the bundle
  embedded a temp path — non-reproducible.
- **The case corpus is two directories, run by two harnesses.**
  `corebridge/vendor/core/cases/` is GENERATED by `tools/emit-bridge-cases.mjs`
  from core's own corpora at the pin (a transcription — it runs no core code and
  computes no expectation; hashed in VENDORED.json, re-derived by `--check
  --core`); `corebridge/tests/cases/` is hand-written for behaviour no core corpus
  pins. `tests/corebridge_cases.c` (C ABI → QuickJS) and
  `tests/corebridge_cases.mjs` (the same bundle in a Node `vm`, V8 + Node crypto)
  implement the matcher in `corebridge/tests/README.md` INDEPENDENTLY;
  `corebridge_cases_parity` diffs their raw result strings, except a step declared
  as a library-version answer (`libraryVersion`: the row's answer in `expect`, V8's
  in `libraryVersion.v8`), which must DIFFER, so a declaration fails the moment the
  engines agree; declare one only where a ruling or a builder default makes the
  row's answer the contract (today the 9 Unicode 17.0 folds). Both fail on a method
  with no case; the JS leg fails when `corebridge/README.md`'s table (between the
  BEGIN/END METHOD TABLE markers) is not exactly `core.methods`.
- **SHA-256 is real now and lives in C** (`corebridge/src/insimulcore_sha256.c`,
  installed as `__insimul_sha256_hex`). `js/host-crypto.js` maps core's
  `createHash('sha256').update(str).digest('hex')` onto it, replacing lone
  surrogates with U+FFFD first so the bytes hashed are Node's. Anything else it
  is asked for still THROWS. `corebridge_sha256` holds the C to the NIST vectors.
- **Nothing in the library prints.** QuickJS has no `console`; `js/host-console.js`
  installs one that records into a per-call buffer (`core.diagnostics`). Core
  logs unguarded in `migrateExtensions` and the waypoint director — without the
  polyfill an ordinary save load throws ReferenceError.
- **Stateful rows share one contract** (`js/host-sessions.js`): `<area>.create`
  → integer handle (from 1 per insimulcore handle, never reused), `<area>.apply
  { session, ops }` → `{ results, …, view }`, `session.dispose`/`session.list`. A
  failing op stops the batch and KEEPS earlier effects (core mutates in place) —
  that is documented, not a bug to fix.
- **Error text is contract**: a core error with a string `code` is re-thrown as
  `<Name>: [<code>] <message>` (the dispatcher's `asRejection`), so a host reads
  `[unknown-recipe]` without parsing prose. Domain outcomes (`save.decode` of a
  corrupt slot, a refused trade) are values, never errors.
- **What engines must add** is `corebridge/ENGINE_BINDINGS.md`; this repo changes
  no engine.

## The pre-open audit (tasklist 242)

- **The history is the audit surface, not the tree.** `git clone` copies every
  commit, so every other gate here — `trealla_vendor`, `core_vendor`,
  `abi_neutrality` — reads a tree that says nothing about what is published.
  `scripts/history-scan.mjs` reads every blob reachable from every ref;
  `docs/pre-open/history-scan.json` is its committed output and
  `docs/pre-open-audit.md` is the human record. Re-run:
  `node scripts/history-scan.mjs --check --verify-scrub --report docs/pre-open/history-scan.json`.
- **The method is INHERITED from `insimul/core`@`b37837b` (tasklist 241), which
  went first.** `check-pack-provenance.mjs` is vendored byte for byte;
  `history-scan.mjs` is derived with three divergences listed in its own header.
  A second secret scanner is a second thing to keep correct, and the half nobody
  re-reads is the half that reports clean — extend the rules file, not the fleet.
- **A gate script named through a symlink must still RUN** (PL.native-bundle-core-r4).
  `isMain` compares real paths. The plain comparison made these gates do nothing and
  exit 0 under macOS's `/var`, and only their ctests' negative controls noticed.
  `ctest -R gate_symlink` runs each one through a symlink, and fails on a new `isMain`
  script it doesn't list. `check-pack-provenance.mjs` still has the old comparison,
  because it is vendored byte for byte and has to be fixed in core. No gate here runs
  it as a script.
- **Every finding is classified by a human in `scripts/history-scan.rules.json`,
  and `--check` fails on one that is not.** `allow` entries key on `path`,
  `blob`, or (native's addition) `pathPrefix` — used for the 39 vendored engine
  `.pl` files and `bench/world/`, so those blobs stay VISIBLE in the report
  rather than disappearing into a rule `except`.
- **The rewrite is PREPARED, never executed.** `scripts/history-scrub.sh` prints
  the exact `git filter-repo` invocation; it refuses `--execute` while the plan
  purges nothing, refuses a stale report, refuses a non-bare repo, and omits
  `--invert-paths` when the paths file is empty (filter-repo reads an empty paths
  file as *delete the whole tree across all of history*). The visibility flip and
  the rewrite are human-gated and out of scope for every tasklist.
- **Anything you commit is scanned forever, including the scanner's own
  fixtures.** `tests/history_scan_selftest.mjs` assembles every synthetic
  credential by concatenation instead of taking a `SELF_FILES` exemption — an
  exemption is a permanent hole. The structural pack detector reads the whole
  blob, comments included: a comment that spells out the pack skeleton's keys IS
  a pack document. Commit, then re-run the scan; a pre-commit scan proves nothing
  about what you just wrote.
- `ctest -R history_scan` falsifies all of it first: 45 self-test checks (every
  rule fires on a synthetic positive), then the real audit, then a throwaway
  repository with a planted key — deleted in the NEXT commit — which the gate
  must FAIL, and a real `git filter-repo` run over it that must come back clean.
- **The TREE has its own two audits, and they are a gate, not a report.**
  `scripts/check-open-boundary.mjs` + `open-boundary.rules.json` answer the
  content and dependency halves of the checklist over the tracked set
  (`git ls-files`, because that is what a clone publishes), and `ctest -R
  open_boundary` runs them. It has **no `--check` flag on purpose**: any
  unresolved finding exits non-zero, always — a gate with opt-in enforcement is
  one forgotten argument away from a green job that checks nothing. Its path
  rules are the SAME rules as the history scan's, and the self-test fails if the
  two files drift apart.
- **"Nothing is reachable" is a claim about FOUR surfaces here, not one.** Core
  closes its graph with npm alone; this tree needs JS (declared set is *empty* —
  there is no `package.json`, so every bare specifier is a finding), Rust
  (`Cargo.toml` tables — cargo refuses a `use` of an undeclared crate, so the
  manifests are the graph), C (`#include` must resolve inside the repository),
  and **the build itself** (`build-time-fetch`: a dependency the build downloads
  is one no import graph can see). Adding a language to this repo means adding
  its surface there.
- **A rule that fires on correct code gets fixed, never allowed.** The C rule
  first flagged any `..` in an `#include` and hit seven upstream isocline
  includes that stay inside the tree; the fix was to resolve the path and ask
  whether it escapes the REPOSITORY. Seven allowances would have papered over a
  wrong rule with seven holes. Conversely `check-pack-provenance.mjs`'s own
  `PROVENANCE_SELF_FILES` must be honoured when you reach for `inspectPackText`
  directly — the exemption comes with the detector.
- `ctest -R open_boundary` proves it can fail the same way `history_scan` does:
  55 self-test checks (a positive AND a near miss per rule, plus real-CLI exit
  statuses), then the real tree, then **five violations injected into a `git
  archive` copy of it** — a closed pack, a closed-repo import, an escaping
  `#include`, a `git =` crate and a `FetchContent` — which must all be named,
  and the same tree must go green again when they are reverted.
- **`NOTICE` is a gate's data file, not a document.** `scripts/check-attribution.mjs`
  (`ctest -R attribution`) reads the `Key: value` lines in each `### stanza` and
  fails on a crate `rust/Cargo.lock` resolves with no stanza, a stanza whose SPDX
  disagrees with the crate's own metadata, a `Pinned-Version` the lock has moved
  past, or an unresolved license with no `Resolution-Owner`. Adding a dependency
  or vendoring a directory means adding a stanza; the prose around them is for
  humans and is not checked.
- **A `NOTICE` pin is checked against the ONE location the BUILD reads it from.**
  `Pin-Source: vendor/trealla/VENDORED.json#commit` (or `…/quickjs/VERSION`, or
  `…/core/VENDORED.json#coreCommit`) — the same three authoritative pins the
  version stamps use. An attribution naming a different drop than the bytes
  compiled is the failure the stamp discipline exists to prevent, one level up.
- **The trademark policy is LINKED, and both halves are enforced.** It is
  authored once in the contract repo; `missing-policy-link` fails when a file
  `docs/pre-open/status.json`'s `trademarkPolicy.linkedFrom` names stops carrying
  the URL, and `forked-policy` fails if a `TRADEMARK.md` ever appears here. Five
  copies of a policy is five policies. **`TRADEMARK.md` is therefore deliberately
  NOT in this repo's required-artifact list** — the artifact it owes is a link.
- **The status record is written by the tasklist that does NOT perform the
  irreversible steps**, so `docs/pre-open/status.json` marking `history-rewrite`
  or `visibility-flip` as `done`/`performedByTasklist: true` can only be a
  mistake or a lie, and the gate refuses it. That is check D's fifth injection —
  the record a future agent would point at when asked whether the flip was
  reviewed.
- **Every manifest must declare the repository's own SPDX** (`manifest-license`,
  over every `Cargo.toml`, every `package.json` and the `"license"` line
  `scripts/package.sh` stamps). `rust/Cargo.toml` said `MIT` while `LICENSE` was
  Apache-2.0 until US-3; a redistributor reads the manifest, not the LICENSE.

## Build
- `cmake -B build && cmake --build build && ctest --test-dir build`. **It needs no
  network** — the engine source is committed (see "The engine source is VENDORED"
  below). `build/` is gitignored (holds the generated `insimul_boot.c`).
  `src/insimul_boot.pl` is the tracked source of truth.
- Wasm: `scripts/build_wasm.sh` (configure via `emcmake` → build → `ctest`) into
  `build-wasm/`, which is gitignored by the `build-*/` rule. It never touches
  `build/`; the two trees coexist and both must stay green.
- **The full gate list**, cheapest-to-fail first — run all five before calling a
  change green: (1) `cmake -B build && cmake --build build && ctest --test-dir
  build`, (2) `scripts/build_wasm.sh`, (3) `scripts/conformance_parity.sh`,
  (4) `scripts/package.sh` and `scripts/package.sh --target wasm`, (5) `cargo
  test --manifest-path rust/Cargo.toml`. Gate 3 is the highest-signal one: it
  diffs the **raw** ABI strings across legs, so it catches divergence that each
  leg's own `expected` check would happily pass.
- **Run every gate from the repo root.** `cmake -B build` invoked from a
  subdirectory fails with "source directory ... does not appear to contain
  CMakeLists.txt", which in a summarized CI log is indistinguishable from a real
  compile failure. Prefer `cargo test --manifest-path rust/Cargo.toml` over
  `cd rust && cargo test` so the working directory never drifts.
- **A ctest that passes in 0.00s is a skip.** `snapshot_parse` degrades to a
  loud `[SKIP]` when node or the sibling `../insimul-runtime` submodule is
  absent, so it is vacuous in a standalone checkout and only really asserts in
  the monorepo layout. `core_vendor` does the same without `node`. Read their
  output before trusting a green ctest summary. The exception that proves it:
  `corebridge_radiant_none` also finishes in ~0.01s but is **not** a skip — it
  boots no engine by design and still asserts 11 classified cases. Check the
  output, not the clock.
