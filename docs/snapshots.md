# Snapshot & restore

> **Status:** Current · **Updated:** 2026-12-25 · **Owner:** insimul-native

This doc explains how to copy a knowledge base's dynamic state out as text and load it back:
`insimul_kb_snapshot` serializes, `insimul_kb_restore` rehydrates.

> **The image is an interchange and debug format, not a save format.** Do not persist it in a
> player's save file. Operator spacing and the way a float is written are the engine's, and an
> integer too large for another engine could not be read back, so a save that held an image would
> tie the save to this engine. A save file holds the structured fact list a host builds from query
> results (`currentState.prologFacts`: `{predicate, args}` records of ground terms). `insimul.h`
> states this, and [ABI_ENGINE_LEAK_AUDIT.md](ABI_ENGINE_LEAK_AUDIT.md) L-16 gives the evidence.

```c
const char *image = insimul_kb_snapshot(kb);   // owned by kb; copy to keep
// ... hand `image` to another KB, a test or a bug report ...

insimul_kb *fresh = insimul_kb_create();
insimul_kb_consult(fresh, operators);          // operators FIRST…
insimul_kb_restore(fresh, image);              // …then rehydrate the state
```

## What a snapshot contains

A snapshot serializes the **dynamic user clause set only** — every fact and rule the host
consulted or asserted. The bootstrap's own predicates are excluded. The image is canonical
Prolog program text, one clause per line ending in `.`:

```prolog
age(alice,30).
friend(alice,pet(dog)).
inventory(bob,[sword,shield,3]).
knows(A,B):-likes(A,B).
knows(A,B):-likes(A,C),knows(C,B).
likes(alice,bob).
person(alice).
person(bob).
score(carol,4.5).
title(alice,'Grand Duchess').
```

It is **deterministic**: predicates are emitted in standard `Name/Arity` order and clauses
within a predicate in assert order, so two equal states serialize to **byte-identical**
text (the `snapshot` test asserts this). Facts write just the head; rules write
`Head :- Body` with variables rendered `A, B, C, …`; atoms needing quotes use single
quotes. The format is deliberately a subset that the wrappers' Prolog fact parser accepts,
so C and Rust restore the same image and the TypeScript parser reads it.

## Restore replaces state

`insimul_kb_restore` parses the image **first** (an image that does not parse is rejected with
`-1` and the KB left untouched), then wipes all existing dynamic user clauses and loads the
image's clauses in order. If one of those clauses is refused, for example because it redefines a
built-in predicate, the call returns `-1` with the old state already gone; an image this library
wrote should not contain one. So a round-trip — `consult base → assert → snapshot → fresh KB →
restore` — reproduces identical query results and re-snapshots to the identical image.

```sh
ctest --test-dir build -R 'snapshot' --output-on-failure
```

If the snapshot format ever changes legitimately, regenerate the golden fixture with
`INSIMUL_SNAPSHOT_UPDATE=1 ./build/insimul_snapshot` (run from the repo root).

## The `op/3` caveat — load operators before restoring

A snapshot captures the **clause set only**, never the `:- op(...)` operator directives
that were in scope when the source was consulted. Clauses are still *written* in operator
notation, so an image containing them will not parse in a KB that has not declared the same
operators:

```prolog
:- op(700, xfx, likes).
alice likes wine.        % snapshots as "alice likes wine." — the op/3 is gone
```

Restoring that image into a bare KB fails with a `syntax_error(operator_expected)`;
restoring it into a KB that has re-declared the operator succeeds. So:

**Re-consult the operator directives into the fresh KB *before* restoring an image.** Restore
replaces every dynamic clause, consulted rules included, so what survives from that consult is
the operators, not the rules; the rules come back from the image itself.
Sticking to plain clauses (no custom operators) avoids the issue entirely. The Rust
binding's `tests/snapshot.rs` pins this behavior, and
[../rust/README.md](../rust/README.md) walks through it in idiomatic Rust.
