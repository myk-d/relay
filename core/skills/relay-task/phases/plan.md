# Phase: plan (tracks standard and full)

1. Small enough for one PR (≤ ~12 files, one reviewer can read it in 15 minutes) → write the plan into the handoff as in the quick track (track full: with a line `Rollback: <how to undo it once live, and what can't be undone>`; `advance` refuses without it), then continue with the build phase of this item.
2. Bigger → **lead** splits it into stories and tasks ([running-roles.md](running-roles.md), [../roles/lead.md](../roles/lead.md)). Show the user the tree (story → tasks: id, title, depends on, size). {{#ask.plan}}**Wait for their "yes"**.{{/ask.plan}}
3. After "yes": write the story files, create the stories and tasks in the tracker. For each task: `relay state <task-id> init --title "<title>" --track quick --phase build --feature <slug> --parent <story-id> --ready` — its plan is approved, so it starts at `build`, status `ready` until an agent picks it up.
4. `relay state <id> split <task-id,task-id,…>` closes this feature item and records its tasks.
5. Commit the story files with the feature docs ([docs.md](docs.md)). Tell the user the order and how to start: `/clear`, then `relay-task <first task id>` (any agent) — one task per session.
