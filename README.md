# Relay

**A token-lean agent workflow from idea to PR that any coding agent can pick up where another stopped.**

Relay gives your coding agents — Claude Code, Codex, Antigravity — one shared way of working on a task: plan, build, verify, ship. The deterministic parts (state, phase transitions, the check gate, worktrees) are a small CLI, so agents spend tokens only where judgement is needed. When one agent hits its usage limit, open another in the same folder and say `relay-continue <id>`.

> Status: early (0.2). Quick, standard and full tracks with nine roles, a project map and per-item cost. Autonomous runs, more trackers and agents, and the dashboard are next.

## Install

Open your agent in your project and say:

> Install Relay by following https://github.com/myk-d/relay/blob/main/INSTALL.md

The agent clones Relay, asks a few questions (agents, tracker, base branch, languages) and generates the skills. By hand:

```bash
git clone https://github.com/myk-d/relay ~/.relay/relay
cd my-project
node ~/.relay/relay/bin/relay.mjs init --agents claude,codex --tracker none --vcs github
```

## Use

In your agent:

| Say | What happens |
|---|---|
| `relay-task 42` or `relay-task add a dark mode toggle` | context → track and plan (waits for your yes) → worktree → tests first → code → gate → review if risky → commit and draft PR (asks first) |
| `relay-task new feature: shared shopping lists` | full track: requirements (product, optional challenger) → design (architect, data, ux, security) → stories (lead) → each story as a quick item |
| `relay-continue 42` | another agent (or a new session) continues from the handoff without redoing work |
| `relay-map` | builds or refreshes the project map that every role reads instead of exploring the code |

## How it works

- **Tracks.** `quick` (≤ 3 files, nothing risky): plan → build → verify → ship. `standard` adds a short spec; `full` adds discover and design. `relay track` suggests one from cheap signals — file count, risky paths and words — and you confirm.
- **Roles.** product, challenger (on request), architect, data, ux, security (on risk), lead, reviewer, qa. In Claude Code each is a subagent on its model tier; elsewhere the agent plays the role inline from the same instructions. Turn any role off in the config.
- **Docs.** One folder per feature: `docs/features/<slug>/requirements.md`, `design.md`, `security.md`, each opening with a one-line summary that agents read first. A big feature becomes self-contained stories that carry only the excerpts they need. Docs reach the base branch only through PRs — with the code, or on separate `ba/` and `arch/` branches.
- **Project map.** `.relay/map/` holds a ≤ 100-line overview and one card per module; `relay map status` tells which modules changed since, so only those are refreshed.
- **Cost.** `relay cost <id>` sums Claude Code tokens for the item from local transcripts.
- **State and handoff.** Each item has `.relay/work/<id>/state.json` (written only by the CLI) and `handoff.md` (written by agents: summary, plan, decisions, next). Both stay local.
- **Gate.** `relay gate <id>` checks protected files and runs build, lint and test from the main checkout's config, so a branch can't change what it is judged by. Leaving `verify` needs a passing gate on the exact current code.
- **Locks.** An agent locks the item while working; another agent asks you before taking over a fresh lock.
- **Review.** A clean-context reviewer (a subagent in Claude Code, a fresh-eyes pass elsewhere) runs when the change is risky or you ask.
- **Checkpoints.** Plan and commit wait for your yes by default; either can be set to `auto` in `.relay/config.json`. Opening a PR always asks, so you can look at the app, ask for a review or read the code first.

## CLI

```
relay init | update | doctor | list
relay state <id> init|get|lock|unlock|advance|track|status|set|log
relay track [<id>] --files a,b --text-file f
relay worktree <id> [--slug words]
relay gate <id>
relay map [status|stamp]
relay cost <id>
```

## Configuration

`.relay/config.json` overrides `core/defaults.json`: agents, languages, tracker (`none` | `github`), code flow (`github` PRs | `local` commits), base branch and branch pattern, checks, protected paths, local files copied into worktrees, track thresholds and risky patterns, checkpoints, review policy, model tiers (`small` / `medium` / `large`) per agent.

## License

MIT
