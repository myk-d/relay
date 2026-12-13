---
name: relay-help
description: Show where this project is in Relay's method and what to run next — map, product docs, features, open work items, items waiting for the user. Use when the user says "relay-help", "what next", "where are we", "how do I use relay".
---

**Language:** replies in {{language.replies}}. **CLI:** `{{relay.cmd}}`, shortened to `relay`. Read nothing beyond what these commands print and the first lines of the files named.

1. Run: `relay map status`, `relay list`, and check whether `{{paths.docs}}/product.md` and `{{paths.docs}}/features/index.md` exist (first line only).
2. Answer in ≤ 10 lines:
   - **Method state:** map (fresh / stale / missing) · product docs (yes / no) · features with docs.
   - **Needs you:** items `waiting` or `blocked`, with their question.
   - **In progress:** active items and their phase; paused ones and `relay-continue <id>`.
   - **Next:** the one command to run now, chosen in this order: no code and no `{{paths.docs}}/brief.md` or `product.md` → `relay-start`; missing map → `relay-map`; no product docs → `relay-product`; something waiting → answer it; work in progress → `relay-continue <id>`; else `relay-feature <idea>` for something new or `relay-task <id>` for a task or bug.
3. Asked how Relay works → the method in 5 lines: phases (map → product → requirements → solution → breakdown → delivery), epic → story → task, one task per session, and the commands for each phase.
