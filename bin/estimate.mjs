// relay estimate <dir>: the arithmetic of an estimate. Agents write estimate.json (tasks with optimistic / likely /
// pessimistic hours per role, for a mid-level developer); this applies the team's level and the overheads, computes PERT
// expectations and an 80% range, totals per role, feature and priority (MVP first), a calendar that follows the tasks'
// dependencies and the team's people, and the change since the last saved estimate. It writes them into estimate.md
// between markers and the task table into estimate.csv.
import fs from 'node:fs';
import path from 'node:path';

const ROLES = ['design', 'frontend', 'backend', 'mobile', 'devops', 'qa'];
const PRIORITIES = ['must', 'should', 'could'];
const LEVELS = { junior: 1.5, mid: 1, senior: 0.8 };
// Work outside the tasks, as a share of their hours: code review, meetings and communication, fixing after release.
const OVERHEAD = { review: 0.1, meetings: 0.1, stabilization: 0.1 };
const Z80 = 1.2816; // two-sided 80% of a normal distribution
const START = '<!-- relay:estimate:start -->';
const END = '<!-- relay:estimate:end -->';

const round1 = (n) => Math.round(n * 10) / 10;
const halfDay = (n) => Math.round(n * 2) / 2;
const counts = (t) => !['exists', 'done'].includes(t.status ?? 'new');

function levelOf(est, role) {
	const l = typeof est.level === 'object' && est.level ? est.level[role] ?? est.level.default ?? 'mid' : est.level ?? 'mid';
	if (typeof l === 'number') return l;
	if (!(l in LEVELS)) throw new Error(`level "${l}": use junior, mid, senior or a number`);
	return LEVELS[l];
}

// One task's hours per role after the team level and the overheads: PERT expectation, σ, optimistic.
function pert(t, est, factor) {
	const out = {};
	for (const [role, v] of Object.entries(t.hours ?? {})) {
		if (!Array.isArray(v) || v.length !== 3 || v.some((x) => typeof x !== 'number' || x < 0)) throw new Error(`${t.id}: hours.${role} must be [optimistic, likely, pessimistic]`);
		const [o, m, p] = v;
		if (!(o <= m && m <= p)) throw new Error(`${t.id}: hours.${role} expected optimistic ≤ likely ≤ pessimistic, got ${v.join(', ')}`);
		const k = levelOf(est, role) * factor;
		out[role] = { e: ((o + 4 * m + p) / 6) * k, v: (((p - o) / 6) * k) ** 2, sd: ((p - o) / 6) * k, o: o * k };
	}
	return out;
}

// Order tasks so each comes after what it depends on; a cycle is an error.
function topo(tasks) {
	const byId = new Map(tasks.map((t) => [t.id, t]));
	const out = [], state = new Map();
	const visit = (t, trail) => {
		if (!t || state.get(t.id) === 2) return;
		if (state.get(t.id) === 1) throw new Error(`dependency cycle: ${[...trail, t.id].join(' → ')}`);
		state.set(t.id, 1);
		for (const d of t.dependsOn ?? []) visit(byId.get(d), [...trail, t.id]);
		state.set(t.id, 2);
		out.push(t);
	};
	for (const t of tasks) visit(t, []);
	return out;
}

// Calendar: each role has its people as workers (a fraction is one person part-time); a task's parts start when the
// tasks it depends on are finished, qa after the task's other parts; each part goes to the role's first free worker.
// Must tasks are placed first, then should, then could, so the MVP date doesn't wait for the rest. Working days.
function schedule(tasks, team, hpd) {
	const workers = Object.fromEntries(Object.entries(team).filter(([, n]) => n > 0).map(([r, n]) => [r, Array.from({ length: Math.ceil(n) }, (_, i) => ({ busy: [], speed: Math.min(1, n - i) }))]));
	const ids = new Set(tasks.map((t) => t.id));
	const deps = (t) => (t.dependsOn ?? []).filter((d) => ids.has(d)); // done or existing work doesn't hold anything up
	const finish = new Map();
	const rank = (t) => PRIORITIES.indexOf(t.priority ?? 'must');
	const parts = (t) => Object.entries(t.roles).filter(([r, h]) => h > 0 && workers[r]);
	// A worker's earliest slot of `len` days from `from`: a gap between the work already given to them, or after it.
	// Gaps let lower-priority work fill time a person would otherwise wait for a dependency.
	const slot = (w, from, len) => {
		let at = from;
		for (const [s, e] of w.busy) { if (at + len <= s + 1e-9) break; at = Math.max(at, e); }
		return at;
	};
	const best = (r, from, h) => workers[r].map((w) => ({ w, at: slot(w, from, h / hpd / w.speed) })).reduce((a, b) => (b.at + (h / hpd / b.w.speed) < a.at + (h / hpd / a.w.speed) ? b : a));
	// When a task could start: its dependencies done and a person free in each of its roles.
	const canStart = (t) => {
		const from = Math.max(0, ...deps(t).map((d) => finish.get(d)));
		return Math.max(from, ...parts(t).filter(([r]) => r !== 'qa').map(([r, h]) => best(r, from, h).at));
	};
	const place = (r, h, from) => {
		const { w, at } = best(r, from, h);
		const end = at + h / hpd / w.speed;
		w.busy.push([at, end]);
		w.busy.sort((a, b) => a[0] - b[0]);
		return end;
	};
	// Next: the highest priority among ready tasks, and of those the one that can start soonest. A must task that needs a
	// could task pulls it forward, since a task is ready only when its dependencies are placed.
	const left = new Set(tasks);
	while (left.size) {
		const ready = [...left].filter((t) => deps(t).every((d) => finish.has(d))).map((t) => ({ t, at: canStart(t) }));
		ready.sort((a, b) => rank(a.t) - rank(b.t) || a.at - b.at);
		const { t } = ready[0];
		left.delete(t);
		const start = Math.max(0, ...deps(t).map((d) => finish.get(d)));
		let end = start;
		for (const [r, h] of parts(t).filter(([r]) => r !== 'qa')) end = Math.max(end, place(r, h, start));
		for (const [r, h] of parts(t).filter(([r]) => r === 'qa')) end = Math.max(end, place(r, h, end));
		finish.set(t.id, end);
	}
	return finish;
}

export function compute(est) {
	if (!Array.isArray(est.tasks) || !est.tasks.length) throw new Error('estimate.json has no tasks');
	const hpd = est.hoursPerDay ?? 6;
	const overhead = est.overhead ?? OVERHEAD;
	const factor = 1 + Object.values(overhead).reduce((a, b) => a + b, 0);
	const ids = new Set();
	const acc = () => ({ e: 0, v: 0, sd: 0, o: 0 });
	const add = (a, x) => { a.e += x.e; a.v += x.v; a.sd += x.sd; a.o += x.o; };
	const byRole = {}, byFeature = {}, byPriority = {}, total = acc();
	let base = 0; // expected hours before overheads, for the summary
	const tasks = est.tasks.map((t) => {
		if (!t.id || !t.title) throw new Error('every task needs id and title');
		if (ids.has(t.id)) throw new Error(`duplicate task id ${t.id}`);
		if (t.priority && !PRIORITIES.includes(t.priority)) throw new Error(`${t.id}: priority "${t.priority}": use must, should or could`);
		ids.add(t.id);
		const p = counts(t) ? pert(t, est, factor) : {};
		const sum = acc();
		const f = (byFeature[t.feature ?? '—'] ??= { all: acc(), roles: {}, tasks: 0, stories: new Set() });
		for (const [role, x] of Object.entries(p)) {
			for (const a of [sum, (byRole[role] ??= acc()), total, f.all, (byPriority[t.priority ?? 'must'] ??= acc())]) add(a, x);
			f.roles[role] = (f.roles[role] ?? 0) + x.e;
			base += x.e / factor;
		}
		f.tasks++;
		if (t.story) f.stories.add(t.story);
		return { ...t, status: t.status ?? 'new', priority: t.priority ?? 'must', expected: sum.e, roles: Object.fromEntries(Object.entries(p).map(([r, x]) => [r, x.e])) };
	});
	for (const t of tasks) for (const d of t.dependsOn ?? []) if (!ids.has(d)) throw new Error(`${t.id} depends on unknown task ${d}`);
	topo(tasks);
	// Days; the range is the expectation ± z·σ of the sum, never below the sum of the optimistic values. Overruns of tasks
	// in one project go together (same unknowns, same team), so σ of the sum assumes a correlation of 0.5 between tasks
	// instead of independence, which would give a range far narrower than projects really land in.
	const sigma = (a) => Math.sqrt(0.5 * a.v + 0.5 * a.sd ** 2);
	const days = (a) => ({ expected: a.e / hpd, low: Math.max(a.o, a.e - Z80 * sigma(a)) / hpd, high: (a.e + Z80 * sigma(a)) / hpd });
	const roles = [...ROLES.filter((r) => byRole[r]), ...Object.keys(byRole).filter((r) => !ROLES.includes(r))];
	// MVP and after: must, then must + should, then all.
	const cumulative = [];
	const run = acc();
	for (const p of PRIORITIES) if (byPriority[p]) { add(run, byPriority[p]); cumulative.push({ priority: p, ...days(run) }); }
	const team = est.team ?? null;
	let calendar = null;
	if (team) {
		const counted = tasks.filter(counts);
		const finish = schedule(counted, team, hpd);
		const weeks = (pred) => Math.max(0, ...counted.filter(pred).map((t) => finish.get(t.id))) / 5;
		const t = days(total);
		const range = (w) => ({ expected: w, low: (w * t.low) / t.expected, high: (w * t.high) / t.expected });
		const present = PRIORITIES.filter((p) => byPriority[p]);
		const priorities = present.map((p, i) => ({ priority: p, ...range(weeks((x) => present.indexOf(x.priority) <= i)) }));
		const features = Object.keys(byFeature).map((name) => ({ name, week: round1(weeks((x) => (x.feature ?? '—') === name)) })).filter((x) => x.week > 0);
		calendar = { missing: roles.filter((r) => !(team[r] > 0)), ...range(weeks(() => true)), priorities, features };
	}
	return {
		hoursPerDay: hpd, roles, tasks, total: days(total), base: base / hpd, overhead, level: est.level ?? 'mid',
		byRole: Object.fromEntries(roles.map((r) => [r, days(byRole[r])])),
		byFeature: Object.entries(byFeature).map(([name, f]) => ({ name, stories: f.stories.size, tasks: f.tasks, ...days(f.all), roles: Object.fromEntries(Object.entries(f.roles).map(([r, h]) => [r, h / hpd])) })),
		cumulative, calendar, aiFactor: est.aiFactor ?? null, team,
	};
}

// What changed since the last saved estimate: total, tasks added, removed, and those whose expectation moved > 20%.
export function diff(est, c) {
	const prev = est.history?.at(-1);
	if (!prev) return null;
	const now = Object.fromEntries(c.tasks.filter(counts).map((t) => [t.id, t.expected]));
	const added = Object.keys(now).filter((id) => !(id in prev.tasks));
	const removed = Object.keys(prev.tasks).filter((id) => !(id in now));
	const changed = Object.keys(now).filter((id) => id in prev.tasks && Math.abs(now[id] - prev.tasks[id]) > 0.2 * Math.max(prev.tasks[id], 1));
	return { date: prev.date, before: prev.expected, after: c.total.expected, added, removed, changed: changed.map((id) => ({ id, before: prev.tasks[id], after: now[id] })) };
}

const LABEL = { must: 'MVP (must)', should: '+ should', could: '+ could (everything)' };

export function render(est, c, d) {
	const f = (n) => String(halfDay(n));
	const range = (x) => `${f(x.low)}–${f(x.high)}`;
	const w = (x) => `${round1(x.expected)} weeks (${round1(x.low)}–${round1(x.high)})`;
	const L = [];
	const ov = Object.entries(c.overhead).filter(([, v]) => v);
	const level = typeof c.level === 'object' ? Object.entries(c.level).map(([r, l]) => `${r} ${l}`).join(', ') : c.level;
	L.push(`**Total: ${f(c.total.expected)} person-days** (80% range ${range(c.total)}), at ${c.hoursPerDay} focused hours a day, for a team (level: ${level}) working without AI coding agents.`);
	if (ov.length) L.push(`Tasks ${f(c.base)} person-days + ${ov.map(([k, v]) => `${k} ${Math.round(v * 100)}%`).join(', ')}.`);
	if (c.aiFactor) L.push(`With AI coding tools (factor ${c.aiFactor}): about ${f(c.total.expected * c.aiFactor)} person-days (${f(c.total.low * c.aiFactor)}–${f(c.total.high * c.aiFactor)}).`);
	if (c.cumulative.length > 1) {
		L.push('', '### MVP and after', '', '| Scope | Person-days | 80% range |' + (c.calendar ? ' Calendar |' : ''), '|---|---|---|' + (c.calendar ? '---|' : ''));
		for (const x of c.cumulative) L.push(`| ${LABEL[x.priority]} | ${f(x.expected)} | ${range(x)} |` + (c.calendar ? ` ${w(c.calendar.priorities.find((p) => p.priority === x.priority))} |` : ''));
	}
	if (c.calendar) {
		L.push('', `**Calendar with the team** (${Object.entries(c.team).map(([r, n]) => `${r} ${n}`).join(', ')}): about ${w(c.calendar)}, following the tasks' dependencies; MVP tasks are scheduled first.`);
		if (c.calendar.missing.length) L.push(`⚠ The team has no one for ${c.calendar.missing.join(', ')}: that work is not in the calendar time until someone takes it on.`);
		if (c.calendar.features.length > 1) L.push('', `Features done by week: ${[...c.calendar.features].sort((a, b) => a.week - b.week).map((x) => `${x.name} ${x.week}`).join(' · ')}.`);
	}
	L.push('', '### By role', '', '| Role | Person-days | 80% range |' + (c.team ? ' In the team |' : ''), '|---|---|---|' + (c.team ? '---|' : ''));
	for (const r of c.roles) L.push(`| ${r} | ${f(c.byRole[r].expected)} | ${range(c.byRole[r])} |` + (c.team ? ` ${c.team[r] ? c.team[r] : '⚠ no one'} |` : ''));
	L.push('', '### By feature', '', `| Feature | Stories | Tasks | ${c.roles.join(' | ')} | Total | 80% range |`, `|---|---|---|${c.roles.map(() => '---|').join('')}---|---|`);
	for (const x of c.byFeature) L.push(`| ${x.name} | ${x.stories} | ${x.tasks} | ${c.roles.map((r) => (x.roles[r] ? f(x.roles[r]) : '—')).join(' | ')} | ${f(x.expected)} | ${range(x)} |`);
	L.push('', '### Tasks (hours, expected)', '', `| ID | Feature | Story | Task | Priority | Status | ${c.roles.join(' | ')} | Total |`, `|---|---|---|---|---|---|${c.roles.map(() => '---|').join('')}---|`);
	for (const t of c.tasks) L.push(`| ${t.id} | ${t.feature ?? '—'} | ${t.story ?? '—'} | ${t.title}${t.module ? ` (\`${t.module}\`)` : ''} | ${t.priority} | ${t.status} | ${c.roles.map((r) => (t.roles[r] ? round1(t.roles[r]) : '—')).join(' | ')} | ${round1(t.expected)} |`);
	if (d) {
		L.push('', `### Changes since ${d.date}`, '', `Total ${f(d.before)} → ${f(d.after)} person-days.`);
		if (d.added.length) L.push(`- Added: ${d.added.join(', ')}`);
		if (d.removed.length) L.push(`- Removed or done: ${d.removed.join(', ')}`);
		for (const x of d.changed) L.push(`- ${x.id}: ${round1(x.before)} → ${round1(x.after)} h`);
		if (!d.added.length && !d.removed.length && !d.changed.length) L.push('- No task changed by more than 20%.');
	}
	return `${START}\n${L.join('\n')}\n${END}`;
}

// The task table for a spreadsheet: the three-point hours as written, and the expectation after level and overheads.
export function csv(est, c) {
	const q = (v) => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s; };
	const head = ['id', 'feature', 'story', 'title', 'priority', 'status', 'module', 'depends_on', ...c.roles.flatMap((r) => [`${r}_optimistic`, `${r}_likely`, `${r}_pessimistic`, `${r}_expected`]), 'total_hours', 'total_days', 'why'];
	const rows = c.tasks.map((t) => [t.id, t.feature, t.story, t.title, t.priority, t.status, t.module, (t.dependsOn ?? []).join(' '), ...c.roles.flatMap((r) => [...(t.hours?.[r] ?? ['', '', '']), t.roles[r] ? round1(t.roles[r]) : '']), round1(t.expected), round1(t.expected / c.hoursPerDay), t.why]);
	return [head, ...rows].map((r) => r.map(q).join(',')).join('\n') + '\n';
}

const SKELETON = (title) => `# ${title} — estimate\n\n## Summary\n\n${START}\n${END}\n\n## Scope\n\n## Assumptions\n\n## Not included\n\n## Risks\n\n## Open questions\n\n## Sources\n`;

export function cmdEstimate(args) {
	const dir = path.resolve(args._[0] ?? '.');
	const jf = path.join(dir, 'estimate.json');
	if (!fs.existsSync(jf)) throw new Error(`no ${path.relative(process.cwd(), jf) || 'estimate.json'}: relay-estimate writes it`);
	const est = JSON.parse(fs.readFileSync(jf, 'utf8'));
	const c = compute(est);
	const d = diff(est, c);
	if (args.json) return console.log(JSON.stringify({ ...c, changes: d }, null, 2));
	const mf = path.join(dir, 'estimate.md');
	let md = fs.existsSync(mf) ? fs.readFileSync(mf, 'utf8') : SKELETON(est.title ?? path.basename(dir));
	if (!md.includes(START)) md = md.replace(/^(# .*\n)/, `$1\n${START}\n${END}\n`);
	md = md.replace(new RegExp(`${START}[\\s\\S]*?${END}`), render(est, c, d));
	fs.writeFileSync(mf, md);
	fs.writeFileSync(path.join(dir, 'estimate.csv'), csv(est, c));
	// --save records this estimate, so the next run shows what changed.
	if (args.save) {
		est.history = [...(est.history ?? []), { date: new Date().toISOString().slice(0, 10), expected: round1(c.total.expected), tasks: Object.fromEntries(c.tasks.filter(counts).map((t) => [t.id, round1(t.expected)])) }];
		fs.writeFileSync(jf, JSON.stringify(est, null, '\t') + '\n');
	}
	const mvp = c.cumulative.length > 1 ? ` · MVP ${halfDay(c.cumulative[0].expected)}` : '';
	console.log(`${halfDay(c.total.expected)} person-days (80%: ${halfDay(c.total.low)}–${halfDay(c.total.high)})${mvp} · ${c.tasks.length} tasks · ${c.roles.map((r) => `${r} ${halfDay(c.byRole[r].expected)}`).join(', ')}${c.calendar ? ` · ~${round1(c.calendar.expected)} weeks with the team` : ''}${d ? ` · was ${halfDay(d.before)} on ${d.date}` : ''} → ${path.relative(process.cwd(), mf) || 'estimate.md'}, estimate.csv${args.save ? ' (saved)' : ''}`);
}
