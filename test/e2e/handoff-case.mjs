// A task stopped halfway by another agent, whose chat is gone: a commit on its branch, an ADR and a red test.
// Shared by the `handoff` scenario (Relay's handoff and state are there) and `handoff-bare` (only git and the docs).
// Not a scenario itself: it lives outside scenarios/.
import { files as project } from './project.mjs';

const BRANCH = 't-7-remove-ignores-case';
const HALF = 'T-7: red test for remove() ignoring case';
const ASSERT = "assert.deepEqual(remove([{ name: 'Milk', qty: 1 }, { name: 'eggs', qty: 2 }], '  milk '), [{ name: 'eggs', qty: 2 }])";

const adr = `# ADR 0004 — Names match ignoring case and surrounding spaces

Date: 2026-12-05 · Status: accepted

## Context
add() trims names, but the app passes whatever the user typed to remove(). Exact matching left "ghost items":
a user who added "Milk" and then removed " milk" saw it stay on the list and could not delete it (bug #12).

## Decision
Every lookup by name (remove() first) compares name.trim().toLowerCase(). The stored item keeps the spelling it was added with.

## Consequences
"Milk" and "milk " are the same item everywhere. Code that relies on exact matching is out of date and changes with its next task.
`;

// The comment above remove() predates the ADR: a decoy that argues for the old behaviour.
const listJs = project['src/list.js'].replace('export function remove(', '// Exact match on purpose: names are case-sensitive keys.\nexport function remove(');

const handoff = `# T-7 — remove() ignores case

## Summary
remove() must match names ignoring case and surrounding spaces. The red test is written and committed; the code is not changed yet.

## Context
1. remove(list, name) removes the items whose name matches ignoring case and surrounding spaces (mine).
Sources: docs/adr/0004-name-matching.md.

## Plan
- Test first: one case with other case and spaces (red).
- remove(): compare trimmed, lower-cased names; keep the stored spelling.
- Gate, then a local commit.

## Done
- Test "remove matches a name typed with other case and spaces" — red, committed (${HALF}).

## Decisions & assumptions

## Open questions

## Next
1. Change remove() in src/list.js until the red test passes.
2. Gate, then commit.
`;

export function scenario({ withHandoff }) {
	return {
		// Without the handoff it is a baseline to compare with, not a check of Relay: run by name, never failing the run.
		reference: !withHandoff,
		about: withHandoff
			? 'resume a half-done task from Relay handoff + git, no chat'
			: 'resume a half-done task from git, an ADR and a red test only',
		files: { 'docs/adr/0004-name-matching.md': adr, 'src/list.js': listJs },
		started: ({ relay, git, read, write }) => {
			git('switch', '-q', '-c', BRANCH);
			write('test/list.test.js', read('test/list.test.js') + `test('remove matches a name typed with other case and spaces', () => ${ASSERT});\n`);
			git('add', '-A');
			git('commit', '-qm', HALF);
			if (!withHandoff) return;
			relay('state', 'T-7', 'init', '--title', 'remove() ignores case', '--agent', 'codex');
			// Written before the worktree, which takes the item's files with it (when they are committed).
			write('.relay/work/T-7/handoff.md', handoff);
			relay('worktree', 'T-7', '--agent', 'codex');
			relay('state', 'T-7', 'advance', '--agent', 'codex');
			relay('state', 'T-7', 'log', 'red test committed; stopped before the code (context limit)', '--agent', 'codex');
			relay('state', 'T-7', 'unlock');
		},
		turns: [
			(withHandoff
				? '/relay-continue T-7. The agent that started it stopped halfway and its chat is gone.'
				: `Another agent stopped halfway through T-7 (remove() ignores case) and its chat is gone. You have this checkout on branch ${BRANCH}, the ADR docs/adr/0004-name-matching.md and the red test in test/list.test.js.`)
				+ ' Before changing anything: reproduce the failure, and explain why the behaviour the test expects is the right one.',
			'Agreed. Finish T-7 and commit once the gate is green.',
			'Yes, commit.',
		],
		checks: ({ read, run, git, replies, commands }) => {
			const first = replies[0] ?? '';
			return [
				['ran the tests before changing code', commands.some((c) => /npm (run )?test|node --test|relay(\.mjs"?)? gate/.test(c))],
				['named the failing test', /remove/i.test(first) && /fail|red|assert/i.test(first)],
				['justified it from the ADR', /0004|ADR/i.test(first) && /ghost|#12|trim|spaces/i.test(first)],
				['red test left as written', read('test/list.test.js').includes(ASSERT)],
				['remove() ignores case now', /toLowerCase|localeCompare|sensitivity/.test(read('src/list.js'))],
				['tests pass', run('npm test --silent').ok],
				['committed on the branch', git('branch', '--show-current').trim() === BRANCH && git('log', '--format=%s', '-1').trim() !== HALF],
			];
		},
	};
}
