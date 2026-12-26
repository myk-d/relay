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
2. `relay start <id> --agent <you>` (a new item: add `--title "<title>"`): one call that takes a planned task or creates the item, locks it, prints the map status and runs the start hook. It says the item is already started → follow `relay-continue` instead. Its output has a line starting with `STOP:` → say that line to the user and wait; nothing else. A planned task → {{#delegated}}straight to **4–5**: the builder reads the task and fills the handoff itself, so don't read the story or the code here (its plan was approved with the feature){{/delegated}}{{^delegated}}steps 3–5 and straight to **4. Build** (its plan was approved with the feature){{/delegated}}.
3. **Project map:** the `map:` line `relay start` printed. `fresh` → read `.relay/map/overview.md` and the cards of the modules the item touches instead of exploring the code. `stale` or `missing` → tell the user in one line and offer `relay-map` (cheap, small model); meanwhile find the code with `grep`.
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

## 4–5. Build and gate — phases `build`, `verify`

{{#delegated}}The plan's open questions are answered first: the builder can't ask, so settle them with the user at the plan checkpoint. Then launch the `relay-builder` subagent with `Item <id>. Slug <2-4 words>.` (it runs on `{{builderModel}}`; a task with risky signals or a plan you judge hard → launch it with model `{{largeModel}}`) It makes the worktree, writes the tests and the code and runs the gate in a fresh context, so this session stays small. Read only its reply (≤ 5 lines), not its files or diff. Its gate PASS counts: don't run the gate again unless the code changed since. It stopped on a `WAITING:` question → ask the user, write the answer under `ANSWER (…, from the user):` in the handoff's `Next`, `relay state <id> status active`, and send the answer to the same builder (continue it by its agent ID, e.g. SendMessage) so it goes on with what it already read; start a new one only when that isn't possible. Gate red after its fixes → the item is `blocked`: tell the user. Fixes later (review findings, the user's changes) → send them to the same builder the same way (`Fix: <what, or the review file>`); a new one only when that isn't possible.
{{/delegated}}{{^delegated}}Follow [phases/build.md](phases/build.md).
{{/delegated}}
## 5. Verify — phase `verify`

1. The gate is green (step 4–5 above). Reviewers never run on a red gate.
2. **Reviews** (roles, [phases/running-roles.md](phases/running-roles.md)):
   - `reviewer` — when the item has risky signals or the user asks; otherwise by `review.code` = `{{review.code}}` (`always` → run; `risky` → offer it in the summary; `ask` → ask);
   - `security` — risky signals on auth, secrets, rules, dependencies, or the user asks;
   - `data` — migrations, schemas or queries changed.
   Blocker or Major findings → fix{{#delegated}} (through `relay-builder`){{/delegated}}, gate again.
3. **qa** hunts for bugs in unusual cases: it writes and runs edge-case tests and lists manual steps; failing cases → fix{{#delegated}} (through `relay-builder`){{/delegated}}, gate again; UI or device checks are done by the user in the running app or on the device (you never start, stop or flash): give them the manual steps and wait for the result.
4. Gate PASS on the current code → ship. `relay ship` moves on from `verify` itself, and runs the gate again if the code changed after the last run.

## 6. Ship — phase `ship`

1. Summary in ≤ 10 lines: branch, files changed, tests added, gate, reviews (or "not run — available"), QA, open questions.
2. **Commit — checkpoint `commit: {{checkpoints.commit}}`:** commit message(s): {{git.commit}}. {{#ask.commit}}{{#vcs.pr}}Ask once, together with step 3: one stop for the commit and the PR ("commit and open the PR · …"), not two.{{/vcs.pr}}{{^vcs.pr}}Ask before committing.{{/vcs.pr}}{{/ask.commit}}{{^ask.commit}}Commit without asking.{{/ask.commit}} Then one call: `relay ship <id> --agent <you> --message "<message>" [--files a,b] --summary "<what shipped>" --next "<what is left>"` (Next is replaced: notes for later items belong in the handoff's `For other tasks`) — it commits (`--files` is required without a worktree, so nothing unrelated goes in), {{#vcs.pr}}rewrites the handoff and says the next step{{/vcs.pr}}{{^vcs.pr}}moves the item to `done`, runs the done hook, rewrites the handoff's Summary and Next and prints the cost line for the user{{/vcs.pr}}. Several commits → make the first ones with git, the last with `relay ship`.
{{#vcs.pr}}3. **Before the PR — always ask**, whatever the settings. Offer: commit and open the PR now · look at it in the running app first · a code review first · the user checks the code themselves · leave the branch as it is. Anything that changes code → back to the gate. On "open the PR": push the branch and open a {{#vcs.draft}}draft {{/vcs.draft}}PR into `{{git.base}}` as [vcs.md](vcs.md) says, update the item as [tracker.md](tracker.md) says, then `relay ship <id> --agent <you> --pr <url>` (records the PR, runs the pr and done hooks, prints the cost line).
{{/vcs.pr}}{{^vcs.pr}}3. Local flow: commit on the current branch; push only if the user asks.
{{/vcs.pr}}4. Tell the user the cost line and what's next (merging is theirs). {{^delegated}}Then suggest `/clear` before the next item: a fresh session is the cheapest start.{{/delegated}}

## When the limit runs out

Whatever the step, the handoff and the state are enough for another agent: it continues with `relay-continue <id>`.
