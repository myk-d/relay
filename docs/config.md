# Configuration

Relay reads `.relay/config.json` in your project and fills in everything it leaves out from [core/defaults.json](../core/defaults.json). Write only what differs. After a change, run `relay update` to regenerate the skills, then `relay doctor`.

Per-machine settings go in `.relay/local.json`, which is never committed ([below](#relaylocaljson)).

## A typical config

```json
{
	"agents": ["claude", "antigravity"],
	"language": { "replies": "Ukrainian", "content": "English" },
	"tracker": { "type": "github", "repo": "me/app" },
	"vcs": { "type": "github", "repo": "me/app" },
	"git": { "base": "main", "branch": "ab/{id}-{slug}" },
	"checks": { "build": "npm run build", "test": "npm test" },
	"copyLocal": [".env"],
	"worktreeSetup": ["`npm ci` in the worktree root"],
	"rules": ["Never deploy: deploying is the user's call."],
	"review": { "code": "always" }
}
```

## Agents and languages

| Key | Default | Meaning |
|---|---|---|
| `agents` | `["claude", "codex"]` | Coding agents to generate skills for: `claude`, `codex`, `antigravity`, `gemini`, `cursor`, `copilot`. Claude Code gets subagents for the roles and the builder; the others play each role in turn from the same instructions. |
| `language.replies` | `English` | Language the agents speak to you in. |
| `language.content` | `English` | Language of everything written: documents, handoffs, commit messages, PR text. |

## Tracker

Where work items live. `relay init --tracker …` writes this block.

| `tracker.type` | Other keys | Through |
|---|---|---|
| `none` (default) | `dir` (default `docs/stories`) | markdown files `<dir>/<id>.md`, committed with the work |
| `github` | `repo` (`owner/name`) | the `gh` CLI |
| `gitlab` | `repo` | the `glab` CLI |
| `jira` | `site` (`x.atlassian.net`), `project` (key), `states` | a Jira connector, else the `jira` CLI |
| `linear` | `team` (key), `states` | a Linear connector |
| `azure` | `org` (`https://dev.azure.com/<org>`), `project`, `states` | the `az` CLI |
| `private` | — | your own instructions in `~/.relay/integrations/`, never in the repo ([Integrations](#integrations)) |

`label` is how skills name the tracker in their text. `states` maps Relay's moments to your workflow's states: `{ "active": "In Progress", "review": "In Review" }`. Agents never ask for tokens: the CLIs and connectors are signed in by you.

## Code host

| Key | Default | Meaning |
|---|---|---|
| `vcs.type` | `github` | `github`, `gitlab`, `azure` (pull requests through their CLI) or `local` (commits only, no PRs, no worktrees). |
| `vcs.repo` | from `origin` | `owner/name`; for Azure also `vcs.org` and `vcs.project`. |
| `vcs.draft` | `true` | Open pull requests as drafts. |

## Git

| Key | Default | Meaning |
|---|---|---|
| `git.remote` | `origin` | Remote to fetch the base from and push branches to. |
| `git.base` | `main` | Branch every item starts from and PRs target. |
| `git.branch` | `feature/{id}-{slug}` | Branch name pattern. `{id}` is the item ID in lower case, `{slug}` 2–4 words from its title. |
| `git.commit` | `` `type: summary` (feat, fix, …), one line `` | Commit message rule, as text the agents follow. Put "no AI attribution" here if you want none. |
| `git.worktrees` | `true` (`false` for `local`) | Each item gets its own worktree, so several can be worked on at once and the main checkout stays clean. |
| `git.commitRelayFiles` | `true` | Commit the config, the manifest and the generated skills so the team shares one setup. `false` keeps them out of git (`relay init --local-files`). Work-item state is never committed. |
| `git.commitWork` | same as `commitRelayFiles` | Commit each item's handoff, reviews and QA with its code (they move into its worktree). `false` keeps them in the main checkout, local. |
| `git.docFlow` | `with-code` | `with-code`: feature docs are committed with the first task's code. `separate`: requirements and design go through their own branches and PRs first. |
| `git.docBranches` | `ba/{slug}`, `arch/{slug}` | Branch patterns for `separate`: `product` for requirements, `architect` for design. |

## Paths

| Key | Default | Meaning |
|---|---|---|
| `paths.worktrees` | `../{repo}-worktrees` | Where worktrees go, relative to the project. `{repo}` is the folder's name. |
| `paths.docs` | `docs` | Root of the docs: `docs/product.md`, `docs/features/<slug>/…`. |

## The gate

| Key | Default | Meaning |
|---|---|---|
| `checks.build` | detected | Build command. `relay init` detects common ones from `package.json` and other project files. |
| `checks.lint` | detected | Lint command. |
| `checks.test` | detected | Test command. |
| `checks.custom` | `[]` | Your own checks, run after the three above: `[{ "name": "no-raw-hex", "run": "node scripts/no-raw-hex.mjs", "why": "raw colors in T-3 and T-9" }]`. `why` is shown when the check fails. Adding or changing one makes earlier gate passes stale. |
| `checks.timeoutMinutes` | `15` | Time limit for each command. |
| `protected` | `[".relay/**"]` | Globs a branch may not change; the gate fails if it does. Add CI files or lockfiles if they are off limits. |
| `fixAttempts` | `2` | How many times the builder fixes a red gate before it stops and asks. |

The gate always runs the commands from the **main checkout's** config, so a branch can't change what it is judged by. `relay doctor` checks that each program exists and that `npm run` scripts are defined.

## Worktrees

| Key | Default | Meaning |
|---|---|---|
| `copyLocal` | `[]` | Files git doesn't carry (ignored or untracked) to copy into each new worktree, such as `.env`. Globs work. They are never printed. |
| `worktreeSetup` | `[]` | Steps the agent runs in a new worktree before building, as text: "`npm ci` in the worktree root". |

## Tracks and risk

| Key | Default | Meaning |
|---|---|---|
| `tracks.quickMaxFiles` | `3` | Most files a `quick` item may touch. |
| `tracks.confirm` | `true` | Wait for your answer on the suggested track. |
| `tracks.riskyPaths` | auth, payments, migrations, `.env`, CI, manifests… | Globs that make an item risky: it can't be `quick`, it gets a review and the security role, and `relay-run` won't run it alone. |
| `tracks.riskyWords` | auth, password, token, payment, migration, schema, dependency… | The same for words in the item's text. |

Setting `riskyPaths` or `riskyWords` replaces the default list; copy it from `core/defaults.json` and edit.

## Checkpoints

Where the agent stops for your yes. Each is `ask` (default) or `auto`.

| Key | Moment |
|---|---|
| `checkpoints.plan` | the plan, before any code |
| `checkpoints.commit` | each commit |

Opening a pull request always asks, whatever the config says: you may want to look at the app, ask for a review or read the code first.

## Unattended runs (`relay-run`)

| Key | Default | Meaning |
|---|---|---|
| `autonomy.enabled` | `true` | `false` turns `relay-run` off for the project. |
| `autonomy.tracks` | `["quick", "standard"]` | Tracks an item may have to run alone. |
| `autonomy.maxFiles` | `12` | Most files such an item may touch. |
| `autonomy.maxItems` | `3` | Most items in one run. |

`relay auto <id>` applies these rules, not the agent. A run never merges, pushes to the base branch, deploys or opens a PR.

## Roles and models

| Key | Default | Meaning |
|---|---|---|
| `roles.<name>.mode` | from `core/roles.json` | `on` (runs in its phase), `request` (only when you ask), `signal` (when the item is risky or you ask), `off`. Roles: `product`, `challenger`, `architect`, `data`, `ux`, `security`, `lead`, `reviewer`, `qa`, `seo`. |
| `roles.<name>.tier` | from `core/roles.json` | `small`, `medium` or `large`. |
| `review.code` | `risky` | Items with risky signals always get the reviewer. For the rest: `always` runs it, `risky` offers it in the summary, `ask` asks. |
| `models.<agent>` | `claude`: `haiku` / `sonnet` / `opus` | The real model for each tier in that coding agent. Used for Claude Code subagents. |
| `taskSubagent` | `true` | Claude Code: build and gate each task in a `relay-builder` subagent with a fresh context. `false` builds in the session you talk to. |
| `builderTier` | `medium` | The builder's tier. Risky or hard tasks use `large` regardless. |

Your own roles and commands don't go here: put a card in `.relay/roles/<name>.md` (a new agent, or a replacement for a core one) or `.relay/workflows/<name>.md` (a new command `relay-<name>`). Front matter: `description`, `tier`. Keep cards at most 40 lines; `relay update` warns otherwise.

## Rules

`rules` is a list of sentences every skill and the builder follow, in this project only:

```json
"rules": [
	"Never deploy: it hits production; deploying is the user's call.",
	"Domain logic stays pure in src/domain/, each file with a test.",
	"Before calling it done: `npm run build` once."
]
```

Short, checkable rules work best. Long background belongs in your `CLAUDE.md` or `AGENTS.md`, which agents already read.

## Other

| Key | Default | Meaning |
|---|---|---|
| `cli` | `""` | How skills call the CLI. Empty: `npx -y @mykola-dzoban/relay@<version>` when Relay's files are committed, the local checkout otherwise. Set it to pin something else, such as `relay`. |
| `contextWarn` | `150000` | Claude Code: `0` doesn't install the session size warning in this project. The limit itself is set per machine in `local.json`. |

## `.relay/local.json`

Per machine, never committed.

| Key | Default | Meaning |
|---|---|---|
| `contextWarn` | `150000` | Warn on every prompt once a Claude Code session's context passes this many tokens; `0` = off. |
| `dashboard` | `true` | `false`: don't start the dashboard when work on an item begins. |
| `dashboardPort` | `4318` | Port of the local dashboard. |
| `integrations` | `[]` | Private integrations enabled here. Managed by `relay integration add|remove`. |

## Integrations

Private instructions that the skills call at fixed moments without ever naming them: a personal tracker, a time log, a chat notification. One markdown file per integration in `~/.relay/integrations/<name>.md`, with front matter listing its events and one section per event:

```markdown
---
events: start, done
---
## start
Mark the item as in progress in my tracker.
## done
Log the time spent.
```

```bash
relay integration add mytracker --file ./mytracker.md
relay integration list
```

Skills call `relay hooks <event> <id>`, which prints the matching sections for the enabled integrations. Nothing about them reaches the repo.

## Files Relay keeps

| Path | Committed | What |
|---|---|---|
| `.relay/config.json` | yes* | This config. |
| `.relay/manifest.json` | yes* | What Relay generated, with hashes, so `update` can tell your edits from its own files. |
| generated skills and agents (`.claude/`, `.agents/`, …) | yes* | Rendered from Relay's templates and this config. |
| `.relay/roles/`, `.relay/workflows/` | yes* | Your own agents and commands. |
| `.relay/work/<id>/handoff.md`, `review-*.md`, `qa.md` | yes† | The item's own files. In its worktree once it has one, committed with its code: the branch carries them to another machine and into the base. |
| `.relay/work/<id>/state.json`, `gate.md` | no | Lock, phase, history and the last gate run: in the main checkout, local. `relay resume` on another machine rebuilds the state from the committed handoff. |
| `.relay/map/` | no | The project map. |
| `.relay/base/` | no | The text each generated file was made from, for merging your edits on `update`. |
| `.relay/conflicts/` | no | New versions of files you edited where both changed the same lines. Merge by hand, then delete. |
| `.relay/local.json` | no | Per-machine settings. |

\* unless `git.commitRelayFiles` is `false`.
† unless `git.commitWork` is `false` (by default it follows `git.commitRelayFiles`).
