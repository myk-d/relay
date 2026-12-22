#!/usr/bin/env node
// Scenario runs of a real agent on a demo project, to measure a change to the prompts instead of guessing.
// Each run costs real tokens (about $0.5–3 a scenario), so this is not part of `npm test` or CI.
//   npm run e2e -- [scenario…] [--runs N] [--agent claude] [--compare results/<file>.json] [--keep] [--dry]
// --dry sets each scenario up and runs its checks with no agent: a cheap way to see the checks fail on the starting state.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { files as projectFiles } from './project.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const RELAY = path.join(HERE, '..', '..', 'bin', 'relay.mjs');
const RESULTS = path.join(HERE, 'results');
const ALL = fs.readdirSync(path.join(HERE, 'scenarios')).map((f) => f.replace(/\.mjs$/, ''));

const argv = process.argv.slice(2);
const opt = (name, def) => { const i = argv.indexOf(`--${name}`); return i < 0 ? def : argv.splice(i, 2)[1]; };
const flag = (name) => { const i = argv.indexOf(`--${name}`); return i >= 0 && !!argv.splice(i, 1); };
const runs = Number(opt('runs', 1));
const compare = opt('compare');
const keep = flag('keep');
const dry = flag('dry');
const names = argv.length ? argv : ALL.filter((n) => n !== 'estimate' && !n.endsWith('-bare'));
for (const n of names) if (!ALL.includes(n)) { console.error(`unknown scenario ${n}; have: ${ALL.join(', ')}`); process.exit(1); }

const sh = (cwd, cmd, args, env = {}) => {
	const r = spawnSync(cmd, args, { cwd, encoding: 'utf8', env: { ...process.env, ...env }, shell: false, maxBuffer: 64 << 20 });
	return { ok: r.status === 0, out: (r.stdout ?? '') + (r.stderr ?? '') };
};

// The session's transcript files: the main session first, then its subagents.
function transcriptFiles(sessionId) {
	const base = path.join(os.homedir(), '.claude', 'projects');
	const dir = fs.existsSync(base) && fs.readdirSync(base).map((d) => path.join(base, d)).find((d) => fs.existsSync(path.join(d, `${sessionId}.jsonl`)));
	if (!dir) return [];
	const sub = path.join(dir, sessionId, 'subagents');
	return [path.join(dir, `${sessionId}.jsonl`), ...(fs.existsSync(sub) ? fs.readdirSync(sub).filter((f) => f.endsWith('.jsonl')).map((f) => path.join(sub, f)) : [])];
}

// Shell commands the agent and its subagents ran, for checks such as "it ran the tests".
function transcriptCommands(sessionId) {
	const cmds = [];
	for (const f of transcriptFiles(sessionId)) for (const line of fs.readFileSync(f, 'utf8').split('\n')) {
		if (!line) continue;
		let d; try { d = JSON.parse(line); } catch { continue; }
		for (const c of (d.type === 'assistant' && Array.isArray(d.message?.content) ? d.message.content : [])) if (c.type === 'tool_use' && c.name === 'Bash' && c.input?.command) cmds.push(c.input.command);
	}
	return cmds;
}

// Tokens from the agent's own transcripts: the main session and its subagents, each API call counted once.
function transcriptUsage(sessionId) {
	const files = transcriptFiles(sessionId);
	if (!files.length) return null;
	const read = (f) => {
		const seen = new Map();
		for (const line of fs.readFileSync(f, 'utf8').split('\n')) {
			if (!line) continue;
			let d; try { d = JSON.parse(line); } catch { continue; }
			const u = d.message?.usage;
			if (d.type === 'assistant' && u && d.message.id) seen.set(d.message.id, u);
		}
		const calls = [...seen.values()];
		const ctx = calls.map((u) => (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.input_tokens ?? 0));
		return { calls: calls.length, input: ctx.reduce((a, b) => a + b, 0), output: calls.reduce((a, u) => a + (u.output_tokens ?? 0), 0), peak: Math.max(0, ...ctx), first: ctx[0] ?? 0 };
	};
	const main = read(files[0]);
	const agents = files.slice(1).map(read);
	const sum = (k) => agents.reduce((a, s) => a + s[k], 0);
	return { main, subagents: { count: agents.length, calls: sum('calls'), input: sum('input'), output: sum('output') } };
}

function setup(name, scenario) {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), `relay-e2e-${name}-`));
	const proj = path.join(dir, 'project');
	const env = { RELAY_DIR: path.join(dir, 'home'), RELAY_NO_DASHBOARD: '1' };
	for (const [f, c] of Object.entries({ ...projectFiles, ...scenario.files })) {
		fs.mkdirSync(path.dirname(path.join(proj, f)), { recursive: true });
		fs.writeFileSync(path.join(proj, f), c);
	}
	const git = (...a) => sh(proj, 'git', a);
	git('init', '-q', '-b', 'main');
	git('config', 'user.name', 'e2e');
	git('config', 'user.email', 'e2e@example.com');
	const relay = (...a) => sh(proj, process.execPath, [RELAY, ...a], env);
	const init = relay('init', '--agents', 'claude', '--vcs', 'local', '--tracker', 'none');
	if (!init.ok) throw new Error(`relay init: ${init.out}`);
	// Generated skills call this checkout's CLI, so a run measures the working tree, not a published version.
	const cfgFile = path.join(proj, '.relay', 'config.json');
	const cfg = JSON.parse(fs.readFileSync(cfgFile, 'utf8'));
	cfg.cli = `node "${RELAY}"`;
	fs.writeFileSync(cfgFile, JSON.stringify(cfg, null, '\t'));
	relay('update');
	scenario.setup?.(relay);
	git('add', '-A');
	git('commit', '-qm', 'start');
	// Work already under way when the agent arrives: branches, commits, item state written by an earlier agent.
	scenario.started?.({ relay, git, read: (f) => fs.readFileSync(path.join(proj, f), 'utf8'), write: (f, c) => { fs.mkdirSync(path.dirname(path.join(proj, f)), { recursive: true }); fs.writeFileSync(path.join(proj, f), c); } });
	return { dir, proj, env, relay, git };
}

function runOnce(name, scenario) {
	const { dir, proj, env, relay, git } = setup(name, scenario);
	const tools = 'Bash Read Edit Write Glob Grep Task Agent Skill';
	let session = null, cost = 0, ms = 0;
	const turns = [], replies = [];
	for (const prompt of dry ? [] : scenario.turns) {
		const args = ['-p', prompt, '--permission-mode', 'acceptEdits', '--allowedTools', tools, '--output-format', 'json', ...(session ? ['--resume', session] : [])];
		const t0 = Date.now();
		const r = spawnSync('claude', args, { cwd: proj, encoding: 'utf8', env: { ...process.env, ...env }, maxBuffer: 64 << 20 });
		ms += Date.now() - t0;
		let j = {};
		try { j = JSON.parse(r.stdout); } catch { turns.push({ prompt, error: (r.stderr || r.stdout).slice(0, 400) }); break; }
		session = j.session_id ?? session;
		cost += j.total_cost_usd ?? 0;
		replies.push(j.result ?? '');
		turns.push({ prompt: prompt.slice(0, 60), result: (j.result ?? '').slice(0, 300) });
	}
	const read = (f) => { try { return fs.readFileSync(path.join(proj, f), 'utf8'); } catch { return ''; } };
	const find = (sub, file) => {
		const walk = (d) => (fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : e.name === file ? [d] : [])) : []);
		return walk(path.join(proj, sub))[0] ?? null;
	};
	const ctx = {
		read, find, relay, replies,
		commands: session ? transcriptCommands(session) : [],
		has: (d) => { try { return fs.readdirSync(path.join(proj, d)).join(' '); } catch { return ''; } },
		run: (cmd) => sh(proj, 'sh', ['-c', cmd]),
		git: (...a) => git(...a).out,
		work: (id, f) => read(path.join('.relay', 'work', id, f)),
	};
	let checks;
	try { checks = scenario.checks(ctx).map(([what, ok]) => ({ what, ok: !!ok })); } catch (e) { checks = [{ what: `checks threw: ${e.message}`, ok: false }]; }
	const usage = session ? transcriptUsage(session) : null;
	if (!keep) fs.rmSync(dir, { recursive: true, force: true });
	return { scenario: name, reference: !!scenario.reference, passed: checks.every((c) => c.ok), checks, cost: +cost.toFixed(2), minutes: +(ms / 60000).toFixed(1), usage, turns, dir: keep ? proj : undefined };
}

const k = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : `${Math.round(n / 1e3)}k`);
const out = [];
for (const name of names) {
	const scenario = (await import(path.join(HERE, 'scenarios', `${name}.mjs`))).default;
	for (let i = 0; i < runs; i++) {
		process.stdout.write(`${name}${runs > 1 ? ` #${i + 1}` : ''}: ${scenario.about} … `);
		const r = runOnce(name, scenario);
		out.push(r);
		const u = r.usage;
		console.log(`${r.passed ? 'PASS' : r.reference ? 'MISS (baseline)' : 'FAIL'} · $${r.cost} · ${r.minutes} min${u ? ` · main ${u.main.calls} calls, ${k(u.main.input)} in (peak ${k(u.main.peak)}) · ${u.subagents.count} subagents ${k(u.subagents.input)} in` : ''}`);
		for (const c of r.checks) if (!c.ok) console.log(`   ✗ ${c.what}`);
		if (r.dir) console.log(`   kept: ${r.dir}`);
	}
}

// Averages per scenario, and the change against an earlier results file.
const avg = (rs, f) => rs.reduce((a, r) => a + (f(r) ?? 0), 0) / rs.length;
const summary = Object.fromEntries(names.map((n) => {
	const rs = out.filter((r) => r.scenario === n);
	return [n, { runs: rs.length, passed: rs.filter((r) => r.passed).length, cost: avg(rs, (r) => r.cost), mainCalls: avg(rs, (r) => r.usage?.main.calls), mainInput: avg(rs, (r) => r.usage?.main.input), subInput: avg(rs, (r) => r.usage?.subagents.input), output: avg(rs, (r) => (r.usage?.main.output ?? 0) + (r.usage?.subagents.output ?? 0)) }];
}));
fs.mkdirSync(RESULTS, { recursive: true });
const file = path.join(RESULTS, `${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}.json`);
const rev = sh(path.join(HERE, '..', '..'), 'git', ['rev-parse', '--short', 'HEAD']).out.trim();
fs.writeFileSync(file, JSON.stringify({ rev, dirty: !!sh(path.join(HERE, '..', '..'), 'git', ['status', '--porcelain']).out.trim(), summary, runs: out }, null, 2));
console.log(`\n→ ${path.relative(process.cwd(), file)}`);
if (compare) {
	const before = JSON.parse(fs.readFileSync(compare, 'utf8')).summary;
	const pct = (a, b) => (b ? `${a >= b ? '+' : ''}${Math.round(((a - b) / b) * 100)}%` : '—');
	console.log('\nscenario   main calls       main input          subagents input     cost');
	for (const [n, s] of Object.entries(summary)) {
		const b = before[n];
		if (!b) continue;
		console.log(`${n.padEnd(10)} ${`${s.mainCalls.toFixed(0)} (${pct(s.mainCalls, b.mainCalls)})`.padEnd(16)} ${`${k(s.mainInput)} (${pct(s.mainInput, b.mainInput)})`.padEnd(19)} ${`${k(s.subInput)} (${pct(s.subInput, b.subInput)})`.padEnd(19)} $${s.cost.toFixed(2)} (${pct(s.cost, b.cost)})`);
	}
}
// Baselines without Relay (`*-bare`) are expected to miss what only Relay carries: reported, never failing the run.
process.exit(out.every((r) => r.passed || r.reference) ? 0 : 1);
