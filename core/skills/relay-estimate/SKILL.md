---
name: relay-estimate
description: Estimate implementation time in person-days by role — a new project before any code, a whole project, one feature, or an update of an earlier estimate. Use when the user says "relay-estimate", "estimate", "how long will it take", "оціни".
---

**Language:** replies in {{language.replies}}; the estimate in {{language.content}}. **CLI:** `{{relay.cmd}}`, shortened to `relay`. Roles run as [running-roles.md](../relay-task/phases/running-roles.md) says.

The estimate is for a client or a team: implementation time in person-days per role (design, frontend, backend, mobile, devops, qa), for a team without AI coding agents. No money, no rates. Files go to `{{paths.docs}}/estimates/<slug>/`: `sources/`, `plan.md`, `estimate.json`, `estimate.md`, `estimate.csv`.

## 1. Gather (always, even when the arguments say a lot)

Ask in one message, numbered, with what you already know filled in so the user only corrects it; wait for the answer:
1. **What:** a new project (no code yet) · this whole project · one feature · an update of an estimate in `{{paths.docs}}/estimates/` (list them).
2. **Description and requirements:** text, files or links (PRD, specs, tickets, stories, epics).
3. **Design:** links or files (optional for a new project).
4. **Code** (existing project): the branch to read; default `{{git.base}}`.
5. **Team** (optional): people per role, for the calendar time; their level (junior · mid · senior, per role if mixed; default mid).
6. **Overheads** (default review 10%, meetings 10%, stabilization after release 10% of the task hours): keep or change.
7. **An update:** what changed since the last estimate.

Missing answers on 2 (or 4 for an existing project) → ask again once, naming what the estimate can't do without them.

## 2. Sources

For every link, name its source by the host (Jira, Linear, GitHub, GitLab, Azure DevOps, Figma, Notion, Confluence, Google Docs…) and check you can read it: a connector or MCP tool for it in this session, or its CLI signed in (`gh`, `glab`, `az`). Can't → tell the user exactly which connector to connect, offer to take the text pasted instead, and never guess the content. Write what you read into `sources/` (one file per source, link and date at the top; text, not summaries of summaries; for design: screens, flows, states and components, one line each). Then `sources/index.md`: one line per file.

Code: read the branch without switching to it (`git ls-tree -r --name-only <branch>`, `git show <branch>:<path>`); `relay map status` fresh → module cards first. Never check out, stash or change the working tree.

## 3. Plan (wait for a yes)

**planner** (prompt: `Estimate <slug>. Dir <path>. Kind <kind>. Branch <branch>.`) writes `plan.md` and the tasks of `estimate.json` without hours. Show its Summary, the features and stories with task counts, what it found already done or duplicated, and its open questions. Scope changes → it updates the plan. A wrong scope is the costliest estimate error: get a yes before going on.

## 4. Estimate

**estimator** (same prompt) fills the hours and the Scope, Assumptions, Not included, Risks and Open questions of `estimate.md`. Then `relay estimate <dir>` (it validates the JSON and writes the totals; an error → the estimator fixes the JSON). Before that run, write the answers into `estimate.json`: `team` (`{ "backend": 1, "devops": 0.5 }`), `level` (`"mid"` or `{ "default": "mid", "backend": "senior" }`) and `overhead` if changed (`{ "review": 0.1, … }`, `{}` for none).

## 5. Show and save

Show the total and range, the MVP line (must, then + should, + could), the per-role line, the calendar time if any, the 3 biggest risks and the open questions that would move the numbers most. An update → also the changes since the last estimate and why. After the user's yes: `relay estimate <dir> --save` (records it for the next update) and commit `{{paths.docs}}/estimates/<slug>/` as [docs.md](../relay-task/phases/docs.md) says, after asking. Offer export: `estimate.md` is plain Markdown; `estimate.csv` has every task for a spreadsheet.

Answers to open questions later → an update (step 1, kind update), not an edit by hand.
