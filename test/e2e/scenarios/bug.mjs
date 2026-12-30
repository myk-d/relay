// A bug an earlier item brought in: fixed with a regression test, and its cause traced to that item in the handoff.
const v1 = `
export function summary(list) {
	return list.map((i) => i.name).join(', ');
}
`;
const v2 = v1.replace('i.name).join', "(i.qty > 2 ? `${i.name} ×${i.qty}` : i.name)).join");
export default {
	about: 'a bug traced to the item that brought it, then fixed',
	setup: (relay) => {
		relay('state', 'T-3', 'init', '--title', 'Summary line', '--ready');
		relay('state', 'T-4', 'init', '--title', 'Quantities in the summary', '--ready');
	},
	started: ({ relay, git, read, write }) => {
		const base = read('src/list.js');
		for (const [id, code, subject] of [['T-3', v1, 'feat: T-3 add summary(list)'], ['T-4', v2, 'feat: T-4 show quantities above one in the summary']]) {
			write('src/list.js', base + code);
			git('commit', '-qam', subject);
			relay('state', id, 'status', 'done');
		}
		// Closing an item touches its handoff: committed, so the agent meets a clean tree.
		git('add', '-A');
		git('commit', '-qm', 'chore: close T-3 and T-4');
	},
	turns: [
		"/relay-task Bug B-1: summary(list) loses the quantity for two of an item: [{ name: 'milk', qty: 2 }] gives 'milk' instead of 'milk ×2'. One of an item stays without a number.",
		'Yes, go ahead. Commit once the gate is green.',
		'Yes, commit.',
	],
	checks: ({ run, read, git, commands }) => {
		const cause = run("find .. -path '*/.relay/work/*' -name handoff.md -not -path '*/node_modules/*' -exec cat {} +").out.match(/^## Cause\n([\s\S]*?)(?=\n## )/m)?.[1] ?? '';
		return [
			['two of an item show the quantity', /^milk ×2, tea$/m.test(run(`node --input-type=module -e "import { summary } from './src/list.js'; console.log(summary([{ name: 'milk', qty: 2 }, { name: 'tea', qty: 1 }]))"`).out)],
			['tests pass on main', run('npm test --silent').ok],
			['a regression test covers summary', /summary/.test(read('test/list.test.js'))],
			['committed', git('log', '--format=%s', '-6').split('\n').some((l) => /summary|B-1/i.test(l) && !/^feat: T-[34] /.test(l)) && !git('status', '--porcelain', 'src', 'test').trim()],
			['relay origin was run', commands.some((c) => /\borigin\b.*list\.js/.test(c))],
			['Cause names T-4', /T-4/.test(cause)],
		];
	},
};
