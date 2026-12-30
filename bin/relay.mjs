#!/usr/bin/env node
// relay — generates agent skills for a project and owns the deterministic parts of the workflow:
// work-item state, phase transitions, the check gate, track signals and worktrees.
// No dependencies. Node >= 18. Linux, macOS, Windows.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as usage from './usage.mjs';
import { cmdEstimate } from './estimate.mjs';

const HOME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BIN = path.join(HOME, 'bin', 'relay.mjs');
const { version: VERSION, name: PKG } = JSON.parse(fs.readFileSync(path.join(HOME, 'package.json'), 'utf8'));
const slash = (p) => p.split(path.sep).join('/');

// Where each agent reads project skills and (if it has them) subagent definitions.
// Several agents share the open `.agents/skills` location, so they share one target.
const TARGETS = {
	claude: { skills: '.claude/skills', roles: '.claude/agents', label: 'Claude Code' },
	agents: { skills: '.agents/skills', roles: null, label: 'Codex, Antigravity' },
};
// Codex, Antigravity, Gemini CLI, Cursor and Copilot all read project skills from .agents/skills (the open SKILL.md standard).
const AGENT_TARGET = { claude: 'claude', codex: 'agents', antigravity: 'agents', gemini: 'agents', cursor: 'agents', copilot: 'agents' };
const TRACKERS = ['none', 'github', 'gitlab', 'jira', 'linear', 'azure', 'private'];
const VCSES = ['github', 'gitlab', 'azure', 'local'];

const TRACKS = {
	quick: ['plan', 'build', 'verify', 'ship', 'done'],
	standard: ['spec', 'plan', 'build', 'verify', 'ship', 'done'],
	full: ['discover', 'design', 'plan', 'build', 'verify', 'ship', 'done'],
};
const STATUSES = ['ready', 'active', 'waiting', 'blocked', 'done']; // ready = planned, nobody on it yet
const LOCK_MINUTES = 30;

// ---------- utils ----------
const expand = (p) => (p.startsWith('~') ? path.join(os.homedir(), p.slice(1)) : p);
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex').slice(0, 16);
const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const exists = (f) => fs.existsSync(f);
const write = (f, s) => (fs.mkdirSync(path.dirname(f), { recursive: true }), fs.writeFileSync(f, s));
const writeJson = (f, o) => write(f, JSON.stringify(o, null, '\t') + '\n');
class RelayError extends Error {}
const die = (msg) => { throw new RelayError(msg); };
const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
const merge = (a, b) => {
	if (!isObj(a) || !isObj(b)) return b === undefined ? a : b;
	const out = { ...a };
	for (const [k, v] of Object.entries(b)) out[k] = merge(a[k], v);
	return out;
};
const get = (obj, key) => (key === '.' ? (obj && '.' in obj ? obj['.'] : obj) : key.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj));
const truthy = (v) => (Array.isArray(v) ? v.length > 0 : isObj(v) ? Object.keys(v).length > 0 : !!v);
const fmt = (v) => (Array.isArray(v) ? v.map((x) => (typeof x === 'string' ? `\`${x}\`` : JSON.stringify(x))).join(', ') : v ?? '');
const now = () => new Date().toISOString();
const git = (cwd, args, opts = {}) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...opts }).trim();
const tryGit = (cwd, args) => { try { return git(cwd, args); } catch { return null; } };
const validId = (id) => (/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(id ?? '') ? id : die(`invalid work item id "${id}" (letters, digits, . _ -)`));

function globToRegex(g) {
	let re = '';
	for (let i = 0; i < g.length; i++) {
		const c = g[i];
		if (c === '*' && g[i + 1] === '*') { re += g[i + 2] === '/' ? '(?:.*/)?' : '.*'; i += g[i + 2] === '/' ? 2 : 1; }
		else if (c === '*') re += '[^/]*';
		else if (c === '?') re += '[^/]';
		else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
	}
	return new RegExp(`^${re}$`, 'i');
}
const matchesAny = (rel, globs) => globs.some((g) => globToRegex(g).test(rel));

// ---------- template renderer ----------
// {{a.b}} value · {{#a}}…{{/a}} if set · {{^a}}…{{/a}} if not set · {{#each a}}…{{.}}…{{/each}} loop
// {{> tracker/name}} partial from adapters/trackers/<tracker.type>/name.md (vcs/ likewise, shared/ from core/shared)
function render(tpl, ctx, root = ctx, depth = 0) {
	if (depth > 20) throw new Error('template nesting too deep');
	tpl = tpl.replace(/\{\{>\s*([\w./-]+)\s*\}\}/g, (_, name) => {
		const [kind, file] = name.split('/');
		const dir = kind === 'tracker' ? path.join(HOME, 'adapters', 'trackers', root.tracker.type)
			: kind === 'vcs' ? path.join(HOME, 'adapters', 'vcs', root.vcs.type)
			: path.join(HOME, 'core', kind);
		const f = path.join(dir, `${file}.md`);
		if (!exists(f)) throw new Error(`partial not found: ${name} (${f})`);
		return render(fs.readFileSync(f, 'utf8'), ctx, root, depth + 1);
	});
	tpl = tpl.replace(/\{\{#each ([\w.]+)\}\}([\s\S]*?)\{\{\/each\}\}/g, (_, key, body) =>
		(get(ctx, key) ?? get(root, key) ?? [])
			.map((item) => render(body, isObj(item) ? { ...root, ...item, '.': item } : { ...root, '.': item }, root, depth + 1))
			.join(''),
	);
	tpl = tpl.replace(/\{\{([#^])([\w.]+)\}\}([\s\S]*?)\{\{\/\2\}\}/g, (_, op, key, body) => {
		const v = get(ctx, key) ?? get(root, key);
		return (op === '#') === truthy(v) ? render(body, ctx, root, depth + 1) : '';
	});
	return tpl.replace(/\{\{([\w.]+)\}\}/g, (m, key) => {
		const v = get(ctx, key) ?? get(root, key);
		if (v === undefined) throw new Error(`missing config value: ${key}`);
		return fmt(v);
	});
}

// ---------- project ----------
function projectRoot(dir) {
	return tryGit(dir, ['rev-parse', '--show-toplevel']) ?? path.resolve(dir);
}
// The main checkout, also when called from inside a worktree: state and config always live there.
function mainCheckout(dir) {
	const common = tryGit(dir, ['rev-parse', '--path-format=absolute', '--git-common-dir']);
	if (common && path.basename(common) === '.git') return path.dirname(common);
	return projectRoot(dir);
}
const configFile = (root) => path.join(root, '.relay', 'config.json');
function loadConfig(root) {
	const f = configFile(root);
	if (!exists(f)) die(`no ${f}. Run \`relay init\` in this project (see INSTALL.md).`);
	const local = path.join(root, '.relay', 'local.json'); // per-machine settings, never committed
	const cfg = merge(merge(readJson(path.join(HOME, 'core', 'defaults.json')), readJson(f)), exists(local) ? readJson(local) : {});
	const repo = path.basename(root);
	// The generated files name the CLI. Committed for the whole team, they can't hold this machine's path: they pin the
	// npm package at this version. Kept local, they use this checkout directly (no npx start-up). `cli` overrides both.
	cfg.relay = { version: VERSION, cmd: cfg.cli || (cfg.git.commitRelayFiles ? `npx -y ${PKG}@${VERSION}` : `node ${slash(BIN)}`) };
	cfg.repoName = repo;
	// Work items' files go to git with the code where Relay's files do: a repo that keeps Relay local keeps them local too.
	cfg.git.commitWork = cfg.git.commitWork ?? cfg.git.commitRelayFiles;
	cfg.paths.worktreesAbs = cfg.git.worktrees ? slash(path.resolve(root, expand(cfg.paths.worktrees.replaceAll('{repo}', repo)))) : null;
	cfg.vcs.pr = cfg.vcs.type !== 'local';
	cfg.ask = Object.fromEntries(Object.entries(cfg.checkpoints).map(([k, v]) => [k, v !== 'auto']));
	cfg.ask.pr = true; // opening a PR always waits for the user: they may want a visual check, a review or just to read the code first
	const roleDefs = readJson(path.join(HOME, 'core', 'roles.json'));
	// Project extensions: .relay/roles/<name>.md (a new agent, or one that replaces a core agent's card) and
	// .relay/workflows/<name>.md (a new command relay-<name>). Front matter: description, tier.
	cfg.ext = { roles: readExtensions(root, 'roles'), workflows: readExtensions(root, 'workflows') };
	for (const r of cfg.ext.roles) roleDefs[r.name] = { tier: r.tier ?? roleDefs[r.name]?.tier ?? 'medium', default: 'on', description: r.description ?? roleDefs[r.name]?.description ?? `Project agent ${r.name}.` };
	cfg.roleDefs = roleDefs;
	const names = Object.keys(roleDefs);
	cfg.roleList = names.map((name, i) => ({ name, mode: cfg.roles[name]?.mode ?? roleDefs[name].default, last: i === names.length - 1 }));
	cfg.docs = { separate: cfg.git.docFlow === 'separate' };
	cfg.autonomy.tracksText = cfg.autonomy.tracks.join(' or ');
	return cfg;
}
function readExtensions(root, kind) {
	const dir = path.join(root, '.relay', kind);
	if (!exists(dir)) return [];
	return fs.readdirSync(dir).filter((f) => /^[a-z0-9][a-z0-9-]{0,40}\.md$/.test(f)).map((f) => {
		const text = fs.readFileSync(path.join(dir, f), 'utf8');
		const fm = text.match(/^---\n([\s\S]*?)\n---\n?/);
		const meta = Object.fromEntries((fm?.[1] ?? '').split('\n').map((l) => l.match(/^(\w+):\s*(.*)$/)).filter(Boolean).map((m) => [m[1], m[2].trim()]));
		return { name: f.slice(0, -3), file: f, description: meta.description, tier: meta.tier, body: fm ? text.slice(fm[0].length) : text };
	});
}
const CARD_LINES = 40;
const workDir = (root, id) => path.join(root, '.relay', 'work', validId(id));
const stateFile = (root, id) => path.join(workDir(root, id), 'state.json');
// The item's own files (handoff, reviews, QA) travel with its branch: in its worktree when it has one, committed with
// the code. state.json and gate.md stay in the main checkout, local.
const WORK_LOCAL = ['state.json', 'gate.md'];
const itemDir = (root, st) => { const w = st?.worktree ? path.join(st.worktree, '.relay', 'work', st.id) : null; return w && exists(w) ? w : workDir(root, st.id); };
// When an agent picked the item up; until then it was only planned.
const begunAt = (st) => (st.history ?? []).find((x) => /^(started|resumed|lock|status active)/.test(x.event))?.at ?? st.created;
const isWorkFile = (f) => f.startsWith('.relay/work/');
function loadState(root, id) {
	const f = stateFile(root, id);
	if (!exists(f)) die(`no state for "${id}". Start it with \`relay state ${id} init --title "…"\`.`);
	return readJson(f);
}
function saveState(root, st, event, agent) {
	st.updated = now();
	// Skills often call the CLI without --agent, and waiting drops the lock: fall back to the last agent that worked on it.
	const who = agent ?? st.lock?.agent ?? st.lastAgent ?? 'cli';
	if (!['cli', 'user'].includes(who)) st.lastAgent = who;
	if (event) st.history.push({ at: st.updated, agent: who, event });
	if (st.history.length > 200) st.history = st.history.slice(-200);
	writeJson(stateFile(root, st.id), st);
	// The committed handoff carries track and phase, so another machine can rebuild the state from it.
	// Not once the item is done: its last commit is already made, and the handoff there must stay as committed.
	const hf = path.join(itemDir(root, st), 'handoff.md');
	if (st.phase !== 'done' && exists(hf)) {
		const mark = `<!-- relay: track ${st.track} · phase ${st.phase} -->`;
		const text = fs.readFileSync(hf, 'utf8');
		if (!text.includes(mark)) write(hf, /<!-- relay: track \w+ · phase \w+ -->/.test(text) ? text.replace(/<!-- relay: track \w+ · phase \w+ -->/, mark) : text.replace(/^(# .*\n)/, `$1${mark}\n`));
	}
}

// ---------- generation ----------
const banner = (s) => s.replace(/^(---\n[\s\S]*?\n---\n)/, `$1<!-- generated by relay ${VERSION} from .relay/config.json; change the config, not this file -->\n`);

function targetsOf(cfg) {
	const out = new Set();
	for (const a of cfg.agents) out.add(AGENT_TARGET[a] ?? die(`unknown agent "${a}". Known: ${Object.keys(AGENT_TARGET).join(', ')}`));
	return [...out];
}

function listFiles(dir, prefix = '') {
	return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? listFiles(path.join(dir, e.name), `${prefix}${e.name}/`) : [`${prefix}${e.name}`]));
}

// Builds the list of files to generate: { rel, content }
function plan(root) {
	const cfg = loadConfig(root);
	const out = [];
	const skillsDir = path.join(HOME, 'core', 'skills');
	for (const target of targetsOf(cfg)) {
		const t = TARGETS[target];
		const ctx = { ...cfg, target, subagents: !!t.roles, delegated: !!t.roles && cfg.taskSubagent, skillsPath: t.skills, largeModel: cfg.models[target]?.large ?? 'large', builderModel: cfg.models[target]?.[cfg.builderTier] ?? cfg.builderTier };
		for (const skill of fs.readdirSync(skillsDir)) {
			for (const f of listFiles(path.join(skillsDir, skill))) {
				const body = render(fs.readFileSync(path.join(skillsDir, skill, f), 'utf8'), ctx);
				out.push({ rel: `${t.skills}/${skill}/${f}`, content: f === 'SKILL.md' ? banner(body) : body });
			}
			// Shared references every skill links to, rendered next to it so any agent can open them by relative path.
			for (const shared of ['protocol', 'tracks']) out.push({ rel: `${t.skills}/${skill}/${shared}.md`, content: render(fs.readFileSync(path.join(HOME, 'core', 'shared', `${shared}.md`), 'utf8'), ctx) });
			out.push({ rel: `${t.skills}/${skill}/tracker.md`, content: render(fs.readFileSync(path.join(HOME, 'adapters', 'trackers', cfg.tracker.type, 'tracker.md'), 'utf8'), ctx) });
			out.push({ rel: `${t.skills}/${skill}/vcs.md`, content: render(fs.readFileSync(path.join(HOME, 'adapters', 'vcs', cfg.vcs.type, 'vcs.md'), 'utf8'), ctx) });
		}
		// Project agents: their card sits with the core cards (a same-named one replaces it for this project).
		for (const r of cfg.ext.roles) out.push({ rel: `${t.skills}/relay-task/roles/${r.name}.md`, content: render(r.body, ctx) });
		// Project workflows: each becomes a skill relay-<name> with the same shared references as the core skills.
		for (const w of cfg.ext.workflows) {
			const skill = `relay-${w.name}`;
			if (fs.existsSync(path.join(skillsDir, skill))) { console.log(`  skip   workflow ${w.file}: relay-${w.name} is a core command`); continue; }
			const desc = (w.description ?? `Project workflow ${w.name}.`).replace(/\n/g, ' ');
			out.push({ rel: `${t.skills}/${skill}/SKILL.md`, content: banner(`---\nname: ${skill}\ndescription: ${desc}\n---\n\n**Language:** replies in ${cfg.language.replies}. **CLI:** \`${cfg.relay.cmd}\`, written \`relay\` below: always run the full command. Agents: [roles](../relay-task/roles).\n\n${render(w.body, ctx)}`) });
			for (const shared of ['protocol', 'tracks']) out.push({ rel: `${t.skills}/${skill}/${shared}.md`, content: render(fs.readFileSync(path.join(HOME, 'core', 'shared', `${shared}.md`), 'utf8'), ctx) });
			out.push({ rel: `${t.skills}/${skill}/tracker.md`, content: render(fs.readFileSync(path.join(HOME, 'adapters', 'trackers', cfg.tracker.type, 'tracker.md'), 'utf8'), ctx) });
			out.push({ rel: `${t.skills}/${skill}/vcs.md`, content: render(fs.readFileSync(path.join(HOME, 'adapters', 'vcs', cfg.vcs.type, 'vcs.md'), 'utf8'), ctx) });
		}
		if (t.roles) {
			const tpl = fs.readFileSync(path.join(HOME, 'core', 'shared', 'subagent.md'), 'utf8');
			for (const { name, mode } of cfg.roleList) {
				if (mode === 'off') continue;
				const def = cfg.roleDefs[name];
				const tier = cfg.roles[name]?.tier ?? def.tier;
				const rctx = { ...ctx, roleName: name, roleDescription: def.description, roleModel: cfg.models[target]?.[tier] ?? tier };
				out.push({ rel: `${t.roles}/relay-${name}.md`, content: banner(render(tpl, rctx)) });
			}
			// Build and gate of each task in a fresh context, so a session that does several tasks stays small.
			// Builder model: the configured tier (default medium); a hard task can be launched on the large one.
			if (cfg.taskSubagent) out.push({ rel: `${t.roles}/relay-builder.md`, content: banner(render(fs.readFileSync(path.join(HOME, 'core', 'shared', 'builder.md'), 'utf8'), ctx)) });
		}
	}
	return { cfg, out: dedupe(out) };
}
// A later entry for the same path wins (a project card over a core one).
const dedupe = (out) => [...new Map(out.map((o) => [o.rel, o])).values()];

// Projects that use Relay on this machine, for the dashboard: ~/.relay/projects.json (outside every repo).
const relayDir = () => process.env.RELAY_DIR ?? path.join(os.homedir(), '.relay');
function registerProject(root, cfg) {
	const f = path.join(relayDir(), 'projects.json');
	let reg = { projects: {} };
	try { reg = readJson(f); } catch {}
	const key = slash(root);
	const entry = { name: cfg.repoName, worktrees: cfg.paths.worktreesAbs };
	if (reg.projects[key]?.name === entry.name && reg.projects[key]?.worktrees === entry.worktrees) return;
	reg.projects[key] = { ...entry, at: now() };
	try { writeJson(f, reg); } catch {}
}

// The generated text each file was last written from, so an update can merge Relay's changes into a file the user edited.
// Local (.relay/base); in a repo that commits Relay's files, git history is the fallback on other machines.
const baseFile = (root, rel) => path.join(root, '.relay', 'base', rel);
function saveBase(root, rel, content) {
	const f = baseFile(root, rel);
	if (!exists(f) || fs.readFileSync(f, 'utf8') !== content) write(f, content);
}
function baseOf(root, rel, hash) {
	const f = baseFile(root, rel);
	if (exists(f)) { const t = fs.readFileSync(f, 'utf8'); if (sha(t) === hash) return t; }
	for (const c of (tryGit(root, ['log', '--format=%H', '-n', '30', '--', rel]) ?? '').split('\n').filter(Boolean)) {
		const t = spawnSync('git', ['show', `${c}:${rel}`], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 24 });
		if (t.status === 0 && sha(t.stdout) === hash) return t.stdout;
	}
	return null;
}
function merge3(mine, base, theirs) {
	const d = fs.mkdtempSync(path.join(os.tmpdir(), 'relay-merge-'));
	try {
		const [a, b, c] = ['mine', 'base', 'theirs'].map((n, i) => { const f = path.join(d, n); fs.writeFileSync(f, [mine, base, theirs][i]); return f; });
		const r = spawnSync('git', ['merge-file', '-p', a, b, c], { encoding: 'utf8', maxBuffer: 1 << 24 });
		return { ok: r.status === 0, text: r.stdout };
	} finally { fs.rmSync(d, { recursive: true, force: true }); }
}

function cmdUpdate(args) {
	const root = mainCheckout(args.project ?? process.cwd());
	const { cfg, out } = plan(root);
	registerProject(root, cfg);
	// Agent cards and descriptions stay short so extensions don't eat the savings.
	for (const o of out) if (/\/relay-task\/roles\/[^/]+\.md$/.test(o.rel) && o.content.split('\n').length > CARD_LINES + 1) console.log(`  warn   ${o.rel}: ${o.content.split('\n').length} lines — agent cards should stay ≤ ${CARD_LINES}`);
	for (const o of sizeOf(root, out).over) console.log(`  warn   over budget: ${o} (relay stats)`);
	const mf = path.join(root, '.relay', 'manifest.json');
	const manifest = exists(mf) ? readJson(mf) : { files: {} };
	const next = { relay: VERSION, generated: now(), files: {} };
	let written = 0, kept = 0, same = 0, merged = 0, conflicts = 0;
	const dry = args['dry-run'];
	for (const { rel, content } of out) {
		const abs = path.join(root, rel);
		const h = sha(content);
		next.files[rel] = h;
		if (exists(abs)) {
			const text = fs.readFileSync(abs, 'utf8');
			const cur = sha(text);
			if (cur === h) { same++; if (!dry) saveBase(root, rel, content); continue; }
			if (manifest.files[rel] !== cur && !args.force) {
				// Changed by hand. Relay's version unchanged → nothing to bring in. Otherwise a three-way merge of the
				// user's file with Relay's change since the version it was made from (kept in .relay/base or in git).
				const base = manifest.files[rel] && baseOf(root, rel, manifest.files[rel]);
				if (manifest.files[rel] === h || !base) {
					console.log(`  keep   ${rel}  (${manifest.files[rel] === h ? 'your edits; nothing new from Relay' : 'changed by hand or not generated by relay; --force overwrites'})`);
					next.files[rel] = manifest.files[rel] ?? cur;
					kept++;
					continue;
				}
				const m = merge3(text, base, content);
				if (m.ok) {
					if (!dry) { write(abs, m.text); saveBase(root, rel, content); }
					console.log(`  merge  ${rel}  (your edits kept, Relay's changes added)`);
					merged++;
				} else {
					if (!dry) write(path.join(root, '.relay', 'conflicts', rel), content);
					console.log(`  conflict ${rel}  (your edits and Relay's change touch the same lines: new version in .relay/conflicts/${rel}; merge it by hand, or --force)`);
					next.files[rel] = manifest.files[rel];
					conflicts++;
				}
				continue;
			}
		}
		if (!dry) { write(abs, content); saveBase(root, rel, content); }
		console.log(`  write  ${rel}`);
		written++;
	}
	for (const rel of Object.keys(manifest.files)) {
		if (next.files[rel] || !exists(path.join(root, rel))) continue;
		if (sha(fs.readFileSync(path.join(root, rel), 'utf8')) === manifest.files[rel] && !args['dry-run']) {
			fs.rmSync(path.join(root, rel));
			console.log(`  remove ${rel}`);
			// Drop folders left empty (a removed workflow's skill folder).
			for (let d = path.dirname(path.resolve(root, rel)); d.startsWith(path.resolve(root) + path.sep) && fs.readdirSync(d).length === 0; d = path.dirname(d)) fs.rmdirSync(d);
		}
	}
	if (!args['dry-run']) {
		// Unchanged files and version → keep the manifest as it is, so a committed one doesn't change on every update.
		if (manifest.relay !== next.relay || JSON.stringify(manifest.files) !== JSON.stringify(next.files)) writeJson(mf, next);
		addExcludes(root, cfg, out.map((o) => o.rel));
		if (cfg.agents.includes('claude')) { installContextHook(root, cfg); addExcludes(root, cfg, ['.claude/settings.local.json'], true); }
	}
	console.log(`relay ${VERSION}: ${written} written, ${same} unchanged, ${merged ? `${merged} merged, ` : ''}${conflicts ? `${conflicts} conflict(s), ` : ''}${kept} kept${dry ? ' (dry run)' : ''}`);
}

// Claude Code hook in .claude/settings.local.json (per machine, never committed): on every prompt it warns the user
// when the session's context has grown past contextWarn — the biggest token cost we measured. Off: "contextWarn": 0.
function installContextHook(root, cfg) {
	const f = path.join(root, '.claude', 'settings.local.json');
	let st = {};
	try { st = exists(f) ? readJson(f) : {}; } catch { return console.log(`  skip   .claude/settings.local.json is not valid JSON — context hook not installed`); }
	const list = ((st.hooks ??= {}).UserPromptSubmit ??= []);
	const mine = (e) => (e.hooks ?? []).some((h) => /relay\.mjs"? context-check/.test(h.command ?? ''));
	const want = cfg.contextWarn !== 0;
	const has = list.some(mine);
	if (want === has) return;
	if (want) list.push({ hooks: [{ type: 'command', command: `node "${slash(BIN)}" context-check`, timeout: 5 }] });
	else st.hooks.UserPromptSubmit = list.filter((e) => !mine(e));
	write(f, JSON.stringify(st, null, '\t') + '\n');
	console.log(`  ${want ? 'add' : 'remove'}    context-size hook in .claude/settings.local.json`);
}

// Hook command (UserPromptSubmit): reads the hook's JSON on stdin, measures the session's context from its transcript
// and, past the limit, shows the user a warning. Never blocks the prompt and adds nothing to the model's context.
async function cmdContextCheck() {
	let input = '';
	for await (const c of process.stdin) input += c;
	let j = {};
	try { j = JSON.parse(input || '{}'); } catch { return; }
	const { transcriptContext, kfmt } = await import('./usage.mjs');
	let limit = 150000;
	try { const lf = path.join(mainCheckout(j.cwd ?? process.cwd()), '.relay', 'local.json'); if (exists(lf)) limit = readJson(lf).contextWarn ?? limit; } catch {}
	if (!limit || !j.transcript_path) return;
	const ctx = transcriptContext(j.transcript_path);
	if (ctx > limit) console.log(JSON.stringify({ systemMessage: `Relay: this session carries ${kfmt(ctx)} tokens of context; every reply re-reads all of it. Cheaper: /clear, then relay-continue <id> for the item you're on.` }));
}

// Work-item state and per-machine files are always local. The config, manifest and generated files are committed so the
// whole team shares one setup, unless git.commitRelayFiles is false.
function addExcludes(root, cfg, rels, always = false) {
	const common = tryGit(root, ['rev-parse', '--path-format=absolute', '--git-common-dir']);
	if (!common) return;
	const f = path.join(common, 'info', 'exclude');
	let cur = exists(f) ? fs.readFileSync(f, 'utf8') : '';
	// Work items: only state.json (lock, history) and gate.md stay local; handoff, reviews and QA are committed with the code.
	const work = cfg.git.commitWork ? ['/.relay/work/*/state.json', '/.relay/work/*/gate.md'] : ['/.relay/work/'];
	const dirs = new Set([...work, '/.relay/map/', '/.relay/local.json', '/.relay/base/', '/.relay/conflicts/']);
	if (cfg.git.commitWork) {
		// Switched to committing the work files: drop the lines that hid all of them.
		const kept = cur.split(/\r?\n/).filter((l) => l !== '/.relay/work/' && !(l === '/.relay/' && !cfg.git.commitRelayFiles));
		if (kept.join('\n') !== cur.split(/\r?\n/).join('\n')) { cur = kept.join('\n').replace(/\n*$/, '\n'); write(f, cur); }
	}
	if (!cfg.git.commitRelayFiles) dirs.add('/.relay/manifest.json');
	if (!always && cfg.git.commitRelayFiles) {
		// Switched to committing: drop the lines an earlier local setup added, or git would keep hiding the files.
		const ours = (l) => l === '/.relay/' || l === '/.relay/*' || l === '!/.relay/work/' || l === '/.relay/manifest.json' || rels.some((r) => l === `/${r}` || `/${r}`.startsWith(l.endsWith('/') ? l : `${l}/`));
		const kept = cur.split(/\r?\n/).filter((l) => !ours(l));
		const cleaned = kept.filter((l, i) => !(l === '# relay (local, not committed)' && (i + 1 >= kept.length || !kept[i + 1].startsWith('/')))).join('\n');
		if (cleaned !== cur.replace(/\n$/, '') && cleaned + '\n' !== cur) { cur = cleaned.replace(/\n*$/, '\n'); write(f, cur); }
	}
	if (always) for (const r of rels) dirs.add(`/${r}`);
	else if (!cfg.git.commitRelayFiles) {
		// Everything of Relay's local, except the work items' files when they are committed.
		dirs.add('/.relay/*');
		if (cfg.git.commitWork) { dirs.delete('/.relay/work/*/state.json'); dirs.delete('/.relay/work/*/gate.md'); dirs.add('!/.relay/work/'); dirs.add('/.relay/work/*/state.json'); dirs.add('/.relay/work/*/gate.md'); }
		for (const r of rels) {
			const p = r.split('/');
			dirs.add(p[1] === 'skills' ? `/${p.slice(0, 3).join('/')}/` : `/${r}`);
		}
	}
	const missing = [...dirs].filter((d) => !cur.split(/\r?\n/).includes(d));
	if (!missing.length) return;
	write(f, cur + (cur.endsWith('\n') || !cur ? '' : '\n') + '# relay (local, not committed)\n' + missing.join('\n') + '\n');
}

// ---------- init ----------
const csv = (v) => (typeof v === 'string' ? v.split(',').map((s) => s.trim()).filter(Boolean) : undefined);
function detectRemote(root) {
	const url = tryGit(root, ['remote', 'get-url', 'origin']) ?? '';
	let m = url.match(/github\.com[:/]([^/]+\/[^/.]+?)(\.git)?$/);
	if (m) return { host: 'github', repo: m[1] };
	m = url.match(/gitlab\.com[:/](.+?)(\.git)?$/);
	if (m) return { host: 'gitlab', repo: m[1] };
	m = url.match(/dev\.azure\.com[:/](?:v3\/)?([^/]+)\/([^/]+)\/(?:_git\/)?([^/]+?)$/) ?? url.match(/([^/.@]+)\.visualstudio\.com\/([^/]+)\/_git\/([^/]+?)$/);
	if (m) return { host: 'azure', org: `https://dev.azure.com/${m[1]}`, project: decodeURIComponent(m[2]), repo: m[3] };
	return { host: '', repo: '' };
}
function detectChecks(root) {
	const pj = path.join(root, 'package.json');
	if (exists(pj)) {
		const s = readJson(pj).scripts ?? {};
		const pm = exists(path.join(root, 'pnpm-lock.yaml')) ? 'pnpm' : exists(path.join(root, 'yarn.lock')) ? 'yarn' : 'npm';
		const runner = (n) => (pm === 'npm' ? (n === 'test' ? 'npm test --silent' : `npm run ${n} --silent`) : `${pm} ${n}`);
		return { build: s.build ? runner('build') : '', lint: s.lint ? runner('lint') : '', test: s.test && !/no test specified/.test(s.test) ? runner('test') : '' };
	}
	if (exists(path.join(root, 'platformio.ini'))) return { build: 'pio run', lint: '', test: '' };
	if (fs.readdirSync(root).some((f) => /\.(sln|csproj)$/.test(f))) return { build: 'dotnet build --nologo -v q', lint: '', test: 'dotnet test --nologo -v q' };
	return { build: '', lint: '', test: '' };
}
function cmdInit(args) {
	// A new project starts in an empty folder: give it a repository first, so worktrees and the gate work from day one.
	const dir = path.resolve(args.project ?? process.cwd());
	if (!tryGit(dir, ['rev-parse', '--git-dir'])) {
		git(dir, ['init', '-q', '-b', args.base ?? 'main']);
		console.log(`git repository created in ${slash(dir)} (branch ${args.base ?? 'main'})`);
	}
	const root = mainCheckout(dir);
	const f = configFile(root);
	if (exists(f) && !args.force) die(`${f} already exists. Edit it and run \`relay update\`, or pass --force to start over.`);
	const remote = detectRemote(root);
	const repo = remote.repo;
	const base = args.base ?? tryGit(root, ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD'])?.replace(/^origin\//, '') ?? tryGit(root, ['branch', '--show-current']) ?? 'main';
	const vcs = args.vcs ?? (remote.host || 'local');
	const org = args.org ?? remote.org;
	const tproject = args['tracker-project'] ?? remote.project;
	const states = (a, r) => ({ active: a, review: r });
	const trackers = {
		none: () => ({ type: 'none', label: 'stories', dir: 'docs/stories' }),
		github: () => ({ type: 'github', label: 'GitHub Issues', repo: args.repo ?? repo }),
		gitlab: () => ({ type: 'gitlab', label: 'GitLab Issues', repo: args.repo ?? repo }),
		jira: () => ({ type: 'jira', label: 'Jira', site: args.site ?? die('tracker jira needs --site your.atlassian.net'), project: tproject ?? die('tracker jira needs --tracker-project KEY'), states: states('In Progress', 'In Review') }),
		linear: () => ({ type: 'linear', label: 'Linear', team: args.team ?? die('tracker linear needs --team KEY'), states: states('In Progress', 'In Review') }),
		private: () => ({ type: 'private', label: 'your tracker' }),
		azure: () => ({ type: 'azure', label: 'Azure Boards', org: org ?? die('tracker azure needs --org https://dev.azure.com/<org>'), project: tproject ?? die('tracker azure needs --tracker-project <project>'), states: states('Active', 'Resolved') }),
	};
	const vcses = {
		local: () => ({ type: 'local' }),
		github: () => ({ type: 'github', repo: args.repo ?? repo, draft: true }),
		gitlab: () => ({ type: 'gitlab', repo: args.repo ?? repo, draft: true }),
		azure: () => ({ type: 'azure', org: org ?? die('vcs azure needs --org'), project: args['vcs-project'] ?? remote.project ?? die('vcs azure needs --vcs-project'), repo: args.repo ?? repo, draft: true }),
	};
	const tracker = args.tracker ?? 'none';
	if (!trackers[tracker]) die(`unknown tracker "${tracker}" (${TRACKERS.join(' | ')})`);
	if (!vcses[vcs]) die(`unknown vcs "${vcs}" (${VCSES.join(' | ')})`);
	const cfg = {
		agents: csv(args.agents) ?? ['claude', 'codex'],
		language: { replies: args.replies ?? 'English', content: args.content ?? 'English' },
		tracker: trackers[tracker](),
		vcs: vcses[vcs](),
		git: { base, worktrees: vcs !== 'local', ...(args['local-files'] ? { commitRelayFiles: false } : {}) },
		checks: detectChecks(root),
	};
	for (const a of cfg.agents) if (!AGENT_TARGET[a]) die(`unknown agent "${a}". Known: ${Object.keys(AGENT_TARGET).join(', ')}`);
	if (['github', 'gitlab', 'azure'].includes(cfg.vcs.type) && !cfg.vcs.repo) die(`vcs ${cfg.vcs.type} needs --repo (no matching origin found)`);
	if (['github', 'gitlab'].includes(cfg.tracker.type) && !cfg.tracker.repo) die(`tracker ${cfg.tracker.type} needs --repo`);
	writeJson(f, cfg);
	console.log(`wrote ${path.relative(root, f)} — agents ${cfg.agents.join(', ')}, tracker ${cfg.tracker.type}, vcs ${cfg.vcs.type}, base ${base}`);
	console.log(`checks: build ${cfg.checks.build || '—'} · lint ${cfg.checks.lint || '—'} · test ${cfg.checks.test || '—'}`);
	if (!cfg.checks.build && !cfg.checks.test) console.log('no build or test command found: a new project? In your agent say relay-start — from the idea to a project that builds, then the first feature.');
	cmdUpdate({ project: root });
}

// ---------- state ----------
function lockFree(st, agent) {
	if (!st.lock || st.lock.agent === agent) return true;
	return Date.now() - Date.parse(st.lock.at) > LOCK_MINUTES * 60e3;
}
function cmdState(args) {
	const root = mainCheckout(process.cwd());
	const [id, action = 'get', ...rest] = args._;
	validId(id);
	const agent = args.agent;
	if (action === 'init') {
		if (exists(stateFile(root, id)) && !args.force) die(`"${id}" already has state. Resume it (\`relay state ${id} get\`) or pass --force.`);
		const cfg = loadConfig(root);
		const track = args.track ?? 'quick';
		if (!TRACKS[track]) die(`unknown track "${track}" (quick | standard | full)`);
		const phase = args.phase ?? TRACKS[track][0];
		if (!TRACKS[track].includes(phase) || phase === 'done') die(`phase "${phase}" is not on track ${track} (${TRACKS[track].join(', ')})`);
		const st = { id, title: args.title ?? '', track, phase, status: args.ready ? 'ready' : 'active', base: `${cfg.git.remote}/${cfg.git.base}`, branch: null, worktree: null, feature: args.feature ?? null, parent: args.parent ?? null, children: [], lock: agent && !args.ready ? { agent, at: now() } : null, gate: null, signals: null, created: now(), updated: null, history: [] };
		saveState(root, st, args.ready ? 'init ready' : 'init', agent);
		const hf = path.join(workDir(root, id), 'handoff.md');
		if (!exists(hf)) write(hf, render(fs.readFileSync(path.join(HOME, 'core', 'shared', 'handoff.md'), 'utf8'), { id, title: st.title }));
		return print(st, args);
	}
	const st = loadState(root, id);
	switch (action) {
		case 'get':
			return print(st, args);
		case 'lock': {
			if (!agent) die('lock needs --agent <name>');
			if (!lockFree(st, agent) && !args.take) die(`locked by ${st.lock.agent} since ${st.lock.at} (< ${LOCK_MINUTES} min). Ask the user, then pass --take.`);
			const prev = st.lock?.agent && st.lock.agent !== agent ? st.lock.agent : null;
			st.lock = { agent, at: now() };
			saveState(root, st, prev ? `lock taken over from ${prev}` : 'lock', agent);
			return console.log(`locked by ${agent}`);
		}
		case 'unlock':
			st.lock = null;
			saveState(root, st, 'unlock', agent);
			return console.log('lock free');
		case 'advance': {
			const phases = TRACKS[st.track];
			const i = phases.indexOf(st.phase);
			const to = rest[0] ?? phases[i + 1];
			if (to !== phases[i + 1]) die(`can't go from ${st.phase} to ${to} on track ${st.track}; next is ${phases[i + 1] ?? 'nothing'}`);
			if (st.phase === 'verify') {
				if (!st.gate?.pass) die('the gate has not passed: run `relay gate ' + id + '` first');
				if (gateStale(root, st, st.worktree ?? root)) die('the code or the checks changed after the last gate run: run `relay gate ' + id + '` again');
			}
			// Known before the code is written, not when production is already broken.
			if (st.track === 'full' && st.phase === 'plan' && !rollbackLine(root, st)) die(`a full-track plan needs a line \`Rollback: <how to undo this once it is live, and what can't be undone>\` in the handoff's Plan`);
			st.phase = to;
			if (to === 'done') { st.status = 'done'; st.lock = null; }
			saveState(root, st, `phase ${to}`, agent);
			return console.log(`${id}: ${to}`);
		}
		case 'track': {
			const to = rest[0];
			if (!TRACKS[to]) die(`unknown track "${to}" (quick | standard | full)`);
			const building = ['build', 'verify', 'ship', 'done'].includes(st.phase);
			if (building && !args.force) die(`"${id}" is already in ${st.phase}; changing the track now needs --force`);
			st.track = to;
			if (!TRACKS[to].includes(st.phase)) st.phase = TRACKS[to][0];
			saveState(root, st, `track ${to}`, agent);
			return console.log(`${id}: track ${to}, phase ${st.phase}`);
		}
		case 'status': {
			const to = rest[0];
			if (!STATUSES.includes(to)) die(`unknown status "${to}" (${STATUSES.join(' | ')})`);
			st.status = to;
			st.waiting = to === 'waiting' || to === 'blocked' ? args.reason ?? '' : null;
			if (to !== 'active') st.lock = null;
			saveState(root, st, `status ${to}${st.waiting ? `: ${st.waiting}` : ''}`, agent);
			return console.log(`${id}: ${to}`);
		}
		case 'set': {
			const allowed = ['title', 'branch', 'worktree', 'base', 'pr', 'feature'];
			for (const kv of rest) {
				const [k, ...v] = kv.split('=');
				if (!allowed.includes(k)) die(`can't set "${k}" (allowed: ${allowed.join(', ')})`);
				st[k] = v.join('=');
			}
			saveState(root, st, `set ${rest.join(' ')}`, agent);
			return console.log(`${id}: updated`);
		}
		case 'log':
			saveState(root, st, rest.join(' ').slice(0, 160), agent);
			return console.log('logged');
		case 'split': {
			const kids = csv(rest[0]) ?? die('split needs story ids: relay state <id> split S-2,S-3');
			const missing = kids.filter((k) => !exists(stateFile(root, validId(k))));
			if (missing.length) die(`no state for ${missing.join(', ')}: init each story first`);
			if (!['plan'].includes(st.phase)) die(`split happens in the plan phase; "${id}" is in ${st.phase}`);
			if (st.track === 'full') {
				const none = [...new Set(kids.map((k) => loadState(root, k)).filter((k) => !rollbackLine(root, k)).map((k) => k.parent ?? k.id))];
				if (none.length) console.log(`⚠ no \`Rollback:\` line in the story of ${none.join(', ')}: add how to undo it once it is live (it goes into each task's PR)`);
			}
			st.children = kids;
			st.phase = 'done';
			st.status = 'done';
			st.lock = null;
			saveState(root, st, `split into ${kids.join(', ')}`, agent);
			return console.log(`${id}: done, split into ${kids.join(', ')}`);
		}
		default:
			die(`unknown state action "${action}"`);
	}
}
// How to undo the item once it is live: from its handoff, or from the story it belongs to.
function rollbackLine(root, st) {
	const cfg = loadConfig(root);
	const files = [path.join(itemDir(root, st), 'handoff.md')];
	if (st.feature && st.parent) for (const base of [st.worktree, root].filter(Boolean)) files.push(path.join(base, cfg.paths.docs, 'features', st.feature, 'stories', `${st.parent}.md`));
	for (const f of files) {
		let text = '';
		try { text = fs.readFileSync(f, 'utf8'); } catch { continue; }
		const line = text.match(/^\s*(?:[-*]\s+)?(?:\*\*)?Rollback:(?:\*\*)?[ \t]*(\S.*)$/mi)?.[1].trim();
		if (line && !/^[<(].*[>)]$/.test(line)) return line;
	}
	return null;
}
function print(st, args) {
	if (args.json) return console.log(JSON.stringify(st, null, 2));
	const lock = st.lock ? `${st.lock.agent} since ${st.lock.at.slice(0, 16).replace('T', ' ')}` : 'free';
	console.log(`${st.id} — ${st.title}\ntrack ${st.track} · phase ${st.phase} · status ${st.status}${st.waiting ? ` (${st.waiting})` : ''} · lock ${lock}`);
	if (st.branch || st.worktree) console.log(`branch ${st.branch ?? '—'} · worktree ${st.worktree ?? '—'} · base ${st.base}`);
	console.log(`files ${slash(itemDir(mainCheckout(process.cwd()), st))}`);
	if (st.gate) console.log(`gate ${st.gate.pass ? 'PASS' : 'FAIL'} at ${st.gate.at.slice(0, 16).replace('T', ' ')} — ${st.gate.summary}`);
	if (st.pr) console.log(`pr ${st.pr}`);
	if (st.feature || st.parent || st.children?.length) console.log(`feature ${st.feature ?? '—'}${st.parent ? ` · part of ${st.parent}` : ''}${st.children?.length ? ` · stories ${st.children.join(', ')}` : ''}`);
	if (st.signals) console.log(`signals ${st.signals.suggested}${st.signals.riskyFiles.length || st.signals.riskyWords.length ? ` — risky: ${[...st.signals.riskyFiles, ...st.signals.riskyWords].slice(0, 6).join(', ')}` : ''}`);
	for (const h of st.history.slice(-5)) console.log(`  ${h.at.slice(5, 16).replace('T', ' ')} [${h.agent}] ${h.event}`);
}

// ---------- gate ----------
// The exact code the gate ran against: HEAD + uncommitted changes + untracked file contents.
function fingerprint(dir) {
	// HEAD's tree without .relay/work: committing only the item's handoff doesn't make the gate stale.
	const top = (tryGit(dir, ['ls-tree', 'HEAD']) ?? 'none').split('\n').filter((l) => !/\t\.relay$/.test(l));
	const relay = (tryGit(dir, ['ls-tree', 'HEAD:.relay']) ?? '').split('\n').filter((l) => !/\twork$/.test(l));
	const head = [...top, ...relay].join('\n');
	const diff = tryGit(dir, ['diff', 'HEAD', '--', '.', ':(exclude).relay/work']) ?? '';
	const untracked = (tryGit(dir, ['ls-files', '--others', '--exclude-standard']) ?? '').split('\n').filter((f) => f && !isWorkFile(f)).sort();
	const blobs = untracked.map((f) => { try { return f + sha(fs.readFileSync(path.join(dir, f))); } catch { return f; } });
	return sha([head, diff, ...blobs].join('\n'));
}
function changedFiles(dir, base) {
	const mb = tryGit(dir, ['merge-base', base, 'HEAD']);
	const committed = mb ? (tryGit(dir, ['diff', '--name-only', mb, 'HEAD']) ?? '') : '';
	const working = tryGit(dir, ['diff', '--name-only', 'HEAD']) ?? '';
	const untracked = tryGit(dir, ['ls-files', '--others', '--exclude-standard']) ?? '';
	return [...new Set([committed, working, untracked].join('\n').split('\n').filter(Boolean))].sort();
}
// The project's own checks (checks.custom), each with the reason it exists. A broken entry must not be skipped in silence.
const customProblem = (c, i, all) => (!c || typeof c !== 'object' || !/^[a-z0-9][a-z0-9-]*$/.test(c.name ?? '') || typeof c.run !== 'string' || !c.run.trim() ? `checks.custom[${i}] needs "name" (a-z, 0-9, -) and "run"`
	: ['build', 'lint', 'test'].includes(c.name) || all.findIndex((x) => x?.name === c.name) !== i ? `checks.custom: the name "${c.name}" is taken` : null);
function customChecks(cfg) {
	const list = cfg.checks.custom ?? [];
	if (!Array.isArray(list)) die('checks.custom must be a list of { "name", "run", "why" }');
	const bad = list.map(customProblem).filter(Boolean);
	if (bad.length) die(`${bad.join('; ')} (.relay/config.json)`);
	return list;
}
// A PASS holds for the checks it ran: one added or changed since needs a new run.
const checksKey = (cfg) => sha(JSON.stringify(customChecks(cfg).map((c) => [c.name, c.run])));
const gateStale = (root, st, dir) => st.gate?.fingerprint !== fingerprint(dir) || (st.gate.checks ?? sha('[]')) !== checksKey(loadConfig(root));
function cmdGate(args) {
	const root = mainCheckout(process.cwd());
	const id = validId(args._[0]);
	// Checks come from the main checkout's config, so a branch can't change what it is judged by.
	const cfg = loadConfig(root);
	const st = loadState(root, id);
	const dir = st.worktree ?? root;
	if (!exists(dir)) die(`worktree ${dir} does not exist`);
	const lines = [];
	const errors = [];
	let pass = true;
	const changed = changedFiles(dir, st.base);
	const touched = changed.filter((f) => !isWorkFile(f) && matchesAny(f, cfg.protected));
	if (touched.length) { pass = false; lines.push(`FAIL protected files changed: ${touched.join(', ')}`); errors.push(`protected files changed: ${touched.join(', ')}`); }
	const custom = customChecks(cfg);
	const run = { ...Object.fromEntries(['build', 'lint', 'test'].filter((k) => cfg.checks[k]).map((k) => [k, cfg.checks[k]])), ...Object.fromEntries(custom.map((c) => [c.name, c.run])) };
	const steps = Object.keys(run);
	for (const k of steps) {
		if (!pass && !args.all) { lines.push(`skip ${k}`); continue; }
		const t0 = Date.now();
		const r = spawnSync(run[k], { cwd: dir, shell: true, encoding: 'utf8', timeout: cfg.checks.timeoutMinutes * 60e3, maxBuffer: 64 << 20 });
		const ok = r.status === 0;
		const secs = Math.round((Date.now() - t0) / 1000);
		if (ok) lines.push(`ok   ${k} (${secs}s)`);
		else {
			pass = false;
			const out = `${r.stdout ?? ''}\n${r.stderr ?? ''}`.trim().split('\n');
			lines.push(`FAIL ${k} (${r.error ? r.error.code ?? r.error.message : `exit ${r.status}`}, ${secs}s) — last ${Math.min(40, out.length)} lines:`, '```', ...out.slice(-40), '```');
			const why = custom.find((c) => c.name === k)?.why;
			if (why) errors.push(`${k}: ${String(why).slice(0, 200)}`);
			// The cause is often far above the tail (the summary): pick the distinct error lines from the whole output.
			const seen = new Set();
			for (const l of out) {
				const t = l.replace(/\x1b\[[0-9;]*m/g, '').trim();
				if (!/(error|fail|exception|assert|cannot|not found|missing|expected|✗|✕|×|●)/i.test(t) || /^(tests?|suites?|test files):|\b0 (failed|errors?)\b/i.test(t)) continue;
				const key = t.replace(/\d+/g, '#').slice(0, 120);
				if (seen.has(key)) continue;
				seen.add(key);
				errors.push(`${k}: ${t.slice(0, 200)}`);
				if (errors.length >= 12) break;
			}
		}
	}
	// A decision written while the item was being built (any new `## Decisions` line of its feature): the agent read the
	// docs before it, so the gate stops it until it has re-read them and names the line in its handoff.
	if (st.feature) {
		const begun = begunAt(st);
		let handoff = '';
		try { handoff = fs.readFileSync(path.join(itemDir(root, st), 'handoff.md'), 'utf8'); } catch {}
		for (const d of changedDecisions(root, cfg, st.feature, { all: true }).filter((x) => x.at > begun && !handoff.includes(x.date))) {
			pass = false;
			const msg = `decision ${d.date} in ${cfg.paths.docs}/features/${st.feature}/${d.file} was written after ${id} started: re-read its ## Decisions, change the code to follow it, and cite it by date under Decisions & assumptions in the handoff`;
			lines.unshift(`FAIL ${msg}`);
			errors.unshift(msg);
		}
	}
	if (!steps.length) lines.push('no checks configured (checks.build / lint / test / custom in .relay/config.json)');
	const summary = `${pass ? 'PASS' : 'FAIL'} — ${steps.length ? steps.join(', ') : 'no checks'}; ${changed.length} file(s) changed`;
	const errs = errors.length ? `## Errors\n${errors.map((e) => `- ${e}`).join('\n')}\n\n` : '';
	const report = `# Gate ${id}\n${summary}\n\n${errs}${lines.join('\n')}\n`;
	write(path.join(workDir(root, id), 'gate.md'), report);
	st.gate = { pass, summary, at: now(), fingerprint: fingerprint(dir), files: changed.length, checks: checksKey(cfg) };
	// The history keeps why it failed (gate.md is overwritten by the next run), for relay report and relay-retro.
	saveState(root, st, pass ? 'gate pass' : `gate fail: ${(errors[0] ?? summary).replace(/\s+/g, ' ').slice(0, 120)}`, args.agent);
	console.log(`${summary} — ${slash(path.relative(process.cwd(), path.join(workDir(root, id), 'gate.md')) || 'gate.md')}`);
	// Print the error lines too, so finding the cause doesn't take extra reads of gate.md.
	for (const e of errors) console.log(`  ${e}`);
	if (!pass) process.exitCode = 1;
}

// ---------- track signals ----------
function cmdTrack(args) {
	const root = mainCheckout(process.cwd());
	const cfg = loadConfig(root);
	const id = args._[0];
	let files = csv(args.files) ?? [];
	const st = id && exists(stateFile(root, id)) ? loadState(root, id) : null;
	if (!files.length && st?.worktree && exists(st.worktree)) files = changedFiles(st.worktree, st.base);
	const text = args['text-file'] ? fs.readFileSync(args['text-file'], 'utf8').toLowerCase() : (args.text ?? '').toLowerCase();
	const riskyFiles = files.filter((f) => matchesAny(f, cfg.tracks.riskyPaths));
	const riskyWords = cfg.tracks.riskyWords.filter((w) => new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i').test(text));
	const reasons = [];
	let track = 'quick';
	if (files.length > cfg.tracks.quickMaxFiles) { track = 'standard'; reasons.push(`${files.length} files (> ${cfg.tracks.quickMaxFiles})`); }
	if (riskyFiles.length || riskyWords.length) {
		track = 'full';
		if (riskyFiles.length) reasons.push(`risky paths: ${riskyFiles.slice(0, 5).join(', ')}`);
		if (riskyWords.length) reasons.push(`risky words: ${riskyWords.slice(0, 5).join(', ')}`);
	}
	if (!reasons.length) reasons.push(`${files.length} file(s), no risk signals`);
	const signals = { suggested: track, files: files.length, riskyFiles, riskyWords, at: now() };
	if (st) { st.signals = signals; saveState(root, st, `signals: ${track}`, args.agent); }
	console.log(`${track} — ${reasons.join('; ')}`);
}

// ---------- worktree ----------
// A task whose story says it depends on unmerged work starts from that work's branch, not from the base,
// so its code is there from the first build. Unless the base was set by hand (relay state <id> set base=…).
function baseOnDependencies(root, cfg, id, st) {
	if (st.base !== `${cfg.git.remote}/${cfg.git.base}`) return [];
	const deps = storyTasks(root, cfg)[id]?.deps ?? [];
	const open = [];
	for (const d of deps) {
		const w = depState(root, cfg, d);
		if (w.merged) continue;
		if (w.branch && tryGit(root, ['rev-parse', '--verify', '-q', `refs/heads/${w.branch}`])) open.push({ d, branch: w.branch });
		else console.log(`⚠ ${id} depends on ${d} (${w.text}): its code isn't anywhere yet — build ${d} first, or go on knowing it's missing`);
	}
	if (!open.length) return [];
	st.base = open[0].branch;
	console.log(`${id} depends on ${open.map((o) => o.d).join(', ')}, not merged yet: starting from ${open[0].branch}. Its PR will carry that work too, until ${open[0].d} is merged.`);
	return open.slice(1).map((o) => o.branch);
}

function cmdWorktree(args) {
	const root = mainCheckout(process.cwd());
	const cfg = loadConfig(root);
	const id = validId(args._[0]);
	const st = loadState(root, id);
	const slug = (args.slug ?? st.title ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'work';
	const branch = st.branch ?? cfg.git.branch.replaceAll('{id}', id.toLowerCase()).replaceAll('{slug}', slug);
	if (!cfg.git.worktrees) {
		st.worktree = slash(root);
		if (cfg.vcs.type !== 'local' && !tryGit(root, ['rev-parse', '--verify', `refs/heads/${branch}`])) git(root, ['switch', '-c', branch, st.base]);
		st.branch = cfg.vcs.type === 'local' ? tryGit(root, ['branch', '--show-current']) : branch;
		saveState(root, st, `work in main checkout on ${st.branch}`, args.agent);
		return console.log(`main checkout ${st.worktree} on ${st.branch}`);
	}
	const wt = path.join(cfg.paths.worktreesAbs, id);
	tryGit(root, ['fetch', '-q', cfg.git.remote, cfg.git.base]);
	if (exists(wt)) console.log(`reusing ${slash(wt)}`);
	else if (tryGit(root, ['rev-parse', '--verify', `refs/heads/${branch}`])) git(root, ['worktree', 'add', wt, branch]);
	else {
		const extra = baseOnDependencies(root, cfg, id, st);
		git(root, ['worktree', 'add', '-b', branch, wt, tryGit(root, ['rev-parse', '--verify', st.base]) ? st.base : 'HEAD']);
		for (const b of extra) {
			if (spawnSync('git', ['merge', '-q', '--no-edit', b], { cwd: wt, encoding: 'utf8' }).status === 0) console.log(`merged ${b} in (also a dependency)`);
			else { tryGit(wt, ['merge', '--abort']); console.log(`⚠ ${b} (also a dependency) doesn't merge cleanly: merge it yourself, or wait until it is merged`); }
		}
	}
	const copied = copyLocal(root, wt, cfg, args.force);
	// The item's files go with its branch: move them into the worktree (state.json and gate.md stay here).
	const from = workDir(root, id), to = path.join(wt, '.relay', 'work', id);
	if (cfg.git.commitWork && exists(from)) for (const f of fs.readdirSync(from).filter((f) => !WORK_LOCAL.includes(f))) {
		if (!exists(path.join(to, f))) { fs.mkdirSync(to, { recursive: true }); fs.renameSync(path.join(from, f), path.join(to, f)); }
	}
	st.worktree = slash(wt);
	st.branch = tryGit(wt, ['branch', '--show-current']) ?? branch;
	saveState(root, st, `worktree ${st.branch}, ${copied} local file(s) copied`, args.agent);
	console.log(`worktree ${st.worktree} on ${st.branch}; ${copied} local file(s) copied${cfg.worktreeSetup.length ? `; then run: ${cfg.worktreeSetup.join(' && ')}` : ''}`);
}
// Copies local files git doesn't carry into a worktree (ignored or untracked) that match copyLocal. Never prints contents.
function copyLocal(main, wt, cfg, force) {
	if (!cfg.copyLocal.length) return 0;
	// Ask git only for paths matching the configured patterns: listing every untracked file (node_modules…) can pass
	// the output buffer, and then nothing at all was copied.
	const specs = cfg.copyLocal.map((g) => `:(glob)${g}`);
	const ls = (extra) => (tryGit(main, ['ls-files', '--others', '--exclude-standard', ...extra, '--', ...specs]) ?? '').split('\n');
	const files = [...new Set([...ls(['--ignored']), ...ls([])])].filter((f) => f && !/(^|\/)(node_modules|dist|bin|obj|\.git)\//.test(f) && !f.startsWith('.relay/'));
	let n = 0;
	for (const rel of files) {
		if (!matchesAny(rel, cfg.copyLocal)) continue;
		const dest = path.join(wt, rel);
		if (exists(dest) && !force) continue;
		fs.mkdirSync(path.dirname(dest), { recursive: true });
		fs.copyFileSync(path.join(main, rel), dest);
		n++;
	}
	return n;
}

// ---------- project map ----------
// The map itself is written by the relay-map skill; the CLI only says what is stale and records the commit.
function cmdMap(args) {
	const root = mainCheckout(process.cwd());
	const dir = path.join(root, '.relay', 'map');
	const mf = path.join(dir, 'map.json');
	const action = args._[0] ?? 'status';
	if (action === 'stamp') {
		if (!exists(mf) || !exists(path.join(dir, 'overview.md'))) die('write .relay/map/map.json and overview.md first (relay-map skill)');
		const m = readJson(mf);
		if (!Array.isArray(m.modules) || !m.modules.length) die('map.json needs "modules": [{ "name", "paths": [globs] }]');
		const missing = m.modules.filter((x) => !exists(path.join(dir, 'modules', `${x.name}.md`))).map((x) => x.name);
		if (missing.length) die(`missing module cards: ${missing.map((n) => `modules/${n}.md`).join(', ')}`);
		const head = git(root, ['rev-parse', 'HEAD']);
		// `stamp <module…>` marks only the cards refreshed; plain `stamp` the whole map.
		const names = args._.slice(1).flatMap((a) => a.split(',')).filter(Boolean);
		if (names.length) {
			if (!m.commit) die('stamp the whole map first: relay map stamp');
			const unknown = names.filter((n) => !m.modules.some((x) => x.name === n));
			if (unknown.length) die(`no module ${unknown.join(', ')} in map.json`);
			for (const x of m.modules) if (names.includes(x.name)) { x.commit = head; x.at = now(); }
			writeJson(mf, m);
			return console.log(`stamped ${names.join(', ')} at ${head.slice(0, 8)}`);
		}
		for (const x of m.modules) { delete x.commit; delete x.at; }
		m.commit = head;
		m.at = now();
		writeJson(mf, m);
		return console.log(`map stamped at ${m.commit.slice(0, 8)} — ${m.modules.length} modules`);
	}
	if (action !== 'status') die(`unknown map action "${action}" (status [--files] | stamp [module…])`);
	if (!exists(mf) || !exists(path.join(dir, 'overview.md'))) return console.log('missing — run the relay-map skill');
	const m = readJson(mf);
	if (!m.commit) return console.log('missing — map.json has no commit; finish the relay-map skill with `relay map stamp`');
	if (tryGit(root, ['cat-file', '-e', `${m.commit}^{commit}`]) === null) return console.log(`stale: all; the map's commit ${m.commit.slice(0, 8)} is gone`);
	// Relay's own committed files (config, manifest, generated skills) say nothing about the code.
	let gen = {};
	try { gen = readJson(path.join(root, '.relay', 'manifest.json')).files ?? {}; } catch {}
	const ours = (f) => f && !f.startsWith('.relay/') && !gen[f] && !/(^|\/)(skills\/relay-[^/]+\/|agents\/relay-[^/]+\.md$)/.test(f);
	// Each module is compared with the commit its card was last written at (its own stamp, else the map's),
	// so refreshing some cards leaves the others' state alone.
	const diffs = new Map();
	const since = (c) => {
		if (!diffs.has(c)) diffs.set(c, tryGit(root, ['cat-file', '-e', `${c}^{commit}`]) === null ? null
			: (tryGit(root, ['diff', '--name-status', '--no-renames', c, 'HEAD']) ?? '').split('\n').filter(Boolean).map((l) => { const [s, f] = l.split('\t'); return { s: s[0], f }; }).filter((x) => ours(x.f)));
		return diffs.get(c);
	};
	const stale = [];
	for (const x of m.modules) {
		const d = since(x.commit ?? m.commit);
		const files = d === null ? null : d.filter((c) => matchesAny(c.f, x.paths ?? []));
		if (files === null || files.length) stale.push({ name: x.name, files });
	}
	const outside = since(m.commit).filter((c) => c.s !== 'D' && !m.modules.some((x) => matchesAny(c.f, x.paths ?? [])));
	if (!stale.length && !outside.length) return console.log(`fresh — ${m.modules.length} modules at ${m.commit.slice(0, 8)}`);
	console.log(`stale: ${stale.map((x) => x.name).join(', ') || 'no module'}; ${outside.length} file(s) outside modules`);
	if (!args.files) return;
	// What to read for the refresh: only these files and the card, never the whole module again.
	const show = (list) => list.slice(0, 40).map((c) => `${c.s} ${c.f}`).join('\n    ') + (list.length > 40 ? `\n    … ${list.length - 40} more` : '');
	for (const x of stale) console.log(`  ${x.name}:${x.files === null ? ' its stamp is gone — rebuild the card' : `\n    ${show(x.files)}`}`);
	if (outside.length) console.log(`  outside modules (add each to a module in map.json, or a new one):\n    ${show(outside)}`);
}

// ---------- cost ----------
function cmdCost(args) {
	const root = mainCheckout(process.cwd());
	const id = validId(args._[0]);
	const st = loadState(root, id);
	const mine = usage.matcher(st, root);
	const total = usage.readUsage(Date.parse(st.created) || 0).filter(mine).reduce(usage.add, usage.zero());
	const k = usage.kfmt;
	const models = Object.entries(total.byModel).map(([m, v]) => `${m} ${k(v.input + v.output)}`).join(', ');
	const others = [...new Set(st.history.map((h) => usage.agentName(h.agent)).filter((a) => a && !['cli', 'user', 'claude'].includes(a)))];
	console.log(`${id}: Claude Code ${k(total.input + total.output)} tokens (input ${k(total.input)}, output ${k(total.output)}, cache reads ${k(total.cacheRead)})${models ? ` — ${models}` : ''}${others.length ? `; also worked on by ${others.join(', ')} (usage not readable)` : ''}`);
	if (args.save) { st.cost = { input: total.input, output: total.output, cacheRead: total.cacheRead, at: now() }; saveState(root, st, `cost ${k(total.input + total.output)}`, args.agent); }
}

// ---------- report ----------
// Facts for a retro, computed rather than read by the model: per item its track, time from start to done,
// gate failures, waits for the user, takeovers by other agents, and Claude Code tokens. --feature limits it to one epic.
// ---------- order ----------
// Tasks as the stories list them: `- ID — title — size — depends on: A, B`.
function storyTasks(root, cfg) {
	const tasks = {};
	const fdir = path.join(root, cfg.paths.docs, 'features');
	for (const feature of exists(fdir) ? fs.readdirSync(fdir) : []) {
		const sdir = path.join(fdir, feature, 'stories');
		if (!exists(sdir)) continue;
		for (const f of fs.readdirSync(sdir).filter((x) => x.endsWith('.md'))) {
			const text = fs.readFileSync(path.join(sdir, f), 'utf8');
			const list = text.split(/^## /m).find((x) => /^Tasks/.test(x)) ?? '';
			for (const m of list.matchAll(/^\s*[-*]\s*([A-Za-z][\w-]*\d)\s+—\s+(.+?)(?:\s+—\s+[SML])?(?:\s+—\s+depends on:?\s*(.*))?$/gm))
				tasks[m[1]] = { feature, story: f.replace(/\.md$/, ''), title: m[2], deps: (m[3] ?? '').split(/[,\s]+/).filter((d) => /\d/.test(d)) };
		}
	}
	return tasks;
}
// Where a task another one depends on stands: merged, or its branch while it isn't.
function depState(root, cfg, id) {
	const st = exists(stateFile(root, id)) ? loadState(root, id) : null;
	if (!st) return { text: 'not started in Relay' };
	// A fresh branch is an ancestor of the base too, so only a finished item counts as merged that way;
	// squash merges leave the branch outside the base: ask the PR when there is one.
	let merged = st.phase === 'done' && st.branch && tryGit(root, ['merge-base', '--is-ancestor', st.branch, `${cfg.git.remote}/${cfg.git.base}`]) !== null;
	if (!merged && st.pr && cfg.vcs.type === 'github') merged = spawnSync('gh', ['pr', 'view', st.pr, '--json', 'state', '-q', '.state'], { encoding: 'utf8', timeout: 15000 }).stdout?.trim() === 'MERGED';
	if (merged) return { text: 'merged', merged: true };
	return { text: `${st.status}/${st.phase}${st.branch ? `, branch ${st.branch}` : ''}${st.pr ? `, PR ${st.pr}` : ''}`, branch: st.branch };
}

// Facts for planning a run of several tasks: story and feature of each, declared dependencies and where they stand,
// and a first layering by those dependencies. The agent still reads the tasks and decides (links across stories).
function cmdOrder(args) {
	const root = mainCheckout(process.cwd());
	const cfg = loadConfig(root);
	const ids = args._.flatMap((a) => a.split(',')).map((s) => s.trim()).filter(Boolean);
	if (!ids.length) die('usage: relay order <id> [<id>…]');
	const tasks = storyTasks(root, cfg);
	tryGit(root, ['fetch', '-q', cfg.git.remote, cfg.git.base]);
	const where = (id) => depState(root, cfg, id);
	const run = new Set(ids);
	const layer = {};
	const depth = (id, seen = new Set()) => {
		if (layer[id] !== undefined) return layer[id];
		if (seen.has(id)) return 0;
		seen.add(id);
		const d = (tasks[id]?.deps ?? []).filter((x) => run.has(x));
		return (layer[id] = d.length ? 1 + Math.max(...d.map((x) => depth(x, seen))) : 0);
	};
	for (const id of ids) {
		const t = tasks[id];
		if (!t) { console.log(`${id} · in no story's task list: read its text`); continue; }
		const deps = t.deps.map((d) => `${d} (${run.has(d) ? 'in this run' : where(d).text})`);
		console.log(`${id} · ${t.feature} · story ${t.story} · ${t.title}${deps.length ? ` · depends on ${deps.join(', ')}` : ''}`);
	}
	const groups = [];
	for (const id of ids.filter((x) => tasks[x])) (groups[depth(id)] ??= []).push(id);
	console.log(`by declared dependencies: ${groups.filter(Boolean).map((g) => g.join(' + ')).join(' → ') || '—'}`);
	const stories = new Set(ids.map((x) => tasks[x]?.story).filter(Boolean));
	if (stories.size > 1 || ids.some((x) => !tasks[x])) console.log('tasks from different stories: dependencies between them are not declared — check their texts for shared files or modules before running them side by side');
}

// ---------- stats ----------
// What Relay costs in context: what every session carries (skill and agent descriptions), what each skill loads when it
// runs, and — from Claude Code transcripts — what sessions actually loaded and read again and again.
const tok = (s) => Math.ceil(s.length / 4);
function sizeOf(root, out) {
	const B = readJson(path.join(HOME, 'core', 'budgets.json'));
	const targets = {};
	for (const { rel, content } of out) {
		const m = rel.match(/^([^/]+(?:\/[^/]+)?)\/(skills|agents)\/(.+)$/);
		if (!m) continue;
		const t = (targets[m[1]] ??= { always: 0, skills: {}, agents: {} });
		const desc = content.match(/^---\n[\s\S]*?^description: (.*)$/m)?.[1] ?? '';
		if (m[2] === 'agents') { t.agents[m[3]] = { desc: tok(desc), body: tok(content) }; t.always += tok(desc); continue; }
		const [skill, ...file] = m[3].split('/');
		const s = (t.skills[skill] ??= { desc: 0, skill: 0, folder: 0, roles: {} });
		s.folder += tok(content);
		if (file.join('/') === 'SKILL.md') { s.desc = tok(desc); s.skill = tok(content); t.always += tok(desc); }
		if (file[0] === 'roles') s.roles[file.at(-1)] = tok(content);
	}
	const over = [];
	for (const [t, v] of Object.entries(targets)) {
		if (v.always > B.alwaysLoaded) over.push(`${t}: descriptions ${v.always} > ${B.alwaysLoaded} in every session`);
		for (const [k, s] of Object.entries(v.skills)) {
			if (s.desc > B.description) over.push(`${t}/${k}: description ${s.desc} > ${B.description}`);
			const lim = B.skills[k] ?? B.skill;
			if (s.skill > lim) over.push(`${t}/${k}/SKILL.md: ${s.skill} > ${lim}`);
			for (const [r, n] of Object.entries(s.roles)) if (n > B.role) over.push(`${t}/${k}/roles/${r}: ${n} > ${B.role}`);
		}
		for (const [a, s] of Object.entries(v.agents)) if (s.desc > B.description) over.push(`${t}/agents/${a}: description ${s.desc} > ${B.description}`);
	}
	return { targets, over: [...new Set(over)], budgets: B };
}
// From Claude Code transcripts of this project and its worktrees: skills loaded, files read more than once in a session.
function sessionStats(root, cfg, since) {
	const dir = process.env.RELAY_CLAUDE_PROJECTS ?? path.join(os.homedir(), '.claude', 'projects');
	const realp = (p) => { try { return fs.realpathSync.native(p); } catch { return path.resolve(p); } };
	const keys = [...new Set([root, cfg.paths.worktreesAbs].filter(Boolean).flatMap((p) => [path.resolve(p), realp(p)]).map((p) => slash(p).replace(/[^A-Za-z0-9]/g, '-')))];
	const res = { sessions: 0, loads: {}, rereads: {}, startCtx: [] };
	let folders = [];
	try { folders = fs.readdirSync(dir).filter((f) => keys.some((k) => f === k || f.startsWith(k + '-'))); } catch { return res; }
	for (const f of folders) for (const file of fs.readdirSync(path.join(dir, f)).filter((x) => x.endsWith('.jsonl'))) {
		const p = path.join(dir, f, file);
		if (fs.statSync(p).mtimeMs < since) continue;
		const reads = {};
		let first = 0, any = false;
		for (const line of fs.readFileSync(p, 'utf8').split('\n')) {
			let d; try { d = JSON.parse(line); } catch { continue; }
			const msg = d.message ?? {};
			if (d.type === 'assistant' && msg.usage) {
				any = true;
				first ||= (msg.usage.input_tokens ?? 0) + (msg.usage.cache_read_input_tokens ?? 0) + (msg.usage.cache_creation_input_tokens ?? 0);
				for (const c of msg.content ?? []) {
					if (c.type !== 'tool_use') continue;
					// The Read tool, and whole-file reads from the shell (cat, sed -n, head, tail).
					const files = c.name === 'Read' && c.input?.file_path ? [c.input.file_path]
						: c.name === 'Bash' ? [...String(c.input?.command ?? '').matchAll(/\b(?:cat|head|tail|sed -n '?[\d,p]+'?)\s+(?:-n\s*\d+\s+)?([^\s|;&>]+\.(?:md|json|ts|tsx|js|mjs|py|cs))\b/g)].map((m) => m[1]) : [];
					for (const f0 of files) {
						const rel = slash(f0).replace(/^.*?\/(?=(docs|src|\.relay|\.claude|\.agents)\/)/, '');
						reads[rel] = (reads[rel] ?? 0) + 1;
					}
				}
			}
			if (d.type === 'user' && Array.isArray(msg.content)) for (const c of msg.content) {
				const m = c.type === 'text' && c.text?.match(/^Base directory for this skill: .*?\/(relay-[\w-]+)/);
				if (m) { const l = (res.loads[m[1]] ??= { n: 0, tokens: 0 }); l.n++; l.tokens += tok(c.text); }
			}
		}
		if (!any) continue;
		res.sessions++;
		res.startCtx.push(first);
		for (const [r, n] of Object.entries(reads)) if (n > 1) { const x = (res.rereads[r] ??= { sessions: 0, extra: 0 }); x.sessions++; x.extra += n - 1; }
	}
	return res;
}
function cmdStats(args) {
	const root = mainCheckout(args.project ?? process.cwd());
	const { cfg, out } = plan(root);
	const { targets, over, budgets } = sizeOf(root, out);
	const since = args.since ? Date.parse(args.since) : Date.now() - 14 * 864e5;
	const used = args.check ? null : sessionStats(root, cfg, since);
	if (args.json) { console.log(JSON.stringify({ targets, over, budgets, sessions: used }, null, 2)); if (args.check && over.length) process.exitCode = 1; return; }
	if (!args.check) {
		console.log('≈ tokens (characters / 4)\n');
		for (const [t, v] of Object.entries(targets)) {
			console.log(`${t}: ${v.always} in every session (descriptions of ${Object.keys(v.skills).length} skills, ${Object.keys(v.agents).length} agents)`);
			console.log(`  ${'skill'.padEnd(20)} ${'desc'.padStart(5)} ${'SKILL.md'.padStart(9)} ${'folder'.padStart(7)}`);
			for (const [k, s] of Object.entries(v.skills).sort((a, b) => b[1].skill - a[1].skill)) console.log(`  ${k.padEnd(20)} ${String(s.desc).padStart(5)} ${String(s.skill).padStart(9)} ${String(s.folder).padStart(7)}`);
		}
		if (used.sessions) {
			const med = [...used.startCtx].sort((a, b) => a - b)[Math.floor(used.startCtx.length / 2)];
			console.log(`\nClaude Code, ${used.sessions} session(s) since ${new Date(since).toISOString().slice(0, 10)}: first call carries ${usage.kfmt(med)} (median) — system prompt, CLAUDE.md, tools and descriptions`);
			for (const [k, l] of Object.entries(used.loads).sort((a, b) => b[1].tokens - a[1].tokens)) console.log(`  ${k.padEnd(20)} loaded ${l.n}× · ${usage.kfmt(l.tokens)}`);
			const rr = Object.entries(used.rereads).sort((a, b) => b[1].extra - a[1].extra).slice(0, 8);
			if (rr.length) { console.log('  read again in the same session:'); for (const [r, x] of rr) console.log(`    ${r} — ${x.extra} extra read(s) in ${x.sessions} session(s)`); }
		}
	}
	for (const o of over) console.log(`over budget: ${o}`);
	if (args.check) { console.log(over.length ? `${over.length} over budget` : 'within budget'); if (over.length) process.exitCode = 1; }
}

// Decisions that changed an earlier one: `- YYYY-MM-DD — … supersedes …` lines under `## Decisions` in a feature's docs.
function changedDecisions(root, cfg, feature, { all = false } = {}) {
	const fdir = path.join(root, cfg.paths.docs, 'features', feature);
	const out = [];
	for (const f of exists(fdir) ? fs.readdirSync(fdir).filter((x) => x.endsWith('.md')) : []) {
		const sec = fs.readFileSync(path.join(fdir, f), 'utf8').split(/^## /m).find((x) => /^Decisions\b/.test(x)) ?? '';
		for (const m of sec.matchAll(/^- (\d{4}-\d{2}-\d{2})\b(.*)$/gm)) {
			if (!all && !/supersede|replace/i.test(m[2])) continue;
			// When the line was written: the commit that added it, else the file's last change (not committed yet).
			let at = '';
			try { at = git(root, ['log', '-1', '--format=%cI', '-S', m[0], '--', path.join(cfg.paths.docs, 'features', feature, f)]); } catch {}
			out.push({ date: m[1], file: f, at: at ? new Date(at).toISOString() : fs.statSync(path.join(fdir, f)).mtime.toISOString() });
		}
	}
	return out;
}

// Where an item's time went, in minutes: the agent working, waiting for the user, a blocker or an open PR, and no activity.
// Work is measured from the marks an agent leaves (history, Claude's messages): a longer silence than IDLE counts as idle,
// which also catches waits nobody recorded.
const IDLE = 30;
function timeSplit(st, begun, end, marks) {
	const t0 = Date.parse(begun), t1 = Date.parse(end ?? now());
	const out = { work: 0, user: 0, blocked: 0, idle: 0 };
	if (!(t1 > t0)) return out;
	const points = [...(st.history ?? []).map((h) => ({ t: Date.parse(h.at), e: h.event })), ...marks.map((t) => ({ t }))].filter((p) => p.t >= t0 && p.t < t1).sort((a, b) => a.t - b.t);
	let mode = 'work', from = t0;
	const until = (t) => {
		const m = (t - from) / 6e4;
		out[mode === 'work' && m > IDLE ? 'idle' : mode] += m;
		from = t;
	};
	for (const { t, e } of points) {
		until(t);
		if (!e) continue; // the agent's messages while an item waits are the conversation about it: still waiting
		if (/^status waiting/.test(e)) mode = 'user';
		else if (/^status blocked/.test(e) || /^set (.* )?pr=/.test(e)) mode = 'blocked';
		else if (/^status ready/.test(e) || (mode === 'work' && /^unlock/.test(e))) mode = 'idle'; // waiting and an open PR drop the lock too
		else if (/^(status active|started|resumed|lock|phase|worktree|gate)/.test(e)) mode = 'work';
	}
	until(t1);
	return out;
}
const mins = (m) => (m < 0.5 ? '—' : m < 90 ? `${Math.round(m)}m` : `${(m / 60).toFixed(1)}h`);
// The same failure in several items, whatever the ids, dates, paths and numbers in it: compared by its first words.
const failKey = (why) => why.replace(/\S*[\\/]\S*/g, ' ').replace(/\b[A-Z][A-Z0-9]*-\d+\b/g, ' ').replace(/\b[\d.:-]+\b/g, ' ').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ').slice(0, 7).join(' ');
function repeats(rows) {
	const by = new Map();
	for (const r of rows) for (const why of r.failWhy) {
		if (/^FAIL — /.test(why)) continue; // only the summary was recorded: nothing to compare
		const g = by.get(failKey(why)) ?? { why, ids: new Set() };
		g.ids.add(r.id);
		by.set(failKey(why), g);
	}
	return [...by.values()].filter((g) => g.ids.size > 1).sort((a, b) => b.ids.size - a.ids.size);
}
// Blocker and Major findings of the reviews and QA: what the gate let through. Severity is on the line or in the heading above.
function findings(root, st) {
	const out = [];
	let files = [];
	try { files = fs.readdirSync(itemDir(root, st)).filter((f) => /^(review.*|qa)\.md$/.test(f)).sort(); } catch {}
	for (const f of files) {
		let head = '';
		for (const l of fs.readFileSync(path.join(itemDir(root, st), f), 'utf8').split('\n')) {
			if (/^#/.test(l)) { head = l.match(/^#+\s*(blocker|major|minor)/i)?.[1] ?? ''; continue; }
			const item = l.match(/^(?:[-*]|\d+\.)\s+(.*)/)?.[1];
			const sev = item && (item.slice(0, 40).match(/\b(blocker|major|minor)\b/i)?.[1] ?? head);
			if (/^(blocker|major)$/i.test(sev ?? '') && !/^none\b/i.test(item)) out.push({ file: f, severity: sev.toLowerCase(), text: item.replace(/\s+/g, ' ').slice(0, 180) });
		}
	}
	return out;
}
function cmdReport(args) {
	const root = mainCheckout(process.cwd());
	const dir = path.join(root, '.relay', 'work');
	const all = exists(dir) ? fs.readdirSync(dir).filter((d) => exists(path.join(dir, d, 'state.json'))).map((d) => readJson(path.join(dir, d, 'state.json'))) : [];
	let items = all;
	if (args.feature) items = items.filter((s) => s.feature === args.feature || s.id === args.feature);
	if (args.since) items = items.filter((s) => (s.created ?? '') >= args.since);
	if (!items.length) return console.log('no items');
	items.sort((a, b) => (a.created ?? '').localeCompare(b.created ?? ''));
	const k = usage.kfmt;
	const events = usage.readUsage(Math.min(...items.map((s) => Date.parse(s.created) || Date.now())));
	// Each event goes to the items it belongs to most closely (own worktree over a shared window), split evenly between them,
	// so items worked on side by side in one session (relay-run) don't each count the whole session.
	const strengths = all.map((s) => [s.id, usage.strength(s, root)]);
	const share = new Map(items.map((s) => [s.id, usage.zero()]));
	const marks = new Map(items.map((s) => [s.id, []]));
	for (const ev of events) {
		const hits = strengths.map(([id, f]) => [id, f(ev)]).filter(([, v]) => v > 0);
		if (!hits.length) continue;
		const best = Math.max(...hits.map(([, v]) => v));
		const owners = hits.filter(([, v]) => v === best).map(([id]) => id);
		for (const id of owners) if (share.has(id)) { usage.addShare(share.get(id), ev, 1 / owners.length); marks.get(id).push(ev.t); }
	}
	const hours = (a, b) => { if (!a || !b) return '—'; const m = (Date.parse(b) - Date.parse(a)) / 6e4; return m < 90 ? `${Math.round(m)}m` : `${(m / 60).toFixed(1)}h`; };
	const rows = items.map((s) => {
		const h = s.history ?? [];
		const done = h.find((x) => /^phase done|^status done|^split/.test(x.event))?.at;
		// Time counts from when an agent picked it up, not from when it was planned.
		const begun = begunAt(s);
		const u = share.get(s.id);
		return {
			id: s.id, track: s.track, status: s.status, time: hours(begun, done ?? (s.status === 'done' ? s.updated : null)),
			split: timeSplit(s, begun, done ?? (s.status === 'done' ? s.updated : null), marks.get(s.id)),
			gateFails: h.filter((x) => /^gate fail/.test(x.event)).length,
			failWhy: h.filter((x) => /^gate fail: /.test(x.event)).map((x) => x.event.slice(11)),
			waits: h.filter((x) => /^status (waiting|blocked)/.test(x.event)).length,
			agents: [...new Set([...h.map((x) => x.agent), s.lastAgent].map(usage.agentName).filter((a) => a && !['cli', 'user'].includes(a)))].join('+') || '—',
			io: Math.round(u.input + u.output), cache: Math.round(u.cacheRead), title: s.title,
			// Tokens come from Claude Code's transcripts only: another agent's work isn't 0, it isn't measured.
			measured: Math.round(u.input + u.output) > 0 || !/antigravity|codex|gemini|cursor|copilot/.test([...h.map((x) => usage.agentName(x.agent) ?? '')].join(' ')),
		};
	});
	// A decision changed while the feature was in progress → every item worked on since should cite it (by date) in its handoff.
	const cfg = loadConfig(root);
	for (const [i, st] of items.entries()) {
		if (!st.feature) continue;
		// Items finished before the decision was written are not expected to know it.
		const applies = changedDecisions(root, cfg, st.feature).filter((d) => (st.updated ?? '') > d.at);
		if (!applies.length) continue;
		let handoff = '';
		try { handoff = fs.readFileSync(path.join(itemDir(root, st), 'handoff.md'), 'utf8'); } catch {}
		rows[i].decisions = applies.map(({ date, file }) => ({ date, file, cited: handoff.includes(date) }));
	}
	if (args.json) return console.log(JSON.stringify(rows, null, 2));
	// For a report to Relay's maintainers: no ids, titles, paths or decision files, only what Relay did. Markdown, ready for an issue.
	if (args.anon) {
		const pkg = readJson(path.join(HOME, 'package.json'));
		console.log(`Relay ${pkg.version} · ${rows.length} items · vcs ${cfg.vcs.type} · tracker ${cfg.tracker?.type ?? 'none'} · agents ${[...new Set(rows.flatMap((r) => r.agents.split('+')))].filter((a) => a !== '—').join(', ') || '—'}\n`);
		console.log('| # | track | status | time | work | user | blocked/PR | idle | gate fails | waits | agents | tokens | cache reads |\n|---|---|---|---|---|---|---|---|---|---|---|---|---|');
		rows.forEach((r, i) => console.log(`| ${i + 1} | ${r.track} | ${r.status} | ${r.time} | ${['work', 'user', 'blocked', 'idle'].map((x) => mins(r.split[x])).join(' | ')} | ${r.gateFails} | ${r.waits} | ${r.agents} | ${r.measured ? k(r.io) : 'n/a'} | ${r.measured ? k(r.cache) : 'n/a'} |`));
		return console.log(`\nReport to: ${pkg.bugs?.url ?? 'Relay\'s issue tracker'}`);
	}
	console.log('id             track    status   time    work   user   block  idle   gate✗ waits agents          tokens  cache   title');
	for (const r of rows) console.log(`${r.id.padEnd(14)} ${r.track.padEnd(8)} ${r.status.padEnd(8)} ${r.time.padEnd(7)} ${['work', 'user', 'blocked', 'idle'].map((x) => mins(r.split[x]).padEnd(6)).join(' ')} ${String(r.gateFails).padEnd(5)} ${String(r.waits).padEnd(5)} ${r.agents.padEnd(15)} ${(r.measured ? k(r.io) : 'n/a').padEnd(7)} ${(r.measured ? k(r.cache) : 'n/a').padEnd(7)} ${r.title}`);
	const sum = (f) => rows.reduce((a, r) => a + r[f], 0);
	const top = [...rows].sort((a, b) => b.cache - a.cache)[0];
	for (const r of rows) for (const why of r.failWhy) console.log(`gate ✗ ${r.id}: ${why}`);
	for (const g of repeats(rows)) console.log(`repeat ×${g.ids.size} (${[...g.ids].join(', ')}): ${g.why}`);
	if (args.findings) for (const s of items) {
		for (const f of findings(root, s)) console.log(`${f.severity} ${s.id} (${f.file}): ${f.text}`);
		let cause = '';
		try { cause = fs.readFileSync(path.join(itemDir(root, s), 'handoff.md'), 'utf8').match(/^## Cause\n([\s\S]*?)(?=\n## |$(?![\s\S]))/m)?.[1] ?? ''; } catch {}
		if (cause.trim()) console.log(`cause ${s.id}: ${cause.replace(/\s+/g, ' ').trim().slice(0, 300)}`);
	}
	for (const r of rows) for (const d of r.decisions ?? []) console.log(d.cited ? `decision ${d.date} (${d.file}): ${r.id} cites it` : `⚠ decision ${d.date} (${d.file}) changed an earlier one: ${r.id}'s handoff doesn't cite it — check it follows the new decision`);
	const total = (x) => mins(rows.reduce((a, r) => a + r.split[x], 0));
	console.log(`time: agent ${total('work')} · waiting for the user ${total('user')} · blocker or open PR ${total('blocked')} · no activity over ${IDLE} min ${total('idle')}`);
	console.log(`${rows.length} item(s) · gate failures ${sum('gateFails')} · waits ${sum('waits')} · tokens ${k(sum('io'))} · cache reads ${k(sum('cache'))}${top?.cache ? ` · most context: ${top.id}` : ''}`);
}

// ---------- origin ----------
// Where lines of code came from: the commit that last changed them, its PR and its work item. From git and Relay's own
// state only (no network). Uncommitted edits don't count: a fix in progress must not hide what it fixes.
function cmdOrigin(args) {
	if (!args._.length) die('usage: relay origin <file>[:<from>[-<to>]] …');
	const top = tryGit(process.cwd(), ['rev-parse', '--show-toplevel']) ?? die('not a git repository');
	const root = mainCheckout(process.cwd());
	const wdir = path.join(root, '.relay', 'work');
	const items = exists(wdir) ? fs.readdirSync(wdir).filter((d) => exists(path.join(wdir, d, 'state.json'))).map((d) => readJson(path.join(wdir, d, 'state.json'))) : [];
	const found = new Map(); // commit -> where it is seen
	for (const a of args._) {
		const [, file, from, to] = String(a).match(/^(.+?)(?::(\d+)(?:-(\d+))?)?$/);
		const rel = slash(path.relative(top, path.resolve(fs.realpathSync.native(process.cwd()), file)));
		const r = spawnSync('git', ['blame', '-w', '-M', '--line-porcelain', ...(from ? ['-L', `${from},${to ?? from}`] : []), 'HEAD', '--', rel], { cwd: top, encoding: 'utf8', maxBuffer: 256 << 20 });
		if (r.status !== 0) die(`${a}: ${r.stderr.trim().split('\n')[0]}`);
		for (const m of r.stdout.matchAll(/^([0-9a-f]{40}) \d+ (\d+)/gm)) {
			const lines = found.get(m[1]) ?? new Map();
			lines.set(rel, [...(lines.get(rel) ?? []), Number(m[2])]);
			found.set(m[1], lines);
		}
	}
	const ranges = (n) => n.reduce((o, x) => { const l = o.at(-1); if (l && l[1] === x - 1) l[1] = x; else o.push([x, x]); return o; }, []).map(([x, y]) => (x === y ? x : `${x}-${y}`)).join(',');
	const rows = [...found].map(([hash, lines]) => {
		const [date, subject] = git(top, ['log', '-1', '--format=%cI%x09%s', hash]).split('\t');
		// The merge that brought it in names the PR and the branch: the oldest one whose first parent didn't have it yet (a
		// commit made straight on the base has none). A squashed PR has its number in the subject.
		const merge = (tryGit(top, ['log', '--merges', '--reverse', '--ancestry-path', '--format=%H%x09%s', `${hash}..HEAD`]) ?? '').split('\n').map((l) => l.split('\t'))
			.filter(([, s]) => /pull request #?\d+|^Merged PR \d+/i.test(s ?? '')).slice(0, 5).find(([h]) => tryGit(top, ['merge-base', '--is-ancestor', hash, `${h}^1`]) === null)?.[1] ?? '';
		const pr = (subject.match(/\(#(\d+)\)\s*$/) ?? subject.match(/^Merged PR (\d+)/) ?? merge.match(/(?:pull request #?|^Merged PR )(\d+)/i))?.[1] ?? null;
		const inFiles = [...new Set((tryGit(top, ['show', '--name-only', '--format=', hash]) ?? '').match(/(?<=^\.relay\/work\/)[^/\n]+/gm) ?? [])];
		const said = `${subject} ${merge}`.toLowerCase();
		const byPr = items.filter((s) => pr && new RegExp(`(^|[/#])${pr}$`).test(s.pr ?? ''));
		const item = (byPr.length > 1 ? { id: byPr.map((s) => s.id).join(', ') } : byPr[0])
			?? (inFiles.length === 1 ? items.find((s) => s.id === inFiles[0]) ?? { id: inFiles[0] } : null)
			?? items.find((s) => (s.branch && said.includes(s.branch.toLowerCase())) || new RegExp(`(^|[^a-z0-9])${s.id.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z0-9]|$)`).test(said));
		return { commit: hash.slice(0, 8), date: date.slice(0, 10), subject, pr, item: item?.id ?? null, title: item?.title ?? null, lines: [...lines].map(([f, n]) => `${f}:${ranges(n)}`) };
	}).sort((a, b) => b.date.localeCompare(a.date));
	if (args.json) return console.log(JSON.stringify(rows, null, 2));
	const max = 10;
	for (const r of rows.slice(0, max)) console.log(`${r.commit} ${r.date} ${r.subject}${r.pr ? ` · PR ${r.pr}` : ''}${r.item ? ` · item ${r.item}${r.title ? ` ${r.title}` : ''}` : ''} — ${r.lines.join(' ')}`);
	if (rows.length > max) console.log(`… ${rows.length - max} older commit(s): name fewer lines`);
}

// ---------- autonomy ----------
// Can this item run without stopping at plan and commit? Deterministic: the agent asks, the CLI answers.
function cmdAuto(args) {
	const root = mainCheckout(process.cwd());
	const cfg = loadConfig(root);
	const a = cfg.autonomy;
	const id = validId(args._[0]);
	const st = loadState(root, id);
	const no = [];
	if (!a.enabled) no.push('autonomy is off in the config (autonomy.enabled)');
	if (!a.tracks.includes(st.track)) no.push(`track ${st.track} (allowed: ${a.tracks.join(', ')})`);
	if (!cfg.checks.build && !cfg.checks.test) no.push('no build or test command for the gate');
	if (!st.signals) no.push('no signals yet: run `relay track <id>` first');
	else {
		if (st.signals.riskyFiles.length || st.signals.riskyWords.length) no.push(`risky: ${[...st.signals.riskyFiles, ...st.signals.riskyWords].slice(0, 5).join(', ')}`);
		if (st.signals.files > a.maxFiles) no.push(`${st.signals.files} files (max ${a.maxFiles})`);
	}
	const h = path.join(itemDir(root, st), 'handoff.md');
	const ctx = exists(h) ? (fs.readFileSync(h, 'utf8').split(/^## /m).find((x) => x.startsWith('Context')) ?? '') : '';
	if (!/^\s*1[.)]\s+\S/m.test(ctx)) no.push('no numbered acceptance criteria in the handoff Context');
	if (st.status !== 'active') no.push(`status ${st.status}`);
	console.log(no.length ? `no — ${no.join('; ')}` : `ok — ${id} may run on its own until the branch is ready (PR still asks)`);
	if (no.length) process.exitCode = 1;
}

// ---------- integrations ----------
// Private, per-machine instructions (your own tracker, a time log…) kept outside the repo in ~/.relay/integrations/<name>.md
// and enabled per project in .relay/local.json. Skills only call `relay hooks <event>`; names never reach generated files.
const integrationsDir = () => process.env.RELAY_INTEGRATIONS ?? path.join(os.homedir(), '.relay', 'integrations');
const HOOK_EVENTS = ['tracker', 'start', 'waiting', 'pr', 'done'];
function readIntegration(name) {
	const f = path.join(integrationsDir(), `${name}.md`);
	if (!exists(f)) return null;
	const text = fs.readFileSync(f, 'utf8');
	const fm = text.match(/^---\n([\s\S]*?)\n---/);
	const events = csv(fm?.[1].match(/^events:\s*(.+)$/m)?.[1]) ?? HOOK_EVENTS;
	return { name, file: slash(f), events };
}
function cmdIntegration(args) {
	const root = mainCheckout(process.cwd());
	const lf = path.join(root, '.relay', 'local.json');
	const local = exists(lf) ? readJson(lf) : {};
	const list = new Set(local.integrations ?? []);
	const [action, name] = args._;
	if (action === 'list' || !action) {
		const all = exists(integrationsDir()) ? fs.readdirSync(integrationsDir()).filter((f) => f.endsWith('.md')).map((f) => f.slice(0, -3)) : [];
		if (!all.length) return console.log(`no integrations in ${slash(integrationsDir())}`);
		for (const n of all) console.log(`${list.has(n) ? '●' : '○'} ${n} — ${readIntegration(n).events.join(', ')}`);
		return;
	}
	if (!/^[a-z0-9][a-z0-9-]*$/.test(name ?? '')) die('integration name: lowercase letters, digits and dashes');
	if (action === 'add') {
		if (args.file) {
			const src = path.resolve(expand(args.file));
			if (!exists(src)) die(`no file ${src}`);
			fs.mkdirSync(integrationsDir(), { recursive: true });
			fs.copyFileSync(src, path.join(integrationsDir(), `${name}.md`));
		}
		if (!readIntegration(name)) die(`no ${slash(integrationsDir())}/${name}.md — pass --file <instructions.md>`);
		list.add(name);
	} else if (action === 'remove') list.delete(name);
	else die(`unknown integration action "${action}" (list | add | remove)`);
	local.integrations = [...list];
	writeJson(lf, local);
	addExcludes(root, loadConfig(root), []);
	console.log(`${action === 'add' ? 'enabled' : 'disabled'} ${name} in this project (.relay/local.json, not committed)`);
}
async function cmdHooks(args) {
	const root = mainCheckout(process.cwd());
	const event = args._[0];
	if (!HOOK_EVENTS.includes(event)) die(`event: ${HOOK_EVENTS.join(' | ')}`);
	const lf = path.join(root, '.relay', 'local.json');
	const local = exists(lf) ? readJson(lf) : {};
	const names = local.integrations ?? [];
	// Work on an item starts here (relay-task, relay-continue, relay-run): make sure the dashboard runs — one for all projects.
	// Off with "dashboard": false in .relay/local.json or RELAY_NO_DASHBOARD=1.
	if (event === 'start' && local.dashboard !== false && !process.env.RELAY_NO_DASHBOARD) {
		const { ensureDashboard } = await import('./dashboard.mjs');
		console.error(await ensureDashboard({ port: Number(local.dashboardPort ?? 4318) }));
	}
	if (event === 'start') {
		const { liveContext, kfmt } = await import('./usage.mjs');
		const ctx = liveContext(root), limit = local.contextWarn ?? 150000;
		if (ctx > limit) console.log(`STOP: this session already carries ${kfmt(ctx)} tokens of context and every step re-reads all of it. Tell the user: run /clear, then relay-continue ${args._[1] ?? '<id>'} — and wait.`);
	}
	const hits = names.map(readIntegration).filter((x) => x && x.events.includes(event));
	if (!hits.length) return console.log('none');
	for (const x of hits) console.log(event === 'tracker' ? `follow ${x.file} for every tracker action` : `follow ${x.file} — section "${event}"${args._[1] ? ` for item ${args._[1]}` : ''}`);
}

// ---------- resume ----------
// Everything an agent needs to pick an item up, in one call: state, lock, handoff, what git says, and the next commands.
// Each separate call re-reads the agent's whole session, so relay-continue starts with this one.
const NEXT_STEPS = {
	build: (id) => [`build: finish the code and its tests (the handoff's Plan and Next), then \`relay state ${id} advance\``],
	verify: (id) => [`verify: \`relay gate ${id}\` (FAIL → fix from its error lines, run it again); reviews and qa as relay-task step 5 says`],
	ship: (id) => [`ship: summary; the commit checkpoint of relay-task step 6 (it says whether to ask first); then one call: \`relay ship ${id} --agent <you> --message "…" [--files a,b] --summary "…" --next "…"\``],
};
async function cmdResume(args) {
	const root = mainCheckout(process.cwd());
	const id = args._[0];
	validId(id);
	const agent = args.agent ?? die('resume needs --agent <you>');
	if (!exists(stateFile(root, id))) {
		// Started elsewhere: its handoff came with the branch. Rebuild the local state from it.
		const here = path.join(process.cwd() === root ? root : path.resolve(process.cwd()), '.relay', 'work', id, 'handoff.md');
		const hf0 = [here, path.join(root, '.relay', 'work', id, 'handoff.md')].find(exists);
		if (!hf0) die(`no state and no handoff for "${id}" here. A new item → relay-task ${id}. Started on another machine without committing its handoff → the branch's commits and the docs are what you have.`);
		const text = fs.readFileSync(hf0, 'utf8');
		const mark = text.match(/<!-- relay: track (\w+) · phase (\w+) -->/);
		const cfg0 = loadConfig(root);
		const dir0 = path.dirname(path.dirname(path.dirname(path.dirname(hf0))));
		const st0 = { id, title: text.match(/^# \S+ — (.*)$/m)?.[1] ?? '', track: mark?.[1] ?? 'quick', phase: mark?.[2] ?? 'build', status: 'active', base: `${cfg0.git.remote}/${cfg0.git.base}`, branch: tryGit(dir0, ['branch', '--show-current']) || null, worktree: slash(dir0), feature: null, parent: null, children: [], lock: null, gate: null, signals: null, created: now(), updated: null, history: [] };
		if (!TRACKS[st0.track]?.includes(st0.phase)) { st0.track = 'quick'; st0.phase = 'build'; }
		saveState(root, st0, 'state rebuilt from the committed handoff', agent);
		console.log(`${id}: no local state; rebuilt from ${slash(path.relative(root, hf0))} (phase ${st0.phase}). The gate runs again before shipping.`);
	}
	const st = loadState(root, id);
	if (st.status === 'ready') return console.log(`${id} is a planned task nobody started: follow relay-task ${id} instead.`);
	if (st.status === 'done') { print(st, {}); return console.log(`\n${id} is done. Nothing to resume.`); }
	if (!lockFree(st, agent) && !args.take) die(`locked by ${st.lock.agent} since ${st.lock.at} (< ${LOCK_MINUTES} min). Ask the user, then run it again with --take.`);
	const prev = st.lock?.agent && st.lock.agent !== agent ? st.lock.agent : null;
	st.lock = { agent, at: now() };
	saveState(root, st, `resumed by ${agent}${prev ? ` (lock taken over from ${prev})` : ''}`, agent);
	print(st, {});
	// The handoff without its template hints and empty sections.
	const hf = path.join(itemDir(root, st), 'handoff.md');
	const handoff = exists(hf)
		? fs.readFileSync(hf, 'utf8').replace(/<!--[\s\S]*?-->\n?/g, '').split(/\n(?=## )/).filter((sec) => !/^## [^\n]+\n(\s*\([^)]*\)\s*)?\s*$/.test(sec)).join('\n').replace(/^# .*\n+/, '').trim()
		: '';
	console.log(`\n--- handoff (${slash(path.relative(process.cwd(), hf)) || hf}) ---\n${handoff || '(empty: the git lines below are all there is)'}`);
	const dir = st.worktree && exists(st.worktree) ? st.worktree : root;
	const cfg = loadConfig(root);
	const base = [st.base, cfg.git.base].find((b) => b && tryGit(dir, ['rev-parse', '--verify', '-q', b])) ?? null;
	const lines = (a) => (tryGit(dir, a) ?? '').trim();
	console.log(`\n--- git (${slash(dir)}${base ? `, against ${base}` : ''}) ---`);
	console.log(`branch ${lines(['branch', '--show-current']) || '(detached)'}`);
	if (base) console.log(`commits:\n${lines(['log', '--oneline', `${base}..HEAD`]) || '(none)'}\ndiff --stat:\n${lines(['diff', '--stat', base]) || '(none)'}`);
	console.log(`uncommitted:\n${lines(['status', '--short']) || '(none)'}`);
	console.log(`\n--- next (phase ${st.phase}) ---`);
	if (st.status === 'waiting' || st.status === 'blocked') console.log(`- it was ${st.status}${st.waiting ? `: ${st.waiting}` : ''}. An ANSWER line in the handoff's Next → \`relay state ${id} status active\` and go on; none → ask the user that question again.`);
	const rest = TRACKS[st.track].slice(TRACKS[st.track].indexOf(st.phase)).filter((ph) => ph !== 'done');
	if (!NEXT_STEPS[st.phase]) console.log(`- ${st.phase}: follow relay-task from this phase`);
	for (const ph of rest) if (NEXT_STEPS[ph]) console.log(`- ${NEXT_STEPS[ph](id)}`);
	console.log(`- at each checkpoint: \`relay handoff ${id} --summary "…" --next "…"\` (and \`--done "…"\` for a finished step)`);
	console.log(`- files the handoff doesn't mention changed → read only their diffs; tell the user in ≤ 6 lines where it stands before going on`);
	console.log('');
	await cmdHooks({ _: ['start', id] });
}

// ---------- handoff ----------
// Checkpoints without reading and rewriting the file: Summary and Next are replaced, Done gets a line.
function cmdHandoff(args) {
	const root = mainCheckout(process.cwd());
	const id = args._[0];
	validId(id);
	const hf = path.join(exists(stateFile(root, id)) ? itemDir(root, loadState(root, id)) : workDir(root, id), 'handoff.md');
	if (!exists(hf)) die(`no handoff for "${id}": start it with relay state ${id} init`);
	if (args.summary === undefined && args.next === undefined && args.done === undefined) return console.log(fs.readFileSync(hf, 'utf8'));
	let text = fs.readFileSync(hf, 'utf8');
	const section = (name, body, append) => {
		const re = new RegExp(`(## ${name}\\n)([\\s\\S]*?)(?=\\n## |$)`);
		if (!re.test(text)) text = `${text.trimEnd()}\n\n## ${name}\n`;
		text = text.replace(re, (_, head, old) => {
			const kept = append ? old.replace(/^\s*\([^)]*\)\s*$/m, '').trimEnd() : '';
			return `${head}${kept ? `${kept}\n` : ''}${body.trim()}\n`;
		});
	};
	if (args.summary !== undefined) section('Summary', String(args.summary));
	if (args.done !== undefined) section('Done', `- ${String(args.done).replace(/^- /, '')}`, true);
	let kept = 0;
	if (args.next !== undefined) {
		// Next is this item's own next step. Lines in the old Next about other items (agents leave notes for later tasks
		// there) move to "For other tasks" instead of being lost when Next is replaced, as at ship.
		const next = String(args.next);
		const old = text.match(/## Next\n([\s\S]*?)(?=\n## |$)/)?.[1] ?? '';
		const others = old.split('\n').map((l) => l.trim()).filter((l) => l && !/^\(.*\)$/.test(l))
			.filter((l) => (l.match(/\b[A-Z][A-Z0-9]*-\d+\b/g) ?? []).some((x) => x !== id) && !next.includes(l.replace(/^(\d+\.|[-*])\s+/, '')))
			.map((l) => `- ${l.replace(/^(\d+\.|[-*])\s+/, '')}`);
		if (others.length) {
			const re = /(## For other tasks\n)([\s\S]*?)(?=\n## |$)/;
			if (!re.test(text)) text = /\n## Next\n/.test(text) ? text.replace(/\n## Next\n/, '\n## For other tasks\n\n## Next\n') : `${text.trimEnd()}\n\n## For other tasks\n`;
			text = text.replace(re, (_, head, body) => {
				const have = body.replace(/^\s*\([^)]*\)\s*$/m, '').trimEnd();
				const add = others.filter((l) => !have.includes(l.slice(2)));
				kept = add.length;
				return `${head}${[have, ...add].filter(Boolean).join('\n')}\n`;
			});
		}
		section('Next', next);
	}
	write(hf, text);
	console.log(`${id}: handoff updated${kept ? ` (${kept} line(s) of Next about other items kept in "For other tasks")` : ''}`);
}

// ---------- start / ship ----------
// The steps every item begins and ends with, one call each: every separate call re-reads the agent's whole session.
async function cmdStart(args) {
	const root = mainCheckout(process.cwd());
	const id = validId(args._[0]);
	const agent = args.agent ?? die('start needs --agent <you>');
	if (!exists(stateFile(root, id))) {
		if (!args.title) die(`"${id}" is new: pass --title "<title>" (and --track, --feature if known)`);
		cmdState({ ...args, _: [id, 'init'] });
	} else {
		const st = loadState(root, id);
		if (st.status !== 'ready') die(`"${id}" is already started (phase ${st.phase}, status ${st.status}): use \`relay resume ${id} --agent ${agent}\``);
		if (!lockFree(st, agent) && !args.take) die(`locked by ${st.lock.agent} since ${st.lock.at} (< ${LOCK_MINUTES} min). Ask the user, then pass --take.`);
		st.lock = { agent, at: now() };
		st.status = 'active';
		st.waiting = null;
		saveState(root, st, 'started', agent);
		print(st, {});
	}
	process.stdout.write('map: ');
	cmdMap({ _: ['status'] });
	await cmdHooks({ _: ['start', id] });
}
async function cmdShip(args) {
	const root = mainCheckout(process.cwd());
	const id = validId(args._[0]);
	const agent = args.agent ?? die('ship needs --agent <you>');
	const cfg = loadConfig(root);
	let st = loadState(root, id);
	const say = (m) => console.log(m);
	// Second call of a PR flow: the PR is open.
	if (args.pr) {
		if (st.phase !== 'ship') die(`"${id}" is in ${st.phase}, not ship`);
		cmdState({ _: [id, 'set', `pr=${args.pr}`], agent });
		await cmdHooks({ _: ['pr', id] });
	} else {
		// The gate is stale when the code changed after it (a story's status line, a last fix): run it again here.
		if (st.phase === 'verify') {
			const dir0 = st.worktree && exists(st.worktree) ? st.worktree : root;
			if (!st.gate?.pass || gateStale(root, st, dir0)) {
				cmdGate({ _: [id], agent });
				if (!loadState(root, id).gate?.pass) die('gate FAIL: fix it, then ship again');
			}
			cmdState({ _: [id, 'advance'], agent });
		}
		st = loadState(root, id);
		if (st.phase !== 'ship') die(`"${id}" is in ${st.phase}: ship needs the gate passed (phase verify or ship)`);
		const dir = st.worktree && exists(st.worktree) ? st.worktree : root;
		// The handoff goes into the same commit: written after it, the branch would carry the old one and the worktree stay dirty.
		const rewrite = args.summary !== undefined || args.next !== undefined || args.done !== undefined;
		if (rewrite) cmdHandoff({ ...args, _: [id] });
		if (args.message) {
			const files = args.files ? String(args.files).split(',').map((f) => f.trim()).filter(Boolean) : null;
			if (!files && dir === root) die('no worktree: name what to commit with --files a,b (so nothing unrelated in the main checkout goes in)');
			const work = path.relative(dir, itemDir(root, st));
			git(dir, ['add', '-A', '--', ...(files ?? ['.']), ...(files && cfg.git.commitWork && exists(path.join(dir, work)) ? [work] : [])]);
			if (tryGit(dir, ['diff', '--cached', '--quiet']) === null) {
				git(dir, ['commit', '-q', '-m', String(args.message)]);
				say(`committed ${git(dir, ['log', '--oneline', '-1'])}`);
			} else say('nothing new to commit');
		}
		if (cfg.vcs.pr) {
			const back = rollbackLine(root, st);
			if (back) say(`for the PR body: Rollback: ${back}`);
			return say(`next: push the branch and open the PR as vcs.md says, then \`relay ship ${id} --agent ${agent} --pr <url>\``);
		}
	}
	cmdState({ _: [id, 'advance'], agent });
	await cmdHooks({ _: ['done', id] });
	if (!args.pr && !(args.summary !== undefined || args.next !== undefined || args.done !== undefined)) say(`rewrite the handoff: \`relay handoff ${id} --summary "<what shipped>" --next "<what is left, or: nothing open>"\``);
	cmdCost({ _: [id] });
}

// ---------- migrate from factory ----------
// Reads .factory/config.json of a project set up with the older "factory" and writes the Relay equivalent.
// A tracker Relay has no adapter for becomes a private integration in ~/.relay/integrations (never in the repo).
function cmdMigrate(args) {
	const root = mainCheckout(args.project ?? process.cwd());
	const ff = path.join(root, '.factory', 'config.json');
	if (!exists(ff)) die('no .factory/config.json here: nothing to migrate (use `relay init`)');
	if (exists(configFile(root)) && !args.force) die('.relay/config.json already exists (--force to overwrite)');
	const fc = readJson(ff);
	const notes = [];
	const remote = detectRemote(root);
	const userName = tryGit(root, ['config', 'user.name']) ?? '';
	// {initials}: the prefix the user's own branches already carry (e.g. ab/PROJ-12-…), else from git user.name.
	const prefixes = (tryGit(root, ['for-each-ref', '--format=%(refname:short)', 'refs/heads', 'refs/remotes']) ?? '').split('\n').map((b) => b.replace(/^[^/]+\/(?=[a-z]{1,4}\/)/, '').match(/^([a-z]{1,4})\/[A-Za-z]+-\d+/)?.[1]).filter(Boolean);
	const common = Object.entries(prefixes.reduce((a, p) => ((a[p] = (a[p] ?? 0) + 1), a), {})).sort((a, b) => b[1] - a[1])[0]?.[0];
	const initials = args.initials ?? common ?? ((/^[A-Za-z]{2,4}$/.test(userName) ? userName : userName.split(/[\s_.-]+/).filter(Boolean).map((w) => w[0]).join('')).toLowerCase() || 'me');
	const agents = [...new Set((fc.targets ?? ['claude']).map((t) => ({ claude: 'claude', antigravity: 'antigravity', codex: 'codex', agents: 'codex' })[t] ?? t))].filter((a) => AGENT_TARGET[a]);
	const fg = fc.git ?? {};
	const base = fg.base ?? 'main';
	const vt = fc.vcs?.type ?? 'local';
	const vcs = vt === 'github' ? { type: 'github', repo: fc.vcs.repo ?? remote.repo, draft: true }
		: vt === 'ado' ? { type: 'azure', org: fc.vcs.org ?? remote.org, project: fc.vcs.project ?? remote.project, repo: fc.vcs.repo ?? remote.repo, draft: true }
		: { type: 'local' };
	const ownBranches = fg.branch && fg.branch !== base;
	const branch = ownBranches ? fg.branch.replaceAll('{initials}', initials).replace(/\{short-kebab-description\}|\{description\}|\{slug\}/g, '{slug}') : 'feature/{id}-{slug}';
	const tt = fc.tracker?.type ?? 'local';
	let tracker = { type: 'none', label: 'stories', dir: 'docs/stories' };
	let integration = null;
	if (tt === 'github') tracker = { type: 'github', label: 'GitHub Issues', repo: fc.tracker.repo ?? vcs.repo };
	else if (tt === 'ado') tracker = { type: 'azure', label: 'Azure Boards', org: fc.tracker.org ?? vcs.org, project: fc.tracker.project ?? vcs.project, states: { active: 'Active', review: 'Resolved' } };
	else if (tt !== 'local' && tt !== 'none' && tt !== 'markdown') {
		tracker = { type: 'private', label: 'your tracker' };
		const src = ['.claude', '.agents', '.agent'].map((d) => path.join(root, d, 'skills', 'task', 'tracker.md')).find(exists);
		integration = `${tt}-${String(fc.tracker.project ?? path.basename(root)).toLowerCase()}`.replace(/[^a-z0-9-]/g, '-');
		if (src) {
			const body = fs.readFileSync(src, 'utf8').replace(/^<!--.*-->\n/m, '');
			const text = `---\nevents: tracker\n---\n<!-- moved from factory by relay migrate. Relay names: /task → relay-task, /task-continue → relay-continue, task notes → .relay/work/<id>/handoff.md -->\n\n${body}`;
			if (!args['dry-run']) { fs.mkdirSync(integrationsDir(), { recursive: true }); fs.writeFileSync(path.join(integrationsDir(), `${integration}.md`), text); }
		} else notes.push(`no generated tracker.md found for "${tt}": write ${slash(integrationsDir())}/${integration}.md yourself (events: tracker)`);
	}
	const fchk = fc.checks ?? {};
	// factory trimmed output with `| tail`; the gate keeps the output itself, and a pipe would hide a failing exit code.
	const cleanCheck = (c) => (c ?? '').replace(/\s*2>&1\s*\|\s*tail\s+-n\s*\d+\s*$/, '').replace(/\s*\|\s*tail\s+-n\s*\d+\s*$/, '').trim();
	const rules = [...(fc.scope?.rules ?? []), ...(fchk.extra ?? []).map((x) => (/^Before calling it done:/i.test(x) ? x : `Before calling it done: ${x}`)), ...(fc.skills?.notes ?? [])];
	const cfg = {
		agents: agents.length ? agents : ['claude'],
		language: { replies: fc.language?.replies ?? 'English', content: fc.language?.content ?? 'English' },
		tracker,
		vcs,
		git: { remote: fg.remote ?? 'origin', base, branch, worktrees: !!ownBranches && vcs.type !== 'local', ...(fg.commit ? { commit: fg.commit } : {}) },
		...(fc.paths?.worktrees ? { paths: { worktrees: fc.paths.worktrees } } : {}),
		checks: { build: cleanCheck(fchk.build), lint: cleanCheck(fchk.lint), test: cleanCheck(fchk.test) },
		copyLocal: fc.copyIgnored ?? [],
		worktreeSetup: fc.worktreeSetup ?? [],
		rules,
		review: { code: (fc.review?.default ?? []).includes('code') ? 'always' : 'risky' },
	};
	const show = (k, v) => console.log(`  ${k.padEnd(10)} ${v}`);
	console.log(`${args['dry-run'] ? 'would write' : 'writing'} .relay/config.json from .factory/config.json (factory profile ${fc.profile ?? '—'})`);
	show('agents', cfg.agents.join(', '));
	show('tracker', integration ? `private — instructions in ${slash(integrationsDir())}/${integration}.md (not in the repo)` : tracker.type);
	show('code', `${vcs.type}${vcs.repo ? ` ${vcs.repo}` : ''} · base ${base} · branch ${cfg.git.branch}${cfg.git.worktrees ? ' · worktrees' : ''}`);
	show('checks', `build ${cfg.checks.build || '—'} · test ${cfg.checks.test || '—'}`);
	show('rules', `${rules.length} project rule(s) carried over into relay-task`);
	if (args['dry-run']) return notes.forEach((n) => console.log(`  ! ${n}`));
	writeJson(configFile(root), cfg);
	if (integration) {
		const lf = path.join(root, '.relay', 'local.json');
		const local = exists(lf) ? readJson(lf) : {};
		local.integrations = [...new Set([...(local.integrations ?? []), integration])];
		writeJson(lf, local);
	}
	cmdUpdate({ project: root });
	// Open factory task notes → Relay items (state + handoff), so work in progress can continue with relay-continue.
	if (args.notes) {
		const dir = fc.paths?.notes ? path.resolve(root, expand(fc.paths.notes)) : path.join(root, '.factory', 'notes');
		let moved = 0, skippedMerged = 0;
		for (const f of exists(dir) ? fs.readdirSync(dir) : []) {
			if (!/^[A-Za-z0-9][\w.-]*\.md$/.test(f) || /\.(brief|review-[\w-]+)\.md$/.test(f) || f === 'plan.md') continue;
			const text = fs.readFileSync(path.join(dir, f), 'utf8');
			const head = text.split('\n').slice(0, 8).join('\n');
			const get = (k) => head.match(new RegExp(`(?:^|\\s)${k}:\\s*(.+?)(?=\\s{2,}\\w[\\w ]*:|$)`, 'm'))?.[1]?.trim();
			const step0 = get('Step') ?? '';
			if (!/^#\s+\S+\s+[—–-]+\s+/.test(text) && !get('Status') && !step0) continue; // a report kept next to the notes, not a task
			const status = (get('Status') ?? (/^done/i.test(step0) ? 'done' : 'in-progress')).toLowerCase();
			if (status === 'done') continue;
			// A note left open after its branch merged: nothing to continue.
			const br = get('Branch');
			if (br && br !== base && (tryGit(root, ['log', `${cfg.git.remote}/${base}`, '--merges', '--format=%s %b', '-n', '500']) ?? '').split('\n').some((l) => new RegExp(`[\\s/]${br.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\s|$)`).test(l))) { skippedMerged++; continue; }
			const id = f.slice(0, -3);
			if (exists(stateFile(root, id))) continue;
			const step = Number(get('Step')?.match(/^\d+/)?.[0] ?? 0);
			const phase = step <= 2 ? 'plan' : step <= 4 ? 'build' : step <= 6 ? 'verify' : 'ship';
			const title = text.match(/^#\s+\S+\s+[—–-]+\s+(.*)$/m)?.[1] ?? id;
			const wt = get('Worktree');
			const st = { id, title, track: 'quick', phase, status: status === 'waiting' || status === 'blocked' ? status : 'active', base: get('Base') ?? `${cfg.git.remote}/${base}`, branch: get('Branch') ?? null, worktree: wt && !/^(-|none|—)$/.test(wt) ? wt : null, feature: null, parent: null, children: [], lock: null, gate: null, signals: null, created: now(), updated: null, history: [], waiting: status === 'waiting' || status === 'blocked' ? (text.match(/WAITING:\s*(.+)/)?.[1] ?? '') : null };
			fs.mkdirSync(workDir(root, id), { recursive: true });
			saveState(root, st, `migrated from factory (step ${step})`, 'cli');
			write(path.join(workDir(root, id), 'handoff.md'), `# ${id} — ${title}\n\n<!-- Migrated from a factory task note: its sections follow. Relay phase: ${phase}. Re-run the gate before shipping. -->\n\n${text.split('\n').slice(1).join('\n')}`);
			moved++;
		}
		console.log(`${moved} open factory note(s) → .relay/work (continue each with relay-continue <id>)${skippedMerged ? `; ${skippedMerged} skipped: their branch is already merged` : ''}`);
	}
	const old = ['.claude/skills', '.agents/skills', '.agent/skills'].flatMap((d) => (exists(path.join(root, d)) ? fs.readdirSync(path.join(root, d)).filter((n) => !n.startsWith('relay-')).map((n) => `${d}/${n}`) : []));
	if (old.length) console.log(`factory skills still here (${old.length}): keep them until you finish open factory work, then remove them and .factory/`);
	notes.forEach((n) => console.log(`  ! ${n}`));
}

// ---------- list / doctor ----------
function cmdList() {
	const root = mainCheckout(process.cwd());
	const dir = path.join(root, '.relay', 'work');
	const items = exists(dir) ? fs.readdirSync(dir).filter((d) => exists(path.join(dir, d, 'state.json'))).map((d) => readJson(path.join(dir, d, 'state.json'))) : [];
	if (!items.length) return console.log('no work items');
	items.sort((a, b) => (b.updated ?? '').localeCompare(a.updated ?? ''));
	for (const s of items) console.log(`${s.id.padEnd(14)} ${s.track.padEnd(8)} ${s.phase.padEnd(8)} ${s.status.padEnd(8)} ${(s.lock?.agent ?? '').padEnd(10)} ${s.title}${s.waiting ? ` — WAITING: ${s.waiting}` : ''}`);
}
// Items Relay still shows as open whose work is finished elsewhere: the PR was merged without `relay ship --pr`, or every
// task of a split story is done. Closes them (done hooks too); --dry only lists. Old active items without a PR are listed.
async function cmdTidy(args) {
	const root = mainCheckout(process.cwd());
	const cfg = loadConfig(root);
	const dir = path.join(root, '.relay', 'work');
	const all = exists(dir) ? fs.readdirSync(dir).filter((d) => exists(path.join(dir, d, 'state.json'))).map((d) => readJson(path.join(dir, d, 'state.json'))) : [];
	const open = all.filter((s) => s.status !== 'done');
	const done = new Set(all.filter((s) => s.status === 'done').map((s) => s.id));
	const close = [];
	for (const st of open) {
		let why = null;
		if (st.pr && cfg.vcs.type === 'github') {
			const r = spawnSync('gh', ['pr', 'view', st.pr, '--json', 'state', '-q', '.state'], { cwd: root, encoding: 'utf8', timeout: 15000 });
			if (r.stdout?.trim() === 'MERGED') why = `PR merged (${st.pr})`;
		}
		const split = (st.history ?? []).map((h) => h.event.match(/^split into (.+)$/)?.[1]).filter(Boolean).pop();
		if (!why && split) {
			const kids = split.split(/,\s*/);
			if (kids.every((k) => done.has(k) || close.some((c) => c.st.id === k))) why = `all its tasks are done (${kids.join(', ')})`;
		}
		if (why) close.push({ st, why });
	}
	// A story's tasks may close in this same pass: check the stories again.
	for (const st of open.filter((s) => !close.some((c) => c.st === s))) {
		const split = (st.history ?? []).map((h) => h.event.match(/^split into (.+)$/)?.[1]).filter(Boolean).pop();
		if (split && split.split(/,\s*/).every((k) => done.has(k) || close.some((c) => c.st.id === k))) close.push({ st, why: `all its tasks are done (${split})` });
	}
	for (const { st, why } of close) {
		if (args.dry) { console.log(`${st.id}: would close — ${why}`); continue; }
		st.phase = 'done'; st.status = 'done'; st.lock = null; delete st.waiting;
		saveState(root, st, `closed by tidy: ${why}`, args.agent ?? 'cli');
		console.log(`${st.id}: done — ${why}`);
		await cmdHooks({ _: ['done', st.id] });
	}
	const old = Date.now() - 7 * 864e5;
	for (const st of open.filter((s) => !close.some((c) => c.st === s) && s.status === 'active' && Date.parse(s.updated ?? s.created) < old))
		console.log(`⚠ ${st.id} active, untouched since ${(st.updated ?? st.created).slice(0, 10)}: relay-continue ${st.id}, or relay state ${st.id} status done|blocked --reason "…"`);
	if (!close.length) console.log('nothing to close');
}

// Checks what a session needs before it starts: tools and sign-ins, the gate's commands, the generated files.
// Each problem comes with what to do; exit 1 when something blocks work.
function cmdDoctor(args) {
	const root = mainCheckout(args.project ?? process.cwd());
	const { cfg, out } = plan(root);
	let bad = 0, warns = 0;
	const ok = (m) => console.log(`✓ ${m}`);
	const warn = (m) => { warns++; console.log(`⚠ ${m}`); };
	const fail = (m) => { bad++; console.log(`✗ ${m}`); };
	const run = (cmd, a) => spawnSync(cmd, a, { cwd: root, encoding: 'utf8', timeout: 15000, shell: process.platform === 'win32' });
	const has = (bin) => run(process.platform === 'win32' ? 'where' : 'which', [bin]).status === 0;
	console.log(`relay ${VERSION} · ${slash(root)}\nagents ${cfg.agents.join(', ')} · tracker ${cfg.tracker.type} · vcs ${cfg.vcs.type} · base ${cfg.git.base} · worktrees ${cfg.git.worktrees ? slash(cfg.paths.worktreesAbs) : 'off'}\n`);

	const major = Number(process.versions.node.split('.')[0]);
	(major >= 20 ? ok : fail)(`node ${process.versions.node}${major >= 20 ? '' : ' — Relay needs 20 or newer'}`);
	const gitV = tryGit(root, ['--version']);
	if (!gitV) fail('git not found — install git');
	else {
		ok(gitV.replace(/^git version /, 'git '));
		if (cfg.vcs.type !== 'local') {
			if (!tryGit(root, ['remote', 'get-url', cfg.git.remote])) fail(`no git remote "${cfg.git.remote}" — add it, or set git.remote in .relay/config.json`);
			else if (!tryGit(root, ['rev-parse', '--verify', '-q', `refs/remotes/${cfg.git.remote}/${cfg.git.base}`])) warn(`${cfg.git.remote}/${cfg.git.base} not fetched — git fetch ${cfg.git.remote} ${cfg.git.base} (or fix git.base)`);
			else ok(`base ${cfg.git.remote}/${cfg.git.base}`);
		}
	}
	// The CLIs the tracker and the code host go through, and whether they are signed in (never reads a token).
	const clis = { github: ['gh', ['auth', 'status'], 'gh auth login'], gitlab: ['glab', ['auth', 'status'], 'glab auth login'], azure: ['az', ['account', 'show'], 'az login'] };
	for (const kind of [...new Set([cfg.vcs.type, cfg.tracker.type])]) {
		const c = clis[kind];
		if (!c) continue;
		if (!has(c[0])) { fail(`${c[0]} not installed — needed for ${kind}`); continue; }
		(run(c[0], c[1]).status === 0 ? ok : fail)(`${c[0]} ${run(c[0], c[1]).status === 0 ? 'signed in' : `not signed in — run ${c[2]} yourself`}`);
	}
	if (cfg.tracker.type === 'jira' && !has('jira')) warn('jira CLI not found — the agent needs a Jira connector, or it asks you to paste items');
	if (cfg.tracker.type === 'private') {
		const names = exists(integrationsDir()) ? fs.readdirSync(integrationsDir()).filter((f) => f.endsWith('.md')) : [];
		(names.length ? ok : warn)(names.length ? `private tracker: ${names.length} integration file(s) in ${slash(integrationsDir())}` : `tracker is private but ${slash(integrationsDir())} has no integration — relay integration add <name> --file <md>`);
	}

	// Gate commands: the programs exist and npm scripts are defined.
	let pkg = null;
	try { pkg = readJson(path.join(root, 'package.json')); } catch {}
	const own = Array.isArray(cfg.checks.custom ?? []) ? cfg.checks.custom ?? [] : [null];
	own.map(customProblem).filter(Boolean).forEach((m) => fail(m));
	const cmds = [...Object.entries(cfg.checks).filter(([, v]) => typeof v === 'string' && v), ...own.filter((c, i) => !customProblem(c, i, own)).map((c) => [c.name, c.run])];
	if (!cmds.length) warn('no build or test command — the gate can only check protected files (checks in .relay/config.json)');
	for (const [name, line] of cmds) {
		const problems = [];
		for (const part of line.split(/&&|\|\||;/).map((x) => x.trim()).filter(Boolean)) {
			const [bin, ...rest] = part.split(/\s+/);
			if (['cd', 'export', 'set'].includes(bin)) continue;
			if (!has(bin)) { problems.push(`${bin} not found`); continue; }
			const script = bin === 'npm' && (rest[0] === 'run' || rest[0] === 'run-script') ? rest[1] : bin === 'npm' && rest[0] === 'test' ? 'test' : null;
			if (script && !rest.includes('--prefix') && pkg && !pkg.scripts?.[script]) problems.push(`npm script "${script}" missing in package.json`);
			if (bin === 'npx' && rest[0] && !rest[0].startsWith('-') && !exists(path.join(root, 'node_modules', '.bin', rest[0]))) problems.push(`${rest[0]} not installed locally (npm install)`);
		}
		(problems.length ? fail : ok)(`checks.${name}: ${line}${problems.length ? ` — ${problems.join('; ')}` : ''}`);
	}
	for (const f of cfg.copyLocal ?? []) if (!/[*?]/.test(f) && !exists(path.join(root, f))) warn(`copyLocal ${f} is not in the main checkout — worktrees won't get it`);
	if (cfg.git.worktrees) {
		const parent = path.dirname(cfg.paths.worktreesAbs);
		if (!exists(parent)) fail(`worktrees folder's parent ${slash(parent)} doesn't exist — fix paths.worktrees`);
	}
	if (cfg.checkpoints.pr === 'auto') warn('checkpoints.pr is "auto", but opening a PR always asks the user first');

	// Generated files: up to date, edited by hand, conflicts waiting.
	let manifest = { files: {} };
	try { manifest = readJson(path.join(root, '.relay', 'manifest.json')); } catch {}
	let missing = 0, stale = 0, edited = 0;
	for (const { rel, content } of out) {
		const abs = path.join(root, rel);
		if (!exists(abs)) { missing++; continue; }
		const cur = sha(fs.readFileSync(abs, 'utf8'));
		if (cur === sha(content)) continue;
		if (manifest.files?.[rel] === cur) stale++;
		else edited++;
	}
	if (missing || stale) fail(`${missing + stale} generated file(s) ${missing ? `missing ${missing}` : ''}${missing && stale ? ', ' : ''}${stale ? `out of date ${stale}` : ''} — relay update`);
	else ok(`${out.length} generated files up to date${manifest.relay && manifest.relay !== VERSION ? ` (made by ${manifest.relay}; relay update records ${VERSION})` : ''}`);
	if (edited) console.log(`  ${edited} edited by you — relay update merges Relay's changes into them`);
	const conflicts = exists(path.join(root, '.relay', 'conflicts'));
	if (conflicts) warn('.relay/conflicts/ holds new versions of files you edited — merge each by hand, then delete it');
	const over = sizeOf(root, out).over;
	if (over.length) warn(`over budget: ${over.join(', ')} (relay stats)`);
	if (cfg.agents.includes('claude') && cfg.contextWarn !== 0) {
		let hook = false;
		try { hook = JSON.stringify(readJson(path.join(root, '.claude', 'settings.local.json'))).includes('context-check'); } catch {}
		if (!hook) warn('session size warning not installed for Claude Code — relay update');
	}
	for (const f of ['AGENTS.md', 'CLAUDE.md']) {
		const p = path.join(root, f);
		if (!exists(p)) continue;
		const lines = fs.readFileSync(p, 'utf8').split('\n').length;
		if (lines > 300) warn(`${f}: ${lines} lines — read on every turn; over ~300 costs tokens all the time`);
	}
	if (args.verbose) for (const o of out) console.log(`  ${o.rel}`);
	// Open items that have a PR: if it was merged outside Relay, they stay open forever (no network here: tidy asks the code host).
	{
		const wd = path.join(root, '.relay', 'work');
		const withPr = (exists(wd) ? fs.readdirSync(wd) : []).filter((d) => exists(path.join(wd, d, 'state.json'))).map((d) => readJson(path.join(wd, d, 'state.json'))).filter((s) => s.pr && s.status !== 'done');
		if (withPr.length) warn(`${withPr.length} open item(s) with a PR (${withPr.slice(0, 5).map((s) => s.id).join(', ')}) — relay tidy closes those already merged`);
	}
	console.log(`\n${bad ? `${bad} problem(s)` : 'ready'}${warns ? `, ${warns} warning(s)` : ''}`);
	if (bad) process.exitCode = 1;
}

// ---------- main ----------
const VALUE_FLAGS = ['initials', 'port', 'site', 'team', 'org', 'tracker-project', 'vcs-project', 'file', 'events', 'phase', 'feature', 'parent', 'since', 'project', 'agents', 'replies', 'content', 'tracker', 'vcs', 'repo', 'base', 'agent', 'title', 'track', 'reason', 'files', 'text', 'text-file', 'slug', 'summary', 'next', 'done', 'message', 'pr'];
function parseArgs(argv) {
	const args = { _: [] };
	for (let i = 0; i < argv.length; i++) {
		const a = argv[i];
		if (a.startsWith('--')) {
			const eq = a.indexOf('=');
			const k = eq > 0 ? a.slice(2, eq) : a.slice(2);
			args[k] = eq > 0 ? a.slice(eq + 1) : VALUE_FLAGS.includes(k) && i + 1 < argv.length ? argv[++i] : true;
		} else args._.push(a);
	}
	if (typeof args.agent === 'string') args.agent = usage.agentName(args.agent);
	return args;
}
const HELP = `relay ${VERSION}
  init [--agents claude,codex,antigravity,gemini,cursor,copilot] [--tracker none|github|gitlab|jira|linear|azure]
       [--vcs github|gitlab|azure|local] [--repo owner/name] [--site x.atlassian.net] [--team KEY]
       [--org https://dev.azure.com/org] [--tracker-project P] [--vcs-project P]
       [--base main] [--replies <language>] [--content <language>]     write .relay/config.json and generate files
  update [--force] [--dry-run]                     regenerate skills and roles from .relay/config.json
  doctor [--verbose]                               check tools, sign-ins, gate commands and generated files
  list                                             work items in this project
  tidy [--dry]                                     close items whose PR was merged or whose tasks are all done; list old active ones
  state <id> init --title "…" [--track quick|standard|full] --agent <name>
  state <id> [get|lock|unlock|advance|track <t>|status <s> [--reason "…"]|set k=v|log "…"] [--agent <name>] [--json]
  track [<id>] [--files a,b] [--text-file f]       suggest a track from cheap signals
  worktree <id> [--slug words]                     create or reuse the item's worktree and branch, copy local files
  gate <id> [--all]                                protected files + build, lint, test from the main checkout's config
  state <id> init … [--phase build --feature slug --parent id --ready]   a planned task: status ready, no lock, until an agent picks it up
  start <id> --agent <name> [--title "…" --track t --feature slug] [--take]   begin an item: init or take a planned one, lock, map status, hooks start
  ship <id> --agent <name> [--message "…" --files a,b] [--summary "…" --next "…"]   end it: advance past verify, commit, done, hooks, handoff, cost (PR flow: then --pr <url>)
  resume <id> --agent <name> [--take]                 pick an item up in one call: lock, state, handoff, git since base, next commands
  handoff <id> [--summary "…"] [--next "…"] [--done "…"]   checkpoint: replace Summary and Next (lines about other items move to "For other tasks"), add a line to Done (no flags: print it)
  state <id> split S-2,S-3                         close a feature item in its plan phase, recording its stories
  map [status [--files] | stamp [module…]]         is the map fresh, which files changed per module; record its commit
  auto <id>                                        may this item run without stopping (autonomy rules)
  hooks <tracker|start|waiting|pr|done> [<id>]            your private integrations to follow at this event
  integration [list | add <name> [--file f.md] | remove <name>]   enable your own integrations here (never committed)
  migrate [--dry-run] [--notes] [--initials md]     move a project set up with factory to Relay
  dashboard [--port 4318] [--open] [--ensure]      local board of all items in your Relay projects; --ensure starts it in the background only if it isn't running
  estimate <dir> [--save] [--json]                  totals of an estimate.json (PERT, level, overheads, MVP, 80% range, team calendar, changes) into estimate.md and estimate.csv
  origin <file[:from[-to]]> … [--json]   the commit, PR and work item that last changed these lines (for a bug's Cause)
  report [--feature slug] [--since YYYY-MM-DD] [--findings] [--json|--anon]   per item: time and where it went, gate failures, why and which repeat, waits, agents, tokens, changed decisions cited — facts for relay-retro; --findings: Blocker and Major findings of reviews and QA, causes of bugs; --anon: no ids or titles, for a report to Relay
  cost <id> [--save]                               Claude Code tokens spent on the item (from local transcripts)`;
async function cmdDashboard(args) {
	const { startDashboard, ensureDashboard } = await import('./dashboard.mjs');
	if (args.ensure) return console.log(await ensureDashboard({ port: Number(args.port ?? 4318), open: args.open !== 'false' }));
	startDashboard({ port: Number(args.port ?? 4318), open: !!args.open });
}

const COMMANDS = { estimate: (a) => { try { cmdEstimate(a); } catch (e) { die(e.message); } }, order: cmdOrder, stats: cmdStats, report: cmdReport, 'context-check': cmdContextCheck, migrate: cmdMigrate, dashboard: cmdDashboard, auto: cmdAuto, integration: cmdIntegration, hooks: cmdHooks, map: cmdMap, cost: cmdCost, init: cmdInit, update: cmdUpdate, doctor: cmdDoctor, list: cmdList, tidy: cmdTidy, origin: cmdOrigin, state: cmdState, resume: cmdResume, handoff: cmdHandoff, start: cmdStart, ship: cmdShip, track: cmdTrack, worktree: cmdWorktree, gate: cmdGate };

const [cmd, ...rest] = process.argv.slice(2);
try {
	if (cmd === 'version' || cmd === '--version') console.log(VERSION);
	else if (COMMANDS[cmd]) await COMMANDS[cmd](parseArgs(rest));
	else console.log(HELP);
} catch (e) {
	console.error(`relay: ${e instanceof RelayError ? e.message : e.stack ?? e.message}`);
	process.exit(1);
}
