// A planned story with two tasks built one after another in one session: how the main session grows with each task.
const prd = `# Prices — PRD
Summary: shoppers see what the list will cost.

## Acceptance criteria
1. An item may have a price per unit in cents (a non-negative integer); no price means unknown.
2. total(list) returns the sum of qty × price in cents over priced items, and how many items have no price.

## Decisions
- 2026-12-01 — Prices are integer cents, never floats.
`;
const story = `# S-1 — Prices
Status: todo
Track: standard
Feature: prices

## Story
As a shopper, I want prices on items and a total, so that I know what the list will cost.

Spec: docs/features/prices/prd.md

## Acceptance criteria
1. AC-1 and AC-2 from docs/features/prices/prd.md.

## Tasks
- T-1 — Price on items — S — none
- T-2 — List total — S — T-1
`;
const task = (id, title, doIt, ac, tests) => `# ${id} — ${title}
Status: todo
Track: quick

Story: S-1 (docs/stories/S-1.md)
Do: ${doIt}
AC: ${ac}
Files: src/list.js, test/list.test.js
Tests: ${tests}
Docs: docs/features/prices/prd.md#acceptance-criteria
`;
export default {
	about: 'a planned story: two tasks built in one session',
	files: {
		'docs/features/prices/prd.md': prd,
		'docs/stories/S-1.md': story,
		'docs/stories/T-1.md': task('T-1', 'Price on items', 'add(list, name, qty, price) takes an optional price in cents; reject negatives and non-integers.', 'AC-1', 'priced and unpriced items; bad prices throw.'),
		'docs/stories/T-2.md': task('T-2', 'List total', 'Add total(list) → { cents, unpriced }.', 'AC-2', 'empty list, mixed priced and unpriced, quantities multiply.'),
	},
	setup: (relay) => {
		relay('state', 'S-1', 'init', '--title', 'Prices', '--feature', 'prices', '--ready');
		relay('state', 'T-1', 'init', '--title', 'Price on items', '--feature', 'prices', '--parent', 'S-1', '--ready');
		relay('state', 'T-2', 'init', '--title', 'List total', '--feature', 'prices', '--parent', 'S-1', '--ready');
	},
	turns: [
		'/relay-task T-1, then T-2, one after the other in this session. Plans were approved with the feature. Commit each task yourself once its gate is green; no need to ask me.',
		'Yes, go on with what is left, and commit.',
	],
	checks: ({ run, read, git }) => [
		['price validated', /price/.test(read('src/list.js'))],
		['total exported', /export function total/.test(read('src/list.js'))],
		['tests pass on main', run('npm test --silent').ok],
		['two commits', git('log', '--format=%s', '-6').split('\n').filter((s) => /T-1|T-2|price|total/i.test(s)).length >= 2],
	],
};
