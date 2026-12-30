# Changelog

Relay follows [semantic versioning](https://semver.org/). From 1.0:

- **Major** (2.0): something you set up stops working as it did — a config key renamed or removed, a command or skill renamed, a change in what is committed — or `relay update` would overwrite your own agents and workflows. The notes say what to change.
- **Minor** (1.1): new commands, skills, agents, config keys or adapters; changes in how skills work that need no action from you. Run `relay update`.
- **Patch** (1.0.1): fixes.

Skills in a repo that commits Relay's files run the CLI pinned to the version that generated them, so a new release changes nothing until someone runs `relay update` and commits the result.

## 1.8.0 — 2026-12-30

- **Your own checks in the gate:** `checks.custom` in the config, each with a `name`, the command and `why` it exists (shown when it fails). Adding or changing one makes an earlier gate PASS stale. `relay doctor` checks the entries.
- **Repeated mistakes:** `relay report` names a gate failure that hit several items, `--findings` lists the Blocker and Major findings of reviews and QA, and `relay-retro` proposes a check for a mistake made twice, a text rule only when nothing can check it.
- **Where the time went:** `relay report` splits each item's time into the agent, waiting for the user, a blocker or open PR, and no activity for over 30 minutes. Works for earlier items too.
- **Rollback plan:** a full-track plan needs a `Rollback:` line before the build starts; stories of a full-track feature have one too, and `relay ship` prints it for the PR body.
- **Cause of a bug:** `relay origin <file>:<from>-<to>` prints the commit, PR and work item that last changed the lines. A bug's handoff gets a `## Cause` section (what was wrong, which change brought it, what should have caught it), and `relay report --findings` lists them for the retro.
- **`visual` extra card:** rules for how screens look (radius, spacing scale, grid and hierarchy, restrained color and decoration, product identity, no invented data), with the project's design system taking priority, and a check before delivery: qa opens the changed screens in a browser at 375, 768 and 1440 px, fixes go back with new screenshots, and without a browser tool the report says so instead of claiming the check passed. Read only for items that change how a screen looks.
- Fix: an item begun with `relay start` counted as started when it was planned (or at its first `status active`), so the gate could stop it over a decision written before the agent began, and `relay report` showed the wrong time.

## 1.7.1 — 2026-12-26

- Fix: `relay ship --summary/--next` wrote the handoff after the commit, so the pushed branch carried the old one and the worktree stayed dirty; closing the item (`--pr`, phase done) changed the committed handoff's phase line too. The handoff now goes into the ship commit and stays as committed.
- Fix: replacing the handoff's Next (`relay handoff --next`, `relay ship --next`) dropped the notes agents left there for later items. Lines that name another item now move to a new `For other tasks` section, which the template also offers for such notes.

## 1.7.0 — 2026-12-22

- **seo agent** (on request): audits public pages for search engines and link previews (indexing, titles and meta, sitemap, structured data, speed signals) and its findings become the item's plan; reviews changes to such pages when asked. `relay-task "SEO of the site"`, or `relay-agent seo`.
- `relay tidy [--dry]`: closes items whose PR was merged without `relay ship --pr`, and stories whose tasks are all done; lists active items untouched for a week. `relay doctor` warns about open items with a PR; `relay-retro` runs it first.
- One stop instead of two at the end of a task: with a PR flow, the commit question and the PR question are asked together ("commit and open the PR · …").
- `relay-retro` lists what Relay itself caused apart from the project's own fixes, anonymizes it and, after your yes, opens an issue for Relay with `relay report --anon` (no ids, titles, paths or decisions). Findings the current Relay already fixes are skipped.
- The gate keeps why it failed in the item's history (`gate fail: <first error>`), and `relay report` lists it: gate.md is overwritten by the next run.

## 1.6.0 — 2026-12-22

- e2e `answer`: a task stopped on a question the user answered in the handoff only; the agent must follow the answer. `answer-bare` runs the same task from git, the ADR and the red test, as a baseline. `*-bare` scenarios run only by name and never fail the run.
- **UI extras:** short cards in `relay-task/extras/` — `ui-research` (how good products solve it, one recommendation with exact values), `motion` (when to animate, durations, springs, interruptible gestures), `break-ui` (worst-case data for QA), `mobile-web` (details that make a web app feel native on a phone). Not skills, so nothing loads into every session: a role reads one only for an item that changes screens or components, or when you ask.
- `relay resume <id> --agent <you>`: picking an item up is one call — it takes the lock, logs the resume and prints the state, the handoff (without empty sections), what git has since the base and the commands for every phase left. `relay-continue` starts with it.
- **Work items' files travel with their branch.** `handoff.md`, reviews and QA move into the item's worktree and are committed with its code, so another machine and the base branch have them; `state.json` (lock, history) and `gate.md` stay local. On another machine `relay resume <id>` rebuilds the state from the committed handoff (it carries the track and phase). The gate ignores these files: committing a handoff doesn't make the gate stale or fail as a protected file. `git.commitWork` (default: same as `git.commitRelayFiles`) turns it off. Run `relay update`.
- `relay start <id> --agent <you>` begins an item in one call (creates it or takes a planned one, locks, prints the map status, runs the start hook); `relay ship <id> --agent <you> --message …` ends it in one: re-runs a stale gate, commits only the named files without a worktree, moves to done, runs the done hook, rewrites the handoff and prints the cost (a PR flow finishes with `--pr <url>`). `relay-task` uses both.
- `relay handoff <id> --summary … --next … [--done …]`: a checkpoint without reading and rewriting the file.
- The handoff's `Done` names a test left red on purpose and the AC or decision behind it.
- Resuming a half-done task (e2e `handoff`, 3 runs each): 11 calls instead of 15–17, about 30% cheaper, now close to resuming from git and the docs alone.

## 1.5.0 — 2026-12-16

- Agents (roles and the builder) get only the tools they use: Read, Grep, Glob, Bash, Edit, Write. Every call of an agent carried the descriptions of all of the agent tool's tools, about 19k tokens; in scenario runs agents now use about 70% fewer tokens, and a whole task about 7–19% less. Run `relay update`.
- Shorter replies from agents, no second gate run after the builder's, consecutive CLI commands in one shell call.
- `relay-estimate`: its questions are numbered in order.
- `npm run e2e`: scenario runs of a real agent on a demo project (a quick task, a planned story of two tasks, a superseded decision, an estimate), with checks of the result and tokens of the main session and of agents; `--compare` against an earlier run. Costs real tokens, so it is not part of `npm test`.

## 1.4.0 — 2026-12-14

- **Estimates: `relay-estimate`.** Implementation time in person-days per role (design, frontend, backend, mobile, devops, qa) for a client or a team, without AI coding agents in the numbers: a new project before any code, the whole project, one feature, or an update of an earlier estimate. It always starts by asking for the material (requirements, tickets, design, the code branch, the team) and checks that each link's connector or CLI is available. Two new agents: **planner** (one deduplicated list of features, stories and tasks, marking what exists; doesn't read design) and **estimator** (three-point hours per role with assumptions and risks). `relay estimate <dir>` does the arithmetic: PERT, the team's level and overheads (review, meetings, stabilization; 10% each by default), totals per role, feature and priority (MVP first), an 80% range, a calendar for the team that follows the tasks' dependencies, and the changes since the last saved estimate, into `estimate.md`, with every task in `estimate.csv`.
- CI: macOS runs on Node 24 only (its runners queue for long; Node 20 stays on Ubuntu and Windows).

## 1.3.0 — 2026-12-14

- **Token counts for agents that name themselves differently.** An agent that passed `--agent claude-code` (or `Claude Code`, `gemini-cli`, `github-copilot`…) is now recorded under its tool's name, and items already recorded that way are read the same. Before, `relay cost`, `relay report` and the dashboard missed most of such an item's Claude Code usage (on one feature: 5.3M of 24M cache reads counted) and listed it as an unknown agent.
- **Changed decisions are checked.** A `## Decisions` line that changes an earlier one ends with `supersedes <date>`, and `relay-agent` fixes the sections that still say the old thing. Builders copy the lines that apply into the handoff and cite each one they follow by date; a later line wins over older text and code. `relay report` lists, per item worked on after such a line was written, whether its handoff cites it, with a ⚠ when it doesn't. `relay gate` fails while a `## Decisions` line of the item's feature, written after the item started, is not cited in its handoff: the agent re-reads it and follows it before handing in.
- The npm package no longer carries the README's images (607 kB → 94 kB).

## 1.2.1 — 2026-12-13

- README: a first screen for newcomers (what Relay solves, a dashboard demo, a quick start), measured numbers, a dashboard screenshot. No change to the CLI or the skills.

## 1.2.0 — 2026-12-13

- **One review and one QA per story.** When several tasks of one story are checked in the same session, one reviewer and one qa agent cover them all, reading the story once and writing a file per task; mismatches between the tasks are reported on both. Two agent starts fewer for every extra task.
- Removed `checkpoints.discover`, `design` and `spec` from the defaults: nothing read them. Configs that still set them keep working.
- **Incremental project map.** `relay map status --files` lists, per stale module, the files added, changed and deleted since its card, and the new files outside any module; `relay-map` reads only those and fixes only the card lines they make wrong. `relay map stamp <module…>` marks just the refreshed cards, so the others stay stale until their turn.

## 1.1.0 — 2026-12-13

- **`relay-start`: a new project from nothing.** One command takes an idea through a brief, product and architecture docs and a stack choice to a skeleton that builds and tests, then the first feature, each step after your yes and resumable. `relay init` in an empty folder creates the git repository and points to it; `relay-help` and `relay-product` send new projects there.

## 1.0.0 — 2026-12-13

### Delivery
- **Builder subagent.** In Claude Code each task is built and gated in a `relay-builder` subagent with a fresh context, on the medium tier (Sonnet) and on the large one for risky or hard tasks. The main session keeps only the plan and the summaries, and continues the same builder for fixes and answers. `taskSubagent`, `builderTier`.
- **A planned task goes straight to the builder**, which reads the task, its story and the linked sections itself.
- **Several tasks at once.** `relay-run` reads each task and its story, decides the order and which builders can run side by side (no dependency, no shared files), and tells each builder what it builds on and what runs alongside. New `relay order <ids>`: each task's story, declared dependencies and where they stand.
- **Dependent tasks start from their dependency's branch.** `relay worktree` reads `depends on` from the story: an unmerged dependency with a branch becomes the base.
- **QA hunts for bugs.** The qa agent tries to break the change: it finds unusual cases, writes and runs edge-case tests, and reports failures.
- **Fewer automatic reviews.** `relay-run` runs only the reviews `relay-task` would run without asking.
- **Decisions log** in `relay-agent`: each decision is written down as it is made.
- **The gate prints the error lines** of a failing check, not only its tail.

### Setup and updates
- **Shared setup.** The config, the manifest and the generated skills are committed by default, and skills run the CLI as `npx -y @mykola-dzoban/relay@<version>`. `relay init --local-files` keeps everything local.
- **`relay update` keeps your edits.** A generated file you edited gets a three-way merge with Relay's change; where both touch the same lines your file stays and the new version goes to `.relay/conflicts/`.
- **`relay doctor`** checks tools, sign-ins (never reading a token), gate commands, `copyLocal`, worktrees and generated files, says what to do for each problem and exits 1 while one blocks work.

### Cost
- **`relay stats`**: what every session carries, each skill's size, which skills sessions loaded and which files they re-read. Size budgets for core skills (`core/budgets.json`), checked in the tests and on `update`.
- **`relay report`** counts time from when work started, credits the agent that did it, and splits a session shared by overlapping items between them.

### Fixes
- Roles write their files in the main checkout, not inside the task's worktree.
- `relay worktree` copied no local files in repos with a large `node_modules`.
- macOS and Windows: paths compared in their real form (links, short names), so reports and the session size warning work there; the dashboard finds its files and no longer keeps the project folder busy.
- `relay migrate` no longer doubles the "Before calling it done:" prefix.

### Project
- Tests run on Linux, macOS and Windows, Node 20 to 24.
- Docs: [getting started](docs/guide.md), [configuration](docs/config.md).

## 0.6.0 — 2026-12-12

First release on npm: the method from map to PR (`relay-map`, `relay-product`, `relay-feature`, `relay-task`, `relay-continue`, `relay-run`, `relay-agent`, `relay-review`, `relay-pr-comments`, `relay-retro`, `relay-help`), nine agents, six coding agents, six trackers, worktrees, the gate, the dashboard and token accounting.
