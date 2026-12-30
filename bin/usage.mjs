// Claude Code token usage from local transcripts (~/.claude/projects/**/*.jsonl), read incrementally,
// and its attribution to Relay work items. Other agents keep no readable usage log yet.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const transcripts = () => process.env.RELAY_CLAUDE_PROJECTS ?? path.join(os.homedir(), '.claude', 'projects');
const cache = new Map(); // file -> { offset, rest, events }
// Real path where it exists (macOS /var → /private/var, Windows short names), so git's paths and the cwd in transcripts match.
const reals = new Map();
const real = (p) => { if (!reals.has(p)) { let r; try { r = fs.realpathSync.native(p); } catch { r = path.resolve(p); } reals.set(p, r); } return reals.get(p); };
export const norm = (p) => (p ? real(p).split(path.sep).join('/').replace(/\/$/, '') : '');
// Agents name themselves in many ways ("claude-code", "Claude Code", "gemini-cli"); Relay keys on one name per tool.
const ALIASES = { claudecode: 'claude', cc: 'claude', geminicli: 'gemini', githubcopilot: 'copilot', googleantigravity: 'antigravity', openaicodex: 'codex', codexcli: 'codex', cursoragent: 'cursor' };
export const agentName = (a) => { if (typeof a !== 'string') return a; const k = a.toLowerCase().replace(/[^a-z0-9]/g, ''); return ALIASES[k] ?? (k ? a.trim().toLowerCase() : a); };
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

// An event shared by several items (their work overlapped in one session) counts a share to each.
export function addShare(acc, ev, share) {
	return add(acc, { ...ev, input: ev.input * share, output: ev.output * share, cacheRead: ev.cacheRead * share });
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
	const s = strength(st, root);
	return (ev) => s(ev) > 0;
}
// 2 = the item's own worktree or branch, 1 = the main checkout while the item was being worked on, 0 = not this item.
export function strength(st, root) {
	const r = norm(root);
	const wt = st.worktree && norm(st.worktree) !== r ? norm(st.worktree) : '';
	const base = (st.base ?? '').replace(/^[^/]+\//, '');
	const ownBranch = st.branch && st.branch !== base ? st.branch : '';
	const windows = [];
	let open = null;
	for (const h of st.history ?? []) {
		const t = Date.parse(h.at);
		// Work (re)starts with a lock or 'active', and also with any step the agent runs while the item was marked waiting
		// (a worktree, a gate…): agents keep working after asking. A planned task ('init ready') is not work yet.
		const who = agentName(h.agent);
		const mine = who === 'claude' || who === 'cli';
		if (mine && (/^(init$|started|resumed|lock|status active)/.test(h.event) || (/^(worktree|gate|phase|set )/.test(h.event) && !/^phase done/.test(h.event)))) open ??= t;
		else if (open && (/^(unlock|status (waiting|blocked|done|ready)|phase done|split)/.test(h.event) || (who && !mine && /^lock/.test(h.event)))) { windows.push([open, t]); open = null; }
	}
	if (open) windows.push([open, Infinity]);
	const created = Date.parse(st.created) || 0;
	return (ev) => (ev.t < created ? 0 : (wt && under(ev.cwd, wt)) || (ownBranch && ev.branch === ownBranch) ? 2 : under(ev.cwd, r) && windows.some(([a, b]) => ev.t >= a && ev.t <= b) ? 1 : 0);
}

// Context size of the Claude Code session working in this folder right now (newest transcript touched in the last 10 min).
// Each step re-reads the whole context, so a long session makes every step of an item expensive.
export function liveContext(root) {
	// Claude Code names the folder after the path it was started in, which may be the real path or not.
	let newest = null;
	for (const key of new Set([path.resolve(root), real(root), process.cwd()].map((p) => p.replace(/[^A-Za-z0-9]/g, '-')))) try {
		const dir = path.join(transcripts(), key);
		for (const f of fs.readdirSync(dir)) {
			if (!f.endsWith('.jsonl')) continue;
			const m = fs.statSync(path.join(dir, f)).mtimeMs;
			if (!newest || m > newest.m) newest = { f: path.join(dir, f), m };
		}
	} catch {}
	if (!newest || Date.now() - newest.m > 10 * 60e3) return 0;
	return transcriptContext(newest.f);
}

// Context of the last model call in a transcript (reads only the file's tail).
export function transcriptContext(file) {
	let size;
	try { size = fs.statSync(file).size; } catch { return 0; }
	const len = Math.min(size, 400000);
	const buf = Buffer.alloc(len);
	const fd = fs.openSync(file, 'r');
	try { fs.readSync(fd, buf, 0, len, size - len); } finally { fs.closeSync(fd); }
	const lines = buf.toString('utf8').split('\n').reverse();
	for (const l of lines) {
		if (!l.includes('"usage"')) continue;
		try {
			const u = JSON.parse(l).message?.usage;
			if (u) return (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0);
		} catch {}
	}
	return 0;
}

export const kfmt = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : `${n}`);
