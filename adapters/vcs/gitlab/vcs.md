# Code: GitLab merge requests

Project `{{vcs.repo}}`, through `glab` (authenticated; if not, ask the user to run `glab auth login` — never ask for a token).

| Action | Command |
|---|---|
| push the branch | `git -C <worktree> push -u {{git.remote}} <branch>` (never `{{git.base}}`) |
| existing MR | `glab mr list -R {{vcs.repo}} --source-branch <branch>` |
| open an MR | `glab mr create -R {{vcs.repo}} --source-branch <branch> --target-branch {{git.base}} --title "<title>" --description "<body>"{{#vcs.draft}} --draft{{/vcs.draft}} --yes` |
| MR state | `glab mr view <n> -R {{vcs.repo}}` |

MR description: what and why in 2–4 lines, AC checklist, tests added, gate summary line, item link. Never merge: that is the user's call.
