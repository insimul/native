#!/usr/bin/env node
// chat-cefr-cases.mjs — transcribe a chat-cefr corpus into bridge cases (PL.native-chat-cefr-rows, slice 1).
//
// The corpus (corebridge/tests/chat-cefr/chat-cefr-corpus.json) is replayable DATA in the families the
// World IR's `chatCefr` section is conformance-tested in: `worlds` (each a section), `levelCases`,
// `npcModeCases`, `lookupCases`, `lineCases`, `lineLanguageRule`, `messageKindCases` and
// `messageHintCases`. An engine runner replays it from the data alone (corebridge/ENGINE_BINDINGS.md
// "chatCefr"). This tool maps every case to the `chatCefr.*` row calls that answer it, so the two case
// harnesses (tests/corebridge_cases.c on QuickJS, tests/corebridge_cases.mjs on V8) and their parity
// diff run the whole corpus through the rows. A section is never copied into a step: each step names it
// with `{ "$file": <the corpus>, "$path": "worlds.<n>.chatCefr" }`.
//
// The GENERATED corpus (corebridge/tests/chat-cefr/chat-cefr-generated.json, written by gen-chat-cefr-lines.mjs) holds
// drawn lineCases and lookupCases over the hand corpus's worlds; it is transcribed the same way into
// tests/cases/chat-cefr-generated.json, its steps naming the hand corpus's sections, a case per run of drawn lines.
//
//   node corebridge/tools/chat-cefr-cases.mjs --write
//       Write corebridge/tests/cases/chat-cefr-corpus.json and chat-cefr-generated.json from the committed corpora.
//   node corebridge/tools/chat-cefr-cases.mjs --check                 (ctest chat_cefr_cases)
//       Fail unless each committed transcription is exactly the mapping of its committed corpus, the hand corpus
//       holds only the families this slice maps (a new family cannot be skipped by accident), and the generated
//       corpus's inputs are exactly what its generator draws from the hand corpus with its seed and counts.
//   node corebridge/tools/chat-cefr-cases.mjs --check-negative        (ctest chat_cefr_cases_negative)
//       Perturb the corpus in each family and require --check's comparison to name every perturbation.
//   node corebridge/tools/chat-cefr-cases.mjs --emit <dir> --corpus <file>
//       Transcribe ANOTHER corpus of the same families (the export's own, read from a local checkout) into
//       <dir>/chat-cefr-corpus-cases.json with the corpus copied beside it, for a LOCAL run of the two
//       harnesses over <dir>. Families this slice does not map are listed and skipped (slice 2's). Nothing
//       it writes belongs in this repository.
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DESCRIPTION as GEN_DESCRIPTION, COUNT, LOOKUPS, SEED, drawLines, text as genText } from './gen-chat-cefr-lines.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const CORPUS = resolve(HERE, '../tests/chat-cefr/chat-cefr-corpus.json');
const CASES = resolve(HERE, '../tests/cases/chat-cefr-corpus.json');
const CORPUS_REF = '../chat-cefr/chat-cefr-corpus.json';
const GENERATED = resolve(HERE, '../tests/chat-cefr/chat-cefr-generated.json');
const GEN_CASES = resolve(HERE, '../tests/cases/chat-cefr-generated.json');
/** The generated corpus's own keys, and each case's: anything else is refused, so nothing rides along unchecked. */
const GEN_KEYS = ['area', 'description', 'generator', 'sources', 'lineCases', 'lookupCases'];
const GEN_LINE_KEYS = ['world', 'why', 'level', 'line', 'state', 'mastered', 'hints', 'nextState'];
const GEN_LOOKUP_KEYS = ['world', 'word', 'translation', 'hint'];
/** Drawn cases per bridge case (each case is one fresh runtime in either harness; the rows are stateless). */
const GEN_CHUNK = 25;

/** The families slice 1 maps, and the corpus's own keys that are not cases. */
const FAMILIES = ['levelCases', 'npcModeCases', 'lookupCases', 'lineCases', 'lineLanguageRule', 'messageKindCases', 'messageHintCases'];
const META = ['area', 'description', 'sources', 'worlds'];

function fail(msg) {
	console.error(`chat-cefr-cases: ${msg}`);
	process.exit(1);
}

/** The bridge case file for `corpus`, whose steps name its sections through `ref`. */
export function transcribe(corpus, ref) {
	const worlds = corpus.worlds;
	if (!Array.isArray(worlds) || worlds.length === 0) throw new Error('the corpus has no worlds');
	const at = new Map(worlds.map((w, i) => [w.name, i]));
	const section = (name) => {
		if (!at.has(name)) throw new Error(`a case names the world ${JSON.stringify(name)}, which the corpus does not hold`);
		return { $file: ref, $path: `worlds.${at.get(name)}.chatCefr` };
	};
	const first = worlds[0].name;
	const cases = [];
	const add = (name, steps) => cases.push({ name, steps });

	(corpus.levelCases ?? []).forEach((c, i) => add(`levelCases[${i}] ${c.level}: the row, in every world`,
		worlds.map((w) => ({ call: 'chatCefr.levelRow', args: { section: section(w.name), level: c.level }, expect: { row: c.row } }))));
	(corpus.npcModeCases ?? []).forEach((c, i) => add(`npcModeCases[${i}] ${c.level} ${JSON.stringify(c.npcId)}`, [
		{ call: 'chatCefr.npcMode', args: { section: section(first), level: c.level, npcId: c.npcId }, expect: { hash: c.hash, bucket: c.bucket, mode: c.mode } },
	]));
	(corpus.lookupCases ?? []).forEach((c, i) => add(`lookupCases[${i}] ${c.world} ${JSON.stringify(c.word)}`, [
		{ call: 'chatCefr.translateWord', args: { section: section(c.world), word: c.word }, expect: { translation: c.translation } },
		{ call: 'chatCefr.vocabHintFor', args: { section: section(c.world), word: c.word }, expect: { hint: c.hint } },
	]));
	(corpus.lineCases ?? []).forEach((c, i) => add(`lineCases[${i}] ${c.world} ${c.level}: ${c.why}`, [
		{ call: 'chatCefr.vocabHintsForLine', args: { section: section(c.world), line: c.line, level: c.level, state: c.state, mastered: c.mastered }, expect: { hints: c.hints, state: c.nextState } },
	]));
	if (corpus.lineLanguageRule !== undefined) add('lineLanguageRule: the line rule\'s constants', [
		{ call: 'chatCefr.lineRule', args: {}, expect: corpus.lineLanguageRule },
	]);
	(corpus.messageKindCases ?? []).forEach((c, i) => add(`messageKindCases[${i}]: ${c.why}`, [
		{ call: 'chatCefr.messageKind', args: { section: section(first), message: c.message },
			expect: { row: c.kind === null ? null : { $subset: { kind: c.kind, role: c.message.role, color: { $subset: { css: c.color } } } } } },
		{ call: 'chatCefr.messageGetsHints', args: { section: section(first), message: c.message }, expect: { hints: c.hints } },
	]));
	(corpus.messageHintCases ?? []).forEach((c, i) => add(`messageHintCases[${i}] ${c.world} ${c.level}: ${c.why}`, [
		{ call: 'chatCefr.messageHints', args: { section: section(c.world), message: c.message, level: c.level, state: c.state, mastered: c.mastered }, expect: { hints: c.hints, state: c.nextState } },
	]));
	return {
		area: 'chat-cefr-corpus',
		description: 'GENERATED by corebridge/tools/chat-cefr-cases.mjs --write from corebridge/tests/chat-cefr/chat-cefr-corpus.json; never edit it by hand (ctest chat_cefr_cases holds it to the corpus). Every case of the corpus\'s slice-1 families, one row call per expectation (lookupCases and messageKindCases two), the sections named by $file.',
		cases,
	};
}

/** The bridge case file for the generated corpus `gen`, whose cases name the hand corpus `corpus`'s worlds through `ref`. */
export function transcribeGenerated(gen, corpus, ref) {
	const at = new Map(corpus.worlds.map((w, i) => [w.name, i]));
	const section = (name) => {
		if (!at.has(name)) throw new Error(`a generated case names the world ${JSON.stringify(name)}, which the corpus does not hold`);
		return { $file: ref, $path: `worlds.${at.get(name)}.chatCefr` };
	};
	const cases = [];
	const seed = gen.generator?.seed;
	const lines = gen.lineCases ?? [];
	for (let a = 0; a < lines.length; a += GEN_CHUNK) {
		const run = lines.slice(a, a + GEN_CHUNK);
		cases.push({ name: `generated lineCases[${a}..${a + run.length - 1}] (seed ${seed})`, steps: run.map((c) => (
			{ call: 'chatCefr.vocabHintsForLine', args: { section: section(c.world), line: c.line, level: c.level, state: c.state, mastered: c.mastered }, expect: { hints: c.hints, state: c.nextState } })) });
	}
	const lookups = gen.lookupCases ?? [];
	for (let a = 0; a < lookups.length; a += GEN_CHUNK) {
		const run = lookups.slice(a, a + GEN_CHUNK);
		cases.push({ name: `generated lookupCases[${a}..${a + run.length - 1}] (seed ${seed})`, steps: run.flatMap((c) => [
			{ call: 'chatCefr.translateWord', args: { section: section(c.world), word: c.word }, expect: { translation: c.translation } },
			{ call: 'chatCefr.vocabHintFor', args: { section: section(c.world), word: c.word }, expect: { hint: c.hint } },
		]) });
	}
	return {
		area: 'chat-cefr-generated',
		description: 'GENERATED by corebridge/tools/chat-cefr-cases.mjs --write from corebridge/tests/chat-cefr/chat-cefr-generated.json (itself drawn by corebridge/tools/gen-chat-cefr-lines.mjs and answered by the export\'s rule); never edit it by hand (ctest chat_cefr_cases holds it to that corpus). Every drawn lineCase is one chatCefr.vocabHintsForLine step and every drawn lookupCase a chatCefr.translateWord and a chatCefr.vocabHintFor step, ' + GEN_CHUNK + ' drawn cases to a bridge case, the sections named from ../chat-cefr/chat-cefr-corpus.json.',
		cases,
	};
}

/** What --check finds wrong with the generated corpus `gen` (its committed text `genTextIn`) and its transcription. */
function genProblems(corpus, gen, genTextIn, committedCases) {
	const out = [];
	const keys = Object.keys(gen);
	if (keys.join() !== GEN_KEYS.join()) out.push(`the generated corpus's keys are ${keys.join(', ')}, not ${GEN_KEYS.join(', ')}`);
	if (gen.description !== GEN_DESCRIPTION) out.push('the generated corpus\'s description is not the generator\'s');
	const g = gen.generator ?? {};
	if (g.seed !== SEED || g.lineCount !== COUNT || g.lookupCount !== LOOKUPS)
		out.push(`the generated corpus states seed ${g.seed}, ${g.lineCount} lines and ${g.lookupCount} lookups; the generator draws seed ${SEED}, ${COUNT} and ${LOOKUPS}`);
	const lines = gen.lineCases ?? [], lookups = gen.lookupCases ?? [];
	if (lines.length !== g.lineCount || lookups.length !== g.lookupCount) out.push(`the generated corpus holds ${lines.length} lineCases and ${lookups.length} lookupCases, not the ${g.lineCount} and ${g.lookupCount} it states`);
	lines.forEach((c, i) => { if (Object.keys(c).join() !== GEN_LINE_KEYS.join()) out.push(`generated lineCases[${i}] has keys ${Object.keys(c).join(', ')}`); });
	lookups.forEach((c, i) => { if (Object.keys(c).join() !== GEN_LOOKUP_KEYS.join()) out.push(`generated lookupCases[${i}] has keys ${Object.keys(c).join(', ')}`); });
	// the inputs are the draw: the generator and the seed cannot change without the data changing with them
	const d = drawLines(corpus, g.seed, g.lineCount, g.lookupCount);
	const drift = [];
	const input = (c) => JSON.stringify([c.world, c.why, c.level, c.line, c.state, c.mastered]);
	lines.forEach((c, i) => { if (!d.lines[i] || input(c) !== input(d.lines[i])) drift.push(`lineCases[${i}]`); });
	lookups.forEach((c, i) => { if (!d.lookups[i] || JSON.stringify([c.world, c.word]) !== JSON.stringify([d.lookups[i].world, d.lookups[i].word])) drift.push(`lookupCases[${i}]`); });
	if (drift.length) out.push(`${drift.length} generated input(s) are not what seed ${g.seed} draws (first: ${drift.slice(0, 3).join(', ')}); re-run gen-chat-cefr-lines.mjs --write`);
	if (genTextIn !== genText(gen)) out.push('the generated corpus is not in the generator\'s own text form (re-run gen-chat-cefr-lines.mjs --write)');
	let want;
	try {
		want = genText(transcribeGenerated(gen, corpus, CORPUS_REF));
	} catch (err) {
		out.push(String(err.message));
		return out;
	}
	if (want !== committedCases) out.push('the committed generated transcription is not the mapping of the generated corpus (re-run --write)');
	return out;
}

/** The families `corpus` holds that this slice does not map. */
function unmapped(corpus) {
	return Object.keys(corpus).filter((k) => !FAMILIES.includes(k) && !META.includes(k));
}

const text = (v) => JSON.stringify(v, null, 1) + '\n';

/** What --check finds wrong with `corpus` against the transcription `committed` (empty: none). */
function problems(corpus, committed) {
	const out = [];
	const extra = unmapped(corpus);
	if (extra.length) out.push(`the corpus holds families this slice does not map: ${extra.join(', ')}`);
	for (const f of FAMILIES) if (corpus[f] === undefined) out.push(`the corpus has no ${f}`);
	let want;
	try {
		want = text(transcribe(corpus, CORPUS_REF));
	} catch (err) {
		out.push(String(err.message));
		return out;
	}
	if (want !== committed) out.push('the committed transcription is not the mapping of the corpus (re-run --write)');
	return out;
}

const args = process.argv.slice(2);
const mode = args[0];
if (mode === '--write') {
	const corpus = JSON.parse(readFileSync(CORPUS, 'utf8'));
	const extra = unmapped(corpus);
	if (extra.length) fail(`the corpus holds families this slice does not map: ${extra.join(', ')}`);
	const out = transcribe(corpus, CORPUS_REF);
	writeFileSync(CASES, text(out));
	const gen = JSON.parse(readFileSync(GENERATED, 'utf8'));
	const gout = transcribeGenerated(gen, corpus, CORPUS_REF);
	writeFileSync(GEN_CASES, genText(gout));
	const steps = (o) => o.cases.reduce((n, c) => n + c.steps.length, 0);
	console.log(`chat-cefr-cases: wrote ${out.cases.length} case(s), ${steps(out)} step(s); generated: ${gout.cases.length} case(s), ${steps(gout)} step(s)`);
} else if (mode === '--check') {
	const corpus = JSON.parse(readFileSync(CORPUS, 'utf8'));
	const genIn = readFileSync(GENERATED, 'utf8');
	const gen = JSON.parse(genIn);
	const found = [...problems(corpus, readFileSync(CASES, 'utf8')), ...genProblems(corpus, gen, genIn, readFileSync(GEN_CASES, 'utf8'))];
	if (found.length) fail(`DRIFT\n  ${found.join('\n  ')}`);
	const counts = FAMILIES.map((f) => `${f} ${Array.isArray(corpus[f]) ? corpus[f].length : 1}`).join(', ');
	console.log(`chat-cefr-cases: ${corpus.worlds.length} world(s), ${counts}; generated lineCases ${gen.lineCases.length} and lookupCases ${gen.lookupCases.length}, drawn again from seed ${gen.generator.seed}; and each transcription is its corpus's mapping: PASS`);
} else if (mode === '--check-negative') {
	const corpus = JSON.parse(readFileSync(CORPUS, 'utf8'));
	const committed = readFileSync(CASES, 'utf8');
	const genIn = readFileSync(GENERATED, 'utf8');
	const gen = JSON.parse(genIn);
	const genCommitted = readFileSync(GEN_CASES, 'utf8');
	if (problems(corpus, committed).length || genProblems(corpus, gen, genIn, genCommitted).length) fail('the unperturbed corpora do not pass --check; run it first');
	const clone = () => JSON.parse(JSON.stringify(corpus));
	const cloneGen = () => JSON.parse(genIn);
	const perturbations = [
		['a level row', (c) => { c.levelCases[0].row.hints.newWordHintFrequency += 1; }],
		['an NPC mode', (c) => { c.npcModeCases[0].mode = c.npcModeCases[0].mode === 'natural' ? 'bilingual' : 'natural'; }],
		['an NPC bucket', (c) => { c.npcModeCases[0].bucket += 1; }],
		['a translation', (c) => { c.lookupCases[0].translation = null; }],
		['a hint card', (c) => { c.lookupCases[0].hint = null; }],
		['a line\'s hints', (c) => { c.lineCases[0].hints.pop(); }],
		['a line\'s next state', (c) => { c.lineCases[0].nextState.newWordIndex += 1; }],
		['a line\'s mastered words', (c) => { c.lineCases[0].mastered.push('x'); }],
		['the line rule', (c) => { c.lineLanguageRule.englishEvidenceMinLength += 1; }],
		['a message kind', (c) => { c.messageKindCases[0].kind = 'system'; }],
		['a message colour', (c) => { c.messageKindCases[0].color = '#000000'; }],
		['a message\'s hints', (c) => { c.messageKindCases[0].hints = !c.messageKindCases[0].hints; }],
		['a message line\'s next state', (c) => { c.messageHintCases[0].nextState.seen.push('x'); }],
		['a dropped world a case names', (c) => { c.worlds.pop(); }],
		['a dropped case', (c) => { c.lineCases.pop(); }],
		['an unmapped family', (c) => { c.grammarBlockCases = []; }],
		['a generated line\'s hints', null, (g) => { g.lineCases.find((x) => x.hints.length).hints.pop(); }],
		['a generated line\'s next state', null, (g) => { g.lineCases[0].nextState.newWordIndex += 1; }],
		// re-transcribed with it, so only the draw itself can name it
		['a generated line the seed does not draw', null, (g) => { g.lineCases[0].line += ' red'; }, true],
		['a generated lookup the seed does not draw', null, (g) => { g.lookupCases[0].word += 'x'; }, true],
		['a generated lookup\'s translation', null, (g) => { const x = g.lookupCases.find((y) => y.translation); x.translation = null; }],
		['a dropped generated case', null, (g) => { g.lineCases.pop(); }],
		['another seed', null, (g) => { g.generator.seed += 1; }],
		['a generated world the corpus does not hold', null, (g) => { g.lineCases[0].world = 'no-such-world'; }],
	];
	let named = 0;
	for (const [what, perturb, perturbGen, coherent] of perturbations) {
		const c = clone();
		const g = cloneGen();
		if (perturb) perturb(c);
		if (perturbGen) perturbGen(g);
		// the generated corpus is perturbed as data and handed over in its text form, as a re-written file would be
		const cases = coherent ? genText(transcribeGenerated(g, c, CORPUS_REF)) : genCommitted;
		if (problems(c, committed).length || genProblems(c, g, genText(g), cases).length) named += 1;
		else console.log(`  NOT NAMED: ${what}`);
	}
	console.log(`chat-cefr-cases --check-negative: ${named} of ${perturbations.length} perturbed corpora named`);
	if (named !== perturbations.length) process.exit(1);
} else if (mode === '--emit') {
	const dir = args[1];
	const i = args.indexOf('--corpus');
	if (!dir || i < 0 || !args[i + 1]) fail('usage: --emit <dir> --corpus <file>');
	const corpus = JSON.parse(readFileSync(args[i + 1], 'utf8'));
	mkdirSync(dir, { recursive: true });
	copyFileSync(args[i + 1], join(dir, 'chat-cefr-corpus.json'));
	const out = transcribe(corpus, 'chat-cefr-corpus.json');
	writeFileSync(join(dir, 'chat-cefr-corpus-cases.json'), text(out));
	const skipped = unmapped(corpus).map((k) => `${k} ${Array.isArray(corpus[k]) ? corpus[k].length : 1}`);
	console.log(`chat-cefr-cases --emit: ${out.cases.length} case(s), ${out.cases.reduce((n, c) => n + c.steps.length, 0)} step(s) into ${dir}; not mapped (slice 2): ${skipped.join(', ') || 'none'}`);
} else {
	fail('usage: --write | --check | --check-negative | --emit <dir> --corpus <file>');
}
