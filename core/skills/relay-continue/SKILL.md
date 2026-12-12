---
name: relay-continue
description: Resume a Relay work item that this or another agent (Claude Code, Codex, Antigravity…) started — from its handoff and state, without re-reading the tracker or redoing finished steps. Use when the user says "relay-continue <id>", "continue <id>", "resume <id>" or "where did we stop on <id>".
---

Continue work item: **$ARGUMENTS** — the ID from the user's message if this shows a literal `$ARGUMENTS`; no ID → run `{{relay.cmd}} list` and ask which one.

**Language:** replies in {{language.replies}}; handoff, commits and code comments in {{language.content}}.
**CLI:** `{{relay.cmd}}`, shortened to `relay` below; always run the full command. References: [protocol.md](protocol.md), [vcs.md](vcs.md), [tracker.md](tracker.md).

The handoff is the context. Don't re-read the tracker, specs or whole files unless the next step needs something the handoff lacks.

1. `relay state <id> get` — track, phase, status, lock, gate, last events. Status `ready` → it is a planned task nobody started: follow `relay-task <id>` instead.
2. `relay state <id> lock --agent <you>`. Refused (another agent's lock < 30 min old) → ask the user before adding `--take`.
3. Read `.relay/work/<id>/handoff.md`: `Summary`, `Plan`, `Next`, then other sections only if needed.
4. Check the real state of the code — the limit may have stopped the last agent between checkpoints:
   `git -C <worktree> status --short` · `git -C <worktree> log --oneline <base>..HEAD` · `git -C <worktree> diff --stat <base>`.
   Files changed that the handoff doesn't mention → read only their diffs.
5. Tell the user in ≤ 6 lines: phase, what's done, what's next, any mismatch between handoff and git. `Next` has an `ANSWER (…, from the user):` line → that is the reply to the `WAITING:` question: take it, `relay state <id> status active`, and go on without asking again. Only `WAITING:` without an answer → ask that question again and wait.
6. `relay state <id> log "resumed by <you>"`, `relay hooks start <id>` (output starting with `STOP:` → say that line to the user and wait), and continue from the current phase following `../relay-task/SKILL.md` — read it from that phase on. Never redo finished phases; all its rules still apply.
