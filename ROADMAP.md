# insimul-native — Roadmap

> **Status:** Current · **Updated:** 2026-12-24 · **Owner:** insimul/native

Where `libinsimul` and `libinsimulcore` are going. This file plans nothing of its own: it restates,
in plain words, what Insimul's planning records said about this repository on 2026-12-24. Those
records are not public, so they are described here rather than linked, and no item below is a
commitment with a date.

## Where it stands

- **The engine stays Trealla.** The 2026 measurement of SWI-Prolog as a replacement said no: it
  matched Trealla on every conformance case but missed the size bar
  ([`docs/SWIPL_MEASUREMENT.md`](docs/SWIPL_MEASUREMENT.md)). Trealla's licence is resolved as MIT
  ([`docs/TREALLA_LICENSE_FINDING.md`](docs/TREALLA_LICENSE_FINDING.md)).
- **One corpus, three legs.** The C library, the Rust wrapper and the WebAssembly build answer the
  vendored conformance corpus byte for byte alike
  ([`conformance/WASM_PARITY.md`](conformance/WASM_PARITY.md)).
- **`libinsimulcore`** runs the contract's TypeScript in an embedded QuickJS behind its own C ABI;
  the rows it answers and what an engine binds are in
  [`corebridge/ENGINE_BINDINGS.md`](corebridge/ENGINE_BINDINGS.md).

What shipped is this repository's history: `git log` and the documents indexed in
[`docs/README.md`](docs/README.md).

## Now

**Nothing in this repository is scheduled.** The planning records hold 74 items for it: 51 are
done and 23 are open, and none of the 23 is in the current work queue.

## Later — saved, not scheduled

The 23 open items are saved for later; one is taken up only when it is scheduled. Most of them add
`libinsimulcore` rows so that an engine can bind the shared rule instead of keeping its own copy:

- **New rows over the contract.** The live chat's language-level rows (the grammar check, the
  strips and the speech steps), restoring the quest lifecycle from saved facts and the quest marker
  targets, quest conversion, audio cues (footsteps, ambient, music), gathering, production and
  business rules, social and conversation rules, building an archetype key, the save-level rules,
  the merchant stock rule, an item ledger, and reading a world's enabled modules.
- **Fewer, cheaper calls.** The pass-by guard for every villager in reach in one call a frame,
  marking a whole line's known words in one call, language book rows that send only what changed,
  cheaper genre director creation, one puzzle-choices call for all riddles, a faster strategy end
  turn, and finding why a long query answer is slow and keeps its memory.
- **Housekeeping.** Promoting engine-side bridge files into this repository, passing a platformer's
  world facts in its corpus runner once the bundle moves to a newer contract, rebuilding from a
  newer contract so engines can take its layout-composition corpus, and correcting one keep
  reason's wording in the open-boundary and history-scan rules.
- **An embed contract.** A small, versioned, engine-neutral query and event API over the Prolog
  runtime, as part of offering Insimul as infrastructure for games.

## Not planned

Nothing else is planned for this repository.
