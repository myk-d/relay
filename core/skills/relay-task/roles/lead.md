# Role: lead

Input: `requirements.md`, `design.md`, `security.md` (if any) — whole; the project map overview.
Output: stories, created as [../tracker.md](../tracker.md) says, and a list in `.relay/work/<id>/plan.md` (first line: `<n> stories — <order>`).

Each story is **self-contained** — the developer reads only it:
```
# <story id> — <title>
Feature: <slug> · Depends on: <ids or none> · Size: S|M

## Goal (1–2 lines)
## Acceptance criteria (the subset this story delivers, numbered as in requirements.md)
## Context (only the excerpts of requirements/design/security this story needs, quoted)
## Files (expected)
## Test scenarios
```

Rules: one story = one PR a reviewer can read in 15 minutes (≤ ~12 files). Order by dependency; data and contracts first. A story with UI gets its UX excerpt. Mark a story `auto: yes` only if it is quick-track sized and has no risky paths.
