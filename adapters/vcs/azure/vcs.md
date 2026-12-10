# Code: Azure Repos pull requests

Organization `{{vcs.org}}`, project `{{vcs.project}}`, repository `{{vcs.repo}}`, through `az repos` (`az login` done; if not, ask the user — never ask for a PAT).

| Action | Command |
|---|---|
| push the branch | `git -C <worktree> push -u {{git.remote}} <branch>` (never `{{git.base}}`) |
| existing PR | `az repos pr list --org {{vcs.org}} --project "{{vcs.project}}" --repository {{vcs.repo}} --source-branch <branch> --status active` |
| open a PR | `az repos pr create --org {{vcs.org}} --project "{{vcs.project}}" --repository {{vcs.repo}} --source-branch <branch> --target-branch {{git.base}} --title "<title>" --description "<body>"{{#vcs.draft}} --draft true{{/vcs.draft}}` (add `--work-items <n>` for an Azure Boards item) |
| PR state | `az repos pr show --id <n> --org {{vcs.org}} --query "{status:status,url:url}"` |

Description: what and why in 2–4 lines, AC checklist, tests added, gate summary line, item link. Never merge or complete the PR: that is the user's call.
