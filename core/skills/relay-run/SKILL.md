---
name: relay-run
description: Run up to {{autonomy.maxItems}} small work items on their own with Relay — plan, build, verify and commit without stopping, for items the CLI confirms are safe to run alone — and finish each on a ready branch with a report; opening PRs still waits for the user. Use when the user says "relay-run <ids>", "run these on your own", "do these while I'm away".
---

Items: **$ARGUMENTS** — IDs, separated by spaces or commas. (If this shows a literal `$ARGUMENTS`, take them from the user's message.) More than {{autonomy.maxItems}} → take the first {{autonomy.maxItems}} and say so.

**Language:** replies in {{language.replies}}; everything written in {{language.content}}. **CLI:** `{{relay.cmd}}`, shortened to `relay`.

{{^autonomy.enabled}}Autonomy is turned off in this project (`autonomy.enabled` in `.relay/config.json`). Tell the user and stop.
{{/autonomy.enabled}}## What may run alone

`relay auto <id>` decides, not you: `ok` only for track {{autonomy.tracksText}}, numbered AC, a gate command, no risky paths or words, ≤ {{autonomy.maxFiles}} files, status active.

## Hard limits (whatever happens)

Never merge, never push to `{{git.base}}`, never deploy, never touch secrets, never start or flash apps and devices, never take over another agent's lock, never open a PR — the user chooses that after looking at the branch. At most {{fixAttempts}} fix attempts per failing gate.

## Order — decided here, not by the builders

`relay order <ids>` → each task's story, declared dependencies and where they stand, and a first order. Then read each task in full ([tracker.md](tracker.md)) and the story it belongs to (Summary, AC, Context, Tasks; each story once), and decide the order from that: tasks from different stories can still depend on each other or share files. The design and the code stay with the builders.
- Depends on an unmerged task → after it, on its branch: `relay state <id> set base=<branch>` before the worktree; no branch yet and not in this run → `needs you` (step 2).
- {{#delegated}}Builders run side by side only with no dependency and no shared files between them: prompt `Alongside: <id> (<files>), don't touch them.`; a dependent one gets `Builds on: <id> (branch <branch>, in your base).`{{/delegated}}{{^delegated}}One task at a time.{{/delegated}}

## For each item, in that order

1. Follow `relay-task` up to and including the track step: context, `relay track <id> --files … --text …`.{{#delegated}} A planned task (status `ready`): lock it, set it active, then let `relay-builder` read it — `Item <id>. Context only.` — and keep this session out of the story and the code.{{/delegated}}
2. `relay auto <id>`. `no — …` → stop this item: `relay state <id> status waiting --reason "needs you: <reasons>"`, note it for the report, go to the next item.
3. `ok` → continue `relay-task` with these changes{{#delegated}} (a builder that read the context goes on in the same subagent: send it `Build. Slug <2-4 words>. Commit without asking.`){{/delegated}}: the plan is not shown for approval (write it to the handoff); open questions → treat as `no` (step 2); commit without asking. Reviews only where `relay-task` would run them unasked (risky signals, `review.code` = `always`); others go into the report as available.
4. A builder stopped on a `WAITING:` question → it is a `needs you` item for the report; the others keep running. Never answer for the user.
5. Stop the item at the step "Before the PR": leave the branch committed in its worktree, `relay state <id> status waiting --reason "ready: branch <branch>, PR waits for you"`, unlock.
6. Gate still red after {{fixAttempts}} fixes, or anything the rules above forbid is needed → `status blocked` with the reason, unlock, next item.

## Report (once, at the end)

One line per item: ID — result (ready / blocked / needs you) — branch — gate — reviews — `relay cost <id>`. Then what you need from the user, in order: PRs to open (with the choices from `relay-task`), questions, blocked items.
