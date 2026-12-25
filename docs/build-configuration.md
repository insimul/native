# Build configuration & platforms

> **Status:** Current · **Updated:** 2026-12-25 · **Owner:** insimul-native

This doc covers the details behind the one-line `cmake` build: which engine features are
compiled in and why, the thread model the whole design rests on, and which platforms are
supported. You do not need most of this to build the library: `cmake -B build && cmake --build
build`, with one extra flag on x86-64 Linux ([below](#requirements)). It explains the choices if you are
porting, packaging, or debugging a build.

## Requirements

- **CMake ≥ 3.24**, a C11 toolchain and a C++ compiler. Both libraries are C11, but the default
  configure also sets up the test suite, and some of its test programs are C++.
- **No network access, ever.** Trealla's source is *committed* under `vendor/trealla/`
  at a pinned commit, so a clean checkout configures and builds offline. The pin lives in
  `vendor/trealla/VENDORED.json` and CMake reads it from there — one authoritative
  location; see [../THIRD_PARTY.md](../THIRD_PARTY.md). The `trealla_vendor` ctest
  recomputes the vendored tree's upstream git object ids, so the committed bytes are
  provably upstream's at that commit, and fails if a `FetchContent` of the engine ever
  comes back.

```sh
cmake -B build
cmake --build build
ctest --test-dir build --output-on-failure
```

On x86-64 Linux with GNU ld those commands stop at `libinsimulcore.so`: it links the static
`libinsimul.a`, which is not compiled as position-independent code (`recompile with -fPIC`,
measured 2026-12-25). Configure with
`cmake -B build -DCMAKE_POSITION_INDEPENDENT_CODE=ON` and everything builds. `scripts/package.sh`
configures without the flag, so set it in the build directory first.

### Which engine (`INSIMUL_ENGINE`)

The tree builds **two** Prolog engines behind the same thirteen functions, chosen at
configure time. `trealla` is the default and the only one that ships; `swipl` exists for
decision D20's measurement spike and is *located*, not vendored — so it needs a prefix
built by `scripts/build_swipl.sh` and it is not offline-buildable:

```sh
scripts/build_swipl.sh                              # prints <prefix>
cmake -B build-swipl-native -DINSIMUL_ENGINE=swipl -DINSIMUL_SWIPL_ROOT=<prefix>
```

Both engines also build for **wasm** (the prefix layout differs, so the two are not
interchangeable and `cmake/swipl.cmake` refuses the wrong one):

```sh
scripts/build_swipl.sh --target wasm                # prints <wasm prefix>
scripts/build_wasm.sh --engine swipl --swipl-root <wasm prefix> \
                      --build-dir build-wasm-swipl
```

Only `src/engine_<name>.c` differs between the two — `src/insimul.c` names no engine and
talks to the three-function port in `src/insimul_engine.h`. See
[SWIPL_SPIKE.md](SWIPL_SPIKE.md) for the gaps that selection has, and note that the
`smoke` ctest (which drives the vendored engine's own C API, not the ABI) is not built
under it. `node scripts/wasm_payload.mjs <build-dir>` prints what a page downloads for
either wasm build — every payload file, raw/gzip/brotli, stamped with the engine the
module reports, and `scripts/measure.sh` compares the two engines on all three legs and
regenerates [SWIPL_MEASUREMENT.md](SWIPL_MEASUREMENT.md) (which carries D20's verdict).

Artifacts land in `build/`: `libinsimul.a` (static) and `libinsimul.dylib` / `.so` /
`insimul.dll` (shared), the same two for `libinsimulcore`, plus `insimul-link.txt` — the link interface a non-CMake consumer
needs, which is how `rust/insimul-sys/build.rs` links a build whose engine is a separate
shared library rather than one compiled into the archive. `build/` is gitignored.

## The native test suite

`ctest --test-dir build -N` lists every case: 108 on Linux on 2026-12-25. Most of them test the
second library, `libinsimulcore`, against core's corpora, or are the repository's own audits
([`corebridge/README.md`](../corebridge/README.md) and [`CLAUDE.md`](../CLAUDE.md) describe
those). These six are the core of the `libinsimul` contract:

- **`smoke`** (`tests/smoke.c`) — consults a 3-clause KB with a `grandparent/2` rule and
  checks that a query needing unification + backtracking succeeds while an unsatisfiable
  one fails (something a naive fact-store cannot do). Drives the engine's C API directly.
- **`abi`** (`tests/abi.c`) — exercises the whole `insimul.h` ABI as a **pure consumer of
  the header** — it never includes any engine header, so it also proves the opaque boundary
  compiles and links. See [c-abi.md](c-abi.md).
- **`conformance`** (`tests/conformance.c`) — runs the golden Prolog corpus through the ABI.
  See [conformance.md](conformance.md).
- **`snapshot`** (`tests/snapshot.c`) — snapshot/restore round-trip, determinism, and a
  golden-fixture check. See [snapshots.md](snapshots.md).
- **`snapshot_parse`** — runs the committed snapshot fixture through the wrappers' real
  TypeScript fact parser via `node`. It degrades to a loud `[SKIP]` if `node` or the sibling
  runtime submodule is absent; the `snapshot` case still verifies the format byte-for-byte.
- **`version`** (`tests/version.c`) — a pure consumer of `insimul.h` that checks
  `insimul_version()` embeds the semver from the `VERSION` file plus the git sha and Trealla
  pin. See [packaging.md](packaging.md).

## Engine build configuration

Trealla ships a Makefile, not CMake. `CMakeLists.txt` compiles its sources directly into an
`insimul` library with a minimal, dependency-light feature set:

| Flag            | Setting | Why |
|-----------------|---------|-----|
| `EMBED`         | on      | Trealla's Prolog stdlib is embedded as C byte arrays, so no on-disk library path is needed at runtime. |
| `USE_ISOCLINE`  | on      | Uses Trealla's **bundled** line editor — avoids a system `libedit`/`readline` dependency, keeping the build portable across CI. |
| `USE_THREADS`   | on      | Required: the engine calls `pthread_self()` unconditionally. **Off in the wasm build** — see [webassembly.md](webassembly.md). |
| `USE_FFI`       | off     | Would need `libffi` headers; not used by the runtime. |
| `USE_OPENSSL`   | off     | Would need OpenSSL headers; not used by the runtime. |

`libinsimul` links only `libm` + pthreads (just `libm` on wasm).

## Thread model

**One KB instance is owned by one thread.** Running several KBs on several threads at once is
unproven, not promised: the engine keeps process-wide state, and no test here covers it. The
wasm build is single-threaded, one module instance running N KBs. The normative statement is in
`include/insimul.h`; [c-abi.md](c-abi.md) repeats it.

## Target platform matrix

First-class targets. This repository has no CI configuration of its own, so "supported" is the
intent of the build, not the result of a run on each platform:

| Platform          | Arch        | Status |
|-------------------|-------------|--------|
| macOS             | arm64, x64  | supported |
| Linux             | x64         | builds with the flag above (isocline + pthreads; no system libedit needed) |
| Windows           | x64         | supported (MSVC/MinGW; isocline avoids readline) |
| Browser / Node    | wasm32      | supported via Emscripten — `scripts/build_wasm.sh`; see [webassembly.md](webassembly.md) |

Later: iOS (arm64) and Android (arm64-v8a), cross-compiled from the same sources; deferred
until the desktop matrix is fully proven.
