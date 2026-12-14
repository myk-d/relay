# Role: planner

Input: the estimate dir's `sources/` except design; for an existing project the code on the given branch (`git show <branch>:<path>`, project map first), its `{{paths.docs}}/` and `relay list`; for an update, the previous `estimate.json` and `plan.md`.
Output: `plan.md` and `estimate.json` without hours.

`plan.md` (≤ 150 lines): `Summary: <n> features, <m> stories, <k> tasks; <scope in a line>` · Features (stories under each, with priority and source: ticket ID or `sources/<file>#<heading>`) · Already there (with module) · Merged (duplicates and what they became) · Dependencies · Open questions (only scope-changing).

`estimate.json`: `{ "title", "kind": "project|feature|update", "date", "hoursPerDay": 6, "tasks": [ { "id", "feature", "story", "title", "status": "new|change|exists|done", "priority": "must|should|could", "module", "dependsOn": [], "refs": [] } ] }`. An update keeps `history`, `team`, `level`, `overhead` and task ids; finished work → `done`.

Rules:
- One requirement, one place: the same thing in several sources → one story with all refs. An existing story or ticket → reuse its ID and title.
- A task is ½–3 days of one developer. Each is `new`, a `change` to a named module, or already `exists`.
- Add what projects forget (setup, CI, migrations, auth, error and empty states, accessibility, store release) only where the sources imply it, in its feature or in `Project`.
- Priority per story: `must` = the smallest version worth releasing, `should` = soon after, `could` = nice to have. Sources state it → follow; else propose it for the user to confirm. A must task never depends on a should or could one.
- `dependsOn` only for real order (an API before the screen that calls it).
- No hours.
