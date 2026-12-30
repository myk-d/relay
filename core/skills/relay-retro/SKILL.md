---
name: relay-retro
description: Look back on a finished epic (or the last stretch of work) with Relay — computed facts per task (time, gate failures, waits, agent switches, tokens), what went wrong and why, changes to the project's rules and agent cards that the user approves, and an anonymized report to Relay itself. Use when the user says "relay-retro", "retro", "what went wrong", "review how the feature went".
---

Scope: **$ARGUMENTS** — a feature slug, or `--since YYYY-MM-DD`; empty → the last finished feature. (If this shows a literal `$ARGUMENTS`, take it from the user's message.)

**Language:** replies in {{language.replies}}; the retro file in {{language.content}}. **CLI:** `{{relay.cmd}}`, shortened to `relay`.

## 1. Facts — computed, not recalled

1. `relay tidy` first (closes items whose PR was merged outside Relay), then `relay report --feature <slug> --findings` (or `--since …`): per task its time and where it went, gate failures (`repeat`: one in several tasks), findings the gate missed, causes of bugs, waits, agents that worked on it, tokens and cache reads.
2. For the outliers only (the most tokens, any gate failure, any wait, any agent switch): read that task's `handoff.md` sections `Decisions & assumptions` and `Open questions`, and the report's `gate ✗` lines (why the gate failed). Nothing else.

## 2. Findings (≤ 15 lines)

Group: **what worked** · **what cost the most and why** (a long session, re-reading, a vague story, a missing doc section, a flaky check) · **what made us wait** · **what broke the gate**. Each names its evidence (task id, number).

## 3. Changes — proposed, applied only after the user's yes

Each change is small, concrete, aimed at the cause. **A mistake made twice gets a check, not a sentence:** the same kind of finding in two tasks → a lint rule, a test, or a command in the config's `checks.custom` (`{ "name", "run", "why" }`; first run it: passes now, fails on the mistake); a text rule only when nothing can check it. A repeated gate failure is caught already: fix what leads to it.
- a project rule → `rules` in `.relay/config.json`;
- an agent card → `.relay/roles/<role>.md` (copy the core card, change only what the finding needs; ≤ 40 lines);
- a check or protected path → `checks` / `protected` in the config;
- a doc gap → the section to add to `prd.md`, `design.md` or `architecture.md`.

Show the list (numbered); apply the chosen ones, then `relay update`.

## 4. For Relay itself — only with the user's yes

Some causes are Relay's, not the project's: a card that sent the agent the wrong way, a missing step, a CLI message that misled, a check Relay should have made. List those apart (≤ 5), each with its evidence and the change you'd suggest to Relay. Skip what the Relay you have now already fixes (its CHANGELOG after the item's date).

Anonymize: no project, product, people, ids, titles, paths, code or decision text, only what Relay did (`step 3 of build`, `the reviewer card`, `relay gate`). Show the user the exact issue text: a title, the findings, the output of `relay report --anon` (same scope). Open it only after their yes, at the `Report to:` address that command prints (`gh issue create -R <owner/repo> --title … --body-file …`, or give them the text and the link). Never anything the user didn't see.

## 5. Record

Write `{{paths.docs}}/features/<slug>/retro.md` (≤ 40 lines: `Summary:` line, the facts table, findings, changes applied). Commit as [docs.md](../relay-task/phases/docs.md) says — ask first.
