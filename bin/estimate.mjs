// relay estimate <dir>: the arithmetic of an estimate. Agents write estimate.json (tasks with optimistic / likely /
// pessimistic hours per role); this computes PERT expectations, an 80% range, totals per role and feature, the calendar
// time for a team, and the change since the last saved estimate, and writes them into estimate.md between markers.
import fs from 'node:fs';
import path from 'node:path';

const ROLES = ['design', 'frontend', 'backend', 'mobile', 'devops', 'qa'];
const Z80 = 1.2816; // two-sided 80% of a normal distribution
const START = '<!-- relay:estimate:start -->';
const END = '<!-- relay:estimate:end -->';

const round1 = (n) => Math.round(n * 10) / 10;
const halfDay = (n) => Math.round(n * 2) / 2;

// One task's expected hours and variance per role (PERT: (o + 4m + p) / 6, σ = (p − o) / 6).
function pert(hours) {
	const out = {};
	for (const [role, v] of Object.entries(hours ?? {})) {
		if (!Array.isArray(v) || v.length !== 3 || v.some((x) => typeof x !== 'number' || x < 0)) throw new Error(`hours.${role} must be [optimistic, likely, pessimistic]`);
		const [o, m, p] = v;
		if (!(o <= m && m <= p)) throw new Error(`hours.${role}: expected optimistic ≤ likely ≤ pessimistic, got ${v.join(', ')}`);
		out[role] = { e: (o + 4 * m + p) / 6, v: ((p - o) / 6) ** 2, sd: (p - o) / 6, o };
	}
	return out;
}

const counts = (t) => !['exists', 'done'].includes(t.status ?? 'new');

export function compute(est) {
	if (!Array.isArray(est.tasks) || !est.tasks.length) throw new Error('estimate.json has no tasks');
	const hpd = est.hoursPerDay ?? 6;
	const ids = new Set();
	const acc = () => ({ e: 0, v: 0, sd: 0, o: 0 });
	const byRole = {}, byFeature = {}, total = acc();
	const tasks = est.tasks.map((t) => {
		if (!t.id || !t.title) throw new Error('every task needs id and title');
		if (ids.has(t.id)) throw new Error(`duplicate task id ${t.id}`);
		ids.add(t.id);
		const p = counts(t) ? pert(t.hours) : {};
		const sum = acc();
		for (const [role, x] of Object.entries(p)) {
			for (const a of [sum, (byRole[role] ??= acc()), total]) { a.e += x.e; a.v += x.v; a.sd += x.sd; a.o += x.o; }
			const f = (byFeature[t.feature ?? '—'] ??= { all: acc(), roles: {}, tasks: 0, stories: new Set() });
			f.all.e += x.e; f.all.v += x.v; f.all.sd += x.sd; f.all.o += x.o;
			f.roles[role] = (f.roles[role] ?? 0) + x.e;
		}
		const f = (byFeature[t.feature ?? '—'] ??= { all: acc(), roles: {}, tasks: 0, stories: new Set() });
		f.tasks++;
		if (t.story) f.stories.add(t.story);
		return { ...t, status: t.status ?? 'new', expected: sum.e, roles: Object.fromEntries(Object.entries(p).map(([r, x]) => [r, x.e])) };
	});
	for (const t of tasks) for (const d of t.dependsOn ?? []) if (!ids.has(d)) throw new Error(`${t.id} depends on unknown task ${d}`);
	// Days; the range is the expectation ± z·σ of the sum, never below the sum of the optimistic values. Overruns of tasks
	// in one project go together (same unknowns, same team), so σ of the sum assumes a correlation of 0.5 between tasks
	// instead of independence, which would give a range far narrower than projects really land in.
	const sigma = (a) => Math.sqrt(0.5 * a.v + 0.5 * a.sd ** 2);
	const days = (a) => ({ expected: a.e / hpd, low: Math.max(a.o, a.e - Z80 * sigma(a)) / hpd, high: (a.e + Z80 * sigma(a)) / hpd });
	const roles = [...ROLES.filter((r) => byRole[r]), ...Object.keys(byRole).filter((r) => !ROLES.includes(r))];
	const team = est.team ?? null;
	// Calendar: each role's work spread over its people, roles in parallel; the slowest role sets the length.
	let calendar = null;
	if (team) {
		const per = roles.map((r) => ({ role: r, people: team[r] ?? 0, ...days(byRole[r]) }));
		const missing = per.filter((x) => !x.people).map((x) => x.role);
		const weeks = (k) => Math.max(...per.filter((x) => x.people).map((x) => x[k] / x.people)) / 5;
		calendar = { missing, expected: weeks('expected'), low: weeks('low'), high: weeks('high') };
	}
	return {
		hoursPerDay: hpd, roles, tasks, total: days(total),
		byRole: Object.fromEntries(roles.map((r) => [r, days(byRole[r])])),
		byFeature: Object.entries(byFeature).map(([name, f]) => ({ name, stories: f.stories.size, tasks: f.tasks, ...days(f.all), roles: Object.fromEntries(Object.entries(f.roles).map(([r, h]) => [r, h / hpd])) })),
		calendar, aiFactor: est.aiFactor ?? null, team,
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

export function render(est, c, d) {
	const f = (n) => String(halfDay(n));
	const range = (x) => `${f(x.low)}–${f(x.high)}`;
	const L = [];
	L.push(`**Total: ${f(c.total.expected)} person-days** (80% range ${range(c.total)}), at ${c.hoursPerDay} focused hours a day, for a team working without AI coding agents.`);
	if (c.aiFactor) L.push(`With AI coding tools (factor ${c.aiFactor}): about ${f(c.total.expected * c.aiFactor)} person-days (${f(c.total.low * c.aiFactor)}–${f(c.total.high * c.aiFactor)}).`);
	if (c.calendar) L.push(`Calendar with the team (${Object.entries(c.team).map(([r, n]) => `${r} ${n}`).join(', ')}): about ${round1(c.calendar.expected)} weeks (${round1(c.calendar.low)}–${round1(c.calendar.high)}), roles working in parallel.${c.calendar.missing.length ? ` ⚠ The team has no one for ${c.calendar.missing.join(', ')}: that work is not in the calendar time until someone takes it on.` : ''}`);
	L.push('', '### By role', '', '| Role | Person-days | 80% range |' + (c.team ? ' In the team |' : ''), '|---|---|---|' + (c.team ? '---|' : ''));
	for (const r of c.roles) L.push(`| ${r} | ${f(c.byRole[r].expected)} | ${range(c.byRole[r])} |` + (c.team ? ` ${c.team[r] ? c.team[r] : '⚠ no one'} |` : ''));
	L.push('', '### By feature', '', `| Feature | Stories | Tasks | ${c.roles.join(' | ')} | Total | 80% range |`, `|---|---|---|${c.roles.map(() => '---|').join('')}---|---|`);
	for (const x of c.byFeature) L.push(`| ${x.name} | ${x.stories} | ${x.tasks} | ${c.roles.map((r) => (x.roles[r] ? f(x.roles[r]) : '—')).join(' | ')} | ${f(x.expected)} | ${range(x)} |`);
	L.push('', '### Tasks (hours, expected)', '', `| ID | Feature | Story | Task | Status | ${c.roles.join(' | ')} | Total |`, `|---|---|---|---|---|${c.roles.map(() => '---|').join('')}---|`);
	for (const t of c.tasks) L.push(`| ${t.id} | ${t.feature ?? '—'} | ${t.story ?? '—'} | ${t.title}${t.module ? ` (\`${t.module}\`)` : ''} | ${t.status} | ${c.roles.map((r) => (t.roles[r] ? round1(t.roles[r]) : '—')).join(' | ')} | ${round1(t.expected)} |`);
	if (d) {
		L.push('', `### Changes since ${d.date}`, '', `Total ${f(d.before)} → ${f(d.after)} person-days.`);
		if (d.added.length) L.push(`- Added: ${d.added.join(', ')}`);
		if (d.removed.length) L.push(`- Removed or done: ${d.removed.join(', ')}`);
		for (const x of d.changed) L.push(`- ${x.id}: ${round1(x.before)} → ${round1(x.after)} h`);
		if (!d.added.length && !d.removed.length && !d.changed.length) L.push('- No task changed by more than 20%.');
	}
	return `${START}\n${L.join('\n')}\n${END}`;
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
	// --save records this estimate, so the next run shows what changed.
	if (args.save) {
		const snap = { date: new Date().toISOString().slice(0, 10), expected: round1(c.total.expected), tasks: Object.fromEntries(c.tasks.filter(counts).map((t) => [t.id, round1(t.expected)])) };
		est.history = [...(est.history ?? []), snap];
		fs.writeFileSync(jf, JSON.stringify(est, null, '\t') + '\n');
	}
	console.log(`${halfDay(c.total.expected)} person-days (80%: ${halfDay(c.total.low)}–${halfDay(c.total.high)}) · ${c.tasks.length} tasks · ${c.roles.map((r) => `${r} ${halfDay(c.byRole[r].expected)}`).join(', ')}${c.calendar ? ` · ~${round1(c.calendar.expected)} weeks with the team` : ''}${d ? ` · was ${halfDay(d.before)} on ${d.date}` : ''} → ${path.relative(process.cwd(), mf) || 'estimate.md'}${args.save ? ' (saved)' : ''}`);
}
