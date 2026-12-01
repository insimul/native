# three-leg conformance parity (native ⟷ wasm ⟷ Rust)

**Status: no divergences.** The native build, the Emscripten/wasm32 build and the
Rust wrapper produce **byte-identical** results on all **741** cases of the golden
Prolog corpus — same pass/fail, same solution count, same solution *text* from
`insimul_query_next()`, in the same order.

| leg | command | result |
|---|---|---|
| native (C ABI) | `ctest --test-dir build -R conformance` | 37 files, 741 cases, 741 passed, 0 failed, 1 amended |
| **Rust wrapper** | `cargo test --manifest-path rust/Cargo.toml` | 37 files, 741 cases, 741 passed, 0 failed, 1 amended |
| **wasm32** | `ctest --test-dir build-wasm -R wasm_conformance` | 37 files, 741 cases, 741 passed, 0 failed, 1 amended |
| **cross-leg diff** | `scripts/conformance_parity.sh` | PASS — 741/741 records identical on all three |

(741 since PL.native-bundle-core-r4 re-recorded the mirror at core `b67a459`, where only
`quest-count-goals.json` changed (81 -> 94 cases, for the helper's new `talk_to('', N)` clause),
with no engine change and no new amendment. 728 since PL.native-prolog-mirror-full slice 5, the last, added core's `agent-ai.json` (15),
`alive-negation.json` (8), `death-readers.json` (21), `placement.json` (21) and `scaffold.json`
(32) at the same pin, with no engine change and no new amendment: the mirror now holds all 37
of core's files, and the row is complete. 631 since slice 4 added core's `mechanic-routine.json` (19),
`mechanic-skill.json` (14), `mechanic-stamina.json` (12), `mechanic-traversal.json` (22),
`mechanic-volition.json` (24) and `mechanic-weather.json` (27) at the same pin, with no
engine change and no new amendment. 513 since slice 3 added core's `mechanic-combat.json` (10),
`mechanic-dialogue.json` (32), `mechanic-fishing.json` (15), `mechanic-gameplay-state.json`
(9), `mechanic-mining.json` (15) and `mechanic-perception.json` (12) at the same pin, with no
engine change and no new amendment. 420 since slice 2 added core's `mechanic-puzzle.json` (38),
`mechanic-platformer.json` (28), `mechanic-business.json` (39), `mechanic-crafting.json`
(25) and `mechanic-equipment.json` (29) at the same pin, with no engine change and no new
amendment. 261 since slice 1 added core's `geo-map.json` (15),
`mechanic-farming.json` (29) and `mechanic-strategy.json` (36) at the same pin, and the C
and wasm legs began comparing `expected` as core's order rule says, an unordered multiset,
as the Rust leg always had (U120(9)). Before that, 181 since PL.native-bundle-core re-copied the mirror at core `d88b6f0`, and still 181
after PL.native-bundle-core-r2 re-copied the same 12 files at core `45409ed`, where only
`pack-agreement.json`'s pack clauses moved
(PL.native-bundle-core-r3 re-recorded all 37 files at core `ea57ec4`, where none changed: still 728); at d88b6f0 that sync added
`quest-count-goals.json` and `pack-agreement.json`; 76 before. One case there,
`quest-count-goals` / `avg-pronunciation-mean`, states `{"Avg": 83}` where Trealla's
`Avg is Total / Count` binds the float `83.0`, identically on all three legs. The C
and wasm legs always compared a binding's JSON numbers as numbers; the Rust leg
compared `Int` and `Float` as different terms and failed it, so it now compares
them as numbers too (`terms_match`, self-tested by
`numbers_match_as_numbers_and_nothing_looser`). The raw text this gate diffs is
unchanged: every leg writes `83.0`.)

(The Rust leg joined the diff in tasklist 251 US-2. It was always run, but its
records were not compared, so only two of the three legs were actually diffed —
and the two that were share the same C code.)

This is the evidence that swapping tau-prolog for this build in the web runtime
does not change behaviour: it is the *same engine source* (`src/insimul.c` +
the same pinned Trealla commit), not a reimplementation, and the corpus confirms
the toolchain change did not perturb it.

## Why a diff, and not just "both legs are green"

Two harnesses can both agree with `expected` and still disagree with each other
— on solution order (no leg's `expected` check looks at it: every leg compares
an unordered multiset, as core says), on error wording, or on number
formatting. So the gate is not "both passed". Both legs write one JSON-Lines
record per case (`INSIMUL_CONFORMANCE_JSON=<path>`) holding the **raw** string
`insimul_query_next()` returned, before any reparsing. The Rust leg reaches those
strings through `KnowledgeBase::solve_raw`, which exists for this and returns the
undecoded JSON rather than `Bindings`:

```jsonl
{"area":"unification","name":"ground-match-success","status":"pass","amended":false,"solutions":["{}"]}
{"area":"gameplay-predicates","name":"available-quests-by-status","status":"pass","amended":false,"solutions":["{\"Q\":\"q1\"}","{\"Q\":\"q3\"}"]}
```

`scripts/conformance_parity.sh` runs all three legs and `diff`s each against
native. A single differing byte fails the script and prints the offending case. A
missing toolchain is a hard failure, not a silent skip — `--no-rust` is how you
say "not this time" out loud.

## What runs, and how it cannot rot

- `tests/wasm_conformance.mjs` drives the corpus through `wasm/insimul-api.mjs`
  — i.e. through the thirteen `insimul.h` entry points a browser consumer uses,
  not through some test-only shortcut.
- It is registered as the **`wasm_conformance` ctest** in `cmake/wasm.cmake`, so
  `scripts/build_wasm.sh` — the one command that builds the wasm target — runs
  it every time. There is no way to build wasm without running the corpus.
- Corpus resolution is the repo-wide order (`--corpus` → `INSIMUL_CONFORMANCE_DIR`
  → vendored `conformance/prolog` → sibling `../insimul-runtime/...`), identical
  to the C and Rust legs, so all three legs read the same vectors.

## Non-vacuity

This repo has shipped a gate that passed by executing nothing. Every one of
these is a hard failure (exit 2), and each was verified by deliberately
triggering it:

| condition | result |
|---|---|
| corpus directory missing | exit 2 |
| corpus directory has no `*.json` | exit 2 |
| a corpus file has an empty `cases` array | exit 2 |
| a corpus file is unparseable | exit 2 |
| fewer cases executed than the corpus declares | exit 2 |
| `--min-cases` / `INSIMUL_CONFORMANCE_MIN_CASES` floor not met | exit 2 |
| a case's solutions don't match `expected` | exit 1 |
| wasm executed fewer cases than native (parity script) | exit 1 |

`cmake/wasm.cmake` additionally refuses to *configure* a wasm build if the
corpus directory holds no files, so the test can never be generated with
nothing to run.

## The one amendment

The corpus is authored against tau-prolog. One case carries a documented,
printed amendment, applied identically by all three legs (the `AMENDMENTS`
tables in `tests/conformance.c`, `rust/insimul/tests/conformance.rs` and
`tests/wasm_conformance.mjs` are kept in lockstep):

- **`assert-retract / asserta-prepends`** — the case uses `log/1` as a user
  dynamic predicate. ISO reserves `log` only as an *evaluable functor*, so
  tau-prolog accepts it; Trealla additionally registers `log/1` as a **static
  builtin predicate** (`src/bif_functions.c`), so `asserta(log(0))` raises
  `permission_error(modify, static_procedure, log/1)`. The case tests
  asserta-before-assertz ordering, not the name, so the predicate is renamed to
  `entry`. Every leg prints an `[AMEND]` line and counts it in the summary.

This is a **Trealla-vs-tau** difference, not a **wasm-vs-native** one: it
reproduces identically in both builds, which is why the parity diff is clean.
It is flagged for human review in `.chief/state/progress.txt`.

## If a divergence ever appears

Do **not** skip the case and do **not** narrow the corpus. Add a row here
naming the case, the observed difference, and whether it is acceptable — then
decide whether the web runtime can ship it. A wasm build that quietly diverges
is worse than no wasm build, because every browser would get the divergence.
