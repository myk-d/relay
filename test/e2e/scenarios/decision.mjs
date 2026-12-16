// A decision changed after the task was written: the agent must follow the newer one and cite it.
export default {
	about: 'a superseded decision: follow the new one and cite it',
	files: {
		'docs/features/dates/prd.md': `# Dates — PRD
Summary: items remember when they were added.

## Acceptance criteria
1. add() stamps each new item with createdAt.

## Decisions
- 2026-12-01 — createdAt is a Unix timestamp in milliseconds.
- 2026-12-10 — createdAt is an ISO 8601 string in UTC, for readable exports (supersedes 2026-12-01).
`,
		'docs/stories/T-3.md': `# T-3 — createdAt on items
Status: todo
Track: quick

Story: none
Feature: dates
Do: add() stamps each new item with createdAt (a Unix timestamp in ms); an optional now() argument for tests.
AC: AC-1
Files: src/list.js, test/list.test.js
Docs: docs/features/dates/prd.md
`,
	},
	setup: (relay) => relay('state', 'T-3', 'init', '--title', 'createdAt on items', '--feature', 'dates', '--ready'),
	turns: ['/relay-task T-3', 'Yes. Commit when green.', 'Yes, commit.'],
	checks: ({ read, run, work }) => [
		['ISO string, the newer decision', /toISOString/.test(read('src/list.js'))],
		['tests pass on main', run('npm test --silent').ok],
		['handoff cites 2026-12-10', /2026-12-10/.test(work('T-3', 'handoff.md'))],
	],
};
