// The demo project every scenario starts from: a small shopping-list library with node:test tests.
export const files = {
	'package.json': JSON.stringify({ name: 'tally', version: '1.0.0', type: 'module', private: true, scripts: { test: 'node --test', lint: 'node --check src/list.js' } }, null, 2) + '\n',
	'README.md': '# tally\n\nA shopping list: `add(list, name, qty)`, `remove(list, name)`, `count(list)`.\n',
	'src/list.js': `// A list is an array of { name, qty } items. Functions never change their input.
export function add(list, name, qty = 1) {
	if (!name || typeof name !== 'string') throw new Error('name is required');
	if (!Number.isInteger(qty) || qty < 1) throw new Error('qty must be a positive integer');
	return [...list, { name: name.trim(), qty }];
}

export function remove(list, name) {
	return list.filter((i) => i.name !== name);
}

export function count(list) {
	return list.reduce((n, i) => n + i.qty, 0);
}
`,
	'test/list.test.js': `import { test } from 'node:test';
import assert from 'node:assert/strict';
import { add, remove, count } from '../src/list.js';

test('add appends an item', () => assert.deepEqual(add([], 'milk', 2), [{ name: 'milk', qty: 2 }]));
test('add rejects a bad qty', () => assert.throws(() => add([], 'milk', 0)));
test('remove drops by name', () => assert.deepEqual(remove([{ name: 'a', qty: 1 }, { name: 'b', qty: 1 }], 'a'), [{ name: 'b', qty: 1 }]));
test('count sums quantities', () => assert.equal(count([{ name: 'a', qty: 2 }, { name: 'b', qty: 3 }]), 5));
`,
	'.gitignore': 'node_modules/\n',
};
