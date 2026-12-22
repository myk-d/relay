# The Relay method

Summary: five phases, each leaving one document that the next phase reads instead of the code or the chat. Features are epics, epics hold stories, stories are split into tasks; agents work one task per session and take their context from the task's story and the documents it points to.

> Commands marked *planned* are being built; the rest work today.

## Principles

1. **A document is the context.** Each phase writes a document; the next phase reads only that, never the code or the conversation that produced it.
2. **Summary first.** Every document opens with `Summary:` (1–3 lines). Agents read the summary, then only the section they need.
3. **A task is self-contained.** An agent takes one task and gets everything from it and its story: acceptance criteria, links to document sections, the modules involved from the project map.
4. **Scripts, not the model, do the mechanics.** State, phase changes, the check gate, worktrees, tracker hooks and token accounting are the `relay` CLI.
5. **Scale to the work.** A small fix doesn't go through feature phases; the track (quick, standard, full) is chosen from cheap signals.
6. **One task, one session.** A long session re-reads its whole context on every step. Relay warns when a session grows past 150k tokens and continues work in a fresh one from the handoff.
7. **Every agent is a short card.** At most 40 lines: what it does, what it reads, what it writes, how long its answer is, which model tier it runs on.

## Work items

| Level | What it is | Where it lives |
|---|---|---|
| Epic | a feature | `docs/features/<feature>/` (`prd.md`, `design.md`) + the tracker |
| Story | one piece of the feature from the user's side, with its own acceptance criteria; a capability may take several stories | `docs/features/<feature>/stories/<id>.md` + the tracker |
| Task / bug | the work an agent does; points to its story and to document sections | the tracker; its working state in `.relay/work/<id>/` |

Story files are context for agents and for the people who build and test the feature; the tracker holds status and owner. One task is one PR.

## Phases

| Phase | Led by | Writes | Reads |
|---|---|---|---|
| 0. Map | — | `.relay/map/` (overview + module cards) | the code, once; then only what changed |
| 1. Product | product | `docs/product.md` (who, why, key flows, non-goals), `docs/architecture.md` | the map, README, ≤ 5 questions to you |
| 2. Requirements | product | `features/<feature>/prd.md` (problem, flows, AC, metrics) | `product.md` summary and flows |
| 3. Solution | architect, ux, data, security | `features/<feature>/design.md`, updates to `architecture.md` | `prd.md`, map cards |
| 4. Breakdown | lead | stories and tasks: `stories/<id>.md` + tracker items | `prd.md`, `design.md` |
| 5. Delivery | the agent in `relay-task`, reviewer, qa | code, tests, PR; `handoff.md` between sessions | one task, its story, the sections they link |

A new feature goes through all phases; a bug or a small change is only phase 5. Phase 1 and the project's architecture are written once and then kept current. `relay-review` compares a feature with its documents and proposes updates.

## Agents

| Agent | Does | Default tier |
|---|---|---|
| product | feature requirements, acceptance criteria, success signal | medium |
| challenger | looks for weak points in an idea or a decision, on request | medium |
| architect | design, contracts, risks, changes to the architecture | large |
| ux | flows, states, screens, UI copy | medium |
| data | data models, queries, migrations | medium |
| security | threats, access, secrets — when the change is risky | large |
| lead | epics → stories → tasks, order, sizes | medium |
| reviewer | clean-context code review against the task, story and rules | medium |
| qa | test scenarios, manual checklist, user-level check | medium |
| seo | public pages for search engines and link previews, on request | medium |

Inside a phase an agent runs as a subagent that gets file paths, not contents, and returns a document or at most 15 lines of findings. You can also talk to one directly with `relay-agent <role>`: it discusses with you and writes or updates its own document, without starting a task.

## Commands

| Command | Phase | Does |
|---|---|---|
| `relay-help` | — | where you are in the method and what to run next |
| `relay-map` | 0 | builds or refreshes the project map |
| `relay-product` | 1 | `product.md`, `architecture.md`, features index |
| `relay-agent <role>` | any | a conversation with one agent; updates its document |
| `relay-feature <name>` | 2–4 | requirements, solution, stories and tasks for one epic, pausing for your yes after each phase |
| `relay-task <id>` | 5 | one task or bug to a PR |
| `relay-continue <id>` | 5 | picks up after `/clear`, a usage limit, or in another agent |
| `relay-run <ids>` | 5 | several small, clear tasks in a row, on its own |
| `relay-review <feature>` | after 5 | checks a feature against its documents |
| `relay-pr-comments <pr>` | after 5 | works through reviewers' comments |
| `relay-estimate` | any time, even before a project | person-days per role for a new project, the whole project, a feature or an update |
| `relay-retro` | after an epic | computed facts per task (`relay report`), what went wrong, changes to rules and agent cards after your yes |

## Where the tokens go, and what Relay does about it

| Cost | Relay |
|---|---|
| a long session re-read on every step | one task per session; a warning past 150k; `handoff.md` instead of history |
| reading code to understand the project | the project map, refreshed only where code changed |
| whole documents read for one fact | `Summary:` first; read only the section needed |
| long agent personas and instructions | agent cards of at most 40 lines, no personas |
| subagents handed file contents | subagents get paths and read only what they need |
| the model doing bookkeeping | state, gate, worktrees, tokens and tracker hooks in the CLI |
| full test and build output | the gate writes to a file; the model sees one line and the failures |
| screenshots in the main session | browser checks only in a subagent that returns ≤ 8 lines |
| one model for everything | a model tier per agent |
| full ceremony for a small change | quick, standard and full tracks chosen from signals |

`relay cost <id>` and the dashboard show tokens per item, so each rule can be checked against real work.

## Extending Relay

A project adds its own pieces under `.relay/` without changing the core; `relay update` merges them and generates files for every agent.

- **Agents:** `.relay/roles/<role>.md`, same card format, optional front matter `description:` and `tier:`; a card with a core agent's name replaces it for this project. In Claude Code it also becomes a subagent.
- **Tracks:** `tracks` in `.relay/config.json` — thresholds and the risky paths and words that select a track.
- **Workflows:** `.relay/workflows/<name>.md` (front matter `description:`) becomes the command `relay-<name>` (a release, flashing a device), with the same tracker, code-host and agent references as the core commands.
- **Packs** (*planned*): a folder of agents and workflows for a niche (web, firmware, mobile), enabled with one line in the config.
- **Integrations** already work this way: private ones in `~/.relay/integrations`, on the events `start`, `pr` and `done`.

`relay update` warns about an agent card longer than 40 lines, so extensions don't eat the savings.
