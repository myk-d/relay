---
name: relay-task
description: Take a work item from {{tracker.label}}, an idea or a short description through Relay's tracks — quick (plan, build, verify, ship), standard (+ spec) or full (+ discover and design with product, architect, data, ux and security roles) — with a git worktree, tests from the acceptance criteria, a scripted check gate, review, then {{#vcs.pr}}a PR after the user agrees{{/vcs.pr}}{{^vcs.pr}}a local commit{{/vcs.pr}}. Use when the user says "relay-task <id>", "take task <id>", "work on <id>", "new feature …" or describes a change to make.
---

Work item: **$ARGUMENTS** — an ID, an idea or a description. (If this shows a literal `$ARGUMENTS`, take it from the user's message.)

**Language:** replies to the user in {{language.replies}}; docs, handoff, commits, PR text and code comments in {{language.content}}. The project's AGENTS.md / CLAUDE.md override anything here.

**Next to this file:** [protocol.md](protocol.md) (state and handoff — follow it at every checkpoint) · [tracks.md](tracks.md) · [tracker.md](tracker.md) · [vcs.md](vcs.md) · `phases/` and `roles/` — open a file there only when you reach its step.
**CLI:** `{{relay.cmd}}`. Below it is shortened to `relay`; always run the full command.

## Rules

- Never merge, {{#vcs.pr}}push to `{{git.base}}`, {{/vcs.pr}}deploy, or read, print or commit secrets (`.env*` and other local config files).
- The gate's checks come from the main checkout's `.relay/config.json`. Never edit `.relay/` or other protected files ({{protected}}) to make the gate pass.
{{#each rules}}- {{.}}
{{/each}}- Read only what the next step needs: summaries and first lines before whole files, `grep` before reading folders. Tests and builds with quiet output; read failures only.
- No browser or screenshots in this session: each image stays in the context and is re-read on every later step. When the user asks you to look at the app yourself, do it in one subagent (as [running-roles.md](phases/running-roles.md) says) that returns ≤ 8 lines of findings.

## 1. Context

1. **ID given** → read the item as [tracker.md](tracker.md) says. **Idea or description** → create the item as [tracker.md](tracker.md) says and use its ID.
2. `relay state <id> get`. Status `ready` (a planned task) → `relay state <id> lock --agent <you>`, `relay state <id> status active`, `relay hooks start <id>`, then steps 3–5 and straight to **4. Build** (its plan was approved with the feature). Other state → follow `relay-continue` instead. Otherwise `relay state <id> init --title "<title>" --agent <you>`. Then `relay hooks start <id>` (it also starts the dashboard in the background if it isn't running yet). Its output starts with `STOP:` → say that line to the user and wait; nothing else.
3. **Project map:** `relay map status`. `fresh` → read `.relay/map/overview.md` and the cards of the modules the item touches instead of exploring the code. `stale` or `missing` → tell the user in one line and offer `relay-map` (cheap, small model); meanwhile find the code with `grep`.
4. The item is a **task** (its text starts with `Story:`) → read the story file's Summary, AC and Context, then only the sections its links point to — not whole documents, not other stories. Track quick unless the task says otherwise; no spec or discover: they were done for the feature.
5. Fill `Context` in `.relay/work/<id>/handoff.md`: numbered AC verbatim (or yours, marked as yours), sources read.

## 2. Track

Choose it as [tracks.md](tracks.md) says. Then:

| Track | Next |
|---|---|
| quick | step 3 |
| standard | [phases/spec.md](phases/spec.md), then [phases/plan.md](phases/plan.md) |
| full | a new feature: tell the user in one line and continue as [relay-feature](../relay-feature/SKILL.md) from its phase 2 (this item is the epic); its tasks are then built one per session |

Roles are run as [phases/running-roles.md](phases/running-roles.md) says.

## 3. Plan (quick) — checkpoint `plan: {{checkpoints.plan}}`

Plan in ≤ 15 lines: AC, approach, files, tests to add, risks, open questions → handoff `Plan`. {{#ask.plan}}Show the plan and **wait for the user's "yes"** (`relay state <id> status waiting --reason "plan approval"`); changes → show it again. After "yes": `relay state <id> status active`, then{{/ask.plan}}{{^ask.plan}}Show it in a few lines and go on, unless it has open questions. Then{{/ask.plan}} `relay state <id> advance` (→ `build`).

## 4. Build — phase `build`

1. `relay worktree <id> --slug "<2-4 words>"` → branch and worktree (it copies local config files without printing them){{#each worktreeSetup}}; then: {{.}}{{/each}}. Work only inside the worktree it prints: absolute paths, `git -C <worktree>`.
2. **Tests first:** for each AC write or extend a test that fails without the change (a bug → a regression test). Pure markup/CSS may skip, with the reason in the handoff.
3. Implement. Keep to the item's scope, match the surrounding style, no unrelated reformatting.
4. Checkpoint after each finished chunk. Done → `relay state <id> advance` (→ `verify`).

## 5. Verify — phase `verify`

1. `relay gate <id>` → one line, and on FAIL the error lines; details in `.relay/work/<id>/gate.md`. FAIL → start from the printed errors (open gate.md only if they are not enough), fix, run it again. After {{fixAttempts}} failed fixes, stop: `relay state <id> status blocked --reason "<what fails>"` and tell the user. Reviewers never run on a red gate.
2. **Reviews** (roles, [phases/running-roles.md](phases/running-roles.md)):
   - `reviewer` — when the item has risky signals or the user asks; otherwise by `review.code` = `{{review.code}}` (`always` → run; `risky` → offer it in the summary; `ask` → ask);
   - `security` — risky signals on auth, secrets, rules, dependencies, or the user asks;
   - `data` — migrations, schemas or queries changed.
   Blocker or Major findings → fix, gate again.
3. **qa** writes the scenarios; UI or device checks are done by the user in the running app or on the device (you never start, stop or flash): give them the manual steps and wait for the result.
4. Gate PASS on the current code → `relay state <id> advance` (→ `ship`). The CLI refuses if the code changed after the last gate run.

## 6. Ship — phase `ship`

1. Summary in ≤ 10 lines: branch, files changed, tests added, gate, reviews (or "not run — available"), QA, open questions.
2. **Commit — checkpoint `commit: {{checkpoints.commit}}`:** commit message(s): {{git.commit}}. {{#ask.commit}}Ask before committing.{{/ask.commit}}{{^ask.commit}}Commit without asking.{{/ask.commit}}
{{#vcs.pr}}3. **Before the PR — always ask**, whatever the settings. Offer: open the PR now · look at it in the running app first · a code review first · the user checks the code themselves · leave the branch as it is. Anything that changes code → back to the gate. On "open the PR": push the branch and open a {{#vcs.draft}}draft {{/vcs.draft}}PR into `{{git.base}}` as [vcs.md](vcs.md) says, `relay state <id> set pr=<url>`, update the item as [tracker.md](tracker.md) says, `relay hooks pr <id>`.
{{/vcs.pr}}{{^vcs.pr}}3. Local flow: commit on the current branch; push only if the user asks.
{{/vcs.pr}}4. `relay state <id> advance` (→ `done`), `relay hooks done <id>`. Rewrite the handoff's `Summary` (what shipped, PR) and `Next` ("merge is the user's; nothing else open" or what is left) — the dashboard shows them. `relay cost <id>` (one line for the user), and what's next (merging is theirs). Then suggest `/clear` before the next item: a fresh session is the cheapest start.

## When the limit runs out

Whatever the step, the handoff and the state are enough for another agent: it continues with `relay-continue <id>`.
