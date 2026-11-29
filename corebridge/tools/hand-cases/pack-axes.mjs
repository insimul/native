// hand-cases/pack-axes.mjs — the packs.compose row over a pack whose `variants` is a LIST of
// variant sets (PL.native-bundle-core-r3; core's PL.core-pack-controls): one axis per set, each with
// its own default, a bare option id picking the axis that has it. The packs_corpus ctest runs
// core's composition corpus, whose `controls` pack is the first with two axes, on the C leg only;
// these cases run the rule on both legs, over one pack made up for them:
//
//   1. two sets, listed either way round: no choice, an option of the first axis, an option of the
//      second, and a port-later option of the second refused with its axis left on its default;
//   2. one set (not a list) still composes one axis, and the other axis' option is unknown.
//
// Written by tools/gen-hand-cases.mjs: every `expect` is what core's own `resolveComposition`
// answers at the pin for the pack, its overrides and its refusals (see that tool's header).

import { resolveComposition } from '@insimul/core/system-packs/composer';

export const output = 'bridge-pack-axes.json';
export const area = 'packs-axes';
export const description =
	"Hand cases for the packs.compose row (PL.native-bundle-core-r3; core's PL.core-pack-controls): a pack whose `variants` is " +
	'a list of two variant sets composes one axis per set, listed either way round, each with its own default; a bare option ' +
	'id picks the axis that has it; a port-later option of the second axis is refused; one set still composes one axis. The ' +
	"pack is made up. Every expectation is core's own answer at the pin, computed by tools/hand-cases/pack-axes.mjs through " +
	'tools/gen-hand-cases.mjs.';

const copy = (v) => JSON.parse(JSON.stringify(v));
const option = (axis, id, status = 'ready') => ({ id, name: id, status, genreOverrides: [{ path: axis, value: id }], doc: id });
const scheme = { axis: 'controlScheme', default: 'wasd_mouse', options: [option('controlScheme', 'wasd_mouse'), option('controlScheme', 'controller')] };
const style = {
	axis: 'movementStyle',
	default: 'free',
	options: [option('movementStyle', 'free'), option('movementStyle', 'platformer'), option('movementStyle', 'grid', 'port-later')],
};
const index = { packs: [{ id: 'pad', name: 'Pad', kind: 'optional', phase: 'P7', catalog: ['pad'] }] };
const manifest = (variants) => ({
	schema: 'insimul.pack/1',
	id: 'pad',
	version: '1.0.0',
	name: 'Pad',
	summary: 'A pack made up for these cases.',
	kind: 'optional',
	phase: 'P7',
	catalog: ['pad'],
	core: {},
	variants,
	checks: [{ id: 'corpus', kind: 'corpus' }],
	assistant: { summary: 'None.', notes: ['None.'], doNot: ['None.'] },
});

function compose(variants, variant) {
	const request = { game: { packs: { pad: { enabled: true, ...(variant ? { variant } : {}) } } } };
	const catalog = { index, manifests: [manifest(variants)] };
	const { packs, overrides, refusals } = copy(resolveComposition(copy(request), copy(catalog)));
	return { call: 'packs.compose', args: copy({ ...request, catalog }), expect: { $subset: { packs, overrides, refusals } } };
}

export function build() {
	return [
		{
			name: 'packs.compose: two variant sets are two axes, each on its own default, whichever is listed first',
			steps: [compose([scheme, style]), compose([style, scheme])],
		},
		{
			name: 'packs.compose: a bare option id picks the axis that has it, the first or the second, and the other keeps its default',
			steps: [compose([scheme, style], 'controller'), compose([scheme, style], 'platformer'), compose([style, scheme], 'controller')],
		},
		{
			name: "packs.compose: a port-later option of the second axis is refused and the axis keeps its default; an option of neither axis is unknown",
			steps: [compose([scheme, style], 'grid'), compose([scheme, style], 'touch')],
		},
		{
			name: "packs.compose: one set, not a list, is one axis, and another axis' option is unknown",
			steps: [compose(scheme), compose(scheme, 'controller'), compose(scheme, 'platformer')],
		},
	];
}
