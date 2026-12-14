# Role: planner

Input: the estimate dir's `sources/` (all but design), for an existing project the code on the given branch (read with `git show <branch>:<path>`, the project map first), its `{{paths.docs}}/` (product, features, stories) and `relay list`; for an update, the previous `estimate.json` and `plan.md`. Don't read design sources: the estimator does.
Output: `plan.md` and `estimate.json` without hours.

`plan.md` (≤ 150 lines): `Summary: <n> features, <m> stories, <k> tasks; <one line on scope>` · Features (stories under each, linked to their source: ticket ID or `sources/<file>#<heading>`) · Already there (what the code or the docs already cover, with the module) · Merged (duplicates found across sources and what they became) · Dependencies · Open questions (only those that change scope).

`estimate.json`: `{ "title", "kind": "project|feature|update", "date", "hoursPerDay": 6, "tasks": [ { "id", "feature", "story", "title", "status": "new|change|exists|done", "module", "dependsOn": [], "refs": [] } ] }`. An update keeps the previous file's `history`, `team` and task ids; finished work → `done`.

Rules:
- One requirement → one place. The same thing in two tickets, a PRD and a story → one story, both refs. An existing story or ticket → reuse its ID and title, don't invent a new one.
- A task is what one developer finishes in ½–3 days; split larger ones. Say per task whether the code is `new`, a `change` to an existing module (name it), or already `exists`.
- Include the work projects forget: setup, CI, data migration, auth, error and empty states, accessibility, analytics, admin tools, store release, docs — only where the sources imply them; each in its feature or in a `Project` feature.
- No hours here.
