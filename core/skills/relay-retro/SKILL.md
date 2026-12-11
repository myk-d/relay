---
name: relay-retro
description: Look back on a finished epic (or the last stretch of work) with Relay — computed facts per task (time, gate failures, waits, agent switches, tokens), what went wrong and why, and concrete changes to the project's rules and agent cards that the user approves. Use when the user says "relay-retro", "retro", "what went wrong", "review how the feature went".
---

Scope: **$ARGUMENTS** — a feature slug, or `--since YYYY-MM-DD`; empty → the last finished feature. (If this shows a literal `$ARGUMENTS`, take it from the user's message.)

**Language:** replies in {{language.replies}}; the retro file in {{language.content}}. **CLI:** `{{relay.cmd}}`, shortened to `relay`.

## 1. Facts — computed, not recalled

1. `relay report --feature <slug>` (or `--since …`): per task its time, gate failures, waits for the user, agents that worked on it, tokens and cache reads.
2. For the outliers only (the most tokens, any gate failure, any wait, any agent switch): read that task's `handoff.md` sections `Decisions & assumptions` and `Open questions`, and the gate's first failing lines in `.relay/work/<id>/gate.md`. Nothing else.

## 2. Findings (≤ 15 lines)

Group: **what worked** · **what cost the most and why** (a long session, re-reading, a vague story, a missing doc section, a flaky check) · **what made us wait** · **what broke the gate**. Each finding names its evidence (task id, number).

## 3. Changes — proposed, applied only after the user's yes

Each change is small and concrete, aimed at the cause:
- a project rule → `rules` in `.relay/config.json`;
- an agent card → `.relay/roles/<role>.md` (copy the core card, change only what the finding needs; ≤ 40 lines);
- a check or protected path → `checks` / `protected` in the config;
- a doc gap → the section to add to `prd.md`, `design.md` or `architecture.md`.

Show the list (numbered); apply the chosen ones, then `relay update`.

## 4. Record

Write `{{paths.docs}}/features/<slug>/retro.md` (≤ 40 lines: `Summary:` line, the facts table, findings, changes applied). Commit as [docs.md](../relay-task/phases/docs.md) says — ask first.
