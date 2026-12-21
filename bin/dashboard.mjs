// relay dashboard — a local, read-only board of Relay work items across projects, with Claude Code tokens.
// No dependencies. Listens on 127.0.0.1 only; writes only status changes and answers the user makes on the board.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { execFile, spawn, spawnSync } from 'node:child_process';
import * as usage from './usage.mjs';

const STALE_MIN = 30;
const DONE_DAYS = 14;
const USAGE_DAYS = 7;
const relayDir = () => process.env.RELAY_DIR ?? path.join(os.homedir(), '.relay');
const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));

function registry() {
	try { return readJson(path.join(relayDir(), 'projects.json')).projects ?? {}; } catch { return {}; }
}

// An item's folders: its own files travel with its branch (in its worktree when it has one); state and gate stay here.
function itemDirs(root, id) {
	const local = path.join(root, '.relay', 'work', id);
	let wt = null;
	try { wt = JSON.parse(fs.readFileSync(path.join(local, 'state.json'), 'utf8')).worktree; } catch {}
	const there = wt ? path.join(wt, '.relay', 'work', id) : null;
	return there && there !== local && fs.existsSync(there) ? [there, local] : [local];
}
const findItemFile = (root, id, name) => itemDirs(root, id).map((d) => path.join(d, name)).find((f) => fs.existsSync(f)) ?? null;

// First line of a handoff section, for the card.
function handoffLine(text, name) {
	const m = text.match(new RegExp(`^## ${name}[^\\n]*\\n([\\s\\S]*?)(?=^## |(?![\\s\\S]))`, 'm'));
	return m ? (m[1].split('\n').map((l) => l.replace(/^[-*\d.)\s]+/, '').trim()).find((l) => l && !l.startsWith('<!--') && !/^\(.*\)$/.test(l)) ?? '') : '';
}

function column(st, stale) {
	if (st.status === 'done') return 'done';
	if (st.status === 'waiting' || st.status === 'blocked') return 'you';
	if (st.status === 'ready') return 'ready';
	if (stale) return 'paused';
	if (['discover', 'design', 'spec'].includes(st.phase)) return 'define';
	return st.phase; // plan, build, verify, ship
}

export function buildState() {
	const now = Date.now();
	const dayStart = new Date().setHours(0, 0, 0, 0);
	const since = Math.min(dayStart, now - USAGE_DAYS * 864e5);
	let events = [];
	try { events = usage.readUsage(since); } catch {}
	const projects = [];
	const items = [];
	const claimed = new Set();
	for (const [root, p] of Object.entries(registry())) {
		const work = path.join(root, '.relay', 'work');
		if (!fs.existsSync(path.join(root, '.relay'))) continue;
		const proj = { root, name: p.name ?? path.basename(root), today: usage.zero(), week: usage.zero(), items: 0 };
		const r = usage.norm(root);
		const wts = usage.norm(p.worktrees);
		let ids = [];
		try { ids = fs.readdirSync(work); } catch {}
		for (const id of ids) {
			let st;
			try { st = readJson(path.join(work, id, 'state.json')); } catch { continue; }
			const updated = Date.parse(st.updated ?? st.created) || 0;
			if (st.status === 'done' && now - updated > DONE_DAYS * 864e5) continue;
			let handoff = '';
			// The handoff travels with the item's branch: in its worktree when it has one.
			for (const d of [st.worktree && path.join(st.worktree, '.relay', 'work', id), path.join(work, id)].filter(Boolean)) { try { handoff = fs.readFileSync(path.join(d, 'handoff.md'), 'utf8'); break; } catch {} }
			const lockAge = st.lock ? (now - Date.parse(st.lock.at)) / 6e4 : null;
			const stale = st.status === 'active' && (lockAge === null ? (now - updated) / 6e4 > STALE_MIN : lockAge > STALE_MIN);
			const mine = usage.matcher(st, root);
			const tok = usage.zero();
			for (const ev of events) if (mine(ev)) { usage.add(tok, ev); claimed.add(ev.id); }
			const last = st.history?.at(-1);
			items.push({
				project: proj.name, root, id: st.id, title: st.title, track: st.track, phase: st.phase, status: st.status,
				col: column(st, stale), stale, lockAgent: st.lock?.agent ?? null, lockAge,
				reason: st.waiting ?? null, lastEvent: last ? `${last.agent && last.agent !== 'cli' ? last.agent + ': ' : ''}${last.event}` : '',
				summary: handoffLine(handoff, 'Summary'), next: handoffLine(handoff, 'Next'), answered: /^ANSWER \(/m.test(handoff),
				branch: st.branch, pr: st.pr ?? null, gate: st.gate ? { pass: st.gate.pass, summary: st.gate.summary } : null,
				feature: st.feature, parent: st.parent, children: st.children ?? [],
				risky: st.signals ? [...st.signals.riskyFiles, ...st.signals.riskyWords].length : 0,
				updated, tokens: tok.input + tok.output, agents: [...new Set((st.history ?? []).map((h) => usage.agentName(h.agent)).filter((a) => a && a !== 'cli' && a !== 'user'))],
			});
			proj.items++;
		}
		for (const ev of events) {
			if (!(ev.cwd === r || ev.cwd.startsWith(r + '/') || (wts && (ev.cwd === wts || ev.cwd.startsWith(wts + '/'))))) continue;
			if (ev.t >= dayStart) usage.add(proj.today, ev);
			usage.add(proj.week, ev);
		}
		projects.push(proj);
	}
	const totals = { today: usage.zero(), week: usage.zero(), unattributed: usage.zero() };
	for (const ev of events) {
		if (ev.t >= dayStart) usage.add(totals.today, ev);
		usage.add(totals.week, ev);
		if (!claimed.has(ev.id)) usage.add(totals.unattributed, ev);
	}
	const sum = (u) => ({ io: u.input + u.output, cache: u.cacheRead, byModel: Object.fromEntries(Object.entries(u.byModel).map(([m, v]) => [m, v.input + v.output])) });
	return {
		now, staleMin: STALE_MIN, doneDays: DONE_DAYS,
		projects: projects.map((p) => ({ ...p, today: sum(p.today), week: sum(p.week) })),
		items,
		totals: { today: sum(totals.today), week: sum(totals.week), unattributed: sum(totals.unattributed) },
	};
}

const send = (res, code, type, body) => { res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }); res.end(body); };

// ---------- actions ----------
// Same-origin only (Host above, Origin here, JSON body). State changes go through the CLI, which is the only writer of state.json.
const BIN = path.join(path.dirname(fileURLToPath(import.meta.url)), 'relay.mjs');
const ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
function body(req) {
	return new Promise((resolve, reject) => {
		let b = '';
		req.on('data', (c) => { b += c; if (b.length > 20000) { reject(new Error('too large')); req.destroy(); } });
		req.on('end', () => { try { resolve(JSON.parse(b || '{}')); } catch { reject(new Error('bad json')); } });
	});
}
async function action(req, res, name, hosts) {
	if (!hosts.has((req.headers.origin ?? '').replace(/^https?:\/\//, '')) || !/^application\/json/.test(req.headers['content-type'] ?? '')) return send(res, 403, 'text/plain', 'forbidden');
	let b;
	try { b = await body(req); } catch (e) { return send(res, 400, 'text/plain', e.message); }
	const root = b.root ?? '';
	if (!registry()[root] || !ID.test(b.id ?? '')) return send(res, 400, 'text/plain', 'unknown item');
	const cli = (...a) => spawnSync(process.execPath, [BIN, ...a], { cwd: root, encoding: 'utf8', timeout: 10000 });
	let r;
	if (name === 'status') {
		if (!['ready', 'active', 'waiting', 'blocked', 'done'].includes(b.status)) return send(res, 400, 'text/plain', 'bad status');
		r = cli('state', b.id, 'status', b.status, '--reason', String(b.reason ?? 'set in the dashboard').slice(0, 200), '--agent', 'user');
	} else if (name === 'answer') {
		const text = String(b.text ?? '').replace(/\r/g, '').trim().slice(0, 2000);
		if (!text) return send(res, 400, 'text/plain', 'empty answer');
		const f = findItemFile(root, b.id, 'handoff.md');
		if (!f) return send(res, 404, 'text/plain', 'no handoff');
		const line = `ANSWER (${new Date().toISOString().slice(0, 16).replace('T', ' ')}, from the user): ${text.replace(/\n+/g, ' / ')}`;
		const h = fs.readFileSync(f, 'utf8');
		fs.writeFileSync(f, /^## Next[^\n]*\n/m.test(h) ? h.replace(/^(## Next[^\n]*\n)/m, `$1${line}\n`) : `${h.replace(/\n*$/, '\n')}\n## Next\n${line}\n`);
		r = cli('state', b.id, 'log', 'user answered in the dashboard', '--agent', 'user');
	} else return send(res, 404, 'text/plain', 'unknown action');
	if (r.status !== 0) return send(res, 400, 'text/plain', (r.stderr || r.stdout).trim().slice(0, 300));
	send(res, 200, 'application/json', JSON.stringify({ ok: true, out: r.stdout.trim() }));
}

// Is a Relay dashboard answering on this port? (Not just any server: it must return Relay's state.)
function probe(port) {
	return new Promise((resolve) => {
		const req = http.get({ host: '127.0.0.1', port, path: '/api/state', headers: { host: `localhost:${port}` }, timeout: 4000 }, (res) => {
			let b = '';
			res.on('data', (c) => { b += c; });
			res.on('end', () => { try { const j = JSON.parse(b); resolve(Array.isArray(j.items) && Array.isArray(j.projects)); } catch { resolve(false); } });
		});
		req.on('error', () => resolve(false));
		req.on('timeout', () => { req.destroy(); resolve(false); });
	});
}
// The browser is opened automatically only the first time the dashboard starts on this machine. Later restarts
// (after a reboot, say) leave it to the tab that is usually still open: it reconnects by itself.
const openedFile = () => path.join(relayDir(), 'dashboard.json');
function firstOpen() {
	if (fs.existsSync(openedFile())) return false;
	try { fs.mkdirSync(relayDir(), { recursive: true }); fs.writeFileSync(openedFile(), JSON.stringify({ firstOpened: new Date().toISOString() })); } catch {}
	return true;
}

function openBrowser(url) {
	const [cmd, args] = process.platform === 'darwin' ? ['open', [url]] : process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : ['xdg-open', [url]];
	try { spawn(cmd, args, { stdio: 'ignore', detached: true }).unref(); } catch {}
}

// For skills, when work on an item starts: one dashboard for all projects. Already running → nothing;
// not running → start it detached (it outlives the agent's session) and open the browser once.
export async function ensureDashboard({ port = 4318, open = true } = {}) {
	const url = `http://localhost:${port}`;
	if (await probe(port)) return `dashboard: already running → ${url}`;
	// From the home folder: a long-lived process must not hold a project folder (Windows can't delete or move it then).
	spawn(process.execPath, [BIN, 'dashboard', '--port', String(port)], { cwd: os.homedir(), detached: true, stdio: 'ignore', windowsHide: true }).unref();
	for (let i = 0; i < 60; i++) {
		await new Promise((r) => setTimeout(r, 150));
		if (await probe(port)) {
			if (open && firstOpen()) { openBrowser(url); return `dashboard: started and opened → ${url}`; }
			return `dashboard: started → ${url} (an open tab reconnects by itself)`;
		}
	}
	return `dashboard: port ${port} is busy or it did not start — skipped`;
}

export function startDashboard({ port = 4318, open = false }) {
	const html = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dashboard', 'index.html');
	const hosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`]);
	const server = http.createServer((req, res) => {
		// Only pages from this host may read it (no DNS rebinding from other sites).
		if (!hosts.has(req.headers.host ?? '')) return send(res, 403, 'text/plain', 'forbidden');
		const url = new URL(req.url, `http://${req.headers.host}`);
		try {
			if (url.pathname === '/') return send(res, 200, 'text/html; charset=utf-8', fs.readFileSync(html));
			if (url.pathname === '/api/state') return send(res, 200, 'application/json', JSON.stringify(buildState()));
			if (req.method === 'POST' && url.pathname.startsWith('/api/action/')) return action(req, res, url.pathname.slice(12), hosts);
			// The files of one work item (handoff, plan, gate, reviews…), for the item's tabs.
			if (url.pathname === '/api/files' || url.pathname === '/api/file') {
				const root = url.searchParams.get('root') ?? '';
				const id = url.searchParams.get('id') ?? '';
				if (!registry()[root] || !/^[A-Za-z0-9][\w.-]*$/.test(id)) return send(res, 404, 'text/plain', 'not found');
				if (url.pathname === '/api/files') {
					const names = [...new Set(itemDirs(root, id).flatMap((d) => (fs.existsSync(d) ? fs.readdirSync(d) : [])).filter((f) => /^[\w.-]+\.md$/.test(f)))];
					names.sort((a, b) => (a === 'handoff.md' ? -1 : b === 'handoff.md' ? 1 : a.localeCompare(b)));
					return send(res, 200, 'application/json', JSON.stringify(names));
				}
				const name = url.searchParams.get('name') ?? '';
				if (!/^[\w.-]+\.md$/.test(name)) return send(res, 404, 'text/plain', 'not found');
				const f = findItemFile(root, id, name);
				return f ? send(res, 200, 'text/plain; charset=utf-8', fs.readFileSync(f)) : send(res, 404, 'text/plain', 'not found');
			}
			if (url.pathname === '/api/handoff') {
				const root = url.searchParams.get('root') ?? '';
				const id = url.searchParams.get('id') ?? '';
				if (!registry()[root] || !/^[A-Za-z0-9][\w.-]*$/.test(id)) return send(res, 404, 'text/plain', 'not found');
				const f = findItemFile(root, id, 'handoff.md');
				return f ? send(res, 200, 'text/plain; charset=utf-8', fs.readFileSync(f)) : send(res, 404, 'text/plain', 'not found');
			}
			send(res, 404, 'text/plain', 'not found');
		} catch (e) { send(res, 500, 'text/plain', e.message); }
	});
	server.on('error', (e) => { console.error(e.code === 'EADDRINUSE' ? `relay: port ${port} is busy — already running? (--port N)` : `relay: ${e.message}`); process.exit(1); });
	server.listen(port, '127.0.0.1', () => {
		const url = `http://localhost:${port}`;
		try { fs.mkdirSync(relayDir(), { recursive: true }); fs.writeFileSync(path.join(relayDir(), `dashboard-${port}.pid`), String(process.pid)); } catch {}
		console.log(`relay dashboard → ${url}  (${Object.keys(registry()).length} project(s); Ctrl+C to stop)`);
		if (open) {
			const [cmd, args] = process.platform === 'darwin' ? ['open', [url]] : process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : ['xdg-open', [url]];
			execFile(cmd, args, () => {});
		}
	});
	return server;
}
