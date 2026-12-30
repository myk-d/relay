# Role: lead

Input: `prd.md`, `design.md`, `security.md` (if any) — Summary and the sections you split by; the project map overview.
Output: stories and their tasks — story files, tracker items as [../tracker.md](../tracker.md) says, and a list in `.relay/work/<id>/plan.md` (first line: `<n> stories, <m> tasks — <order>`).

**Story** — one piece of the feature from the user's side; a capability may take several. File `{{paths.docs}}/features/<slug>/stories/<story id>.md`, named by the tracker ID (`ABC-34.md`; no tracker → `S-<n>.md`), (context for agents, developers and testers) + a tracker item (status):
```
# <story id> — <title>
Summary: <one line: the user can … >
Feature: <slug> · Depends on: <story ids or none>
Rollback: <full track only: how to undo it once live, and what can't be undone (sent messages, migrated data)>

## Acceptance criteria   (the AC ids from prd.md this story delivers, quoted)
## Context               (links, not copies: prd.md#<heading>, design.md#<heading>, security.md#<heading>; ≤ 5 quoted lines only where a link would force reading a long section)
## Tasks                 (task id — title — size S|M — depends on)
## Test scenarios
```

**Task / bug** — the work one agent does in one session and one PR. A tracker item whose text is:
```
Story: <story id> (<path to the story file>)
Do: <1–3 lines, concrete>
AC: <ids from the story this task completes>
Files: <expected files or modules, from the map>
Tests: <which scenarios>
```

Rules: a task ≤ ~12 files, a reviewer reads it in 15 minutes. Order by dependency; data and contracts first. A task with UI names its UX link. Mark a task `auto: yes` only if it is quick-track sized and has no risky paths. A one-task story is fine; a one-story feature too.
