---
name: relay-start
description: Start a new project from nothing with Relay — the idea, a brief, product, architecture and stack, a skeleton that builds and tests, then the first feature. Use when the user says "relay-start", "new project", "I have an idea", or the folder has no code yet.
---

Idea: **$ARGUMENTS** (may be empty). (If this shows a literal `$ARGUMENTS`, take it from the user's message.)

**Language:** replies in {{language.replies}}; docs in {{language.content}}. **CLI:** `{{relay.cmd}}`, shortened to `relay`. Roles run as [running-roles.md](../relay-task/phases/running-roles.md) says.

Five steps, each ending in a file. Before each step, check whether its file exists: then show its `Summary:` line, ask whether to keep it, and go on — the skill can be stopped and run again. One step at a time; never write code before step 4.

## 1. Idea → `{{paths.docs}}/brief.md` (wait for a yes)

A conversation, not a form. Rounds of ≤ 5 questions, each with your best guess so the user can just correct it:
- the problem and who has it; how they cope today (alternatives, even "a spreadsheet");
- the smallest version that is already useful (the MVP) and what is explicitly not in it;
- how they'll know it works (a success signal); what would make it fail;
- for a vague idea: offer 2–3 directions with one line of trade-off each and let the user pick. With web search, check 3–5 existing alternatives and say what they miss.

Stop asking when you could explain the product in two sentences. Write the brief, ≤ 60 lines: Summary · Problem · Users · Alternatives · Idea · MVP (in / out) · Success signal · Risks · Open questions. Show it; change it until the user says yes.

## 2. Product → `{{paths.docs}}/product.md`, `{{paths.docs}}/features/index.md`

From the brief, without new questions unless something is missing. **product** writes `product.md` as `relay-product` describes (Summary · Users · Job and value · Principles · Key flows — planned · Not goals · Glossary · Updated) and `features/index.md`: one row per MVP feature, status `idea`, in the order to build them.

## 3. Architecture and stack → `{{paths.docs}}/architecture.md` (wait for a yes)

First ask, in one message: languages and frameworks the user knows or wants, where it will run (web, mobile, device, server), hosting and budget limits, data that must stay private. Then **architect** writes `architecture.md` ≤ 120 lines: Summary · Stack (each choice with one reason and the alternative not taken) · Components · Data · Integrations · Conventions · Hosting (deploying stays the user's call) · Skeleton: the generator command (non-interactive), and the build, lint and test commands. Prefer boring, well-documented tools the user knows over new ones.

## 4. Skeleton (wait for a yes before committing)

1. Run the generator from `architecture.md` in this folder, keeping `{{paths.docs}}/` and `.relay/`. Official generators only; no copying from unknown sources.
2. Add one smoke test that passes, so the gate has something real to run.
3. Write the build, lint and test commands into `checks` in `.relay/config.json`, and 3–7 short rules from the Conventions into `rules` (show them). Then `relay update` and `relay doctor`: every ✗ fixed, the commands run green.
4. Show the tree (top two levels) and the gate result. After the user's yes: commit (`chore: project skeleton`), docs included. A remote repository (`gh repo create …`) only if the user asks: it publishes the code.

## 5. First feature

Point to the first row of `features/index.md` and offer `relay-feature <that feature>`, starting now on a yes. From here on the project works like any other: `relay-feature` for features, `relay-task` for tasks, `relay-help` for what's next.

Finish each step with ≤ 5 lines: what was written, what was decided, the next step.
