---
name: relay-task
description: Take one work item from {{tracker.label}} (or a short description) through plan, build, verify and ship with Relay — a git worktree, tests from the acceptance criteria, a scripted check gate, review when it's risky, then {{#vcs.pr}}a draft PR{{/vcs.pr}}{{^vcs.pr}}a local commit{{/vcs.pr}}. Use when the user says "relay-task <id>", "take task <id>", "work on <id>" or describes a small change to make.
---

Work item: **$ARGUMENTS** — an ID or a description of a new item. (If this shows a literal `$ARGUMENTS`, take it from the user's message.)

**Language:** replies to the user in {{language.replies}}; handoff, commits, PR text and code comments in {{language.content}}. The project's AGENTS.md / CLAUDE.md override anything here.

**References next to this file:** [protocol.md](protocol.md) (state and handoff — follow it at every checkpoint), [tracks.md](tracks.md), [tracker.md](tracker.md), [vcs.md](vcs.md).
**CLI:** `{{relay.cmd}}`. Below it is shortened to `relay`; always run the full command.

## Rules

- Never merge, {{#vcs.pr}}push to `{{git.base}}`, {{/vcs.pr}}deploy, or read, print or commit secrets (`.env*` and other local config files).
- The gate's checks come from the main checkout's `.relay/config.json`. Never edit `.relay/` or other protected files ({{protected}}) to make the gate pass.
- Read only what the next step needs. Prefer `grep` and reading the relevant part of a file over reading whole files and folders.
- Tests: run them with quiet output and look at failures only.

## 1. Context — phase `plan`

1. **ID given** → read the item as [tracker.md](tracker.md) says. **Description given** → create the item as [tracker.md](tracker.md) says and use its ID.
2. `relay state <id> get`. State exists → this item was started before: follow the `relay-continue` skill instead. Otherwise `relay state <id> init --title "<title>" --agent <you>`.
3. Find the code the item touches: start from names in the item, then `grep`. Note what it creates and what it consumes.
4. Fill `Context` in `.relay/work/<id>/handoff.md`: numbered AC verbatim (or written by you from the description, marked as yours), sources read.

## 2. Track and plan — checkpoint `plan: {{checkpoints.plan}}`

1. Track as [tracks.md](tracks.md) says.
2. Plan in ≤ 15 lines: AC, approach, files, tests to add, risks, open questions. Write it to handoff `Plan`.
3. {{#ask.plan}}Show the track and the plan to the user and **wait for their "yes"** (`relay state <id> status waiting --reason "plan approval"`). If they change it, show it again. After "yes": `relay state <id> status active`, then{{/ask.plan}}{{^ask.plan}}Show the plan in a few lines and go on without waiting, unless it has open questions or the track is `full`. Then{{/ask.plan}} `relay state <id> advance` (→ `build`).

## 3. Build — phase `build`

1. `relay worktree <id> --slug "<2-4 words>"` → branch and worktree (it copies local config files without printing them){{#each worktreeSetup}}; then `{{.}}`{{/each}}. Work only inside the worktree it prints: absolute paths, `git -C <worktree>`.
2. **Tests first:** for each AC write or extend a test that fails without the change (a bug → a regression test). Pure markup/CSS may skip, with the reason in the handoff.
3. Implement. Keep to the item's scope, match the surrounding style, no unrelated reformatting.
4. Checkpoint after each finished chunk. Done → `relay state <id> advance` (→ `verify`).

## 4. Verify — phase `verify`

1. `relay gate <id>` → one line; details in `.relay/work/<id>/gate.md`. FAIL → read only the failing part of gate.md, fix, run the gate again. After {{fixAttempts}} failed fixes, stop: `status blocked --reason "<what fails>"` and tell the user.
2. **Review:** {{#subagents}}run the `relay-reviewer` subagent{{/subagents}}{{^subagents}}review the diff yourself with fresh eyes, following [review.md](review.md){{/subagents}}
   - the item has risky signals (the track step found risky paths or words) or the user asked for a review → always;
   - otherwise this project's setting `review.code` is `{{review.code}}`: `always` → run it; `risky` → skip it and offer it in the summary; `ask` → ask the user.
   {{#subagents}}Prompt it with identifiers only: `Item <id>. Worktree <path>. Base <base>. Report .relay/work/<id>/review-code.md.` It replies with one line.{{/subagents}} Blocker or Major findings → fix them, then run the gate again.
3. UI change → ask the user to look at it in the running app (you don't start or stop it) and wait for their answer.
4. Gate PASS on the current code → `relay state <id> advance` (→ `ship`). The CLI refuses if the code changed after the last gate run.

## 5. Ship — phase `ship`

1. Summarize in ≤ 10 lines: branch, files changed, tests added, gate result, review result (or "not run — available"), open questions.
2. **Commit — checkpoint `commit: {{checkpoints.commit}}`:** propose the commit message(s): {{git.commit}}. {{#ask.commit}}Ask before committing.{{/ask.commit}}{{^ask.commit}}Commit without asking.{{/ask.commit}}
{{#vcs.pr}}3. **Before the PR — always ask**, whatever the settings. Offer: open the PR now · look at it in the running app first (visual check) · a code review first · the user checks the code themselves · leave the branch as it is. Do what they choose; anything that changes code → back to the gate. On "open the PR": push the branch and open a {{#vcs.draft}}draft {{/vcs.draft}}PR into `{{git.base}}` as [vcs.md](vcs.md) says, `relay state <id> set pr=<url>`, update the item as [tracker.md](tracker.md) says.
{{/vcs.pr}}{{^vcs.pr}}3. Local flow: commit on the current branch; push only if the user asks.
{{/vcs.pr}}4. `relay state <id> advance` (→ `done`), final handoff `Summary`, and tell the user what's next (merge is theirs).

## When the limit runs out

Whatever the step, the handoff and the state are enough for another agent: it continues with `relay-continue <id>`.
