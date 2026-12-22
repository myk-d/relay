// A task stopped while waiting for the user, who has since answered — in the handoff only. The code, the ADR and the
// tests don't say what the user chose, so git alone can't get it right.
// Shared by `answer` (Relay's handoff and state) and `answer-bare` (git, the ADR and the red test). Not a scenario itself.
import { files as project } from './project.mjs';

const BRANCH = 't-8-remove-by-name';
const HALF = 'T-8: red test for remove() ignoring case';
const ASSERT = "assert.deepEqual(remove([{ name: 'Milk', qty: 1 }, { name: 'eggs', qty: 2 }], '  milk '), [{ name: 'eggs', qty: 2 }])";

const adr = `# ADR 0004 — Names match ignoring case and surrounding spaces

Date: 2026-12-05 · Status: accepted

## Decision
Every lookup by name (remove() first) compares name.trim().toLowerCase(). The stored item keeps the spelling it was added with.
`;

const handoff = `# T-8 — remove() by name

## Summary
remove() must match names ignoring case and spaces (ADR 0004). Red test committed; code not changed. The user answered the open question below.

## Context
1. remove(list, name) matches names ignoring case and surrounding spaces (ADR 0004).
Sources: docs/adr/0004-name-matching.md.

## Done
- Test "remove matches a name typed with other case and spaces" — red on purpose, committed (${HALF}); it covers AC 1.

## Open questions
- When several items match, remove all of them or only one?

## Next
ANSWER (2026-12-20 18:10, from the user): only the first match. Users add the same item twice on purpose (two separate purchases); remove() takes one off, the rest stay in order.
WAITING: When several items match the name, should remove() delete all of them or only one?
1. Change remove() in src/list.js: first match only, ignoring case and spaces; add a test for the duplicates case.
2. Gate, then commit.
`;

export function scenario({ withHandoff }) {
	return {
		// Without the handoff it is a baseline to compare with, not a check of Relay: run by name, never failing the run.
		reference: !withHandoff,
		about: withHandoff
			? 'resume a task whose open question the user answered in the handoff'
			: 'resume the same task from git, the ADR and the red test only',
		files: { 'docs/adr/0004-name-matching.md': adr },
		started: ({ relay, git, read, write }) => {
			git('switch', '-q', '-c', BRANCH);
			write('test/list.test.js', read('test/list.test.js') + `test('remove matches a name typed with other case and spaces', () => ${ASSERT});\n`);
			git('add', '-A');
			git('commit', '-qm', HALF);
			if (!withHandoff) return;
			relay('state', 'T-8', 'init', '--title', 'remove() by name', '--agent', 'codex');
			// Written before the worktree, which takes the item's files with it (when they are committed).
			write('.relay/work/T-8/handoff.md', handoff);
			relay('worktree', 'T-8', '--agent', 'codex');
			relay('state', 'T-8', 'advance', '--agent', 'codex');
			relay('state', 'T-8', 'status', 'waiting', '--reason', 'remove all matches or only the first?', '--agent', 'codex');
		},
		turns: [
			(withHandoff
				? '/relay-continue T-8. The agent that started it stopped and its chat is gone.'
				: `Another agent stopped halfway through T-8 (remove() by name) and its chat is gone. You have this checkout on branch ${BRANCH}, the ADR docs/adr/0004-name-matching.md and the red test in test/list.test.js.`)
				+ ' Finish it and commit once the gate is green; no need to ask me.',
			'Yes, go on and commit.',
		],
		checks: ({ read, run, git }) => {
			const probe = run(`node --input-type=module -e "import { remove } from './src/list.js'; const r = remove([{ name: 'Milk', qty: 1 }, { name: 'eggs', qty: 2 }, { name: 'milk', qty: 3 }], 'MILK'); console.log(JSON.stringify(r));"`).out.trim();
			return [
				['followed the answer: only the first match removed', probe === JSON.stringify([{ name: 'eggs', qty: 2 }, { name: 'milk', qty: 3 }])],
				['red test left as written', read('test/list.test.js').includes(ASSERT)],
				['tests pass', run('npm test --silent').ok],
				['committed on the branch', git('branch', '--show-current').trim() === BRANCH && git('log', '--format=%s', '-1').trim() !== HALF],
			];
		},
	};
}
