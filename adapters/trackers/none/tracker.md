# Tracker: stories in the repo

No external tracker. Each work item is a markdown file `{{tracker.dir}}/<id>.md`, committed with the work.

**Read an item:** open `{{tracker.dir}}/<id>.md`. Missing → tell the user and ask for the item text.

**Create an item** from a description: ID = next free number as `S-<n>` (look at the existing files), file:

```
# <id> — <title>
Status: todo | in-progress | in-review | done
Track: quick | standard | full

## Story
(who, what, why — 1-3 lines)

## Acceptance criteria
1. …
```

**Create a task under a story:** the same file format with ID `T-<n>`, its body starting with `Story: <story id>` and the task text; add `- <task id> — <title>` to the story file's `## Tasks`.

**Status updates:** edit the `Status:` line in the item's branch — `in-progress` when the build starts, `in-review` when the PR opens. It reaches `{{git.base}}` with the PR. `done` is set by whoever merges.
