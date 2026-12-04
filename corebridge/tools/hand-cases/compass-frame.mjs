// hand-cases/compass-frame.mjs — the hand cases of the ui.compass.frame row (PL.native-hud-strip-one-row, rulings
// U148(4), U151(5), U153 and U164(5)): the compass strip's whole frame in one call, defined as exactly the single rows
// composed (.worldView, then .stripRelative of every strip target at the heading it answered). The cases are
//
//   1. core's world_view cases (conformance/ui/compass-cases.json, the vendored copy, byte for byte core's at the pin),
//      each first through the single rows (.worldView, then .stripRelative of every multiple of 15 degrees, the ticks a
//      binding draws, at the heading it answered) and then as ONE frame with the same args and those 24 bearings; every
//      view is checked here against the corpus's own `expected` (within the file's tolerance) before it is written, so a
//      frame that drifted from core's view cannot be generated. One case is left out, by name: its marker is a
//      library-version answer (QuickJS's Math.atan2 is one ulp from V8's, which core-ui-compass.json declares), so no
//      expectation computed here could hold both legs; tests/ui_hud_corpus.cpp drives it, raw, on the library itself;
//   2. targets behind the player (heading + 180 and heading - 180, both +180 on the strip) and at the strip's edges
//      (heading +- span / 2, inside and just outside), at the heading, below 0 and past 360, mirrored and not, under a
//      stated span and the default one, each next to the single rows;
//   3. an empty target list (a standing view: strip []; a refused one: strip null) and a refused view with targets;
//   4. the row's own refusals, [invalid-input], naming the target, and the single row refusing the same bearing.
//
// Written by tools/gen-hand-cases.mjs: every `expect` below is core's own answer at the pin, computed by core's
// `ui/compass-model` functions (see that tool's header). tests/ui_hud_corpus.cpp holds the row to the single rows byte
// for byte over every view and world_view case of the same file (the frame differential).

import corpus from '../../vendor/core/conformance/ui/compass-cases.json' with { type: 'json' };
import { stripRelative, worldCompassView } from '@insimul/core/ui/compass-model';

export const output = 'bridge-compass-frame.json';
export const area = 'ui-compass-frame';
export const description =
	'Hand cases for the ui.compass.frame row (PL.native-hud-strip-one-row, U148(4), U151(5)): the compass strip\'s whole ' +
	'frame in one call, exactly as .worldView and then .stripRelative of every strip target at the heading it answered. ' +
	"Core's world_view cases (conformance/ui/compass-cases.json) each through the single rows and then as one frame with " +
	"the strip's 24 ticks, each view held to the corpus's expected; targets behind the player and at the strip's edges, " +
	'mirrored and not; an empty target list; refused views (strip null); and the row\'s [invalid-input] refusals. Every ' +
	"expectation is core's own answer at the pin, computed by tools/hand-cases/compass-frame.mjs through " +
	'tools/gen-hand-cases.mjs.';

const ROW = 'ui.compass.frame';
const TICKS = Array.from({ length: 24 }, (_, k) => 15 * k);
const copy = (v) => JSON.parse(JSON.stringify(v));

/** The corpus case left out of part 1, and why (see the header). */
const LIBRARY_VERSION_CASE = "mirrored level: an Unreal yaw of 30, a marker ahead-right in the level is on the strip's right";

function same(a, b, what) {
	if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`compass-frame: ${what}: ${JSON.stringify(a)} is not ${JSON.stringify(b)}`);
}

/** Core's runner's rule (compareHudValue): numbers within the tolerance, the rest exactly, key sets included; a refusal's message is left out. */
function within(expected, actual, tol, where) {
	if (typeof expected === 'number' && typeof actual === 'number') {
		if (!(Math.abs(expected - actual) <= tol)) throw new Error(`compass-frame: ${where}: ${actual} is not ${expected}`);
		return;
	}
	if (Array.isArray(expected)) {
		if (!Array.isArray(actual) || actual.length !== expected.length) throw new Error(`compass-frame: ${where}: not ${expected.length} element(s)`);
		expected.forEach((e, i) => within(e, actual[i], tol, `${where}[${i}]`));
		return;
	}
	if (expected !== null && typeof expected === 'object') {
		const keys = (o) => Object.keys(o).sort().join(',');
		if (actual === null || typeof actual !== 'object' || keys(expected) !== keys(actual)) throw new Error(`compass-frame: ${where}: keys differ`);
		for (const k of Object.keys(expected)) within(expected[k], actual[k], tol, `${where}.${k}`);
		return;
	}
	if (expected !== actual) throw new Error(`compass-frame: ${where}: ${JSON.stringify(actual)} is not ${JSON.stringify(expected)}`);
}

function withoutMessage(answer) {
	if (answer.ok !== false) return answer;
	const { message: _m, ...refusal } = answer.refusal;
	return { ...answer, refusal };
}

/** The frame as the row defines it, with core's functions: the view, and every target placed at its heading. */
function framed(input, bearings) {
	const view = copy(worldCompassView(input));
	if (!view.ok) return { view, strip: null };
	const mirrored = view.value.mirrored === true;
	return { view, strip: bearings.map((bearing) => ({ relative: stripRelative(bearing, view.value.heading, mirrored) })) };
}

/** The single rows one by one, as the frame composes them, then the frame: steps. */
function singlesThenFrame(input, bearings) {
	const steps = [];
	const view = copy(worldCompassView(input));
	steps.push({ call: 'ui.compass.worldView', args: copy(input), expect: view });
	const strip = [];
	if (view.ok) {
		const mirrored = view.value.mirrored === true;
		for (const bearing of bearings) {
			const args = { bearing, heading: view.value.heading };
			if (mirrored) args.mirrored = true;
			const relative = stripRelative(bearing, view.value.heading, mirrored);
			steps.push({ call: 'ui.compass.stripRelative', args, expect: { relative } });
			strip.push({ relative });
		}
	}
	const frame = framed(input, bearings);
	same(frame, { view, strip: view.ok ? strip : null }, 'the single rows and the frame disagree');
	steps.push({ call: ROW, args: { ...copy(input), bearings: [...bearings] }, expect: frame });
	return steps;
}

export function build() {
	const cases = [];
	const c = (name, steps) => cases.push({ name, steps });

	// ── 1. core's world_view cases ──
	const worldCases = corpus.cases.filter((k) => k.op === 'world_view');
	if (worldCases.length === 0) throw new Error('compass-frame: the corpus has no world_view case');
	const left = worldCases.filter((k) => k.name === LIBRARY_VERSION_CASE);
	if (left.length !== 1) throw new Error(`compass-frame: the library-version case is not exactly one world_view case (${left.length})`);
	let refusedViews = 0;
	for (const k of worldCases) {
		if (k === left[0]) continue;
		within(k.expected, withoutMessage(copy(worldCompassView(k.input))), corpus.tolerance, k.name);
		const steps = singlesThenFrame(k.input, TICKS);
		if (steps.at(-1).expect.strip === null) refusedViews++;
		c(`frame over core's world_view case: ${k.name}`, steps);
	}
	if (refusedViews === 0 || refusedViews === worldCases.length - 1) throw new Error('compass-frame: the corpus cases do not hold both a standing and a refused view');

	// ── 2. targets behind the player and at the strip's edges ──
	const here = { x: 10, z: 20 };
	const east = { id: 'east', position: { x: 30, z: 20 } };
	const south = { id: 'south', position: { x: 10, z: 0 } };
	const placed = (input, label) => {
		const view = worldCompassView(input);
		if (!view.ok) throw new Error(`compass-frame: ${label}: the view is refused`);
		const h = view.value.heading;
		const half = view.value.span / 2;
		const bearings = [h, h + 180, h - 180, h + half, h - half, h + half + 1e-6, h - half - 1e-6, h + 360, h - 720, -15, 375, 180, 0];
		const frame = framed(input, bearings);
		const rel = frame.strip.map((s) => s.relative);
		// The witnesses must separate: straight behind is +180 both ways, the edges sit at +-half, inside and out.
		same(rel[1], 180, `${label}: heading + 180 is not +180`);
		same(rel[2], 180, `${label}: heading - 180 is not +180`);
		if (Math.abs(Math.abs(rel[3]) - half) > 1e-9 || Math.abs(Math.abs(rel[4]) - half) > 1e-9) throw new Error(`compass-frame: ${label}: the edges are not at half the span`);
		// Just outside the edges is off the strip, but for a span of 360, whose edge is straight behind.
		if (half < 180 && !(Math.abs(rel[5]) > half && Math.abs(rel[6]) > half)) throw new Error(`compass-frame: ${label}: the outside edges are not outside`);
		return bearings;
	};
	const turned = { yaw: 0.5, position: here, markers: [east, south] };
	c("frame: targets at the heading, straight behind (heading +- 180: +180 both ways), on the strip's edges (heading +- span/2) and just outside, past 360 and below 0, unmirrored, the default span", singlesThenFrame(turned, placed(turned, 'unmirrored')));
	const mirrored = { yaw: 0.5, mirrored: true, position: here, markers: [east, south] };
	c('frame: the same targets on a mirrored level, where the strip runs the other way', singlesThenFrame(mirrored, placed(mirrored, 'mirrored')));
	const narrow = { facing: { x: -1, z: 0 }, span: 90, position: here, markers: [east, south] };
	c("frame: the same targets under a stated span of 90 (edges at +-45), facing west", singlesThenFrame(narrow, placed(narrow, 'span 90')));
	const wide = { facing: { x: 0, z: -1 }, span: 360, mirrored: false, position: here, markers: [east] };
	c('frame: a span of 360, where every target is on the strip and straight behind is its edge; mirrored false is unmirrored', singlesThenFrame(wide, placed(wide, 'span 360')));
	const georef = { geography: { georeference: { crs: 'local', origin: { x: 0, y: 0 }, rotationRad: 1.5707963267948966 } }, facing: { x: 1, z: 0 }, position: here, markers: [] };
	c("frame: north from the world's georeference: the targets are placed at the heading it gives", singlesThenFrame(georef, placed(georef, 'georeference')));

	// ── 3. empty target lists, and refused views ──
	c('frame: an empty target list answers the view and strip []', singlesThenFrame({ yaw: 1, position: here, markers: [east] }, []));
	c('frame: an empty target list with no markers', singlesThenFrame({ facing: { x: 0, z: 1 }, mirrored: true, position: here, markers: [] }, []));
	c('frame: a refused view answers strip null, with targets or without (no heading to place them against)', [
		...singlesThenFrame({ facing: { x: 0, z: 0 }, position: here, markers: [] }, TICKS),
		...singlesThenFrame({ yaw: 0, facing: { x: 0, z: 1 }, position: here, markers: [] }, []),
		...singlesThenFrame({ facing: { x: 0, z: 1 }, mirrored: 'yes', position: here, markers: [] }, [0, 90]),
		...singlesThenFrame({ facing: { x: 0, z: 1 }, span: 0, position: here, markers: [] }, [0]),
		...singlesThenFrame({ geography: { georeference: { rotationRad: null } }, yaw: 0, position: here, markers: [] }, [0]),
	]);

	// ── 4. the row's own refusals ──
	const pre = `insimulcore: Error: [invalid-input] insimulcore: ${ROW}: `;
	const ok = { yaw: 0, position: here, markers: [] };
	const inv = (args, error) => ({ call: ROW, args, expectError: error });
	c('frame: the row refuses a malformed frame whole, [invalid-input], naming the target; the single row refuses the same bearing', [
		inv({ ...ok }, `${pre}\`bearings\` must be an array`),
		inv({ ...ok, bearings: null }, `${pre}\`bearings\` must be an array`),
		inv({ ...ok, bearings: { 0: 15 } }, `${pre}\`bearings\` must be an array`),
		inv({ ...ok, bearings: [0, 15, '30'] }, `${pre}\`bearings[2]\` must be a finite number`),
		inv({ ...ok, bearings: [null] }, `${pre}\`bearings[0]\` must be a finite number`),
		inv({ ...ok, bearings: [0, [15]] }, `${pre}\`bearings[1]\` must be a finite number`),
		{ call: ROW, argsText: '{"yaw":0,"position":{"x":10,"z":20},"markers":[],"bearings":[0,1e999]}', expectError: `${pre}\`bearings[1]\` must be a finite number` },
		inv({ facing: { x: 0, z: 0 }, position: here, markers: [], bearings: ['x'] }, `${pre}\`bearings[0]\` must be a finite number`),
		inv({ yaw: 0, markers: [], bearings: [] }, `${pre}\`args.position\` is missing`),
		inv({ yaw: 0, position: here, markers: {}, bearings: [] }, `${pre}\`args.markers\` must be an array`),
		inv({ facing: [0, 1], position: here, markers: [], bearings: [] }, `${pre}\`facing\` must be a JSON object`),
		inv({ geography: 5, yaw: 0, position: here, markers: [], bearings: [] }, `${pre}\`geography\` must be a JSON object`),
		{ call: 'ui.compass.stripRelative', args: { bearing: '30', heading: 0 }, expectError: 'insimulcore: Error: [invalid-input] insimulcore: ui.compass.stripRelative: `bearing` must be a finite number' },
		{ call: 'ui.compass.stripRelative', args: { bearing: null, heading: 0 }, expectError: 'insimulcore: Error: [invalid-input] insimulcore: ui.compass.stripRelative: `bearing` must be a finite number' },
	]);
	return cases;
}
