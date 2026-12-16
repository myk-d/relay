// An estimate of a new project from a short brief: intake, plan, estimate, files.
const brief = `# PawWalk — brief
Dog owners book walks with vetted local walkers. Mobile app (iOS and Android) for owners and walkers, web admin.
- Owners: sign up (email, Apple, Google), add dogs (photo, breed, notes), book a 30 or 60 min walk for a date and time slot, pay by card, see the walk live on a map, get a photo report, rate the walker.
- Walkers: apply with documents (admin approves), see open walks nearby, accept, start and finish with GPS tracking, upload photos, see weekly earnings.
- Payments: Stripe; the platform keeps 20%; weekly payouts to walkers.
- Admin: approve walkers, see bookings, refunds, block users, basic stats.
- Push notifications for booking confirmed, walk started, walk finished.
- English and Ukrainian.
`;
export default {
	about: 'estimate of a new project from a brief',
	files: { 'brief.md': brief },
	turns: [
		'/relay-estimate',
		'1. New project. 2. Requirements: brief.md in this folder. 3. No design yet. 5. Team: 1 designer, 1 frontend, 2 mobile (React Native), 1 backend, 1 QA, devops 0.5; all mid, backend senior. 6. Keep the default overheads.',
		'Yes, scope and priorities are right.',
	],
	checks: ({ relay, find }) => {
		const dir = find('docs/estimates', 'estimate.json');
		const r = dir ? relay('estimate', dir, '--json') : { ok: false, out: '' };
		const j = r.ok ? JSON.parse(r.out) : {};
		return [
			['estimate.json valid', r.ok],
			['priorities set', (j.tasks ?? []).some((t) => t.priority !== 'must')],
			['team and level kept', !!j.team && !!j.level],
			['estimate.csv written', !!dir && !!find('docs/estimates', 'estimate.csv')],
		];
	},
};
