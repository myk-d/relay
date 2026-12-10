# Relay

**A token-lean agent workflow from idea to PR that any coding agent can pick up where another stopped.**

Relay gives your coding agents — Claude Code, Codex, Antigravity — one shared way of working on a task: plan, build, verify, ship. The deterministic parts (state, phase transitions, the check gate, worktrees) are a small CLI, so agents spend tokens only where judgement is needed. When one agent hits its usage limit, open another in the same folder and say `relay-continue <id>`.

> Status: early (0.1). The quick track works end to end; standard and full tracks with product, design, data and security roles are coming next.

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
| `relay-continue 42` | another agent (or a new session) continues from the handoff without redoing work |

## How it works

- **Tracks.** `quick` (≤ 3 files, nothing risky): plan → build → verify → ship. `standard` and `full` add spec and design phases. `relay track` suggests one from cheap signals — file count, risky paths and words — and you confirm.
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
```

## Configuration

`.relay/config.json` overrides `core/defaults.json`: agents, languages, tracker (`none` | `github`), code flow (`github` PRs | `local` commits), base branch and branch pattern, checks, protected paths, local files copied into worktrees, track thresholds and risky patterns, checkpoints, review policy, model tiers (`small` / `medium` / `large`) per agent.

## License

MIT
