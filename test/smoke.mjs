// Smoke test: a temp git repo goes through init, update, state, track, worktree and gate.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const home = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const bin = path.join(home, 'bin', 'relay.mjs');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'relay-smoke-'));
const repo = path.join(tmp, 'app');
fs.mkdirSync(repo);
const env = { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.com' };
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
fs.writeFileSync(path.join(repo, 'check.js'), "process.exit(require('fs').existsSync('broken') ? 1 : 0)\n");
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
const generated = [];
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).forEach((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : generated.push(path.join(d, e.name))));
['.claude', '.agents'].forEach((d) => walk(path.join(repo, d)));
check('claude + agents skills and reviewer role', ['.claude/skills/relay-task/SKILL.md', '.agents/skills/relay-continue/SKILL.md', '.claude/agents/relay-reviewer.md'].every((f) => fs.existsSync(path.join(repo, f))));
check('no agents dir for .agents target', !fs.existsSync(path.join(repo, '.agents', 'agents')));
const bad = generated.filter((f) => /\{\{|\[object Object\]|undefined/.test(fs.readFileSync(f, 'utf8')));
check('every generated file fully rendered', !bad.length, bad.join('\n'));
check('PR always asks', /Before the PR — always ask/.test(fs.readFileSync(path.join(repo, '.claude/skills/relay-task/SKILL.md'), 'utf8')));
check('Ukrainian replies in skills', fs.readFileSync(path.join(repo, '.claude/skills/relay-task/SKILL.md'), 'utf8').includes('replies to the user in Ukrainian'));
check('git status stays clean', sh('git', ['status', '--short']).trim() === '', sh('git', ['status', '--short']));
fs.writeFileSync(path.join(repo, '.claude/skills/relay-task/SKILL.md'), 'hand edit\n');
r = relay(['update']);
check('hand-edited file kept', /keep\s+\.claude\/skills\/relay-task\/SKILL\.md/.test(r.out), r.out);
relay(['update', '--force']);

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
r = relay(['worktree', 'S-1', '--slug', 'add greeting']);
const wt = path.join(tmp, 'app-worktrees', 'S-1');
check('worktree created', r.ok && fs.existsSync(wt), r.out);
check('local file copied into worktree', fs.existsSync(path.join(wt, '.env')) && /1 local file/.test(r.out), r.out);
check('branch from pattern', sh('git', ['branch', '--show-current'], wt).trim() === 'feature/s-1-add-greeting');
relay(['state', 'S-1', 'advance']);
fs.writeFileSync(path.join(wt, 'broken'), '1');
r = relay(['gate', 'S-1'], wt);
check('gate fails on failing test (run from worktree)', !r.ok && /^FAIL/.test(r.out), r.out);
check('advance refused after failed gate', !relay(['state', 'S-1', 'advance']).ok);
fs.rmSync(path.join(wt, 'broken'));
fs.mkdirSync(path.join(wt, '.relay'), { recursive: true });
fs.writeFileSync(path.join(wt, '.relay', 'config.json'), '{}');
sh('git', ['add', '-f', '.relay/config.json'], wt);
r = relay(['gate', 'S-1']);
check('gate fails on protected file', !r.ok && /protected/.test(fs.readFileSync(path.join(repo, '.relay/work/S-1/gate.md'), 'utf8')), r.out);
sh('git', ['rm', '-q', '--cached', '.relay/config.json'], wt);
fs.rmSync(path.join(wt, '.relay'), { recursive: true });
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

// local vcs: no worktrees, works on the main checkout
const local = path.join(tmp, 'fw');
fs.mkdirSync(local);
sh('git', ['init', '-q', '-b', 'main'], local);
fs.writeFileSync(path.join(local, 'platformio.ini'), '[env:app]\n');
sh('git', ['add', '-A'], local);
sh('git', ['commit', '-qm', 'init'], local);
r = relay(['init', '--vcs', 'local', '--agents', 'antigravity'], local);
check('local init: pio build, agents target only', r.ok && /build pio run/.test(r.out) && fs.existsSync(path.join(local, '.agents/skills/relay-task/SKILL.md')) && !fs.existsSync(path.join(local, '.claude')), r.out);
relay(['state', 'F-1', 'init', '--title', 'blink'], local);
r = relay(['worktree', 'F-1'], local);
check('local worktree = main checkout on main', r.ok && /on main/.test(r.out), r.out);

fs.rmSync(tmp, { recursive: true, force: true });
if (failures) { console.error(`${failures} check(s) failed`); process.exit(1); }
console.log('all checks passed');
