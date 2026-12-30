[![HOL Guard](https://hol.org/api/registry/badges/plugin?slug=myk-d%2Frelay&metric=release&format=svg)](https://hol.org/registry/plugins/myk-d%2Frelay?utm_source=hol_marketplace&utm_medium=plugins_badge&utm_campaign=plugins&utm_content=myk-d%2Frelay&ref=plugin-author-fe37e75f)

<p align="center"><img src="docs/img/logo.svg" alt="Relay" width="250"></p>

<p align="center">
<a href="https://github.com/myk-d/relay/actions/workflows/test.yml"><img src="https://github.com/myk-d/relay/actions/workflows/test.yml/badge.svg" alt="tests"></a>
<img src="https://img.shields.io/badge/node-%E2%89%A520-0f766e" alt="Node.js 20+">
<img src="https://img.shields.io/badge/dependencies-0-0f766e" alt="no dependencies">
<a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-f59e0b" alt="MIT license"></a>
</p>

**Build software with coding agents the way a small team would: plan once, then ship one task per session, each ending in a pull request you review.**

Coding agents are fast, but on a real project they re-read the code on every step, forget yesterday's decisions, and leave you with one long chat instead of reviewable work. Relay gives them a method and a small CLI: every phase leaves a short document the next one reads instead of the code, every task runs in its own worktree behind a test gate, and any agent can pick up where another stopped.

<p align="center"><img src="docs/img/dashboard.gif" alt="Relay's dashboard on a demo project: a feature split into tasks moves from ready through build and verify to done, with a question waiting for the user" width="100%"></p>

## Quick start

```bash
npm install -g @mykola-dzoban/relay
cd my-project            # an existing project, or an empty folder
relay init --agents claude
relay doctor
```

Then, in your agent: `relay-start` for a new project, `relay-feature <idea>` for a feature, `relay-task <id or description>` for a task. Or let your agent install it: *"Install Relay by following https://github.com/myk-d/relay/blob/main/INSTALL.md"*. The full walk-through: [Getting started](docs/guide.md).

## In numbers

Measured with `relay stats` and `relay cost` on a real React + Firebase app; your numbers will differ.

| | |
|---|---|
| What Relay adds to every Claude Code session | **≈ 1.3k tokens** (descriptions of 12 skills and 10 agents), of a ≈ 40k-token start that is mostly the agent's own prompt and tools |
| `relay-task` when it runs | ≈ 2.2k tokens of instructions; agents read the task's story and linked sections, not the whole codebase |
| Cache reads per small task, before and after the builder subagent | **2.45M → 1.65M (−33%)** (cache reads: the agent re-reading its context on each step, billed at about a tenth of the price of regular input tokens): the session you talk to keeps plans and summaries, a fresh subagent does the build. UI tasks with a full review and QA cost more: 2.75M each on the last pair measured. |
| Dependencies | 0 |

Every session re-reads its whole context on each step, so a long session is the biggest cost; Relay keeps sessions short (one task each, a fresh builder, a warning at 150k) and moves the mechanical work into the CLI.

## What works today

Version 1.x: the method end to end — a new project from nothing (`relay-start`), estimates in person-days (`relay-estimate`), requirements, solution and breakdown (`relay-feature`), delivery (`relay-task`, `relay-continue`, `relay-run`), talking to agents (`relay-agent`), `relay-help`, the project map, product docs, feature review, PR comments and retros; nine agents, six coding agents, six trackers and a local dashboard. More: [the method](docs/method.md), [every setting](docs/config.md), [what changed](CHANGELOG.md).

## The method in one screen

<p align="center"><img src="docs/img/method.svg" alt="How Relay works: plan once per project (map, product) and once per feature (requirements, solution, breakdown with relay-feature, each after your yes); work items are an epic for the feature, stories for what the user gets, tasks for what one agent does; each task is delivered in its own session and PR: context from the task, story and linked sections, plan (your yes), worktree, tests first, code, gate run by the CLI, pull request (your yes), you merge; every step checkpoints into handoff.md and state.json for relay-continue, the dashboard and relay-retro" width="100%"></p>

| Phase | Writes | Command |
|---|---|---|
| 0. Map | `.relay/map/` | `relay-map` |
| 1. Product | `docs/product.md`, `docs/architecture.md` | `relay-product` |
| 2–4. Requirements, solution, breakdown | `prd.md`, `design.md`, stories and tasks | `relay-feature` |
| 5. Delivery | code, tests, PR | `relay-task`, `relay-continue`, `relay-run` |

## Use

In your agent:

| Say | What happens |
|---|---|
| `relay-start` or `relay-start <idea>` | a new project from nothing: idea → brief → product → architecture and stack → a skeleton that builds and tests → the first feature, each step after your yes |
| `relay-task 42` or `relay-task add a dark mode toggle` | context → track and plan (waits for your yes) → worktree → tests first → code → gate → review if risky → commit and draft PR (asks first) |
| `relay-feature shared shopping lists` | requirements (product, optional challenger) → solution (architect, data, ux, security) → stories and tasks (lead), each phase after your yes; then each task with `relay-task` in its own session |
| `relay-agent architect` | talk to one agent; it reads its inputs and updates its own document after your yes |
| `relay-help` | where the project is in the method and the one command to run next |
| `relay-continue 42` | another agent (or a new session) continues from the handoff without redoing work |
| `relay-run 12 13 14` | small, clear, non-risky items done on their own up to a ready branch; you open the PRs |
| `relay-product` | writes `docs/product.md`, `architecture.md` and a features index from the project map and ≤ 5 questions |
| `relay-review shared-lists` | architect, product, ux, qa (and security) review a shipped feature against its docs; you pick which findings become doc updates or new items |
| `relay-pr-comments 57` | triages reviewers' comments with you, fixes in the item's worktree, gates, replies after your OK |
| `relay-retro shared-lists` | after an epic: time, gate failures, waits and tokens per task from `relay report`, findings, rule or agent-card changes you approve, and (if you agree) an anonymized issue for what Relay itself should do better |
| `relay-map` | builds or refreshes the project map that every role reads instead of exploring the code |
| `relay-estimate` | implementation time in person-days per role, for a client or a team — a new project before any code, the whole project, one feature, or an update; asks for requirements, design, code branch and team first, then a planner and an estimator write `estimate.md` (MVP and after, team calendar by dependencies) and `estimate.csv` |

## Agents

Nine agents, each with one job and one document, plus two for estimates. The phase decides which of them run.

| Agent | Phase | What it does | Writes | Runs | Model tier |
|---|---|---|---|---|---|
| **product** | requirements | Turns an idea or a tracker item into a short brief: the problem, who it is for, testable acceptance criteria (`AC-1`, `AC-2` …) and a success signal. | `prd.md` | always | medium |
| **challenger** | requirements | Asks what the author would not think of: other users, a pre-mortem, scale and cost, abuse, simpler alternatives, legal and money. Reads summaries only, never code. | `## Challenger` in `prd.md` | on request | medium |
| **architect** | solution | Designs the feature: approach, components and contracts, risks and size; proposes changes to `architecture.md`, applied after your yes. | `design.md` | always | large |
| **ux** | solution | Flows, screens, every state (empty, loading, error) and the UI copy, in the project's own UI library and wording. | `## UX` in `design.md` | features with a UI | medium |
| **data** | solution, review | Models, schemas, indexes, queries and migrations: designs them and reviews changes to them. | `## Data` in `design.md` | features that touch data | medium |
| **security** | solution, review | Threat model for risky features (auth, data exposure, injection, secrets, dependencies) and a security review of risky changes. | `security.md` | when risky paths or words show up | large |
| **lead** | breakdown | Splits an approved PRD and design into stories (what the user gets) and tasks (one agent, one session, one PR), ordered by dependency, each linking only the sections it needs. | `stories/<id>.md`, tracker items | always | medium |
| **reviewer** | delivery | Reviews a change it has never seen, in a clean context: AC coverage, bugs, scope, tests, safety. | review findings | standard and full tracks | medium |
| **planner** | estimate | Turns requirements, tickets and code into one list of features, stories and tasks without duplicates, marking what already exists. Doesn't read design. | `plan.md`, tasks in `estimate.json` | `relay-estimate` | medium |
| **estimator** | estimate | Optimistic, likely and pessimistic hours per role for each task, from requirements, design and code; assumptions, exclusions, risks. | hours in `estimate.json`, `estimate.md` | `relay-estimate` | large |
| **qa** | delivery | Tries to break the change: finds the unusual cases (empty data, boundaries, repeated actions, failures, time zones…), writes and runs edge-case tests, reports what fails and gives manual steps for what tests can't reach. | `qa.md`, edge-case tests | standard and full tracks | medium |
| **seo** | audit, review | Public pages for search engines and link previews: indexing, titles and meta, sitemap, structured data, speed signals. Its findings become the item's plan. | `seo.md` / `review-seo.md` | on request | medium |

Each agent is a card of at most 40 lines — inputs, output format, rules, no persona — in `core/skills/relay-task/roles/`. Inside a phase it runs as a subagent (in Claude Code) or in turn (other agents): it gets file paths, not file contents, and replies with one line, so the main session stays small. Model tiers map to real models per coding agent in the config (`models`), and any agent can be switched off or set to run on request (`roles`). Talk to one directly with `relay-agent <name>`, add your own or replace one in `.relay/roles/<name>.md`.

**Builder.** In Claude Code each task's build and gate run in a `relay-builder` subagent with a fresh context: it reads the handoff, writes the tests and the code, runs the gate and replies in a few lines. The session you talk to keeps only the plan, the summaries and the checkpoints, so several tasks in a row don't pile up context. Questions only you can answer come back to you; reviews and the PR stay in your session. It runs on the medium tier (Sonnet in Claude Code) by default and on the large one for risky or hard tasks (`builderTier`). Turn it off with `"taskSubagent": false`.

## How it works

- **Tracks.** `quick` (≤ 3 files, nothing risky): plan → build → verify → ship. `standard` adds a short spec; `full` adds discover and design. `relay track` suggests one from cheap signals — file count, risky paths and words — and you confirm.
- **Roles.** product, challenger (on request), architect, data, ux, security (on risk), lead, reviewer, qa, seo (on request). In Claude Code each is a subagent on its model tier; elsewhere the agent plays the role inline from the same instructions. Turn any role off in the config.
- **Docs.** One folder per feature: `docs/features/<slug>/prd.md`, `design.md`, `security.md` and `stories/<id>.md`, each opening with a `Summary:` line that agents read first. A big feature becomes stories (what the user gets) and tasks (what an agent does in one session and one PR); a task links its story and the document sections it needs instead of copying them. Docs reach the base branch only through PRs — with the code, or on separate `ba/` and `arch/` branches.
- **Project map.** `.relay/map/` holds a ≤ 100-line overview and one card per module; `relay map status` tells which modules changed since, so only those are refreshed.
- **Autonomy.** `relay auto <id>` decides, not the agent: quick or standard track, numbered AC, a gate to run, no risky signals, ≤ 12 files. Never merge, push to base, deploy or open a PR on its own.
- **Agents and trackers.** Claude Code, Codex, Antigravity, Gemini CLI, Cursor, Copilot. Tasks in markdown, GitHub, GitLab, Jira, Linear or Azure Boards; code through GitHub, GitLab, Azure Repos or local commits.
- **Your own agents and commands.** A card in `.relay/roles/<name>.md` adds an agent or replaces a core one for this project; `.relay/workflows/<name>.md` becomes the command `relay-<name>`. `relay update` warns about cards over 40 lines.
- **Your own integrations.** Private instructions in `~/.relay/integrations/`, enabled per project in an uncommitted file; skills only call `relay hooks <event>`, so nothing about them reaches the repo.
- **Updates keep your edits.** Edit a generated skill or card as you like: `relay update` merges Relay's new version into it (three-way, from the version it was made from). Where your edit and Relay's change touch the same lines, your file stays as it is and the new version waits in `.relay/conflicts/` for you to merge; `--force` overwrites. For lasting changes, prefer `.relay/roles/` and `.relay/workflows/` or the config.
- **Session size warning.** For Claude Code, `relay update` adds a hook to `.claude/settings.local.json` (never committed): when a session's context passes 150k tokens, every prompt shows a one-line warning to `/clear` and continue with `relay-continue`. A long session was the biggest token cost we measured. Change or turn off with `"contextWarn"` in `.relay/local.json` (`0` = off).
<p align="center"><img src="docs/img/dashboard.png" alt="The Relay dashboard: columns needs you, ready, define, plan, build, verify, ship and done, each card with its task, summary, agent and gate result" width="100%"></p>

- **Dashboard.** `relay dashboard --open` — a local board of every item in all your Relay projects: what needs you, what is paused and who can continue it, gate results, PRs, tokens per item. It starts by itself in the background when work on an item begins (once; a running one is reused — off with `"dashboard": false` in `.relay/local.json`). From an item you can set its status or answer the agent's question; the answer goes into the handoff and `relay-continue` picks it up.
- **Cost.** `relay cost <id>` sums Claude Code tokens for the item from local transcripts. `relay stats` shows what Relay itself costs in context: what every session carries (skill and agent descriptions), the size of each skill, which skills sessions loaded and which files they read again and again. Core skills have size budgets (`core/budgets.json`); `relay update` warns when a project's own agents or workflows pass them.
- **Shared setup.** The config, the generated skills and your project's own agents and workflows are committed, so the whole team works the same way; skills run the CLI as `npx -y @mykola-dzoban/relay@<version>`. Work-item state and per-machine settings stay local. `relay init --local-files` keeps everything out of git.
- **State and handoff.** Each item has `.relay/work/<id>/state.json` (written only by the CLI) and `handoff.md` (written by agents: summary, plan, decisions, next). Both stay local.
- **Gate.** `relay gate <id>` checks protected files and runs build, lint and test from the main checkout's config, so a branch can't change what it is judged by. Leaving `verify` needs a passing gate on the exact current code.
- **Locks.** An agent locks the item while working; another agent asks you before taking over a fresh lock.
- **Review.** A clean-context reviewer (a subagent in Claude Code, a fresh-eyes pass elsewhere) runs when the change is risky or you ask.
- **Checkpoints.** Plan and commit wait for your yes by default; either can be set to `auto` in `.relay/config.json`. Opening a PR always asks, so you can look at the app, ask for a review or read the code first.

## CLI

```
relay init | update | doctor | list
relay state <id> init|get|lock|unlock|advance|track|status|set|log
relay start <id> --agent <you> [--title …]
relay ship <id> --agent <you> --message … [--files a,b] [--pr <url>]
relay resume <id> --agent <you>
relay handoff <id> [--summary …] [--next …] [--done …]
relay track [<id>] --files a,b --text-file f
relay worktree <id> [--slug words]
relay gate <id>
relay map [status [--files] | stamp [module…]]
relay cost <id>
relay report [--feature slug] [--findings] [--anon]
relay origin <file:from-to>
relay tidy [--dry]
relay estimate <dir> [--save]
relay order <id> [<id>…]
relay stats [--check] [--since date] [--json]
relay dashboard [--open]
relay migrate [--dry-run] [--notes]
relay auto <id>
relay hooks <event> [<id>]
relay integration [list|add|remove]
```

## Configuration

`.relay/config.json` overrides `core/defaults.json`: agents, languages, tracker (`none`, `github`, `gitlab`, `jira`, `linear`, `azure`, `private`), code host (`github`, `gitlab`, `azure` PRs or `local` commits), base branch and branch pattern, the gate's checks, protected paths, local files copied into worktrees, track thresholds and risky patterns, checkpoints, autonomy limits, review policy, roles and model tiers. Every key, its default and an example: [docs/config.md](docs/config.md).

## Contributing and security

Issues and pull requests are welcome — see [CONTRIBUTING.md](CONTRIBUTING.md). Relay runs locally under your control; what that means for your responsibility and how to report a vulnerability is in [SECURITY.md](SECURITY.md).

## License

MIT — see [LICENSE](LICENSE).
