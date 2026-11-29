// hand-cases/level-villagers.mjs — the hand cases of the genrePieces.levelVillagers and
// genrePieces.levelConfine rows (PL.native-bundle-core-r3; core's PL.core-recipe-level-villagers,
// rulings U132(2) and U133(2)) beyond core's corpus conformance/genre-pieces/build-plan.json. Every
// ground, id and point here is made up for these cases:
//
//   1. villagers: no arguments and nulls, a genre that is an Object.prototype member, malformed
//      grounds and villagers, a repeated id judged before its spot, a spot on the edge two grounds
//      share and on a far corner, millimetres read as mm / 1000 and never rounded, another genre's
//      ground and an inverted one ignored, members core does not read dropped, a board not judged;
//   2. confine: the order of the refusals, a corner reached, a villager on the edge two grounds
//      share and one a millimetre inside it, a held villager answered where it stands, a board and
//      a village genre not judged;
//   3. the rows' own refusals, [invalid-input]: a list that is no list.
//
// Written by tools/gen-hand-cases.mjs: every `expect` is core's own answer at the pin, computed by
// core's `genreLevelVillagers` and `genreLevelConfine` (see that tool's header).

import { genreLevelConfine, genreLevelVillagers } from '@insimul/core/genre-systems/build-plan';

export const output = 'bridge-level-villagers.json';
export const area = 'genre-level-villagers';
export const description =
	"Hand cases for the genrePieces.levelVillagers and genrePieces.levelConfine rows (PL.native-bundle-core-r3; core's " +
	'PL.core-recipe-level-villagers, U132(2), U133(2)) beyond core\'s corpus conformance/genre-pieces/build-plan.json, over ' +
	'grounds, ids and points made up for them: no arguments and nulls, malformed grounds and villagers, a repeated id, shared ' +
	'edges and corners, unrounded millimetres, ignored grounds, the order of the refusals, a held villager answered where it ' +
	"stands, levels no ground judges, and the rows' own [invalid-input]. Every expectation is core's own answer at the pin, " +
	'computed by tools/hand-cases/level-villagers.mjs through tools/gen-hand-cases.mjs.';

const copy = (v) => JSON.parse(JSON.stringify(v));
const villagers = (args) => ({ call: 'genrePieces.levelVillagers', args: copy(args), expect: copy(genreLevelVillagers(args.genre, args.ground, args.villagers)) });
const confine = (args) => ({ call: 'genrePieces.levelConfine', args: copy(args), expect: copy(genreLevelConfine(args.genre, args.ground, args.at, args.to)) });

/** A made-up ground from `min` to `max` (metres, `[x, z]`). */
const ground = (id, min, max, module = 'puzzle') => ({
	id,
	module,
	kind: 'ground',
	ref: id,
	archetype: `prop.${module}.ground`,
	position: { x: 0, z: 0 },
	extent: { min: { x: min[0], z: min[1] }, max: { x: max[0], z: max[1] } },
});
const at = (id, x, z) => ({ id, spot: { x, z } });
const p = (x, z) => ({ x, z });

export function build() {
	const cases = [];
	const c = (name, steps) => cases.push({ name, steps });
	const west = ground('west', [-4, -4], [4, 4]);
	const east = ground('east', [4, -4], [12, 4]); // shares the edge x = 4 m with `west`

	c('villagers: no arguments and nulls, and a genre that is an Object.prototype member', [
		villagers({}),
		villagers({ genre: null, ground: null, villagers: null }),
		villagers({ genre: 'toString', ground: [], villagers: [] }),
		villagers({ genre: 'puzzle', ground: null, villagers: null }),
	]);
	c('villagers: entries that are no ground are no ground, and every malformed villager is reported', [
		villagers({ genre: 'puzzle', ground: [west, null, 7, 'ground', []], villagers: [null, 7, 'ada', [], { spot: p(0, 0) }, at(7, 0, 0)] }),
		villagers({ genre: 'puzzle', ground: [null, 7, 'ground', []], villagers: [at('ada', 0, 0)] }),
	]);
	c('villagers: on either ground, on the edge they share and on a far corner; a millimetre past is off; members core does not read are dropped', [
		villagers({
			genre: 'puzzle',
			ground: [west, east],
			villagers: [{ ...at('ada', 0, 0), name: 'not in the answer' }, at('bo', 4000, 0), at('cy', 12000, -4000), at('di', 12001, 0), { id: 'eli', spot: { x: 1, z: 1, y: 99 } }],
		}),
	]);
	c('villagers: a repeated id is duplicate-id whatever its spot, even when the first was left out', [
		villagers({ genre: 'puzzle', ground: [west], villagers: [at('eve', 99000, 0), at('eve', 0, 0), at('fay', 0.5, 0), at('fay', 0, 0)] }),
	]);
	c('villagers: a spot is read as mm / 1000 and compared with the extent as given, never rounded', [
		villagers({
			genre: 'puzzle',
			ground: [ground('thin', [-0.3, 0], [0.1, 0.0004])],
			villagers: [at('gus', 100, 0), at('hal', 101, 0), at('ivy', -300, 0), at('jo', 0, 1), { id: 'lee', spot: { x: '0', z: 0 } }],
		}),
	]);
	c("villagers: another genre's ground and an inverted one are no ground of this level; a level no ground judges takes every valid villager", [
		villagers({
			genre: 'platformer',
			ground: [west, ground('run', [0, 0], [2, 2], 'platformer'), ground('flipped', [2, 0], [0, 2], 'platformer')],
			villagers: [at('moe', 1000, 1000), at('ned', -1000, -1000)],
		}),
		villagers({ genre: 'strategy', ground: [west], villagers: [at('ona', 99000, 0), at('pip', 0.5, 0)] }),
	]);

	c('confine: an unknown genre is refused before a point that is no point, and that before the ground is asked', [
		confine({}),
		confine({ genre: 'mystery', at: 7, to: 7 }),
		confine({ genre: 'puzzle', ground: [west], at: null, to: p(0, 0) }),
		confine({ genre: 'puzzle', ground: [], at: p(0, 0), to: p(0.5, 0) }),
		confine({ genre: 'puzzle', ground: null, at: p(0, 0), to: p(1, 1) }),
	]);
	c('confine: a corner is reached; on the edge two grounds share a villager may walk onto either, a millimetre inside one it is held on it', [
		confine({ genre: 'puzzle', ground: [west, east], at: p(0, 0), to: { x: 4000, z: 4000, y: 3 } }),
		confine({ genre: 'puzzle', ground: [west, east], at: p(4000, 0), to: p(12000, 0) }),
		confine({ genre: 'puzzle', ground: [west, east], at: p(4000, 0), to: p(-4000, 0) }),
		confine({ genre: 'puzzle', ground: [west, east], at: p(3999, 0), to: p(4001, 0) }),
	]);
	c('confine: a held villager is answered where it stands, its two coordinates only', [
		confine({ genre: 'puzzle', ground: [west], at: { x: 1, z: 2, name: 'not in the answer' }, to: p(9000, 0) }),
	]);
	c('confine: a board, a village genre and an Object.prototype member are not judged, but a point must still be one', [
		confine({ genre: 'strategy', ground: [west], at: p(99000, 0), to: p(1, 1) }),
		confine({ genre: 'toString', ground: [west], at: p(0, 0), to: p(0, 0) }),
		confine({ genre: 'rpg', at: p(0.5, 0), to: p(1, 1) }),
	]);

	const inv = (row, args, key) => ({ call: row, args, expectError: `insimulcore: Error: [invalid-input] insimulcore: ${row}: \`${key}\` must be an array` });
	c('the rows refuse a ground or villagers that are no list, [invalid-input]', [
		inv('genrePieces.levelVillagers', { genre: 'puzzle', ground: {} }, 'ground'),
		inv('genrePieces.levelVillagers', { genre: 'puzzle', ground: [], villagers: {} }, 'villagers'),
		inv('genrePieces.levelVillagers', { genre: 'mystery', villagers: 'ada' }, 'villagers'),
		inv('genrePieces.levelConfine', { genre: 'puzzle', ground: 7, at: p(0, 0), to: p(0, 0) }, 'ground'),
	]);
	return cases;
}
