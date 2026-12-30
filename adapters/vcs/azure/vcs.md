# Code: Azure Repos pull requests

Organization `{{vcs.org}}`, project `{{vcs.project}}`, repository `{{vcs.repo}}`, through `az repos` (`az login` done; if not, ask the user — never ask for a PAT).

| Action | Command |
|---|---|
| push the branch | `git -C <worktree> push -u {{git.remote}} <branch>` (never `{{git.base}}`) |
| existing PR | `az repos pr list --org {{vcs.org}} --project "{{vcs.project}}" --repository {{vcs.repo}} --source-branch <branch> --status active` |
| open a PR | `az repos pr create --org {{vcs.org}} --project "{{vcs.project}}" --repository {{vcs.repo}} --source-branch <branch> --target-branch {{git.base}} --title "<title>" --description "<body>"{{#vcs.draft}} --draft true{{/vcs.draft}}` (add `--work-items <n>` for an Azure Boards item) |
| PR state | `az repos pr show --id <n> --org {{vcs.org}} --query "{status:status,url:url}"` |
| review threads | `az devops invoke --org {{vcs.org}} --area git --resource pullRequestThreads --route-parameters project="{{vcs.project}}" repositoryId={{vcs.repo}} pullRequestId=<n> --api-version 7.1` (open = `status: active`; skip system threads) |
| reply in a thread | same `invoke` with `--resource pullRequestThreadComments --route-parameters … threadId=<id> --http-method POST --in-file <json {"content":"<text>","parentCommentId":1}>` |

Description: what and why in 2–4 lines, AC checklist, tests added, gate summary line, the `Rollback:` line if `relay ship` printed one, item link. Never merge or complete the PR: that is the user's call.
