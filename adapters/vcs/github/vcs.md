# Code: GitHub pull requests

Repository `{{vcs.repo}}`, through `gh` (authenticated; if not, ask the user to run `gh auth login` — never ask for a token).

| Action | Command |
|---|---|
| push the branch | `git -C <worktree> push -u {{git.remote}} <branch>` (never `{{git.base}}`) |
| existing PR | `gh pr list -R {{vcs.repo}} --head <branch> --state open --json number,url` |
| open a PR | `gh pr create -R {{vcs.repo}} --base {{git.base}} --head <branch> --title "<title>" --body-file <tmp file>{{#vcs.draft}} --draft{{/vcs.draft}}` |
| PR state | `gh pr view <n> -R {{vcs.repo}} --json state,mergedAt,url` |
| review threads | `gh api graphql -f query='query{repository(owner:"<owner>",name:"<name>"){pullRequest(number:<n>){reviewThreads(first:100){nodes{id isResolved path line comments(first:50){nodes{author{login} body}}}}}}}'` (open = `isResolved: false`); general comments: `gh pr view <n> -R {{vcs.repo}} --comments` |
| reply in a thread | `gh api graphql -f query='mutation{addPullRequestReviewThreadReply(input:{pullRequestReviewThreadId:"<thread id>",body:"<text>"}){comment{id}}}'` |

PR body: what and why in 2–4 lines, AC checklist, tests added, gate summary line, the `Rollback:` line if `relay ship` printed one, item link{{#tracker.repo}} (`Closes #<n>` for GitHub issues){{/tracker.repo}}. Write it to a temp file and pass `--body-file`. Never merge: that is the user's call.
