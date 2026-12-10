# Phase: plan (tracks standard and full)

1. Small enough for one PR (≤ ~12 files, one reviewer can read it in 15 minutes) → write the plan into the handoff as in the quick track, then continue with the build phase of this item.
2. Bigger → **lead** splits it into self-contained stories ([running-roles.md](running-roles.md)). Show the user the list (id, title, depends on, size). {{#ask.plan}}**Wait for their "yes"**.{{/ask.plan}}
3. After "yes", for each story: `relay state <story-id> init --title "<title>" --track quick --phase build --feature <slug> --parent <id> --agent <you>`. Its plan is already approved, so it starts at `build`.
4. `relay state <id> split <story-id,story-id,…>` closes this feature item and records its stories.
5. Tell the user the order and how to start: `relay-task <first story id>` (any agent).
