# Committing feature docs

{{^vcs.pr}}This project works with local commits: commit the feature docs on the current branch together with (or right before) the code, after the user agrees. Never push unless asked.
{{/vcs.pr}}{{#vcs.pr}}Docs go to `{{git.base}}` only through a PR, never directly.

{{#docs.separate}}This project uses **separate doc branches**: requirements on `{{git.docBranches.product}}`, design and security on `{{git.docBranches.architect}}` (`{slug}` = feature slug), each with its own PR into `{{git.base}}`. Create the branch from `{{git.remote}}/{{git.base}}` in a worktree next to the item's (`<worktrees>/<id>-docs`), commit only the docs there, and before pushing and opening the PR ask the user (as [../vcs.md](../vcs.md) says). Build branches start from `{{git.base}}` after the docs PR merges, or from the docs branch if the user says so.
{{/docs.separate}}{{^docs.separate}}This project commits **docs with the code**: the feature docs are committed in the item's own branch (created in the build phase) and reach `{{git.base}}` with its PR. Until the branch exists, keep them as uncommitted files in the main checkout and move them into the worktree right after `relay worktree`. For a feature split into stories, the first story's branch carries the docs.
{{/docs.separate}}{{/vcs.pr}}
