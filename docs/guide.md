# Getting started

From an empty setup to your first merged task. About 20 minutes, most of it your agent's work. For what Relay is and why, read [method.md](method.md); for every setting, [config.md](config.md).

## 1. What you need

- Node.js 20 or newer and git.
- A coding agent: Claude Code, Codex, Antigravity, Gemini CLI, Cursor or Copilot. Several at once is fine.
- For pull requests: the CLI of your code host, signed in (`gh auth login`, `glab auth login` or `az login`). Without one, Relay works with local commits.
- A project with a build or test command. Relay's gate runs it before anything is called done.

## 2. Install

In your agent, inside the project:

> Install Relay by following https://github.com/myk-d/relay/blob/main/INSTALL.md

It asks only what it can't detect (which agents, the tracker, the base branch, the languages for replies and documents), writes `.relay/config.json` and generates the skills. By hand it is:

```bash
npm install -g @mykola-dzoban/relay
cd my-project
relay init --agents claude,codex --tracker github --repo me/app
```

Then check that everything a session needs is there:

```bash
relay doctor
```

Every line is ✓, ⚠ or ✗, and every ⚠ and ✗ says what to do. Fix the ✗ lines first; `doctor` exits 1 while any is left. Commit `.relay/config.json` and the generated skills so your team gets the same setup (`relay init --local-files` keeps all of it out of git instead).

## Starting from nothing

No code yet, maybe not even a clear idea? Install Relay in an empty folder (`relay init` creates the git repository), then:

```
relay-start a habit tracker for people who forget to drink water
```

Five steps, each ending in a file, with your yes where it matters:

1. **Idea → `docs/brief.md`.** A conversation in short rounds: the problem and who has it, what they use today, the smallest useful version, what's out of it, how you'll know it works. A vague idea gets 2–3 directions to pick from.
2. **Product → `docs/product.md`** and a features index with the MVP features in the order to build them.
3. **Architecture and stack → `docs/architecture.md`.** It asks what you know and where it will run, then picks a stack with a reason for each choice.
4. **Skeleton.** The stack's own generator, one passing smoke test, `checks` and `rules` written into the config, `relay doctor` green, a commit after your yes.
5. **First feature** with `relay-feature`.

Stop at any point and run `relay-start` again: it continues from the first missing file. Then go on from step 5 below.

## 3. Teach it the project (once)

```
relay-map
```

The agent writes `.relay/map/`: a short overview and one card per module. Every later role reads the map instead of exploring the code, which is where most tokens go otherwise. `relay map status` tells which modules changed since, so a refresh redoes only those.

If the project has no product or architecture notes yet:

```
relay-product
```

writes `docs/product.md` and `docs/architecture.md` from the map and at most five questions.

## 4. A small change: one task

```
relay-task add a dark mode toggle
```

or with a tracker item: `relay-task 42`. What happens:

1. **Context and track.** The agent reads the item, then `relay track` suggests a track from cheap signals (files, risky paths and words): `quick`, `standard` or `full`. You confirm.
2. **Plan.** A short plan with numbered acceptance criteria. It waits for your yes (`checkpoints.plan`).
3. **Build.** `relay worktree` creates a branch and a worktree, and copies the local files git doesn't carry (`copyLocal`, such as `.env`). Tests first, then the code. In Claude Code this runs in a `relay-builder` subagent with a fresh context.
4. **Gate.** `relay gate` runs build, lint and test from the main checkout's config and checks protected files. Red → the builder fixes it, up to `fixAttempts` times.
5. **Review and QA** when the change is risky or your config asks for them: a reviewer that has never seen the change, and a QA agent that tries to break it with edge-case tests.
6. **Commit and PR.** The commit waits for your yes (`checkpoints.commit`); opening a PR always asks first. You merge.

Every step is written to `.relay/work/<id>/handoff.md` and `state.json`. If a session ends, any agent continues with:

```
relay-continue 42
```

## 5. A feature: plan once, deliver in tasks

```
relay-feature shared shopping lists
```

Three phases, each after your yes:

1. **Requirements:** the product agent writes `docs/features/<slug>/prd.md` with acceptance criteria. Add the challenger with `relay-agent challenger` if you want hard questions asked.
2. **Solution:** the architect writes `design.md`; ux, data and security add their sections when the feature needs them.
3. **Breakdown:** the lead writes stories (what the user gets) and tasks (one agent, one session, one PR). Each task names the task it depends on.

Then deliver task by task, each in a fresh session:

```
relay-task 101
```

A task whose dependency isn't merged yet starts from that task's branch, so its code is there from the first build.

For screens and components the roles have five extra cards, read only for such items or when you ask ("use break-ui on 101"): `ui-research` before designing a new screen or pattern, `motion` for animation and gestures, `break-ui` for QA with worst-case data, `mobile-web` for web apps used on phones, `visual` for how screens look (radius, spacing, hierarchy, color) with a browser check at 375, 768 and 1440 px that qa runs when the session has a browser tool.

## 6. Several tasks unattended

```
relay-run 101 102 103
```

For small, clear, non-risky tasks. The session reads each task and its story, decides the order and what can run side by side, and runs `relay auto` on each: only tasks that pass (quick or standard track, numbered criteria, a gate command, nothing risky, few files) go on alone. Each ends as a committed branch; the report lists what needs you and the PRs to open. It never merges, pushes to the base branch, deploys or opens a PR.

## 7. Talk to one agent

```
relay-agent architect
```

Ask it anything about its document; it updates the document after your yes and records each decision. `relay-help` tells where the project stands and the one command to run next.

## Estimating

```
relay-estimate
```

For a client or a team: how long the implementation takes, in person-days per role (design, frontend, backend, mobile, devops, qa), for a team without AI coding agents. Works before there is any code: `relay init` in an empty folder, then `relay-estimate`.

It always starts by asking what to estimate (a new project, this project, one feature, an update of an earlier estimate) and for the material: requirements and documents, links to tickets and stories, design, the branch whose code to read, and the team if you want calendar time. For every link it checks that the matching connector or CLI is available and says which to connect if not; nothing is guessed. Then:

1. **planner** reads everything except the design and writes one list of features, stories and tasks: duplicates across sources merged, existing stories reused, what the code already has marked. You confirm the scope.
2. **estimator** reads everything, design included, and gives each task optimistic, likely and pessimistic hours per role, with assumptions, exclusions and risks.
3. `relay estimate <dir>` does the arithmetic: PERT per task; the team's level (junior ×1.5, mid, senior ×0.8, per role if mixed) and the overheads (code review, meetings, stabilization after release, 10% each by default) on top; totals per role, feature and priority (MVP = `must`, then `should`, then `could`); an 80% range; the calendar for your team, following the tasks' dependencies with the MVP scheduled first; and what changed since the last saved estimate.

The result is `docs/estimates/<slug>/estimate.md`, plain Markdown to send or export, and `estimate.csv` with every task for a spreadsheet. Run `relay-estimate` again and choose *update* when requirements change or work is done: finished tasks drop out and the changes are explained.

## 8. Watch it

```bash
relay dashboard --open
```

A local board of every item in all your Relay projects: what needs you, what is paused and who can continue it, gate results, PRs and tokens. It starts by itself when work on an item begins.

- `relay cost <id>`: Claude Code tokens for one item.
- `relay origin <file>:<from>-<to>`: the commit, PR and work item that last changed these lines. For a bug, the agent uses it to write the handoff's `Cause`: what was wrong, which change brought it, what should have caught it.
- `relay report --feature <slug>`: per task its time (agent, waiting for you, blocker or open PR, no activity for over 30 minutes), gate failures and the ones that repeat, waits and tokens; `--findings` adds the Blocker and Major findings of reviews and QA and the causes of bugs; `relay-retro <slug>` turns it into rule and agent changes you approve.
- `relay stats`: what Relay itself costs in context.

## 9. Make it yours

- **Rules** in `.relay/config.json` (`rules`) reach every skill and the builder: "never deploy", "domain logic stays pure", "every new collection goes into backups".
- **Your own agent** or a replacement for a core one: a card in `.relay/roles/<name>.md`. **Your own command:** `.relay/workflows/<name>.md` becomes `relay-<name>`.
- **Edit a generated skill** directly if you must: `relay update` merges Relay's later changes into your edit, and puts the new version in `.relay/conflicts/` when both touch the same lines.
- **Private integrations** (a personal tracker, a time log) live in `~/.relay/integrations/` and never reach the repo.

## 10. Updating Relay

```bash
npm install -g @mykola-dzoban/relay
relay update
relay doctor
```

`update` regenerates the skills from your config and keeps your edits. In a repo that commits Relay's files, commit the result so the team gets the same version.
