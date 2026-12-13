---
name: relay-product
description: Write or refresh the project's product base with Relay — docs/product.md (who it's for, the job, principles, key flows), docs/architecture.md and docs/features/index.md — from the project map and at most five questions, so later work reads these instead of the code. Use when the user says "relay-product", "describe the product", "set up product docs", or relay-task needs product.md and it is missing.
---

Arguments: **$ARGUMENTS** (`--refresh` to update existing docs). (If this shows a literal `$ARGUMENTS`, take it from the user's message.)

**Language:** replies in {{language.replies}}; docs in {{language.content}}. **CLI:** `{{relay.cmd}}`, shortened to `relay`. Roles run as [running-roles.md](../relay-task/phases/running-roles.md) says.

The base is small on purpose: `product.md` ≤ 100 lines, `architecture.md` ≤ 120, `features/index.md` ≤ 60. Each file opens with `Summary:` — one line others read first.

## 1. Look, cheaply

1. No code yet (a new project) → this is `relay-start`'s job: follow it instead. `relay map status` → not `fresh` → run `relay-map` first (or tell the user it is needed).
2. Read `.relay/map/overview.md` and the module cards; the README; the routes or screens list; names of the tracker's epics if it has them. No other code.
3. `--refresh` or the docs exist → read them, then only `git log --since=<their Updated date> --stat` to see what changed.

## 2. Ask (one message, ≤ 5 questions)

Only what the code can't tell: who it is for, the main job, what success means, what is explicitly not a goal, and (for a public product) the alternatives. Give your best guess for each, so the user can just correct it.

## 3. Write

- **product** → `{{paths.docs}}/product.md`: Summary · Users (who, context, how often) · Job and value · Principles (3–6) · Key flows (5–10, one line each) · Not goals · Glossary · Updated.
- **architect** → `{{paths.docs}}/architecture.md`: Summary · Components (from the map, one line each) · Data (entities and where they live) · Integrations · Conventions worth keeping · Known debt · Updated. Facts from the map and files, no guesses.
- **product** → `{{paths.docs}}/features/index.md`: one row per existing feature — name, status (shipped / partial / idea), where in code, spec folder if any.
- **qa** (optional, ask) → `{{paths.docs}}/qa/regression.md`: per key flow — steps, expected result, automated or manual, covering test if any.

## 4. Finish

Summary in ≤ 10 lines and the file list. Commit the docs as [docs.md](../relay-task/phases/docs.md) says — ask first.
