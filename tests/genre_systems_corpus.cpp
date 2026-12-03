// genre_systems_corpus.cpp — core's P9j genre systems corpora, driven through
// libinsimulcore's `genre.*`, `puzzle.*`, `platformer.*`, `strategy.*` and `genrePieces.*` rows.
//
// PL.native-genre-rows, slice 1: the puzzle (rulings U128, U115, U101(1), U49(3),
// U36). Core's puzzle module (src/puzzle/puzzle.ts: the definition a world gives,
// authored or generated, its facts, the world facts its riddles are answered from, the
// answer key and the choices), its decision layer (src/game-engine/logic/
// PuzzleDirector.ts, over a KB module activation builds: GamePrologEngine with genre
// `puzzle`) and its save block (src/puzzle/puzzle-save.ts) are rows of
// corebridge/js/entry.js. This gate holds them to core's own corpora,
// conformance/puzzle/{definition,run,save}.json, COPIED byte for byte into
// corebridge/vendor/core/conformance/puzzle/ at the pin with the world slice they name
// (conformance/genre-mechanics/thistlecombe.world-slice.json) and sha256-checked by the
// `core_vendor` ctest. Nothing here re-writes a case or computes an answer: every answer
// comes out of the rows; this file only composes them per op, as core's reference runner
// (src/genre-systems/systems-corpus.ts, `runGenreSystemsOp`) composes core's functions,
// and builds the answer in the corpus's shape from what the rows answered.
//
//   puzzle/definition generate genre.world.of (the case's world over the slices), then
//                              puzzle.forWorld (puzzle ?? null; maxAttempts when the
//                              input has the key, null included), puzzle.facts,
//                              puzzle.worldFacts and puzzle.answerKey
//                     authored puzzle.issues, then puzzle.fromIR (maxAttempts as above)
//                              when there are none, else a null definition
//                     choices  genre.world.of, puzzle.forWorld (puzzle ?? null), then
//                              puzzle.choices per riddle (count 4 unless given)
//   puzzle/run        run      puzzle.director.create (the definition, worldFacts ?? []:
//                              the published count), then per step: restore, clue
//                              (findClue), answer, unlock, take, view (null when no
//                              riddle), progress, complete (isComplete), state
//                              (serialize); then serialize; then session.dispose
//   puzzle/save       block    puzzle.save.block, then puzzle.save.blockOf
//                     read     puzzle.save.read, then puzzle.save.blockOf of a value
//                     restore  puzzle.save.read; an unreadable block is the read alone, no
//                              block is a null value; otherwise the read's value through
//                              puzzle.save.blockOf, and the run (as run's, with the READ
//                              value restored first, as core's runner restores it)
//
// PL.native-genre-rows, slice 2: the platformer. Core's platformer module
// (src/platformer/course.ts: the course a world gives, authored or generated over its
// streets, homes and workplaces, its route and its stars), its decision layer
// (src/game-engine/logic/PlatformerDirector.ts, over a KB module activation builds:
// GamePrologEngine with genre `platformer`; movement is core's TraversalPlanner inside the
// director) and its save block (src/platformer/platformer-save.ts), held to
// conformance/platformer/{course,run,save}.json the same way:
//
//   platformer/course generate genre.world.of, then platformer.forWorld (platformer ??
//                              null, traversal ?? null; levelCount when the input has the
//                              key), then platformer.levelFacts
//                     route    platformer.route (modes when the input has the key)
//                     stars    platformer.stars per [par, cost] run
//   platformer/run    run      platformer.director.create (the course, and the host's
//                              probe: every impassable link id answered false, every other
//                              geometric link unanswered, so passable, as core's runner's
//                              probe answers), then per step: restore, enter, step (the
//                              row's outcome with its movement reduced to core's
//                              movementView, and the links the probe was asked), respawn,
//                              hint, unlocked (isUnlocked), progress, state (serialize);
//                              then serialize; then session.dispose
//   platformer/save   block, read, restore as puzzle/save, over the platformer.save.* rows
//                              and the platformer run
//
// PL.native-genre-rows, slice 3: the strategy game. Core's strategy module
// (src/strategy/strategy.ts: the campaign a world gives over its businesses and
// settlements, a turn's books, a holding's price, control and neighbours), its decision layer
// (src/game-engine/logic/StrategyDirector.ts, over a KB module activation builds:
// GamePrologEngine with genre `strategy`) and its save block (src/strategy/strategy-save.ts),
// held to conformance/strategy/{campaign,run,save}.json the same way:
//
//   strategy/campaign generate genre.world.of, then strategy.forWorld (strategy ?? null,
//                              tuning ?? null: core's `?? {}`), strategy.facts and
//                              strategy.worldFacts (of the world)
//                     books    strategy.books (board ?? an empty board)
//                     claimCost strategy.claimCost per business
//                     controlled strategy.controlled per faction of the campaign (board as
//                              books's)
//                     adjacency genre.world.of, then strategy.adjacency
//   strategy/run      run      strategy.director.create (the campaign, worldFacts ?? []),
//                              then per step: start, restore, claim, assign, release, endTurn
//                              (the whole turn report, its orders included), stockpile,
//                              holder (holderOf, null for nobody), controls, victory,
//                              progress, state (serialize); then serialize; then
//                              session.dispose. No `published` (core's runner reports none).
//   strategy/save     block, read, restore as puzzle/save, over the strategy.save.* rows and
//                              the strategy run
//
// PL.native-genre-rows, slice 4, the row's last: the genre pieces. Core's
// src/genre-systems/genre-pieces.ts (which kinds a genre places, the key of one, a
// definition's pieces), the taxonomy's piece kinds (src/archetypes/taxonomy.ts), the binding
// walk's genre piece leg (src/editor/binding/archetypes.ts) and src/genre-systems/build-plan.ts
// (the anchors, the placement, the settle offset, the plan, its ground and the writer), held to
// conformance/genre-pieces/{kinds,build-plan}.json (their own schemas and runners,
// src/editor/binding/genre-pieces-corpus.ts and src/genre-systems/build-plan-corpus.ts), every
// input member passed when the input has it:
//
//   genre-pieces/kinds    kinds    genrePieces.kinds        key      genrePieces.key
//                         pieces   genrePieces.for          collect  genrePieces.collect (entities)
//                         stamp    genrePieces.stamp
//   genre-pieces/build-plan anchors genrePieces.anchors (anchors)  place genrePieces.place
//                         plan     genrePieces.plan         settle   genrePieces.settleOffset (offset)
//                         ground   genrePieces.ground
//                         write    genrePieces.ground over `world ?? {}`, then (unless refused)
//                                  genrePieces.write with that plan: the written world's
//                                  entities.genrePieces and entities.genreGround
//                         villagers genrePieces.levelVillagers    confine genrePieces.levelConfine
//                                  (PL.native-bundle-core-r3; core's PL.core-recipe-level-villagers)
//
// A build-plan input's `{"$fixture": name}` is the file's fixture (core's
// resolveGenreBuildPlanFixtures; an unknown name fails the case), and the file's `placement`,
// `settle` and `ground` tables must be what genrePieces.contract states.
//
// A puzzle step's actor is `player` unless the step names one; a platformer step's runner
// likewise; a strategy step's faction is the campaign's `playerFaction` unless it names one. Comparison is the corpora's
// own rule: exact, object key sets included. Each file's declared `ops` (and the run
// and save files' `steps`) must be exactly the ones this runner drives (core's
// GENRE_SYSTEMS_CORPUS_OPS and _STEPS), so an op or step core adds is a failure here,
// never a skip; an unknown op or step fails its case. The refusal probes show on every
// start that an unknown op, an unknown step and a step with no name fail their case, that
// core's refusals are VALUES (a director outcome's `refusal`, a save read's `keys`), and
// that an argument outside core's declared types is the `[invalid-input]` ERROR. The run
// FAILS on a file that is not a genre systems corpus or holds no case, on an op of a file
// that no case drives, on a row missing from the method table or named here and never
// called, on a session left open, and when its comparator or its perturbation cannot fail
// (a self-test on every start). It also FAILS a case during which the library wrote
// anything to stdout (tests/stdout_guard.h; PL.native-kb-instantiation-error: two
// strategy/run cases used to print the engine's `   true  error(instantiation_error,list).`
// while every answer still matched).
//
// --negative perturbs EVERY driven case's expectation (its last leaf) and requires
// every one to be refused.
//
// A pure consumer of insimulcore.h (no quickjs.h, no insimul.h). The JSON reader is
// tests/radiant/json_value.{h,cpp}, used as is.
//
// usage: insimulcore_genre_systems_corpus [--negative] --slice <name.world-slice.json>...
//          <conformance/<genre>/<file>.json>...

#include "insimulcore.h"
#include "radiant/json_value.h"
#include "stdout_guard.h"

#include <chrono>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <fstream>
#include <functional>
#include <map>
#include <set>
#include <sstream>
#include <stdexcept>
#include <string>
#include <vector>

using insimul::JsonType;
using insimul::JsonValue;
using insimul::JsonValuePtr;

namespace {

// core's GENRE_SYSTEMS_CORPUS_OPS and GENRE_SYSTEMS_CORPUS_STEPS
// (src/genre-systems/systems-corpus.ts) for the files this slice binds.
struct FileSpec {
	const char *file;
	std::vector<std::string> ops;
	std::vector<std::string> steps; // the file's `steps` (empty: the file declares none)
};
const std::vector<std::string> kPuzzleSteps = {"restore", "clue", "answer", "unlock", "take", "view", "progress", "complete", "state"};
const std::vector<std::string> kPlatformerSteps = {"restore", "enter", "step", "respawn", "hint", "unlocked", "progress", "state"};
const std::vector<std::string> kStrategySteps = {"start", "restore", "claim", "assign", "release", "endTurn", "stockpile", "holder", "controls", "victory", "progress", "state"};
const std::vector<FileSpec> kFiles = {
    {"puzzle/definition", {"generate", "authored", "choices"}, {}},
    {"puzzle/run", {"run"}, kPuzzleSteps},
    {"puzzle/save", {"block", "read", "restore"}, kPuzzleSteps},
    {"platformer/course", {"generate", "route", "stars"}, {}},
    {"platformer/run", {"run"}, kPlatformerSteps},
    {"platformer/save", {"block", "read", "restore"}, kPlatformerSteps},
    {"strategy/campaign", {"generate", "books", "claimCost", "controlled", "adjacency"}, {}},
    {"strategy/run", {"run"}, kStrategySteps},
    {"strategy/save", {"block", "read", "restore"}, kStrategySteps},
    {"genre-pieces/kinds", {"kinds", "key", "pieces", "collect", "stamp"}, {}},
    {"genre-pieces/build-plan", {"anchors", "place", "plan", "settle", "ground", "write", "villagers", "confine"}, {}},
};

// The schema each corpus file declares: the genre systems' runs, and the genre pieces' two
// (core's runners src/editor/binding/genre-pieces-corpus.ts and src/genre-systems/build-plan-corpus.ts).
std::string schema_of(const std::string &file) {
	if (file == "genre-pieces/kinds") return "insimul.conformance.genre-pieces/1";
	if (file == "genre-pieces/build-plan") return "insimul.conformance.genre-build-plan/1";
	return "insimul.conformance.genre-systems/1";
}

// Every row this runner calls.
const char *const kRows[] = {
    "genre.world.of",          "puzzle.forWorld",        "puzzle.facts",           "puzzle.worldFacts",
    "puzzle.answerKey",        "puzzle.issues",          "puzzle.fromIR",          "puzzle.choices",
    "puzzle.director.create",  "puzzle.director.findClue", "puzzle.director.answer", "puzzle.director.unlock",
    "puzzle.director.take",    "puzzle.director.view",   "puzzle.director.progress", "puzzle.director.isComplete",
    "puzzle.director.serialize", "puzzle.director.restore", "puzzle.save.read",     "puzzle.save.block",
    "puzzle.save.blockOf",     "platformer.forWorld",    "platformer.levelFacts",  "platformer.route",
    "platformer.stars",        "platformer.director.create", "platformer.director.restore", "platformer.director.enter",
    "platformer.director.step", "platformer.director.respawn", "platformer.director.hint", "platformer.director.isUnlocked",
    "platformer.director.progress", "platformer.director.serialize", "platformer.save.read", "platformer.save.block",
    "platformer.save.blockOf", "strategy.forWorld",      "strategy.facts",          "strategy.worldFacts",
    "strategy.books",          "strategy.claimCost",     "strategy.controlled",     "strategy.adjacency",
    "strategy.director.create", "strategy.director.start", "strategy.director.restore", "strategy.director.claim",
    "strategy.director.assign", "strategy.director.release", "strategy.director.endTurn", "strategy.director.stockpile",
    "strategy.director.holderOf", "strategy.director.controls", "strategy.director.victory", "strategy.director.progress",
    "strategy.director.serialize", "strategy.save.read",   "strategy.save.block",     "strategy.save.blockOf",
    "genrePieces.kinds",       "genrePieces.key",        "genrePieces.for",         "genrePieces.collect",
    "genrePieces.stamp",       "genrePieces.anchors",    "genrePieces.place",       "genrePieces.plan",
    "genrePieces.settleOffset", "genrePieces.ground",    "genrePieces.write",       "genrePieces.contract",
    "genrePieces.levelVillagers", "genrePieces.levelConfine",
    "session.dispose"};

std::string read_file(const std::string &path, bool &ok) {
	std::ifstream in(path, std::ios::binary);
	if (!in) {
		ok = false;
		return {};
	}
	std::ostringstream ss;
	ss << in.rdbuf();
	ok = true;
	return ss.str();
}

// ── writing JSON (the rows' args) ─────────────────────────────────────────────

void write_string(std::string &out, const std::string &s) {
	out += '"';
	for (unsigned char c : s) {
		switch (c) {
		case '"': out += "\\\""; break;
		case '\\': out += "\\\\"; break;
		case '\b': out += "\\b"; break;
		case '\f': out += "\\f"; break;
		case '\n': out += "\\n"; break;
		case '\r': out += "\\r"; break;
		case '\t': out += "\\t"; break;
		default:
			if (c < 0x20) {
				char buf[8];
				std::snprintf(buf, sizeof buf, "\\u%04x", c);
				out += buf;
			} else {
				out += static_cast<char>(c);
			}
		}
	}
	out += '"';
}

void write_json(std::string &out, const JsonValue &v) {
	switch (v.type) {
	case JsonType::Null: out += "null"; return;
	case JsonType::Bool: out += v.bool_value ? "true" : "false"; return;
	case JsonType::Number: out += v.raw_number; return;
	case JsonType::String: write_string(out, v.string_value); return;
	case JsonType::Array:
		out += '[';
		for (std::size_t i = 0; i < v.array_items.size(); i++) {
			if (i) out += ',';
			write_json(out, *v.array_items[i]);
		}
		out += ']';
		return;
	case JsonType::Object:
		out += '{';
		for (std::size_t i = 0; i < v.object_items.size(); i++) {
			if (i) out += ',';
			write_string(out, v.object_items[i].first);
			out += ':';
			write_json(out, *v.object_items[i].second);
		}
		out += '}';
		return;
	}
}

std::string json_of(const JsonValue &v) {
	std::string out;
	write_json(out, v);
	return out;
}

JsonValuePtr deep_copy(const JsonValue &v) {
	auto c = std::make_shared<JsonValue>(v);
	for (auto &item : c->array_items) item = deep_copy(*item);
	for (auto &kv : c->object_items) kv.second = deep_copy(*kv.second);
	return c;
}

JsonValuePtr make_null() { return std::make_shared<JsonValue>(); }

JsonValuePtr make_bool(bool b) {
	auto v = std::make_shared<JsonValue>();
	v->type = JsonType::Bool;
	v->bool_value = b;
	return v;
}

JsonValuePtr make_string(const std::string &s) {
	auto v = std::make_shared<JsonValue>();
	v->type = JsonType::String;
	v->string_value = s;
	return v;
}

JsonValuePtr make_number(double d) {
	auto v = std::make_shared<JsonValue>();
	v->type = JsonType::Number;
	v->number_value = d;
	char buf[64];
	std::snprintf(buf, sizeof buf, "%.17g", d);
	v->raw_number = buf;
	return v;
}

JsonValuePtr make_array(std::vector<JsonValuePtr> items = {}) {
	auto v = std::make_shared<JsonValue>();
	v->type = JsonType::Array;
	v->array_items = std::move(items);
	return v;
}

// An object built in the order given; `put` replaces a key or appends it.
struct Obj {
	JsonValuePtr v;
	Obj() : v(std::make_shared<JsonValue>()) { v->type = JsonType::Object; }
	explicit Obj(const JsonValue &from) : v(deep_copy(from)) {}
	Obj &put(const std::string &k, JsonValuePtr x) {
		for (auto &kv : v->object_items) {
			if (kv.first == k) {
				kv.second = std::move(x);
				return *this;
			}
		}
		v->object_items.emplace_back(k, std::move(x));
		return *this;
	}
	Obj &put(const std::string &k, const JsonValue &x) { return put(k, deep_copy(x)); }
	Obj &put(const std::string &k, const std::string &s) { return put(k, make_string(s)); }
	Obj &put(const std::string &k, const char *s) { return put(k, make_string(s)); }
	Obj &copy(const JsonValue &from, const char *key, const char *as = nullptr) {
		if (const JsonValue *x = from.find(key)) put(as ? as : key, *x);
		return *this;
	}
	std::string text() const { return json_of(*v); }
};

// ── comparing (the corpora's rule: exact, object key sets included) ───────────

const char *kind_of(const JsonValue &v) {
	switch (v.type) {
	case JsonType::Null: return "null";
	case JsonType::Bool: return "boolean";
	case JsonType::Number: return "number";
	case JsonType::String: return "string";
	case JsonType::Array: return "array";
	case JsonType::Object: return "object";
	}
	return "?";
}

std::string compare(const JsonValue &expected, const JsonValue &actual, const std::string &path) {
	if (expected.type != actual.type) return path + ": expected a " + kind_of(expected) + ", got a " + kind_of(actual);
	switch (expected.type) {
	case JsonType::Null: return {};
	case JsonType::Bool: return expected.bool_value == actual.bool_value ? std::string() : path + ": boolean differs";
	case JsonType::String:
		return expected.string_value == actual.string_value ? std::string()
		                                                    : path + ": \"" + expected.string_value + "\" != \"" + actual.string_value + "\"";
	case JsonType::Number:
		return expected.number_value == actual.number_value ? std::string() : path + ": " + expected.raw_number + " != " + actual.raw_number;
	case JsonType::Array: {
		if (expected.array_items.size() != actual.array_items.size()) {
			return path + ": length " + std::to_string(expected.array_items.size()) + " != " + std::to_string(actual.array_items.size());
		}
		for (std::size_t k = 0; k < expected.array_items.size(); k++) {
			std::string why = compare(*expected.array_items[k], *actual.array_items[k], path + "[" + std::to_string(k) + "]");
			if (!why.empty()) return why;
		}
		return {};
	}
	case JsonType::Object: {
		for (const auto &kv : actual.object_items) {
			if (!expected.find(kv.first)) return path + ": unexpected key '" + kv.first + "'";
		}
		for (const auto &kv : expected.object_items) {
			const JsonValue *a = actual.find(kv.first);
			if (!a) return path + ": missing key '" + kv.first + "'";
			std::string why = compare(*kv.second, *a, path + "." + kv.first);
			if (!why.empty()) return why;
		}
		return {};
	}
	}
	return {};
}

// ── the negative pass's perturbation ──────────────────────────────────────────

bool sabotage_last(JsonValue &v) {
	switch (v.type) {
	case JsonType::Number: {
		v.number_value += 1.0;
		char buf[64];
		std::snprintf(buf, sizeof buf, "%.17g", v.number_value);
		v.raw_number = buf;
		return true;
	}
	case JsonType::String: v.string_value += "!"; return true;
	case JsonType::Bool: v.bool_value = !v.bool_value; return true;
	case JsonType::Null:
		v.type = JsonType::Number;
		v.number_value = 0;
		v.raw_number = "0";
		return true;
	case JsonType::Array:
		for (auto it = v.array_items.rbegin(); it != v.array_items.rend(); ++it) {
			if (sabotage_last(**it)) return true;
		}
		v.array_items.push_back(make_string("sabotage"));
		return true;
	case JsonType::Object:
		for (auto it = v.object_items.rbegin(); it != v.object_items.rend(); ++it) {
			if (sabotage_last(*it->second)) return true;
		}
		v.object_items.emplace_back("sabotage", make_bool(true));
		return true;
	}
	return false;
}

bool self_test() {
	auto parse = [](const char *t) { return insimul::parse_json(t).root; };
	struct Probe {
		const char *expected, *actual;
		bool agree;
	} probes[] = {
	    {"{\"a\":1,\"b\":[true,\"x\"]}", "{\"b\":[true,\"x\"],\"a\":1.0}", true},
	    {"{\"a\":0.3}", "{\"a\":0.30000000000000004}", false},
	    {"{\"ok\":false,\"refusal\":\"unknown_riddle\"}", "{\"ok\":false,\"refusal\":\"clue_missing\"}", false},
	    {"{\"a\":1}", "{\"a\":1,\"b\":null}", false},
	    {"{\"a\":1,\"b\":null}", "{\"a\":1}", false},
	    {"[1,2]", "[2,1]", false},
	    {"[{}]", "[]", false},
	    {"false", "0", false},
	    {"null", "{}", false},
	    {"\"pain\"", "\"Pain\"", false},
	};
	bool ok = true;
	for (const Probe &p : probes) {
		auto e = parse(p.expected);
		auto a = parse(p.actual);
		const bool agree = e && a && compare(*e, *a, "$").empty();
		if (agree != p.agree) {
			std::printf("  [FAIL] self-test: %s vs %s should %s\n", p.expected, p.actual, p.agree ? "agree" : "differ");
			ok = false;
		}
	}
	const char *sources[] = {"[{}]", "[]", "{\"view\":null,\"unmet\":[]}", "[{\"step\":\"view\",\"view\":null}]", "{\"ok\":false,\"keys\":[]}"};
	for (const char *s : sources) {
		auto src = parse(s);
		auto bad = deep_copy(*src);
		sabotage_last(*bad);
		if (compare(*src, *bad, "$").empty() || json_of(*src) != json_of(*parse(s))) {
			std::printf("  [FAIL] self-test: perturbing %s gave no difference, or changed the source\n", s);
			ok = false;
		}
	}
	return ok;
}

// ── calling the rows ──────────────────────────────────────────────────────────

struct DriveError : std::runtime_error {
	using std::runtime_error::runtime_error;
};

struct Caller {
	insimul_core *core;
	std::string last_error;
	std::map<std::string, int> calls;

	JsonValuePtr try_call(const char *method, const std::string &args) {
		const char *raw = insimul_core_call(core, method, args.c_str());
		if (!raw) {
			last_error = insimul_core_last_error(core);
			return nullptr;
		}
		auto parsed = insimul::parse_json(raw);
		if (!parsed.ok || !parsed.root->is_object()) {
			last_error = std::string(method) + " answered something that is not a JSON object";
			return nullptr;
		}
		return parsed.root;
	}

	JsonValuePtr call(const char *method, const Obj &args) {
		auto r = try_call(method, args.text());
		if (!r) throw DriveError(std::string(method) + " failed: " + last_error);
		calls[method]++;
		return r;
	}
};

const JsonValue &need(const JsonValue &v, const char *key, const char *what) {
	const JsonValue *x = v.find(key);
	if (!x) throw DriveError(std::string(what) + " has no " + key);
	return *x;
}

JsonValuePtr member(const JsonValuePtr &answer, const char *key, const char *method) {
	const JsonValue *x = answer->find(key);
	if (!x) throw DriveError(std::string(method) + " answered no " + key);
	return deep_copy(*x);
}

bool ok_of(const JsonValuePtr &answer, const char *method) {
	const JsonValue *ok = answer->find("ok");
	if (!ok || ok->type != JsonType::Bool) throw DriveError(std::string(method) + " answered no boolean ok");
	return ok->bool_value;
}

const std::vector<JsonValuePtr> &items(const JsonValue &v, const char *what) {
	if (!v.is_array()) throw DriveError(std::string(what) + " is not a list");
	return v.array_items;
}

// The `key` member of each object of a list (`list.map((x) => x[key])`).
JsonValuePtr pluck(const JsonValue &list, const char *key, const char *what) {
	std::vector<JsonValuePtr> out;
	for (const auto &x : items(list, what)) out.push_back(deep_copy(need(*x, key, what)));
	return make_array(out);
}


// ── the runner's own reading of a case (core's `list`/`str` guards) ────────────

const JsonValue *opt(const JsonValue &v, const char *key) { return v.find(key); }

std::string str_of(const JsonValue &v, const char *key) {
	const JsonValue *x = v.find(key);
	if (!x || !x->is_string()) throw DriveError(std::string("genre corpus: ") + key + " must be a string");
	return x->string_value;
}

const std::vector<JsonValuePtr> &list_or_empty(const JsonValue &v, const char *key, std::vector<JsonValuePtr> &empty) {
	const JsonValue *x = v.find(key);
	if (!x || x->is_null()) return empty;
	if (!x->is_array()) throw DriveError(std::string("genre corpus: ") + key + " must be a list");
	return x->array_items;
}

struct Run {
	Caller &c;
	std::map<std::string, int> &steps_driven;
	const FileSpec &spec;
	const JsonValuePtr &slices;

	// core's `worldOf(input.world, slices)`, through the row.
	JsonValuePtr world_of(const JsonValue &input) {
		Obj a;
		a.put("world", need(input, "world", "the input")).put("slices", slices);
		return member(c.call("genre.world.of", a), "world", "genre.world.of");
	}

	void step_known(const std::string &s) {
		for (const auto &k : spec.steps) {
			if (k == s) {
				steps_driven[s]++;
				return;
			}
		}
		throw DriveError("genre corpus: unknown " + std::string(spec.file).substr(0, std::string(spec.file).find('/')) + " step " + s);
	}
};

// `maxAttempts` when the input has the key (null included): core's `input.maxAttempts === undefined ? {} : {...}`.
void put_max_attempts(Obj &a, const JsonValue &input) {
	if (const JsonValue *m = input.find("maxAttempts")) a.put("maxAttempts", *m);
}

// `input.puzzle ?? null`.
JsonValuePtr puzzle_or_null(const JsonValue &input) {
	const JsonValue *p = input.find("puzzle");
	return p ? deep_copy(*p) : make_null();
}

JsonValuePtr puzzle_definition(Run &r, const std::string &op, const JsonValue &input) {
	Caller &c = r.c;
	if (op == "generate") {
		JsonValuePtr world = r.world_of(input);
		Obj a;
		a.put("world", world).put("puzzle", puzzle_or_null(input));
		put_max_attempts(a, input);
		JsonValuePtr def = member(c.call("puzzle.forWorld", a), "definition", "puzzle.forWorld");
		return Obj()
		    .put("definition", def)
		    .put("facts", member(c.call("puzzle.facts", Obj().put("definition", def)), "facts", "puzzle.facts"))
		    .put("worldFacts", member(c.call("puzzle.worldFacts", Obj().put("world", world).put("definition", def)), "facts", "puzzle.worldFacts"))
		    .put("answerKey", member(c.call("puzzle.answerKey", Obj().put("world", world).put("definition", def)), "answerKey", "puzzle.answerKey"))
		    .v;
	}
	if (op == "authored") {
		Obj a;
		if (const JsonValue *p = input.find("puzzle")) a.put("puzzle", *p);
		JsonValuePtr issues = member(c.call("puzzle.issues", a), "issues", "puzzle.issues");
		JsonValuePtr def = make_null();
		if (items(*issues, "issues").empty()) {
			Obj f;
			if (const JsonValue *p = input.find("puzzle")) f.put("puzzle", *p);
			put_max_attempts(f, input);
			def = member(c.call("puzzle.fromIR", f), "definition", "puzzle.fromIR");
		}
		return Obj().put("issues", issues).put("definition", def).v;
	}
	if (op == "choices") {
		JsonValuePtr world = r.world_of(input);
		JsonValuePtr def = member(c.call("puzzle.forWorld", Obj().put("world", world).put("puzzle", puzzle_or_null(input))), "definition", "puzzle.forWorld");
		const JsonValue *count = input.find("count");
		Obj out;
		for (const auto &riddle : items(need(*def, "riddles", "the definition"), "riddles")) {
			Obj a;
			a.put("world", world).put("riddle", *riddle).put("count", count ? deep_copy(*count) : make_number(4));
			out.put(str_of(*riddle, "id"), member(c.call("puzzle.choices", a), "choices", "puzzle.choices"));
		}
		return out.v;
	}
	throw DriveError("genre corpus: unknown op " + op + " for puzzle/definition");
}

// `{ step, ...outcome }`: the step's name, then every member of the row's answer.
JsonValuePtr stepped(const char *step, const JsonValuePtr &outcome) {
	Obj o;
	o.put("step", step);
	for (const auto &kv : outcome->object_items) o.put(kv.first, *kv.second);
	return o.v;
}

// core's `puzzleRun(input, steps, restoreFrom?)`: a fresh director over the case's
// definition and world facts, published, then the steps; the session always disposed.
JsonValuePtr puzzle_run(Run &r, const JsonValue &input, const JsonValuePtr &restore_from) {
	Caller &c = r.c;
	std::vector<JsonValuePtr> none;
	Obj create;
	create.put("definition", need(input, "definition", "the input")).put("worldFacts", make_array(list_or_empty(input, "worldFacts", none)));
	auto created = c.call("puzzle.director.create", create);
	JsonValuePtr session = member(created, "session", "puzzle.director.create");
	struct Dispose {
		Caller &c;
		JsonValuePtr session;
		~Dispose() { c.try_call("session.dispose", Obj().put("session", session).text()), c.calls["session.dispose"]++; }
	} dispose{c, session};
	auto with = [&](const char *key, const std::string &value) { return Obj().put("session", session).put(key, value); };
	std::vector<JsonValuePtr> results;
	if (restore_from) {
		results.push_back(stepped("restore", c.call("puzzle.director.restore", Obj().put("session", session).put("state", restore_from))));
	}
	for (const auto &raw : list_or_empty(input, "steps", none)) {
		const JsonValue &s = *raw;
		const JsonValue *name = s.find("step");
		if (!s.is_object() || !name || !name->is_string()) throw DriveError("genre corpus: puzzle step has no step");
		const std::string step = name->string_value;
		r.step_known(step);
		const JsonValue *actor_v = s.find("actor");
		const std::string actor = actor_v ? str_of(s, "actor") : "player";
		if (step == "restore") {
			results.push_back(stepped("restore", c.call("puzzle.director.restore", Obj().put("session", session).put("state", need(s, "state", "a restore step")))));
		} else if (step == "clue") {
			results.push_back(stepped("clue", c.call("puzzle.director.findClue", with("actor", actor).put("text", str_of(s, "text")))));
		} else if (step == "answer") {
			results.push_back(stepped("answer", c.call("puzzle.director.answer", with("actor", actor).put("riddle", str_of(s, "riddle")).put("given", str_of(s, "given")))));
		} else if (step == "unlock") {
			results.push_back(stepped("unlock", c.call("puzzle.director.unlock", with("actor", actor).put("lock", str_of(s, "lock")))));
		} else if (step == "take") {
			results.push_back(stepped("take", c.call("puzzle.director.take", with("actor", actor).put("item", str_of(s, "item")))));
		} else if (step == "view") {
			auto v = c.call("puzzle.director.view", with("actor", actor).put("riddle", str_of(s, "riddle")));
			results.push_back(Obj().put("step", "view").put("view", member(v, "view", "puzzle.director.view")).v);
		} else if (step == "progress") {
			auto v = c.call("puzzle.director.progress", Obj().put("session", session).put("actor", actor));
			results.push_back(Obj().put("step", "progress").put("progress", member(v, "progress", "puzzle.director.progress")).v);
		} else if (step == "complete") {
			auto v = c.call("puzzle.director.isComplete", Obj().put("session", session).put("actor", actor));
			results.push_back(Obj().put("step", "complete").put("complete", member(v, "complete", "puzzle.director.isComplete")).v);
		} else if (step == "state") {
			auto v = c.call("puzzle.director.serialize", Obj().put("session", session));
			results.push_back(Obj().put("step", "state").put("state", member(v, "state", "puzzle.director.serialize")).v);
		} else {
			throw DriveError("genre corpus: puzzle step " + step + " has no drive");
		}
	}
	auto st = c.call("puzzle.director.serialize", Obj().put("session", session));
	return Obj().put("published", member(created, "published", "puzzle.director.create")).put("steps", make_array(results)).put("state", member(st, "state", "puzzle.director.serialize")).v;
}

JsonValuePtr block_of(Caller &c, const JsonValuePtr &block) {
	return member(c.call("puzzle.save.blockOf", Obj().put("block", block)), "block", "puzzle.save.blockOf");
}

JsonValuePtr puzzle_save(Run &r, const std::string &op, const JsonValue &input) {
	Caller &c = r.c;
	if (op == "block") {
		Obj a;
		if (const JsonValue *s = input.find("state")) a.put("state", *s);
		JsonValuePtr block = member(c.call("puzzle.save.block", a), "block", "puzzle.save.block");
		if (block->is_null()) throw DriveError("genre corpus: puzzleSaveBlock gave no block to write");
		return block_of(c, block);
	}
	if (op != "read" && op != "restore") throw DriveError("genre corpus: unknown op " + op + " for puzzle/save");
	Obj a;
	if (const JsonValue *b = input.find("block")) a.put("block", *b);
	JsonValuePtr read = c.call("puzzle.save.read", a);
	const bool ok = ok_of(read, "puzzle.save.read");
	JsonValuePtr value = ok ? member(read, "value", "puzzle.save.read") : nullptr;
	if (op == "read") {
		if (!ok) return read;
		return Obj().put("ok", make_bool(true)).put("value", value->is_null() ? make_null() : block_of(c, value)).v;
	}
	if (!ok) return Obj().put("read", read).v;
	if (value->is_null()) return Obj().put("read", Obj().put("ok", make_bool(true)).put("value", make_null()).v).v;
	JsonValuePtr shown = Obj().put("ok", make_bool(true)).put("value", block_of(c, value)).v;
	return Obj().put("read", shown).put("run", puzzle_run(r, input, value)).v;
}

// ── the platformer ────────────────────────────────────────────────────────────

// `input.<key> ?? null`.
JsonValuePtr or_null(const JsonValue &input, const char *key) {
	const JsonValue *p = input.find(key);
	return p ? deep_copy(*p) : make_null();
}

JsonValuePtr platformer_course(Run &r, const std::string &op, const JsonValue &input) {
	Caller &c = r.c;
	if (op == "generate") {
		Obj a;
		a.put("world", r.world_of(input)).put("platformer", or_null(input, "platformer")).put("traversal", or_null(input, "traversal"));
		if (const JsonValue *n = input.find("levelCount")) a.put("levelCount", *n);
		JsonValuePtr course = member(c.call("platformer.forWorld", a), "course", "platformer.forWorld");
		return Obj().put("course", course).put("levelFacts", member(c.call("platformer.levelFacts", Obj().put("course", course)), "facts", "platformer.levelFacts")).v;
	}
	if (op == "route") {
		const JsonValue *links = input.find("links");
		if (!links || !links->is_array()) throw DriveError("genre corpus: links must be a list");
		Obj a;
		a.put("links", *links).put("from", str_of(input, "from")).put("to", str_of(input, "to"));
		if (const JsonValue *m = input.find("modes")) {
			if (!m->is_array()) throw DriveError("genre corpus: modes must be a list");
			a.put("modes", *m);
		}
		return member(c.call("platformer.route", a), "route", "platformer.route");
	}
	if (op == "stars") {
		const JsonValue *runs = input.find("runs");
		if (!runs || !runs->is_array()) throw DriveError("genre corpus: runs must be a list");
		std::vector<JsonValuePtr> out;
		for (const auto &run : runs->array_items) {
			const auto &pc = items(*run, "runs[]");
			if (pc.size() < 2) throw DriveError("genre corpus: a run is a [par, cost] pair");
			out.push_back(member(c.call("platformer.stars", Obj().put("par", *pc[0]).put("cost", *pc[1])), "stars", "platformer.stars"));
		}
		return make_array(out);
	}
	throw DriveError("genre corpus: unknown op " + op + " for platformer/course");
}

// core's runner's movementView: whether traversal moved the runner, how, at what cost, and where they are.
JsonValuePtr movement_view(const JsonValue &m) {
	Obj v;
	v.put("performed", need(m, "performed", "a movement"));
	const JsonValue *refusal = m.find("refusal");
	if (refusal && refusal->is_string() && !refusal->string_value.empty()) v.put("refusal", *refusal);
	const JsonValue *aff = m.find("affordance");
	if (aff && aff->is_object()) v.put("mode", need(*aff, "mode", "an affordance")).put("link", need(*aff, "id", "an affordance"));
	v.put("cost", need(m, "cost", "a movement")).put("location", need(m, "location", "a movement"));
	return v.v;
}

// core's `platformerRun(input, steps, restoreFrom?)`: a fresh director over the case's
// course and the host's probe, published, then the steps; the session always disposed.
JsonValuePtr platformer_run(Run &r, const JsonValue &input, const JsonValuePtr &restore_from) {
	Caller &c = r.c;
	std::vector<JsonValuePtr> none;
	Obj probe;
	for (const auto &link : list_or_empty(input, "impassable", none)) {
		if (!link->is_string()) throw DriveError("genre corpus: impassable[] must be a string");
		probe.put(link->string_value, make_bool(false));
	}
	auto created = c.call("platformer.director.create", Obj().put("course", need(input, "course", "the input")).put("probe", probe.v));
	JsonValuePtr session = member(created, "session", "platformer.director.create");
	struct Dispose {
		Caller &c;
		JsonValuePtr session;
		~Dispose() { c.try_call("session.dispose", Obj().put("session", session).text()), c.calls["session.dispose"]++; }
	} dispose{c, session};
	auto with = [&](const std::string &runner) { return Obj().put("session", session).put("runner", runner); };
	std::vector<JsonValuePtr> results;
	if (restore_from) {
		results.push_back(stepped("restore", c.call("platformer.director.restore", Obj().put("session", session).put("state", restore_from))));
	}
	for (const auto &raw : list_or_empty(input, "steps", none)) {
		const JsonValue &s = *raw;
		const JsonValue *name = s.find("step");
		if (!s.is_object() || !name || !name->is_string()) throw DriveError("genre corpus: platformer step has no step");
		const std::string step = name->string_value;
		r.step_known(step);
		const std::string runner = s.find("runner") ? str_of(s, "runner") : "player";
		if (step == "restore") {
			results.push_back(stepped("restore", c.call("platformer.director.restore", Obj().put("session", session).put("state", need(s, "state", "a restore step")))));
		} else if (step == "enter") {
			results.push_back(stepped("enter", c.call("platformer.director.enter", with(runner).put("level", str_of(s, "level")))));
		} else if (step == "step") {
			auto v = c.call("platformer.director.step", with(runner).put("to", str_of(s, "to")));
			JsonValuePtr outcome = member(v, "outcome", "platformer.director.step");
			Obj o(*stepped("step", outcome));
			if (const JsonValue *m = outcome->find("movement")) o.put("movement", movement_view(*m));
			o.put("probed", member(v, "probed", "platformer.director.step"));
			results.push_back(o.v);
		} else if (step == "respawn") {
			results.push_back(stepped("respawn", c.call("platformer.director.respawn", with(runner))));
		} else if (step == "hint") {
			auto v = c.call("platformer.director.hint", with(runner));
			results.push_back(Obj().put("step", "hint").put("route", member(v, "route", "platformer.director.hint")).v);
		} else if (step == "unlocked") {
			auto v = c.call("platformer.director.isUnlocked", with(runner).put("level", str_of(s, "level")));
			results.push_back(Obj().put("step", "unlocked").put("unlocked", member(v, "unlocked", "platformer.director.isUnlocked")).v);
		} else if (step == "progress") {
			auto v = c.call("platformer.director.progress", with(runner));
			results.push_back(Obj().put("step", "progress").put("progress", member(v, "progress", "platformer.director.progress")).v);
		} else if (step == "state") {
			auto v = c.call("platformer.director.serialize", Obj().put("session", session));
			results.push_back(Obj().put("step", "state").put("state", member(v, "state", "platformer.director.serialize")).v);
		} else {
			throw DriveError("genre corpus: platformer step " + step + " has no drive");
		}
	}
	auto st = c.call("platformer.director.serialize", Obj().put("session", session));
	return Obj().put("published", member(created, "published", "platformer.director.create")).put("steps", make_array(results)).put("state", member(st, "state", "platformer.director.serialize")).v;
}

JsonValuePtr platformer_block_of(Caller &c, const JsonValuePtr &block) {
	return member(c.call("platformer.save.blockOf", Obj().put("block", block)), "block", "platformer.save.blockOf");
}

JsonValuePtr platformer_save(Run &r, const std::string &op, const JsonValue &input) {
	Caller &c = r.c;
	if (op == "block") {
		Obj a;
		if (const JsonValue *s = input.find("state")) a.put("state", *s);
		JsonValuePtr block = member(c.call("platformer.save.block", a), "block", "platformer.save.block");
		if (block->is_null()) throw DriveError("genre corpus: platformerSaveBlock gave no block to write");
		return platformer_block_of(c, block);
	}
	if (op != "read" && op != "restore") throw DriveError("genre corpus: unknown op " + op + " for platformer/save");
	Obj a;
	if (const JsonValue *b = input.find("block")) a.put("block", *b);
	JsonValuePtr read = c.call("platformer.save.read", a);
	const bool ok = ok_of(read, "platformer.save.read");
	JsonValuePtr value = ok ? member(read, "value", "platformer.save.read") : nullptr;
	if (op == "read") {
		if (!ok) return read;
		return Obj().put("ok", make_bool(true)).put("value", value->is_null() ? make_null() : platformer_block_of(c, value)).v;
	}
	if (!ok) return Obj().put("read", read).v;
	if (value->is_null()) return Obj().put("read", Obj().put("ok", make_bool(true)).put("value", make_null()).v).v;
	JsonValuePtr shown = Obj().put("ok", make_bool(true)).put("value", platformer_block_of(c, value)).v;
	return Obj().put("read", shown).put("run", platformer_run(r, input, value)).v;
}

// ── the strategy game ─────────────────────────────────────────────────────────

// `input.board ?? { holders: {}, workers: {} }`.
JsonValuePtr board_or_empty(const JsonValue &input) {
	const JsonValue *b = input.find("board");
	if (b) return deep_copy(*b);
	return Obj().put("holders", Obj().v).put("workers", Obj().v).v;
}

JsonValuePtr strategy_campaign(Run &r, const std::string &op, const JsonValue &input) {
	Caller &c = r.c;
	if (op == "generate") {
		JsonValuePtr world = r.world_of(input);
		Obj a;
		a.put("world", world).put("strategy", or_null(input, "strategy")).put("tuning", or_null(input, "tuning"));
		JsonValuePtr campaign = member(c.call("strategy.forWorld", a), "campaign", "strategy.forWorld");
		return Obj()
		    .put("campaign", campaign)
		    .put("facts", member(c.call("strategy.facts", Obj().put("campaign", campaign)), "facts", "strategy.facts"))
		    .put("worldFacts", member(c.call("strategy.worldFacts", Obj().put("world", world)), "facts", "strategy.worldFacts"))
		    .v;
	}
	if (op == "adjacency") return member(c.call("strategy.adjacency", Obj().put("world", r.world_of(input))), "adjacency", "strategy.adjacency");
	const JsonValue &campaign = need(input, "campaign", "the input");
	if (op == "books") return member(c.call("strategy.books", Obj().put("campaign", campaign).put("board", board_or_empty(input))), "books", "strategy.books");
	if (op == "claimCost") {
		const JsonValue *bs = input.find("businesses");
		if (!bs || !bs->is_array()) throw DriveError("genre corpus: businesses must be a list");
		Obj out;
		for (const auto &b : bs->array_items) {
			if (!b->is_string()) throw DriveError("genre corpus: business must be a string");
			out.put(b->string_value, member(c.call("strategy.claimCost", Obj().put("campaign", campaign).put("business", b->string_value)), "cost", "strategy.claimCost"));
		}
		return out.v;
	}
	if (op == "controlled") {
		JsonValuePtr board = board_or_empty(input);
		Obj out;
		for (const auto &f : items(need(campaign, "factions", "the campaign"), "factions")) {
			if (!f->is_string()) throw DriveError("genre corpus: a faction must be a string");
			out.put(f->string_value, member(c.call("strategy.controlled", Obj().put("campaign", campaign).put("board", board).put("faction", f->string_value)), "settlements", "strategy.controlled"));
		}
		return out.v;
	}
	throw DriveError("genre corpus: unknown op " + op + " for strategy/campaign");
}

// core's `strategyRun(input, steps, restoreFrom?)`: a fresh director over the case's campaign
// and world facts, then the steps; the session always disposed.
JsonValuePtr strategy_run(Run &r, const JsonValue &input, const JsonValuePtr &restore_from) {
	Caller &c = r.c;
	std::vector<JsonValuePtr> none;
	const JsonValue &campaign = need(input, "campaign", "the input");
	const std::string player = str_of(campaign, "playerFaction");
	auto created = c.call("strategy.director.create", Obj().put("campaign", campaign).put("worldFacts", make_array(list_or_empty(input, "worldFacts", none))));
	JsonValuePtr session = member(created, "session", "strategy.director.create");
	struct Dispose {
		Caller &c;
		JsonValuePtr session;
		~Dispose() { c.try_call("session.dispose", Obj().put("session", session).text()), c.calls["session.dispose"]++; }
	} dispose{c, session};
	auto with = [&](const std::string &faction) { return Obj().put("session", session).put("faction", faction); };
	std::vector<JsonValuePtr> results;
	if (restore_from) {
		results.push_back(stepped("restore", c.call("strategy.director.restore", Obj().put("session", session).put("state", restore_from))));
	}
	for (const auto &raw : list_or_empty(input, "steps", none)) {
		const JsonValue &s = *raw;
		const JsonValue *name = s.find("step");
		if (!s.is_object() || !name || !name->is_string()) throw DriveError("genre corpus: strategy step has no step");
		const std::string step = name->string_value;
		r.step_known(step);
		const std::string faction = s.find("faction") ? str_of(s, "faction") : player;
		if (step == "start") {
			results.push_back(stepped("start", c.call("strategy.director.start", Obj().put("session", session))));
		} else if (step == "restore") {
			results.push_back(stepped("restore", c.call("strategy.director.restore", Obj().put("session", session).put("state", need(s, "state", "a restore step")))));
		} else if (step == "claim") {
			results.push_back(stepped("claim", c.call("strategy.director.claim", with(faction).put("business", str_of(s, "business")))));
		} else if (step == "assign") {
			results.push_back(stepped("assign", c.call("strategy.director.assign", with(faction).put("worker", str_of(s, "worker")).put("business", str_of(s, "business")))));
		} else if (step == "release") {
			results.push_back(stepped("release", c.call("strategy.director.release", with(faction).put("worker", str_of(s, "worker")))));
		} else if (step == "endTurn") {
			results.push_back(stepped("endTurn", c.call("strategy.director.endTurn", Obj().put("session", session))));
		} else if (step == "stockpile") {
			auto v = c.call("strategy.director.stockpile", with(faction));
			results.push_back(Obj().put("step", "stockpile").put("stockpile", member(v, "stockpile", "strategy.director.stockpile")).v);
		} else if (step == "holder") {
			auto v = c.call("strategy.director.holderOf", Obj().put("session", session).put("business", str_of(s, "business")));
			results.push_back(Obj().put("step", "holder").put("holder", member(v, "holder", "strategy.director.holderOf")).v);
		} else if (step == "controls") {
			auto v = c.call("strategy.director.controls", with(faction));
			results.push_back(Obj().put("step", "controls").put("controls", member(v, "settlements", "strategy.director.controls")).v);
		} else if (step == "victory") {
			auto v = c.call("strategy.director.victory", with(faction));
			results.push_back(Obj().put("step", "victory").put("victory", member(v, "victory", "strategy.director.victory")).v);
		} else if (step == "progress") {
			auto v = c.call("strategy.director.progress", with(faction));
			results.push_back(Obj().put("step", "progress").put("progress", member(v, "progress", "strategy.director.progress")).v);
		} else if (step == "state") {
			auto v = c.call("strategy.director.serialize", Obj().put("session", session));
			results.push_back(Obj().put("step", "state").put("state", member(v, "state", "strategy.director.serialize")).v);
		} else {
			throw DriveError("genre corpus: strategy step " + step + " has no drive");
		}
	}
	auto st = c.call("strategy.director.serialize", Obj().put("session", session));
	return Obj().put("steps", make_array(results)).put("state", member(st, "state", "strategy.director.serialize")).v;
}

JsonValuePtr strategy_block_of(Caller &c, const JsonValuePtr &block) {
	return member(c.call("strategy.save.blockOf", Obj().put("block", block)), "block", "strategy.save.blockOf");
}

JsonValuePtr strategy_save(Run &r, const std::string &op, const JsonValue &input) {
	Caller &c = r.c;
	if (op == "block") {
		Obj a;
		if (const JsonValue *s = input.find("state")) a.put("state", *s);
		JsonValuePtr block = member(c.call("strategy.save.block", a), "block", "strategy.save.block");
		if (block->is_null()) throw DriveError("genre corpus: strategySaveBlock gave no block to write");
		return strategy_block_of(c, block);
	}
	if (op != "read" && op != "restore") throw DriveError("genre corpus: unknown op " + op + " for strategy/save");
	Obj a;
	if (const JsonValue *b = input.find("block")) a.put("block", *b);
	JsonValuePtr read = c.call("strategy.save.read", a);
	const bool ok = ok_of(read, "strategy.save.read");
	JsonValuePtr value = ok ? member(read, "value", "strategy.save.read") : nullptr;
	if (op == "read") {
		if (!ok) return read;
		return Obj().put("ok", make_bool(true)).put("value", value->is_null() ? make_null() : strategy_block_of(c, value)).v;
	}
	if (!ok) return Obj().put("read", read).v;
	if (value->is_null()) return Obj().put("read", Obj().put("ok", make_bool(true)).put("value", make_null()).v).v;
	JsonValuePtr shown = Obj().put("ok", make_bool(true)).put("value", strategy_block_of(c, value)).v;
	return Obj().put("read", shown).put("run", strategy_run(r, input, value)).v;
}


// ── the genre pieces ──────────────────────────────────────────────────────────

// core's `resolveGenreBuildPlanFixtures(value, fixtures)`: every `{"$fixture": name}` (an
// object with that one key) replaced by the file's fixture of that name, which may name
// another; an unknown name fails the case.
JsonValuePtr resolve_fixtures(const JsonValue &v, const JsonValue *fixtures, int depth = 0) {
	if (depth > 64) throw DriveError("genre corpus: fixtures nest too deep");
	if (v.is_array()) {
		std::vector<JsonValuePtr> out;
		for (const auto &x : v.array_items) out.push_back(resolve_fixtures(*x, fixtures, depth + 1));
		return make_array(out);
	}
	if (!v.is_object()) return deep_copy(v);
	if (v.object_items.size() == 1 && v.object_items[0].first == "$fixture") {
		const JsonValue &name = *v.object_items[0].second;
		const JsonValue *f = fixtures && fixtures->is_object() && name.is_string() ? fixtures->find(name.string_value) : nullptr;
		if (!f) throw DriveError("genre corpus: unknown fixture '" + (name.is_string() ? name.string_value : json_of(name)) + "'");
		return resolve_fixtures(*f, fixtures, depth + 1);
	}
	Obj out;
	for (const auto &kv : v.object_items) out.put(kv.first, resolve_fixtures(*kv.second, fixtures, depth + 1));
	return out.v;
}

// core's `runGenrePiecesOp` (src/editor/binding/genre-pieces-corpus.ts): each member passed
// when the input has it, as core's runner passes `input.<key>`.
JsonValuePtr genre_pieces_kinds(Run &r, const std::string &op, const JsonValue &input) {
	Caller &c = r.c;
	if (op == "kinds") return c.call("genrePieces.kinds", Obj().copy(input, "genre"));
	if (op == "key") return c.call("genrePieces.key", Obj().copy(input, "genre").copy(input, "kind").copy(input, "variant"));
	if (op == "pieces") {
		return c.call("genrePieces.for", Obj().copy(input, "genre").copy(input, "course").copy(input, "puzzle").copy(input, "campaign"));
	}
	if (op == "collect") return member(c.call("genrePieces.collect", Obj().copy(input, "genrePieces")), "entities", "genrePieces.collect");
	if (op == "stamp") return c.call("genrePieces.stamp", Obj().copy(input, "genrePieces"));
	throw DriveError("genre corpus: unknown op " + op + " for genre-pieces/kinds");
}

// core's `runGenreBuildPlanOp` (src/genre-systems/build-plan-corpus.ts), over an input whose
// fixtures are already resolved.
JsonValuePtr genre_build_plan(Run &r, const std::string &op, const JsonValue &input) {
	Caller &c = r.c;
	auto defs = [&](Obj a) { return a.copy(input, "course").copy(input, "puzzle").copy(input, "campaign"); };
	if (op == "anchors") {
		return member(c.call("genrePieces.anchors", Obj().copy(input, "world").copy(input, "course").copy(input, "puzzle")), "anchors", "genrePieces.anchors");
	}
	if (op == "place") return c.call("genrePieces.place", Obj().copy(input, "genre").copy(input, "pieces").copy(input, "anchors"));
	if (op == "plan") return c.call("genrePieces.plan", defs(Obj().copy(input, "genre").copy(input, "world")));
	if (op == "settle") return member(c.call("genrePieces.settleOffset", Obj().put("n", need(input, "n", "the input"))), "offset", "genrePieces.settleOffset");
	if (op == "ground") return c.call("genrePieces.ground", defs(Obj().copy(input, "genre").copy(input, "world")));
	// PL.core-recipe-level-villagers (U132(2), U133(2)): the row passes every input member the case has.
	if (op == "villagers") return c.call("genrePieces.levelVillagers", Obj().copy(input, "genre").copy(input, "ground").copy(input, "villagers"));
	if (op == "confine") return c.call("genrePieces.levelConfine", Obj().copy(input, "genre").copy(input, "ground").copy(input, "at").copy(input, "to"));
	if (op == "write") {
		// `input.world ?? {}`, grounded (genreBuildGround), then written; the answer is what the
		// writer leaves in `entities`: genrePieces and genreGround (a key the writer leaves unset is absent).
		const JsonValue *w = input.find("world");
		JsonValuePtr world = w && !w->is_null() ? deep_copy(*w) : Obj().v;
		JsonValuePtr plan = c.call("genrePieces.ground", defs(Obj().copy(input, "genre").put("world", world)));
		if (plan->find("refused")) return plan;
		JsonValuePtr written = member(c.call("genrePieces.write", Obj().put("world", world).put("plan", plan)), "world", "genrePieces.write");
		const JsonValue *entities = written->find("entities");
		if (!entities || !entities->is_object()) throw DriveError("genrePieces.write answered a world with no entities");
		return Obj().copy(*entities, "genrePieces").copy(*entities, "genreGround").v;
	}
	throw DriveError("genre corpus: unknown op " + op + " for genre-pieces/build-plan");
}

// build-plan.json's own tables (`placement`, `settle`, `ground`) are core's constants at the
// commit that wrote it: each must be what genrePieces.contract states.
std::string build_plan_tables(Caller &c, const JsonValue &doc) {
	JsonValuePtr k = c.call("genrePieces.contract", Obj());
	JsonValuePtr settle = Obj().put("stepM", member(k, "settleStepM", "genrePieces.contract")).put("directions", member(k, "settleDirections", "genrePieces.contract")).v;
	JsonValuePtr ground = Obj().put("modules", member(k, "groundModules", "genrePieces.contract")).put("marginM", member(k, "groundMarginM", "genrePieces.contract")).v;
	std::string diff;
	for (auto &[key, stated] : std::vector<std::pair<const char *, JsonValuePtr>>{
	         {"placement", member(k, "placement", "genrePieces.contract")}, {"settle", settle}, {"ground", ground}}) {
		const JsonValue *x = doc.find(key);
		const std::string d = x ? compare(*x, *stated, std::string("$.") + key) : std::string("the file has no ") + key;
		if (!d.empty()) diff += (diff.empty() ? "" : "; ") + d;
	}
	return diff;
}

JsonValuePtr drive(Run &r, const std::string &op, const JsonValue &input) {
	bool known = false;
	for (const auto &o : r.spec.ops) known = known || o == op;
	if (!known) throw DriveError("genre corpus: unknown op " + op + " for " + r.spec.file);
	const std::string file = r.spec.file;
	if (file == "puzzle/definition") return puzzle_definition(r, op, input);
	if (file == "puzzle/run") return puzzle_run(r, input, nullptr);
	if (file == "puzzle/save") return puzzle_save(r, op, input);
	if (file == "platformer/course") return platformer_course(r, op, input);
	if (file == "platformer/run") return platformer_run(r, input, nullptr);
	if (file == "platformer/save") return platformer_save(r, op, input);
	if (file == "strategy/campaign") return strategy_campaign(r, op, input);
	if (file == "strategy/run") return strategy_run(r, input, nullptr);
	if (file == "strategy/save") return strategy_save(r, op, input);
	if (file == "genre-pieces/kinds") return genre_pieces_kinds(r, op, input);
	if (file == "genre-pieces/build-plan") return genre_build_plan(r, op, input);
	throw DriveError("genre corpus: unknown file " + file);
}

// ── refusal probes (every start) ──────────────────────────────────────────────

struct Probes {
	int passed = 0, total = 0;
};

void probe(Probes &p, bool ok, const std::string &what) {
	p.total++;
	if (ok) p.passed++;
	else std::printf("  [FAIL] refusal probe: %s\n", what.c_str());
}

bool fails_as(Caller &c, const char *method, const std::string &args, const char *text) {
	if (c.try_call(method, args)) return false;
	return c.last_error.find(text) != std::string::npos;
}

void refusal_probes(Caller &c, const JsonValuePtr &slices, std::map<std::string, int> &sink, Probes &p) {
	// An unknown op, an unknown step and a nameless step fail their case: an error, never a skip.
	auto fails_drive = [&](const FileSpec &spec, const std::string &op, const char *input_text) {
		auto input = insimul::parse_json(input_text).root;
		try {
			Run r{c, sink, spec, slices};
			drive(r, op, *input);
		} catch (const DriveError &) {
			return true;
		}
		return false;
	};
	const char *def = "{\"riddles\":[],\"locks\":[],\"finalLock\":null,\"maxAttempts\":3,\"clueTexts\":[],\"source\":\"empty\",\"notes\":[]}";
	probe(p, fails_drive(kFiles[0], "nope", "{}"), "an unknown definition op is driven");
	probe(p, fails_drive(kFiles[2], "nope", "{}"), "an unknown save op is driven");
	probe(p, fails_drive(kFiles[1], "run", (std::string("{\"definition\":") + def + ",\"steps\":[{\"step\":\"nope\"}]}").c_str()), "an unknown run step is driven");
	probe(p, fails_drive(kFiles[1], "run", (std::string("{\"definition\":") + def + ",\"steps\":[{\"riddle\":\"r\"}]}").c_str()), "a run step with no name is driven");
	// core's refusals are values: an unknown riddle, lock and clue; an unreadable block's keys.
	{
		auto s = c.try_call("puzzle.director.create", std::string("{\"definition\":") + def + "}");
		const JsonValue *h = s ? s->find("session") : nullptr;
		if (h) {
			const std::string sess = json_of(*h);
			auto a = c.try_call("puzzle.director.answer", "{\"session\":" + sess + ",\"actor\":\"player\",\"riddle\":\"r\",\"given\":\"x\"}");
			probe(p, a && a->get_string("refusal") == "unknown_riddle", "an unknown riddle is not the value refusal unknown_riddle");
			auto u = c.try_call("puzzle.director.unlock", "{\"session\":" + sess + ",\"actor\":\"player\",\"lock\":\"l\"}");
			probe(p, u && u->get_string("refusal") == "unknown_lock", "an unknown lock is not the value refusal unknown_lock");
			auto k = c.try_call("puzzle.director.findClue", "{\"session\":" + sess + ",\"actor\":\"player\",\"text\":\"t\"}");
			probe(p, k && k->get_string("refusal") == "unknown_clue", "an unknown clue is not the value refusal unknown_clue");
			c.try_call("session.dispose", "{\"session\":" + sess + "}");
		} else {
			probe(p, false, "puzzle.director.create refused an empty definition: " + c.last_error);
		}
	}
	{
		auto rd = c.try_call("puzzle.save.read", "{\"block\":{\"actors\":\"player\"}}");
		probe(p, rd && !rd->get_bool("ok", true) && rd->find("keys") && json_of(*rd->find("keys")) == "[\"actors\"]", "an unreadable block is not the value { ok: false, keys: [actors] }");
	}
	// An argument outside core's declared types is the [invalid-input] error.
	probe(p, fails_as(c, "puzzle.forWorld", "{\"world\":5}", "[invalid-input]"), "a world that is not an object is not [invalid-input]");
	probe(p, fails_as(c, "genre.world.of", "{\"world\":\"constructor\",\"slices\":{}}", "[invalid-input]"), "a slice name that is no own key is not [invalid-input]");
	probe(p, fails_as(c, "puzzle.director.create", "{\"definition\":{\"riddles\":[]}}", "[invalid-input]"), "a definition missing its members is not [invalid-input]");
	probe(p, fails_as(c, "puzzle.save.blockOf", "{\"block\":{\"actors\":[{\"actor\":\"p\"}]}}", "[invalid-input]"), "a state row missing its lists is not [invalid-input]");
	probe(p, fails_as(c, "puzzle.no.such.row", "{}", "unknown method"), "an unknown row is not the method table's error");

	// The platformer: the same three kinds of drive failure, its refusals as values, its boundary as errors.
	const std::string course =
	    "{\"places\":[],\"links\":[{\"from\":\"a\",\"to\":\"b\",\"mode\":\"walk\",\"cost\":2},{\"from\":\"b\",\"to\":\"c\",\"mode\":\"jump\",\"cost\":3,"
	    "\"geometric\":true}],\"levels\":[{\"id\":\"l1\",\"order\":1,\"start\":\"a\",\"goal\":\"c\",\"goalKind\":\"place\",\"subject\":null,"
	    "\"checkpoints\":[\"b\"],\"par\":5},{\"id\":\"l2\",\"order\":2,\"start\":\"c\",\"goal\":\"a\",\"goalKind\":\"place\",\"subject\":null,"
	    "\"checkpoints\":[],\"par\":1}],\"runnerModes\":[\"walk\",\"jump\"],\"tuning\":{\"defaultCost\":5,\"modeCost\":{},\"modeAction\":{},"
	    "\"defaultAction\":\"traverse\"},\"source\":\"authored\",\"notes\":[]}";
	probe(p, fails_drive(kFiles[3], "nope", "{}"), "an unknown course op is driven");
	probe(p, fails_drive(kFiles[5], "nope", "{}"), "an unknown platformer save op is driven");
	probe(p, fails_drive(kFiles[4], "run", ("{\"course\":" + course + ",\"steps\":[{\"step\":\"clue\"}]}").c_str()), "an unknown platformer run step is driven");
	probe(p, fails_drive(kFiles[4], "run", ("{\"course\":" + course + ",\"steps\":[{\"to\":\"b\"}]}").c_str()), "a platformer run step with no name is driven");
	{
		auto s = c.try_call("platformer.director.create", "{\"course\":" + course + ",\"probe\":{\"b>c:jump\":false}}");
		const JsonValue *h = s ? s->find("session") : nullptr;
		if (h) {
			const std::string sess = json_of(*h);
			auto u = c.try_call("platformer.director.enter", "{\"session\":" + sess + ",\"runner\":\"player\",\"level\":\"nope\"}");
			probe(p, u && u->get_string("refusal") == "unknown_level", "an unknown level is not the value refusal unknown_level");
			auto l = c.try_call("platformer.director.enter", "{\"session\":" + sess + ",\"runner\":\"player\",\"level\":\"l2\"}");
			probe(p, l && l->get_string("refusal") == "locked", "a level whose previous level is not cleared is not the value refusal locked");
			auto n = c.try_call("platformer.director.step", "{\"session\":" + sess + ",\"runner\":\"player\",\"to\":\"b\"}");
			const JsonValue *no = n ? n->find("outcome") : nullptr;
			probe(p, no && no->get_string("refusal") == "not_running", "a step off any level is not the value refusal not_running");
			c.try_call("platformer.director.enter", "{\"session\":" + sess + ",\"runner\":\"player\",\"level\":\"l1\"}");
			c.try_call("platformer.director.step", "{\"session\":" + sess + ",\"runner\":\"player\",\"to\":\"b\"}");
			auto j = c.try_call("platformer.director.step", "{\"session\":" + sess + ",\"runner\":\"player\",\"to\":\"c\"}");
			const JsonValue *jo = j ? j->find("outcome") : nullptr;
			probe(p, jo && jo->get_string("refusal") == "movement" && j->find("probed") && json_of(*j->find("probed")) == "[\"b>c:jump\"]",
			      "a jump the probe answers impassable is not the value refusal movement, with the link it asked");
			c.try_call("session.dispose", "{\"session\":" + sess + "}");
		} else {
			probe(p, false, "platformer.director.create refused a course: " + c.last_error);
		}
	}
	{
		auto rd = c.try_call("platformer.save.read", "{\"block\":{\"runners\":{}}}");
		probe(p, rd && !rd->get_bool("ok", true) && rd->find("keys") && json_of(*rd->find("keys")) == "[\"runners\"]", "an unreadable platformer block is not the value { ok: false, keys: [runners] }");
	}
	probe(p, fails_as(c, "platformer.forWorld", "{\"world\":5}", "[invalid-input]"), "a course world that is not an object is not [invalid-input]");
	probe(p, fails_as(c, "platformer.director.create", "{\"course\":{\"places\":[]}}", "[invalid-input]"), "a course missing its members is not [invalid-input]");
	probe(p, fails_as(c, "platformer.route", "{\"links\":[{\"from\":\"a\",\"mode\":\"walk\"}],\"from\":\"a\",\"to\":\"b\"}", "[invalid-input]"), "a link with no `to` is not [invalid-input]");
	probe(p, fails_as(c, "platformer.save.blockOf", "{\"block\":{\"runners\":[{\"runner\":\"p\"}]}}", "[invalid-input]"), "a runner row missing its members is not [invalid-input]");
	// The strategy game: the same three kinds of drive failure, its refusals as values, its boundary as errors.
	const std::string campaign =
	    "{\"resources\":[\"coin\",\"food\"],\"outputs\":{\"farm\":{\"food\":3}},\"claimCosts\":{},\"defaultClaimCost\":{\"coin\":10},"
	    "\"workerUpkeep\":{\"food\":1},\"workersPerHolding\":1,\"playerFaction\":\"player\",\"startingStock\":{\"coin\":5},"
	    "\"settlements\":[\"ashby\"],\"adjacency\":[],\"holdings\":[{\"business\":\"farm1\",\"trade\":\"farm\",\"settlement\":\"ashby\","
	    "\"holder\":\"ada\"}],\"factions\":[\"player\",\"ada\"],\"residents\":{},\"trading\":{\"ashby\":[\"farm1\"]},"
	    "\"businessTrade\":{\"farm1\":\"farm\"},\"source\":\"generated\",\"notes\":[]}";
	const std::string world_facts = "[\"settlement(ashby).\",\"business(farm1).\",\"business_type(farm1, farm).\",\"business_of_settlement(farm1, ashby).\"]";
	probe(p, fails_drive(kFiles[6], "nope", "{}"), "an unknown campaign op is driven");
	probe(p, fails_drive(kFiles[8], "nope", "{}"), "an unknown strategy save op is driven");
	probe(p, fails_drive(kFiles[7], "run", ("{\"campaign\":" + campaign + ",\"steps\":[{\"step\":\"enter\"}]}").c_str()), "an unknown strategy run step is driven");
	probe(p, fails_drive(kFiles[7], "run", ("{\"campaign\":" + campaign + ",\"steps\":[{\"business\":\"farm1\"}]}").c_str()), "a strategy run step with no name is driven");
	{
		auto s = c.try_call("strategy.director.create", "{\"campaign\":" + campaign + ",\"worldFacts\":" + world_facts + "}");
		const JsonValue *h = s ? s->find("session") : nullptr;
		if (h) {
			const std::string sess = json_of(*h);
			c.try_call("strategy.director.start", "{\"session\":" + sess + "}");
			auto again = c.try_call("strategy.director.start", "{\"session\":" + sess + "}");
			probe(p, again && again->get_string("refusal") == "schema", "a second start is not the value refusal schema");
			auto f = c.try_call("strategy.director.claim", "{\"session\":" + sess + ",\"faction\":\"nobody\",\"business\":\"farm1\"}");
			probe(p, f && f->get_string("refusal") == "unknown_faction", "an unknown faction is not the value refusal unknown_faction");
			auto b = c.try_call("strategy.director.claim", "{\"session\":" + sess + ",\"faction\":\"player\",\"business\":\"mill9\"}");
			probe(p, b && b->get_string("refusal") == "unknown_business", "a business off the board is not the value refusal unknown_business");
			auto k = c.try_call("strategy.director.claim", "{\"session\":" + sess + ",\"faction\":\"player\",\"business\":\"farm1\"}");
			probe(p, k && k->get_string("refusal") == "cannot_claim", "an unaffordable holding is not the value refusal cannot_claim");
			auto a = c.try_call("strategy.director.assign", "{\"session\":" + sess + ",\"faction\":\"player\",\"worker\":\"finn\",\"business\":\"farm1\"}");
			probe(p, a && a->get_string("refusal") == "cannot_assign", "a hand at a holding the faction does not hold is not the value refusal cannot_assign");
			auto rl = c.try_call("strategy.director.release", "{\"session\":" + sess + ",\"faction\":\"player\",\"worker\":\"finn\"}");
			probe(p, rl && rl->get_string("refusal") == "not_assigned", "releasing a worker nobody assigned is not the value refusal not_assigned");
			c.try_call("session.dispose", "{\"session\":" + sess + "}");
		} else {
			probe(p, false, "strategy.director.create refused a campaign: " + c.last_error);
		}
	}
	{
		// A step that names no faction acts for the campaign's playerFaction, as core's runner reads it (every corpus
		// campaign's is `player`, so only this probe tells the two apart).
		std::string crown = campaign;
		for (const char *from : {"\"playerFaction\":\"player\"", "\"factions\":[\"player\","}) {
			const std::string f = from, t = f.find("factions") != std::string::npos ? "\"factions\":[\"crown\"," : "\"playerFaction\":\"crown\"";
			crown.replace(crown.find(f), f.size(), t);
		}
		auto input = insimul::parse_json(("{\"campaign\":" + crown + ",\"steps\":[{\"step\":\"start\"},{\"step\":\"stockpile\"}]}").c_str()).root;
		bool acts = false;
		try {
			Run r{c, sink, kFiles[7], slices};
			JsonValuePtr out = drive(r, "run", *input);
			const JsonValue *st = out->find("steps");
			const JsonValue *pile = st && st->size() == 2 ? st->array_items[1]->find("stockpile") : nullptr;
			const JsonValue *coin = pile ? pile->find("coin") : nullptr;
			acts = coin && coin->type == JsonType::Number && coin->number_value == 5;
		} catch (const std::exception &) {
		}
		probe(p, acts, "a strategy step with no faction does not act for the campaign's playerFaction");
	}
	{
		auto rd = c.try_call("strategy.save.read", "{\"block\":{\"turn\":-1}}");
		probe(p, rd && !rd->get_bool("ok", true) && rd->find("keys") && json_of(*rd->find("keys")) == "[\"turn\"]", "an unreadable strategy block is not the value { ok: false, keys: [turn] }");
	}
	probe(p, fails_as(c, "strategy.forWorld", "{\"world\":5}", "[invalid-input]"), "a campaign world that is not an object is not [invalid-input]");
	probe(p, fails_as(c, "strategy.director.create", "{\"campaign\":{\"resources\":[]}}", "[invalid-input]"), "a campaign missing its members is not [invalid-input]");
	probe(p, fails_as(c, "strategy.books", ("{\"campaign\":" + campaign + ",\"board\":{\"holders\":{}}}").c_str(), "[invalid-input]"), "a board with no workers is not [invalid-input]");
	probe(p, fails_as(c, "strategy.save.blockOf", "{\"block\":{\"turn\":0,\"holders\":[[\"farm1\"]],\"stock\":[],\"workers\":[]}}", "[invalid-input]"), "a holder row that is not a pair is not [invalid-input]");
	// The genre pieces: an unknown op of either file and an unknown fixture fail their case; core's
	// refusals and a piece left out are VALUES; an argument outside core's declared types is the error.
	probe(p, fails_drive(kFiles[9], "nope", "{}"), "an unknown genre-pieces op is driven");
	probe(p, fails_drive(kFiles[10], "nope", "{}"), "an unknown build-plan op is driven");
	{
		bool fails = false;
		try {
			resolve_fixtures(*insimul::parse_json("{\"world\":{\"$fixture\":\"nowhere\"}}").root, insimul::parse_json("{\"somewhere\":{}}").root.get());
		} catch (const DriveError &) {
			fails = true;
		}
		probe(p, fails, "an input naming a fixture the file does not have is driven");
	}
	{
		// The tables check can fail: a build-plan file whose settle step is not the contract's is caught
		// (one metre more than the contract's, whatever the pin states: 1 m until core 2c3afe9, 2 m since).
		std::string diff;
		try {
			JsonValuePtr k = c.call("genrePieces.contract", Obj());
			const JsonValue *step = k ? k->find("settleStepM") : nullptr;
			Obj doc;
			doc.put("placement", member(k, "placement", "genrePieces.contract"))
			    .put("settle", Obj().put("stepM", make_number(step && step->is_number() ? step->number_value + 1 : 1)).put("directions", member(k, "settleDirections", "genrePieces.contract")).v)
			    .put("ground", Obj().put("modules", member(k, "groundModules", "genrePieces.contract")).put("marginM", member(k, "groundMarginM", "genrePieces.contract")).v);
			diff = build_plan_tables(c, *doc.v);
		} catch (const std::exception &) {
		}
		probe(p, diff.find("$.settle.stepM") != std::string::npos, "a build-plan file whose settle step is not genrePieces.contract's is not caught");
	}
	{
		auto k = c.try_call("genrePieces.key", "{\"genre\":\"mystery\",\"kind\":\"lock\"}");
		probe(p, k && k->get_string("refused") == "unknown-genre", "an unknown genre's key is not the value refusal unknown-genre");
		auto f = c.try_call("genrePieces.for", "{\"genre\":\"platformer\"}");
		probe(p, f && f->get_string("refused") == "missing-definition" && f->get_string("module") == "platformer",
		      "a platformer with no course is not the value refusal missing-definition (module platformer)");
		auto pl = c.try_call("genrePieces.place", "{\"genre\":\"puzzle\",\"pieces\":[null]}");
		const JsonValue *u = pl ? pl->find("unplaced") : nullptr;
		probe(p, u && json_of(*u) == "[{\"id\":null,\"reason\":\"invalid-piece\"}]", "a null piece is not left out as the value invalid-piece");
	}
	probe(p, fails_as(c, "genrePieces.for", "{\"genre\":\"platformer\",\"course\":{\"places\":[],\"links\":[]}}", "[invalid-input]"), "a course missing its levels is not [invalid-input]");
	probe(p, fails_as(c, "genrePieces.anchors", "{\"world\":5}", "[invalid-input]"), "a build world that is not an object is not [invalid-input]");
	// Core reads a table that is absent as empty (`anchors?.[table] ?? {}`), and its own corpus states only the
	// tables a case reads (since core 2c3afe9): a missing table is answered as an empty one, a null one refused.
	{
		const std::string piece = "\"pieces\":[{\"id\":\"puzzle.lock.hatch\",\"module\":\"puzzle\",\"kind\":\"lock\",\"ref\":\"hatch\",\"at\":\"crate_1\"}]";
		auto absent = c.try_call("genrePieces.place", "{\"genre\":\"puzzle\"," + piece + ",\"anchors\":{\"places\":{}}}");
		auto empty = c.try_call("genrePieces.place", "{\"genre\":\"puzzle\"," + piece + ",\"anchors\":{\"places\":{},\"containers\":{}}}");
		auto held = c.try_call("genrePieces.place", "{\"genre\":\"puzzle\"," + piece + ",\"anchors\":{\"containers\":{\"crate_1\":{\"x\":3,\"z\":4}}}}");
		probe(p, absent && empty && held && json_of(*absent) == json_of(*empty) && json_of(*absent) != json_of(*held)
		             && json_of(*absent).find("\"table\":\"containers\"") != std::string::npos,
		      "anchors missing a table are not read as that table empty (its piece left out for want of its anchor)");
	}
	probe(p, fails_as(c, "genrePieces.place", "{\"genre\":\"puzzle\",\"pieces\":[],\"anchors\":{\"places\":null}}", "[invalid-input]"), "an anchor table given null is not [invalid-input]");
	probe(p, fails_as(c, "genrePieces.write", "{\"world\":{},\"plan\":{\"genre\":\"puzzle\",\"pieces\":[]}}", "[invalid-input]"), "a plan with no unplaced list is not [invalid-input]");
	{
		// The level's villagers (PL.core-recipe-level-villagers): an unknown genre and a villager standing off the
		// ground are the VALUES core answers, a malformed entry is reported, and only a list that is no list is the error.
		auto v = c.try_call("genrePieces.levelVillagers", "{\"genre\":\"mystery\",\"villagers\":[]}");
		probe(p, v && v->get_string("refused") == "unknown-genre", "an unknown genre's villagers are not the value refusal unknown-genre");
		auto n = c.try_call("genrePieces.levelVillagers", "{\"genre\":\"puzzle\",\"ground\":null,\"villagers\":[null,{\"id\":\"ada\",\"spot\":{\"x\":0,\"z\":0}}]}");
		const JsonValue *u = n ? n->find("unplaced") : nullptr;
		probe(p, u && json_of(*u) == "[{\"id\":null,\"reason\":\"invalid-villager\"},{\"id\":\"ada\",\"reason\":\"off-ground\"}]",
		      "a grounded level with a null ground list does not report a null villager and one with no ground as values");
		auto o = c.try_call("genrePieces.levelConfine", "{\"genre\":\"puzzle\",\"ground\":[],\"at\":{\"x\":0,\"z\":0},\"to\":{\"x\":1,\"z\":1}}");
		probe(p, o && o->get_string("refused") == "off-ground", "a villager with no ground under it is not the value refusal off-ground");
		auto i = c.try_call("genrePieces.levelConfine", "{\"genre\":\"puzzle\",\"at\":7,\"to\":null}");
		probe(p, i && i->get_string("refused") == "invalid-position", "a point that is no object is not the value refusal invalid-position");
	}
	probe(p, fails_as(c, "genrePieces.levelVillagers", "{\"genre\":\"puzzle\",\"ground\":{}}", "[invalid-input]"), "a ground that is no list is not [invalid-input] (levelVillagers)");
	probe(p, fails_as(c, "genrePieces.levelVillagers", "{\"genre\":\"puzzle\",\"villagers\":{}}", "[invalid-input]"), "villagers that are no list are not [invalid-input]");
	probe(p, fails_as(c, "genrePieces.levelConfine", "{\"genre\":\"puzzle\",\"ground\":7}", "[invalid-input]"), "a ground that is no list is not [invalid-input] (levelConfine)");
	probe(p, fails_as(c, "genrePieces.collect", "{\"genrePieces\":null}", "[invalid-input]"), "a null genrePieces list is not [invalid-input]");
}

} // namespace

int main(int argc, char **argv) {
	bool negative = false;
	std::vector<std::string> paths, slice_paths;
	for (int i = 1; i < argc; i++) {
		const std::string a = argv[i];
		if (a == "--negative") negative = true;
		else if (a == "--slice" && i + 1 < argc) slice_paths.push_back(argv[++i]);
		else paths.push_back(a);
	}
	if (paths.empty() || slice_paths.empty()) {
		std::fprintf(stderr, "usage: insimulcore_genre_systems_corpus [--negative] --slice <name.world-slice.json>... <conformance/<genre>/<file>.json>...\n");
		return 2;
	}
	const char *tag = negative ? "genre_systems_corpus --negative" : "genre_systems_corpus";
	if (!self_test()) {
		std::fprintf(stderr, "%s: the comparator or the perturbation cannot tell a wrong answer from a right one\n", tag);
		return 2;
	}
	// The committed world slices by name (`<name>.world-slice.json` → `world`), as core's runner is given them.
	Obj slices;
	for (const std::string &sp : slice_paths) {
		bool ok = false;
		const std::string text = read_file(sp, ok);
		auto parsed = insimul::parse_json(text);
		const std::string base = sp.substr(sp.find_last_of('/') + 1);
		const std::string suffix = ".world-slice.json";
		const JsonValue *w = parsed.ok && parsed.root->is_object() ? parsed.root->find("world") : nullptr;
		if (!ok || !w || !w->is_object() || base.size() <= suffix.size() || base.compare(base.size() - suffix.size(), suffix.size(), suffix) != 0) {
			std::fprintf(stderr, "%s: %s is not a <name>.world-slice.json with a world\n", tag, sp.c_str());
			return 2;
		}
		slices.put(base.substr(0, base.size() - suffix.size()), *w);
	}
	insimul_core *core = insimul_core_create();
	if (!core) {
		std::fprintf(stderr, "%s: insimul_core_create() failed\n", tag);
		return 2;
	}
	std::printf("%s: %s\n", tag, insimul_core_version());
	Caller c{core, {}, {}};
	int failed = 0;

	{
		std::set<std::string> table;
		auto m = c.try_call("core.methods", "{}");
		const JsonValue *list = m ? m->find("methods") : nullptr;
		if (list && list->is_array()) {
			for (const auto &x : list->array_items) table.insert(x->as_string());
		}
		for (const char *row : kRows) {
			if (!table.count(row)) {
				std::printf("  [FAIL] surface: the method table has no %s row\n", row);
				failed++;
			}
		}
	}

	std::map<std::string, int> probe_steps;
	Probes probes;
	refusal_probes(c, slices.v, probe_steps, probes);
	if (probes.passed != probes.total) failed++;
	std::printf("refusals: %d of %d probe(s) as core answers (an unknown op, an unknown step and a nameless step fail their case, "
	            "for the puzzle, the platformer and the strategy game; values: unknown_riddle, unknown_lock, unknown_clue, "
	            "unknown_level, locked, not_running, movement with the probed link, schema, unknown_faction, unknown_business, "
	            "cannot_claim, cannot_assign, not_assigned, an unreadable block's keys (all three), a strategy step acting for the campaign's playerFaction, "
	            "unknown-genre, missing-definition, invalid-piece, a level's off-ground, invalid-villager and invalid-position; an unknown genre-pieces and build-plan op and an unknown fixture fail their case, "
	            "a build-plan table that is not the contract's is caught; "
	            "errors: [invalid-input] for a world that is not an object (all four), a slice name that is no own key, a definition, a course, a link, a "
	            "campaign, a board, a state row, a piece course, anchors and a plan missing members, a null genrePieces list, a level's ground and villagers that are no lists; an unknown row)\n",
	            probes.passed, probes.total);

	int total_cases = 0, total_driven = 0, refused = 0, accepted = 0;
	std::set<std::string> seen_files;
	const auto t0 = std::chrono::steady_clock::now();
	for (const std::string &path : paths) {
		bool read_ok = false;
		const std::string text = read_file(path, read_ok);
		auto parsed = insimul::parse_json(text);
		if (!read_ok || !parsed.ok || !parsed.root->is_object()) {
			std::printf("  [FAIL] cannot read %s\n", path.c_str());
			failed++;
			continue;
		}
		const JsonValue &doc = *parsed.root;
		const std::string file = doc.get_string("file");
		const FileSpec *spec = nullptr;
		for (const auto &s : kFiles) {
			if (file == s.file) spec = &s;
		}
		const JsonValue *case_list = doc.find("cases");
		if (!spec || doc.get_string("schema") != schema_of(file) || !case_list || !case_list->is_array() || case_list->size() == 0) {
			std::printf("  [FAIL] %s is not a genre systems corpus this runner drives, or holds no case\n", path.c_str());
			failed++;
			continue;
		}
		seen_files.insert(file);
		{
			std::vector<std::string> ops, steps;
			if (const JsonValue *o = doc.find("ops")) {
				for (const auto &x : o->array_items) ops.push_back(x->as_string());
			}
			if (const JsonValue *s = doc.find("steps")) {
				for (const auto &x : s->array_items) steps.push_back(x->as_string());
			}
			if (ops != spec->ops || steps != spec->steps) {
				std::printf("  [FAIL] %s: its ops or steps are not the ones this runner drives (core's GENRE_SYSTEMS_CORPUS_OPS/_STEPS)\n", file.c_str());
				failed++;
			}
		}
		if (file == "genre-pieces/build-plan") {
			std::string diff;
			try {
				diff = build_plan_tables(c, doc);
			} catch (const std::exception &e) {
				diff = e.what();
			}
			if (!diff.empty()) {
				std::printf("  [FAIL] %s: its placement, settle and ground tables are not genrePieces.contract's: %s\n", file.c_str(), diff.c_str());
				failed++;
			} else {
				std::printf("%s: placement, settle and ground tables as genrePieces.contract states them\n", file.c_str());
			}
		}
		std::map<std::string, int> driven;
		std::map<std::string, int> steps_driven;
		int file_failed = 0;
		for (const auto &cp : case_list->array_items) {
			const JsonValue &cs = *cp;
			const std::string name = cs.get_string("name");
			const std::string op = cs.get_string("op");
			const JsonValue *input = cs.find("input");
			const JsonValue *expected = cs.find("expected");
			total_cases++;
			if (!input || !input->is_object() || !expected) {
				std::printf("  [FAIL] %s — needs an input object and an expected answer\n", name.c_str());
				file_failed++;
				continue;
			}
			JsonValuePtr actual;
			// A KB must not print (PL.native-kb-instantiation-error): the case runs with
			// stdout pointed at a file, and anything the library wrote fails the case.
			stdout_guard guard;
			if (stdout_guard_begin(&guard) != 0) {
				std::printf("  [FAIL] %s — cannot watch stdout while it runs\n", name.c_str());
				file_failed++;
				continue;
			}
			std::string drive_error;
			try {
				Run r{c, steps_driven, *spec, slices.v};
				// The build plan's inputs name the file's fixtures (core's resolveGenreBuildPlanFixtures).
				JsonValuePtr resolved = file == "genre-pieces/build-plan" ? resolve_fixtures(*input, doc.find("fixtures")) : nullptr;
				actual = drive(r, op, resolved ? *resolved : *input);
			} catch (const std::exception &e) {
				drive_error = e.what();
				if (drive_error.empty()) drive_error = "(no message)";
			}
			size_t stray_len = 0;
			char *stray = stdout_guard_end(&guard, &stray_len);
			const std::string stray_text = stray ? stray : "(could not read them back)";
			const bool printed = !stray || stray_len > 0;
			std::free(stray);
			if (printed) {
				std::printf("  [FAIL] %s — the library wrote %zu byte(s) to stdout while it ran (a KB must not print): %s\n", name.c_str(),
				            stray_len, stray_text.c_str());
				file_failed++;
				continue;
			}
			if (!drive_error.empty()) {
				std::printf("  [FAIL] %s — not driven: %s\n", name.c_str(), drive_error.c_str());
				file_failed++;
				continue;
			}
			if (negative) {
				JsonValuePtr bad = deep_copy(*expected);
				sabotage_last(*bad);
				if (compare(*bad, *actual, "$").empty()) {
					std::printf("  [FAIL] %s — a perturbed expectation was accepted\n", name.c_str());
					file_failed++;
					accepted++;
					continue;
				}
				refused++;
			} else {
				const std::string diff = compare(*expected, *actual, "$");
				if (!diff.empty()) {
					std::printf("  [FAIL] %s — %s\n", name.c_str(), diff.c_str());
					file_failed++;
					continue;
				}
			}
			driven[op]++;
			total_driven++;
		}
		std::string by_op, by_step;
		int undriven = 0;
		for (const auto &op : spec->ops) {
			const int n = driven.count(op) ? driven[op] : 0;
			by_op += (by_op.empty() ? "" : ", ") + op + " " + std::to_string(n);
			if (n == 0) {
				std::printf("  [FAIL] %s op %s: no case of it was driven through the rows\n", file.c_str(), op.c_str());
				file_failed++;
				undriven++;
			}
		}
		// Every step the run file declares is driven by one of its cases (the save file's
		// restore runs drive a subset; the run file is where each step is held).
		if (file == "puzzle/run" || file == "platformer/run" || file == "strategy/run") {
			for (const auto &s : spec->steps) {
				const int n = steps_driven.count(s) ? steps_driven[s] : 0;
				by_step += (by_step.empty() ? "" : ", ") + s + " " + std::to_string(n);
				if (n == 0) {
					std::printf("  [FAIL] %s step %s: no case drove it\n", file.c_str(), s.c_str());
					file_failed++;
				}
			}
		}
		failed += file_failed;
		std::printf("%s: %d case(s), driven %s. %d undriven%s%s\n", file.c_str(), static_cast<int>(case_list->size()), by_op.c_str(), undriven,
		            by_step.empty() ? "" : "; steps ", by_step.c_str());
	}
	for (const auto &s : kFiles) {
		if (!seen_files.count(s.file)) {
			std::printf("  [FAIL] %s: not given, so its cases ran nowhere\n", s.file);
			failed++;
		}
	}
	{
		auto l = c.try_call("session.list", "{}");
		const JsonValue *open = l ? l->find("sessions") : nullptr;
		if (!open || !open->is_array() || open->size() != 0) {
			std::printf("  [FAIL] sessions left open: %s\n", open ? json_of(*open).c_str() : "(session.list failed)");
			failed++;
		}
	}
	std::string rows_unused;
	int rows_called = 0;
	for (const char *row : kRows) {
		if (c.calls.count(row)) rows_called++;
		else rows_unused += (rows_unused.empty() ? "" : ", ") + std::string(row);
	}
	insimul_core_destroy(core);
	if (!rows_unused.empty()) {
		std::printf("  [FAIL] rows this runner names that no case called: %s\n", rows_unused.c_str());
		failed++;
	}
	const double ms = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count();
	std::printf("rows: %d of %d called by the corpora's cases\n", rows_called, static_cast<int>(sizeof kRows / sizeof kRows[0]));
	if (negative) {
		std::printf("%s: %d of %d perturbed case(s) refused, %d accepted, %d failure(s), %.0f ms\n", tag, refused, total_cases, accepted, failed, ms);
	} else {
		std::printf("%s: %d of %d case(s) driven through the rows, %d failed, %.0f ms\n", tag, total_driven, total_cases, failed, ms);
	}
	if (failed || total_driven == 0 || total_driven != total_cases) {
		std::printf("%s: FAIL\n", tag);
		return 1;
	}
	std::printf("%s: PASS\n", tag);
	return 0;
}
