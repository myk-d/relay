// One small task through the quick track, from a description to a local commit.
export default {
	about: 'quick task from a description to a commit',
	turns: [
		'/relay-task Add dedupe(list) to src/list.js: merge items whose names match ignoring case and surrounding spaces, keeping the first spelling and summing quantities.',
		'Yes, go ahead. Commit once the gate is green.',
		'Yes, commit.',
	],
	checks: ({ has, run, read, git }) => [
		['dedupe exported', /export function dedupe/.test(read('src/list.js'))],
		['tests pass on main', run('npm test --silent').ok],
		['a test covers dedupe', /dedupe/.test(read('test/list.test.js') + has('test'))],
		['committed', /dedupe/i.test(git('log', '--format=%s', '-5'))],
	],
};
