# State and handoff

Every Relay skill follows this. It is how work survives a usage limit: any agent continues from where another stopped.

## Two files per work item

- `state.json` — track, phase, status, branch, worktree, lock, gate result. In the main checkout's `.relay/work/<id>/` (`git rev-parse --path-format=absolute --git-common-dir`, its parent), local, never committed. **Only the CLI writes it**: `relay state <id> …`. Never edit it by hand; read it with `relay state <id> get`.
- `handoff.md` — what the next agent needs: summary, context, plan, done, decisions, open questions, next. You write it. It lives in the item's folder, which `relay state <id> get` prints as `files <path>`: {{#git.commitWork}}inside the item's worktree once it has one, and it is **committed with the code** (with reviews and QA), so the branch carries it to another machine and into `{{git.base}}`{{/git.commitWork}}{{^git.commitWork}}the main checkout's `.relay/work/<id>/`, local, never committed{{/git.commitWork}}.

Other files: `gate.md` (written by `relay gate`, next to `state.json`, local), `review-<role>.md` and `qa.md` (in the item's folder). Each starts with a one-line verdict or summary: read that line first, the rest only when needed.

## Commands

| When | Command |
|---|---|
| start an item | `relay state <id> init --title "<title>" --agent <you>` |
| start or resume work | `relay state <id> lock --agent <you>` (refused while another agent's lock is < 30 min old: ask the user, then add `--take`) |
| a phase is finished | `relay state <id> advance --agent <you>` (only to the next phase; leaving `verify` needs a passing gate on the current code) |
| waiting for the user | `relay state <id> status waiting --reason "<question>" --agent <you>` |
| the user answered | `relay state <id> status active --agent <you>` |
| a milestone worth a line | `relay state <id> log "<≤ 120 chars>" --agent <you>` |
| stopping | `relay state <id> unlock --agent <you>` |

Several commands in a row (lock, status, hooks; commit, advance, hooks done) → one shell call, joined with `&&`: each separate call re-reads the whole session.

`<you>` = your tool: `claude`, `codex`, `antigravity`, `gemini`, `cursor`, `copilot`.

## Checkpoint = update handoff.md

At the end of every phase, after each finished chunk, before every question to the user, right after the user decides. Not after every edit.
Overwrite `Summary` and `Next` with `relay handoff <id> --summary "…" --next "…"` (`--done "…"` adds a finished step), no need to read the file first; edit other sections only if they changed. Waiting → `Next` starts with `WAITING:` and run the `status waiting` command.

## Keep it cheap

No code, diffs, stack traces or command output in handoff.md: git and the files have them.

## Hooks

At four moments run `relay hooks <event> <id>`: `start` (item started or resumed), `waiting` (you ask the user), `pr` (PR opened), `done`. It prints `none` or files to follow — the user's own integrations (their tracker, a time log). Read the named section of each and do it; keep what they say private: never copy their names, paths or content into the repo, commits, PRs or handoff.
