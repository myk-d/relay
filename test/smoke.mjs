// Smoke test: a temp git repo goes through init, update, state, track, worktree and gate.
import { execFileSync, spawnSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import crypto from 'node:crypto';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const home = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const bin = path.join(home, 'bin', 'relay.mjs');
// Real path: macOS /var is a link to /private/var and Windows temp has short names; git reports the real one.
// The dashboard writes its pid next to the registry; works on every OS (no ps).
const stopDashboard = (port) => { try { process.kill(Number(fs.readFileSync(path.join(env.RELAY_DIR, `dashboard-${port}.pid`), 'utf8'))); } catch {} };
const tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'relay-smoke-')));
const repo = path.join(tmp, 'app');
fs.mkdirSync(repo);
const env = { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.com', RELAY_DIR: path.join(tmp, 'relay-home'), RELAY_INTEGRATIONS: path.join(tmp, 'integrations'), RELAY_CLAUDE_PROJECTS: path.join(tmp, 'claude-projects'), RELAY_NO_DASHBOARD: '1' };
const sh = (cmd, args, cwd = repo) => execFileSync(cmd, args, { cwd, encoding: 'utf8', env, stdio: ['ignore', 'pipe', 'pipe'] });
const relay = (args, cwd = repo) => {
	const r = spawnSync('node', [bin, ...args], { cwd, encoding: 'utf8', env });
	return { ok: r.status === 0, out: `${r.stdout}${r.stderr}` };
};
let failures = 0;
const check = (name, cond, detail = '') => {
	if (cond) console.log(`ok   ${name}`);
	else { console.error(`FAIL ${name}${detail ? `\n${detail}` : ''}`); failures++; }
};

// A tiny project whose test command reads a flag file, so the gate can be made to pass or fail.
sh('git', ['init', '-q', '-b', 'main']);
fs.writeFileSync(path.join(repo, 'package.json'), JSON.stringify({ name: 'app', scripts: { test: 'node check.js' } }));
fs.writeFileSync(path.join(repo, 'check.js'), "if (require('fs').existsSync('broken')) { console.error('Error: Missing env variable: API_KEY'); for (let i = 0; i < 60; i++) console.log('noise ' + i); process.exit(1); }\n");
fs.writeFileSync(path.join(repo, '.gitignore'), '.env\n');
fs.writeFileSync(path.join(repo, '.env'), 'SECRET=1\n');
sh('git', ['add', '-A']);
sh('git', ['commit', '-qm', 'init']);

// init + update
let r = relay(['init', '--vcs', 'github', '--repo', 'me/app', '--agents', 'claude,codex', '--replies', 'Ukrainian']);
check('init', r.ok && fs.existsSync(path.join(repo, '.relay', 'config.json')), r.out);
const cfg = JSON.parse(fs.readFileSync(path.join(repo, '.relay', 'config.json'), 'utf8'));
check('init detects npm test', cfg.checks.test === 'npm test --silent', JSON.stringify(cfg.checks));
cfg.copyLocal = ['.env'];
fs.writeFileSync(path.join(repo, '.relay', 'config.json'), JSON.stringify(cfg));
r = relay(['update']);
check('update after config change', r.ok, r.out);
r = relay(['update']);
check('second update is a no-op', /0 written/.test(r.out), r.out);
r = relay(['stats', '--check']);
check('core skills within budget', r.ok && /within budget/.test(r.out), r.out);
const generated = [];
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).forEach((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : generated.push(path.join(d, e.name))));
['.claude', '.agents'].forEach((d) => walk(path.join(repo, d)));
check('claude + agents skills and reviewer role', ['.claude/skills/relay-task/SKILL.md', '.agents/skills/relay-continue/SKILL.md', '.claude/agents/relay-reviewer.md'].every((f) => fs.existsSync(path.join(repo, f))));
check('no agents dir for .agents target', !fs.existsSync(path.join(repo, '.agents', 'agents')));
{
	const rd = (f) => fs.readFileSync(path.join(repo, f), 'utf8');
	check('build runs in a relay-builder subagent where agents have subagents', /relay-builder/.test(rd('.claude/skills/relay-task/SKILL.md')) && fs.existsSync(path.join(repo, '.claude/agents/relay-builder.md')) && /phases\/build\.md/.test(rd('.claude/agents/relay-builder.md')) && /^model: sonnet$/m.test(rd('.claude/agents/relay-builder.md')) && /launch it with model `opus`/.test(rd('.claude/skills/relay-task/SKILL.md')));
	const cf = path.join(repo, '.relay', 'config.json');
	const c0 = rd('.relay/config.json');
	fs.writeFileSync(cf, JSON.stringify({ ...JSON.parse(c0), taskSubagent: false }));
	relay(['update']);
	check('taskSubagent false → build in the session, no builder', !/relay-builder/.test(rd('.claude/skills/relay-task/SKILL.md')) && !fs.existsSync(path.join(repo, '.claude/agents/relay-builder.md')));
	fs.writeFileSync(cf, c0);
	relay(['update']);
	check('agents without subagents build in the session', !/relay-builder/.test(rd('.agents/skills/relay-task/SKILL.md')) && /phases\/build\.md/.test(rd('.agents/skills/relay-task/SKILL.md')));
}
const bad = generated.filter((f) => /\{\{|\[object Object\]|undefined/.test(fs.readFileSync(f, 'utf8')));
check('every generated file fully rendered', !bad.length, bad.join('\n'));
// Every relative markdown link in a generated file points at a file that exists.
const broken = [];
for (const f of generated.filter((g) => g.endsWith('.md'))) for (const m of fs.readFileSync(f, 'utf8').matchAll(/\]\(([^)#\s]+)(#[^)]*)?\)/g)) {
	if (/^[a-z]+:/i.test(m[1])) continue;
	if (!fs.existsSync(path.resolve(path.dirname(f), m[1]))) broken.push(`${path.relative(repo, f)} → ${m[1]}`);
}
check('links in generated files resolve', !broken.length, broken.join('\n'));
check('PR always asks', /Before the PR — always ask/.test(fs.readFileSync(path.join(repo, '.claude/skills/relay-task/SKILL.md'), 'utf8')));
check('Ukrainian replies in skills', fs.readFileSync(path.join(repo, '.claude/skills/relay-task/SKILL.md'), 'utf8').includes('replies to the user in Ukrainian'));
{
	// Committed by default: config, manifest and skills show up for git; work state and per-machine files never do.
	const st = sh('git', ['status', '--short', '-uall']);
	check('relay files committable, local ones not', /\.relay\/config\.json/.test(st) && /\.relay\/manifest\.json/.test(st) && /\.claude\/skills\/relay-task\/SKILL\.md/.test(st) && !/settings\.local|local\.json|\.relay\/work/.test(st), st);
	const task = fs.readFileSync(path.join(repo, '.claude/skills/relay-task/SKILL.md'), 'utf8');
	check('committed skills pin the npm package, no machine path', task.includes('npx -y @mykola-dzoban/relay@') && !task.includes(tmp) && !task.includes(path.dirname(bin)), task.slice(0, 400));
	sh('git', ['add', '-A']);
	sh('git', ['commit', '-qm', 'relay setup']);
	relay(['update']);
	check('update with nothing new leaves git clean', sh('git', ['status', '--short']).trim() === '', sh('git', ['status', '--short']));
}
fs.writeFileSync(path.join(repo, '.claude/skills/relay-task/SKILL.md'), 'hand edit\n');
r = relay(['update']);
check('hand-edited file kept', /keep\s+\.claude\/skills\/relay-task\/SKILL\.md/.test(r.out), r.out);
relay(['update', '--force']);

// update merges Relay's changes into a file the user edited; overlapping edits → conflict, file untouched
{
	const rel = '.claude/skills/relay-task/SKILL.md';
	const f = path.join(repo, rel), bf = path.join(repo, '.relay/base', rel), mf = path.join(repo, '.relay/manifest.json');
	const hash = (t) => crypto.createHash('sha256').update(t).digest('hex').slice(0, 16);
	const gen = fs.readFileSync(f, 'utf8');
	check('update keeps a base copy of what it wrote', fs.existsSync(bf) && fs.readFileSync(bf, 'utf8') === gen);
	const lines = gen.split('\n');
	const i = lines.findIndex((l, n) => n > 10 && l.trim().length > 20);
	// Pretend the installed version lacked line i (Relay added it since) and the user added a line at the end.
	const older = lines.filter((_, n) => n !== i).join('\n');
	const setOld = (oldText, userText) => {
		fs.writeFileSync(bf, oldText);
		const m = JSON.parse(fs.readFileSync(mf, 'utf8')); m.files[rel] = hash(oldText); fs.writeFileSync(mf, JSON.stringify(m));
		fs.writeFileSync(f, userText);
	};
	setOld(older, older + '\nMY OWN RULE\n');
	r = relay(['update']);
	const after = fs.readFileSync(f, 'utf8');
	check('update merges Relay changes into an edited file', /merge\s+\.claude\/skills\/relay-task\/SKILL\.md/.test(r.out) && after.includes('MY OWN RULE') && after.includes(lines[i]), r.out);
	r = relay(['update']);
	check('merged file stays merged on the next update', !/write\s+\.claude\/skills\/relay-task/.test(r.out) && fs.readFileSync(f, 'utf8').includes('MY OWN RULE'), r.out);
	// Conflict: the user changed the very line Relay changed.
	const oldLine = lines.map((l, n) => (n === i ? 'OLD WORDING' : l)).join('\n');
	setOld(oldLine, lines.map((l, n) => (n === i ? 'MY WORDING' : l)).join('\n'));
	r = relay(['update']);
	check('overlapping edits → conflict, file untouched, new version aside', /conflict \.claude\/skills\/relay-task/.test(r.out) && fs.readFileSync(f, 'utf8').includes('MY WORDING') && fs.existsSync(path.join(repo, '.relay/conflicts', rel)), r.out);
	fs.rmSync(path.join(repo, '.relay/conflicts'), { recursive: true });
	relay(['update', '--force']);
}

// init in an empty folder: creates the repository and points to relay-start
{
	const d = path.join(tmp, 'fresh');
	fs.mkdirSync(d);
	const x = spawnSync('node', [bin, 'init', '--agents', 'claude'], { cwd: d, encoding: 'utf8', env });
	check('init in an empty folder creates the repo and suggests relay-start', x.status === 0 && fs.existsSync(path.join(d, '.git')) && /relay-start/.test(x.stdout) && fs.existsSync(path.join(d, '.claude/skills/relay-start/SKILL.md')), x.stdout + x.stderr);
}

// doctor: names each problem with what to do, exit 1 when work is blocked
{
	const cf = path.join(repo, '.relay', 'config.json');
	const saved = fs.readFileSync(cf, 'utf8');
	const c = JSON.parse(saved); c.checks.build = 'npm run nope'; fs.writeFileSync(cf, JSON.stringify(c));
	const gone = path.join(repo, '.claude/skills/relay-task/SKILL.md');
	fs.rmSync(gone);
	const d = spawnSync('node', [bin, 'doctor'], { cwd: repo, encoding: 'utf8', env });
	check('doctor flags a missing npm script and missing generated files', d.status === 1 && /✗ checks\.build: npm run nope — npm script "nope" missing/.test(d.stdout) && /missing 1 — relay update/.test(d.stdout) && /✓ node/.test(d.stdout), d.stdout + d.stderr);
	fs.writeFileSync(cf, saved);
	relay(['update']);
}

// state
r = relay(['state', 'S-1', 'init', '--title', 'Add greeting', '--agent', 'claude']);
check('state init', r.ok && /S-1 — Add greeting/.test(r.out), r.out);
check('handoff created', fs.existsSync(path.join(repo, '.relay/work/S-1/handoff.md')));
check('second init refused', !relay(['state', 'S-1', 'init', '--title', 'x']).ok);
check('bad id refused', !relay(['state', '../x', 'init']).ok);
r = relay(['state', 'S-1', 'lock', '--agent', 'codex']);
check('fresh lock of another agent refused', !r.ok && /locked by claude/.test(r.out), r.out);
r = relay(['state', 'S-1', 'lock', '--agent', 'codex', '--take']);
check('lock taken over with --take', r.ok, r.out);
check('skipping a phase refused', !relay(['state', 'S-1', 'advance', 'verify']).ok);
r = relay(['state', 'S-1', 'status', 'waiting', '--reason', 'plan approval']);
check('waiting with reason', r.ok && /WAITING: plan approval/.test(relay(['list']).out), relay(['list']).out);
relay(['state', 'S-1', 'status', 'active', '--agent', 'claude']);

// track
r = relay(['track', 'S-1', '--files', 'src/a.ts,src/b.ts', '--text', 'show a greeting']);
check('track quick', r.ok && r.out.startsWith('quick'), r.out);
r = relay(['track', '--files', 'src/auth/login.ts', '--text', 'x']);
check('track full on risky path', r.out.startsWith('full'), r.out);
r = relay(['track', '--files', 'a,b,c,d,e', '--text', 'rename labels']);
check('track standard on size', r.out.startsWith('standard'), r.out);

// worktree + gate
r = relay(['state', 'S-1', 'advance', '--agent', 'claude']);
check('advance plan → build', r.ok && /build/.test(r.out), r.out);
// Many untracked files (an installed node_modules) must not stop the local files from being copied.
{
	fs.appendFileSync(path.join(repo, '.git/info/exclude'), '\nnode_modules/\n');
	const nm = path.join(repo, 'node_modules', 'pkg');
	fs.mkdirSync(nm, { recursive: true });
	for (let i = 0; i < 16000; i++) fs.writeFileSync(path.join(nm, `${String(i).padStart(5, '0')}-${'x'.repeat(190)}.js`), '');
}
r = relay(['worktree', 'S-1', '--slug', 'add greeting']);
const wt = path.join(tmp, 'app-worktrees', 'S-1');
check('worktree created', r.ok && fs.existsSync(wt), r.out);
check('local file copied into worktree', fs.existsSync(path.join(wt, '.env')) && /1 local file/.test(r.out), r.out);
fs.rmSync(path.join(repo, 'node_modules'), { recursive: true, force: true });
check('branch from pattern', sh('git', ['branch', '--show-current'], wt).trim() === 'feature/s-1-add-greeting');
// A task whose story says it depends on unmerged work starts from that work's branch
{
	const sd = path.join(repo, 'docs/features/dep/stories');
	fs.mkdirSync(sd, { recursive: true });
	fs.writeFileSync(path.join(sd, 'D-1.md'), '# D-1\n\n## Tasks\n- D-2 — data — S — depends on: none\n- D-3 — hook — M — depends on: D-2\n- D-4 — UI — S — depends on: D-9\n');
	for (const id of ['D-2', 'D-3', 'D-4']) relay(['state', id, 'init', '--title', id, '--agent', 'claude']);
	relay(['worktree', 'D-2']);
	const w2 = path.join(tmp, 'app-worktrees', 'D-2');
	fs.writeFileSync(path.join(w2, 'from-d2.txt'), 'x');
	sh('git', ['add', 'from-d2.txt'], w2); sh('git', ['commit', '-qm', 'd2'], w2);
	const r3 = relay(['worktree', 'D-3']);
	const st3 = JSON.parse(fs.readFileSync(path.join(repo, '.relay/work/D-3/state.json'), 'utf8'));
	check('dependent task starts from its dependency branch', fs.existsSync(path.join(tmp, 'app-worktrees', 'D-3', 'from-d2.txt')) && /starting from feature\/d-2/.test(r3.out) && st3.base === 'feature/d-2-d-2', r3.out + st3.base);
	const r4 = relay(['worktree', 'D-4']);
	check('dependency not started → warned, base kept', /depends on D-9 \(not started/.test(r4.out) && !fs.existsSync(path.join(tmp, 'app-worktrees', 'D-4', 'from-d2.txt')), r4.out);
	for (const id of ['D-2', 'D-3', 'D-4']) { sh('git', ['worktree', 'remove', '--force', path.join(tmp, 'app-worktrees', id)]); fs.rmSync(path.join(repo, '.relay/work', id), { recursive: true }); }
	sh('git', ['branch', '-D', 'feature/d-2-d-2', 'feature/d-3-d-3', 'feature/d-4-d-4']);
	fs.rmSync(path.join(repo, 'docs/features/dep'), { recursive: true });
}
relay(['state', 'S-1', 'advance']);
fs.writeFileSync(path.join(wt, 'broken'), '1');
r = relay(['gate', 'S-1'], wt);
check('gate fails on failing test (run from worktree)', !r.ok && /^FAIL/.test(r.out), r.out);
check('gate prints the error line from above the tail', /test: Error: Missing env variable: API_KEY/.test(r.out) && /## Errors/.test(fs.readFileSync(path.join(repo, '.relay/work/S-1/gate.md'), 'utf8')), r.out);
check('advance refused after failed gate', !relay(['state', 'S-1', 'advance']).ok);
fs.rmSync(path.join(wt, 'broken'));
fs.writeFileSync(path.join(wt, '.relay', 'config.json'), '{}');
r = relay(['gate', 'S-1']);
check('gate fails on protected file', !r.ok && /protected/.test(fs.readFileSync(path.join(repo, '.relay/work/S-1/gate.md'), 'utf8')), r.out);
sh('git', ['checkout', '-q', '--', '.relay/config.json'], wt);
fs.writeFileSync(path.join(wt, 'greet.js'), 'module.exports = () => "hi"\n');
r = relay(['gate', 'S-1']);
check('gate passes', r.ok && /^PASS/.test(r.out), r.out + fs.readFileSync(path.join(repo, '.relay/work/S-1/gate.md'), 'utf8'));
fs.writeFileSync(path.join(wt, 'greet.js'), 'module.exports = () => "hello"\n');
r = relay(['state', 'S-1', 'advance']);
check('advance refused when code changed after the gate', !r.ok && /changed after/.test(r.out), r.out);
relay(['gate', 'S-1']);
r = relay(['state', 'S-1', 'advance']);
check('advance verify → ship after a fresh gate', r.ok && /ship/.test(r.out), r.out);
r = relay(['state', 'S-1', 'advance']);
check('advance ship → done', r.ok && /done/.test(r.out), r.out);
r = relay(['state', 'S-1', 'get', '--json']);
const st = JSON.parse(r.out);
check('state done, lock free, history kept', st.status === 'done' && !st.lock && st.history.length > 5, r.out);

// roles, phases and generated docs
{
	const f = (rel) => fs.readFileSync(path.join(repo, rel), 'utf8');
	check('UI extras generated as cards, not skills', ['ui-research', 'motion', 'break-ui', 'mobile-web', 'visual'].every((x) => fs.existsSync(path.join(repo, `.claude/skills/relay-task/extras/${x}.md`))) && !fs.existsSync(path.join(repo, '.claude/skills/break-ui')));
	check('all role subagents for claude', ['product', 'challenger', 'architect', 'data', 'ux', 'security', 'lead', 'reviewer', 'qa', 'seo'].every((r) => fs.existsSync(path.join(repo, `.claude/agents/relay-${r}.md`))));
	check('role instructions for every target', fs.existsSync(path.join(repo, '.agents/skills/relay-task/roles/architect.md')) && fs.existsSync(path.join(repo, '.agents/skills/relay-task/phases/design.md')));
	check('architect on the large model, product on medium', /model: opus/.test(f('.claude/agents/relay-architect.md')) && /model: sonnet/.test(f('.claude/agents/relay-product.md')));
	check('inline roles where there are no subagents', /no subagents/.test(f('.agents/skills/relay-task/phases/running-roles.md')) && /launch the `relay-<role>` subagent/.test(f('.claude/skills/relay-task/phases/running-roles.md')));
	check('role modes listed', /`challenger` \(request\)/.test(f('.claude/skills/relay-task/phases/running-roles.md')));
	check('product, review and PR-comment skills', ['relay-product', 'relay-review', 'relay-pr-comments', 'relay-feature', 'relay-agent', 'relay-help', 'relay-retro'].every((k) => fs.existsSync(path.join(repo, `.claude/skills/${k}/SKILL.md`)) && fs.existsSync(path.join(repo, `.agents/skills/${k}/SKILL.md`))));
	check('relay-map skill', fs.existsSync(path.join(repo, '.claude/skills/relay-map/SKILL.md')));
	const c2 = JSON.parse(f('.relay/config.json'));
	c2.roles = { challenger: { mode: 'off' } };
	c2.git = { ...c2.git, docFlow: 'separate' };
	fs.writeFileSync(path.join(repo, '.relay/config.json'), JSON.stringify(c2));
	relay(['update']);
	check('role turned off → no subagent', !fs.existsSync(path.join(repo, '.claude/agents/relay-challenger.md')));
	check('separate doc branches', /ba\/\{slug\}/.test(f('.claude/skills/relay-task/phases/docs.md')));
}

// feature split into stories
{
	relay(['state', 'F-1', 'init', '--title', 'Sharing', '--track', 'full', '--agent', 'claude']);
	let r = relay(['state', 'F-1', 'split', 'F-2']);
	check('split refused before the plan phase', !r.ok, r.out);
	relay(['state', 'F-1', 'set', 'feature=sharing']);
	relay(['state', 'F-1', 'advance']); relay(['state', 'F-1', 'advance']);
	r = relay(['state', 'F-2', 'init', '--title', 'Share link', '--track', 'quick', '--phase', 'build', '--feature', 'sharing', '--parent', 'F-1']);
	check('story starts at build', r.ok && /phase build/.test(r.out), r.out);
	check('phase not on track refused', !relay(['state', 'F-3', 'init', '--track', 'quick', '--phase', 'design']).ok);
	r = relay(['state', 'F-1', 'split', 'F-2']);
	check('feature split into stories', r.ok && /split into F-2/.test(r.out), r.out);
	r = relay(['state', 'F-1', 'get']);
	check('feature shows its stories', /stories F-2/.test(r.out) && /status done/.test(r.out), r.out);
}

// project map
{
	let r = relay(['map', 'status']);
	check('map missing', /^missing/.test(r.out), r.out);
	const md = path.join(repo, '.relay', 'map');
	fs.mkdirSync(path.join(md, 'modules'), { recursive: true });
	fs.writeFileSync(path.join(md, 'overview.md'), '# app — map\n');
	fs.writeFileSync(path.join(md, 'map.json'), JSON.stringify({ modules: [{ name: 'core', paths: ['*.js'] }] }));
	check('stamp refused without module cards', !relay(['map', 'stamp']).ok);
	fs.writeFileSync(path.join(md, 'modules', 'core.md'), '# core\n');
	r = relay(['map', 'stamp']);
	check('map stamped', r.ok && /1 modules/.test(r.out), r.out);
	check('map fresh', /^fresh/.test(relay(['map', 'status']).out));
	fs.writeFileSync(path.join(repo, 'check.js'), "process.exit(0)\n");
	fs.writeFileSync(path.join(repo, 'README.md'), 'x\n');
	sh('git', ['add', '-A']);
	sh('git', ['commit', '-qm', 'change']);
	r = relay(['map', 'status']);
	check('map stale names the module and outside files', /^stale: core; 1 file/.test(r.out), r.out);
	r = relay(['map', 'status', '--files']);
	check('map status --files lists changed files per module and outside', /core:\n\s+[AM] check\.js/.test(r.out) && /outside modules[^\n]*\n\s+[AM] README\.md/.test(r.out), r.out);
	// Two modules; refreshing one card leaves the other stale.
	const mj = JSON.parse(fs.readFileSync(path.join(md, 'map.json'), 'utf8'));
	mj.modules.push({ name: 'docs', paths: ['*.md'] });
	fs.writeFileSync(path.join(md, 'map.json'), JSON.stringify(mj));
	fs.writeFileSync(path.join(md, 'modules', 'docs.md'), '# docs\n');
	r = relay(['map', 'stamp', 'core']);
	check('stamp one module', r.ok && /stamped core/.test(r.out), r.out);
	r = relay(['map', 'status']);
	check('the other module stays stale', /^stale: docs; 0 file/.test(r.out), r.out);
	check('unknown module refused', !relay(['map', 'stamp', 'nope']).ok);
	relay(['map', 'stamp', 'docs']);
	check('fresh after stamping both', /^fresh/.test(relay(['map', 'status']).out));
}

// cost from a fake Claude Code transcript
{
	const tdir = path.join(tmp, 'claude-projects', 'p');
	fs.mkdirSync(tdir, { recursive: true });
	const st1 = JSON.parse(relay(['state', 'S-1', 'get', '--json']).out);
	const at = new Date(Date.parse(st1.created) + 1000).toISOString();
	const msg = (id, cwd, branch, inp, out) => JSON.stringify({ type: 'assistant', timestamp: at, cwd, gitBranch: branch, message: { id, model: 'claude-sonnet-x', usage: { input_tokens: inp, output_tokens: out, cache_read_input_tokens: 5 } } });
	fs.writeFileSync(path.join(tdir, 's.jsonl'), [msg('a', wt, 'feature/s-1-add-greeting', 1000, 200), msg('a', wt, 'feature/s-1-add-greeting', 1000, 200), msg('b', '/elsewhere', 'main', 9999, 9999)].join('\n') + '\n');
	const r = spawnSync('node', [bin, 'cost', 'S-1'], { cwd: repo, encoding: 'utf8', env: { ...env, RELAY_CLAUDE_PROJECTS: path.join(tmp, 'claude-projects') } });
	check('cost counts the worktree once, skips other projects', /Claude Code 1k tokens \(input 1k, output 200/.test(r.stdout), r.stdout + r.stderr);
}

// agent names: "claude-code" is stored as "claude", so its work in the main checkout counts as Claude Code's
{
	relay(['state', 'A-1', 'init', '--title', 'alias', '--agent', 'Claude-Code']);
	const st = JSON.parse(relay(['state', 'A-1', 'get', '--json']).out);
	check('agent alias stored as claude', st.history.at(-1).agent === 'claude' && st.lastAgent === 'claude', JSON.stringify(st.history));
	const r = relay(['cost', 'A-1']);
	check('no alias listed as another agent', !/also worked on/.test(r.out), r.out);
	fs.rmSync(path.join(repo, '.relay/work/A-1'), { recursive: true });
}

// report: a decision that changed mid-feature must be cited by the items worked on after it
{
	const fd = path.join(repo, 'docs/features/dz');
	fs.mkdirSync(fd, { recursive: true });
	fs.writeFileSync(path.join(fd, 'design.md'), '# dz\n\n## Decisions\n- 2026-01-01 — times are ISO strings — readable\n- 2026-01-02 — times are epoch ms — supersedes 2026-01-01\n');
	const old = new Date(Date.now() - 60e3);
	fs.utimesSync(path.join(fd, 'design.md'), old, old);
	relay(['state', 'D-1', 'init', '--title', 'dz', '--feature', 'dz', '--agent', 'claude']);
	let r = relay(['report', '--feature', 'dz']);
	check('report flags a handoff that does not cite a changed decision', /⚠ decision 2026-01-02 \(design\.md\)[^\n]*D-1/.test(r.out) && !/2026-01-01/.test(r.out), r.out);
	fs.appendFileSync(path.join(repo, '.relay/work/D-1/handoff.md'), '\nFollowed decision 2026-01-02.\n');
	r = relay(['report', '--feature', 'dz']);
	check('report sees the citation', /decision 2026-01-02 \(design\.md\): D-1 cites it/.test(r.out), r.out);
	r = relay(['report', '--feature', 'dz', '--anon']);
	check('report --anon: no ids, titles or decision files; names where to report', r.ok && /^Relay \d+\.\d+\.\d+ · 1 items/.test(r.out) && /\| 1 \| /.test(r.out) && !/D-1|dz|design\.md/.test(r.out) && /Report to: https:\/\/github\.com\/myk-d\/relay\/issues/.test(r.out), r.out);
	// A decision written after the item started stops the gate until the handoff cites it.
	fs.appendFileSync(path.join(fd, 'design.md'), '- 2026-01-03 — retries are capped at 3 — load\n');
	r = relay(['gate', 'D-1']);
	check('gate fails on a decision written after the start', !r.ok && /decision 2026-01-03 in docs\/features\/dz\/design\.md was written after D-1 started/.test(r.out), r.out);
	check('report keeps why the gate failed', /gate ✗ D-1: decision 2026-01-03/.test(relay(['report', '--feature', 'dz']).out));
	fs.appendFileSync(path.join(repo, '.relay/work/D-1/handoff.md'), 'Followed decision 2026-01-03.\n');
	r = relay(['gate', 'D-1']);
	check('gate drops the decision once the handoff cites it', !/2026-01-03/.test(r.out), r.out);
	fs.rmSync(path.join(repo, '.relay/work/D-1'), { recursive: true });
	fs.rmSync(path.join(repo, 'docs'), { recursive: true });
}

// estimate: PERT totals, range, priorities, overheads, level, team calendar by dependencies, CSV, changes since saved
{
	const ed = path.join(tmp, 'est');
	fs.mkdirSync(ed, { recursive: true });
	const est = { title: 'Lists', overhead: {}, team: { backend: 1, frontend: 1 }, tasks: [
		{ id: 'T1', feature: 'Share', story: 'S1', title: 'API', hours: { backend: [6, 12, 18] } },
		{ id: 'T2', feature: 'Share', story: 'S1', title: 'Screen, "quoted"', dependsOn: ['T1'], hours: { frontend: [6, 6, 6], qa: [3, 3, 3] } },
		{ id: 'T3', feature: 'Share', title: 'Store', status: 'exists' },
		{ id: 'T4', feature: 'Extras', title: 'Themes', priority: 'could', hours: { frontend: [12, 12, 12] } },
	] };
	const write = (e) => fs.writeFileSync(path.join(ed, 'estimate.json'), JSON.stringify(e));
	write(est);
	let r = relay(['estimate', ed, '--save']);
	check('estimate totals in person-days, MVP first', r.ok && /^5\.5 person-days \(80%: 5–6\) · MVP 3\.5 · 4 tasks · frontend 3, backend 2, qa 0\.5/.test(r.out), r.out);
	const md = fs.readFileSync(path.join(ed, 'estimate.md'), 'utf8');
	check('estimate.md gets the tables and a skeleton', /\| Share \| 1 \| 3 \|/.test(md) && /## Risks/.test(md) && /The team has no one for qa/.test(md) && /\| MVP \(must\) \| 3\.5 \|/.test(md), md);
	// T2's frontend waits for T1 (2 days of backend): the MVP lands after 3 days, Themes runs on the free frontend meanwhile.
	check('calendar follows dependencies and puts the MVP first', /\| MVP \(must\) \| 3\.5 \| [^|]+ \| 0\.6 weeks/.test(md) && /Extras 0\.4 · Share 0\.6/.test(md), md);
	const csvText = fs.readFileSync(path.join(ed, 'estimate.csv'), 'utf8');
	check('estimate.csv lists every task', csvText.startsWith('id,feature,story,title,priority') && csvText.includes('T2,Share,S1,"Screen, ""quoted""",must,new'), csvText);
	const j = JSON.parse(relay(['estimate', ed, '--json']).out);
	const history = JSON.parse(fs.readFileSync(path.join(ed, 'estimate.json'), 'utf8')).history;
	write({ ...est, overhead: { review: 0.5 }, level: { default: 'mid', backend: 'junior' } });
	const j2 = JSON.parse(relay(['estimate', ed, '--json']).out);
	check('overhead and level scale the hours', Math.abs(j2.byRole.backend.expected - j.byRole.backend.expected * 1.5 * 1.5) < 0.01 && Math.abs(j2.byRole.frontend.expected - j.byRole.frontend.expected * 1.5) < 0.01, JSON.stringify([j.byRole, j2.byRole]));
	const next = structuredClone(est);
	next.history = history;
	next.tasks[0].hours.backend = [12, 24, 36];
	next.tasks.push({ id: 'T5', title: 'Leave', hours: { backend: [1, 2, 3] } });
	write(next);
	relay(['estimate', ed]);
	const md2 = fs.readFileSync(path.join(ed, 'estimate.md'), 'utf8');
	check('estimate shows what changed since the saved one', /Added: T5/.test(md2) && /T1: 12 → 24 h/.test(md2), md2);
	write({ ...next, tasks: [...next.tasks, { id: 'T6', title: 'Bad', hours: { qa: [3, 2, 1] } }] });
	check('estimate refuses hours out of order', !relay(['estimate', ed]).ok);
	write({ ...next, tasks: [{ id: 'A', title: 'a', dependsOn: ['B'] }, { id: 'B', title: 'b', dependsOn: ['A'] }] });
	check('estimate refuses a dependency cycle', /cycle/.test(relay(['estimate', ed]).out));
}

// resume: one call takes the lock and prints state, handoff (without empty sections), git and the next commands
{
	relay(['state', 'R-1', 'init', '--title', 'Resume me', '--agent', 'codex']);
	relay(['state', 'R-1', 'advance', '--agent', 'codex']);
	relay(['state', 'R-1', 'unlock']);
	const hf = path.join(repo, '.relay', 'work', 'R-1', 'handoff.md');
	fs.writeFileSync(hf, fs.readFileSync(hf, 'utf8').replace(/## Summary\n.*\n/, '## Summary\nHalf done: the red test is in.\n'));
	const r = relay(['resume', 'R-1', '--agent', 'claude']);
	let r2;
	check('resume prints handoff, git and next steps', r.ok && /Half done: the red test is in/.test(r.out) && !/## Open questions/.test(r.out) && /--- git/.test(r.out) && /--- next \(phase/.test(r.out), r.out);
	check('resume takes the lock', /lock claude/.test(relay(['state', 'R-1', 'get']).out));
	check('resume refused while another agent holds it', !relay(['resume', 'R-1', '--agent', 'codex']).ok);
	r2 = relay(['handoff', 'R-1', '--summary', 'Code done, gate next.', '--done', 'remove() fixed', '--next', '1. relay gate R-1']);
	const h = fs.readFileSync(hf, 'utf8');
	check('handoff checkpoint replaces Summary and Next, adds to Done', r2.ok && /## Summary\nCode done, gate next\.\n/.test(h) && !/Half done/.test(h) && /## Done\n(?:.*\n)*?- remove\(\) fixed\n/.test(h) && /## Next\n1\. relay gate R-1\n/.test(h) && /## Plan/.test(h), h);
	fs.writeFileSync(hf, h.replace(/## Next\n[\s\S]*$/, '## Next\n1. relay gate R-1\n2. T-7: plug into `Admin.tsx`; emulator on 9199.\n'));
	const r3 = relay(['handoff', 'R-1', '--next', 'Merge the PR.']);
	const h3 = fs.readFileSync(hf, 'utf8');
	check('replacing Next keeps the lines about other items in For other tasks', r3.ok && /## For other tasks\n- T-7: plug into `Admin\.tsx`; emulator on 9199\.\n\n## Next\nMerge the PR\.\n$/.test(h3) && !/relay gate R-1/.test(h3) && /kept in "For other tasks"/.test(r3.out), h3);
	relay(['handoff', 'R-1', '--next', 'Still merge.']);
	check('a second replace does not copy them twice', (fs.readFileSync(hf, 'utf8').match(/T-7: plug/g) ?? []).length === 1);
	relay(['state', 'R-2', 'init', '--title', 'Planned', '--ready']);
	check('resume sends a planned task to relay-task', /relay-task R-2/.test(relay(['resume', 'R-2', '--agent', 'claude']).out));
}

// work files travel with the branch: handoff in the worktree, state local, rebuilt from the committed handoff elsewhere
{
	relay(['state', 'W-1', 'init', '--title', 'Travel', '--agent', 'claude']);
	const w = relay(['worktree', 'W-1', '--slug', 'travel', '--agent', 'claude']);
	const wt = w.out.match(/worktree (\S+) on/)?.[1];
	const inWt = wt && path.join(wt, '.relay', 'work', 'W-1', 'handoff.md');
	check('worktree takes the item\'s handoff, state stays in the main checkout', !!wt && fs.existsSync(inWt) && !fs.existsSync(path.join(repo, '.relay', 'work', 'W-1', 'handoff.md')) && fs.existsSync(path.join(repo, '.relay', 'work', 'W-1', 'state.json')), w.out);
	check('state get names the item\'s files', relay(['state', 'W-1', 'get']).out.includes(`files ${wt}/.relay/work/W-1`));
	relay(['handoff', 'W-1', '--summary', 'Travels with the branch.']);
	check('handoff writes the worktree copy, with the phase marker', /Travels with the branch\./.test(fs.readFileSync(inWt, 'utf8')) && /<!-- relay: track quick · phase \w+ -->/.test(fs.readFileSync(inWt, 'utf8')));
	const ignored = (f) => spawnSync('git', ['check-ignore', '-q', f], { cwd: wt, env }).status === 0;
	check('handoff is committable, state and gate are not', !ignored('.relay/work/W-1/handoff.md') && ignored('.relay/work/W-1/state.json') && ignored('.relay/work/W-1/gate.md'));
	fs.rmSync(path.join(repo, '.relay', 'work', 'W-1'), { recursive: true });
	const r = relay(['resume', 'W-1', '--agent', 'codex'], wt);
	check('resume rebuilds the state from the handoff on the branch', r.ok && /rebuilt from/.test(r.out) && /Travels with the branch/.test(r.out) && fs.existsSync(path.join(repo, '.relay', 'work', 'W-1', 'state.json')), r.out);
}

// tidy: a story whose tasks are all done is closed; --dry only lists
{
	relay(['state', 'TS-1', 'init', '--title', 'tidy story', '--agent', 'claude']);
	relay(['state', 'TS-2', 'init', '--title', 'tidy task', '--agent', 'claude']);
	const sf = path.join(repo, '.relay/work/TS-1/state.json');
	const st = JSON.parse(fs.readFileSync(sf, 'utf8'));
	st.history.push({ at: new Date().toISOString(), event: 'split into TS-2', agent: 'claude' });
	fs.writeFileSync(sf, JSON.stringify(st));
	check('tidy leaves a story with an open task', /nothing to close/.test(relay(['tidy']).out));
	relay(['state', 'TS-2', 'status', 'done', '--agent', 'claude']);
	let r = relay(['tidy', '--dry']);
	check('tidy --dry lists, changes nothing', /TS-1: would close — all its tasks are done/.test(r.out) && JSON.parse(fs.readFileSync(sf, 'utf8')).status !== 'done', r.out);
	r = relay(['tidy']);
	check('tidy closes the story', /TS-1: done/.test(r.out) && JSON.parse(fs.readFileSync(sf, 'utf8')).status === 'done', r.out);
}

// start / ship: an item begins and ends in one call each
{
	const sh2 = (...a) => spawnSync('git', a, { cwd: repo, encoding: 'utf8', env });
	let r = relay(['start', 'Q-1', '--agent', 'claude']);
	check('start of a new item needs a title', !r.ok && /--title/.test(r.out), r.out);
	r = relay(['start', 'Q-1', '--agent', 'claude', '--title', 'Ship me']);
	check('start creates, locks and prints the map status', r.ok && /lock claude/.test(r.out) && /^map: /m.test(r.out), r.out);
	check('start refuses an item already started', /relay resume Q-1/.test(relay(['start', 'Q-1', '--agent', 'claude']).out));
	relay(['state', 'Q-2', 'init', '--title', 'Planned', '--ready']);
	r = relay(['start', 'Q-2', '--agent', 'claude']);
	check('start takes a planned task', r.ok && /status active · lock claude/.test(r.out), r.out);
	check('ship refuses before the gate', !relay(['ship', 'Q-1', '--agent', 'claude', '--message', 'x']).ok);
	relay(['state', 'Q-1', 'advance', '--agent', 'claude']);
	relay(['state', 'Q-1', 'advance', '--agent', 'claude']);
	fs.writeFileSync(path.join(repo, 'shipped.txt'), 'shipped\n');
	fs.writeFileSync(path.join(repo, 'stray.txt'), 'not mine\n');
	const qh = path.join(repo, '.relay/work/Q-1/handoff.md');
	fs.writeFileSync(qh, fs.readFileSync(qh, 'utf8').replace('## Plan\n', '## Plan\nRollback: revert the commit\n'));
	const g = relay(['gate', 'Q-1']);
	r = relay(['ship', 'Q-1', '--agent', 'claude', '--message', 'feat: ship me']);
	check('ship without a worktree needs --files', !r.ok && /--files/.test(r.out), r.out);
	r = relay(['ship', 'Q-1', '--agent', 'claude', '--message', 'feat: ship me', '--files', 'shipped.txt', '--summary', 'Shipped.', '--next', 'nothing open']);
	const last = sh2('show', '--name-only', '--format=%s', 'HEAD').stdout;
	check('ship prints the Rollback line for the PR body', g.ok && /for the PR body: Rollback: revert the commit/.test(r.out), r.out);
	check('ship in a PR flow commits, then waits for the PR', !g.ok || (r.ok && /relay ship Q-1 --agent claude --pr/.test(r.out)), r.out);
	r = relay(['ship', 'Q-1', '--agent', 'claude', '--pr', 'https://example.com/pr/1']);
	check('ship commits only the named files; --pr closes the item', !g.ok || (r.ok && /^feat: ship me\n\n(\.relay\/work\/Q-1\/handoff\.md\n)?shipped\.txt\n*$/.test(last) && /: done/.test(r.out) && /Claude Code/.test(r.out) && /## Summary\nShipped\./.test(fs.readFileSync(path.join(repo, '.relay', 'work', 'Q-1', 'handoff.md'), 'utf8'))), `${g.out}\n${r.out}\n${last}`);
	check('the commit carries the rewritten handoff, and closing leaves it clean', !g.ok || (/## Summary\nShipped\./.test(sh2('show', 'HEAD:.relay/work/Q-1/handoff.md').stdout) && sh2('status', '--porcelain', '--', '.relay/work/Q-1/handoff.md').stdout.trim() === ''), sh2('status', '--porcelain').stdout);
	fs.rmSync(path.join(repo, 'stray.txt'));
}

// order: facts from the stories' task lists
{
	const sd = path.join(repo, 'docs/features/greet/stories');
	fs.mkdirSync(sd, { recursive: true });
	fs.writeFileSync(path.join(sd, 'G-1.md'), '# G-1\n\n## Tasks\n- G-2 — data — S — depends on: none\n- G-3 — UI — M — depends on: G-2\n\n## Test scenarios\n');
	const r = relay(['order', 'G-3,G-2', 'X-9']);
	check('order lists stories, dependencies and layers', /G-3 · greet · story G-1 · UI · depends on G-2 \(in this run\)/.test(r.out) && /by declared dependencies: G-2 → G-3/.test(r.out) && /X-9 · in no story/.test(r.out) && /different stories/.test(r.out), r.out);
	fs.rmSync(path.join(repo, 'docs'), { recursive: true });
}

// report: two items worked on side by side in one session share its usage instead of each counting all of it
{
	relay(['state', 'O-1', 'init', '--title', 'one', '--agent', 'claude']);
	relay(['state', 'O-2', 'init', '--title', 'two', '--agent', 'claude']);
	const later = new Date(Date.now() + 5000).toISOString();
	const ev = JSON.stringify({ type: 'assistant', timestamp: later, cwd: repo, gitBranch: 'main', message: { id: 'ov', model: 'claude-sonnet-x', usage: { input_tokens: 1000, output_tokens: 0, cache_read_input_tokens: 4000 } } });
	const tdir = path.join(tmp, 'claude-projects', 'p');
	fs.appendFileSync(path.join(tdir, 's.jsonl'), ev + '\n');
	const rows = JSON.parse(spawnSync('node', [bin, 'report', '--json'], { cwd: repo, encoding: 'utf8', env: { ...env, RELAY_CLAUDE_PROJECTS: path.join(tmp, 'claude-projects') } }).stdout);
	const o = (id) => rows.find((x) => x.id === id);
	check('report splits a shared session between overlapping items', o('O-1').cache === o('O-2').cache && o('O-1').cache <= 2000 && o('O-1').cache > 0, JSON.stringify(rows.filter((x) => /^O-/.test(x.id))));
	relay(['state', 'O-1', 'unlock', '--agent', 'claude']);
	relay(['state', 'O-2', 'unlock', '--agent', 'claude']);
}

// checks.custom, repeats, time split, findings, rollback, start time
{
	const lf = path.join(repo, '.relay/local.json'); // the config itself is protected: changing it here would fail the gate
	const before = fs.existsSync(lf) ? fs.readFileSync(lf, 'utf8') : null;
	const setCustom = (custom) => fs.writeFileSync(lf, JSON.stringify({ ...JSON.parse(before ?? '{}'), checks: { custom } }));
	const stf = (id) => path.join(repo, '.relay/work', id, 'state.json');
	const edit = (id, f) => { const st = JSON.parse(fs.readFileSync(stf(id), 'utf8')); f(st); fs.writeFileSync(stf(id), JSON.stringify(st)); };
	const flag = path.join(tmp, 'custom-ok');
	fs.writeFileSync(flag, '');
	for (const id of ['K-1', 'K-2']) { relay(['state', id, 'init', '--title', id, '--feature', 'kk', '--phase', 'build', '--agent', 'claude']); relay(['state', id, 'advance']); }
	const passed = relay(['gate', 'K-1']);
	setCustom([{ name: 'no-hex', run: `node -e "process.exit(require('fs').existsSync('${flag.replace(/\\/g, '/')}')?0:1)"`, why: 'raw colors twice' }]);
	const stale = relay(['state', 'K-1', 'advance']);
	check('a new custom check makes a passed gate stale', passed.ok && !stale.ok && /checks changed/.test(stale.out), passed.out + stale.out);
	check('custom check runs in the gate', /PASS — .*no-hex/.test(relay(['gate', 'K-1']).out));
	fs.rmSync(flag);
	const r1 = relay(['gate', 'K-1']);
	relay(['gate', 'K-2']);
	check('a failing custom check fails the gate and says why it exists', !r1.ok && /no-hex: raw colors twice/.test(r1.out), r1.out);
	fs.writeFileSync(path.join(repo, '.relay/work/K-2/qa.md'), '2 cases\n\n## Findings\n1. **Major** — focus ring is lost\n2. **Minor** — spacing\n');
	fs.writeFileSync(path.join(repo, '.relay/work/K-2/review-code.md'), 'CHANGES\n## Blocker\nNone.\n## Major\n- `a.js:1` — wrong total\n## Minor\n- naming\n');
	const kh = path.join(repo, '.relay/work/K-1/handoff.md');
	fs.writeFileSync(kh, fs.readFileSync(kh, 'utf8').replace('## Plan\n', '## Cause\nRounded twice.\nReview missed it.\n\n## Plan\n'));
	const rep = relay(['report', '--feature', 'kk', '--findings']).out;
	check('report --findings lists causes of bugs', /^cause K-1: Rounded twice\. Review missed it\.$/m.test(rep), rep);
	check('report names a failure repeated in several items', /repeat ×2 \(K-1, K-2\): no-hex: raw colors twice/.test(rep), rep);
	check('report --findings lists Blocker and Major only', /major K-2 \(qa\.md\): .*focus ring/.test(rep) && /major K-2 \(review-code\.md\): .*wrong total/.test(rep) && !/spacing|naming/.test(rep), rep);
	setCustom([{ name: 'test', run: '' }]);
	check('a broken custom check stops the gate instead of being skipped', !relay(['gate', 'K-1']).ok && /checks\.custom/.test(relay(['gate', 'K-1']).out));
	if (before === null) fs.rmSync(lf); else fs.writeFileSync(lf, before);

	const at = (m) => new Date(Date.parse('2026-01-05T10:00:00Z') + m * 6e4).toISOString();
	edit('K-1', (st) => {
		Object.assign(st, { created: at(-600), status: 'done', phase: 'done', updated: at(400) });
		st.history = [[-600, 'init ready'], [0, 'started'], [10, 'status waiting: plan'], [70, 'status active'], [80, 'gate pass'], [200, 'gate pass'], [201, 'set pr=x'], [202, 'unlock'], [400, 'closed by tidy: merged']].map(([m, event]) => ({ at: at(m), agent: 'antigravity', event }));
	});
	const row = JSON.parse(relay(['report', '--feature', 'kk', '--json']).out).find((x) => x.id === 'K-1');
	const s1 = Object.fromEntries(Object.entries(row.split).map(([k, v]) => [k, Math.round(v)]));
	check('report splits time from relay start on', row.time === '6.7h' && s1.work === 21 && s1.user === 60 && s1.idle === 120 && s1.blocked === 199, JSON.stringify(row));

	// A decision written after planning but before `relay start` is one the agent has read.
	const kd = path.join(repo, 'docs/features/kk');
	fs.mkdirSync(path.join(kd, 'stories'), { recursive: true });
	fs.writeFileSync(path.join(kd, 'design.md'), '# kk\n\n## Decisions\n- 2026-01-04 — cents are ints — exact\n');
	edit('K-2', (st) => { st.created = '2025-01-01T00:00:00.000Z'; st.history = [{ at: st.created, agent: 'cli', event: 'init ready' }, { at: new Date(Date.now() + 1000).toISOString(), agent: 'claude', event: 'started' }]; });
	const g2 = relay(['gate', 'K-2']);
	check('gate accepts a decision written before relay start', g2.ok, g2.out);

	relay(['state', 'K-3', 'init', '--title', 'big', '--track', 'full', '--phase', 'plan', '--agent', 'claude']);
	const no = relay(['state', 'K-3', 'advance']);
	check('full track: no build without a Rollback line', !no.ok && /Rollback:/.test(no.out), no.out);
	const hf = path.join(repo, '.relay/work/K-3/handoff.md');
	fs.writeFileSync(hf, fs.readFileSync(hf, 'utf8').replace('## Plan\n', '## Plan\n- Rollback: redeploy the previous release; sent mails stay sent\n'));
	check('full track: goes on with one', relay(['state', 'K-3', 'advance']).ok);
	relay(['state', 'K-5', 'init', '--title', 'task', '--feature', 'kk', '--parent', 'KS-1', '--ready']);
	relay(['state', 'K-4', 'init', '--title', 'epic', '--track', 'full', '--phase', 'plan', '--agent', 'claude']);
	const sp = relay(['state', 'K-4', 'split', 'K-5']);
	check('split warns about a story without a Rollback line', sp.ok && /no `Rollback:` line in the story of KS-1/.test(sp.out), sp.out);
	fs.writeFileSync(path.join(kd, 'stories/KS-1.md'), '# KS-1\nSummary: x\nRollback: turn the flag off\n');
	relay(['state', 'K-6', 'init', '--title', 'epic', '--track', 'full', '--phase', 'plan', '--agent', 'claude']);
	const sp2 = relay(['state', 'K-6', 'split', 'K-5']);
	check('split finds the Rollback line in the story', sp2.ok && !/Rollback/.test(sp2.out), sp2.out);
	for (const id of ['K-1', 'K-2', 'K-3', 'K-4', 'K-5', 'K-6']) fs.rmSync(path.join(repo, '.relay/work', id), { recursive: true });
	fs.rmSync(path.join(repo, 'docs'), { recursive: true });
}

// origin: commit, PR and item behind lines; uncommitted edits don't hide them
{
	const o = path.join(tmp, 'origin');
	fs.mkdirSync(path.join(o, 'src'), { recursive: true });
	const g = (...a) => sh('git', a, o);
	g('init', '-q', '-b', 'main');
	const f = path.join(o, 'src/a.js');
	fs.writeFileSync(f, 'one\ntwo\nthree\n');
	g('add', '.'); g('commit', '-qm', 'first');
	g('checkout', '-qb', 'feature/o-7-two');
	fs.writeFileSync(f, 'one\nTWO\nthree\n');
	g('commit', '-qam', 'feat: change two');
	g('checkout', '-q', 'main');
	g('merge', '-q', '--no-ff', '-m', 'Merge pull request #12 from me/feature/o-7-two', 'feature/o-7-two');
	fs.writeFileSync(f, 'one\nTWO\nTHREE\n');
	g('commit', '-qam', 'fix: three (#13)');
	fs.mkdirSync(path.join(o, '.relay/work/O-7'), { recursive: true });
	fs.writeFileSync(path.join(o, '.relay/work/O-7/state.json'), JSON.stringify({ id: 'O-7', title: 'Two', history: [], pr: 'https://github.com/me/x/pull/12' }));
	fs.writeFileSync(f, 'one\nedited\nTHREE\n');
	const r = relay(['origin', 'src/a.js:2'], o);
	check('origin names commit, PR and item', r.ok && /^[0-9a-f]{8} \S+ feat: change two · PR 12 · item O-7 Two — src\/a\.js:2\n$/.test(r.out), r.out);
	const all = relay(['origin', 'a.js'], path.join(o, 'src'));
	check('origin reads a whole file from a subfolder; a squashed PR by its subject', all.ok && /fix: three \(#13\) · PR 13 — src\/a\.js:3/.test(all.out) && /first — src\/a\.js:1/.test(all.out) && !/first · PR/.test(all.out), all.out);
	check('origin fails clearly on lines that do not exist', !relay(['origin', 'src/a.js:90'], o).ok);
}

// autonomy
{
	const r0 = relay(['auto', 'S-1']);
	check('auto refuses an item that already left its active status or lacks AC', !r0.ok && /^no — /.test(r0.out), r0.out);
	relay(['state', 'A-1', 'init', '--title', 'Small fix', '--agent', 'claude']);
	let r = relay(['auto', 'A-1']);
	check('auto needs signals and AC', !r.ok && /no signals/.test(r.out) && /acceptance criteria/.test(r.out), r.out);
	relay(['track', 'A-1', '--files', 'a.js', '--text', 'rename a label']);
	const hf = path.join(repo, '.relay/work/A-1/handoff.md');
	fs.writeFileSync(hf, fs.readFileSync(hf, 'utf8').replace('## Context', '## Context\n1. The label reads "Save".'));
	r = relay(['auto', 'A-1']);
	check('auto ok for a small clear item', r.ok && /^ok/.test(r.out), r.out);
	relay(['track', 'A-1', '--files', 'src/auth/login.js', '--text', 'x']);
	r = relay(['auto', 'A-1']);
	check('auto refuses risky files', !r.ok && /risky: src\/auth\/login.js/.test(r.out), r.out);
	check('relay-run skill generated', /relay auto <id>` decides/.test(fs.readFileSync(path.join(repo, '.claude/skills/relay-run/SKILL.md'), 'utf8')) || /auto <id>` decides/.test(fs.readFileSync(path.join(repo, '.claude/skills/relay-run/SKILL.md'), 'utf8')));
}

// private integrations
{
	const idir = path.join(tmp, 'integrations');
	const ienv = { ...env, RELAY_INTEGRATIONS: idir };
	const run = (a) => { const x = spawnSync('node', [bin, ...a], { cwd: repo, encoding: 'utf8', env: ienv }); return { ok: x.status === 0, out: (x.stdout + x.stderr).trim() }; };
	{
		const port = String(47000 + Math.floor(Math.random() * 900));
		const first = spawnSync('node', [bin, 'dashboard', '--ensure', '--open=false', '--port', port], { cwd: repo, encoding: 'utf8', env });
		const second = spawnSync('node', [bin, 'dashboard', '--ensure', '--port', port], { cwd: repo, encoding: 'utf8', env });
		check('dashboard --ensure starts one, then reuses it', /started/.test(first.stdout) && /already running/.test(second.stdout), first.stdout + second.stdout);
		stopDashboard(port);
	}
	{
		// Opened once on this machine → a restart (tab usually still open) doesn't open another.
		const port = String(47900 + Math.floor(Math.random() * 90));
		fs.mkdirSync(env.RELAY_DIR, { recursive: true });
		fs.writeFileSync(path.join(env.RELAY_DIR, 'dashboard.json'), JSON.stringify({ firstOpened: new Date().toISOString() }));
		const r = spawnSync('node', [bin, 'dashboard', '--ensure', '--port', port], { cwd: repo, encoding: 'utf8', env });
		check('restart after the first open opens no new tab', /started/.test(r.stdout) && !/opened/.test(r.stdout), r.stdout);
		stopDashboard(port);
	}
	{
		// A long live session → hooks start says STOP; a short one → nothing extra.
		const tdir = path.join(tmp, 'claude-projects', repo.replace(/[^A-Za-z0-9]/g, '-'));
		fs.mkdirSync(tdir, { recursive: true });
		const line = (n) => JSON.stringify({ type: 'assistant', timestamp: new Date().toISOString(), message: { usage: { input_tokens: 10, cache_read_input_tokens: n, output_tokens: 5 } } });
		fs.writeFileSync(path.join(tdir, 'live.jsonl'), line(400000) + '\n');
		check('long session → hooks start says STOP', /^STOP: .*400k.*relay-continue S-1/.test(run(['hooks', 'start', 'S-1']).out));
		fs.writeFileSync(path.join(tdir, 'live.jsonl'), line(20000) + '\n');
		check('short session → no STOP', !/STOP/.test(run(['hooks', 'start', 'S-1']).out));
		fs.rmSync(path.join(tdir, 'live.jsonl'));
	}
	{
		const sf = path.join(repo, '.claude/settings.local.json');
		const hook = fs.existsSync(sf) && JSON.parse(fs.readFileSync(sf, 'utf8')).hooks?.UserPromptSubmit?.[0]?.hooks?.[0]?.command;
		check('context hook installed for Claude Code', /relay\.mjs" context-check$/.test(hook ?? ''), String(hook));
		run(['update']);
		check('context hook not duplicated', JSON.parse(fs.readFileSync(sf, 'utf8')).hooks.UserPromptSubmit.length === 1);
		const tf = path.join(tmp, 't.jsonl');
		fs.writeFileSync(tf, JSON.stringify({ type: 'assistant', message: { usage: { input_tokens: 5, cache_read_input_tokens: 300000 } } }) + '\n');
		const big = spawnSync('node', [bin, 'context-check'], { cwd: repo, encoding: 'utf8', env, input: JSON.stringify({ transcript_path: tf, cwd: repo }) });
		check('context hook warns the user past the limit', /"systemMessage":"Relay: this session carries 300k/.test(big.stdout), big.stdout + big.stderr);
		fs.writeFileSync(tf, JSON.stringify({ type: 'assistant', message: { usage: { input_tokens: 5, cache_read_input_tokens: 9000 } } }) + '\n');
		check('context hook silent below it', spawnSync('node', [bin, 'context-check'], { cwd: repo, encoding: 'utf8', env, input: JSON.stringify({ transcript_path: tf, cwd: repo }) }).stdout === '');
	}
	{
		fs.mkdirSync(path.join(repo, '.relay/roles'), { recursive: true });
		fs.mkdirSync(path.join(repo, '.relay/workflows'), { recursive: true });
		fs.writeFileSync(path.join(repo, '.relay/roles/firmware.md'), '---\ndescription: Checks pin maps and power budgets.\ntier: small\n---\n# Role: firmware\nRead the pin map.\n');
		fs.writeFileSync(path.join(repo, '.relay/roles/qa.md'), '# Role: qa (project)\nOnly manual steps.\n');
		fs.writeFileSync(path.join(repo, '.relay/workflows/release.md'), '---\ndescription: Cut a release.\n---\n1. Bump the version.\n');
		fs.writeFileSync(path.join(repo, '.relay/workflows/wordy.md'), `---\ndescription: ${'very '.repeat(120)}long\n---\nDo it.\n`);
		fs.writeFileSync(path.join(repo, '.relay/roles/long.md'), Array.from({ length: 60 }, (_, i) => `line ${i}`).join('\n'));
		const up = run(['update']).out;
		const rd = (f) => fs.readFileSync(path.join(repo, f), 'utf8');
		check('project agent added with a subagent', /Read the pin map/.test(rd('.claude/skills/relay-task/roles/firmware.md')) && /Checks pin maps/.test(rd('.claude/agents/relay-firmware.md')));
		check('project card replaces a core agent', /qa \(project\)/.test(rd('.agents/skills/relay-task/roles/qa.md')));
		check('project workflow becomes a command', /name: relay-release/.test(rd('.claude/skills/relay-release/SKILL.md')) && /Bump the version/.test(rd('.claude/skills/relay-release/SKILL.md')));
		check('long agent card warned', /warn .*long\.md: 6\d lines/.test(up), up);
		check('description over budget warned', /over budget: \.claude\/relay-wordy: description \d+ > \d+/.test(up), up);
		const sj = JSON.parse(run(['stats', '--json']).out);
		check('stats sizes skills and what every session carries', sj.targets['.claude'].skills['relay-task'].skill > 0 && sj.targets['.claude'].always > 0 && sj.over.length > 0, JSON.stringify(sj.over));
		fs.rmSync(path.join(repo, '.relay/roles'), { recursive: true });
		fs.rmSync(path.join(repo, '.relay/workflows'), { recursive: true });
		run(['update']);
		check('removed extensions are cleaned up', !fs.existsSync(path.join(repo, '.claude/skills/relay-release/SKILL.md')) && /# Role: qa\n/.test(rd('.agents/skills/relay-task/roles/qa.md')));
	}
	{
		const rep = run(['report']).out;
		check('report lists items with totals', /S-1/.test(rep) && /item\(s\) · gate failures \d+/.test(rep), rep);
		check('report --json', Array.isArray(JSON.parse(run(['report', '--json']).out)));
	}
	{
		const rr = run(['state', 'T-9', 'init', '--title', 'planned', '--phase', 'build', '--track', 'quick', '--parent', 'S-1', '--ready', '--agent', 'claude']);
		const st9 = JSON.parse(fs.readFileSync(path.join(repo, '.relay/work/T-9/state.json'), 'utf8'));
		check('planned task starts ready, unlocked', st9.status === 'ready' && st9.lock === null && st9.phase === 'build', rr.out);
		check('ready is a status', run(['state', 'T-9', 'status', 'active']).out.includes('active'));
		run(['state', 'T-9', 'lock', '--agent', 'codex']);
		run(['state', 'T-9', 'status', 'waiting', '--reason', 'q']);
		run(['state', 'T-9', 'status', 'active']);
		const h9 = JSON.parse(fs.readFileSync(path.join(repo, '.relay/work/T-9/state.json'), 'utf8')).history;
		check('events after waiting keep the agent', h9.at(-1).agent === 'codex', JSON.stringify(h9.at(-1)));
	}
	check('no hooks by default', run(['hooks', 'start', 'S-1']).out === 'none');
	const src = path.join(tmp, 'mytracker.md');
	fs.writeFileSync(src, '---\nevents: start, done\n---\n## start\nmark it\n## done\nclose it\n');
	check('integration added', run(['integration', 'add', 'mytracker', '--file', src]).ok);
	const r = run(['hooks', 'start', 'S-1']);
	check('hook printed for its event', /mytracker\.md — section "start" for item S-1/.test(r.out), r.out);
	check('no hook for other events', run(['hooks', 'waiting']).out === 'none');
	const gen = spawnSync('git', ['grep', '-l', 'mytracker'], { cwd: repo, encoding: 'utf8' }).stdout.trim();
	check('integration name in no tracked file', gen === '', gen);
	const exclude = fs.readFileSync(path.join(repo, '.git/info/exclude'), 'utf8');
	check('local.json excluded', exclude.includes('/.relay/local.json'));
	const skills = fs.readdirSync(path.join(repo, '.claude/skills')).map((d) => fs.readFileSync(path.join(repo, '.claude/skills', d, 'SKILL.md'), 'utf8')).join('');
	check('generated skills never name integrations', !skills.includes('mytracker'));
}

// more trackers and agents
{
	const d = path.join(tmp, 'az');
	fs.mkdirSync(d);
	const g = (a) => spawnSync('git', a, { cwd: d, encoding: 'utf8', env });
	g(['init', '-q', '-b', 'develop']);
	g(['commit', '-q', '--allow-empty', '-m', 'i']);
	g(['remote', 'add', 'origin', 'https://dev.azure.com/acme/Shop%20App/_git/web']);
	const x = spawnSync('node', [bin, 'init', '--agents', 'claude,gemini,cursor,copilot', '--tracker', 'azure'], { cwd: d, encoding: 'utf8', env });
	check('azure detected from origin', x.status === 0 && /tracker azure, vcs azure/.test(x.stdout), x.stdout + x.stderr);
	const c = JSON.parse(fs.readFileSync(path.join(d, '.relay/config.json'), 'utf8'));
	check('azure org, project and repo', c.vcs.org === 'https://dev.azure.com/acme' && c.vcs.project === 'Shop App' && c.vcs.repo === 'web' && c.tracker.project === 'Shop App', JSON.stringify(c.vcs));
	check('gemini, cursor, copilot share .agents/skills', fs.existsSync(path.join(d, '.agents/skills/relay-task/SKILL.md')));
	check('azure PR command rendered', /az repos pr create --org https:\/\/dev.azure.com\/acme --project "Shop App" --repository web/.test(fs.readFileSync(path.join(d, '.agents/skills/relay-task/vcs.md'), 'utf8')));
	const j = spawnSync('node', [bin, 'init', '--force', '--tracker', 'jira', '--site', 'acme.atlassian.net', '--tracker-project', 'SHOP'], { cwd: d, encoding: 'utf8', env });
	check('jira tracker', j.status === 0 && /jira issue view <key>/.test(fs.readFileSync(path.join(d, '.claude/skills/relay-task/tracker.md'), 'utf8')), j.stderr);
	check('jira without a site refused', spawnSync('node', [bin, 'init', '--force', '--tracker', 'jira'], { cwd: d, encoding: 'utf8', env }).status !== 0);
}

// dashboard (read-only, local)
{
	const port = 47318;
	const child = spawn('node', [bin, 'dashboard', '--port', String(port)], { cwd: repo, env, stdio: 'ignore' });
	let st = null, forbidden = null, handoff = null;
	const acts = {};
	for (let i = 0; i < 40 && !st; i++) {
		await new Promise((r) => setTimeout(r, 100));
		try { st = await (await fetch(`http://127.0.0.1:${port}/api/state`)).json(); } catch {}
	}
	try {
		forbidden = await new Promise((resolve) => http.get({ host: '127.0.0.1', port, path: '/api/state', headers: { host: 'evil.example' } }, (res) => { res.resume(); resolve(res.statusCode); }).on('error', () => resolve(0)));
		const it = st?.items.find((x) => x.id === 'S-1');
		handoff = it && (await fetch(`http://127.0.0.1:${port}/api/handoff?root=${encodeURIComponent(it.root)}&id=S-1`)).status;
		const it1 = st?.items.find((x) => x.id === 'A-1');
		const postA = (name, b, origin = `http://localhost:${port}`) => fetch(`http://127.0.0.1:${port}/api/action/${name}`, { method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify(b) });
		acts.foreign = (await postA('status', { root: it1.root, id: 'A-1', status: 'done' }, 'http://evil.example')).status;
		acts.answer = (await postA('answer', { root: it1.root, id: 'A-1', text: 'use plan B' })).status;
		acts.status = (await postA('status', { root: it1.root, id: 'A-1', status: 'waiting', reason: 'x' })).status;
	} finally { child.kill(); }
	check('dashboard action from another origin refused', acts.foreign === 403, String(acts.foreign));
	check('dashboard answer written to the handoff', acts.answer === 200 && /ANSWER \(.*\): use plan B/.test(fs.readFileSync(path.join(repo, '.relay/work/A-1/handoff.md'), 'utf8')), String(acts.answer));
	check('dashboard status goes through the CLI', acts.status === 200 && /status waiting/.test(relay(['state', 'A-1', 'get']).out), String(acts.status));
	check('dashboard lists the registered project', st?.projects.some((p) => p.name === 'app'), JSON.stringify(st?.projects));
	check('dashboard shows items in columns', st?.items.some((x) => x.id === 'A-1') && st.items.find((x) => x.id === 'F-1')?.col === 'done', JSON.stringify(st?.items.map((x) => [x.id, x.col])));
	check('dashboard counts item tokens', st?.items.find((x) => x.id === 'S-1')?.tokens === 1200, String(st?.items.find((x) => x.id === 'S-1')?.tokens));
	check('dashboard refuses other hosts', forbidden === 403, String(forbidden));
	check('dashboard serves a handoff', handoff === 200, String(handoff));
}

// migrate from factory
{
	const d = path.join(tmp, 'old');
	const g = (a) => spawnSync('git', a, { cwd: d, encoding: 'utf8', env });
	fs.mkdirSync(path.join(d, '.factory'), { recursive: true });
	g(['init', '-q', '-b', 'main']);
	g(['commit', '-q', '--allow-empty', '-m', 'i']);
	g(['branch', 'zz/KEY-1-old']);
	fs.writeFileSync(path.join(d, '.factory/config.json'), JSON.stringify({ profile: 'gh', targets: ['claude', 'antigravity'], language: { replies: 'Ukrainian', content: 'English' }, tracker: { type: 'mytrack', project: 'KEY' }, vcs: { type: 'github', repo: 'me/old' }, git: { base: 'main', branch: '{initials}/{id}-{short-kebab-description}' }, paths: { notes: '.factory/notes' }, checks: { build: 'node -e 0', test: '', extra: ['run the e2e once'] }, scope: { rules: ['Never deploy.'] }, copyIgnored: ['.env'], review: { default: ['code'] } }));
	fs.mkdirSync(path.join(d, '.claude/skills/task'), { recursive: true });
	fs.writeFileSync(path.join(d, '.claude/skills/task/tracker.md'), '# Tracker: mytrack\ncall https://tracker.example/api\n');
	fs.mkdirSync(path.join(d, '.factory/notes'));
	fs.writeFileSync(path.join(d, '.factory/notes/KEY-7.md'), '# KEY-7 — Fix sorting\nRun: task   Status: waiting\nStep: 4 — build   Updated: 2026-11-28 16:59   Agent: claude\nBranch: zz/KEY-7-sorting   Worktree: -   Base: origin/main\nLock: free\n\n## Context\n1. Sorted by date.\n## Next\nWAITING: which date field?\n');
	fs.writeFileSync(path.join(d, '.factory/notes/KEY-6.md'), '# KEY-6 — Old\nRun: task   Status: done\nStep: 8 — done\n');
	const x = spawnSync('node', [bin, 'migrate', '--notes'], { cwd: d, encoding: 'utf8', env });
	check('migrate runs', x.status === 0, x.stdout + x.stderr);
	const c = JSON.parse(fs.readFileSync(path.join(d, '.relay/config.json'), 'utf8'));
	check('migrate maps config', c.tracker.type === 'private' && c.vcs.repo === 'me/old' && c.git.branch === 'zz/{id}-{slug}' && c.review.code === 'always' && c.copyLocal[0] === '.env' && c.agents.join() === 'claude,antigravity', JSON.stringify(c));
	check('migrate carries rules into relay-task', /- Never deploy\./.test(fs.readFileSync(path.join(d, '.claude/skills/relay-task/SKILL.md'), 'utf8')) && /Before calling it done: run the e2e once/.test(fs.readFileSync(path.join(d, '.agents/skills/relay-task/SKILL.md'), 'utf8')));
	const hk = spawnSync('node', [bin, 'hooks', 'tracker'], { cwd: d, encoding: 'utf8', env }).stdout;
	check('private tracker becomes an integration', /mytrack-key\.md/.test(hk) && fs.readFileSync(path.join(tmp, 'integrations', 'mytrack-key.md'), 'utf8').includes('tracker.example'), hk);
	const gen = fs.readFileSync(path.join(d, '.claude/skills/relay-task/tracker.md'), 'utf8') + fs.readFileSync(path.join(d, '.relay/config.json'), 'utf8');
	check('private tracker name and URL stay out of generated files', !/mytrack|tracker\.example/.test(gen));
	const st = JSON.parse(spawnSync('node', [bin, 'state', 'KEY-7', 'get', '--json'], { cwd: d, encoding: 'utf8', env }).stdout);
	check('open note → item in build, waiting', st.phase === 'build' && st.status === 'waiting' && st.waiting === 'which date field?' && st.branch === 'zz/KEY-7-sorting', JSON.stringify(st));
	check('done note not migrated', !fs.existsSync(path.join(d, '.relay/work/KEY-6')));
	check('handoff keeps the note', /1\. Sorted by date\./.test(fs.readFileSync(path.join(d, '.relay/work/KEY-7/handoff.md'), 'utf8')));
}

// local vcs: no worktrees, works on the main checkout
const local = path.join(tmp, 'fw');
fs.mkdirSync(local);
sh('git', ['init', '-q', '-b', 'main'], local);
fs.writeFileSync(path.join(local, 'platformio.ini'), '[env:app]\n');
sh('git', ['add', '-A'], local);
sh('git', ['commit', '-qm', 'init'], local);
r = relay(['init', '--vcs', 'local', '--agents', 'antigravity', '--local-files'], local);
check('local init: pio build, agents target only', r.ok && /build pio run/.test(r.out) && fs.existsSync(path.join(local, '.agents/skills/relay-task/SKILL.md')) && !fs.existsSync(path.join(local, '.claude')), r.out);
relay(['state', 'F-1', 'init', '--title', 'blink'], local);
r = relay(['worktree', 'F-1'], local);
check('local worktree = main checkout on main', r.ok && /on main/.test(r.out), r.out);
check('no builder where it is off or unsupported', !fs.existsSync(path.join(local, '.agents/agents/relay-builder.md')));
check('commitRelayFiles false keeps git clean and uses this checkout', sh('git', ['status', '--short'], local).trim() === '' && fs.readFileSync(path.join(local, '.agents/skills/relay-task/SKILL.md'), 'utf8').includes(`node ${bin.replaceAll('\\', '/')}`), sh('git', ['status', '--short'], local));
{
	const cf = path.join(local, '.relay/config.json');
	const c = JSON.parse(fs.readFileSync(cf, 'utf8'));
	c.git.commitRelayFiles = true;
	fs.writeFileSync(cf, JSON.stringify(c));
	relay(['update'], local);
	const st = sh('git', ['status', '--short', '-uall'], local);
	check('switching to committed un-hides the files', /\.relay\/config\.json/.test(st) && /\.agents\/skills\/relay-task\/SKILL\.md/.test(st) && /\.relay\/work\/F-1\/handoff\.md/.test(st) && !/state\.json|gate\.md/.test(st), st);
}

// Windows may still hold a file for a moment after a process ends.
try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch (e) { console.error(`cleanup: ${e.message}`); }
if (failures) { console.error(`${failures} check(s) failed`); process.exit(1); }
console.log('all checks passed');
