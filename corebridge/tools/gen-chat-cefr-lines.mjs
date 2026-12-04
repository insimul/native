#!/usr/bin/env node
// gen-chat-cefr-lines.mjs - the GENERATED differential line corpus for chatCefr.vocabHintsForLine
// (PL.native-chat-cefr-rows, slice 1).
//
// The hand-written lineCases of corebridge/tests/chat-cefr/chat-cefr-corpus.json each pin one part of the line
// rule. This tool adds lines no one wrote by hand: a seeded, reproducible draw over two alphabets, every line
// answered by the export's own rule, so the corpus covers the rule's parts without a witness having to be thought
// of first.
//
//   1. The LEXICON alphabet: the entries (whole, and a phrase's pieces), their glosses (each translation and
//      alternative, whole and word by word), the homographs (`alsoEnglish`) and the `evidenceWords` of the hand
//      corpus's own worlds. Nothing is added to any lexicon: the lines are read against those sections unchanged.
//   2. The UNICODE-CLASS alphabet: ECMAScript `\s` members (U+0009-U+000D, U+0020, U+00A0, U+1680, U+2000-U+200A,
//      U+2028, U+2029, U+202F, U+205F, U+3000, U+FEFF) and non-members (U+0085, U+180E, U+200B-U+200D, U+2060);
//      `\p{N}` beyond ASCII (Nd, Nl and No, one astral); `\p{M}` (Mn, Mc, Me); apostrophe and quote variants;
//      keyless separator tokens; clause ends with and without closers; letters outside ASCII; ASCII letter runs.
//
// The INPUTS (world, level, line, state, mastered) are a pure function of the hand corpus's worlds, the seed and
// the count (`drawLines`, below). chat-cefr-cases.mjs --check (ctest chat_cefr_cases) holds the committed inputs to
// it, so neither the generator nor the seed can change without the data changing with it. The ANSWERS are the
// export's: --write imports the export's chat-cefr module and calls its vocabHintsForLine, never this library.
//
//   <a TypeScript loader> corebridge/tools/gen-chat-cefr-lines.mjs --reference <the export's chat-cefr.ts> --write
//       Draw SEED/COUNT lines, answer each with the reference's vocabHintsForLine and write
//       corebridge/tests/chat-cefr/chat-cefr-generated.json (then run chat-cefr-cases.mjs --write).
//   <a TypeScript loader> corebridge/tools/gen-chat-cefr-lines.mjs --reference <chat-cefr.ts> --check
//       Fail unless every committed answer is the reference's (the same draw, answered again).
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
export const CORPUS = resolve(HERE, '../tests/chat-cefr/chat-cefr-corpus.json');
export const GENERATED = resolve(HERE, '../tests/chat-cefr/chat-cefr-generated.json');

/** The draw this repository commits. Changing either changes every input, which --check then requires. */
export const SEED = 20261203;
export const COUNT = 2500;
export const LOOKUPS = 300;
/** The export commit whose rule answered the committed draw (stated in the file; --write records the one given). */
export const REFERENCE = { commit: 'c807d4e', path: 'pipelines/game-export/chat-cefr.ts', fn: 'vocabHintsForLine' };

// ── the Unicode-class alphabet ───────────────────────────────────────────────────────────────────────────────
/** ECMAScript `\s`: WhiteSpace and LineTerminator (ES2024 §12.2, §12.3), U+FEFF among them. */
export const WS_MEMBERS = ['\t', '\n', '\v', '\f', '\r', ' ', '\u00a0', '\u1680', '\u2000', '\u2001', '\u2002', '\u2003',
	'\u2004', '\u2005', '\u2006', '\u2007', '\u2008', '\u2009', '\u200a', '\u2028', '\u2029', '\u202f', '\u205f', '\u3000', '\ufeff'];
/** Not `\s`, though other hosts treat some as space: NEXT LINE (Unicode White_Space; .NET, Unreal), MONGOLIAN VOWEL
 * SEPARATOR (White_Space before Unicode 6.3), ZERO WIDTH SPACE, ZWNJ, ZWJ, WORD JOINER. Inside a token, they glue. */
export const WS_NON_MEMBERS = ['\u0085', '\u180e', '\u200b', '\u200c', '\u200d', '\u2060'];
/** `\p{N}` beyond ASCII: superscripts (No), a fraction (No), a roman numeral (Nl), Arabic-Indic and Devanagari digits
 * (Nd), a circled digit (No), a mathematical digit (Nd, astral); and two ASCII digits. */
export const NUMBERS = ['\u00b2', '\u00b3', '\u00b9', '\u00bd', '\u216b', '\u0663', '\u0967', '\u2460', '\u{1d7d9}', '7', '0'];
/** `\p{M}`: acute and diaeresis (Mn), Devanagari visarga and sign aa (Mc), an enclosing circle and the Cyrillic
 * millions sign (Me). */
export const MARKS = ['\u0301', '\u0308', '\u0903', '\u093e', '\u20dd', '\u0489'];
/** What may stand for `'` inside a word: the two the key folds (U+2018, U+2019) and four it does not. */
export const APOSTROPHES = ["'", '\u2019', '\u2018', '\u02bc', '\u2032', '`'];
/** Tokens whose key is empty: dashes, stars, ellipses, brackets, quotes, other punctuation. */
export const SEPARATORS = ['\u2014', '\u2013', '-', '--', '*', '\u2026', '...', '!!', '\u00b7', '/', '&', '#', '%', '+', '=', '~', '|',
	'"', '\u201c', '\u201d', '\u00ab', '\u00bb', '(', ')', '[', ']', '\u00bf', '\u00a1', '.', '!', '?', ';', ':', '\u2014,', '\u2026!', "'", '\u2019'];
/** Clause ends (`.`, `!`, `?`, `;`, `:`, U+2026), some with closers after them, and punctuation that ends no clause. */
export const CLAUSE_ENDS = ['.', '!', '?', ';', ':', '\u2026', '."', '.\u201d', '!)', '?\u00bb', '.]', ".'", '?!', '...', '.)\u201d', '!\u00bb)', '?"]', '\u2026\u201d', ';)', ':\u00bb'];
export const NON_ENDS = [',', ',"', '\u2014', ')', ']', '\u00bb', '\u201d', '"', "'", '\u2019', '-', '\u00b7', '(', '[', '.\u2019', '?\u2019', ',)', '\u201c', '\u00ab'];
/** What may open a token: the two that waive a gloss's separator (`(`, `[`) and others that do not. */
export const OPENERS = ['(', '[', '\u00ab', '\u201c', '"', "'", '\u2018', '\u00bf', '\u00a1', '\u2014', '*'];
/** Letters outside ASCII (Latin, Greek, Cyrillic, kana, Han, Gothic astral) and ASCII letters, for words no lexicon holds. */
export const OTHER_LETTERS = ['\u00e9', '\u00df', '\u014b', '\u03bb', '\u0436', '\u3042', '\u4e2d', '\u{10330}', '\u0131', '\u00f8'];
export const ASCII_LETTERS = 'abcdefghijklmnopqrstuvwxyz';

// ── the draw ─────────────────────────────────────────────────────────────────────────────────────────────────
/** mulberry32: a 32-bit seeded generator, the same sequence on every host. */
function rng(seed) {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

const LEVELS = [['A1', 40], ['A2', 20], ['B1', 10], ['B2', 10], ['C1', 10], ['C2', 10]];
const WORLD_WEIGHTS = { 'spanish-real': 40, 'french-real': 20, 'constructed-tongue': 20, 'cyrillic-real': 6, 'vietnamese-real': 6,
	'earlier-shape': 5, 'no-language-system': 3, 'target-is-base-language': 2, 'no-language-record': 3 };
/** Whether a gloss has any letter or number at all (`\u2026` has none): used only to weight the draw. */
const normalizeLike = (g) => (/[\p{L}\p{N}]/u.test(g) ? g : '');
const cu = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * The generated inputs: `count` lines, each `{world, why, level, line, state, mastered}`, drawn from `corpus`'s
 * worlds with `seed`. Pure: the same corpus, seed and count give the same lines on every host.
 */
export function drawLines(corpus, seed = SEED, count = COUNT, lookupCount = LOOKUPS) {
	const r = rng(seed);
	const chance = (p) => r() < p;
	const int = (lo, hi) => lo + Math.floor(r() * (hi - lo + 1));
	const pick = (xs) => xs[Math.floor(r() * xs.length)];
	const weighted = (pairs) => {
		const total = pairs.reduce((n, [, w]) => n + w, 0);
		let x = r() * total;
		for (const [v, w] of pairs) if ((x -= w) < 0) return v;
		return pairs[pairs.length - 1][0];
	};
	const worlds = corpus.worlds.filter((w) => WORLD_WEIGHTS[w.name] !== undefined);
	const wpairs = worlds.map((w) => [w, WORLD_WEIGHTS[w.name]]);

	const caseOf = (t) => weighted([[t, 6], [t.toUpperCase(), 1], [t.charAt(0).toUpperCase() + t.slice(1), 2]]);
	const wordOf = () => Array.from({ length: int(1, 5) }, () => pick(ASCII_LETTERS)).join('');
	const foreignOf = () => Array.from({ length: int(1, 3) }, () => (chance(0.6) ? pick(OTHER_LETTERS) : pick(ASCII_LETTERS))).join('');
	/** A word as a line may write it: case, apostrophes, decomposition, an attached number, mark or `_`, a glued
	 * non-member of `\s`, an opener, a clause end or other closing punctuation. */
	const dress = (t, p = 0.3) => {
		let s = t;
		if (s.includes("'") && chance(0.8)) s = s.replace(/'/g, () => pick(APOSTROPHES));
		if (!chance(p)) return s;
		s = caseOf(s);
		if (chance(0.1)) s = s.normalize('NFD');
		if (chance(0.15)) {
			const x = weighted([[NUMBERS, 5], [MARKS, 4], [['_'], 1]]);
			s = chance(0.7) ? s + pick(x) : pick(x) + s;
		}
		if (chance(0.08) && s.length > 1) {
			const cut = int(1, s.length - 1);
			s = s.slice(0, cut) + (chance(0.5) ? pick(WS_NON_MEMBERS) : pick(['.', '?', '!', '\u2026', '(', '[', "'", '\u2019', '-'])) + s.slice(cut);
		}
		if (chance(0.25)) s = pick(OPENERS) + s;
		if (chance(0.4)) s += chance(0.6) ? pick(CLAUSE_ENDS) : pick(NON_ENDS);
		return s;
	};

	const BOUNDARIES = [...CLAUSE_ENDS, ...NON_ENDS];
	let boundary = 0;
	const lines = [];
	for (let n = 0; n < count; n++) {
		const world = weighted(wpairs);
		const lex = world.chatCefr.lexicon;
		const entries = lex.entries;
		const homs = entries.filter((e) => e.alsoEnglish === true);
		const plain = entries.filter((e) => e.alsoEnglish !== true);
		const glossesOf = (e) => [e.translation, ...(e.alternatives ?? [])].map(String);
		const glossWords = [...new Set(entries.flatMap((e) => glossesOf(e).flatMap((g) => g.split(/\s+/))).filter((w) => w !== ''))];
		const evidence = lex.evidenceWords ?? [];
		const used = [];
		const wpick = (xs, w) => weighted(xs.map((x) => [x, w(x)]));
		const pickHom = () => wpick(homs, (e) => (glossesOf(e).length > 1 || glossesOf(e).some((g) => g.trim().split(/\s+/).length > 1 || normalizeLike(g) === '') ? 3 : 1));
		const pickPlain = () => wpick(plain, (e) => (e.word.includes(' ') || e.word.includes("'") || e.word !== e.key ? 3 : 1));

		/** What follows an entry's token: a gloss in one of the shapes a line writes one, or one that almost is one
		 * (another entry's gloss, part of it, a word before it, two articles, only an article, a longer last word,
		 * keyless tokens between its words). */
		const glossAfter = (e) => {
			const src = chance(0.75) || entries.length < 2 ? e : pick(entries);
			let words = pick(glossesOf(src)).split(/\s+/).filter((w) => w !== '');
			const twist = weighted([['as is', 10], ['part', 1.5], ['word before', 1.5], ['longer', 1], ['article only', 3], ['empty', 1]]);
			if (twist === 'part' && words.length > 1) words = words.slice(0, int(1, words.length - 1));
			if (twist === 'word before') words = [chance(0.5) ? pick(glossWords) : wordOf(), ...words];
			if (twist === 'longer') words[words.length - 1] += pick(['ing', 's', 'x', 'er']);
			if (twist === 'article only') words = [];
			if (twist === 'empty') words = [];
			if (twist !== 'empty' && (twist === 'article only' || chance(0.3))) {
				words = [caseOf(pick(['the', 'a', 'an'])), ...words];
				if (chance(0.2)) words = [caseOf(pick(['the', 'a', 'an'])), ...words];
			}
			words = words.map((w) => caseOf(w));
			for (let i = words.length - 1; i > 0; i--) {
				if (chance(0.2)) words[i - 1] += pick([',', ';', '.', '\u2014', ':', '\u2026']);
				else if (chance(0.1)) words.splice(i, 0, pick(SEPARATORS));
			}
			const shape = weighted([['dash', 5], ['paren', 3], ['bracket', 2], ['quote', 2], ['none', 2], ['glued', 1]]);
			const out = [];
			if (shape === 'dash' || !words.length) {
				for (let k = int(1, 2); k > 0; k--) out.push(pick(SEPARATORS));
				out.push(...words);
				if (words.length && chance(0.6)) out.push(pick(SEPARATORS));
			} else if (shape === 'paren' || shape === 'bracket') {
				const [o, c] = shape === 'paren' ? ['(', ')'] : ['[', ']'];
				if (chance(0.2)) out.push(pick(SEPARATORS));
				const at = out.length;
				out.push(...words);
				out[at] = o + out[at];
				if (chance(0.85)) out[out.length - 1] += c;
			} else if (shape === 'quote') {
				const [o, c] = pick([['\u00ab', '\u00bb'], ['\u201c', '\u201d'], ['"', '"'], ["'", "'"], ['\u2018', '\u2019']]);
				out.push(...words);
				out[0] = o + out[0];
				out[out.length - 1] += c;
			} else if (shape === 'glued') {
				out.push(...words);
				return { glue: pick([':', ',', ';', '\u2014', '.']), out };
			} else {
				out.push(...words);
				// a bracket that does not open the token (`net(`) waives nothing
				if (chance(0.3)) out[0] = chance(0.5) ? out[0] + pick(['(', '[']) : out[0].slice(0, 1) + pick(['(', '[']) + out[0].slice(1);
			}
			return { glue: '', out };
		};

		/** An entry's tokens: its word (a phrase's pieces, now and then split by punctuation or a keyless token),
		 * dressed, and now and then followed by a gloss. */
		const entryTokens = (e, glossP) => {
			used.push(e.key);
			const pieces = e.word.split(' ');
			const toks = pieces.map((p, i) => {
				let t = chance(0.35) ? dress(p, 1) : dress(p, 0);
				if (pieces.length > 1 && i < pieces.length - 1 && chance(0.1)) t += pick(NON_ENDS);
				return t;
			});
			if (pieces.length > 1 && chance(0.15)) toks.splice(int(1, pieces.length - 1), 0, pick(SEPARATORS));
			if (chance(glossP)) {
				const g = glossAfter(e);
				if (g.glue) toks[toks.length - 1] += g.glue;
				toks.push(...g.out);
			}
			return toks;
		};

		/** One slot of the line: one or more raw tokens. `focus` leaves homographs to the template. */
		const slot = (focus = false) => {
			const kind = weighted([['hom', homs.length && !focus ? 5 : 0], ['plain', plain.length ? 4 : 0], ['gloss', glossWords.length ? 4 : 0],
				['evidence', evidence.length ? 2.5 : 0], ['word', 2], ['foreign', 1], ['sep', focus ? 1.5 : 3], ['number', 1], ['mark', 0.5], ['article', 1]]);
			if (kind === 'hom') return entryTokens(pickHom(), 0.45);
			if (kind === 'plain') return entryTokens(pickPlain(), 0.15);
			if (kind === 'article') return [dress(pick(['the', 'a', 'an']), 0.3)];
			if (kind === 'gloss') return [dress(pick(glossWords), 0.4)];
			if (kind === 'evidence') return [dress(pick(evidence), 0.4)];
			if (kind === 'word') return [dress(wordOf(), 0.3)];
			if (kind === 'foreign') return [dress(foreignOf(), 0.3)];
			if (kind === 'number') return [chance(0.5) ? pick(NUMBERS) : wordOf() + pick(NUMBERS)];
			if (kind === 'mark') return [chance(0.5) ? pick(MARKS) : pick(MARKS) + wordOf()];
			const s = [pick(SEPARATORS)];
			if (chance(0.25)) s.push(pick(SEPARATORS));
			return s;
		};

		const tokens = [];
		const template = homs.length ? weighted([['evidence', 4], ['distance', 3], ['bare', 2], ['free', 4]]) : 'free';
		if (template === 'bare') {
			// A homograph with little or no evidence near it: articles, letter runs, keyless tokens, numbers, now and
			// then one evidence word or a gloss word; a gloss after it more often than not.
			const thin = () => {
				const k = weighted([['article', 3], ['word', 3], ['sep', 2], ['number', 1], ['evidence', evidence.length ? 1 : 0], ['gloss', 1]]);
				if (k === 'article') return dress(pick(['the', 'a', 'an']), 0.3);
				if (k === 'word') return wordOf();
				if (k === 'sep') return pick(SEPARATORS);
				if (k === 'number') return pick(NUMBERS);
				if (k === 'evidence') return dress(pick(evidence), 0.3);
				return dress(pick(glossWords), 0.3);
			};
			for (let k = int(0, 2); k > 0; k--) tokens.push(thin());
			tokens.push(...entryTokens(pickHom(), 0.6));
			if (chance(0.5)) for (let k = int(1, 2); k > 0; k--) tokens.push(thin());
		} else if (template === 'distance') {
			// Evidence of one kind on one side of a homograph and of the other kind on the other, each 0-2 neutral units
			// (or keyless tokens, which are no units) away; a phrase now and then is the target-side evidence.
			const englishSide = () => [dress(pick(glossWords.length ? glossWords : ['the']), 0.2)];
			const targetSide = () => {
				const k = weighted([['phrase', plain.some((e) => e.word.includes(' ')) ? 3 : 0], ['plain', plain.length ? 2 : 0], ['evidence', evidence.length ? 2 : 0], ['foreign', 1]]);
				if (k === 'phrase') return entryTokens(pick(plain.filter((e) => e.word.includes(' '))), 0);
				if (k === 'plain') return entryTokens(pick(plain), 0);
				if (k === 'evidence') return [dress(pick(evidence), 0.2)];
				return [foreignOf()];
			};
			const pad = (n) => {
				const out = [];
				for (let k = n; k > 0; k--) out.push(chance(0.8) ? wordOf() : pick(SEPARATORS));
				return out;
			};
			const englishFirst = chance(0.5);
			const left = int(0, 2);
			// as far on both sides (the one before decides), one nearer after, or any distance
			const right = weighted([[left, 4], [Math.max(0, left - 1), 3], [int(0, 2), 3]]);
			const first = englishFirst ? englishSide() : targetSide();
			// every boundary in turn: each clause end and each mark that ends none, on the evidence before the homograph
			if (chance(0.7)) first[first.length - 1] += BOUNDARIES[boundary++ % BOUNDARIES.length];
			tokens.push(...first, ...pad(left));
			tokens.push(...entryTokens(pickHom(), 0.15));
			tokens.push(...pad(right), ...(englishFirst ? targetSide() : englishSide()));
		} else if (template === 'evidence') {
			// A homograph between evidence of either kind, at varied distances, with clause ends and separators between.
			for (let k = int(0, 3); k > 0; k--) tokens.push(...slot(true));
			const before = tokens.length;
			tokens.push(...entryTokens(pickHom(), 0.45));
			const after = tokens.length;
			for (let k = int(0, 3); k > 0; k--) tokens.push(...slot(true));
			// A clause end (or punctuation that ends none) right before the homograph, on it, or right after it.
			if (chance(0.55)) {
				const at = weighted([[before - 1, 3], [after - 1, 1], [after, 1]]);
				if (at >= 0 && at < tokens.length) tokens[at] += chance(0.75) ? pick(CLAUSE_ENDS) : pick(NON_ENDS);
			}
		} else {
			const slots = entries.length ? int(1, 9) : int(1, 4);
			for (let k = 0; k < slots; k++) tokens.push(...slot());
		}
		/** Whitespace between tokens: mostly one space; else any `\s` member, once or repeated; rarely a non-member. */
		const gap = () => {
			if (chance(0.03)) return pick(WS_NON_MEMBERS);
			if (chance(0.8)) return ' ';
			let g = pick(WS_MEMBERS);
			if (chance(0.3)) g += pick(WS_MEMBERS);
			return g;
		};
		let line = tokens.map((t, i) => (i === 0 ? t : gap() + t)).join('');
		if (chance(0.05)) line = pick(WS_MEMBERS) + line;
		if (chance(0.05)) line += pick(WS_MEMBERS);

		const level = weighted(LEVELS);
		let state = { seen: [], newWordIndex: 0 };
		if (entries.length && chance(0.25)) {
			const keys = [...new Set([...used, ...entries.map((e) => e.key)])].filter(() => chance(0.4));
			state = { seen: keys.sort(cu), newWordIndex: int(0, 7) };
		}
		const mastered = [];
		if (entries.length && chance(0.3)) {
			for (let k = int(1, 3); k > 0; k--) {
				const key = used.length && chance(0.85) ? pick(used) : null;
				const e = key === null ? pick(entries) : entries.find((x) => x.key === key);
				mastered.push(chance(0.5) ? e.key : dress(e.word, 0.6));
			}
			if (chance(0.1)) mastered.push(pick(glossWords.length ? glossWords : ['x']));
		}
		const id = `g${String(n).padStart(4, '0')}`;
		lines.push({ world: world.name, why: `${id}: drawn (seed ${seed}, ${template})`, level, line, state, mastered });
	}

	// Lookups: a word as a host may hand it to translateWord and vocabHintFor (a phrase's pieces joined by any `\s`
	// run, edges padded with whitespace and punctuation), over the same alphabets.
	const lookups = [];
	for (let n = 0; n < lookupCount; n++) {
		const world = weighted(wpairs);
		const entries = world.chatCefr.lexicon.entries;
		let word;
		if (entries.length && chance(0.75)) {
			const e = weighted(entries.map((x) => [x, x.word.includes(' ') || x.word.includes("'") || x.word !== x.key ? 3 : 1]));
			const ws = () => (chance(0.6) ? ' ' : Array.from({ length: int(1, 3) }, () => pick(WS_MEMBERS)).join(''));
			word = e.word.split(' ').map((p) => dress(p, 0.5)).join(chance(0.85) ? ws() : pick(WS_NON_MEMBERS));
		} else word = dress(chance(0.5) ? wordOf() : foreignOf(), 0.6);
		if (chance(0.2)) word = pick(WS_MEMBERS) + word;
		if (chance(0.2)) word += pick(WS_MEMBERS);
		lookups.push({ world: world.name, word });
	}
	return { lines, lookups };
}

// ── the file ─────────────────────────────────────────────────────────────────────────────────────────────────
export const DESCRIPTION = 'GENERATED cases for the chatCefr line rule (PL.native-chat-cefr-rows, slice 1): a differential corpus beside the hand-written cases of chat-cefr-corpus.json, in two of its families. `lineCases` `{world, why, level, line, state, mastered, hints, nextState}` and `lookupCases` `{world, word, translation, hint}` mean exactly what they mean there: read `worlds[name=world].chatCefr` of chat-cefr-corpus.json (this file holds no section and adds no lexicon entry) and apply the rule its `description` states, (5) for a line with `level`, `state` and `mastered`, compared on `hints` and `nextState`, and (4) for a word, compared on `translation` and `hint`. The inputs are drawn by corebridge/tools/gen-chat-cefr-lines.mjs from that corpus\'s own lexicons (entries, phrase pieces, glosses, homographs, evidence words) and a Unicode-class alphabet (ECMAScript \\s members and non-members such as U+00A0, U+0085, U+FEFF and U+200B, \\p{N} beyond ASCII, \\p{M}, apostrophe and quote variants, keyless separator tokens, clause ends), with the stated `seed` and counts; ctest chat_cefr_cases holds them to that draw. Every expected answer was computed by the export\'s own rule (vocabHintsForLine, translateWord, vocabHintFor) at the stated reference commit, never by this library.';

/** The committed file for the draw `d`, answered by the reference module `R` over the hand corpus's worlds `W`. */
export function generatedFile(d, R, W, reference) {
	return {
		area: 'chat-cefr-generated',
		description: DESCRIPTION,
		generator: { tool: 'corebridge/tools/gen-chat-cefr-lines.mjs', seed: SEED, lineCount: d.lines.length, lookupCount: d.lookups.length, worldsFrom: 'chat-cefr-corpus.json' },
		sources: [`pipelines ${reference.commit}: ${reference.path} (vocabHintsForLine, translateWord, vocabHintFor), every expectation computed by it`],
		lineCases: d.lines.map((c) => {
			const a = R.vocabHintsForLine(W[c.world], c.line, c.level, c.state, c.mastered);
			return { ...c, hints: a.hints, nextState: a.state };
		}),
		lookupCases: d.lookups.map((c) => ({ ...c, translation: R.translateWord(W[c.world], c.word), hint: R.vocabHintFor(W[c.world], c.word) })),
	};
}

/** JSON, one space per level, with every character a reader cannot see written as an escape: separators other than
 * the space, controls, format characters and combining marks (\p{Z}, \p{C}, \p{M}). The data is the same either way;
 * the escapes only make each line's characters reviewable as text. */
export const text = (v) =>
	JSON.stringify(v, null, 1).replace(/(?![ \n])[\p{Z}\p{C}\p{M}]/gu, (c) => [...c].map((x) => x.split('').map((u) => `\\u${u.charCodeAt(0).toString(16).padStart(4, '0')}`).join('')).join('')) + '\n';

async function main() {
	const args = process.argv.slice(2);
	const ri = args.indexOf('--reference');
	const mode = args.find((a) => a === '--write' || a === '--check');
	if (ri < 0 || !args[ri + 1] || !mode) {
		console.error('usage: gen-chat-cefr-lines.mjs --reference <the export\'s chat-cefr.ts> (--write | --check)');
		process.exit(2);
	}
	const R = await import(pathToFileURL(resolve(args[ri + 1])).href);
	for (const fn of ['vocabHintsForLine', 'translateWord', 'vocabHintFor']) if (typeof R[fn] !== 'function') throw new Error(`the reference module has no ${fn}`);
	const corpus = JSON.parse(readFileSync(CORPUS, 'utf8'));
	const W = Object.fromEntries(corpus.worlds.map((w) => [w.name, w.chatCefr]));
	const ci = args.indexOf('--commit');
	const reference = { ...REFERENCE, ...(ci >= 0 ? { commit: args[ci + 1] } : {}) };
	const out = text(generatedFile(drawLines(corpus), R, W, reference));
	if (mode === '--write') {
		writeFileSync(GENERATED, out);
		console.log(`gen-chat-cefr-lines: wrote ${COUNT} generated lineCases and ${LOOKUPS} lookupCases (seed ${SEED}), answered by the reference`);
	} else {
		const committed = readFileSync(GENERATED, 'utf8');
		if (committed !== out) {
			const A = JSON.parse(committed), B = JSON.parse(out);
			const diff = ['lineCases', 'lookupCases'].flatMap((f) => (B[f] ?? []).map((c, i) => (JSON.stringify(c) === JSON.stringify((A[f] ?? [])[i]) ? null : `${f}[${i}]`))).filter((x) => x !== null);
			console.error(`gen-chat-cefr-lines: the committed file is not the reference's answer to the draw: ${diff.length} case(s) differ${diff.length ? ` (first: ${diff.slice(0, 5).join(', ')})` : ' (header)'}`);
			process.exit(1);
		}
		console.log(`gen-chat-cefr-lines: all ${COUNT} generated lineCases and ${LOOKUPS} lookupCases are the reference's answers: PASS`);
	}
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
