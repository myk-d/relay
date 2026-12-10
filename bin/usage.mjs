// Claude Code token usage from local transcripts (~/.claude/projects/**/*.jsonl), read incrementally,
// and its attribution to Relay work items. Other agents keep no readable usage log yet.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const transcripts = () => process.env.RELAY_CLAUDE_PROJECTS ?? path.join(os.homedir(), '.claude', 'projects');
const cache = new Map(); // file -> { offset, rest, events }
export const norm = (p) => (p ? path.resolve(p).split(path.sep).join('/').replace(/\/$/, '') : '');
const under = (p, dir) => !!dir && (p === dir || p.startsWith(dir + '/'));

function walk(dir, since, out) {
	let entries = [];
	try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
	for (const e of entries) {
		const p = path.join(dir, e.name);
		if (e.isDirectory()) walk(p, since, out);
		else if (e.name.endsWith('.jsonl')) {
			try { const st = fs.statSync(p); if (st.mtimeMs >= since) out.push({ p, size: st.size }); } catch {}
		}
	}
	return out;
}

// Every assistant message since `since` (ms), each once (a message can be written several times).
export function readUsage(since) {
	const seen = new Set();
	const events = [];
	for (const { p, size } of walk(transcripts(), since, [])) {
		let c = cache.get(p);
		if (!c || size < c.offset) c = { offset: 0, rest: '', events: [] };
		if (size > c.offset) {
			const fd = fs.openSync(p, 'r');
			const buf = Buffer.alloc(size - c.offset);
			fs.readSync(fd, buf, 0, buf.length, c.offset);
			fs.closeSync(fd);
			const lines = (c.rest + buf.toString('utf8')).split('\n');
			c.rest = lines.pop();
			for (const line of lines) {
				if (!line.includes('"usage"')) continue;
				let d;
				try { d = JSON.parse(line); } catch { continue; }
				const u = d.message?.usage;
				if (d.type !== 'assistant' || !u) continue;
				c.events.push({
					id: d.message.id ?? `${p}:${d.uuid}`,
					t: Date.parse(d.timestamp) || 0,
					cwd: norm(d.cwd),
					branch: d.gitBranch ?? '',
					model: (d.message.model ?? 'unknown').replace(/^claude-/, '').replace(/-\d{8}$/, ''),
					input: (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0),
					output: u.output_tokens ?? 0,
					cacheRead: u.cache_read_input_tokens ?? 0,
				});
			}
			c.offset = size;
			cache.set(p, c);
		}
		for (const ev of c.events) if (ev.t >= since && !seen.has(ev.id)) { seen.add(ev.id); events.push(ev); }
	}
	return events;
}

export const zero = () => ({ input: 0, output: 0, cacheRead: 0, byModel: {} });
export function add(acc, ev) {
	acc.input += ev.input; acc.output += ev.output; acc.cacheRead += ev.cacheRead;
	const m = (acc.byModel[ev.model] ??= { input: 0, output: 0, cacheRead: 0 });
	m.input += ev.input; m.output += ev.output; m.cacheRead += ev.cacheRead;
	return acc;
}

// Does this message belong to the item? Its worktree, its own branch, or the main checkout while Claude held the item.
export function matcher(st, root) {
	const r = norm(root);
	const wt = st.worktree && norm(st.worktree) !== r ? norm(st.worktree) : '';
	const base = (st.base ?? '').replace(/^[^/]+\//, '');
	const ownBranch = st.branch && st.branch !== base ? st.branch : '';
	const windows = [];
	let open = null;
	for (const h of st.history ?? []) {
		const t = Date.parse(h.at);
		if (h.agent === 'claude' && /^(init|lock|status active)/.test(h.event)) open ??= t;
		else if (open && (/^(unlock|status (waiting|blocked|done)|phase done|split)/.test(h.event) || (h.agent && h.agent !== 'claude' && h.agent !== 'cli' && /^lock/.test(h.event)))) { windows.push([open, t]); open = null; }
	}
	if (open) windows.push([open, Infinity]);
	const created = Date.parse(st.created) || 0;
	return (ev) => ev.t >= created && ((wt && under(ev.cwd, wt)) || (ownBranch && ev.branch === ownBranch) || (under(ev.cwd, r) && windows.some(([a, b]) => ev.t >= a && ev.t <= b)));
}

export const kfmt = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : `${n}`);
