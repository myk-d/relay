---
name: relay-map
description: Build or refresh Relay's project map — a ≤ 100-line overview (stack, commands, structure, conventions, risky places) plus one short card per module — so every role reads the map instead of exploring code. Refreshes only modules changed since the last map. Use when the user says "relay-map", "map the project", or another Relay skill reports the map is missing or stale.
---

**Language:** replies in {{language.replies}}; the map in {{language.content}}.
**CLI:** `{{relay.cmd}}`, shortened to `relay` below. {{#subagents}}This is cheap work: if the session runs on a large model, do the reading in a subagent on the `{{models.claude.small}}` model and keep only its result.{{/subagents}}

The map lives in `.relay/map/` (local, never committed):

```
.relay/map/map.json          {"modules":[{"name":"api","paths":["functions/src/**"]}, …]} — commit and date are set by `relay map stamp`
.relay/map/overview.md       ≤ 100 lines
.relay/map/modules/<name>.md ≤ 40 lines each
```

## Steps

1. `relay map status` → `missing`, `fresh`, or `stale: <modules>; <n> files outside modules`.
2. **missing** → build it:
   - list the tree (`git ls-files` grouped by top folders, no file contents yet); read the manifest files (package.json, *.csproj, platformio.ini, pyproject, go.mod…), the README and AGENTS.md / CLAUDE.md;
   - choose 3–12 modules by responsibility (not one per folder) and write `map.json` with their path globs; every source file should fall into one module;
   - per module read only entry points and public surfaces (exports, routes, components, schemas) and write its card;
   - write `overview.md`.
3. **stale** → `relay map status --files` lists, per stale module, the files added (A), changed (M) and deleted (D) since its card. Read only those files and the card, and fix only the card lines they make wrong (entry points, data, dependencies, notes); a deleted file → drop what the card says about it. Files outside modules → add each to a module's `paths` in `map.json`, or a new module with its own card. Touch `overview.md` only if the stack, commands or structure changed.
4. Stamp: only the cards you refreshed → `relay map stamp <module> [<module>…]`; a new build, new modules or a changed overview → `relay map stamp`. `relay map status` must now print `fresh`.

## overview.md

```
# <project> — map
Summary: <what it is, for whom, in one line>

## Stack
## Commands (install, dev, build, test, lint — exact)
## Structure (top folders → module, one line each)
## Modules (name — responsibility — card link)
## Conventions (naming, state, errors, i18n, styling, tests — one line each)
## Risky places (auth, payments, migrations, generated code, things not to touch)
```

## Module card

```
# <module>
Summary: <responsibility in one line>
Paths: <globs>
Entry points: <file — what it exposes>
Depends on: <modules, external services>
Data: <entities, collections, tables it owns>
Notes: <gotchas, patterns to copy, tests location>
```

Facts only, from files you read; no guesses, no code blocks longer than one line.
