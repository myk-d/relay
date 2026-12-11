---
name: relay-review
description: Review a feature that already exists — or the whole product — against its docs and the code with Relay's roles (architect, product, ux, qa, security, optionally challenger), and turn the findings, after the user picks them, into doc updates and new work items. Use when the user says "relay-review <feature>", "review the feature", "what drifted", "review everything".
---

Review: **$ARGUMENTS** — a feature slug, a work item, `--all`, optionally `--only architect,ux`. (If this shows a literal `$ARGUMENTS`, take it from the user's message.)

**Language:** replies in {{language.replies}}; docs and items in {{language.content}}. **CLI:** `{{relay.cmd}}`, shortened to `relay`. Roles run as [running-roles.md](../relay-task/phases/running-roles.md) says — findings only, no edits.

## 1. Scope

- `<slug>` → `{{paths.docs}}/features/<slug>/`; no docs for it → review from the code and offer to write `requirements.md` afterwards.
- `--all` → `{{paths.docs}}/features/index.md` (missing → suggest `relay-product`). Rank features by drift: commits touching their code since their docs' `Updated:` (`git log --since=<date> --oneline -- <paths>`). Review the top 3; list the rest.
- Gather once and pass paths, not contents: the docs, the module cards from `.relay/map/`, files changed since the docs' date.

## 2. Roles (default: architect, product, ux if there is a UI, qa; security when the feature touches auth, personal data, payments or external input; challenger only if asked)

Each writes ≤ 15 lines under its own heading in `.relay/reviews/<YYYY-MM-DD>-<slug>.md` (local, not committed):

- **architect** — docs vs code: done differently, missing, undocumented; debt that blocks the next work.
- **product** — are the requirements and AC still true; AC met nowhere; conflicts with other features.
- **ux** — friction in the flow, missing states, inconsistencies with the rest of the product.
- **qa** — AC without scenarios, scenarios without tests, regression gaps, open bugs.
- **security** — as its review section in [roles/security.md](../relay-task/roles/security.md), on the feature's code.

Each finding: severity (high / medium / low) · evidence (`file:line`, route, item) · proposal (doc change, new item, bug, drop).

## 3. Report and decide

≤ 30 lines to the user: top findings grouped as **doc updates**, **new items**, **bugs**, **drop**. Ask which to apply (all / numbers / none).

## 4. Apply only what was chosen

- Docs: edit the sections, set `Updated`, keep each file's `Summary` true. Commit as [docs.md](../relay-task/phases/docs.md) says — ask first.
- Items and bugs: create them as [tracker.md](tracker.md) says, each with numbered AC and a link to the feature docs. They are then ordinary work for `relay-task` (small, clear ones also for `relay-run`).
