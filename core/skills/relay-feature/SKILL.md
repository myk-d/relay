---
name: relay-feature
description: Plan a new feature with Relay's method — requirements (prd.md), solution (design.md, security), then stories and tasks in the docs and the tracker — pausing for the user's yes after each phase, so every task can later be built in its own fresh session with relay-task. Use when the user says "relay-feature", "new feature", "plan a feature", "break this epic down".
---

Feature: **$ARGUMENTS** — an idea in words, or an epic / feature item ID. (If this shows a literal `$ARGUMENTS`, take it from the user's message.)

**Language:** replies in {{language.replies}}; docs and items in {{language.content}}. **CLI:** `{{relay.cmd}}`, shortened to `relay`. Roles run as [running-roles.md](../relay-task/phases/running-roles.md) says. Method: epic = this feature; stories = what the user gets; tasks = what one agent does in one session and one PR.

No code is written here: the output is documents and work items.

## 1. Context

1. **ID given** → read it as [tracker.md](tracker.md) says. **Idea** → create the epic / feature item as [tracker.md](tracker.md) says and use its ID.
2. `relay state <id> get`. Exists → continue from its phase (as `relay-continue` does). Otherwise `relay state <id> init --title "<title>" --track full --agent <you>`, then `relay hooks start <id>` (output starting with `STOP:` → say that line and wait).
3. Read `{{paths.docs}}/product.md` Summary and key flows (missing → offer `relay-product` once), `.relay/map/overview.md` (`relay map status` not `fresh` → offer `relay-map`).

## 2. Phases — each ends with the user's yes

1. **Requirements:** [discover.md](../relay-task/phases/discover.md) → `features/<slug>/prd.md`.
2. **Solution:** [design.md](../relay-task/phases/design.md) → `design.md` (+ `security.md` when risky).
3. **Breakdown:** [plan.md](../relay-task/phases/plan.md), step 2 always — **lead** writes the stories and their tasks, even if there is only one of each.

Between phases, the handoff carries everything: after an approved phase, if this session is long (the context hook warned, or many turns), suggest `/clear` and `relay-continue <id>` for the next phase.

## 3. Finish

≤ 10 lines: the stories with their tasks in order, what needs the user (open questions), docs committed or waiting for the user's yes ([docs.md](../relay-task/phases/docs.md)), `relay cost <id>`. Then: "Start with `/clear`, then `relay-task <first task id>` — one task per session; small, clear tasks can go to `relay-run`."
